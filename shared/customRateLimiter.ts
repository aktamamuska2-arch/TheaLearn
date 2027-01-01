import type { ApiKeySlot, CustomApiFormat, CustomRateLimits, CustomRateLimitScope } from '../src/types.ts';
import { createAbortError, sleepWithAbort } from './abort.ts';

export const CUSTOM_RATE_DAILY_STORAGE_KEY = 'thealearn_custom_rate_daily_v1';
export const CUSTOM_RATE_WAIT_CAP_MS = 65_000;
export const CUSTOM_RATE_CONCURRENCY_WAIT_CAP_MS = 90_000;

export type CustomRateBlockReason = 'concurrency' | 'min_delay' | 'rpm' | 'rpd';

export interface CustomRateBlock {
  reason: CustomRateBlockReason;
  /** Milliseconds until retry, 0 when waiting for an in-flight release event, or null for daily cap exhaustion. */
  retryAfterMs: number | null;
  used: number;
  limit: number;
  slotIndex: number;
  bucketKey: string;
}

export type CustomRateAcquireResult =
  | { ok: true; release: () => void; enforced: boolean }
  | { ok: false; block: CustomRateBlock };

export interface CustomSlotRateSnapshot {
  enforced: boolean;
  limits: CustomRateLimits | undefined;
  rpmUsed: number;
  rpdUsed: number;
  inFlight: number;
  dailyExhausted: boolean;
  nextAvailableInMs: number | null;
}

export interface CustomPacingEstimate {
  /** Effective minimum interval between sequential requests inside one bucket (seconds), or null if only concurrency/RPD set. */
  intervalSec: number | null;
  /** Effective max requests per minute inside one bucket, or null if unbounded per minute. */
  effectiveRpm: number | null;
  /** Number of ticks to draw across a 60-second visual cadence strip (0 when not minute-paced). */
  ticksPerMinute: number;
  /** Total estimated RPM across 6 slots when scope is per_slot, or null when shared/unbounded. */
  sixSlotRpm: number | null;
  scope: CustomRateLimitScope;
}

type BucketRuntime = {
  timestamps: number[];
  lastRequestAt: number | null;
  inFlight: number;
};

type DailyRecord = {
  date: string;
  count: number;
};

type DailyStore = Record<string, DailyRecord>;

const bucketStates = new Map<string, BucketRuntime>();
const releaseWaiters = new Set<() => void>();
let cachedDailyStore: DailyStore | null = null;
const NOOP_RELEASE = () => {};

function clampPositiveInt(raw: unknown, min: number, max: number): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return undefined;
  }
  const rounded = Math.round(raw);
  if (rounded <= 0) return undefined;
  return Math.max(min, Math.min(max, rounded));
}

/**
 * Sanitizes optional Custom AI rate-limit settings.
 * Returns `undefined` when all numeric fields are empty so defaults stay zero-overhead.
 */
export function sanitizeCustomRateLimits(raw: unknown): CustomRateLimits | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;

  const requestsPerMinute = clampPositiveInt(rec.requestsPerMinute, 1, 10_000);
  const requestsPerDay = clampPositiveInt(rec.requestsPerDay, 1, 1_000_000);
  const maxConcurrent = clampPositiveInt(rec.maxConcurrent, 1, 100);
  const minDelayMs = clampPositiveInt(rec.minDelayMs, 100, 600_000);

  if (
    requestsPerMinute === undefined &&
    requestsPerDay === undefined &&
    maxConcurrent === undefined &&
    minDelayMs === undefined
  ) {
    return undefined;
  }

  const scope: CustomRateLimitScope = rec.scope === 'shared' ? 'shared' : 'per_slot';
  return {
    ...(requestsPerMinute !== undefined ? { requestsPerMinute } : {}),
    ...(requestsPerDay !== undefined ? { requestsPerDay } : {}),
    ...(maxConcurrent !== undefined ? { maxConcurrent } : {}),
    ...(minDelayMs !== undefined ? { minDelayMs } : {}),
    scope,
  };
}

export function hasActiveCustomRateLimits(limits?: CustomRateLimits | null): boolean {
  return Boolean(sanitizeCustomRateLimits(limits));
}

export function serializeCustomRateLimits(limits?: CustomRateLimits | null): string {
  const clean = sanitizeCustomRateLimits(limits);
  if (!clean) return '';
  return [
    clean.requestsPerMinute ?? '',
    clean.requestsPerDay ?? '',
    clean.maxConcurrent ?? '',
    clean.minDelayMs ?? '',
    clean.scope ?? 'per_slot',
  ].join('|');
}

export function areCustomRateLimitsEqual(
  a?: CustomRateLimits | null,
  b?: CustomRateLimits | null
): boolean {
  return serializeCustomRateLimits(a) === serializeCustomRateLimits(b);
}

function normalizeBucketEndpoint(rawUrl: string | undefined, format: CustomApiFormat): string {
  let trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return 'default';
  if (format === 'anthropic') {
    trimmed = trimmed.replace(/\/(?:messages|models)$/i, '').replace(/\/+$/, '');
  } else {
    trimmed = trimmed.replace(/\/(?:chat\/completions|completions|models)$/i, '').replace(/\/+$/, '');
  }
  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (format === 'anthropic' && (!cleanPath || cleanPath === '/')) {
      return `${parsed.origin.toLowerCase()}/v1`;
    }
    return `${parsed.origin.toLowerCase()}${cleanPath}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function getCustomRateBucketKey(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'customBaseUrl' | 'customApiFormat'>,
  limits: CustomRateLimits
): string {
  const fmt: CustomApiFormat = slot.customApiFormat === 'anthropic' ? 'anthropic' : 'openai';
  const endpoint = normalizeBucketEndpoint(slot.customBaseUrl, fmt);
  if (limits.scope === 'shared') {
    return `shared::${fmt}::${endpoint}`;
  }
  return `slot::${slot.slotIndex}::${fmt}::${endpoint}`;
}

export function getLocalDateKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function readDailyStore(today: string): DailyStore {
  if (cachedDailyStore === null) {
    cachedDailyStore = {};
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(CUSTOM_RATE_DAILY_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            for (const [k, v] of Object.entries(parsed)) {
              if (!v || typeof v !== 'object') continue;
              const rec = v as { date?: unknown; count?: unknown };
              if (typeof rec.date === 'string' && typeof rec.count === 'number' && rec.count > 0) {
                cachedDailyStore[k] = { date: rec.date, count: Math.floor(rec.count) };
              }
            }
          }
        }
      } catch {
        cachedDailyStore = {};
      }
    }
  }

  let pruned = false;
  for (const key of Object.keys(cachedDailyStore)) {
    if (cachedDailyStore[key].date !== today) {
      delete cachedDailyStore[key];
      pruned = true;
    }
  }
  if (pruned) {
    persistDailyStore(cachedDailyStore);
  }
  return cachedDailyStore;
}

function persistDailyStore(store: DailyStore): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (Object.keys(store).length === 0) {
      localStorage.removeItem(CUSTOM_RATE_DAILY_STORAGE_KEY);
    } else {
      localStorage.setItem(CUSTOM_RATE_DAILY_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

function getDailyCount(bucketKey: string, nowMs: number): number {
  const today = getLocalDateKey(nowMs);
  const store = readDailyStore(today);
  const rec = store[bucketKey];
  return rec && rec.date === today ? rec.count : 0;
}

function incrementDailyCount(bucketKey: string, nowMs: number): number {
  const today = getLocalDateKey(nowMs);
  const store = readDailyStore(today);
  const next = (store[bucketKey]?.date === today ? store[bucketKey].count : 0) + 1;
  store[bucketKey] = { date: today, count: next };
  persistDailyStore(store);
  return next;
}

function getOrCreateBucket(bucketKey: string, nowMs: number): BucketRuntime {
  let state = bucketStates.get(bucketKey);
  if (!state) {
    state = { timestamps: [], lastRequestAt: null, inFlight: 0 };
    bucketStates.set(bucketKey, state);
  }
  const cutoff = nowMs - 60_000;
  if (state.timestamps.length > 0 && state.timestamps[0] <= cutoff) {
    state.timestamps = state.timestamps.filter((ts) => ts > cutoff);
  }
  return state;
}

function notifyReleaseWaiters(): void {
  if (releaseWaiters.size === 0) return;
  const snapshot = Array.from(releaseWaiters);
  releaseWaiters.clear();
  for (const wake of snapshot) {
    wake();
  }
}

/**
 * Synchronously checks and reserves a slot's Custom AI rate/concurrency lease.
 * Because it is synchronous, parallel callers in the same tick cannot double-book.
 */
export function tryAcquireCustomSlotLimit(
  slot: ApiKeySlot,
  nowMs = Date.now()
): CustomRateAcquireResult {
  if (slot.provider !== 'custom') {
    return { ok: true, release: NOOP_RELEASE, enforced: false };
  }
  const limits = sanitizeCustomRateLimits(slot.customRateLimits);
  if (!limits) {
    return { ok: true, release: NOOP_RELEASE, enforced: false };
  }

  const bucketKey = getCustomRateBucketKey(slot, limits);
  const state = getOrCreateBucket(bucketKey, nowMs);

  if (limits.requestsPerDay !== undefined) {
    const dailyUsed = getDailyCount(bucketKey, nowMs);
    if (dailyUsed >= limits.requestsPerDay) {
      return {
        ok: false,
        block: {
          reason: 'rpd',
          retryAfterMs: null,
          used: dailyUsed,
          limit: limits.requestsPerDay,
          slotIndex: slot.slotIndex,
          bucketKey,
        },
      };
    }
  }

  if (limits.maxConcurrent !== undefined && state.inFlight >= limits.maxConcurrent) {
    return {
      ok: false,
      block: {
        reason: 'concurrency',
        retryAfterMs: 0,
        used: state.inFlight,
        limit: limits.maxConcurrent,
        slotIndex: slot.slotIndex,
        bucketKey,
      },
    };
  }

  if (limits.minDelayMs !== undefined && state.lastRequestAt !== null) {
    const elapsed = nowMs - state.lastRequestAt;
    if (elapsed < limits.minDelayMs) {
      return {
        ok: false,
        block: {
          reason: 'min_delay',
          retryAfterMs: Math.max(1, limits.minDelayMs - elapsed),
          used: 1,
          limit: 1,
          slotIndex: slot.slotIndex,
          bucketKey,
        },
      };
    }
  }

  if (limits.requestsPerMinute !== undefined && state.timestamps.length >= limits.requestsPerMinute) {
    const oldest = state.timestamps[0];
    return {
      ok: false,
      block: {
        reason: 'rpm',
        retryAfterMs: Math.max(1, oldest + 60_000 - nowMs),
        used: state.timestamps.length,
        limit: limits.requestsPerMinute,
        slotIndex: slot.slotIndex,
        bucketKey,
      },
    };
  }

  state.inFlight += 1;
  state.timestamps.push(nowMs);
  state.lastRequestAt = nowMs;
  if (limits.requestsPerDay !== undefined) {
    incrementDailyCount(bucketKey, nowMs);
  }

  let released = false;
  return {
    ok: true,
    enforced: true,
    release: () => {
      if (released) return;
      released = true;
      state.inFlight = Math.max(0, state.inFlight - 1);
      notifyReleaseWaiters();
    },
  };
}

export function getCustomSlotRateSnapshot(
  slot: ApiKeySlot,
  nowMs = Date.now()
): CustomSlotRateSnapshot {
  if (slot.provider !== 'custom') {
    return {
      enforced: false,
      limits: undefined,
      rpmUsed: 0,
      rpdUsed: 0,
      inFlight: 0,
      dailyExhausted: false,
      nextAvailableInMs: 0,
    };
  }
  const limits = sanitizeCustomRateLimits(slot.customRateLimits);
  if (!limits) {
    return {
      enforced: false,
      limits: undefined,
      rpmUsed: 0,
      rpdUsed: 0,
      inFlight: 0,
      dailyExhausted: false,
      nextAvailableInMs: 0,
    };
  }

  const bucketKey = getCustomRateBucketKey(slot, limits);
  const state = getOrCreateBucket(bucketKey, nowMs);
  const rpdUsed = limits.requestsPerDay !== undefined ? getDailyCount(bucketKey, nowMs) : 0;
  const dailyExhausted = limits.requestsPerDay !== undefined && rpdUsed >= limits.requestsPerDay;

  let nextAvailableInMs: number | null = 0;
  if (dailyExhausted) {
    nextAvailableInMs = null;
  } else {
    if (limits.minDelayMs !== undefined && state.lastRequestAt !== null) {
      const rem = limits.minDelayMs - (nowMs - state.lastRequestAt);
      if (rem > 0) nextAvailableInMs = Math.max(nextAvailableInMs, rem);
    }
    if (limits.requestsPerMinute !== undefined && state.timestamps.length >= limits.requestsPerMinute) {
      const rem = state.timestamps[0] + 60_000 - nowMs;
      if (rem > 0) nextAvailableInMs = Math.max(nextAvailableInMs, rem);
    }
  }

  return {
    enforced: true,
    limits,
    rpmUsed: state.timestamps.length,
    rpdUsed,
    inFlight: state.inFlight,
    dailyExhausted,
    nextAvailableInMs,
  };
}

export function isCustomSlotDailyExhausted(slot: ApiKeySlot, nowMs = Date.now()): boolean {
  if (slot.provider !== 'custom' || !slot.customRateLimits?.requestsPerDay) return false;
  return getCustomSlotRateSnapshot(slot, nowMs).dailyExhausted;
}

export function pickPrimaryWaitableBlock(blocks: CustomRateBlock[]): CustomRateBlock | null {
  let shortestTimed: CustomRateBlock | null = null;
  let concurrencyBlock: CustomRateBlock | null = null;

  for (const block of blocks) {
    if (block.reason === 'rpd') continue;
    if (block.reason === 'concurrency') {
      if (!concurrencyBlock) concurrencyBlock = block;
      continue;
    }
    if (
      block.retryAfterMs !== null &&
      (shortestTimed === null || block.retryAfterMs < (shortestTimed.retryAfterMs ?? Infinity))
    ) {
      shortestTimed = block;
    }
  }

  if (shortestTimed && concurrencyBlock) {
    return (shortestTimed.retryAfterMs ?? Infinity) <= 1500 ? shortestTimed : concurrencyBlock;
  }
  return concurrencyBlock ?? shortestTimed;
}

function waitForReleaseOrTimeout(timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      releaseWaiters.delete(onWake);
      signal?.removeEventListener('abort', onAbort);
    };
    const onWake = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(true);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    }, Math.max(10, timeoutMs));

    releaseWaiters.add(onWake);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Waits until the earliest blocked custom slot can be retried.
 * Wakes immediately when an in-flight concurrency lease finishes, or sleeps until
 * the shortest minDelay/RPM window expiry. Never waits on daily RPD exhaustion.
 */
export async function waitForCustomRateAvailability(
  blocks: CustomRateBlock[],
  options?: {
    signal?: AbortSignal;
    maxWaitMs?: number;
    concurrencyMaxWaitMs?: number;
  }
): Promise<{
  waited: boolean;
  waitMs: number;
  reason?: CustomRateBlockReason;
  block?: CustomRateBlock;
}> {
  const signal = options?.signal;
  const maxWaitMs = options?.maxWaitMs ?? CUSTOM_RATE_WAIT_CAP_MS;
  const concurrencyMaxWaitMs = options?.concurrencyMaxWaitMs ?? CUSTOM_RATE_CONCURRENCY_WAIT_CAP_MS;

  let shortestTimed: CustomRateBlock | null = null;
  let concurrencyBlock: CustomRateBlock | null = null;
  let rpdBlock: CustomRateBlock | null = null;

  for (const block of blocks) {
    if (block.reason === 'rpd') {
      if (!rpdBlock) rpdBlock = block;
      continue;
    }
    if (block.reason === 'concurrency') {
      if (!concurrencyBlock) concurrencyBlock = block;
      continue;
    }
    if (
      block.retryAfterMs !== null &&
      (shortestTimed === null || block.retryAfterMs < (shortestTimed.retryAfterMs ?? Infinity))
    ) {
      shortestTimed = block;
    }
  }

  if (concurrencyBlock) {
    const timedWait =
      shortestTimed && shortestTimed.retryAfterMs !== null && shortestTimed.retryAfterMs <= maxWaitMs
        ? shortestTimed.retryAfterMs + 40
        : concurrencyMaxWaitMs;
    const wokeByRelease = await waitForReleaseOrTimeout(timedWait, signal);
    if (wokeByRelease) {
      return { waited: true, waitMs: 0, reason: 'concurrency', block: concurrencyBlock };
    }
    if (shortestTimed && shortestTimed.retryAfterMs !== null && shortestTimed.retryAfterMs <= maxWaitMs) {
      return {
        waited: true,
        waitMs: shortestTimed.retryAfterMs,
        reason: shortestTimed.reason,
        block: shortestTimed,
      };
    }
    return {
      waited: false,
      waitMs: concurrencyMaxWaitMs,
      reason: 'concurrency',
      block: concurrencyBlock,
    };
  }

  if (shortestTimed && shortestTimed.retryAfterMs !== null) {
    if (shortestTimed.retryAfterMs > maxWaitMs) {
      return {
        waited: false,
        waitMs: shortestTimed.retryAfterMs,
        reason: shortestTimed.reason,
        block: shortestTimed,
      };
    }
    await sleepWithAbort(shortestTimed.retryAfterMs + 40, signal);
    return {
      waited: true,
      waitMs: shortestTimed.retryAfterMs,
      reason: shortestTimed.reason,
      block: shortestTimed,
    };
  }

  if (rpdBlock) {
    return { waited: false, waitMs: Infinity, reason: 'rpd', block: rpdBlock };
  }

  return { waited: false, waitMs: 0 };
}

export function resetCustomRateDailyUsage(target?: ApiKeySlot | ApiKeySlot[] | string): void {
  const today = getLocalDateKey();
  const store = readDailyStore(today);

  if (!target) {
    cachedDailyStore = {};
    persistDailyStore(cachedDailyStore);
    return;
  }

  if (typeof target === 'string') {
    delete store[target];
    persistDailyStore(store);
    return;
  }

  const list = Array.isArray(target) ? target : [target];
  for (const slot of list) {
    const limits = sanitizeCustomRateLimits(slot.customRateLimits);
    if (!limits) continue;
    delete store[getCustomRateBucketKey(slot, limits)];
  }
  persistDailyStore(store);
}

/** Clears all in-memory buckets, waiters, and persisted daily counts (intended for tests & reset). */
export function clearAllCustomRateLimiterState(options?: { keepStorage?: boolean }): void {
  bucketStates.clear();
  releaseWaiters.clear();
  cachedDailyStore = null;
  if (!options?.keepStorage && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(CUSTOM_RATE_DAILY_STORAGE_KEY);
    } catch {
      // Ignore storage failures
    }
  }
}

export function formatDelaySeconds(minDelayMs: number, uiLang: 'id' | 'en' = 'id'): string {
  const sec = minDelayMs / 1000;
  const formatted = Number.isInteger(sec) ? String(sec) : sec.toFixed(1).replace(/\.0$/, '');
  return uiLang === 'id' ? formatted.replace('.', ',') : formatted;
}

export function formatCustomRateLimitsSummary(
  limits?: CustomRateLimits | null,
  uiLang: 'id' | 'en' = 'id',
  options?: { includeScope?: boolean }
): string {
  const clean = sanitizeCustomRateLimits(limits);
  const isId = uiLang === 'id';
  if (!clean) {
    return isId ? 'Tidak dibatasi' : 'Unlimited';
  }

  const parts: string[] = [];
  if (clean.requestsPerMinute !== undefined) {
    parts.push(isId ? `${clean.requestsPerMinute}/mnt` : `${clean.requestsPerMinute}/min`);
  }
  if (clean.requestsPerDay !== undefined) {
    parts.push(isId ? `${clean.requestsPerDay}/hari` : `${clean.requestsPerDay}/day`);
  }
  if (clean.maxConcurrent !== undefined) {
    parts.push(isId ? `maks ${clean.maxConcurrent} paralel` : `max ${clean.maxConcurrent} parallel`);
  }
  if (clean.minDelayMs !== undefined) {
    const secLabel = formatDelaySeconds(clean.minDelayMs, uiLang);
    parts.push(isId ? `jeda ${secLabel} dtk` : `${secLabel}s delay`);
  }
  if (options?.includeScope !== false) {
    parts.push(
      clean.scope === 'shared'
        ? isId
          ? 'gabungan'
          : 'shared'
        : isId
        ? 'per slot'
        : 'per slot'
    );
  }
  return parts.join(' · ');
}

export function formatCustomRateBlockMessage(
  block: CustomRateBlock,
  uiLang: 'id' | 'en' = 'id',
  options?: { waiting?: boolean }
): string {
  const isId = uiLang === 'id';
  const sec = block.retryAfterMs !== null ? Math.max(1, Math.ceil(block.retryAfterMs / 1000)) : 0;

  if (block.reason === 'rpd') {
    return isId
      ? `Batas harian Custom AI tercapai (${block.used}/${block.limit} hari ini). Naikkan batas di Pengaturan Lanjutan atau reset hitungan.`
      : `Custom AI daily limit reached (${block.used}/${block.limit} today). Raise the limit in Advanced Settings or reset today's count.`;
  }

  if (block.reason === 'concurrency') {
    if (options?.waiting) {
      return isId
        ? `Slot Custom penuh (${block.used}/${block.limit} paralel) — menunggu giliran otomatis...`
        : `Custom slots busy (${block.used}/${block.limit} concurrent) — waiting for an open slot...`;
    }
    return isId
      ? `Batas paralel Custom AI tercapai (${block.used}/${block.limit}).`
      : `Custom AI concurrency limit reached (${block.used}/${block.limit}).`;
  }

  if (block.reason === 'min_delay') {
    if (options?.waiting) {
      return isId
        ? `Menjaga jeda antar permintaan Custom AI — menunggu ${sec} detik...`
        : `Pacing Custom AI request delay — waiting ${sec}s...`;
    }
    return isId
      ? `Jeda minimal Custom AI belum terpenuhi (tunggu ${sec} detik).`
      : `Custom AI minimum delay active (wait ${sec}s).`;
  }

  // rpm
  if (options?.waiting) {
    return isId
      ? `Batas Custom AI (${block.limit}/mnt) tercapai — menunggu ${sec} detik lalu lanjut otomatis...`
      : `Custom AI limit (${block.limit}/min) reached — waiting ${sec}s before resuming...`;
  }
  return isId
    ? `Batas per menit Custom AI tercapai (${block.used}/${block.limit}/mnt, tunggu ${sec} detik).`
    : `Custom AI per-minute limit reached (${block.used}/${block.limit}/min, wait ${sec}s).`;
}

export function computeEffectivePacing(limits?: CustomRateLimits | null): CustomPacingEstimate {
  const clean = sanitizeCustomRateLimits(limits);
  const scope: CustomRateLimitScope = clean?.scope === 'shared' ? 'shared' : 'per_slot';
  if (!clean) {
    return { intervalSec: null, effectiveRpm: null, ticksPerMinute: 0, sixSlotRpm: null, scope };
  }

  const rpmInterval = clean.requestsPerMinute !== undefined ? 60 / clean.requestsPerMinute : 0;
  const delayInterval = clean.minDelayMs !== undefined ? clean.minDelayMs / 1000 : 0;
  const maxInterval = Math.max(rpmInterval, delayInterval);

  if (maxInterval <= 0) {
    return { intervalSec: null, effectiveRpm: null, ticksPerMinute: 0, sixSlotRpm: null, scope };
  }

  const rawEffectiveRpm = 60 / maxInterval;
  const effectiveRpm =
    rawEffectiveRpm >= 1 ? Math.floor(rawEffectiveRpm + 1e-9) : Number(rawEffectiveRpm.toFixed(1));
  const ticksPerMinute = Math.max(1, Math.min(30, Math.round(rawEffectiveRpm)));
  const sixSlotRpm =
    scope === 'per_slot'
      ? Number((effectiveRpm * 6).toFixed(effectiveRpm >= 1 ? 0 : 1))
      : null;

  return {
    intervalSec: Number(maxInterval.toFixed(1)),
    effectiveRpm,
    ticksPerMinute,
    sixSlotRpm,
    scope,
  };
}

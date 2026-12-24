import fs from 'fs';
import path from 'path';
import type { GeminiArtifactType, GeminiRequestTrace } from '../src/types.ts';
import {
  extractNormalizedUsage,
  getPacificDateKey,
  getPacificQuotaWindowInfo,
} from '../src/utils/geminiQuotaTime.ts';
import {
  GEMINI_MODEL_QUOTAS,
  normalizeGeminiCoreModel,
  normalizeProjectId,
} from '../src/utils/geminiSmartRouter.ts';

export type LedgerLeaseState = 'reserved' | 'dispatched' | 'released' | 'uncertain' | 'settled';
export type QuotaPolicyProvenance =
  | 'configured_baseline'
  | 'provider_verified'
  | 'unknown_conservative';

export interface LedgerQuotaPolicy {
  rpm: number;
  tpm: number;
  rpd: number;
  provenance: QuotaPolicyProvenance;
}

export const UNKNOWN_MODEL_CONSERVATIVE_POLICY: LedgerQuotaPolicy = {
  rpm: 2,
  tpm: 120_000,
  rpd: 10,
  provenance: 'unknown_conservative',
};

export interface LedgerLeaseRecord {
  leaseId: string;
  bucketKey: string;
  quotaDay: string;
  state: LedgerLeaseState;
  reservedAt: number;
  dispatchedAt?: number;
  settledAt?: number;
  releasedAt?: number;
  inputEstimated: number;
  inputActual?: number;
  outputActual?: number;
  thinkingActual?: number;
  cachedInputActual?: number;
  totalActual?: number;
  usageStatus: 'pending' | 'provider' | 'usage_unknown';
  outcome?: 'success' | 'failed' | 'aborted_before_dispatch' | 'aborted_after_dispatch' | 'uncertain';
  lastTransitionAt: number;
}

export interface LedgerBucketRecord {
  bucketKey: string;
  projectId: string;
  modelId: string;
  date: string;
  policyProvenance: QuotaPolicyProvenance;
  dispatchedCount: number;
  succeededCount: number;
  failedCount: number;
  abortedCount: number;
  uncertainCount: number;
  reservedCount: number;
  dailyExhausted: boolean;
  inputEstimated: number;
  inputActual: number;
  outputActual: number;
  thinkingActual: number;
  cachedInputActual: number;
  totalActual: number;
  lastUpdatedAt: number;
  recentDispatches: Array<{
    leaseId: string;
    at: number;
    inputEstimated: number;
    inputActual?: number;
    outputActual?: number;
    thinkingActual?: number;
    metadataSource: 'provider' | 'estimated' | 'unknown';
  }>;
  pendingLeases: Record<string, { at: number; inputEstimated: number; dispatched: boolean }>;
  leases: Record<string, LedgerLeaseRecord>;
  cooldownUntil: number;
  lastError?: string;
}

export interface LedgerCapabilityRecord {
  projectId: string;
  modelId: string;
  available: boolean;
  supportsGenerateContent: boolean;
  capabilityStatus: 'supported' | 'unsupported' | 'unknown';
  disabledReason?: string;
  lastCheckedAt: number;
}

export interface PersistedQuotaLedger {
  version: 3;
  quotaDay: string;
  updatedAt: number;
  buckets: Record<string, LedgerBucketRecord>;
  leaseIndex: Record<string, { bucketKey: string; quotaDay: string }>;
  capabilities: Record<string, LedgerCapabilityRecord>;
  traces: GeminiRequestTrace[];
}

const WINDOW_MS = 60_000;
const MAX_PERSISTED_TRACES = 300;
const MAX_RETAINED_LEASES_PER_BUCKET = 500;
const RESERVED_TTL_MS = 5 * 60_000;
const DISPATCHED_UNCERTAIN_TTL_MS = 10 * 60_000;
const DEFAULT_LEDGER_FILE = path.join(process.cwd(), '.data', 'gemini-quota-ledger.json');

function sanitizeSecretFreeText(raw: string | undefined, maxLen = 180): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  return raw
    .replace(/(AQ\.|AIza|sk-|gsk_|coa_|ca_)[A-Za-z0-9._-]{6,}/gi, '[redacted]')
    .slice(0, maxLen);
}

function makeEmptyLedger(nowMs = Date.now()): PersistedQuotaLedger {
  return {
    version: 3,
    quotaDay: getPacificDateKey(nowMs),
    updatedAt: nowMs,
    buckets: {},
    leaseIndex: {},
    capabilities: {},
    traces: [],
  };
}

export function resolveQuotaPolicyForModel(modelId: string): LedgerQuotaPolicy {
  const core = normalizeGeminiCoreModel(modelId);
  if (core) {
    const spec = GEMINI_MODEL_QUOTAS[core];
    return {
      rpm: spec.rpm,
      tpm: spec.tpm,
      rpd: spec.rpd,
      provenance: 'configured_baseline',
    };
  }
  return UNKNOWN_MODEL_CONSERVATIVE_POLICY;
}

/**
 * Atomic, idempotent single-process backend Gemini quota coordinator (V3.1).
 *
 * Guarantees:
 * - In-process promise mutex serializes read-modify-write across concurrent HTTP requests/tabs.
 * - Explicit lease state machine: reserved -> dispatched -> settled (with released & uncertain).
 * - Atomic RPD/RPM/TPM enforcement counting BOTH dispatched usage AND active reservations.
 * - Idempotent dispatch, release, and settle (never double-counts replays or drops dispatched TTLs).
 * - Conservative fallback policy for unknown model IDs (never bypasses quota checks).
 * - Atomic temp-file write + rename; corrupt JSON recovery; secret redaction.
 *
 * NOTE: In-process mutex guarantees single-process atomicity only (not multi-instance distributed locks).
 */
export class ServerQuotaLedger {
  private readonly filePath: string;
  private state: PersistedQuotaLedger;
  private queue: Promise<unknown> = Promise.resolve();
  private corruptRecoveryWarning?: string;

  constructor(filePath = DEFAULT_LEDGER_FILE) {
    this.filePath = filePath;
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedQuotaLedger {
    const nowMs = Date.now();
    try {
      if (!fs.existsSync(this.filePath)) {
        return makeEmptyLedger(nowMs);
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      if (!raw.trim()) {
        return makeEmptyLedger(nowMs);
      }
      const parsed = JSON.parse(raw) as Partial<PersistedQuotaLedger>;
      if (!parsed || typeof parsed !== 'object' || (parsed.version !== 3 && Number(parsed.version) !== 2)) {
        return makeEmptyLedger(nowMs);
      }
      const buckets: Record<string, LedgerBucketRecord> = {};
      if (parsed.buckets && typeof parsed.buckets === 'object') {
        for (const [k, b] of Object.entries(parsed.buckets)) {
          if (!b || typeof b !== 'object') continue;
          buckets[k] = {
            ...b,
            policyProvenance: b.policyProvenance || resolveQuotaPolicyForModel(b.modelId).provenance,
            leases: b.leases && typeof b.leases === 'object' ? b.leases : {},
            pendingLeases: b.pendingLeases && typeof b.pendingLeases === 'object' ? b.pendingLeases : {},
            recentDispatches: Array.isArray(b.recentDispatches) ? b.recentDispatches : [],
          };
        }
      }
      const ledger: PersistedQuotaLedger = {
        version: 3,
        quotaDay: typeof parsed.quotaDay === 'string' ? parsed.quotaDay : getPacificDateKey(nowMs),
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : nowMs,
        buckets,
        leaseIndex: parsed.leaseIndex && typeof parsed.leaseIndex === 'object' ? parsed.leaseIndex : {},
        capabilities:
          parsed.capabilities && typeof parsed.capabilities === 'object' ? parsed.capabilities : {},
        traces: Array.isArray(parsed.traces) ? parsed.traces.slice(-MAX_PERSISTED_TRACES) : [],
      };
      this.pruneForDay(ledger, nowMs);
      return ledger;
    } catch (err) {
      this.corruptRecoveryWarning =
        err instanceof Error ? `Recovered corrupt ledger: ${err.message}` : 'Recovered corrupt ledger.';
      return makeEmptyLedger(nowMs);
    }
  }

  private saveToDisk(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    const serialized = JSON.stringify(this.state);
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  private withLock<T>(fn: () => T): Promise<T> {
    const run = this.queue.then(() => fn());
    this.queue = run.catch(() => undefined);
    return run;
  }

  private syncLegacyPendingView(bucket: LedgerBucketRecord): void {
    const pending: Record<string, { at: number; inputEstimated: number; dispatched: boolean }> = {};
    for (const [id, lease] of Object.entries(bucket.leases)) {
      if (lease.state === 'reserved') {
        pending[id] = { at: lease.reservedAt, inputEstimated: lease.inputEstimated, dispatched: false };
      }
    }
    bucket.pendingLeases = pending;
  }

  private pruneForDay(ledger: PersistedQuotaLedger, nowMs: number): void {
    const today = getPacificDateKey(nowMs);
    const cutoff = nowMs - WINDOW_MS;
    if (ledger.quotaDay !== today) {
      ledger.quotaDay = today;
      // Keep prior-day buckets ONLY if they still have unsettled/uncertain leases; drop clean settled old buckets
      for (const [key, b] of Object.entries(ledger.buckets)) {
        const hasOpenLease = Object.values(b.leases || {}).some(
          (l) => l.state === 'reserved' || l.state === 'dispatched' || l.state === 'uncertain'
        );
        if (!hasOpenLease && b.date !== today) {
          for (const leaseId of Object.keys(b.leases || {})) {
            delete ledger.leaseIndex[leaseId];
          }
          delete ledger.buckets[key];
        }
      }
    }

    for (const b of Object.values(ledger.buckets)) {
      b.recentDispatches = (b.recentDispatches || []).filter((d) => d.at > cutoff);
      for (const lease of Object.values(b.leases || {})) {
        // TTL safety: expired reserved (never dispatched) may be released safely.
        if (lease.state === 'reserved' && nowMs - lease.reservedAt > RESERVED_TTL_MS) {
          lease.state = 'released';
          lease.releasedAt = nowMs;
          lease.lastTransitionAt = nowMs;
          lease.outcome = 'aborted_before_dispatch';
          b.abortedCount += 1;
        } else if (
          // CRITICAL: expired dispatched lease MUST NOT be dropped or refunded — mark uncertain!
          lease.state === 'dispatched' &&
          nowMs - (lease.dispatchedAt ?? lease.reservedAt) > DISPATCHED_UNCERTAIN_TTL_MS
        ) {
          lease.state = 'uncertain';
          lease.usageStatus = 'usage_unknown';
          lease.outcome = 'uncertain';
          lease.lastTransitionAt = nowMs;
          b.uncertainCount += 1;
          b.lastError = sanitizeSecretFreeText('dispatch_ttl_expired_marked_uncertain');
        }
      }

      // Trim very old terminal leases only if bucket grows overly large
      const entries = Object.entries(b.leases || {});
      if (entries.length > MAX_RETAINED_LEASES_PER_BUCKET) {
        const terminal = entries
          .filter(([, l]) => l.state === 'settled' || l.state === 'released')
          .sort((a, b2) => a[1].lastTransitionAt - b2[1].lastTransitionAt);
        const dropCount = entries.length - MAX_RETAINED_LEASES_PER_BUCKET;
        for (let i = 0; i < Math.min(dropCount, terminal.length); i++) {
          delete b.leases[terminal[i][0]];
          delete ledger.leaseIndex[terminal[i][0]];
        }
      }
      this.syncLegacyPendingView(b);
    }
  }

  private getOrCreateBucket(
    bucketKey: string,
    projectId: string,
    modelId: string,
    quotaDay: string,
    nowMs: number
  ): LedgerBucketRecord {
    let rec = this.state.buckets[bucketKey];
    const policy = resolveQuotaPolicyForModel(modelId);
    if (!rec || rec.date !== quotaDay) {
      rec = {
        bucketKey,
        projectId,
        modelId,
        date: quotaDay,
        policyProvenance: policy.provenance,
        dispatchedCount: 0,
        succeededCount: 0,
        failedCount: 0,
        abortedCount: 0,
        uncertainCount: 0,
        reservedCount: 0,
        dailyExhausted: false,
        inputEstimated: 0,
        inputActual: 0,
        outputActual: 0,
        thinkingActual: 0,
        cachedInputActual: 0,
        totalActual: 0,
        lastUpdatedAt: nowMs,
        recentDispatches: [],
        pendingLeases: {},
        leases: {},
        cooldownUntil: 0,
      };
      this.state.buckets[bucketKey] = rec;
    }
    return rec;
  }

  private normalizeIdentity(
    rawProjectId: unknown,
    rawModelId: unknown,
    rawSlotIndex?: unknown
  ): {
    bucketKey: string;
    projectId: string;
    modelId: string;
  } | null {
    const modelRaw =
      typeof rawModelId === 'string'
        ? rawModelId.trim().replace(/^models\//i, '').toLowerCase()
        : '';
    if (!modelRaw || modelRaw.length > 80) return null;
    const modelId = normalizeGeminiCoreModel(modelRaw) || modelRaw;
    const explicitProject = normalizeProjectId(typeof rawProjectId === 'string' ? rawProjectId : '');
    const safeProject =
      explicitProject ||
      (typeof rawSlotIndex === 'number' && Number.isFinite(rawSlotIndex) && rawSlotIndex > 0
        ? `unassigned-slot-${Math.floor(rawSlotIndex)}`
        : 'unassigned');
    // Authoritative server-derived bucket key: never trust client raw bucketKey
    const bucketKey = explicitProject
      ? `project:${safeProject}::${modelId}`
      : `unassigned:${safeProject}::${modelId}`;
    return { bucketKey, projectId: safeProject, modelId };
  }

  async getState(nowMs = Date.now()) {
    return this.withLock(() => {
      this.pruneForDay(this.state, nowMs);
      return {
        version: this.state.version,
        coordinationScope: 'single_process' as const,
        quotaWindow: getPacificQuotaWindowInfo(nowMs),
        updatedAt: this.state.updatedAt,
        corruptRecoveryWarning: this.corruptRecoveryWarning,
        buckets: this.state.buckets,
        capabilities: this.state.capabilities,
        traces: this.state.traces.slice(-100),
      };
    });
  }

  async reserve(input: {
    bucketKey?: string;
    projectId: string;
    modelId: string;
    slotIndex?: number;
    leaseId?: string;
    inputEstimated?: number;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      this.pruneForDay(this.state, nowMs);
      const id = this.normalizeIdentity(input.projectId, input.modelId, input.slotIndex);
      if (!id) {
        return {
          ok: false as const,
          reason: 'invalid_identity' as const,
          httpStatus: 400,
          retryAfterMs: 0,
        };
      }
      const policy = resolveQuotaPolicyForModel(id.modelId);
      const quotaDay = getPacificDateKey(nowMs);
      const bucket = this.getOrCreateBucket(id.bucketKey, id.projectId, id.modelId, quotaDay, nowMs);
      const safeInput = Math.max(1, Math.round(Number(input.inputEstimated) || 1));
      const leaseId =
        typeof input.leaseId === 'string' && input.leaseId.trim()
          ? input.leaseId.trim().slice(0, 80)
          : `srv_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

      // Idempotent reserve retry with same leaseId
      const existingLease = bucket.leases[leaseId] || (this.state.leaseIndex[leaseId] ? this.state.buckets[this.state.leaseIndex[leaseId].bucketKey]?.leases[leaseId] : undefined);
      if (existingLease) {
        return {
          ok: true as const,
          duplicate: true,
          leaseId: existingLease.leaseId,
          bucketKey: existingLease.bucketKey,
          quotaDay: existingLease.quotaDay,
          state: existingLease.state,
          policyProvenance: bucket.policyProvenance,
          coordinationMode: 'coordinated' as const,
        };
      }

      const activeReservedLeases = Object.values(bucket.leases).filter((l) => l.state === 'reserved');
      const activeReservedCount = activeReservedLeases.length;

      // RPD MUST include BOTH dispatched usage AND active reservations
      if (bucket.dailyExhausted || bucket.dispatchedCount + activeReservedCount >= policy.rpd) {
        const win = getPacificQuotaWindowInfo(nowMs);
        return {
          ok: false as const,
          reason: 'daily_exhausted' as const,
          httpStatus: 429,
          retryAfterMs: win.remainingMs,
          policyProvenance: policy.provenance,
        };
      }
      if (bucket.cooldownUntil > nowMs) {
        return {
          ok: false as const,
          reason: 'open' as const,
          httpStatus: 429,
          retryAfterMs: bucket.cooldownUntil - nowMs,
          policyProvenance: policy.provenance,
        };
      }

      const effectiveRpm = bucket.recentDispatches.length + activeReservedCount;
      const recentTokens = bucket.recentDispatches.reduce(
        (sum, d) =>
          sum +
          (d.metadataSource === 'provider'
            ? (d.inputActual ?? d.inputEstimated) + (d.outputActual ?? 0) + (d.thinkingActual ?? 0)
            : d.inputEstimated),
        0
      );
      const pendingTokens = activeReservedLeases.reduce((sum, l) => sum + l.inputEstimated, 0);

      if (effectiveRpm >= policy.rpm) {
        const oldest = bucket.recentDispatches[0]?.at ?? activeReservedLeases[0]?.reservedAt ?? nowMs;
        return {
          ok: false as const,
          reason: 'rpm_limit' as const,
          httpStatus: 429,
          retryAfterMs: Math.max(1000, oldest + WINDOW_MS - nowMs),
          policyProvenance: policy.provenance,
        };
      }
      if (recentTokens + pendingTokens + safeInput > policy.tpm && (recentTokens + pendingTokens > 0 || safeInput > policy.tpm)) {
        const oldest = bucket.recentDispatches[0]?.at ?? activeReservedLeases[0]?.reservedAt ?? nowMs;
        return {
          ok: false as const,
          reason: 'tpm_limit' as const,
          httpStatus: 429,
          retryAfterMs: Math.max(1000, oldest + WINDOW_MS - nowMs),
          policyProvenance: policy.provenance,
        };
      }

      const lease: LedgerLeaseRecord = {
        leaseId,
        bucketKey: id.bucketKey,
        quotaDay,
        state: 'reserved',
        reservedAt: nowMs,
        inputEstimated: safeInput,
        usageStatus: 'pending',
        lastTransitionAt: nowMs,
      };
      bucket.reservedCount += 1;
      bucket.leases[leaseId] = lease;
      this.state.leaseIndex[leaseId] = { bucketKey: id.bucketKey, quotaDay };
      this.syncLegacyPendingView(bucket);
      bucket.lastUpdatedAt = nowMs;
      this.state.updatedAt = nowMs;
      this.saveToDisk();

      return {
        ok: true as const,
        leaseId,
        bucketKey: id.bucketKey,
        quotaDay,
        state: 'reserved' as const,
        policyProvenance: policy.provenance,
        coordinationMode: 'coordinated' as const,
      };
    });
  }

  private findLease(
    leaseId: string,
    fallbackIdentity?: { bucketKey: string; projectId: string; modelId: string } | null
  ): { bucket: LedgerBucketRecord; lease: LedgerLeaseRecord } | null {
    const idx = this.state.leaseIndex[leaseId];
    if (idx) {
      const b = this.state.buckets[idx.bucketKey];
      const l = b?.leases[leaseId];
      if (b && l) return { bucket: b, lease: l };
    }
    if (fallbackIdentity) {
      const b = this.state.buckets[fallbackIdentity.bucketKey];
      const l = b?.leases[leaseId];
      if (b && l) return { bucket: b, lease: l };
    }
    return null;
  }

  async dispatch(input: {
    bucketKey?: string;
    projectId: string;
    modelId: string;
    slotIndex?: number;
    leaseId: string;
    inputEstimated?: number;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      this.pruneForDay(this.state, nowMs);
      const id = this.normalizeIdentity(input.projectId, input.modelId, input.slotIndex);
      if (!id) return { ok: false as const, reason: 'invalid_identity' as const, httpStatus: 400 };
      const leaseId = String(input.leaseId || '').slice(0, 80);
      const found = this.findLease(leaseId, id);
      if (!found) {
        return { ok: false as const, reason: 'lease_not_found' as const, httpStatus: 404 };
      }
      const { bucket, lease } = found;

      // Idempotent transitions: never double-count dispatched requests
      if (lease.state === 'dispatched' || lease.state === 'settled' || lease.state === 'uncertain') {
        return {
          ok: true as const,
          duplicate: true,
          state: lease.state,
          dispatchedCount: bucket.dispatchedCount,
          httpStatus: 200,
        };
      }
      if (lease.state === 'released') {
        return {
          ok: false as const,
          reason: 'invalid_transition' as const,
          state: lease.state,
          httpStatus: 409,
        };
      }

      const safeInput = Math.max(1, Math.round(Number(input.inputEstimated) || lease.inputEstimated || 1));
      lease.state = 'dispatched';
      lease.dispatchedAt = nowMs;
      lease.inputEstimated = safeInput;
      lease.lastTransitionAt = nowMs;

      bucket.dispatchedCount += 1;
      bucket.inputEstimated += safeInput;
      bucket.recentDispatches.push({
        leaseId,
        at: nowMs,
        inputEstimated: safeInput,
        metadataSource: 'estimated',
      });
      this.syncLegacyPendingView(bucket);
      bucket.lastUpdatedAt = nowMs;
      this.state.updatedAt = nowMs;
      this.saveToDisk();

      return {
        ok: true as const,
        duplicate: false,
        state: 'dispatched' as const,
        dispatchedCount: bucket.dispatchedCount,
        httpStatus: 200,
      };
    });
  }

  async release(input: {
    projectId: string;
    modelId: string;
    slotIndex?: number;
    leaseId: string;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      this.pruneForDay(this.state, nowMs);
      const id = this.normalizeIdentity(input.projectId, input.modelId, input.slotIndex);
      if (!id) return { ok: false as const, reason: 'invalid_identity' as const, httpStatus: 400 };
      const leaseId = String(input.leaseId || '').slice(0, 80);
      const found = this.findLease(leaseId, id);
      if (!found) {
        return { ok: false as const, reason: 'lease_not_found' as const, httpStatus: 404 };
      }
      const { bucket, lease } = found;
      if (lease.state === 'released') {
        return { ok: true as const, duplicate: true, state: 'released' as const, httpStatus: 200 };
      }
      if (lease.state !== 'reserved') {
        // Cannot release/refund a request that has already been dispatched!
        return {
          ok: false as const,
          reason: 'invalid_transition' as const,
          state: lease.state,
          httpStatus: 409,
        };
      }
      lease.state = 'released';
      lease.releasedAt = nowMs;
      lease.outcome = 'aborted_before_dispatch';
      lease.lastTransitionAt = nowMs;
      bucket.abortedCount += 1;
      this.syncLegacyPendingView(bucket);
      bucket.lastUpdatedAt = nowMs;
      this.state.updatedAt = nowMs;
      this.saveToDisk();
      return { ok: true as const, duplicate: false, state: 'released' as const, httpStatus: 200 };
    });
  }

  async settle(input: {
    bucketKey?: string;
    projectId: string;
    modelId: string;
    slotIndex?: number;
    leaseId: string;
    outcome: 'success' | 'failed' | 'aborted_before_dispatch' | 'aborted_after_dispatch' | 'uncertain';
    usage?: unknown;
    inputEstimated?: number;
    cooldownMs?: number;
    dailyExhausted?: boolean;
    errorMsg?: string;
    trace?: Partial<GeminiRequestTrace>;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      this.pruneForDay(this.state, nowMs);
      const id = this.normalizeIdentity(input.projectId, input.modelId, input.slotIndex);
      if (!id) return { ok: false as const, reason: 'invalid_identity' as const, httpStatus: 400 };
      const leaseId = String(input.leaseId || '').slice(0, 80);
      const found = this.findLease(leaseId, id);
      if (!found) {
        return { ok: false as const, reason: 'lease_not_found' as const, httpStatus: 404 };
      }
      const { bucket, lease } = found;

      // Idempotent settle: ignore replays after terminal settlement without double-counting
      if (lease.state === 'settled') {
        return {
          ok: true as const,
          duplicate: true,
          state: 'settled' as const,
          usageStatus: lease.usageStatus,
          httpStatus: 200,
        };
      }

      if (input.outcome === 'aborted_before_dispatch') {
        if (lease.state === 'released') {
          return { ok: true as const, duplicate: true, state: 'released' as const, httpStatus: 200 };
        }
        if (lease.state !== 'reserved') {
          return {
            ok: false as const,
            reason: 'invalid_transition' as const,
            state: lease.state,
            httpStatus: 409,
          };
        }
        lease.state = 'released';
        lease.releasedAt = nowMs;
        lease.outcome = 'aborted_before_dispatch';
        lease.lastTransitionAt = nowMs;
        bucket.abortedCount += 1;
        this.syncLegacyPendingView(bucket);
        bucket.lastUpdatedAt = nowMs;
        this.state.updatedAt = nowMs;
        this.saveToDisk();
        return { ok: true as const, duplicate: false, state: 'released' as const, httpStatus: 200 };
      }

      // Reject settle-before-dispatch so out-of-order events never inflate request usage!
      if (lease.state === 'reserved') {
        return {
          ok: false as const,
          reason: 'settle_before_dispatch' as const,
          state: lease.state,
          httpStatus: 409,
        };
      }
      if (lease.state === 'released') {
        return {
          ok: false as const,
          reason: 'invalid_transition' as const,
          state: lease.state,
          httpStatus: 409,
        };
      }

      const normUsage = extractNormalizedUsage(
        input.usage,
        input.inputEstimated ?? lease.inputEstimated
      );

      // Reconcile uncertain vs terminal settled
      const wasUncertain = lease.state === 'uncertain';
      if (input.outcome === 'uncertain') {
        lease.state = 'uncertain';
        lease.usageStatus = 'usage_unknown';
        lease.outcome = 'uncertain';
        if (!wasUncertain) {
          bucket.uncertainCount += 1;
        }
        bucket.lastError = sanitizeSecretFreeText(input.errorMsg || 'timeout_after_dispatch');
      } else {
        lease.state = 'settled';
        lease.settledAt = nowMs;
        lease.outcome = input.outcome;
        if (input.outcome === 'success') {
          bucket.succeededCount += 1;
          bucket.cooldownUntil = 0;
          bucket.lastError = undefined;
        } else if (input.outcome === 'failed') {
          bucket.failedCount += 1;
          bucket.lastError = sanitizeSecretFreeText(input.errorMsg);
        } else if (input.outcome === 'aborted_after_dispatch') {
          bucket.abortedCount += 1;
        }
      }
      lease.lastTransitionAt = nowMs;

      if (input.dailyExhausted) {
        bucket.dailyExhausted = true;
      }
      if (
        typeof input.cooldownMs === 'number' &&
        Number.isFinite(input.cooldownMs) &&
        input.cooldownMs > 0
      ) {
        bucket.cooldownUntil = Math.max(
          bucket.cooldownUntil,
          nowMs + Math.min(300_000, Math.round(input.cooldownMs))
        );
      }

      if (normUsage.metadataSource === 'provider') {
        lease.usageStatus = 'provider';
        lease.inputActual = normUsage.inputActual;
        lease.outputActual = normUsage.outputActual;
        lease.thinkingActual = normUsage.thinkingActual;
        lease.cachedInputActual = normUsage.cachedInputActual;
        lease.totalActual = normUsage.totalActual;

        bucket.inputActual += normUsage.inputActual ?? 0;
        bucket.outputActual += normUsage.outputActual ?? 0;
        bucket.thinkingActual += normUsage.thinkingActual ?? 0;
        bucket.cachedInputActual += normUsage.cachedInputActual ?? 0;
        bucket.totalActual += normUsage.totalActual ?? 0;

        const target = bucket.recentDispatches.find((d) => d.leaseId === leaseId);
        if (target) {
          target.inputActual = normUsage.inputActual;
          target.outputActual = normUsage.outputActual;
          target.thinkingActual = normUsage.thinkingActual;
          target.metadataSource = 'provider';
        }
      } else {
        lease.usageStatus = 'usage_unknown';
      }

      if (input.trace && typeof input.trace === 'object') {
        const safeArtifact: GeminiArtifactType =
          input.trace.artifactType === 'knowledge_graph' ||
          input.trace.artifactType === 'study_guide' ||
          input.trace.artifactType === 'audit' ||
          input.trace.artifactType === 'repair'
            ? input.trace.artifactType
            : 'other';
        this.state.traces.push({
          operationId: String(input.trace.operationId || 'op_default').slice(0, 80),
          requestId: String(input.trace.requestId || leaseId).slice(0, 80),
          artifactType: safeArtifact,
          projectId: bucket.projectId,
          slotIndex: typeof input.trace.slotIndex === 'number' ? input.trace.slotIndex : undefined,
          modelId: bucket.modelId,
          attemptNumber: Math.max(1, Math.floor(input.trace.attemptNumber || 1)),
          startedAt: typeof input.trace.startedAt === 'number' ? input.trace.startedAt : nowMs,
          latencyMs: Math.max(0, Math.round(input.trace.latencyMs || 0)),
          status:
            input.outcome === 'aborted_after_dispatch'
              ? 'aborted'
              : input.outcome,
          tokenUsage: normUsage,
          retryReason: sanitizeSecretFreeText(input.trace.retryReason, 140),
          httpStatus: typeof input.trace.httpStatus === 'number' ? input.trace.httpStatus : undefined,
        });
        if (this.state.traces.length > MAX_PERSISTED_TRACES) {
          this.state.traces.splice(0, this.state.traces.length - MAX_PERSISTED_TRACES);
        }
      }

      this.syncLegacyPendingView(bucket);
      bucket.lastUpdatedAt = nowMs;
      this.state.updatedAt = nowMs;
      this.saveToDisk();
      return {
        ok: true as const,
        duplicate: false,
        state: lease.state,
        usageStatus: lease.usageStatus,
        httpStatus: 200,
      };
    });
  }

  async updateCapabilities(input: {
    projectId: string;
    availableModels: string[];
    modelStatuses?: Record<string, 'supported' | 'unsupported' | 'unknown'>;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      const projectId = normalizeProjectId(input.projectId) || 'unassigned';
      const set = new Set(
        (input.availableModels || [])
          .filter((m): m is string => typeof m === 'string')
          .map((m) => m.trim().replace(/^models\//i, '').toLowerCase())
          .filter(Boolean)
      );
      for (const modelId of Object.keys(GEMINI_MODEL_QUOTAS)) {
        const explicitStatus = input.modelStatuses?.[modelId];
        const status: 'supported' | 'unsupported' | 'unknown' = explicitStatus
          ? explicitStatus
          : set.size === 0
          ? 'unknown'
          : set.has(modelId)
          ? 'supported'
          : 'unsupported';
        this.state.capabilities[`${projectId}::${modelId}`] = {
          projectId,
          modelId,
          available: status === 'supported',
          supportsGenerateContent: status === 'supported',
          capabilityStatus: status,
          disabledReason:
            status === 'supported'
              ? undefined
              : status === 'unknown'
              ? 'Metadata kapabilitas generasi teks tidak tersedia (unverified).'
              : 'Model tidak tersedia di daftar project.',
          lastCheckedAt: nowMs,
        };
      }
      this.state.updatedAt = nowMs;
      this.saveToDisk();
      return { ok: true as const, projectId };
    });
  }

  async reset(nowMs = Date.now()) {
    return this.withLock(() => {
      this.state = makeEmptyLedger(nowMs);
      this.corruptRecoveryWarning = undefined;
      this.saveToDisk();
      return { ok: true as const, quotaWindow: getPacificQuotaWindowInfo(nowMs) };
    });
  }
}

export const sharedServerQuotaLedger = new ServerQuotaLedger();

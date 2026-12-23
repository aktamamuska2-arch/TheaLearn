import type { AgentRoleId6, ApiKeySlot } from '../types.ts';
import { getLocalDateKey } from './customRateLimiter.ts';

export const GEMINI_QUOTA_STORAGE_KEY = 'thealearn_gemini_quota_v1';

export const GEMINI_PRIORITY_MODELS = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
] as const;

export const GEMINI_DEFAULT_MODEL: GeminiCoreModelId = 'gemini-helium';

export type GeminiCoreModelId = (typeof GEMINI_PRIORITY_MODELS)[number];
export type GeminiTaskTier = 'high' | 'medium' | 'low';

export interface GeminiModelQuotaSpec {
  id: GeminiCoreModelId;
  displayName: string;
  shortName: string;
  priorityRank: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  rpm: number;
  tpm: number;
  rpd: number;
  dailyMaintenanceFit: 'avoid' | 'limited' | 'optimal';
  tierLabelId: string;
  tierLabelEn: string;
  supportsMinimalThinking: boolean;
}

/**
 * Google AI Studio per-model independent free-tier quotas (per API key / account).
 * - gemini-helium, gemini-4-hydrogen, gemini-3.5-flash-lite: verified from user's AI Studio rate-limit screenshot.
 * - gemini-3.8-flash, gemini-3.6-flash, gemini-3.5-flash: standard Flash free-tier baseline (5 RPM / 250K TPM / 20 RPD).
 * - gemini-3.1-flash-lite: standard Flash-Lite free-tier baseline (15 RPM / 250K TPM / 500 RPD), optimal for daily maintenance.
 * Gemma and TTS-only models are excluded from text-out routing.
 */
export const GEMINI_MODEL_QUOTAS: Record<GeminiCoreModelId, GeminiModelQuotaSpec> = {
  'gemini-helium': {
    id: 'gemini-helium',
    displayName: 'Gemini 4 Helium',
    shortName: 'Helium',
    priorityRank: 1,
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    dailyMaintenanceFit: 'avoid',
    tierLabelId: 'P1 · Terbaik · Ketelitian Tertinggi',
    tierLabelEn: 'P1 · Best · Highest Precision',
    supportsMinimalThinking: true,
  },
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen',
    shortName: 'Hydrogen',
    priorityRank: 2,
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    dailyMaintenanceFit: 'avoid',
    tierLabelId: 'P2 · Gen 4 Seimbang',
    tierLabelEn: 'P2 · Balanced Gen 4',
    supportsMinimalThinking: false,
  },
  'gemini-3.8-flash': {
    id: 'gemini-3.8-flash',
    displayName: 'Gemini 3.8 Flash',
    shortName: '3.8 Flash',
    priorityRank: 3,
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    dailyMaintenanceFit: 'limited',
    tierLabelId: 'P3 · Flash Gen 3 Terkuat',
    tierLabelEn: 'P3 · Top Gen 3 Flash',
    supportsMinimalThinking: false,
  },
  'gemini-3.6-flash': {
    id: 'gemini-3.6-flash',
    displayName: 'Gemini 3.6 Flash',
    shortName: '3.6 Flash',
    priorityRank: 4,
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    dailyMaintenanceFit: 'limited',
    tierLabelId: 'P4 · Flash Menengah Stabil',
    tierLabelEn: 'P4 · Stable Mid Flash',
    supportsMinimalThinking: true,
  },
  'gemini-3.5-flash': {
    id: 'gemini-3.5-flash',
    displayName: 'Gemini 3.5 Flash',
    shortName: '3.5 Flash',
    priorityRank: 5,
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    dailyMaintenanceFit: 'limited',
    tierLabelId: 'P5 · Flash Cadangan',
    tierLabelEn: 'P5 · Reserve Flash',
    supportsMinimalThinking: true,
  },
  'gemini-3.5-flash-lite': {
    id: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash Lite',
    shortName: '3.5 Lite',
    priorityRank: 6,
    rpm: 15,
    tpm: 250_000,
    rpd: 500,
    dailyMaintenanceFit: 'optimal',
    tierLabelId: 'P6 · Perawatan Harian Utama',
    tierLabelEn: 'P6 · Primary Daily Maintenance',
    supportsMinimalThinking: true,
  },
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    displayName: 'Gemini 3.1 Flash Lite',
    shortName: '3.1 Lite',
    priorityRank: 7,
    rpm: 15,
    tpm: 250_000,
    rpd: 500,
    dailyMaintenanceFit: 'optimal',
    tierLabelId: 'P7 · Paling Ringan & Fallback Akhir',
    tierLabelEn: 'P7 · Lightest & Final Fallback',
    supportsMinimalThinking: true,
  },
};

/**
 * Heterogeneous role-to-tier mapping:
 * - high   → starts at gemini-helium (precision reasoning, judging, adversarial checks, building)
 * - medium → starts at gemini-4-hydrogen -> gemini-3.8-flash (syllabus architecture, psychometrics, KG, study guide)
 * - low    → starts at gemini-3.5-flash-lite -> gemini-3.1-flash-lite (daily maintenance, format/layout checks, JSON repair, flashcards)
 */
export const GEMINI_AGENT_ROLE_TIERS: Record<AgentRoleId6, GeminiTaskTier> = {
  arbitrator: 'high',
  substance_critic: 'high',
  builder: 'high',
  architect: 'medium',
  psychometric_critic: 'medium',
  editorial_critic: 'low',
  layout_linter: 'low',
};

/**
 * Ordered model priority chains per task tier:
 * - high:   Helium → Hydrogen → 3.8 Flash → 3.6 Flash → 3.5 Flash → 3.5 Lite → 3.1 Lite
 * - medium: Hydrogen → 3.8 Flash → 3.6 Flash → 3.5 Flash → 3.5 Lite → 3.1 Lite → Helium (protects scarce 20 RPD Helium)
 * - low:    3.5 Lite → 3.1 Lite → 3.5 Flash → 3.6 Flash → 3.8 Flash → Hydrogen (never burns Helium's 20 RPD)
 */
export const GEMINI_TIER_MODEL_CHAINS: Record<GeminiTaskTier, readonly GeminiCoreModelId[]> = {
  high: [
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
  ],
  medium: [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-helium',
  ],
  low: [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash',
    'gemini-3.6-flash',
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
  ],
};

/**
 * Default heterogeneous 6-slot Gemini model assignment matching SIX_AGENT_ROLES:
 * 1 Arsitek (medium)      → gemini-4-hydrogen
 * 2 Builder (high)        → gemini-helium
 * 3 Kritikus Ilmu (high)  → gemini-helium
 * 4 Psikometrik (medium)  → gemini-3.8-flash
 * 5 Editor Visual (low)   → gemini-3.5-flash-lite
 * 6 Arbitrator (high)     → gemini-helium
 */
export const GEMINI_DEFAULT_SLOT_MODELS: Record<number, GeminiCoreModelId> = {
  1: 'gemini-4-hydrogen',
  2: 'gemini-helium',
  3: 'gemini-helium',
  4: 'gemini-3.8-flash',
  5: 'gemini-3.5-flash-lite',
  6: 'gemini-helium',
};

export type GeminiBucketCircuitState = 'closed' | 'open' | 'half_open' | 'daily_exhausted';
export type GeminiRateLimitKind = 'rpd' | 'rpm_tpm' | 'transient' | 'invalid' | null;

export interface GeminiBucketSnapshot {
  slotIndex: number;
  modelId: GeminiCoreModelId;
  state: GeminiBucketCircuitState;
  rpmUsed: number;
  rpmLimit: number;
  tpmUsed: number;
  tpmLimit: number;
  rpdUsed: number;
  rpdLimit: number;
  inFlight: number;
  probeInFlight: boolean;
  cooldownRemainingMs: number;
  consecutiveRateLimits: number;
  lastUsedAt: number;
  lastSuccessAt: number;
  lastFailureAt: number;
  lastError?: string;
}

export interface GeminiPlannedAttempt {
  slot: ApiKeySlot;
  modelId: string;
  tier: GeminiTaskTier;
  isProbe: boolean;
  isDowngrade: boolean;
  reason: string;
}

export interface GeminiModelPoolSummary {
  spec: GeminiModelQuotaSpec;
  accountCount: number;
  readyAccounts: number;
  probingAccounts: number;
  coolingAccounts: number;
  dailyExhaustedAccounts: number;
  totalRpmUsed: number;
  totalRpmLimit: number;
  totalTpmUsed: number;
  totalTpmLimit: number;
  totalRpdUsed: number;
  totalRpdLimit: number;
  buckets: GeminiBucketSnapshot[];
}

interface BucketRuntime {
  timestamps: number[];
  tokenEvents: Array<{ at: number; tokens: number }>;
  inFlight: number;
  probeInFlight: boolean;
  cooldownUntil: number;
  dailyExhaustedDate: string | null;
  consecutiveRateLimits: number;
  lastUsedAt: number;
  lastSuccessAt: number;
  lastFailureAt: number;
  lastError?: string;
}

interface PersistedDailyEntry {
  date: string;
  count: number;
  exhausted?: boolean;
}

type PersistedDailyStore = Record<string, PersistedDailyEntry>;

const WINDOW_MS = 60_000;
const BASE_RPM_COOLDOWN_MS = 65_000;
const MAX_COOLDOWN_MS = 300_000;
const TRANSIENT_COOLDOWN_MS = 25_000;

const bucketStates = new Map<string, BucketRuntime>();
let dailyStoreCache: PersistedDailyStore | null = null;

export function isGemmaModel(modelId: string): boolean {
  return /\bgemma/i.test((modelId || '').trim());
}

export function normalizeGeminiCoreModel(modelId: string): GeminiCoreModelId | null {
  const clean = (modelId || '').trim().replace(/^models\//i, '').toLowerCase();
  if (clean === 'gemini-helium' || clean === 'gemini-4-helium') return 'gemini-helium';
  if (clean === 'gemini-4-hydrogen' || clean === 'gemini-hydrogen') return 'gemini-4-hydrogen';
  if (clean === 'gemini-3.8-flash' || clean === 'gemini-3.8-flash-preview') return 'gemini-3.8-flash';
  if (clean === 'gemini-3.6-flash' || clean === 'gemini-3.6-flash-preview') return 'gemini-3.6-flash';
  if (clean === 'gemini-3.5-flash' || clean === 'gemini-3.5-flash-preview') return 'gemini-3.5-flash';
  if (clean === 'gemini-3.5-flash-lite' || clean === 'gemini-flash-lite') return 'gemini-3.5-flash-lite';
  if (clean === 'gemini-3.1-flash-lite' || clean === 'gemini-3.1-flash-lite-preview') {
    return 'gemini-3.1-flash-lite';
  }
  return null;
}

export function isGeminiCoreModel(modelId: string): modelId is GeminiCoreModelId {
  return normalizeGeminiCoreModel(modelId) !== null &&
    (GEMINI_PRIORITY_MODELS as readonly string[]).includes(
      (modelId || '').trim().replace(/^models\//i, '').toLowerCase()
    );
}

/**
 * Resolves any requested model ID for Google AI Studio, translating Coarena/Groq/retired Gemma IDs
 * safely onto GEMINI_DEFAULT_MODEL while keeping valid AI Studio models intact.
 */
export function resolveGeminiModelId(requestedModel: string): string {
  const clean = (requestedModel || '').trim().replace(/^models\//i, '');
  if (!clean) return GEMINI_DEFAULT_MODEL;
  const lower = clean.toLowerCase();
  if (
    lower === 'gemini-3-8-flash' ||
    lower === 'gpt-6-luna' ||
    lower.includes('deepseek') ||
    lower.includes('gpt-oss') ||
    lower.includes('qwen') ||
    lower.includes('llama') ||
    lower.includes('gemma')
  ) {
    return GEMINI_DEFAULT_MODEL;
  }
  const normalizedCore = normalizeGeminiCoreModel(clean);
  if (normalizedCore) return normalizedCore;
  return clean;
}

/**
 * Chooses a safe thinking_level per Google AI Studio model:
 * - Models supporting minimal thinking (`helium`, `3.6-flash`, `3.5-flash`, `3.5-flash-lite`, `3.1-flash-lite`)
 *   use `'minimal'` when `reasoningMode === 'disabled'` and `'low'` when `reasoningMode === 'low'`.
 * - `gemini-4-hydrogen` and `gemini-3.8-flash` reject `'minimal'` with HTTP 400, so their safest floor is `'low'`.
 */
export function resolveGeminiThinkingLevel(
  modelId: string,
  reasoningMode: 'disabled' | 'low' | 'default' | undefined
): 'minimal' | 'low' | 'medium' | 'high' | undefined {
  if (!reasoningMode || reasoningMode === 'default') {
    return undefined;
  }
  const core = normalizeGeminiCoreModel(modelId);
  if (core) {
    const spec = GEMINI_MODEL_QUOTAS[core];
    if (spec.supportsMinimalThinking) {
      return reasoningMode === 'disabled' ? 'minimal' : 'low';
    }
    return 'low';
  }
  return undefined;
}

/**
 * Non-reversible 32-bit FNV-1a key fingerprint so persisted quota buckets
 * reset automatically if the user swaps a different API key into the same slot,
 * without ever writing the raw API key to localStorage.
 */
export function hashKeyFingerprint(apiKey: string): string {
  const clean = (apiKey || '').trim();
  if (!clean) return 'empty';
  let hash = 0x811c9dc5;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function makeBucketKey(slotIndex: number, apiKey: string, modelId: string): string {
  const cleanModel = modelId.trim().replace(/^models\//i, '').toLowerCase();
  return `${slotIndex}::${hashKeyFingerprint(apiKey)}::${cleanModel}`;
}

function readDailyStore(today: string): PersistedDailyStore {
  if (dailyStoreCache === null) {
    dailyStoreCache = {};
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(GEMINI_QUOTA_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            for (const [k, v] of Object.entries(parsed)) {
              if (!v || typeof v !== 'object') continue;
              const rec = v as { date?: unknown; count?: unknown; exhausted?: unknown };
              if (typeof rec.date === 'string' && typeof rec.count === 'number' && rec.count >= 0) {
                dailyStoreCache[k] = {
                  date: rec.date,
                  count: Math.floor(rec.count),
                  ...(rec.exhausted === true ? { exhausted: true } : {}),
                };
              }
            }
          }
        }
      } catch {
        dailyStoreCache = {};
      }
    }
  }

  let pruned = false;
  for (const key of Object.keys(dailyStoreCache)) {
    if (dailyStoreCache[key].date !== today) {
      delete dailyStoreCache[key];
      pruned = true;
    }
  }
  if (pruned) {
    persistDailyStore(dailyStoreCache);
  }
  return dailyStoreCache;
}

function persistDailyStore(store: PersistedDailyStore): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (Object.keys(store).length === 0) {
      localStorage.removeItem(GEMINI_QUOTA_STORAGE_KEY);
    } else {
      localStorage.setItem(GEMINI_QUOTA_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

function getOrCreateRuntime(bucketKey: string, nowMs: number): BucketRuntime {
  let rt = bucketStates.get(bucketKey);
  if (!rt) {
    rt = {
      timestamps: [],
      tokenEvents: [],
      inFlight: 0,
      probeInFlight: false,
      cooldownUntil: 0,
      dailyExhaustedDate: null,
      consecutiveRateLimits: 0,
      lastUsedAt: 0,
      lastSuccessAt: 0,
      lastFailureAt: 0,
    };
    bucketStates.set(bucketKey, rt);
  }
  const cutoff = nowMs - WINDOW_MS;
  if (rt.timestamps.length > 0 && rt.timestamps[0] <= cutoff) {
    rt.timestamps = rt.timestamps.filter((ts) => ts > cutoff);
  }
  if (rt.tokenEvents.length > 0 && rt.tokenEvents[0].at <= cutoff) {
    rt.tokenEvents = rt.tokenEvents.filter((ev) => ev.at > cutoff);
  }
  return rt;
}

function getDailyEntry(bucketKey: string, nowMs: number): PersistedDailyEntry {
  const today = getLocalDateKey(nowMs);
  const store = readDailyStore(today);
  const rec = store[bucketKey];
  if (!rec || rec.date !== today) {
    return { date: today, count: 0 };
  }
  return rec;
}

function updateDailyEntry(
  bucketKey: string,
  nowMs: number,
  updater: (prev: PersistedDailyEntry) => PersistedDailyEntry
): PersistedDailyEntry {
  const today = getLocalDateKey(nowMs);
  const store = readDailyStore(today);
  const prev = store[bucketKey] && store[bucketKey].date === today
    ? store[bucketKey]
    : { date: today, count: 0 };
  const next = updater(prev);
  store[bucketKey] = next;
  persistDailyStore(store);
  return next;
}

export function getGeminiRoleTier(params: {
  agentRole?: AgentRoleId6;
  taskTier?: GeminiTaskTier;
  preferLightweight?: boolean;
}): GeminiTaskTier {
  if (params.taskTier) return params.taskTier;
  if (params.agentRole && GEMINI_AGENT_ROLE_TIERS[params.agentRole]) {
    return GEMINI_AGENT_ROLE_TIERS[params.agentRole];
  }
  if (params.preferLightweight) return 'low';
  return 'medium';
}

export function getGeminiModelChainForRole(params: {
  agentRole?: AgentRoleId6;
  taskTier?: GeminiTaskTier;
  preferLightweight?: boolean;
  explicitOverride?: string;
}): GeminiCoreModelId[] {
  const tier = getGeminiRoleTier(params);
  const baseChain = [...GEMINI_TIER_MODEL_CHAINS[tier]];
  const normalizedOverride = params.explicitOverride
    ? normalizeGeminiCoreModel(params.explicitOverride)
    : null;

  if (normalizedOverride && !isGemmaModel(normalizedOverride)) {
    return [normalizedOverride, ...baseChain.filter((m) => m !== normalizedOverride)];
  }
  return baseChain;
}

/**
 * Rough token estimate (~4 chars/token + overhead) used to guard against 250K TPM spikes.
 */
export function estimateMessageTokens(
  messages: Array<{ content: unknown }>,
  expectedMaxOutputTokens = 1024
): number {
  let chars = 0;
  for (const msg of messages) {
    if (typeof msg.content === 'string') {
      chars += msg.content.length;
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part && typeof part === 'object') {
          const p = part as { type?: string; text?: string };
          if (p.type === 'text' && typeof p.text === 'string') {
            chars += p.text.length;
          } else if (p.type === 'image_url') {
            chars += 2400; // ~600 tokens heuristic per image
          }
        }
      }
    }
  }
  return Math.max(32, Math.ceil(chars / 4) + Math.min(8000, Math.round(expectedMaxOutputTokens * 0.6)));
}

/**
 * Distinguishes daily RPD exhaustion from minute-level RPM/TPM limits, auth errors, or transient 5xx.
 */
export function classifyGeminiRateLimit(
  status: number,
  errorMsg: string
): GeminiRateLimitKind {
  const lower = (errorMsg || '').toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized')
  ) {
    return 'invalid';
  }

  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    if (
      lower.includes('perday') ||
      lower.includes('per day') ||
      lower.includes('requests per day') ||
      lower.includes('daily quota') ||
      lower.includes('daily limit') ||
      lower.includes('generaterequestsperday') ||
      /\brpd\b/.test(lower)
    ) {
      return 'rpd';
    }
    return 'rpm_tpm';
  }

  if (
    status === 408 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('timeout')
  ) {
    return 'transient';
  }

  return null;
}

export function getGeminiBucketSnapshot(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey'>,
  modelId: GeminiCoreModelId,
  nowMs = Date.now()
): GeminiBucketSnapshot {
  const spec = GEMINI_MODEL_QUOTAS[modelId];
  const key = makeBucketKey(slot.slotIndex, slot.apiKey, modelId);
  const rt = getOrCreateRuntime(key, nowMs);
  const daily = getDailyEntry(key, nowMs);
  const today = getLocalDateKey(nowMs);
  const tpmUsed = rt.tokenEvents.reduce((sum, ev) => sum + ev.tokens, 0);

  const isDailyExhausted =
    daily.exhausted === true || rt.dailyExhaustedDate === today || daily.count >= spec.rpd;

  let state: GeminiBucketCircuitState = 'closed';
  let cooldownRemainingMs = 0;

  if (isDailyExhausted) {
    state = 'daily_exhausted';
  } else if (rt.cooldownUntil > nowMs) {
    state = 'open';
    cooldownRemainingMs = rt.cooldownUntil - nowMs;
  } else if (rt.cooldownUntil > 0 && rt.cooldownUntil <= nowMs) {
    // Cooldown expired → automatically eligible for a single-flight recovery probe!
    state = 'half_open';
  } else if (rt.timestamps.length >= spec.rpm) {
    state = 'open';
    const oldest = rt.timestamps[0];
    cooldownRemainingMs = Math.max(1, oldest + WINDOW_MS - nowMs);
  } else if (tpmUsed >= spec.tpm) {
    state = 'open';
    const oldestTok = rt.tokenEvents[0];
    cooldownRemainingMs = oldestTok ? Math.max(1, oldestTok.at + WINDOW_MS - nowMs) : 10_000;
  }

  return {
    slotIndex: slot.slotIndex,
    modelId,
    state,
    rpmUsed: rt.timestamps.length,
    rpmLimit: spec.rpm,
    tpmUsed,
    tpmLimit: spec.tpm,
    rpdUsed: daily.count,
    rpdLimit: spec.rpd,
    inFlight: rt.inFlight,
    probeInFlight: rt.probeInFlight,
    cooldownRemainingMs,
    consecutiveRateLimits: rt.consecutiveRateLimits,
    lastUsedAt: rt.lastUsedAt,
    lastSuccessAt: rt.lastSuccessAt,
    lastFailureAt: rt.lastFailureAt,
    lastError: rt.lastError,
  };
}

/**
 * Reserves a `(slot, model)` lease synchronously so parallel calls cannot double-book RPM/TPM/RPD
 * or stampede a half-open recovery probe.
 */
export function reserveGeminiBucket(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey'>,
  modelId: string,
  estimatedTokens: number,
  nowMs = Date.now()
): { ok: true; isProbe: boolean; release: () => void } | { ok: false; reason: GeminiBucketCircuitState; retryAfterMs: number } {
  const core = normalizeGeminiCoreModel(modelId);
  if (!core) {
    return { ok: true, isProbe: false, release: () => {} };
  }

  const snap = getGeminiBucketSnapshot(slot, core, nowMs);
  const key = makeBucketKey(slot.slotIndex, slot.apiKey, core);
  const rt = getOrCreateRuntime(key, nowMs);

  if (snap.state === 'daily_exhausted') {
    return { ok: false, reason: 'daily_exhausted', retryAfterMs: Infinity };
  }
  if (snap.state === 'open') {
    return { ok: false, reason: 'open', retryAfterMs: snap.cooldownRemainingMs };
  }
  if (snap.state === 'half_open' && rt.probeInFlight) {
    return { ok: false, reason: 'open', retryAfterMs: 5_000 };
  }

  const isProbe = snap.state === 'half_open';
  const safeTokens = Math.max(1, Math.round(estimatedTokens));
  rt.inFlight += 1;
  if (isProbe) {
    rt.probeInFlight = true;
  }
  rt.timestamps.push(nowMs);
  rt.tokenEvents.push({ at: nowMs, tokens: safeTokens });
  rt.lastUsedAt = nowMs;

  updateDailyEntry(key, nowMs, (prev) => ({
    ...prev,
    count: prev.count + 1,
  }));

  let released = false;
  return {
    ok: true,
    isProbe,
    release: () => {
      if (released) return;
      released = true;
      rt.inFlight = Math.max(0, rt.inFlight - 1);
      if (isProbe) {
        rt.probeInFlight = false;
      }
    },
  };
}

/**
 * Records a successful call (closes half-open probe & resets backoff streak).
 */
export function recordGeminiBucketSuccess(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey'>,
  modelId: string,
  nowMs = Date.now()
): void {
  const core = normalizeGeminiCoreModel(modelId);
  if (!core) return;
  const key = makeBucketKey(slot.slotIndex, slot.apiKey, core);
  const rt = getOrCreateRuntime(key, nowMs);
  rt.cooldownUntil = 0;
  rt.consecutiveRateLimits = 0;
  rt.lastSuccessAt = nowMs;
  rt.lastError = undefined;
}

/**
 * Records a failure for an isolated `(slot, model)` pair without affecting other models on the same account.
 */
export function recordGeminiBucketFailure(params: {
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey'>;
  modelId: string;
  kind: GeminiRateLimitKind;
  errorMsg?: string;
  retryAfterSec?: number;
  nowMs?: number;
}): { cooldownMs: number; dailyExhausted: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const core = normalizeGeminiCoreModel(params.modelId);
  if (!core) return { cooldownMs: 0, dailyExhausted: false };

  const key = makeBucketKey(params.slot.slotIndex, params.slot.apiKey, core);
  const rt = getOrCreateRuntime(key, nowMs);
  rt.lastFailureAt = nowMs;
  rt.lastError = params.errorMsg;

  if (params.kind === 'rpd') {
    const today = getLocalDateKey(nowMs);
    const spec = GEMINI_MODEL_QUOTAS[core];
    rt.dailyExhaustedDate = today;
    rt.cooldownUntil = 0;
    updateDailyEntry(key, nowMs, (prev) => ({
      date: today,
      count: Math.max(prev.count, spec.rpd),
      exhausted: true,
    }));
    return { cooldownMs: Infinity, dailyExhausted: true };
  }

  if (params.kind === 'rpm_tpm') {
    rt.consecutiveRateLimits = Math.min(4, rt.consecutiveRateLimits + 1);
    const serverRetryMs =
      typeof params.retryAfterSec === 'number' && Number.isFinite(params.retryAfterSec) && params.retryAfterSec > 0
        ? Math.round(params.retryAfterSec * 1000)
        : 0;
    const backoffMs = Math.min(
      MAX_COOLDOWN_MS,
      Math.max(serverRetryMs, BASE_RPM_COOLDOWN_MS * Math.pow(2, rt.consecutiveRateLimits - 1))
    );
    rt.cooldownUntil = Math.max(rt.cooldownUntil, nowMs + backoffMs);
    return { cooldownMs: backoffMs, dailyExhausted: false };
  }

  if (params.kind === 'transient') {
    rt.cooldownUntil = Math.max(rt.cooldownUntil, nowMs + TRANSIENT_COOLDOWN_MS);
    return { cooldownMs: TRANSIENT_COOLDOWN_MS, dailyExhausted: false };
  }

  return { cooldownMs: 0, dailyExhausted: false };
}

/**
 * Core 2D smart planner for Google AI Studio across N accounts (typically 6) × 3 models:
 *
 * 1. Computes the role's model priority chain (`high`, `medium`, or `low`).
 * 2. For each model in priority order, gathers ALL eligible accounts:
 *    - `closed` (healthy) accounts sorted by remaining RPD headroom, LRU, RPM used, preferred slot tie-break.
 *    - `half_open` (cooldown expired) accounts eligible for a single-flight recovery probe.
 * 3. Exhausts all healthy/probing accounts on the highest-priority model BEFORE stepping down
 *    to the next model tier so critical roles always get `gemini-helium` while capacity exists.
 */
export function planGeminiAttempts(params: {
  geminiSlots: ApiKeySlot[];
  preferredSlotIndex?: number;
  agentRole?: AgentRoleId6;
  taskTier?: GeminiTaskTier;
  preferLightweight?: boolean;
  explicitModelOverride?: string;
  estimatedTokens?: number;
  nowMs?: number;
}): {
  tier: GeminiTaskTier;
  modelChain: GeminiCoreModelId[];
  attempts: GeminiPlannedAttempt[];
  soonestRetryMs: number | null;
  allDailyExhausted: boolean;
} {
  const nowMs = params.nowMs ?? Date.now();
  const tier = getGeminiRoleTier(params);
  const modelChain = getGeminiModelChainForRole({
    agentRole: params.agentRole,
    taskTier: params.taskTier,
    preferLightweight: params.preferLightweight,
    explicitOverride: params.explicitModelOverride,
  });

  const validSlots = params.geminiSlots.filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
  );
  const estTokens = Math.max(0, params.estimatedTokens ?? 0);

  const attempts: GeminiPlannedAttempt[] = [];
  let soonestRetryMs: number | null = null;
  let eligibleBucketCount = 0;
  let dailyExhaustedCount = 0;

  for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
    const modelId = modelChain[mIdx];
    const spec = GEMINI_MODEL_QUOTAS[modelId];
    const isDowngrade = mIdx > 0;

    const candidates: Array<{
      slot: ApiKeySlot;
      snap: GeminiBucketSnapshot;
      isProbe: boolean;
      rpdRemainingRatio: number;
    }> = [];

    for (const slot of validSlots) {
      eligibleBucketCount++;
      const snap = getGeminiBucketSnapshot(slot, modelId, nowMs);

      if (snap.state === 'daily_exhausted') {
        dailyExhaustedCount++;
        continue;
      }

      if (snap.state === 'open') {
        if (snap.cooldownRemainingMs > 0 && (soonestRetryMs === null || snap.cooldownRemainingMs < soonestRetryMs)) {
          soonestRetryMs = snap.cooldownRemainingMs;
        }
        continue;
      }

      if (snap.state === 'half_open' && snap.probeInFlight) {
        if (soonestRetryMs === null || 5_000 < soonestRetryMs) {
          soonestRetryMs = 5_000;
        }
        continue;
      }

      if (estTokens > 0 && snap.tpmUsed + estTokens > spec.tpm && snap.tpmUsed > 0) {
        const wait = Math.max(5_000, snap.cooldownRemainingMs || 15_000);
        if (soonestRetryMs === null || wait < soonestRetryMs) {
          soonestRetryMs = wait;
        }
        continue;
      }

      candidates.push({
        slot,
        snap,
        isProbe: snap.state === 'half_open',
        rpdRemainingRatio: (spec.rpd - snap.rpdUsed) / spec.rpd,
      });
    }

    // Balance load across all 6 accounts on the same priority model:
    // 1. Healthy (`closed`) before `half_open` probe (or probe immediately if no closed slot exists on this model)
    // 2. Lowest in-flight count
    // 3. Highest remaining RPD ratio (protects accounts close to their daily cap)
    // 4. Least recently used (even RPM spacing across accounts!)
    // 5. Preferred slot tie-breaker
    candidates.sort((a, b) => {
      if (a.isProbe !== b.isProbe) return a.isProbe ? 1 : -1;
      if (a.snap.inFlight !== b.snap.inFlight) return a.snap.inFlight - b.snap.inFlight;
      if (Math.abs(b.rpdRemainingRatio - a.rpdRemainingRatio) >= 0.15) {
        return b.rpdRemainingRatio - a.rpdRemainingRatio;
      }
      if (a.snap.rpmUsed !== b.snap.rpmUsed) return a.snap.rpmUsed - b.snap.rpmUsed;
      if (a.snap.lastUsedAt !== b.snap.lastUsedAt) return a.snap.lastUsedAt - b.snap.lastUsedAt;
      if (params.preferredSlotIndex) {
        if (a.slot.slotIndex === params.preferredSlotIndex && b.slot.slotIndex !== params.preferredSlotIndex) return -1;
        if (b.slot.slotIndex === params.preferredSlotIndex && a.slot.slotIndex !== params.preferredSlotIndex) return 1;
      }
      return a.slot.slotIndex - b.slot.slotIndex;
    });

    for (const c of candidates) {
      attempts.push({
        slot: c.slot,
        modelId,
        tier,
        isProbe: c.isProbe,
        isDowngrade,
        reason: c.isProbe
          ? `Uji pemulihan otomatis ${spec.shortName} (Slot ${c.slot.slotIndex})`
          : isDowngrade
          ? `Fallback model → ${spec.shortName} (Slot ${c.slot.slotIndex})`
          : `Prioritas utama ${spec.shortName} (Slot ${c.slot.slotIndex})`,
      });
    }
  }

  return {
    tier,
    modelChain,
    attempts,
    soonestRetryMs,
    allDailyExhausted: eligibleBucketCount > 0 && dailyExhaustedCount === eligibleBucketCount,
  };
}

/**
 * Aggregated live dashboard snapshot across all configured Gemini API keys × 3 priority models.
 */
export function getGeminiPoolSnapshot(
  slots: ApiKeySlot[],
  nowMs = Date.now()
): {
  activeAccounts: number;
  models: GeminiModelPoolSummary[];
  combinedRpmLimit: number;
  combinedTpmLimit: number;
  combinedRpdLimit: number;
  combinedRpdUsed: number;
} {
  const geminiSlots = slots.filter((s) => {
    const trimmed = (s.apiKey || '').trim();
    const isGemini =
      trimmed.startsWith('AQ.') ||
      trimmed.startsWith('AIza') ||
      (s.provider === 'gemini' && trimmed.length > 0);
    return isGemini && s.status !== 'invalid';
  });

  const models: GeminiModelPoolSummary[] = GEMINI_PRIORITY_MODELS.map((modelId) => {
    const spec = GEMINI_MODEL_QUOTAS[modelId];
    const buckets = geminiSlots.map((slot) => getGeminiBucketSnapshot(slot, modelId, nowMs));

    let readyAccounts = 0;
    let probingAccounts = 0;
    let coolingAccounts = 0;
    let dailyExhaustedAccounts = 0;
    let totalRpmUsed = 0;
    let totalTpmUsed = 0;
    let totalRpdUsed = 0;

    for (const b of buckets) {
      totalRpmUsed += b.rpmUsed;
      totalTpmUsed += b.tpmUsed;
      totalRpdUsed += b.rpdUsed;
      if (b.state === 'closed') readyAccounts++;
      else if (b.state === 'half_open') probingAccounts++;
      else if (b.state === 'daily_exhausted') dailyExhaustedAccounts++;
      else coolingAccounts++;
    }

    const accountCount = geminiSlots.length;
    return {
      spec,
      accountCount,
      readyAccounts,
      probingAccounts,
      coolingAccounts,
      dailyExhaustedAccounts,
      totalRpmUsed,
      totalRpmLimit: accountCount * spec.rpm,
      totalTpmUsed,
      totalTpmLimit: accountCount * spec.tpm,
      totalRpdUsed,
      totalRpdLimit: accountCount * spec.rpd,
      buckets,
    };
  });

  return {
    activeAccounts: geminiSlots.length,
    models,
    combinedRpmLimit: models.reduce((s, m) => s + m.totalRpmLimit, 0),
    combinedTpmLimit: models.reduce((s, m) => s + m.totalTpmLimit, 0),
    combinedRpdLimit: models.reduce((s, m) => s + m.totalRpdLimit, 0),
    combinedRpdUsed: models.reduce((s, m) => s + m.totalRpdUsed, 0),
  };
}

export function clearAllGeminiRouterState(options?: { keepStorage?: boolean }): void {
  bucketStates.clear();
  dailyStoreCache = null;
  if (!options?.keepStorage && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(GEMINI_QUOTA_STORAGE_KEY);
    } catch {
      // Ignore storage failures
    }
  }
}

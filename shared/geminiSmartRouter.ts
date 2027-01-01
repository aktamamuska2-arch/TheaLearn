import type {
  AgentRoleId6,
  ApiKeySlot,
  GeminiArtifactType,
  GeminiRequestLifecycleStatus,
  GeminiRequestTrace,
} from '../src/types.ts';
import {
  extractNormalizedUsage,
  getPacificDateKey,
  getPacificQuotaWindowInfo,
  type NormalizedTokenUsage,
  type PacificQuotaWindowInfo,
  type TokenMetadataSource,
} from './geminiQuotaTime.ts';

export const GEMINI_QUOTA_STORAGE_KEY = 'thealearn_gemini_quota_v1';
export const GEMINI_CAPABILITY_STORAGE_KEY = 'thealearn_gemini_capabilities_v1';
export const GEMINI_CAPABILITY_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_TRACE_ENTRIES = 400;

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

export type QuotaPolicyProvenance =
  | 'configured_baseline'
  | 'provider_verified'
  | 'unknown_conservative';

export interface GeminiQuotaPolicy {
  rpm: number;
  tpm: number;
  rpd: number;
  quotaProvenance: QuotaPolicyProvenance;
}

export const UNKNOWN_GEMINI_MODEL_POLICY: GeminiQuotaPolicy = {
  rpm: 2,
  tpm: 120_000,
  rpd: 10,
  quotaProvenance: 'unknown_conservative',
};

export interface GeminiModelQuotaSpec {
  id: GeminiCoreModelId;
  displayName: string;
  shortName: string;
  priorityRank: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  rpm: number;
  tpm: number;
  rpd: number;
  quotaProvenance: QuotaPolicyProvenance;
  dailyMaintenanceFit: 'avoid' | 'limited' | 'optimal';
  tierLabelId: string;
  tierLabelEn: string;
  supportsMinimalThinking: boolean;
}

/**
 * Baseline free-tier quota specs (configurable assumption per project — verify against Google AI Studio).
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
    quotaProvenance: 'configured_baseline',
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
    quotaProvenance: 'configured_baseline',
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
    quotaProvenance: 'configured_baseline',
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
    quotaProvenance: 'configured_baseline',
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
    quotaProvenance: 'configured_baseline',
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
    quotaProvenance: 'configured_baseline',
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
    quotaProvenance: 'configured_baseline',
    dailyMaintenanceFit: 'optimal',
    tierLabelId: 'P7 · Paling Ringan & Fallback Akhir',
    tierLabelEn: 'P7 · Lightest & Final Fallback',
    supportsMinimalThinking: true,
  },
};

export function getGeminiQuotaPolicy(modelId: string): GeminiQuotaPolicy {
  const core = normalizeGeminiCoreModel(modelId);
  if (core) {
    const spec = GEMINI_MODEL_QUOTAS[core];
    return {
      rpm: spec.rpm,
      tpm: spec.tpm,
      rpd: spec.rpd,
      quotaProvenance: spec.quotaProvenance,
    };
  }
  return UNKNOWN_GEMINI_MODEL_POLICY;
}

export const GEMINI_AGENT_ROLE_TIERS: Record<AgentRoleId6, GeminiTaskTier> = {
  arbitrator: 'high',
  substance_critic: 'high',
  builder: 'high',
  architect: 'medium',
  psychometric_critic: 'medium',
  editorial_critic: 'low',
  layout_linter: 'low',
};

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

export type GeminiLeaseOutcome =
  | 'success'
  | 'failed'
  | 'aborted_before_dispatch'
  | 'aborted_after_dispatch'
  | 'uncertain';

export interface GeminiLifecycleCounters {
  reserved: number;
  dispatched: number;
  succeeded: number;
  failed: number;
  aborted: number;
  uncertain: number;
}

export interface GeminiBucketSnapshot {
  slotIndex: number;
  projectId: string;
  projectAssigned: boolean;
  bucketKey: string;
  modelId: string;
  state: GeminiBucketCircuitState;
  rpmUsed: number;
  rpmPending: number;
  rpmLimit: number;
  /** Rolling 60s input+estimated tokens (admission metric, NOT mixed with expected output). */
  tpmUsed: number;
  inputTpmEstimated: number;
  inputTpmActual: number;
  outputTpmActual: number;
  thinkingTpmActual: number;
  cachedInputTpmActual: number;
  totalTpmActual: number;
  hasActualUsageMetadata: boolean;
  tpmLimit: number;
  rpdUsed: number;
  rpdLimit: number;
  quotaDay: string;
  nextResetAt: number;
  remainingResetMs: number;
  lifecycle: GeminiLifecycleCounters;
  inFlight: number;
  probeInFlight: boolean;
  cooldownRemainingMs: number;
  consecutiveRateLimits: number;
  lastUsedAt: number;
  lastSuccessAt: number;
  lastFailureAt: number;
  avgLatencyMs: number;
  lastError?: string;
}

export interface GeminiPlannedAttempt {
  slot: ApiKeySlot;
  projectId: string;
  projectAssigned: boolean;
  bucketKey: string;
  modelId: string;
  tier: GeminiTaskTier;
  isProbe: boolean;
  isDowngrade: boolean;
  reason: string;
}

export interface GeminiModelPoolSummary {
  spec: GeminiModelQuotaSpec;
  accountCount: number;
  distinctProjectCount: number;
  readyAccounts: number;
  probingAccounts: number;
  coolingAccounts: number;
  dailyExhaustedAccounts: number;
  unavailableAccounts: number;
  totalRpmUsed: number;
  totalRpmLimit: number;
  totalTpmUsed: number;
  totalInputTpmActual: number;
  totalOutputTpmActual: number;
  totalThinkingTpmActual: number;
  totalTpmLimit: number;
  totalRpdUsed: number;
  totalRpdLimit: number;
  buckets: GeminiBucketSnapshot[];
}

export interface ProjectModelCapability {
  projectId: string;
  modelId: string;
  available: boolean;
  supportsGenerateContent: boolean;
  disabledReason?: string;
  lastAuthError?: string;
  lastCheckedAt: number;
  configuredRpm?: number;
  configuredTpm?: number;
  configuredRpd?: number;
}

export interface GeminiOperationSummary {
  operationId: string;
  artifactType: GeminiArtifactType;
  startedAt: number;
  lastUpdatedAt: number;
  requestCount: number;
  dispatchedCount: number;
  succeededCount: number;
  failedCount: number;
  abortedCount: number;
  uncertainCount: number;
  retries: number;
  totalLatencyMs: number;
  inputEstimated: number;
  inputActual: number;
  outputActual: number;
  thinkingActual: number;
  modelsUsed: string[];
  projectsUsed: string[];
}

export interface GeminiTelemetrySummary {
  totalReserved: number;
  totalDispatched: number;
  totalSucceeded: number;
  totalFailed: number;
  totalAborted: number;
  totalUncertain: number;
  retryCount: number;
  retryRate: number;
  avgLatencyMs: number;
  inputEstimated: number;
  inputActual: number;
  outputActual: number;
  thinkingActual: number;
  cachedInputActual: number;
  totalActual: number;
  providerUsageCount: number;
  estimatedUsageCount: number;
  byArtifact: Record<string, number>;
  byModel: Record<string, number>;
  byProject: Record<string, number>;
  recentTraces: GeminiRequestTrace[];
  operations: GeminiOperationSummary[];
}

export interface GeminiReserveSuccess {
  ok: true;
  leaseId: string;
  bucketKey: string;
  projectId: string;
  isProbe: boolean;
  markDispatched: (atMs?: number) => void;
  settle: (outcome: GeminiLeaseOutcome, usage?: unknown, nowMs?: number) => void;
  release: () => void;
}

export type GeminiReserveResult =
  | GeminiReserveSuccess
  | {
      ok: false;
      reason: GeminiBucketCircuitState | 'unavailable' | 'tpm_limit';
      retryAfterMs: number;
    };

interface TokenEvent {
  leaseId: string;
  at: number;
  inputEstimated: number;
  inputActual?: number;
  outputActual?: number;
  thinkingActual?: number;
  cachedInputActual?: number;
  totalActual?: number;
  metadataSource: TokenMetadataSource;
}

interface PendingReservation {
  leaseId: string;
  at: number;
  inputEstimated: number;
  dispatched: boolean;
  settled: boolean;
}

interface BucketRuntime {
  dispatchedTimestamps: number[];
  tokenEvents: TokenEvent[];
  pendingReservations: Map<string, PendingReservation>;
  lifecycle: GeminiLifecycleCounters;
  latencySamples: number[];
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
  succeeded?: number;
  failed?: number;
  aborted?: number;
  uncertain?: number;
  inputActual?: number;
  outputActual?: number;
  thinkingActual?: number;
}

type PersistedDailyStore = Record<string, PersistedDailyEntry>;

const WINDOW_MS = 60_000;
const BASE_RPM_COOLDOWN_MS = 65_000;
const MAX_COOLDOWN_MS = 300_000;
const TRANSIENT_COOLDOWN_MS = 25_000;
const MAX_LATENCY_SAMPLES = 20;

const bucketStates = new Map<string, BucketRuntime>();
const capabilityRegistry = new Map<string, ProjectModelCapability>();
const requestTraces: GeminiRequestTrace[] = [];
let dailyStoreCache: PersistedDailyStore | null = null;
let leaseSeq = 1;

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
  return (
    normalizeGeminiCoreModel(modelId) !== null &&
    (GEMINI_PRIORITY_MODELS as readonly string[]).includes(
      (modelId || '').trim().replace(/^models\//i, '').toLowerCase()
    )
  );
}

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

export function resolveGeminiThinkingSummaries(
  reasoningMode: 'disabled' | 'low' | 'default' | undefined,
  requestedSummaries?: boolean
): 'auto' | undefined {
  if (requestedSummaries === false) {
    return undefined;
  }
  if (reasoningMode === 'disabled' && requestedSummaries !== true) {
    return undefined;
  }
  return 'auto';
}

export function buildGeminiGenerationConfig(params: {
  modelId: string;
  reasoningMode?: 'disabled' | 'low' | 'default';
  thinkingSummaries?: boolean;
  useThinkingLevel?: boolean;
  useThinkingSummaries?: boolean;
}): {
  thinking_level?: 'minimal' | 'low' | 'medium' | 'high';
  thinking_summaries?: 'auto';
} | undefined {
  const thinkingLevel =
    params.useThinkingLevel !== false
      ? resolveGeminiThinkingLevel(params.modelId, params.reasoningMode)
      : undefined;
  const thinkingSummaries =
    params.useThinkingSummaries !== false
      ? resolveGeminiThinkingSummaries(params.reasoningMode, params.thinkingSummaries)
      : undefined;

  if (!thinkingLevel && !thinkingSummaries) {
    return undefined;
  }
  return {
    ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
    ...(thinkingSummaries ? { thinking_summaries: thinkingSummaries } : {}),
  };
}

export interface GeminiInteractionLike {
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
    summary?: Array<{ type?: string; text?: string }>;
  }>;
}

export function extractGeminiInteractionOutputs(interaction: GeminiInteractionLike): {
  content: string;
  thinking: string;
} {
  let content = typeof interaction.output_text === 'string' ? interaction.output_text : '';
  const thinkingChunks: string[] = [];
  const stepTextChunks: string[] = [];

  if (Array.isArray(interaction.steps)) {
    for (const step of interaction.steps) {
      if (step?.type === 'thought') {
        const sourceParts = Array.isArray(step.summary) && step.summary.length > 0
          ? step.summary
          : Array.isArray(step.content)
          ? step.content
          : [];
        const txt = sourceParts
          .filter((c) => (!c?.type || c.type === 'text') && typeof c?.text === 'string')
          .map((c) => c.text)
          .join('');
        if (txt) thinkingChunks.push(txt);
      } else if (step?.type === 'model_output' && Array.isArray(step.content)) {
        const txt = step.content
          .filter((c) => c?.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text)
          .join('');
        if (txt) stepTextChunks.push(txt);
      }
    }
  }

  if (!content && stepTextChunks.length > 0) {
    content = stepTextChunks.join('');
  }

  return {
    content,
    thinking: thinkingChunks.join('\n').trim(),
  };
}

export function extractGeminiThoughtDelta(delta: {
  type?: string;
  text?: string;
  content?: { type?: string; text?: string } | Array<{ type?: string; text?: string }>;
}): string {
  if (!delta || delta.type !== 'thought_summary') return '';
  if (typeof delta.text === 'string' && delta.text) {
    return delta.text;
  }
  if (Array.isArray(delta.content)) {
    return delta.content
      .filter((c) => (!c?.type || c.type === 'text') && typeof c?.text === 'string')
      .map((c) => c.text)
      .join('');
  }
  if (
    delta.content &&
    typeof delta.content === 'object' &&
    (!delta.content.type || delta.content.type === 'text') &&
    typeof delta.content.text === 'string'
  ) {
    return delta.content.text;
  }
  return '';
}

/**
 * Non-reversible 32-bit FNV-1a key fingerprint used ONLY as fallback bucket disambiguator
 * when explicit `projectId` has not yet been assigned, never exposing raw API keys.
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

/**
 * Normalizes a non-secret Google Cloud Project ID (lowercase alphanumeric, hyphens, colons, dots).
 * Never derives or guesses a projectId from an API key.
 */
export function normalizeProjectId(raw: string | undefined | null): string {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!clean) return '';
  // Guard against a user accidentally pasting an API key into the projectId field.
  if (clean.startsWith('aq.') || clean.startsWith('aiza') || clean.startsWith('sk-') || clean.startsWith('gsk_')) {
    return '';
  }
  const safe = clean.replace(/[^a-z0-9._:-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return safe.slice(0, 80);
}

/**
 * Returns the explicit project identity for a slot, or an explicit unassigned identifier
 * (so the UI and logs never falsely claim unconfigured slots are independent projects).
 */
export function resolveSlotProjectIdentity(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>
): { projectId: string; projectAssigned: boolean } {
  const explicit = normalizeProjectId(slot.projectId);
  if (explicit) {
    return { projectId: explicit, projectAssigned: true };
  }
  return {
    projectId: `unassigned-slot-${slot.slotIndex}-${hashKeyFingerprint(slot.apiKey)}`,
    projectAssigned: false,
  };
}

/**
 * Project-aware quota bucket key:
 * - Assigned project: `project:<projectId>::<modelId>` (two API keys in one project SHARE a bucket!)
 * - Unassigned slot:  `unassigned:s<slotIndex>:<keyFingerprint>::<modelId>`
 */
export function makeBucketKey(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  modelId: string
): string {
  const cleanModel = modelId.trim().replace(/^models\//i, '').toLowerCase();
  const { projectId, projectAssigned } = resolveSlotProjectIdentity(slot);
  if (projectAssigned) {
    return `project:${projectId}::${cleanModel}`;
  }
  return `unassigned:s${slot.slotIndex}:${hashKeyFingerprint(slot.apiKey)}::${cleanModel}`;
}

export function detectProjectMappingWarnings(slots: ApiKeySlot[]): {
  unassignedSlots: number[];
  sharedProjects: Array<{ projectId: string; slotIndices: number[] }>;
} {
  const unassignedSlots: number[] = [];
  const projectMap = new Map<string, number[]>();

  for (const s of slots) {
    const trimmed = (s.apiKey || '').trim();
    if (!trimmed) continue;
    const isGemini =
      trimmed.startsWith('AQ.') || trimmed.startsWith('AIza') || s.provider === 'gemini';
    if (!isGemini) continue;

    const explicit = normalizeProjectId(s.projectId);
    if (!explicit) {
      unassignedSlots.push(s.slotIndex);
      continue;
    }
    const existing = projectMap.get(explicit) ?? [];
    existing.push(s.slotIndex);
    projectMap.set(explicit, existing);
  }

  const sharedProjects: Array<{ projectId: string; slotIndices: number[] }> = [];
  for (const [projectId, slotIndices] of projectMap.entries()) {
    if (slotIndices.length > 1) {
      sharedProjects.push({ projectId, slotIndices });
    }
  }
  return { unassignedSlots, sharedProjects };
}

function readDailyStore(todayPacific: string): PersistedDailyStore {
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
              const rec = v as Record<string, unknown>;
              if (typeof rec.date === 'string' && typeof rec.count === 'number' && rec.count >= 0) {
                dailyStoreCache[k] = {
                  date: rec.date,
                  count: Math.floor(rec.count),
                  ...(rec.exhausted === true ? { exhausted: true } : {}),
                  ...(typeof rec.succeeded === 'number' ? { succeeded: Math.floor(rec.succeeded) } : {}),
                  ...(typeof rec.failed === 'number' ? { failed: Math.floor(rec.failed) } : {}),
                  ...(typeof rec.aborted === 'number' ? { aborted: Math.floor(rec.aborted) } : {}),
                  ...(typeof rec.uncertain === 'number' ? { uncertain: Math.floor(rec.uncertain) } : {}),
                  ...(typeof rec.inputActual === 'number' ? { inputActual: Math.floor(rec.inputActual) } : {}),
                  ...(typeof rec.outputActual === 'number' ? { outputActual: Math.floor(rec.outputActual) } : {}),
                  ...(typeof rec.thinkingActual === 'number' ? { thinkingActual: Math.floor(rec.thinkingActual) } : {}),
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
    if (dailyStoreCache[key].date !== todayPacific) {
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
      dispatchedTimestamps: [],
      tokenEvents: [],
      pendingReservations: new Map(),
      lifecycle: {
        reserved: 0,
        dispatched: 0,
        succeeded: 0,
        failed: 0,
        aborted: 0,
        uncertain: 0,
      },
      latencySamples: [],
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
  if (rt.dispatchedTimestamps.length > 0 && rt.dispatchedTimestamps[0] <= cutoff) {
    rt.dispatchedTimestamps = rt.dispatchedTimestamps.filter((ts) => ts > cutoff);
  }
  if (rt.tokenEvents.length > 0 && rt.tokenEvents[0].at <= cutoff) {
    rt.tokenEvents = rt.tokenEvents.filter((ev) => ev.at > cutoff);
  }
  for (const [id, pend] of rt.pendingReservations.entries()) {
    if (pend.settled || pend.dispatched || nowMs - pend.at > 5 * 60_000) {
      rt.pendingReservations.delete(id);
    }
  }
  return rt;
}

function getDailyEntry(bucketKey: string, nowMs: number): PersistedDailyEntry {
  const todayPacific = getPacificDateKey(nowMs);
  const store = readDailyStore(todayPacific);
  const rec = store[bucketKey];
  if (!rec || rec.date !== todayPacific) {
    return { date: todayPacific, count: 0 };
  }
  return rec;
}

function updateDailyEntry(
  bucketKey: string,
  nowMs: number,
  updater: (prev: PersistedDailyEntry) => PersistedDailyEntry
): PersistedDailyEntry {
  const todayPacific = getPacificDateKey(nowMs);
  const store = readDailyStore(todayPacific);
  const prev =
    store[bucketKey] && store[bucketKey].date === todayPacific
      ? store[bucketKey]
      : { date: todayPacific, count: 0 };
  const next = updater(prev);
  store[bucketKey] = next;
  persistDailyStore(store);
  return next;
}

// ============================================================================
// Model Capability Registry (per-project availability with TTL cache)
// ============================================================================

function capKey(projectId: string, modelId: string): string {
  return `${projectId}::${modelId.trim().replace(/^models\//i, '').toLowerCase()}`;
}

export function setProjectModelCapabilities(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  availableModelIds: string[],
  nowMs = Date.now()
): void {
  const { projectId } = resolveSlotProjectIdentity(slot);
  const listedSet = new Set(
    availableModelIds.map((m) => m.trim().replace(/^models\//i, '').toLowerCase()).filter(Boolean)
  );
  for (const modelId of GEMINI_PRIORITY_MODELS) {
    const isListed = listedSet.size === 0 || listedSet.has(modelId);
    const key = capKey(projectId, modelId);
    const prev = capabilityRegistry.get(key);
    capabilityRegistry.set(key, {
      projectId,
      modelId,
      available: isListed,
      supportsGenerateContent: isListed,
      disabledReason: isListed ? undefined : 'Tidak muncul di daftar model project saat pengecekan terakhir.',
      lastAuthError: isListed ? undefined : prev?.lastAuthError,
      lastCheckedAt: nowMs,
      configuredRpm: GEMINI_MODEL_QUOTAS[modelId].rpm,
      configuredTpm: GEMINI_MODEL_QUOTAS[modelId].tpm,
      configuredRpd: GEMINI_MODEL_QUOTAS[modelId].rpd,
    });
  }
}

export function markProjectModelUnavailable(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  modelId: string,
  reason: string,
  options?: { isAuthError?: boolean; nowMs?: number }
): void {
  const nowMs = options?.nowMs ?? Date.now();
  const { projectId } = resolveSlotProjectIdentity(slot);
  const cleanModel = normalizeGeminiCoreModel(modelId) || modelId.trim().toLowerCase();
  const core = normalizeGeminiCoreModel(modelId);
  capabilityRegistry.set(capKey(projectId, cleanModel), {
    projectId,
    modelId: cleanModel,
    available: false,
    supportsGenerateContent: false,
    disabledReason: reason.slice(0, 200),
    lastAuthError: options?.isAuthError ? reason.slice(0, 200) : undefined,
    lastCheckedAt: nowMs,
    ...(core
      ? {
          configuredRpm: GEMINI_MODEL_QUOTAS[core].rpm,
          configuredTpm: GEMINI_MODEL_QUOTAS[core].tpm,
          configuredRpd: GEMINI_MODEL_QUOTAS[core].rpd,
        }
      : {}),
  });
}

export function getProjectModelCapability(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  modelId: string,
  nowMs = Date.now()
): ProjectModelCapability | null {
  const { projectId } = resolveSlotProjectIdentity(slot);
  const entry = capabilityRegistry.get(capKey(projectId, modelId));
  if (!entry) return null;
  if (nowMs - entry.lastCheckedAt > GEMINI_CAPABILITY_TTL_MS) {
    return null;
  }
  return entry;
}

export function isModelAvailableForSlot(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  modelId: string,
  nowMs = Date.now()
): { available: boolean; reason?: string } {
  const cap = getProjectModelCapability(slot, modelId, nowMs);
  if (!cap) return { available: true };
  return {
    available: cap.available && cap.supportsGenerateContent,
    reason: cap.disabledReason,
  };
}

export function getCapabilityRegistrySnapshot(nowMs = Date.now()): ProjectModelCapability[] {
  const list: ProjectModelCapability[] = [];
  for (const entry of capabilityRegistry.values()) {
    if (nowMs - entry.lastCheckedAt <= GEMINI_CAPABILITY_TTL_MS) {
      list.push({ ...entry });
    }
  }
  return list;
}

// ============================================================================
// Structured Request Telemetry Store (strictly secret-free)
// ============================================================================

export function recordGeminiRequestTrace(trace: GeminiRequestTrace): void {
  const safeProjectId = normalizeProjectId(trace.projectId) || trace.projectId.replace(/(aq\.|aiza|sk-|gsk_)[a-z0-9._-]+/gi, '[redacted]').slice(0, 80);
  const entry: GeminiRequestTrace = {
    operationId: String(trace.operationId || 'op_default').slice(0, 80),
    requestId: String(trace.requestId || `req_${Date.now()}`).slice(0, 80),
    artifactType: trace.artifactType || 'other',
    projectId: safeProjectId,
    slotIndex: trace.slotIndex,
    modelId: String(trace.modelId || 'unknown').slice(0, 80),
    attemptNumber: Math.max(1, Math.floor(trace.attemptNumber || 1)),
    startedAt: trace.startedAt || Date.now(),
    latencyMs: Math.max(0, Math.round(trace.latencyMs || 0)),
    status: trace.status,
    tokenUsage: {
      ...(trace.tokenUsage?.inputEstimated !== undefined
        ? { inputEstimated: Math.max(0, Math.round(trace.tokenUsage.inputEstimated)) }
        : {}),
      ...(trace.tokenUsage?.inputActual !== undefined
        ? { inputActual: Math.max(0, Math.round(trace.tokenUsage.inputActual)) }
        : {}),
      ...(trace.tokenUsage?.outputActual !== undefined
        ? { outputActual: Math.max(0, Math.round(trace.tokenUsage.outputActual)) }
        : {}),
      ...(trace.tokenUsage?.thinkingActual !== undefined
        ? { thinkingActual: Math.max(0, Math.round(trace.tokenUsage.thinkingActual)) }
        : {}),
      ...(trace.tokenUsage?.cachedInputActual !== undefined
        ? { cachedInputActual: Math.max(0, Math.round(trace.tokenUsage.cachedInputActual)) }
        : {}),
      ...(trace.tokenUsage?.totalActual !== undefined
        ? { totalActual: Math.max(0, Math.round(trace.tokenUsage.totalActual)) }
        : {}),
      metadataSource: trace.tokenUsage?.metadataSource || 'unknown',
    },
    ...(trace.retryReason ? { retryReason: String(trace.retryReason).slice(0, 140) } : {}),
    ...(typeof trace.httpStatus === 'number' ? { httpStatus: trace.httpStatus } : {}),
  };

  requestTraces.push(entry);
  if (requestTraces.length > MAX_TRACE_ENTRIES) {
    requestTraces.splice(0, requestTraces.length - MAX_TRACE_ENTRIES);
  }
}

export function getGeminiRequestTraces(limit = 100): GeminiRequestTrace[] {
  return requestTraces.slice(-Math.max(1, limit));
}

export function getGeminiOperationTraces(): GeminiOperationSummary[] {
  const byOp = new Map<string, GeminiOperationSummary>();
  for (const t of requestTraces) {
    let op = byOp.get(t.operationId);
    if (!op) {
      op = {
        operationId: t.operationId,
        artifactType: t.artifactType,
        startedAt: t.startedAt,
        lastUpdatedAt: t.startedAt,
        requestCount: 0,
        dispatchedCount: 0,
        succeededCount: 0,
        failedCount: 0,
        abortedCount: 0,
        uncertainCount: 0,
        retries: 0,
        totalLatencyMs: 0,
        inputEstimated: 0,
        inputActual: 0,
        outputActual: 0,
        thinkingActual: 0,
        modelsUsed: [],
        projectsUsed: [],
      };
      byOp.set(t.operationId, op);
    }
    op.requestCount += 1;
    op.lastUpdatedAt = Math.max(op.lastUpdatedAt, t.startedAt + t.latencyMs);
    if (t.status !== 'reserved') op.dispatchedCount += 1;
    if (t.status === 'success') op.succeededCount += 1;
    else if (t.status === 'failed') op.failedCount += 1;
    else if (t.status === 'aborted') op.abortedCount += 1;
    else if (t.status === 'uncertain') op.uncertainCount += 1;
    if (t.attemptNumber > 1) op.retries += 1;
    op.totalLatencyMs += t.latencyMs;
    op.inputEstimated += t.tokenUsage.inputEstimated ?? 0;
    op.inputActual += t.tokenUsage.inputActual ?? 0;
    op.outputActual += t.tokenUsage.outputActual ?? 0;
    op.thinkingActual += t.tokenUsage.thinkingActual ?? 0;
    if (!op.modelsUsed.includes(t.modelId)) op.modelsUsed.push(t.modelId);
    if (!op.projectsUsed.includes(t.projectId)) op.projectsUsed.push(t.projectId);
  }
  return Array.from(byOp.values()).sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt);
}

export function getGeminiTelemetrySummary(): GeminiTelemetrySummary {
  let totalReserved = 0;
  let totalDispatched = 0;
  let totalSucceeded = 0;
  let totalFailed = 0;
  let totalAborted = 0;
  let totalUncertain = 0;
  let retryCount = 0;
  let latencySum = 0;
  let latencyCount = 0;
  let inputEstimated = 0;
  let inputActual = 0;
  let outputActual = 0;
  let thinkingActual = 0;
  let cachedInputActual = 0;
  let totalActual = 0;
  let providerUsageCount = 0;
  let estimatedUsageCount = 0;

  const byArtifact: Record<string, number> = {};
  const byModel: Record<string, number> = {};
  const byProject: Record<string, number> = {};

  for (const t of requestTraces) {
    totalReserved += 1;
    if (t.status !== 'reserved') totalDispatched += 1;
    if (t.status === 'success') totalSucceeded += 1;
    else if (t.status === 'failed') totalFailed += 1;
    else if (t.status === 'aborted') totalAborted += 1;
    else if (t.status === 'uncertain') totalUncertain += 1;
    if (t.attemptNumber > 1) retryCount += 1;
    if (t.latencyMs > 0) {
      latencySum += t.latencyMs;
      latencyCount += 1;
    }

    inputEstimated += t.tokenUsage.inputEstimated ?? 0;
    inputActual += t.tokenUsage.inputActual ?? 0;
    outputActual += t.tokenUsage.outputActual ?? 0;
    thinkingActual += t.tokenUsage.thinkingActual ?? 0;
    cachedInputActual += t.tokenUsage.cachedInputActual ?? 0;
    totalActual += t.tokenUsage.totalActual ?? 0;
    if (t.tokenUsage.metadataSource === 'provider') providerUsageCount += 1;
    else if (t.tokenUsage.metadataSource === 'estimated') estimatedUsageCount += 1;

    byArtifact[t.artifactType] = (byArtifact[t.artifactType] || 0) + 1;
    byModel[t.modelId] = (byModel[t.modelId] || 0) + 1;
    byProject[t.projectId] = (byProject[t.projectId] || 0) + 1;
  }

  return {
    totalReserved,
    totalDispatched,
    totalSucceeded,
    totalFailed,
    totalAborted,
    totalUncertain,
    retryCount,
    retryRate: totalDispatched > 0 ? retryCount / totalDispatched : 0,
    avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
    inputEstimated,
    inputActual,
    outputActual,
    thinkingActual,
    cachedInputActual,
    totalActual,
    providerUsageCount,
    estimatedUsageCount,
    byArtifact,
    byModel,
    byProject,
    recentTraces: getGeminiRequestTraces(30),
    operations: getGeminiOperationTraces().slice(0, 20),
  };
}

export function clearGeminiRequestTraces(): void {
  requestTraces.length = 0;
}

// ============================================================================
// Role Chains & Token Estimation
// ============================================================================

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
 * Estimates INPUT tokens ONLY (~4 chars/token + image heuristic) for accurate input TPM admission control.
 */
export function estimateInputTokensOnly(messages: Array<{ role?: string; content: unknown }>): number {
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
  return Math.max(16, Math.ceil(chars / 4));
}

/**
 * Backward-compatible alias that now estimates INPUT tokens separately (never inflating input TPM with max_tokens).
 */
export function estimateMessageTokens(
  messages: Array<{ role?: string; content: unknown }>,
  _expectedMaxOutputTokens = 0
): number {
  return estimateInputTokensOnly(messages);
}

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

// ============================================================================
// Bucket Snapshot, Reservation Lifecycle & TPM Reconciliation
// ============================================================================

export function getGeminiBucketSnapshot(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  modelId: string,
  nowMs = Date.now()
): GeminiBucketSnapshot {
  const spec = getGeminiQuotaPolicy(modelId);
  const { projectId, projectAssigned } = resolveSlotProjectIdentity(slot);
  const key = makeBucketKey(slot, modelId);
  const rt = getOrCreateRuntime(key, nowMs);
  const daily = getDailyEntry(key, nowMs);
  const windowInfo = getPacificQuotaWindowInfo(nowMs);
  const todayPacific = windowInfo.quotaDay;

  let inputTpmEstimated = 0;
  let inputTpmActual = 0;
  let outputTpmActual = 0;
  let thinkingTpmActual = 0;
  let cachedInputTpmActual = 0;
  let totalTpmActual = 0;
  let hasActualUsageMetadata = false;

  // Input TPM for admission prefers reconciled provider inputActual when available, else inputEstimated.
  let admissionInputTpm = 0;
  for (const ev of rt.tokenEvents) {
    inputTpmEstimated += ev.inputEstimated;
    if (ev.metadataSource === 'provider') {
      hasActualUsageMetadata = true;
      inputTpmActual += ev.inputActual ?? 0;
      outputTpmActual += ev.outputActual ?? 0;
      thinkingTpmActual += ev.thinkingActual ?? 0;
      cachedInputTpmActual += ev.cachedInputActual ?? 0;
      totalTpmActual += ev.totalActual ?? 0;
      admissionInputTpm += ev.inputActual ?? ev.inputEstimated;
    } else {
      admissionInputTpm += ev.inputEstimated;
    }
  }

  let pendingCount = 0;
  let pendingInputTokens = 0;
  for (const pend of rt.pendingReservations.values()) {
    if (!pend.dispatched && !pend.settled) {
      pendingCount += 1;
      pendingInputTokens += pend.inputEstimated;
    }
  }

  const effectiveRpm = rt.dispatchedTimestamps.length + pendingCount;
  const effectiveInputTpm = admissionInputTpm + pendingInputTokens;
  const isDailyExhausted =
    daily.exhausted === true ||
    rt.dailyExhaustedDate === todayPacific ||
    daily.count + pendingCount >= spec.rpd;

  let state: GeminiBucketCircuitState = 'closed';
  let cooldownRemainingMs = 0;

  if (isDailyExhausted) {
    state = 'daily_exhausted';
    cooldownRemainingMs = windowInfo.remainingMs;
  } else if (rt.cooldownUntil > nowMs) {
    state = 'open';
    cooldownRemainingMs = rt.cooldownUntil - nowMs;
  } else if (rt.cooldownUntil > 0 && rt.cooldownUntil <= nowMs) {
    state = 'half_open';
  } else if (effectiveRpm >= spec.rpm) {
    state = 'open';
    const oldest = rt.dispatchedTimestamps[0];
    cooldownRemainingMs = oldest ? Math.max(1, oldest + WINDOW_MS - nowMs) : 5_000;
  } else if (effectiveInputTpm >= spec.tpm) {
    state = 'open';
    const oldestTok = rt.tokenEvents[0];
    cooldownRemainingMs = oldestTok ? Math.max(1, oldestTok.at + WINDOW_MS - nowMs) : 10_000;
  }

  const avgLatencyMs =
    rt.latencySamples.length > 0
      ? Math.round(rt.latencySamples.reduce((a, b) => a + b, 0) / rt.latencySamples.length)
      : 0;

  return {
    slotIndex: slot.slotIndex,
    projectId,
    projectAssigned,
    bucketKey: key,
    modelId,
    state,
    rpmUsed: rt.dispatchedTimestamps.length,
    rpmPending: pendingCount,
    rpmLimit: spec.rpm,
    tpmUsed: effectiveInputTpm,
    inputTpmEstimated,
    inputTpmActual,
    outputTpmActual,
    thinkingTpmActual,
    cachedInputTpmActual,
    totalTpmActual,
    hasActualUsageMetadata,
    tpmLimit: spec.tpm,
    rpdUsed: daily.count,
    rpdLimit: spec.rpd,
    quotaDay: todayPacific,
    nextResetAt: windowInfo.nextResetAt,
    remainingResetMs: windowInfo.remainingMs,
    lifecycle: { ...rt.lifecycle },
    inFlight: rt.inFlight,
    probeInFlight: rt.probeInFlight,
    cooldownRemainingMs,
    consecutiveRateLimits: rt.consecutiveRateLimits,
    lastUsedAt: rt.lastUsedAt,
    lastSuccessAt: rt.lastSuccessAt,
    lastFailureAt: rt.lastFailureAt,
    avgLatencyMs,
    lastError: rt.lastError,
  };
}

/**
 * Reserves a project-aware `(projectId, modelId)` lease synchronously.
 *
 * Lifecycle separation:
 * 1. `reserveGeminiBucket()` -> reserved (prevents parallel double-booking & probe stampede; does NOT increment RPD/dispatched).
 * 2. `lease.markDispatched()` -> dispatched (immediately before network send; increments dispatched count & persisted RPD).
 * 3. `lease.settle(outcome, usage?)` -> success | failed | aborted_before_dispatch | aborted_after_dispatch | uncertain.
 *    - Abort before dispatch releases reservation WITHOUT incrementing dispatched/RPD.
 *    - Failure / abort after dispatch / timeout (`uncertain`) PRESERVES dispatched & RPD count!
 */
export function reserveGeminiBucket(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  modelId: string,
  estimatedInputTokens: number,
  nowMs = Date.now()
): GeminiReserveResult {
  const core = normalizeGeminiCoreModel(modelId);
  const effectiveBucketModel = core || modelId.trim().replace(/^models\//i, '').toLowerCase() || 'unknown-model';
  const { projectId } = resolveSlotProjectIdentity(slot);

  if (core) {
    const capCheck = isModelAvailableForSlot(slot, core, nowMs);
    if (!capCheck.available) {
      return { ok: false, reason: 'unavailable', retryAfterMs: Infinity };
    }
  }

  const snap = getGeminiBucketSnapshot(slot, effectiveBucketModel, nowMs);
  const key = makeBucketKey(slot, effectiveBucketModel);
  const rt = getOrCreateRuntime(key, nowMs);

  if (snap.state === 'daily_exhausted') {
    return { ok: false, reason: 'daily_exhausted', retryAfterMs: snap.remainingResetMs || Infinity };
  }
  if (snap.state === 'open') {
    return { ok: false, reason: 'open', retryAfterMs: snap.cooldownRemainingMs };
  }
  if (snap.state === 'half_open' && rt.probeInFlight) {
    return { ok: false, reason: 'open', retryAfterMs: 5_000 };
  }

  const safeInputTokens = Math.max(1, Math.round(estimatedInputTokens));
  if (snap.tpmUsed > 0 && snap.tpmUsed + safeInputTokens > snap.tpmLimit) {
    const wait = Math.max(5_000, snap.cooldownRemainingMs || 15_000);
    return { ok: false, reason: 'tpm_limit', retryAfterMs: wait };
  }

  const isProbe = snap.state === 'half_open';
  const leaseId = `lease_${nowMs}_${leaseSeq++}`;
  const pending: PendingReservation = {
    leaseId,
    at: nowMs,
    inputEstimated: safeInputTokens,
    dispatched: false,
    settled: false,
  };

  rt.inFlight += 1;
  rt.lifecycle.reserved += 1;
  if (isProbe) {
    rt.probeInFlight = true;
  }
  rt.pendingReservations.set(leaseId, pending);
  rt.lastUsedAt = nowMs;

  let dispatched = false;
  let settled = false;
  let released = false;

  const markDispatched = (atMs = Date.now()): void => {
    if (dispatched || settled) return;
    dispatched = true;
    pending.dispatched = true;
    rt.pendingReservations.delete(leaseId);
    rt.dispatchedTimestamps.push(atMs);
    rt.tokenEvents.push({
      leaseId,
      at: atMs,
      inputEstimated: safeInputTokens,
      metadataSource: 'estimated',
    });
    rt.lifecycle.dispatched += 1;
    rt.lastUsedAt = atMs;

    updateDailyEntry(key, atMs, (prev) => ({
      ...prev,
      count: prev.count + 1,
    }));
  };

  const reconcileUsage = (rawUsage: unknown, settleMs: number): NormalizedTokenUsage => {
    const norm = extractNormalizedUsage(rawUsage, safeInputTokens);
    const ev = rt.tokenEvents.find((item) => item.leaseId === leaseId);
    if (ev && norm.metadataSource === 'provider') {
      ev.inputActual = norm.inputActual;
      ev.outputActual = norm.outputActual;
      ev.thinkingActual = norm.thinkingActual;
      ev.cachedInputActual = norm.cachedInputActual;
      ev.totalActual = norm.totalActual;
      ev.metadataSource = 'provider';
    }
    if (norm.metadataSource === 'provider') {
      updateDailyEntry(key, settleMs, (prev) => ({
        ...prev,
        inputActual: (prev.inputActual ?? 0) + (norm.inputActual ?? 0),
        outputActual: (prev.outputActual ?? 0) + (norm.outputActual ?? 0),
        thinkingActual: (prev.thinkingActual ?? 0) + (norm.thinkingActual ?? 0),
      }));
    }
    return norm;
  };

  const settle = (outcome: GeminiLeaseOutcome, usage?: unknown, settleMs = Date.now()): void => {
    if (settled) return;
    settled = true;
    pending.settled = true;
    rt.pendingReservations.delete(leaseId);

    if (outcome === 'aborted_before_dispatch') {
      // Never dispatched -> do NOT increment dispatched count or RPD!
      rt.lifecycle.aborted += 1;
      return;
    }

    // Any post-dispatch outcome guarantees dispatch was accounted for.
    if (!dispatched) {
      markDispatched(settleMs);
    }

    const latencyMs = Math.max(0, settleMs - nowMs);
    if (latencyMs > 0) {
      rt.latencySamples.push(latencyMs);
      if (rt.latencySamples.length > MAX_LATENCY_SAMPLES) {
        rt.latencySamples.shift();
      }
    }

    if (usage !== undefined) {
      reconcileUsage(usage, settleMs);
    }

    if (outcome === 'success') {
      rt.lifecycle.succeeded += 1;
      updateDailyEntry(key, settleMs, (prev) => ({ ...prev, succeeded: (prev.succeeded ?? 0) + 1 }));
    } else if (outcome === 'failed') {
      rt.lifecycle.failed += 1;
      updateDailyEntry(key, settleMs, (prev) => ({ ...prev, failed: (prev.failed ?? 0) + 1 }));
    } else if (outcome === 'aborted_after_dispatch') {
      rt.lifecycle.aborted += 1;
      updateDailyEntry(key, settleMs, (prev) => ({ ...prev, aborted: (prev.aborted ?? 0) + 1 }));
    } else if (outcome === 'uncertain') {
      rt.lifecycle.uncertain += 1;
      updateDailyEntry(key, settleMs, (prev) => ({ ...prev, uncertain: (prev.uncertain ?? 0) + 1 }));
    }
  };

  const release = (): void => {
    if (released) return;
    released = true;
    if (!dispatched && !settled) {
      // Released without dispatch -> clean rollback of reservation so nothing is phantom-charged
      rt.pendingReservations.delete(leaseId);
    }
    rt.inFlight = Math.max(0, rt.inFlight - 1);
    if (isProbe) {
      rt.probeInFlight = false;
    }
  };

  return {
    ok: true,
    leaseId,
    bucketKey: key,
    projectId,
    isProbe,
    markDispatched,
    settle,
    release,
  };
}

export function recordGeminiBucketSuccess(
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>,
  modelId: string,
  nowMs = Date.now()
): void {
  const core = normalizeGeminiCoreModel(modelId);
  if (!core) return;
  const key = makeBucketKey(slot, core);
  const rt = getOrCreateRuntime(key, nowMs);
  rt.cooldownUntil = 0;
  rt.consecutiveRateLimits = 0;
  rt.lastSuccessAt = nowMs;
  rt.lastError = undefined;
}

export function recordGeminiBucketFailure(params: {
  slot: Pick<ApiKeySlot, 'slotIndex' | 'apiKey' | 'projectId'>;
  modelId: string;
  kind: GeminiRateLimitKind;
  errorMsg?: string;
  retryAfterSec?: number;
  nowMs?: number;
}): { cooldownMs: number; dailyExhausted: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const core = normalizeGeminiCoreModel(params.modelId);
  if (!core) return { cooldownMs: 0, dailyExhausted: false };

  const key = makeBucketKey(params.slot, core);
  const rt = getOrCreateRuntime(key, nowMs);
  rt.lastFailureAt = nowMs;
  rt.lastError = params.errorMsg;

  if (params.kind === 'rpd') {
    const windowInfo = getPacificQuotaWindowInfo(nowMs);
    const todayPacific = windowInfo.quotaDay;
    const spec = GEMINI_MODEL_QUOTAS[core];
    rt.dailyExhaustedDate = todayPacific;
    rt.cooldownUntil = 0;
    updateDailyEntry(key, nowMs, (prev) => ({
      ...prev,
      date: todayPacific,
      count: Math.max(prev.count, spec.rpd),
      exhausted: true,
    }));
    return { cooldownMs: Infinity, dailyExhausted: true };
  }

  if (params.kind === 'rpm_tpm') {
    rt.consecutiveRateLimits = Math.min(4, rt.consecutiveRateLimits + 1);
    const serverRetryMs =
      typeof params.retryAfterSec === 'number' &&
      Number.isFinite(params.retryAfterSec) &&
      params.retryAfterSec > 0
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
 * Smart Model Routing V2 planner scoring 4 factors:
 * 1. Task suitability (role -> tier -> ordered model chain; lightweight for maintenance/repair)
 * 2. Project & model availability (skips models marked unavailable in Capability Registry)
 * 3. Remaining quota (dedupes shared project buckets & prioritizes remaining RPD/RPM headroom)
 * 4. Health, concurrency & latency (lowest in-flight, closed before half-open probe, lower avg latency)
 */
export function planGeminiAttempts(params: {
  geminiSlots: ApiKeySlot[];
  preferredSlotIndex?: number;
  agentRole?: AgentRoleId6;
  taskTier?: GeminiTaskTier;
  preferLightweight?: boolean;
  explicitModelOverride?: string;
  estimatedTokens?: number;
  maxAttempts?: number;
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
  const estInputTokens = Math.max(0, params.estimatedTokens ?? 0);

  const attempts: GeminiPlannedAttempt[] = [];
  const queuedBucketKeys = new Set<string>();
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
      const capCheck = isModelAvailableForSlot(slot, modelId, nowMs);
      if (!capCheck.available) continue;

      const key = makeBucketKey(slot, modelId);
      // Avoid queuing multiple keys that share the exact same Google Cloud Project bucket on one model pass
      if (queuedBucketKeys.has(key)) continue;

      eligibleBucketCount++;
      const snap = getGeminiBucketSnapshot(slot, modelId, nowMs);

      if (snap.state === 'daily_exhausted') {
        dailyExhaustedCount++;
        continue;
      }

      if (snap.state === 'open') {
        if (
          snap.cooldownRemainingMs > 0 &&
          (soonestRetryMs === null || snap.cooldownRemainingMs < soonestRetryMs)
        ) {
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

      if (estInputTokens > 0 && snap.tpmUsed + estInputTokens > spec.tpm && snap.tpmUsed > 0) {
        const wait = Math.max(5_000, snap.cooldownRemainingMs || 15_000);
        if (soonestRetryMs === null || wait < soonestRetryMs) {
          soonestRetryMs = wait;
        }
        continue;
      }

      queuedBucketKeys.add(key);
      candidates.push({
        slot,
        snap,
        isProbe: snap.state === 'half_open',
        rpdRemainingRatio: (spec.rpd - snap.rpdUsed) / spec.rpd,
      });
    }

    candidates.sort((a, b) => {
      if (a.isProbe !== b.isProbe) return a.isProbe ? 1 : -1;
      if (a.snap.inFlight !== b.snap.inFlight) return a.snap.inFlight - b.snap.inFlight;
      if (Math.abs(b.rpdRemainingRatio - a.rpdRemainingRatio) >= 0.15) {
        return b.rpdRemainingRatio - a.rpdRemainingRatio;
      }
      if (a.snap.rpmUsed !== b.snap.rpmUsed) return a.snap.rpmUsed - b.snap.rpmUsed;
      if (a.snap.avgLatencyMs > 0 && b.snap.avgLatencyMs > 0 && Math.abs(a.snap.avgLatencyMs - b.snap.avgLatencyMs) >= 1500) {
        return a.snap.avgLatencyMs - b.snap.avgLatencyMs;
      }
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
        projectId: c.snap.projectId,
        projectAssigned: c.snap.projectAssigned,
        bucketKey: c.snap.bucketKey,
        modelId,
        tier,
        isProbe: c.isProbe,
        isDowngrade,
        reason: c.isProbe
          ? `Uji pemulihan otomatis ${spec.shortName} (${c.snap.projectAssigned ? c.snap.projectId : `Slot ${c.slot.slotIndex}`})`
          : isDowngrade
          ? `Fallback model → ${spec.shortName} (${c.snap.projectAssigned ? c.snap.projectId : `Slot ${c.slot.slotIndex}`})`
          : `Prioritas utama ${spec.shortName} (${c.snap.projectAssigned ? c.snap.projectId : `Slot ${c.slot.slotIndex}`})`,
      });
    }
  }

  const finalAttempts =
    typeof params.maxAttempts === 'number' && params.maxAttempts > 0
      ? attempts.slice(0, params.maxAttempts)
      : attempts;

  return {
    tier,
    modelChain,
    attempts: finalAttempts,
    soonestRetryMs,
    allDailyExhausted: eligibleBucketCount > 0 && dailyExhaustedCount === eligibleBucketCount,
  };
}

/**
 * Aggregated live dashboard snapshot keyed by distinct project buckets
 * (two slots sharing the same `projectId` do NOT inflate combined capacity!).
 */
export function getGeminiPoolSnapshot(
  slots: ApiKeySlot[],
  nowMs = Date.now()
): {
  activeAccounts: number;
  distinctProjects: number;
  unassignedSlots: number[];
  sharedProjects: Array<{ projectId: string; slotIndices: number[] }>;
  quotaWindow: PacificQuotaWindowInfo;
  telemetry: GeminiTelemetrySummary;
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

  const warnings = detectProjectMappingWarnings(geminiSlots);
  const distinctProjectSet = new Set(geminiSlots.map((s) => resolveSlotProjectIdentity(s).projectId));
  const quotaWindow = getPacificQuotaWindowInfo(nowMs);

  const models: GeminiModelPoolSummary[] = GEMINI_PRIORITY_MODELS.map((modelId) => {
    const spec = GEMINI_MODEL_QUOTAS[modelId];
    const allBuckets = geminiSlots.map((slot) => getGeminiBucketSnapshot(slot, modelId, nowMs));

    // Deduplicate buckets by bucketKey so shared projects are counted ONCE in capacity totals
    const uniqueBucketMap = new Map<string, GeminiBucketSnapshot>();
    let unavailableAccounts = 0;
    for (let i = 0; i < geminiSlots.length; i++) {
      const slot = geminiSlots[i];
      const b = allBuckets[i];
      if (!isModelAvailableForSlot(slot, modelId, nowMs).available) {
        unavailableAccounts++;
      }
      if (!uniqueBucketMap.has(b.bucketKey)) {
        uniqueBucketMap.set(b.bucketKey, b);
      }
    }

    const uniqueBuckets = Array.from(uniqueBucketMap.values());
    let readyAccounts = 0;
    let probingAccounts = 0;
    let coolingAccounts = 0;
    let dailyExhaustedAccounts = 0;
    let totalRpmUsed = 0;
    let totalTpmUsed = 0;
    let totalInputTpmActual = 0;
    let totalOutputTpmActual = 0;
    let totalThinkingTpmActual = 0;
    let totalRpdUsed = 0;

    for (const b of uniqueBuckets) {
      totalRpmUsed += b.rpmUsed;
      totalTpmUsed += b.tpmUsed;
      totalInputTpmActual += b.inputTpmActual;
      totalOutputTpmActual += b.outputTpmActual;
      totalThinkingTpmActual += b.thinkingTpmActual;
      totalRpdUsed += b.rpdUsed;
      if (b.state === 'closed') readyAccounts++;
      else if (b.state === 'half_open') probingAccounts++;
      else if (b.state === 'daily_exhausted') dailyExhaustedAccounts++;
      else coolingAccounts++;
    }

    const distinctCount = uniqueBuckets.length;
    return {
      spec,
      accountCount: geminiSlots.length,
      distinctProjectCount: distinctCount,
      readyAccounts,
      probingAccounts,
      coolingAccounts,
      dailyExhaustedAccounts,
      unavailableAccounts,
      totalRpmUsed,
      totalRpmLimit: distinctCount * spec.rpm,
      totalTpmUsed,
      totalInputTpmActual,
      totalOutputTpmActual,
      totalThinkingTpmActual,
      totalTpmLimit: distinctCount * spec.tpm,
      totalRpdUsed,
      totalRpdLimit: distinctCount * spec.rpd,
      buckets: allBuckets,
    };
  });

  return {
    activeAccounts: geminiSlots.length,
    distinctProjects: distinctProjectSet.size,
    unassignedSlots: warnings.unassignedSlots,
    sharedProjects: warnings.sharedProjects,
    quotaWindow,
    telemetry: getGeminiTelemetrySummary(),
    models,
    combinedRpmLimit: models.reduce((s, m) => s + m.totalRpmLimit, 0),
    combinedTpmLimit: models.reduce((s, m) => s + m.totalTpmLimit, 0),
    combinedRpdLimit: models.reduce((s, m) => s + m.totalRpdLimit, 0),
    combinedRpdUsed: models.reduce((s, m) => s + m.totalRpdUsed, 0),
  };
}

export function clearAllGeminiRouterState(options?: { keepStorage?: boolean; keepTraces?: boolean }): void {
  bucketStates.clear();
  capabilityRegistry.clear();
  dailyStoreCache = null;
  if (!options?.keepTraces) {
    requestTraces.length = 0;
  }
  if (!options?.keepStorage && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(GEMINI_QUOTA_STORAGE_KEY);
      localStorage.removeItem(GEMINI_CAPABILITY_STORAGE_KEY);
    } catch {
      // Ignore storage failures
    }
  }
}

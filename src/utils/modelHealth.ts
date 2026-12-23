import { ApiKeySlot, CoarenaModel, SlotModelHealthMetric, SlotModelOverrides } from '../types';

const HEALTH_STORAGE_KEY = 'thealearn_model_health_v1';

let memoryCache: Record<string, SlotModelHealthMetric> | null = null;
const slotModelCooldowns = new Map<string, number>();

export function setSlotModelCooldown(
  slotIndex: number,
  modelId: string,
  durationMs: number
): number {
  const safeMs = Math.max(1_000, Math.min(300_000, Math.round(durationMs)));
  const until = Date.now() + safeMs;
  slotModelCooldowns.set(`${slotIndex}::${modelId}`, until);
  return until;
}

export function getSlotModelCooldownUntil(slotIndex: number, modelId: string): number {
  const key = `${slotIndex}::${modelId}`;
  const until = slotModelCooldowns.get(key) || 0;
  if (until > 0 && until <= Date.now()) {
    slotModelCooldowns.delete(key);
    return 0;
  }
  return until;
}

export function isSlotModelCoolingDown(
  slotIndex: number,
  modelId: string,
  now = Date.now()
): boolean {
  const key = `${slotIndex}::${modelId}`;
  const until = slotModelCooldowns.get(key) || 0;
  if (until <= now) {
    if (until > 0) slotModelCooldowns.delete(key);
    return false;
  }
  return true;
}

export function clearSlotModelCooldowns(slotIndex?: number): void {
  if (typeof slotIndex !== 'number') {
    slotModelCooldowns.clear();
    return;
  }
  const prefix = `${slotIndex}::`;
  for (const key of Array.from(slotModelCooldowns.keys())) {
    if (key.startsWith(prefix)) {
      slotModelCooldowns.delete(key);
    }
  }
}

export function getSoonestCooldownWaitMs(
  pairs: Array<{ slotIndex: number; modelId: string }>,
  now = Date.now()
): number | null {
  let soonest: number | null = null;
  for (const pair of pairs) {
    const until = slotModelCooldowns.get(`${pair.slotIndex}::${pair.modelId}`) || 0;
    if (until > now) {
      const wait = until - now;
      if (soonest === null || wait < soonest) {
        soonest = wait;
      }
    }
  }
  return soonest;
}

function readStore(): Record<string, SlotModelHealthMetric> {
  if (memoryCache) return memoryCache;
  try {
    if (typeof localStorage === 'undefined') {
      memoryCache = {};
      return memoryCache;
    }
    const raw = localStorage.getItem(HEALTH_STORAGE_KEY);
    if (!raw) {
      memoryCache = {};
      return memoryCache;
    }
    const parsed = JSON.parse(raw);
    memoryCache = parsed && typeof parsed === 'object' ? parsed : {};
    return memoryCache!;
  } catch {
    memoryCache = {};
    return memoryCache;
  }
}

function writeStore(next: Record<string, SlotModelHealthMetric>): void {
  memoryCache = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HEALTH_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore localStorage quota errors
  }
}

export function getHealthMetricsList(): SlotModelHealthMetric[] {
  return Object.values(readStore()).sort((a, b) => {
    const scoreA = computeHealthScore(a);
    const scoreB = computeHealthScore(b);
    return scoreB - scoreA;
  });
}

export function clearHealthMetrics(options?: { includeCooldowns?: boolean }): void {
  memoryCache = {};
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(HEALTH_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage errors
  }
  if (options?.includeCooldowns) {
    clearSlotModelCooldowns();
  }
}

export function recordSlotModelCall(params: {
  slotIndex: number;
  modelId: string;
  ok: boolean;
  latencyMs: number;
  supportsJsonMode?: boolean;
}): void {
  const key = `${params.slotIndex}::${params.modelId}`;
  const store = { ...readStore() };
  const prev = store[key];
  const now = Date.now();

  const successCount = (prev?.successCount || 0) + (params.ok ? 1 : 0);
  const failureCount = (prev?.failureCount || 0) + (params.ok ? 0 : 1);

  let avgLatencyMs = prev?.avgLatencyMs || 0;
  if (params.ok && params.latencyMs > 0) {
    avgLatencyMs =
      prev && prev.successCount > 0 && prev.avgLatencyMs > 0
        ? Math.round(prev.avgLatencyMs * 0.65 + params.latencyMs * 0.35)
        : Math.round(params.latencyMs);
  }

  store[key] = {
    key,
    slotIndex: params.slotIndex,
    modelId: params.modelId,
    successCount,
    failureCount,
    avgLatencyMs,
    lastLatencyMs: Math.round(params.latencyMs),
    lastSuccessAt: params.ok ? now : prev?.lastSuccessAt,
    lastFailureAt: params.ok ? prev?.lastFailureAt : now,
    supportsJsonMode:
      typeof params.supportsJsonMode === 'boolean'
        ? params.supportsJsonMode
        : prev?.supportsJsonMode,
    auditEvaluatedCount: prev?.auditEvaluatedCount,
    auditPassCount: prev?.auditPassCount,
    auditReviseCount: prev?.auditReviseCount,
    auditRejectCount: prev?.auditRejectCount,
  };

  writeStore(store);
}

/**
 * Records multi-agent audit outcome produced by a Builder (slotIndex, modelId).
 * Low pass rates or frequent rejections lower slot priority in computeHealthScore().
 */
export function recordSlotModelAuditOutcome(params: {
  slotIndex: number;
  modelId: string;
  outcome: 'pass' | 'revise' | 'reject';
}): void {
  if (!params.slotIndex || !params.modelId) return;
  const key = `${params.slotIndex}::${params.modelId}`;
  const store = { ...readStore() };
  const prev = store[key];

  store[key] = {
    key,
    slotIndex: params.slotIndex,
    modelId: params.modelId,
    successCount: prev?.successCount || 0,
    failureCount: prev?.failureCount || 0,
    avgLatencyMs: prev?.avgLatencyMs || 0,
    lastLatencyMs: prev?.lastLatencyMs || 0,
    lastSuccessAt: prev?.lastSuccessAt,
    lastFailureAt: prev?.lastFailureAt,
    supportsJsonMode: prev?.supportsJsonMode,
    auditEvaluatedCount: (prev?.auditEvaluatedCount || 0) + 1,
    auditPassCount: (prev?.auditPassCount || 0) + (params.outcome === 'pass' ? 1 : 0),
    auditReviseCount: (prev?.auditReviseCount || 0) + (params.outcome === 'revise' ? 1 : 0),
    auditRejectCount: (prev?.auditRejectCount || 0) + (params.outcome === 'reject' ? 1 : 0),
  };

  writeStore(store);
}

export function markModelJsonModeUnsupported(modelId: string): void {
  const store = { ...readStore() };
  let changed = false;
  for (const [k, metric] of Object.entries(store)) {
    if (metric.modelId === modelId && metric.supportsJsonMode !== false) {
      store[k] = { ...metric, supportsJsonMode: false };
      changed = true;
    }
  }
  if (!changed) {
    store[`0::${modelId}`] = {
      key: `0::${modelId}`,
      slotIndex: 0,
      modelId,
      successCount: 0,
      failureCount: 0,
      avgLatencyMs: 0,
      lastLatencyMs: 0,
      supportsJsonMode: false,
    };
  }
  writeStore(store);
}

export function isJsonModeKnownUnsupported(modelId: string): boolean {
  const store = readStore();
  return Object.values(store).some(
    (m) => m.modelId === modelId && m.supportsJsonMode === false
  );
}

/**
 * Higher score = healthier, faster, AND higher-audit-quality (slot, model) combination.
 */
export function computeHealthScore(metric?: SlotModelHealthMetric): number {
  if (!metric) return 0; // Neutral baseline for untested pairs
  const total = metric.successCount + metric.failureCount;
  const evaluated = metric.auditEvaluatedCount || 0;
  if (total === 0 && evaluated === 0) return 0;

  const successRate = total > 0 ? metric.successCount / total : 0.75;
  const recentFailurePenalty =
    metric.lastFailureAt && Date.now() - metric.lastFailureAt < 120_000 ? 0.35 : 0;
  const latencyPenalty =
    metric.avgLatencyMs > 0 ? Math.min(0.45, metric.avgLatencyMs / 60_000) : 0;

  let auditAdjustment = 0;
  if (evaluated >= 2) {
    const passRate = (metric.auditPassCount || 0) / evaluated;
    const rejectRate = (metric.auditRejectCount || 0) / evaluated;
    // Reward clean pass rates (>=75%), penalize chronic rejections/revisions
    auditAdjustment = (passRate - 0.7) * 0.55 - rejectRate * 0.45;
  }

  return Number(
    (successRate * 1.2 - recentFailurePenalty - latencyPenalty + auditAdjustment).toFixed(3)
  );
}

export function getSlotHealthBonus(slotIndex: number, modelId: string): number {
  const store = readStore();
  return computeHealthScore(store[`${slotIndex}::${modelId}`]);
}

/**
 * Ranks healthy slots favoring active/round-robin target first, then highest health/speed score.
 */
export function rankHealthySlots(
  slots: ApiKeySlot[],
  preferredSlotIndex: number,
  defaultModel: string,
  slotModelOverrides?: SlotModelOverrides
): ApiKeySlot[] {
  const healthy = slots.filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );

  return [...healthy].sort((a, b) => {
    if (a.slotIndex === preferredSlotIndex && b.slotIndex !== preferredSlotIndex) return -1;
    if (b.slotIndex === preferredSlotIndex && a.slotIndex !== preferredSlotIndex) return 1;

    const modelA = slotModelOverrides?.[a.slotIndex]?.trim() || defaultModel;
    const modelB = slotModelOverrides?.[b.slotIndex]?.trim() || defaultModel;
    const scoreA = getSlotHealthBonus(a.slotIndex, modelA);
    const scoreB = getSlotHealthBonus(b.slotIndex, modelB);

    if (Math.abs(scoreB - scoreA) > 0.15) {
      return scoreB - scoreA;
    }
    const lastA = a.lastUsedAt || 0;
    const lastB = b.lastUsedAt || 0;
    if (lastA !== lastB) {
      return lastA - lastB;
    }
    const reqA = a.requestCount || 0;
    const reqB = b.requestCount || 0;
    if (reqA !== reqB) {
      return reqA - reqB;
    }
    return a.slotIndex - b.slotIndex;
  });
}

/**
 * Builds an ordered list of diverse fallback models when the primary model fails/times out:
 * 1. Other models configured in slotModelOverrides
 * 2. Proven fast models in local health store
 * 3. Lightweight / reliable models from availableModels (3b/7b/8b/flash/mini/gpt-4o-mini/qwen/llama)
 */
export function getModelFallbackChain(params: {
  primaryModel: string;
  availableModels?: CoarenaModel[];
  slotModelOverrides?: SlotModelOverrides;
  preferLightweight?: boolean;
}): string[] {
  const candidates: string[] = [params.primaryModel];
  const seen = new Set<string>([params.primaryModel]);

  // Only include models if explicitly assigned by the user in slotModelOverrides
  if (params.slotModelOverrides) {
    Object.values(params.slotModelOverrides).forEach((id) => {
      const clean = (id || '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        candidates.push(clean);
      }
    });
  }

  // Never force-switch to unrequested models (e.g. deepseek/gemini) when the user specified a model
  return candidates;
}

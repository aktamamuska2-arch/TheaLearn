import { ApiKeySlot, CoarenaModel, SlotModelHealthMetric, SlotModelOverrides } from '../types';

const HEALTH_STORAGE_KEY = 'thealearn_model_health_v1';

let memoryCache: Record<string, SlotModelHealthMetric> | null = null;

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
 * Higher score = healthier & faster (slot, model) combination.
 */
export function computeHealthScore(metric?: SlotModelHealthMetric): number {
  if (!metric) return 0; // Neutral baseline for untested pairs
  const total = metric.successCount + metric.failureCount;
  if (total === 0) return 0;

  const successRate = metric.successCount / total;
  const recentFailurePenalty =
    metric.lastFailureAt && Date.now() - metric.lastFailureAt < 120_000 ? 0.35 : 0;
  const latencyPenalty =
    metric.avgLatencyMs > 0 ? Math.min(0.45, metric.avgLatencyMs / 60_000) : 0;

  return Number((successRate * 1.2 - recentFailurePenalty - latencyPenalty).toFixed(3));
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

    if (Math.abs(scoreB - scoreA) > 0.08) {
      return scoreB - scoreA;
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

  const pushIfNew = (id?: string) => {
    const clean = (id || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      candidates.push(clean);
    }
  };

  if (params.slotModelOverrides) {
    Object.values(params.slotModelOverrides).forEach(pushIfNew);
  }

  // Proven healthy models from telemetry
  const healthyMetrics = getHealthMetricsList()
    .filter((m) => m.successCount > 0 && computeHealthScore(m) > 0.35)
    .map((m) => m.modelId);
  healthyMetrics.forEach(pushIfNew);

  if (params.availableModels && params.availableModels.length > 0) {
    const lightPattern = /(mini|flash|3b|4b|7b|8b|9b|lite|haiku|nano|fast)/i;
    const sorted = [...params.availableModels].sort((a, b) => {
      const aLight = lightPattern.test(a.id) ? 1 : 0;
      const bLight = lightPattern.test(b.id) ? 1 : 0;
      if (params.preferLightweight && aLight !== bLight) {
        return bLight - aLight;
      }
      return a.id.localeCompare(b.id);
    });
    sorted.slice(0, 6).forEach((m) => pushIfNew(m.id));
  }

  return candidates.slice(0, 4);
}

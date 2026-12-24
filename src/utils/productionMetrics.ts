export type CoordinationMode = 'coordinated' | 'degraded_local' | 'blocked';

export interface ProviderRequestMetricInput {
  modelId: string;
  slotId?: string;
  projectId?: string;
  operation?: string;
  attempt: number;
  isRetry: boolean;
  durationMs: number;
  ok: boolean;
  statusCode?: number;
  errorCode?: string;
  estimatedInputTokens?: number;
  actualInputTokens?: number;
  actualOutputTokens?: number;
  actualThinkingTokens?: number;
  coordinationMode: CoordinationMode;
}

export interface ProviderRequestMetricRecord extends ProviderRequestMetricInput {
  timestamp: string;
}

export interface PipelineSummaryMetricInput {
  pipeline: 'knowledge_graph' | 'study_guide' | 'evaluation' | 'repair';
  segmentationTier?: string;
  logicalPipelineCalls?: number;
  repairCount?: number;
  kgNodeCount?: number;
  kgEdgeCount?: number;
  durationMs?: number;
  structuralStatus?: 'passed' | 'failed';
  semanticStatus?: 'pending' | 'passed' | 'needs_review' | 'failed' | 'unavailable';
}

export interface ProductionMetricsSnapshot {
  actualProviderRequests: number;
  logicalPipelineCalls: number;
  requestAttempts: number;
  retries: number;
  failures: number;
  cacheHits: number;
  cacheMisses: number;
  estimatedInputTokens: number;
  actualInputTokens: number;
  actualOutputTokens: number;
  actualThinkingTokens: number;
  repairCount: number;
  lastSegmentationTier: string | null;
  lastKgNodeCount: number;
  lastKgEdgeCount: number;
  totalDurationMs: number;
  coordinationCounts: Record<CoordinationMode, number>;
  byModel: Record<string, { requests: number; retries: number; failures: number; actualInputTokens: number; actualOutputTokens: number }>;
  byProject: Record<string, { requests: number; failures: number }>;
  recentRequests: ProviderRequestMetricRecord[];
}

const MAX_RECENT_RECORDS = 100;

function sanitizeIdentifier(value: string | undefined, fallback: string): string {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  // Never store raw API keys or bearer-like tokens even if a caller passes one accidentally.
  if (/(^AIza|^AQ\.|sk-|Bearer\s)/i.test(raw) || raw.length > 80) {
    return fallback;
  }
  return raw;
}

function createEmptySnapshot(): ProductionMetricsSnapshot {
  return {
    actualProviderRequests: 0,
    logicalPipelineCalls: 0,
    requestAttempts: 0,
    retries: 0,
    failures: 0,
    cacheHits: 0,
    cacheMisses: 0,
    estimatedInputTokens: 0,
    actualInputTokens: 0,
    actualOutputTokens: 0,
    actualThinkingTokens: 0,
    repairCount: 0,
    lastSegmentationTier: null,
    lastKgNodeCount: 0,
    lastKgEdgeCount: 0,
    totalDurationMs: 0,
    coordinationCounts: {
      coordinated: 0,
      degraded_local: 0,
      blocked: 0,
    },
    byModel: {},
    byProject: {},
    recentRequests: [],
  };
}

let state: ProductionMetricsSnapshot = createEmptySnapshot();

function toNonNegativeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num);
}

export function recordProviderRequestMetric(input: ProviderRequestMetricInput): void {
  const modelId = sanitizeIdentifier(input.modelId, 'unknown-model');
  const projectKey = sanitizeIdentifier(input.projectId || input.slotId, 'unassigned');
  const slotId = input.slotId ? sanitizeIdentifier(input.slotId, 'slot-unknown') : undefined;
  const operation = input.operation ? sanitizeIdentifier(input.operation, 'unknown-op') : undefined;
  const errorCode = input.errorCode ? sanitizeIdentifier(input.errorCode, 'error') : undefined;
  const mode: CoordinationMode =
    input.coordinationMode === 'coordinated' || input.coordinationMode === 'blocked'
      ? input.coordinationMode
      : 'degraded_local';

  const durationMs = toNonNegativeInt(input.durationMs);
  const estIn = toNonNegativeInt(input.estimatedInputTokens);
  const actIn = toNonNegativeInt(input.actualInputTokens);
  const actOut = toNonNegativeInt(input.actualOutputTokens);
  const actThink = toNonNegativeInt(input.actualThinkingTokens);

  state.requestAttempts += 1;
  state.coordinationCounts[mode] += 1;
  state.totalDurationMs += durationMs;

  if (mode !== 'blocked') {
    state.actualProviderRequests += 1;
  }
  if (input.isRetry) {
    state.retries += 1;
  }
  if (!input.ok) {
    state.failures += 1;
  }

  state.estimatedInputTokens += estIn;
  state.actualInputTokens += actIn;
  state.actualOutputTokens += actOut;
  state.actualThinkingTokens += actThink;

  const modelEntry = state.byModel[modelId] || {
    requests: 0,
    retries: 0,
    failures: 0,
    actualInputTokens: 0,
    actualOutputTokens: 0,
  };
  if (mode !== 'blocked') modelEntry.requests += 1;
  if (input.isRetry) modelEntry.retries += 1;
  if (!input.ok) modelEntry.failures += 1;
  modelEntry.actualInputTokens += actIn;
  modelEntry.actualOutputTokens += actOut;
  state.byModel[modelId] = modelEntry;

  const projectEntry = state.byProject[projectKey] || { requests: 0, failures: 0 };
  if (mode !== 'blocked') projectEntry.requests += 1;
  if (!input.ok) projectEntry.failures += 1;
  state.byProject[projectKey] = projectEntry;

  const record: ProviderRequestMetricRecord = {
    timestamp: new Date().toISOString(),
    modelId,
    slotId,
    projectId: projectKey,
    operation,
    attempt: Math.max(1, toNonNegativeInt(input.attempt) || 1),
    isRetry: Boolean(input.isRetry),
    durationMs,
    ok: Boolean(input.ok),
    statusCode: typeof input.statusCode === 'number' ? input.statusCode : undefined,
    errorCode,
    estimatedInputTokens: estIn || undefined,
    actualInputTokens: actIn || undefined,
    actualOutputTokens: actOut || undefined,
    actualThinkingTokens: actThink || undefined,
    coordinationMode: mode,
  };

  state.recentRequests.push(record);
  if (state.recentRequests.length > MAX_RECENT_RECORDS) {
    state.recentRequests = state.recentRequests.slice(-MAX_RECENT_RECORDS);
  }
}

export function recordCacheEvent(hit: boolean): void {
  if (hit) {
    state.cacheHits += 1;
  } else {
    state.cacheMisses += 1;
  }
}

export function recordPipelineSummary(input: PipelineSummaryMetricInput): void {
  if (typeof input.logicalPipelineCalls === 'number' && input.logicalPipelineCalls > 0) {
    state.logicalPipelineCalls += Math.round(input.logicalPipelineCalls);
  } else {
    state.logicalPipelineCalls += 1;
  }
  if (typeof input.repairCount === 'number' && input.repairCount > 0) {
    state.repairCount += Math.round(input.repairCount);
  }
  if (input.segmentationTier) {
    state.lastSegmentationTier = sanitizeIdentifier(input.segmentationTier, 'unknown');
  }
  if (typeof input.kgNodeCount === 'number' && input.kgNodeCount >= 0) {
    state.lastKgNodeCount = Math.round(input.kgNodeCount);
  }
  if (typeof input.kgEdgeCount === 'number' && input.kgEdgeCount >= 0) {
    state.lastKgEdgeCount = Math.round(input.kgEdgeCount);
  }
  if (typeof input.durationMs === 'number' && input.durationMs > 0) {
    state.totalDurationMs += Math.round(input.durationMs);
  }
}

export function getProductionMetricsSnapshot(): ProductionMetricsSnapshot {
  return {
    ...state,
    coordinationCounts: { ...state.coordinationCounts },
    byModel: Object.fromEntries(
      Object.entries(state.byModel).map(([k, v]) => [k, { ...v }])
    ),
    byProject: Object.fromEntries(
      Object.entries(state.byProject).map(([k, v]) => [k, { ...v }])
    ),
    recentRequests: state.recentRequests.map((r) => ({ ...r })),
  };
}

export function resetProductionMetrics(): void {
  state = createEmptySnapshot();
}

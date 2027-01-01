// AI Infrastructure Layer — single architectural boundary for provider routing,
// rate limiting, slot health, resilient parsing, and backend API access.
export * from '../api/apiClient';
export * from '../../utils/aiProvider';
export * from '../../utils/apiKeyParser';
export * from '../../utils/apiResponse';
export * from '../../utils/jsonResilient';
export * from '../../utils/modelHealth';
export * from '../../utils/slotState';
export * from '../../utils/aiActivityTracker';
export * from '../../../shared/customProvider';
export * from '../../../shared/customRateLimiter';
export * from '../../../shared/geminiQuotaTime';
export {
  GEMINI_QUOTA_STORAGE_KEY,
  GEMINI_CAPABILITY_STORAGE_KEY,
  GEMINI_CAPABILITY_TTL_MS,
  GEMINI_PRIORITY_MODELS,
  GEMINI_DEFAULT_MODEL,
  UNKNOWN_GEMINI_MODEL_POLICY,
  GEMINI_MODEL_QUOTAS,
  getGeminiQuotaPolicy,
  GEMINI_AGENT_ROLE_TIERS,
  GEMINI_TIER_MODEL_CHAINS,
  GEMINI_DEFAULT_SLOT_MODELS,
  isGemmaModel,
  normalizeGeminiCoreModel,
  isGeminiCoreModel,
  resolveGeminiModelId,
  resolveGeminiThinkingLevel,
  resolveGeminiThinkingSummaries,
  buildGeminiGenerationConfig,
  extractGeminiInteractionOutputs,
  extractGeminiThoughtDelta,
  hashKeyFingerprint,
  normalizeProjectId,
  resolveSlotProjectIdentity,
  makeBucketKey,
  detectProjectMappingWarnings,
  setProjectModelCapabilities,
  markProjectModelUnavailable,
  getProjectModelCapability,
  isModelAvailableForSlot,
  getCapabilityRegistrySnapshot,
  recordGeminiRequestTrace,
  getGeminiRequestTraces,
  getGeminiOperationTraces,
  getGeminiTelemetrySummary,
  clearGeminiRequestTraces,
  getGeminiRoleTier,
  getGeminiModelChainForRole,
  estimateInputTokensOnly,
  estimateMessageTokens,
  classifyGeminiRateLimit,
  getGeminiBucketSnapshot,
  reserveGeminiBucket,
  recordGeminiBucketSuccess,
  recordGeminiBucketFailure,
  planGeminiAttempts,
  getGeminiPoolSnapshot,
  clearAllGeminiRouterState,
} from '../../../shared/geminiSmartRouter';
export type {
  GeminiCoreModelId,
  GeminiTaskTier,
  QuotaPolicyProvenance,
  GeminiQuotaPolicy,
  GeminiModelQuotaSpec,
  GeminiBucketCircuitState,
  GeminiRateLimitKind,
  GeminiLeaseOutcome,
  GeminiLifecycleCounters,
  GeminiBucketSnapshot,
  GeminiPlannedAttempt,
  GeminiModelPoolSummary,
  ProjectModelCapability,
  GeminiOperationSummary,
  GeminiTelemetrySummary,
  GeminiReserveSuccess,
  GeminiReserveResult,
  GeminiInteractionLike,
} from '../../../shared/geminiSmartRouter';
export * from '../../../shared/abort';

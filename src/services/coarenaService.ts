import {
  ActivePassiveRewriteConfig,
  AgentRoleId6,
  AiActivityKind,
  ApiKeySlot,
  Calculus3DSpec,
  CanonicalSourceSegment,
  CategoricalMatrixConfig,
  CoarenaModel,
  ConceptMappingConfidence,
  ConceptMappingSource,
  EnglishSkillKind,
  ErrorCorrectionConfig,
  FeynmanDiagnosisStatus,
  FeynmanEvaluation,
  FeynmanTurn,
  FeedbackLogEntry,
  FlashcardItem,
  GeminiArtifactType,
  GenerationTraceEvent,
  KnowledgeEdge,
  KnowledgeEvidence,
  KnowledgeGraphCoverageAudit,
  KnowledgeGraphData,
  KnowledgeNode,
  LearnerAdaptiveProfile,
  LikertLevel,
  MatrixVisualSpec,
  MindMapData,
  MistakeRecord,
  ProcessingManifest,
  QuestionAuditSummary,
  QuestionItem,
  QuestionReconciliationStatus,
  QuestionType,
  ReadingEvidenceAnchor,
  ReadingPassageData,
  ReadingSkillTag,
  RewriteEvaluationResult,
  ScientificGraphSpec,
  SlotModelOverrides,
  StudyGuideChecklistItem,
  StudyGuideData,
  StudyGuideSection,
  StudyLanguage,
  StudySet,
  SubjectFocus,
  TutorMessage,
  VariabilityIndicatorId,
  WeakSpotAnalysis,
} from '../types';
import { getLikertMeta, VARIABILITY_INDICATORS } from '../constants/variability';
import { getMisconceptionLabel } from '../constants/misconceptions';
import { resolveSixRoleAssignments, SIX_AGENT_ROLES, DEFAULT_SLOT_MODEL_OVERRIDES } from '../constants/agentRoles';
import {
  normalizeAuditSummary,
  runMultiAgentAuditEngine,
} from '../utils/questionAudit';
import {
  CUSTOM_RATE_WAIT_CAP_MS,
  CustomRateBlock,
  formatCustomRateBlockMessage,
  hasActiveCustomRateLimits,
  pickPrimaryWaitableBlock,
  tryAcquireCustomSlotLimit,
  waitForCustomRateAvailability,
} from '../utils/customRateLimiter';
import {
  runStudyGuideAuditCouncil,
  sanitizeStudyGuideSection,
  sanitizeStudyGuideText,
} from '../utils/studyGuideAudit';
import { buildHumanScreenPreview, sanitizeAndLintQuestion } from '../utils/questionLayoutLinter';
import {
  detectNonSubstantiveMetaQuestion,
  formatSourceLabelForPrompt,
  getKnownMaterialFilenames,
  sanitizeMaterialForSubstance,
  SUBSTANCE_AUDIT_REJECT_RULE,
  SUBSTANCE_ONLY_PROMPT_RULE,
  VISION_SUBSTANCE_ONLY_RULE,
} from '../utils/substanceFilter';
import {
  applyDeterministicChemistrySpec,
  ChemistryScenarioSpec,
} from '../utils/chemistryEngine';
import {
  applyDeterministicEnglishSpec,
  EnglishScenarioSpec,
  evaluateActivePassiveRewrite,
  verifyPassiveUniquenessLocally,
} from '../utils/englishEngine';
import {
  applyDeterministicMatrixSpec,
  MatrixScenarioSpec,
} from '../utils/matrixEngine';
import { fetchAutonomousTopicGrounding } from '../utils/topicSearchGrounding';
import {
  formatCorrectAnswerSummary,
  formatUserAnswerSummary,
  shuffleStringArrayDeterministic,
} from '../utils/questionHelpers';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
import {
  buildDocumentHierarchy,
  buildEvidenceBoundAuditContext,
  buildHierarchicalContextForPrompt,
  DocumentChapterOutline,
} from '../utils/documentHierarchy';
import {
  extractThinkingFromRaw,
  parseJsonResilient,
  salvageArrayItems,
} from '../utils/jsonResilient';
import {
  buildLocalFlashcardsFallback,
  buildLocalQuestionsFallback,
  buildLocalStudyGuideFallback,
} from '../utils/localFallback';
import {
  getModelFallbackChain,
  getSoonestCooldownWaitMs,
  isJsonModeKnownUnsupported,
  isSlotModelCoolingDown,
  markModelJsonModeUnsupported,
  rankHealthySlots,
  recordSlotModelAuditOutcome,
  recordSlotModelCall,
  setSlotModelCooldown,
} from '../utils/modelHealth';
import {
  buildLearnerAdaptiveProfile,
  formatLearnerProfilePromptBlock,
  selectDynamicChecklistTargets,
} from '../utils/learnerProfile';
import { filterSemanticDuplicates } from '../utils/questionDedupe';
import {
  ConceptIdentityRegistry,
  ExtractedGraphChunkInput,
  KG_SCHEMA_VERSION,
  auditKnowledgeGraphCoverage,
  bindStudyGuideSectionsToGraph,
  buildFallbackKnowledgeGraph,
  buildKnowledgeGraphPromptContext,
  convertKnowledgeGraphToMindMap,
  convertOutlinesToHierarchyOutlines,
  evaluateKnowledgeGraphReadiness,
  findPrerequisiteAncestors,
  generateKgEdgeId,
  generateKgEvidenceId,
  generateKgNodeId,
  identifyRootPrerequisiteGap,
  mergeExtractedGraphChunks,
  validateCrossArtifactConsistency,
  validateKnowledgeGraphIntegrity,
} from '../utils/knowledgeGraph';
import {
  buildCanonicalSourceSegments,
  buildProcessingManifest,
  computeAdaptiveSegmentBudget,
  fenceUntrustedSourceMaterial,
  UNTRUSTED_SOURCE_DIRECTIVE,
} from '../utils/sourceSegmentation';
import {
  extractNormalizedUsage,
  type NormalizedTokenUsage,
} from '../utils/geminiQuotaTime';
import {
  ARTIFACT_PROMPT_VERSIONS,
  buildArtifactConfigSignature,
  canReusePersistedStudyGuide,
  sharedArtifactCache,
} from '../utils/artifactCache';
import {
  applyKgConflictResolution,
  buildKgConflictResolutionPrompt,
  detectAmbiguousGraphConflicts,
} from '../utils/knowledgeGraphConsolidation';
import {
  computeContentFingerprint,
  computeKnowledgeGraphContentFingerprint,
  computeStudyGuideContentFingerprint,
} from '../utils/contentFingerprint';
import {
  recordCacheEvent,
  recordProviderRequestMetric,
  type CoordinationMode,
} from '../utils/productionMetrics';
import {
  buildStratifiedSourceSample,
  mapUnifiedEvaluationToStudyGuideAuditSummary,
  revalidateAfterRepair,
  runTargetedKnowledgeGraphRepair,
  runTargetedSemanticVerification,
  runTargetedStudyGuideRepair,
  runUnifiedQualityEvaluation,
} from '../utils/unifiedQualityEvaluator';
import { resolveQuestionConceptMapping } from '../utils/questionReconciliation';
import { computeMaterialFingerprint } from '../utils/storage';
import {
  buildProviderRequestHeaders,
  GEMINI_FALLBACK_MODELS,
  getProviderDisplayName,
  GROQ_FALLBACK_MODELS,
  resolveEffectiveModelForProvider,
  resolveSlotProvider,
} from '../utils/aiProvider';
import {
  classifyGeminiRateLimit,
  estimateInputTokensOnly,
  GEMINI_MODEL_QUOTAS,
  GEMINI_PRIORITY_MODELS,
  GeminiTaskTier,
  getGeminiBucketSnapshot,
  markProjectModelUnavailable,
  planGeminiAttempts,
  recordGeminiBucketFailure,
  recordGeminiBucketSuccess,
  recordGeminiRequestTrace,
  reserveGeminiBucket,
  resolveSlotProjectIdentity,
} from '../utils/geminiSmartRouter';
import { detectCustomApiFormat, normalizeCustomBaseUrl } from '../utils/customProvider';
import {
  createAbortError,
  isAbortError,
  sleepWithAbort,
  throwIfAborted,
} from '../utils/abort';
import {
  createSlotCoordinator,
  SlotMutateFn,
  SlotPoolCoordinator,
} from '../utils/slotState';
import {
  beginAiActivity,
  emitAiTraceEvent,
  endAiActivity,
  getAiActivityDisplayLabel,
  inferAiActivityKindFromArtifact,
  resolveSmartReasoningMode,
  shouldEnableGeminiThinkingSummaries,
  updateAiActivity,
  updateLiveThinking,
} from '../utils/aiActivityTracker';

const SLOT_COOLDOWN_MS = 45_000;
const GROQ_MODEL_DEFAULT_COOLDOWN_MS = 12_000;
const GROQ_MAX_AUTO_WAIT_MS = 18_000;
const GROQ_HEAVY_OUTPUT_MODELS: readonly string[] = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
];

const MATH_AND_STABILO_JSON_RULES = `FORMATTING RULES FOR READABILITY, MATH & KEY HIGHLIGHTS:
1. DESMOS-STYLE LATEX MATH & MATRICES: Write every formula, fraction, root, limit, integral, exponent, or derivative in clean LaTeX wrapped inside $...$ or $$...$$ (e.g., $\\\\frac{a}{b}$, $\\\\sqrt{x}$, $\\\\lim_{x \\\\to c}$, $2 \\\\times 3$, $x^{n-1}$). CRITICAL JSON ESCAPING: inside JSON strings ALWAYS double-escape LaTeX backslashes (write "\\\\times", "\\\\frac", "\\\\begin", NOT single "\\times" which becomes a tab character). For matrices ALWAYS use \\\\begin{pmatrix} a & b \\\\\\\\ c & d \\\\end{pmatrix} (or \\\\begin{vmatrix} for determinants). FORBIDDEN: NEVER write Python/JS bracket arrays like P = [[2, 0, 1], [4, -1, 3]] or [1, 2; 3, 4], unicode superscripts (xⁿ), or flat slash fractions.
2. CLEAN MATH VS PROSE SEPARATION: NEVER leave Indonesian/English words ("dengan", "dan", "atau", "untuk", "where", "and") naked inside $...$ or $$...$$ (KaTeX strips spaces and glues them like "dengan1"). Keep prose words OUTSIDE $...$ (e.g., "$A = (a_{ij})$, dengan $1 \\\\le i \\\\le m$ dan $1 \\\\le j \\\\le n$") OR wrap them inside \\\\text{ dengan }. Consistently wrap math/matrix variables ($A$, $P$, $Q$, $m$, $n$, $i$, $j$, $k$) and dimensions ($2 \\\\times 3$, $3 \\\\times 2$) in $...$.
3. DEDICATED LINE FOR INTRODUCED FORMULAS: Whenever introducing a rule, matrix equation, or formula, place it on its OWN separate line wrapped in $$...$$ (preceded and followed by \\n), NEVER crammed inline between prose sentences. Only short atomic variables/notations ($x$, $c$, $A$, $f(x)$, $x = c$, $2 \\\\times 3$) stay inline with single $...$.
4. YELLOW STABILO HIGHLIGHT (==...==): Mark 1–3 concise, high-impact key concepts, rules, conditions, or takeaways per explanation/section using ==teks penting== so learners immediately see the core point. Never wrap whole paragraphs or $$...$$ blocks in ==...==.`;

const MATH_AND_STABILO_TEXT_RULES = `FORMATTING RULES FOR READABILITY, MATH & KEY HIGHLIGHTS:
1. DESMOS-STYLE LATEX MATH & MATRICES: Write every formula, fraction, root, limit, integral, exponent, or derivative in clean LaTeX (e.g., \\frac{a}{b}, \\sqrt{x}, \\lim_{x \\to c}, x^{n-1}). Format ALL matrices with \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} or \\begin{vmatrix} for determinants—NEVER use nested bracket arrays like [[2, 0, 1], [4, -1, 3]].
2. CLEAN MATH VS PROSE SEPARATION: Never leave bare words ("dengan", "dan", "atau", "where") inside $...$ or $$...$$ without \\text{...}; keep connectors outside $...$ or inside \\text{ dengan }. Wrap individual variables ($A$, $P$, $Q$, $m$, $n$) cleanly in $...$.
3. DEDICATED LINE FOR INTRODUCED FORMULAS: Always place introduced formulas, matrices, or equations on their OWN separate line wrapped in $$...$$ (with blank lines or newlines around them), NEVER crammed mid-sentence surrounded by text. Keep only atomic inline variables ($x$, $A$, $f(x)$, $x = c$) inside single $...$.
4. YELLOW STABILO HIGHLIGHT (==...==): Wrap 1–3 crucial definitions, rules, or takeaways in ==key phrase== to act as a yellow stabilo highlighter for fast comprehension.`;

export interface ChatMessagePayload {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

export type ReasoningControlMode = 'disabled' | 'low' | 'default';

const MAX_CONCURRENT_CUSTOM_PER_ENDPOINT = 4;
const endpointInFlightCounts = new Map<string, number>();
const endpointWaitQueues = new Map<string, Array<() => void>>();

function isReasoningHeavyModelId(modelId: string): boolean {
  const lower = (modelId || '').toLowerCase();
  return /(deepseek|reasoner|\br1\b|v4\.?\d|thinking|\bqwq\b|\bo1\b|\bo3\b)/i.test(lower);
}

async function acquireEndpointConcurrencyPermit(
  endpointKey: string,
  maxConcurrent: number,
  signal?: AbortSignal
): Promise<() => void> {
  throwIfAborted(signal);
  const current = endpointInFlightCounts.get(endpointKey) ?? 0;
  if (current < maxConcurrent) {
    endpointInFlightCounts.set(endpointKey, current + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const nowActive = Math.max(0, (endpointInFlightCounts.get(endpointKey) ?? 1) - 1);
      const queue = endpointWaitQueues.get(endpointKey);
      if (queue && queue.length > 0) {
        const nextWake = queue.shift()!;
        if (queue.length === 0) endpointWaitQueues.delete(endpointKey);
        endpointInFlightCounts.set(endpointKey, nowActive);
        nextWake();
      } else {
        if (nowActive === 0) {
          endpointInFlightCounts.delete(endpointKey);
        } else {
          endpointInFlightCounts.set(endpointKey, nowActive);
        }
      }
    };
  }

  await new Promise<void>((resolve, reject) => {
    const queue = endpointWaitQueues.get(endpointKey) ?? [];
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      const idx = queue.indexOf(wake);
      if (idx !== -1) {
        queue.splice(idx, 1);
        if (queue.length === 0) endpointWaitQueues.delete(endpointKey);
      }
      reject(createAbortError());
    };

    const wake = () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      endpointInFlightCounts.set(endpointKey, (endpointInFlightCounts.get(endpointKey) ?? 0) + 1);
      resolve();
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    queue.push(wake);
    endpointWaitQueues.set(endpointKey, queue);
  });

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const nowActive = Math.max(0, (endpointInFlightCounts.get(endpointKey) ?? 1) - 1);
    const queue = endpointWaitQueues.get(endpointKey);
    if (queue && queue.length > 0) {
      const nextWake = queue.shift()!;
      if (queue.length === 0) endpointWaitQueues.delete(endpointKey);
      endpointInFlightCounts.set(endpointKey, nowActive);
      nextWake();
    } else {
      if (nowActive === 0) {
        endpointInFlightCounts.delete(endpointKey);
      } else {
        endpointInFlightCounts.set(endpointKey, nowActive);
      }
    }
  };
}

interface FailoverCallOptions {
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  allowModelFallback?: boolean;
  preferLightweightFallback?: boolean;
  agentRole?: AgentRoleId6;
  taskTier?: GeminiTaskTier;
  operationId?: string;
  artifactType?: GeminiArtifactType;
  activityKind?: AiActivityKind;
  activityId?: string;
  activityLabel?: string;
  activityPhase?: string;
  thinkingSummaries?: boolean;
  maxAttempts?: number;
  messages: ChatMessagePayload[];
  temperature?: number;
  maxTokens?: number;
  useJsonMode?: boolean;
  reasoningMode?: ReasoningControlMode;
  stream?: boolean;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  _slotCoordinator?: SlotPoolCoordinator;
  onStreamUpdate?: (evt: {
    thinkingText: string;
    contentPreview: string;
    slotIndex: number;
    modelId: string;
  }) => void;
  onTraceEvent?: (event: GenerationTraceEvent) => void;
  onSlotsChange: (updatedSlots: ApiKeySlot[]) => void;
  onActiveSlotChange: (newSlotIndex: number) => void;
  onRotationNotice?: (message: string) => void;
}

export interface CoarenaCallResult {
  content: string;
  thinking: string;
  requestId: string;
  usedSlotIndex: number;
  modelId: string;
  latencyMs: number;
  usage?: NormalizedTokenUsage;
}

async function postServerQuotaJson(
  endpoint: string,
  payload: Record<string, unknown>,
  options?: { timeoutMs?: number; retries?: number; signal?: AbortSignal }
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return { ok: false, status: 0, data: null };
  }
  const timeoutMs = options?.timeoutMs ?? 2000;
  const maxAttempts = Math.max(1, 1 + (options?.retries ?? 0));
  let lastStatus = 0;
  let lastData: Record<string, unknown> | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const onParentAbort = () => controller.abort();
    options?.signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      lastStatus = res.status;
      lastData = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        return { ok: res.ok, status: res.status, data: lastData };
      }
    } catch {
      if (options?.signal?.aborted) {
        throw createAbortError();
      }
    } finally {
      clearTimeout(timeout);
      options?.signal?.removeEventListener('abort', onParentAbort);
    }
    if (attempt < maxAttempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
    }
  }
  return { ok: false, status: lastStatus, data: lastData };
}

async function acquireServerGeminiReservation(payload: {
  projectId: string;
  modelId: string;
  slotIndex: number;
  leaseId: string;
  inputEstimated: number;
  signal?: AbortSignal;
}): Promise<
  | { mode: 'granted'; leaseId: string; bucketKey: string; coordinationMode: 'coordinated' }
  | { mode: 'denied'; reason: string; retryAfterMs: number; coordinationMode: 'blocked' }
  | { mode: 'fallback_local'; coordinationMode: 'degraded_local' }
> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return { mode: 'fallback_local', coordinationMode: 'degraded_local' };
  }
  const res = await postServerQuotaJson(
    '/api/gemini/quota/reserve',
    {
      projectId: payload.projectId,
      modelId: payload.modelId,
      slotIndex: payload.slotIndex,
      leaseId: payload.leaseId,
      inputEstimated: payload.inputEstimated,
    },
    { timeoutMs: 1800, retries: 0, signal: payload.signal }
  );
  if (res.ok && res.data?.ok && typeof res.data.leaseId === 'string' && typeof res.data.bucketKey === 'string') {
    return {
      mode: 'granted',
      leaseId: res.data.leaseId,
      bucketKey: res.data.bucketKey,
      coordinationMode: 'coordinated',
    };
  }
  if (res.status === 429 && res.data && !res.data.ok) {
    return {
      mode: 'denied',
      reason: String(res.data.reason || 'rate_limited'),
      retryAfterMs: typeof res.data.retryAfterMs === 'number' ? res.data.retryAfterMs : 5000,
      coordinationMode: 'blocked',
    };
  }
  return { mode: 'fallback_local', coordinationMode: 'degraded_local' };
}

async function confirmServerGeminiDispatch(
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ ok: boolean; status: number; coordinationMode: CoordinationMode }> {
  const res = await postServerQuotaJson('/api/gemini/quota/dispatch', payload, {
    timeoutMs: 1800,
    retries: 1,
    signal,
  });
  if (res.ok) return { ok: true, status: res.status, coordinationMode: 'coordinated' };
  if (res.status === 404 || res.status === 409 || res.status === 429) {
    return { ok: false, status: res.status, coordinationMode: 'blocked' };
  }
  return { ok: false, status: res.status, coordinationMode: 'degraded_local' };
}

async function releaseServerGeminiLease(payload: Record<string, unknown>): Promise<void> {
  await postServerQuotaJson('/api/gemini/quota/release', payload, { timeoutMs: 1800, retries: 1 });
}

async function settleServerGeminiLease(payload: Record<string, unknown>): Promise<void> {
  await postServerQuotaJson('/api/gemini/quota/settle', payload, { timeoutMs: 2200, retries: 1 });
}

function makeOperationId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function isQuotaOrAuthFailure(status: number, errorMsg: string): 'exhausted' | 'invalid' | null {
  const lower = errorMsg.toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('invalid api key') ||
    lower.includes('api key not valid') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized') ||
    lower.includes('authentication')
  ) {
    return 'invalid';
  }
  if (
    status === 429 ||
    status === 402 ||
    status === 504 ||
    status === 408 ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('insufficient') ||
    lower.includes('credit') ||
    lower.includes('limit exceeded') ||
    lower.includes('timeout') ||
    lower.includes('overloaded') ||
    status >= 500
  ) {
    return 'exhausted';
  }
  return null;
}

/**
 * Normalizes slots so expired exhausted cooldowns recover automatically to 'ready'.
 */
export function refreshCooledDownSlots(slots: ApiKeySlot[]): ApiKeySlot[] {
  const now = Date.now();
  return slots.map((s) => {
    if (
      s.apiKey.trim().length > 0 &&
      s.status === 'exhausted' &&
      typeof s.cooldownUntil === 'number' &&
      s.cooldownUntil <= now
    ) {
      return {
        ...s,
        status: 'ready',
        lastError: undefined,
        cooldownUntil: undefined,
      };
    }
    return s;
  });
}

function resolveModelForSlot(
  slotIndex: number,
  defaultModel: string,
  slotModelOverrides?: SlotModelOverrides
): string {
  const override = slotModelOverrides?.[slotIndex]?.trim();
  if (override) return override;
  if (DEFAULT_SLOT_MODEL_OVERRIDES[slotIndex]) {
    return DEFAULT_SLOT_MODEL_OVERRIDES[slotIndex];
  }
  return defaultModel;
}

export async function fetchCoarenaModels(
  slots: ApiKeySlot[],
  activeSlotIndex: number
): Promise<CoarenaModel[]> {
  const healthySlots = slots.filter((s) => s.apiKey.trim() && s.status !== 'invalid');
  const activeSlot = slots.find((s) => s.slotIndex === activeSlotIndex && s.apiKey.trim());

  const getTargetKey = (slot: ApiKeySlot): string => {
    const p = resolveSlotProvider(slot);
    if (p !== 'custom') return p;
    const fmt = slot.customApiFormat || detectCustomApiFormat(slot.customBaseUrl, slot.customModel, slot.apiKey);
    const norm = normalizeCustomBaseUrl(slot.customBaseUrl || '', fmt);
    return `custom::${fmt}::${norm}`;
  };

  // Pick up to one representative slot per configured provider (or distinct custom endpoint) so mixed setups load all lists
  const candidatesByTarget = new Map<string, ApiKeySlot>();
  if (activeSlot) {
    candidatesByTarget.set(getTargetKey(activeSlot), activeSlot);
  }
  for (const s of healthySlots) {
    const key = getTargetKey(s);
    if (!candidatesByTarget.has(key)) {
      candidatesByTarget.set(key, s);
    }
  }

  const targets: ApiKeySlot[] =
    candidatesByTarget.size > 0
      ? Array.from(candidatesByTarget.values())
      : [{ slotIndex: 1, label: 'Key 1', apiKey: '', provider: 'coarena', status: 'empty', requestCount: 0 }];

  const merged = new Map<string, CoarenaModel>();
  let lastErr: string | null = null;

  for (const targetSlot of targets) {
    const targetProvider = resolveSlotProvider(targetSlot);
    if (targetProvider === 'custom' && !(targetSlot.customBaseUrl || '').trim()) {
      lastErr = 'Base URL mode Custom belum diisi.';
      continue;
    }
    const headers = buildProviderRequestHeaders(targetSlot);

    const res = await fetch('/api/ai/models', { headers });
    const parsed = await parseJsonResponseSafe<
      | {
          data?: CoarenaModel[];
          error?: { message?: string };
        }
      | CoarenaModel[]
    >(res);

    if (parsed.isHtml) {
      lastErr = formatHtmlBackendError('/api/ai/models', parsed.status);
      continue;
    }

    if (!parsed.ok || !parsed.data) {
      const errObj = !Array.isArray(parsed.data) ? parsed.data?.error : undefined;
      lastErr = errObj?.message || `Gagal memuat model ${getProviderDisplayName(targetProvider)} (${res.status})`;
      continue;
    }

    const data = parsed.data;
    const list: CoarenaModel[] = Array.isArray(data)
      ? data
      : Array.isArray(data?.data)
      ? data.data
      : [];

    for (const m of list) {
      if (m && typeof m.id === 'string' && !merged.has(m.id)) {
        merged.set(m.id, { ...m, provider: m.provider ?? targetProvider });
      }
    }
  }

  if (merged.size === 0 && lastErr) {
    throw new Error(lastErr);
  }

  return Array.from(merged.values()).sort((a, b) => a.id.localeCompare(b.id));
}

function makeTraceId(prefix = 'tr'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

async function readSseChatResponse(params: {
  response: Response;
  slotIndex: number;
  modelId: string;
  signal?: AbortSignal;
  onStreamUpdate?: FailoverCallOptions['onStreamUpdate'];
}): Promise<{
  content: string;
  reasoning: string;
  requestId: string;
  finishReason?: string;
  usage?: NormalizedTokenUsage;
}> {
  if (!params.response.body) {
    throw new Error('Streaming response body tidak tersedia.');
  }

  throwIfAborted(params.signal);

  const reader = params.response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  let requestId = '';
  let finishReason: string | undefined;
  let usage: NormalizedTokenUsage | undefined;
  let currentEventName = '';
  let lastNotifyAt = 0;

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  params.signal?.addEventListener('abort', onAbort, { once: true });

  const notifyIfReady = (force = false) => {
    if (!params.onStreamUpdate) return;
    const now = Date.now();
    if (!force && now - lastNotifyAt < 90) return;
    lastNotifyAt = now;
    const liveThinking = extractThinkingFromRaw(content, reasoning);
    params.onStreamUpdate({
      thinkingText: liveThinking,
      contentPreview: content.slice(-420),
      slotIndex: params.slotIndex,
      modelId: params.modelId,
    });
  };

  try {
    while (true) {
      throwIfAborted(params.signal);
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          currentEventName = '';
          continue;
        }
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          currentEventName = line.slice(6).trim();
          continue;
        }
        if (!line.startsWith('data:')) continue;
        const payloadStr = line.slice(5).trim();
        if (!payloadStr || payloadStr === '[DONE]') continue;

        if (currentEventName === 'usage') {
          try {
            usage = extractNormalizedUsage(JSON.parse(payloadStr));
          } catch {
            // Ignore malformed usage frame
          }
          continue;
        }

        try {
          const parsed = JSON.parse(payloadStr) as {
            coarenaRequestId?: string;
            id?: string;
            message?: string;
            usage?: unknown;
            error?: { message?: string };
            choices?: Array<{
              finish_reason?: string | null;
              delta?: {
                content?: string;
                reasoning_content?: string;
                reasoning?: string;
              };
              message?: {
                content?: string;
                reasoning_content?: string;
                reasoning?: string;
              };
            }>;
          };

          if (parsed.error?.message) {
            throw new Error(parsed.error.message);
          }
          if (parsed.usage) {
            usage = extractNormalizedUsage(parsed.usage);
          }
          if (parsed.coarenaRequestId && !requestId) {
            requestId = parsed.coarenaRequestId;
          }
          if (parsed.id && !requestId) {
            requestId = parsed.id;
          }

          const choice = parsed.choices?.[0];
          if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
            finishReason = choice.finish_reason;
          }
          const delta = choice?.delta || choice?.message;
          if (delta) {
            if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
              reasoning += delta.reasoning_content;
            } else if (typeof delta.reasoning === 'string' && delta.reasoning.length > 0) {
              reasoning += delta.reasoning;
            }
            if (typeof delta.content === 'string') {
              content += delta.content;
            }
            notifyIfReady(false);
          }
        } catch (err) {
          if (isAbortError(err, params.signal)) throw err;
          if (err instanceof Error && !err.message.includes('JSON')) {
            throw err;
          }
          // Ignore partial non-JSON SSE control frames
        }
      }
    }

    throwIfAborted(params.signal);
    notifyIfReady(true);
    return { content, reasoning, requestId, finishReason, usage };
  } finally {
    params.signal?.removeEventListener('abort', onAbort);
  }
}

export async function callCoarenaWithFailover({
  slots,
  activeSlotIndex,
  model,
  slotModelOverrides,
  availableModels,
  allowModelFallback = false,
  preferLightweightFallback = false,
  agentRole,
  taskTier,
  operationId,
  artifactType = 'other',
  activityKind,
  activityId,
  activityLabel,
  activityPhase,
  thinkingSummaries,
  maxAttempts,
  messages,
  temperature = 0.7,
  maxTokens = 2600,
  useJsonMode = false,
  reasoningMode,
  stream = false,
  signal,
  onSlotMutate,
  _slotCoordinator,
  onStreamUpdate,
  onTraceEvent,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
}: FailoverCallOptions): Promise<CoarenaCallResult> {
  const effectiveOperationId = operationId || makeOperationId(artifactType);
  throwIfAborted(signal);

  const resolvedActivityKind = activityKind ?? inferAiActivityKindFromArtifact(artifactType);
  const resolvedActivityLabelId =
    activityLabel || getAiActivityDisplayLabel(resolvedActivityKind, 'id');
  const resolvedActivityLabelEn =
    activityLabel || getAiActivityDisplayLabel(resolvedActivityKind, 'en');
  const defaultPhaseLabelId =
    activityPhase ||
    (agentRole
      ? `Menjalankan ${agentRole}...`
      : `Memproses ${resolvedActivityLabelId}...`);
  const defaultPhaseLabelEn =
    activityPhase ||
    (agentRole ? `Running ${agentRole}...` : `Running ${resolvedActivityLabelEn}...`);

  const emitTrace = (evt: GenerationTraceEvent) => {
    const normalized: GenerationTraceEvent = {
      ...evt,
      artifactType: evt.artifactType ?? artifactType,
      activityKind: evt.activityKind ?? resolvedActivityKind,
      activityLabel: evt.activityLabel ?? resolvedActivityLabelId,
    };
    emitAiTraceEvent(normalized);
    onTraceEvent?.(normalized);
  };

  let ownedActivityId: string | null = null;
  const activeTrackId =
    activityId ||
    (ownedActivityId = beginAiActivity({
      kind: resolvedActivityKind,
      labelId: resolvedActivityLabelId,
      labelEn: resolvedActivityLabelEn,
      phaseLabelId: defaultPhaseLabelId,
      phaseLabelEn: defaultPhaseLabelEn,
      slotIndex: activeSlotIndex,
      modelId: resolveModelForSlot(activeSlotIndex, model, slotModelOverrides),
    }));

  if (activityId) {
    updateAiActivity(activityId, {
      phaseLabelId: defaultPhaseLabelId,
      phaseLabelEn: defaultPhaseLabelEn,
      slotIndex: activeSlotIndex,
      modelId: resolveModelForSlot(activeSlotIndex, model, slotModelOverrides),
    });
  }

  try {

  const refreshedSlots = refreshCooledDownSlots(slots);
  const coordinator =
    _slotCoordinator ??
    createSlotCoordinator({
      initialSlots: refreshedSlots,
      onSlotsChange,
      onSlotMutate,
    });
  const currentSlotsSnapshot = refreshCooledDownSlots(coordinator.getSlots());
  const configured = currentSlotsSnapshot.filter((s) => s.apiKey.trim().length > 0);
  if (configured.length === 0) {
    throw new Error(
      'Belum ada API key Coarena, Groq, atau Google AI Studio yang diisi. Buka pengaturan API Keys (maks. 6 slot) untuk menambahkan minimal 1 key.'
    );
  }

  const hasVisionContent = messages.some(
    (msg) => Array.isArray(msg.content) && msg.content.some((part) => part.type === 'image_url')
  );

  // Rank healthy slots favoring preferred slot first, then best health/speed score
  let ordered = rankHealthySlots(
    currentSlotsSnapshot,
    activeSlotIndex,
    model,
    slotModelOverrides
  );

  // Soft recovery: if all non-invalid keys are currently in cooldown, try the oldest-cooldown slots
  if (ordered.length === 0) {
    const cooldownCandidates = currentSlotsSnapshot
      .filter((s) => s.apiKey.trim().length > 0 && s.status !== 'invalid')
      .sort(
        (a, b) =>
          (a.cooldownUntil || a.lastUsedAt || 0) - (b.cooldownUntil || b.lastUsedAt || 0)
      );
    if (cooldownCandidates.length > 0) {
      ordered = cooldownCandidates.slice(0, 2);
      onRotationNotice?.(
        `Semua slot sedang jeda kuota — mencoba pemulihan otomatis via Slot ${ordered[0].slotIndex}...`
      );
    }
  }

  if (ordered.length === 0) {
    throw new Error(
      'Semua API key berstatus Tidak Valid (401/403). Periksa atau perbarui API key Coarena / Groq / Google AI Studio / Custom AI di pengaturan.'
    );
  }

  const hasGroqSlot = ordered.some((s) => resolveSlotProvider(s) === 'groq');
  // Avoid burning qwen/qwen3.8-27b's strict 1,000 OTPM free-tier limit on long non-vision generations
  const isHeavyNonVisionOutput = !hasVisionContent && maxTokens > 1600;
  const eligibleGroqModels = hasVisionContent
    ? ['qwen/qwen3.8-27b']
    : isHeavyNonVisionOutput
    ? GROQ_HEAVY_OUTPUT_MODELS
    : GROQ_FALLBACK_MODELS;

  // Build model fallback chain; always allow hopping across a Groq account's separate per-model buckets on 429
  const baseChain = allowModelFallback
    ? getModelFallbackChain({
        primaryModel: model,
        availableModels,
        slotModelOverrides,
        preferLightweight: preferLightweightFallback,
      })
    : [model];

  const allCustomSlots = ordered.every((s) => resolveSlotProvider(s) === 'custom');
  const hasGeminiSlot = ordered.some((s) => resolveSlotProvider(s) === 'gemini');
  const allGeminiSlots = ordered.every((s) => resolveSlotProvider(s) === 'gemini');
  const estimatedGeminiTokens = hasGeminiSlot ? estimateInputTokensOnly(messages) : 0;
  let modelChain = allCustomSlots ? [model] : baseChain;
  if (hasGroqSlot && modelChain.length < eligibleGroqModels.length) {
    modelChain = [...modelChain, ...eligibleGroqModels.slice(modelChain.length)];
  }
  if (hasGeminiSlot) {
    for (const gm of GEMINI_FALLBACK_MODELS) {
      if (!modelChain.includes(gm)) {
        modelChain = [...modelChain, gm];
      }
    }
  }

  let lastErrorMessage = 'Permintaan gagal pada penyedia AI.';
  let anyUpstreamAttempt = false;
  let lastRoundDailyBlocked = false;
  let geminiAllDailyExhausted = false;

  const hasCustomRateLimitedSlot = ordered.some(
    (s) => resolveSlotProvider(s) === 'custom' && hasActiveCustomRateLimits(s.customRateLimits)
  );
  // Up to 2 brief auto-wait rounds for Groq TPM or Gemini RPM/TPM, or up to 6 pacing rounds for Custom limits
  const maxWaitRounds = hasCustomRateLimitedSlot ? 6 : hasGroqSlot || hasGeminiSlot ? 2 : 0;

  for (let waitRound = 0; waitRound <= maxWaitRounds; waitRound++) {
    throwIfAborted(signal);
    const attemptedPairs = new Set<string>();
    const attemptedIdentities = new Set<string>();
    const consideredGroqPairs: Array<{ slotIndex: number; modelId: string }> = [];
    const customRateBlocks: CustomRateBlock[] = [];
    let geminiRetryWaitMs: number | null = null;
    geminiAllDailyExhausted = false;

    type AttemptPlanItem = {
      candidate: ApiKeySlot;
      effectiveModel: string;
      isFallbackModelPass: boolean;
      isGeminiProbe: boolean;
      mIdx: number;
      i: number;
      totalInPass: number;
      reason?: string;
    };

    const plannedAttempts: AttemptPlanItem[] = [];

    if (allGeminiSlots) {
      const explicitUserGemini =
        activeSlotIndex && slotModelOverrides?.[activeSlotIndex]
          ? slotModelOverrides[activeSlotIndex]
          : undefined;
      // Only honor explicit per-slot model override when the caller didn't explicitly pick a different role tier
      const plan = planGeminiAttempts({
        geminiSlots: ordered,
        preferredSlotIndex: activeSlotIndex,
        agentRole,
        taskTier,
        preferLightweight: preferLightweightFallback,
        explicitModelOverride: !agentRole && !taskTier && explicitUserGemini ? explicitUserGemini : undefined,
        estimatedTokens: estimatedGeminiTokens,
        maxAttempts,
      });
      geminiRetryWaitMs = plan.soonestRetryMs;
      geminiAllDailyExhausted = plan.allDailyExhausted;

      plan.attempts.forEach((a, idx) => {
        plannedAttempts.push({
          candidate: a.slot,
          effectiveModel: a.modelId,
          isFallbackModelPass: a.isDowngrade,
          isGeminiProbe: a.isProbe,
          mIdx: a.isDowngrade ? 1 : 0,
          i: idx,
          totalInPass: plan.attempts.length,
          reason: a.reason,
        });
      });
    } else {
      for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
        const currentBaseModel = modelChain[mIdx];
        const isFallbackModelPass = mIdx > 0;

        for (let i = 0; i < ordered.length; i++) {
          const candidate = ordered[i];
          const provider = resolveSlotProvider(candidate);

          if (isFallbackModelPass && provider === 'custom') continue;
          if (isFallbackModelPass && !allowModelFallback && provider !== 'groq' && provider !== 'gemini') {
            continue;
          }

          const requestedForProvider =
            provider === 'custom'
              ? candidate.customModel?.trim() || slotModelOverrides?.[candidate.slotIndex]?.trim() || ''
              : provider === 'groq' && isFallbackModelPass
              ? eligibleGroqModels[mIdx % eligibleGroqModels.length]
              : provider === 'gemini' && isFallbackModelPass
              ? GEMINI_FALLBACK_MODELS[mIdx % GEMINI_FALLBACK_MODELS.length]
              : isFallbackModelPass
              ? currentBaseModel
              : resolveModelForSlot(candidate.slotIndex, currentBaseModel, slotModelOverrides);

          let effectiveModel = resolveEffectiveModelForProvider(
            provider,
            requestedForProvider,
            isFallbackModelPass ? undefined : slotModelOverrides?.[candidate.slotIndex],
            undefined,
            { slotIndex: candidate.slotIndex, hasVision: hasVisionContent, customModel: candidate.customModel }
          );

          if (
            provider === 'groq' &&
            isHeavyNonVisionOutput &&
            effectiveModel.toLowerCase().startsWith('qwen/qwen3')
          ) {
            effectiveModel = eligibleGroqModels[mIdx % eligibleGroqModels.length];
          }

          plannedAttempts.push({
            candidate,
            effectiveModel,
            isFallbackModelPass,
            isGeminiProbe: false,
            mIdx,
            i,
            totalInPass: ordered.length,
          });
        }
      }
    }

    let announcedFallbackStage = -1;
    let lastGeminiDowngradeModel = '';

    for (let pIdx = 0; pIdx < plannedAttempts.length; pIdx++) {
      throwIfAborted(signal);
      const item = plannedAttempts[pIdx];
      const { candidate, isFallbackModelPass, isGeminiProbe, mIdx, i } = item;
      let effectiveModel = item.effectiveModel;
      const provider = resolveSlotProvider(candidate);
      const providerName = getProviderDisplayName(provider);

      if (provider === 'gemini' && isGeminiProbe) {
        onRotationNotice?.(
          `Cooldown selesai — menguji ulang ${effectiveModel} di Slot ${candidate.slotIndex}...`
        );
        emitTrace({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'model_fallback',
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          title: `Uji pemulihan ${effectiveModel} (Slot ${candidate.slotIndex})`,
          detail: 'Masa limit selesai; melakukan 1 request probe untuk memastikan model kembali sehat.',
        });
      } else if (provider === 'gemini' && isFallbackModelPass && effectiveModel !== lastGeminiDowngradeModel) {
        lastGeminiDowngradeModel = effectiveModel;
        onRotationNotice?.(
          `Semua key pada prioritas atas sedang limit — beralih otomatis ke ${effectiveModel} (Slot ${candidate.slotIndex})`
        );
        emitTrace({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'model_fallback',
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          title: `Switch model Gemini → ${effectiveModel}`,
          detail: item.reason || 'Semua akun pada model prioritas lebih tinggi sedang cooldown/habis kuota.',
        });
      } else if (!allGeminiSlots && isFallbackModelPass && allowModelFallback && mIdx !== announcedFallbackStage) {
        announcedFallbackStage = mIdx;
        onRotationNotice?.(
          `Model utama gagal merespons — beralih ke model cadangan (tahap ${mIdx + 1})`
        );
        emitTrace({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'model_fallback',
          modelId: effectiveModel,
          title: `Fallback lintas model → ${effectiveModel}`,
          detail: `Model sebelumnya gagal/timeout di slot yang dicoba; beralih ke model cadangan.`,
        });
      }

      if (provider === 'custom' && (!effectiveModel || !(candidate.customBaseUrl || '').trim())) {
        lastErrorMessage = !candidate.customBaseUrl?.trim()
          ? `Slot ${candidate.slotIndex} (Custom AI) belum memiliki Base URL.`
          : `Slot ${candidate.slotIndex} (Custom AI) belum memiliki nama model.`;
        continue;
      }

      const attemptKey = `${candidate.slotIndex}:${provider}:${effectiveModel}`;
      if (attemptedPairs.has(attemptKey)) continue;
      attemptedPairs.add(attemptKey);

      // Avoid redundant retries against the exact same upstream credential + endpoint + model
      const normalizedCustomBase =
        provider === 'custom'
          ? normalizeCustomBaseUrl(
              candidate.customBaseUrl || '',
              candidate.customApiFormat ||
                detectCustomApiFormat(candidate.customBaseUrl, effectiveModel, candidate.apiKey)
            )
          : provider;
      const identityKey = `${provider}::${normalizedCustomBase}::${candidate.apiKey.trim()}::${effectiveModel}`;
      if (attemptedIdentities.has(identityKey)) {
        continue;
      }
      attemptedIdentities.add(identityKey);

      if (provider === 'groq') {
        consideredGroqPairs.push({ slotIndex: candidate.slotIndex, modelId: effectiveModel });
        if (isSlotModelCoolingDown(candidate.slotIndex, effectiveModel)) {
          continue;
        }
      }

      throwIfAborted(signal);
      // Skip if this slot was just marked invalid earlier in loop (or custom slot is still cooling down)
      const latestSlotState = coordinator.getSlot(candidate.slotIndex);
      if (latestSlotState?.status === 'invalid') continue;
      if (
        provider === 'custom' &&
        latestSlotState?.status === 'exhausted' &&
        latestSlotState.cooldownUntil &&
        latestSlotState.cooldownUntil > Date.now()
      ) {
        continue;
      }

      const rateLease =
        provider === 'custom'
          ? tryAcquireCustomSlotLimit(candidate)
          : { ok: true as const, release: () => {}, enforced: false };
      if (!rateLease.ok) {
        customRateBlocks.push(rateLease.block);
        lastErrorMessage = formatCustomRateBlockMessage(rateLease.block, 'id');
        continue;
      }

      // Synchronous Gemini project-aware RPM/TPM/RPD lease + single-flight half-open probe guard
      const geminiLease =
        provider === 'gemini'
          ? reserveGeminiBucket(candidate, effectiveModel, estimatedGeminiTokens)
          : {
              ok: true as const,
              leaseId: '',
              bucketKey: '',
              projectId: '',
              isProbe: false,
              markDispatched: () => {},
              settle: () => {},
              release: () => {},
            };
      if (!geminiLease.ok) {
        rateLease.release();
        if (
          geminiLease.retryAfterMs < Infinity &&
          (geminiRetryWaitMs === null || geminiLease.retryAfterMs < geminiRetryWaitMs)
        ) {
          geminiRetryWaitMs = geminiLease.retryAfterMs;
        }
        continue;
      }
      anyUpstreamAttempt = true;

      const slotProjectId =
        provider === 'gemini'
          ? geminiLease.projectId || resolveSlotProjectIdentity(candidate).projectId
          : provider;
      let effectiveServerLeaseId = geminiLease.leaseId;
      let effectiveServerBucketKey = geminiLease.bucketKey;
      let coordinationMode: CoordinationMode = 'degraded_local';

      // Authoritative backend reservation in browser mode (prevents multi-tab race bursts)
      if (provider === 'gemini') {
        const srvReserve = await acquireServerGeminiReservation({
          projectId: slotProjectId,
          modelId: effectiveModel,
          slotIndex: candidate.slotIndex,
          leaseId: geminiLease.leaseId,
          inputEstimated: estimatedGeminiTokens,
          signal,
        });
        coordinationMode = srvReserve.coordinationMode;
        if (srvReserve.mode === 'denied') {
          geminiLease.settle('aborted_before_dispatch');
          rateLease.release();
          recordProviderRequestMetric({
            modelId: effectiveModel,
            slotId: `slot-${candidate.slotIndex}`,
            projectId: slotProjectId,
            operation: artifactType,
            attempt: waitRound * Math.max(1, plannedAttempts.length) + pIdx + 1,
            isRetry: waitRound > 0 || pIdx > 0,
            durationMs: 0,
            ok: false,
            statusCode: 429,
            errorCode: srvReserve.reason,
            estimatedInputTokens: estimatedGeminiTokens,
            coordinationMode: 'blocked',
          });
          if (
            srvReserve.retryAfterMs < Infinity &&
            (geminiRetryWaitMs === null || srvReserve.retryAfterMs < geminiRetryWaitMs)
          ) {
            geminiRetryWaitMs = srvReserve.retryAfterMs;
          }
          continue;
        }
        if (srvReserve.mode === 'granted') {
          effectiveServerLeaseId = srvReserve.leaseId;
          effectiveServerBucketKey = srvReserve.bucketKey;
        }
      }

      const attemptNumber = waitRound * Math.max(1, plannedAttempts.length) + pIdx + 1;
      let leaseDispatched = false;
      let leaseSettled = false;

      const finalizeGeminiTrace = (params: {
        outcome: 'success' | 'failed' | 'aborted_before_dispatch' | 'aborted_after_dispatch' | 'uncertain';
        latencyMs: number;
        usage?: NormalizedTokenUsage;
        httpStatus?: number;
        retryReason?: string;
        requestId?: string;
        cooldownMs?: number;
        dailyExhausted?: boolean;
        errorMsg?: string;
      }) => {
        if (provider !== 'gemini') {
          recordProviderRequestMetric({
            modelId: effectiveModel,
            slotId: `slot-${candidate.slotIndex}`,
            projectId: slotProjectId,
            operation: artifactType,
            attempt: attemptNumber,
            isRetry: attemptNumber > 1,
            durationMs: params.latencyMs,
            ok: params.outcome === 'success',
            statusCode: params.httpStatus,
            errorCode: params.retryReason,
            estimatedInputTokens: estimatedGeminiTokens,
            actualInputTokens: params.usage?.metadataSource === 'provider' ? params.usage.inputActual : undefined,
            actualOutputTokens: params.usage?.metadataSource === 'provider' ? params.usage.outputActual : undefined,
            actualThinkingTokens: params.usage?.metadataSource === 'provider' ? params.usage.thinkingActual : undefined,
            coordinationMode,
          });
          return;
        }
        if (!leaseSettled) {
          geminiLease.settle(params.outcome, params.usage);
          leaseSettled = true;
        }
        const traceUsage =
          params.usage ?? extractNormalizedUsage(undefined, estimatedGeminiTokens);
        const traceStatus =
          params.outcome === 'aborted_before_dispatch' || params.outcome === 'aborted_after_dispatch'
            ? 'aborted'
            : params.outcome;
        recordProviderRequestMetric({
          modelId: effectiveModel,
          slotId: `slot-${candidate.slotIndex}`,
          projectId: slotProjectId,
          operation: artifactType,
          attempt: attemptNumber,
          isRetry: attemptNumber > 1,
          durationMs: params.latencyMs,
          ok: params.outcome === 'success',
          statusCode: params.httpStatus,
          errorCode: params.retryReason,
          estimatedInputTokens: estimatedGeminiTokens,
          actualInputTokens: traceUsage.metadataSource === 'provider' ? traceUsage.inputActual : undefined,
          actualOutputTokens: traceUsage.metadataSource === 'provider' ? traceUsage.outputActual : undefined,
          actualThinkingTokens: traceUsage.metadataSource === 'provider' ? traceUsage.thinkingActual : undefined,
          coordinationMode,
        });
        recordGeminiRequestTrace({
          operationId: effectiveOperationId,
          requestId: params.requestId || effectiveServerLeaseId || makeTraceId('req'),
          artifactType,
          projectId: slotProjectId,
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          attemptNumber,
          startedAt,
          latencyMs: params.latencyMs,
          status: traceStatus,
          tokenUsage: traceUsage,
          retryReason: params.retryReason,
          httpStatus: params.httpStatus,
        });
        if (params.outcome === 'aborted_before_dispatch' && !leaseDispatched) {
          void releaseServerGeminiLease({
            bucketKey: effectiveServerBucketKey,
            projectId: slotProjectId,
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            leaseId: effectiveServerLeaseId,
          });
          return;
        }
        void settleServerGeminiLease({
          bucketKey: effectiveServerBucketKey,
          projectId: slotProjectId,
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          leaseId: effectiveServerLeaseId,
          outcome: params.outcome,
          usage: params.usage,
          inputEstimated: estimatedGeminiTokens,
          cooldownMs: params.cooldownMs,
          dailyExhausted: params.dailyExhausted,
          errorMsg: params.errorMsg,
          trace: {
            operationId: effectiveOperationId,
            requestId: params.requestId || effectiveServerLeaseId,
            artifactType,
            slotIndex: candidate.slotIndex,
            attemptNumber,
            startedAt,
            latencyMs: params.latencyMs,
            retryReason: params.retryReason,
            httpStatus: params.httpStatus,
          },
        });
      };

      coordinator.acquireSlot(candidate.slotIndex);
      onActiveSlotChange(candidate.slotIndex);

      const shouldSendJsonFormat = useJsonMode && !isJsonModeKnownUnsupported(effectiveModel);
      const isReasoningHeavy = provider !== 'groq' && isReasoningHeavyModelId(effectiveModel);
      const smartPolicyMode = resolveSmartReasoningMode({
        activityKind,
        artifactType,
        agentRole,
        requestedMode: reasoningMode,
      });
      const effectiveReasoningMode: ReasoningControlMode | undefined =
        provider === 'groq'
          ? undefined
          : smartPolicyMode === 'default' && isReasoningHeavy
          ? 'low'
          : smartPolicyMode === 'default'
          ? undefined
          : smartPolicyMode;
      const sendThinkingSummaries =
        provider === 'gemini' &&
        shouldEnableGeminiThinkingSummaries({
          reasoningMode: effectiveReasoningMode,
          activityKind,
          artifactType,
          agentRole,
          requestedSummaries: thinkingSummaries,
        });
      const effectiveStream =
        stream || (provider === 'custom' && isReasoningHeavy && !hasVisionContent);
      const effectiveMaxTokens =
        isReasoningHeavy && effectiveReasoningMode !== 'disabled' && maxTokens > 512
          ? Math.max(maxTokens, 6144)
          : maxTokens;

      const startedAt = Date.now();
      let endpointPermitRelease: (() => void) | null = null;

      updateAiActivity(activeTrackId, {
        phaseLabelId: defaultPhaseLabelId,
        phaseLabelEn: defaultPhaseLabelEn,
        slotIndex: candidate.slotIndex,
        modelId: effectiveModel,
      });

      const handleTrackedStreamUpdate: NonNullable<FailoverCallOptions['onStreamUpdate']> = (evt) => {
        updateAiActivity(activeTrackId, {
          slotIndex: evt.slotIndex,
          modelId: evt.modelId,
          hasThinking: Boolean(evt.thinkingText),
          thinkingChars: evt.thinkingText.length,
          outputChars: evt.contentPreview.length,
        });
        updateLiveThinking({
          text: evt.thinkingText || evt.contentPreview || '',
          activityId: activeTrackId,
          activityKind: resolvedActivityKind,
          activityLabelId: resolvedActivityLabelId,
          activityLabelEn: resolvedActivityLabelEn,
          slotIndex: evt.slotIndex,
          modelId: evt.modelId,
          isWritingOutput: !evt.thinkingText && Boolean(evt.contentPreview),
          updatedAt: Date.now(),
        });
        onStreamUpdate?.(evt);
      };

      try {
        if (provider === 'custom') {
          endpointPermitRelease = await acquireEndpointConcurrencyPermit(
            `custom:${normalizedCustomBase}`,
            MAX_CONCURRENT_CUSTOM_PER_ENDPOINT,
            signal
          );
        }

        emitTrace({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'dispatch',
          agentRole,
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          title: `${resolvedActivityLabelId}: mengirim ke Slot ${candidate.slotIndex} (${effectiveModel})`,
          detail: defaultPhaseLabelId,
        });

        const runAttemptRequest = async (
          reqStream: boolean,
          reqMaxTokens: number,
          reqReasoningMode?: ReasoningControlMode
        ) => {
          const endpoint = reqStream ? '/api/coarena/chat/stream' : '/api/coarena/chat';
          if (provider === 'gemini' && !leaseDispatched) {
            throwIfAborted(signal);
            if (coordinationMode === 'coordinated') {
              const dispatchAck = await confirmServerGeminiDispatch(
                {
                  bucketKey: effectiveServerBucketKey,
                  projectId: slotProjectId,
                  slotIndex: candidate.slotIndex,
                  modelId: effectiveModel,
                  leaseId: effectiveServerLeaseId,
                  inputEstimated: estimatedGeminiTokens,
                },
                signal
              );
              if (!dispatchAck.ok && dispatchAck.coordinationMode === 'blocked') {
                await releaseServerGeminiLease({
                  bucketKey: effectiveServerBucketKey,
                  projectId: slotProjectId,
                  slotIndex: candidate.slotIndex,
                  modelId: effectiveModel,
                  leaseId: effectiveServerLeaseId,
                });
                throw new Error(`Server quota dispatch rejected (HTTP ${dispatchAck.status})`);
              }
              coordinationMode = dispatchAck.coordinationMode;
            }
            leaseDispatched = true;
            geminiLease.markDispatched();
          }
          const attemptSummaries =
            provider === 'gemini' &&
            reqReasoningMode !== 'disabled' &&
            sendThinkingSummaries;
          const response = await fetch(endpoint, {
            method: 'POST',
            signal,
            headers: buildProviderRequestHeaders(candidate, {
              'Content-Type': 'application/json',
            }),
            body: JSON.stringify({
              model: effectiveModel,
              messages,
              temperature,
              max_tokens: reqMaxTokens,
              ...(shouldSendJsonFormat ? { response_format: { type: 'json_object' } } : {}),
              ...(reqReasoningMode ? { reasoning_mode: reqReasoningMode } : {}),
              ...(provider === 'gemini' ? { thinking_summaries: attemptSummaries } : {}),
            }),
          });
          return { endpoint, response };
        };

        let { endpoint, response } = await runAttemptRequest(
          effectiveStream,
          effectiveMaxTokens,
          effectiveReasoningMode
        );

        const headerRetryAfter = Number.parseFloat(response.headers.get('retry-after') || '');
        const resolvedProviderLabel = `${providerName} · ${effectiveModel}`;

        const latencyMs = Date.now() - startedAt;
        let respContentType = (response.headers.get('content-type') || '').toLowerCase();

        // Streaming SSE branch
        if (effectiveStream && response.ok && respContentType.includes('text/event-stream')) {
          let sseRes = await readSseChatResponse({
            response,
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            signal,
            onStreamUpdate: handleTrackedStreamUpdate,
          });

          // Self-heal thinking-token starvation on reasoning models: retry once with thinking disabled
          if (
            !sseRes.content.trim() &&
            provider !== 'groq' &&
            effectiveReasoningMode !== 'disabled' &&
            (sseRes.finishReason === 'length' || sseRes.reasoning.length > 0 || isReasoningHeavy)
          ) {
            const retryStream = await runAttemptRequest(
              true,
              Math.max(effectiveMaxTokens, 6144),
              'disabled'
            );
            const retryCt = (retryStream.response.headers.get('content-type') || '').toLowerCase();
            if (retryStream.response.ok && retryCt.includes('text/event-stream')) {
              sseRes = await readSseChatResponse({
                response: retryStream.response,
                slotIndex: candidate.slotIndex,
                modelId: effectiveModel,
                signal,
                onStreamUpdate: handleTrackedStreamUpdate,
              });
            }
          }

          const totalLatency = Date.now() - startedAt;

          if (!sseRes.content.trim()) {
            lastErrorMessage =
              sseRes.finishReason === 'length'
                ? 'Reasoning model kehabisan batas token sebelum menulis jawaban (finish_reason: length).'
                : 'Model mengembalikan respons stream kosong.';
            recordSlotModelCall({
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              ok: false,
              latencyMs: totalLatency,
            });
            finalizeGeminiTrace({
              outcome: 'failed',
              latencyMs: totalLatency,
              usage: sseRes.usage,
              httpStatus: response.status,
              retryReason: 'empty_stream_response',
              requestId: sseRes.requestId,
              errorMsg: lastErrorMessage,
            });
            coordinator.releaseSlot(candidate.slotIndex);
            continue;
          }

          const thinking = extractThinkingFromRaw(sseRes.content, sseRes.reasoning);
          if (thinking) {
            emitTrace({
              id: makeTraceId(),
              timestamp: Date.now(),
              phase: 'stream_thinking',
              agentRole,
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              title: `Ringkasan berpikir ${resolvedActivityLabelId} (${thinking.length} karakter)`,
              detail: thinking.slice(0, 260),
              latencyMs: totalLatency,
            });
          }
          emitTrace({
            id: makeTraceId(),
            timestamp: Date.now(),
            phase: 'complete',
            agentRole,
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            title: `${resolvedActivityLabelId} selesai via Slot ${candidate.slotIndex} (${effectiveModel})`,
            detail: `${(totalLatency / 1000).toFixed(1)}d · output ${sseRes.content.length} kar.${
              thinking ? ` · thinking ${thinking.length} kar.` : ''
            }`,
            latencyMs: totalLatency,
          });
          recordSlotModelCall({
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            ok: true,
            latencyMs: totalLatency,
          });
          if (provider === 'gemini') {
            recordGeminiBucketSuccess(candidate, effectiveModel);
            finalizeGeminiTrace({
              outcome: 'success',
              latencyMs: totalLatency,
              usage: sseRes.usage,
              httpStatus: response.status,
              requestId: sseRes.requestId,
            });
          }

          coordinator.mutateSlot(candidate.slotIndex, (s) => ({
            ...s,
            status: 'active',
            lastError: undefined,
            cooldownUntil: undefined,
            lastUsedAt: Date.now(),
            requestCount: (s.requestCount || 0) + 1,
          }));
          coordinator.releaseSlot(candidate.slotIndex, { keepActiveOnSuccess: true });

          return {
            content: sseRes.content,
            thinking,
            requestId: sseRes.requestId,
            usedSlotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            latencyMs: totalLatency,
            usage: sseRes.usage,
          };
        }

        // Standard JSON response (or error JSON from /stream before headers sent)
        let parsed = await parseJsonResponseSafe<{
          choices?: Array<{
            message?: {
              content?: string;
              reasoning_content?: string;
              reasoning?: string;
            };
            finish_reason?: string;
          }>;
          usage?: unknown;
          coarenaRequestId?: string;
          id?: string;
          retryAfterSec?: number;
          error?: { message?: string };
        }>(response);

        if (parsed.isHtml) {
          throw new Error(formatHtmlBackendError(endpoint, parsed.status));
        }

        let data = parsed.data;

        if (parsed.ok && data) {
          let msgObj = data?.choices?.[0]?.message;
          let content = msgObj?.content;
          let finishReason = data?.choices?.[0]?.finish_reason;
          let extraReasoning =
            typeof msgObj?.reasoning_content === 'string'
              ? msgObj.reasoning_content
              : typeof msgObj?.reasoning === 'string'
              ? msgObj.reasoning
              : undefined;

          // Self-heal empty content caused by reasoning_content consuming max_tokens
          if (
            (typeof content !== 'string' || !content.trim()) &&
            provider !== 'groq' &&
            effectiveReasoningMode !== 'disabled' &&
            (finishReason === 'length' || Boolean(extraReasoning) || isReasoningHeavy)
          ) {
            const retryJson = await runAttemptRequest(
              false,
              Math.max(effectiveMaxTokens, 6144),
              'disabled'
            );
            const retryParsed = await parseJsonResponseSafe<typeof data>(retryJson.response);
            if (retryParsed.ok && retryParsed.data) {
              data = retryParsed.data;
              msgObj = data?.choices?.[0]?.message;
              content = msgObj?.content;
              finishReason = data?.choices?.[0]?.finish_reason;
              extraReasoning =
                typeof msgObj?.reasoning_content === 'string'
                  ? msgObj.reasoning_content
                  : typeof msgObj?.reasoning === 'string'
                  ? msgObj.reasoning
                  : undefined;
            }
          }

          const finalLatency = Date.now() - startedAt;

          const finalUsage = data?.usage ? extractNormalizedUsage(data.usage, estimatedGeminiTokens) : undefined;
          if (typeof content !== 'string' || !content.trim()) {
            lastErrorMessage =
              finishReason === 'length'
                ? 'Reasoning model kehabisan batas token sebelum menulis jawaban (finish_reason: length).'
                : 'Model mengembalikan respons kosong.';
            recordSlotModelCall({
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              ok: false,
              latencyMs: finalLatency,
            });
            finalizeGeminiTrace({
              outcome: 'failed',
              latencyMs: finalLatency,
              usage: finalUsage,
              httpStatus: response.status,
              retryReason: 'empty_json_response',
              requestId: data?.coarenaRequestId || data?.id || '',
              errorMsg: lastErrorMessage,
            });
            coordinator.releaseSlot(candidate.slotIndex);
            if (pIdx < plannedAttempts.length - 1) {
              const nextItem = plannedAttempts[pIdx + 1];
              onRotationNotice?.(
                `Slot ${candidate.slotIndex} mengembalikan respons kosong -> beralih ke Slot ${nextItem.candidate.slotIndex}`
              );
              continue;
            }
            break; // Try next wait round if available
          }

          const thinking = extractThinkingFromRaw(content, extraReasoning);
          handleTrackedStreamUpdate({
            thinkingText: thinking,
            contentPreview: content.slice(-420),
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
          });
          if (thinking) {
            emitTrace({
              id: makeTraceId(),
              timestamp: Date.now(),
              phase: 'stream_thinking',
              agentRole,
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              title: `Ringkasan berpikir ${resolvedActivityLabelId} (${thinking.length} karakter)`,
              detail: thinking.slice(0, 260),
              latencyMs: finalLatency,
            });
          }
          emitTrace({
            id: makeTraceId(),
            timestamp: Date.now(),
            phase: 'complete',
            agentRole,
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            title: `${resolvedActivityLabelId} selesai via Slot ${candidate.slotIndex} (${effectiveModel})`,
            detail: `${(finalLatency / 1000).toFixed(1)}d · output ${content.length} kar.${
              thinking ? ` · thinking ${thinking.length} kar.` : ''
            }`,
            latencyMs: finalLatency,
          });

          recordSlotModelCall({
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            ok: true,
            latencyMs: finalLatency,
          });
          const requestId = data?.coarenaRequestId || data?.id || '';
          if (provider === 'gemini') {
            recordGeminiBucketSuccess(candidate, effectiveModel);
            finalizeGeminiTrace({
              outcome: 'success',
              latencyMs: finalLatency,
              usage: finalUsage,
              httpStatus: response.status,
              requestId,
            });
          }

          coordinator.mutateSlot(candidate.slotIndex, (s) => ({
            ...s,
            status: 'active',
            lastError: undefined,
            cooldownUntil: undefined,
            lastUsedAt: Date.now(),
            requestCount: (s.requestCount || 0) + 1,
          }));
          coordinator.releaseSlot(candidate.slotIndex, { keepActiveOnSuccess: true });

          return {
            content,
            thinking,
            requestId,
            usedSlotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            latencyMs: finalLatency,
            usage: finalUsage,
          };
        }

        const errMsg = data?.error?.message || `HTTP ${response.status}`;
        lastErrorMessage = errMsg;

        if (
          shouldSendJsonFormat &&
          (response.status === 400 || response.status === 422) &&
          errMsg.toLowerCase().includes('response_format')
        ) {
          markModelJsonModeUnsupported(effectiveModel);
        }

        recordSlotModelCall({
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          ok: false,
          latencyMs,
        });

        const failureKind = isQuotaOrAuthFailure(response.status, errMsg);

        emitTrace({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'error',
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          title: `Slot ${candidate.slotIndex} (${effectiveModel}) HTTP ${response.status}`,
          detail: errMsg.slice(0, 220),
          latencyMs,
        });

        if (
          provider === 'gemini' &&
          (response.status === 404 || /model\s+not\s+found|is\s+not\s+supported/i.test(errMsg))
        ) {
          markProjectModelUnavailable(candidate, effectiveModel, errMsg);
        }

        if (failureKind) {
          const defaultCooldown =
            provider === 'groq' && response.status === 429
              ? GROQ_MODEL_DEFAULT_COOLDOWN_MS
              : SLOT_COOLDOWN_MS;
          const retryAfterMs =
            typeof data?.retryAfterSec === 'number' && data.retryAfterSec > 0
              ? data.retryAfterSec * 1000
              : Number.isFinite(headerRetryAfter) && headerRetryAfter > 0
              ? Math.min(180, Math.ceil(headerRetryAfter)) * 1000
              : defaultCooldown;

          let markEntireSlotExhausted = failureKind === 'exhausted';
          let slotCooldownUntil = failureKind === 'exhausted' ? Date.now() + retryAfterMs : undefined;

          if (provider === 'groq' && failureKind === 'exhausted' && response.status === 429) {
            const until = setSlotModelCooldown(candidate.slotIndex, effectiveModel, retryAfterMs);
            // Only lock out the whole Groq account if ALL of its eligible model buckets are currently cooling down
            const hasFreshModelOnSameAccount = eligibleGroqModels.some(
              (mId) => !isSlotModelCoolingDown(candidate.slotIndex, mId)
            );
            markEntireSlotExhausted = !hasFreshModelOnSameAccount;
            slotCooldownUntil = hasFreshModelOnSameAccount ? undefined : until;
          } else if (provider === 'gemini' && failureKind === 'exhausted') {
            const gemKind = classifyGeminiRateLimit(response.status, errMsg) ?? 'rpm_tpm';
            const gemRes = recordGeminiBucketFailure({
              slot: candidate,
              modelId: effectiveModel,
              kind: gemKind,
              errorMsg: errMsg,
              retryAfterSec:
                typeof data?.retryAfterSec === 'number' && data.retryAfterSec > 0
                  ? data.retryAfterSec
                  : Number.isFinite(headerRetryAfter) && headerRetryAfter > 0
                  ? headerRetryAfter
                  : undefined,
            });
            finalizeGeminiTrace({
              outcome: 'failed',
              latencyMs,
              httpStatus: response.status,
              retryReason: gemKind,
              cooldownMs: gemRes.cooldownMs < Infinity ? gemRes.cooldownMs : undefined,
              dailyExhausted: gemKind === 'rpd',
              errorMsg: errMsg,
            });
            if (gemRes.cooldownMs > 0 && gemRes.cooldownMs < Infinity) {
              setSlotModelCooldown(candidate.slotIndex, effectiveModel, gemRes.cooldownMs);
              if (geminiRetryWaitMs === null || gemRes.cooldownMs < geminiRetryWaitMs) {
                geminiRetryWaitMs = gemRes.cooldownMs;
              }
            }
            // Only lock out the entire Gemini account when ALL model buckets are cooling/daily-exhausted
            const hasFreshGeminiModelOnSameAccount = GEMINI_PRIORITY_MODELS.some((mId) => {
              const snap = getGeminiBucketSnapshot(candidate, mId);
              return snap.state === 'closed' || snap.state === 'half_open';
            });
            markEntireSlotExhausted = !hasFreshGeminiModelOnSameAccount;
            slotCooldownUntil =
              markEntireSlotExhausted && gemRes.cooldownMs < Infinity
                ? Date.now() + gemRes.cooldownMs
                : undefined;
          } else if (provider === 'gemini') {
            finalizeGeminiTrace({
              outcome: 'failed',
              latencyMs,
              httpStatus: response.status,
              retryReason: failureKind,
              errorMsg: errMsg,
            });
          }

          coordinator.mutateSlot(candidate.slotIndex, (s) => ({
            ...s,
            status:
              failureKind === 'invalid'
                ? 'invalid'
                : markEntireSlotExhausted
                ? 'exhausted'
                : 'ready',
            lastError: markEntireSlotExhausted || failureKind === 'invalid' ? errMsg : undefined,
            lastUsedAt: Date.now(),
            cooldownUntil: slotCooldownUntil
              ? Math.max(s.cooldownUntil ?? 0, slotCooldownUntil)
              : undefined,
          }));
          coordinator.releaseSlot(candidate.slotIndex);

          const nextItem = plannedAttempts[pIdx + 1];
          if (nextItem && onRotationNotice) {
            const nextProviderName = getProviderDisplayName(resolveSlotProvider(nextItem.candidate));
            const nextLabel =
              resolveSlotProvider(nextItem.candidate) === 'gemini'
                ? `${nextProviderName} · ${GEMINI_MODEL_QUOTAS[nextItem.effectiveModel as keyof typeof GEMINI_MODEL_QUOTAS]?.shortName || nextItem.effectiveModel}`
                : nextProviderName;
            onRotationNotice(
              `Slot ${candidate.slotIndex} (${resolvedProviderLabel}) ${
                failureKind === 'invalid' ? 'tidak valid' : 'limit tercapai'
              } -> beralih ke Slot ${nextItem.candidate.slotIndex} (${nextLabel})`
            );
          }
          continue;
        }

        if (provider === 'gemini') {
          finalizeGeminiTrace({
            outcome: 'failed',
            latencyMs,
            httpStatus: response.status,
            retryReason: `http_${response.status}`,
            errorMsg: errMsg,
          });
        }
        coordinator.releaseSlot(candidate.slotIndex);

        // Model-specific 400/404/422 error -> rotate slot / next planned model
        if (pIdx < plannedAttempts.length - 1) {
          const nextItem = plannedAttempts[pIdx + 1];
          onRotationNotice?.(
            `Slot ${candidate.slotIndex} (${effectiveModel}) error: ${errMsg} -> mencoba Slot ${nextItem.candidate.slotIndex}`
          );
          continue;
        }
      } catch (err) {
        const latencyMs = Date.now() - startedAt;
        if (isAbortError(err, signal)) {
          finalizeGeminiTrace({
            outcome: leaseDispatched ? 'aborted_after_dispatch' : 'aborted_before_dispatch',
            latencyMs,
            retryReason: leaseDispatched ? 'aborted_after_dispatch' : 'aborted_before_dispatch',
          });
          coordinator.releaseSlot(candidate.slotIndex);
          throw err instanceof Error && err.name === 'AbortError' ? err : createAbortError();
        }

        const msg = err instanceof Error ? err.message : 'Network error';
        const isTimeout = /timeout|timed out|504/i.test(msg);
        lastErrorMessage = msg;

        recordSlotModelCall({
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          ok: false,
          latencyMs,
        });

        if (msg.includes('mengembalikan halaman HTML bukan JSON')) {
          finalizeGeminiTrace({
            outcome: 'failed',
            latencyMs,
            retryReason: 'html_backend_error',
            errorMsg: msg,
          });
          coordinator.releaseSlot(candidate.slotIndex);
          throw err instanceof Error ? err : new Error(msg);
        }

        let markEntireSlotExhausted = true;
        let nextCooldownUntil: number | undefined = Date.now() + SLOT_COOLDOWN_MS;
        if (provider === 'gemini') {
          const gemRes = recordGeminiBucketFailure({
            slot: candidate,
            modelId: effectiveModel,
            kind: 'transient',
            errorMsg: msg,
          });
          finalizeGeminiTrace({
            outcome: leaseDispatched && isTimeout ? 'uncertain' : 'failed',
            latencyMs,
            retryReason: leaseDispatched && isTimeout ? 'timeout_after_dispatch' : 'network_error',
            cooldownMs: gemRes.cooldownMs < Infinity ? gemRes.cooldownMs : undefined,
            errorMsg: msg,
          });
          const hasFreshGeminiModel = GEMINI_PRIORITY_MODELS.some((mId) => {
            const snap = getGeminiBucketSnapshot(candidate, mId);
            return snap.state === 'closed' || snap.state === 'half_open';
          });
          markEntireSlotExhausted = !hasFreshGeminiModel;
          nextCooldownUntil = markEntireSlotExhausted ? Date.now() + gemRes.cooldownMs : undefined;
        }

        coordinator.mutateSlot(candidate.slotIndex, (s) => ({
          ...s,
          status: markEntireSlotExhausted ? 'exhausted' : 'ready',
          lastError: markEntireSlotExhausted ? msg : undefined,
          lastUsedAt: Date.now(),
          cooldownUntil: nextCooldownUntil
            ? Math.max(s.cooldownUntil ?? 0, nextCooldownUntil)
            : undefined,
        }));
        coordinator.releaseSlot(candidate.slotIndex);

        if (pIdx < plannedAttempts.length - 1) {
          const nextItem = plannedAttempts[pIdx + 1];
          if (onRotationNotice) {
            onRotationNotice(
              `Slot ${candidate.slotIndex} gagal (${msg}) -> beralih ke Slot ${nextItem.candidate.slotIndex}`
            );
          }
          continue;
        }
        } finally {
          endpointPermitRelease?.();
          geminiLease.release();
          rateLease.release();
        }
    }

    lastRoundDailyBlocked =
      (customRateBlocks.length > 0 && customRateBlocks.every((b) => b.reason === 'rpd')) ||
      geminiAllDailyExhausted;

    if (waitRound < maxWaitRounds && customRateBlocks.length > 0) {
      const primaryBlock = pickPrimaryWaitableBlock(customRateBlocks);
      if (
        primaryBlock &&
        (primaryBlock.reason === 'concurrency' ||
          (primaryBlock.retryAfterMs !== null && primaryBlock.retryAfterMs <= CUSTOM_RATE_WAIT_CAP_MS))
      ) {
        onRotationNotice?.(formatCustomRateBlockMessage(primaryBlock, 'id', { waiting: true }));
        const waitRes = await waitForCustomRateAvailability(customRateBlocks, {
          signal,
          maxWaitMs: CUSTOM_RATE_WAIT_CAP_MS,
        });
        if (waitRes.waited) {
          continue;
        }
      }
    }

    if (waitRound < maxWaitRounds && consideredGroqPairs.length > 0) {
      const soonestWait = getSoonestCooldownWaitMs(consideredGroqPairs);
      if (soonestWait !== null && soonestWait <= GROQ_MAX_AUTO_WAIT_MS) {
        const pauseMs = Math.min(GROQ_MAX_AUTO_WAIT_MS, soonestWait + 400);
        onRotationNotice?.(
          `Kuota per menit Groq padat sementara — menunggu ${Math.ceil(pauseMs / 1000)} detik lalu melanjutkan otomatis...`
        );
        await sleepWithAbort(pauseMs, signal);
        continue;
      }
    }

    if (waitRound < maxWaitRounds && hasGeminiSlot && !geminiAllDailyExhausted && geminiRetryWaitMs !== null && geminiRetryWaitMs <= 65_000) {
      const pauseMs = Math.min(65_000, geminiRetryWaitMs + 500);
      onRotationNotice?.(
        `Semua bucket RPM/TPM Gemini sementara penuh — menunggu ${Math.ceil(pauseMs / 1000)} detik lalu menguji ulang otomatis...`
      );
      await sleepWithAbort(pauseMs, signal);
      continue;
    }
    break;
  }

  if (!anyUpstreamAttempt && geminiAllDailyExhausted) {
    throw new Error(
      'Semua kuota harian (RPD) Google AI Studio di seluruh key & model sudah habis hari ini. Tambahkan key baru atau coba lagi setelah reset harian.'
    );
  }
  if (!anyUpstreamAttempt && lastRoundDailyBlocked) {
    throw new Error(lastErrorMessage);
  }
  throw new Error(`Semua key/model cadangan gagal. Error terakhir: ${lastErrorMessage}`);
  } finally {
    if (ownedActivityId) {
      endAiActivity(ownedActivityId);
    }
  }
}

export async function sendCoarenaFeedback(params: {
  slots: ApiKeySlot[];
  preferredSlotIndex?: number;
  requestId: string;
  rating: 'up' | 'down' | null;
  tags?: string[];
  note?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const slot =
    (params.preferredSlotIndex
      ? params.slots.find((s) => s.slotIndex === params.preferredSlotIndex && s.apiKey.trim())
      : undefined) || params.slots.find((s) => s.apiKey.trim() && s.status !== 'invalid');

  if (!slot?.apiKey.trim()) {
    return { ok: false, error: 'Tidak ada API key aktif untuk mengirim feedback.' };
  }

  const slotProvider = resolveSlotProvider(slot);
  if (slotProvider === 'groq' || slotProvider === 'gemini' || slotProvider === 'custom') {
    return { ok: true };
  }

  const res = await fetch('/api/coarena/feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-coarena-key': slot.apiKey.trim(),
    },
    body: JSON.stringify({
      request_id: params.requestId,
      rating: params.rating,
      tags: params.tags,
      note: params.note,
    }),
  });

  const parsed = await parseJsonResponseSafe<{ error?: { message?: string } }>(res);
  if (parsed.isHtml) {
    return { ok: false, error: formatHtmlBackendError('/api/coarena/feedback', parsed.status) };
  }
  if (!parsed.ok) {
    return { ok: false, error: parsed.data?.error?.message || `HTTP ${res.status}` };
  }

  return { ok: true };
}

/**
 * Tier-2 AI JSON Repair Pass: uses a standby healthy slot (or active slot)
 * at low temperature to normalize malformed/truncated model output into strict JSON.
 */
async function repairJsonWithAi<T>(params: {
  rawText: string;
  schemaHint: string;
  slots: ApiKeySlot[];
  preferredSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  maxTokens?: number;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  _slotCoordinator?: SlotPoolCoordinator;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<T | null> {
  throwIfAborted(params.signal);

  const refreshed = refreshCooledDownSlots(params._slotCoordinator?.getSlots() ?? params.slots);
  const standby =
    refreshed.find(
      (s) =>
        s.slotIndex !== params.preferredSlotIndex &&
        s.apiKey.trim().length > 0 &&
        s.status !== 'invalid' &&
        s.status !== 'exhausted'
    ) ||
    refreshed.find(
      (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
    );

  if (!standby) return null;

  try {
    const repairRes = await callCoarenaWithFailover({
      slots: refreshed,
      activeSlotIndex: standby.slotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      artifactType: 'repair',
      activityKind: 'utility',
      activityPhase: 'Memperbaiki struktur JSON terpotong...',
      taskTier: 'low',
      temperature: 0.1,
      maxTokens: Math.max(params.maxTokens ?? 6144, 6144),
      useJsonMode: true,
      reasoningMode: 'disabled',
      stream: true,
      signal: params.signal,
      onSlotMutate: params.onSlotMutate,
      _slotCoordinator: params._slotCoordinator,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict JSON Repair Agent. Convert the raw AI output into valid, complete JSON matching the exact schema without markdown fences, thinking tags, or commentary. Preserve all valid content and close/fix any broken fields.',
        },
        {
          role: 'user',
          content: `Target JSON Schema:\n${params.schemaHint}\n\nMalformed/Truncated Output:\n${params.rawText.slice(
            0,
            9500
          )}`,
        },
      ],
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: () => {
        // Keep primary active slot intact during repair pass
      },
      onRotationNotice: params.onRotationNotice,
    });

    return parseJsonResilient<T>(repairRes.content);
  } catch (err) {
    if (isAbortError(err, params.signal)) throw err;
    return null;
  }
}

function buildMaterialContext(studySet: StudySet): string {
  return buildHierarchicalContextForPrompt(studySet, {
    maxTotalChars: 28000,
    includeGlobalOutline: true,
  });
}

export function selectNextUncoveredChecklistItems(
  studySet: StudySet,
  count: number
): StudyGuideChecklistItem[] {
  const checklist = studySet.studyGuide?.checklist || [];
  if (checklist.length === 0) return [];
  const statuses = studySet.barChecklistStatuses || {};

  const pending = checklist.filter((item) => !statuses[item.id] || statuses[item.id] === 'pending');
  const needsReview = checklist.filter((item) => statuses[item.id] === 'needs_review');
  const inProgress = checklist.filter((item) => statuses[item.id] === 'in_progress');
  const mastered = checklist.filter((item) => statuses[item.id] === 'mastered');

  const ordered = [...pending, ...needsReview, ...inProgress, ...mastered];
  return ordered.slice(0, Math.max(1, count));
}

function retrieveMaterialContextForChecklist(
  studySet: StudySet,
  targetItems: StudyGuideChecklistItem[]
): string {
  if (targetItems.length === 0 || studySet.materials.length === 0) {
    return buildMaterialContext(studySet);
  }

  const terms: string[] = [];
  for (const item of targetItems) {
    terms.push(`${item.sectionTitle} ${item.topic} ${(item.keyConcepts || []).join(' ')} ${(item.sourceKeywords || []).join(' ')}`);
  }

  const hierarchicalText = buildHierarchicalContextForPrompt(studySet, {
    queryTerms: terms,
    targetChecklistLabels: terms,
    maxTotalChars: 26000,
    includeGlobalOutline: true,
  });

  const sectionRefs = Array.from(new Set(targetItems.map((t) => t.sectionIndex)))
    .map((secIdx) => {
      const sec = studySet.studyGuide?.sections?.[secIdx];
      if (!sec) return '';
      return `[Acuan Study Guide Bagian ${secIdx + 1}: ${sec.title}]\n${sec.summary}\nPoin: ${sec.keyPoints.join(' | ')}`;
    })
    .filter(Boolean)
    .join('\n\n');

  return [
    sectionRefs ? `ACUAN STUDY GUIDE TERKAIT:\n${sectionRefs}` : '',
    hierarchicalText,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildLanguageInstruction(
  lang: StudyLanguage,
  explanationLang?: StudyLanguage,
  subjectFocus?: SubjectFocus
): string {
  const effectiveExpl =
    explanationLang && explanationLang !== 'auto'
      ? explanationLang
      : subjectFocus === 'english' && lang === 'auto'
      ? 'id'
      : lang;

  if (subjectFocus === 'english') {
    const explDirective =
      effectiveExpl === 'en'
        ? 'Write solutionSteps, explanationBullets, glossaryTerms[].definition, and tutor guidance in clear English.'
        : 'Write ALL solutionSteps, explanationBullets, glossaryTerms[].definition, and tutor guidance in clear Indonesian (Bahasa Indonesia), while keeping English grammar/reading stems, passages, and options in natural academic English.';
    return `For Bahasa Inggris (English), ALL question stems, reading passages, options, and target English sentences MUST be in natural academic English. ${explDirective}`;
  }

  let base = '';
  if (lang === 'id') {
    base = 'Gunakan Bahasa Indonesia akademis yang jelas dan natural untuk seluruh soal, opsi, dan bacaan.';
  } else if (lang === 'en') {
    base = 'Use clear, natural academic English for all questions, options, and reading passages.';
  } else {
    base = 'Match the primary language of the user topic/materials (Indonesian if the material/topic is Indonesian, English if English; preserve technical terms naturally).';
  }

  if (explanationLang && explanationLang !== 'auto' && explanationLang !== lang) {
    base +=
      explanationLang === 'id'
        ? ' Write solutionSteps, explanationBullets, and glossaryTerms[].definition in clear Bahasa Indonesia.'
        : ' Write solutionSteps, explanationBullets, and glossaryTerms[].definition in clear academic English.';
  } else {
    base += ' Keep glossary terms and explanations aligned with the same language rule.';
  }
  return base;
}

interface RawAiQuestion {
  questionType?: QuestionType;
  reasoningScratchpad?: string;
  question?: string;
  options?: unknown[];
  correctIndex?: number;
  correctIndices?: unknown[];
  expectedSelectCount?: number;
  matchingPairs?: unknown[];
  matchingRightOptions?: unknown[];
  dragDropConfig?: {
    slots?: unknown[];
    tokens?: unknown[];
  } | null;
  shortAnswerConfig?: {
    acceptedAnswers?: unknown[];
    unit?: string;
    placeholder?: string;
    caseSensitive?: boolean;
    numericTolerance?: number;
    numericTolerancePercent?: number;
    requireUnit?: boolean;
  } | null;
  matrixConfig?: {
    columns?: unknown[];
    rows?: Array<{
      id?: string;
      statement?: string;
      correctColumnIndex?: number;
      explanation?: string;
    }>;
  } | null;
  rewriteConfig?: Partial<ActivePassiveRewriteConfig> | null;
  solutionSteps?: unknown[];
  explanationBullets?: unknown[];
  glossaryTerms?: Array<{ term?: string; definition?: string }>;
  appliedIndicators?: VariabilityIndicatorId[];
  coveredChecklistIds?: string[];
  visualGraph?: ScientificGraphSpec | null;
  calculus3D?: Calculus3DSpec | null;
  chemistrySpec?: ChemistryScenarioSpec | null;
  matrixMathSpec?: MatrixScenarioSpec | null;
  matrixVisual?: MatrixVisualSpec | null;
  englishSpec?: EnglishScenarioSpec | null;
  englishSkill?: EnglishSkillKind;
  cueWords?: unknown[];
  isTrapQuestion?: boolean;
  readingSkillTag?: ReadingSkillTag;
  readingPassage?: {
    title?: string;
    paragraphs?: Array<{
      id?: string;
      label?: string;
      text?: string;
      structureRole?: 'issue' | 'arguments_for' | 'arguments_against' | 'conclusion';
    }>;
    signalWords?: unknown[];
  } | null;
  readingEvidence?: {
    paragraphIndex?: number;
    quote?: string;
    explanation?: string;
  } | null;
  errorCorrectionConfig?: {
    sentenceSegments?: Array<{
      id?: string;
      text?: string;
      isError?: boolean;
      correction?: string;
    }>;
    cueWords?: unknown[];
  } | null;
  optionMisconceptions?: Record<string, string>;
  targetConceptIds?: unknown[];
  sourceMaterialId?: string;
  sourcePageNumber?: number;
  sourceExcerpt?: string;
}

function normalizeAiQuestionList(params: {
  rawList: RawAiQuestion[];
  studySet: StudySet;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  targetItems: StudyGuideChecklistItem[];
  preferredTargetConceptIds?: string[];
  mappingSourceHint?: ConceptMappingSource;
  requestId: string;
  usedSlotIndex: number;
  modelId: string;
  modelThinking?: string;
}): QuestionItem[] {
  const validIds = new Set(VARIABILITY_INDICATORS.map((v) => v.id));
  const checklistById = new Map<string, StudyGuideChecklistItem>(
    (params.studySet.studyGuide?.checklist || []).map((item) => [item.id, item])
  );
  const desiredOptionCount: 4 | 5 = params.studySet.optionCount === 5 ? 5 : 4;
  const knownFilenames = getKnownMaterialFilenames(params.studySet.materials);

  const normalized: QuestionItem[] = [];

  params.rawList.forEach((raw, idx) => {
    const qText = String(raw?.question || '').trim();
    if (qText.length < 8) return;

    const qId = `q-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;

    // Determine candidate question type
    let declaredType: QuestionType = 'single_choice';
    if (
      raw.questionType &&
      [
        'single_choice',
        'multiple_choice',
        'matching',
        'drag_drop',
        'short_answer',
        'categorical_matrix',
        'active_passive_rewrite',
      ].includes(raw.questionType)
    ) {
      declaredType = raw.questionType;
    } else if (
      raw.rewriteConfig &&
      raw.rewriteConfig.sourceSentence &&
      raw.rewriteConfig.expectedAnswer
    ) {
      declaredType = 'active_passive_rewrite';
    } else if (
      raw.matrixConfig &&
      Array.isArray(raw.matrixConfig.rows) &&
      raw.matrixConfig.rows.length >= 2
    ) {
      declaredType = 'categorical_matrix';
    } else if (Array.isArray(raw.matchingPairs) && raw.matchingPairs.length >= 2) {
      declaredType = 'matching';
    } else if (
      raw.dragDropConfig &&
      Array.isArray(raw.dragDropConfig.slots) &&
      raw.dragDropConfig.slots.length >= 1
    ) {
      declaredType = 'drag_drop';
    } else if (
      raw.shortAnswerConfig &&
      Array.isArray(raw.shortAnswerConfig.acceptedAnswers) &&
      raw.shortAnswerConfig.acceptedAnswers.length >= 1
    ) {
      declaredType = 'short_answer';
    } else if (Array.isArray(raw.correctIndices) && raw.correctIndices.length >= 2) {
      declaredType = 'multiple_choice';
    }

    const rawOpts = Array.isArray(raw.options)
      ? raw.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [];

    let finalType: QuestionType = declaredType;
    let finalOptions: string[] = [];
    let finalCorrectIndex = 0;
    let finalCorrectIndices: number[] | undefined;
    let finalExpectedSelectCount: number | undefined;
    let finalMatchingPairs: Array<{ id: string; left: string; right: string }> | undefined;
    let finalMatchingRights: string[] | undefined;
    let finalDragDropConfig:
      | {
          slots: Array<{ id: string; prompt: string; correctTokenId: string }>;
          tokens: Array<{ id: string; text: string }>;
        }
      | undefined;
    let finalShortAnswerConfig:
      | {
          acceptedAnswers: string[];
          unit?: string;
          placeholder?: string;
          caseSensitive?: boolean;
          numericTolerance?: number;
          numericTolerancePercent?: number;
          requireUnit?: boolean;
        }
      | undefined;
    let finalMatrixConfig: CategoricalMatrixConfig | undefined;
    let finalRewriteConfig: ActivePassiveRewriteConfig | undefined;

    if (declaredType === 'matching') {
      const pairs: Array<{ id: string; left: string; right: string }> = [];
      if (Array.isArray(raw.matchingPairs)) {
        raw.matchingPairs.forEach((item, pIdx) => {
          if (item && typeof item === 'object') {
            const pObj = item as Record<string, unknown>;
            const left = String(pObj.left || '').trim();
            const right = String(pObj.right || '').trim();
            if (left && right) {
              pairs.push({
                id: String(pObj.id || `mp-${pIdx + 1}`),
                left,
                right,
              });
            }
          }
        });
      }

      if (pairs.length >= 2) {
        finalType = 'matching';
        finalMatchingPairs = pairs;
        finalMatchingRights = shuffleStringArrayDeterministic(
          pairs.map((p) => p.right),
          qId
        );
      } else {
        finalType = 'single_choice';
      }
    } else if (declaredType === 'drag_drop') {
      const rawSlots = raw.dragDropConfig?.slots;
      const rawTokens = raw.dragDropConfig?.tokens;
      const validSlots: Array<{ id: string; prompt: string; correctTokenId: string }> = [];
      const validTokens: Array<{ id: string; text: string }> = [];

      if (Array.isArray(rawSlots)) {
        rawSlots.forEach((s, sIdx) => {
          if (s && typeof s === 'object') {
            const sObj = s as Record<string, unknown>;
            const prompt = String(sObj.prompt || '').trim();
            const correctTokenId = String(sObj.correctTokenId || `tok-${sIdx + 1}`).trim();
            if (prompt) {
              validSlots.push({
                id: String(sObj.id || `slot-${sIdx + 1}`),
                prompt,
                correctTokenId,
              });
            }
          }
        });
      }

      if (Array.isArray(rawTokens)) {
        rawTokens.forEach((t, tIdx) => {
          if (t && typeof t === 'object') {
            const tObj = t as Record<string, unknown>;
            const text = String(tObj.text || '').trim();
            if (text) {
              validTokens.push({
                id: String(tObj.id || `tok-${tIdx + 1}`),
                text,
              });
            }
          }
        });
      }

      if (validSlots.length >= 1 && validTokens.length >= validSlots.length) {
        finalType = 'drag_drop';
        finalDragDropConfig = {
          slots: validSlots,
          tokens: validTokens,
        };
      } else {
        finalType = 'single_choice';
      }
    } else if (declaredType === 'short_answer') {
      const acc = Array.isArray(raw.shortAnswerConfig?.acceptedAnswers)
        ? raw.shortAnswerConfig!.acceptedAnswers
            .map((a) => String(a ?? '').trim())
            .filter(Boolean)
        : [];
      if (acc.length >= 1) {
        finalType = 'short_answer';
        finalShortAnswerConfig = {
          acceptedAnswers: acc,
          unit: raw.shortAnswerConfig?.unit?.trim() || undefined,
          placeholder: raw.shortAnswerConfig?.placeholder?.trim() || undefined,
          caseSensitive: Boolean(raw.shortAnswerConfig?.caseSensitive),
          numericTolerance:
            typeof raw.shortAnswerConfig?.numericTolerance === 'number'
              ? raw.shortAnswerConfig.numericTolerance
              : undefined,
          numericTolerancePercent:
            typeof raw.shortAnswerConfig?.numericTolerancePercent === 'number'
              ? raw.shortAnswerConfig.numericTolerancePercent
              : params.studySet.subjectFocus === 'chemistry'
              ? 1
              : undefined,
          requireUnit: Boolean(raw.shortAnswerConfig?.requireUnit),
        };
      } else {
        finalType = 'single_choice';
      }
    } else if (declaredType === 'multiple_choice') {
      const opts = rawOpts.length >= 2 ? rawOpts : ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'];
      const rawIndices = Array.isArray(raw.correctIndices)
        ? raw.correctIndices
            .map((n) => Math.round(Number(n)))
            .filter((n) => Number.isFinite(n) && n >= 0 && n < opts.length)
        : [];
      const uniqueIndices = Array.from(new Set(rawIndices));
      if (uniqueIndices.length >= 1) {
        finalType = 'multiple_choice';
        finalOptions = opts;
        finalCorrectIndices = uniqueIndices;
        finalCorrectIndex = uniqueIndices[0];
        if (
          typeof raw.expectedSelectCount === 'number' &&
          raw.expectedSelectCount > 0 &&
          raw.expectedSelectCount <= opts.length
        ) {
          finalExpectedSelectCount = Math.round(raw.expectedSelectCount);
        }
      } else {
        finalType = 'single_choice';
      }
    } else if (declaredType === 'categorical_matrix') {
      const colsRaw = Array.isArray(raw.matrixConfig?.columns)
        ? raw.matrixConfig!.columns.map((c) => String(c ?? '').trim()).filter(Boolean)
        : [];
      const col0 = colsRaw[0] || 'True';
      const col1 = colsRaw[1] || 'False';
      const rowsRaw = Array.isArray(raw.matrixConfig?.rows) ? raw.matrixConfig!.rows : [];
      const cleanRows = rowsRaw
        .filter((r) => r && String(r.statement || '').trim().length >= 3)
        .map((r, rIdx) => ({
          id: String(r.id || `row-${rIdx + 1}`),
          statement: String(r.statement || '').trim(),
          correctColumnIndex: (Number(r.correctColumnIndex) === 1 ? 1 : 0) as 0 | 1,
          explanation: r.explanation ? String(r.explanation).trim() : undefined,
        }));
      if (cleanRows.length >= 2) {
        finalType = 'categorical_matrix';
        finalMatrixConfig = { columns: [col0, col1], rows: cleanRows };
      } else {
        finalType = 'single_choice';
      }
    } else if (declaredType === 'active_passive_rewrite') {
      const src = String(raw.rewriteConfig?.sourceSentence || '').trim();
      const exp = String(raw.rewriteConfig?.expectedAnswer || '').trim();
      if (src.length >= 5 && exp.length >= 5) {
        finalType = 'active_passive_rewrite';
        finalRewriteConfig = {
          direction:
            raw.rewriteConfig?.direction === 'passive_to_active'
              ? 'passive_to_active'
              : 'active_to_passive',
          sourceSentence: src,
          targetTense: String(raw.rewriteConfig?.targetTense || 'Simple Present').trim(),
          expectedAnswer: exp,
          acceptedVariants: Array.isArray(raw.rewriteConfig?.acceptedVariants)
            ? raw.rewriteConfig!.acceptedVariants.map((v) => String(v ?? '').trim()).filter(Boolean)
            : [],
          allowOptionalByAgent: raw.rewriteConfig?.allowOptionalByAgent !== false,
          rubricNotes: raw.rewriteConfig?.rubricNotes
            ? String(raw.rewriteConfig.rubricNotes).trim()
            : undefined,
        };
      } else {
        finalType = 'single_choice';
      }
    }

    // Default or fallback to single_choice
    if (finalType === 'single_choice') {
      const opts = [...rawOpts];
      while (opts.length < desiredOptionCount) opts.push(`Pilihan ${opts.length + 1}`);
      const rawIdx = typeof raw.correctIndex === 'number' ? Math.round(raw.correctIndex) : 0;
      finalCorrectIndex = rawIdx >= 0 && rawIdx < desiredOptionCount ? rawIdx : 0;
      finalOptions = opts.slice(0, desiredOptionCount);
    }

    const applied = Array.isArray(raw.appliedIndicators)
      ? raw.appliedIndicators.filter((id) => validIds.has(id))
      : [];

    const rawChecklistIds = Array.isArray(raw.coveredChecklistIds)
      ? raw.coveredChecklistIds.filter((cid) => typeof cid === 'string' && checklistById.has(cid))
      : [];
    const fallbackItem =
      params.targetItems.length > 0 ? params.targetItems[idx % params.targetItems.length] : undefined;
    const resolvedChecklistIds =
      rawChecklistIds.length > 0
        ? rawChecklistIds
        : fallbackItem
        ? [fallbackItem.id]
        : undefined;
    const resolvedChecklistLabels = resolvedChecklistIds
      ? resolvedChecklistIds
          .map((cid) => checklistById.get(cid)?.topic)
          .filter((lbl): lbl is string => Boolean(lbl))
      : undefined;

    const rawGraph = raw.visualGraph;
    const hasValid2DContent =
      rawGraph &&
      typeof rawGraph === 'object' &&
      rawGraph.title &&
      (Array.isArray(rawGraph.functions) ||
        Array.isArray(rawGraph.series) ||
        Boolean(rawGraph.slopeField?.dydxExpr) ||
        Boolean(rawGraph.vectorField2D?.pExpr && rawGraph.vectorField2D?.qExpr) ||
        Boolean(rawGraph.contourPlot?.zExpr) ||
        Boolean(rawGraph.riemannSums?.expr) ||
        Array.isArray(rawGraph.shadedRegions));
    const validGraph: ScientificGraphSpec | undefined = hasValid2DContent
      ? { ...rawGraph, hideAnswerReadout: true }
      : undefined;

    const raw3D = raw.calculus3D;
    const valid3DKinds = new Set([
      'surface_3d',
      'solid_of_revolution',
      'vector_field_3d',
      'space_curve_3d',
      'planes_vectors_3d',
    ]);
    const validCalculus3D: Calculus3DSpec | undefined =
      raw3D &&
      typeof raw3D === 'object' &&
      raw3D.title &&
      valid3DKinds.has(raw3D.kind)
        ? { ...raw3D, hideAnswerReadout: true }
        : undefined;

    const scratchpad =
      typeof raw.reasoningScratchpad === 'string' ? raw.reasoningScratchpad.trim() : undefined;

    const rawBullets = Array.isArray(raw.explanationBullets)
      ? raw.explanationBullets.map((b) => String(b ?? '').trim()).filter(Boolean)
      : [];
    if (rawBullets.length === 0 && scratchpad) {
      rawBullets.push(scratchpad.slice(0, 280));
    }

    // Solution steps (Cara Penyelesaian)
    let steps = Array.isArray(raw.solutionSteps)
      ? raw.solutionSteps.map((s) => String(s ?? '').trim()).filter(Boolean)
      : [];
    if (steps.length === 0) {
      if (scratchpad) {
        steps = [scratchpad];
      } else if (rawBullets.length > 0) {
        steps = rawBullets.slice(0, 3);
      }
    }

    const parsedPassage: ReadingPassageData | undefined =
      raw.readingPassage &&
      Array.isArray(raw.readingPassage.paragraphs) &&
      raw.readingPassage.paragraphs.length > 0
        ? {
            title: raw.readingPassage.title ? String(raw.readingPassage.title).trim() : undefined,
            paragraphs: raw.readingPassage.paragraphs
              .filter((p) => p && String(p.text || '').trim().length > 0)
              .map((p, pIdx) => ({
                id: String(p.id || `p-${pIdx + 1}`),
                label: p.label ? String(p.label).trim() : `Paragraf ${pIdx + 1}`,
                text: String(p.text || '').trim(),
                structureRole: p.structureRole,
              })),
            signalWords: Array.isArray(raw.readingPassage.signalWords)
              ? raw.readingPassage.signalWords.map((s) => String(s ?? '').trim()).filter(Boolean)
              : undefined,
          }
        : undefined;

    const parsedEvidence: ReadingEvidenceAnchor | undefined =
      raw.readingEvidence && String(raw.readingEvidence.quote || '').trim().length > 0
        ? {
            paragraphIndex:
              typeof raw.readingEvidence.paragraphIndex === 'number' &&
              raw.readingEvidence.paragraphIndex >= 1
                ? Math.round(raw.readingEvidence.paragraphIndex)
                : 1,
            quote: String(raw.readingEvidence.quote).trim(),
            explanation: raw.readingEvidence.explanation
              ? String(raw.readingEvidence.explanation).trim()
              : undefined,
          }
        : undefined;

    const parsedErrorCorrection: ErrorCorrectionConfig | undefined =
      raw.errorCorrectionConfig &&
      Array.isArray(raw.errorCorrectionConfig.sentenceSegments) &&
      raw.errorCorrectionConfig.sentenceSegments.length > 0
        ? {
            sentenceSegments: raw.errorCorrectionConfig.sentenceSegments
              .filter((s) => s && String(s.text || '').trim().length > 0)
              .map((s, sIdx) => ({
                id: String(s.id || `seg-${sIdx + 1}`),
                text: String(s.text || '').trim(),
                isError: Boolean(s.isError),
                correction: s.correction ? String(s.correction).trim() : undefined,
              })),
            cueWords: Array.isArray(raw.errorCorrectionConfig.cueWords)
              ? raw.errorCorrectionConfig.cueWords.map((c) => String(c ?? '').trim()).filter(Boolean)
              : undefined,
          }
        : undefined;

    const parsedOptionMisconceptions: Record<number, string> | undefined =
      raw.optionMisconceptions && typeof raw.optionMisconceptions === 'object'
        ? Object.entries(raw.optionMisconceptions).reduce<Record<number, string>>(
            (acc, [k, v]) => {
              const idxNum = Number(k);
              if (Number.isFinite(idxNum) && typeof v === 'string' && v.trim()) {
                acc[idxNum] = v.trim();
              }
              return acc;
            },
            {}
          )
        : undefined;

    // Knowledge Graph Concept & Learning Dependency Grounding (confidence-gated, never overrides explicit IDs)
    let matchedNodes: KnowledgeNode[] = [];
    let matchedConceptIds: string[] | undefined;
    let matchedPrereqIds: string[] | undefined;
    let matchedEvidenceIds: string[] | undefined;
    let matchedSectionIndices: number[] | undefined;
    let resolvedMappingStatus: ConceptMappingConfidence = 'unmapped';
    let resolvedMappingConfidence = 0;
    let resolvedMappingSource: ConceptMappingSource = 'none';
    let resolvedReconciliationStatus: QuestionReconciliationStatus = 'needs_reconciliation';
    let resolvedCandidateConceptIds: string[] | undefined;

    if (params.studySet.knowledgeGraph?.nodes && params.studySet.knowledgeGraph.nodes.length > 0) {
      const kg = params.studySet.knowledgeGraph;
      const isStrictDrillTarget =
        (params.mappingSourceHint === 'contextual_drill' ||
          params.mappingSourceHint === 'mindmap_drill') &&
        Boolean(params.preferredTargetConceptIds && params.preferredTargetConceptIds.length > 0);
      const resolution = resolveQuestionConceptMapping(
        {
          question: qText,
          explanationBullets: rawBullets,
          solutionSteps: steps,
          coveredChecklistLabels: resolvedChecklistLabels,
          targetConceptIds: isStrictDrillTarget
            ? undefined
            : Array.isArray(raw.targetConceptIds)
            ? raw.targetConceptIds.filter((c): c is string => typeof c === 'string')
            : undefined,
        },
        kg,
        params.studySet,
        {
          preferredTargetConceptIds: params.preferredTargetConceptIds,
          mappingSourceHint: params.mappingSourceHint,
        }
      );

      matchedNodes = resolution.matchedNodes;
      resolvedMappingStatus = resolution.conceptMappingStatus;
      resolvedMappingConfidence = resolution.conceptMappingConfidence;
      resolvedMappingSource = resolution.conceptMappingSource;
      resolvedCandidateConceptIds = resolution.candidateConceptIds;
      resolvedReconciliationStatus =
        resolution.targetConceptIds.length > 0 ? 'mapped' : 'unmapped';

      if (matchedNodes.length > 0) {
        matchedConceptIds = matchedNodes.slice(0, 3).map((n) => n.id);
        const prereqs = matchedNodes.flatMap((n) => findPrerequisiteAncestors(kg, n.id, 2));
        matchedPrereqIds = Array.from(new Set(prereqs.map((p) => p.id)));
        const validEvIds = new Set((kg.evidence || []).map((e) => e.id));
        matchedEvidenceIds = Array.from(
          new Set(matchedNodes.flatMap((n) => n.evidenceIds || []).filter((eid) => validEvIds.has(eid)))
        );
        const secIdxs = matchedNodes
          .map((n) => n.relatedStudyGuideSectionIndex)
          .filter((sIdx): sIdx is number => typeof sIdx === 'number');
        if (secIdxs.length > 0) {
          matchedSectionIndices = Array.from(new Set(secIdxs));
        }
      }
    } else if (params.preferredTargetConceptIds && params.preferredTargetConceptIds.length > 0) {
      // Preserve explicit drill target IDs until background KG reconciliation runs
      matchedConceptIds = params.preferredTargetConceptIds.slice(0, 3);
      resolvedMappingStatus = 'explicit';
      resolvedMappingConfidence = 1;
      resolvedMappingSource = params.mappingSourceHint || 'mindmap_drill';
    }

    const baseQuestion: QuestionItem = {
      id: qId,
      questionType: finalType,
      question: qText,
      options: finalOptions,
      correctIndex: finalCorrectIndex,
      correctIndices: finalCorrectIndices,
      expectedSelectCount: finalExpectedSelectCount,
      matchingPairs: finalMatchingPairs,
      matchingRightOptions: finalMatchingRights,
      dragDropConfig: finalDragDropConfig,
      shortAnswerConfig: finalShortAnswerConfig,
      matrixConfig: finalMatrixConfig,
      rewriteConfig: finalRewriteConfig,
      solutionSteps: steps.length > 0 ? steps : undefined,
      explanationBullets: rawBullets,
      glossaryTerms: Array.isArray(raw.glossaryTerms)
        ? raw.glossaryTerms
            .filter((g) => g && g.term && g.definition)
            .map((g) => ({ term: String(g.term), definition: String(g.definition) }))
        : [],
      difficultyLikert: params.likertLevel,
      activeIndicators: applied.length > 0 ? applied : params.activeIndicators.slice(0, 4),
      visualGraph: validGraph,
      calculus3D: validCalculus3D,
      matrixVisual:
        raw.matrixVisual &&
        typeof raw.matrixVisual === 'object' &&
        (raw.matrixVisual.kind === 'matrix_transform' || raw.matrixVisual.kind === 'matrix_operation')
          ? raw.matrixVisual
          : undefined,
      subjectFocus: params.studySet.subjectFocus || 'general',
      englishSkill: raw.englishSkill,
      cueWords: Array.isArray(raw.cueWords)
        ? raw.cueWords.map((c) => String(c ?? '').trim()).filter(Boolean)
        : undefined,
      isTrapQuestion: Boolean(raw.isTrapQuestion),
      readingSkillTag: raw.readingSkillTag,
      readingPassage: parsedPassage,
      readingEvidence: parsedEvidence,
      errorCorrectionConfig: parsedErrorCorrection,
      optionMisconceptions: parsedOptionMisconceptions,
      coarenaRequestId: params.requestId,
      generatedBySlot: params.usedSlotIndex,
      modelId: params.modelId,
      userAnswerIndex: null,
      userSelectedIndices: null,
      userMatchingAnswers: null,
      userDragDropAnswers: null,
      userShortAnswer: null,
      userMatrixAnswers: null,
      userRewriteAnswer: null,
      rewriteEvaluation: null,
      userIsCorrect: null,
      userRating: null,
      coveredChecklistIds: resolvedChecklistIds,
      coveredChecklistLabels: resolvedChecklistLabels,
      targetConceptIds: matchedConceptIds,
      prerequisiteConceptIds: matchedPrereqIds,
      evidenceIds: matchedEvidenceIds && matchedEvidenceIds.length > 0 ? matchedEvidenceIds : undefined,
      relatedSectionIndices: matchedSectionIndices,
      conceptMappingStatus: resolvedMappingStatus,
      conceptMappingConfidence: resolvedMappingConfidence,
      conceptMappingSource: resolvedMappingSource,
      reconciliationStatus: resolvedReconciliationStatus,
      candidateConceptIds: resolvedCandidateConceptIds,
      sourcePageNumber:
        typeof raw.sourcePageNumber === 'number' && raw.sourcePageNumber >= 1
          ? Math.round(raw.sourcePageNumber)
          : undefined,
      sourceExcerpt:
        typeof raw.sourceExcerpt === 'string' && raw.sourceExcerpt.trim()
          ? raw.sourceExcerpt.trim().slice(0, 260)
          : undefined,
      sourceMaterialId: (() => {
        if (params.studySet.materials.length === 1) {
          return params.studySet.materials[0].id;
        }
        if (params.studySet.materials.length > 1) {
          if (
            typeof raw.sourceMaterialId === 'string' &&
            params.studySet.materials.some((m) => m.id === raw.sourceMaterialId)
          ) {
            return raw.sourceMaterialId;
          }
          if (matchedNodes.length > 0) {
            const fromNode = matchedNodes.find(
              (n) =>
                n.sourceMaterialId &&
                params.studySet.materials.some((m) => m.id === n.sourceMaterialId)
            );
            if (fromNode?.sourceMaterialId) return fromNode.sourceMaterialId;
          }
          if (raw.sourceExcerpt && raw.sourceExcerpt.trim().length >= 8) {
            const excLower = raw.sourceExcerpt.trim().toLowerCase();
            const matchMat = params.studySet.materials.find((m) =>
              m.content.toLowerCase().includes(excLower)
            );
            if (matchMat) return matchMat.id;
          }
          // Strict provenance (Section 7.3): never blindly assign the first document when ambiguous
          return undefined;
        }
        return undefined;
      })(),
      sourceMaterialIds: (() => {
        const ids = Array.from(
          new Set([
            ...(typeof raw.sourceMaterialId === 'string' &&
            params.studySet.materials.some((m) => m.id === raw.sourceMaterialId)
              ? [raw.sourceMaterialId]
              : []),
            ...matchedNodes.flatMap((n) => [
              ...(n.sourceMaterialIds || []),
              ...(n.sourceMaterialId ? [n.sourceMaterialId] : []),
            ]),
            ...(params.studySet.materials.length === 1 ? [params.studySet.materials[0].id] : []),
          ])
        ).filter((id) => params.studySet.materials.some((m) => m.id === id));
        return ids.length > 0 ? ids : undefined;
      })(),
      graphVersion: params.studySet.knowledgeGraph?.version,
      reasoningScratchpad: scratchpad || undefined,
      modelThinking: params.modelThinking?.trim() || undefined,
    };

    let finalQuestion = baseQuestion;
    if (
      (params.studySet.subjectFocus === 'chemistry' || raw.chemistrySpec) &&
      raw.chemistrySpec &&
      typeof raw.chemistrySpec === 'object'
    ) {
      try {
        finalQuestion = applyDeterministicChemistrySpec(
          baseQuestion,
          raw.chemistrySpec,
          params.likertLevel
        );
      } catch {
        finalQuestion = baseQuestion;
      }
    } else if (
      params.studySet.subjectFocus === 'english' ||
      raw.englishSpec ||
      baseQuestion.readingPassage ||
      baseQuestion.errorCorrectionConfig
    ) {
      try {
        finalQuestion = applyDeterministicEnglishSpec(
          baseQuestion,
          raw.englishSpec,
          params.likertLevel,
          desiredOptionCount
        );
      } catch {
        finalQuestion = baseQuestion;
      }
    } else if (
      (params.studySet.subjectFocus === 'mathematics' || raw.matrixMathSpec) &&
      raw.matrixMathSpec &&
      typeof raw.matrixMathSpec === 'object'
    ) {
      try {
        finalQuestion = applyDeterministicMatrixSpec(
          baseQuestion,
          raw.matrixMathSpec,
          params.likertLevel,
          desiredOptionCount
        );
      } catch {
        finalQuestion = baseQuestion;
      }
    }

    finalQuestion.auditSummary = {
      ...(finalQuestion.auditSummary || {}),
      architectTopic: resolvedChecklistLabels?.[0],
      builderSlot: params.usedSlotIndex,
      builderModel: params.modelId,
      overallStatus: 'unverified',
    };

    const linted = sanitizeAndLintQuestion(finalQuestion, { knownFilenames });
    if (linted.criticalDefects.length === 0) {
      normalized.push(linted.question);
    }
  });

  return normalized;
}

function parseQuestionsWithSalvage(rawContent: string): RawAiQuestion[] {
  try {
    const parsed = parseJsonResilient<{ questions?: RawAiQuestion[] } | RawAiQuestion[]>(rawContent);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
      return parsed.questions;
    }
  } catch {
    // Fall through to object-by-object array salvage
  }

  const salvaged = salvageArrayItems<RawAiQuestion>(rawContent, 'questions');
  return salvaged;
}

async function generateSingleQuestionSubBatch(params: {
  studySet: StudySet;
  context: string;
  count: number;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  targetChecklistItems: StudyGuideChecklistItem[];
  targetConceptIds?: string[];
  mappingSourceHint?: ConceptMappingSource;
  avoidStems: string[];
  adaptiveDirectivesBlock?: string;
  leanMode: boolean;
  batchLabel?: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  _slotCoordinator?: SlotPoolCoordinator;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onStreamUpdate?: FailoverCallOptions['onStreamUpdate'];
  activityKind?: AiActivityKind;
  activityId?: string;
}): Promise<{ questions: QuestionItem[]; usedSlotIndex: number; requestId: string; modelId: string }> {
  throwIfAborted(params.signal);
  const { studySet, count, likertLevel, activeIndicators, targetChecklistItems, leanMode } = params;
  const likertMeta = getLikertMeta(likertLevel);
  const selectedIndObjs = VARIABILITY_INDICATORS.filter((v) => activeIndicators.includes(v.id));
  const indicatorBlock = selectedIndObjs
    .slice(0, leanMode ? 4 : 8)
    .map((ind) => `- [${ind.id}] ${ind.titleEn}: ${ind.promptDirective}`)
    .join('\n');

  const checklistMandate =
    targetChecklistItems.length > 0
      ? `\nTARGET SYLLABUS TOPICS TO COVER:\n${targetChecklistItems
          .map((item) => `- [${item.id}] (${item.sectionTitle}) ${item.topic}`)
          .join('\n')}\nInclude "coveredChecklistIds": ["chk-..."] on each question.`
      : '';

  const explicitTargetHint =
    params.targetConceptIds && params.targetConceptIds.length > 0
      ? `\nMANDATORY CONCEPT TARGETS (MUST test these exact canonical concept IDs): ${params.targetConceptIds.join(', ')}`
      : '';

  const kgMandate =
    studySet.knowledgeGraph?.nodes && studySet.knowledgeGraph.nodes.length > 0
      ? `\n\n${buildKnowledgeGraphPromptContext(studySet.knowledgeGraph, {
          maxNodes: leanMode ? 10 : 14,
          targetConceptIds: params.targetConceptIds,
          relatedSectionIndices: targetChecklistItems.map((i) => i.sectionIndex),
          checklistLabels: targetChecklistItems.map((i) => i.topic),
          queryText: `${studySet.promptTopic || ''} ${params.context.slice(0, 1000)}`,
        })}${explicitTargetHint}\nInclude "targetConceptIds": ["kg_..."] referencing the exact concept ID(s) each question tests.`
      : explicitTargetHint;

  const adaptiveBlock = params.adaptiveDirectivesBlock?.trim()
    ? `\n\nCLOSED-LOOP ADAPTIVE & COUNCIL DIRECTIVES:\n${params.adaptiveDirectivesBlock.trim()}`
    : '';

  const schemaExample = leanMode
    ? `{
  "questions": [
    {
      "questionType": "single_choice",
      "question": "Pertanyaan singkat jelas...",
      "options": ["Opsi A", "Opsi B", "Opsi C", "Opsi D"],
      "correctIndex": 0,
      "solutionSteps": ["Langkah 1: ...", "Langkah 2: ..."],
      "explanationBullets": ["Inti konsep..."],
      "glossaryTerms": [{ "term": "istilah", "definition": "definisi" }],
      "appliedIndicators": ["bloom_depth"],
      "coveredChecklistIds": ["chk-1"],
      "targetConceptIds": ["kg_c_example"]
    }
  ]
}`
    : `{
  "questions": [
    {
      "questionType": "single_choice",
      "question": "Soal pilihan ganda satu jawaban benar...",
      "options": ["Opsi A", "Opsi B", "Opsi C", "Opsi D"],
      "correctIndex": 0,
      "solutionSteps": [
        "Langkah 1: Identifikasi variabel atau konsep inti dari materi...",
        "Langkah 2: Terapkan rumus/prinsip kerja...",
        "Langkah 3: Simpulkan bahwa Opsi A adalah jawaban yang tepat dan singkirkan pengecoh."
      ],
      "explanationBullets": ["Inti konsep mengapa jawaban ini benar", "Mengapa pengecoh utama salah"],
      "glossaryTerms": [{ "term": "istilah", "definition": "definisi singkat" }],
      "appliedIndicators": ["bloom_depth"],
      "coveredChecklistIds": ["chk-1"],
      "targetConceptIds": ["kg_c_example"],
      "sourcePageNumber": 1,
      "sourceExcerpt": "Short verbatim phrase from the material page",
      "visualGraph": null
    },
    {
      "questionType": "multiple_choice",
      "question": "Pilih SEMUA pernyataan yang benar mengenai...",
      "options": ["Pernyataan 1", "Pernyataan 2", "Pernyataan 3", "Pernyataan 4"],
      "correctIndex": 0,
      "correctIndices": [0, 2],
      "solutionSteps": [
        "Langkah 1: Verifikasi Pernyataan 1 (Benar karena...)",
        "Langkah 2: Evaluasi Pernyataan 2 (Salah karena...)",
        "Langkah 3: Verifikasi Pernyataan 3 (Benar karena...)"
      ],
      "explanationBullets": ["Pernyataan 1 dan 3 benar berdasar materi..."],
      "glossaryTerms": [{ "term": "istilah", "definition": "definisi" }]
    },
    {
      "questionType": "matching",
      "question": "Jodohkan istilah di kolom kiri dengan pasangan yang tepat di kolom kanan:",
      "options": [],
      "correctIndex": 0,
      "matchingPairs": [
        { "id": "p1", "left": "Istilah 1", "right": "Deskripsi 1" },
        { "id": "p2", "left": "Istilah 2", "right": "Deskripsi 2" },
        { "id": "p3", "left": "Istilah 3", "right": "Deskripsi 3" }
      ],
      "solutionSteps": ["Langkah 1: Pasangkan Istilah 1...", "Langkah 2: Pasangkan Istilah 2..."],
      "explanationBullets": ["Setiap pasangan menghubungkan konsep inti dengan definisinya."]
    },
    {
      "questionType": "drag_drop",
      "question": "Seret atau tempatkan istilah yang tepat ke dalam bagian rumpang berikut:",
      "options": [],
      "correctIndex": 0,
      "dragDropConfig": {
        "slots": [
          { "id": "s1", "prompt": "Pada proses awal, terjadi [ ____ ].", "correctTokenId": "t1" },
          { "id": "s2", "prompt": "Selanjutnya dihasilkan [ ____ ].", "correctTokenId": "t2" }
        ],
        "tokens": [
          { "id": "t1", "text": "Jawaban Slot 1" },
          { "id": "t2", "text": "Jawaban Slot 2" },
          { "id": "t3", "text": "Pengecoh" }
        ]
      },
      "solutionSteps": ["Langkah 1: Slot 1 memerlukan...", "Langkah 2: Slot 2 memerlukan..."],
      "explanationBullets": ["Penjelasan alur rumpang secara konseptual."]
    },
    {
      "questionType": "short_answer",
      "question": "Berapakah hasil perhitungan... / Sebutkan istilah tepat untuk...",
      "options": [],
      "correctIndex": 0,
      "shortAnswerConfig": {
        "acceptedAnswers": ["12", "12.0"],
        "unit": "meter",
        "placeholder": "Ketik jawaban singkat..."
      },
      "solutionSteps": ["Langkah 1: Tuliskan rumus...", "Langkah 2: Hitung nilainya..."],
      "explanationBullets": ["Penurunan matematis atau definisi presisi."]
    }
  ]
}`;

  const optionCount = studySet.optionCount === 5 ? 5 : 4;
  const systemPrompt = `You are an expert adaptive assessment designer.
${buildLanguageInstruction(studySet.language, studySet.explanationLanguage, studySet.subjectFocus)}

${SUBSTANCE_ONLY_PROMPT_RULE}

DIFFICULTY CALIBRATION (Likert ${likertLevel}/6 — ${likertMeta.labelEn}):
${likertMeta.shortDescEn}

QUESTION TYPE DIVERSITY (Single-Choice MUST be dominant):
Generate questions using varied formats while keeping "single_choice" as the MOST FREQUENT format (~50–60% of items):
1. "single_choice": Pilihan Ganda standar (1 jawaban benar, ${optionCount} opsi). WAJIB DOMINAN terbanyak.
2. "multiple_choice": Pilihan Ganda Kompleks / MCMA (jawaban benar lebih dari satu, sertakan "correctIndices": [idx1, idx2] dan opsional "expectedSelectCount": 2).
3. "matching": Menjodohkan (memasangkan item kiri dengan item kanan, 3-4 pasang, sertakan "matchingPairs": [{"id":"p1","left":"...","right":"..."}]).
4. "drag_drop": Drag and Drop / Menyeret jawaban ke tempat rumpang yang sesuai [ ____ ], sertakan "dragDropConfig": {"slots":[...], "tokens":[...]} dengan 1 token pengecoh tambahan.
5. "short_answer": Isian Singkat / Cloze (mengetik 1-3 kata atau hasil hitungan tepat, sertakan "shortAnswerConfig": {"acceptedAnswers":["..."]}).${
    studySet.subjectFocus === 'english'
      ? `
6. "categorical_matrix": Tabel Matriks 2 kolom (misal ["True","False"] atau ["Fact","Opinion"]) dengan 3–4 baris pernyataan ("matrixConfig": {"columns":[...],"rows":[{"id":"r1","statement":"...","correctColumnIndex":0,"explanation":"..."}]}).
7. "active_passive_rewrite": Ubah kalimat Aktif <-> Pasif terbuka ("rewriteConfig": {"direction":"active_to_passive"|"passive_to_active","sourceSentence":"...","targetTense":"...","expectedAnswer":"...","acceptedVariants":["..."],"allowOptionalByAgent":true}).`
      : ''
  }

VARIABILITY RATIO RULE:
- When generating ${count} question(s):
  - If count == 1: default to "single_choice" or pick an appropriate format.
  - If count >= 2 and <= 4: generate at least 2 "single_choice" items + 1-2 varied items.
  - If count >= 5: generate majority (e.g. 3 of 5) as "single_choice" and 2 varied types.

CARA PENYELESAIAN (MANDATORY ON EVERY QUESTION):
Every question MUST include "solutionSteps": [
  "Langkah 1: ...",
  "Langkah 2: ...",
  "Langkah 3: ..."
]
Displaying the clear, concrete step-by-step solving path (e.g., worked calculation formulas, grammar cue-to-tense rule, reading text evidence check, or distractor elimination).

VARIABILITY INDICATORS:
${indicatorBlock || '- Ensure clear conceptual variation across questions.'}
${checklistMandate}${kgMandate}${adaptiveBlock}

OUTPUT FORMAT — Return ONLY a single valid JSON object (no markdown fences, no commentary, escape backslashes like \\\\frac in LaTeX):
${schemaExample}

Rules:
- For "single_choice": provide exactly ${optionCount} options per question. Vary correctIndex across 0..${optionCount - 1}.
- Every glossaryTerms[].term MUST appear in the question, readingPassage, solutionSteps, or explanationBullets.
- Keep strings concise so JSON never truncates.
${MATH_AND_STABILO_JSON_RULES}${
    studySet.subjectFocus === 'chemistry'
      ? `
CHEMISTRY ENGINE & KATEX MHCHEM RULES (SUBJECT FOCUS = KIMIA):
- Format ALL chemical formulas, states, ions, arrows, and enthalpy equations using KaTeX mhchem inside $...$ or $$...$$ (e.g., $\\\\ce{CH4(g) + 2O2(g) -> CO2(g) + 2H2O(l)}$ with $\\\\Delta H = -890\\\\text{ kJ}$). Never write plain raw arrows -> outside mhchem.
- For closely paired or identical syllabus indicators (such as #7 vs #8, #9 vs #10, #29 vs #30, #31 vs #32), ALWAYS vary the reaction scenario, target unknown (e.g. limiting reactant vs remaining mass, or order vs k unit), reaction direction, or questionType so questions never repeat the same angle.
- Always honor the exact integer Ar values stated in the problem text (do not substitute unrounded values from memory).
- Whenever a question involves VSEPR/IMF, Stoichiometry MBS, Thermo Energy Diagram, Hess Law, ΔHf°, Bond Energy, Calorimetry, Kinetics Order Table, Order Graph, Maxwell-Boltzmann Collision Theory, or Lab Beaker Comparison, include optional "chemistrySpec" JSON ("AI writes context & parameters, code verifies & renders 3D/SVG/MBS"):
  * VSEPR: {"topic":"vsepr_imf","vsepr":{"centralZOrSymbol":"N","outerZOrSymbol":"H","outerCount":3,"bondOrderPerOuter":1,"formula":"NH3","hasDirectHOnNOF":true,"askTarget":"geometry"}}
  * MBS: {"topic":"stoichiometry","stoichiometry":{"equation":"N2 + 3H2 -> 2NH3","species":[{"formula":"N2","coefficient":1,"role":"reactant","initialMoles":2},{"formula":"H2","coefficient":3,"role":"reactant","initialMoles":3},{"formula":"NH3","coefficient":2,"role":"product","initialMoles":0}],"askTargetSpecies":"NH3","askMetric":"remainingMoles"}}
  * Thermo Diagram: {"topic":"thermo_diagram","thermoDiagram":{"reactionLabel":"A -> B","eReactant":120,"eProduct":50,"eaPeak":180,"askMetric":"deltaH"}}
  * Hess: {"topic":"hess","hess":{"targetEquation":"C + O2 -> CO2","steps":[{"equation":"C + 1/2O2 -> CO","originalDeltaH":-110,"operation":"keep","factor":1}],"showCycle":true}}
  * ΔHf°: {"topic":"enthalpy_hf","enthalpyHf":{"reactants":[{"formula":"CH4","coef":1},{"formula":"O2","coef":2,"isFreeElement":true}],"products":[{"formula":"CO2","coef":1},{"formula":"H2O","coef":2}],"dhfMap":{"CH4":-75,"CO2":-394,"H2O":-286}}}
  * Calorimetry: {"topic":"calorimetry","calorimetry":{"massSolutionG":100,"cSpecificJPerGK":4.2,"deltaT":6.5,"molesReacted":0.05}}
  * Kinetics Order: {"topic":"kinetics_order","kineticsOrder":{"equation":"A + B -> C","labelA":"A","labelB":"B","experiments":[{"run":1,"concA":0.1,"concB":0.1,"rate":0.02},{"run":2,"concA":0.2,"concB":0.1,"rate":0.08},{"run":3,"concA":0.1,"concB":0.2,"rate":0.04}],"askMetric":"totalOrder"}}
  * Maxwell-Boltzmann: {"topic":"collision_mb","maxwellBoltzmann":{"title":"Distribusi Energi","temperatureK":300,"eaKj":65,"catalystEaKj":42}}
  * Lab Beakers: {"topic":"kinetics_lab","labBeakers":{"title":"Perbandingan Laju Reaksi","trials":[{"label":"Tabung 1","reactantFormula":"Zn + HCl","molarity":1,"particleForm":"keping","temperatureC":25},{"label":"Tabung 2","reactantFormula":"Zn + HCl","molarity":2,"particleForm":"serbuk","temperatureC":45,"hasCatalyst":true}]}}`
      : ''
  }${
    studySet.subjectFocus === 'english'
      ? `
ENGLISH GRAMMAR (PASSIVE VOICE) & READING DISCUSSION TEXT ENGINE RULES (SUBJECT FOCUS = BAHASA INGGRIS):
A. GRAMMAR — PASSIVE VOICE & TRAPS:
- Include "englishSpec": {"skill":"passive_voice","tenseId":"simple_present|present_continuous|simple_past|past_continuous|present_perfect|past_perfect|simple_future|modal|be_going_to|future_perfect","subjectNumber":"singular|plural|first_singular","baseVerbV1":"make","cueWord":"recently","isTrapQuestion":false,"includeProceduralBlocks":true} whenever testing Passive Voice so the deterministic engine builds verified keys, 4-step procedural blocks, and error tags.
- Provide "optionMisconceptions": {"0":"missing_be","2":"active_wrong_tense","3":"agreement_and_active"} mapping wrong option indices to tags: missing_be | confused_being_been_be | active_wrong_tense | agreement_and_active | subject_verb_agreement | wrong_v3 | wrong_tense | trap_active_voice.
- Ensure ONLY ONE option in MCQ is grammatically correct in context (never allow two valid options like both "is made" and "was made" without an explicit time cue!).
- Include occasional intentional ACTIVE VOICE traps (~15% when Likert >= 3) with "isTrapQuestion": true (e.g., "Students ______ renewable energy right now" -> "are exploring", testing active vs passive discrimination).
- Mix in "active_passive_rewrite", Cloze "short_answer", and "errorCorrectionConfig": {"sentenceSegments":[{"id":"s1","text":"The road","isError":false},{"id":"s2","text":"is build","isError":true,"correction":"was built"}],"cueWords":["last year"]}.

B. READING — DISCUSSION TEXT & QUALITY GUARANTEES:
- For reading comprehension / discussion text items, ALWAYS embed "readingPassage": {"title":"...","paragraphs":[{"id":"p1","label":"Paragraf 1","text":"...","structureRole":"issue"},{"id":"p2","label":"Paragraf 2","text":"...","structureRole":"arguments_for"},{"id":"p3","label":"Paragraf 3","text":"...","structureRole":"arguments_against"},{"id":"p4","label":"Paragraf 4","text":"...","structureRole":"conclusion"}]} AND "readingEvidence": {"paragraphIndex":2,"quote":"exact verbatim sentence from paragraph 2","explanation":"Why this sentence proves the key"}.
- Always tag "readingSkillTag": "main_idea" | "explicit" | "inference" | "vocabulary_in_context" | "reference" | "writers_purpose" | "argument_analysis" | "evidence_evaluation" | "perspective" | "conclusion" | "discussion_structure" | "fact_vs_opinion".
- Ensure every Reading MCQ CANNOT be answered without reading the text (no common-sense giveaways). Distractors must align with clear failure types: too_extreme | opposite_text | out_of_scope | partially_true | unsupported_inference | missed_signal_word | confused_fact_opinion.
- Mix in "categorical_matrix" with columns ["Fact","Opinion"] or ["True","False"] for Discussion Text evaluation, plus "vocabulary_in_context" definitions in glossaryTerms.`
      : ''
  }${
    studySet.subjectFocus === 'mathematics' ||
    /\b(matriks|matrix|matrices|determinan|invers\s+matriks|transformasi\s+geometri|cramer|kalkulus|calculus|limit|turunan|derivative|integral|riemann|benda\s+putar|revolution|slope\s+field|bidang\s+arah|divergensi|divergence|curl|stokes|green|gauss|multivariabel|multivariable|gradien|gradient|lagrange|vektor|polar|parametrik)\b/i.test(
      `${studySet.title} ${studySet.promptTopic} ${params.context.slice(0, 1400)}`
    )
      ? `
MATHEMATICS, MATRIX & MIT-LEVEL CALCULUS (I, II, III) VISUAL ENGINE RULES:
- Format ALL matrices in KaTeX using \\\\begin{pmatrix} a & b \\\\\\\\ c & d \\\\end{pmatrix} (or \\\\begin{vmatrix} for determinants) and calculus equations using \\\\int, \\\\iint, \\\\iiint, \\\\nabla, \\\\partial, \\\\mathbf{F}, \\\\lim inside $...$ or $$...$$.
- For Class 11 Matrix topics, attach "matrixMathSpec" JSON for deterministic verification & visuals:
  * Operation (+, -, scalar_multiply, multiply, transpose): {"topic":"operation","operation":"multiply","matrixA":[[2,1],[0,3]],"matrixB":[[1,4],[-1,2]],"askMetric":"result_matrix"}
  * Determinant (2x2 or 3x3): {"topic":"determinant","matrixA":[[3,2],[1,4]]}
  * Inverse (2x2 or 3x3): {"topic":"inverse","matrixA":[[4,7],[2,6]]}
  * Matrix Equation (AX=B or XA=B): {"topic":"matrix_equation","equationForm":"AX=B","matrixA":[[2,1],[1,1]],"matrixB":[[5,3],[4,2]]}
  * Cramer Linear System: {"topic":"cramer","matrixA":[[2,3],[1,-2]],"vectorB":[8,-3]}
  * 2D Linear Transformation: {"topic":"transform_2d","transforms":[{"type":"rotation","angleDeg":90},{"type":"reflection","axis":"y_eq_x"}],"point":[3,-1],"askMetric":"transformed_point"}
${
  leanMode
    ? ''
    : `- For CALCULUS I, II & III (Limits, Continuity, Derivatives, Riemann Sums, Area Between Curves, Asymptotes, Polar/Parametric, Slope Fields, 2D/3D Vector Fields, Divergence, Curl, Green/Stokes/Gauss, Tangent Planes, Lagrange Multipliers, Solids of Revolution), actively include "visualGraph" (2D) or "calculus3D" (3D WebGL) when visual reasoning raises problem difficulty and insight (NEVER leak the final numerical answer in marker labels or captions):
  * 2D Calculus "visualGraph" capabilities:
    - Piecewise & Limits: functions[].xMin/xMax, leftEndpoint/rightEndpoint ("open"|"closed"), markers[].style ("hollow"|"solid"), asymptotes: [{"axis":"x","value":2,"label":"x=2"}]
    - Derivative Matching / Tangents: functions[].derivativeOrder (0|1|2), tangentLines: [{"expr":"x^3-3*x","atX":1}]
    - Integrals & Riemann: shadedRegions: [{"upperExpr":"4-x^2","lowerExpr":"x+2","xMin":-2,"xMax":1,"color":"#34D399","negColor":"#F87171"}], riemannSums: {"expr":"x^2","xMin":0,"xMax":2,"n":4,"rule":"midpoint"}
    - Slope Field (ODE): {"chartType":"slope_field","title":"...","xLabel":"x","yLabel":"y","xMin":-4,"xMax":4,"yMin":-4,"yMax":4,"slopeField":{"dydxExpr":"x-y"}}
    - 2D Vector Field (Green/Div/Curl): {"chartType":"vector_field_2d","title":"...","xLabel":"x","yLabel":"y","xMin":-3,"xMax":3,"yMin":-3,"yMax":3,"vectorField2D":{"pExpr":"-y","qExpr":"x","colorMode":"curl","highlightClosedCurve":{"shape":"circle","radius":2}}}
    - Contour Plot / Lagrange: {"chartType":"contour_plot","title":"...","xLabel":"x","yLabel":"y","xMin":-3,"xMax":3,"yMin":-3,"yMax":3,"contourPlot":{"zExpr":"x^2+2*y^2","levels":9,"constraintExpr":"x+y-2","showGradientAt":[1,1]}}
    - Polar / Parametric: chartType "polar" (expr in theta) or "parametric" (expr=x(t), yExpr=y(t))
  * 3D WebGL "calculus3D" (optional field on question) kinds:
    - Surface & Tangent Plane: {"kind":"surface_3d","title":"...","domain":{"xMin":-3,"xMax":3,"yMin":-3,"yMax":3},"surface3D":{"zExpr":"x^2-y^2","showLevelCurves":true,"tangentPoint":[1,1],"showGradientVector":true}}
    - Solid of Revolution: {"kind":"solid_of_revolution","title":"...","domain":{"xMin":0,"xMax":4,"yMin":-2,"yMax":2},"solidOfRevolution":{"expr":"sqrt(x)","innerExpr":"0.5*x","xMin":0,"xMax":4,"axis":"x","method":"washer"}}
    - 3D Vector Field (Div/Curl/Gauss/Stokes): {"kind":"vector_field_3d","title":"...","domain":{"xMin":-2,"xMax":2,"yMin":-2,"yMax":2,"zMin":-2,"zMax":2},"vectorField3D":{"pExpr":"-y","qExpr":"x","rExpr":"0.5*z","showFluxSurface":"sphere","showCurlProbe":true,"colorBy":"curl"}}
    - 3D Space Curve: {"kind":"space_curve_3d","title":"...","domain":{"xMin":-3,"xMax":3,"yMin":-3,"yMax":3},"spaceCurve3D":{"xExpr":"cos(t)","yExpr":"sin(t)","zExpr":"0.3*t","tMin":0,"tMax":6.28,"showVelocityAccel":true}}`
}`
      : ''
  }${
    leanMode
      ? '\n- Do NOT include visualGraph, calculus3D, or overly long prose.'
      : '\n- Keep visualGraph/calculus3D as null unless a math/calculus/science visual genuinely elevates the question (allowed visualGraph chartType: function_plot, cartesian, line_chart, bar_chart, scatter_chart, slope_field, vector_field_2d, contour_plot, polar, parametric).'
  }`;

  const avoidBlock =
    params.avoidStems.length > 0
      ? `\nAvoid repeating or paraphrasing these existing questions:\n${params.avoidStems
          .slice(-14)
          .map((s, i) => `${i + 1}. ${s.slice(0, 100)}`)
          .join('\n')}`
      : '';

  const userPrompt = `Generate ${count} unique question(s) at Likert ${likertLevel}/6 from this study context (ensure single_choice is dominant, varied formats appear, and every question includes step-by-step solutionSteps):\n\n${params.context.slice(
    0,
    leanMode ? 10500 : 18500
  )}${avoidBlock}`;

  const batchLabel = params.batchLabel || `${count} soal`;
  const subActKind = params.activityKind ?? 'questions';

  const emitSubTrace = (evt: GenerationTraceEvent) => {
    const normalized: GenerationTraceEvent = {
      ...evt,
      activityKind: evt.activityKind ?? subActKind,
      activityLabel: evt.activityLabel ?? getAiActivityDisplayLabel(subActKind, 'id'),
    };
    emitAiTraceEvent(normalized);
    params.onTraceEvent?.(normalized);
  };

  emitSubTrace({
    id: makeTraceId(),
    timestamp: Date.now(),
    phase: 'builder',
    agentRole: 'builder',
    slotIndex: params.activeSlotIndex,
    modelId: resolveModelForSlot(params.activeSlotIndex, params.model, params.slotModelOverrides),
    batchLabel,
    title: `Builder menyusun ${batchLabel} (${leanMode ? 'Mode Ringkas' : 'Streaming SSE'})`,
    detail: `Slot ${params.activeSlotIndex} membuat draf awal pada Likert ${likertLevel}/6 (diawasi 3 Kritikus & Arbitrator).`,
  });

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    availableModels: params.availableModels,
    allowModelFallback: false,
    preferLightweightFallback: false,
    agentRole: 'builder',
    artifactType: 'other',
    activityKind: subActKind,
    activityId: params.activityId,
    activityPhase: `Builder menyusun ${batchLabel}...`,
    temperature: likertLevel >= 4 ? 0.6 : 0.5,
    maxTokens: leanMode ? 6000 : 9000,
    useJsonMode: true,
    reasoningMode: leanMode ? 'disabled' : 'low',
    stream: true,
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    _slotCoordinator: params._slotCoordinator,
    onStreamUpdate: params.onStreamUpdate,
    onTraceEvent: params.onTraceEvent,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  let rawQuestions = parseQuestionsWithSalvage(result.content);

  // Tier 2: AI JSON Repair pass if 0 questions salvaged
  if (rawQuestions.length === 0) {
    throwIfAborted(params.signal);
    params.onRotationNotice?.(
      'Output JSON soal terpotong/tidak valid — menjalankan pemulihan JSON otomatis...'
    );
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'parse_repair',
      slotIndex: result.usedSlotIndex,
      modelId: result.modelId,
      batchLabel,
      title: 'Output terpotong — menjalankan Agen Perbaikan JSON (Tier 2)',
      detail: 'Memanfaatkan slot cadangan suhu rendah untuk menormalkan struktur JSON.',
    });
    const repaired = await repairJsonWithAi<{ questions?: RawAiQuestion[] }>({
      rawText: result.content,
      schemaHint:
        '{"questions":[{"questionType":"single_choice|multiple_choice|matching|drag_drop|short_answer","question":"string","options":["A","B","C","D"],"correctIndex":0,"correctIndices":[0,2],"matchingPairs":[{"id":"p1","left":"...","right":"..."}],"dragDropConfig":{"slots":[{"id":"s1","prompt":"...","correctTokenId":"t1"}],"tokens":[{"id":"t1","text":"..."}]},"shortAnswerConfig":{"acceptedAnswers":["..."],"unit":"..."},"solutionSteps":["Langkah 1: ..."],"explanationBullets":["string"]}]}',
      slots: params.slots,
      preferredSlotIndex: result.usedSlotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      maxTokens: 4500,
      signal: params.signal,
      onSlotMutate: params.onSlotMutate,
      _slotCoordinator: params._slotCoordinator,
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: params.onActiveSlotChange,
      onRotationNotice: params.onRotationNotice,
    });
    if (repaired && Array.isArray(repaired.questions)) {
      rawQuestions = repaired.questions;
    } else {
      rawQuestions = salvageArrayItems<RawAiQuestion>(result.content, 'questions');
    }
  }

  const normalized = normalizeAiQuestionList({
    rawList: rawQuestions,
    studySet,
    likertLevel,
    activeIndicators,
    targetItems: targetChecklistItems,
    preferredTargetConceptIds: params.targetConceptIds,
    mappingSourceHint: params.mappingSourceHint,
    requestId: result.requestId,
    usedSlotIndex: result.usedSlotIndex,
    modelId: result.modelId,
    modelThinking: result.thinking,
  });

  emitSubTrace({
    id: makeTraceId(),
    timestamp: Date.now(),
    phase: normalized.length > 0 ? 'builder' : 'parse_repair',
    agentRole: 'builder',
    slotIndex: result.usedSlotIndex,
    modelId: result.modelId,
    batchLabel,
    title: `Draf Builder selesai: ${normalized.length}/${count} soal valid struktur via Slot ${result.usedSlotIndex}`,
    detail: `Model ${result.modelId} merespons dalam ${(result.latencyMs / 1000).toFixed(1)}d.`,
    latencyMs: result.latencyMs,
  });

  return {
    questions: normalized.slice(0, count),
    usedSlotIndex: result.usedSlotIndex,
    requestId: result.requestId,
    modelId: result.modelId,
  };
}

function stampLocalFallbackAudit(q: QuestionItem, reason?: string): QuestionItem {
  const baseAudit = normalizeAuditSummary({
    ...(q.auditSummary || {}),
    substanceVerdict: 'unverified',
    substanceNote: reason || 'Tidak diaudit oleh Kritikus Ilmu (Cadangan Lokal).',
    psychometricVerdict: 'unverified',
    psychometricNote: reason || 'Tidak diaudit oleh Psikometrik Bloom (Cadangan Lokal).',
    editorialVerdict: 'unverified',
    editorialNote: reason || 'Tidak diaudit oleh Editor Visual (Cadangan Lokal).',
    arbitratorDecision: 'unverified',
    arbitratorNote:
      reason || 'Soal disusun oleh Cadangan Lokal — berstatus belum terverifikasi.',
  });
  return { ...q, auditSummary: baseAudit };
}

async function auditQuestionsWithSixAgentCouncil(params: {
  studySet?: StudySet;
  candidates: QuestionItem[];
  context: string;
  likertLevel: LikertLevel;
  liveSlots: ApiKeySlot[];
  roleMap: ReturnType<typeof resolveSixRoleAssignments>;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  lintWarningsByQId?: Map<string, string[]>;
  labelPrefix?: string;
  activityKind?: AiActivityKind;
  activityId?: string;
  signal?: AbortSignal;
  coordinator?: SlotPoolCoordinator;
  syncSlots: (next: ApiKeySlot[]) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
}) {
  throwIfAborted(params.signal);

  const {
    studySet,
    candidates,
    context,
    likertLevel,
    liveSlots,
    roleMap,
    lintWarningsByQId,
    labelPrefix,
    syncSlots,
  } = params;
  const auditActivityKind = params.activityKind ?? 'questions';
  const emitAuditTrace = (evt: GenerationTraceEvent) => {
    const normalized: GenerationTraceEvent = {
      ...evt,
      activityKind: evt.activityKind ?? auditActivityKind,
      activityLabel: evt.activityLabel ?? getAiActivityDisplayLabel(auditActivityKind, 'id'),
    };
    emitAiTraceEvent(normalized);
    params.onTraceEvent?.(normalized);
  };

  const evidenceContext =
    studySet && studySet.materials.length > 0
      ? buildEvidenceBoundAuditContext(studySet, candidates, context, 22000)
      : context;

  const subSlot = roleMap.substance_critic.assignedSlotIndex;
  const psySlot = roleMap.psychometric_critic.assignedSlotIndex;
  const edSlot = roleMap.editorial_critic.assignedSlotIndex;
  const arbSlot = roleMap.arbitrator.assignedSlotIndex;
  const tag = labelPrefix ? ` [${labelPrefix}]` : '';

  const invokeBlindSubstance = async (
    substancePayload: import('../utils/questionAudit').SubstanceCriticPayload[],
    isPostReconcile = false
  ) => {
    const res = await callCoarenaWithFailover({
      slots: params.coordinator?.getSlots() ?? liveSlots,
      activeSlotIndex: subSlot,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      availableModels: params.availableModels,
      allowModelFallback: false,
      agentRole: 'substance_critic',
      artifactType: 'audit',
      activityKind: auditActivityKind,
      activityId: params.activityId,
      activityPhase: isPostReconcile
        ? `Verifikasi ulang buta pasca-rekonsiliasi${tag}`
        : `Audit Kritikus Ilmu${tag}`,
      temperature: 0.12,
      maxTokens: isPostReconcile ? 3600 : 4500,
      useJsonMode: true,
      reasoningMode: 'low',
      stream: true,
      signal: params.signal,
      _slotCoordinator: params.coordinator,
      onTraceEvent: params.onTraceEvent,
      messages: [
        {
          role: 'system',
          content: `You are an Adversarial Substance & Logic Critic${
            isPostReconcile ? ' (POST-RECONCILIATION BLIND VERIFIER)' : ''
          }.
Evaluate each draft question BLINDLY WITHOUT any author or arbitrator key (you are NOT given answer keys):
1. Solve from scratch according to questionType:
   - single_choice: record blindCorrectIndex (0..N-1).
   - multiple_choice: determine which options are scientifically/conceptually valid.
   - matching: verify whether each matchingLeftItems entry maps uniquely to matchingRightOptions.
   - drag_drop: verify whether dragDropConfig.slots can be solved uniquely from dragDropConfig.tokens.
   - short_answer: solve the required numeric/term answer cleanly from the stem and unit hints.
   - categorical_matrix: evaluate every row statement against columns.
   - active_passive_rewrite: verify grammar & tense rules from sourceSentence and targetTense.
2. Try to defend every wrong distractor — flag defensibleDistractors if another option could also be valid.
3. Verify scientific/conceptual accuracy and alignment with the provided study context (reject hallucinations or missing data).
4. ${SUBSTANCE_AUDIT_REJECT_RULE}
Verdicts:
- "pass": strictly accurate, unique unambiguous answer, grounded in material.
- "revise": small ambiguity, potential key conflict, or fixable phrasing.
- "reject": broken logic, contradictory data, unfixable ambiguity, or hallucinated outside material.
Return ONLY valid JSON with one entry for EVERY question index 0..${substancePayload.length - 1}:
{
  "findings": [
    {
      "index": 0,
      "verdict": "pass",
      "blindCorrectIndex": 0,
      "defensibleDistractors": [],
      "reason": "Brief verification note in Indonesian"
    }
  ]
}`,
        },
        {
          role: 'user',
          content: `STUDY CONTEXT EXCERPT:\n${evidenceContext.slice(0, 20000)}\n\nQUESTIONS TO AUDIT:\n${JSON.stringify(
            substancePayload
          )}`,
        },
      ],
      onSlotsChange: syncSlots,
      onActiveSlotChange: () => {},
      onRotationNotice: params.onRotationNotice,
    });
    return {
      content: res.content,
      usedSlotIndex: res.usedSlotIndex,
      modelId: res.modelId,
      latencyMs: res.latencyMs,
    };
  };

  const knownFilenames = getKnownMaterialFilenames(studySet?.materials);

  const auditResult = await runMultiAgentAuditEngine({
    candidates,
    substanceSlot: subSlot,
    psychometricSlot: psySlot,
    editorialSlot: edSlot,
    arbitratorSlot: arbSlot,
    arbitratorModelId: roleMap.arbitrator.modelId,
    materialSummary: context.slice(0, 1200),
    lintWarningsByQId,
    buildHumanPreviewFn: buildHumanScreenPreview,
    sanitizeStemFn: (q, polishedStem) =>
      sanitizeAndLintQuestion({ ...q, question: polishedStem }, { knownFilenames }).question.question,
    sanitizeQuestionFn: (q) => sanitizeAndLintQuestion(q, { knownFilenames }).question,
    invokeSubstanceCritic: (substancePayload) => invokeBlindSubstance(substancePayload, false),
    invokePostReconcileCheck: (recheckPayload) => invokeBlindSubstance(recheckPayload, true),
    invokePsychometricCritic: async (psychometricPayload) => {
      const res = await callCoarenaWithFailover({
        slots: params.coordinator?.getSlots() ?? liveSlots,
        activeSlotIndex: psySlot,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        allowModelFallback: false,
        agentRole: 'psychometric_critic',
        artifactType: 'audit',
        activityKind: auditActivityKind,
        activityId: params.activityId,
        activityPhase: `Audit Psikometrik Bloom${tag}`,
        temperature: 0.2,
        maxTokens: 4500,
        useJsonMode: true,
        reasoningMode: 'disabled',
        stream: true,
        signal: params.signal,
        _slotCoordinator: params.coordinator,
        onTraceEvent: params.onTraceEvent,
        messages: [
          {
            role: 'system',
            content: `You are a Bloom & Distractor Psychometrician.
Audit the PEDAGOGICAL & COGNITIVE quality of each question using its syllabusAnchor & materialExcerpt context:
1. Does cognitive depth truly match Likert ${likertLevel}/6? (e.g., reject/revise trivial definition recall directly copied from materialExcerpt when Likert >= 4).
2. Is there clue leakage (keyword giveaway in stem matching answer, or correct option blatantly longer/more specific than distractors)?
3. Are distractors plausible misconceptions rather than silly filler?
4. ${SUBSTANCE_AUDIT_REJECT_RULE}
Verdicts: "pass" | "revise" | "reject".
Return ONLY valid JSON with one entry for EVERY question index 0..${candidates.length - 1}:
{
  "findings": [
    {
      "index": 0,
      "verdict": "pass",
      "bloomMatch": true,
      "distractorQuality": "strong",
      "reason": "Concise psychometric note in Indonesian"
    }
  ]
}`,
          },
          {
            role: 'user',
            content: JSON.stringify(psychometricPayload),
          },
        ],
        onSlotsChange: syncSlots,
        onActiveSlotChange: () => {},
        onRotationNotice: params.onRotationNotice,
      });
      return {
        content: res.content,
        usedSlotIndex: res.usedSlotIndex,
        modelId: res.modelId,
        latencyMs: res.latencyMs,
      };
    },
    invokeEditorialCritic: async (editorialPayload) => {
      const res = await callCoarenaWithFailover({
        slots: params.coordinator?.getSlots() ?? liveSlots,
        activeSlotIndex: edSlot,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        allowModelFallback: false,
        agentRole: 'editorial_critic',
        artifactType: 'audit',
        activityKind: auditActivityKind,
        activityId: params.activityId,
        activityPhase: `Audit Editor Visual${tag}`,
        temperature: 0.2,
        maxTokens: 4800,
        useJsonMode: true,
        reasoningMode: 'disabled',
        stream: true,
        signal: params.signal,
        _slotCoordinator: params.coordinator,
        onTraceEvent: params.onTraceEvent,
        messages: [
          {
            role: 'system',
            content: `You are a Human-Eye Editorial & Layout Critic.
You ONLY review readability, typography, layout clarity, and KaTeX math rendering from a HUMAN STUDENT's perspective on screen (ignore answer correctness):
- Inspect "linterWarnings" carefully! If any "Kesalahan kompilasi KaTeX" or naked LaTeX warning appears, set verdict: "revise" and fix the broken LaTeX/delimiters in "polishedQuestion" (or explain in "reason" if an option/step needs Arbitrator cleanup).
- Check if dense paragraphs need line breaks between context, data, and the final question/directive ("Pilih SEMUA...", "Tentukan...").
- Fix awkward symbols, leftover pipe characters, raw "->", or messy phrasing.
- If a visual panel (chemistryVisual/visualGraph) is active, ensure text does NOT repeat a broken text table.
- NEVER change numbers, chemical formulas, or alter the intended answer.
If readable, KaTeX-clean & crisp already, set verdict "pass". If improvements help human reading, set verdict "revise" and provide polishedQuestion (preserving valid LaTeX $...$ with properly escaped \\\\).
Return ONLY valid JSON with one entry for EVERY question index 0..${candidates.length - 1}:
{
  "findings": [
    {
      "index": 0,
      "verdict": "pass",
      "polishedQuestion": null,
      "reason": "Brief readability verdict in Indonesian"
    }
  ]
}`,
          },
          {
            role: 'user',
            content: JSON.stringify(editorialPayload),
          },
        ],
        onSlotsChange: syncSlots,
        onActiveSlotChange: () => {},
        onRotationNotice: params.onRotationNotice,
      });
      return {
        content: res.content,
        usedSlotIndex: res.usedSlotIndex,
        modelId: res.modelId,
        latencyMs: res.latencyMs,
      };
    },
    invokeArbitrator: async (arbPayload) => {
      const res = await callCoarenaWithFailover({
        slots: params.coordinator?.getSlots() ?? liveSlots,
        activeSlotIndex: arbSlot,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        allowModelFallback: false,
        agentRole: 'arbitrator',
        artifactType: 'audit',
        activityKind: auditActivityKind,
        activityId: params.activityId,
        activityPhase: `Arbitrasi & Rekonsiliasi${tag}`,
        temperature: 0.15,
        maxTokens: 6144,
        useJsonMode: true,
        reasoningMode: 'low',
        stream: true,
        signal: params.signal,
        _slotCoordinator: params.coordinator,
        onTraceEvent: params.onTraceEvent,
        messages: [
          {
            role: 'system',
            content: `You are the Arbitrator & Final Reconciler (Judge #6).
Review each disputed question along with the reports from 3 independent critics (Substance, Psychometrician, Editorial):
- If the flaw is unfixable (broken premise, ungrounded outside material, or severe ambiguity), set decision: "reject".
- ${SUBSTANCE_AUDIT_REJECT_RULE}
- Otherwise set decision: "reconcile" and provide unified, consistent fixes:
  * If correctIndex (or multiple_choice correctIndices / shortAnswerAcceptedAnswers / matrixCorrectColumnIndices / matchingPairs) changes or a weak distractor is strengthened, you MUST rewrite "solutionSteps" and "explanationBullets" so they 100% agree with the final answer key (NEVER leave contradictory steps!).
  * If Editorial Critic or KaTeX linter flagged broken KaTeX syntax, unclosed braces, or unwrapped LaTeX in question/options/solutionSteps/explanationBullets, repair ALL affected formulas cleanly with valid LaTeX inside $...$ / $$...$$ (double-escaping backslashes inside JSON).
  * Keep clean formatting, concise readable paragraphs, and LaTeX $...$.
- If critics raised only trivial concerns and the item is actually solid, set decision: "approve".
Return ONLY valid JSON with one entry for EVERY disputed index:
{
  "decisions": [
    {
      "index": 0,
      "decision": "reconcile",
      "question": "Updated stem if changed",
      "options": ["A", "B", "C", "D"],
      "correctIndex": 0,
      "solutionSteps": ["Langkah 1: ...", "Langkah 2: ..."],
      "explanationBullets": ["Inti konsep..."],
      "arbitratorNote": "Ringkasan keputusan hakim dalam Bahasa Indonesia"
    }
  ]
}`,
          },
          {
            role: 'user',
            content: `STUDY CONTEXT:\n${evidenceContext.slice(0, 16000)}\n\nDISPUTED QUESTIONS & CRITIC REPORTS:\n${JSON.stringify(
              arbPayload
            )}`,
          },
        ],
        onSlotsChange: syncSlots,
        onActiveSlotChange: () => {},
        onRotationNotice: params.onRotationNotice,
      });
      return {
        content: res.content,
        usedSlotIndex: res.usedSlotIndex,
        modelId: res.modelId,
        latencyMs: res.latencyMs,
      };
    },
    onSubstanceDone: (info) => {
      const verdict: GenerationTraceEvent['critiqueVerdict'] =
        info.unverifiedCount > 0
          ? 'unverified'
          : info.rejectCount > 0
          ? 'reject'
          : info.reviseCount > 0
          ? 'revise'
          : 'pass';
      emitAuditTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'critic_substance',
        agentRole: 'substance_critic',
        critiqueVerdict: verdict,
        slotIndex: info.usedSlotIndex,
        modelId: info.modelId,
        title: `Kritikus Ilmu${tag} (Slot ${info.usedSlotIndex}): ${info.passCount} lulus · ${info.reviseCount} revisi · ${info.rejectCount} tolak${
          info.unverifiedCount > 0 ? ` · ${info.unverifiedCount} belum terverifikasi` : ''
        }`,
        detail:
          info.notes.length > 0
            ? info.notes.join('\n')
            : `Uji buta & pembelaan pengecoh pada ${candidates.length} soal terverifikasi akurat dan berdasar materi.`,
        latencyMs: info.latencyMs,
      });
    },
    onPsychometricDone: (info) => {
      const verdict: GenerationTraceEvent['critiqueVerdict'] =
        info.unverifiedCount > 0
          ? 'unverified'
          : info.rejectCount > 0
          ? 'reject'
          : info.reviseCount > 0
          ? 'revise'
          : 'pass';
      emitAuditTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'critic_psychometric',
        agentRole: 'psychometric_critic',
        critiqueVerdict: verdict,
        slotIndex: info.usedSlotIndex,
        modelId: info.modelId,
        title: `Psikometrik Bloom & Pengecoh${tag} (Slot ${info.usedSlotIndex}): ${info.passCount} lulus · ${info.reviseCount} revisi · ${info.rejectCount} tolak${
          info.unverifiedCount > 0 ? ` · ${info.unverifiedCount} belum terverifikasi` : ''
        }`,
        detail:
          info.notes.length > 0
            ? info.notes.join('\n')
            : `Kedalaman Likert ${likertLevel}/6 dan daya jebak pengecoh dinyatakan kuat tanpa kebocoran pola.`,
        latencyMs: info.latencyMs,
      });
    },
    onEditorialDone: (info) => {
      const verdict: GenerationTraceEvent['critiqueVerdict'] =
        info.unverifiedCount > 0
          ? 'unverified'
          : info.rejectCount > 0
          ? 'reject'
          : info.reviseCount > 0
          ? 'revise'
          : 'pass';
      emitAuditTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'critic_editorial',
        agentRole: 'editorial_critic',
        critiqueVerdict: verdict,
        slotIndex: info.usedSlotIndex,
        modelId: info.modelId,
        title: `Editor Mata Manusia${tag} (Slot ${info.usedSlotIndex}): ${info.passCount} rapi · ${info.reviseCount} dipoles tata letak${
          info.unverifiedCount > 0 ? ` · ${info.unverifiedCount} belum terverifikasi` : ''
        }`,
        detail:
          info.notes.length > 0
            ? info.notes.join('\n')
            : `Keterbacaan teks, jeda paragraf, dan keselarasan visual terverifikasi nyaman dibaca.`,
        latencyMs: info.latencyMs,
      });
    },
    onArbitratorDone: (info) => {
      emitAuditTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'arbitrator',
        agentRole: 'arbitrator',
        critiqueVerdict: info.decisionSummaryVerdict,
        slotIndex: info.usedSlotIndex,
        modelId: info.modelId,
        title: `Arbitrator${tag} (Slot ${info.usedSlotIndex}): ${info.notRequiredCount} mufakat · ${info.reconciledCount} direkonsiliasi · ${info.approvedCount} disetujui · ${info.rejectedCount} ditolak${
          info.unverifiedCount > 0 ? ` · ${info.unverifiedCount} belum terverifikasi` : ''
        }`,
        detail:
          info.rejectedReasons.length > 0
            ? `Alasan penolakan: ${info.rejectedReasons.join(' | ')}`
            : info.unverifiedCount > 0
            ? 'Sebagian hasil audit/arbitrase tidak lengkap atau gagal sehingga ditandai belum terverifikasi (fail-closed).'
            : 'Seluruh kunci jawaban, pengecoh, dan langkah penyelesaian telah tervalidasi.',
        latencyMs: info.latencyMs,
      });
    },
    onPostReconcileDone: (info) => {
      emitAuditTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'verify_hots',
        agentRole: 'substance_critic',
        critiqueVerdict: info.failedCount > 0 ? 'unverified' : 'pass',
        slotIndex: info.usedSlotIndex,
        modelId: info.modelId,
        title: `Verifikasi Ulang Buta Pasca-Rekonsiliasi${tag}: ${info.passedCount}/${info.checkedCount} sepakat`,
        detail:
          info.notes.length > 0
            ? info.notes.join('\n')
            : 'Perubahan stem/kunci oleh Arbitrator lolos uji ulang buta tanpa kebocoran kunci.',
        latencyMs: info.latencyMs,
      });
    },
    onRecordAgentQuality: ({ slotIndex, modelId, outcome }) => {
      recordSlotModelAuditOutcome({ slotIndex, modelId, outcome });
    },
  });

  // Deterministic post-audit guard: never allow non-substantive metadata questions through even after reconciliation
  const keptAudited: QuestionItem[] = [];
  const extraRejected: QuestionItem[] = [];
  const extraReasons: string[] = [];
  for (const aq of auditResult.auditedQuestions) {
    const meta = detectNonSubstantiveMetaQuestion(aq, { knownFilenames });
    if (meta.isMeta && meta.reason) {
      extraReasons.push(meta.reason);
      extraRejected.push({
        ...aq,
        auditSummary: normalizeAuditSummary({
          ...(aq.auditSummary || {}),
          substanceVerdict: 'reject',
          substanceNote: meta.reason,
          arbitratorDecision: 'rejected',
          arbitratorNote: `Ditolak otomatis oleh filter substansi: ${meta.reason}`,
          overallStatus: 'rejected',
        }),
      });
    } else {
      keptAudited.push(aq);
    }
  }

  if (extraRejected.length === 0) return auditResult;
  return {
    ...auditResult,
    auditedQuestions: keptAudited,
    rejectedQuestions: [...auditResult.rejectedQuestions, ...extraRejected],
    rejectedReasons: [...auditResult.rejectedReasons, ...extraReasons],
  };
}

async function runEnglishPostAuditChecks(params: {
  questions: QuestionItem[];
  studySet: StudySet;
  liveSlots: ApiKeySlot[];
  lastUsedSlot: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  activityKind?: AiActivityKind;
  activityId?: string;
  signal?: AbortSignal;
  coordinator?: SlotPoolCoordinator;
  syncSlots: (next: ApiKeySlot[]) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
}): Promise<QuestionItem[]> {
  throwIfAborted(params.signal);
  let finalQuestions = [...params.questions];
  const currentSlots = params.coordinator?.getSlots() ?? params.liveSlots;
  const standbySlot = currentSlots.find(
    (s) =>
      s.slotIndex !== params.lastUsedSlot &&
      s.apiKey.trim().length > 0 &&
      s.status !== 'invalid' &&
      s.status !== 'exhausted'
  );
  if (params.studySet.subjectFocus !== 'english' || !standbySlot) {
    return finalQuestions;
  }

  const englishGrammarMcqs = finalQuestions
    .filter(
      (q) =>
        !q.isLocalFallback &&
        (!q.questionType || q.questionType === 'single_choice') &&
        !q.readingPassage
    )
    .slice(0, 4);

  const englishReadingMcqs = finalQuestions
    .filter(
      (q) =>
        !q.isLocalFallback &&
        (!q.questionType || q.questionType === 'single_choice') &&
        Boolean(q.readingPassage)
    )
    .slice(0, 3);

  if (englishGrammarMcqs.length > 0) {
    finalQuestions = finalQuestions.map((q) => {
      if (!englishGrammarMcqs.some((g) => g.id === q.id)) return q;
      const uniq = verifyPassiveUniquenessLocally(q.options, q.correctIndex);
      if (!uniq.isUnique && uniq.reason) {
        return {
          ...q,
          explanationBullets: [`[Cek Unik Lokal] ${uniq.reason}`, ...q.explanationBullets],
        };
      }
      return q;
    });
  }

  const postActKind = params.activityKind ?? 'questions';
  const runGrammarTask = async () => {
    if (englishGrammarMcqs.length === 0) return;
    try {
      const gramRes = await callCoarenaWithFailover({
        slots: params.coordinator?.getSlots() ?? params.liveSlots,
        activeSlotIndex: standbySlot.slotIndex,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        allowModelFallback: false,
        artifactType: 'audit',
        activityKind: postActKind,
        activityId: params.activityId,
        activityPhase: 'Audit keunikan grammar bahasa Inggris',
        reasoningMode: 'disabled',
        temperature: 0.1,
        maxTokens: 1500,
        useJsonMode: true,
        signal: params.signal,
        _slotCoordinator: params.coordinator,
        onTraceEvent: params.onTraceEvent,
        messages: [
          {
            role: 'system',
            content: `You are an English Grammar Uniqueness Auditor.
For each fill-in-the-blank or grammar MCQ item, mentally substitute EVERY option (0..N-1) into the sentence stem and count how many options are grammatically valid in context.
Return ONLY valid JSON:
{
  "audits": [
    { "index": 0, "validIndices": [1], "note": "Brief reason why validIndices are grammatical" }
  ]
}`,
          },
          {
            role: 'user',
            content: JSON.stringify(
              englishGrammarMcqs.map((q, idx) => ({
                index: idx,
                stem: q.question,
                options: q.options,
              }))
            ),
          },
        ],
        onSlotsChange: params.syncSlots,
        onActiveSlotChange: () => {},
        onRotationNotice: params.onRotationNotice,
      });

      const parsedAudit = parseJsonResilient<{
        audits?: Array<{ index: number; validIndices?: number[]; note?: string }>;
      }>(gramRes.content);

      if (Array.isArray(parsedAudit?.audits)) {
        const gramIds = new Set(englishGrammarMcqs.map((g) => g.id));
        let gIdx = 0;
        let adjusted = 0;
        finalQuestions = finalQuestions.map((q) => {
          if (!gramIds.has(q.id)) return q;
          const audit = parsedAudit.audits!.find((a) => a.index === gIdx);
          gIdx++;
          if (!audit || !Array.isArray(audit.validIndices)) return q;
          if (audit.validIndices.length === 1 && audit.validIndices[0] !== q.correctIndex) {
            const nextIdx = audit.validIndices[0];
            if (nextIdx >= 0 && nextIdx < q.options.length) {
              adjusted++;
              return {
                ...q,
                correctIndex: nextIdx,
                verificationDerivation: audit.note || q.verificationDerivation,
                auditSummary: q.auditSummary ? normalizeAuditSummary(q.auditSummary) : undefined,
              };
            }
          } else if (audit.validIndices.length > 1) {
            return {
              ...q,
              verificationDerivation: `[Uniqueness Warning: ${audit.validIndices.length} opsi berpotensi gramatikal] ${audit.note || ''}`.trim(),
              auditSummary: normalizeAuditSummary({
                ...(q.auditSummary || {}),
                substanceVerdict: 'revise',
                arbitratorDecision: 'unverified',
                arbitratorNote: `Peringatan Cek Grammar: ${audit.validIndices.length} opsi berpotensi gramatikal — perlu tinjauan.`,
              }),
            };
          }
          return q;
        });

        params.onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'verify_hots',
          slotIndex: gramRes.usedSlotIndex,
          modelId: gramRes.modelId,
          title: `Cek Keunikan Grammar (${englishGrammarMcqs.length} soal · ${adjusted} dikalibrasi)`,
          detail: 'Mensubstitusi seluruh opsi ke kalimat untuk memastikan tepat 1 opsi gramatikal.',
          latencyMs: gramRes.latencyMs,
        });
      }
    } catch (err) {
      if (isAbortError(err, params.signal)) throw err;
      // Non-blocking audit
    }
  };

  const runReadingTask = async () => {
    if (englishReadingMcqs.length === 0) return;
    try {
      const readRes = await callCoarenaWithFailover({
        slots: params.coordinator?.getSlots() ?? params.liveSlots,
        activeSlotIndex: standbySlot.slotIndex,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        allowModelFallback: false,
        artifactType: 'audit',
        activityKind: postActKind,
        activityId: params.activityId,
        activityPhase: 'Verifikasi passage reading bahasa Inggris',
        reasoningMode: 'disabled',
        temperature: 0.1,
        maxTokens: 1800,
        useJsonMode: true,
        signal: params.signal,
        _slotCoordinator: params.coordinator,
        onTraceEvent: params.onTraceEvent,
        messages: [
          {
            role: 'system',
            content: `You perform TWO verification gates on English Reading Discussion Text MCQs:
Gate 1 (Passage Check + Critic Defense): Given the readingPassage, question, and options, pick the strictly text-supported correctIndex and check if any distractor could reasonably be defended from the passage.
Gate 2 (Inference vs Explicit): Note if a question tagged "inference" is actually verbatim/explicit in the passage.
Return ONLY valid JSON:
{
  "checks": [
    {
      "index": 0,
      "passageSupportedIndex": 1,
      "defensibleDistractorIndices": [],
      "solvableWithoutPassage": false,
      "note": "Concise justification citing paragraph"
    }
  ]
}`,
          },
          {
            role: 'user',
            content: JSON.stringify(
              englishReadingMcqs.map((q, idx) => ({
                index: idx,
                readingSkillTag: q.readingSkillTag,
                passage: q.readingPassage?.paragraphs.map((p) => p.text).join('\n'),
                question: q.question,
                options: q.options,
              }))
            ),
          },
        ],
        onSlotsChange: params.syncSlots,
        onActiveSlotChange: () => {},
        onRotationNotice: params.onRotationNotice,
      });

      const parsedRead = parseJsonResilient<{
        checks?: Array<{
          index: number;
          passageSupportedIndex?: number;
          defensibleDistractorIndices?: number[];
          solvableWithoutPassage?: boolean;
          note?: string;
        }>;
      }>(readRes.content);

      if (Array.isArray(parsedRead?.checks)) {
        const readIds = new Set(englishReadingMcqs.map((r) => r.id));
        let rIdx = 0;
        let fixed = 0;
        finalQuestions = finalQuestions.map((q) => {
          if (!readIds.has(q.id)) return q;
          const chk = parsedRead.checks!.find((c) => c.index === rIdx);
          rIdx++;
          if (!chk) return q;
          const hasDefensible =
            Array.isArray(chk.defensibleDistractorIndices) &&
            chk.defensibleDistractorIndices.length > 0;
          if (
            typeof chk.passageSupportedIndex === 'number' &&
            chk.passageSupportedIndex >= 0 &&
            chk.passageSupportedIndex < q.options.length &&
            chk.passageSupportedIndex !== q.correctIndex &&
            !hasDefensible
          ) {
            fixed++;
            return {
              ...q,
              correctIndex: chk.passageSupportedIndex,
              verificationDerivation: chk.note || q.verificationDerivation,
              auditSummary: q.auditSummary ? normalizeAuditSummary(q.auditSummary) : undefined,
            };
          }
          if (hasDefensible) {
            return {
              ...q,
              verificationDerivation: `${chk.note || q.verificationDerivation || ''} [Perhatian: pengecoh masih dapat dibela dari teks]`.trim(),
              auditSummary: normalizeAuditSummary({
                ...(q.auditSummary || {}),
                substanceVerdict: 'revise',
                arbitratorDecision: 'unverified',
                arbitratorNote:
                  'Pengecoh masih dapat dibela berdasarkan teks bacaan — berstatus belum terverifikasi.',
              }),
            };
          }
          return chk.note
            ? {
                ...q,
                verificationDerivation: `${chk.note}${
                  chk.solvableWithoutPassage ? ' [Perhatian: mungkin bisa ditebak tanpa teks]' : ''
                }`,
              }
            : q;
        });

        params.onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'verify_hots',
          slotIndex: readRes.usedSlotIndex,
          modelId: readRes.modelId,
          title: `Verifikasi Reading & Kritik Pengecoh (${englishReadingMcqs.length} soal · ${fixed} dikalibrasi)`,
          detail: 'Menjalankan Uji Teks, Critic Pembela Pengecoh, dan Uji Ketergantungan Teks.',
          latencyMs: readRes.latencyMs,
        });
      }
    } catch (err) {
      if (isAbortError(err, params.signal)) throw err;
      // Non-blocking audit
    }
  };

  await Promise.all([runGrammarTask(), runReadingTask()]);
  return finalQuestions;
}

export async function generateAdaptiveQuestions(params: {
  studySet: StudySet;
  count: number;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  targetChecklistItems?: StudyGuideChecklistItem[];
  targetConceptIds?: string[];
  mappingSourceHint?: ConceptMappingSource;
  feedbackLogs?: FeedbackLogEntry[];
  learnerProfile?: LearnerAdaptiveProfile;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onLiveThinking?: (text: string) => void;
  onBatchReady?: (
    batchQuestions: QuestionItem[],
    meta: { batchIndex: number; totalBatches: number; usedSlotIndex: number; requestId: string }
  ) => void;
  activityKind?: 'questions' | 'exam';
}): Promise<{ questions: QuestionItem[]; usedSlotIndex: number; requestId: string }> {
  throwIfAborted(params.signal);
  const { studySet, count, likertLevel, activeIndicators } = params;
  const activityKind: AiActivityKind = params.activityKind ?? 'questions';
  const activityId = beginAiActivity({
    kind: activityKind,
    phaseLabelId: `Menyiapkan ${count} soal (${studySet.title || 'Materi'})`,
    phaseLabelEn: `Preparing ${count} questions (${studySet.title || 'Study'})`,
    modelId: params.model,
    slotIndex: params.activeSlotIndex,
  });
  const emitTrace = (evt: GenerationTraceEvent) => {
    const enriched: GenerationTraceEvent = {
      ...evt,
      activityKind: evt.activityKind ?? activityKind,
      activityLabel: evt.activityLabel ?? getAiActivityDisplayLabel(activityKind, 'id'),
    };
    emitAiTraceEvent(enriched);
    params.onTraceEvent?.(enriched);
  };

  try {

  const learnerProfile =
    params.learnerProfile ?? buildLearnerAdaptiveProfile(studySet, params.feedbackLogs);

  const targetItems =
    params.targetChecklistItems && params.targetChecklistItems.length > 0
      ? params.targetChecklistItems
      : params.targetConceptIds && params.targetConceptIds.length > 0
      ? []
      : selectDynamicChecklistTargets(studySet, count, learnerProfile);

  let fullContext =
    targetItems.length > 0
      ? retrieveMaterialContextForChecklist(studySet, targetItems)
      : buildMaterialContext(studySet);

  let conceptFocusBlock = '';
  if (
    params.targetConceptIds &&
    params.targetConceptIds.length > 0 &&
    studySet.knowledgeGraph?.nodes
  ) {
    const kg = studySet.knowledgeGraph;
    const evidenceById = new Map((kg.evidence || []).map((e) => [e.id, e]));
    const targetedKgNodes = kg.nodes.filter((n) => params.targetConceptIds!.includes(n.id));
    if (targetedKgNodes.length > 0) {
      conceptFocusBlock = targetedKgNodes
        .map((n) => {
          const directPrereqs = findPrerequisiteAncestors(kg, n.id, 1);
          const verifiedEvidence = (n.evidenceIds || [])
            .map((eid) => evidenceById.get(eid))
            .filter(
              (ev): ev is NonNullable<typeof ev> =>
                Boolean(ev && ev.verified && ev.verificationStatus === 'verified')
            )
            .slice(0, 2);
          const lines = [
            `[TARGET KONSEP: ${n.label} (${n.id})]`,
            n.definition ? `Definisi: ${n.definition}` : '',
            n.summary ? `Ringkasan: ${n.summary}` : '',
            n.detailedDescription ? `Detail: ${n.detailedDescription}` : '',
            directPrereqs.length > 0
              ? `Prasyarat langsung: ${directPrereqs.map((p) => p.label).join(', ')}`
              : '',
            verifiedEvidence.length > 0
              ? `Bukti terverifikasi:\n${verifiedEvidence
                  .map((ev) => `- ${ev.title}: ${(ev.quotedText || ev.content).slice(0, 220)}`)
                  .join('\n')}`
              : '',
          ].filter(Boolean);
          return lines.join('\n');
        })
        .join('\n\n');
      fullContext = [conceptFocusBlock, fullContext].filter(Boolean).join('\n\n');
    }
  }

  // Autonomous Web & Wikipedia Search Grounding when no files/materials were uploaded
  let autonomousGroundingBlock = '';
  if (studySet.materials.length === 0) {
    const searchRes = await fetchAutonomousTopicGrounding(studySet);
    throwIfAborted(params.signal);
    if (searchRes) {
      autonomousGroundingBlock = searchRes.contextBlock;
      fullContext = [fullContext, autonomousGroundingBlock].filter(Boolean).join('\n\n');
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'parallel',
        title: `Search Grounding Otomatis: ${searchRes.sources.length} referensi (${
          searchRes.fromCache ? 'cache' : 'Wikipedia & Web'
        })`,
        detail: searchRes.sources.map((s) => s.title).join(' · '),
        latencyMs: searchRes.fromCache ? undefined : searchRes.latencyMs,
      });
    }
  }

  if (!fullContext.trim()) {
    throw new Error(
      'Tambahkan materi atau isi topik belajar terlebih dahulu sebelum membuat soal.'
    );
  }

  throwIfAborted(params.signal);

  const initialRefreshed = refreshCooledDownSlots(params.slots);
  const coordinator = createSlotCoordinator({
    initialSlots: initialRefreshed,
    onSlotsChange: params.onSlotsChange,
    onSlotMutate: params.onSlotMutate,
  });
  let liveActiveSlot = params.activeSlotIndex;
  const syncSlots = (_next: ApiKeySlot[]) => {
    // Coordinator already synchronizes atomic mutations via onSlotMutate or onSlotsChange
    if (!params.onSlotMutate) {
      params.onSlotsChange(coordinator.getSlots());
    }
  };
  const syncActiveSlot = (idx: number) => {
    liveActiveSlot = idx;
    params.onActiveSlotChange(idx);
  };

  const liveSlotsSnapshot = coordinator.getSlots();
  const configuredCount = liveSlotsSnapshot.filter((s) => s.apiKey.trim().length > 0).length;
  if (configuredCount === 0) {
    throw new Error(
      'Belum ada API key Coarena yang diisi. Buka pengaturan API Keys (maks. 6 key) untuk menambahkan minimal 1 key.'
    );
  }

  const healthyRanked = rankHealthySlots(
    liveSlotsSnapshot,
    liveActiveSlot,
    params.model,
    params.slotModelOverrides
  );

  const roleMap = resolveSixRoleAssignments(
    liveSlotsSnapshot,
    liveActiveSlot,
    params.model,
    params.slotModelOverrides
  );

  const rosterDetail = SIX_AGENT_ROLES.map((r) => {
    const a = roleMap[r.roleId];
    return `${r.preferredSlot}. ${r.shortNameId} → Slot ${a.assignedSlotIndex} (${a.modelId})`;
  }).join('\n');

  emitTrace({
    id: makeTraceId(),
    timestamp: Date.now(),
    phase: 'parallel',
    title: `Formasi 6 Agen Heterogen aktif (Lintas ${Math.min(
      6,
      Math.max(1, healthyRanked.length)
    )} API Slot · Pacing: ${learnerProfile.pacingDirective})`,
    detail: rosterDetail,
  });

  // Zero-Wait Agile Chunking:
  // First chunk is kept ultra-agile (2 questions) whenever count >= 3 & streaming/multi-slot
  // so Time-To-First-Question is minimized while remaining chunks race in parallel.
  const chunkSizes: number[] = [];
  let remaining = Math.max(1, count);
  if (remaining <= 2) {
    chunkSizes.push(remaining);
  } else if (remaining === 3 && (params.onBatchReady || healthyRanked.length >= 2)) {
    chunkSizes.push(2, 1);
  } else {
    chunkSizes.push(2);
    remaining -= 2;
    const subsequentMax = remaining <= 6 ? 2 : 4;
    while (remaining > 0) {
      const chunk = Math.min(subsequentMax, remaining);
      chunkSizes.push(chunk);
      remaining -= chunk;
    }
  }

  const seenQuestionsPool: QuestionItem[] = [...studySet.questions];
  const sessionLessons: string[] = [];
  const thinkingSegmentsBySlot: Record<number, string> = {};
  const emitLiveThinkingMerged = (evt: {
    thinkingText: string;
    contentPreview: string;
    slotIndex: number;
    modelId: string;
  }) => {
    if (!params.onLiveThinking) return;
    if (evt.thinkingText) {
      thinkingSegmentsBySlot[evt.slotIndex] = `[Slot ${evt.slotIndex} · ${evt.modelId}]\n${evt.thinkingText}`;
    } else if (evt.contentPreview) {
      thinkingSegmentsBySlot[evt.slotIndex] = `[Slot ${evt.slotIndex} · ${evt.modelId} — menyusun JSON]\n${evt.contentPreview}`;
    }
    params.onLiveThinking(Object.values(thinkingSegmentsBySlot).join('\n\n---\n\n'));
  };

  const batchResults: QuestionItem[][] = chunkSizes.map(() => []);
  let lastUsedSlot = roleMap.builder.assignedSlotIndex;
  let lastRequestId = '';

  const processAndAuditChunk = async (bIdx: number, assignedSlotIndex: number) => {
    throwIfAborted(params.signal);

    const batchTarget = chunkSizes[bIdx];
    const startTargetOffset = chunkSizes.slice(0, bIdx).reduce((acc, v) => acc + v, 0);
    const batchChecklist =
      targetItems.length > 0
        ? Array.from({ length: batchTarget }, (_, i) => targetItems[(startTargetOffset + i) % targetItems.length])
        : [];
    const baseChunkContext =
      batchChecklist.length > 0
        ? retrieveMaterialContextForChecklist(studySet, batchChecklist)
        : fullContext;
    const focusedChunkContext =
      conceptFocusBlock && !baseChunkContext.includes('[TARGET KONSEP:')
        ? [conceptFocusBlock, baseChunkContext].filter(Boolean).join('\n\n')
        : baseChunkContext;
    const chunkContext =
      autonomousGroundingBlock && !focusedChunkContext.includes('REFERENSI SEARCH OTOMATIS')
        ? `${focusedChunkContext}\n\n${autonomousGroundingBlock}`
        : focusedChunkContext;
    const batchLabel =
      chunkSizes.length > 1 ? `Batch ${bIdx + 1}/${chunkSizes.length} (${batchTarget} soal)` : `${batchTarget} soal`;

    const adaptiveBlock = formatLearnerProfilePromptBlock(learnerProfile, sessionLessons);
    let batchQuestions: QuestionItem[] = [];
    let chunkSlot = assignedSlotIndex;
    let chunkRequestId = '';

    try {
      const res = await generateSingleQuestionSubBatch({
        studySet,
        context: chunkContext,
        count: batchTarget,
        likertLevel,
        activeIndicators,
        targetChecklistItems: batchChecklist,
        targetConceptIds: params.targetConceptIds,
        mappingSourceHint: params.mappingSourceHint,
        avoidStems: seenQuestionsPool.slice(-18).map((q) => q.question),
        adaptiveDirectivesBlock: adaptiveBlock,
        leanMode: false,
        batchLabel,
        slots: coordinator.getSlots(),
        activeSlotIndex: assignedSlotIndex,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        signal: params.signal,
        onSlotMutate: params.onSlotMutate,
        _slotCoordinator: coordinator,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: params.onRotationNotice,
        onTraceEvent: emitTrace,
        onStreamUpdate: emitLiveThinkingMerged,
        activityKind,
        activityId,
      });
      batchQuestions = res.questions;
      chunkSlot = res.usedSlotIndex;
      chunkRequestId = res.requestId;
      lastUsedSlot = res.usedSlotIndex;
      lastRequestId = res.requestId;
    } catch (err) {
      if (isAbortError(err, params.signal)) throw err;
      batchQuestions = [];
    }

    throwIfAborted(params.signal);

    // Tier 3: Adaptive Split-Batch Halving inside this chunk if shortfall
    const shortfall = batchTarget - batchQuestions.length;
    if (shortfall > 0) {
      const subSize = Math.max(1, Math.ceil(shortfall / 2));
      const subCounts = shortfall > 1 ? [subSize, shortfall - subSize].filter((n) => n > 0) : [1];
      if (batchQuestions.length === 0) {
        params.onRotationNotice?.(
          `Batch ${batchTarget} soal dipecah ke mode ringkas (${subCounts.join(' + ')}) agar JSON stabil...`
        );
        emitTrace({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'model_fallback',
          agentRole: 'builder',
          slotIndex: assignedSlotIndex,
          batchLabel,
          title: `Pemecahan batch adaptif (${subCounts.join(' + ')})`,
          detail: `Mengaktifkan mode ringkas agar JSON lebih stabil pada model terpilih.`,
        });
      }

      for (const sc of subCounts) {
        throwIfAborted(params.signal);
        try {
          const subRes = await generateSingleQuestionSubBatch({
            studySet,
            context: chunkContext,
            count: sc,
            likertLevel,
            activeIndicators,
            targetChecklistItems: batchChecklist,
            targetConceptIds: params.targetConceptIds,
            mappingSourceHint: params.mappingSourceHint,
            avoidStems: [...seenQuestionsPool.slice(-14), ...batchQuestions].map((q) => q.question),
            adaptiveDirectivesBlock: adaptiveBlock,
            leanMode: true,
            batchLabel: `${batchLabel} · Sub ${sc}`,
            slots: coordinator.getSlots(),
            activeSlotIndex: assignedSlotIndex,
            model: params.model,
            slotModelOverrides: params.slotModelOverrides,
            availableModels: params.availableModels,
            signal: params.signal,
            onSlotMutate: params.onSlotMutate,
            _slotCoordinator: coordinator,
            onSlotsChange: syncSlots,
            onActiveSlotChange: syncActiveSlot,
            onRotationNotice: params.onRotationNotice,
            onTraceEvent: emitTrace,
            onStreamUpdate: emitLiveThinkingMerged,
            activityKind,
            activityId,
          });
          batchQuestions = [...batchQuestions, ...subRes.questions];
          chunkSlot = subRes.usedSlotIndex;
          chunkRequestId = subRes.requestId;
          lastUsedSlot = subRes.usedSlotIndex;
          lastRequestId = subRes.requestId;
        } catch (err) {
          if (isAbortError(err, params.signal)) throw err;
          // Proceed to next sub-batch or local fallback
        }
      }
    }

    // Deduplicate against seenQuestionsPool & register immediately
    const { kept: uniqueBatch, droppedCount } = filterSemanticDuplicates(
      batchQuestions,
      seenQuestionsPool,
      0.62
    );
    seenQuestionsPool.push(...uniqueBatch);
    if (droppedCount > 0) {
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'dedupe',
        batchLabel,
        title: `Deduplikasi semantik menyaring ${droppedCount} soal duplikat di ${batchLabel}`,
        detail: `Memastikan seluruh soal memiliki variasi konsep & stem yang berbeda.`,
      });
    }

    let chunkFinal: QuestionItem[] = uniqueBatch.slice(0, batchTarget);

    // Tier 4: Deterministic local fallback if chunk still short
    if (chunkFinal.length < batchTarget) {
      const missing = batchTarget - chunkFinal.length;
      const localFill = buildLocalQuestionsFallback({
        studySet,
        count: missing,
        likertLevel,
        activeIndicators,
        targetChecklistItems: batchChecklist.length > 0 ? batchChecklist : targetItems,
        targetConceptIds: params.targetConceptIds,
        mappingSourceHint: params.mappingSourceHint,
      }).map((fq) => stampLocalFallbackAudit(fq));
      chunkFinal = [...chunkFinal, ...localFill];
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'local_fallback',
        batchLabel,
        title: `${missing} soal (${batchLabel}) disusun oleh Cadangan Lokal`,
        detail: 'Menggunakan 4 arketipe soal berbasis konsep, isian analitis, mekanisme, & kontras dari materi.',
      });
    }

    // Stage 2.5: Deterministic Layout Linter
    const knownFilenames = getKnownMaterialFilenames(studySet.materials);
    const allLintFixes: string[] = [];
    const lintWarningsByQId = new Map<string, string[]>();
    chunkFinal = chunkFinal.map((q) => {
      const linted = sanitizeAndLintQuestion(q, { knownFilenames });
      if (linted.autoFixes.length > 0) allLintFixes.push(...linted.autoFixes);
      if (linted.layoutWarnings.length > 0) lintWarningsByQId.set(linted.question.id, linted.layoutWarnings);
      return linted.question;
    });

    if (allLintFixes.length > 0 || lintWarningsByQId.size > 0) {
      const uniqueFixes = Array.from(new Set(allLintFixes));
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'layout_linter',
        agentRole: 'layout_linter',
        critiqueVerdict: 'fixed',
        batchLabel,
        title: `Pembersih Tata Letak [${batchLabel}]: ${uniqueFixes.length} perbaikan · ${lintWarningsByQId.size} catatan`,
        detail: uniqueFixes.join('; ') || undefined,
      });
    }

    // Stage 3 & 4: Fail-Closed 3-Critic + Arbitrator + Post-Reconcile Blind Check on this chunk!
    throwIfAborted(params.signal);
    const configuredHealthySlots = coordinator.getSlots().filter(
      (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
    );
    chunkFinal = chunkFinal.map((q) => (q.isLocalFallback ? stampLocalFallbackAudit(q) : q));
    const aiCandidates = chunkFinal.filter((q) => !q.isLocalFallback);

    if (aiCandidates.length > 0 && configuredHealthySlots.length === 0) {
      chunkFinal = chunkFinal.map((q) =>
        q.isLocalFallback
          ? q
          : stampLocalFallbackAudit(
              q,
              'Tidak ada API slot sehat yang tersedia untuk menjalankan audit Dewan 6 Agen.'
            )
      );
    } else if (aiCandidates.length > 0) {
      const auditRes = await auditQuestionsWithSixAgentCouncil({
        studySet,
        candidates: aiCandidates,
        context: chunkContext,
        likertLevel,
        liveSlots: coordinator.getSlots(),
        roleMap,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        lintWarningsByQId,
        labelPrefix: batchLabel,
        signal: params.signal,
        coordinator,
        syncSlots,
        onRotationNotice: params.onRotationNotice,
        onTraceEvent: emitTrace,
        activityKind,
        activityId,
      });

      if (auditRes.rejectedReasons.length > 0) {
        sessionLessons.push(...auditRes.rejectedReasons.slice(0, 3));
      }

      const auditedById = new Map(auditRes.auditedQuestions.map((aq) => [aq.id, aq]));
      const rejectedIds = new Set(auditRes.rejectedQuestions.map((rq) => rq.id));

      chunkFinal = chunkFinal
        .map((q) => {
          if (q.isLocalFallback) return q;
          if (rejectedIds.has(q.id)) return null;
          return auditedById.get(q.id) ?? stampLocalFallbackAudit(q, 'Soal tidak masuk hasil audit akhir.');
        })
        .filter((item): item is QuestionItem => item !== null);

      // Rebuild rejected questions inside chunk using session feedback + audit the rebuilt ones!
      if (rejectedIds.size > 0) {
        throwIfAborted(params.signal);
        try {
          const rebuildRes = await generateSingleQuestionSubBatch({
            studySet,
            context: `${chunkContext}\n\nPERBAIKAN WAJIB DARI PENGAWAS (hindari kesalahan sebelumnya):\n- ${auditRes.rejectedReasons.join(
              '\n- '
            )}`,
            count: rejectedIds.size,
            likertLevel,
            activeIndicators,
            targetChecklistItems: batchChecklist.slice(0, Math.max(1, rejectedIds.size)),
            targetConceptIds: params.targetConceptIds,
            mappingSourceHint: params.mappingSourceHint,
            avoidStems: [...seenQuestionsPool.slice(-14), ...chunkFinal].map((q) => q.question),
            adaptiveDirectivesBlock: formatLearnerProfilePromptBlock(learnerProfile, sessionLessons),
            leanMode: false,
            batchLabel: `Rebuild ${batchLabel}`,
            slots: coordinator.getSlots(),
            activeSlotIndex: roleMap.builder.assignedSlotIndex,
            model: params.model,
            slotModelOverrides: params.slotModelOverrides,
            availableModels: params.availableModels,
            signal: params.signal,
            onSlotMutate: params.onSlotMutate,
            _slotCoordinator: coordinator,
            onSlotsChange: syncSlots,
            onActiveSlotChange: syncActiveSlot,
            onRotationNotice: params.onRotationNotice,
            onTraceEvent: emitTrace,
            onStreamUpdate: emitLiveThinkingMerged,
            activityKind,
            activityId,
          });

          const lintedRebuilt = rebuildRes.questions
            .map((rq) => sanitizeAndLintQuestion(rq, { knownFilenames }))
            .filter((r) => r.criticalDefects.length === 0)
            .map((r) => r.question);
          if (lintedRebuilt.length > 0) {
            const rebuiltAudit = await auditQuestionsWithSixAgentCouncil({
              studySet,
              candidates: lintedRebuilt,
              context: chunkContext,
              likertLevel,
              liveSlots: coordinator.getSlots(),
              roleMap,
              model: params.model,
              slotModelOverrides: params.slotModelOverrides,
              availableModels: params.availableModels,
              labelPrefix: `Audit Rebuild ${batchLabel}`,
              signal: params.signal,
              coordinator,
              syncSlots,
              onRotationNotice: params.onRotationNotice,
              onTraceEvent: emitTrace,
              activityKind,
              activityId,
            });
            const verifiedRebuilt = rebuiltAudit.auditedQuestions.map((aq) => {
              const notePrefix = `Hasil rebuild Builder (Slot ${rebuildRes.usedSlotIndex}) pengganti soal ditolak. `;
              const nextSummary = normalizeAuditSummary({
                ...(aq.auditSummary || {}),
                arbitratorNote: `${notePrefix}${aq.auditSummary?.arbitratorNote || ''}`.trim(),
              });
              return { ...aq, auditSummary: nextSummary };
            });
            seenQuestionsPool.push(...verifiedRebuilt);
            chunkFinal = [...chunkFinal, ...verifiedRebuilt].slice(0, batchTarget);
          }
        } catch (err) {
          if (isAbortError(err, params.signal)) throw err;
          // Handled below by fallback fill
        }

        const shortfallAfterRebuild = batchTarget - chunkFinal.length;
        if (shortfallAfterRebuild > 0) {
          const fallbackFill = buildLocalQuestionsFallback({
            studySet,
            count: shortfallAfterRebuild,
            likertLevel,
            activeIndicators,
            targetChecklistItems: batchChecklist.length > 0 ? batchChecklist : targetItems,
            targetConceptIds: params.targetConceptIds,
            mappingSourceHint: params.mappingSourceHint,
          }).map((fq) =>
            stampLocalFallbackAudit(
              fq,
              'Cadangan Lokal pengganti soal yang ditolak/gagal rebuild — berstatus belum terverifikasi.'
            )
          );
          chunkFinal = [...chunkFinal, ...fallbackFill];
        }
      }
    }

    // Parallel English Verification Gates (if subjectFocus === 'english')
    chunkFinal = await runEnglishPostAuditChecks({
      questions: chunkFinal,
      studySet,
      liveSlots: coordinator.getSlots(),
      lastUsedSlot: chunkSlot,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      availableModels: params.availableModels,
      signal: params.signal,
      coordinator,
      syncSlots,
      onRotationNotice: params.onRotationNotice,
      onTraceEvent: emitTrace,
      activityKind,
      activityId,
    });

    throwIfAborted(params.signal);
    batchResults[bIdx] = chunkFinal;

    // ZERO-WAIT STREAMING DELIVERY: Emit this audited chunk to UI immediately!
    if (chunkFinal.length > 0) {
      params.onBatchReady?.(chunkFinal, {
        batchIndex: bIdx,
        totalBatches: chunkSizes.length,
        usedSlotIndex: chunkSlot,
        requestId: chunkRequestId,
      });
    }
  };

  if (chunkSizes.length > 1 && healthyRanked.length >= 2) {
    const concurrency = Math.min(4, healthyRanked.length, chunkSizes.length);
    const roundRobinPreview = chunkSizes
      .map((_, bIdx) => `B${bIdx + 1}→Slot ${healthyRanked[bIdx % healthyRanked.length].slotIndex}`)
      .join(' · ');

    emitTrace({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'parallel',
      agentRole: 'builder',
      title: `Streaming Paralel: ${concurrency} worker (${chunkSizes.length} batch, batch pertama ${chunkSizes[0]} soal)`,
      detail: `Distribusi round-robin: ${roundRobinPreview}`,
    });

    let cursor = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < chunkSizes.length) {
        if (params.signal?.aborted) break;
        const bIdx = cursor++;
        const assignedSlot =
          bIdx === 0
            ? roleMap.builder.assignedSlotIndex
            : healthyRanked[bIdx % healthyRanked.length].slotIndex;
        await processAndAuditChunk(bIdx, assignedSlot);
      }
    });
    await Promise.all(workers);
    throwIfAborted(params.signal);
  } else {
    for (let bIdx = 0; bIdx < chunkSizes.length; bIdx++) {
      throwIfAborted(params.signal);
      const assignedSlot =
        bIdx === 0
          ? roleMap.builder.assignedSlotIndex
          : healthyRanked.length > 0
          ? healthyRanked[bIdx % healthyRanked.length].slotIndex
          : liveActiveSlot;
      await processAndAuditChunk(bIdx, assignedSlot);
    }
  }

    return {
      questions: batchResults.flat().slice(0, count),
      usedSlotIndex: lastUsedSlot,
      requestId: lastRequestId,
    };
  } finally {
    endAiActivity(activityId);
  }
}

/**
 * Silently audits previously-unverified AI questions (e.g. from transient timeouts or older sessions)
 * so they can earn verified 'pass' certification without making the user wait.
 */
export async function reauditUnverifiedQuestions(params: {
  studySet: StudySet;
  candidates: QuestionItem[];
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
}): Promise<{ updatedById: Map<string, QuestionItem> }> {
  throwIfAborted(params.signal);
  const aiOnly = params.candidates.filter((q) => !q.isLocalFallback).slice(0, 4);
  const updatedById = new Map<string, QuestionItem>();
  if (aiOnly.length === 0) return { updatedById };

  const coordinator = createSlotCoordinator({
    initialSlots: refreshCooledDownSlots(params.slots),
    onSlotsChange: params.onSlotsChange,
    onSlotMutate: params.onSlotMutate,
  });
  const liveSlots = coordinator.getSlots();
  const healthy = rankHealthySlots(
    liveSlots,
    params.activeSlotIndex,
    params.model,
    params.slotModelOverrides
  );
  if (healthy.length === 0) return { updatedById };

  const syncSlots = (_next: ApiKeySlot[]) => {
    if (!params.onSlotMutate) {
      params.onSlotsChange(coordinator.getSlots());
    }
  };

  const roleMap = resolveSixRoleAssignments(
    liveSlots,
    params.activeSlotIndex,
    params.model,
    params.slotModelOverrides
  );
  const context = buildMaterialContext(params.studySet);
  const activityId = beginAiActivity({
    kind: 'questions',
    phaseLabelId: `Auto re-audit ${aiOnly.length} soal latar`,
    phaseLabelEn: `Background re-auditing ${aiOnly.length} questions`,
    modelId: params.model,
    slotIndex: params.activeSlotIndex,
  });
  const emitTrace = (evt: GenerationTraceEvent) => {
    const enriched: GenerationTraceEvent = {
      ...evt,
      activityKind: evt.activityKind ?? 'questions',
      activityLabel: evt.activityLabel ?? getAiActivityDisplayLabel('questions', 'id'),
    };
    emitAiTraceEvent(enriched);
    params.onTraceEvent?.(enriched);
  };

  try {
    const auditRes = await auditQuestionsWithSixAgentCouncil({
      studySet: params.studySet,
      candidates: aiOnly,
      context,
      likertLevel: params.studySet.likertLevel,
      liveSlots,
      roleMap,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      availableModels: params.availableModels,
      labelPrefix: 'Auto Re-Audit Latar',
      signal: params.signal,
      coordinator,
      syncSlots,
      onTraceEvent: emitTrace,
      activityKind: 'questions',
      activityId,
    });

    for (const aq of auditRes.auditedQuestions) {
      updatedById.set(aq.id, aq);
    }
    for (const rq of auditRes.rejectedQuestions) {
      updatedById.set(rq.id, rq);
    }

    return { updatedById };
  } finally {
    endAiActivity(activityId);
  }
}

export async function gradeActivePassiveRewriteWithAi(params: {
  userAnswer: string;
  config: ActivePassiveRewriteConfig;
  explanationLanguage?: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<RewriteEvaluationResult> {
  throwIfAborted(params.signal);
  const deterministic = evaluateActivePassiveRewrite(params.userAnswer, params.config);
  if (deterministic.isCorrect) return deterministic;

  const hasKey = params.slots.some((s) => s.apiKey.trim().length > 0);
  if (!hasKey || !params.userAnswer.trim()) return deterministic;

  try {
    const res = await callCoarenaWithFailover({
      slots: params.slots,
      activeSlotIndex: params.activeSlotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      allowModelFallback: false,
      taskTier: 'low',
      temperature: 0.1,
      maxTokens: 700,
      useJsonMode: true,
      reasoningMode: 'disabled',
      activityKind: 'utility',
      activityPhase: 'Evaluasi tata bahasa aktif/pasif',
      signal: params.signal,
      onSlotMutate: params.onSlotMutate,
      messages: [
        {
          role: 'system',
          content: `You are an English Grammar Rubric Grader for Active <-> Passive Voice transformations.
${params.explanationLanguage === 'en' ? 'Write feedback in English.' : 'Write feedback in clear Indonesian (Bahasa Indonesia).'}
Grade the student sentence on 4 rules:
1. passedTense: preserved exact tense (${params.config.targetTense})?
2. passedVoiceV3: correct passive/active auxiliary + V3 form?
3. passedObjectSubjectSwap: object moved to subject cleanly with right pronoun case (they->them, we->us, he->him, she->her, I->me)?
4. passedByAgent: optional "by + agent" handled grammatically?
Return ONLY valid JSON:
{
  "isCorrect": true,
  "scorePercent": 100,
  "passedTense": true,
  "passedVoiceV3": true,
  "passedObjectSubjectSwap": true,
  "passedByAgent": true,
  "feedback": "Concise constructive feedback",
  "errorTag": null
}`,
        },
        {
          role: 'user',
          content: JSON.stringify({
            direction: params.config.direction,
            sourceSentence: params.config.sourceSentence,
            expectedAnswer: params.config.expectedAnswer,
            studentAnswer: params.userAnswer,
          }),
        },
      ],
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: params.onActiveSlotChange,
      onRotationNotice: params.onRotationNotice,
    });

    const parsed = parseJsonResilient<Partial<RewriteEvaluationResult>>(res.content);
    if (typeof parsed.isCorrect === 'boolean') {
      return {
        scorePercent: typeof parsed.scorePercent === 'number' ? parsed.scorePercent : deterministic.scorePercent,
        isCorrect: parsed.isCorrect,
        passedTense: typeof parsed.passedTense === 'boolean' ? parsed.passedTense : deterministic.passedTense,
        passedVoiceV3: typeof parsed.passedVoiceV3 === 'boolean' ? parsed.passedVoiceV3 : deterministic.passedVoiceV3,
        passedObjectSubjectSwap:
          typeof parsed.passedObjectSubjectSwap === 'boolean'
            ? parsed.passedObjectSubjectSwap
            : deterministic.passedObjectSubjectSwap,
        passedByAgent: typeof parsed.passedByAgent === 'boolean' ? parsed.passedByAgent : deterministic.passedByAgent,
        feedback: parsed.feedback?.trim() || deterministic.feedback,
        errorTag: parsed.isCorrect ? undefined : parsed.errorTag || deterministic.errorTag,
        gradedBy: 'ai_rubric',
      };
    }
  } catch (err) {
    if (isAbortError(err, params.signal)) throw err;
    // Fall back safely to deterministic result
  }

  return deterministic;
}

export async function generateParaphrasedRemedialQuestion(params: {
  studySet: StudySet;
  originalQuestion: QuestionItem;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<QuestionItem> {
  throwIfAborted(params.signal);
  const { studySet, originalQuestion } = params;

  const systemPrompt = `You are an adaptive remediation tutor creating a reinforcement follow-up question.
${buildLanguageInstruction(studySet.language)}

The student just answered the original question INCORRECTLY. Generate 1 NEW question testing the EXACT SAME core concept/learning objective:
1. PARAPHRASE COMPLETELY: Rewrite scenario and option wording from a fresh angle.
2. CHANGE NUMBERS & QUANTITIES: If the original question contains numbers, change them to fresh values and recalculate accurately.
3. Preserve Likert ${originalQuestion.difficultyLikert}/6.
4. ${SUBSTANCE_ONLY_PROMPT_RULE}
5. ${MATH_AND_STABILO_JSON_RULES}
6. Return ONLY valid JSON:
{
  "reasoningScratchpad": "Brief recalculation proving the exact right option",
  "question": "Paraphrased question text...",
  "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
  "correctIndex": 0,
  "solutionSteps": [
    "Langkah 1: Identifikasi konsep/persamaan...",
    "Langkah 2: Hitung atau evaluasi opsi...",
    "Langkah 3: Tentukan opsi yang tepat."
  ],
  "explanationBullets": ["Point 1", "Point 2"],
  "glossaryTerms": [{ "term": "exact term in text", "definition": "concise definition" }]
}`;

  const kgConceptHint =
    studySet.knowledgeGraph?.nodes && originalQuestion.targetConceptIds?.length
      ? (() => {
          const matched = studySet.knowledgeGraph!.nodes.filter((n) =>
            originalQuestion.targetConceptIds!.includes(n.id)
          );
          if (matched.length === 0) return '';
          const prereqs = matched.flatMap((m) =>
            findPrerequisiteAncestors(studySet.knowledgeGraph!, m.id, 1)
          );
          return `\nKnowledge Graph Concept: ${matched.map((m) => m.label).join(', ')}${
            prereqs.length > 0
              ? `\nPrerequisite Concept(s) to reinforce: ${prereqs.map((p) => p.label).join(', ')}`
              : ''
          }`;
        })()
      : '';

  const userPrompt = `Original missed question:
Question: ${originalQuestion.question}
Options: ${originalQuestion.options.map((o, i) => `${i}) ${o}`).join(' | ')}
Correct Option (${originalQuestion.correctIndex}): ${originalQuestion.options[originalQuestion.correctIndex]}
Explanation: ${originalQuestion.explanationBullets.join(' ')}${kgConceptHint}`;

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'high',
    temperature: 0.55,
    maxTokens: 2800,
    useJsonMode: true,
    reasoningMode: 'low',
    stream: true,
    activityKind: 'remedial',
    activityPhase: 'Menyusun soal remedial adaptif',
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = parseJsonResilient<{
    reasoningScratchpad?: string;
    question?: string;
    options?: unknown[];
    correctIndex?: number;
    solutionSteps?: unknown[];
    explanationBullets?: unknown[];
    glossaryTerms?: Array<{ term?: string; definition?: string }>;
  }>(result.content);

  const opts = Array.isArray(parsed.options)
    ? parsed.options.slice(0, 4).map((o) => String(o ?? '').trim()).filter(Boolean)
    : [];
  while (opts.length < 4) opts.push(`Pilihan ${opts.length + 1}`);
  const rawIdx = typeof parsed.correctIndex === 'number' ? Math.round(parsed.correctIndex) : 0;
  const correctIdx = rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;

  const rawSteps = Array.isArray(parsed.solutionSteps)
    ? parsed.solutionSteps.map((s) => String(s ?? '').trim()).filter(Boolean)
    : [];
  const finalSteps =
    rawSteps.length > 0
      ? rawSteps
      : parsed.reasoningScratchpad
      ? [parsed.reasoningScratchpad.trim()]
      : originalQuestion.solutionSteps;

  return {
    id: `q-rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    questionType: 'single_choice',
    question: String(parsed.question || originalQuestion.question).trim(),
    options: [opts[0], opts[1], opts[2], opts[3]],
    correctIndex: correctIdx,
    solutionSteps: finalSteps,
    reasoningScratchpad: parsed.reasoningScratchpad?.trim() || undefined,
    modelThinking: result.thinking?.trim() || undefined,
    explanationBullets: Array.isArray(parsed.explanationBullets)
      ? parsed.explanationBullets.map(String).filter(Boolean)
      : originalQuestion.explanationBullets,
    glossaryTerms: Array.isArray(parsed.glossaryTerms)
      ? parsed.glossaryTerms
          .filter((g) => g && g.term && g.definition)
          .map((g) => ({ term: String(g.term), definition: String(g.definition) }))
      : originalQuestion.glossaryTerms,
    difficultyLikert: originalQuestion.difficultyLikert,
    activeIndicators: originalQuestion.activeIndicators,
    coarenaRequestId: result.requestId,
    generatedBySlot: result.usedSlotIndex,
    modelId: result.modelId,
    userAnswerIndex: null,
    userRating: null,
    isRemedial: true,
    remedialOfId: originalQuestion.id,
    coveredChecklistIds: originalQuestion.coveredChecklistIds,
    coveredChecklistLabels: originalQuestion.coveredChecklistLabels,
    targetConceptIds: originalQuestion.targetConceptIds,
    prerequisiteConceptIds: originalQuestion.prerequisiteConceptIds,
    evidenceIds: originalQuestion.evidenceIds,
    relatedSectionIndices: originalQuestion.relatedSectionIndices,
    sourceMaterialId: originalQuestion.sourceMaterialId,
    sourcePageNumber: originalQuestion.sourcePageNumber,
    sourceExcerpt: originalQuestion.sourceExcerpt,
  };
}

function segmentAllMaterialsForArchitect(
  studySet: StudySet,
  maxCharsPerSegment = 9200
): string[] {
  return buildCanonicalSourceSegments(studySet, {
    maxCharsPerSegment,
    overlapChars: 350,
    includeGlobalOutline: true,
  }).map((s) => s.promptText);
}

interface RawStudyGuideSection {
  title?: string;
  summary?: string;
  deepExplanation?: string;
  mechanismOrDerivation?: unknown[];
  keyPoints?: unknown[];
  workedExamples?: Array<{
    title?: string;
    problemOrCase?: string;
    stepByStepSolution?: unknown[];
    takeaway?: string;
  }>;
  commonPitfalls?: Array<{
    misconception?: string;
    correction?: string;
  }>;
  synthesisNote?: string;
  glossary?: Array<{ term?: string; definition?: string }>;
  visualGraph?: ScientificGraphSpec | null;
  calculus3D?: Calculus3DSpec | null;
  matrixVisual?: MatrixVisualSpec | null;
  conceptIds?: unknown[];
  evidenceIds?: unknown[];
  sourceMaterialIds?: unknown[];
  sourcePageNumber?: number;
  sourceExcerpt?: string;
  checklistTopics?: Array<{
    topic?: string;
    keyConcepts?: unknown[];
    sourceKeywords?: unknown[];
    sourceSnippet?: string;
    sourcePageNumber?: number;
  }>;
}

interface RawStudyGuidePayload {
  overview?: string;
  segmentSummary?: string;
  conceptConnections?: unknown[];
  sections?: RawStudyGuideSection[];
}

function parseStudyGuidePayloadWithSalvage(rawContent: string): RawStudyGuidePayload {
  try {
    const parsed = parseJsonResilient<RawStudyGuidePayload>(rawContent);
    if (parsed && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
      return parsed;
    }
  } catch {
    // Fall back to section-by-section salvage
  }

  const salvagedSections = salvageArrayItems<RawStudyGuideSection>(rawContent, 'sections');
  return {
    sections: salvagedSections,
  };
}

function appendParsedSectionsToGuide(
  rawSections: RawStudyGuideSection[],
  allSections: StudyGuideSection[],
  checklist: StudyGuideChecklistItem[]
): void {
  for (const s of rawSections) {
    const title = String(s?.title || '').trim();
    const summary = String(s?.summary || '').trim();
    const deepExplanation =
      typeof s?.deepExplanation === 'string' && s.deepExplanation.trim()
        ? s.deepExplanation.trim()
        : undefined;
    const mechanismOrDerivation = Array.isArray(s?.mechanismOrDerivation)
      ? s.mechanismOrDerivation.map((st) => String(st ?? '').trim()).filter(Boolean)
      : undefined;
    const keyPoints = Array.isArray(s?.keyPoints)
      ? s.keyPoints.map((kp) => String(kp ?? '').trim()).filter(Boolean)
      : [];

    if (!title && !summary && !deepExplanation && keyPoints.length === 0) continue;

    const secIdx = allSections.length;
    const resolvedTitle = title || `Bagian ${secIdx + 1}`;
    const glossary = Array.isArray(s.glossary)
      ? s.glossary
          .filter((g) => g && g.term && g.definition)
          .map((g) => ({ term: String(g.term).trim(), definition: String(g.definition).trim() }))
      : [];

    const workedExamples = Array.isArray(s.workedExamples)
      ? s.workedExamples
          .filter((ex) => ex && (ex.problemOrCase || ex.title))
          .map((ex) => ({
            title: String(ex.title || 'Contoh Kasus').trim(),
            problemOrCase: String(ex.problemOrCase || '').trim(),
            stepByStepSolution: Array.isArray(ex.stepByStepSolution)
              ? ex.stepByStepSolution.map((st) => String(st ?? '').trim()).filter(Boolean)
              : [],
            takeaway: ex.takeaway ? String(ex.takeaway).trim() : undefined,
          }))
          .filter((ex) => ex.problemOrCase.length > 0 || ex.stepByStepSolution.length > 0)
      : undefined;

    const commonPitfalls = Array.isArray(s.commonPitfalls)
      ? s.commonPitfalls
          .filter((p) => p && p.misconception && p.correction)
          .map((p) => ({
            misconception: String(p.misconception).trim(),
            correction: String(p.correction).trim(),
          }))
      : undefined;

    const cleanSection = sanitizeStudyGuideSection({
      sectionId: `sec-${secIdx + 1}`,
      title: resolvedTitle,
      summary: summary || keyPoints.slice(0, 2).join(' '),
      deepExplanation,
      mechanismOrDerivation:
        mechanismOrDerivation && mechanismOrDerivation.length > 0
          ? mechanismOrDerivation
          : undefined,
      keyPoints: keyPoints.length > 0 ? keyPoints : summary ? [summary.slice(0, 180)] : [],
      workedExamples:
        workedExamples && workedExamples.length > 0 ? workedExamples : undefined,
      commonPitfalls:
        commonPitfalls && commonPitfalls.length > 0 ? commonPitfalls : undefined,
      synthesisNote:
        typeof s.synthesisNote === 'string' && s.synthesisNote.trim()
          ? s.synthesisNote.trim()
          : undefined,
      glossary,
      conceptIds: Array.isArray(s.conceptIds)
        ? s.conceptIds.map((c) => String(c ?? '').trim()).filter(Boolean)
        : undefined,
      evidenceIds: Array.isArray(s.evidenceIds)
        ? s.evidenceIds.map((e) => String(e ?? '').trim()).filter(Boolean)
        : undefined,
      sourceMaterialIds: Array.isArray(s.sourceMaterialIds)
        ? s.sourceMaterialIds.map((m) => String(m ?? '').trim()).filter(Boolean)
        : undefined,
      visualGraph:
        s.visualGraph && typeof s.visualGraph === 'object' && s.visualGraph.title
          ? s.visualGraph
          : undefined,
      calculus3D:
        s.calculus3D &&
        typeof s.calculus3D === 'object' &&
        s.calculus3D.title &&
        s.calculus3D.kind
          ? s.calculus3D
          : undefined,
      matrixVisual:
        s.matrixVisual &&
        typeof s.matrixVisual === 'object' &&
        (s.matrixVisual.kind === 'matrix_transform' || s.matrixVisual.kind === 'matrix_operation')
          ? s.matrixVisual
          : undefined,
      sourcePageNumber:
        typeof s.sourcePageNumber === 'number' && s.sourcePageNumber >= 1
          ? Math.round(s.sourcePageNumber)
          : undefined,
      sourceExcerpt:
        typeof s.sourceExcerpt === 'string' && s.sourceExcerpt.trim()
          ? s.sourceExcerpt.trim().slice(0, 280)
          : undefined,
    });

    allSections.push(cleanSection);

    const topics =
      Array.isArray(s.checklistTopics) && s.checklistTopics.length > 0
        ? s.checklistTopics
        : cleanSection.keyPoints.slice(0, 3).map((kp) => ({
            topic: kp.slice(0, 110),
            keyConcepts: [cleanSection.title],
            sourceKeywords: kp
              .split(/\s+/)
              .filter((w) => w.length > 4)
              .slice(0, 4),
            sourceSnippet: kp,
          }));

    for (const t of topics) {
      const topicStr = String(t?.topic || '').trim();
      if (!topicStr) continue;
      checklist.push({
        id: `chk-${checklist.length + 1}`,
        sectionIndex: secIdx,
        sectionTitle: cleanSection.title,
        topic: topicStr,
        keyConcepts: Array.isArray(t.keyConcepts)
          ? t.keyConcepts.map((c) => String(c ?? '').trim()).filter(Boolean)
          : [cleanSection.title],
        sourceKeywords: Array.isArray(t.sourceKeywords)
          ? t.sourceKeywords.map((k) => String(k ?? '').trim()).filter(Boolean)
          : [],
        sourceSnippet: t.sourceSnippet ? String(t.sourceSnippet) : undefined,
      });
    }
  }
}

async function generateStudyGuideChunkResilient(params: {
  segmentText: string;
  segmentIndex: number;
  totalSegments: number;
  language: StudyLanguage;
  subjectFocus?: SubjectFocus;
  knowledgeGraph?: KnowledgeGraphData | null;
  leanMode: boolean;
  slots: ApiKeySlot[];
  preferredSlot: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  _slotCoordinator?: SlotPoolCoordinator;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onStreamUpdate?: FailoverCallOptions['onStreamUpdate'];
  activityKind?: AiActivityKind;
  activityId?: string;
}): Promise<{
  overview?: string;
  conceptConnections?: string[];
  sections: RawStudyGuideSection[];
  usedSlotIndex: number;
  modelId: string;
  requestId: string;
}> {
  throwIfAborted(params.signal);
  const schemaBlock = params.leanMode
    ? `{
  "overview": "3-sentence thorough executive framing",
  "sections": [
    {
      "title": "Section title",
      "summary": "2-sentence orientation lead",
      "deepExplanation": "Substantive 2-paragraph technical explanation preserving mechanisms, conditions & formulas (no shallow blurbs)",
      "keyPoints": ["High-signal takeaway 1", "Takeaway 2", "Takeaway 3"],
      "workedExamples": [{ "title": "Case", "problemOrCase": "Concrete prompt", "stepByStepSolution": ["Step 1", "Step 2"], "takeaway": "Insight" }],
      "commonPitfalls": [{ "misconception": "Wrong intuition", "correction": "Exact rule & why" }],
      "glossary": [{ "term": "Keyword", "definition": "Precise definition" }]
    }
  ]
}`
    : `{
  "overview": "4-5 sentence comprehensive executive synthesis framing the big picture, core mechanisms, and how ideas interconnect",
  "conceptConnections": ["Cross-topic connection or causal bridge 1", "Connection 2"],
  "sections": [
    {
      "title": "Clear textbook chapter/section title",
      "summary": "2-3 sentence conceptual orientation lead",
      "deepExplanation": "2-4 rich, textbook-grade paragraphs separated by \\n\\n. MUST explain WHY and HOW mechanisms work, preserve exact boundary conditions, exceptions, equations (each key equation on its own $$...$$ line), comparative Markdown tables when contrasting concepts, and ==stabilo highlights== on core rules.",
      "mechanismOrDerivation": ["Ordered causal/derivation step 1", "Step 2", "Step 3"],
      "keyPoints": ["Dense takeaway 1", "Takeaway 2", "Takeaway 3", "Takeaway 4"],
      "workedExamples": [
        {
          "title": "Concrete worked case title",
          "problemOrCase": "Specific scenario, problem, or quantitative case from this topic",
          "stepByStepSolution": ["Step 1 with explicit reasoning/calculation", "Step 2", "Final conclusion"],
          "takeaway": "Key pattern to remember"
        }
      ],
      "commonPitfalls": [
        {
          "misconception": "Common mistake or naive intuition learners make",
          "correction": "Exact reason it fails + boundary condition or correct rule"
        }
      ],
      "synthesisNote": "How this section links to earlier/later topics or high-yield exam pitfalls",
      "glossary": [{ "term": "Domain term", "definition": "Rigorous, self-contained definition" }],
      "conceptIds": ["kg_c_exact_node_id_from_graph_blueprint"],
      "evidenceIds": ["ev_exact_id_if_applicable"],
      "sourcePageNumber": 1,
      "sourceExcerpt": "Short verbatim anchor quote from the source if visible",
      "checklistTopics": [
        {
          "topic": "Specific concept or mechanism to verify in Smart Study",
          "keyConcepts": ["sub-concept 1", "sub-concept 2"],
          "sourceKeywords": ["keyword1", "keyword2"]
        }
      ]
    }
  ]
}`;

  const isMatrixOrMathGuide =
    params.subjectFocus === 'mathematics' ||
    /\b(matriks|matrix|matrices|determinan|invers\s+matriks|transformasi\s+geometri|cramer|kalkulus|calculus|limit|turunan|derivative|integral|riemann|benda\s+putar|slope\s+field|divergensi|divergence|curl|stokes|green|gauss|multivariabel|multivariable|gradien|gradient|lagrange)\b/i.test(
      params.segmentText.slice(0, 1800)
    );

  const systemPrompt = `${UNTRUSTED_SOURCE_DIRECTIVE}
You are Agent 1: Textbook Author & Syllabus Architect for TheaLearn.
${buildLanguageInstruction(params.language)}
CRITICAL ANTI-OVERSIMPLIFICATION MANDATE:
- NEVER compress complex mechanisms, proofs, legal/medical/scientific boundary conditions, or multi-step derivations into vague 2-sentence summaries.
- Write so a serious student reading ONLY this Study Guide genuinely understands the nuances, exceptions, formulas, worked examples, and failure modes of the topic.
- Preserve technical rigor strictly faithful to the provided source material.
${SUBSTANCE_ONLY_PROMPT_RULE}
Return ONLY a single valid JSON object (no markdown fences, no commentary, escape backslashes like \\\\frac in math):
${schemaBlock}
Rules:
- Create ${params.leanMode ? '2 to 3 solid' : '2 to 4 deep, textbook-grade'} sections covering the segment thoroughly.
- ${params.leanMode ? 'Keep explanations dense and accurate so JSON closes cleanly.' : 'Every section MUST populate deepExplanation, workedExamples (at least 1), commonPitfalls (at least 1), keyPoints (4+), glossary (3+), and 2-3 checklistTopics.'}
${MATH_AND_STABILO_JSON_RULES}${
    isMatrixOrMathGuide
      ? `
MATHEMATICS, MATRIX & CALCULUS (I–III) VISUAL GUIDE RULES:
- Format ALL matrices in KaTeX using \\\\begin{pmatrix} a & b \\\\\\\\ c & d \\\\end{pmatrix} or \\\\begin{vmatrix} for determinants, and calculus notation cleanly inside $...$ or $$...$$.
- Optionally include "matrixVisual" (for Matrix topics), "visualGraph" (for 2D curves, shaded integrals, Riemann sums, slope fields, 2D vector fields, contour/Lagrange plots, polar/parametric), or "calculus3D" (for 3D surfaces, tangent planes, solids of revolution, 3D vector fields divergence/curl, and space curves) on relevant sections:
  * 2D Transform visual: {"kind":"matrix_transform","title":"Rotasi 90° pada Bidang Kartesius","matrix":[[0,-1],[1,0]],"determinant":1}
  * 2D Calculus Plot: {"chartType":"contour_plot","title":"Level Curves & Gradien","xLabel":"x","yLabel":"y","xMin":-3,"xMax":3,"yMin":-3,"yMax":3,"contourPlot":{"zExpr":"x^2+2*y^2","levels":9,"showGradientAt":[1,1]}}
  * 3D Calculus WebGL: {"kind":"vector_field_3d","title":"Divergensi & Curl 3D","domain":{"xMin":-2,"xMax":2,"yMin":-2,"yMax":2,"zMin":-2,"zMax":2},"vectorField3D":{"pExpr":"-y","qExpr":"x","rExpr":"0.4*z","showFluxSurface":"sphere","showCurlProbe":true,"colorBy":"curl"}}`
      : ''
  }`;

  const kgBlueprint =
    params.knowledgeGraph?.nodes && params.knowledgeGraph.nodes.length > 0
      ? `\n\n${buildKnowledgeGraphPromptContext(params.knowledgeGraph, {
          maxNodes: params.leanMode ? 10 : 16,
          queryText: params.segmentText.slice(0, 1200),
        })}\nMANDATORY: Populate each section's "conceptIds" array with the exact [kg_...] canonical node IDs it explains (and "evidenceIds" with matching [ev_...] IDs when referenced). Align section titles, concept explanations, prerequisites, and checklistTopics directly with these canonical Knowledge Graph nodes.`
      : '';

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.preferredSlot,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    availableModels: params.availableModels,
    allowModelFallback: false,
    preferLightweightFallback: false,
    agentRole: 'architect',
    artifactType: 'study_guide',
    temperature: 0.3,
    maxTokens: params.leanMode ? 6500 : 10000,
    useJsonMode: true,
    reasoningMode: params.leanMode ? 'disabled' : 'low',
    stream: true,
    activityKind: params.activityKind ?? 'study_guide',
    activityId: params.activityId,
    activityPhase: `Menyusun Study Guide Segmen ${params.segmentIndex + 1}/${params.totalSegments}`,
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    _slotCoordinator: params._slotCoordinator,
    onStreamUpdate: params.onStreamUpdate,
    onTraceEvent: params.onTraceEvent,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Write deep, non-oversimplified Study Guide sections from Segment ${
          params.segmentIndex + 1
        }/${params.totalSegments}:${kgBlueprint}\n\n${fenceUntrustedSourceMaterial(
          params.segmentText,
          `study_guide_segment_${params.segmentIndex + 1}`
        )}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  let parsed = parseStudyGuidePayloadWithSalvage(result.content);

  // Tier 2: AI JSON Repair if 0 sections salvaged
  if (!parsed.sections || parsed.sections.length === 0) {
    throwIfAborted(params.signal);
    params.onRotationNotice?.(
      'JSON Study Guide tidak valid/terpotong — menjalankan auto-repair JSON...'
    );
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'parse_repair',
      slotIndex: result.usedSlotIndex,
      modelId: result.modelId,
      batchLabel: `Study Guide Segmen ${params.segmentIndex + 1}`,
      title: 'Study Guide terpotong — menjalankan Agen Perbaikan JSON (Tier 2)',
      detail: 'Memanfaatkan slot cadangan untuk memperbaiki struktur sections.',
    });
    const repaired = await repairJsonWithAi<RawStudyGuidePayload>({
      rawText: result.content,
      schemaHint:
        '{"overview":"string","conceptConnections":["string"],"sections":[{"title":"string","summary":"string","deepExplanation":"string","mechanismOrDerivation":["string"],"keyPoints":["string"],"workedExamples":[{"title":"string","problemOrCase":"string","stepByStepSolution":["string"],"takeaway":"string"}],"commonPitfalls":[{"misconception":"string","correction":"string"}],"glossary":[{"term":"string","definition":"string"}]}]}',
      slots: params.slots,
      preferredSlotIndex: result.usedSlotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      maxTokens: 5600,
      signal: params.signal,
      onSlotMutate: params.onSlotMutate,
      _slotCoordinator: params._slotCoordinator,
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: params.onActiveSlotChange,
      onRotationNotice: params.onRotationNotice,
    });
    if (repaired && Array.isArray(repaired.sections) && repaired.sections.length > 0) {
      parsed = repaired;
    }
  }

  const conceptConnections = Array.isArray(parsed.conceptConnections)
    ? parsed.conceptConnections.map((c) => String(c ?? '').trim()).filter(Boolean)
    : undefined;

  return {
    overview: parsed.overview || parsed.segmentSummary,
    conceptConnections:
      conceptConnections && conceptConnections.length > 0 ? conceptConnections : undefined,
    sections: parsed.sections || [],
    usedSlotIndex: result.usedSlotIndex,
    modelId: result.modelId,
    requestId: result.requestId,
  };
}

export async function generateStudyGuide(params: {
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  signal?: AbortSignal;
  forceRegenerate?: boolean;
  useLegacyCouncil?: boolean;
  verifySemanticsAfterRepair?: boolean;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress?: (message: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onLiveThinking?: (text: string) => void;
}): Promise<StudyGuideData> {
  throwIfAborted(params.signal);
  const sgActivityId = beginAiActivity({
    kind: 'study_guide',
    phaseLabelId: `Menyiapkan Study Guide (${params.studySet.title || 'Materi'})`,
    phaseLabelEn: `Preparing Study Guide (${params.studySet.title || 'Study'})`,
    modelId: params.model,
    slotIndex: params.activeSlotIndex,
  });
  const emitTrace = (evt: GenerationTraceEvent) => {
    const enriched: GenerationTraceEvent = {
      ...evt,
      activityKind: evt.activityKind ?? 'study_guide',
      activityLabel: evt.activityLabel ?? getAiActivityDisplayLabel('study_guide', 'id'),
    };
    emitAiTraceEvent(enriched);
    params.onTraceEvent?.(enriched);
  };

  try {
  const currentMaterialFp = computeMaterialFingerprint(params.studySet);
  const initialKgFp = params.studySet.knowledgeGraph
    ? computeKnowledgeGraphContentFingerprint(params.studySet.knowledgeGraph)
    : 'no_kg';
  const sgCacheDesc = {
    materialFingerprint: currentMaterialFp,
    artifactType: 'study_guide' as const,
    promptVersion: ARTIFACT_PROMPT_VERSIONS.study_guide,
    schemaVersion: KG_SCHEMA_VERSION,
    modelId: params.model,
    dependencyFingerprint: initialKgFp,
    configSignature: buildArtifactConfigSignature({
      language: params.studySet.language,
      explanationLanguage: params.studySet.explanationLanguage,
      subjectFocus: params.studySet.subjectFocus,
      mode: params.useLegacyCouncil ? 'legacy' : 'unified_v31',
      rubricVersion: ARTIFACT_PROMPT_VERSIONS.unified_evaluation,
      segmentationConfig: {
        batchTokenBudget: 7000,
        structuredSegmentTokenBudget: 18000,
        multiSegmentMaxChars: 18000,
      },
    }),
  };

  if (!params.forceRegenerate) {
    if (
      params.studySet.studyGuide &&
      canReusePersistedStudyGuide({
        studyGuide: params.studySet.studyGuide,
        liveMaterialFingerprint: currentMaterialFp,
        knowledgeGraph: params.studySet.knowledgeGraph,
      })
    ) {
      recordCacheEvent(true);
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'complete',
        artifactType: 'study_guide',
        title: 'Study Guide diambil dari cache persisten (0 panggilan AI)',
      });
      return params.studySet.studyGuide;
    }
    const cachedSg = sharedArtifactCache.get<StudyGuideData>(sgCacheDesc);
    if (cachedSg) {
      recordCacheEvent(true);
      const stats = sharedArtifactCache.getStats();
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'complete',
        artifactType: 'study_guide',
        title: 'Study Guide diambil dari cache sesi (0 panggilan AI)',
        detail: `Cache hits: ${stats.hits}/${stats.hits + stats.misses}`,
      });
      return cachedSg;
    }
    recordCacheEvent(false);
  }

  const sgBudget = computeAdaptiveSegmentBudget(params.studySet, {
    batchTokenBudget: 7000,
    structuredSegmentTokenBudget: 18000,
    multiSegmentMaxChars: 18000,
  });
  emitTrace({
    id: makeTraceId(),
    timestamp: Date.now(),
    phase: 'architect',
    artifactType: 'study_guide',
    title: `Strategi Study Guide: ${sgBudget.strategy}`,
    detail: sgBudget.reason,
  });
  const canonicalSegments: CanonicalSourceSegment[] = buildCanonicalSourceSegments(params.studySet, {
    maxCharsPerSegment: sgBudget.maxCharsPerSegment,
    overlapChars: sgBudget.overlapChars,
    includeGlobalOutline: true,
  });
  let segments = canonicalSegments.map((s) => s.promptText);
  if (segments.length === 0) {
    throw new Error('Tambahkan materi atau topik terlebih dahulu untuk membuat Study Guide.');
  }

  // Autonomous Wikipedia & Web search grounding when user creates a Study Set with topic only (no uploaded materials)
  if (params.studySet.materials.length === 0) {
    params.onProgress?.('Mencari referensi otoritatif Wikipedia & Web untuk memperdalam topik...');
    const searchRes = await fetchAutonomousTopicGrounding(params.studySet);
    throwIfAborted(params.signal);
    if (searchRes) {
      segments = segments.map((seg) => `${seg}\n\n${searchRes.contextBlock}`);
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'architect',
        agentRole: 'architect',
        title: `Search Grounding Study Guide: ${searchRes.sources.length} sumber (${
          searchRes.fromCache ? 'cache' : 'Wikipedia & Web'
        })`,
        detail: searchRes.sources.map((s) => s.title).join(' · '),
        latencyMs: searchRes.fromCache ? undefined : searchRes.latencyMs,
      });
    }
  }

  const coordinator = createSlotCoordinator({
    initialSlots: refreshCooledDownSlots(params.slots),
    onSlotsChange: params.onSlotsChange,
    onSlotMutate: params.onSlotMutate,
  });
  const liveSlots = coordinator.getSlots();
  const configuredCount = liveSlots.filter((s) => s.apiKey.trim().length > 0).length;
  if (configuredCount === 0) {
    throw new Error(
      'Belum ada API key Coarena yang diisi. Buka pengaturan API Keys (maks. 6 key) untuk menambahkan minimal 1 key.'
    );
  }

  const syncSlots = (_next: ApiKeySlot[]) => {
    if (!params.onSlotMutate) {
      params.onSlotsChange(coordinator.getSlots());
    }
  };
  const keepPrimarySlot = () => {
    // Separate Study-Guide Council preserves user's active Question-Generator slot
  };

  const roleMap = resolveSixRoleAssignments(
    liveSlots,
    params.activeSlotIndex,
    params.model,
    params.slotModelOverrides
  );
  const architectSlotIdx = roleMap.architect.assignedSlotIndex;
  const depthCriticSlotIdx = roleMap.substance_critic.assignedSlotIndex;
  const pedagogyCriticSlotIdx =
    roleMap.editorial_critic.assignedSlotIndex !== depthCriticSlotIdx ||
    roleMap.psychometric_critic.assignedSlotIndex === depthCriticSlotIdx
      ? roleMap.editorial_critic.assignedSlotIndex
      : roleMap.psychometric_critic.assignedSlotIndex;
  const reconcilerSlotIdx = roleMap.arbitrator.assignedSlotIndex;

  const healthyRanked = rankHealthySlots(
    liveSlots,
    architectSlotIdx,
    params.model,
    params.slotModelOverrides
  );
  const fingerprint = computeMaterialFingerprint(params.studySet);

  const segmentResults: Array<{
    overview?: string;
    conceptConnections?: string[];
    sections: RawStudyGuideSection[];
    usedSlotIndex: number;
    modelId: string;
    requestId: string;
  }> = segments.map(() => ({
    sections: [],
    usedSlotIndex: architectSlotIdx,
    modelId: params.model,
    requestId: '',
  }));
  const retriedSegmentIndices: number[] = [];

  const handleStreamUpdate: FailoverCallOptions['onStreamUpdate'] = (evt) => {
    if (!params.onLiveThinking) return;
    if (evt.thinkingText) {
      params.onLiveThinking(
        `[Penulis Study Guide · Slot ${evt.slotIndex} · ${evt.modelId}]\n${evt.thinkingText}`
      );
    } else if (evt.contentPreview) {
      params.onLiveThinking(
        `[Penulis Study Guide · Slot ${evt.slotIndex} — menyusun materi]\n${evt.contentPreview}`
      );
    }
  };

  const runSegmentWorker = async (i: number, preferredSlot: number) => {
    throwIfAborted(params.signal);
    const segMsg =
      segments.length > 1
        ? `Agen 1 Penulis (Slot ${preferredSlot}) menyusun Study Guide mendalam Segmen ${i + 1}/${segments.length}...`
        : `Agen 1 Penulis (Slot ${preferredSlot}) menyusun Study Guide mendalam & Checklist acuan materi...`;
    params.onProgress?.(segMsg);
    emitTrace({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'architect',
      agentRole: 'architect',
      slotIndex: preferredSlot,
      modelId: resolveModelForSlot(preferredSlot, params.model, params.slotModelOverrides),
      batchLabel: `Study Guide ${i + 1}/${segments.length}`,
      title: segMsg,
    });

    let chunkSuccess = false;
    try {
      const chunkRes = await generateStudyGuideChunkResilient({
        segmentText: segments[i],
        segmentIndex: i,
        totalSegments: segments.length,
        language: params.studySet.language,
        subjectFocus: params.studySet.subjectFocus,
        knowledgeGraph: params.studySet.knowledgeGraph,
        leanMode: false,
        slots: coordinator.getSlots(),
        preferredSlot,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        signal: params.signal,
        onSlotMutate: params.onSlotMutate,
        _slotCoordinator: coordinator,
        onSlotsChange: syncSlots,
        onActiveSlotChange: keepPrimarySlot,
        onRotationNotice: params.onRotationNotice,
        onTraceEvent: emitTrace,
        onStreamUpdate: handleStreamUpdate,
        activityKind: 'study_guide',
        activityId: sgActivityId,
      });

      if (chunkRes.sections.length > 0) {
        segmentResults[i] = chunkRes;
        chunkSuccess = true;
      }
    } catch (err) {
      if (isAbortError(err, params.signal)) throw err;
      chunkSuccess = false;
    }

    // Tier 3: Split segment into 2 smaller lean sub-batches if primary segment call failed
    if (!chunkSuccess) {
      throwIfAborted(params.signal);
      retriedSegmentIndices.push(i);
      params.onRotationNotice?.(
        `Segmen ${i + 1} dipecah menjadi 2 sub-batch agar Study Guide tetap berhasil...`
      );
      const segText = segments[i];
      const mid = Math.floor(segText.length / 2);
      const subChunks =
        segText.length > 1600
          ? [segText.slice(0, mid + 150), segText.slice(Math.max(0, mid - 150))]
          : [segText];

      const mergedSections: RawStudyGuideSection[] = [];
      const mergedOverviews: string[] = [];
      const mergedConnections: string[] = [];
      let subUsedSlot = preferredSlot;
      let subModelId = params.model;
      let subReqId = '';

      for (let subIdx = 0; subIdx < subChunks.length; subIdx++) {
        throwIfAborted(params.signal);
        try {
          const subRes = await generateStudyGuideChunkResilient({
            segmentText: subChunks[subIdx],
            segmentIndex: i,
            totalSegments: segments.length,
            language: params.studySet.language,
            subjectFocus: params.studySet.subjectFocus,
            knowledgeGraph: params.studySet.knowledgeGraph,
            leanMode: true,
            slots: coordinator.getSlots(),
            preferredSlot,
            model: params.model,
            slotModelOverrides: params.slotModelOverrides,
            availableModels: params.availableModels,
            signal: params.signal,
            onSlotMutate: params.onSlotMutate,
            _slotCoordinator: coordinator,
            onSlotsChange: syncSlots,
            onActiveSlotChange: keepPrimarySlot,
            onRotationNotice: params.onRotationNotice,
            onTraceEvent: emitTrace,
            onStreamUpdate: handleStreamUpdate,
            activityKind: 'study_guide',
            activityId: sgActivityId,
          });
          if (subRes.sections.length > 0) {
            if (subRes.overview) mergedOverviews.push(subRes.overview);
            if (subRes.conceptConnections) mergedConnections.push(...subRes.conceptConnections);
            mergedSections.push(...subRes.sections);
            subUsedSlot = subRes.usedSlotIndex;
            subModelId = subRes.modelId;
            subReqId = subRes.requestId;
          }
        } catch (err) {
          if (isAbortError(err, params.signal)) throw err;
          // Proceed to next sub-chunk
        }
      }

      if (mergedSections.length > 0) {
        segmentResults[i] = {
          overview: mergedOverviews.join(' '),
          conceptConnections:
            mergedConnections.length > 0 ? mergedConnections : undefined,
          sections: mergedSections,
          usedSlotIndex: subUsedSlot,
          modelId: subModelId,
          requestId: subReqId,
        };
      }
    }
  };

  // Run multi-segment Study Guide architecture in parallel (gentler on Groq's 8,000 TPM rolling buckets)
  const isAllGroq =
    healthyRanked.length > 0 && healthyRanked.every((s) => resolveSlotProvider(s) === 'groq');
  const maxGuideWorkers = isAllGroq ? 2 : healthyRanked.length >= 2 ? 3 : 2;
  const guideConcurrency = Math.min(segments.length, Math.max(1, maxGuideWorkers));
  let segCursor = 0;
  await Promise.all(
    Array.from({ length: guideConcurrency }, async () => {
      while (segCursor < segments.length) {
        if (params.signal?.aborted) break;
        const segIdx = segCursor++;
        const assignedSlot =
          segIdx === 0 || healthyRanked.length === 0
            ? architectSlotIdx
            : healthyRanked[segIdx % healthyRanked.length].slotIndex;
        await runSegmentWorker(segIdx, assignedSlot);
      }
    })
  );
  throwIfAborted(params.signal);

  const allSections: StudyGuideSection[] = [];
  const checklist: StudyGuideChecklistItem[] = [];
  const overviews: string[] = [];
  const allConnections: string[] = [];
  const succeededSegmentIndices: number[] = [];
  const failedSegmentIndices: number[] = [];
  let lastUsedSlot = architectSlotIdx;
  let lastModelId = params.model;
  let lastRequestId = '';

  segmentResults.forEach((res, idx) => {
    if (res.sections.length > 0) {
      succeededSegmentIndices.push(idx);
      if (res.overview) overviews.push(res.overview);
      if (res.conceptConnections) allConnections.push(...res.conceptConnections);
      appendParsedSectionsToGuide(res.sections, allSections, checklist);
      lastUsedSlot = res.usedSlotIndex;
      lastModelId = res.modelId;
      lastRequestId = res.requestId;
    } else {
      failedSegmentIndices.push(idx);
    }
  });

  const guideManifest: ProcessingManifest = buildProcessingManifest({
    pipelineType: 'study_guide',
    segments: canonicalSegments,
    succeededIndices: succeededSegmentIndices,
    failedIndices: failedSegmentIndices,
    retriedIndices: retriedSegmentIndices,
  });

  // Tier 4: Deterministic Local Fallback if all AI segments failed completely
  if (allSections.length === 0) {
    throwIfAborted(params.signal);
    params.onRotationNotice?.(
      'Semua jalur AI Study Guide gagal/limit — menyusun Study Guide Cadangan Lokal langsung dari materi Anda.'
    );
    emitTrace({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'local_fallback',
      title: 'Study Guide disusun oleh Cadangan Lokal',
      detail: 'Menyusun bagian dan checklist acuan materi secara deterministik.',
    });
    return buildLocalStudyGuideFallback(params.studySet);
  }

  const initialOverview = sanitizeStudyGuideText(
    overviews.join(' ') ||
      `Ringkasan kurikulum lengkap mencakup ${allSections.length} bagian dan ${checklist.length} topik acuan materi.`
  );
  const dedupedConnections = Array.from(
    new Set(allConnections.map(sanitizeStudyGuideText).filter(Boolean))
  );

  throwIfAborted(params.signal);
  const sgOpId = makeOperationId('sg_eval');
  let councilResult: {
    overview: string;
    conceptConnections?: string[];
    sections: StudyGuideSection[];
    auditSummary: StudyGuideData['auditSummary'];
  };

  if (params.useLegacyCouncil) {
    councilResult = await runStudyGuideAuditCouncil({
      overview: initialOverview,
      conceptConnections: dedupedConnections.length > 0 ? dedupedConnections : undefined,
      sections: allSections,
      sourceSegments: segments,
      knowledgeGraph: params.studySet.knowledgeGraph,
      language: params.studySet.language,
      authorSlot: lastUsedSlot,
      authorModel: lastModelId,
      depthCriticSlot: depthCriticSlotIdx,
      depthCriticModel: resolveModelForSlot(depthCriticSlotIdx, params.model, params.slotModelOverrides),
      pedagogyCriticSlot: pedagogyCriticSlotIdx,
      pedagogyCriticModel: resolveModelForSlot(
        pedagogyCriticSlotIdx,
        params.model,
        params.slotModelOverrides
      ),
      reconcilerSlot: reconcilerSlotIdx,
      reconcilerModel: resolveModelForSlot(
        reconcilerSlotIdx,
        params.model,
        params.slotModelOverrides
      ),
      onProgress: params.onProgress,
      onTraceEvent: emitTrace,
      callAgent: async ({ role, preferredSlot, systemPrompt, userPrompt, maxTokens, temperature }) => {
        throwIfAborted(params.signal);
        const roleLabel =
          role === 'depth_critic'
            ? 'Kritikus Kedalaman'
            : role === 'pedagogy_critic'
            ? 'Kritikus Pedagogi'
            : 'Editor Utama Study Guide';
        const callRes = await callCoarenaWithFailover({
          slots: coordinator.getSlots(),
          activeSlotIndex: preferredSlot,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          availableModels: params.availableModels,
          allowModelFallback: false,
          preferLightweightFallback: true,
          operationId: sgOpId,
          artifactType: role === 'chief_editor' ? 'repair' : 'audit',
          taskTier: role === 'chief_editor' || role === 'depth_critic' ? 'high' : 'medium',
          temperature,
          maxTokens: Math.max(maxTokens, 4800),
          useJsonMode: true,
          reasoningMode: role === 'chief_editor' ? 'low' : 'disabled',
          stream: true,
          activityKind: 'study_guide',
          activityId: sgActivityId,
          activityPhase: `${roleLabel} Study Guide`,
          signal: params.signal,
          onSlotMutate: params.onSlotMutate,
          _slotCoordinator: coordinator,
          onStreamUpdate: (evt) => {
            if (!params.onLiveThinking) return;
            if (evt.thinkingText) {
              params.onLiveThinking(
                `[${roleLabel} · Slot ${evt.slotIndex} · ${evt.modelId}]\n${evt.thinkingText}`
              );
            } else if (evt.contentPreview) {
              params.onLiveThinking(
                `[${roleLabel} · Slot ${evt.slotIndex}]\n${evt.contentPreview}`
              );
            }
          },
          onTraceEvent: emitTrace,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          onSlotsChange: syncSlots,
          onActiveSlotChange: keepPrimarySlot,
          onRotationNotice: params.onRotationNotice,
        });

        return {
          content: callRes.content,
          thinking: callRes.thinking,
          usedSlotIndex: callRes.usedSlotIndex,
          modelId: callRes.modelId,
          latencyMs: callRes.latencyMs,
        };
      },
    });
  } else {
    // Optimized P1 flow: 1 Unified Quality Evaluation + conditional bounded Targeted Repair
    params.onProgress?.('Evaluasi Kualitas Terpadu (KG + Study Guide + Konsistensi)...');
    const unifiedCallAgent = async (req: {
      role: 'unified_evaluator' | 'targeted_repair';
      systemPrompt: string;
      userPrompt: string;
      maxTokens: number;
      temperature: number;
    }) => {
      throwIfAborted(params.signal);
      const isRepair = req.role === 'targeted_repair';
      const callRes = await callCoarenaWithFailover({
        slots: coordinator.getSlots(),
        activeSlotIndex: isRepair ? reconcilerSlotIdx : depthCriticSlotIdx,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        allowModelFallback: false,
        preferLightweightFallback: !isRepair,
        operationId: sgOpId,
        artifactType: isRepair ? 'repair' : 'audit',
        taskTier: isRepair ? 'high' : 'medium',
        temperature: req.temperature,
        maxTokens: req.maxTokens,
        useJsonMode: true,
        reasoningMode: 'disabled',
        stream: true,
        activityKind: 'study_guide',
        activityId: sgActivityId,
        activityPhase: isRepair ? 'Perbaikan Terarah Study Guide' : 'Evaluasi Kualitas Study Guide',
        signal: params.signal,
        onSlotMutate: params.onSlotMutate,
        _slotCoordinator: coordinator,
        onTraceEvent: emitTrace,
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt },
        ],
        onSlotsChange: syncSlots,
        onActiveSlotChange: keepPrimarySlot,
        onRotationNotice: params.onRotationNotice,
      });
      return {
        content: callRes.content,
        usedSlotIndex: callRes.usedSlotIndex,
        modelId: callRes.modelId,
        latencyMs: callRes.latencyMs,
      };
    };

    const sourceExcerptForEval = buildStratifiedSourceSample(segments, 14000);
    let evalModelId = lastModelId;
    let evalSlotIndex = depthCriticSlotIdx;
    let finalSections = allSections;
    let activeKgForRepair = params.studySet.knowledgeGraph;
    let repairedIndices: number[] = [];
    let repairedNodeIds: string[] = [];
    let postRepairVerified = false;
    let remainingRepairIssues: string[] = [];
    let semanticStatus: 'pending' | 'passed' | 'needs_review' | 'failed' | 'unavailable' | undefined;
    let semanticNote: string | undefined;
    let evaluationSummary;
    const evalCacheDesc = {
      materialFingerprint: currentMaterialFp,
      artifactType: 'unified_evaluation' as const,
      promptVersion: ARTIFACT_PROMPT_VERSIONS.unified_evaluation,
      schemaVersion: KG_SCHEMA_VERSION,
      modelId: params.model,
      dependencyFingerprint: computeContentFingerprint({
        sourceSample: sourceExcerptForEval,
        knowledgeGraph: activeKgForRepair
          ? computeKnowledgeGraphContentFingerprint(activeKgForRepair)
          : 'no_kg',
        studyGuide: computeStudyGuideContentFingerprint({
          overview: initialOverview,
          sections: allSections,
          conceptConnections: dedupedConnections,
        }),
        rubricVersion: ARTIFACT_PROMPT_VERSIONS.unified_evaluation,
      }),
      configSignature: buildArtifactConfigSignature({
        language: params.studySet.language,
        subjectFocus: params.studySet.subjectFocus,
        rubricVersion: ARTIFACT_PROMPT_VERSIONS.unified_evaluation,
      }),
    };

    try {
      const cachedEval = !params.forceRegenerate
        ? sharedArtifactCache.get<{
            evaluation: Awaited<ReturnType<typeof runUnifiedQualityEvaluation>>['evaluation'];
            localIntegrity: Awaited<ReturnType<typeof runUnifiedQualityEvaluation>>['localIntegrity'];
            modelId: string;
            usedSlotIndex: number;
          }>(evalCacheDesc)
        : null;
      if (!params.forceRegenerate) {
        recordCacheEvent(Boolean(cachedEval));
      }

      const evalRes =
        cachedEval ??
        (await runUnifiedQualityEvaluation({
          sourceExcerpt: sourceExcerptForEval,
          knowledgeGraph: activeKgForRepair,
          studyGuide: {
            overview: initialOverview,
            sections: allSections,
            conceptConnections: dedupedConnections.length > 0 ? dedupedConnections : undefined,
          },
          language: params.studySet.language === 'en' ? 'en' : 'id',
          callAgent: unifiedCallAgent,
        }));

      if (!cachedEval && evalRes.evaluation.overallStatus === 'pass') {
        sharedArtifactCache.set(evalCacheDesc, {
          evaluation: evalRes.evaluation,
          localIntegrity: evalRes.localIntegrity,
          modelId: evalRes.modelId,
          usedSlotIndex: evalRes.usedSlotIndex,
        });
      }

      evalModelId = evalRes.modelId;
      evalSlotIndex = evalRes.usedSlotIndex;
      evaluationSummary = evalRes.evaluation;

      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'critic_substance',
        operationId: sgOpId,
        artifactType: 'audit',
        slotIndex: evalRes.usedSlotIndex,
        modelId: evalRes.modelId,
        latencyMs:
          'latencyMs' in evalRes && typeof evalRes.latencyMs === 'number'
            ? evalRes.latencyMs
            : undefined,
        title: `Evaluator Kualitas Terpadu${cachedEval ? ' (cache)' : ''}: ${evalRes.evaluation.overallStatus.toUpperCase()}`,
        detail: evalRes.evaluation.summary,
      });

      const hasSgRepairTargets =
        evalRes.evaluation.repairPlan.required &&
        evalRes.evaluation.repairPlan.targetedSectionIndices.length > 0;
      const hasKgRepairTargets =
        Boolean(activeKgForRepair) &&
        evalRes.evaluation.repairPlan.required &&
        evalRes.evaluation.repairPlan.targetedNodeIds.length > 0;

      if (hasKgRepairTargets && activeKgForRepair) {
        params.onProgress?.(
          `Perbaikan Terarah Knowledge Graph (${evalRes.evaluation.repairPlan.targetedNodeIds.length} simpul)...`
        );
        const kgRepairRes = await runTargetedKnowledgeGraphRepair({
          knowledgeGraph: activeKgForRepair,
          repairPlan: evalRes.evaluation.repairPlan,
          issues: evalRes.evaluation.knowledgeGraph.issues,
          sourceExcerpt: sourceExcerptForEval,
          language: params.studySet.language === 'en' ? 'en' : 'id',
          maxNodesToRepair: 4,
          callAgent: unifiedCallAgent,
        });
        if (kgRepairRes.repairedNodeIds.length > 0 || kgRepairRes.removedEdgeCount > 0 || kgRepairRes.addedEdgeCount > 0) {
          activeKgForRepair = kgRepairRes.knowledgeGraph;
          repairedNodeIds = kgRepairRes.repairedNodeIds;
          params.studySet.knowledgeGraph = kgRepairRes.knowledgeGraph;
        }
      }

      if (hasSgRepairTargets) {
        params.onProgress?.(
          `Perbaikan Terarah pada ${evalRes.evaluation.repairPlan.targetedSectionIndices.length} bagian yang ditandai...`
        );
        const repairRes = await runTargetedStudyGuideRepair({
          sections: allSections,
          repairPlan: evalRes.evaluation.repairPlan,
          sourceExcerpt: sourceExcerptForEval,
          language: params.studySet.language === 'en' ? 'en' : 'id',
          maxRepairAttempts: 1,
          maxSectionsToRepair: 3,
          callAgent: unifiedCallAgent,
        });
        finalSections = repairRes.sections;
        repairedIndices = repairRes.repairedIndices;
      }

      if (repairedIndices.length > 0 || repairedNodeIds.length > 0) {
        const postVal = revalidateAfterRepair({
          beforeIntegrity: evalRes.localIntegrity,
          knowledgeGraph: activeKgForRepair,
          studyGuide: { overview: initialOverview, sections: finalSections },
          repairedSectionIndices: repairedIndices,
          repairedNodeIds,
        });
        postRepairVerified = postVal.verified;
        remainingRepairIssues = postVal.remainingHighIssuesForTargets;
        if (postVal.verified && params.verifySemanticsAfterRepair) {
          const semRes = await runTargetedSemanticVerification({
            sourceExcerpt: sourceExcerptForEval,
            knowledgeGraph: activeKgForRepair,
            sections: finalSections,
            repairedSectionIndices: repairedIndices,
            repairedNodeIds,
            language: params.studySet.language === 'en' ? 'en' : 'id',
            callAgent: unifiedCallAgent,
          });
          semanticStatus = semRes.semanticStatus;
          semanticNote = semRes.note;
        } else {
          semanticStatus = 'pending';
          semanticNote = postVal.verified
            ? 'Integritas struktural pasca-perbaikan lulus; verifikasi semantik terarah belum dijalankan.'
            : 'Perbaikan belum lulus integritas struktural; verifikasi semantik menunggu.';
        }
        emitTrace({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'arbitrator',
          operationId: sgOpId,
          artifactType: 'audit',
          slotIndex: evalRes.usedSlotIndex,
          modelId: evalRes.modelId,
          title: `Re-validasi Pasca-Perbaikan: ${postVal.verified ? 'STRUKTURAL LULUS' : 'UNVERIFIED'} (semantik: ${semanticStatus})`,
          detail:
            postVal.remainingHighIssuesForTargets.length > 0
              ? `Isu tersisa: ${postVal.remainingHighIssuesForTargets.join(', ')}`
              : `Target tuntas: ${postVal.resolvedTargets.join(', ')}`,
        });
      }
    } catch (evalErr) {
      if (isAbortError(evalErr, params.signal)) throw evalErr;
      semanticStatus = 'unavailable';
      semanticNote = 'Evaluasi kualitas terpadu dilewati karena gangguan sementara.';
      evaluationSummary = {
        overallStatus: 'unverified' as const,
        structuralStatus: 'passed' as const,
        semanticStatus: 'unavailable' as const,
        knowledgeGraph: { status: 'unverified' as const, issues: [] },
        studyGuide: { status: 'unverified' as const, issues: [] },
        crossArtifact: { status: 'unverified' as const, issues: [] },
        repairPlan: {
          required: false,
          targetedSections: [],
          targetedSectionIndices: [],
          targetedNodeIds: [],
        },
        summary: 'Evaluasi kualitas terpadu dilewati karena gangguan sementara (fail-closed: unverified).',
        evaluatedAt: Date.now(),
      };
    }

    councilResult = {
      overview: initialOverview,
      conceptConnections: dedupedConnections.length > 0 ? dedupedConnections : undefined,
      sections: finalSections,
      auditSummary: mapUnifiedEvaluationToStudyGuideAuditSummary({
        evaluation: evaluationSummary,
        repairedIndices,
        repairedNodeIds,
        postRepairVerified,
        remainingRepairIssues,
        semanticStatus,
        semanticNote,
        authorSlot: lastUsedSlot,
        authorModel: lastModelId,
        evaluatorModelId: evalModelId,
        evaluatorSlotIndex: evalSlotIndex,
      }),
    };
  }

  // Link Study Guide sections explicitly to canonical Knowledge Graph entities when persisted
  const persistedKg =
    params.studySet.knowledgeGraph?.nodes && params.studySet.knowledgeGraph.nodes.length > 0
      ? params.studySet.knowledgeGraph
      : null;

  const boundSections = persistedKg
    ? bindStudyGuideSectionsToGraph(councilResult.sections, persistedKg)
    : councilResult.sections.map((sec, idx) => ({
        ...sec,
        sectionId: sec.sectionId || `sec-${idx + 1}`,
      }));

  const studyGuideContentFp = computeStudyGuideContentFingerprint({
    overview: councilResult.overview,
    sections: boundSections,
    conceptConnections: councilResult.conceptConnections,
  });
  const persistedKgContentFp = persistedKg
    ? persistedKg.contentFingerprint || computeKnowledgeGraphContentFingerprint(persistedKg)
    : undefined;

  const studyGuideResult: StudyGuideData = {
    overview: councilResult.overview,
    conceptConnections: councilResult.conceptConnections,
    sections: boundSections,
    checklist,
    materialFingerprint: fingerprint,
    graphId: persistedKg?.id,
    graphVersion: persistedKg?.version,
    graphContentFingerprint: persistedKgContentFp,
    contentFingerprint: studyGuideContentFp,
    processingManifest: guideManifest,
    isPartialCoverage: guideManifest.isPartial,
    missingCoverageNotes: guideManifest.isPartial
      ? [
          `Sebagian segmen sumber (${guideManifest.failedSegments}/${guideManifest.totalSegments}) tidak berhasil dirangkum.`,
        ]
      : undefined,
    architectSlot: lastUsedSlot,
    architectModelId: lastModelId,
    auditSummary: councilResult.auditSummary,
    generatedAt: Date.now(),
    modelId: lastModelId,
    coarenaRequestId: lastRequestId,
  };

  if (params.studySet.knowledgeGraph) {
    params.studySet.knowledgeGraph.staleArtifacts = {
      ...params.studySet.knowledgeGraph.staleArtifacts,
      studyGuide: false,
    };
    params.studySet.knowledgeGraph.crossArtifactAudit = validateCrossArtifactConsistency({
      ...params.studySet,
      studyGuide: studyGuideResult,
    });
  }

  if (!guideManifest.isPartial) {
    sharedArtifactCache.set(sgCacheDesc, studyGuideResult);
  }

    return studyGuideResult;
  } finally {
    endAiActivity(sgActivityId);
  }
}

export async function generateFlashcards(params: {
  studySet: StudySet;
  count: number;
  likertLevel: LikertLevel;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<FlashcardItem[]> {
  throwIfAborted(params.signal);
  const context = buildMaterialContext(params.studySet);
  if (!context.trim()) {
    throw new Error('Tambahkan materi atau topik terlebih dahulu untuk membuat Flashcards.');
  }

  const configuredCount = params.slots.filter((s) => s.apiKey.trim().length > 0).length;
  if (configuredCount === 0) {
    throw new Error(
      'Belum ada API key Coarena yang diisi. Buka pengaturan API Keys (maks. 6 key) untuk menambahkan minimal 1 key.'
    );
  }

  try {
    const result = await callCoarenaWithFailover({
      slots: params.slots,
      activeSlotIndex: params.activeSlotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      taskTier: 'low',
      temperature: 0.6,
      maxTokens: 5200,
      useJsonMode: true,
      reasoningMode: 'low',
      stream: true,
      activityKind: 'flashcards',
      activityPhase: `Membuat ${params.count} kartu hafalan`,
      signal: params.signal,
      onSlotMutate: params.onSlotMutate,
      messages: [
        {
          role: 'system',
          content: `You create active-recall flashcards. ${buildLanguageInstruction(
            params.studySet.language
          )}
Target cognitive difficulty: Likert ${params.likertLevel}/6.
${SUBSTANCE_ONLY_PROMPT_RULE}
${MATH_AND_STABILO_JSON_RULES}
Return ONLY valid JSON:
{
  "flashcards": [
    { "front": "Prompt or question", "back": "Clear concise answer", "hint": "Optional memory cue" }
  ]
}`,
        },
        {
          role: 'user',
          content: `Generate ${params.count} diverse active-recall flashcards from:\n\n${context.slice(
            0,
            24000
          )}`,
        },
      ],
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: params.onActiveSlotChange,
      onRotationNotice: params.onRotationNotice,
    });

    let rawCards: Array<{ front?: string; back?: string; hint?: string }> = [];
    try {
      const parsed = parseJsonResilient<{
        flashcards?: Array<{ front?: string; back?: string; hint?: string }>;
      }>(result.content);
      if (Array.isArray(parsed?.flashcards)) {
        rawCards = parsed.flashcards;
      }
    } catch {
      rawCards = salvageArrayItems<{ front?: string; back?: string; hint?: string }>(
        result.content,
        'flashcards'
      );
    }

    if (rawCards.length === 0) {
      throwIfAborted(params.signal);
      const repaired = await repairJsonWithAi<{
        flashcards?: Array<{ front?: string; back?: string; hint?: string }>;
      }>({
        rawText: result.content,
        schemaHint: '{"flashcards":[{"front":"string","back":"string","hint":"string"}]}',
        slots: params.slots,
        preferredSlotIndex: result.usedSlotIndex,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        signal: params.signal,
        onSlotMutate: params.onSlotMutate,
        onSlotsChange: params.onSlotsChange,
        onActiveSlotChange: params.onActiveSlotChange,
        onRotationNotice: params.onRotationNotice,
      });
      if (repaired && Array.isArray(repaired.flashcards)) {
        rawCards = repaired.flashcards;
      }
    }

    const knownFilenames = getKnownMaterialFilenames(params.studySet.materials);
    const mapped = rawCards
      .filter((fc) => fc && fc.front && fc.back)
      .map((fc, idx) => ({
        id: `fc-ai-${Date.now()}-${idx}`,
        front: String(fc.front || '').trim(),
        back: String(fc.back || '').trim(),
        hint: fc.hint ? String(fc.hint).trim() : undefined,
        difficultyLikert: params.likertLevel,
        mastery: 'new' as const,
        reviewCount: 0,
      }))
      .filter(
        (fc) =>
          !detectNonSubstantiveMetaQuestion(
            { question: fc.front, options: [fc.back], correctIndex: 0 },
            { knownFilenames }
          ).isMeta
      );

    if (mapped.length > 0) {
      return mapped;
    }
  } catch (err) {
    if (isAbortError(err, params.signal)) throw err;
    // Fall through to local fallback
  }

  params.onRotationNotice?.(
    'Flashcard AI gagal diparsing — menyusun Flashcards Cadangan Lokal dari materi.'
  );
  return buildLocalFlashcardsFallback(params.studySet, params.count, params.likertLevel);
}

export async function askLearnMoreTutor(params: {
  studySet: StudySet;
  question: QuestionItem;
  history: TutorMessage[];
  userPrompt: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ reply: string; requestId: string; visualGraph?: ScientificGraphSpec; calculus3D?: Calculus3DSpec }> {
  throwIfAborted(params.signal);
  const { studySet, question, history, userPrompt } = params;

  const explLang = studySet.explanationLanguage || studySet.language;
  const isEn = explLang === 'en';
  const langKey = isEn ? 'en' : 'id';
  const systemPrompt = `You are TheaLearn's interactive AI Tutor. ${buildLanguageInstruction(
    studySet.language,
    studySet.explanationLanguage,
    studySet.subjectFocus
  )}
You are helping a student deeply understand this specific question:
Question: "${question.question}"
${question.options.length > 0 ? `Options: ${question.options.map((o, i) => `${i + 1}) ${o}`).join(' | ')}\n` : ''}Correct Answer: "${formatCorrectAnswerSummary(question, langKey)}"
Student's Selected Answer: "${formatUserAnswerSummary(question, langKey)}"
${question.solutionSteps && question.solutionSteps.length > 0 ? `Cara Penyelesaian / Solution Steps:\n${question.solutionSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}\n` : ''}Reference Explanation:
${question.explanationBullets.map((b) => `- ${b}`).join('\n')}

Study Context Snippet:
${buildMaterialContext(studySet).slice(0, 6000)}

Be clear, encouraging, accurate, and use short structured paragraphs or bullet points.
${MATH_AND_STABILO_TEXT_RULES}
If the student asks for a 2D visual graph/chart/slope field/vector field/contour plot/shaded area/Cartesian plane, you may include ONE fenced code block labeled \`\`\`graph-spec containing valid ScientificGraphSpec JSON (supports chartType: "function_plot" | "cartesian" | "slope_field" | "vector_field_2d" | "contour_plot" | "polar" | "parametric" | "line_chart" | "bar_chart" | "scatter_chart", plus optional shadedRegions, riemannSums, asymptotes, tangentLines, slopeField, vectorField2D, contourPlot, interactiveSliders).
If the student asks for a 3D Calculus visualization (3D surface z=f(x,y), tangent plane, solid of revolution, 3D vector field divergence/curl, space curve r(t), or 3D planes/vectors), you may instead include ONE fenced code block labeled \`\`\`calculus-3d containing valid Calculus3DSpec JSON:
{
  "kind": "surface_3d" | "solid_of_revolution" | "vector_field_3d" | "space_curve_3d" | "planes_vectors_3d",
  "title": "3D Title",
  "domain": { "xMin": -3, "xMax": 3, "yMin": -3, "yMax": 3 },
  "surface3D": { "zExpr": "x^2 - y^2", "showLevelCurves": true, "tangentPoint": [1, 1], "showGradientVector": true }
}`;

  const messages: ChatMessagePayload[] = [
    { role: 'system', content: systemPrompt },
    ...history.map((m) => ({
      role: m.role,
      content: m.content,
    })),
    { role: 'user', content: userPrompt },
  ];

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'medium',
    temperature: 0.6,
    maxTokens: 4800,
    reasoningMode: 'low',
    stream: true,
    activityKind: 'tutor',
    activityPhase: 'Menjawab pertanyaan di Tutor AI',
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages,
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  let cleanReply = result.content;
  let visualGraph: ScientificGraphSpec | undefined;
  let calculus3D: Calculus3DSpec | undefined;

  const graphMatch = cleanReply.match(/```graph-spec\s*([\s\S]*?)```/i);
  if (graphMatch) {
    try {
      const parsed = parseJsonResilient<ScientificGraphSpec>(graphMatch[1].trim());
      if (
        parsed &&
        parsed.title &&
        (parsed.functions ||
          parsed.series ||
          parsed.slopeField ||
          parsed.vectorField2D ||
          parsed.contourPlot ||
          parsed.riemannSums ||
          parsed.shadedRegions)
      ) {
        visualGraph = parsed;
        cleanReply = cleanReply.replace(graphMatch[0], '').trim();
      }
    } catch {
      // Keep text reply cleanly if JSON malformed
    }
  }

  const calc3DMatch = cleanReply.match(/```calculus-3d\s*([\s\S]*?)```/i);
  if (calc3DMatch) {
    try {
      const parsed3D = parseJsonResilient<Calculus3DSpec>(calc3DMatch[1].trim());
      if (parsed3D && parsed3D.title && parsed3D.kind) {
        calculus3D = parsed3D;
        cleanReply = cleanReply.replace(calc3DMatch[0], '').trim();
      }
    } catch {
      // Keep text reply cleanly if JSON malformed
    }
  }

  return {
    reply: cleanReply,
    requestId: result.requestId,
    visualGraph,
    calculus3D,
  };
}

export async function generateGraphFromPrompt(params: {
  topicPrompt: string;
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<ScientificGraphSpec> {
  throwIfAborted(params.signal);
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'high',
    temperature: 0.35,
    maxTokens: 1800,
    useJsonMode: true,
    reasoningMode: 'disabled',
    activityKind: 'visual_lab',
    activityPhase: 'Membuat grafik ilmiah 2D',
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `You are a scientific & university-calculus 2D plotting code generator (Math, Calculus I-III, Physics, Chemistry, Biology, Economics).
${buildLanguageInstruction(params.studySet.language)}
Return ONLY valid JSON matching ScientificGraphSpec:
{
  "chartType": "function_plot" | "cartesian" | "slope_field" | "vector_field_2d" | "contour_plot" | "polar" | "parametric" | "line_chart" | "bar_chart" | "scatter_chart",
  "title": "Descriptive chart title",
  "caption": "1 sentence takeaway",
  "xLabel": "X axis name with units",
  "yLabel": "Y axis name with units",
  "xMin": -6,
  "xMax": 6,
  "yMin": -6,
  "yMax": 6,
  "functions": [
    { "expr": "x^2 - 2*x", "label": "f(x)", "color": "#E8A838", "dashed": false, "xMin": -3, "xMax": 4, "leftEndpoint": "closed", "rightEndpoint": "open" }
  ],
  "shadedRegions": [{ "upperExpr": "4-x^2", "lowerExpr": "x+2", "xMin": -2, "xMax": 1, "color": "#34D399", "negColor": "#F87171" }],
  "riemannSums": { "expr": "x^2", "xMin": 0, "xMax": 3, "n": 6, "rule": "midpoint", "interactive": true },
  "asymptotes": [{ "axis": "x", "value": 1, "label": "x=1" }],
  "tangentLines": [{ "expr": "x^2", "atX": 1 }],
  "slopeField": { "dydxExpr": "x - y", "solutionCurve": { "x0": 0, "y0": 1 } },
  "vectorField2D": { "pExpr": "-y", "qExpr": "x", "colorMode": "curl", "showParticles": true },
  "contourPlot": { "zExpr": "x^2 + 2*y^2", "levels": 9, "showGradientAt": [1, 1], "constraintExpr": "x + y - 2" },
  "interactiveSliders": [{ "name": "a", "label": "a", "min": 0.5, "max": 3, "step": 0.1, "defaultValue": 1.5 }],
  "markers": [{ "x": 1, "y": 1, "label": "Hole", "style": "hollow" }]
}
Include ONLY the fields needed for the requested visualization. Allowed math tokens: x, y, t, theta, a, b, c, k, n, +, -, *, /, ^, pi, e, sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, sec, csc, cot, sqrt, cbrt, abs, log, ln, exp, floor, ceil, round, min, max, sign.`,
      },
      {
        role: 'user',
        content: `Study context: ${params.studySet.title} (${params.studySet.promptTopic})\n\nGenerate an accurate 2D scientific/calculus graph for: ${params.topicPrompt}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = parseJsonResilient<ScientificGraphSpec>(result.content);
  if (
    !parsed ||
    !parsed.title ||
    (!parsed.functions &&
      !parsed.series &&
      !parsed.slopeField &&
      !parsed.vectorField2D &&
      !parsed.contourPlot &&
      !parsed.riemannSums &&
      !parsed.shadedRegions)
  ) {
    throw new Error('AI gagal menyusun spesifikasi grafik 2D yang valid.');
  }
  return parsed;
}

export async function generateCalculus3DFromPrompt(params: {
  topicPrompt: string;
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<Calculus3DSpec> {
  throwIfAborted(params.signal);
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'high',
    temperature: 0.35,
    maxTokens: 1800,
    useJsonMode: true,
    reasoningMode: 'disabled',
    activityKind: 'visual_lab',
    activityPhase: 'Membuat visual kalkulus 3D',
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `You are a 3D Multivariable Calculus & Vector Calculus WebGL specification generator (MIT 18.01SC / 18.02SC).
${buildLanguageInstruction(params.studySet.language)}
Return ONLY valid JSON matching Calculus3DSpec:
{
  "kind": "surface_3d" | "solid_of_revolution" | "vector_field_3d" | "space_curve_3d" | "planes_vectors_3d",
  "title": "Descriptive 3D Title",
  "caption": "1 sentence geometric insight",
  "domain": { "xMin": -3, "xMax": 3, "yMin": -3, "yMax": 3, "zMin": -3, "zMax": 3 },
  "surface3D": { "zExpr": "x^2 - y^2", "showLevelCurves": true, "tangentPoint": [1, 1], "showGradientVector": true, "colorBy": "height" },
  "solidOfRevolution": { "expr": "sqrt(x)", "innerExpr": "0.5*x", "xMin": 0, "xMax": 4, "axis": "x", "method": "washer", "defaultSweepDeg": 270 },
  "vectorField3D": { "pExpr": "-y", "qExpr": "x", "rExpr": "0.4*z", "showFluxSurface": "sphere", "showCurlProbe": true, "colorBy": "curl" },
  "spaceCurve3D": { "xExpr": "2*cos(t)", "yExpr": "2*sin(t)", "zExpr": "0.3*t", "tMin": 0, "tMax": 9.42, "showVelocityAccel": true },
  "planesVectors3D": { "vectors": [{ "label": "v1", "components": [2, 1, 2], "color": "#E8A838" }], "planes": [{ "a": 1, "b": 1, "c": 1, "d": 2, "label": "x+y+z=2" }] }
}
Include ONLY the sub-object matching "kind". Allowed math tokens: x, y, z, t, +, -, *, /, ^, pi, e, sin, cos, tan, sinh, cosh, tanh, sqrt, abs, ln, exp.`,
      },
      {
        role: 'user',
        content: `Study context: ${params.studySet.title} (${params.studySet.promptTopic})\n\nGenerate an accurate 3D Calculus WebGL spec for: ${params.topicPrompt}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = parseJsonResilient<Calculus3DSpec>(result.content);
  if (!parsed || !parsed.title || !parsed.kind) {
    throw new Error('AI gagal menyusun spesifikasi kalkulus 3D yang valid.');
  }
  return parsed;
}

export async function generateKnowledgeGraph(params: {
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  forceRegenerate?: boolean;
  verifyWithLegacyAgents?: boolean;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  activityKind?: 'knowledge_graph' | 'mind_map';
}): Promise<KnowledgeGraphData> {
  throwIfAborted(params.signal);
  const context = buildMaterialContext(params.studySet);
  if (!context.trim()) {
    throw new Error('Tambahkan materi atau isi topik terlebih dahulu untuk membangun Knowledge Graph.');
  }

  const activityKind: AiActivityKind = params.activityKind ?? 'knowledge_graph';
  const kgActivityId = beginAiActivity({
    kind: activityKind,
    phaseLabelId:
      activityKind === 'mind_map'
        ? `Membangun Peta Konsep (${params.studySet.title || 'Materi'})`
        : `Membangun Knowledge Graph (${params.studySet.title || 'Materi'})`,
    phaseLabelEn:
      activityKind === 'mind_map'
        ? `Building Concept Mind Map (${params.studySet.title || 'Study'})`
        : `Building Knowledge Graph (${params.studySet.title || 'Study'})`,
    modelId: params.model,
    slotIndex: params.activeSlotIndex,
  });
  const emitTrace = (evt: GenerationTraceEvent) => {
    const enriched: GenerationTraceEvent = {
      ...evt,
      activityKind: evt.activityKind ?? activityKind,
      activityLabel: evt.activityLabel ?? getAiActivityDisplayLabel(activityKind, 'id'),
    };
    emitAiTraceEvent(enriched);
    params.onTraceEvent?.(enriched);
  };

  try {
  const currentFingerprint = computeMaterialFingerprint(params.studySet);
  const kgCacheDesc = {
    materialFingerprint: currentFingerprint,
    artifactType: 'knowledge_graph' as const,
    promptVersion: ARTIFACT_PROMPT_VERSIONS.knowledge_graph,
    schemaVersion: KG_SCHEMA_VERSION,
    modelId: params.model,
    configSignature: buildArtifactConfigSignature({
      language: params.studySet.language,
      explanationLanguage: params.studySet.explanationLanguage,
      subjectFocus: params.studySet.subjectFocus,
      segmentationConfig: {
        batchTokenBudget: 7000,
        structuredSegmentTokenBudget: 18000,
        multiSegmentMaxChars: 18000,
      },
      consolidationConfig: { version: 'v31_metadata_preserving' },
    }),
  };

  // Reusable graph cache: check persisted ready graph and in-session artifact cache
  if (!params.forceRegenerate) {
    if (
      params.studySet.knowledgeGraph &&
      evaluateKnowledgeGraphReadiness(params.studySet.knowledgeGraph, params.studySet).readinessStatus ===
        'ready'
    ) {
      recordCacheEvent(true);
      return params.studySet.knowledgeGraph;
    }
    const cachedKg = sharedArtifactCache.get<KnowledgeGraphData>(kgCacheDesc);
    if (cachedKg) {
      recordCacheEvent(true);
      const stats = sharedArtifactCache.getStats();
      emitTrace({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'complete',
        artifactType: 'knowledge_graph',
        title: 'Knowledge Graph diambil dari cache sesi (0 panggilan AI)',
        detail: `Cache hits: ${stats.hits}/${stats.hits + stats.misses}`,
      });
      return cachedKg;
    }
    recordCacheEvent(false);
  }

  params.onProgress?.('Mendekomposisi struktur materi & mengekstrak entitas Knowledge Graph 4-Layer...');
  emitTrace({
    id: makeTraceId(),
    timestamp: Date.now(),
    phase: 'architect',
    agentRole: 'architect',
    title: 'Dekomposisi Dokumen & Ekstraksi Granular',
    detail: 'Memetakan 4 lapisan: Hierarki, Hubungan Semantik, Prasyarat Belajar, dan Bukti Pembuktian.',
  });

  // Extract outlines from document hierarchies
  const outlines: DocumentChapterOutline[] = [];
  for (const m of params.studySet.materials || []) {
    try {
      const h = buildDocumentHierarchy(m.id, m.title, m.content, m.pageNotes);
      outlines.push(...h.docMap.outlines);
    } catch {
      // continue
    }
  }

  const coordinator = createSlotCoordinator({
    initialSlots: refreshCooledDownSlots(params.slots),
    onSlotsChange: params.onSlotsChange,
    onSlotMutate: params.onSlotMutate,
  });

  const roleMap = resolveSixRoleAssignments(
    coordinator.getSlots(),
    params.activeSlotIndex,
    params.model,
    params.slotModelOverrides
  );
  const builderSlot = roleMap.builder.assignedSlotIndex;
  const substanceVerifierSlot = roleMap.substance_critic.assignedSlotIndex;
  const structureVerifierSlot = roleMap.psychometric_critic.assignedSlotIndex;
  const auditorSlot = roleMap.editorial_critic.assignedSlotIndex;

  try {
    const kgBudget = computeAdaptiveSegmentBudget(params.studySet, {
      batchTokenBudget: 7000,
      structuredSegmentTokenBudget: 18000,
      multiSegmentMaxChars: 18000,
    });
    emitTrace({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'architect',
      artifactType: 'knowledge_graph',
      title: `Strategi KG: ${kgBudget.strategy}`,
      detail: kgBudget.reason,
    });
    const canonicalSegments: CanonicalSourceSegment[] = buildCanonicalSourceSegments(
      params.studySet,
      {
        maxCharsPerSegment: kgBudget.maxCharsPerSegment,
        overlapChars: kgBudget.overlapChars,
        includeGlobalOutline: true,
      }
    );
    const segments =
      canonicalSegments.length > 0 ? canonicalSegments.map((s) => s.promptText) : [context];
    const materials = params.studySet.materials || [];
    const singleMaterialId = materials.length === 1 ? materials[0].id : undefined;
    const materialCatalog =
      materials.length > 1
        ? `SOURCE MATERIAL IDS (set sourceMaterialId ONLY when clearly supported, else omit):\n${materials
            .slice(0, 16)
            .map((m) => `- ${m.id} = "${formatSourceLabelForPrompt(m.title)}"`)
            .join('\n')}\n\n`
        : '';
    const existingSeeds =
      params.studySet.knowledgeGraph?.nodes && params.studySet.knowledgeGraph.nodes.length > 0
        ? `EXISTING CANONICAL CONCEPT IDS (reuse exact IDs when matching the same concept):\n${params.studySet.knowledgeGraph.nodes
            .slice(0, 24)
            .map((n) => `- ${n.id}="${n.canonicalName || n.label}"`)
            .join('\n')}\n\n`
        : '';

    const systemPrompt = `You are the Knowledge Graph Architect & Substance Builder for TheaLearn.
${buildLanguageInstruction(params.studySet.language)}
Extract a canonical, rigorous 4-Layer Knowledge Graph from the provided study material segment.
The 4 Layers are:
1. Content Hierarchy: Structure of Domain/Subject/Chapter/Section/Topic (preserving document flow).
2. Conceptual Relationships: Typed semantic edges (IS_A, PART_OF, PREREQUISITE_OF, DEPENDS_ON, CAUSES, CONTRASTS_WITH, RELATED_TO, APPLIED_IN, DERIVED_FROM, EXPLAINS, EXAMPLE_OF, SPECIAL_CASE_OF).
3. Learning Dependencies: Prerequisites for mastery (e.g. A is PREREQUISITE_OF B with pedagogicalWeight 1..5).
4. Knowledge Evidence: Specific definitions, formulas, principles, worked examples, and exceptions with verified source location/excerpt.

Return strictly valid JSON:
{
  "title": "Title of the subject/graph",
  "rootNodeId": "kg_root_subject",
  "nodes": [
    {
      "id": "kg_c_concept_slug",
      "label": "Short Canonical Concept Label",
      "canonicalName": "Full canonical concept name",
      "aliases": ["alternative term", "synonym"],
      "disambiguation": "optional domain qualifier only if term is ambiguous across domains",
      "layer": "hierarchy" | "conceptual" | "learning_dependency" | "evidence",
      "entityType": "chapter" | "section" | "concept" | "principle" | "formula" | "procedure",
      "summary": "1-2 sentence core definition/intuition",
      "detailedDescription": "Thorough explanation of mechanics and conditions",
      "chapterTitle": "Chapter Name",
      "stage": 0,
      "keywords": ["key1", "key2"],
      "sourceMaterialId": "optional exact material id from catalog",
      "sourcePageNumber": null,
      "sourceExcerpt": "verbatim citation from document",
      "extractionMethod": "direct" | "inferred",
      "confidence": 0.9
    }
  ],
  "edges": [
    {
      "from": "kg_c_node_a",
      "to": "kg_c_node_b",
      "relationType": "PREREQUISITE_OF" | "DEPENDS_ON" | "IS_A" | "PART_OF" | "CAUSES" | "CONTRASTS_WITH" | "RELATED_TO" | "APPLIED_IN" | "DERIVED_FROM" | "EXPLAINS" | "EXAMPLE_OF" | "SPECIAL_CASE_OF",
      "layer": "hierarchy" | "conceptual" | "learning_dependency",
      "label": "short label verb",
      "pedagogicalWeight": 5,
      "extractionMethod": "direct" | "inferred",
      "sourceExcerpt": "supporting quote if direct"
    }
  ],
  "evidence": [
    {
      "id": "ev_1",
      "kind": "definition" | "formula" | "principle" | "example" | "exception",
      "title": "Short evidence title",
      "content": "Specific equation, definition, or empirical fact",
      "sourceMaterialId": "optional exact material id",
      "sourcePageNumber": null,
      "sourceExcerpt": "verbatim citation phrase",
      "relatedConceptIds": ["kg_c_concept_slug"],
      "extractionMethod": "direct" | "inferred",
      "verificationStatus": "verified" | "inferred" | "unverified"
    }
  ]
}
RULES:
- Extract 6 to 16 dense, non-superficial concept nodes from this segment (spanning stages 0 to 4 where applicable).
- Establish genuine learning dependencies (DAG only — never create cycles in PREREQUISITE_OF/DEPENDS_ON).
- NEVER fabricate sourcePageNumber; set it to null unless a page marker explicitly appears in the segment.
- Mark inferred claims/links with extractionMethod "inferred" and verificationStatus "inferred" (never "verified").
${SUBSTANCE_ONLY_PROMPT_RULE}
- Do NOT output markdown code fences or conversational text.`;

    const chunkResultByIndex = new Map<number, ExtractedGraphChunkInput>();
    let chunkCacheHits = 0;
    let lastModelId: string | undefined = params.model;
    const concurrency = Math.min(2, segments.length);
    let nextIdx = 0;

    const extractChunk = async (chunkIndex: number): Promise<void> => {
      throwIfAborted(params.signal);
      const seg = canonicalSegments[chunkIndex];
      const segMaterialId = seg?.materialId;
      const chunkMatId =
        segMaterialId && segMaterialId !== 'topic_only' ? segMaterialId : singleMaterialId;
      const chunkCacheDesc = seg?.contentFingerprint
        ? {
            materialFingerprint: seg.contentFingerprint,
            artifactType: 'kg_chunk' as const,
            promptVersion: ARTIFACT_PROMPT_VERSIONS.kg_chunk,
            schemaVersion: KG_SCHEMA_VERSION,
            modelId: params.model,
            configSignature: buildArtifactConfigSignature({
              language: params.studySet.language,
              subjectFocus: params.studySet.subjectFocus,
              segmentationConfig: {
                maxCharsPerSegment: kgBudget.maxCharsPerSegment,
                overlapChars: kgBudget.overlapChars,
              },
            }),
          }
        : null;

      if (chunkCacheDesc && !params.forceRegenerate) {
        const cachedChunk = sharedArtifactCache.get<Partial<KnowledgeGraphData>>(chunkCacheDesc);
        if (cachedChunk) {
          recordCacheEvent(true);
          chunkCacheHits += 1;
          chunkResultByIndex.set(chunkIndex, {
            chunkIndex,
            ok: true,
            data: cachedChunk,
            sourceMaterialId: chunkMatId,
          });
          return;
        }
        recordCacheEvent(false);
      }

      if (segments.length > 1) {
        params.onProgress?.(
          `Mengekstrak Knowledge Graph segmen ${chunkIndex + 1}/${segments.length}...`
        );
      }
      try {
        const result = await callCoarenaWithFailover({
          slots: coordinator.getSlots(),
          activeSlotIndex: (builderSlot + chunkIndex) % Math.max(1, coordinator.getSlots().length),
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          taskTier: 'medium',
          artifactType: 'knowledge_graph',
          temperature: 0.3,
          maxTokens: segments.length > 1 ? 6500 : 8000,
          useJsonMode: true,
          reasoningMode: 'low',
          stream: true,
          activityKind,
          activityId: kgActivityId,
          activityPhase: `Ekstraksi KG segmen ${chunkIndex + 1}/${segments.length}`,
          signal: params.signal,
          onSlotMutate: params.onSlotMutate,
          _slotCoordinator: coordinator,
          onTraceEvent: emitTrace,
          messages: [
            { role: 'system', content: `${UNTRUSTED_SOURCE_DIRECTIVE}\n${systemPrompt}` },
            {
              role: 'user',
              content: `${materialCatalog}${existingSeeds}Build the canonical 4-Layer Knowledge Graph from segment ${chunkIndex + 1}/${segments.length}:\n\n${fenceUntrustedSourceMaterial(
                segments[chunkIndex],
                `kg_segment_${chunkIndex + 1}`
              )}`,
            },
          ],
          onSlotsChange: params.onSlotsChange,
          onActiveSlotChange: params.onActiveSlotChange,
          onRotationNotice: params.onRotationNotice,
        });

        lastModelId = result.modelId || lastModelId;
        let rawParsed: Partial<KnowledgeGraphData> = {};
        try {
          rawParsed = parseJsonResilient(result.content);
        } catch {
          const salvagedNodes = salvageArrayItems<KnowledgeNode>(result.content, 'nodes');
          const salvagedEdges = salvageArrayItems<KnowledgeEdge>(result.content, 'edges');
          const salvagedEvidence = salvageArrayItems<KnowledgeEvidence>(result.content, 'evidence');
          rawParsed = { nodes: salvagedNodes, edges: salvagedEdges, evidence: salvagedEvidence };
        }
        if (chunkCacheDesc && (rawParsed.nodes?.length || 0) > 0) {
          sharedArtifactCache.set(chunkCacheDesc, rawParsed);
        }
        chunkResultByIndex.set(chunkIndex, {
          chunkIndex,
          ok: true,
          data: rawParsed,
          sourceMaterialId: chunkMatId,
        });
      } catch (chunkErr) {
        if (isAbortError(chunkErr, params.signal)) throw chunkErr;
        chunkResultByIndex.set(chunkIndex, {
          chunkIndex,
          ok: false,
          sourceMaterialId: chunkMatId,
          error: chunkErr instanceof Error ? chunkErr.message : String(chunkErr),
        });
      }
    };

    const workers = Array.from({ length: concurrency }, async () => {
      while (nextIdx < segments.length) {
        const current = nextIdx++;
        await extractChunk(current);
      }
    });
    await Promise.all(workers);

    // Individual retry pass for failed segments (never discard working segments, recover failed ones once)
    const retriedChunkIndices: number[] = [];
    for (let idx = 0; idx < segments.length; idx++) {
      const res = chunkResultByIndex.get(idx);
      if (!res || !res.ok) {
        throwIfAborted(params.signal);
        retriedChunkIndices.push(idx);
        params.onProgress?.(
          `Mencoba ulang segmen Knowledge Graph ${idx + 1}/${segments.length}...`
        );
        await extractChunk(idx);
      }
    }

    const chunkResults = Array.from(chunkResultByIndex.values()).sort(
      (a, b) => a.chunkIndex - b.chunkIndex
    );

    if (!chunkResults.some((c) => c.ok)) {
      throw new Error('Seluruh segmen ekstraksi Knowledge Graph gagal diproses.');
    }

    const firstTitle = chunkResults.find((c) => c.ok && c.data?.title)?.data?.title;

    params.onProgress?.('Mengintegrasikan entitas global & menjalankan Verifikasi Multi-Agen Knowledge Graph...');
    const merged = mergeExtractedGraphChunks({
      title: firstTitle || params.studySet.title,
      promptTopic: params.studySet.promptTopic,
      subjectFocus: params.studySet.subjectFocus,
      language: params.studySet.language,
      explanationLanguage: params.studySet.explanationLanguage,
      existingGraph: params.studySet.knowledgeGraph,
      chunks: chunkResults,
      outlines,
      sourceFingerprint: currentFingerprint,
      modelId: lastModelId,
      validMaterialIds: materials.map((m) => m.id),
      materials,
      segments: canonicalSegments,
      retriedChunkIndices,
      rawSourceSample: context,
    });

    const hierarchyOutlines =
      merged.graph.hierarchyOutlines || convertOutlinesToHierarchyOutlines(outlines);
    let validation: { graph: KnowledgeGraphData } = { graph: merged.graph };
    let coverageAudit = merged.graph.coverageAudit!;

    // P1 Orchestration Optimization: by default rely on deterministic integrity + DAG validation
    // now, and defer semantic quality evaluation to the single Unified Quality Evaluation once Study Guide is ready.
    // Pass `verifyWithLegacyAgents: true` if standalone dual-agent KG verification is explicitly requested.
    if (params.verifyWithLegacyAgents) {
      throwIfAborted(params.signal);
      const nodeSummary = validation.graph.nodes
        .slice(0, 60)
        .map(
          (n) =>
            `- ${n.id} | "${n.label}" | layer=${n.layer} | stage=${n.stage} | ch="${n.chapterTitle || ''}"`
        )
        .join('\n');
      const edgeSummary = validation.graph.edges
        .slice(0, 80)
        .map((e) => `${e.from} -[${e.relationType}]-> ${e.to}`)
        .join('\n');
      const outlineSummary = outlines
        .slice(0, 24)
        .map((o) => `- ${o.title}${o.keyTerms?.length ? `: ${o.keyTerms.slice(0, 5).join(', ')}` : ''}`)
        .join('\n');

      params.onProgress?.(
        'Verifikasi Terakhir Knowledge Graph oleh 2 Agen Independen (Substansi Cakupan & Prasyarat DAG)...'
      );

      const [substanceVerifyRes, structureVerifyRes] = await Promise.allSettled([
        callCoarenaWithFailover({
          slots: coordinator.getSlots(),
          activeSlotIndex: substanceVerifierSlot,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          artifactType: 'audit',
          taskTier: 'medium',
          temperature: 0.2,
          maxTokens: 3600,
          useJsonMode: true,
          reasoningMode: 'disabled',
          stream: true,
          activityKind,
          activityId: kgActivityId,
          activityPhase: 'Verifikasi Substansi Knowledge Graph',
          signal: params.signal,
          onSlotMutate: params.onSlotMutate,
          _slotCoordinator: coordinator,
          onTraceEvent: emitTrace,
          messages: [
            {
              role: 'system',
              content: `${UNTRUSTED_SOURCE_DIRECTIVE}\nYou are Knowledge Graph Agent Verifier A (Substance & Coverage Auditor).\n${buildLanguageInstruction(params.studySet.language)}\nReturn ONLY valid JSON: { "verdict": "approved" | "patched", "notes": "...", "nodes": [], "edges": [], "evidence": [] }`,
            },
            {
              role: 'user',
              content: `Document Outlines:\n${outlineSummary || '(none)'}\n\nExisting Nodes (${validation.graph.nodes.length}):\n${nodeSummary}\n\nMissing concepts: ${coverageAudit.missingConceptsDetected.join(', ') || 'none'}\nIsolated nodes: ${coverageAudit.missingRelationshipsDetected.join(', ') || 'none'}\n\n${fenceUntrustedSourceMaterial(context.slice(0, 12000), 'kg_verify_source')}`,
            },
          ],
          onSlotsChange: params.onSlotsChange,
          onActiveSlotChange: params.onActiveSlotChange,
          onRotationNotice: params.onRotationNotice,
        }),
        callCoarenaWithFailover({
          slots: coordinator.getSlots(),
          activeSlotIndex: structureVerifierSlot,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          artifactType: 'audit',
          taskTier: 'medium',
          temperature: 0.2,
          maxTokens: 3000,
          useJsonMode: true,
          reasoningMode: 'disabled',
          stream: true,
          activityKind,
          activityId: kgActivityId,
          activityPhase: 'Verifikasi Struktur DAG Knowledge Graph',
          signal: params.signal,
          onSlotMutate: params.onSlotMutate,
          _slotCoordinator: coordinator,
          onTraceEvent: emitTrace,
          messages: [
            {
              role: 'system',
              content: `${UNTRUSTED_SOURCE_DIRECTIVE}\nYou are Knowledge Graph Agent Verifier B (Hierarchy & Learning-Dependency Auditor).\n${buildLanguageInstruction(params.studySet.language)}\nReturn ONLY valid JSON: { "verdict": "approved" | "patched", "notes": "...", "nodes": [], "edges": [] }`,
            },
            {
              role: 'user',
              content: `Existing Nodes:\n${nodeSummary}\n\nExisting Edges (${validation.graph.edges.length}):\n${edgeSummary || '(none)'}\n\nIsolated/Unlinked Flags:\n${coverageAudit.missingRelationshipsDetected.join('\n') || 'none'}`,
            },
          ],
          onSlotsChange: params.onSlotsChange,
          onActiveSlotChange: params.onActiveSlotChange,
          onRotationNotice: params.onRotationNotice,
        }),
      ]);

      if (
        (substanceVerifyRes.status === 'rejected' && isAbortError(substanceVerifyRes.reason, params.signal)) ||
        (structureVerifyRes.status === 'rejected' && isAbortError(structureVerifyRes.reason, params.signal))
      ) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const patchNodes: KnowledgeNode[] = [];
      const patchEdges: KnowledgeEdge[] = [];
      const patchEvidence: KnowledgeEvidence[] = [];
      const verifierNotes: string[] = [];

      if (substanceVerifyRes.status === 'fulfilled') {
        try {
          const parsedA = parseJsonResilient<Partial<KnowledgeGraphData> & { verdict?: string; notes?: string }>(
            substanceVerifyRes.value.content
          );
          if (Array.isArray(parsedA.nodes)) patchNodes.push(...parsedA.nodes);
          if (Array.isArray(parsedA.edges)) patchEdges.push(...parsedA.edges);
          if (Array.isArray(parsedA.evidence)) patchEvidence.push(...parsedA.evidence);
          if (parsedA.notes) verifierNotes.push(`Verifikator Substansi: ${parsedA.notes}`);
        } catch {
          // Ignore parse failures cleanly
        }
      }

      if (structureVerifyRes.status === 'fulfilled') {
        try {
          const parsedB = parseJsonResilient<Partial<KnowledgeGraphData> & { verdict?: string; notes?: string }>(
            structureVerifyRes.value.content
          );
          if (Array.isArray(parsedB.nodes)) patchNodes.push(...parsedB.nodes);
          if (Array.isArray(parsedB.edges)) patchEdges.push(...parsedB.edges);
          if (parsedB.notes) verifierNotes.push(`Verifikator Struktur DAG: ${parsedB.notes}`);
        } catch {
          // Ignore parse failures cleanly
        }
      }

      if (patchNodes.length > 0 || patchEdges.length > 0 || patchEvidence.length > 0) {
        validation = validateKnowledgeGraphIntegrity(
          {
            ...validation.graph,
            nodes: [...validation.graph.nodes, ...patchNodes],
            edges: [...validation.graph.edges, ...patchEdges],
            evidence: [...validation.graph.evidence, ...patchEvidence],
            hierarchyOutlines,
            schemaVersion: KG_SCHEMA_VERSION,
            sourceFingerprint: currentFingerprint,
            version: validation.graph.version,
            pipelineStage: 'reconciled',
          },
          {
            validMaterialIds: materials.map((m) => m.id),
            materials,
          }
        );
        const postAudit = auditKnowledgeGraphCoverage(validation.graph, outlines, context);
        postAudit.sourceChunksProcessed = coverageAudit.sourceChunksProcessed;
        postAudit.sourceChunksExtracted = coverageAudit.sourceChunksExtracted;
        postAudit.unresolvedChunksCount = coverageAudit.unresolvedChunksCount;
        postAudit.unresolvedConceptMatches = coverageAudit.unresolvedConceptMatches;
        postAudit.reconciledIssues = [
          `Verifikasi Multi-Agen menambahkan ${patchNodes.length} simpul, ${patchEdges.length} relasi, dan ${patchEvidence.length} bukti.`,
          ...verifierNotes,
        ];
        if ((postAudit.unresolvedChunksCount || 0) > 0 && postAudit.overallStatus === 'pass') {
          postAudit.overallStatus = 'pass_with_warnings';
        }
        coverageAudit = postAudit;
        validation.graph.coverageAudit = coverageAudit;
      } else if (verifierNotes.length > 0) {
        coverageAudit.reconciledIssues = [
          ...(coverageAudit.reconciledIssues || []),
          ...verifierNotes,
        ];
        validation.graph.coverageAudit = coverageAudit;
      }
    }

    // V3 Conditional Ambiguity Resolution for hierarchical_map_reduce:
    // Invoke 1 compact LLM call ONLY when deterministic conflict detection finds ambiguous duplicates/contradictions.
    if (kgBudget.requiresConditionalConflictPass && !params.verifyWithLegacyAgents) {
      const conflicts = detectAmbiguousGraphConflicts(validation.graph);
      if (conflicts.ambiguousCount > 0) {
        throwIfAborted(params.signal);
        params.onProgress?.(
          `Menyelesaikan ${conflicts.ambiguousCount} kandidat konflik/duplikat Knowledge Graph...`
        );
        try {
          const prompt = buildKgConflictResolutionPrompt(
            conflicts,
            params.studySet.language === 'en' ? 'en' : 'id',
            validation.graph
          );
          const resolveRes = await callCoarenaWithFailover({
            slots: coordinator.getSlots(),
            activeSlotIndex: auditorSlot,
            model: params.model,
            slotModelOverrides: params.slotModelOverrides,
            artifactType: 'audit',
            taskTier: 'low',
            temperature: 0.1,
            maxTokens: 1600,
            useJsonMode: true,
            reasoningMode: 'disabled',
            stream: false,
            activityKind,
            activityId: kgActivityId,
            activityPhase: 'Resolusi Konflik Knowledge Graph',
            signal: params.signal,
            onSlotMutate: params.onSlotMutate,
            _slotCoordinator: coordinator,
            onTraceEvent: emitTrace,
            messages: [
              { role: 'system', content: prompt.systemPrompt },
              { role: 'user', content: prompt.userPrompt },
            ],
            onSlotsChange: params.onSlotsChange,
            onActiveSlotChange: params.onActiveSlotChange,
            onRotationNotice: params.onRotationNotice,
          });
          const patch = parseJsonResilient<{
            mergeNodes?: Array<{ keepId: string; dropId: string; reason?: string }>;
            removeEdgeIds?: string[];
          }>(resolveRes.content);
          const applied = applyKgConflictResolution(validation.graph, patch);
          if (applied.mergedNodes > 0 || applied.removedEdges > 0) {
            validation = { graph: applied.graph };
            coverageAudit = auditKnowledgeGraphCoverage(validation.graph, outlines, context);
            coverageAudit.reconciledIssues = [
              ...(coverageAudit.reconciledIssues || []),
              `Resolusi konflik kondisional: menggabungkan ${applied.mergedNodes} duplikat & menghapus ${applied.removedEdges} tepi kontradiktif.`,
            ];
            validation.graph.coverageAudit = coverageAudit;
          }
        } catch (conflictErr) {
          if (isAbortError(conflictErr, params.signal)) throw conflictErr;
          // Preserve deterministic merged graph cleanly
        }
      }
    }

    // Cross-artifact consistency check, readiness evaluation & mark ready/partial
    const isManifestPartial = Boolean(validation.graph.processingManifest?.isPartial);
    validation.graph.pipelineStage = isManifestPartial ? 'validated' : 'ready';
    validation.graph.readiness = evaluateKnowledgeGraphReadiness(
      validation.graph,
      params.studySet
    );
    validation.graph.crossArtifactAudit = validateCrossArtifactConsistency({
      ...params.studySet,
      knowledgeGraph: validation.graph,
    });
    validation.graph.contentFingerprint = computeKnowledgeGraphContentFingerprint(validation.graph);

    if (!isManifestPartial) {
      sharedArtifactCache.set(kgCacheDesc, validation.graph);
    }

    const cacheStats = sharedArtifactCache.getStats();
    emitTrace({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'arbitrator',
      agentRole: 'editorial_critic',
      slotIndex: auditorSlot,
      title: `Audit Final Knowledge Graph: Skor ${coverageAudit.coverageScorePercent}% (${coverageAudit.overallStatus.toUpperCase()})`,
      detail: `${coverageAudit.notes} · Strategi: ${kgBudget.strategy} · Segmen cache hit: ${chunkCacheHits}/${segments.length} (total hit: ${cacheStats.hits})`,
    });

    return validation.graph;
  } catch (err) {
    if (isAbortError(err, params.signal)) throw err;
    params.onRotationNotice?.(
      'Gagal menghasilkan Knowledge Graph via AI — mengaktifkan Knowledge Graph Cadangan Lokal.'
    );
    emitTrace({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'local_fallback',
      title: 'Knowledge Graph disusun oleh Cadangan Lokal',
      detail: 'Menyusun simpul 4-layer dan relasi prasyarat secara deterministik.',
    });
    return buildFallbackKnowledgeGraph(params.studySet);
  }
  } finally {
    endAiActivity(kgActivityId);
  }
}

export async function generateKnowledgeGraphAndMindMap(params: {
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  activityKind?: 'knowledge_graph' | 'mind_map';
}): Promise<{ knowledgeGraph: KnowledgeGraphData; mindMap: MindMapData }> {
  throwIfAborted(params.signal);
  const existingKg = params.studySet.knowledgeGraph;
  const readiness = evaluateKnowledgeGraphReadiness(existingKg, params.studySet);
  const kg =
    readiness.readinessStatus === 'ready'
      ? existingKg!
      : await generateKnowledgeGraph(params);
  return {
    knowledgeGraph: kg,
    mindMap: convertKnowledgeGraphToMindMap(kg),
  };
}

export async function generateConceptMindMap(params: {
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
}): Promise<MindMapData> {
  const { mindMap } = await generateKnowledgeGraphAndMindMap({
    ...params,
    activityKind: 'mind_map',
  });
  return mindMap;
}

export async function analyzeMistakePatterns(params: {
  studySet: StudySet;
  mistakes: MistakeRecord[];
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<WeakSpotAnalysis> {
  throwIfAborted(params.signal);
  const targetMistakes = params.mistakes.slice(0, 20);
  if (targetMistakes.length === 0) {
    throw new Error('Belum ada data soal salah untuk dianalisis.');
  }

  const explLang = params.studySet.explanationLanguage || params.studySet.language;
  const isEn = explLang === 'en';
  const langKey = isEn ? 'en' : 'id';
  const formatted = targetMistakes
    .map((m, idx) => {
      const tagsLabel =
        m.misconceptionTags && m.misconceptionTags.length > 0
          ? `\n   Detected Misconception Tags: ${m.misconceptionTags
              .map((t) => getMisconceptionLabel(t, !isEn))
              .join(', ')}`
          : '';
      return `${idx + 1}. [${m.source}] Q: ${m.question.question}\n   Chosen (Wrong): ${
        m.userAnswerSummary || formatUserAnswerSummary(m.question, langKey, m.userSelectedIndex)
      }\n   Correct: ${
        m.correctAnswerSummary || formatCorrectAnswerSummary(m.question, langKey)
      }${tagsLabel}`;
    })
    .join('\n\n');

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'high',
    temperature: 0.4,
    maxTokens: 3200,
    useJsonMode: true,
    reasoningMode: 'low',
    stream: true,
    activityKind: 'mistake_analysis',
    activityPhase: 'Menganalisis pola kesalahan belajar',
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `You are a diagnostic learning coach analyzing a student's missed questions.
${buildLanguageInstruction(
  params.studySet.language,
  params.studySet.explanationLanguage,
  params.studySet.subjectFocus
)}
Return ONLY valid JSON:
{
  "summary": "2-3 sentence diagnosis of the main conceptual gaps",
  "patterns": [
    {
      "concept": "Subtopic or principle name",
      "frequency": 2,
      "misconception": "What the student appears to be confusing",
      "recommendation": "Actionable study tip"
    }
  ]
}`,
      },
      {
        role: 'user',
        content: `Analyze these missed questions for "${params.studySet.title}":\n\n${formatted}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = parseJsonResilient<{
    summary?: string;
    patterns?: Array<{
      concept: string;
      frequency: number;
      misconception: string;
      recommendation: string;
    }>;
  }>(result.content);

  return {
    summary: parsed.summary || '',
    patterns: Array.isArray(parsed.patterns) ? parsed.patterns : [],
    generatedAt: Date.now(),
    modelId: result.modelId,
  };
}

export async function generateWeakSpotDrillQuestions(params: {
  studySet: StudySet;
  mistakes: MistakeRecord[];
  count: number;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ questions: QuestionItem[]; usedSlotIndex: number }> {
  throwIfAborted(params.signal);
  const unresolved = params.mistakes.filter((m) => !m.resolved);
  const pool = (unresolved.length > 0 ? unresolved : params.mistakes).slice(0, 12);

  if (pool.length === 0) {
    throw new Error('Tidak ada soal salah untuk dilatih ulang.');
  }

  const isEn = params.studySet.language === 'en';
  const langKey = isEn ? 'en' : 'id';
  const weakPrompt = pool
    .map(
      (m, i) =>
        `${i + 1}. Q: ${m.question.question} | Correct: ${
          m.correctAnswerSummary || formatCorrectAnswerSummary(m.question, langKey)
        } | Wrong chosen: ${
          m.userAnswerSummary || formatUserAnswerSummary(m.question, langKey, m.userSelectedIndex)
        }`
    )
    .join('\n');

  const likertLevel = params.studySet.likertLevel;
  const activeIndicators = params.studySet.enabledIndicators;
  const learnerProfile = buildLearnerAdaptiveProfile(params.studySet);
  const kgGapBlock =
    learnerProfile.rootPrerequisiteGaps && learnerProfile.rootPrerequisiteGaps.length > 0
      ? `\n\nKNOWLEDGE GRAPH PREREQUISITE GAPS DETECTED:\n${learnerProfile.rootPrerequisiteGaps
          .map(
            (g) =>
              `- Target "${g.conceptLabel}" (${g.conceptId}) -> Missing foundational prerequisite "${g.failedPrerequisiteLabel}" (${g.failedPrerequisiteId}): ${g.reason}`
          )
          .join('\n')}\nInclude scaffolded questions that rebuild the foundational prerequisite first.`
      : '';
  const kgContext =
    params.studySet.knowledgeGraph?.nodes && params.studySet.knowledgeGraph.nodes.length > 0
      ? `\n\n${buildKnowledgeGraphPromptContext(params.studySet.knowledgeGraph, {
          maxNodes: 10,
          targetConceptIds: (learnerProfile.rootPrerequisiteGaps || []).flatMap((g) => [
            g.conceptId,
            g.failedPrerequisiteId,
          ]),
          queryText: weakPrompt.slice(0, 600),
        })}`
      : '';

  const coordinator = createSlotCoordinator({
    initialSlots: refreshCooledDownSlots(params.slots),
    onSlotsChange: params.onSlotsChange,
    onSlotMutate: params.onSlotMutate,
  });
  const syncSlots = (_next: ApiKeySlot[]) => {
    if (!params.onSlotMutate) {
      params.onSlotsChange(coordinator.getSlots());
    }
  };

  const drillActivityId = beginAiActivity({
    kind: 'weak_spot_drill',
    phaseLabelId: `Menyusun ${params.count} soal latihan titik lemah`,
    phaseLabelEn: `Preparing ${params.count} weak-spot drill questions`,
    modelId: params.model,
    slotIndex: params.activeSlotIndex,
  });

  try {
    const result = await callCoarenaWithFailover({
      slots: coordinator.getSlots(),
      activeSlotIndex: params.activeSlotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      taskTier: 'high',
      temperature: 0.55,
      maxTokens: 6144,
      useJsonMode: true,
      reasoningMode: 'low',
      stream: true,
      activityKind: 'weak_spot_drill',
      activityId: drillActivityId,
      activityPhase: `Merancang ${params.count} soal titik lemah`,
      signal: params.signal,
      onSlotMutate: params.onSlotMutate,
      _slotCoordinator: coordinator,
      messages: [
        {
          role: 'system',
          content: `You are an adaptive remediation designer creating a Weak-Spot Drill.
${buildLanguageInstruction(params.studySet.language)}
Target difficulty: Likert ${likertLevel}/6.
Generate ${params.count} fresh questions targeting the misconceptions and Knowledge Graph prerequisite gaps below (keep single_choice dominant, include solutionSteps and targetConceptIds):
${SUBSTANCE_ONLY_PROMPT_RULE}
${MATH_AND_STABILO_JSON_RULES}
Return ONLY valid JSON:
{
  "questions": [
    {
      "questionType": "single_choice",
      "reasoningScratchpad": "Brief verification of the exact correct option",
      "question": "Question text...",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctIndex": 0,
      "targetConceptIds": ["kg_c_..."],
      "solutionSteps": ["Langkah 1: ...", "Langkah 2: ..."],
      "explanationBullets": ["Point 1", "Point 2"],
      "glossaryTerms": [{ "term": "keyword", "definition": "definition" }],
      "appliedIndicators": ["bloom_depth", "plausible_distractors"]
    }
  ]
}`,
        },
        {
          role: 'user',
          content: `Study Topic: ${formatSourceLabelForPrompt(params.studySet.title)}\n\nMissed Questions to Drill:\n${weakPrompt}${kgGapBlock}${kgContext}`,
        },
      ],
      onSlotsChange: syncSlots,
      onActiveSlotChange: params.onActiveSlotChange,
      onRotationNotice: params.onRotationNotice,
    });

    throwIfAborted(params.signal);

    const knownFilenames = getKnownMaterialFilenames(params.studySet.materials);
    const rawQuestions = parseQuestionsWithSalvage(result.content);
    const normalized = normalizeAiQuestionList({
      rawList: rawQuestions,
      studySet: params.studySet,
      likertLevel,
      activeIndicators,
      targetItems: [],
      requestId: result.requestId,
      usedSlotIndex: result.usedSlotIndex,
      modelId: result.modelId,
      modelThinking: result.thinking,
    })
      .map((q) => sanitizeAndLintQuestion({ ...q, isRemedial: true }, { knownFilenames }))
      .filter((r) => r.criticalDefects.length === 0)
      .map((r) => r.question);

    if (normalized.length === 0) {
      throw new Error('Gagal membangkitkan soal Weak-Spot Drill.');
    }

    const liveSlots = coordinator.getSlots();
    const roleMap = resolveSixRoleAssignments(
      liveSlots,
      params.activeSlotIndex,
      params.model,
      params.slotModelOverrides
    );
    const drillContext = `${buildMaterialContext(params.studySet)}\n\nMISTAKES TARGETED:\n${weakPrompt}`;

    const auditRes = await auditQuestionsWithSixAgentCouncil({
      studySet: params.studySet,
      candidates: normalized,
      context: drillContext,
      likertLevel,
      liveSlots,
      roleMap,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      labelPrefix: 'Weak-Spot Drill',
      signal: params.signal,
      coordinator,
      syncSlots,
      onRotationNotice: params.onRotationNotice,
      activityKind: 'weak_spot_drill',
      activityId: drillActivityId,
    });

    const rejectedIds = new Set(auditRes.rejectedQuestions.map((rq) => rq.id));
    const safeNormalized = normalized.filter((q) => !rejectedIds.has(q.id));
    const finalDrill =
      auditRes.auditedQuestions.length > 0
        ? auditRes.auditedQuestions.map((q) => ({ ...q, isRemedial: true }))
        : safeNormalized.map((q) => ({
            ...q,
            isRemedial: true,
            auditSummary: normalizeAuditSummary({
              ...(q.auditSummary || {}),
              arbitratorDecision: 'unverified',
              arbitratorNote: 'Soal remedial Weak-Spot Drill (audit belum selesai).',
            }),
          }));

    return { questions: finalDrill, usedSlotIndex: result.usedSlotIndex };
  } finally {
    endAiActivity(drillActivityId);
  }
}

export async function extractImageTextWithVision(params: {
  imageDataUrl: string;
  filename: string;
  language: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<string> {
  throwIfAborted(params.signal);
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'medium',
    temperature: 0.2,
    maxTokens: 2000,
    reasoningMode: 'disabled',
    activityKind: 'vision',
    activityPhase: `Mengekstrak teks gambar (${params.filename})`,
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `Extract all readable text, labels, formulas, and key educational concepts from the uploaded study image cleanly so it can be used as study notes.
${buildLanguageInstruction(params.language)}
IGNORE non-substantive slide chrome: logos (e.g. corner university/company logos), watermarks, lecturer/teacher/presenter names, NIP/NIM, university/school/faculty header & footer banners, course codes, semester/academic year, filenames, emails, copyright notices, page numbers, and "Terima Kasih / Q&A" filler. If the image is purely a cover slide with no teaching content, return only the concise subject topic heading (or empty string).`,
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Transcribe and structure ONLY the educational substance in this uploaded study image ("${formatSourceLabelForPrompt(params.filename)}").`,
          },
          {
            type: 'image_url',
            image_url: { url: params.imageDataUrl },
          },
        ],
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  return sanitizeMaterialForSubstance(result.content);
}

export async function analyzePdfPageWithVision(params: {
  imageDataUrl: string;
  filename: string;
  pageNumber: number;
  totalPages: number;
  selectableTextHint?: string;
  detectedSignals: string[];
  language: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{
  transcribedText: string;
  scribbleTranscript: string;
  aiSummaryNote: string;
}> {
  throwIfAborted(params.signal);
  const hintSnippet = params.selectableTextHint?.trim()
    ? params.selectableTextHint.trim().slice(0, 1800)
    : '(Tidak ada lapisan teks terdeteksi atau sangat minim)';

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'medium',
    temperature: 0.2,
    maxTokens: 2200,
    useJsonMode: true,
    reasoningMode: 'disabled',
    activityKind: 'vision',
    activityPhase: `Membaca PDF Hal. ${params.pageNumber}/${params.totalPages}`,
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `You are an expert Academic Document Vision Reader & Note Organizer analyzing Page ${params.pageNumber} of ${params.totalPages} (topic reference: "${formatSourceLabelForPrompt(params.filename)}").
${buildLanguageInstruction(params.language)}
${VISION_SUBSTANCE_ONLY_RULE}${
          params.totalPages > 1 && (params.pageNumber === 1 || params.pageNumber === params.totalPages)
            ? `\nNOTE: This is a boundary page (page ${params.pageNumber} of ${params.totalPages}), which is frequently a cover/title slide or closing "Terima Kasih" slide. If it only holds title, logo, lecturer name, institution, date, or thank-you text, mark "isCoverOrMetaOnly": true and return empty strings.`
            : ''
        }
${MATH_AND_STABILO_JSON_RULES}
Return ONLY valid JSON:
{
  "isCoverOrMetaOnly": false,
  "transcribedText": "Complete readable transcript of printed educational text + structured formulas/tables on this page (place formulas on separate $$...$$ lines; empty string if cover/meta-only)",
  "scribbleTranscript": "Specific transcription of handwritten study notes, arrows, margin annotations, underlines, or diagram callouts (empty string if none exist)",
  "aiSummaryNote": "Clean bulleted/structured AI study note synthesizing every crucial academic substance on this page with ==yellow stabilo highlights== on key takeaways and $$...$$ on dedicated lines (empty string if cover/meta-only)"
}`,
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Signals detected on Page ${params.pageNumber}: ${params.detectedSignals.join(', ') || 'Scanned/visual page'}.
PDF text-layer hint:
${hintSnippet}`,
          },
          {
            type: 'image_url',
            image_url: { url: params.imageDataUrl },
          },
        ],
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  try {
    const parsed = parseJsonResilient<{
      isCoverOrMetaOnly?: boolean;
      transcribedText?: string;
      scribbleTranscript?: string;
      aiSummaryNote?: string;
    }>(result.content);
    if (parsed.isCoverOrMetaOnly === true) {
      return {
        transcribedText: '',
        scribbleTranscript: '',
        aiSummaryNote: '',
      };
    }
    const hintTrimmed = params.selectableTextHint?.trim() || '';
    const rawTranscribed =
      typeof parsed.transcribedText === 'string' && parsed.transcribedText.trim().length > 0
        ? parsed.transcribedText
        : hintTrimmed;
    return {
      transcribedText: sanitizeMaterialForSubstance(rawTranscribed),
      scribbleTranscript: String(parsed.scribbleTranscript || '').trim(),
      aiSummaryNote: sanitizeMaterialForSubstance(
        String(parsed.aiSummaryNote || rawTranscribed || '').trim()
      ),
    };
  } catch {
    const raw = result.content.trim();
    return {
      transcribedText: sanitizeMaterialForSubstance(raw || params.selectableTextHint?.trim() || ''),
      scribbleTranscript: '',
      aiSummaryNote: sanitizeMaterialForSubstance(raw),
    };
  }
}

export async function summarizeDigitalPdfPagesBatch(params: {
  filename: string;
  pages: Array<{ pageNumber: number; text: string }>;
  language: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<Record<number, string>> {
  throwIfAborted(params.signal);
  if (params.pages.length === 0) return {};

  const inputBlocks = params.pages
    .map((p) => `--- HALAMAN ${p.pageNumber} ---\n${sanitizeMaterialForSubstance(p.text).slice(0, 3200)}`)
    .join('\n\n');

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'low',
    temperature: 0.25,
    maxTokens: 2200,
    useJsonMode: true,
    reasoningMode: 'disabled',
    activityKind: 'vision',
    activityPhase: `Meringkas ${params.pages.length} halaman PDF`,
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `You are an Academic Note Organizer creating concise, zero-omission per-page study notes (topic reference: "${formatSourceLabelForPrompt(params.filename)}").
${buildLanguageInstruction(params.language)}
Exclude non-substantive metadata from notes (lecturer/author names, NIP/NIM, university/school/faculty headers, logos, course codes, semester, filenames, copyright footers, and cover/thank-you filler). For a pure cover/title or thank-you page with no academic content, return an empty string "".
${MATH_AND_STABILO_JSON_RULES}
Return ONLY valid JSON:
{
  "notes": [
    { "pageNumber": 1, "aiSummaryNote": "Structured key concepts with ==yellow stabilo highlights== & formulas on dedicated $$...$$ lines from page 1..." }
  ]
}`,
      },
      {
        role: 'user',
        content: inputBlocks,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const out: Record<number, string> = {};
  try {
    const parsed = parseJsonResilient<{
      notes?: Array<{ pageNumber: number; aiSummaryNote: string }>;
    }>(result.content);
    if (Array.isArray(parsed.notes)) {
      for (const item of parsed.notes) {
        if (typeof item?.pageNumber === 'number' && item?.aiSummaryNote) {
          out[item.pageNumber] = String(item.aiSummaryNote).trim();
        }
      }
    }
  } catch {
    const salvaged = salvageArrayItems<{ pageNumber?: number; aiSummaryNote?: string }>(
      result.content,
      'notes'
    );
    for (const item of salvaged) {
      if (typeof item?.pageNumber === 'number' && item?.aiSummaryNote) {
        out[item.pageNumber] = String(item.aiSummaryNote).trim();
      }
    }
  }
  return out;
}

export async function startFeynmanChallenge(params: {
  studySet: StudySet;
  topicTitle: string;
  conceptContext?: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ promptQuestion: string; requestId: string }> {
  throwIfAborted(params.signal);
  const isEn = params.studySet.language === 'en';
  const hasKey = params.slots.some(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
  );

  if (!hasKey) {
    return {
      promptQuestion: isEn
        ? `Hey! Pretend I'm a total beginner—explain "${params.topicTitle}" to me in your own simple words and give one everyday analogy. Don't just quote a formula!`
        : `Hei, aku masih bingung nih soal "${params.topicTitle}". Coba jelaskan ke aku dengan kata-katamu sendiri dan analogi sederhana—kenapa konsep itu bekerja seperti itu, bukan sekadar definisi hafalan?`,
      requestId: '',
    };
  }

  const personaRule = `You are acting as a CURIOUS, CRITICAL BEGINNER STUDENT ("Siswa Pemula yang Kritis") who learns best via the Feynman Technique.`;

  const materialSnippet = buildMaterialContext(params.studySet).slice(0, 4000);
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'medium',
    temperature: 0.65,
    maxTokens: 2000,
    reasoningMode: 'low',
    stream: true,
    activityKind: 'feynman',
    activityPhase: `Memulai sesi Feynman (${params.topicTitle})`,
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `${personaRule}
${buildLanguageInstruction(params.studySet.language, params.studySet.explanationLanguage)}
Ask ONE crisp, engaging "Why / How" beginner question (2-3 sentences max) inviting the user to explain the core mechanism of the concept in plain, intuitive words and an everyday analogy—explicitly nudging them NOT to rely on rote formulas alone.`,
      },
      {
        role: 'user',
        content: `Topic: ${params.topicTitle}\n${
          params.conceptContext ? `Concept Context:\n${params.conceptContext.slice(0, 1800)}\n` : ''
        }\nStudy Material Snippet:\n${materialSnippet}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  return {
    promptQuestion: result.content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim(),
    requestId: result.requestId,
  };
}

export async function evaluateFeynmanExplanation(params: {
  studySet: StudySet;
  topicTitle: string;
  conceptContext?: string;
  history: FeynmanTurn[];
  userExplanation: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotMutate?: SlotMutateFn;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{
  reply: string;
  evaluation: FeynmanEvaluation;
  requestId: string;
}> {
  throwIfAborted(params.signal);
  const personaHint = `Respond in the voice of a Curious Critical Beginner Student ("Siswa Pemula yang Kritis") probing the user's explanation gently but incisively.`;

  const historyText = params.history
    .slice(-8)
    .map((t) => `${t.role === 'ai' ? 'Beginner' : 'Teacher(User)'}: ${t.content}`)
    .join('\n');

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    taskTier: 'high',
    temperature: 0.4,
    maxTokens: 4200,
    useJsonMode: true,
    reasoningMode: 'low',
    stream: true,
    activityKind: 'feynman',
    activityPhase: `Mengevaluasi penjelasan Feynman (${params.topicTitle})`,
    signal: params.signal,
    onSlotMutate: params.onSlotMutate,
    messages: [
      {
        role: 'system',
        content: `You evaluate a user's Feynman Technique explanation. ${personaHint}
${buildLanguageInstruction(params.studySet.language, params.studySet.explanationLanguage)}
${MATH_AND_STABILO_JSON_RULES}
Analyze the explanation across 3 traps:
1. "memorized_only": User only states formulas/buzzwords without explaining the causal mechanism.
2. "logic_leap": User skips an essential intermediate causal step ("A happens, therefore C happens" without B).
3. "analogy_flaw": User gives a misleading analogy that breaks down on key mechanics.
4. "needs_depth": Too brief/vague (< 15 words or surface level).
5. "mastered": Clear intuitive mechanism + sound logic + solid analogy/example.

Return ONLY valid JSON:
{
  "reply": "Conversational 2-4 sentence reaction praising what clicked, calling out any gap/analogy issue clearly, and ending with your follow-up probe question.",
  "scoreClarity": 4,
  "scoreLogic": 3,
  "scoreAnalogy": 4,
  "isMastered": false,
  "statusLabel": "logic_leap",
  "detectedIssues": ["Specific logic leap or formula-only issue found"],
  "praise": "One specific thing explained well",
  "analogyFeedback": "Comment on their analogy (or prompt them for one if missing)",
  "nextProbeQuestion": "One sharp beginner follow-up question targeting the weakest gap (or an edge-case stress test if mastered)"
}`,
      },
      {
        role: 'user',
        content: `Topic: ${params.topicTitle}
${params.conceptContext ? `Reference Concept:\n${params.conceptContext.slice(0, 1800)}\n` : ''}
Reference Material Context:
${buildMaterialContext(params.studySet).slice(0, 5000)}

Conversation So Far:
${historyText || '(First explanation)'}

User's Explanation:
"${params.userExplanation}"`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = parseJsonResilient<{
    reply?: string;
    scoreClarity?: number;
    scoreLogic?: number;
    scoreAnalogy?: number;
    isMastered?: boolean;
    statusLabel?: FeynmanDiagnosisStatus;
    detectedIssues?: unknown[];
    praise?: string;
    analogyFeedback?: string;
    nextProbeQuestion?: string;
  }>(result.content);

  const clampScore = (n: unknown) => {
    const val = Math.round(Number(n));
    return Number.isFinite(val) ? Math.min(5, Math.max(1, val)) : 3;
  };

  const validStatuses = new Set<FeynmanDiagnosisStatus>([
    'needs_depth',
    'logic_leap',
    'memorized_only',
    'analogy_flaw',
    'mastered',
  ]);
  const statusLabel: FeynmanDiagnosisStatus =
    parsed.statusLabel && validStatuses.has(parsed.statusLabel)
      ? parsed.statusLabel
      : parsed.isMastered
      ? 'mastered'
      : 'needs_depth';

  const evaluation: FeynmanEvaluation = {
    scoreClarity: clampScore(parsed.scoreClarity),
    scoreLogic: clampScore(parsed.scoreLogic),
    scoreAnalogy: clampScore(parsed.scoreAnalogy),
    isMastered: Boolean(parsed.isMastered || statusLabel === 'mastered'),
    statusLabel,
    detectedIssues: Array.isArray(parsed.detectedIssues)
      ? parsed.detectedIssues.map((x) => String(x ?? '').trim()).filter(Boolean)
      : [],
    praise: String(parsed.praise || '').trim(),
    analogyFeedback: parsed.analogyFeedback ? String(parsed.analogyFeedback).trim() : undefined,
    nextProbeQuestion: String(parsed.nextProbeQuestion || '').trim(),
  };

  const replyText =
    String(parsed.reply || '').trim() ||
    [evaluation.praise, evaluation.nextProbeQuestion].filter(Boolean).join('\n\n');

  return {
    reply: replyText,
    evaluation,
    requestId: result.requestId,
  };
}


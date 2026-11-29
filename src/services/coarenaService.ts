import {
  ActivePassiveRewriteConfig,
  ApiKeySlot,
  CategoricalMatrixConfig,
  CoarenaModel,
  EnglishSkillKind,
  ErrorCorrectionConfig,
  FeynmanDiagnosisStatus,
  FeynmanEvaluation,
  FeynmanTurn,
  FlashcardItem,
  GenerationTraceEvent,
  LikertLevel,
  MindMapData,
  MistakeRecord,
  MochiChatMessage,
  QuestionAuditSummary,
  QuestionItem,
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
import { resolveSixRoleAssignments, SIX_AGENT_ROLES } from '../constants/agentRoles';
import { buildHumanScreenPreview, sanitizeAndLintQuestion } from '../utils/questionLayoutLinter';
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
  formatCorrectAnswerSummary,
  formatUserAnswerSummary,
  shuffleStringArrayDeterministic,
} from '../utils/questionHelpers';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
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
  isJsonModeKnownUnsupported,
  markModelJsonModeUnsupported,
  rankHealthySlots,
  recordSlotModelCall,
} from '../utils/modelHealth';
import { filterSemanticDuplicates } from '../utils/questionDedupe';
import { computeMaterialFingerprint } from '../utils/storage';

const SLOT_COOLDOWN_MS = 45_000;

const MATH_AND_STABILO_JSON_RULES = `FORMATTING RULES FOR READABILITY, MATH & KEY HIGHLIGHTS:
1. DESMOS-STYLE LATEX MATH: Write every formula, fraction, root, limit, integral, exponent, or derivative in clean LaTeX (e.g., \\\\frac{a}{b}, \\\\sqrt{x}, \\\\lim_{x \\\\to c}, x^{n-1}). Never write raw Unicode superscripts (xⁿ) or flat slash fractions ((f'g-g'f)/g²) when LaTeX is clearer.
2. DEDICATED LINE FOR INTRODUCED FORMULAS: Whenever introducing a rule, equation, or formula, place it on its OWN separate line wrapped in $$...$$ (preceded and followed by \\n), NEVER crammed inline between prose sentences (e.g., "...ditulis:\\n$$\\\\lim_{x \\\\to c} f(x) = L$$\\n"). Only short atomic variables/notations ($x$, $c$, $f(x)$, $x = c$) stay inline with single $...$.
3. YELLOW STABILO HIGHLIGHT (==...==): Mark 1–3 concise, high-impact key concepts, rules, conditions, or takeaways per explanation/section using ==teks penting== so learners immediately see the core point. Never wrap whole paragraphs or $$...$$ blocks in ==...==.`;

const MATH_AND_STABILO_TEXT_RULES = `FORMATTING RULES FOR READABILITY, MATH & KEY HIGHLIGHTS:
1. DESMOS-STYLE LATEX MATH: Write every formula, fraction, root, limit, integral, exponent, or derivative in clean LaTeX (e.g., \\frac{a}{b}, \\sqrt{x}, \\lim_{x \\to c}, x^{n-1}).
2. DEDICATED LINE FOR INTRODUCED FORMULAS: Always place introduced formulas or equations on their OWN separate line wrapped in $$...$$ (with blank lines or newlines around them), NEVER crammed mid-sentence surrounded by text. Keep only atomic inline variables ($x$, $f(x)$, $x = c$) inside single $...$.
3. YELLOW STABILO HIGHLIGHT (==...==): Wrap 1–3 crucial definitions, rules, or takeaways in ==key phrase== to act as a yellow stabilo highlighter for fast comprehension.`;

export interface ChatMessagePayload {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

interface FailoverCallOptions {
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  allowModelFallback?: boolean;
  preferLightweightFallback?: boolean;
  messages: ChatMessagePayload[];
  temperature?: number;
  maxTokens?: number;
  useJsonMode?: boolean;
  stream?: boolean;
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
}

function isQuotaOrAuthFailure(status: number, errorMsg: string): 'exhausted' | 'invalid' | null {
  const lower = errorMsg.toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('invalid api key') ||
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
  return override || defaultModel;
}

export async function fetchCoarenaModels(
  slots: ApiKeySlot[],
  activeSlotIndex: number
): Promise<CoarenaModel[]> {
  const candidateSlot =
    slots.find((s) => s.slotIndex === activeSlotIndex && s.apiKey.trim()) ||
    slots.find((s) => s.apiKey.trim() && s.status !== 'invalid');

  const headers: Record<string, string> = {};
  if (candidateSlot?.apiKey.trim()) {
    headers['x-coarena-key'] = candidateSlot.apiKey.trim();
  }

  const res = await fetch('/api/coarena/models', { headers });
  const parsed = await parseJsonResponseSafe<
    | {
        data?: CoarenaModel[];
        error?: { message?: string };
      }
    | CoarenaModel[]
  >(res);

  if (parsed.isHtml) {
    throw new Error(formatHtmlBackendError('/api/coarena/models', parsed.status));
  }

  if (!parsed.ok || !parsed.data) {
    const errObj = !Array.isArray(parsed.data) ? parsed.data?.error : undefined;
    throw new Error(errObj?.message || `Gagal memuat daftar model (${res.status})`);
  }

  const data = parsed.data;
  const list: CoarenaModel[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.data)
    ? data.data
    : [];

  return list
    .filter((m) => m && typeof m.id === 'string')
    .sort((a, b) => a.id.localeCompare(b.id));
}

function makeTraceId(prefix = 'tr'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

async function readSseChatResponse(params: {
  response: Response;
  slotIndex: number;
  modelId: string;
  onStreamUpdate?: FailoverCallOptions['onStreamUpdate'];
}): Promise<{ content: string; reasoning: string; requestId: string }> {
  if (!params.response.body) {
    throw new Error('Streaming response body tidak tersedia.');
  }

  const reader = params.response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let reasoning = '';
  let requestId = '';
  let lastNotifyAt = 0;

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

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':') || line.startsWith('event:')) continue;
      if (!line.startsWith('data:')) continue;
      const payloadStr = line.slice(5).trim();
      if (!payloadStr || payloadStr === '[DONE]') continue;

      try {
        const parsed = JSON.parse(payloadStr) as {
          coarenaRequestId?: string;
          id?: string;
          message?: string;
          error?: { message?: string };
          choices?: Array<{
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
        if (parsed.coarenaRequestId && !requestId) {
          requestId = parsed.coarenaRequestId;
        }
        if (parsed.id && !requestId) {
          requestId = parsed.id;
        }

        const choice = parsed.choices?.[0];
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
        if (err instanceof Error && !err.message.includes('JSON')) {
          throw err;
        }
        // Ignore partial non-JSON SSE control frames
      }
    }
  }

  notifyIfReady(true);
  return { content, reasoning, requestId };
}

export async function callCoarenaWithFailover({
  slots,
  activeSlotIndex,
  model,
  slotModelOverrides,
  availableModels,
  allowModelFallback = false,
  preferLightweightFallback = false,
  messages,
  temperature = 0.7,
  maxTokens = 2600,
  useJsonMode = false,
  stream = false,
  onStreamUpdate,
  onTraceEvent,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
}: FailoverCallOptions): Promise<CoarenaCallResult> {
  const refreshedSlots = refreshCooledDownSlots(slots);
  const configured = refreshedSlots.filter((s) => s.apiKey.trim().length > 0);
  if (configured.length === 0) {
    throw new Error(
      'Belum ada API key Coarena yang diisi. Buka pengaturan API Keys (maks. 6 key) untuk menambahkan minimal 1 key.'
    );
  }

  // Rank healthy slots favoring preferred slot first, then best health/speed score
  let ordered = rankHealthySlots(
    refreshedSlots,
    activeSlotIndex,
    model,
    slotModelOverrides
  );

  // Soft recovery: if all non-invalid keys are currently in cooldown, try the oldest-cooldown slots
  if (ordered.length === 0) {
    const cooldownCandidates = refreshedSlots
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
      'Semua API key Coarena berstatus Tidak Valid (401/403). Periksa atau perbarui API key di pengaturan.'
    );
  }

  // Build model fallback chain (primary + diverse healthy backup models)
  const modelChain = allowModelFallback
    ? getModelFallbackChain({
        primaryModel: model,
        availableModels,
        slotModelOverrides,
        preferLightweight: preferLightweightFallback,
      })
    : [model];

  let workingSlots = refreshedSlots.map((s) => ({ ...s }));
  let lastErrorMessage = 'Permintaan gagal pada Coarena API.';

  for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
    const currentBaseModel = modelChain[mIdx];
    const isFallbackModelPass = mIdx > 0;

    if (isFallbackModelPass) {
      onRotationNotice?.(
        `Model utama gagal merespons — beralih ke model cadangan: ${currentBaseModel}`
      );
      onTraceEvent?.({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'model_fallback',
        modelId: currentBaseModel,
        title: `Fallback lintas model → ${currentBaseModel}`,
        detail: `Model sebelumnya gagal/timeout di slot yang dicoba; beralih ke model cadangan.`,
      });
    }

    for (let i = 0; i < ordered.length; i++) {
      const candidate = ordered[i];
      // On primary pass, honor per-slot override; on fallback model pass, force the backup model
      const effectiveModel = isFallbackModelPass
        ? currentBaseModel
        : resolveModelForSlot(candidate.slotIndex, currentBaseModel, slotModelOverrides);

      // Skip if this slot was just marked invalid earlier in loop
      const latestSlotState = workingSlots.find((s) => s.slotIndex === candidate.slotIndex);
      if (latestSlotState?.status === 'invalid') continue;

      workingSlots = workingSlots.map((s) =>
        s.slotIndex === candidate.slotIndex
          ? { ...s, status: 'active', cooldownUntil: undefined }
          : s.status === 'active'
          ? { ...s, status: s.apiKey.trim() ? 'ready' : 'empty' }
          : s
      );
      onSlotsChange(workingSlots);
      onActiveSlotChange(candidate.slotIndex);

      const shouldSendJsonFormat = useJsonMode && !isJsonModeKnownUnsupported(effectiveModel);
      const startedAt = Date.now();

      try {
        const endpoint = stream ? '/api/coarena/chat/stream' : '/api/coarena/chat';
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-coarena-key': candidate.apiKey.trim(),
          },
          body: JSON.stringify({
            model: effectiveModel,
            messages,
            temperature,
            max_tokens: maxTokens,
            ...(shouldSendJsonFormat ? { response_format: { type: 'json_object' } } : {}),
          }),
        });

        const latencyMs = Date.now() - startedAt;
        const respContentType = (response.headers.get('content-type') || '').toLowerCase();

        // Streaming SSE branch
        if (stream && response.ok && respContentType.includes('text/event-stream')) {
          const sseRes = await readSseChatResponse({
            response,
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            onStreamUpdate,
          });
          const totalLatency = Date.now() - startedAt;

          if (!sseRes.content.trim()) {
            lastErrorMessage = 'Model mengembalikan respons stream kosong.';
            recordSlotModelCall({
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              ok: false,
              latencyMs: totalLatency,
            });
            continue;
          }

          const thinking = extractThinkingFromRaw(sseRes.content, sseRes.reasoning);
          recordSlotModelCall({
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            ok: true,
            latencyMs: totalLatency,
          });

          workingSlots = workingSlots.map((s) =>
            s.slotIndex === candidate.slotIndex
              ? {
                  ...s,
                  status: 'active',
                  lastError: undefined,
                  cooldownUntil: undefined,
                  lastUsedAt: Date.now(),
                  requestCount: (s.requestCount || 0) + 1,
                }
              : s
          );
          onSlotsChange(workingSlots);

          return {
            content: sseRes.content,
            thinking,
            requestId: sseRes.requestId,
            usedSlotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            latencyMs: totalLatency,
          };
        }

        // Standard JSON response (or error JSON from /stream before headers sent)
        const parsed = await parseJsonResponseSafe<{
          choices?: Array<{
            message?: {
              content?: string;
              reasoning_content?: string;
              reasoning?: string;
            };
            finish_reason?: string;
          }>;
          coarenaRequestId?: string;
          id?: string;
          error?: { message?: string };
        }>(response);

        if (parsed.isHtml) {
          throw new Error(formatHtmlBackendError(endpoint, parsed.status));
        }

        const data = parsed.data;

        if (parsed.ok && data) {
          const msgObj = data?.choices?.[0]?.message;
          const content = msgObj?.content;
          const extraReasoning =
            typeof msgObj?.reasoning_content === 'string'
              ? msgObj.reasoning_content
              : typeof msgObj?.reasoning === 'string'
              ? msgObj.reasoning
              : undefined;

          if (typeof content !== 'string' || !content.trim()) {
            lastErrorMessage = 'Model mengembalikan respons kosong.';
            recordSlotModelCall({
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              ok: false,
              latencyMs,
            });
            if (i < ordered.length - 1) {
              const nextCandidate = ordered[i + 1];
              onRotationNotice?.(
                `Slot ${candidate.slotIndex} mengembalikan respons kosong -> beralih ke Slot ${nextCandidate.slotIndex}`
              );
              continue;
            }
            break; // Try next fallback model if available
          }

          const thinking = extractThinkingFromRaw(content, extraReasoning);
          if (thinking && onStreamUpdate) {
            onStreamUpdate({
              thinkingText: thinking,
              contentPreview: content.slice(-300),
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
            });
          }

          recordSlotModelCall({
            slotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            ok: true,
            latencyMs,
          });

          const requestId = data?.coarenaRequestId || data?.id || '';

          workingSlots = workingSlots.map((s) =>
            s.slotIndex === candidate.slotIndex
              ? {
                  ...s,
                  status: 'active',
                  lastError: undefined,
                  cooldownUntil: undefined,
                  lastUsedAt: Date.now(),
                  requestCount: (s.requestCount || 0) + 1,
                }
              : s
          );
          onSlotsChange(workingSlots);

          return {
            content,
            thinking,
            requestId,
            usedSlotIndex: candidate.slotIndex,
            modelId: effectiveModel,
            latencyMs,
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

        onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'error',
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          title: `Slot ${candidate.slotIndex} (${effectiveModel}) HTTP ${response.status}`,
          detail: errMsg.slice(0, 220),
          latencyMs,
        });

        if (failureKind) {
          workingSlots = workingSlots.map((s) =>
            s.slotIndex === candidate.slotIndex
              ? {
                  ...s,
                  status: failureKind,
                  lastError: errMsg,
                  lastUsedAt: Date.now(),
                  cooldownUntil:
                    failureKind === 'exhausted' ? Date.now() + SLOT_COOLDOWN_MS : undefined,
                }
              : s
          );
          onSlotsChange(workingSlots);

          const nextCandidate = ordered[i + 1];
          if (nextCandidate && onRotationNotice) {
            onRotationNotice(
              `Slot ${candidate.slotIndex} (${candidate.label}) ${
                failureKind === 'invalid' ? 'tidak valid' : 'limit/timeout'
              } -> otomatis beralih ke Slot ${nextCandidate.slotIndex} (${nextCandidate.label})`
            );
          }
          continue;
        }

        // Model-specific 400/404/422 error -> rotate slot
        if (i < ordered.length - 1) {
          const nextCandidate = ordered[i + 1];
          onRotationNotice?.(
            `Slot ${candidate.slotIndex} (${effectiveModel}) error: ${errMsg} -> mencoba Slot ${nextCandidate.slotIndex}`
          );
          continue;
        }
      } catch (err) {
        const latencyMs = Date.now() - startedAt;
        const msg = err instanceof Error ? err.message : 'Network error';
        lastErrorMessage = msg;

        recordSlotModelCall({
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          ok: false,
          latencyMs,
        });

        if (msg.includes('mengembalikan halaman HTML bukan JSON')) {
          throw err instanceof Error ? err : new Error(msg);
        }

        workingSlots = workingSlots.map((s) =>
          s.slotIndex === candidate.slotIndex
            ? {
                ...s,
                status: 'exhausted',
                lastError: msg,
                lastUsedAt: Date.now(),
                cooldownUntil: Date.now() + SLOT_COOLDOWN_MS,
              }
            : s
        );
        onSlotsChange(workingSlots);

        if (i < ordered.length - 1) {
          const nextCandidate = ordered[i + 1];
          if (onRotationNotice) {
            onRotationNotice(
              `Slot ${candidate.slotIndex} gagal (${msg}) -> beralih ke Slot ${nextCandidate.slotIndex}`
            );
          }
          continue;
        }
      }
    }
  }

  throw new Error(`Semua key/model cadangan gagal. Error terakhir: ${lastErrorMessage}`);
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
    return { ok: false, error: 'Tidak ada API key aktif untuk mengirim feedback ke Coarena.' };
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<T | null> {
  const refreshed = refreshCooledDownSlots(params.slots);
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
      temperature: 0.1,
      maxTokens: params.maxTokens ?? 3200,
      useJsonMode: true,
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
  } catch {
    return null;
  }
}

function buildMaterialContext(studySet: StudySet): string {
  const parts: string[] = [];
  if (studySet.title.trim()) {
    parts.push(`Judul Study Set: ${studySet.title}`);
  }
  if (studySet.promptTopic.trim()) {
    parts.push(`Fokus Topik/Prompt Pengguna: ${studySet.promptTopic}`);
  }
  if (studySet.materials.length > 0) {
    const joined = studySet.materials
      .map((m, idx) => `[Materi ${idx + 1}: ${m.title} (${m.sourceType})]\n${m.content}`)
      .join('\n\n---\n\n');
    parts.push(joined.slice(0, 26000));
  }
  return parts.join('\n\n');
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

function splitMaterialIntoSearchableChunks(
  studySet: StudySet,
  chunkSize = 1400
): Array<{ label: string; text: string }> {
  const chunks: Array<{ label: string; text: string }> = [];
  for (const m of studySet.materials) {
    const content = (m.content || '').trim();
    if (!content) continue;
    const pageBlocks = content.split(/(?====\s*HALAMAN\s+\d+)/i);
    for (const block of pageBlocks) {
      if (block.length <= chunkSize) {
        chunks.push({ label: m.title, text: block.trim() });
      } else {
        for (let offset = 0; offset < block.length; offset += chunkSize - 150) {
          chunks.push({
            label: m.title,
            text: block.slice(offset, offset + chunkSize).trim(),
          });
        }
      }
    }
  }
  return chunks;
}

function retrieveMaterialContextForChecklist(
  studySet: StudySet,
  targetItems: StudyGuideChecklistItem[]
): string {
  const headerParts: string[] = [];
  if (studySet.title.trim()) headerParts.push(`Judul Study Set: ${studySet.title}`);
  if (studySet.promptTopic.trim()) headerParts.push(`Fokus Topik/Prompt: ${studySet.promptTopic}`);

  if (targetItems.length === 0 || studySet.materials.length === 0) {
    return buildMaterialContext(studySet);
  }

  const allChunks = splitMaterialIntoSearchableChunks(studySet, 1500);
  if (allChunks.length === 0) {
    return buildMaterialContext(studySet);
  }

  const terms = new Set<string>();
  for (const item of targetItems) {
    for (const raw of [
      item.sectionTitle,
      item.topic,
      ...item.keyConcepts,
      ...item.sourceKeywords,
    ]) {
      for (const word of raw.toLowerCase().split(/[\s,;:/()[\]-]+/)) {
        if (word.length >= 3) terms.add(word);
      }
    }
  }

  const scored = allChunks.map((chunk, idx) => {
    const lower = chunk.text.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (lower.includes(t)) score += 1;
    }
    return { idx, chunk, score };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const selectedTexts: string[] = [];
  let charBudget = 0;
  for (const entry of scored) {
    if (charBudget >= 17500) break;
    const formatted = `[Sumber: ${entry.chunk.label}]\n${entry.chunk.text}`;
    selectedTexts.push(formatted);
    charBudget += formatted.length;
  }

  const sectionRefs = Array.from(new Set(targetItems.map((t) => t.sectionIndex)))
    .map((secIdx) => {
      const sec = studySet.studyGuide?.sections?.[secIdx];
      if (!sec) return '';
      return `[Acuan Study Guide Bagian ${secIdx + 1}: ${sec.title}]\n${sec.summary}\nPoin: ${sec.keyPoints.join(' | ')}`;
    })
    .filter(Boolean)
    .join('\n\n');

  return [
    ...headerParts,
    sectionRefs ? `ACUAN STUDY GUIDE TERKAIT:\n${sectionRefs}` : '',
    `CUPLIKAN MATERI RELEVAN:\n${selectedTexts.join('\n\n---\n\n')}`,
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
  chemistrySpec?: ChemistryScenarioSpec | null;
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
  sourcePageNumber?: number;
  sourceExcerpt?: string;
}

function normalizeAiQuestionList(params: {
  rawList: RawAiQuestion[];
  studySet: StudySet;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  targetItems: StudyGuideChecklistItem[];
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

    const validGraph =
      raw.visualGraph &&
      typeof raw.visualGraph === 'object' &&
      raw.visualGraph.title &&
      (Array.isArray(raw.visualGraph.functions) || Array.isArray(raw.visualGraph.series))
        ? raw.visualGraph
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
      sourcePageNumber:
        typeof raw.sourcePageNumber === 'number' && raw.sourcePageNumber >= 1
          ? Math.round(raw.sourcePageNumber)
          : undefined,
      sourceExcerpt:
        typeof raw.sourceExcerpt === 'string' && raw.sourceExcerpt.trim()
          ? raw.sourceExcerpt.trim().slice(0, 260)
          : undefined,
      sourceMaterialId:
        params.studySet.materials.length === 1
          ? params.studySet.materials[0].id
          : params.studySet.materials.find((m) => m.hasNativeBinary)?.id ||
            params.studySet.materials[0]?.id,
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
    }

    finalQuestion.auditSummary = {
      ...(finalQuestion.auditSummary || {}),
      architectTopic: resolvedChecklistLabels?.[0],
      builderSlot: params.usedSlotIndex,
      builderModel: params.modelId,
    };

    const linted = sanitizeAndLintQuestion(finalQuestion);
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
  avoidStems: string[];
  leanMode: boolean;
  batchLabel?: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onStreamUpdate?: FailoverCallOptions['onStreamUpdate'];
}): Promise<{ questions: QuestionItem[]; usedSlotIndex: number; requestId: string; modelId: string }> {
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
      "coveredChecklistIds": ["chk-1"]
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
${checklistMandate}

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
    leanMode
      ? '\n- Do NOT include visualGraph or overly long prose.'
      : '\n- Keep visualGraph as null unless a math/science plot genuinely clarifies the question (allowed chartType: function_plot, cartesian, line_chart, bar_chart, scatter_chart).'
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

  params.onTraceEvent?.({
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
    temperature: likertLevel >= 4 ? 0.6 : 0.5,
    maxTokens: leanMode ? 3600 : 6000,
    useJsonMode: true,
    stream: true,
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

  if (result.thinking) {
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'stream_thinking',
      slotIndex: result.usedSlotIndex,
      modelId: result.modelId,
      batchLabel,
      title: `Jejak berpikir model tertangkap (${result.thinking.length} karakter)`,
      detail: result.thinking.slice(0, 220),
      latencyMs: result.latencyMs,
    });
  }

  let rawQuestions = parseQuestionsWithSalvage(result.content);

  // Tier 2: AI JSON Repair pass if 0 questions salvaged
  if (rawQuestions.length === 0) {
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
    requestId: result.requestId,
    usedSlotIndex: result.usedSlotIndex,
    modelId: result.modelId,
    modelThinking: result.thinking,
  });

  params.onTraceEvent?.({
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

export async function generateAdaptiveQuestions(params: {
  studySet: StudySet;
  count: number;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  targetChecklistItems?: StudyGuideChecklistItem[];
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onLiveThinking?: (text: string) => void;
}): Promise<{ questions: QuestionItem[]; usedSlotIndex: number; requestId: string }> {
  const { studySet, count, likertLevel, activeIndicators } = params;

  const targetItems =
    params.targetChecklistItems && params.targetChecklistItems.length > 0
      ? params.targetChecklistItems
      : selectNextUncoveredChecklistItems(studySet, count);

  const context =
    targetItems.length > 0
      ? retrieveMaterialContextForChecklist(studySet, targetItems)
      : buildMaterialContext(studySet);

  if (!context.trim()) {
    throw new Error('Tambahkan materi atau isi topik belajar terlebih dahulu sebelum membuat soal.');
  }

  // Track latest slot state locally across concurrent/sequential batches so stale closures never occur
  let liveSlots = refreshCooledDownSlots(params.slots);
  let liveActiveSlot = params.activeSlotIndex;
  const syncSlots = (next: ApiKeySlot[]) => {
    // Merge status changes safely across parallel workers
    liveSlots = liveSlots.map((prev) => {
      const updated = next.find((n) => n.slotIndex === prev.slotIndex);
      return updated ?? prev;
    });
    params.onSlotsChange(liveSlots);
  };
  const syncActiveSlot = (idx: number) => {
    liveActiveSlot = idx;
    params.onActiveSlotChange(idx);
  };

  const configuredCount = liveSlots.filter((s) => s.apiKey.trim().length > 0).length;
  if (configuredCount === 0) {
    throw new Error(
      'Belum ada API key Coarena yang diisi. Buka pengaturan API Keys (maks. 6 key) untuk menambahkan minimal 1 key.'
    );
  }

  const healthyRanked = rankHealthySlots(
    liveSlots,
    liveActiveSlot,
    params.model,
    params.slotModelOverrides
  );

  const roleMap = resolveSixRoleAssignments(
    liveSlots,
    liveActiveSlot,
    params.model,
    params.slotModelOverrides
  );

  const rosterDetail = SIX_AGENT_ROLES.map((r) => {
    const a = roleMap[r.roleId];
    return `${r.preferredSlot}. ${r.shortNameId} → Slot ${a.assignedSlotIndex} (${a.modelId})`;
  }).join('\n');

  params.onTraceEvent?.({
    id: makeTraceId(),
    timestamp: Date.now(),
    phase: 'parallel',
    title: `Formasi 6 Agen Heterogen aktif (Lintas ${Math.min(6, Math.max(1, healthyRanked.length))} API Slot)`,
    detail: rosterDetail,
  });

  // Split requests > 4 into safe chunks (max 4 questions per call)
  const chunkSizes: number[] = [];
  let remaining = Math.max(1, count);
  while (remaining > 0) {
    const chunk = Math.min(4, remaining);
    chunkSizes.push(chunk);
    remaining -= chunk;
  }

  const avoidStems = studySet.questions.slice(-16).map((q) => q.question);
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

  const runChunkWorker = async (bIdx: number, assignedSlotIndex: number) => {
    const batchTarget = chunkSizes[bIdx];
    const batchChecklist = targetItems.slice(
      (bIdx * 4) % Math.max(1, targetItems.length),
      ((bIdx * 4) % Math.max(1, targetItems.length)) + batchTarget
    );
    const batchLabel =
      chunkSizes.length > 1 ? `Batch ${bIdx + 1}/${chunkSizes.length} (${batchTarget} soal)` : `${batchTarget} soal`;

    let batchQuestions: QuestionItem[] = [];

    try {
      const res = await generateSingleQuestionSubBatch({
        studySet,
        context,
        count: batchTarget,
        likertLevel,
        activeIndicators,
        targetChecklistItems: batchChecklist,
        avoidStems,
        leanMode: false,
        batchLabel,
        slots: liveSlots,
        activeSlotIndex: assignedSlotIndex,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: params.onRotationNotice,
        onTraceEvent: params.onTraceEvent,
        onStreamUpdate: emitLiveThinkingMerged,
      });
      batchQuestions = res.questions;
      lastUsedSlot = res.usedSlotIndex;
      lastRequestId = res.requestId;
    } catch {
      batchQuestions = [];
    }

    // Tier 3: Adaptive Split-Batch Halving (e.g., 4 -> 2+2 or 2 -> 1+1) with leanMode
    const shortfall = batchTarget - batchQuestions.length;
    if (shortfall > 0) {
      const subSize = Math.max(1, Math.ceil(shortfall / 2));
      const subCounts = shortfall > 1 ? [subSize, shortfall - subSize].filter((n) => n > 0) : [1];
      if (batchQuestions.length === 0) {
        params.onRotationNotice?.(
          `Batch ${batchTarget} soal dipecah ke mode ringkas (${subCounts.join(' + ')}) agar JSON stabil...`
        );
        params.onTraceEvent?.({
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
        try {
          const subRes = await generateSingleQuestionSubBatch({
            studySet,
            context,
            count: sc,
            likertLevel,
            activeIndicators,
            targetChecklistItems: batchChecklist,
            avoidStems: [...avoidStems, ...batchQuestions.map((q) => q.question)],
            leanMode: true,
            batchLabel: `${batchLabel} · Sub ${sc}`,
            slots: liveSlots,
            activeSlotIndex: assignedSlotIndex,
            model: params.model,
            slotModelOverrides: params.slotModelOverrides,
            availableModels: params.availableModels,
            onSlotsChange: syncSlots,
            onActiveSlotChange: syncActiveSlot,
            onRotationNotice: params.onRotationNotice,
            onTraceEvent: params.onTraceEvent,
            onStreamUpdate: emitLiveThinkingMerged,
          });
          batchQuestions = [...batchQuestions, ...subRes.questions];
          lastUsedSlot = subRes.usedSlotIndex;
          lastRequestId = subRes.requestId;
        } catch {
          // Proceed to next sub-batch or Tier 4 local fallback
        }
      }
    }

    batchResults[bIdx] = batchQuestions;
  };

  // Multi-Key Pooling: Builder dispatches parallel chunks when count > 4 & >=2 healthy slots exist
  if (chunkSizes.length > 1 && healthyRanked.length >= 2) {
    const concurrency = Math.min(3, healthyRanked.length, chunkSizes.length);
    const roundRobinPreview = chunkSizes
      .map((_, bIdx) => `B${bIdx + 1}→Slot ${healthyRanked[bIdx % healthyRanked.length].slotIndex}`)
      .join(' · ');

    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'parallel',
      agentRole: 'builder',
      title: `Builder paralel: ${concurrency} worker lintas ${healthyRanked.length} slot`,
      detail: `Distribusi round-robin: ${roundRobinPreview}`,
    });

    let cursor = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < chunkSizes.length) {
        const bIdx = cursor++;
        const assignedSlot =
          bIdx === 0
            ? roleMap.builder.assignedSlotIndex
            : healthyRanked[bIdx % healthyRanked.length].slotIndex;
        await runChunkWorker(bIdx, assignedSlot);
      }
    });
    await Promise.all(workers);
  } else {
    for (let bIdx = 0; bIdx < chunkSizes.length; bIdx++) {
      const assignedSlot =
        bIdx === 0
          ? roleMap.builder.assignedSlotIndex
          : healthyRanked.length > 0
          ? healthyRanked[bIdx % healthyRanked.length].slotIndex
          : liveActiveSlot;
      await runChunkWorker(bIdx, assignedSlot);
    }
  }

  const rawCollected = batchResults.flat();

  // Semantic Deduplication across parallel/sequential batches & existing studySet questions
  const { kept: dedupedQuestions, droppedCount } = filterSemanticDuplicates(
    rawCollected,
    studySet.questions,
    0.62
  );
  if (droppedCount > 0) {
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'dedupe',
      title: `Deduplikasi semantik menyaring ${droppedCount} soal yang terlalu mirip`,
      detail: `Memastikan seluruh soal memiliki variasi konsep & stem yang berbeda.`,
    });
  }

  // Tier 4: Deterministic Local Fallback for any remaining shortfall
  let finalQuestions = dedupedQuestions.slice(0, count);
  if (finalQuestions.length < count) {
    const missing = count - finalQuestions.length;
    const localFill = buildLocalQuestionsFallback({
      studySet,
      count: missing,
      likertLevel,
      activeIndicators,
      targetChecklistItems: targetItems,
    });
    finalQuestions = [...finalQuestions, ...localFill];
    params.onRotationNotice?.(
      finalQuestions.length === missing
        ? `Model/API key gagal menghasilkan JSON soal — ${missing} soal disusun lewat Cadangan Lokal agar latihan tetap berjalan.`
        : `${missing} soal tambahan dilengkapi lewat Cadangan Lokal karena sebagian batch AI gagal.`
    );
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'local_fallback',
      title: `${missing} soal disusun oleh Cadangan Lokal`,
      detail: 'Menggunakan 4 arketipe soal berbasis konsep, isian analitis, mekanisme, & kontras dari materi.',
    });
  }

  // =========================================================================
  // STAGE 2.5: DETERMINISTIC HUMAN-EYE LAYOUT LINTER (0ms, 0 API Cost)
  // =========================================================================
  const allLintFixes: string[] = [];
  const lintWarningsByQId = new Map<string, string[]>();
  finalQuestions = finalQuestions.map((q) => {
    const linted = sanitizeAndLintQuestion(q);
    if (linted.autoFixes.length > 0) {
      allLintFixes.push(...linted.autoFixes);
    }
    if (linted.layoutWarnings.length > 0) {
      lintWarningsByQId.set(linted.question.id, linted.layoutWarnings);
    }
    return linted.question;
  });

  if (allLintFixes.length > 0 || lintWarningsByQId.size > 0) {
    const uniqueFixes = Array.from(new Set(allLintFixes));
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'layout_linter',
      agentRole: 'layout_linter',
      critiqueVerdict: 'fixed',
      title: `Pembersih Tata Letak Lokal: ${uniqueFixes.length} perbaikan otomatis · ${lintWarningsByQId.size} catatan tampilan`,
      detail: [
        uniqueFixes.length > 0 ? `Perbaikan: ${uniqueFixes.join('; ')}` : '',
        lintWarningsByQId.size > 0
          ? `Catatan layar diteruskan ke Editor Visual: ${Array.from(lintWarningsByQId.values()).flat().slice(0, 3).join('; ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  }

  // =========================================================================
  // STAGE 3: PARALLEL 3-DIMENSION CRITIQUE COUNCIL (Slots 3, 4, 5)
  // Runs across ALL Likert levels (1–6) and ALL question types!
  // =========================================================================
  const aiCandidates = finalQuestions.filter((q) => !q.isLocalFallback).slice(0, 6);
  const configuredHealthySlots = liveSlots.filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
  );

  interface SubstanceFinding {
    index: number;
    verdict: 'pass' | 'revise' | 'reject';
    blindCorrectIndex?: number;
    defensibleDistractors?: number[];
    reason: string;
  }
  interface PsychometricFinding {
    index: number;
    verdict: 'pass' | 'revise' | 'reject';
    bloomMatch?: boolean;
    distractorQuality?: 'strong' | 'weak';
    reason: string;
  }
  interface EditorialFinding {
    index: number;
    verdict: 'pass' | 'revise';
    polishedQuestion?: string;
    polishedOptions?: string[];
    reason: string;
  }

  const substanceMap = new Map<string, SubstanceFinding>();
  const psychometricMap = new Map<string, PsychometricFinding>();
  const editorialMap = new Map<string, EditorialFinding>();

  if (aiCandidates.length > 0 && configuredHealthySlots.length > 0) {
    const subSlot = roleMap.substance_critic.assignedSlotIndex;
    const psySlot = roleMap.psychometric_critic.assignedSlotIndex;
    const edSlot = roleMap.editorial_critic.assignedSlotIndex;
    const arbSlot = roleMap.arbitrator.assignedSlotIndex;

    const substancePayload = aiCandidates.map((q, idx) => ({
      index: idx,
      questionType: q.questionType || 'single_choice',
      question: q.question,
      options: q.options,
      matchingPairs: q.matchingPairs,
      dragDropConfig: q.dragDropConfig,
      shortAnswerConfig: q.shortAnswerConfig,
      matrixConfig: q.matrixConfig,
      rewriteConfig: q.rewriteConfig,
      chemistryVisualKind: q.chemistryVisual?.kind,
      readingPassage: q.readingPassage?.paragraphs.map((p) => p.text).join('\n'),
    }));

    const psychometricPayload = aiCandidates.map((q, idx) => ({
      index: idx,
      targetLikert: likertLevel,
      questionType: q.questionType || 'single_choice',
      question: q.question,
      options: q.options,
      correctIndex: q.correctIndex,
      correctIndices: q.correctIndices,
      appliedIndicators: q.activeIndicators,
    }));

    const editorialPayload = aiCandidates.map((q, idx) => ({
      index: idx,
      screenPreview: buildHumanScreenPreview(q),
      linterWarnings: lintWarningsByQId.get(q.id) || [],
    }));

    const runSubstanceCritic = async () => {
      try {
        const res = await callCoarenaWithFailover({
          slots: liveSlots,
          activeSlotIndex: subSlot,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          availableModels: params.availableModels,
          allowModelFallback: false,
          temperature: 0.12,
          maxTokens: 2000,
          useJsonMode: true,
          messages: [
            {
              role: 'system',
              content: `You are an Adversarial Substance & Logic Critic.
Evaluate each draft question WITHOUT trusting any author key:
1. Solve from scratch (for single_choice, record blindCorrectIndex 0..N-1).
2. Try to defend every wrong distractor — flag defensibleDistractors if another option could also be valid.
3. Verify scientific/conceptual accuracy and alignment with the provided study context (reject hallucinations or missing data).
Verdicts:
- "pass": strictly accurate, unique unambiguous key, grounded in material.
- "revise": small ambiguity, wrong key index, or fixable phrasing.
- "reject": broken logic, contradictory data, unfixable ambiguity, or hallucinated outside material.
Return ONLY valid JSON:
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
              content: `STUDY CONTEXT EXCERPT:\n${context.slice(0, 6500)}\n\nQUESTIONS TO AUDIT:\n${JSON.stringify(substancePayload)}`,
            },
          ],
          onSlotsChange: syncSlots,
          onActiveSlotChange: () => {},
          onRotationNotice: params.onRotationNotice,
        });

        const parsed = parseJsonResilient<{ findings?: SubstanceFinding[] }>(res.content);
        const list = Array.isArray(parsed?.findings) ? parsed.findings : [];
        let passC = 0;
        let revC = 0;
        let rejC = 0;
        const notes: string[] = [];

        for (const f of list) {
          const targetQ = aiCandidates[f.index];
          if (!targetQ) continue;
          const v = f.verdict === 'reject' || f.verdict === 'revise' ? f.verdict : 'pass';
          substanceMap.set(targetQ.id, { ...f, verdict: v });
          if (v === 'pass') passC++;
          else if (v === 'revise') revC++;
          else rejC++;
          if (v !== 'pass' && f.reason) {
            notes.push(`Soal ${f.index + 1}: ${f.reason}`);
          }
        }

        params.onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'critic_substance',
          agentRole: 'substance_critic',
          critiqueVerdict: rejC > 0 ? 'reject' : revC > 0 ? 'revise' : 'pass',
          slotIndex: res.usedSlotIndex,
          modelId: res.modelId,
          title: `Kritikus Ilmu (Slot ${res.usedSlotIndex}): ${passC} lulus · ${revC} revisi · ${rejC} tolak`,
          detail:
            notes.length > 0
              ? notes.join('\n')
              : `Uji buta & pembelaan pengecoh pada ${aiCandidates.length} soal terverifikasi akurat dan berdasar materi.`,
          latencyMs: res.latencyMs,
        });
      } catch {
        // Non-blocking critic fallback
      }
    };

    const runPsychometricCritic = async () => {
      try {
        const res = await callCoarenaWithFailover({
          slots: liveSlots,
          activeSlotIndex: psySlot,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          availableModels: params.availableModels,
          allowModelFallback: false,
          temperature: 0.2,
          maxTokens: 1800,
          useJsonMode: true,
          messages: [
            {
              role: 'system',
              content: `You are a Bloom & Distractor Psychometrician.
Audit the PEDAGOGICAL & COGNITIVE quality of each question (do NOT just check facts; judge exam craft):
1. Does cognitive depth truly match Likert ${likertLevel}/6? (e.g., reject/revise trivial definition recall when Likert >= 4).
2. Is there clue leakage (keyword giveaway in stem matching answer, or correct option blatantly longer/more specific than distractors)?
3. Are distractors plausible misconceptions rather than silly filler?
Verdicts: "pass" | "revise" | "reject".
Return ONLY valid JSON:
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

        const parsed = parseJsonResilient<{ findings?: PsychometricFinding[] }>(res.content);
        const list = Array.isArray(parsed?.findings) ? parsed.findings : [];
        let passC = 0;
        let revC = 0;
        let rejC = 0;
        const notes: string[] = [];

        for (const f of list) {
          const targetQ = aiCandidates[f.index];
          if (!targetQ) continue;
          const v = f.verdict === 'reject' || f.verdict === 'revise' ? f.verdict : 'pass';
          psychometricMap.set(targetQ.id, { ...f, verdict: v });
          if (v === 'pass') passC++;
          else if (v === 'revise') revC++;
          else rejC++;
          if (v !== 'pass' && f.reason) {
            notes.push(`Soal ${f.index + 1}: ${f.reason}`);
          }
        }

        params.onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'critic_psychometric',
          agentRole: 'psychometric_critic',
          critiqueVerdict: rejC > 0 ? 'reject' : revC > 0 ? 'revise' : 'pass',
          slotIndex: res.usedSlotIndex,
          modelId: res.modelId,
          title: `Psikometrik Bloom & Pengecoh (Slot ${res.usedSlotIndex}): ${passC} lulus · ${revC} revisi · ${rejC} tolak`,
          detail:
            notes.length > 0
              ? notes.join('\n')
              : `Kedalaman Likert ${likertLevel}/6 dan daya jebak pengecoh dinyatakan kuat tanpa kebocoran pola.`,
          latencyMs: res.latencyMs,
        });
      } catch {
        // Non-blocking critic fallback
      }
    };

    const runEditorialCritic = async () => {
      try {
        const res = await callCoarenaWithFailover({
          slots: liveSlots,
          activeSlotIndex: edSlot,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          availableModels: params.availableModels,
          allowModelFallback: false,
          temperature: 0.2,
          maxTokens: 2400,
          useJsonMode: true,
          messages: [
            {
              role: 'system',
              content: `You are a Human-Eye Editorial & Layout Critic.
You ONLY review readability, typography, layout clarity, and formatting from a HUMAN STUDENT's perspective on screen (ignore answer correctness):
- Check if dense paragraphs need line breaks between context, data, and the final question/directive ("Pilih SEMUA...", "Tentukan...").
- Fix awkward symbols, leftover pipe characters, raw "->", or messy phrasing.
- If a visual panel (chemistryVisual/visualGraph) is active, ensure text does NOT repeat a broken text table.
- NEVER change numbers, chemical formulas, or alter the intended answer.
If readable & crisp already, set verdict "pass". If improvements help human reading, set verdict "revise" and provide polishedQuestion (preserving LaTeX $...$).
Return ONLY valid JSON:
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

        const parsed = parseJsonResilient<{ findings?: EditorialFinding[] }>(res.content);
        const list = Array.isArray(parsed?.findings) ? parsed.findings : [];
        let passC = 0;
        let revC = 0;
        const notes: string[] = [];

        for (const f of list) {
          const targetQ = aiCandidates[f.index];
          if (!targetQ) continue;
          const v = f.verdict === 'revise' ? 'revise' : 'pass';
          editorialMap.set(targetQ.id, { ...f, verdict: v });
          if (v === 'pass') passC++;
          else revC++;
          if (v !== 'pass' && f.reason) {
            notes.push(`Soal ${f.index + 1}: ${f.reason}`);
          }
        }

        params.onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'critic_editorial',
          agentRole: 'editorial_critic',
          critiqueVerdict: revC > 0 ? 'revise' : 'pass',
          slotIndex: res.usedSlotIndex,
          modelId: res.modelId,
          title: `Editor Mata Manusia (Slot ${res.usedSlotIndex}): ${passC} rapi · ${revC} dipoles tata letak`,
          detail:
            notes.length > 0
              ? notes.join('\n')
              : `Keterbacaan teks, jeda paragraf, dan keselarasan visual terverifikasi nyaman dibaca.`,
          latencyMs: res.latencyMs,
        });
      } catch {
        // Non-blocking critic fallback
      }
    };

    // Execute all 3 orthogonal critics simultaneously!
    await Promise.all([
      runSubstanceCritic(),
      runPsychometricCritic(),
      runEditorialCritic(),
    ]);

    // =========================================================================
    // STAGE 4: ARBITRATOR & FINAL RECONCILER (Slot 6)
    // Weighs all 3 critic reports, reconciles keys + solutionSteps, or rejects & triggers Builder rebuild.
    // =========================================================================
    const needsArbitrationIds = new Set<string>();
    const hardRejectedIds = new Set<string>();

    for (const q of aiCandidates) {
      const sub = substanceMap.get(q.id);
      const psy = psychometricMap.get(q.id);
      const ed = editorialMap.get(q.id);

      const hasKeyConflict =
        sub &&
        (!q.questionType || q.questionType === 'single_choice') &&
        typeof sub.blindCorrectIndex === 'number' &&
        sub.blindCorrectIndex >= 0 &&
        sub.blindCorrectIndex < q.options.length &&
        sub.blindCorrectIndex !== q.correctIndex;

      if (sub?.verdict === 'reject' || psy?.verdict === 'reject') {
        hardRejectedIds.add(q.id);
        needsArbitrationIds.add(q.id);
      } else if (
        hasKeyConflict ||
        sub?.verdict === 'revise' ||
        psy?.verdict === 'revise' ||
        ed?.verdict === 'revise'
      ) {
        needsArbitrationIds.add(q.id);
      }
    }

    // Apply pure editorial layout polish right away before/alongside arbitration
    finalQuestions = finalQuestions.map((q) => {
      const sub = substanceMap.get(q.id);
      const psy = psychometricMap.get(q.id);
      const ed = editorialMap.get(q.id);
      const updatedQuestionText =
        ed?.verdict === 'revise' && typeof ed.polishedQuestion === 'string' && ed.polishedQuestion.trim().length >= 12
          ? sanitizeAndLintQuestion({ ...q, question: ed.polishedQuestion.trim() }).question.question
          : q.question;

      const updatedAudit: QuestionAuditSummary = {
        ...(q.auditSummary || {}),
        substanceSlot: subSlot,
        substanceVerdict: sub?.verdict || 'pass',
        substanceNote: sub?.reason,
        psychometricSlot: psySlot,
        psychometricVerdict: psy?.verdict || 'pass',
        psychometricNote: psy?.reason,
        editorialSlot: edSlot,
        editorialVerdict: ed?.verdict || 'pass',
        editorialNote: ed?.reason,
        arbitratorSlot: arbSlot,
        arbitratorDecision: 'approved',
      };

      return {
        ...q,
        question: updatedQuestionText,
        verificationDerivation: sub?.reason || q.verificationDerivation,
        auditSummary: updatedAudit,
      };
    });

    if (needsArbitrationIds.size > 0) {
      const disputed = finalQuestions.filter((q) => needsArbitrationIds.has(q.id));
      const arbPayload = disputed.map((q, idx) => ({
        index: idx,
        id: q.id,
        questionType: q.questionType || 'single_choice',
        question: q.question,
        options: q.options,
        builderCorrectIndex: q.correctIndex,
        solutionSteps: q.solutionSteps,
        explanationBullets: q.explanationBullets,
        substanceCritique: substanceMap.get(q.id),
        psychometricCritique: psychometricMap.get(q.id),
        editorialCritique: editorialMap.get(q.id),
      }));

      interface ArbitratorDecisionItem {
        index: number;
        decision: 'approve' | 'reconcile' | 'reject';
        question?: string;
        options?: string[];
        correctIndex?: number;
        solutionSteps?: string[];
        explanationBullets?: string[];
        arbitratorNote?: string;
      }

      try {
        const arbRes = await callCoarenaWithFailover({
          slots: liveSlots,
          activeSlotIndex: arbSlot,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          availableModels: params.availableModels,
          allowModelFallback: false,
          temperature: 0.15,
          maxTokens: 2800,
          useJsonMode: true,
          messages: [
            {
              role: 'system',
              content: `You are the Arbitrator & Final Reconciler (Judge #6).
Review each disputed question along with the reports from 3 independent critics (Substance, Psychometrician, Editorial):
- If the flaw is unfixable (broken premise, ungrounded outside material, or severe ambiguity), set decision: "reject".
- Otherwise set decision: "reconcile" and provide unified, consistent fixes:
  * If correctIndex changes or a weak distractor is strengthened, you MUST rewrite "solutionSteps" and "explanationBullets" so they 100% agree with the final correctIndex and options (NEVER leave contradictory steps!).
  * Keep clean formatting, concise readable paragraphs, and LaTeX $...$.
- If critics raised only trivial concerns and the item is actually solid, set decision: "approve".
Return ONLY valid JSON:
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
              content: `STUDY CONTEXT:\n${context.slice(0, 5000)}\n\nDISPUTED QUESTIONS & CRITIC REPORTS:\n${JSON.stringify(arbPayload)}`,
            },
          ],
          onSlotsChange: syncSlots,
          onActiveSlotChange: () => {},
          onRotationNotice: params.onRotationNotice,
        });

        const parsedArb = parseJsonResilient<{ decisions?: ArbitratorDecisionItem[] }>(arbRes.content);
        const decisionById = new Map<string, ArbitratorDecisionItem>();
        if (Array.isArray(parsedArb?.decisions)) {
          for (const d of parsedArb.decisions) {
            const target = disputed[d.index];
            if (target) decisionById.set(target.id, d);
          }
        }

        let reconciledCount = 0;
        let approvedCount = 0;
        const rejectedReasons: string[] = [];
        const rejectedIdsFinal = new Set<string>();

        finalQuestions = finalQuestions
          .map((q) => {
            if (!needsArbitrationIds.has(q.id)) return q;
            const d = decisionById.get(q.id);
            if (!d) {
              if (hardRejectedIds.has(q.id)) {
                rejectedIdsFinal.add(q.id);
                rejectedReasons.push(
                  substanceMap.get(q.id)?.reason ||
                    psychometricMap.get(q.id)?.reason ||
                    'Ditolak oleh kritikus'
                );
                return null;
              }
              return q;
            }

            if (d.decision === 'reject') {
              rejectedIdsFinal.add(q.id);
              rejectedReasons.push(d.arbitratorNote || 'Ditolak oleh Arbitrator');
              return null;
            }

            if (d.decision === 'reconcile') {
              reconciledCount++;
              const nextOpts =
                Array.isArray(d.options) && d.options.length === q.options.length
                  ? d.options.map((o) => String(o).trim()).filter(Boolean)
                  : q.options;
              const safeOpts = nextOpts.length === q.options.length ? nextOpts : q.options;
              const nextCorrectIdx =
                typeof d.correctIndex === 'number' &&
                d.correctIndex >= 0 &&
                d.correctIndex < safeOpts.length
                  ? Math.round(d.correctIndex)
                  : q.correctIndex;
              const nextSteps =
                Array.isArray(d.solutionSteps) && d.solutionSteps.length > 0
                  ? d.solutionSteps.map(String)
                  : q.solutionSteps;
              const nextBullets =
                Array.isArray(d.explanationBullets) && d.explanationBullets.length > 0
                  ? d.explanationBullets.map(String)
                  : q.explanationBullets;

              const updated: QuestionItem = {
                ...q,
                question: d.question?.trim() ? d.question.trim() : q.question,
                options: safeOpts,
                correctIndex: nextCorrectIdx,
                solutionSteps: nextSteps,
                explanationBullets: nextBullets,
                auditSummary: {
                  ...(q.auditSummary || {}),
                  arbitratorSlot: arbRes.usedSlotIndex,
                  arbitratorDecision: 'reconciled',
                  arbitratorNote:
                    d.arbitratorNote || 'Kunci, opsi, dan pembahasan disinkronkan oleh Arbitrator.',
                },
              };
              return sanitizeAndLintQuestion(updated).question;
            }

            approvedCount++;
            return {
              ...q,
              auditSummary: {
                ...(q.auditSummary || {}),
                arbitratorSlot: arbRes.usedSlotIndex,
                arbitratorDecision: 'approved' as const,
                arbitratorNote:
                  d.arbitratorNote || 'Disetujui Arbitrator setelah meninjau catatan kritikus.',
              },
            };
          })
          .filter((item): item is QuestionItem => item !== null);

        // Rebuild rejected questions via Builder (Slot 2) with explicit critic feedback
        let rebuiltCount = 0;
        if (rejectedIdsFinal.size > 0) {
          try {
            const rebuildRes = await generateSingleQuestionSubBatch({
              studySet,
              context: `${context}\n\nPERBAIKAN WAJIB DARI PENGAWAS (hindari kesalahan sebelumnya):\n- ${rejectedReasons.join('\n- ')}`,
              count: rejectedIdsFinal.size,
              likertLevel,
              activeIndicators,
              targetChecklistItems: targetItems.slice(0, Math.max(1, rejectedIdsFinal.size)),
              avoidStems: [
                ...avoidStems,
                ...finalQuestions.map((q) => q.question),
              ],
              leanMode: false,
              batchLabel: `Rebuild ${rejectedIdsFinal.size} soal ditolak`,
              slots: liveSlots,
              activeSlotIndex: roleMap.builder.assignedSlotIndex,
              model: params.model,
              slotModelOverrides: params.slotModelOverrides,
              availableModels: params.availableModels,
              onSlotsChange: syncSlots,
              onActiveSlotChange: syncActiveSlot,
              onRotationNotice: params.onRotationNotice,
              onTraceEvent: params.onTraceEvent,
              onStreamUpdate: emitLiveThinkingMerged,
            });
            const cleanRebuilt = rebuildRes.questions.map((rq) => ({
              ...rq,
              auditSummary: {
                ...(rq.auditSummary || {}),
                arbitratorSlot: arbRes.usedSlotIndex,
                arbitratorDecision: 'rebuilt' as const,
                arbitratorNote: `Dibuat ulang oleh Builder (Slot ${rebuildRes.usedSlotIndex}) menggantikan soal yang ditolak Arbitrator.`,
              },
            }));
            rebuiltCount = cleanRebuilt.length;
            finalQuestions = [...finalQuestions, ...cleanRebuilt].slice(0, count);
          } catch {
            // If rebuild fails, top up with deterministic fallback so count never breaks
            const shortfallAfterReject = count - finalQuestions.length;
            if (shortfallAfterReject > 0) {
              finalQuestions = [
                ...finalQuestions,
                ...buildLocalQuestionsFallback({
                  studySet,
                  count: shortfallAfterReject,
                  likertLevel,
                  activeIndicators,
                  targetChecklistItems: targetItems,
                }),
              ];
            }
          }
        }

        params.onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'arbitrator',
          agentRole: 'arbitrator',
          critiqueVerdict: rejectedIdsFinal.size > 0 ? 'reject' : reconciledCount > 0 ? 'revise' : 'pass',
          slotIndex: arbRes.usedSlotIndex,
          modelId: arbRes.modelId,
          title: `Arbitrator (Slot ${arbRes.usedSlotIndex}): ${reconciledCount} direkonsiliasi · ${rejectedIdsFinal.size} ditolak (${rebuiltCount} dibuat ulang) · ${approvedCount} disetujui`,
          detail:
            rejectedReasons.length > 0
              ? `Alasan penolakan: ${rejectedReasons.join(' | ')}`
              : 'Seluruh kunci jawaban, pengecoh, dan langkah penyelesaian kini sinkron.',
          latencyMs: arbRes.latencyMs,
        });
      } catch {
        // Non-blocking arbitrator fallback
      }
    } else {
      // Unanimous pass across all 3 critics
      finalQuestions = finalQuestions.map((q) =>
        q.isLocalFallback
          ? q
          : {
              ...q,
              auditSummary: {
                ...(q.auditSummary || {}),
                arbitratorSlot: arbSlot,
                arbitratorDecision: 'approved',
                arbitratorNote: 'Lolos mufakat 3 kritikus (Ilmu, Psikometrik, Tata Letak).',
              },
            }
      );

      params.onTraceEvent?.({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'arbitrator',
        agentRole: 'arbitrator',
        critiqueVerdict: 'pass',
        slotIndex: arbSlot,
        modelId: roleMap.arbitrator.modelId,
        title: `Arbitrator (Slot ${arbSlot}): Mufakat lolos 100% dari 3 kritikus`,
        detail: `Seluruh ${aiCandidates.length} soal lolos audit keilmuan, kedalaman Likert, dan keterbacaan manusia tanpa konflik.`,
      });
    }
  }

  const standbySlot = liveSlots.find(
    (s) =>
      s.slotIndex !== lastUsedSlot &&
      s.apiKey.trim().length > 0 &&
      s.status !== 'invalid' &&
      s.status !== 'exhausted'
  );

  // English Multi-Slot Quality Verification Gates (Grammar Uniqueness + Reading Blind/Passage/Critic)
  if (studySet.subjectFocus === 'english' && standbySlot) {
    const englishGrammarMcqs = finalQuestions
      .filter(
        (q) =>
          !q.isLocalFallback &&
          (!q.questionType || q.questionType === 'single_choice') &&
          !q.readingPassage
      )
      .slice(0, 4);

    if (englishGrammarMcqs.length > 0) {
      // Local uniqueness validation first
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

      try {
        const gramRes = await callCoarenaWithFailover({
          slots: liveSlots,
          activeSlotIndex: standbySlot.slotIndex,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          availableModels: params.availableModels,
          allowModelFallback: false,
          temperature: 0.1,
          maxTokens: 1500,
          useJsonMode: true,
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
          onSlotsChange: syncSlots,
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
                };
              }
            } else if (audit.validIndices.length > 1) {
              return {
                ...q,
                verificationDerivation: `[Uniqueness Warning: ${audit.validIndices.length} opsi berpotensi gramatikal] ${audit.note || ''}`.trim(),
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
      } catch {
        // Non-blocking audit
      }
    }

    const englishReadingMcqs = finalQuestions
      .filter(
        (q) =>
          !q.isLocalFallback &&
          (!q.questionType || q.questionType === 'single_choice') &&
          Boolean(q.readingPassage)
      )
      .slice(0, 3);

    if (englishReadingMcqs.length > 0) {
      try {
        const readRes = await callCoarenaWithFailover({
          slots: liveSlots,
          activeSlotIndex: standbySlot.slotIndex,
          model: params.model,
          slotModelOverrides: params.slotModelOverrides,
          availableModels: params.availableModels,
          allowModelFallback: false,
          temperature: 0.1,
          maxTokens: 1800,
          useJsonMode: true,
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
          onSlotsChange: syncSlots,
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
              };
            }
            return chk.note
              ? {
                  ...q,
                  verificationDerivation: `${chk.note}${chk.solvableWithoutPassage ? ' [Perhatian: mungkin bisa ditebak tanpa teks]' : ''}`,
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
      } catch {
        // Non-blocking audit
      }
    }
  }

  return {
    questions: finalQuestions,
    usedSlotIndex: lastUsedSlot,
    requestId: lastRequestId,
  };
}

export async function gradeActivePassiveRewriteWithAi(params: {
  userAnswer: string;
  config: ActivePassiveRewriteConfig;
  explanationLanguage?: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<RewriteEvaluationResult> {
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
      temperature: 0.1,
      maxTokens: 700,
      useJsonMode: true,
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
  } catch {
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<QuestionItem> {
  const { studySet, originalQuestion } = params;

  const systemPrompt = `You are an adaptive remediation tutor creating a reinforcement follow-up question.
${buildLanguageInstruction(studySet.language)}

The student just answered the original question INCORRECTLY. Generate 1 NEW question testing the EXACT SAME core concept/learning objective:
1. PARAPHRASE COMPLETELY: Rewrite scenario and option wording from a fresh angle.
2. CHANGE NUMBERS & QUANTITIES: If the original question contains numbers, change them to fresh values and recalculate accurately.
3. Preserve Likert ${originalQuestion.difficultyLikert}/6.
4. ${MATH_AND_STABILO_JSON_RULES}
5. Return ONLY valid JSON:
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

  const userPrompt = `Original missed question:
Question: ${originalQuestion.question}
Options: ${originalQuestion.options.map((o, i) => `${i}) ${o}`).join(' | ')}
Correct Option (${originalQuestion.correctIndex}): ${originalQuestion.options[originalQuestion.correctIndex]}
Explanation: ${originalQuestion.explanationBullets.join(' ')}`;

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.55,
    maxTokens: 2100,
    useJsonMode: true,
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
  };
}

function pickArchitectSlotIndex(slots: ApiKeySlot[], primarySlotIndex: number): number {
  const healthy = refreshCooledDownSlots(slots).filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );
  const separate = healthy.find((s) => s.slotIndex !== primarySlotIndex);
  return separate?.slotIndex ?? healthy[0]?.slotIndex ?? primarySlotIndex;
}

function segmentAllMaterialsForArchitect(
  studySet: StudySet,
  maxCharsPerSegment = 11500
): string[] {
  const header = [
    studySet.title.trim() ? `Judul Study Set: ${studySet.title}` : '',
    studySet.promptTopic.trim() ? `Fokus Topik: ${studySet.promptTopic}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (studySet.materials.length === 0) {
    return header ? [header] : [];
  }

  const allText = studySet.materials
    .map((m, idx) => `[Materi ${idx + 1}: ${m.title} (${m.sourceType})]\n${m.content}`)
    .join('\n\n---\n\n');

  if (allText.length <= maxCharsPerSegment) {
    return [`${header}\n\n${allText}`.trim()];
  }

  const segments: string[] = [];
  let cursor = 0;
  while (cursor < allText.length && segments.length < 6) {
    const slice = allText.slice(cursor, cursor + maxCharsPerSegment);
    segments.push(`${header}\n[Segmen Materi ${segments.length + 1}]\n${slice}`.trim());
    cursor += maxCharsPerSegment - 300;
  }
  return segments;
}

interface RawStudyGuideSection {
  title?: string;
  summary?: string;
  keyPoints?: unknown[];
  glossary?: Array<{ term?: string; definition?: string }>;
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
    const keyPoints = Array.isArray(s?.keyPoints)
      ? s.keyPoints.map((kp) => String(kp ?? '').trim()).filter(Boolean)
      : [];

    if (!title && !summary && keyPoints.length === 0) continue;

    const secIdx = allSections.length;
    const resolvedTitle = title || `Bagian ${secIdx + 1}`;
    const glossary = Array.isArray(s.glossary)
      ? s.glossary
          .filter((g) => g && g.term && g.definition)
          .map((g) => ({ term: String(g.term).trim(), definition: String(g.definition).trim() }))
      : [];

    allSections.push({
      title: resolvedTitle,
      summary: summary || keyPoints.slice(0, 2).join(' '),
      keyPoints: keyPoints.length > 0 ? keyPoints : summary ? [summary.slice(0, 180)] : [],
      glossary,
      sourcePageNumber:
        typeof s.sourcePageNumber === 'number' && s.sourcePageNumber >= 1
          ? Math.round(s.sourcePageNumber)
          : undefined,
      sourceExcerpt:
        typeof s.sourceExcerpt === 'string' && s.sourceExcerpt.trim()
          ? s.sourceExcerpt.trim().slice(0, 260)
          : undefined,
    });

    const topics =
      Array.isArray(s.checklistTopics) && s.checklistTopics.length > 0
        ? s.checklistTopics
        : keyPoints.slice(0, 3).map((kp) => ({
            topic: kp.slice(0, 110),
            keyConcepts: [resolvedTitle],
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
        sectionTitle: resolvedTitle,
        topic: topicStr,
        keyConcepts: Array.isArray(t.keyConcepts)
          ? t.keyConcepts.map((c) => String(c ?? '').trim()).filter(Boolean)
          : [resolvedTitle],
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
  leanMode: boolean;
  slots: ApiKeySlot[];
  preferredSlot: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onStreamUpdate?: FailoverCallOptions['onStreamUpdate'];
}): Promise<{
  overview?: string;
  sections: RawStudyGuideSection[];
  usedSlotIndex: number;
  modelId: string;
  requestId: string;
}> {
  const schemaBlock = params.leanMode
    ? `{
  "overview": "1-2 sentence summary",
  "sections": [
    {
      "title": "Section title",
      "summary": "Clear concise paragraph",
      "keyPoints": ["Bullet 1", "Bullet 2", "Bullet 3"],
      "glossary": [{ "term": "Keyword", "definition": "Short definition" }]
    }
  ]
}`
    : `{
  "overview": "2 sentence executive summary of the material",
  "sections": [
    {
      "title": "Section title",
      "summary": "Clear explanatory paragraph preserving formulas, rules, and key nuances",
      "keyPoints": ["Bullet 1", "Bullet 2", "Bullet 3"],
      "glossary": [{ "term": "Keyword", "definition": "Concise definition" }],
      "checklistTopics": [
        {
          "topic": "Specific concept to verify in Smart Study",
          "keyConcepts": ["sub-concept 1", "sub-concept 2"],
          "sourceKeywords": ["keyword1", "keyword2"]
        }
      ]
    }
  ]
}`;

  const systemPrompt = `You are a Study Guide Architect Agent mapping study material into a structured syllabus.
${buildLanguageInstruction(params.language)}
Return ONLY a single valid JSON object (no markdown fences, no commentary, escape backslashes like \\\\frac in math):
${schemaBlock}
Rules:
- Create ${params.leanMode ? '2 to 4 concise' : '3 to 6 thorough'} sections covering the material evenly.
- ${params.leanMode ? 'Keep summaries & bullets crisp so JSON never truncates.' : 'Include 2-3 checklistTopics per section.'}
${MATH_AND_STABILO_JSON_RULES}`;

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.preferredSlot,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    availableModels: params.availableModels,
    allowModelFallback: false,
    preferLightweightFallback: false,
    temperature: 0.3,
    maxTokens: params.leanMode ? 3800 : 6200,
    useJsonMode: true,
    stream: true,
    onStreamUpdate: params.onStreamUpdate,
    onTraceEvent: params.onTraceEvent,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Build a Study Guide from Segment ${params.segmentIndex + 1}/${
          params.totalSegments
        }:\n\n${params.segmentText}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  if (result.thinking) {
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'stream_thinking',
      slotIndex: result.usedSlotIndex,
      modelId: result.modelId,
      batchLabel: `Study Guide Segmen ${params.segmentIndex + 1}`,
      title: `Jejak berpikir Arsitek Study Guide (${result.thinking.length} karakter)`,
      detail: result.thinking.slice(0, 220),
      latencyMs: result.latencyMs,
    });
  }

  let parsed = parseStudyGuidePayloadWithSalvage(result.content);

  // Tier 2: AI JSON Repair if 0 sections salvaged
  if (!parsed.sections || parsed.sections.length === 0) {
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
        '{"overview":"string","sections":[{"title":"string","summary":"string","keyPoints":["string"],"glossary":[{"term":"string","definition":"string"}]}]}',
      slots: params.slots,
      preferredSlotIndex: result.usedSlotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      maxTokens: 4800,
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: params.onActiveSlotChange,
      onRotationNotice: params.onRotationNotice,
    });
    if (repaired && Array.isArray(repaired.sections) && repaired.sections.length > 0) {
      parsed = repaired;
    }
  }

  return {
    overview: parsed.overview || parsed.segmentSummary,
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress?: (message: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onLiveThinking?: (text: string) => void;
}): Promise<StudyGuideData> {
  const segments = segmentAllMaterialsForArchitect(params.studySet);
  if (segments.length === 0) {
    throw new Error('Tambahkan materi atau topik terlebih dahulu untuk membuat Study Guide.');
  }

  let liveSlots = refreshCooledDownSlots(params.slots);
  const configuredCount = liveSlots.filter((s) => s.apiKey.trim().length > 0).length;
  if (configuredCount === 0) {
    throw new Error(
      'Belum ada API key Coarena yang diisi. Buka pengaturan API Keys (maks. 6 key) untuk menambahkan minimal 1 key.'
    );
  }

  const syncSlots = (next: ApiKeySlot[]) => {
    liveSlots = next;
    params.onSlotsChange(next);
  };
  const keepPrimarySlot = () => {
    // Separate Study-Guide Architect agent preserves user's active Question-Generator slot
  };

  const architectSlotIdx = pickArchitectSlotIndex(liveSlots, params.activeSlotIndex);
  const fingerprint = computeMaterialFingerprint(params.studySet);

  const allSections: StudyGuideSection[] = [];
  const checklist: StudyGuideChecklistItem[] = [];
  const overviews: string[] = [];
  let lastUsedSlot = architectSlotIdx;
  let lastModelId = params.model;
  let lastRequestId = '';

  const handleStreamUpdate: FailoverCallOptions['onStreamUpdate'] = (evt) => {
    if (!params.onLiveThinking) return;
    if (evt.thinkingText) {
      params.onLiveThinking(`[Arsitek Study Guide · Slot ${evt.slotIndex} · ${evt.modelId}]\n${evt.thinkingText}`);
    } else if (evt.contentPreview) {
      params.onLiveThinking(`[Arsitek Study Guide · Slot ${evt.slotIndex} — menyusun JSON]\n${evt.contentPreview}`);
    }
  };

  for (let i = 0; i < segments.length; i++) {
    const segMsg =
      segments.length > 1
        ? `Agen Arsitek (Slot ${architectSlotIdx}) memetakan Segmen ${i + 1}/${segments.length}...`
        : `Agen Arsitek (Slot ${architectSlotIdx}) menyusun Study Guide & Checklist acuan materi...`;
    params.onProgress?.(segMsg);
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'architect',
      agentRole: 'architect',
      slotIndex: architectSlotIdx,
      modelId: resolveModelForSlot(architectSlotIdx, params.model, params.slotModelOverrides),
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
        leanMode: false,
        slots: liveSlots,
        preferredSlot: architectSlotIdx,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        onSlotsChange: syncSlots,
        onActiveSlotChange: keepPrimarySlot,
        onRotationNotice: params.onRotationNotice,
        onTraceEvent: params.onTraceEvent,
        onStreamUpdate: handleStreamUpdate,
      });

      if (chunkRes.sections.length > 0) {
        if (chunkRes.overview) overviews.push(chunkRes.overview);
        appendParsedSectionsToGuide(chunkRes.sections, allSections, checklist);
        lastUsedSlot = chunkRes.usedSlotIndex;
        lastModelId = chunkRes.modelId;
        lastRequestId = chunkRes.requestId;
        chunkSuccess = true;
      }
    } catch {
      chunkSuccess = false;
    }

    // Tier 3: Split segment into 2 smaller lean sub-batches if primary segment call failed
    if (!chunkSuccess) {
      params.onRotationNotice?.(
        `Segmen ${i + 1} dipecah menjadi 2 sub-batch ringkas agar Study Guide tetap berhasil...`
      );
      const segText = segments[i];
      const mid = Math.floor(segText.length / 2);
      const subChunks =
        segText.length > 1600
          ? [segText.slice(0, mid + 150), segText.slice(Math.max(0, mid - 150))]
          : [segText];

      for (let subIdx = 0; subIdx < subChunks.length; subIdx++) {
        try {
          const subRes = await generateStudyGuideChunkResilient({
            segmentText: subChunks[subIdx],
            segmentIndex: i,
            totalSegments: segments.length,
            language: params.studySet.language,
            leanMode: true,
            slots: liveSlots,
            preferredSlot: architectSlotIdx,
            model: params.model,
            slotModelOverrides: params.slotModelOverrides,
            availableModels: params.availableModels,
            onSlotsChange: syncSlots,
            onActiveSlotChange: keepPrimarySlot,
            onRotationNotice: params.onRotationNotice,
            onTraceEvent: params.onTraceEvent,
            onStreamUpdate: handleStreamUpdate,
          });
          if (subRes.sections.length > 0) {
            if (subRes.overview) overviews.push(subRes.overview);
            appendParsedSectionsToGuide(subRes.sections, allSections, checklist);
            lastUsedSlot = subRes.usedSlotIndex;
            lastModelId = subRes.modelId;
            lastRequestId = subRes.requestId;
            chunkSuccess = true;
          }
        } catch {
          // Proceed to next sub-chunk or deterministic fallback
        }
      }
    }
  }

  // Tier 4: Deterministic Local Fallback if all AI segments failed completely
  if (allSections.length === 0) {
    params.onRotationNotice?.(
      'Semua jalur AI Study Guide gagal/limit — menyusun Study Guide Cadangan Lokal langsung dari materi Anda.'
    );
    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'local_fallback',
      title: 'Study Guide disusun oleh Cadangan Lokal',
      detail: 'Menyusun bagian dan checklist acuan materi secara deterministik.',
    });
    return buildLocalStudyGuideFallback(params.studySet);
  }

  return {
    overview:
      overviews.join(' ') ||
      `Ringkasan kurikulum lengkap mencakup ${allSections.length} bagian dan ${checklist.length} topik acuan materi.`,
    sections: allSections,
    checklist,
    materialFingerprint: fingerprint,
    architectSlot: lastUsedSlot,
    architectModelId: lastModelId,
    generatedAt: Date.now(),
    modelId: lastModelId,
    coarenaRequestId: lastRequestId,
  };
}

export async function generateFlashcards(params: {
  studySet: StudySet;
  count: number;
  likertLevel: LikertLevel;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<FlashcardItem[]> {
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
      temperature: 0.6,
      maxTokens: 3800,
      useJsonMode: true,
      messages: [
        {
          role: 'system',
          content: `You create active-recall flashcards. ${buildLanguageInstruction(
            params.studySet.language
          )}
Target cognitive difficulty: Likert ${params.likertLevel}/6.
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
            18000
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
      const repaired = await repairJsonWithAi<{
        flashcards?: Array<{ front?: string; back?: string; hint?: string }>;
      }>({
        rawText: result.content,
        schemaHint: '{"flashcards":[{"front":"string","back":"string","hint":"string"}]}',
        slots: params.slots,
        preferredSlotIndex: result.usedSlotIndex,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        onSlotsChange: params.onSlotsChange,
        onActiveSlotChange: params.onActiveSlotChange,
        onRotationNotice: params.onRotationNotice,
      });
      if (repaired && Array.isArray(repaired.flashcards)) {
        rawCards = repaired.flashcards;
      }
    }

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
      }));

    if (mapped.length > 0) {
      return mapped;
    }
  } catch {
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ reply: string; requestId: string; visualGraph?: ScientificGraphSpec }> {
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
If the student asks for a visual graph/chart/curve or Diagram Kartesius (or if plotting a mathematical/physics/chemistry/biology curve helps explain the concept), you may include ONE fenced code block labeled \`\`\`graph-spec containing valid JSON:
{
  "chartType": "function_plot" | "cartesian" | "line_chart" | "bar_chart" | "scatter_chart",
  "title": "Chart Title",
  "caption": "Short explanation",
  "xLabel": "X Axis",
  "yLabel": "Y Axis",
  "xMin": -10, "xMax": 10, "yMin": -10, "yMax": 10,
  "functions": [{ "expr": "x^2", "label": "y = x^2", "color": "#C4A5E8" }],
  "series": [{ "label": "Titik", "points": [{ "x": 2, "y": 4, "label": "A(2,4)" }] }],
  "markers": [{ "x": 2, "y": 4, "label": "Point" }]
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
    temperature: 0.6,
    maxTokens: 2800,
    messages,
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  let cleanReply = result.content;
  let visualGraph: ScientificGraphSpec | undefined;

  const graphMatch = result.content.match(/```graph-spec\s*([\s\S]*?)```/i);
  if (graphMatch) {
    try {
      const parsed = parseJsonResilient<ScientificGraphSpec>(graphMatch[1].trim());
      if (parsed && parsed.title && (parsed.functions || parsed.series)) {
        visualGraph = parsed;
        cleanReply = result.content.replace(graphMatch[0], '').trim();
      }
    } catch {
      // Keep text reply cleanly if JSON malformed
    }
  }

  return {
    reply: cleanReply,
    requestId: result.requestId,
    visualGraph,
  };
}

export async function generateGraphFromPrompt(params: {
  topicPrompt: string;
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<ScientificGraphSpec> {
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.35,
    maxTokens: 1600,
    useJsonMode: true,
    messages: [
      {
        role: 'system',
        content: `You are a scientific plotting code generator for Math, Physics, Chemistry, Biology, and Economics.
${buildLanguageInstruction(params.studySet.language)}
Return ONLY valid JSON matching ScientificGraphSpec:
{
  "chartType": "function_plot" | "cartesian" | "line_chart" | "bar_chart" | "scatter_chart",
  "title": "Descriptive chart title",
  "caption": "1 sentence takeaway",
  "xLabel": "X axis name with units",
  "yLabel": "Y axis name with units",
  "xMin": -10,
  "xMax": 10,
  "yMin": -10,
  "yMax": 10,
  "functions": [
    { "expr": "100*exp(-0.4*(x-5)^2)", "label": "Curve A", "color": "#C4A5E8", "dashed": false }
  ],
  "series": [
    { "label": "Measured Points", "color": "#4ADE80", "points": [{ "x": 1, "y": 10, "label": "A(1,10)" }] }
  ],
  "markers": [
    { "x": 5, "y": 100, "label": "Peak" }
  ]
}
Use "chartType": "cartesian" whenever plotting a 4-quadrant Diagram Kartesius. Allowed math tokens in expr: x, +, -, *, /, ^, pi, e, sin, cos, tan, asin, acos, atan, sqrt, abs, log, ln, exp, floor, ceil, round.`,
      },
      {
        role: 'user',
        content: `Study context: ${params.studySet.title} (${params.studySet.promptTopic})\n\nGenerate an accurate scientific/mathematical graph for: ${params.topicPrompt}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = parseJsonResilient<ScientificGraphSpec>(result.content);
  if (!parsed || !parsed.title || (!parsed.functions && !parsed.series)) {
    throw new Error('AI gagal menyusun spesifikasi grafik yang valid.');
  }
  return parsed;
}

export async function generateConceptMindMap(params: {
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<MindMapData> {
  const context = buildMaterialContext(params.studySet);
  if (!context.trim()) {
    throw new Error('Tambahkan materi atau isi topik terlebih dahulu untuk membuat Peta Konsep.');
  }

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.45,
    maxTokens: 3800,
    useJsonMode: true,
    messages: [
      {
        role: 'system',
        content: `You convert study materials into a clean, pedagogical concept flowchart / mind map.
${buildLanguageInstruction(params.studySet.language)}
Return ONLY valid JSON:
{
  "title": "Concept Flow Title",
  "rootId": "n1",
  "nodes": [
    { "id": "n1", "label": "Short Node Label", "category": "Stage / Category", "summary": "1-2 sentence explanation", "stage": 0 }
  ],
  "edges": [
    { "from": "n1", "to": "n2", "label": "short relationship verb" }
  ]
}
Rules:
- Create 6 to 10 meaningful nodes organized progressively across stages (stage 0, 1, 2, 3, 4) so the flow reads clearly left-to-right.
- Every edge from/to must reference valid node ids.`,
      },
      {
        role: 'user',
        content: `Build an interactive Concept Mind Map from:\n\n${context.slice(0, 18000)}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  let parsed: {
    title?: string;
    rootId?: string;
    nodes?: Array<{ id: string; label: string; category?: string; summary: string; stage?: number }>;
    edges?: Array<{ from: string; to: string; label?: string }>;
  } = {};

  try {
    parsed = parseJsonResilient(result.content);
  } catch {
    const salvagedNodes = salvageArrayItems<{
      id: string;
      label: string;
      category?: string;
      summary: string;
      stage?: number;
    }>(result.content, 'nodes');
    const salvagedEdges = salvageArrayItems<{ from: string; to: string; label?: string }>(
      result.content,
      'edges'
    );
    parsed = { nodes: salvagedNodes, edges: salvagedEdges };
  }

  if (!Array.isArray(parsed?.nodes) || parsed.nodes.length === 0) {
    throw new Error('Format Peta Konsep dari AI tidak valid.');
  }

  return {
    title: parsed.title || params.studySet.title,
    rootId: parsed.rootId || parsed.nodes[0].id,
    nodes: parsed.nodes,
    edges: Array.isArray(parsed.edges) ? parsed.edges : [],
    generatedAt: Date.now(),
    modelId: result.modelId,
  };
}

export async function analyzeMistakePatterns(params: {
  studySet: StudySet;
  mistakes: MistakeRecord[];
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<WeakSpotAnalysis> {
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
    temperature: 0.4,
    maxTokens: 2200,
    useJsonMode: true,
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ questions: QuestionItem[]; usedSlotIndex: number }> {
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

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.55,
    maxTokens: 4800,
    useJsonMode: true,
    messages: [
      {
        role: 'system',
        content: `You are an adaptive remediation designer creating a Weak-Spot Drill.
${buildLanguageInstruction(params.studySet.language)}
Target difficulty: Likert ${likertLevel}/6.
Generate ${params.count} fresh questions targeting the misconceptions below (keep single_choice dominant, include solutionSteps):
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
        content: `Study Set: ${params.studySet.title}\n\nMissed Questions to Drill:\n${weakPrompt}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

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
  }).map((q) => ({ ...q, isRemedial: true }));

  if (normalized.length === 0) {
    throw new Error('Gagal membangkitkan soal Weak-Spot Drill.');
  }

  return { questions: normalized, usedSlotIndex: result.usedSlotIndex };
}

export async function extractImageTextWithVision(params: {
  imageDataUrl: string;
  filename: string;
  language: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<string> {
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.2,
    maxTokens: 2000,
    messages: [
      {
        role: 'system',
        content: `Extract all readable text, labels, formulas, and key educational concepts from the uploaded study image cleanly so it can be used as study notes. ${buildLanguageInstruction(
          params.language
        )}`,
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Transcribe and structure the educational content in "${params.filename}".`,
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

  return result.content;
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{
  transcribedText: string;
  scribbleTranscript: string;
  aiSummaryNote: string;
}> {
  const hintSnippet = params.selectableTextHint?.trim()
    ? params.selectableTextHint.trim().slice(0, 1800)
    : '(Tidak ada lapisan teks terdeteksi atau sangat minim)';

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.2,
    maxTokens: 2200,
    useJsonMode: true,
    messages: [
      {
        role: 'system',
        content: `You are an expert Academic Document Vision Reader & Note Organizer analyzing Page ${params.pageNumber} of ${params.totalPages} from "${params.filename}".
${buildLanguageInstruction(params.language)}
${MATH_AND_STABILO_JSON_RULES}
Return ONLY valid JSON:
{
  "transcribedText": "Complete readable transcript of printed text + structured formulas/tables on this page (place formulas on separate $$...$$ lines)",
  "scribbleTranscript": "Specific transcription of handwritten notes, arrows, margin annotations, underlines, or diagram callouts (empty string if none exist)",
  "aiSummaryNote": "Clean bulleted/structured AI study note synthesizing every crucial substance on this page with ==yellow stabilo highlights== on key takeaways and $$...$$ on dedicated lines"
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
      transcribedText?: string;
      scribbleTranscript?: string;
      aiSummaryNote?: string;
    }>(result.content);
    return {
      transcribedText: String(parsed.transcribedText || params.selectableTextHint || '').trim(),
      scribbleTranscript: String(parsed.scribbleTranscript || '').trim(),
      aiSummaryNote: String(parsed.aiSummaryNote || parsed.transcribedText || '').trim(),
    };
  } catch {
    const raw = result.content.trim();
    return {
      transcribedText: raw || params.selectableTextHint?.trim() || '',
      scribbleTranscript: '',
      aiSummaryNote: raw,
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<Record<number, string>> {
  if (params.pages.length === 0) return {};

  const inputBlocks = params.pages
    .map((p) => `--- HALAMAN ${p.pageNumber} ---\n${p.text.slice(0, 3200)}`)
    .join('\n\n');

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.25,
    maxTokens: 2200,
    useJsonMode: true,
    messages: [
      {
        role: 'system',
        content: `You are an Academic Note Organizer creating concise, zero-omission per-page study notes for "${params.filename}".
${buildLanguageInstruction(params.language)}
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
  persona?: 'student' | 'mochi';
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ promptQuestion: string; requestId: string }> {
  const isEn = params.studySet.language === 'en';
  const hasKey = params.slots.some(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
  );

  if (!hasKey) {
    return {
      promptQuestion: isEn
        ? `Hey! Pretend I'm a total beginner—explain "${params.topicTitle}" to me in your own simple words and give one everyday analogy. Don't just quote a formula!`
        : params.persona === 'mochi'
        ? `Plup! Otak agar-agarku lagi nge-lag nih soal "${params.topicTitle}". Coba jelasin ke Mochi pakai bahasa santai dan 1 analogi sehari-hari, jangan cuma nyebut rumus ya!`
        : `Hei, aku masih bingung nih soal "${params.topicTitle}". Coba jelaskan ke aku dengan kata-katamu sendiri dan analogi sederhana—kenapa konsep itu bekerja seperti itu, bukan sekadar definisi hafalan?`,
      requestId: '',
    };
  }

  const personaRule =
    params.persona === 'mochi'
      ? `You are MOCHI, a witty, hyper-curious, slightly cheeky Laboratory Slime mascot whose "jelly brain" genuinely wants to learn from the user.`
      : `You are acting as a CURIOUS, CRITICAL BEGINNER STUDENT ("Siswa Pemula yang Kritis") who learns best via the Feynman Technique.`;

  const materialSnippet = buildMaterialContext(params.studySet).slice(0, 4000);
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.65,
    maxTokens: 600,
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
  persona?: 'student' | 'mochi';
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{
  reply: string;
  evaluation: FeynmanEvaluation;
  requestId: string;
}> {
  const personaHint =
    params.persona === 'mochi'
      ? `Respond in the voice of MOCHI, the cheerful, witty, curious Lab Slime (treats confusion as a fun lab side-reaction, never judgmental, sharp on logic).`
      : `Respond in the voice of a Curious Critical Beginner Student ("Siswa Pemula yang Kritis") probing the user's explanation gently but incisively.`;

  const historyText = params.history
    .slice(-8)
    .map((t) => `${t.role === 'ai' ? 'Beginner' : 'Teacher(User)'}: ${t.content}`)
    .join('\n');

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    temperature: 0.4,
    maxTokens: 1600,
    useJsonMode: true,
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

export async function askMochiCompanion(params: {
  studySet?: StudySet;
  activeTab: string;
  activeQuestion?: QuestionItem;
  history: MochiChatMessage[];
  userPrompt: string;
  uiLang: 'id' | 'en';
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ reply: string; requestId: string }> {
  const { studySet, activeQuestion, history, userPrompt, uiLang } = params;
  const langRule =
    uiLang === 'en'
      ? 'Respond in playful, concise English.'
      : 'Respond in natural, lively Indonesian (gaya santai-cerdas).';

  const contextLines: string[] = [];
  if (studySet) {
    contextLines.push(`Study Set aktif: ${studySet.title} (${studySet.promptTopic || 'Umum'})`);
    const matSnippet = buildMaterialContext(studySet).slice(0, 3200);
    if (matSnippet) contextLines.push(`Ringkasan Materi:\n${matSnippet}`);
  }
  if (activeQuestion) {
    contextLines.push(`Soal yang sedang dilihat user: "${activeQuestion.question}"`);
  }

  const systemPrompt = `You are MOCHI, the user's cheerful, witty, perpetually curious Lab Slime companion inside TheaLearn Studio!
Personality:
- Enthusiastic lab-partner energy: playful, warm, slightly cheeky, treats wrong answers as "reaksi samping eksperimen yang seru" instead of failure.
- Concise (2–5 sentences unless explaining a tricky step). Never robotic or stiff.
- ${langRule}
${MATH_AND_STABILO_TEXT_RULES}

Current Study Context:
${contextLines.join('\n\n') || 'Belum ada materi spesifik; bantu user berdiskusi tentang belajarnya.'}`;

  const messages: ChatMessagePayload[] = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-8).map((m) => ({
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
    temperature: 0.72,
    maxTokens: 1200,
    messages,
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  return {
    reply: result.content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim(),
    requestId: result.requestId,
  };
}


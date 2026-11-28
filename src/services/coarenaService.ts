import {
  ApiKeySlot,
  CoarenaModel,
  FlashcardItem,
  GenerationTraceEvent,
  LikertLevel,
  MindMapData,
  MistakeRecord,
  QuestionItem,
  ScientificGraphSpec,
  SlotModelOverrides,
  StudyGuideChecklistItem,
  StudyGuideData,
  StudyGuideSection,
  StudyLanguage,
  StudySet,
  TutorMessage,
  VariabilityIndicatorId,
  WeakSpotAnalysis,
} from '../types';
import { getLikertMeta, VARIABILITY_INDICATORS } from '../constants/variability';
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
          if (typeof delta.reasoning_content === 'string') {
            reasoning += delta.reasoning_content;
          }
          if (typeof delta.reasoning === 'string') {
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
  allowModelFallback = true,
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

        // Model-specific 400/404/422 error -> rotate slot or try fallback model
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

function buildLanguageInstruction(lang: StudyLanguage): string {
  if (lang === 'id') {
    return 'Gunakan Bahasa Indonesia akademis yang jelas dan natural untuk seluruh soal, opsi, istilah glosarium, dan pembahasan.';
  }
  if (lang === 'en') {
    return 'Use clear, natural academic English for all questions, options, glossary terms, and explanations.';
  }
  return 'Match the primary language of the user topic/materials (Indonesian if the material/topic is Indonesian, English if English; preserve technical terms naturally).';
}

interface RawAiQuestion {
  reasoningScratchpad?: string;
  question?: string;
  options?: unknown[];
  correctIndex?: number;
  explanationBullets?: unknown[];
  glossaryTerms?: Array<{ term?: string; definition?: string }>;
  appliedIndicators?: VariabilityIndicatorId[];
  coveredChecklistIds?: string[];
  visualGraph?: ScientificGraphSpec | null;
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

  const normalized: QuestionItem[] = [];

  params.rawList.forEach((raw, idx) => {
    const qText = String(raw?.question || '').trim();
    if (qText.length < 8) return;

    const opts = Array.isArray(raw.options)
      ? raw.options
          .map((o) => String(o ?? '').trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];
    if (opts.length < 2) return;
    while (opts.length < 4) opts.push(`Pilihan ${opts.length + 1}`);

    const rawIdx = typeof raw.correctIndex === 'number' ? Math.round(raw.correctIndex) : 0;
    const correctIdx = rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;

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

    const bullets = Array.isArray(raw.explanationBullets)
      ? raw.explanationBullets.map((b) => String(b ?? '').trim()).filter(Boolean)
      : [];
    if (bullets.length === 0 && scratchpad) {
      bullets.push(scratchpad.slice(0, 280));
    }

    normalized.push({
      id: `q-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      question: qText,
      options: [opts[0], opts[1], opts[2], opts[3]],
      correctIndex: correctIdx,
      explanationBullets: bullets,
      glossaryTerms: Array.isArray(raw.glossaryTerms)
        ? raw.glossaryTerms
            .filter((g) => g && g.term && g.definition)
            .map((g) => ({ term: String(g.term), definition: String(g.definition) }))
        : [],
      difficultyLikert: params.likertLevel,
      activeIndicators: applied.length > 0 ? applied : params.activeIndicators.slice(0, 4),
      visualGraph: validGraph,
      coarenaRequestId: params.requestId,
      generatedBySlot: params.usedSlotIndex,
      modelId: params.modelId,
      userAnswerIndex: null,
      userRating: null,
      coveredChecklistIds: resolvedChecklistIds,
      coveredChecklistLabels: resolvedChecklistLabels,
      reasoningScratchpad: scratchpad || undefined,
      modelThinking: params.modelThinking?.trim() || undefined,
    });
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
      "reasoningScratchpad": "1 sentence proving why the answer is uniquely correct",
      "question": "Clear question stem",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanationBullets": ["Why the answer is correct", "Why key distractor fails"],
      "glossaryTerms": [{ "term": "keyword", "definition": "short definition" }],
      "appliedIndicators": ["bloom_depth"],
      "coveredChecklistIds": ["chk-1"]
    }
  ]
}`
    : `{
  "questions": [
    {
      "reasoningScratchpad": "Brief 1-2 sentence verification proving the unique right option",
      "question": "Question text...",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctIndex": 0,
      "explanationBullets": [
        "Concise point 1 explaining why the correct answer works",
        "Concise point 2 contrasting key mechanism or misconception"
      ],
      "glossaryTerms": [
        { "term": "exact keyword in question or explanation", "definition": "1-2 sentence definition" }
      ],
      "appliedIndicators": ["bloom_depth", "scenario_framing"],
      "coveredChecklistIds": ["chk-1"],
      "visualGraph": null
    }
  ]
}`;

  const systemPrompt = `You are an expert adaptive assessment designer.
${buildLanguageInstruction(studySet.language)}

DIFFICULTY CALIBRATION (Likert ${likertLevel}/6 — ${likertMeta.labelEn}):
${likertMeta.shortDescEn}

VARIABILITY INDICATORS:
${indicatorBlock || '- Ensure clear conceptual variation across questions.'}
${checklistMandate}

OUTPUT FORMAT — Return ONLY a single valid JSON object (no markdown fences, no commentary, escape backslashes like \\\\frac in LaTeX):
${schemaExample}

Rules:
- Exactly 4 options per question. Vary correctIndex across 0, 1, 2, 3.
- Every glossaryTerms[].term MUST appear in the question or explanationBullets.
- Keep strings concise so JSON never truncates.
${MATH_AND_STABILO_JSON_RULES}${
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

  const userPrompt = `Generate ${count} unique multiple-choice question(s) at Likert ${likertLevel}/6 from this study context:\n\n${params.context.slice(
    0,
    leanMode ? 10500 : 18500
  )}${avoidBlock}`;

  const batchLabel = params.batchLabel || `${count} soal`;

  params.onTraceEvent?.({
    id: makeTraceId(),
    timestamp: Date.now(),
    phase: 'dispatch',
    slotIndex: params.activeSlotIndex,
    modelId: resolveModelForSlot(params.activeSlotIndex, params.model, params.slotModelOverrides),
    batchLabel,
    title: `Mengirim ${batchLabel} (${leanMode ? 'Mode Ringkas' : 'Streaming SSE'})`,
    detail: `Memulai generasi melalui Slot ${params.activeSlotIndex} pada tingkat kesulitan Likert ${likertLevel}/6.`,
  });

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    slotModelOverrides: params.slotModelOverrides,
    availableModels: params.availableModels,
    allowModelFallback: true,
    preferLightweightFallback: leanMode,
    temperature: likertLevel >= 4 ? 0.6 : 0.5,
    maxTokens: leanMode ? 2400 : 3800,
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
        '{"questions":[{"reasoningScratchpad":"string","question":"string","options":["A","B","C","D"],"correctIndex":0,"explanationBullets":["string"],"glossaryTerms":[{"term":"string","definition":"string"}]}]}',
      slots: params.slots,
      preferredSlotIndex: result.usedSlotIndex,
      model: params.model,
      slotModelOverrides: params.slotModelOverrides,
      maxTokens: 2800,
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
    phase: normalized.length > 0 ? 'complete' : 'parse_repair',
    slotIndex: result.usedSlotIndex,
    modelId: result.modelId,
    batchLabel,
    title: `${normalized.length}/${count} soal selesai via Slot ${result.usedSlotIndex}`,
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
  let lastUsedSlot = liveActiveSlot;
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

    // Tier 3: Adaptive Split-Batch Halving (e.g., 4 -> 2+2 or 2 -> 1+1) with leanMode + lightweight model preference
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
          slotIndex: assignedSlotIndex,
          batchLabel,
          title: `Pemecahan batch adaptif (${subCounts.join(' + ')})`,
          detail: 'Mengaktifkan mode ringkas dan rantai model ringan cadangan.',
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

  // True Multi-Key Pooling: Round-Robin + Concurrency-Bounded Parallel Workers when multiple chunks & slots exist
  if (chunkSizes.length > 1 && healthyRanked.length >= 2) {
    const concurrency = Math.min(3, healthyRanked.length, chunkSizes.length);
    const roundRobinPreview = chunkSizes
      .map((_, bIdx) => `B${bIdx + 1}→Slot ${healthyRanked[bIdx % healthyRanked.length].slotIndex}`)
      .join(' · ');

    params.onTraceEvent?.({
      id: makeTraceId(),
      timestamp: Date.now(),
      phase: 'parallel',
      title: `Eksekusi paralel ${concurrency} worker lintas ${healthyRanked.length} API key`,
      detail: `Distribusi round-robin: ${roundRobinPreview}`,
    });

    let cursor = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < chunkSizes.length) {
        const bIdx = cursor++;
        const assignedSlot = healthyRanked[bIdx % healthyRanked.length].slotIndex;
        await runChunkWorker(bIdx, assignedSlot);
      }
    });
    await Promise.all(workers);
  } else {
    // Single batch or single healthy key: round-robin if healthy keys > 1
    for (let bIdx = 0; bIdx < chunkSizes.length; bIdx++) {
      const assignedSlot =
        healthyRanked.length > 0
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

  // Non-blocking Blind Cross-Slot Verification for high-difficulty HOTS (Likert >= 4) on small AI batches
  const aiOnly = finalQuestions.filter((q) => !q.isLocalFallback);
  const standbySlot = liveSlots.find(
    (s) =>
      s.slotIndex !== lastUsedSlot &&
      s.apiKey.trim().length > 0 &&
      s.status !== 'invalid' &&
      s.status !== 'exhausted'
  );
  if (likertLevel >= 4 && standbySlot && aiOnly.length > 0 && aiOnly.length <= 4) {
    try {
      params.onTraceEvent?.({
        id: makeTraceId(),
        timestamp: Date.now(),
        phase: 'verify_hots',
        slotIndex: standbySlot.slotIndex,
        modelId: resolveModelForSlot(standbySlot.slotIndex, params.model, params.slotModelOverrides),
        title: `Verifikasi silang blind HOTS oleh Slot ${standbySlot.slotIndex}`,
        detail: `Mengecek ulang ${aiOnly.length} soal Likert ${likertLevel}/6 tanpa melihat kunci asli.`,
      });

      const blindPayload = aiOnly.map((q, idx) => ({
        index: idx,
        question: q.question,
        options: q.options,
      }));
      const verifyRes = await callCoarenaWithFailover({
        slots: liveSlots,
        activeSlotIndex: standbySlot.slotIndex,
        model: params.model,
        slotModelOverrides: params.slotModelOverrides,
        availableModels: params.availableModels,
        allowModelFallback: false,
        temperature: 0.15,
        maxTokens: 1800,
        useJsonMode: true,
        messages: [
          {
            role: 'system',
            content: `You are an independent blind exam verifier. Solve each question step-by-step WITHOUT seeing any answer key.
Return ONLY valid JSON:
{
  "checks": [
    {
      "index": 0,
      "derivation": "Brief step-by-step verification",
      "chosenIndex": 0,
      "isAmbiguous": false,
      "note": "Brief justification if corrected"
    }
  ]
}`,
          },
          {
            role: 'user',
            content: `Verify these ${blindPayload.length} questions:\n${JSON.stringify(blindPayload)}`,
          },
        ],
        onSlotsChange: syncSlots,
        onActiveSlotChange: () => {
          // Keep user's primary active slot intact
        },
        onRotationNotice: params.onRotationNotice,
      });

      const verifyParsed = parseJsonResilient<{
        checks?: Array<{
          index: number;
          derivation?: string;
          chosenIndex: number;
          isAmbiguous?: boolean;
          note?: string;
        }>;
      }>(verifyRes.content);

      if (Array.isArray(verifyParsed?.checks)) {
        const aiIds = new Set(aiOnly.map((q) => q.id));
        let aiCounter = 0;
        let correctedCount = 0;
        finalQuestions = finalQuestions.map((q) => {
          if (!aiIds.has(q.id)) return q;
          const idx = aiCounter++;
          const chk = verifyParsed.checks!.find((c) => c.index === idx);
          if (!chk || typeof chk.chosenIndex !== 'number') return q;
          const derivationText = chk.derivation?.trim() || chk.note?.trim();
          if (
            chk.chosenIndex >= 0 &&
            chk.chosenIndex <= 3 &&
            chk.chosenIndex !== q.correctIndex &&
            !chk.isAmbiguous
          ) {
            correctedCount++;
            return {
              ...q,
              correctIndex: chk.chosenIndex,
              verificationDerivation: derivationText,
              explanationBullets: [
                ...(chk.note ? [`[Verifikasi Silang] ${chk.note}`] : []),
                ...q.explanationBullets,
              ],
            };
          }
          return derivationText ? { ...q, verificationDerivation: derivationText } : q;
        });

        params.onTraceEvent?.({
          id: makeTraceId(),
          timestamp: Date.now(),
          phase: 'verify_hots',
          slotIndex: verifyRes.usedSlotIndex,
          modelId: verifyRes.modelId,
          title: `Verifikasi HOTS selesai (${correctedCount} kunci dikoreksi)`,
          detail: `Derivasi verifikasi tersimpan pada masing-masing soal.`,
          latencyMs: verifyRes.latencyMs,
        });
      }
    } catch {
      // Blind cross-check is strictly non-blocking
    }
  }

  return {
    questions: finalQuestions,
    usedSlotIndex: lastUsedSlot,
    requestId: lastRequestId,
  };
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
    maxTokens: 1900,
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
    explanationBullets?: unknown[];
    glossaryTerms?: Array<{ term?: string; definition?: string }>;
  }>(result.content);

  const opts = Array.isArray(parsed.options)
    ? parsed.options.slice(0, 4).map((o) => String(o ?? '').trim()).filter(Boolean)
    : [];
  while (opts.length < 4) opts.push(`Pilihan ${opts.length + 1}`);
  const rawIdx = typeof parsed.correctIndex === 'number' ? Math.round(parsed.correctIndex) : 0;
  const correctIdx = rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;

  return {
    id: `q-rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    question: String(parsed.question || originalQuestion.question).trim(),
    options: [opts[0], opts[1], opts[2], opts[3]],
    correctIndex: correctIdx,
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
  checklistTopics?: Array<{
    topic?: string;
    keyConcepts?: unknown[];
    sourceKeywords?: unknown[];
    sourceSnippet?: string;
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
    allowModelFallback: true,
    preferLightweightFallback: params.leanMode,
    temperature: 0.3,
    maxTokens: params.leanMode ? 2800 : 4200,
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
      maxTokens: 3200,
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
      phase: 'dispatch',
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
      maxTokens: 2800,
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

  const systemPrompt = `You are TheaLearn's interactive AI Tutor. ${buildLanguageInstruction(
    studySet.language
  )}
You are helping a student deeply understand this specific question:
Question: "${question.question}"
Options: ${question.options.map((o, i) => `${i + 1}) ${o}`).join(' | ')}
Correct Answer: "${question.options[question.correctIndex]}"
Student's Selected Answer: ${
    typeof question.userAnswerIndex === 'number'
      ? `"${question.options[question.userAnswerIndex]}"`
      : 'Not answered yet'
  }
Reference Explanation:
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
    maxTokens: 1800,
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
    maxTokens: 2600,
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

  const formatted = targetMistakes
    .map(
      (m, idx) =>
        `${idx + 1}. [${m.source}] Q: ${m.question.question}\n   Chosen (Wrong): ${
          m.question.options[m.userSelectedIndex] ?? 'None'
        }\n   Correct: ${m.question.options[m.question.correctIndex]}`
    )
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
${buildLanguageInstruction(params.studySet.language)}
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

  const weakPrompt = pool
    .map(
      (m, i) =>
        `${i + 1}. Q: ${m.question.question} | Correct: ${
          m.question.options[m.question.correctIndex]
        } | Wrong chosen: ${m.question.options[m.userSelectedIndex] ?? '-'}`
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
    maxTokens: 3400,
    useJsonMode: true,
    messages: [
      {
        role: 'system',
        content: `You are an adaptive remediation designer creating a Weak-Spot Drill.
${buildLanguageInstruction(params.studySet.language)}
Target difficulty: Likert ${likertLevel}/6.
Generate ${params.count} fresh, varied multiple-choice questions targeting the misconceptions below.
${MATH_AND_STABILO_JSON_RULES}
Return ONLY valid JSON:
{
  "questions": [
    {
      "reasoningScratchpad": "Brief verification of the exact correct option",
      "question": "Question text...",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctIndex": 0,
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

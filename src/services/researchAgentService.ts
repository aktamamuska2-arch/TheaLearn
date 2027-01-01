import {
  AgentExecutionStep,
  ApiKeySlot,
  QuestionItem,
  ResearchChannel,
  ResearchDepth,
  ResearchDiagramEdge,
  ResearchDiagramNode,
  ResearchMatrixTable,
  ResearchProject,
  ResearchReportSection,
  ResearchRoleAssignment,
  ResearchSource,
  ScientificGraphSpec,
  SlotModelOverrides,
  StudyLanguage,
} from '../types';
import { getDefaultIndicatorsForLikert } from '../constants/variability';
import { DEFAULT_SLOT_MODEL_OVERRIDES } from '../constants/agentRoles';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
import { parseJsonResilient } from '../utils/jsonResilient';
import {
  beginAiActivity,
  emitAiTraceEvent,
  endAiActivity,
  getAiActivityDisplayLabel,
  updateAiActivity,
  updateLiveThinking,
} from '../utils/aiActivityTracker';
import {
  buildProviderRequestHeaders,
  getProviderDisplayName,
  resolveEffectiveModelForProvider,
  resolveSlotProvider,
} from '../utils/aiProvider';
import {
  CUSTOM_RATE_WAIT_CAP_MS,
  CustomRateBlock,
  formatCustomRateBlockMessage,
  hasActiveCustomRateLimits,
  pickPrimaryWaitableBlock,
  tryAcquireCustomSlotLimit,
  waitForCustomRateAvailability,
} from '../utils/customRateLimiter';

export function getHealthySlots(slots: ApiKeySlot[]): ApiKeySlot[] {
  return slots.filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );
}

export function buildHeterogeneousRoster(
  slots: ApiKeySlot[],
  defaultModel: string,
  slotModelOverrides: SlotModelOverrides = {}
): ResearchRoleAssignment[] {
  const healthy = getHealthySlots(slots);
  if (healthy.length < 2) {
    return [];
  }

  const pickModel = (slot: ApiKeySlot) => {
    const provider = resolveSlotProvider(slot);
    if (provider === 'custom') {
      return resolveEffectiveModelForProvider(
        provider,
        slot.customModel?.trim() || slotModelOverrides[slot.slotIndex]?.trim() || defaultModel,
        slotModelOverrides[slot.slotIndex],
        undefined,
        { slotIndex: slot.slotIndex, customModel: slot.customModel }
      );
    }
    const requested =
      slotModelOverrides[slot.slotIndex]?.trim() ||
      DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] ||
      defaultModel;
    return resolveEffectiveModelForProvider(
      provider,
      requested,
      slotModelOverrides[slot.slotIndex],
      undefined,
      { slotIndex: slot.slotIndex }
    );
  };

  const assignments: ResearchRoleAssignment[] = [];

  if (healthy.length === 2) {
    const [k1, k2] = healthy;
    assignments.push(
      {
        roleId: 'orchestrator',
        roleTitleId: 'Orchestrator & Penulis Utama',
        roleTitleEn: 'Orchestrator & Lead Synthesis Writer',
        responsibilityId:
          'Merancang strategi, menulis custom prompt bawahan, mengevaluasi revisi, serta menyusun laporan & diagram Excalidraw.',
        responsibilityEn:
          'Plans strategy, authors subordinate prompts, evaluates revisions, and writes the final dossier & Excalidraw diagram.',
        slotIndex: k1.slotIndex,
        slotLabel: k1.label,
        modelId: pickModel(k1),
      },
      {
        roleId: 'explorer',
        roleTitleId: 'Eksplorer, Kritikus & Wakil Pengawas',
        roleTitleEn: 'Explorer, Critic & Cross-Watchdog Deputy',
        responsibilityId:
          'Menambang bukti [C#], mengaudit klaim, serta bertindak sebagai Wakil yang memperingatkan Orchestrator saat rencana/rangkuman melenceng.',
        responsibilityEn:
          'Harvests [C#] evidence, audits claims, and serves as Deputy Watchdog warning the Orchestrator on plan/output drift.',
        slotIndex: k2.slotIndex,
        slotLabel: k2.label,
        modelId: pickModel(k2),
      }
    );
    return assignments;
  }

  if (healthy.length === 3) {
    const [k1, k2, k3] = healthy;
    assignments.push(
      {
        roleId: 'orchestrator',
        roleTitleId: 'Orchestrator & Evaluator',
        roleTitleEn: 'Orchestrator & Evaluator',
        responsibilityId:
          'Memecah topik, membuat custom prompt non-tumpang-tindih, mengarahkan pencarian ulang bila ada celah.',
        responsibilityEn:
          'Decomposes topics, authors non-overlapping prompts, and triggers targeted follow-up edits.',
        slotIndex: k1.slotIndex,
        slotLabel: k1.label,
        modelId: pickModel(k1),
      },
      {
        roleId: 'explorer',
        roleTitleId: 'Eksplorer & Auditor Sumber',
        roleTitleEn: 'Source Explorer & Fact Auditor',
        responsibilityId:
          'Mengekstrak bukti berlabel [C#] dari multi-kanal serta melakukan audit skeptis atas klaim.',
        responsibilityEn:
          'Extracts [C#]-tagged evidence across channels and audits weak assertions.',
        slotIndex: k2.slotIndex,
        slotLabel: k2.label,
        modelId: pickModel(k2),
      },
      {
        roleId: 'writer',
        roleTitleId: 'Wakil Pengawas + Penulis & Arsitek Excalidraw',
        roleTitleEn: 'Deputy Watchdog + Writer & Excalidraw Architect',
        responsibilityId:
          'Mengawasi & memperingatkan Orchestrator saat menganggur di fase awal, lalu menyusun laporan & papan Excalidraw.',
        responsibilityEn:
          'Supervises and warns the Orchestrator while idle in early phases, then builds the dossier & Excalidraw board.',
        slotIndex: k3.slotIndex,
        slotLabel: k3.label,
        modelId: pickModel(k3),
      }
    );
    return assignments;
  }

  const [k1, k2, k3, k4, k5, k6] = healthy;
  assignments.push(
    {
      roleId: 'orchestrator',
      roleTitleId: 'Orchestrator (Komando & Custom Prompt)',
      roleTitleEn: 'Orchestrator (Command & Prompt Architect)',
      responsibilityId:
        'Mengomando tim, menjaga disiplin sitasi [C#], dan mengeluarkan instruksi revisi mid-flight.',
      responsibilityEn:
        'Commands the team, enforces canonical [C#] citations, and dispatches mid-flight revisions.',
      slotIndex: k1.slotIndex,
      slotLabel: k1.label,
      modelId: pickModel(k1),
    },
    {
      roleId: 'explorer',
      roleTitleId: 'Eksplorer Web, Video & Akademik',
      roleTitleEn: 'Web, Video & Academic Explorer',
      responsibilityId:
        'Menyaring fakta kunci, mekanisme, dan konteks lintas sumber publik terindeks [C#].',
      responsibilityEn:
        'Distills core facts, mechanisms, and cross-channel context indexed by [C#].',
      slotIndex: k2.slotIndex,
      slotLabel: k2.label,
      modelId: pickModel(k2),
    },
    {
      roleId: 'critic',
      roleTitleId: 'Kritikus Skeptis & Verifikator Silang',
      roleTitleEn: 'Skeptic Critic & Cross-Verifier',
      responsibilityId:
        'Mencari bias, kontradiksi antar-sumber, klaim tanpa rujukan, dan merumuskan query pelengkap.',
      responsibilityEn:
        'Detects bias, source contradictions, unsupported claims, and recommends follow-up queries.',
      slotIndex: k3.slotIndex,
      slotLabel: k3.label,
      modelId: pickModel(k3),
    },
    {
      roleId: 'writer',
      roleTitleId: 'Penulis Dossier & Arsitek Excalidraw',
      roleTitleEn: 'Dossier Writer & Excalidraw Architect',
      responsibilityId:
        'Menyusun narasi riset mendalam, pembahasan tiap node, dan relasi di papan Excalidraw.',
      responsibilityEn:
        'Authors the digital dossier, per-node deep discussions, and Excalidraw whiteboard topology.',
      slotIndex: k4.slotIndex,
      slotLabel: k4.label,
      modelId: pickModel(k4),
    }
  );

  if (k5) {
    assignments.push({
      roleId: 'deputy',
      roleTitleId: 'Wakil Orchestrator & Pengawas Protokol',
      roleTitleEn: 'Deputy Orchestrator & Protocol Watchdog',
      responsibilityId:
        'Bot pengawas independen yang memantau kepatuhan Orchestrator, memberi peringatan celah, dan memulihkan output rusak.',
      responsibilityEn:
        'Independent supervisor bot monitoring Orchestrator compliance, issuing warnings, and recovering broken outputs.',
      slotIndex: k5.slotIndex,
      slotLabel: k5.label,
      modelId: pickModel(k5),
    });
  }

  if (k6) {
    assignments.push({
      roleId: 'analyst',
      roleTitleId: 'Analis Kuantitatif, Grafik & Arsitek Kuis',
      roleTitleEn: 'Quantitative Analyst, Graph & Quiz Architect',
      responsibilityId:
        'Mengekstrak tren numerik/Kartesius dari sumber serta merancang draf soal kuis siap-latih.',
      responsibilityEn:
        'Extracts quantitative/Cartesian graphs and prepares starter quiz questions.',
      slotIndex: k6.slotIndex,
      slotLabel: k6.label,
      modelId: pickModel(k6),
    });
  }

  return assignments;
}

/**
 * Picks the least-loaded / not-yet-working healthy slot to serve as Deputy Watchdog
 * supervising the target role (typically the Orchestrator).
 */
function pickLeastLoadedDeputySlot(
  slots: ApiKeySlot[],
  missionCallCount: Record<number, number>,
  excludeSlotIndex: number
): ApiKeySlot | null {
  const healthy = getHealthySlots(slots);
  if (healthy.length === 0) return null;
  const candidates = healthy.filter((s) => s.slotIndex !== excludeSlotIndex);
  const pool = candidates.length > 0 ? candidates : healthy;

  return [...pool].sort((a, b) => {
    const loadA = missionCallCount[a.slotIndex] || 0;
    const loadB = missionCallCount[b.slotIndex] || 0;
    if (loadA !== loadB) return loadA - loadB;
    return (a.requestCount || 0) - (b.requestCount || 0);
  })[0];
}

async function callSlotAgent(params: {
  slots: ApiKeySlot[];
  preferredSlotIndex: number;
  preferredModelId: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  reasoningMode?: 'disabled' | 'low' | 'default';
  activityId?: string;
  phaseLabel?: string;
  signal?: AbortSignal;
  missionCallCount: Record<number, number>;
  onSlotsChange: (updated: ApiKeySlot[]) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ content: string; thinking?: string; usedSlotIndex: number; modelId: string }> {
  const ordered = [
    ...params.slots.filter((s) => s.slotIndex === params.preferredSlotIndex),
    ...params.slots.filter((s) => s.slotIndex !== params.preferredSlotIndex),
  ].filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );

  if (ordered.length === 0) {
    throw new Error('Tidak ada API key sehat tersisa untuk menyelesaikan orkestrasi agen.');
  }

  let workingSlots = params.slots.map((s) => ({ ...s }));
  let lastError = 'Coarena agent call failed';
  const hasCustomRateLimitedSlot = ordered.some(
    (s) => resolveSlotProvider(s) === 'custom' && hasActiveCustomRateLimits(s.customRateLimits)
  );
  const maxWaitRounds = hasCustomRateLimitedSlot ? 6 : 0;

  for (let waitRound = 0; waitRound <= maxWaitRounds; waitRound++) {
    const customRateBlocks: CustomRateBlock[] = [];

    for (let i = 0; i < ordered.length; i++) {
      const candidate = ordered[i];
      if (params.signal?.aborted) {
        throw new Error('Riset dibatalkan oleh pengguna.');
      }

      const currentSlot = workingSlots.find((s) => s.slotIndex === candidate.slotIndex);
      if (currentSlot && (currentSlot.status === 'invalid' || currentSlot.status === 'exhausted')) {
        continue;
      }

      const provider = resolveSlotProvider(candidate);
      const effectiveModel = resolveEffectiveModelForProvider(
        provider,
        params.preferredModelId,
        undefined,
        undefined,
        { slotIndex: candidate.slotIndex, customModel: candidate.customModel }
      );
      if (provider === 'custom' && (!effectiveModel || !(candidate.customBaseUrl || '').trim())) {
        lastError = `Slot ${candidate.slotIndex} (Custom AI) belum lengkap (Base URL / model).`;
        continue;
      }

      const rateLease =
        provider === 'custom'
          ? tryAcquireCustomSlotLimit(candidate)
          : { ok: true as const, release: () => {}, enforced: false };
      if (!rateLease.ok) {
        customRateBlocks.push(rateLease.block);
        lastError = formatCustomRateBlockMessage(rateLease.block, 'id');
        continue;
      }

      if (params.activityId) {
        updateAiActivity(params.activityId, {
          slotIndex: candidate.slotIndex,
          modelId: effectiveModel,
          ...(params.phaseLabel
            ? { phaseLabelId: params.phaseLabel, phaseLabelEn: params.phaseLabel }
            : {}),
        });
      }

      const effectiveReasoningMode: 'disabled' | 'low' | 'default' =
        params.reasoningMode ?? ((params.maxTokens ?? 3200) <= 1800 ? 'disabled' : 'low');

      try {
      const res = await fetch('/api/coarena/chat', {
        method: 'POST',
        signal: params.signal,
        headers: buildProviderRequestHeaders(candidate, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          model: effectiveModel,
          messages: [
            { role: 'system', content: params.systemPrompt },
            { role: 'user', content: params.userPrompt },
          ],
          temperature: params.temperature ?? 0.35,
          reasoning_mode: effectiveReasoningMode,
          thinking_summaries: provider === 'gemini' ? effectiveReasoningMode !== 'disabled' : undefined,
          max_tokens:
            (params.maxTokens ?? 3200) <= 1800
              ? params.maxTokens ?? 1800
              : Math.max(params.maxTokens ?? 3200, 6144),
        }),
      });

      const parsed = await parseJsonResponseSafe<{
        choices?: Array<{ message?: { content?: string; reasoning_content?: string; reasoning?: string } }>;
        error?: { message?: string };
      }>(res);

      if (parsed.isHtml) {
        throw new Error(formatHtmlBackendError('/api/coarena/chat', parsed.status));
      }

      const data = parsed.data;
      if (parsed.ok && data) {
        const messageObj = data?.choices?.[0]?.message;
        const content = messageObj?.content;
        const thinkingText = (messageObj?.reasoning_content || messageObj?.reasoning || '').trim();
        if (typeof content === 'string' && content.trim()) {
          if (thinkingText) {
            updateLiveThinking({
              text: thinkingText,
              activityId: params.activityId,
              activityKind: 'deep_research',
              activityLabelId: getAiActivityDisplayLabel('deep_research', 'id'),
              activityLabelEn: getAiActivityDisplayLabel('deep_research', 'en'),
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              isWritingOutput: false,
              updatedAt: Date.now(),
            });
            if (params.activityId) {
              updateAiActivity(params.activityId, {
                hasThinking: true,
                thinkingChars: thinkingText.length,
                outputChars: content.length,
              });
            }
            emitAiTraceEvent({
              id: `dr-think-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: Date.now(),
              phase: 'stream_thinking',
              activityKind: 'deep_research',
              activityLabel: getAiActivityDisplayLabel('deep_research', 'id'),
              slotIndex: candidate.slotIndex,
              modelId: effectiveModel,
              batchLabel: params.phaseLabel,
              title: `Jejak berpikir Deep Research (${thinkingText.length} karakter)`,
              detail: thinkingText.slice(0, 220),
            });
          } else if (params.activityId) {
            updateAiActivity(params.activityId, {
              outputChars: content.length,
            });
          }
          params.missionCallCount[candidate.slotIndex] =
            (params.missionCallCount[candidate.slotIndex] || 0) + 1;
          workingSlots = workingSlots.map((s) =>
            s.slotIndex === candidate.slotIndex
              ? {
                  ...s,
                  lastUsedAt: Date.now(),
                  lastError: undefined,
                  requestCount: (s.requestCount || 0) + 1,
                }
              : s
          );
          params.onSlotsChange(workingSlots);
          return {
            content,
            thinking: thinkingText || undefined,
            usedSlotIndex: candidate.slotIndex,
            modelId: effectiveModel,
          };
        }
        lastError = 'Respons agen kosong.';
        // Rotate to next slot on empty output
        if (i < ordered.length - 1) continue;
      } else {
        const errMsg = data?.error?.message || `HTTP ${res.status}`;
        lastError = errMsg;
        const isAuth = res.status === 401 || res.status === 403;
        const isLimit = res.status === 429 || res.status === 402 || res.status >= 500;
        if (isAuth || isLimit) {
          workingSlots = workingSlots.map((s) =>
            s.slotIndex === candidate.slotIndex
              ? {
                  ...s,
                  status: isAuth ? 'invalid' : 'exhausted',
                  lastError: errMsg,
                  lastUsedAt: Date.now(),
                }
              : s
          );
          params.onSlotsChange(workingSlots);
          const nextSlot = ordered[i + 1];
          if (nextSlot && params.onRotationNotice) {
            params.onRotationNotice(
              `Agen Slot ${candidate.slotIndex} (${getProviderDisplayName(provider)}) gagal (${errMsg}) -> dialihkan ke Slot ${nextSlot.slotIndex} (${getProviderDisplayName(resolveSlotProvider(nextSlot))})`
            );
          }
          continue;
        }
        // Non-auth/limit error (e.g., model quirk) -> still try next slot if available
        if (i < ordered.length - 1) continue;
      }
    } catch (err) {
      if (params.signal?.aborted) {
        throw new Error('Riset dibatalkan oleh pengguna.');
      }
      lastError = err instanceof Error ? err.message : 'Network/Timeout error';
      if (i < ordered.length - 1) continue;
    } finally {
      rateLease.release();
    }
    }

    if (waitRound < maxWaitRounds && customRateBlocks.length > 0) {
      const primaryBlock = pickPrimaryWaitableBlock(customRateBlocks);
      if (
        primaryBlock &&
        (primaryBlock.reason === 'concurrency' ||
          (primaryBlock.retryAfterMs !== null && primaryBlock.retryAfterMs <= CUSTOM_RATE_WAIT_CAP_MS))
      ) {
        params.onRotationNotice?.(
          formatCustomRateBlockMessage(primaryBlock, 'id', { waiting: true })
        );
        try {
          const waitRes = await waitForCustomRateAvailability(customRateBlocks, {
            signal: params.signal,
            maxWaitMs: CUSTOM_RATE_WAIT_CAP_MS,
          });
          if (waitRes.waited) continue;
        } catch (err) {
          if (params.signal?.aborted) {
            throw new Error('Riset dibatalkan oleh pengguna.');
          }
          throw err;
        }
      }
    }
    break;
  }

  throw new Error(lastError);
}

/**
 * If an agent's output fails JSON parsing, the least-busy Deputy Watchdog
 * attempts to repair/extract valid JSON before falling back deterministically.
 */
async function parseWithDeputyRecovery<T>(params: {
  rawText: string;
  schemaHint: string;
  slots: ApiKeySlot[];
  defaultModel: string;
  slotModelOverrides: SlotModelOverrides;
  missionCallCount: Record<number, number>;
  excludeSlotIndex: number;
  signal?: AbortSignal;
  onSlotsChange: (updated: ApiKeySlot[]) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<{ data: T | null; repairedBySlot?: number }> {
  try {
    return { data: parseJsonResilient<T>(params.rawText) };
  } catch {
    const deputy = pickLeastLoadedDeputySlot(
      params.slots,
      params.missionCallCount,
      params.excludeSlotIndex
    );
    if (!deputy) return { data: null };

    const deputyModel =
      params.slotModelOverrides[deputy.slotIndex]?.trim() || params.defaultModel;

    try {
      const repairRes = await callSlotAgent({
        slots: params.slots,
        preferredSlotIndex: deputy.slotIndex,
        preferredModelId: deputyModel,
        systemPrompt:
          'Kamu adalah Wakil Orchestrator Pemulihan JSON. Ubah teks mentah berikut menjadi JSON VALID sesuai skema tanpa komentar atau markdown.',
        userPrompt: `Skema Target:\n${params.schemaHint}\n\nTeks Mentah:\n${params.rawText.slice(0, 8000)}`,
        temperature: 0.1,
        maxTokens: 3200,
        reasoningMode: 'disabled',
        signal: params.signal,
        missionCallCount: params.missionCallCount,
        onSlotsChange: params.onSlotsChange,
        onRotationNotice: params.onRotationNotice,
      });
      return {
        data: parseJsonResilient<T>(repairRes.content),
        repairedBySlot: repairRes.usedSlotIndex,
      };
    } catch {
      return { data: null };
    }
  }
}

async function fetchSearchChannels(params: {
  query: string;
  channels: ResearchChannel[];
  fetchTopPages: boolean;
  signal?: AbortSignal;
}): Promise<
  Array<{
    sourceType: ResearchSource['sourceType'];
    title: string;
    url: string;
    authorOrChannel?: string;
    publishedAt?: string;
    excerpt: string;
    fullText: string;
  }>
> {
  const res = await fetch('/api/research/search', {
    method: 'POST',
    signal: params.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: params.query,
      channels: params.channels.filter((c) => c !== 'url'),
      fetchTopPages: params.fetchTopPages,
    }),
  });
  const parsed = await parseJsonResponseSafe<{
    results?: Array<{
      sourceType: ResearchSource['sourceType'];
      title: string;
      url: string;
      authorOrChannel?: string;
      publishedAt?: string;
      excerpt: string;
      fullText: string;
    }>;
  }>(res);
  if (!parsed.ok || parsed.isHtml || !parsed.data) return [];
  return Array.isArray(parsed.data.results) ? parsed.data.results : [];
}

export async function fetchResearchUrlSource(
  url: string,
  signal?: AbortSignal
): Promise<Omit<ResearchSource, 'id'>> {
  const res = await fetch('/api/research/fetch-url', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const parsed = await parseJsonResponseSafe<{
    error?: string;
    sourceType?: ResearchSource['sourceType'];
    isPdf?: boolean;
    title?: string;
    finalUrl?: string;
    authorOrChannel?: string;
    excerpt?: string;
    fullText?: string;
  }>(res);
  if (parsed.isHtml) {
    throw new Error(formatHtmlBackendError('/api/research/fetch-url', parsed.status));
  }
  const data = parsed.data;
  if (!parsed.ok || !data) {
    throw new Error(data?.error || `Gagal mengambil URL (${res.status})`);
  }
  return {
    sourceType: data.sourceType || (data.isPdf ? 'pdf' : 'url'),
    title: data.title || url,
    url: data.finalUrl || url,
    authorOrChannel: data.authorOrChannel,
    excerpt: data.excerpt || '',
    fullText: data.fullText || data.excerpt || '',
    retrievedAt: Date.now(),
  };
}

function extractDomainTermsForScoring(query: string, subQuestions: string[] = []): string[] {
  const combined = `${query} ${subQuestions.join(' ')}`;
  const rawTokens = combined
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length > 2 && !SEARCH_STOP_WORDS.has(w));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of rawTokens) {
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out.slice(0, 28);
}

function scoreSourceRelevance(
  src: Pick<ResearchSource, 'title' | 'url' | 'excerpt' | 'fullText'>,
  domainTerms: string[]
): number {
  if (domainTerms.length === 0) return 1;
  const titleUrl = `${src.title || ''} ${src.url || ''}`.toLowerCase();
  const body = `${src.excerpt || ''} ${(src.fullText || '').slice(0, 4500)}`.toLowerCase();

  let score = 0;
  let uniqueMatchedTerms = 0;
  for (const term of domainTerms) {
    const inTitle = titleUrl.includes(term);
    const inBody = body.includes(term);
    if (inTitle || inBody) uniqueMatchedTerms += 1;
    if (inTitle) score += 3;
    if (inBody) score += 1;
  }

  // Require at least 1 strong title match or 2 distinct body term hits when topic has >=3 domain terms
  if (domainTerms.length >= 3 && uniqueMatchedTerms <= 1 && score < 3) {
    return 0;
  }
  return score;
}

function extractRelevantExcerpts(
  fullText: string,
  domainTerms: string[],
  maxChars: number
): string {
  const clean = (fullText || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;

  // Split into meaningful paragraphs / sentence chunks
  const rawChunks = clean
    .split(/\n{2,}|(?<=[.!?])\s+(?=[A-Z0-9])/g)
    .map((c) => c.trim())
    .filter((c) => c.length >= 35);

  if (rawChunks.length <= 2) {
    return clean.slice(0, maxChars);
  }

  const scored = rawChunks.map((chunk, idx) => {
    const low = chunk.toLowerCase();
    let score = idx === 0 ? 2 : 0; // Keep slight preference for opening context
    for (const term of domainTerms) {
      if (low.includes(term)) score += 3;
    }
    // Boost factual/quantitative density (numbers, %, years, capacity units, corporate/policy nouns)
    if (/\d+/.test(chunk)) score += 2;
    if (/(%|mw|gwh|mwh|kwh|ton|mt|usd|rp|juta|miliar|triliun|billion|million|pt\s|tbk|kementerian|ministry|smelter|hpal|katoda|cathode|anode|battery|baterai)/i.test(chunk)) {
      score += 3;
    }
    // Penalize obvious web boilerplate
    if (/(cookie|privacy policy|subscribe|sign up|menu|navigation|copyright|all rights reserved)/i.test(low)) {
      score -= 5;
    }
    return { idx, chunk, score };
  });

  // Always pick highest-scoring chunks, then restore original reading order
  const picked = new Set<number>();
  let totalLen = 0;
  const sortedByScore = [...scored].sort((a, b) => b.score - a.score || a.idx - b.idx);

  for (const item of sortedByScore) {
    if (totalLen + item.chunk.length + 6 <= maxChars || picked.size === 0) {
      picked.add(item.idx);
      totalLen += item.chunk.length + 5;
    }
    if (totalLen >= maxChars * 0.94) break;
  }

  return scored
    .filter((s) => picked.has(s.idx))
    .map((s) => s.chunk)
    .join('\n...\n')
    .slice(0, maxChars);
}

function buildSourcePacketForPrompt(
  sources: ResearchSource[],
  maxCharsPerSource = 1700,
  domainTerms: string[] = []
): string {
  if (sources.length === 0) {
    return '(Tidak ada sumber eksternal yang berhasil diambil; nyatakan keterbatasan bukti secara jujur.)';
  }
  return sources
    .map((src) => {
      const rawBody = src.fullText || src.excerpt || '';
      const body =
        domainTerms.length > 0
          ? extractRelevantExcerpts(rawBody, domainTerms, maxCharsPerSource)
          : rawBody.slice(0, maxCharsPerSource);
      return `[${src.id}] (${src.sourceType.toUpperCase()}) ${src.title}\nURL: ${
        src.url || 'Berkas lokal pengguna'
      }\nPenulis/Kanal: ${src.authorOrChannel || '-'}\nKonten Terfokus:\n${body}`;
    })
    .join('\n\n====================\n\n');
}

function normalizeGroupedCitationsText(text: string, validIds: Set<string>): string {
  if (!text) return '';
  // Collapse adjacent citation groups like "[C1] [C2] [C3]" or "[C1], [C2]" -> "[C1, C2, C3]"
  const clusterRegex = /((?:\[\s*C\d+(?:\s*(?:,|[-–—])\s*C?\d+)*\s*\](?:\s*[,;]?\s*)?)+)/gi;
  return text.replace(clusterRegex, (match) => {
    const collected: string[] = [];
    const rangeRegex = /C(\d+)\s*[-–—]\s*C?(\d+)/gi;
    const withoutRanges = match.replace(rangeRegex, (_m, aStr, bStr) => {
      const a = Number(aStr);
      const b = Number(bStr);
      if (Number.isFinite(a) && Number.isFinite(b) && b >= a && b - a <= 25) {
        for (let i = a; i <= b; i++) {
          const cid = `C${i}`;
          if ((validIds.size === 0 || validIds.has(cid)) && !collected.includes(cid)) {
            collected.push(cid);
          }
        }
      }
      return ' ';
    });
    const singles = withoutRanges.match(/C\d+/gi) || [];
    for (const s of singles) {
      const cid = s.toUpperCase();
      if ((validIds.size === 0 || validIds.has(cid)) && !collected.includes(cid)) {
        collected.push(cid);
      }
    }
    if (collected.length === 0) return '';
    return `[${collected.join(', ')}] `;
  }).replace(/\s{2,}/g, ' ').trim();
}

function needsMatrixSynthesis(query: string, subQuestions: string[]): boolean {
  const combined = `${query} ${subQuestions.join(' ')}`.toLowerCase();
  return /(matriks|matrix|tabel|table|rantai nilai|value chain|bandingkan|perbandingan|compare|comparison|tahap|stage|ekosistem|peta|mapping|kriteria|kriteria berikut|klasifikasi|evaluasi lintas)/i.test(
    combined
  );
}

function sanitizeCitationIds(rawIds: unknown, validIds: Set<string>): string[] {
  if (!Array.isArray(rawIds)) return [];
  const clean: string[] = [];
  for (const item of rawIds) {
    const s = String(item).trim().toUpperCase().replace(/^\[|\]$/g, '');
    if (validIds.has(s) && !clean.includes(s)) {
      clean.push(s);
    }
  }
  return clean;
}

function normalizeGraphSpec(raw: unknown): ScientificGraphSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const g = raw as Record<string, unknown>;
  const validTypes = [
    'function_plot',
    'cartesian',
    'line_chart',
    'bar_chart',
    'scatter_chart',
    'slope_field',
    'vector_field_2d',
    'contour_plot',
    'polar',
    'parametric',
  ];
  if (!validTypes.includes(String(g.chartType))) return undefined;
  return g as unknown as ScientificGraphSpec;
}

function normalizeMatrices(raw: unknown): ResearchMatrixTable[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const clean: ResearchMatrixTable[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cols = Array.isArray(obj.columns)
      ? obj.columns.map((c) => String(c ?? '').trim()).filter(Boolean)
      : [];
    const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
    if (cols.length < 2 || rawRows.length === 0) continue;

    const rows: string[][] = [];
    for (const r of rawRows) {
      if (!Array.isArray(r)) continue;
      const cells = cols.map((_, idx) => String(r[idx] ?? '').trim() || '—');
      if (cells.some((c) => c !== '—')) {
        rows.push(cells);
      }
    }
    if (rows.length > 0) {
      clean.push({
        title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : undefined,
        columns: cols,
        rows,
      });
    }
  }
  return clean.length > 0 ? clean : undefined;
}

const SEARCH_STOP_WORDS = new Set([
  // Indonesian conversational & prompt boilerplate
  'bagaimana',
  'mengapa',
  'apakah',
  'jelaskan',
  'bandingkan',
  'antara',
  'dengan',
  'yang',
  'dari',
  'untuk',
  'pada',
  'dalam',
  'tentang',
  'terbaru',
  'terkini',
  'memetakan',
  'petakan',
  'ekosistem',
  'industri',
  'seluruh',
  'mencakup',
  'meliputi',
  'buatkan',
  'susun',
  'uraikan',
  'analisis',
  'analisa',
  'identifikasi',
  'evaluasi',
  'berikan',
  'seperti',
  'serta',
  'lainnya',
  'masing',
  'setiap',
  'secara',
  'lengkap',
  'mendalam',
  'terperinci',
  'matriks',
  'tabel',
  'daftar',
  'tahap',
  'kriteria',
  'berikut',
  'dapat',
  'harus',
  'bisa',
  'akan',
  'telah',
  'atau',
  'dan',
  'juga',
  // English prompt boilerplate
  'how',
  'why',
  'what',
  'where',
  'when',
  'which',
  'compare',
  'between',
  'with',
  'from',
  'about',
  'map',
  'analyze',
  'analyse',
  'explain',
  'describe',
  'identify',
  'evaluate',
  'provide',
  'create',
  'matrix',
  'table',
  'comprehensive',
  'ecosystem',
  'industry',
  'including',
  'covering',
  'across',
  'various',
  'other',
  'detailed',
]);

function extractDomainKeywords(text: string, maxWords = 6): string {
  const tokens = text
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 2 && !SEARCH_STOP_WORDS.has(w.toLowerCase()));

  // Deduplicate case-insensitively while prioritizing acronyms / capitalized proper nouns
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (!seen.has(low)) {
      seen.add(low);
      unique.push(tok);
    }
  }
  return unique.slice(0, maxWords).join(' ');
}

function buildCompactFallbackKeywords(query: string): string {
  return extractDomainKeywords(query, 6) || query.replace(/\s+/g, ' ').trim().slice(0, 65);
}

function extractMultiSubQueries(query: string, maxQueries = 3): string[] {
  const rawClauses = query
    .split(/\n+|(?<=[.;?!])\s+|\s+\d+\.\s+/g)
    .map((c) => c.trim())
    .filter((c) => c.length >= 12);

  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (kw: string) => {
    const clean = kw.trim();
    const key = clean.toLowerCase();
    if (clean.split(/\s+/).length >= 2 && !seen.has(key)) {
      seen.add(key);
      candidates.push(clean);
    }
  };

  // First try overall prompt essence
  pushCandidate(buildCompactFallbackKeywords(query));

  // Then extract distinct domain sub-queries from clauses
  for (const clause of rawClauses) {
    const kw = extractDomainKeywords(clause, 6);
    if (kw && kw.split(/\s+/).length >= 2) {
      pushCandidate(kw);
    }
    if (candidates.length >= maxQueries) break;
  }

  return candidates.length > 0 ? candidates.slice(0, maxQueries) : [buildCompactFallbackKeywords(query)];
}

function buildDeterministicFallbackSynthesis(params: {
  query: string;
  projectTitle: string;
  sources: ResearchSource[];
  findings: Array<{ topic: string; claim: string; citationIds?: string[] }>;
  isEn: boolean;
}): {
  executiveSummary: string;
  reportSections: ResearchReportSection[];
  diagramNodes: ResearchDiagramNode[];
  diagramEdges: ResearchDiagramEdge[];
} {
  const srcIds = params.sources.map((s) => s.id);
  const findings =
    params.findings.length > 0
      ? params.findings
      : params.sources.slice(0, 5).map((src) => ({
          topic: src.title.slice(0, 55),
          claim: `${src.excerpt} [${src.id}]`,
          citationIds: [src.id],
        }));

  const summary = params.isEn
    ? `Structured research synthesis on "${params.query}" compiled from ${params.sources.length} verified sources (${srcIds.slice(0, 6).join(', ')}).`
    : `Sintesis riset terstruktur mengenai "${params.query}" disusun dari ${params.sources.length} sumber terverifikasi (${srcIds.slice(0, 6).join(', ')}).`;

  const reportSections: ResearchReportSection[] = findings.slice(0, 5).map((f, idx) => ({
    id: `sec-fallback-${idx + 1}`,
    heading: f.topic || (params.isEn ? `Finding ${idx + 1}` : `Temuan ${idx + 1}`),
    content: f.claim,
    keyTakeaways: [f.claim.slice(0, 180)],
    citationIds: f.citationIds && f.citationIds.length > 0 ? f.citationIds : srcIds.slice(0, 2),
  }));

  const diagramNodes: ResearchDiagramNode[] = [
    {
      id: 'n1',
      title: params.projectTitle.slice(0, 32),
      category: 'thesis',
      stage: 0,
      summary: params.query.slice(0, 90),
      detailedAnalysis: summary,
      citationIds: srcIds.slice(0, 3),
    },
    ...findings.slice(0, 5).map((f, idx) => ({
      id: `n${idx + 2}`,
      title: (f.topic || `Temuan ${idx + 1}`).slice(0, 32),
      category: (idx % 2 === 0 ? 'evidence' : 'mechanism') as ResearchDiagramNode['category'],
      stage: Math.min(3, 1 + Math.floor(idx / 2)),
      summary: f.claim.slice(0, 90),
      detailedAnalysis: f.claim,
      citationIds: f.citationIds && f.citationIds.length > 0 ? f.citationIds : srcIds.slice(0, 2),
    })),
  ];

  const diagramEdges: ResearchDiagramEdge[] = diagramNodes.slice(1).map((n, idx) => ({
    from: idx === 0 ? 'n1' : diagramNodes[idx].id,
    to: n.id,
    label: idx === 0 ? 'fokus' : 'terkait',
  }));

  return { executiveSummary: summary, reportSections, diagramNodes, diagramEdges };
}

const ORCHESTRATOR_META_PROMPT = `Kamu adalah LEAD RESEARCH ORCHESTRATOR dalam arsitektur multi-agen heterogen (anti-tumpang-tindih).
Tugasmu BUKAN menulis laporan di tahap perencanaan, melainkan:
1. Memecah topik riset menjadi sub-pertanyaan tajam & terukur.
2. Menyusun BEBERAPA query pencarian konkret & spesifik domain per kanal (hindari kata generik seperti nama negara saja atau kata perintah "memetakan/analisis").
3. MENULIS CUSTOM PROMPT YANG KONSISTEN DAN SPESIFIK untuk setiap agen bawahan:
   - explorerPrompt: Fokus ekstraksi fakta, angka, proyek nyata, pelaku, mekanisme, dan kronologi berlabel [C#].
   - criticPrompt: Fokus audit skeptis—mencari klaim tanpa rujukan, gap bukti, kontradiksi antar-sumber, dan merumuskan query pelengkap tajam.
   - analystPrompt: Fokus mengekstrak data numerik/persamaan untuk grafik Sains/Kartesius (jika relevan).
   - writerPrompt: Fokus menyusun Dossier terstruktur rapi (Markdown heading/list + tabel matriks terstruktur "matrices" jika diminta pemetaan/perbandingan) + topologi diagram Excalidraw (stage 0..3) dengan sitasi ringkas berkelompok [C1, C2].
   - quizPrompt: Fokus menyusun soal HOTS dari temuan terverifikasi.

Semua custom prompt WAJIB berbagi Protokol Rujukan Kanonik: setiap klaim faktual menyertakan ID sumber [C1, C2] secara rapi tanpa menumpuk tag terpisah di tiap kalimat.
Balas HANYA dalam JSON valid tanpa markdown fence.`;

export interface RunDeepResearchInput {
  projectId: string;
  query: string;
  depth: ResearchDepth;
  language: StudyLanguage;
  enabledChannels: ResearchChannel[];
  seedSources: Array<Omit<ResearchSource, 'id'>>;
  slots: ApiKeySlot[];
  defaultModel: string;
  slotModelOverrides: SlotModelOverrides;
  signal?: AbortSignal;
  onSlotsChange: (updated: ApiKeySlot[]) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress: (patch: Partial<ResearchProject>) => void;
}

export async function runDeepResearchMission(
  input: RunDeepResearchInput
): Promise<ResearchProject> {
  const roster = buildHeterogeneousRoster(
    input.slots,
    input.defaultModel,
    input.slotModelOverrides
  );

  if (roster.length < 2) {
    throw new Error(
      'Mode Deep Research mewajibkan minimal 2 API Key aktif (Coarena / Groq / Google AI Studio) agar Orchestrator, Wakil Pengawas, dan agen bawahan dapat saling mengawasi.'
    );
  }

  let currentSlots = input.slots.map((s) => ({ ...s }));
  const handleSlotsUpdate = (updated: ApiKeySlot[]) => {
    currentSlots = updated;
    input.onSlotsChange(updated);
  };
  const missionCallCount: Record<number, number> = {};

  const orchestratorRole = roster.find((r) => r.roleId === 'orchestrator')!;
  const explorerRole = roster.find((r) => r.roleId === 'explorer')!;
  const criticRole = roster.find((r) => r.roleId === 'critic') || explorerRole;
  const writerRole = roster.find((r) => r.roleId === 'writer') || orchestratorRole;
  const analystRole = roster.find((r) => r.roleId === 'analyst');
  const quizRole = roster.find((r) => r.roleId === 'quiz_architect') || analystRole;

  const isEn = input.language === 'en';
  const langRule =
    input.language === 'id'
      ? 'WAJIB gunakan Bahasa Indonesia akademis yang jernih.'
      : input.language === 'en'
      ? 'MUST write all research prose, diagram labels, and citations in crisp academic English.'
      : 'Match the language of the user research query (Indonesian if Indonesian, English if English).';

  const researchActivityId = beginAiActivity({
    kind: 'deep_research',
    phaseLabelId: `Merencanakan riset: ${input.query.slice(0, 48)}`,
    phaseLabelEn: `Planning research: ${input.query.slice(0, 48)}`,
    slotIndex: orchestratorRole.slotIndex,
    modelId: orchestratorRole.modelId,
  });

  const mapResearchPhaseToTrace = (
    phase: AgentExecutionStep['phase']
  ): 'architect' | 'parallel' | 'critic_substance' | 'builder' | 'arbitrator' => {
    switch (phase) {
      case 'plan':
        return 'architect';
      case 'harvest':
        return 'parallel';
      case 'critique':
      case 'supervise':
        return 'critic_substance';
      case 'revise':
        return 'arbitrator';
      default:
        return 'builder';
    }
  };

  try {
  const trace: AgentExecutionStep[] = [];
  const pushTrace = (step: AgentExecutionStep) => {
    trace.push(step);
    updateAiActivity(researchActivityId, {
      slotIndex: step.slotIndex,
      modelId: step.modelId,
      phaseLabelId: step.outputSummary,
      phaseLabelEn: step.outputSummary,
    });
    emitAiTraceEvent({
      id: `dr-${step.id}`,
      timestamp: step.timestamp,
      phase: mapResearchPhaseToTrace(step.phase),
      activityKind: 'deep_research',
      activityLabel: getAiActivityDisplayLabel('deep_research', 'id'),
      slotIndex: step.slotIndex,
      modelId: step.modelId,
      batchLabel: step.roleTitle,
      title: step.outputSummary,
    });
    input.onProgress({
      agentTrace: [...trace],
      roleAssignments: roster,
      updatedAt: Date.now(),
    });
  };

  const updateLastTrace = (id: string, patch: Partial<AgentExecutionStep>) => {
    const idx = trace.findIndex((t) => t.id === id);
    if (idx !== -1) {
      trace[idx] = { ...trace[idx], ...patch };
      const step = trace[idx];
      if (patch.outputSummary) {
        updateAiActivity(researchActivityId, {
          phaseLabelId: patch.outputSummary,
          phaseLabelEn: patch.outputSummary,
        });
      }
      if (step.status !== 'running') {
        emitAiTraceEvent({
          id: `dr-${step.id}-${step.status}`,
          timestamp: Date.now(),
          phase: step.status === 'warning' ? 'model_fallback' : 'complete',
          activityKind: 'deep_research',
          activityLabel: getAiActivityDisplayLabel('deep_research', 'id'),
          slotIndex: step.slotIndex,
          modelId: step.modelId,
          batchLabel: step.roleTitle,
          title: step.outputSummary,
          detail: step.warnings?.length ? step.warnings.join('; ') : undefined,
        });
      }
      input.onProgress({
        agentTrace: [...trace],
        updatedAt: Date.now(),
      });
    }
  };

  // ---------------- STEP 1: ORCHESTRATOR PLANNING (RESILIENT) ----------------
  const planStepId = `step-plan-${Date.now()}`;
  const compactTopic = buildCompactFallbackKeywords(input.query);
  const autoSubQueries = extractMultiSubQueries(input.query, 3);
  const planUserPrompt = `Topik Riset: "${input.query}"
Kedalaman: ${input.depth === 'deep' ? 'Deep Exhaustive Research' : 'Quick Structured Synthesis'}
Kanal Aktif: ${input.enabledChannels.join(', ')}
Seed Sumber: ${input.seedSources.length}
Aturan Bahasa: ${langRule}

PENTING untuk searchQueries:
- Buat 2 sampai 3 query pencarian web & akademik yang spesifik ke entitas/teknologi/kebijakan topik (JANGAN gunakan kata kerja instruksi seperti "petakan/analisis", dan JANGAN hanya 1 kata generik).
- Contoh query yang BAIK untuk topik kompleks: "Indonesia nickel HPAL EV battery smelter", "PT HLI Green Power CATL IBC battery Indonesia", "lithium ion battery recycling value chain".

Kembalikan JSON ringkas & valid (isi topicAnalysis dulu untuk menjernihkan sudut pencarian):
{
  "topicAnalysis": "1-2 kalimat memetakan entitas kunci, teknologi/aktor, dan sudut riset sebelum menyusun query",
  "projectTitle": "Judul singkat maks 8 kata",
  "subQuestions": ["3-5 sub-pertanyaan riset inti"],
  "searchQueries": {
    "webQuery": "query pencarian web utama yang sangat spesifik",
    "webQueries": ["query sudut 1 (hulu/material/dasar)", "query sudut 2 (manufaktur/pelaku/proses)", "query sudut 3 (kebijakan/hilir/daur ulang)"],
    "wikiQuery": "istilah ensiklopedis spesifik",
    "arxivQuery": "istilah teknis bahasa Inggris utama",
    "arxivQueries": ["istilah teknis Inggris 1", "istilah teknis Inggris 2"],
    "youtubeQuery": "query video edukasi relevan"
  },
  "subordinatePrompts": {
    "explorerPrompt": "Instruksi custom Agen Eksplorer...",
    "criticPrompt": "Instruksi custom Agen Kritikus...",
    "analystPrompt": "Instruksi custom Agen Analis...",
    "writerPrompt": "Instruksi custom Agen Penulis & Excalidraw...",
    "quizPrompt": "Instruksi custom Agen Kuis..."
  }
}`;

  pushTrace({
    id: planStepId,
    roleId: 'orchestrator',
    roleTitle: orchestratorRole.roleTitleId,
    slotIndex: orchestratorRole.slotIndex,
    modelId: orchestratorRole.modelId,
    phase: 'plan',
    authoredPrompt: ORCHESTRATOR_META_PROMPT,
    outputSummary: isEn
      ? 'Decomposing research topic & authoring consistent subordinate prompts...'
      : 'Memecah topik & menulis custom prompt untuk tim agen...',
    status: 'running',
    timestamp: Date.now(),
  });

  type PlanShape = {
    projectTitle?: string;
    subQuestions?: string[];
    searchQueries?: {
      webQuery?: string;
      webQueries?: string[];
      wikiQuery?: string;
      arxivQuery?: string;
      arxivQueries?: string[];
      youtubeQuery?: string;
    };
    subordinatePrompts?: {
      explorerPrompt?: string;
      criticPrompt?: string;
      analystPrompt?: string;
      writerPrompt?: string;
      quizPrompt?: string;
    };
  };

  let planJson: PlanShape = {};
  let planFailed = false;

  try {
    const planRes = await callSlotAgent({
      slots: currentSlots,
      preferredSlotIndex: orchestratorRole.slotIndex,
      preferredModelId: orchestratorRole.modelId,
      systemPrompt: ORCHESTRATOR_META_PROMPT,
      userPrompt: planUserPrompt,
      temperature: 0.25,
      maxTokens: 2200,
      reasoningMode: 'low',
      activityId: researchActivityId,
      phaseLabel: 'Perencanaan Orchestrator',
      signal: input.signal,
      missionCallCount,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    const parsed = await parseWithDeputyRecovery<PlanShape>({
      rawText: planRes.content,
      schemaHint:
        '{"projectTitle":"...","subQuestions":["..."],"searchQueries":{"webQuery":"...","webQueries":["..."],"wikiQuery":"...","arxivQuery":"...","arxivQueries":["..."],"youtubeQuery":"..."},"subordinatePrompts":{"explorerPrompt":"...","criticPrompt":"...","writerPrompt":"..."}}',
      slots: currentSlots,
      defaultModel: input.defaultModel,
      slotModelOverrides: input.slotModelOverrides,
      missionCallCount,
      excludeSlotIndex: orchestratorRole.slotIndex,
      signal: input.signal,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    if (parsed.data) {
      planJson = parsed.data;
      updateLastTrace(planStepId, {
        status: parsed.repairedBySlot ? 'recovered' : 'completed',
        outputSummary: parsed.repairedBySlot
          ? `Rencana Orchestrator dipulihkan oleh Wakil (Slot ${parsed.repairedBySlot}).`
          : `${planJson.subQuestions?.length || 1} sub-pertanyaan & custom prompt selesai disusun.`,
      });
    } else {
      planFailed = true;
      updateLastTrace(planStepId, {
        status: 'warning',
        outputSummary: 'Output JSON rencana Orchestrator tidak utuh -> dialihkan ke Wakil Pengawas.',
      });
    }
  } catch (err) {
    if (input.signal?.aborted) throw err;
    planFailed = true;
    updateLastTrace(planStepId, {
      status: 'warning',
      outputSummary: `Orchestrator gagal di tahap perencanaan (${
        err instanceof Error ? err.message : 'error'
      }) -> Wakil Pengawas mengambil alih.`,
    });
  }

  // ---------------- GATE 1: WAKIL ORCHESTRATOR PLAN WATCHDOG ----------------
  const deputySlot1 = pickLeastLoadedDeputySlot(
    currentSlots,
    missionCallCount,
    orchestratorRole.slotIndex
  );
  const deputyModel1 =
    (deputySlot1 && input.slotModelOverrides[deputySlot1.slotIndex]?.trim()) ||
    input.defaultModel;

  const sanitizeQueryList = (arr: unknown, fallbackPrimary: string, fallbacks: string[]): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (val?: string) => {
      const clean = (val || '').replace(/\s+/g, ' ').trim();
      if (clean.split(/\s+/).length >= 2 && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
    };
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (typeof item === 'string') add(item);
      }
    }
    add(fallbackPrimary);
    for (const fb of fallbacks) {
      if (out.length >= 3) break;
      add(fb);
    }
    return out.length > 0 ? out.slice(0, 3) : [compactTopic];
  };

  let projectTitle = (planJson.projectTitle || compactTopic).slice(0, 80);
  let subQuestions =
    Array.isArray(planJson.subQuestions) && planJson.subQuestions.length > 0
      ? planJson.subQuestions
      : [input.query];
  let sq = {
    webQuery: planJson.searchQueries?.webQuery || autoSubQueries[0] || compactTopic,
    webQueries: sanitizeQueryList(
      planJson.searchQueries?.webQueries,
      planJson.searchQueries?.webQuery || '',
      autoSubQueries
    ),
    wikiQuery: planJson.searchQueries?.wikiQuery || autoSubQueries[0] || compactTopic,
    arxivQuery: planJson.searchQueries?.arxivQuery || autoSubQueries[0] || compactTopic,
    arxivQueries: sanitizeQueryList(
      planJson.searchQueries?.arxivQueries,
      planJson.searchQueries?.arxivQuery || '',
      autoSubQueries
    ),
    youtubeQuery: planJson.searchQueries?.youtubeQuery || autoSubQueries[0] || compactTopic,
  };
  let subPrompts = {
    explorerPrompt:
      planJson.subordinatePrompts?.explorerPrompt ||
      'Ekstrak fakta kunci, mekanisme, dan bukti terukur dengan sitasi [C#].',
    criticPrompt:
      planJson.subordinatePrompts?.criticPrompt ||
      'Audit klaim Explorer terhadap sumber mentah, cari celah bukti dan kontradiksi.',
    analystPrompt:
      planJson.subordinatePrompts?.analystPrompt ||
      'Ekstrak tren kuantitatif atau grafik Kartesius/Sains bila data numerik tersedia.',
    writerPrompt:
      planJson.subordinatePrompts?.writerPrompt ||
      'Susun Dossier Riset lengkap dengan sitasi [C#] dan topologi node Excalidraw 4-tahap.',
    quizPrompt:
      planJson.subordinatePrompts?.quizPrompt ||
      'Susun soal pilihan ganda HOTS berbasis temuan riset terverifikasi.',
  };

  if (deputySlot1) {
    const gate1Id = `step-deputy-plan-${Date.now()}`;
    const localWarnings: string[] = [];
    if (planFailed) {
      localWarnings.push('Orchestrator gagal menghasilkan rencana JSON -> Wakil menyusun rencana darurat.');
    } else {
      if (subQuestions.length < 2) {
        localWarnings.push('Sub-pertanyaan Orchestrator terlalu sedikit (<2); perlu dipecah lebih tajam.');
      }
      if (sq.webQuery.trim().split(/\s+/).length < 2 || sq.wikiQuery.trim().split(/\s+/).length < 2) {
        localWarnings.push('Query pencarian Orchestrator terlalu generik (<2 kata); Wakil menajamkan multi-query domain.');
      }
      if (!subPrompts.explorerPrompt.includes('[C')) {
        localWarnings.push('Custom prompt Eksplorer tidak menyebut protokol rujukan [C#]; Wakil menambalkan aturan sitasi.');
        subPrompts.explorerPrompt += ' WAJIB sertakan sitasi [C#] pada setiap klaim.';
      }
      if (!subPrompts.writerPrompt.includes('[C')) {
        localWarnings.push('Custom prompt Penulis lupa mewajibkan [C#] pada node Excalidraw; Wakil menambahkan aturan tersebut.');
        subPrompts.writerPrompt += ' WAJIB sertakan sitasi [C#] pada setiap node dan paragraf.';
      }
    }

    pushTrace({
      id: gate1Id,
      roleId: 'deputy',
      roleTitle: `Wakil Orchestrator (Slot ${deputySlot1.slotIndex} · Pengawas Awal)`,
      slotIndex: deputySlot1.slotIndex,
      modelId: deputyModel1,
      phase: 'supervise',
      authoredPrompt: `Audit Kepatuhan Rencana Orchestrator:\n- Sub-pertanyaan: ${subQuestions.length}\n- Web Queries: ${sq.webQueries.join(' | ')}\n- Wiki: ${sq.wikiQuery}\n- Peringatan lokal: ${localWarnings.length}`,
      outputSummary: 'Wakil mengaudit kelayakan rencana Orchestrator & ketajaman query...',
      status: 'running',
      timestamp: Date.now(),
    });

    try {
      const gate1Res = await callSlotAgent({
        slots: currentSlots,
        preferredSlotIndex: deputySlot1.slotIndex,
        preferredModelId: deputyModel1,
        systemPrompt: `Kamu adalah WAKIL ORCHESTRATOR (Pengawas Protokol) yang baru bertugas karena beban kerjamu paling rendah.
Tugasmu: mengawasi & memperingatkan Orchestrator apakah rencana dan query-nya sudah spesifik ke domain topik (bukan nama negara generik seperti "Indonesia" saja) serta cukup beragam untuk riset mendalam.
Jika ada kelemahan (atau Orchestrator gagal), perbaiki searchQueries (termasuk 2-3 webQueries & arxivQueries) dan subQuestions secara langsung. Balas HANYA JSON valid.`,
        userPrompt: `Topik Asli: "${input.query}"
Status Orchestrator: ${planFailed ? 'GAGAL / PERLU PEMULIHAN' : 'Selesai'}
Rencana Saat Ini:
${JSON.stringify({ projectTitle, subQuestions, searchQueries: sq })}

Balas JSON:
{
  "warningsToOrchestrator": ["daftar peringatan konkret untuk Orchestrator jika ada, atau [] jika sudah baik"],
  "correctedTitle": "...",
  "correctedSubQuestions": ["3-4 sub-pertanyaan tajam"],
  "correctedQueries": {
    "webQuery": "query web spesifik utama",
    "webQueries": ["query domain 1", "query domain 2", "query domain 3"],
    "wikiQuery": "istilah ensiklopedis spesifik (min 2 kata)",
    "arxivQuery": "keyword Inggris teknis utama",
    "arxivQueries": ["keyword Inggris teknis 1", "keyword Inggris teknis 2"],
    "youtubeQuery": "keyword video edukasi spesifik"
  }
}`,
        temperature: 0.2,
        maxTokens: 1500,
        reasoningMode: 'disabled',
        activityId: researchActivityId,
        phaseLabel: 'Pengawasan Awal Wakil',
        signal: input.signal,
        missionCallCount,
        onSlotsChange: handleSlotsUpdate,
        onRotationNotice: input.onRotationNotice,
      });

      const gate1Parsed = parseJsonResilient<{
        warningsToOrchestrator?: string[];
        correctedTitle?: string;
        correctedSubQuestions?: string[];
        correctedQueries?: Partial<typeof sq>;
      }>(gate1Res.content);

      const allWarnings = [
        ...localWarnings,
        ...(Array.isArray(gate1Parsed.warningsToOrchestrator)
          ? gate1Parsed.warningsToOrchestrator.filter(Boolean)
          : []),
      ];
      if (gate1Parsed.correctedTitle) projectTitle = gate1Parsed.correctedTitle.slice(0, 80);
      if (
        Array.isArray(gate1Parsed.correctedSubQuestions) &&
        gate1Parsed.correctedSubQuestions.length > 0
      ) {
        subQuestions = gate1Parsed.correctedSubQuestions;
      }
      if (gate1Parsed.correctedQueries) {
        const nextWeb = gate1Parsed.correctedQueries.webQuery || sq.webQuery;
        const nextArxiv = gate1Parsed.correctedQueries.arxivQuery || sq.arxivQuery;
        sq = {
          webQuery: nextWeb,
          webQueries: sanitizeQueryList(
            gate1Parsed.correctedQueries.webQueries,
            nextWeb,
            sq.webQueries
          ),
          wikiQuery: gate1Parsed.correctedQueries.wikiQuery || sq.wikiQuery,
          arxivQuery: nextArxiv,
          arxivQueries: sanitizeQueryList(
            gate1Parsed.correctedQueries.arxivQueries,
            nextArxiv,
            sq.arxivQueries
          ),
          youtubeQuery: gate1Parsed.correctedQueries.youtubeQuery || sq.youtubeQuery,
        };
      }

      updateLastTrace(gate1Id, {
        status: allWarnings.length > 0 ? 'warning' : 'completed',
        warnings: allWarnings,
        outputSummary:
          allWarnings.length > 0
            ? `Wakil memberi ${allWarnings.length} peringatan & menyelaraskan multi-query sebelum penambangan sumber.`
            : 'Wakil mengesahkan rencana Orchestrator: sub-pertanyaan & multi-query siap.',
      });
    } catch {
      updateLastTrace(gate1Id, {
        status: localWarnings.length > 0 ? 'warning' : 'completed',
        warnings: localWarnings,
        outputSummary:
          localWarnings.length > 0
            ? `Wakil menerapkan ${localWarnings.length} koreksi protokol lokal.`
            : 'Audit awal Wakil selesai (mode cepat).',
      });
    }
  }

  input.onProgress({ title: projectTitle });

  // ---------------- STEP 2: MULTI-SOURCE HARVESTING (MULTI-QUERY PARALLEL) ----------------
  const harvestStepId = `step-harvest-${Date.now()}`;
  pushTrace({
    id: harvestStepId,
    roleId: explorerRole.roleId,
    roleTitle: explorerRole.roleTitleId,
    slotIndex: explorerRole.slotIndex,
    modelId: explorerRole.modelId,
    phase: 'harvest',
    authoredPrompt: `Multi-Query Terverifikasi:\n- Web (${sq.webQueries.length}): ${sq.webQueries.map((q) => `"${q}"`).join(', ')}\n- Wiki: "${sq.wikiQuery}"\n- Jurnal (${sq.arxivQueries.length}): ${sq.arxivQueries.map((q) => `"${q}"`).join(', ')}\n- YouTube: "${sq.youtubeQuery}"`,
    outputSummary: isEn
      ? 'Harvesting multi-angle Web, Wikipedia, arXiv, OpenAlex, YouTube & user sources...'
      : 'Menambang sumber multi-sudut dari Web, Wikipedia, arXiv, OpenAlex, YouTube & berkas pengguna...',
    status: 'running',
    timestamp: Date.now(),
  });

  const rawCandidates: Array<Omit<ResearchSource, 'id'> & { isSeed?: boolean }> = [];
  const seenUrls = new Set<string>();
  const addCandidateSource = (raw: Omit<ResearchSource, 'id'>, isSeed = false) => {
    const dedupKey = raw.url ? raw.url.trim() : `${raw.sourceType}:${raw.title}`;
    if (seenUrls.has(dedupKey)) return;
    seenUrls.add(dedupKey);
    rawCandidates.push({
      ...raw,
      isSeed,
      retrievedAt: raw.retrievedAt || Date.now(),
    });
  };

  for (const seed of input.seedSources) {
    addCandidateSource(seed, true);
  }

  const activeSearchChannels = input.enabledChannels.filter((c) => c !== 'url');
  const runMultiChannelSearch = async (qSet: typeof sq) => {
    if (activeSearchChannels.length === 0) return;
    const channelCalls: Array<Promise<Array<Omit<ResearchSource, 'id'>>>> = [];

    if (activeSearchChannels.includes('web')) {
      const webList = qSet.webQueries.slice(0, input.depth === 'deep' ? 3 : 2);
      webList.forEach((wq, idx) => {
        channelCalls.push(
          fetchSearchChannels({
            query: wq,
            channels: ['web'],
            fetchTopPages: input.depth === 'deep' && idx < 2,
            signal: input.signal,
          }).then((arr) => arr.map((x) => ({ ...x, retrievedAt: Date.now() })))
        );
      });
    }

    if (activeSearchChannels.includes('wikipedia')) {
      channelCalls.push(
        fetchSearchChannels({
          query: qSet.wikiQuery || qSet.webQuery || compactTopic,
          channels: ['wikipedia'],
          fetchTopPages: false,
          signal: input.signal,
        }).then((arr) => arr.map((x) => ({ ...x, retrievedAt: Date.now() })))
      );
    }

    if (activeSearchChannels.includes('arxiv')) {
      const arxivList = qSet.arxivQueries.slice(0, 2);
      for (const aq of arxivList) {
        channelCalls.push(
          fetchSearchChannels({
            query: aq,
            channels: ['arxiv'],
            fetchTopPages: false,
            signal: input.signal,
          }).then((arr) => arr.map((x) => ({ ...x, retrievedAt: Date.now() })))
        );
      }
    }

    if (activeSearchChannels.includes('youtube')) {
      channelCalls.push(
        fetchSearchChannels({
          query: qSet.youtubeQuery || compactTopic,
          channels: ['youtube'],
          fetchTopPages: false,
          signal: input.signal,
        }).then((arr) => arr.map((x) => ({ ...x, retrievedAt: Date.now() })))
      );
    }

    const batchResults = await Promise.allSettled(channelCalls);
    for (const outcome of batchResults) {
      if (outcome.status === 'fulfilled') {
        for (const item of outcome.value) {
          addCandidateSource(item, false);
        }
      }
    }
  };

  await runMultiChannelSearch(sq);

  // Deterministic relevance check BEFORE finalizing canonical [C1..Cn] bank
  const domainTerms = extractDomainTermsForScoring(input.query, subQuestions);
  const scoredCandidates = rawCandidates.map((c) => ({
    candidate: c,
    relevance: c.isSeed ? 999 : scoreSourceRelevance(c, domainTerms),
  }));

  let relevantCount = scoredCandidates.filter((x) => x.relevance > 0).length;

  // Wave-2 targeted broadening if relevant sources are still thin (< 5)
  if (relevantCount < 5 && activeSearchChannels.length > 0) {
    const wave2Queries = [
      ...subQuestions.slice(0, 2).map((q) => extractDomainKeywords(q, 6)),
      ...autoSubQueries.slice(1, 3),
    ]
      .filter((q) => q && q.split(/\s+/).length >= 2)
      .slice(0, 2);

    const wave2Calls = wave2Queries.map((wq) =>
      fetchSearchChannels({
        query: wq,
        channels: activeSearchChannels.filter((c) => c === 'web' || c === 'arxiv' || c === 'wikipedia'),
        fetchTopPages: input.depth === 'deep',
        signal: input.signal,
      }).catch(() => [])
    );
    const wave2Settled = await Promise.allSettled(wave2Calls);
    for (const outcome of wave2Settled) {
      if (outcome.status === 'fulfilled') {
        for (const item of outcome.value) {
          addCandidateSource({ ...item, retrievedAt: Date.now() }, false);
        }
      }
    }
  }

  // Final deterministic sort & off-topic pruning
  const finalScored = rawCandidates.map((c) => ({
    candidate: c,
    relevance: c.isSeed ? 999 : scoreSourceRelevance(c, domainTerms),
  }));
  const strictlyRelevant = finalScored
    .filter((x) => x.relevance > 0)
    .sort((a, b) => b.relevance - a.relevance);

  const chosenCandidates =
    strictlyRelevant.length >= 2
      ? strictlyRelevant.map((x) => x.candidate)
      : finalScored.sort((a, b) => b.relevance - a.relevance).map((x) => x.candidate);

  const prunedOffTopicCount = Math.max(0, rawCandidates.length - chosenCandidates.length);

  const sources: ResearchSource[] = chosenCandidates.map((c, idx) => {
    const { isSeed: _omitSeed, ...rest } = c;
    return {
      id: `C${idx + 1}`,
      ...rest,
    };
  });

  // Helper to append extra mid-flight sources later while preserving seenUrls
  const addNormalizedSource = (raw: Omit<ResearchSource, 'id'>) => {
    const dedupKey = raw.url ? raw.url.trim() : `${raw.sourceType}:${raw.title}`;
    if (seenUrls.has(dedupKey)) return;
    seenUrls.add(dedupKey);
    if (scoreSourceRelevance(raw, domainTerms) === 0 && sources.length >= 3) {
      return; // Reject off-topic mid-flight clutter too
    }
    sources.push({
      id: `C${sources.length + 1}`,
      ...raw,
      retrievedAt: raw.retrievedAt || Date.now(),
    });
  };

  updateLastTrace(harvestStepId, {
    status: sources.length > 0 ? 'completed' : 'warning',
    outputSummary: `${sources.length} sumber relevan [C1..C${sources.length}] dikunci${
      prunedOffTopicCount > 0 ? ` (${prunedOffTopicCount} sumber melenceng disaring otomatis)` : ''
    }.`,
  });
  input.onProgress({ sources: [...sources] });

  const validCitationIds = new Set(sources.map((s) => s.id));
  const sourceContext = buildSourcePacketForPrompt(
    sources,
    input.depth === 'deep' ? 2000 : 1350,
    domainTerms
  );

  // ---------------- STEP 3: EXPLORER ANALYSIS (WITH EXPLICIT SCRATCHPAD & DEPUTY RECOVERY) ----------------
  const explorerStepId = `step-explore-${Date.now()}`;
  const explorerSystemPrompt = `${subPrompts.explorerPrompt}
ATURAN WAJIB (MODEL NON-REASONING HARUS BERPIKIR TERTULIS):
- Sebelum menyimpulkan temuan, isi dulu "evidenceScan" (catatan fakta/angka/entitas konkret dari sumber) dan "evidenceReasoning" di setiap temuan agar tidak menebak.
- Setiap klaim HARUS menyertakan ID sumber yang valid dari: ${[...validCitationIds].join(', ') || 'SUMBER_TERBATAS'}.
- Jangan membuat URL atau rujukan [C#] fiktif, dan JANGAN menempel semua [C#] secara acak.
- ${langRule}
Balas HANYA dalam JSON valid.`;

  const explorerUserPrompt = `Topik: ${input.query}
Sub-Pertanyaan Riset:
${subQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')}

BANK SUMBER TERVERIFIKASI (CUPLIKAN TERFOKUS):
${sourceContext}

Kembalikan JSON (WAJIB isi evidenceScan dan evidenceReasoning lebih dulu sebelum claim):
{
  "evidenceScan": "Ringkasan pendek fakta konkret, pelaku/perusahaan, angka/tahun yang benar-benar ada di tiap [C#]",
  "findings": [
    {
      "topic": "Judul klaster temuan",
      "evidenceReasoning": "Sumber mana yang membuktikan topik ini secara langsung vs apa yang belum tercatat?",
      "claim": "Penjelasan fakta/mekanisme rinci dengan sitasi berkelompok rapi [C1, C2]",
      "citationIds": ["C1"],
      "confidence": "high | medium | low"
    }
  ],
  "openQuestions": ["Aspek yang belum terjawab"]
}`;

  pushTrace({
    id: explorerStepId,
    roleId: explorerRole.roleId,
    roleTitle: explorerRole.roleTitleId,
    slotIndex: explorerRole.slotIndex,
    modelId: explorerRole.modelId,
    phase: 'analyze',
    authoredPrompt: explorerSystemPrompt,
    outputSummary: 'Memindai fakta & angka terfokus dari cuplikan sumber [C#]...',
    status: 'running',
    timestamp: Date.now(),
  });

  type ExplorerShape = {
    findings?: Array<{
      topic: string;
      claim: string;
      citationIds?: string[];
      confidence?: string;
    }>;
    openQuestions?: string[];
  };

  let explorerData: ExplorerShape = { findings: [], openQuestions: [] };

  try {
    const explorerRes = await callSlotAgent({
      slots: currentSlots,
      preferredSlotIndex: explorerRole.slotIndex,
      preferredModelId: explorerRole.modelId,
      systemPrompt: explorerSystemPrompt,
      userPrompt: explorerUserPrompt,
      temperature: 0.25,
      maxTokens: 2800,
      reasoningMode: 'low',
      activityId: researchActivityId,
      phaseLabel: 'Eksplorasi Sumber Riset',
      signal: input.signal,
      missionCallCount,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    const parsedExp = await parseWithDeputyRecovery<ExplorerShape>({
      rawText: explorerRes.content,
      schemaHint:
        '{"findings":[{"topic":"...","claim":"... [C1]","citationIds":["C1"],"confidence":"high"}],"openQuestions":["..."]}',
      slots: currentSlots,
      defaultModel: input.defaultModel,
      slotModelOverrides: input.slotModelOverrides,
      missionCallCount,
      excludeSlotIndex: explorerRole.slotIndex,
      signal: input.signal,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    if (parsedExp.data && Array.isArray(parsedExp.data.findings) && parsedExp.data.findings.length > 0) {
      explorerData = parsedExp.data;
      updateLastTrace(explorerStepId, {
        status: parsedExp.repairedBySlot ? 'recovered' : 'completed',
        outputSummary: parsedExp.repairedBySlot
          ? `${explorerData.findings?.length || 0} temuan diekstrak & JSON dipulihkan Wakil (Slot ${parsedExp.repairedBySlot}).`
          : `${explorerData.findings?.length || 0} klaster temuan faktual terekstrak.`,
      });
    } else {
      throw new Error('Temuan Explorer kosong.');
    }
  } catch (err) {
    if (input.signal?.aborted) throw err;
    // Synthesize findings deterministically from harvested sources so mission never breaks
    explorerData = {
      findings: sources.slice(0, 6).map((s) => ({
        topic: s.title.slice(0, 60),
        claim: `${s.excerpt} [${s.id}]`,
        citationIds: [s.id],
        confidence: 'medium',
      })),
      openQuestions: subQuestions.slice(0, 2),
    };
    updateLastTrace(explorerStepId, {
      status: 'recovered',
      outputSummary: `Eksplorasi terganggu (${
        err instanceof Error ? err.message : 'parse'
      }) -> ${explorerData.findings?.length || 0} temuan disusun langsung dari bank sumber.`,
    });
  }

  // ---------------- STEP 3B: QUANTITATIVE ANALYST (6 KEYS) ----------------
  let analystGraph: ScientificGraphSpec | undefined;
  let analystNotes = '';
  if (analystRole) {
    const analystStepId = `step-analyst-${Date.now()}`;
    const analystSys = `${subPrompts.analystPrompt}
Jika sumber memuat data numerik atau fungsi matematis/sains, susun 1 ScientificGraphSpec valid. Jika tidak relevan secara kuantitatif, set visualGraph ke null.
Balas HANYA dalam JSON valid.`;

    pushTrace({
      id: analystStepId,
      roleId: analystRole.roleId,
      roleTitle: analystRole.roleTitleId,
      slotIndex: analystRole.slotIndex,
      modelId: analystRole.modelId,
      phase: 'analyze',
      authoredPrompt: analystSys,
      outputSummary: 'Menganalisis data kuantitatif & spesifikasi grafik...',
      status: 'running',
      timestamp: Date.now(),
    });

    try {
      const analystRes = await callSlotAgent({
        slots: currentSlots,
        preferredSlotIndex: analystRole.slotIndex,
        preferredModelId: analystRole.modelId,
        systemPrompt: analystSys,
        userPrompt: `Topik: ${input.query}\n\nTemuan:\n${JSON.stringify(explorerData)}\n\nSumber:\n${sourceContext.slice(
          0,
          6500
        )}\n\nJSON Output:\n{"summary":"...","visualGraph":null}`,
        temperature: 0.2,
        maxTokens: 1600,
        reasoningMode: 'disabled',
        activityId: researchActivityId,
        phaseLabel: 'Analisis Kuantitatif',
        signal: input.signal,
        missionCallCount,
        onSlotsChange: handleSlotsUpdate,
        onRotationNotice: input.onRotationNotice,
      });
      const parsedAnalyst = parseJsonResilient<{ summary?: string; visualGraph?: unknown }>(
        analystRes.content
      );
      analystNotes = parsedAnalyst.summary || '';
      analystGraph = normalizeGraphSpec(parsedAnalyst.visualGraph);
      updateLastTrace(analystStepId, {
        status: 'completed',
        outputSummary: analystGraph
          ? `Grafik "${analystGraph.title}" & ringkasan kuantitatif disiapkan.`
          : 'Ringkasan kuantitatif selesai (tidak memerlukan grafik numerik).',
      });
    } catch {
      updateLastTrace(analystStepId, {
        status: 'warning',
        outputSummary: 'Analis kuantitatif dilewati agar tidak menghambat sintesis.',
      });
    }
  }

  // ---------------- STEP 4: CRITIC AUDIT & GATE 2 WAKIL SUPERVISION ----------------
  const criticStepId = `step-critic-${Date.now()}`;
  const criticSystemPrompt = `${subPrompts.criticPrompt}
TUGAS: Periksa apakah klaim benar-benar terdukung teks sumber [C#] (bukan klaim berlebihan atau sitasi acak) dan identifikasi celah sub-pertanyaan.
WAJIB isi "auditReasoning" di paling atas JSON sebelum memutuskan "verdict". Balas HANYA dalam JSON valid.`;

  pushTrace({
    id: criticStepId,
    roleId: 'critic',
    roleTitle:
      criticRole.roleId === 'critic'
        ? criticRole.roleTitleId
        : `${criticRole.roleTitleId} (Mode Kritikus)`,
    slotIndex: criticRole.slotIndex,
    modelId: criticRole.modelId,
    phase: 'critique',
    authoredPrompt: criticSystemPrompt,
    outputSummary: 'Mengaudit klaim terhadap bukti mentah & mencari celah argumen...',
    status: 'running',
    timestamp: Date.now(),
  });

  let criticData: {
    auditReasoning?: string;
    verdict?: 'approved' | 'needs_revision';
    gaps?: string[];
    unsupportedClaims?: string[];
    followUpQuery?: string;
  } = { verdict: 'approved', gaps: [], unsupportedClaims: [], followUpQuery: '' };

  try {
    const criticRes = await callSlotAgent({
      slots: currentSlots,
      preferredSlotIndex: criticRole.slotIndex,
      preferredModelId: criticRole.modelId,
      systemPrompt: criticSystemPrompt,
      userPrompt: `Sub-Pertanyaan Target:\n${subQuestions.join('\n')}\n\nOutput Explorer:\n${JSON.stringify(
        explorerData
      )}\n\nPaket Sumber Mentah:\n${sourceContext.slice(0, 8000)}\n\nBalas JSON (auditReasoning wajib di baris pertama):\n{\n  "auditReasoning": "Evaluasi objektif kesesuaian tiap temuan vs isi sumber",\n  "verdict": "approved | needs_revision",\n  "gaps": ["celah spesifik yang butuh data tambahan"],\n  "unsupportedClaims": ["klaim yang sitasinya tidak cocok"],\n  "followUpQuery": "query pencarian konkret 3-6 kata bila ada celah, atau kosong"\n}`,
      temperature: 0.15,
      maxTokens: 2000,
      reasoningMode: 'low',
      activityId: researchActivityId,
      phaseLabel: 'Audit Kritikus Bukti',
      signal: input.signal,
      missionCallCount,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });
    criticData = parseJsonResilient<typeof criticData>(criticRes.content);
    updateLastTrace(criticStepId, {
      status: 'completed',
      outputSummary:
        (criticData.gaps?.length || 0) > 0
          ? `Kritikus menemukan ${criticData.gaps?.length} celah -> diteruskan ke Wakil & Orchestrator.`
          : 'Audit Kritikus lolos: seluruh klaim terdukung bukti [C#].',
    });
  } catch {
    updateLastTrace(criticStepId, {
      status: 'warning',
      outputSummary: 'Audit Kritikus selesai dengan fallback cepat.',
    });
  }

  // Gate 2: Wakil Orchestrator inspects Evidence + Critic before Synthesis
  const deputySlot2 = pickLeastLoadedDeputySlot(
    currentSlots,
    missionCallCount,
    orchestratorRole.slotIndex
  );
  const gate2Warnings: string[] = [];
  const findingsCount = explorerData.findings?.length || 0;
  const uncitedCount = (explorerData.findings || []).filter(
    (f) => !f.citationIds || f.citationIds.length === 0
  ).length;

  if (sources.length < 4) {
    gate2Warnings.push(`Sumber masih sedikit (${sources.length}); Orchestrator diperingatkan untuk memperkaya rujukan.`);
  }
  if (uncitedCount > 0) {
    gate2Warnings.push(`${uncitedCount} temuan Explorer belum memiliki array citationIds yang eksplisit.`);
  }
  if ((criticData.gaps?.length || 0) > 0) {
    gate2Warnings.push(
      `Kritikus mendeteksi ${criticData.gaps?.length} celah (${criticData.gaps?.slice(0, 2).join('; ')}); Orchestrator wajib menjalankan revisi.`
    );
  }

  if (deputySlot2 && gate2Warnings.length > 0) {
    pushTrace({
      id: `step-deputy-gate2-${Date.now()}`,
      roleId: 'deputy',
      roleTitle: `Wakil Orchestrator (Slot ${deputySlot2.slotIndex} · Pengawas Bukti)`,
      slotIndex: deputySlot2.slotIndex,
      modelId:
        input.slotModelOverrides[deputySlot2.slotIndex]?.trim() || input.defaultModel,
      phase: 'supervise',
      authoredPrompt: 'Audit Gate 2: Kelengkapan sumber [C#], kepatuhan sitasi, dan tindak lanjut Kritikus.',
      warnings: gate2Warnings,
      outputSummary: `Wakil memberi ${gate2Warnings.length} peringatan ke Orchestrator sebelum penulisan final.`,
      status: 'warning',
      timestamp: Date.now(),
    });
  }

  const hasGaps =
    criticData.verdict === 'needs_revision' ||
    (Array.isArray(criticData.gaps) && criticData.gaps.length > 0) ||
    (Array.isArray(criticData.unsupportedClaims) && criticData.unsupportedClaims.length > 0);

  if (hasGaps) {
    const reviseStepId = `step-revise-${Date.now()}`;
    const followQuery = (criticData.followUpQuery || '').trim();
    pushTrace({
      id: reviseStepId,
      roleId: 'orchestrator',
      roleTitle: orchestratorRole.roleTitleId,
      slotIndex: orchestratorRole.slotIndex,
      modelId: orchestratorRole.modelId,
      phase: 'revise',
      revisionTarget: explorerRole.roleTitleId,
      authoredPrompt: `Revisi Mid-Flight (Orchestrator + Peringatan Wakil):\nGaps: ${(
        criticData.gaps || []
      ).join('; ')}${followQuery ? `\nPencarian tambahan: "${followQuery}"` : ''}`,
      outputSummary: 'Menjalankan pencarian pelengkap & merevisi temuan sebelum penulisan...',
      status: 'running',
      timestamp: Date.now(),
    });

    if (followQuery && activeSearchChannels.length > 0) {
      const extraChannels = activeSearchChannels.filter(
        (c) => c === 'web' || c === 'arxiv' || c === 'wikipedia'
      );
      const extraRaw = await fetchSearchChannels({
        query: followQuery,
        channels: extraChannels.length > 0 ? extraChannels : ['web'],
        fetchTopPages: false,
        signal: input.signal,
      }).catch(() => []);

      for (const item of extraRaw.slice(0, 4)) {
        addNormalizedSource({ ...item, retrievedAt: Date.now() });
      }
      sources.forEach((s) => validCitationIds.add(s.id));
      input.onProgress({ sources: [...sources] });
    }

    try {
      const updatedSourceContext = buildSourcePacketForPrompt(sources, 1600, domainTerms);
      const patchRes = await callSlotAgent({
        slots: currentSlots,
        preferredSlotIndex: explorerRole.slotIndex,
        preferredModelId: explorerRole.modelId,
        systemPrompt: `Kamu menjalankan REVISI MID-FLIGHT atas arahan Orchestrator & Wakil Pengawas.
Perbaiki klaim lemah & isi celah menggunakan [C1..C${sources.length}]. ${langRule}
Balas HANYA JSON valid: {"findings":[...],"openQuestions":[...]}.`,
        userPrompt: `Temuan Sebelumnya:\n${JSON.stringify(
          explorerData
        )}\n\nCatatan Revisi:\n${JSON.stringify(criticData)}\n\nSumber:\n${updatedSourceContext}`,
        temperature: 0.2,
        maxTokens: 2600,
        reasoningMode: 'low',
        activityId: researchActivityId,
        phaseLabel: 'Revisi Mid-Flight',
        signal: input.signal,
        missionCallCount,
        onSlotsChange: handleSlotsUpdate,
        onRotationNotice: input.onRotationNotice,
      });
      const patched = parseJsonResilient<ExplorerShape>(patchRes.content);
      if (Array.isArray(patched.findings) && patched.findings.length > 0) {
        explorerData = patched;
      }
      updateLastTrace(reviseStepId, {
        status: 'revised',
        outputSummary: `Revisi mid-flight selesai (${sources.length} total sumber, ${
          explorerData.findings?.length || 0
        } klaster temuan teraudit).`,
      });
    } catch {
      updateLastTrace(reviseStepId, {
        status: 'warning',
        outputSummary: 'Revisi dilewati; melanjutkan penulisan dengan temuan yang sudah tervalidasi.',
      });
    }
  }

  // ---------------- STEP 5 (3-PASS DECOMPOSED SYNTHESIS FOR NON-REASONING MODELS) ----------------
  // Pass 5A: Matrix & Structured Evidence Architect
  // Pass 5B: Dossier Narrative Writer
  // Pass 5C: Excalidraw Topology Architect
  const finalSourceContext = buildSourcePacketForPrompt(sources, 1500, domainTerms);
  const shouldBuildMatrix = needsMatrixSynthesis(input.query, subQuestions) || input.depth === 'deep';

  let prebuiltMatrices: ResearchMatrixTable[] = [];
  if (shouldBuildMatrix) {
    const matrixRole = analystRole || writerRole;
    const matrixStepId = `step-matrix-${Date.now()}`;
    const matrixSys = `Kamu adalah ARSITEK MATRIKS & FAKTA RISET. Tugasmu HANYA menyusun tabel matriks perbandingan/pemetaan yang akurat dari bukti sumber [${[...validCitationIds].join(', ')}].
ATURAN KHUSUS NON-REASONING:
- Isi "cellEvidenceReasoning" dulu untuk memeriksa sumber mana yang menyebut fakta konkret sebelum menulis baris matriks.
- Jika ada bukti parsial atau konteks relevan di sumber, tuliskan ringkasannya dengan sitasi [C1, C2]; gunakan "Data spesifik belum tercatat" HANYA jika benar-benar nihil.
- Gabungkan sitasi dalam SATU tanda kurung [C1, C2], JANGAN memecah [C1] [C2] [C3].
- ${langRule}
Balas HANYA JSON valid.`;

    pushTrace({
      id: matrixStepId,
      roleId: matrixRole.roleId,
      roleTitle: `${matrixRole.roleTitleId} (Tahap Matriks)`,
      slotIndex: matrixRole.slotIndex,
      modelId: matrixRole.modelId,
      phase: 'analyze',
      authoredPrompt: matrixSys,
      outputSummary: 'Menyusun matriks terstruktur & memetakan bukti sel demi sel...',
      status: 'running',
      timestamp: Date.now(),
    });

    try {
      const matrixRes = await callSlotAgent({
        slots: currentSlots,
        preferredSlotIndex: matrixRole.slotIndex,
        preferredModelId: matrixRole.modelId,
        systemPrompt: matrixSys,
        userPrompt: `Topik: ${input.query}\n\nSub-Pertanyaan:\n${subQuestions.join('\n')}\n\nTemuan Teraudit:\n${JSON.stringify(
          explorerData.findings || []
        )}\n\nSumber Terfokus:\n${finalSourceContext}\n\nKembalikan JSON:\n{\n  "cellEvidenceReasoning": "Pemetaan cepat tiap aspek/tahap ke [C#] yang relevan",\n  "matrices": [\n    {\n      "title": "Judul Matriks Utama",\n      "columns": ["Aspek/Tahap", "Fakta & Teknologi Teridentifikasi", "Status/Pelaku & Lokasi", "Kesenjangan / Catatan Bukti"],\n      "rows": [["Baris 1", "Ringkasan padat [C1, C2]", "...", "..."]]\n    }\n  ]\n}`,
        temperature: 0.2,
        maxTokens: 2800,
        reasoningMode: 'disabled',
        activityId: researchActivityId,
        phaseLabel: 'Penyusunan Matriks Riset',
        signal: input.signal,
        missionCallCount,
        onSlotsChange: handleSlotsUpdate,
        onRotationNotice: input.onRotationNotice,
      });

      const recoveredMatrix = await parseWithDeputyRecovery<{ matrices?: unknown }>({
        rawText: matrixRes.content,
        schemaHint: '{"matrices":[{"title":"...","columns":["..."],"rows":[["..."]]}]}',
        slots: currentSlots,
        defaultModel: input.defaultModel,
        slotModelOverrides: input.slotModelOverrides,
        missionCallCount,
        excludeSlotIndex: matrixRole.slotIndex,
        signal: input.signal,
        onSlotsChange: handleSlotsUpdate,
        onRotationNotice: input.onRotationNotice,
      });

      const normalized = normalizeMatrices(recoveredMatrix.data?.matrices);
      if (normalized && normalized.length > 0) {
        prebuiltMatrices = normalized;
        updateLastTrace(matrixStepId, {
          status: recoveredMatrix.repairedBySlot ? 'recovered' : 'completed',
          outputSummary: `${prebuiltMatrices.length} matriks terstruktur (${prebuiltMatrices.reduce(
            (acc, m) => acc + m.rows.length,
            0
          )} baris) selesai dipetakan.`,
        });
      } else {
        updateLastTrace(matrixStepId, {
          status: 'warning',
          outputSummary: 'Matriks spesifik kosong; Penulis Dossier akan menyertakan tabel bila relevan.',
        });
      }
    } catch {
      updateLastTrace(matrixStepId, {
        status: 'warning',
        outputSummary: 'Tahap matriks terpisah dilewati; Penulis Dossier mengambil alih.',
      });
    }
  }

  // Pass 5B: Focused Dossier Narrative Writer
  const writeStepId = `step-write-${Date.now()}`;
  const writerSystemPrompt = `${subPrompts.writerPrompt}
TUGAS FOKUS TAHAP INI: Tulis HANYA Ringkasan Eksekutif dan Bagian Dossier Riset (jangan membuat diagramNodes di tahap ini—diagram ditangani tahap berikutnya agar penulisan mendalam).
ATURAN WAJIB KETERBACAAN, RUMUS, STABILO & SITASI:
1. Setiap bagian laporan WAJIB merujuk ID sumber nyata dari: ${[...validCitationIds].join(', ') || 'sumber tersedia'}.
2. PENULISAN SITASI RAPI: Gabungkan rujukan di akhir kalimat/poin dalam SATU tanda kurung siku berkelompok seperti [C1, C2, C5]. JANGAN menulis [C1] [C2] [C3] terpisah-pisah.
3. Jangan mengulang-ulang isi matriks dalam bentuk tabel Markdown mentah jika matriks sudah disediakan; cukup analisis maknanya secara jernih memakai subheading ### dan poin-poin rapi.
4. FORMAT RUMUS & STABILO KUNING: Tulis rumus/persamaan matematis dalam LaTeX (\\\\frac, \\\\sqrt, \\\\lim) dan WAJIB letakkan rumus yang diperkenalkan di baris tersendiri dengan $$...$$ (jangan diselipkan di tengah kalimat), sementara simbol singkat ($x$, $f(x)$) boleh inline. Tandai 1–3 poin paling krusial per bagian dengan stabilo kuning ==frasa penting==.
5. ${langRule}
Balas HANYA dalam JSON valid tanpa markdown fence.`;

  const writerUserPrompt = `Judul: ${projectTitle}
Topik: ${input.query}
Sub-Pertanyaan:
${subQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n')}

TEMUAN TERAUDIT:
${JSON.stringify(explorerData.findings || [])}
${prebuiltMatrices.length > 0 ? `\nMATRIKS YANG SUDAH DISUSUN (jadikan rujukan analisis narasi):\n${JSON.stringify(prebuiltMatrices)}` : ''}
${analystNotes ? `\nANALIS KUANTITATIF:\n${analystNotes}` : ''}
${analystGraph ? `\nGRAFIK ANALIS:\n${JSON.stringify(analystGraph)}` : ''}

SUMBER KANONIKAL:
${finalSourceContext}

Kembalikan JSON:
{
  "synthesisReasoning": "Rencana struktur 3-4 bagian laporan agar menjawab semua sub-pertanyaan tanpa tumpang tindih",
  "executiveSummary": "Ringkasan eksekutif 2 paragraf jernih dengan sitasi berkelompok [C1, C2].",
  "reportSections": [
    {
      "id": "sec-1",
      "heading": "Judul Bagian",
      "content": "Pembahasan mendalam berformat Markdown rapi (paragraf pendek, ### subjudul, daftar poin) dengan sitasi berkelompok [C1, C2].",
      "keyTakeaways": ["Poin inti 1 [C1]"],
      "citationIds": ["C1", "C2"],
      "visualGraph": null
    }
  ]
}`;

  pushTrace({
    id: writeStepId,
    roleId: writerRole.roleId,
    roleTitle: writerRole.roleTitleId,
    slotIndex: writerRole.slotIndex,
    modelId: writerRole.modelId,
    phase: 'synthesize',
    authoredPrompt: writerSystemPrompt,
    outputSummary: 'Menulis Dossier Digital terstruktur dari matriks & temuan teraudit...',
    status: 'running',
    timestamp: Date.now(),
  });

  type DossierShape = {
    synthesisReasoning?: string;
    executiveSummary?: string;
    reportSections?: Array<Partial<ResearchReportSection>>;
  };

  let dossierJson: DossierShape | null = null;
  let writerRecoveryNote = '';

  try {
    const writerRes = await callSlotAgent({
      slots: currentSlots,
      preferredSlotIndex: writerRole.slotIndex,
      preferredModelId: writerRole.modelId,
      systemPrompt: writerSystemPrompt,
      userPrompt: writerUserPrompt,
      temperature: 0.25,
      maxTokens: 4200,
      reasoningMode: 'low',
      activityId: researchActivityId,
      phaseLabel: 'Penulisan Dossier Riset',
      signal: input.signal,
      missionCallCount,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    const recovered = await parseWithDeputyRecovery<DossierShape>({
      rawText: writerRes.content,
      schemaHint:
        '{"executiveSummary":"...","reportSections":[{"id":"sec-1","heading":"...","content":"...","keyTakeaways":["..."],"citationIds":["C1"]}]}',
      slots: currentSlots,
      defaultModel: input.defaultModel,
      slotModelOverrides: input.slotModelOverrides,
      missionCallCount,
      excludeSlotIndex: writerRole.slotIndex,
      signal: input.signal,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    if (recovered.data) {
      dossierJson = recovered.data;
      if (recovered.repairedBySlot) {
        writerRecoveryNote = `JSON Dossier dipulihkan oleh Wakil (Slot ${recovered.repairedBySlot}).`;
      }
    }
  } catch (err) {
    if (input.signal?.aborted) throw err;
    writerRecoveryNote = `Penulis utama gagal (${
      err instanceof Error ? err.message : 'timeout'
    }); Wakil menyusun Dossier cadangan.`;
  }

  let executiveSummary = normalizeGroupedCitationsText(
    dossierJson?.executiveSummary || '',
    validCitationIds
  );
  let reportSections: ResearchReportSection[] = (dossierJson?.reportSections || []).map((sec, idx) => {
    const inlineMatrices = normalizeMatrices((sec as Record<string, unknown>).matrices);
    return {
      id: sec.id || `sec-${idx + 1}`,
      heading: sec.heading || `Bagian ${idx + 1}`,
      content: normalizeGroupedCitationsText(sec.content || '', validCitationIds),
      keyTakeaways: Array.isArray(sec.keyTakeaways)
        ? sec.keyTakeaways.map((k) => normalizeGroupedCitationsText(String(k), validCitationIds))
        : [],
      matrices: inlineMatrices,
      citationIds: sanitizeCitationIds(sec.citationIds, validCitationIds),
      visualGraph:
        normalizeGraphSpec(sec.visualGraph) ||
        (idx === 0 && analystGraph ? analystGraph : undefined),
    };
  });

  // Attach prebuiltMatrices from Pass 5A to the best-matching section (or section 0/1) if not already attached
  if (prebuiltMatrices.length > 0 && reportSections.length > 0) {
    const hasAnyMatrixAlready = reportSections.some((s) => s.matrices && s.matrices.length > 0);
    if (!hasAnyMatrixAlready) {
      const targetIdx = reportSections.findIndex((s) =>
        /(matriks|matrix|pemetaan|mapping|rantai|perbandingan|tabel|analisis)/i.test(s.heading)
      );
      const attachIdx = targetIdx !== -1 ? targetIdx : Math.min(1, reportSections.length - 1);
      reportSections[attachIdx] = {
        ...reportSections[attachIdx],
        matrices: prebuiltMatrices,
      };
    }
  }

  // Fallback Guarantee if Dossier Writer returned empty
  if (reportSections.length === 0) {
    const fallback = buildDeterministicFallbackSynthesis({
      query: input.query,
      projectTitle,
      sources,
      findings: explorerData.findings || [],
      isEn,
    });
    if (!executiveSummary) executiveSummary = fallback.executiveSummary;
    reportSections = fallback.reportSections;
    if (prebuiltMatrices.length > 0 && reportSections[0]) {
      reportSections[0].matrices = prebuiltMatrices;
    }
    writerRecoveryNote =
      writerRecoveryNote ||
      'Wakil Pengawas membangun struktur laporan cadangan agar hasil riset tetap lengkap.';
  }

  updateLastTrace(writeStepId, {
    status: writerRecoveryNote ? 'recovered' : 'completed',
    outputSummary: writerRecoveryNote
      ? `${writerRecoveryNote} (${reportSections.length} bagian)`
      : `${reportSections.length} bagian Dossier${
          prebuiltMatrices.length > 0 ? ` + ${prebuiltMatrices.length} matriks` : ''
        } selesai disusun.`,
  });

  // Pass 5C: Dedicated Excalidraw Diagram Topology Architect
  const diagramSlot =
    pickLeastLoadedDeputySlot(currentSlots, missionCallCount, writerRole.slotIndex) || {
      slotIndex: writerRole.slotIndex,
    };
  const diagramModel =
    input.slotModelOverrides[diagramSlot.slotIndex]?.trim() || input.defaultModel;
  const diagramStepId = `step-diagram-${Date.now()}`;

  pushTrace({
    id: diagramStepId,
    roleId: writerRole.roleId,
    roleTitle: `Arsitek Whiteboard Excalidraw (Slot ${diagramSlot.slotIndex})`,
    slotIndex: diagramSlot.slotIndex,
    modelId: diagramModel,
    phase: 'synthesize',
    authoredPrompt:
      'Tahap terpisah 5C: Memetakan alur temuan Dossier ke 6–8 node Excalidraw (stage 0..3) dan relasi antar-node.',
    outputSummary: 'Merancang topologi node & relasi interaktif papan Excalidraw...',
    status: 'running',
    timestamp: Date.now(),
  });

  type DiagramShape = {
    topologyReasoning?: string;
    diagramNodes?: Array<Partial<ResearchDiagramNode>>;
    diagramEdges?: Array<Partial<ResearchDiagramEdge>>;
  };

  let diagramNodes: ResearchDiagramNode[] = [];
  let diagramEdges: ResearchDiagramEdge[] = [];

  try {
    const compactDossierSummary = reportSections
      .map(
        (s) =>
          `- ${s.heading} [${s.citationIds.join(', ')}]: ${(s.keyTakeaways[0] || s.content).slice(0, 320)}`
      )
      .join('\n');

    const diagramRes = await callSlotAgent({
      slots: currentSlots,
      preferredSlotIndex: diagramSlot.slotIndex,
      preferredModelId: diagramModel,
      systemPrompt: `Kamu adalah ARSITEK DIAGRAM EXCALIDRAW.
Tugasmu HANYA memetakan alur temuan riset menjadi 6 sampai 8 node pada stage 0..3 dan edges yang menghubungkannya.
- Setiap node wajib punya "detailedAnalysis" deskriptif dengan sitasi berkelompok [C1, C2] dari daftar valid: ${[...validCitationIds].join(', ')}.
- ${langRule}
Balas HANYA JSON valid.`,
      userPrompt: `Judul: ${projectTitle}
Ringkasan Eksekutif:
${executiveSummary}

Peta Bagian Dossier:
${compactDossierSummary}

Kembalikan JSON:
{
  "topologyReasoning": "Alasan pembagian node dari stage 0 (tesis/masalah) -> stage 1-2 (mekanisme/bukti) -> stage 3 (kesimpulan/celah)",
  "diagramNodes": [
    {
      "id": "n1",
      "title": "Judul Singkat Node (maks 5 kata)",
      "category": "thesis | evidence | mechanism | comparison | data | conclusion | open_question",
      "stage": 0,
      "summary": "Ringkasan 1 kalimat padat",
      "detailedAnalysis": "Pembahasan deskriptif saat node diklik, lengkap dengan sitasi berkelompok [C1, C2].",
      "citationIds": ["C1", "C2"],
      "visualGraph": null
    }
  ],
  "diagramEdges": [
    { "from": "n1", "to": "n2", "label": "hubungan singkat" }
  ]
}`,
      temperature: 0.25,
      maxTokens: 2400,
      reasoningMode: 'disabled',
      activityId: researchActivityId,
      phaseLabel: 'Arsitektur Diagram Excalidraw',
      signal: input.signal,
      missionCallCount,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    const recoveredDiag = await parseWithDeputyRecovery<DiagramShape>({
      rawText: diagramRes.content,
      schemaHint:
        '{"diagramNodes":[{"id":"n1","title":"...","category":"thesis","stage":0,"summary":"...","detailedAnalysis":"...","citationIds":["C1"]}],"diagramEdges":[{"from":"n1","to":"n2","label":"..."}]}',
      slots: currentSlots,
      defaultModel: input.defaultModel,
      slotModelOverrides: input.slotModelOverrides,
      missionCallCount,
      excludeSlotIndex: diagramSlot.slotIndex,
      signal: input.signal,
      onSlotsChange: handleSlotsUpdate,
      onRotationNotice: input.onRotationNotice,
    });

    const validCategories = [
      'thesis',
      'evidence',
      'mechanism',
      'comparison',
      'data',
      'conclusion',
      'open_question',
    ] as const;

    if (recoveredDiag.data?.diagramNodes?.length) {
      diagramNodes = recoveredDiag.data.diagramNodes.map((node, idx) => {
        const cat = validCategories.includes(node.category as (typeof validCategories)[number])
          ? (node.category as ResearchDiagramNode['category'])
          : 'evidence';
        return {
          id: node.id || `n${idx + 1}`,
          title: node.title || `Temuan ${idx + 1}`,
          category: cat,
          stage:
            typeof node.stage === 'number'
              ? Math.max(0, Math.min(3, Math.round(node.stage)))
              : idx % 4,
          summary: node.summary || '',
          detailedAnalysis: normalizeGroupedCitationsText(
            node.detailedAnalysis || node.summary || '',
            validCitationIds
          ),
          citationIds: sanitizeCitationIds(node.citationIds, validCitationIds),
          visualGraph: normalizeGraphSpec(node.visualGraph),
        };
      });

      const validNodeIds = new Set(diagramNodes.map((n) => n.id));
      diagramEdges = (recoveredDiag.data.diagramEdges || [])
        .filter(
          (e) =>
            e.from &&
            e.to &&
            validNodeIds.has(e.from) &&
            validNodeIds.has(e.to) &&
            e.from !== e.to
        )
        .map((e) => ({
          from: e.from!,
          to: e.to!,
          label: e.label ? String(e.label).slice(0, 28) : undefined,
        }));
    }
  } catch {
    // fallback handled right below
  }

  if (diagramNodes.length === 0) {
    const fallbackDiag = buildDeterministicFallbackSynthesis({
      query: input.query,
      projectTitle,
      sources,
      findings: explorerData.findings || [],
      isEn,
    });
    diagramNodes = fallbackDiag.diagramNodes;
    diagramEdges = fallbackDiag.diagramEdges;
    updateLastTrace(diagramStepId, {
      status: 'recovered',
      outputSummary: `Diagram Excalidraw disusun otomatis dari ${diagramNodes.length} klaster temuan.`,
    });
  } else {
    updateLastTrace(diagramStepId, {
      status: 'completed',
      outputSummary: `${diagramNodes.length} node Excalidraw & ${diagramEdges.length} relasi selesai dipetakan.`,
    });
  }

  // ---------------- STEP 6: OPTIONAL QUIZ ARCHITECT (6 KEYS) ----------------
  let starterQuizDraft: QuestionItem[] | undefined;
  if (quizRole && quizRole.roleId === 'quiz_architect') {
    const quizStepId = `step-quiz-${Date.now()}`;
    const quizSys = `${subPrompts.quizPrompt} ${langRule} Balas HANYA JSON valid.`;

    pushTrace({
      id: quizStepId,
      roleId: 'quiz_architect',
      roleTitle: quizRole.roleTitleId,
      slotIndex: quizRole.slotIndex,
      modelId: quizRole.modelId,
      phase: 'quiz_prep',
      authoredPrompt: quizSys,
      outputSummary: 'Merancang 4 soal kuis siap-latih dari temuan riset...',
      status: 'running',
      timestamp: Date.now(),
    });

    try {
      const quizRes = await callSlotAgent({
        slots: currentSlots,
        preferredSlotIndex: quizRole.slotIndex,
        preferredModelId: quizRole.modelId,
        systemPrompt: quizSys,
        userPrompt: `Ringkasan:\n${executiveSummary}\n\nBagian:\n${reportSections
          .map((s) => `${s.heading}: ${s.content.slice(0, 500)}`)
          .join('\n\n')}\n\nWAJIB isi "stepByStepReasoning" dulu di tiap soal sebelum "options" & "correctIndex" agar kunci jawaban pasti akurat:\nJSON: {"questions":[{"stepByStepReasoning":"Penurunan jawaban dari bukti [C#]...","question":"...","options":["A","B","C","D"],"correctIndex":0,"explanationBullets":["... [C1]"],"glossaryTerms":[{"term":"...","definition":"..."}]}]}`,
        temperature: 0.3,
        maxTokens: 2800,
        reasoningMode: 'low',
        activityId: researchActivityId,
        phaseLabel: 'Perancangan Kuis Riset',
        signal: input.signal,
        missionCallCount,
        onSlotsChange: handleSlotsUpdate,
        onRotationNotice: input.onRotationNotice,
      });
      const parsedQuiz = parseJsonResilient<{
        questions?: Array<{
          question: string;
          options: string[];
          correctIndex: number;
          solutionSteps?: string[];
          stepByStepReasoning?: string;
          explanationBullets: string[];
          glossaryTerms?: Array<{ term: string; definition: string }>;
        }>;
      }>(quizRes.content);

      if (Array.isArray(parsedQuiz.questions) && parsedQuiz.questions.length > 0) {
        starterQuizDraft = parsedQuiz.questions
          .filter((q) => q.question && Array.isArray(q.options) && q.options.length >= 2)
          .map((q, idx) => ({
            id: `rq-${Date.now()}-${idx}`,
            questionType: 'single_choice' as const,
            question: q.question,
            options: q.options.slice(0, 4),
            correctIndex: Math.max(0, Math.min(q.options.length - 1, Number(q.correctIndex) || 0)),
            solutionSteps: Array.isArray(q.solutionSteps) && q.solutionSteps.length > 0
              ? q.solutionSteps
              : q.stepByStepReasoning
              ? [q.stepByStepReasoning]
              : undefined,
            explanationBullets: Array.isArray(q.explanationBullets) ? q.explanationBullets : [],
            glossaryTerms: Array.isArray(q.glossaryTerms) ? q.glossaryTerms : [],
            difficultyLikert: 4,
            activeIndicators: getDefaultIndicatorsForLikert(4),
            generatedBySlot: quizRes.usedSlotIndex,
            modelId: quizRes.modelId,
            userAnswerIndex: null,
            userRating: null,
          }));
      }

      updateLastTrace(quizStepId, {
        status: 'completed',
        outputSummary: `${starterQuizDraft?.length || 0} soal kuis siap dikonversi ke Study Set.`,
      });
    } catch {
      updateLastTrace(quizStepId, {
        status: 'warning',
        outputSummary: 'Draf kuis akan dibuat otomatis saat konversi ke Study Set.',
      });
    }
  }

    return {
      id: input.projectId,
      title: projectTitle,
      query: input.query,
      depth: input.depth,
      language: input.language,
      enabledChannels: input.enabledChannels,
      status: 'completed',
      roleAssignments: roster,
      sources,
      executiveSummary,
      reportSections,
      diagramNodes,
      diagramEdges,
      agentTrace: trace,
      starterQuizDraft,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } finally {
    endAiActivity(researchActivityId);
  }
}

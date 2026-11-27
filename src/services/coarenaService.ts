import {
  ApiKeySlot,
  CoarenaModel,
  FlashcardItem,
  LikertLevel,
  MindMapData,
  MistakeRecord,
  QuestionItem,
  ScientificGraphSpec,
  StudyGuideChecklistItem,
  StudyGuideData,
  StudyLanguage,
  StudySet,
  TutorMessage,
  VariabilityIndicatorId,
  WeakSpotAnalysis,
} from '../types';
import { getLikertMeta, VARIABILITY_INDICATORS } from '../constants/variability';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
import { computeMaterialFingerprint } from '../utils/storage';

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
  messages: ChatMessagePayload[];
  temperature?: number;
  maxTokens?: number;
  onSlotsChange: (updatedSlots: ApiKeySlot[]) => void;
  onActiveSlotChange: (newSlotIndex: number) => void;
  onRotationNotice?: (message: string) => void;
}

export interface CoarenaCallResult {
  content: string;
  requestId: string;
  usedSlotIndex: number;
  modelId: string;
}

function isQuotaOrAuthFailure(status: number, errorMsg: string): 'exhausted' | 'invalid' | null {
  const lower = errorMsg.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('invalid api key') || lower.includes('unauthorized')) {
    return 'invalid';
  }
  if (
    status === 429 ||
    status === 402 ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('insufficient') ||
    lower.includes('credit') ||
    lower.includes('limit exceeded') ||
    status >= 500
  ) {
    return 'exhausted';
  }
  return null;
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
  const parsed = await parseJsonResponseSafe<{
    data?: CoarenaModel[];
    error?: { message?: string };
  } | CoarenaModel[]>(res);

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

export async function callCoarenaWithFailover({
  slots,
  activeSlotIndex,
  model,
  messages,
  temperature = 0.7,
  maxTokens = 2600,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
}: FailoverCallOptions): Promise<CoarenaCallResult> {
  const configured = slots.filter((s) => s.apiKey.trim().length > 0);
  if (configured.length === 0) {
    throw new Error(
      'Belum ada API key Coarena yang diisi. Buka pengaturan API Keys (maks. 6 key) untuk menambahkan minimal 1 key.'
    );
  }

  // Order candidates starting from activeSlotIndex, preferring ready/active first, then exhausted as fallback if needed
  const ordered = [
    ...slots.filter((s) => s.slotIndex >= activeSlotIndex),
    ...slots.filter((s) => s.slotIndex < activeSlotIndex),
  ].filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );

  if (ordered.length === 0) {
    throw new Error(
      'Semua API key Coarena yang tersedia berstatus Limit/Habis atau Tidak Valid. Tambahkan key baru atau reset status slot di panel API Keys.'
    );
  }

  let workingSlots = slots.map((s) => ({ ...s }));
  let lastErrorMessage = 'Permintaan gagal pada Coarena API.';

  for (let i = 0; i < ordered.length; i++) {
    const candidate = ordered[i];

    // Mark current candidate as active
    workingSlots = workingSlots.map((s) =>
      s.slotIndex === candidate.slotIndex
        ? { ...s, status: 'active' }
        : s.status === 'active'
        ? { ...s, status: s.apiKey.trim() ? 'ready' : 'empty' }
        : s
    );
    onSlotsChange(workingSlots);
    onActiveSlotChange(candidate.slotIndex);

    try {
      const response = await fetch('/api/coarena/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-coarena-key': candidate.apiKey.trim(),
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
      });

      const parsed = await parseJsonResponseSafe<{
        choices?: Array<{ message?: { content?: string } }>;
        coarenaRequestId?: string;
        id?: string;
        error?: { message?: string };
      }>(response);

      if (parsed.isHtml) {
        throw new Error(formatHtmlBackendError('/api/coarena/chat', parsed.status));
      }

      const data = parsed.data;

      if (parsed.ok && data) {
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new Error('Model mengembalikan respons kosong.');
        }

        const requestId = data?.coarenaRequestId || data?.id || '';

        workingSlots = workingSlots.map((s) =>
          s.slotIndex === candidate.slotIndex
            ? {
                ...s,
                status: 'active',
                lastError: undefined,
                lastUsedAt: Date.now(),
                requestCount: (s.requestCount || 0) + 1,
              }
            : s
        );
        onSlotsChange(workingSlots);

        return {
          content,
          requestId,
          usedSlotIndex: candidate.slotIndex,
          modelId: model,
        };
      }

      const errMsg = data?.error?.message || `HTTP ${response.status}`;
      lastErrorMessage = errMsg;
      const failureKind = isQuotaOrAuthFailure(response.status, errMsg);

      if (failureKind) {
        workingSlots = workingSlots.map((s) =>
          s.slotIndex === candidate.slotIndex
            ? { ...s, status: failureKind, lastError: errMsg, lastUsedAt: Date.now() }
            : s
        );
        onSlotsChange(workingSlots);

        const nextCandidate = ordered[i + 1];
        if (nextCandidate && onRotationNotice) {
          onRotationNotice(
            `Slot ${candidate.slotIndex} (${candidate.label}) ${
              failureKind === 'invalid' ? 'tidak valid' : 'limit/error'
            } -> otomatis beralih ke Slot ${nextCandidate.slotIndex} (${nextCandidate.label})`
          );
        }
        continue;
      }

      // Non-rotatable error (e.g., bad model id)
      throw new Error(errMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      lastErrorMessage = msg;

      if (msg.includes('mengembalikan halaman HTML bukan JSON')) {
        throw err instanceof Error ? err : new Error(msg);
      }

      // Rotate on network/proxy failures too if more keys remain
      if (i < ordered.length - 1) {
        workingSlots = workingSlots.map((s) =>
          s.slotIndex === candidate.slotIndex
            ? { ...s, status: 'exhausted', lastError: msg, lastUsedAt: Date.now() }
            : s
        );
        onSlotsChange(workingSlots);
        const nextCandidate = ordered[i + 1];
        if (nextCandidate && onRotationNotice) {
          onRotationNotice(
            `Slot ${candidate.slotIndex} gagal (${msg}) -> beralih ke Slot ${nextCandidate.slotIndex}`
          );
        }
        continue;
      }
      throw new Error(lastErrorMessage);
    }
  }

  throw new Error(`Semua key cadangan gagal. Error terakhir: ${lastErrorMessage}`);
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

function extractJsonPayload<T>(rawText: string): T {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');

    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1)) as T;
    }
    throw new Error('Respons AI tidak berformat JSON yang valid. Coba ulangi atau ganti model.');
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

function splitMaterialIntoSearchableChunks(studySet: StudySet, chunkSize = 1400): Array<{ label: string; text: string }> {
  const chunks: Array<{ label: string; text: string }> = [];
  for (const m of studySet.materials) {
    const content = (m.content || '').trim();
    if (!content) continue;
    // Prefer splitting along === HALAMAN X === markers if present, otherwise paragraph windows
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
    if (charBudget >= 19000) break;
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
    `CUPLIKAN MATERI RELEVAN (DARI SELURUH SUMBER):\n${selectedTexts.join('\n\n---\n\n')}`,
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

export async function generateAdaptiveQuestions(params: {
  studySet: StudySet;
  count: number;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  targetChecklistItems?: StudyGuideChecklistItem[];
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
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

  const likertMeta = getLikertMeta(likertLevel);
  const selectedIndObjs = VARIABILITY_INDICATORS.filter((v) => activeIndicators.includes(v.id));
  const indicatorBlock = selectedIndObjs
    .map((ind) => `- [${ind.id}] ${ind.titleEn}: ${ind.promptDirective}`)
    .join('\n');

  const existingStems = studySet.questions
    .slice(-15)
    .map((q, i) => `${i + 1}. ${q.question.slice(0, 110)}`)
    .join('\n');

  const checklistMandate =
    targetItems.length > 0
      ? `\nMANDATORY SYLLABUS CHECKLIST COVERAGE (${targetItems.length} UNCOVERED ITEMS FROM STUDY GUIDE ARCHITECT):
You MUST distribute the ${count} questions so EVERY target checklist item below is tested without skipping any substance:
${targetItems
  .map(
    (item) =>
      `- [${item.id}] (${item.sectionTitle}) ${item.topic} — Konsep kunci: ${item.keyConcepts.join(', ')}`
  )
  .join('\n')}
Include "coveredChecklistIds": ["chk-..."] on EACH question referencing the checklist item ID(s) it tests.`
      : '';

  const systemPrompt = `You are an expert adaptive assessment designer.
${buildLanguageInstruction(studySet.language)}

DIFFICULTY CALIBRATION (Likert Scale ${likertLevel}/6 — ${likertMeta.labelEn}):
Target Level Description: ${likertMeta.shortDescEn}

MANDATORY VARIABILITY INDICATORS (${selectedIndObjs.length}/10 ACTIVE):
Because higher difficulty requires rich structural and cognitive variety, you MUST actively weave the following variability indicators across the generated questions and ensure no two questions share the same framing:
${indicatorBlock || '- Ensure clear conceptual variation across questions.'}
${checklistMandate}

OUTPUT FORMAT:
Return ONLY valid JSON (no markdown commentary) with this exact structure.
CRITICAL FOR ACCURACY: Always fill "reasoningScratchpad" FIRST before writing "options" and "correctIndex" so all multi-step logic or calculations are verified before picking the answer key:
{
  "questions": [
    {
      "reasoningScratchpad": "Step-by-step logical derivation / calculation check proving exactly why one option is uniquely true and why each distractor fails",
      "question": "Question text...",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctIndex": 0,
      "explanationBullets": [
        "Concise point 1 explaining why the correct answer works",
        "Concise point 2 contrasting key mechanism or misconception"
      ],
      "glossaryTerms": [
        { "term": "exact keyword appearing in question or explanation", "definition": "clear 1-2 sentence definition" }
      ],
      "appliedIndicators": ["bloom_depth", "scenario_framing"],
      "coveredChecklistIds": ["chk-1"],
      "visualGraph": null
    }
  ]
}

Rules:
- Exactly 4 options per question. Vary correctIndex across 0, 1, 2, 3.
- Every glossaryTerms[].term MUST be an exact case-insensitive substring found in the question or explanationBullets.
- appliedIndicators MUST be a subset of the active indicator IDs listed above.
- Optional visualGraph: For Math, Physics, Chemistry, Biology, or Economics questions where a curve, Diagram Kartesius (4-quadrant coordinate plane), function plot, titration curve, velocity-time chart, or comparison bar chart genuinely clarifies the problem, set "visualGraph" to:
  {
    "chartType": "function_plot" | "cartesian" | "line_chart" | "bar_chart" | "scatter_chart",
    "title": "Chart title",
    "caption": "Short note",
    "xLabel": "X axis (unit)",
    "yLabel": "Y axis (unit)",
    "xMin": -10, "xMax": 10, "yMin": -10, "yMax": 10,
    "functions": [{ "expr": "2*x - 1", "label": "y = 2x - 1", "color": "#C4A5E8" }],
    "series": [{ "label": "Koordinat", "points": [{ "x": 3, "y": 5, "label": "A(3,5)" }] }],
    "markers": [{ "x": 1, "y": 1, "label": "Titik Potong" }]
  }
  For Diagram Kartesius, use "chartType": "cartesian" with symmetric negative-to-positive bounds (e.g. -10..10). Allowed math functions in expr: sin, cos, tan, sqrt, abs, log, ln, exp, pi, e, ^, +, -, *, /. Otherwise keep visualGraph as null.`;

  const userPrompt = `Generate ${count} unique multiple-choice questions at Likert difficulty ${likertLevel}/6 from this study context:

${context}

${
  existingStems
    ? `Avoid repeating or paraphrasing these existing questions:\n${existingStems}`
    : ''
}`;

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    temperature: likertLevel >= 4 ? 0.65 : 0.55,
    maxTokens: 3800,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = extractJsonPayload<{
    questions: Array<{
      reasoningScratchpad?: string;
      question: string;
      options: string[];
      correctIndex: number;
      explanationBullets?: string[];
      glossaryTerms?: Array<{ term: string; definition: string }>;
      appliedIndicators?: VariabilityIndicatorId[];
      coveredChecklistIds?: string[];
      visualGraph?: ScientificGraphSpec | null;
    }>;
  }>(result.content);

  if (!parsed?.questions || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error('AI tidak mengembalikan array soal yang valid.');
  }

  const validIds = new Set(VARIABILITY_INDICATORS.map((v) => v.id));
  const checklistById = new Map<string, StudyGuideChecklistItem>(
    (studySet.studyGuide?.checklist || []).map((item) => [item.id, item])
  );

  let normalized: QuestionItem[] = parsed.questions.map((raw, idx) => {
    const opts = Array.isArray(raw.options) ? raw.options.slice(0, 4).map(String) : [];
    while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
    const correctIdx =
      typeof raw.correctIndex === 'number' && raw.correctIndex >= 0 && raw.correctIndex <= 3
        ? raw.correctIndex
        : 0;

    const applied = Array.isArray(raw.appliedIndicators)
      ? raw.appliedIndicators.filter((id) => validIds.has(id))
      : [];

    const rawChecklistIds = Array.isArray(raw.coveredChecklistIds)
      ? raw.coveredChecklistIds.filter((cid) => typeof cid === 'string' && checklistById.has(cid))
      : [];
    const fallbackItem = targetItems.length > 0 ? targetItems[idx % targetItems.length] : undefined;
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

    return {
      id: `q-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      question: String(raw.question || '').trim(),
      options: [opts[0], opts[1], opts[2], opts[3]],
      correctIndex: correctIdx,
      explanationBullets: Array.isArray(raw.explanationBullets)
        ? raw.explanationBullets.map(String).filter(Boolean)
        : [],
      glossaryTerms: Array.isArray(raw.glossaryTerms)
        ? raw.glossaryTerms
            .filter((g) => g && g.term && g.definition)
            .map((g) => ({ term: String(g.term), definition: String(g.definition) }))
        : [],
      difficultyLikert: likertLevel,
      activeIndicators: applied.length > 0 ? applied : activeIndicators.slice(0, 4),
      visualGraph: validGraph,
      coarenaRequestId: result.requestId,
      generatedBySlot: result.usedSlotIndex,
      modelId: result.modelId,
      userAnswerIndex: null,
      userRating: null,
      coveredChecklistIds: resolvedChecklistIds,
      coveredChecklistLabels: resolvedChecklistLabels,
    };
  });

  // Blind Cross-Slot Verification for high-difficulty HOTS (Likert >= 4) when >= 2 healthy keys exist
  const standbySlot = params.slots.find(
    (s) =>
      s.slotIndex !== result.usedSlotIndex &&
      s.apiKey.trim().length > 0 &&
      s.status !== 'invalid' &&
      s.status !== 'exhausted'
  );
  if (likertLevel >= 4 && standbySlot && normalized.length > 0) {
    try {
      const blindPayload = normalized.map((q, idx) => ({
        index: idx,
        question: q.question,
        options: q.options,
      }));
      const verifyRes = await callCoarenaWithFailover({
        slots: params.slots,
        activeSlotIndex: standbySlot.slotIndex,
        model: params.model,
        temperature: 0.15,
        maxTokens: 2000,
        messages: [
          {
            role: 'system',
            content: `You are an independent blind exam verifier. Solve each question step-by-step WITHOUT seeing any answer key.
Return ONLY valid JSON:
{
  "checks": [
    {
      "index": 0,
      "derivation": "Step-by-step solution checking every option",
      "chosenIndex": 0,
      "isAmbiguous": false,
      "note": "Brief justification if an option is flawed or unambiguous"
    }
  ]
}`,
          },
          {
            role: 'user',
            content: `Verify these ${blindPayload.length} questions:\n${JSON.stringify(blindPayload)}`,
          },
        ],
        onSlotsChange: params.onSlotsChange,
        onActiveSlotChange: () => {
          // Keep user's primary active slot intact
        },
        onRotationNotice: params.onRotationNotice,
      });

      const verifyParsed = extractJsonPayload<{
        checks?: Array<{
          index: number;
          derivation?: string;
          chosenIndex: number;
          isAmbiguous?: boolean;
          note?: string;
        }>;
      }>(verifyRes.content);

      if (Array.isArray(verifyParsed?.checks)) {
        normalized = normalized.map((q, idx) => {
          const chk = verifyParsed.checks!.find((c) => c.index === idx);
          if (!chk || typeof chk.chosenIndex !== 'number') return q;
          if (chk.chosenIndex >= 0 && chk.chosenIndex <= 3 && chk.chosenIndex !== q.correctIndex && !chk.isAmbiguous) {
            return {
              ...q,
              correctIndex: chk.chosenIndex,
              explanationBullets: [
                ...(chk.note ? [`[Verifikasi Silang] ${chk.note}`] : []),
                ...q.explanationBullets,
              ],
            };
          }
          return q;
        });
      }
    } catch {
      // Blind cross-check is a non-blocking safeguard; keep author questions on timeout/failure
    }
  }

  return {
    questions: normalized,
    usedSlotIndex: result.usedSlotIndex,
    requestId: result.requestId,
  };
}

export async function generateParaphrasedRemedialQuestion(params: {
  studySet: StudySet;
  originalQuestion: QuestionItem;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<QuestionItem> {
  const { studySet, originalQuestion } = params;

  const systemPrompt = `You are an adaptive remediation tutor creating a reinforcement follow-up question.
${buildLanguageInstruction(studySet.language)}

The student just answered the original question INCORRECTLY. You MUST generate 1 NEW question testing the EXACT SAME core concept/learning objective, following these strict rules:
1. PARAPHRASE COMPLETELY: Rewrite the scenario, sentence structure, and option wording from a fresh angle so the student cannot rely on surface memorization.
2. CHANGE NUMBERS & QUANTITIES: If the original question contains ANY numbers, percentages, volumes, temperatures, pH, counts, timings, ratios, or calculations, you MUST change those numerical values to fresh realistic numbers and accurately recalculate the correct answer and distractors.
3. Preserve difficulty level Likert ${originalQuestion.difficultyLikert}/6 and apply variability indicators: ${originalQuestion.activeIndicators.join(', ')}.
4. Return ONLY valid JSON matching (fill "reasoningScratchpad" FIRST so recalculated numbers and correctIndex are guaranteed accurate):
{
  "reasoningScratchpad": "Step-by-step recalculation with the new numbers proving the exact right option",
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
    temperature: 0.55,
    maxTokens: 1900,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = extractJsonPayload<{
    question: string;
    options: string[];
    correctIndex: number;
    explanationBullets?: string[];
    glossaryTerms?: Array<{ term: string; definition: string }>;
  }>(result.content);

  const opts = Array.isArray(parsed.options) ? parsed.options.slice(0, 4).map(String) : [];
  while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
  const correctIdx =
    typeof parsed.correctIndex === 'number' && parsed.correctIndex >= 0 && parsed.correctIndex <= 3
      ? parsed.correctIndex
      : 0;

  return {
    id: `q-rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    question: String(parsed.question || originalQuestion.question).trim(),
    options: [opts[0], opts[1], opts[2], opts[3]],
    correctIndex: correctIdx,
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
  const healthy = slots.filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );
  const separate = healthy.find((s) => s.slotIndex !== primarySlotIndex);
  return separate?.slotIndex ?? primarySlotIndex;
}

function segmentAllMaterialsForArchitect(studySet: StudySet, maxCharsPerSegment = 13500): string[] {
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
    segments.push(
      `${header}\n[Segmen Materi ${segments.length + 1}]\n${slice}`.trim()
    );
    cursor += maxCharsPerSegment - 300;
  }
  return segments;
}

export async function generateStudyGuide(params: {
  studySet: StudySet;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress?: (message: string) => void;
}): Promise<StudyGuideData> {
  const segments = segmentAllMaterialsForArchitect(params.studySet);
  if (segments.length === 0) {
    throw new Error('Tambahkan materi atau topik terlebih dahulu untuk membuat Study Guide.');
  }

  const architectSlotIdx = pickArchitectSlotIndex(params.slots, params.activeSlotIndex);
  const fingerprint = computeMaterialFingerprint(params.studySet);
  const keepPrimarySlot = () => {
    // Separate Study-Guide Architect agent does not overwrite user's active Question-Generator slot
  };

  if (segments.length === 1) {
    params.onProgress?.(
      `Agen Arsitek (Slot ${architectSlotIdx}) menyusun Study Guide & Checklist acuan materi...`
    );
    const result = await callCoarenaWithFailover({
      slots: params.slots,
      activeSlotIndex: architectSlotIdx,
      model: params.model,
      temperature: 0.35,
      maxTokens: 3600,
      messages: [
        {
          role: 'system',
          content: `You are an independent Study Guide Architect Agent whose job is to ensure 100% of the study material is mapped into an authoritative curriculum syllabus & checklist so zero concepts are skipped when quiz questions are generated.
${buildLanguageInstruction(params.studySet.language)}
Return ONLY valid JSON:
{
  "overview": "2-3 sentence executive summary of the entire material",
  "sections": [
    {
      "title": "Section title",
      "summary": "Clear explanatory paragraph preserving formulas, rules, and key nuances",
      "keyPoints": ["Bullet 1", "Bullet 2", "Bullet 3"],
      "glossary": [{ "term": "Keyword", "definition": "Concise definition" }],
      "checklistTopics": [
        {
          "topic": "Specific concept / competency to verify in Smart Study",
          "keyConcepts": ["sub-concept 1", "sub-concept 2"],
          "sourceKeywords": ["keyword1", "keyword2", "keyword3"],
          "sourceSnippet": "1-sentence anchor from the material"
        }
      ]
    }
  ]
}
Rules:
- Cover ALL parts of the material from beginning to end (create 4 to 7 sections).
- Create 2 to 4 granular checklistTopics per section (around 8–20 total checklist items) so Smart Study can verify every concept across the material.`,
        },
        {
          role: 'user',
          content: `Build a complete, zero-omission Study Guide + Syllabus Checklist from:\n\n${segments[0]}`,
        },
      ],
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: keepPrimarySlot,
      onRotationNotice: params.onRotationNotice,
    });

    const parsed = extractJsonPayload<{
      overview: string;
      sections: Array<{
        title: string;
        summary: string;
        keyPoints: string[];
        glossary?: Array<{ term: string; definition: string }>;
        checklistTopics?: Array<{
          topic: string;
          keyConcepts?: string[];
          sourceKeywords?: string[];
          sourceSnippet?: string;
        }>;
      }>;
    }>(result.content);

    const sections = Array.isArray(parsed.sections)
      ? parsed.sections.map((s) => ({
          title: String(s.title || ''),
          summary: String(s.summary || ''),
          keyPoints: Array.isArray(s.keyPoints) ? s.keyPoints.map(String) : [],
          glossary: Array.isArray(s.glossary) ? s.glossary : [],
        }))
      : [];

    const checklist: StudyGuideChecklistItem[] = [];
    (parsed.sections || []).forEach((s, secIdx) => {
      const topics = Array.isArray(s.checklistTopics) && s.checklistTopics.length > 0
        ? s.checklistTopics
        : (s.keyPoints || []).slice(0, 3).map((kp) => ({
            topic: kp.slice(0, 110),
            keyConcepts: [s.title],
            sourceKeywords: kp.split(/\s+/).filter((w) => w.length > 4).slice(0, 4),
            sourceSnippet: kp,
          }));
      topics.forEach((t) => {
        if (!t?.topic) return;
        checklist.push({
          id: `chk-${checklist.length + 1}`,
          sectionIndex: secIdx,
          sectionTitle: String(s.title || `Bagian ${secIdx + 1}`),
          topic: String(t.topic).trim(),
          keyConcepts: Array.isArray(t.keyConcepts) ? t.keyConcepts.map(String) : [],
          sourceKeywords: Array.isArray(t.sourceKeywords) ? t.sourceKeywords.map(String) : [],
          sourceSnippet: t.sourceSnippet ? String(t.sourceSnippet) : undefined,
        });
      });
    });

    return {
      overview: parsed.overview || '',
      sections,
      checklist,
      materialFingerprint: fingerprint,
      architectSlot: result.usedSlotIndex,
      architectModelId: result.modelId,
      generatedAt: Date.now(),
      modelId: result.modelId,
      coarenaRequestId: result.requestId,
    };
  }

  // Multi-segment full-coverage Architect workflow for long PDFs/materials
  const allSections: StudyGuideData['sections'] = [];
  const checklist: StudyGuideChecklistItem[] = [];
  const segmentSummaries: string[] = [];
  let lastUsedSlot = architectSlotIdx;
  let lastModelId = params.model;
  let lastRequestId = '';

  for (let i = 0; i < segments.length; i++) {
    params.onProgress?.(
      `Agen Arsitek (Slot ${architectSlotIdx}) memetakan Segmen ${i + 1}/${segments.length} agar tidak ada materi terlewat...`
    );

    const segRes = await callCoarenaWithFailover({
      slots: params.slots,
      activeSlotIndex: architectSlotIdx,
      model: params.model,
      temperature: 0.3,
      maxTokens: 2800,
      messages: [
        {
          role: 'system',
          content: `You are the Study Guide Architect Agent analyzing Segment ${i + 1} of ${segments.length} from a long study corpus.
${buildLanguageInstruction(params.studySet.language)}
Extract EVERY substantive topic from THIS segment so nothing is omitted.
Return ONLY valid JSON:
{
  "segmentSummary": "1-2 sentence summary of this segment",
  "sections": [
    {
      "title": "Section title",
      "summary": "Clear thorough summary preserving key formulas/rules",
      "keyPoints": ["Bullet 1", "Bullet 2"],
      "glossary": [{ "term": "Keyword", "definition": "Definition" }],
      "checklistTopics": [
        {
          "topic": "Specific concept from this segment",
          "keyConcepts": ["sub-concept"],
          "sourceKeywords": ["kw1", "kw2"],
          "sourceSnippet": "1-sentence anchor"
        }
      ]
    }
  ]
}`,
        },
        {
          role: 'user',
          content: segments[i],
        },
      ],
      onSlotsChange: params.onSlotsChange,
      onActiveSlotChange: keepPrimarySlot,
      onRotationNotice: params.onRotationNotice,
    });

    lastUsedSlot = segRes.usedSlotIndex;
    lastModelId = segRes.modelId;
    lastRequestId = segRes.requestId;

    const segParsed = extractJsonPayload<{
      segmentSummary?: string;
      sections?: Array<{
        title: string;
        summary: string;
        keyPoints?: string[];
        glossary?: Array<{ term: string; definition: string }>;
        checklistTopics?: Array<{
          topic: string;
          keyConcepts?: string[];
          sourceKeywords?: string[];
          sourceSnippet?: string;
        }>;
      }>;
    }>(segRes.content);

    if (segParsed.segmentSummary) {
      segmentSummaries.push(segParsed.segmentSummary);
    }

    for (const s of segParsed.sections || []) {
      const secIdx = allSections.length;
      allSections.push({
        title: String(s.title || `Bagian ${secIdx + 1}`),
        summary: String(s.summary || ''),
        keyPoints: Array.isArray(s.keyPoints) ? s.keyPoints.map(String) : [],
        glossary: Array.isArray(s.glossary) ? s.glossary : [],
      });

      const topics = Array.isArray(s.checklistTopics) && s.checklistTopics.length > 0
        ? s.checklistTopics
        : (s.keyPoints || []).slice(0, 2).map((kp) => ({
            topic: kp.slice(0, 110),
            keyConcepts: [s.title || ''],
            sourceKeywords: kp.split(/\s+/).filter((w) => w.length > 4).slice(0, 4),
            sourceSnippet: kp,
          }));
      for (const t of topics) {
        if (!t?.topic) continue;
        checklist.push({
          id: `chk-${checklist.length + 1}`,
          sectionIndex: secIdx,
          sectionTitle: String(s.title || `Bagian ${secIdx + 1}`),
          topic: String(t.topic).trim(),
          keyConcepts: Array.isArray(t.keyConcepts) ? t.keyConcepts.map(String) : [],
          sourceKeywords: Array.isArray(t.sourceKeywords) ? t.sourceKeywords.map(String) : [],
          sourceSnippet: t.sourceSnippet ? String(t.sourceSnippet) : undefined,
        });
      }
    }
  }

  return {
    overview:
      segmentSummaries.join(' ') ||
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<FlashcardItem[]> {
  const context = buildMaterialContext(params.studySet);
  if (!context.trim()) {
    throw new Error('Tambahkan materi atau topik terlebih dahulu untuk membuat Flashcards.');
  }

  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    temperature: 0.65,
    maxTokens: 2600,
    messages: [
      {
        role: 'system',
        content: `You create active-recall flashcards. ${buildLanguageInstruction(
          params.studySet.language
        )}
Target cognitive difficulty: Likert ${params.likertLevel}/6.
Return ONLY valid JSON:
{
  "flashcards": [
    { "front": "Prompt or question", "back": "Clear concise answer", "hint": "Optional memory cue" }
  ]
}`,
      },
      {
        role: 'user',
        content: `Generate ${params.count} diverse active-recall flashcards from:\n\n${context}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = extractJsonPayload<{
    flashcards: Array<{ front: string; back: string; hint?: string }>;
  }>(result.content);

  if (!Array.isArray(parsed?.flashcards)) {
    throw new Error('Format flashcard dari AI tidak valid.');
  }

  return parsed.flashcards.map((fc, idx) => ({
    id: `fc-ai-${Date.now()}-${idx}`,
    front: String(fc.front || '').trim(),
    back: String(fc.back || '').trim(),
    hint: fc.hint ? String(fc.hint).trim() : undefined,
    difficultyLikert: params.likertLevel,
    mastery: 'new',
    reviewCount: 0,
  }));
}

export async function askLearnMoreTutor(params: {
  studySet: StudySet;
  question: QuestionItem;
  history: TutorMessage[];
  userPrompt: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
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
      const parsed = JSON.parse(graphMatch[1].trim()) as ScientificGraphSpec;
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
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<ScientificGraphSpec> {
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
    temperature: 0.35,
    maxTokens: 1500,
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
Use "chartType": "cartesian" whenever plotting a 4-quadrant Diagram Kartesius (coordinate points, linear/quadratic equations across quadrants I-IV, intersections). Allowed math tokens in expr: x, +, -, *, /, ^, pi, e, sin, cos, tan, asin, acos, atan, sqrt, abs, log, ln, exp, floor, ceil, round.`,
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

  const parsed = extractJsonPayload<ScientificGraphSpec>(result.content);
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
    temperature: 0.45,
    maxTokens: 2400,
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
        content: `Build an interactive Concept Mind Map from:\n\n${context}`,
      },
    ],
    onSlotsChange: params.onSlotsChange,
    onActiveSlotChange: params.onActiveSlotChange,
    onRotationNotice: params.onRotationNotice,
  });

  const parsed = extractJsonPayload<{
    title: string;
    rootId: string;
    nodes: Array<{ id: string; label: string; category?: string; summary: string; stage?: number }>;
    edges: Array<{ from: string; to: string; label?: string }>;
  }>(result.content);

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
    temperature: 0.4,
    maxTokens: 2000,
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

  const parsed = extractJsonPayload<{
    summary: string;
    patterns: Array<{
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
    temperature: 0.6,
    maxTokens: 3400,
    messages: [
      {
        role: 'system',
        content: `You are an adaptive remediation designer creating a Weak-Spot Drill.
${buildLanguageInstruction(params.studySet.language)}
Target difficulty: Likert ${likertLevel}/6.
Generate ${params.count} fresh, varied multiple-choice questions that directly target the misconceptions shown in the student's missed questions below (paraphrase scenarios and vary any numbers).
Return ONLY valid JSON (always fill "reasoningScratchpad" first before options/correctIndex):
{
  "questions": [
    {
      "reasoningScratchpad": "Step-by-step derivation verifying the exact correct option",
      "question": "Question text...",
      "options": ["Option 1", "Option 2", "Option 3", "Option 4"],
      "correctIndex": 0,
      "explanationBullets": ["Point 1", "Point 2"],
      "glossaryTerms": [{ "term": "keyword", "definition": "definition" }],
      "appliedIndicators": ["bloom_depth", "plausible_distractors"],
      "visualGraph": null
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

  const parsed = extractJsonPayload<{
    questions: Array<{
      question: string;
      options: string[];
      correctIndex: number;
      explanationBullets?: string[];
      glossaryTerms?: Array<{ term: string; definition: string }>;
      appliedIndicators?: VariabilityIndicatorId[];
      visualGraph?: ScientificGraphSpec | null;
    }>;
  }>(result.content);

  if (!Array.isArray(parsed?.questions) || parsed.questions.length === 0) {
    throw new Error('Gagal membangkitkan soal Weak-Spot Drill.');
  }

  const validIds = new Set(VARIABILITY_INDICATORS.map((v) => v.id));

  const questions: QuestionItem[] = parsed.questions.map((raw, idx) => {
    const opts = Array.isArray(raw.options) ? raw.options.slice(0, 4).map(String) : [];
    while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
    const correctIdx =
      typeof raw.correctIndex === 'number' && raw.correctIndex >= 0 && raw.correctIndex <= 3
        ? raw.correctIndex
        : 0;
    const applied = Array.isArray(raw.appliedIndicators)
      ? raw.appliedIndicators.filter((id) => validIds.has(id))
      : [];

    const validGraph =
      raw.visualGraph &&
      typeof raw.visualGraph === 'object' &&
      raw.visualGraph.title &&
      (Array.isArray(raw.visualGraph.functions) || Array.isArray(raw.visualGraph.series))
        ? raw.visualGraph
        : undefined;

    return {
      id: `q-drill-${Date.now()}-${idx}`,
      question: String(raw.question || '').trim(),
      options: [opts[0], opts[1], opts[2], opts[3]],
      correctIndex: correctIdx,
      explanationBullets: Array.isArray(raw.explanationBullets)
        ? raw.explanationBullets.map(String).filter(Boolean)
        : [],
      glossaryTerms: Array.isArray(raw.glossaryTerms) ? raw.glossaryTerms : [],
      difficultyLikert: likertLevel,
      activeIndicators: applied.length > 0 ? applied : activeIndicators.slice(0, 4),
      visualGraph: validGraph,
      coarenaRequestId: result.requestId,
      generatedBySlot: result.usedSlotIndex,
      modelId: result.modelId,
      userAnswerIndex: null,
      userRating: null,
      isRemedial: true,
    };
  });

  return { questions, usedSlotIndex: result.usedSlotIndex };
}

export async function extractImageTextWithVision(params: {
  imageDataUrl: string;
  filename: string;
  language: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
}): Promise<string> {
  const result = await callCoarenaWithFailover({
    slots: params.slots,
    activeSlotIndex: params.activeSlotIndex,
    model: params.model,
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
    temperature: 0.2,
    maxTokens: 2200,
    messages: [
      {
        role: 'system',
        content: `You are an expert Academic Document Vision Reader & Note Organizer analyzing Page ${params.pageNumber} of ${params.totalPages} from "${params.filename}".
${buildLanguageInstruction(params.language)}
Your mission is TWO-FOLD:
1. Read EVERYTHING visible on the page — printed text, equations, tables, diagram labels, margin highlights, AND messy handwritten scribbles/annotations/arrows.
2. Produce a clean, well-structured AI study note for this page ("aiSummaryNote") that reorganizes messy scribbles without losing ANY important detail, formula, condition, or edge case.

Return ONLY valid JSON:
{
  "transcribedText": "Complete readable transcript of printed text + structured formulas/tables on this page",
  "scribbleTranscript": "Specific transcription of handwritten notes, arrows, margin annotations, underlines, or diagram callouts (empty string if none exist)",
  "aiSummaryNote": "Clean bulleted/structured AI study note synthesizing every crucial substance on this page so a student understands it immediately even if the original handwriting was messy"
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
    const parsed = extractJsonPayload<{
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
    temperature: 0.25,
    maxTokens: 2200,
    messages: [
      {
        role: 'system',
        content: `You are an Academic Note Organizer creating concise, zero-omission per-page study notes for "${params.filename}".
${buildLanguageInstruction(params.language)}
For each page provided, write a clear, dense study note ("aiSummaryNote") that captures all definitions, formulas, examples, and key distinctions without losing important substance.
Return ONLY valid JSON:
{
  "notes": [
    { "pageNumber": 1, "aiSummaryNote": "Structured key concepts & formulas from page 1..." }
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
    const parsed = extractJsonPayload<{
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
    // Caller falls back cleanly to formatted raw text
  }
  return out;
}


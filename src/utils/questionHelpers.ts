import {
  QuestionItem,
  QuestionSubmissionPayload,
  QuestionType,
  UiLanguage,
} from '../types';
import { evaluateActivePassiveRewrite } from './englishEngine';

export function getQuestionType(q: QuestionItem): QuestionType {
  return q.questionType || 'single_choice';
}

export function getQuestionTypeLabel(
  type?: QuestionType | null,
  uiLang: UiLanguage = 'id'
): string {
  const isId = uiLang === 'id';
  switch (type) {
    case 'multiple_choice':
      return isId ? 'Pilihan Ganda Kompleks' : 'Multiple Select';
    case 'matching':
      return isId ? 'Menjodohkan' : 'Matching';
    case 'drag_drop':
      return isId ? 'Drag & Drop' : 'Drag & Drop';
    case 'short_answer':
      return isId ? 'Isian Singkat' : 'Short Answer';
    case 'categorical_matrix':
      return isId ? 'Matriks Kategori' : 'Categorical Matrix';
    case 'active_passive_rewrite':
      return isId ? 'Ubah Aktif ↔ Pasif' : 'Active ↔ Passive Rewrite';
    case 'single_choice':
    default:
      return isId ? 'Pilihan Ganda' : 'Multiple Choice';
  }
}

export function isQuestionAnswered(q: QuestionItem): boolean {
  const type = getQuestionType(q);
  switch (type) {
    case 'multiple_choice':
      return Array.isArray(q.userSelectedIndices) && q.userSelectedIndices.length > 0;
    case 'matching':
      return Boolean(q.userMatchingAnswers && Object.keys(q.userMatchingAnswers).length > 0);
    case 'drag_drop':
      return Boolean(q.userDragDropAnswers && Object.keys(q.userDragDropAnswers).length > 0);
    case 'short_answer':
      return typeof q.userShortAnswer === 'string' && q.userShortAnswer.trim().length > 0;
    case 'categorical_matrix':
      return Boolean(q.userMatrixAnswers && Object.keys(q.userMatrixAnswers).length > 0);
    case 'active_passive_rewrite':
      return typeof q.userRewriteAnswer === 'string' && q.userRewriteAnswer.trim().length > 0;
    case 'single_choice':
    default:
      return typeof q.userAnswerIndex === 'number';
  }
}

function normalizeShortText(raw: string, caseSensitive?: boolean): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:!?]+|[.,;:!?]+$/g, '')
    .trim();
  return caseSensitive ? cleaned : cleaned.toLowerCase();
}

function tryParseNumericValue(raw: string): number | null {
  let s = raw.trim().replace(/\s+/g, '');
  if (!s) return null;
  if (/^-?\d+,\d+$/.test(s)) {
    s = s.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, '');
  }
  const fracMatch = s.match(/^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      return num / den;
    }
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  const parsed = Number(s);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeUnitToken(unit: string): string {
  return unit
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/·|\*/g, '.')
    .replace(/−/g, '-');
}

function splitNumericAndUnit(raw: string): { numPart: string; unitPart: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(-?[\d.,/]+)\s*(.*)$/);
  if (!match) return { numPart: trimmed, unitPart: '' };
  return {
    numPart: match[1].trim(),
    unitPart: match[2].trim(),
  };
}

export function checkShortAnswerDetailed(
  userInput: string,
  acceptedAnswers: string[],
  options?: {
    caseSensitive?: boolean;
    numericTolerance?: number;
    numericTolerancePercent?: number;
    unit?: string;
    requireUnit?: boolean;
  }
): { isCorrect: boolean; unitMismatch?: boolean; expectedUnit?: string } {
  const trimmed = userInput.trim();
  if (!trimmed || acceptedAnswers.length === 0) {
    return { isCorrect: false };
  }

  const expectedUnit = options?.unit?.trim() || undefined;
  const { numPart: userNumPart, unitPart: userUnitPart } = splitNumericAndUnit(trimmed);
  const userNum = tryParseNumericValue(userNumPart);

  const stripExpectedUnit = (text: string): string => {
    if (!expectedUnit) return text;
    const escapedUnit = expectedUnit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return text.replace(new RegExp(`\\s*${escapedUnit}$`, 'i'), '').trim();
  };

  const tolAbs = typeof options?.numericTolerance === 'number' ? options.numericTolerance : 1e-4;
  const tolPct =
    typeof options?.numericTolerancePercent === 'number' && options.numericTolerancePercent > 0
      ? options.numericTolerancePercent
      : 0;

  // Check unit mismatch whenever numeric value is entered
  const checkUnitOk = (): { ok: boolean; mismatch: boolean } => {
    if (!expectedUnit) return { ok: true, mismatch: false };
    const normExpected = normalizeUnitToken(expectedUnit);
    const normUser = normalizeUnitToken(userUnitPart);
    if (!normUser) {
      // If unit is strictly required and omitted, mark mismatch
      if (options?.requireUnit) return { ok: false, mismatch: true };
      return { ok: true, mismatch: false };
    }
    // Allow common gram aliases ('g' <-> 'gram')
    const aliasesMatch =
      (normExpected === 'gram' && normUser === 'g') ||
      (normExpected === 'g' && normUser === 'gram');
    if (normUser === normExpected || aliasesMatch) {
      return { ok: true, mismatch: false };
    }
    return { ok: false, mismatch: true };
  };

  for (const acc of acceptedAnswers) {
    const accNorm = normalizeShortText(acc, options?.caseSensitive);
    const userNorm = normalizeShortText(trimmed, options?.caseSensitive);
    const userNoUnitNorm = normalizeShortText(stripExpectedUnit(trimmed), options?.caseSensitive);
    const accNoUnitNorm = normalizeShortText(stripExpectedUnit(acc), options?.caseSensitive);

    if (userNorm === accNorm) {
      return { isCorrect: true };
    }

    if (userNoUnitNorm === accNoUnitNorm && userNum === null) {
      const unitCheck = checkUnitOk();
      if (unitCheck.ok) return { isCorrect: true };
      return { isCorrect: false, unitMismatch: unitCheck.mismatch, expectedUnit };
    }

    const { numPart: accNumPart } = splitNumericAndUnit(stripExpectedUnit(acc));
    const accNum = tryParseNumericValue(accNumPart);
    if (userNum !== null && accNum !== null) {
      const relTol = tolPct > 0 ? Math.abs(accNum) * (tolPct / 100) : Math.abs(accNum) * 1e-6;
      const allowedDiff = Math.max(tolAbs, relTol);
      if (Math.abs(userNum - accNum) <= allowedDiff) {
        const unitCheck = checkUnitOk();
        if (unitCheck.ok) return { isCorrect: true };
        return { isCorrect: false, unitMismatch: unitCheck.mismatch, expectedUnit };
      }
    }
  }

  return { isCorrect: false };
}

export function matchShortAnswer(
  userInput: string,
  acceptedAnswers: string[],
  options?: {
    caseSensitive?: boolean;
    numericTolerance?: number;
    numericTolerancePercent?: number;
    unit?: string;
    requireUnit?: boolean;
  }
): boolean {
  return checkShortAnswerDetailed(userInput, acceptedAnswers, options).isCorrect;
}

export function evaluateQuestionSubmission(
  q: QuestionItem,
  payload: QuestionSubmissionPayload
): {
  isCorrect: boolean;
  unitMismatch?: boolean;
  expectedUnit?: string;
  updatedFields: Partial<QuestionItem>;
} {
  const type = getQuestionType(q);

  switch (type) {
    case 'multiple_choice': {
      const selected = Array.from(new Set(payload.multipleIndices || [])).sort((a, b) => a - b);
      const expected = Array.from(
        new Set(
          Array.isArray(q.correctIndices) && q.correctIndices.length > 0
            ? q.correctIndices
            : [q.correctIndex]
        )
      ).sort((a, b) => a - b);

      const isCorrect =
        selected.length > 0 &&
        selected.length === expected.length &&
        selected.every((v, idx) => v === expected[idx]);

      return {
        isCorrect,
        updatedFields: {
          userSelectedIndices: selected,
          userIsCorrect: isCorrect,
        },
      };
    }

    case 'matching': {
      const pairs = q.matchingPairs || [];
      const ansMap = payload.matchingAnswers || {};
      const isCorrect =
        pairs.length > 0 &&
        pairs.every(
          (p) =>
            normalizeShortText(ansMap[p.id] || '') === normalizeShortText(p.right)
        );
      return {
        isCorrect,
        updatedFields: {
          userMatchingAnswers: { ...ansMap },
          userIsCorrect: isCorrect,
        },
      };
    }

    case 'drag_drop': {
      const slots = q.dragDropConfig?.slots || [];
      const ansMap = payload.dragDropAnswers || {};
      const isCorrect =
        slots.length > 0 &&
        slots.every((s) => (ansMap[s.id] || '') === s.correctTokenId);
      return {
        isCorrect,
        updatedFields: {
          userDragDropAnswers: { ...ansMap },
          userIsCorrect: isCorrect,
        },
      };
    }

    case 'short_answer': {
      const raw = (payload.shortAnswer || '').trim();
      const cfg = q.shortAnswerConfig;
      const accepted = cfg?.acceptedAnswers || [];
      const detailed = checkShortAnswerDetailed(raw, accepted, {
        caseSensitive: cfg?.caseSensitive,
        numericTolerance: cfg?.numericTolerance,
        numericTolerancePercent: cfg?.numericTolerancePercent ?? 1,
        unit: cfg?.unit,
        requireUnit: cfg?.requireUnit,
      });
      return {
        isCorrect: detailed.isCorrect,
        unitMismatch: detailed.unitMismatch,
        expectedUnit: detailed.expectedUnit,
        updatedFields: {
          userShortAnswer: raw,
          userIsCorrect: detailed.isCorrect,
        },
      };
    }

    case 'categorical_matrix': {
      const rows = q.matrixConfig?.rows || [];
      const ansMap = payload.matrixAnswers || {};
      const isCorrect =
        rows.length > 0 &&
        rows.every((r) => typeof ansMap[r.id] === 'number' && ansMap[r.id] === r.correctColumnIndex);
      return {
        isCorrect,
        updatedFields: {
          userMatrixAnswers: { ...ansMap },
          userIsCorrect: isCorrect,
        },
      };
    }

    case 'active_passive_rewrite': {
      const raw = (payload.rewriteAnswer || '').trim();
      const evalRes = q.rewriteConfig
        ? evaluateActivePassiveRewrite(raw, q.rewriteConfig)
        : {
            scorePercent: 0,
            isCorrect: false,
            passedTense: false,
            passedVoiceV3: false,
            passedObjectSubjectSwap: false,
            passedByAgent: false,
            feedback: 'Konfigurasi rewrite tidak ditemukan.',
            gradedBy: 'deterministic' as const,
          };
      return {
        isCorrect: evalRes.isCorrect,
        updatedFields: {
          userRewriteAnswer: raw,
          rewriteEvaluation: evalRes,
          userIsCorrect: evalRes.isCorrect,
        },
      };
    }

    case 'single_choice':
    default: {
      const idx = typeof payload.singleIndex === 'number' ? payload.singleIndex : -1;
      const isCorrect = idx === q.correctIndex;
      return {
        isCorrect,
        updatedFields: {
          userAnswerIndex: idx,
          userIsCorrect: isCorrect,
        },
      };
    }
  }
}

export function isQuestionCorrect(q: QuestionItem): boolean {
  if (!isQuestionAnswered(q)) return false;
  if (typeof q.userIsCorrect === 'boolean') return q.userIsCorrect;

  const payload = toSubmissionPayloadFromQuestion(q);
  if (!payload) return false;
  return evaluateQuestionSubmission(q, payload).isCorrect;
}

export function toSubmissionPayloadFromQuestion(
  q: QuestionItem
): QuestionSubmissionPayload | undefined {
  const type = getQuestionType(q);
  switch (type) {
    case 'multiple_choice':
      return Array.isArray(q.userSelectedIndices) && q.userSelectedIndices.length > 0
        ? { multipleIndices: q.userSelectedIndices }
        : undefined;
    case 'matching':
      return q.userMatchingAnswers && Object.keys(q.userMatchingAnswers).length > 0
        ? { matchingAnswers: q.userMatchingAnswers }
        : undefined;
    case 'drag_drop':
      return q.userDragDropAnswers && Object.keys(q.userDragDropAnswers).length > 0
        ? { dragDropAnswers: q.userDragDropAnswers }
        : undefined;
    case 'short_answer':
      return typeof q.userShortAnswer === 'string' && q.userShortAnswer.trim().length > 0
        ? { shortAnswer: q.userShortAnswer }
        : undefined;
    case 'categorical_matrix':
      return q.userMatrixAnswers && Object.keys(q.userMatrixAnswers).length > 0
        ? { matrixAnswers: q.userMatrixAnswers }
        : undefined;
    case 'active_passive_rewrite':
      return typeof q.userRewriteAnswer === 'string' && q.userRewriteAnswer.trim().length > 0
        ? { rewriteAnswer: q.userRewriteAnswer }
        : undefined;
    case 'single_choice':
    default:
      return typeof q.userAnswerIndex === 'number'
        ? { singleIndex: q.userAnswerIndex }
        : undefined;
  }
}

export function normalizeExamAnswer(
  q: QuestionItem,
  raw: number | QuestionSubmissionPayload | undefined
): QuestionSubmissionPayload | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    return { singleIndex: raw };
  }
  const type = getQuestionType(q);
  if (type === 'single_choice' && typeof raw.singleIndex !== 'number') return undefined;
  return raw;
}

export function isExamAnswerComplete(
  q: QuestionItem,
  raw: number | QuestionSubmissionPayload | undefined
): boolean {
  const payload = normalizeExamAnswer(q, raw);
  if (!payload) return false;
  const type = getQuestionType(q);
  switch (type) {
    case 'multiple_choice': {
      const minNeed = q.expectedSelectCount && q.expectedSelectCount > 0 ? q.expectedSelectCount : 1;
      return Array.isArray(payload.multipleIndices) && payload.multipleIndices.length >= minNeed;
    }
    case 'matching': {
      const pairCount = q.matchingPairs?.length || 0;
      return pairCount > 0 && Object.keys(payload.matchingAnswers || {}).length >= pairCount;
    }
    case 'drag_drop': {
      const slotCount = q.dragDropConfig?.slots?.length || 0;
      return slotCount > 0 && Object.keys(payload.dragDropAnswers || {}).length >= slotCount;
    }
    case 'short_answer':
      return typeof payload.shortAnswer === 'string' && payload.shortAnswer.trim().length > 0;
    case 'categorical_matrix': {
      const rowCount = q.matrixConfig?.rows?.length || 0;
      return rowCount > 0 && Object.keys(payload.matrixAnswers || {}).length >= rowCount;
    }
    case 'active_passive_rewrite':
      return typeof payload.rewriteAnswer === 'string' && payload.rewriteAnswer.trim().length > 0;
    case 'single_choice':
    default:
      return typeof payload.singleIndex === 'number';
  }
}

export function evaluateExamAnswer(
  q: QuestionItem,
  raw: number | QuestionSubmissionPayload | undefined
): boolean {
  const payload = normalizeExamAnswer(q, raw);
  if (!payload) return false;
  return evaluateQuestionSubmission(q, payload).isCorrect;
}

export function formatUserAnswerSummary(
  q: QuestionItem,
  uiLang: UiLanguage,
  overrideRaw?: number | QuestionSubmissionPayload
): string {
  const isId = uiLang === 'id';
  const payload =
    overrideRaw !== undefined
      ? normalizeExamAnswer(q, overrideRaw)
      : toSubmissionPayloadFromQuestion(q);

  if (!payload) return isId ? '(Kosong)' : '(Skipped)';

  const type = getQuestionType(q);
  switch (type) {
    case 'multiple_choice': {
      const idxs = (payload.multipleIndices || []).slice().sort((a, b) => a - b);
      if (idxs.length === 0) return isId ? '(Kosong)' : '(Skipped)';
      return idxs.map((i) => q.options[i] || `#${i + 1}`).join(' | ');
    }
    case 'matching': {
      const pairs = q.matchingPairs || [];
      const ansMap = payload.matchingAnswers || {};
      const parts = pairs.map(
        (p) => `${p.left} -> ${ansMap[p.id] || (isId ? '(Kosong)' : '(Empty)')}`
      );
      return parts.join('; ');
    }
    case 'drag_drop': {
      const slots = q.dragDropConfig?.slots || [];
      const tokenMap = new Map((q.dragDropConfig?.tokens || []).map((t) => [t.id, t.text]));
      const ansMap = payload.dragDropAnswers || {};
      const parts = slots.map((s, idx) => {
        const chosenText = ansMap[s.id] ? tokenMap.get(ansMap[s.id]) : undefined;
        return `[${idx + 1}] ${chosenText || (isId ? '(Kosong)' : '(Empty)')}`;
      });
      return parts.join(' · ');
    }
    case 'short_answer': {
      const val = (payload.shortAnswer || '').trim();
      if (!val) return isId ? '(Kosong)' : '(Skipped)';
      return q.shortAnswerConfig?.unit ? `${val} ${q.shortAnswerConfig.unit}` : val;
    }
    case 'categorical_matrix': {
      const rows = q.matrixConfig?.rows || [];
      const cols = q.matrixConfig?.columns || ['A', 'B'];
      const ansMap = payload.matrixAnswers || {};
      return rows
        .map((r, idx) => {
          const colIdx = ansMap[r.id];
          const colName = typeof colIdx === 'number' ? cols[colIdx] || `#${colIdx + 1}` : isId ? '(Kosong)' : '(Empty)';
          return `${idx + 1}: ${colName}`;
        })
        .join(' · ');
    }
    case 'active_passive_rewrite': {
      const val = (payload.rewriteAnswer || '').trim();
      return val || (isId ? '(Kosong)' : '(Skipped)');
    }
    case 'single_choice':
    default: {
      const idx = payload.singleIndex;
      if (typeof idx !== 'number' || idx < 0) return isId ? '(Kosong)' : '(Skipped)';
      return q.options[idx] || `#${idx + 1}`;
    }
  }
}

export function formatCorrectAnswerSummary(
  q: QuestionItem,
  uiLang: UiLanguage
): string {
  const isId = uiLang === 'id';
  const type = getQuestionType(q);
  switch (type) {
    case 'multiple_choice': {
      const idxs = (
        Array.isArray(q.correctIndices) && q.correctIndices.length > 0
          ? q.correctIndices
          : [q.correctIndex]
      )
        .slice()
        .sort((a, b) => a - b);
      return idxs.map((i) => q.options[i] || `#${i + 1}`).join(' | ');
    }
    case 'matching': {
      return (q.matchingPairs || []).map((p) => `${p.left} -> ${p.right}`).join('; ');
    }
    case 'drag_drop': {
      const slots = q.dragDropConfig?.slots || [];
      const tokenMap = new Map((q.dragDropConfig?.tokens || []).map((t) => [t.id, t.text]));
      return slots
        .map((s, idx) => `[${idx + 1}] ${tokenMap.get(s.correctTokenId) || '-'}`)
        .join(' · ');
    }
    case 'short_answer': {
      const primary = q.shortAnswerConfig?.acceptedAnswers?.[0] || (isId ? '-' : '-');
      return q.shortAnswerConfig?.unit ? `${primary} ${q.shortAnswerConfig.unit}` : primary;
    }
    case 'categorical_matrix': {
      const rows = q.matrixConfig?.rows || [];
      const cols = q.matrixConfig?.columns || ['A', 'B'];
      return rows
        .map((r, idx) => `${idx + 1}: ${cols[r.correctColumnIndex] || '-'}`)
        .join(' · ');
    }
    case 'active_passive_rewrite': {
      return q.rewriteConfig?.expectedAnswer || '-';
    }
    case 'single_choice':
    default:
      return q.options[q.correctIndex] || '-';
  }
}

export function resetQuestionAnswer(q: QuestionItem): QuestionItem {
  return {
    ...q,
    userAnswerIndex: null,
    userSelectedIndices: null,
    userMatchingAnswers: null,
    userDragDropAnswers: null,
    userShortAnswer: null,
    userMatrixAnswers: null,
    userRewriteAnswer: null,
    rewriteEvaluation: null,
    userIsCorrect: null,
    answeredAt: undefined,
    isSkipped: false,
    skippedAt: undefined,
  };
}

export type QuestionNavStatus = 'correct' | 'wrong' | 'skipped' | 'unanswered';

export function isQuestionSkipped(q: QuestionItem): boolean {
  return Boolean(q.isSkipped && !isQuestionAnswered(q));
}

export function getQuestionStatus(q: QuestionItem): QuestionNavStatus {
  if (isQuestionAnswered(q)) {
    return isQuestionCorrect(q) ? 'correct' : 'wrong';
  }
  if (q.isSkipped) {
    return 'skipped';
  }
  return 'unanswered';
}

export function findNextPendingQuestionIndex(
  questions: QuestionItem[],
  currentIndex: number
): number {
  if (questions.length === 0) return -1;
  const n = questions.length;

  // 1. Prefer unanswered, unskipped, unflagged forward from currentIndex
  for (let offset = 1; offset < n; offset++) {
    const idx = (currentIndex + offset) % n;
    const q = questions[idx];
    if (!isQuestionAnswered(q) && !q.isSkipped && !q.userFlag) return idx;
  }

  // 2. Otherwise jump to next skipped (unflagged) question forward
  for (let offset = 1; offset < n; offset++) {
    const idx = (currentIndex + offset) % n;
    const q = questions[idx];
    if (!isQuestionAnswered(q) && q.isSkipped && !q.userFlag) return idx;
  }

  // 3. Fallback to any remaining unanswered (even if flagged) other than current
  for (let offset = 1; offset < n; offset++) {
    const idx = (currentIndex + offset) % n;
    const q = questions[idx];
    if (!isQuestionAnswered(q)) return idx;
  }

  return -1;
}

export function countFlaggedQuestions(questions: QuestionItem[]): number {
  return questions.reduce((acc, q) => acc + (q.userFlag ? 1 : 0), 0);
}

export interface QuizNavStats {
  total: number;
  correct: number;
  wrong: number;
  skipped: number;
  unanswered: number;
  answered: number;
  accuracyPercent: number | null;
}

export function computeQuizNavStats(questions: QuestionItem[]): QuizNavStats {
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  let unanswered = 0;

  for (const q of questions) {
    const st = getQuestionStatus(q);
    if (st === 'correct') correct++;
    else if (st === 'wrong') wrong++;
    else if (st === 'skipped') skipped++;
    else unanswered++;
  }

  const answered = correct + wrong;
  return {
    total: questions.length,
    correct,
    wrong,
    skipped,
    unanswered,
    answered,
    accuracyPercent: answered > 0 ? Math.round((correct / answered) * 100) : null,
  };
}

export type QuizNavBarSlot =
  | {
      kind: 'generated';
      index: number;
      question: QuestionItem;
      status: QuestionNavStatus;
    }
  | {
      kind: 'queued';
      index: number;
      status: 'queued';
    };

export function buildQuizNavBarSlots(
  questions: QuestionItem[],
  totalInBar: number
): {
  slots: QuizNavBarSlot[];
  displayTotal: number;
  queuedCount: number;
} {
  const normalizedTarget = Math.max(0, Math.round(totalInBar || 0));
  const displayTotal = Math.max(questions.length, normalizedTarget);
  const queuedCount = Math.max(0, normalizedTarget - questions.length);
  const slots: QuizNavBarSlot[] = [];

  for (let i = 0; i < displayTotal; i++) {
    const q = questions[i];
    if (q) {
      slots.push({
        kind: 'generated',
        index: i,
        question: q,
        status: getQuestionStatus(q),
      });
    } else {
      slots.push({
        kind: 'queued',
        index: i,
        status: 'queued',
      });
    }
  }

  return { slots, displayTotal, queuedCount };
}

export function shuffleStringArrayDeterministic(items: string[], seedStr: string): string[] {
  const arr = [...items];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  // Ensure at least one item moved if > 1 and all same order
  if (arr.length > 1 && arr.every((val, idx) => val === items[idx])) {
    [arr[0], arr[1]] = [arr[1], arr[0]];
  }
  return arr;
}

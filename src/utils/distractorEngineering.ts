import type {
  DistractorMisconceptionCategory,
  LearningErrorCategory,
  QuestionItem,
  QuestionOptionMetadata,
} from '../types';
import { deterministicHashHex } from './knowledgeArchitecture';

export interface DistractorCategoryMeta {
  id: DistractorMisconceptionCategory;
  labelId: string;
  labelEn: string;
  mappedErrorCategory: LearningErrorCategory;
  tentativeHintId: string;
  tentativeHintEn: string;
}

/**
 * 10 structured distractor misconception categories mapped to P3 LearningErrorCategory.
 * Selecting a distractor ALWAYS yields a tentative hypothesis (`possible`), never a
 * confirmed misconception on a single wrong answer.
 */
export const DISTRACTOR_CATEGORIES: Record<
  DistractorMisconceptionCategory,
  DistractorCategoryMeta
> = {
  conceptual_confusion: {
    id: 'conceptual_confusion',
    labelId: 'Kemungkinan Tertukar Konsep',
    labelEn: 'Possible Conceptual Confusion',
    mappedErrorCategory: 'conceptual_misconception',
    tentativeHintId: 'Opsi ini sering muncul ketika dua konsep yang mirip tertukar.',
    tentativeHintEn: 'This option often reflects confusion between two closely related concepts.',
  },
  reversed_relationship: {
    id: 'reversed_relationship',
    labelId: 'Kemungkinan Hubungan Terbalik',
    labelEn: 'Possible Reversed Relationship',
    mappedErrorCategory: 'conceptual_misconception',
    tentativeHintId: 'Arah sebab-akibat atau relasi antar variabel tampak terbalik.',
    tentativeHintEn: 'The direction of causation or relationship appears reversed.',
  },
  overgeneralization: {
    id: 'overgeneralization',
    labelId: 'Kemungkinan Overgeneralisasi',
    labelEn: 'Possible Overgeneralization',
    mappedErrorCategory: 'conceptual_misconception',
    tentativeHintId: 'Aturan diterapkan melampaui syarat batas atau pengecualiannya.',
    tentativeHintEn: 'A rule appears applied beyond its valid boundary conditions.',
  },
  undergeneralization: {
    id: 'undergeneralization',
    labelId: 'Kemungkinan Undergeneralisasi',
    labelEn: 'Possible Undergeneralization',
    mappedErrorCategory: 'conceptual_misconception',
    tentativeHintId: 'Cakupan konsep tampak dipersempit pada satu kasus khusus saja.',
    tentativeHintEn: 'The concept appears narrowed to a single special case.',
  },
  sign_or_calculation_slip: {
    id: 'sign_or_calculation_slip',
    labelId: 'Kemungkinan Selip Tanda / Hitungan',
    labelEn: 'Possible Sign or Calculation Slip',
    mappedErrorCategory: 'computational_error',
    tentativeHintId: 'Pola opsi mengindikasikan kemungkinan keliru tanda atau aritmetika ringan.',
    tentativeHintEn: 'This option points to a possible sign flip or minor arithmetic slip.',
  },
  formula_misapplication: {
    id: 'formula_misapplication',
    labelId: 'Kemungkinan Salah Pilih Rumus',
    labelEn: 'Possible Formula Misapplication',
    mappedErrorCategory: 'procedural_error',
    tentativeHintId: 'Rumus/aturan yang dipilih mungkin tidak cocok dengan kondisi soal.',
    tentativeHintEn: 'The chosen formula or rule may not match the problem conditions.',
  },
  procedural_step_omission: {
    id: 'procedural_step_omission',
    labelId: 'Kemungkinan Langkah Terlewat',
    labelEn: 'Possible Omitted Procedural Step',
    mappedErrorCategory: 'procedural_error',
    tentativeHintId: 'Opsi ini konsisten dengan melewatkan satu langkah antara dalam prosedur.',
    tentativeHintEn: 'This option is consistent with skipping an intermediate procedural step.',
  },
  unit_or_scale_mismatch: {
    id: 'unit_or_scale_mismatch',
    labelId: 'Kemungkinan Ketidakcocokan Satuan / Skala',
    labelEn: 'Possible Unit or Scale Mismatch',
    mappedErrorCategory: 'computational_error',
    tentativeHintId: 'Periksa kembali konversi satuan, pangkat sepuluh, atau skala nilai.',
    tentativeHintEn: 'Double-check unit conversions, powers of ten, or value scaling.',
  },
  surface_cue_trap: {
    id: 'surface_cue_trap',
    labelId: 'Kemungkinan Terjebak Kata Kunci Permukaan',
    labelEn: 'Possible Surface Cue Trap',
    mappedErrorCategory: 'interpretation_error',
    tentativeHintId: 'Opsi ini tampak cocok secara permukaan tanpa memenuhi syarat inti soal.',
    tentativeHintEn: 'This option matches surface wording without satisfying the core condition.',
  },
  out_of_scope_assumption: {
    id: 'out_of_scope_assumption',
    labelId: 'Kemungkinan Asumsi di Luar Konteks',
    labelEn: 'Possible Out-of-Scope Assumption',
    mappedErrorCategory: 'reasoning_gap',
    tentativeHintId: 'Opsi ini bergantung pada asumsi tambahan yang tidak didukung soal/materi.',
    tentativeHintEn: 'This option relies on an extra assumption unsupported by the prompt/material.',
  },
};

export const ALL_DISTRACTOR_CATEGORIES = Object.keys(
  DISTRACTOR_CATEGORIES
) as DistractorMisconceptionCategory[];

const VALID_DISTRACTOR_CATEGORY_SET = new Set<string>(ALL_DISTRACTOR_CATEGORIES);

export function isValidDistractorCategory(
  value: unknown
): value is DistractorMisconceptionCategory {
  return typeof value === 'string' && VALID_DISTRACTOR_CATEGORY_SET.has(value);
}

/**
 * Generates a deterministic optionId scoped to questionId, option index, and normalized text.
 */
export function makeStableOptionId(questionId: string, index: number, text: string): string {
  const norm = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const hash = deterministicHashHex(`${questionId}::${index}::${norm}`).slice(0, 8);
  return `opt_${questionId}_${index}_${hash}`;
}

function inferCategoryFromLegacyTag(tag: string | undefined): DistractorMisconceptionCategory | undefined {
  if (!tag || !tag.trim()) return undefined;
  const lower = tag.toLowerCase();
  if (/unit|satuan|scale|skala|decimal|desimal|convert/.test(lower)) return 'unit_or_scale_mismatch';
  if (/sign|tanda|arith|hitung|calc/.test(lower)) return 'sign_or_calculation_slip';
  if (/revers|terbalik|invert|opposite|swap/.test(lower)) return 'reversed_relationship';
  if (/overgen|terlalu luas|semua kasus/.test(lower)) return 'overgeneralization';
  if (/undergen|terlalu sempit/.test(lower)) return 'undergeneralization';
  if (/formula|rumus/.test(lower)) return 'formula_misapplication';
  if (/omit|skip|step|langkah|terlewat|forgot|lupa.*step/.test(lower)) return 'procedural_step_omission';
  if (/cue|trap|jebak|negat|surface|baca|read/.test(lower)) return 'surface_cue_trap';
  if (/assum|asumsi|scope|konteks/.test(lower)) return 'out_of_scope_assumption';
  return 'conceptual_confusion';
}

/**
 * Normalizes a QuestionItem's options, answer keys, legacy `optionMisconceptions`,
 * and structured `optionMetadata` into a consistent `QuestionOptionMetadata[]`.
 */
export function extractQuestionOptionMetadata(question: QuestionItem): QuestionOptionMetadata[] {
  const options = Array.isArray(question.options) ? question.options : [];
  const qType = question.questionType || 'single_choice';
  const correctSet = new Set<number>(
    qType === 'multiple_choice' && Array.isArray(question.correctIndices) && question.correctIndices.length > 0
      ? question.correctIndices
      : typeof question.correctIndex === 'number' && question.correctIndex >= 0
      ? [question.correctIndex]
      : []
  );
  const existingByIdx = new Map<number, QuestionOptionMetadata>();
  for (const meta of question.optionMetadata || []) {
    if (meta && typeof meta.index === 'number') {
      existingByIdx.set(meta.index, meta);
    }
  }
  const grounding =
    question.sourceExcerpt ||
    (question.evidenceIds && question.evidenceIds.length > 0
      ? question.evidenceIds.join(', ')
      : question.sourceMaterialId);

  return options.map((text, index) => {
    const existing = existingByIdx.get(index);
    const isCorrect = existing?.isCorrect ?? correctSet.has(index);
    const legacyTag = question.optionMisconceptions?.[index];
    const category =
      existing?.misconceptionCategory && isValidDistractorCategory(existing.misconceptionCategory)
        ? existing.misconceptionCategory
        : !isCorrect
        ? inferCategoryFromLegacyTag(legacyTag)
        : undefined;
    const hypothesis =
      existing?.misconceptionHypothesis?.trim() ||
      (!isCorrect && legacyTag ? legacyTag.trim() : undefined);

    return {
      optionId: existing?.optionId || makeStableOptionId(question.id, index, text),
      index,
      text,
      isCorrect,
      misconceptionHypothesis: hypothesis,
      misconceptionCategory: category,
      relatedConceptIds:
        existing?.relatedConceptIds && existing.relatedConceptIds.length > 0
          ? existing.relatedConceptIds
          : question.targetConceptIds,
      rationale:
        existing?.rationale ||
        (isCorrect ? question.explanationBullets?.[0] : undefined),
      whyIncorrect:
        existing?.whyIncorrect ||
        (!isCorrect && hypothesis
          ? `Kemungkinan pola keliru: ${hypothesis}`
          : undefined),
      sourceGrounding: existing?.sourceGrounding || grounding,
      difficultyHint: existing?.difficultyHint,
    };
  });
}

export interface DistractorSelectionInterpretation {
  optionId: string;
  selectedIndex: number;
  isCorrect: boolean;
  status: 'possible';
  hypothesis?: string;
  category?: DistractorMisconceptionCategory;
  mappedErrorCategory?: LearningErrorCategory;
  tentativeLabelId: string;
  tentativeLabelEn: string;
  tentativeHintId?: string;
  tentativeHintEn?: string;
}

/**
 * Produces a cautious, tentative interpretation of a single selected option.
 * Never asserts a confirmed misconception from a single selection.
 */
export function interpretDistractorSelection(
  question: QuestionItem,
  selectedIndex: number
): DistractorSelectionInterpretation | null {
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0) return null;
  const metaList = extractQuestionOptionMetadata(question);
  const chosen = metaList[selectedIndex];
  if (!chosen) return null;

  if (chosen.isCorrect) {
    return {
      optionId: chosen.optionId,
      selectedIndex,
      isCorrect: true,
      status: 'possible',
      tentativeLabelId: 'Jawaban Sesuai Kunci',
      tentativeLabelEn: 'Matches Answer Key',
    };
  }

  const catMeta = chosen.misconceptionCategory
    ? DISTRACTOR_CATEGORIES[chosen.misconceptionCategory]
    : undefined;

  return {
    optionId: chosen.optionId,
    selectedIndex,
    isCorrect: false,
    status: 'possible',
    hypothesis: chosen.misconceptionHypothesis,
    category: chosen.misconceptionCategory,
    mappedErrorCategory: catMeta?.mappedErrorCategory,
    tentativeLabelId: catMeta?.labelId || 'Kemungkinan Kekeliruan (Belum Terkonfirmasi)',
    tentativeLabelEn: catMeta?.labelEn || 'Possible Error (Unconfirmed)',
    tentativeHintId: chosen.whyIncorrect || catMeta?.tentativeHintId,
    tentativeHintEn: chosen.whyIncorrect || catMeta?.tentativeHintEn,
  };
}

export type DistractorValidationCode =
  | 'MISSING_ANSWER_KEY'
  | 'INVALID_CORRECT_COUNT'
  | 'DUPLICATE_OPTION'
  | 'NEAR_DUPLICATE_OPTION'
  | 'EMPTY_OR_AMBIGUOUS_OPTION'
  | 'IMPLAUSIBLE_OR_TRIVIAL_DISTRACTOR'
  | 'LENGTH_OUTLIER_OPTION'
  | 'INVALID_MISCONCEPTION_MAPPING'
  | 'MISSING_CONCEPT_LINK'
  | 'INVALID_CONCEPT_LINK'
  | 'MISSING_SOURCE_GROUNDING'
  | 'INVALID_EVIDENCE_LINK'
  | 'ANSWER_LEAKAGE';

export interface DistractorValidationIssue {
  code: DistractorValidationCode;
  severity: 'error' | 'warning';
  message: string;
  optionIndex?: number;
}

export interface ValidateQuestionOptions {
  validConceptIds?: Set<string>;
  validEvidenceIds?: Set<string>;
  requireGrounding?: boolean;
  requireConceptLink?: boolean;
}

export interface QuestionDistractorValidationResult {
  valid: boolean;
  score: number; // 0..100 transparent heuristic quality score
  errors: DistractorValidationIssue[];
  warnings: DistractorValidationIssue[];
}

function normalizeForCompare(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.,+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const tokA = new Set(a.split(' ').filter((t) => t.length >= 2));
  const tokB = new Set(b.split(' ').filter((t) => t.length >= 2));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let inter = 0;
  for (const t of tokA) if (tokB.has(t)) inter += 1;
  const union = tokA.size + tokB.size - inter;
  return union === 0 ? 0 : inter / union;
}

const TRIVIAL_DISTRACTOR_RE =
  /^(semua jawaban benar|semua benar|tidak ada yang benar|bukan salah satu|none of the above|all of the above|asdf+|qwerty|test|todo|tbd|placeholder|opsi \d+|option \d+|\?+|-+|\.+|xxx+)$/i;

const LEAKAGE_MARKER_RE =
  /(\(\s*(benar|correct|kunci|jawaban)\s*\)|\[\s*(benar|correct|key)\s*\]|\bjawaban\s*:\s*[a-e0-9]|\bcorrect\s+answer\s*:)/i;

/**
 * Validates a QuestionItem and its distractors against 8 quality criteria:
 * 1. Presence of answer key
 * 2. Exact correct-answer count for question type
 * 3. Duplicate / near-duplicate distractors
 * 4. Implausible / trivial / empty / ambiguous distractors
 * 5. Valid misconception mapping metadata
 * 6. Valid Knowledge Graph concept link
 * 7. Source grounding presence & consistency
 * 8. Answer leakage before answering
 */
export function validateQuestionAndDistractors(
  question: QuestionItem,
  options: ValidateQuestionOptions = {}
): QuestionDistractorValidationResult {
  const errors: DistractorValidationIssue[] = [];
  const warnings: DistractorValidationIssue[] = [];

  const qType = question.questionType || 'single_choice';
  const rawOptions = Array.isArray(question.options) ? question.options : [];
  const isChoiceBased = qType === 'single_choice' || qType === 'multiple_choice';

  if (isChoiceBased) {
    if (rawOptions.length < 2) {
      errors.push({
        code: 'MISSING_ANSWER_KEY',
        severity: 'error',
        message: 'Choice-based question must have at least 2 options.',
      });
    }

    // 1 & 2. Answer key presence & exact correct count
    const metaList = Array.isArray(question.optionMetadata) ? question.optionMetadata : [];
    const metaCorrectIndices = metaList.filter((m) => m.isCorrect).map((m) => m.index);

    if (qType === 'single_choice') {
      const hasValidIdx =
        Number.isInteger(question.correctIndex) &&
        question.correctIndex >= 0 &&
        question.correctIndex < rawOptions.length;
      if (!hasValidIdx) {
        errors.push({
          code: 'MISSING_ANSWER_KEY',
          severity: 'error',
          message: `Single-choice question is missing a valid correctIndex (got ${String(question.correctIndex)}).`,
        });
      }
      if (metaCorrectIndices.length > 1) {
        errors.push({
          code: 'INVALID_CORRECT_COUNT',
          severity: 'error',
          message: `Single-choice question marks ${metaCorrectIndices.length} options as correct; expected exactly 1.`,
        });
      } else if (
        hasValidIdx &&
        metaCorrectIndices.length === 1 &&
        metaCorrectIndices[0] !== question.correctIndex
      ) {
        errors.push({
          code: 'INVALID_CORRECT_COUNT',
          severity: 'error',
          message: `optionMetadata correct index (${metaCorrectIndices[0]}) disagrees with correctIndex (${question.correctIndex}).`,
        });
      }
      if (Array.isArray(question.correctIndices) && question.correctIndices.length > 1) {
        errors.push({
          code: 'INVALID_CORRECT_COUNT',
          severity: 'error',
          message: `Single-choice question supplies multiple correctIndices (${question.correctIndices.length}).`,
        });
      }
    } else if (qType === 'multiple_choice') {
      const expected = Array.from(
        new Set(
          (Array.isArray(question.correctIndices) ? question.correctIndices : []).filter(
            (i) => Number.isInteger(i) && i >= 0 && i < rawOptions.length
          )
        )
      );
      if (expected.length === 0) {
        errors.push({
          code: 'MISSING_ANSWER_KEY',
          severity: 'error',
          message: 'Multiple-choice question has no valid correctIndices.',
        });
      }
      if (
        typeof question.expectedSelectCount === 'number' &&
        question.expectedSelectCount !== expected.length
      ) {
        errors.push({
          code: 'INVALID_CORRECT_COUNT',
          severity: 'error',
          message: `expectedSelectCount (${question.expectedSelectCount}) does not match correctIndices length (${expected.length}).`,
        });
      }
    }

    // 3 & 4. Duplicate, near-duplicate, empty, trivial, implausible
    const normalized = rawOptions.map(normalizeForCompare);
    const seenNorm = new Map<string, number>();
    const lengths: number[] = [];

    for (let i = 0; i < rawOptions.length; i += 1) {
      const raw = String(rawOptions[i] ?? '').trim();
      const norm = normalized[i];
      if (!raw || norm.length === 0) {
        errors.push({
          code: 'EMPTY_OR_AMBIGUOUS_OPTION',
          severity: 'error',
          message: `Option at index ${i} is empty or whitespace-only.`,
          optionIndex: i,
        });
        continue;
      }
      lengths.push(raw.length);

      if (TRIVIAL_DISTRACTOR_RE.test(raw)) {
        const isCorrect =
          qType === 'multiple_choice'
            ? (question.correctIndices || []).includes(i)
            : i === question.correctIndex;
        if (!isCorrect) {
          errors.push({
            code: 'IMPLAUSIBLE_OR_TRIVIAL_DISTRACTOR',
            severity: 'error',
            message: `Option ${i} ("${raw}") is a trivial or placeholder distractor.`,
            optionIndex: i,
          });
        } else {
          warnings.push({
            code: 'IMPLAUSIBLE_OR_TRIVIAL_DISTRACTOR',
            severity: 'warning',
            message: `Option ${i} ("${raw}") uses generic "all/none of the above" phrasing.`,
            optionIndex: i,
          });
        }
      }

      if (seenNorm.has(norm)) {
        errors.push({
          code: 'DUPLICATE_OPTION',
          severity: 'error',
          message: `Option ${i} duplicates option ${seenNorm.get(norm)}.`,
          optionIndex: i,
        });
      } else {
        seenNorm.set(norm, i);
      }

      // Near-duplicate check for multi-word options
      if (norm.split(' ').length >= 4) {
        for (let j = 0; j < i; j += 1) {
          if (normalized[j] && normalized[j] !== norm) {
            const sim = tokenJaccard(normalized[j], norm);
            if (sim >= 0.88) {
              warnings.push({
                code: 'NEAR_DUPLICATE_OPTION',
                severity: 'warning',
                message: `Option ${i} is very similar to option ${j} (overlap ${Math.round(sim * 100)}%).`,
                optionIndex: i,
              });
              break;
            }
          }
        }
      }
    }

    // Length outlier check (only meaningful when options are prose, >= 4 options)
    if (lengths.length >= 3) {
      const sorted = [...lengths].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      if (median >= 8) {
        for (let i = 0; i < rawOptions.length; i += 1) {
          const len = String(rawOptions[i] ?? '').trim().length;
          if (len > median * 3.5 && len - median >= 45) {
            warnings.push({
              code: 'LENGTH_OUTLIER_OPTION',
              severity: 'warning',
              message: `Option ${i} is unusually long (${len} chars vs median ${median}), which may cue the answer.`,
              optionIndex: i,
            });
          }
        }
      }
    }

    // 8. Answer leakage check
    if (LEAKAGE_MARKER_RE.test(question.question || '')) {
      errors.push({
        code: 'ANSWER_LEAKAGE',
        severity: 'error',
        message: 'Question prompt contains an explicit answer leakage marker.',
      });
    }
    for (let i = 0; i < rawOptions.length; i += 1) {
      const raw = String(rawOptions[i] ?? '');
      if (LEAKAGE_MARKER_RE.test(raw)) {
        errors.push({
          code: 'ANSWER_LEAKAGE',
          severity: 'error',
          message: `Option ${i} leaks the answer via an explicit marker ("${raw.slice(0, 60)}").`,
          optionIndex: i,
        });
      }
    }
    const correctText =
      qType === 'single_choice' && rawOptions[question.correctIndex]
        ? normalizeForCompare(rawOptions[question.correctIndex])
        : '';
    if (
      correctText.length >= 24 &&
      normalizeForCompare(question.question || '').includes(correctText)
    ) {
      warnings.push({
        code: 'ANSWER_LEAKAGE',
        severity: 'warning',
        message: 'Question prompt contains the full normalized text of the correct option verbatim.',
      });
    }
  } else if (qType === 'short_answer') {
    const accepted = question.shortAnswerConfig?.acceptedAnswers || [];
    if (accepted.filter((a) => String(a || '').trim().length > 0).length === 0) {
      errors.push({
        code: 'MISSING_ANSWER_KEY',
        severity: 'error',
        message: 'Short-answer question has no acceptedAnswers.',
      });
    }
  }

  // 5. Misconception mapping validity
  for (const meta of question.optionMetadata || []) {
    if (meta.misconceptionCategory !== undefined && !isValidDistractorCategory(meta.misconceptionCategory)) {
      errors.push({
        code: 'INVALID_MISCONCEPTION_MAPPING',
        severity: 'error',
        message: `Option ${meta.index} has unrecognized misconceptionCategory "${String(meta.misconceptionCategory)}".`,
        optionIndex: meta.index,
      });
    }
    if (meta.isCorrect && meta.misconceptionHypothesis?.trim()) {
      errors.push({
        code: 'INVALID_MISCONCEPTION_MAPPING',
        severity: 'error',
        message: `Correct option ${meta.index} must not carry a misconceptionHypothesis.`,
        optionIndex: meta.index,
      });
    }
    if (!meta.isCorrect && meta.misconceptionCategory && !meta.misconceptionHypothesis?.trim() && !meta.whyIncorrect?.trim()) {
      warnings.push({
        code: 'INVALID_MISCONCEPTION_MAPPING',
        severity: 'warning',
        message: `Distractor ${meta.index} declares category "${meta.misconceptionCategory}" without a hypothesis or whyIncorrect explanation.`,
        optionIndex: meta.index,
      });
    }
  }
  if (question.optionMisconceptions) {
    for (const [idxStr, tag] of Object.entries(question.optionMisconceptions)) {
      const idx = Number(idxStr);
      if (!Number.isInteger(idx) || idx < 0 || (isChoiceBased && idx >= rawOptions.length)) {
        errors.push({
          code: 'INVALID_MISCONCEPTION_MAPPING',
          severity: 'error',
          message: `optionMisconceptions key "${idxStr}" does not refer to a valid option index.`,
        });
      } else if (typeof tag !== 'string' || !tag.trim()) {
        errors.push({
          code: 'INVALID_MISCONCEPTION_MAPPING',
          severity: 'error',
          message: `optionMisconceptions at index ${idx} is empty.`,
          optionIndex: idx,
        });
      }
    }
  }

  // 6. KG concept link validity
  const conceptIds = (question.targetConceptIds || []).filter(Boolean);
  if (conceptIds.length === 0) {
    const issue: DistractorValidationIssue = {
      code: 'MISSING_CONCEPT_LINK',
      severity: options.requireConceptLink ? 'error' : 'warning',
      message: 'Question has no targetConceptIds linking it to the Knowledge Graph.',
    };
    (issue.severity === 'error' ? errors : warnings).push(issue);
  } else if (options.validConceptIds && options.validConceptIds.size > 0) {
    for (const cid of conceptIds) {
      if (!options.validConceptIds.has(cid)) {
        errors.push({
          code: 'INVALID_CONCEPT_LINK',
          severity: 'error',
          message: `targetConceptId "${cid}" does not exist in the Knowledge Graph.`,
        });
      }
    }
  }

  // 7. Source grounding consistency
  const hasGrounding = Boolean(
    question.sourceMaterialId ||
      (question.sourceMaterialIds && question.sourceMaterialIds.length > 0) ||
      question.sourceExcerpt?.trim() ||
      (question.evidenceIds && question.evidenceIds.length > 0)
  );
  if (!hasGrounding) {
    const issue: DistractorValidationIssue = {
      code: 'MISSING_SOURCE_GROUNDING',
      severity: options.requireGrounding ? 'error' : 'warning',
      message: 'Question has no source grounding reference (materialId, excerpt, or evidenceIds).',
    };
    (issue.severity === 'error' ? errors : warnings).push(issue);
  } else if (options.validEvidenceIds && options.validEvidenceIds.size > 0) {
    for (const eid of question.evidenceIds || []) {
      if (!options.validEvidenceIds.has(eid)) {
        warnings.push({
          code: 'INVALID_EVIDENCE_LINK',
          severity: 'warning',
          message: `evidenceId "${eid}" is not present in the Knowledge Graph evidence registry.`,
        });
      }
    }
  }

  const penalty = errors.length * 22 + warnings.length * 6;
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    valid: errors.length === 0,
    score,
    errors,
    warnings,
  };
}

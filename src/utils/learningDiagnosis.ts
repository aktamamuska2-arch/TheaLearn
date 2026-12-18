import type {
  ConceptMasteryAnalytics,
  DiagnosisHistorySummary,
  DiagnosisObservedEvidence,
  DiagnosisStatus,
  FeynmanSession,
  KnowledgeGraphData,
  LearningDiagnosisRecord,
  LearningErrorCategory,
  LearningEvidenceEvent,
  QuestionItem,
} from '../types';
import { isLearningDependencyEdge } from './knowledgeArchitecture';
import { isEvaluatedPerformanceEvent } from './learningEvidence';
import { interpretDistractorSelection } from './distractorEngineering';

export interface ErrorCategoryMeta {
  id: LearningErrorCategory;
  labelId: string;
  labelEn: string;
  descriptionId: string;
  descriptionEn: string;
}

export const ERROR_TAXONOMY_REGISTRY: Record<LearningErrorCategory, ErrorCategoryMeta> = {
  prerequisite_gap: {
    id: 'prerequisite_gap',
    labelId: 'Celah Prasyarat',
    labelEn: 'Prerequisite Gap',
    descriptionId: 'Kesulitan berakar pada konsep dasar yang menjadi prasyarat materi ini.',
    descriptionEn: 'Difficulty traces back to a foundational prerequisite concept.',
  },
  conceptual_misconception: {
    id: 'conceptual_misconception',
    labelId: 'Miskonsepsi Konseptual',
    labelEn: 'Conceptual Misconception',
    descriptionId: 'Model mental atau definisi inti tertukar atau keliru secara konsisten.',
    descriptionEn: 'Core mental model or definition is systematically confused or inaccurate.',
  },
  procedural_error: {
    id: 'procedural_error',
    labelId: 'Kesalahan Prosedural',
    labelEn: 'Procedural Error',
    descriptionId: 'Urutan langkah atau pemilihan aturan penyelesaian belum tepat.',
    descriptionEn: 'Step sequence or rule selection during execution is incorrect.',
  },
  computational_error: {
    id: 'computational_error',
    labelId: 'Kesalahan Perhitungan',
    labelEn: 'Computational Error',
    descriptionId: 'Kesalahan aritmetika, tanda aljabar, atau konversi satuan meski arah langkah benar.',
    descriptionEn: 'Arithmetic, sign, or unit-conversion slip despite sound approach.',
  },
  interpretation_error: {
    id: 'interpretation_error',
    labelId: 'Salah Tafsir Soal',
    labelEn: 'Interpretation Error',
    descriptionId: 'Salah membaca syarat, konteks, kata kunci negasi, atau bacaan/grafik.',
    descriptionEn: 'Misread constraint, context, negation cue, passage, or graph.',
  },
  recall_failure: {
    id: 'recall_failure',
    labelId: 'Gagal Mengingat',
    labelEn: 'Recall Failure',
    descriptionId: 'Fakta, rumus, atau kosakata belum berhasil dipanggil kembali dari memori.',
    descriptionEn: 'Fact, formula, or term could not be retrieved from memory.',
  },
  reasoning_gap: {
    id: 'reasoning_gap',
    labelId: 'Celah Penalaran',
    labelEn: 'Reasoning Gap',
    descriptionId: 'Lompatan logika atau kesulitan menghubungkan bukti menuju kesimpulan.',
    descriptionEn: 'Logic leap or gap connecting premises/evidence to the conclusion.',
  },
  uncertain_cause: {
    id: 'uncertain_cause',
    labelId: 'Penyebab Belum Pasti',
    labelEn: 'Uncertain Cause',
    descriptionId: 'Sinyal yang tersedia belum cukup untuk menentukan penyebab kesalahan secara yakin.',
    descriptionEn: 'Available signals are not yet sufficient to pinpoint the root cause.',
  },
};

export const ALL_ERROR_CATEGORIES = Object.keys(
  ERROR_TAXONOMY_REGISTRY
) as LearningErrorCategory[];

const VALID_CATEGORY_SET = new Set<string>(ALL_ERROR_CATEGORIES);

export function isValidErrorCategory(value: unknown): value is LearningErrorCategory {
  return typeof value === 'string' && VALID_CATEGORY_SET.has(value);
}

export function getEffectiveDiagnosisCategory(
  record: LearningDiagnosisRecord
): LearningErrorCategory {
  return record.userOverride?.category ?? record.primaryCategory;
}

export interface DiagnoseLearningDifficultyInput {
  question?: QuestionItem;
  conceptIds?: string[];
  userAnswerSummary?: string;
  expectedAnswerSummary?: string;
  selectedOptionIndex?: number;
  workingSteps?: string[];
  misconceptionTags?: string[];
  priorDiagnoses?: LearningDiagnosisRecord[];
  priorEvidence?: LearningEvidenceEvent[];
  knowledgeGraph?: KnowledgeGraphData | null;
  masteryRecords?: Record<string, ConceptMasteryAnalytics>;
  feynmanSessions?: FeynmanSession[];
  recordedAt?: number;
}

let diagCounter = 0;

function extractDirectPrerequisiteIds(
  kg: KnowledgeGraphData | null | undefined,
  conceptIds: string[]
): string[] {
  if (!kg) return [];
  const targetSet = new Set(conceptIds);
  const prereqs = new Set<string>();
  for (const edge of kg.edges) {
    if (!isLearningDependencyEdge(edge)) continue;
    if (edge.relationType === 'PREREQUISITE_OF' && targetSet.has(edge.to)) {
      prereqs.add(edge.from);
    } else if (
      (edge.relationType === 'DEPENDS_ON' || edge.relationType === 'DERIVED_FROM') &&
      targetSet.has(edge.from)
    ) {
      prereqs.add(edge.to);
    }
  }
  return Array.from(prereqs);
}

function classifyMisconceptionTag(tag: string): LearningErrorCategory | null {
  const lower = tag.toLowerCase();
  if (/sign|tanda|arith|hitung|unit|satuan|stoich.*ratio|round|decimal/.test(lower)) {
    return 'computational_error';
  }
  if (/step|order|urutan|procedure|prosedur|tense|rewrite|aux|syntax|rule/.test(lower)) {
    return 'procedural_error';
  }
  if (/read|baca|negat|trap|cue|context|infer|tafsir|interpret/.test(lower)) {
    return 'interpretation_error';
  }
  if (/recall|hafal|vocab|formula|rumus|symbol|memory/.test(lower)) {
    return 'recall_failure';
  }
  if (/prereq|prasyarat|basic|dasar|foundation/.test(lower)) {
    return 'prerequisite_gap';
  }
  if (/reason|logic|logika|leap|proof|bukti|conclu/.test(lower)) {
    return 'reasoning_gap';
  }
  if (lower.trim().length > 0) {
    return 'conceptual_misconception';
  }
  return null;
}

function looksLikeNumericNearMiss(user?: string, expected?: string): boolean {
  if (!user || !expected) return false;
  const numRe = /-?\d+(?:[.,]\d+)?/g;
  const uMatches = user.match(numRe);
  const eMatches = expected.match(numRe);
  if (!uMatches || !eMatches || uMatches.length !== 1 || eMatches.length !== 1) return false;
  const uVal = Number(uMatches[0].replace(',', '.'));
  const eVal = Number(eMatches[0].replace(',', '.'));
  if (!Number.isFinite(uVal) || !Number.isFinite(eVal) || uVal === eVal) return false;
  // Sign flip (e.g. -5 vs 5) or factor-of-10 slip
  if (Math.abs(uVal + eVal) < 1e-6) return true;
  if (eVal !== 0 && (Math.abs(uVal / eVal - 10) < 0.01 || Math.abs(eVal / uVal - 10) < 0.01)) {
    return true;
  }
  return false;
}

/**
 * Pure deterministic learning diagnosis engine.
 * - Uses ONLY supplied observed signals (never fabricates evidence).
 * - Explicitly reports `missingSignals`.
 * - Hard guardrail: a single wrong answer without working steps, prior repeated errors,
 *   or supporting diagnostic evidence is NEVER labeled `CONFIRMED` misconception.
 * - Never mutates mastery scores or StudySet state.
 */
export function diagnoseLearningDifficulty(
  input: DiagnoseLearningDifficultyInput
): LearningDiagnosisRecord {
  const nowMs = input.recordedAt ?? Date.now();
  diagCounter = (diagCounter + 1) % 100000;

  const conceptIds = Array.from(
    new Set(
      [
        ...(input.conceptIds || []),
        ...(input.question?.targetConceptIds || []),
      ].filter(Boolean)
    )
  );
  const workingSteps = (input.workingSteps || []).map((s) => s.trim()).filter(Boolean);

  const distractorInterp =
    input.question && typeof input.selectedOptionIndex === 'number'
      ? interpretDistractorSelection(input.question, input.selectedOptionIndex)
      : null;

  const optionTag =
    typeof input.selectedOptionIndex === 'number' && input.question?.optionMisconceptions
      ? input.question.optionMisconceptions[input.selectedOptionIndex]
      : undefined;
  const misconceptionTags = Array.from(
    new Set(
      [
        ...(input.misconceptionTags || []),
        ...(optionTag ? [optionTag] : []),
        ...(distractorInterp && !distractorInterp.isCorrect && distractorInterp.hypothesis
          ? [distractorInterp.hypothesis]
          : []),
      ].filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    )
  );

  // Strict evidence guard: ignore telemetry, self_report, legacy_unverified, and unevaluated events
  const priorEvidence = (input.priorEvidence || []).filter((ev) =>
    isEvaluatedPerformanceEvent(ev)
  );
  const priorWrongForConcept = priorEvidence.filter(
    (ev) =>
      ev.isCorrect === false &&
      conceptIds.some((cid) => ev.conceptIds.includes(cid))
  );
  const priorWrongForQuestion = input.question
    ? priorEvidence.filter(
        (ev) => ev.isCorrect === false && ev.questionId === input.question!.id
      )
    : [];
  const priorDiagnoses = (input.priorDiagnoses || []).filter((d) =>
    conceptIds.some((cid) => d.conceptIds.includes(cid))
  );

  // Prerequisite weakness check (strictly learning_dependency edges)
  const prereqIds = extractDirectPrerequisiteIds(input.knowledgeGraph, conceptIds);
  const weakPrerequisiteIds: string[] = [];
  for (const pid of prereqIds) {
    const m = input.masteryRecords?.[pid];
    if (m && m.estimatedMastery !== null && m.estimatedMastery < 60 && m.evidenceCount >= 1) {
      weakPrerequisiteIds.push(pid);
      continue;
    }
    const kgNode = input.knowledgeGraph?.nodes.find((n) => n.id === pid);
    if (typeof kgNode?.masteryScore === 'number' && kgNode.masteryScore < 55) {
      const prereqWrong = priorEvidence.some(
        (ev) => ev.isCorrect === false && ev.conceptIds.includes(pid)
      );
      if (prereqWrong) weakPrerequisiteIds.push(pid);
    }
  }

  // Feynman issues linked to target concepts
  const feynmanIssues: string[] = [];
  let feynmanLogicLeap = false;
  let feynmanMemorized = false;
  let feynmanDepth = false;
  for (const session of input.feynmanSessions || []) {
    if (!session.latestEvaluation) continue;
    const matchesConcept =
      (session.conceptIds || []).some((cid) => conceptIds.includes(cid)) ||
      conceptIds.length === 0;
    if (!matchesConcept) continue;
    feynmanIssues.push(...(session.latestEvaluation.detectedIssues || []));
    if (session.latestEvaluation.statusLabel === 'logic_leap') feynmanLogicLeap = true;
    if (session.latestEvaluation.statusLabel === 'memorized_only') feynmanMemorized = true;
    if (
      session.latestEvaluation.statusLabel === 'needs_depth' ||
      session.latestEvaluation.statusLabel === 'analogy_flaw'
    ) {
      feynmanDepth = true;
    }
  }

  const missingSignals: string[] = [];
  if (conceptIds.length === 0) missingSignals.push('Tidak ada pemetaan konsep kanonis pada soal.');
  if (workingSteps.length === 0) missingSignals.push('Langkah kerja atau penalaran pengguna tidak tersedia.');
  if (!input.userAnswerSummary) missingSignals.push('Ringkasan jawaban pengguna tidak tersedia.');
  if (priorWrongForConcept.length === 0 && priorDiagnoses.length === 0) {
    missingSignals.push('Belum ada riwayat kesalahan sebelumnya pada konsep ini.');
  }
  if (!input.knowledgeGraph) missingSignals.push('Knowledge Graph tidak tersedia untuk memeriksa prasyarat.');
  if (feynmanIssues.length === 0) missingSignals.push('Belum ada evaluasi penjelasan ulang (Feynman).');

  // Score candidate categories purely from real observed signals
  const scores: Record<LearningErrorCategory, number> = {
    prerequisite_gap: 0,
    conceptual_misconception: 0,
    procedural_error: 0,
    computational_error: 0,
    interpretation_error: 0,
    recall_failure: 0,
    reasoning_gap: 0,
    uncertain_cause: 0.1,
  };
  const rationaleParts: string[] = [];

  if (weakPrerequisiteIds.length > 0) {
    scores.prerequisite_gap += 0.55 + Math.min(0.25, weakPrerequisiteIds.length * 0.1);
    rationaleParts.push(
      `Terdeteksi ${weakPrerequisiteIds.length} konsep prasyarat dengan performa lemah.`
    );
  }

  for (const tag of misconceptionTags) {
    const mapped = classifyMisconceptionTag(tag);
    if (mapped) {
      scores[mapped] += 0.36;
      rationaleParts.push(`Tag distraktor/miskonsepsi "${tag}" mengarah pada ${ERROR_TAXONOMY_REGISTRY[mapped].labelId}.`);
    }
  }

  if (looksLikeNumericNearMiss(input.userAnswerSummary, input.expectedAnswerSummary)) {
    scores.computational_error += 0.35;
    rationaleParts.push('Jawaban menunjukkan pola selisih tanda atau faktor 10 dari nilai yang diharapkan.');
  }

  if (workingSteps.length > 0) {
    const joinedSteps = workingSteps.join(' ').toLowerCase();
    if (/lupa|tidak ingat|forgot/.test(joinedSteps)) {
      scores.recall_failure += 0.35;
    }
    if (/\+|\-|\*|\/|=|\d/.test(joinedSteps) && input.question?.solutionSteps?.length) {
      scores.procedural_error += scores.computational_error > 0 ? 0.14 : 0.28;
      rationaleParts.push('Langkah kerja pengguna tersedia untuk dibandingkan dengan prosedur penyelesaian.');
    } else {
      scores.reasoning_gap += 0.24;
    }
  }

  if (input.question?.isTrapQuestion || input.question?.readingPassage) {
    scores.interpretation_error += 0.18;
    if (input.question.readingPassage) {
      rationaleParts.push('Soal berbasis bacaan/konteks; salah tafsir mungkin berperan.');
    }
  }

  if (
    input.question?.questionType === 'short_answer' ||
    (input.question && input.question.difficultyLikert <= 2 && !input.question.solutionSteps?.length)
  ) {
    scores.recall_failure += 0.12;
  }

  if (feynmanLogicLeap) {
    scores.reasoning_gap += 0.35;
    rationaleParts.push('Evaluasi Feynman sebelumnya mencatat lompatan logika.');
  }
  if (feynmanMemorized) {
    scores.conceptual_misconception += 0.32;
    rationaleParts.push('Evaluasi Feynman sebelumnya mencatat kecenderungan hafalan tanpa pemahaman mendalam.');
  }
  if (feynmanDepth) {
    scores.conceptual_misconception += 0.28;
    rationaleParts.push('Evaluasi Feynman sebelumnya menunjukkan celah kedalaman konsep atau analogi.');
  }

  // Repeat-error reinforcement from prior diagnoses (consistency across attempts)
  const priorCategoryCount = new Map<LearningErrorCategory, number>();
  for (const pd of priorDiagnoses) {
    const eff = getEffectiveDiagnosisCategory(pd);
    priorCategoryCount.set(eff, (priorCategoryCount.get(eff) || 0) + 1);
  }
  for (const [cat, count] of priorCategoryCount.entries()) {
    if (cat !== 'uncertain_cause') {
      scores[cat] += Math.min(0.3, count * 0.15);
    }
  }
  if (priorWrongForConcept.length >= 2) {
    rationaleParts.push(
      `Terdapat ${priorWrongForConcept.length} kesalahan terdahulu pada konsep yang sama.`
    );
  }

  // Rank non-uncertain categories
  const ranked = ALL_ERROR_CATEGORIES.filter((c) => c !== 'uncertain_cause')
    .map((cat) => ({ cat, score: scores[cat] }))
    .sort((a, b) => b.score - a.score);

  const top = ranked[0];
  const second = ranked[1];
  const isAmbiguousTie = top.score > 0 && second.score > 0 && top.score - second.score < 0.08;

  const hasCorroboratingEvidence =
    workingSteps.length > 0 ||
    priorWrongForConcept.length >= 1 ||
    priorDiagnoses.length >= 1 ||
    weakPrerequisiteIds.length > 0 ||
    feynmanIssues.length > 0;

  let primaryCategory: LearningErrorCategory;
  let secondaryCategories: LearningErrorCategory[] = [];
  let status: DiagnosisStatus;
  let confidence: number;

  if (top.score < 0.2 || (!hasCorroboratingEvidence && misconceptionTags.length === 0)) {
    primaryCategory = 'uncertain_cause';
    secondaryCategories = ranked.filter((r) => r.score >= 0.15).slice(0, 2).map((r) => r.cat);
    status = 'UNCERTAIN';
    confidence = Number(Math.min(0.35, Math.max(0.15, top.score)).toFixed(2));
  } else if (isAmbiguousTie && top.score < 0.5) {
    primaryCategory = 'uncertain_cause';
    secondaryCategories = [top.cat, second.cat];
    status = 'UNCERTAIN';
    confidence = 0.32;
  } else {
    primaryCategory = top.cat;
    secondaryCategories = ranked
      .slice(1)
      .filter((r) => r.score >= 0.22)
      .slice(0, 2)
      .map((r) => r.cat);
    const rawConf = Math.min(0.92, 0.25 + top.score * 0.68);
    confidence = Number(rawConf.toFixed(2));

    // Hard guardrail: NEVER mark CONFIRMED from a single wrong answer without corroborating evidence
    const independentSignalTypes =
      (workingSteps.length > 0 ? 1 : 0) +
      (misconceptionTags.length > 0 ? 1 : 0) +
      (priorWrongForConcept.length >= 2 || priorDiagnoses.length >= 2 ? 1 : 0) +
      (weakPrerequisiteIds.length > 0 ? 1 : 0) +
      (feynmanIssues.length > 0 ? 1 : 0);

    if (independentSignalTypes >= 2 && confidence >= 0.72 && !isAmbiguousTie) {
      status = 'CONFIRMED';
    } else if (confidence >= 0.4 && hasCorroboratingEvidence) {
      status = 'INFERRED';
      confidence = Math.min(confidence, 0.68);
    } else if (misconceptionTags.length > 0) {
      // Single distractor tag only -> cautious INFERRED capped at 0.45
      status = 'INFERRED';
      confidence = Math.min(confidence, 0.45);
    } else {
      status = 'UNCERTAIN';
      confidence = Math.min(confidence, 0.38);
    }
  }

  const reasoning =
    rationaleParts.length > 0
      ? `${rationaleParts.join(' ')} Status: ${status} (${Math.round(confidence * 100)}%).`
      : 'Belum ada cukup sinyal (seperti langkah kerja atau pola kesalahan berulang) untuk memastikan penyebab kesalahan.';

  const observedEvidence: DiagnosisObservedEvidence = {
    questionId: input.question?.id,
    conceptIds,
    userAnswerSummary: input.userAnswerSummary,
    expectedAnswerSummary: input.expectedAnswerSummary,
    ...(distractorInterp && !distractorInterp.isCorrect
      ? {
          selectedOptionId: distractorInterp.optionId,
          distractorHypothesis: distractorInterp.hypothesis,
          distractorCategory: distractorInterp.category,
          interpretationStatus: 'possible' as const,
        }
      : {}),
    hasWorkingSteps: workingSteps.length > 0,
    workingStepCount: workingSteps.length,
    misconceptionTags,
    priorWrongCountForConcept: priorWrongForConcept.length,
    priorWrongCountForQuestion: priorWrongForQuestion.length,
    weakPrerequisiteIds,
    feynmanIssues: feynmanIssues.slice(0, 6),
    supportingEvidenceIds: priorWrongForConcept.slice(-5).map((e) => e.evidenceId),
  };

  return {
    diagnosisId: `diag_${nowMs}_${diagCounter}`,
    questionId: input.question?.id,
    conceptIds,
    primaryCategory,
    secondaryCategories,
    status,
    confidence,
    reasoning,
    missingSignals,
    observedEvidence,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

export type DiagnosisAiCaller = (promptPayload: {
  record: LearningDiagnosisRecord;
}) => Promise<{
  suggestedCategory: unknown;
  confidence: unknown;
  rationale: unknown;
  modelId?: string;
} | null>;

/**
 * Optional bounded AI enrichment for an existing diagnosis record.
 * - Preserves `observedEvidence` unchanged.
 * - Validates category enum and confidence bounds.
 * - Never escalates a single-error diagnosis (no corroborating signals) to CONFIRMED.
 * - Falls back safely to the deterministic record on any error or malformed output.
 */
export async function enrichDiagnosisWithAI(
  record: LearningDiagnosisRecord,
  aiCaller: DiagnosisAiCaller,
  nowMs = Date.now()
): Promise<LearningDiagnosisRecord> {
  try {
    const raw = await aiCaller({ record });
    if (!raw || typeof raw !== 'object') return record;
    if (!isValidErrorCategory(raw.suggestedCategory)) return record;
    if (typeof raw.confidence !== 'number' || !Number.isFinite(raw.confidence)) return record;
    if (typeof raw.rationale !== 'string' || !raw.rationale.trim()) return record;

    const clampedConf = Math.max(0, Math.min(1, Number(raw.confidence.toFixed(2))));
    const obs = record.observedEvidence;
    const hasCorroboration =
      obs.hasWorkingSteps ||
      obs.priorWrongCountForConcept >= 2 ||
      obs.weakPrerequisiteIds.length > 0 ||
      obs.feynmanIssues.length > 0;

    // Never allow AI alone to over-claim CONFIRMED on a single sparse error
    const maxAllowedConf = hasCorroboration ? 0.85 : 0.45;
    const finalConf = Math.min(clampedConf, maxAllowedConf);
    const nextStatus: DiagnosisStatus =
      raw.suggestedCategory === 'uncertain_cause'
        ? 'UNCERTAIN'
        : hasCorroboration && finalConf >= 0.72 && record.status !== 'UNCERTAIN'
        ? 'CONFIRMED'
        : finalConf >= 0.4
        ? 'INFERRED'
        : 'UNCERTAIN';

    return {
      ...record,
      primaryCategory:
        record.status === 'CONFIRMED' ? record.primaryCategory : raw.suggestedCategory,
      status: record.status === 'CONFIRMED' ? 'CONFIRMED' : nextStatus,
      confidence: record.status === 'CONFIRMED' ? record.confidence : finalConf,
      aiInterpretation: {
        suggestedCategory: raw.suggestedCategory,
        confidence: finalConf,
        rationale: raw.rationale.trim().slice(0, 600),
        modelId: typeof raw.modelId === 'string' ? raw.modelId : undefined,
        enrichedAt: nowMs,
      },
      observedEvidence: record.observedEvidence,
      updatedAt: nowMs,
    };
  } catch {
    return record;
  }
}

const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000; // 14-day recency half-life

export function summarizeDiagnosisHistory(
  diagnoses: LearningDiagnosisRecord[] | undefined,
  conceptId?: string,
  nowMs = Date.now()
): DiagnosisHistorySummary {
  const counts = Object.fromEntries(
    ALL_ERROR_CATEGORIES.map((c) => [c, 0])
  ) as Record<LearningErrorCategory, number>;
  const weighted = Object.fromEntries(
    ALL_ERROR_CATEGORIES.map((c) => [c, 0])
  ) as Record<LearningErrorCategory, number>;

  const filtered = (diagnoses || []).filter((d) =>
    conceptId ? d.conceptIds.includes(conceptId) : true
  );
  if (filtered.length === 0) {
    return {
      totalDiagnoses: 0,
      effectiveCategoryCounts: counts,
      weightedCategoryScores: weighted,
      dominantCategory: null,
      consistency: 0,
      repeatedPatterns: [],
      bottleneckPrerequisiteIds: [],
    };
  }

  const conceptSets = new Map<LearningErrorCategory, Set<string>>();
  const prereqCounts = new Map<string, number>();
  let totalWeight = 0;

  for (const d of filtered) {
    const cat = getEffectiveDiagnosisCategory(d);
    const ageMs = Math.max(0, nowMs - (d.updatedAt || d.createdAt));
    const decay = Math.pow(0.5, ageMs / HALF_LIFE_MS);
    const w = decay * (d.userOverride ? 1.25 : Math.max(0.35, d.confidence));
    counts[cat] += 1;
    weighted[cat] = Number((weighted[cat] + w).toFixed(4));
    totalWeight += w;

    if (!conceptSets.has(cat)) conceptSets.set(cat, new Set());
    d.conceptIds.forEach((cid) => conceptSets.get(cat)!.add(cid));
    (d.observedEvidence.weakPrerequisiteIds || []).forEach((pid) => {
      prereqCounts.set(pid, (prereqCounts.get(pid) || 0) + 1);
    });
  }

  const ranked = ALL_ERROR_CATEGORIES.map((cat) => ({
    cat,
    count: counts[cat],
    w: weighted[cat],
  }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.w - a.w);

  const dominant = ranked[0]?.cat ?? null;
  const consistency =
    totalWeight > 0 && ranked[0] ? Number((ranked[0].w / totalWeight).toFixed(3)) : 0;

  const repeatedPatterns = ranked
    .filter((r) => r.count >= 2 && r.cat !== 'uncertain_cause')
    .map((r) => ({
      category: r.cat,
      count: r.count,
      conceptIds: Array.from(conceptSets.get(r.cat) || []),
      weightedScore: r.w,
    }));

  const bottleneckPrerequisiteIds = Array.from(prereqCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([pid]) => pid);

  return {
    totalDiagnoses: filtered.length,
    effectiveCategoryCounts: counts,
    weightedCategoryScores: weighted,
    dominantCategory: dominant,
    consistency,
    repeatedPatterns,
    bottleneckPrerequisiteIds,
  };
}

/**
 * Applies a learner override to a diagnosis while strictly preserving the original
 * `observedEvidence`, `primaryCategory`, and `aiInterpretation`.
 */
export function applyDiagnosisOverride(
  record: LearningDiagnosisRecord,
  override: { category: LearningErrorCategory; note?: string },
  nowMs = Date.now()
): LearningDiagnosisRecord {
  if (!isValidErrorCategory(override.category)) return record;
  return {
    ...record,
    userOverride: {
      category: override.category,
      note: override.note?.trim() ? override.note.trim().slice(0, 400) : undefined,
      overriddenAt: nowMs,
    },
    updatedAt: nowMs,
  };
}

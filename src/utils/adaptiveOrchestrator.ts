import type {
  ActiveLearningPattern,
  AdaptiveInterventionFeedback,
  AdaptiveInterventionRecommendation,
  AdaptiveInterventionType,
  ConceptMasteryAnalytics,
  LearningDiagnosisRecord,
  LearningErrorCategory,
  QuestionItem,
  StudySet,
} from '../types';
import { checkActivityEligibility } from './activeLearning';
import { resolveSectionsForConcept } from './knowledgeArchitecture';
import { buildReviewQueue } from './knowledgeRetention';
import { ERROR_TAXONOMY_REGISTRY, getEffectiveDiagnosisCategory } from './learningDiagnosis';

export interface OrchestrationInput {
  studySet: StudySet;
  question?: QuestionItem;
  conceptIds?: string[];
  diagnosis?: LearningDiagnosisRecord | null;
  masteryRecords?: Record<string, ConceptMasteryAnalytics>;
  wasCorrect?: boolean;
  excludedInterventionIds?: string[];
  nowMs?: number;
}

export interface OrchestrationResult {
  primary: AdaptiveInterventionRecommendation;
  candidates: AdaptiveInterventionRecommendation[];
  rejectedReasons: string[];
}

function makeInterventionId(type: AdaptiveInterventionType, targetId: string, qId?: string): string {
  return `int_${type}_${targetId || 'general'}_${qId || 'none'}`;
}

function findConceptLabel(studySet: StudySet, conceptId: string): string {
  return (
    studySet.knowledgeGraph?.nodes.find((n) => n.id === conceptId)?.label ||
    conceptId ||
    studySet.title
  );
}

function getRecentlyDismissedTypes(
  history: AdaptiveInterventionFeedback[] | undefined,
  conceptId: string,
  nowMs: number
): Set<AdaptiveInterventionType> {
  const cutoff = nowMs - 2 * 60 * 60 * 1000; // 2 hours cooldown
  const dismissed = new Set<AdaptiveInterventionType>();
  for (const fb of history || []) {
    if (fb.recordedAt < cutoff) continue;
    if (fb.action !== 'dismissed') continue;
    if (!conceptId || fb.conceptIds.length === 0 || fb.conceptIds.includes(conceptId)) {
      dismissed.add(fb.interventionType);
    }
  }
  return dismissed;
}

/**
 * Policy matrix mapping each P3 error category to ordered candidate interventions.
 */
const CATEGORY_POLICY: Record<
  LearningErrorCategory,
  Array<{ type: AdaptiveInterventionType; pattern?: ActiveLearningPattern; basePriority: number }>
> = {
  prerequisite_gap: [
    { type: 'prerequisite_review', pattern: 'study_guide_review', basePriority: 94 },
    { type: 'study_guide_section', pattern: 'study_guide_review', basePriority: 82 },
    { type: 'concept_drill', basePriority: 74 },
  ],
  conceptual_misconception: [
    { type: 'explain_back', pattern: 'explain_back', basePriority: 90 },
    { type: 'conceptual_contrast', pattern: 'conceptual_contrast', basePriority: 84 },
    { type: 'study_guide_section', pattern: 'study_guide_review', basePriority: 72 },
  ],
  procedural_error: [
    { type: 'guided_application', pattern: 'guided_application', basePriority: 90 },
    { type: 'concept_drill', basePriority: 78 },
    { type: 'study_guide_section', pattern: 'study_guide_review', basePriority: 68 },
  ],
  computational_error: [
    { type: 'guided_application', pattern: 'guided_application', basePriority: 86 },
    { type: 'concept_drill', basePriority: 80 },
  ],
  interpretation_error: [
    { type: 'predict_and_explore', pattern: 'predict_and_explore', basePriority: 84 },
    { type: 'source_grounding_check', basePriority: 80 },
    { type: 'study_guide_section', pattern: 'study_guide_review', basePriority: 72 },
  ],
  recall_failure: [
    { type: 'retrieval_flashcard', pattern: 'retrieval_flashcard', basePriority: 86 },
    { type: 'scheduled_review', basePriority: 78 },
    { type: 'concept_drill', basePriority: 70 },
  ],
  reasoning_gap: [
    { type: 'explain_back', pattern: 'explain_back', basePriority: 88 },
    { type: 'predict_and_explore', pattern: 'predict_and_explore', basePriority: 80 },
    { type: 'guided_application', pattern: 'guided_application', basePriority: 72 },
  ],
  uncertain_cause: [
    { type: 'study_guide_section', pattern: 'study_guide_review', basePriority: 76 },
    { type: 'explain_back', pattern: 'explain_back', basePriority: 72 },
    { type: 'source_grounding_check', basePriority: 64 },
  ],
};

function buildCandidate(params: {
  type: AdaptiveInterventionType;
  pattern?: ActiveLearningPattern;
  priority: number;
  confidence: number;
  triggerCategory: AdaptiveInterventionRecommendation['triggerCategory'];
  targetConceptIds: string[];
  targetSectionIds: string[];
  conceptLabel: string;
  questionId?: string;
  diagnosisId?: string;
  sourceLayer: AdaptiveInterventionRecommendation['sourceLayer'];
  reasonId: string;
  reasonEn: string;
  nowMs: number;
}): AdaptiveInterventionRecommendation {
  const { type, conceptLabel } = params;
  const copy: Record<
    AdaptiveInterventionType,
    { titleId: string; titleEn: string; labelId: string; labelEn: string }
  > = {
    prerequisite_review: {
      titleId: `Tinjau Prasyarat: ${conceptLabel}`,
      titleEn: `Review Prerequisite: ${conceptLabel}`,
      labelId: 'Buka Prasyarat',
      labelEn: 'Open Prerequisite',
    },
    study_guide_section: {
      titleId: `Baca Ulang Bagian: ${conceptLabel}`,
      titleEn: `Revisit Section: ${conceptLabel}`,
      labelId: 'Buka Study Guide',
      labelEn: 'Open Study Guide',
    },
    explain_back: {
      titleId: `Jelaskan Kembali: ${conceptLabel}`,
      titleEn: `Explain Back: ${conceptLabel}`,
      labelId: 'Mulai Explain Back',
      labelEn: 'Start Explain Back',
    },
    guided_application: {
      titleId: `Pemecahan Masalah Cepat: ${conceptLabel}`,
      titleEn: `Rapid Guided Problem Solving: ${conceptLabel}`,
      labelId: 'Mulai Latihan Cepat',
      labelEn: 'Start Rapid Problem',
    },
    conceptual_contrast: {
      titleId: `Bandingkan Konsep: ${conceptLabel}`,
      titleEn: `Contrast Concept: ${conceptLabel}`,
      labelId: 'Bandingkan',
      labelEn: 'Compare Concepts',
    },
    predict_and_explore: {
      titleId: `Prediksi & Uji: ${conceptLabel}`,
      titleEn: `Predict & Explore: ${conceptLabel}`,
      labelId: 'Mulai Prediksi',
      labelEn: 'Start Prediction',
    },
    transfer_challenge: {
      titleId: `Tantangan Transfer: ${conceptLabel}`,
      titleEn: `Transfer Challenge: ${conceptLabel}`,
      labelId: 'Ambil Tantangan',
      labelEn: 'Take Challenge',
    },
    retrieval_flashcard: {
      titleId: `Latihan Recall: ${conceptLabel}`,
      titleEn: `Recall Practice: ${conceptLabel}`,
      labelId: 'Buka Flashcard',
      labelEn: 'Open Flashcards',
    },
    concept_drill: {
      titleId: `Drill Soal Konsep: ${conceptLabel}`,
      titleEn: `Concept Drill: ${conceptLabel}`,
      labelId: 'Latih Soal',
      labelEn: 'Drill Concept',
    },
    scheduled_review: {
      titleId: `Review Terjadwal (SM-2): ${conceptLabel}`,
      titleEn: `Scheduled Review (SM-2): ${conceptLabel}`,
      labelId: 'Mulai Review',
      labelEn: 'Start Review',
    },
    source_grounding_check: {
      titleId: `Periksa Bukti Sumber`,
      titleEn: `Check Source Evidence`,
      labelId: 'Cek Materi Asli',
      labelEn: 'Inspect Source',
    },
  };

  return {
    interventionId: makeInterventionId(type, params.targetConceptIds[0] || '', params.questionId),
    type,
    priority: Math.max(0, Math.min(100, Math.round(params.priority))),
    confidence: Number(Math.max(0, Math.min(1, params.confidence)).toFixed(2)),
    titleId: copy[type].titleId,
    titleEn: copy[type].titleEn,
    reasonId: params.reasonId,
    reasonEn: params.reasonEn,
    sourceLayer: params.sourceLayer,
    triggerCategory: params.triggerCategory,
    diagnosisId: params.diagnosisId,
    action: {
      type,
      labelId: copy[type].labelId,
      labelEn: copy[type].labelEn,
      activityPattern: params.pattern,
      targetConceptIds: params.targetConceptIds,
      targetSectionIds: params.targetSectionIds,
      questionId: params.questionId,
    },
    createdAt: params.nowMs,
  };
}

/**
 * Deterministic safe fallback intervention that always succeeds even on empty/partial StudySets.
 */
export function buildFallbackIntervention(input: OrchestrationInput): AdaptiveInterventionRecommendation {
  const nowMs = input.nowMs ?? Date.now();
  const conceptIds = (
    input.conceptIds && input.conceptIds.length > 0
      ? input.conceptIds
      : input.question?.targetConceptIds || []
  ).filter((cid) =>
    input.studySet.knowledgeGraph
      ? input.studySet.knowledgeGraph.nodes.some((n) => n.id === cid)
      : false
  );
  const primaryId = conceptIds[0] || '';
  const label = findConceptLabel(input.studySet, primaryId);
  const linkedSections = primaryId
    ? resolveSectionsForConcept(input.studySet.studyGuide, primaryId).map((s) => s.sectionId)
    : [];

  if (linkedSections.length > 0) {
    return buildCandidate({
      type: 'study_guide_section',
      pattern: 'study_guide_review',
      priority: 40,
      confidence: 0.4,
      triggerCategory: 'general',
      targetConceptIds: conceptIds,
      targetSectionIds: linkedSections.slice(0, 1),
      conceptLabel: label,
      questionId: input.question?.id,
      sourceLayer: 'fallback',
      reasonId: 'Rekomendasi cadangan aman: tinjau bagian Study Guide yang terhubung dengan konsep ini.',
      reasonEn: 'Safe fallback: review the Study Guide section linked to this concept.',
      nowMs,
    });
  }

  return buildCandidate({
    type: 'source_grounding_check',
    priority: 30,
    confidence: 0.35,
    triggerCategory: 'general',
    targetConceptIds: conceptIds,
    targetSectionIds: [],
    conceptLabel: label,
    questionId: input.question?.id,
    sourceLayer: 'fallback',
    reasonId: 'Data pemetaan belum lengkap; periksa bukti langsung pada materi sumber.',
    reasonEn: 'Mapping data is incomplete; inspect the original source material.',
    nowMs,
  });
}

/**
 * Layer A: Deterministic candidate generation. Never executes any side effect.
 */
export function generateDeterministicCandidates(
  input: OrchestrationInput
): AdaptiveInterventionRecommendation[] {
  const nowMs = input.nowMs ?? Date.now();
  const { studySet, question, diagnosis } = input;
  const masteryMap = input.masteryRecords ?? studySet.masteryRecords ?? {};
  const validNodeIds = new Set((studySet.knowledgeGraph?.nodes || []).map((n) => n.id));
  const rawConceptIds =
    input.conceptIds && input.conceptIds.length > 0
      ? input.conceptIds
      : diagnosis?.conceptIds && diagnosis.conceptIds.length > 0
      ? diagnosis.conceptIds
      : question?.targetConceptIds || [];
  const conceptIds = Array.from(new Set(rawConceptIds.filter((c) => validNodeIds.has(c))));
  const primaryId = conceptIds[0] || '';
  const primaryLabel = findConceptLabel(studySet, primaryId);
  const priorityGoals = new Set(studySet.learnerGoals?.priorityConceptIds || []);
  const dismissedTypes = getRecentlyDismissedTypes(studySet.interventionHistory, primaryId, nowMs);
  const excludedSet = new Set(input.excludedInterventionIds || []);

  const candidates: AdaptiveInterventionRecommendation[] = [];
  const seenIds = new Set<string>();

  const addIfEligible = (rec: AdaptiveInterventionRecommendation) => {
    if (seenIds.has(rec.interventionId) || excludedSet.has(rec.interventionId)) return;
    if (rec.action.activityPattern) {
      const check = checkActivityEligibility(
        rec.action.activityPattern,
        studySet,
        rec.action.targetConceptIds,
        question
      );
      if (!check.eligible) return;
    }
    let adjustedPriority = rec.priority;
    if (dismissedTypes.has(rec.type)) adjustedPriority -= 25;
    if (rec.action.targetConceptIds.some((c) => priorityGoals.has(c))) adjustedPriority += 8;
    seenIds.add(rec.interventionId);
    candidates.push({ ...rec, priority: Math.max(5, Math.min(100, adjustedPriority)) });
  };

  // 1. Diagnosis-driven candidates (when answering wrong or diagnosing difficulty)
  if (diagnosis && input.wasCorrect !== true) {
    const effCategory = getEffectiveDiagnosisCategory(diagnosis);
    const meta = ERROR_TAXONOMY_REGISTRY[effCategory];
    const policy = CATEGORY_POLICY[effCategory] || CATEGORY_POLICY.uncertain_cause;

    for (const item of policy) {
      const usePrereq =
        item.type === 'prerequisite_review' &&
        diagnosis.observedEvidence.weakPrerequisiteIds.length > 0;
      const targetIds = usePrereq
        ? diagnosis.observedEvidence.weakPrerequisiteIds.filter((id) => validNodeIds.has(id)).slice(0, 2)
        : conceptIds.slice(0, 2);
      const targetLabel = findConceptLabel(studySet, targetIds[0] || primaryId);
      const targetSections = targetIds[0]
        ? resolveSectionsForConcept(studySet.studyGuide, targetIds[0]).map((s) => s.sectionId).slice(0, 2)
        : [];

      if (item.type === 'prerequisite_review' && targetIds.length === 0) continue;
      if (item.type === 'study_guide_section' && targetSections.length === 0) continue;

      addIfEligible(
        buildCandidate({
          type: item.type,
          pattern: item.pattern,
          priority: item.basePriority,
          confidence: Math.max(0.35, diagnosis.confidence),
          triggerCategory: effCategory,
          targetConceptIds: targetIds,
          targetSectionIds: targetSections,
          conceptLabel: targetLabel,
          questionId: question?.id,
          diagnosisId: diagnosis.diagnosisId,
          sourceLayer: 'deterministic',
          reasonId: `Dipicu oleh diagnosis ${meta.labelId} (${diagnosis.status}). ${meta.descriptionId}`,
          reasonEn: `Triggered by ${meta.labelEn} diagnosis (${diagnosis.status}). ${meta.descriptionEn}`,
          nowMs,
        })
      );
    }
  }

  // 2. Strong mastery -> transfer challenge
  if (primaryId) {
    const m = masteryMap[primaryId];
    const isStrong =
      m &&
      (m.state === 'proficient' || m.state === 'strongly_demonstrated') &&
      m.evidenceCount >= 3;
    if (isStrong && input.wasCorrect !== false) {
      addIfEligible(
        buildCandidate({
          type: 'transfer_challenge',
          pattern: 'transfer_challenge',
          priority: 82,
          confidence: Math.max(0.6, m.confidence),
          triggerCategory: 'strong_mastery',
          targetConceptIds: [primaryId],
          targetSectionIds: [],
          conceptLabel: primaryLabel,
          questionId: question?.id,
          sourceLayer: 'deterministic',
          reasonId: `Estimasi penguasaan "${primaryLabel}" sudah kuat (${m.estimatedMastery}%). Saatnya uji transfer ke konteks baru.`,
          reasonEn: `Estimated mastery of "${primaryLabel}" is strong (${m.estimatedMastery}%). Try a novel transfer challenge.`,
          nowMs,
        })
      );
    }
  }

  // 3. Due / high forgetting risk concept -> scheduled review
  const queue = buildReviewQueue(studySet, nowMs);
  const urgentReview = queue.find((item) => item.isDue || item.forgettingRisk >= 0.65);
  if (urgentReview && validNodeIds.has(urgentReview.conceptId)) {
    addIfEligible(
      buildCandidate({
        type: 'scheduled_review',
        priority: input.wasCorrect === true ? 74 : 58,
        confidence: 0.75,
        triggerCategory: 'high_forgetting_risk',
        targetConceptIds: [urgentReview.conceptId],
        targetSectionIds: [],
        conceptLabel: urgentReview.conceptLabel,
        sourceLayer: 'deterministic',
        reasonId: `Konsep "${urgentReview.conceptLabel}" perlu review terjadwal (${urgentReview.reasons[0] || ''}).`,
        reasonEn: `"${urgentReview.conceptLabel}" is due for scheduled review (risk ${Math.round(urgentReview.forgettingRisk * 100)}%).`,
        nowMs,
      })
    );
  }

  // 4. General source check / study guide / explain_back baseline options when list is short
  if (primaryId) {
    const sections = resolveSectionsForConcept(studySet.studyGuide, primaryId).map((s) => s.sectionId);
    if (sections.length > 0) {
      addIfEligible(
        buildCandidate({
          type: 'study_guide_section',
          pattern: 'study_guide_review',
          priority: 52,
          confidence: 0.55,
          triggerCategory: 'general',
          targetConceptIds: [primaryId],
          targetSectionIds: sections.slice(0, 1),
          conceptLabel: primaryLabel,
          questionId: question?.id,
          sourceLayer: 'deterministic',
          reasonId: `Tinjau bagian Study Guide terkait "${primaryLabel}".`,
          reasonEn: `Review the Study Guide section for "${primaryLabel}".`,
          nowMs,
        })
      );
    }
    addIfEligible(
      buildCandidate({
        type: 'explain_back',
        pattern: 'explain_back',
        priority: 48,
        confidence: 0.5,
        triggerCategory: 'general',
        targetConceptIds: [primaryId],
        targetSectionIds: [],
        conceptLabel: primaryLabel,
        questionId: question?.id,
        sourceLayer: 'deterministic',
        reasonId: `Uji pemahaman aktif dengan menjelaskan "${primaryLabel}" menggunakan bahasamu sendiri.`,
        reasonEn: `Check active understanding by explaining "${primaryLabel}" in your own words.`,
        nowMs,
      })
    );
  }

  addIfEligible(
    buildCandidate({
      type: 'source_grounding_check',
      priority: 32,
      confidence: 0.45,
      triggerCategory: 'general',
      targetConceptIds: conceptIds,
      targetSectionIds: [],
      conceptLabel: primaryLabel,
      questionId: question?.id,
      sourceLayer: 'deterministic',
      reasonId: 'Verifikasi langsung dengan kutipan materi sumber asli.',
      reasonEn: 'Verify directly against the original source material.',
      nowMs,
    })
  );

  return candidates.sort((a, b) => b.priority - a.priority || a.interventionId.localeCompare(b.interventionId));
}

export type InterventionAiRanker = (payload: {
  candidates: Array<{ interventionId: string; type: string; titleId: string; priority: number }>;
  contextSummary: string;
}) => Promise<{ selectedInterventionId: unknown; reasonId?: unknown; reasonEn?: unknown } | null>;

/**
 * Layer B: Bounded optional AI refinement.
 * Can ONLY pick an `interventionId` already inside `candidates`.
 * Hallucinated IDs, malformed payloads, or errors return the deterministic list unchanged.
 */
export async function refineInterventionWithAI(
  candidates: AdaptiveInterventionRecommendation[],
  contextSummary: string,
  aiCaller: InterventionAiRanker
): Promise<AdaptiveInterventionRecommendation[]> {
  if (candidates.length <= 1) return candidates;
  try {
    const response = await aiCaller({
      candidates: candidates.map((c) => ({
        interventionId: c.interventionId,
        type: c.type,
        titleId: c.titleId,
        priority: c.priority,
      })),
      contextSummary,
    });
    if (!response || typeof response.selectedInterventionId !== 'string') return candidates;
    const idx = candidates.findIndex((c) => c.interventionId === response.selectedInterventionId);
    if (idx === -1) return candidates; // hallucinated pick rejected

    const picked = {
      ...candidates[idx],
      sourceLayer: 'ai_refined' as const,
      reasonId:
        typeof response.reasonId === 'string' && response.reasonId.trim()
          ? response.reasonId.trim().slice(0, 400)
          : candidates[idx].reasonId,
      reasonEn:
        typeof response.reasonEn === 'string' && response.reasonEn.trim()
          ? response.reasonEn.trim().slice(0, 400)
          : candidates[idx].reasonEn,
    };
    return [picked, ...candidates.filter((_c, i) => i !== idx)];
  } catch {
    return candidates;
  }
}

/**
 * Layer C: Strict validation of an intervention recommendation against real StudySet state.
 */
export function validateInterventionRecommendation(
  rec: AdaptiveInterventionRecommendation,
  input: OrchestrationInput
): { valid: boolean; reason?: string } {
  const { studySet, question } = input;
  const validNodeIds = new Set((studySet.knowledgeGraph?.nodes || []).map((n) => n.id));
  const validSectionIds = new Set(
    (studySet.studyGuide?.sections || []).map((s) => s.sectionId).filter((id): id is string => Boolean(id))
  );

  for (const cid of rec.action.targetConceptIds) {
    if (!validNodeIds.has(cid)) {
      return { valid: false, reason: `Concept ID "${cid}" does not exist in Knowledge Graph.` };
    }
  }
  for (const sid of rec.action.targetSectionIds) {
    if (!validSectionIds.has(sid)) {
      return { valid: false, reason: `Section ID "${sid}" does not exist in Study Guide.` };
    }
  }
  if (rec.action.activityPattern) {
    const check = checkActivityEligibility(
      rec.action.activityPattern,
      studySet,
      rec.action.targetConceptIds,
      question
    );
    if (!check.eligible) {
      return { valid: false, reason: check.reason || 'Activity is not eligible.' };
    }
  }
  if (rec.type === 'transfer_challenge') {
    const masteryMap = input.masteryRecords ?? studySet.masteryRecords ?? {};
    const primary = rec.action.targetConceptIds[0];
    const m = primary ? masteryMap[primary] : undefined;
    if (!m || m.evidenceCount < 2) {
      return { valid: false, reason: 'Insufficient evidence to recommend transfer challenge.' };
    }
  }
  return { valid: true };
}

/**
 * Synchronous orchestration: Layer A -> Layer C -> safe deterministic fallback.
 */
export function orchestrateNextIntervention(input: OrchestrationInput): OrchestrationResult {
  const raw = generateDeterministicCandidates(input);
  const valid: AdaptiveInterventionRecommendation[] = [];
  const rejectedReasons: string[] = [];

  for (const cand of raw) {
    const check = validateInterventionRecommendation(cand, input);
    if (check.valid) {
      valid.push(cand);
    } else if (check.reason) {
      rejectedReasons.push(`${cand.interventionId}: ${check.reason}`);
    }
  }

  if (valid.length === 0) {
    const fb = buildFallbackIntervention(input);
    return { primary: { ...fb, alternativesCount: 0 }, candidates: [fb], rejectedReasons };
  }

  const annotated = valid.map((c) => ({ ...c, alternativesCount: valid.length - 1 }));
  return { primary: annotated[0], candidates: annotated, rejectedReasons };
}

/**
 * Async orchestration: Layer A -> optional bounded Layer B -> Layer C -> safe fallback.
 */
export async function orchestrateNextInterventionAsync(
  input: OrchestrationInput,
  aiCaller?: InterventionAiRanker
): Promise<OrchestrationResult> {
  const base = generateDeterministicCandidates(input);
  const ranked = aiCaller
    ? await refineInterventionWithAI(
        base,
        `wasCorrect=${String(input.wasCorrect)} diagnosis=${input.diagnosis?.primaryCategory || 'none'}`,
        aiCaller
      )
    : base;

  const valid: AdaptiveInterventionRecommendation[] = [];
  const rejectedReasons: string[] = [];
  for (const cand of ranked) {
    const check = validateInterventionRecommendation(cand, input);
    if (check.valid) valid.push(cand);
    else if (check.reason) rejectedReasons.push(`${cand.interventionId}: ${check.reason}`);
  }

  if (valid.length === 0) {
    const fb = buildFallbackIntervention(input);
    return { primary: { ...fb, alternativesCount: 0 }, candidates: [fb], rejectedReasons };
  }

  const annotated = valid.map((c) => ({ ...c, alternativesCount: valid.length - 1 }));
  return { primary: annotated[0], candidates: annotated, rejectedReasons };
}

export function getNextAlternativeIntervention(
  candidates: AdaptiveInterventionRecommendation[],
  excludedIds: string[]
): AdaptiveInterventionRecommendation | null {
  const excluded = new Set(excludedIds);
  return candidates.find((c) => !excluded.has(c.interventionId)) ?? null;
}

const MAX_INTERVENTION_HISTORY = 200;

export function recordInterventionFeedback(
  history: AdaptiveInterventionFeedback[] | undefined,
  entry: Omit<AdaptiveInterventionFeedback, 'feedbackId' | 'recordedAt'> & { recordedAt?: number }
): AdaptiveInterventionFeedback[] {
  const nowMs = entry.recordedAt ?? Date.now();
  const list = Array.isArray(history) ? [...history] : [];
  list.push({
    feedbackId: `ifb_${nowMs}_${list.length}`,
    interventionId: entry.interventionId,
    interventionType: entry.interventionType,
    conceptIds: entry.conceptIds,
    action: entry.action,
    recordedAt: nowMs,
  });
  return list.length > MAX_INTERVENTION_HISTORY
    ? list.slice(list.length - MAX_INTERVENTION_HISTORY)
    : list;
}

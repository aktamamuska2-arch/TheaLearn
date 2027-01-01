import type {
  ChecklistItemStatus,
  LearningDiagnosisRecord,
  LearningEvidenceEvent,
  RewriteEvaluationResult,
  StudySet,
} from '../types';
import {
  appendEvidenceWithArchive,
  createAssessmentEvidence,
} from './learningEvidence';
import {
  rebuildRetentionStatesFromEvidence,
  updateRetentionStatesFromEvidence,
} from './knowledgeRetention';
import { computeAllConceptMastery, recordMasterySnapshot } from './masteryAnalytics';
import { updateKnowledgeGraphMastery } from './knowledgeGraph';
import { canProjectConceptMastery } from './questionReconciliation';
import { calculateBarPercent } from './barProgress';

const MAX_DIAGNOSES = 300;

/**
 * Pure helper that synchronizes a StudySet's P3/P6/P7 derived state whenever new
 * learning evidence events or diagnoses are recorded.
 */
export function syncStudySetLearningState(
  prev: StudySet,
  newEvents: LearningEvidenceEvent | LearningEvidenceEvent[],
  newDiagnosis?: LearningDiagnosisRecord | null,
  nowMs = Date.now()
): StudySet {
  const incoming = Array.isArray(newEvents) ? newEvents : [newEvents];
  const { events: nextEvidence, archiveSummary: nextArchive } = appendEvidenceWithArchive(
    prev.learningEvidence,
    incoming,
    prev.prunedEvidenceSummary,
    nowMs
  );
  const evidenceChanged =
    nextEvidence !== prev.learningEvidence || nextArchive !== prev.prunedEvidenceSummary;

  let nextDiagnoses = prev.diagnoses;
  if (newDiagnosis) {
    const existing = Array.isArray(prev.diagnoses) ? [...prev.diagnoses] : [];
    const idx = existing.findIndex((d) => d.diagnosisId === newDiagnosis.diagnosisId);
    if (idx >= 0) existing[idx] = newDiagnosis;
    else existing.push(newDiagnosis);
    nextDiagnoses =
      existing.length > MAX_DIAGNOSES ? existing.slice(existing.length - MAX_DIAGNOSES) : existing;
  }

  const nextRetention = updateRetentionStatesFromEvidence(prev.retentionStates, incoming);
  const draft: StudySet = {
    ...prev,
    learningEvidence: nextEvidence,
    ...(nextArchive !== undefined ? { prunedEvidenceSummary: nextArchive } : {}),
    diagnoses: nextDiagnoses,
    retentionStates: nextRetention,
  };

  if (!evidenceChanged && !newDiagnosis) {
    return prev;
  }

  const nextMastery = computeAllConceptMastery(draft, nowMs);
  const nextHistory = recordMasterySnapshot(prev.masteryHistory, nextMastery, nowMs);

  return {
    ...draft,
    masteryRecords: nextMastery,
    masteryHistory: nextHistory,
    updatedAt: nowMs,
  };
}

/**
 * Canonical reconciliation helper for AI rubric refinement of `active_passive_rewrite` answers (TD-03).
 * Ensures that when an evaluation flips `false -> true`, ALL derived P2-P7 learning state stays synchronized:
 * - question evaluation + userIsCorrect
 * - mistakes list
 * - barRemedialAdded, xpPercent, barChecklistStatuses
 * - knowledgeGraph mastery (via canonical idempotent ledger update)
 * - learningEvidence (replacing prior incorrect evidence for this questionId)
 * - diagnoses (removing stale incorrect diagnosis for this questionId)
 * - retentionStates (rebuilt deterministically from reconciled evidence)
 * - masteryRecords & masteryHistory
 */
export function reconcileAiRewriteEvaluation(
  prev: StudySet,
  questionId: string,
  aiEval: RewriteEvaluationResult,
  nowMs = Date.now(),
  sourceType: 'smart_study' | 'test' | 'concept_drill' = 'smart_study'
): StudySet {
  if (aiEval.gradedBy !== 'ai_rubric') return prev;
  const targetQ = prev.questions.find((q) => q.id === questionId);
  if (!targetQ) return prev;

  const wasIncorrect = targetQ.userIsCorrect === false;
  const flippedToCorrect = wasIncorrect && aiEval.isCorrect;

  const updatedQ = {
    ...targetQ,
    rewriteEvaluation: aiEval,
    userIsCorrect: aiEval.isCorrect,
  };

  const nextQuestions = prev.questions.map((q) => (q.id === questionId ? updatedQ : q));

  if (!flippedToCorrect) {
    const nextMistakes = aiEval.isCorrect
      ? (prev.mistakes || []).filter((m) => m.question.id !== questionId)
      : (prev.mistakes || []).map((m) =>
          m.question.id === questionId && aiEval.errorTag
            ? { ...m, misconceptionTags: [aiEval.errorTag] }
            : m
        );
    return {
      ...prev,
      questions: nextQuestions,
      mistakes: nextMistakes,
      updatedAt: nowMs,
    };
  }

  // Flip false -> true: reconcile gamification, mistakes, KG, evidence, diagnoses, retention, mastery
  const nextMistakes = (prev.mistakes || []).filter((m) => m.question.id !== questionId);

  const baseTarget = prev.barBaseTarget || 20;
  const nextRemedialAdded = Math.max(0, (prev.barRemedialAdded || 0) - 1);
  const completed = prev.barCompleted || 0;
  const nextXp = calculateBarPercent(completed, baseTarget, nextRemedialAdded);

  const nextBarStatuses: Record<string, ChecklistItemStatus> = {
    ...(prev.barChecklistStatuses || {}),
  };
  for (const cid of targetQ.coveredChecklistIds || []) {
    nextBarStatuses[cid] = 'mastered';
  }

  const nextKnowledgeGraph =
    prev.knowledgeGraph &&
    targetQ.targetConceptIds?.length &&
    canProjectConceptMastery(updatedQ)
      ? updateKnowledgeGraphMastery(
          prev.knowledgeGraph,
          targetQ.targetConceptIds,
          true,
          targetQ.id
        )
      : prev.knowledgeGraph;

  const questionKeySegment = `:${questionId}:`;
  const priorEvidence = Array.isArray(prev.learningEvidence) ? prev.learningEvidence : [];
  const filteredEvidence = priorEvidence.filter((ev) => {
    if (ev.dedupeKey && ev.dedupeKey.includes(questionKeySegment)) return false;
    return true;
  });

  const matchingPrior = priorEvidence.find(
    (ev) => ev.dedupeKey && ev.dedupeKey.includes(questionKeySegment)
  );
  const resolvedSourceType =
    matchingPrior?.sourceType === 'concept_drill' ||
    matchingPrior?.sourceType === 'test' ||
    matchingPrior?.sourceType === 'smart_study'
      ? matchingPrior.sourceType
      : sourceType;

  const correctedEvidence = createAssessmentEvidence({
    question: updatedQ,
    isCorrect: true,
    sourceType: resolvedSourceType,
    recordedAt: updatedQ.answeredAt ?? nowMs,
  });
  const finalCorrectedEvent: LearningEvidenceEvent = {
    ...correctedEvidence,
    evaluationMethod: 'rubric_ai',
  };

  const { events: nextEvidence, archiveSummary: nextArchive } = appendEvidenceWithArchive(
    filteredEvidence,
    [finalCorrectedEvent],
    prev.prunedEvidenceSummary,
    nowMs
  );

  const nextDiagnoses = Array.isArray(prev.diagnoses)
    ? prev.diagnoses.filter((d) => d.questionId !== questionId)
    : prev.diagnoses;

  const nextRetention = rebuildRetentionStatesFromEvidence(nextEvidence);

  const draft: StudySet = {
    ...prev,
    questions: nextQuestions,
    mistakes: nextMistakes,
    barRemedialAdded: nextRemedialAdded,
    xpPercent: nextXp,
    barChecklistStatuses: nextBarStatuses,
    knowledgeGraph: nextKnowledgeGraph,
    learningEvidence: nextEvidence,
    ...(nextArchive !== undefined ? { prunedEvidenceSummary: nextArchive } : {}),
    diagnoses: nextDiagnoses,
    retentionStates: nextRetention,
  };

  const nextMastery = computeAllConceptMastery(draft, nowMs);
  const nextHistory = recordMasterySnapshot(prev.masteryHistory, nextMastery, nowMs);

  return {
    ...draft,
    masteryRecords: nextMastery,
    masteryHistory: nextHistory,
    updatedAt: nowMs,
  };
}

import type {
  LearningDiagnosisRecord,
  LearningEvidenceEvent,
  StudySet,
} from '../types';
import { appendEvidenceWithArchive } from './learningEvidence';
import { updateRetentionStatesFromEvidence } from './knowledgeRetention';
import { computeAllConceptMastery, recordMasterySnapshot } from './masteryAnalytics';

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

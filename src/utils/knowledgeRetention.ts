import type {
  ConceptRetentionState,
  LearningEvidenceEvent,
  RetrievalFormat,
  ReviewQueueItem,
  StudySet,
} from '../types';
import { isLearningDependencyEdge } from './knowledgeArchitecture';
import { isRetrievalEvidence } from './learningEvidence';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REVIEW_HISTORY = 100;
const MIN_EASE_FACTOR = 1.3;
const DEFAULT_EASE_FACTOR = 2.5;

/**
 * Creates a fresh classic SM-2 retention state for a concept.
 */
export function createInitialRetentionState(
  conceptId: string,
  nowMs = Date.now()
): ConceptRetentionState {
  return {
    conceptId,
    algorithm: 'sm2-v1',
    stateVersion: 1,
    repetitions: 0,
    intervalDays: 0,
    easeFactor: DEFAULT_EASE_FACTOR,
    lapses: 0,
    totalReviews: 0,
    lastReviewedAt: nowMs,
    nextReviewAt: nowMs,
    lastQuality: 0,
    lastFormat: 'mcq',
    reviewHistory: [],
  };
}

/**
 * Classic verified SM-2 update rule (algorithm: 'sm2-v1', stateVersion: 1).
 * - `quality` is clamped to integer 0..5.
 * - `q < 3`: reset `repetitions = 0`, `intervalDays = 1`, increment `lapses`.
 * - `q >= 3`: rep 0 -> 1d, rep 1 -> 6d, rep n -> round(intervalDays * easeFactor), increment `repetitions`.
 * - `EF' = max(1.3, EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))`.
 * - Does NOT compute or overwrite mastery score (retention schedule != mastery).
 */
export function applySm2Review(
  previous: ConceptRetentionState | undefined,
  conceptId: string,
  quality: number,
  format: RetrievalFormat,
  nowMs = Date.now(),
  evidenceId?: string
): ConceptRetentionState {
  const base = previous ?? createInitialRetentionState(conceptId, nowMs);
  const q = Math.max(0, Math.min(5, Math.round(quality)));

  let repetitions = base.repetitions;
  let intervalDays = base.intervalDays;
  let lapses = base.lapses;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
    lapses += 1;
  } else {
    if (repetitions === 0) {
      intervalDays = 1;
    } else if (repetitions === 1) {
      intervalDays = 6;
    } else {
      intervalDays = Math.max(1, Math.round(intervalDays * base.easeFactor));
    }
    repetitions += 1;
  }

  const delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
  const easeFactor = Math.max(MIN_EASE_FACTOR, Number((base.easeFactor + delta).toFixed(4)));
  const nextReviewAt = nowMs + intervalDays * DAY_MS;

  const entry = {
    reviewedAt: nowMs,
    quality: q,
    format,
    intervalDaysAfter: intervalDays,
    easeFactorAfter: easeFactor,
    evidenceId,
  };
  const nextHistory = [...(base.reviewHistory || []), entry];
  const boundedHistory =
    nextHistory.length > MAX_REVIEW_HISTORY
      ? nextHistory.slice(nextHistory.length - MAX_REVIEW_HISTORY)
      : nextHistory;

  return {
    conceptId: base.conceptId || conceptId,
    algorithm: 'sm2-v1',
    stateVersion: 1,
    repetitions,
    intervalDays,
    easeFactor,
    lapses,
    totalReviews: (base.totalReviews || 0) + 1,
    lastReviewedAt: nowMs,
    nextReviewAt,
    lastQuality: q,
    lastFormat: format,
    reviewHistory: boundedHistory,
  };
}

/**
 * Transparent interval-based forgetting risk estimate in [0, 1].
 * At elapsedDays === intervalDays, risk is 0.50; grows smoothly toward 1.0 as overdue increases.
 */
export function computeForgettingRisk(state: ConceptRetentionState, nowMs = Date.now()): number {
  const elapsedDays = Math.max(0, (nowMs - state.lastReviewedAt) / DAY_MS);
  const stabilityDays = Math.max(1, state.intervalDays || 1);
  const risk = 1 - Math.pow(2, -elapsedDays / stabilityDays);
  return Number(Math.max(0, Math.min(1, risk)).toFixed(4));
}

export interface MappedRetrievalQuality {
  quality: number; // 0..5
  format: RetrievalFormat;
  weight: number;
}

/**
 * Maps a shared LearningEvidenceEvent into an SM-2 retrieval quality grade (0..5).
 * Returns null for non-retrieval / passive events (`activity_started`, `activity_completed`, etc.).
 * Recognition MCQ correctness is capped at 4; free-recall Feynman/transfer/short-answer can reach 5.
 */
export function mapEvidenceToRetrievalQuality(
  event: LearningEvidenceEvent
): MappedRetrievalQuality | null {
  if (!isRetrievalEvidence(event)) return null;

  switch (event.outcomeKind) {
    case 'correct_response': {
      const qType = event.questionType || 'single_choice';
      const isConstructed =
        qType === 'short_answer' ||
        qType === 'active_passive_rewrite' ||
        qType === 'error_correction';
      if (isConstructed) {
        return { quality: 5, format: 'constructed_response', weight: 1.2 };
      }
      return { quality: 4, format: 'mcq', weight: 1.0 };
    }
    case 'partial_response':
      return { quality: 3, format: 'constructed_response', weight: 0.9 };
    case 'incorrect_response':
      return {
        quality: 1,
        format: event.questionType === 'short_answer' ? 'constructed_response' : 'mcq',
        weight: 1.0,
      };
    case 'feynman_evaluation': {
      const s = event.scoreNormalized ?? 0;
      const quality = s >= 0.85 ? 5 : s >= 0.7 ? 4 : s >= 0.5 ? 3 : s >= 0.3 ? 2 : 1;
      return { quality, format: 'feynman', weight: 1.3 };
    }
    case 'retrieval_known':
      return { quality: 4, format: 'flashcard', weight: 0.9 };
    case 'retrieval_learning':
      return { quality: 2, format: 'flashcard', weight: 0.9 };
    case 'prediction_evaluated': {
      const s = event.scoreNormalized ?? 0;
      return { quality: s >= 0.8 ? 4 : s >= 0.5 ? 3 : 2, format: 'active_learning', weight: 0.9 };
    }
    case 'transfer_evaluated': {
      const s = event.scoreNormalized ?? 0;
      return { quality: s >= 0.85 ? 5 : s >= 0.55 ? 3 : 1, format: 'transfer', weight: 1.35 };
    }
    default:
      return null;
  }
}

/**
 * Applies a batch of evidence events to a retention state map, updating only concepts
 * associated with valid retrieval evidence.
 */
export function updateRetentionStatesFromEvidence(
  existing: Record<string, ConceptRetentionState> | undefined,
  events: LearningEvidenceEvent[]
): Record<string, ConceptRetentionState> {
  const next: Record<string, ConceptRetentionState> = { ...(existing || {}) };
  let mutated = false;

  for (const ev of events) {
    const mapped = mapEvidenceToRetrievalQuality(ev);
    if (!mapped) continue;
    for (const cid of ev.conceptIds) {
      if (!cid) continue;
      // Avoid double-applying the exact same evidenceId to the same concept
      const prev = next[cid];
      if (prev && ev.evidenceId && prev.reviewHistory.some((r) => r.evidenceId === ev.evidenceId)) {
        continue;
      }
      next[cid] = applySm2Review(
        prev,
        cid,
        mapped.quality,
        mapped.format,
        ev.recordedAt,
        ev.evidenceId
      );
      mutated = true;
    }
  }

  return mutated ? next : existing || next;
}

/**
 * Builds a sorted, explainable SM-2 concept review queue.
 * Considers overdue duration, forgetting risk, prior lapses, whether the concept is a
 * prerequisite for downstream concepts, and learner-pinned priority concepts.
 */
export function buildReviewQueue(studySet: StudySet, nowMs = Date.now()): ReviewQueueItem[] {
  const states = studySet.retentionStates || {};
  const entries = Object.values(states);
  if (entries.length === 0) return [];

  const kg = studySet.knowledgeGraph;
  const labelById = new Map<string, string>((kg?.nodes || []).map((n) => [n.id, n.label]));

  // Identify concepts that act as prerequisites for other concepts
  const prereqOfOthers = new Set<string>();
  for (const edge of kg?.edges || []) {
    if (!isLearningDependencyEdge(edge)) continue;
    if (edge.relationType === 'PREREQUISITE_OF') prereqOfOthers.add(edge.from);
    if (edge.relationType === 'DEPENDS_ON' || edge.relationType === 'DERIVED_FROM') {
      prereqOfOthers.add(edge.to);
    }
  }

  const prioritySet = new Set(studySet.learnerGoals?.priorityConceptIds || []);
  const items: ReviewQueueItem[] = [];

  for (const state of entries) {
    if (state.totalReviews <= 0) continue;
    const diffDays = (nowMs - state.nextReviewAt) / DAY_MS;
    const isDue = diffDays >= 0;
    const overdueDays = isDue ? Number(diffDays.toFixed(1)) : 0;
    const daysUntilDue = isDue ? 0 : Number(Math.abs(diffDays).toFixed(1));
    const forgettingRisk = computeForgettingRisk(state, nowMs);
    const isPrereq = prereqOfOthers.has(state.conceptId);
    const isPriority = prioritySet.has(state.conceptId);

    let priorityScore = forgettingRisk * 50;
    const reasons: string[] = [];

    if (isDue) {
      priorityScore += 25 + Math.min(35, overdueDays * 5);
      reasons.push(
        overdueDays >= 1
          ? `Terlambat review ${Math.floor(overdueDays)} hari.`
          : 'Sudah jatuh tempo review hari ini.'
      );
    } else if (forgettingRisk >= 0.4) {
      reasons.push(`Risiko lupa estimasi ${Math.round(forgettingRisk * 100)}%.`);
    } else {
      reasons.push(`Jadwal review berikutnya dalam ${Math.ceil(daysUntilDue)} hari.`);
    }

    if (state.lapses > 0) {
      priorityScore += Math.min(20, state.lapses * 6);
      reasons.push(`Pernah gagal ingat ${state.lapses}× sebelumnya.`);
    }
    if (isPrereq) {
      priorityScore += 15;
      reasons.push('Menjadi prasyarat bagi konsep lain.');
    }
    if (isPriority) {
      priorityScore += 18;
      reasons.push('Ditandai sebagai konsep prioritas olehmu.');
    }

    items.push({
      conceptId: state.conceptId,
      conceptLabel: labelById.get(state.conceptId) || state.conceptId,
      state,
      isDue,
      overdueDays,
      daysUntilDue,
      forgettingRisk,
      priorityScore: Number(priorityScore.toFixed(2)),
      isPrerequisiteForOthers: isPrereq,
      isLearnerPriority: isPriority,
      reasons,
    });
  }

  return items.sort((a, b) => {
    if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return a.conceptId.localeCompare(b.conceptId);
  });
}

/**
 * Selects related concepts for interleaved review using ONLY connected Knowledge Graph edges
 * (`CONTRASTS_WITH`, shared prerequisite, `RELATED_TO`). Never injects unrelated disconnected nodes.
 */
export function selectInterleavedConcepts(
  studySet: StudySet,
  seedConceptIds: string[],
  maxCount = 4
): string[] {
  const kg = studySet.knowledgeGraph;
  const result = Array.from(new Set(seedConceptIds.filter(Boolean)));
  if (!kg || result.length === 0 || result.length >= maxCount) {
    return result.slice(0, maxCount);
  }

  const validIds = new Set(kg.nodes.map((n) => n.id));
  const selected = new Set(result.filter((id) => validIds.has(id)));
  const ordered = Array.from(selected);
  const candidateScores = new Map<string, number>();

  const bump = (id: string, score: number) => {
    if (!validIds.has(id) || selected.has(id)) return;
    candidateScores.set(id, (candidateScores.get(id) || 0) + score);
  };

  for (const seed of ordered) {
    for (const edge of kg.edges) {
      const other = edge.from === seed ? edge.to : edge.to === seed ? edge.from : null;
      if (!other || other === seed) continue;
      if (edge.relationType === 'CONTRASTS_WITH') bump(other, 3);
      else if (edge.relationType === 'RELATED_TO' || edge.relationType === 'APPLIED_IN') bump(other, 1.5);
    }

    // Shared prerequisite boost
    const seedPrereqs = new Set<string>();
    for (const edge of kg.edges) {
      if (!isLearningDependencyEdge(edge)) continue;
      if (edge.relationType === 'PREREQUISITE_OF' && edge.to === seed) seedPrereqs.add(edge.from);
      if ((edge.relationType === 'DEPENDS_ON' || edge.relationType === 'DERIVED_FROM') && edge.from === seed) {
        seedPrereqs.add(edge.to);
      }
    }
    for (const edge of kg.edges) {
      if (!isLearningDependencyEdge(edge)) continue;
      if (edge.relationType === 'PREREQUISITE_OF' && seedPrereqs.has(edge.from)) bump(edge.to, 2);
      if ((edge.relationType === 'DEPENDS_ON' || edge.relationType === 'DERIVED_FROM') && seedPrereqs.has(edge.to)) {
        bump(edge.from, 2);
      }
    }
  }

  const ranked = Array.from(candidateScores.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => id);

  for (const id of ranked) {
    if (ordered.length >= maxCount) break;
    ordered.push(id);
  }
  return ordered;
}

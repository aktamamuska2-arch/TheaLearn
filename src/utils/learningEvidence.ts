import type {
  ActiveLearningPattern,
  CapabilityDimension,
  FeynmanSession,
  FlashcardItem,
  LearningEvidenceEvent,
  LearningEvidenceOutcomeKind,
  LearningEvidenceSourceType,
  LikertLevel,
  QuestionItem,
} from '../types';

/**
 * Bounded event retention limit so local storage remains predictable.
 * Policy: oldest non-evaluative / oldest events are dropped first when exceeded.
 */
export const MAX_LEARNING_EVIDENCE_EVENTS = 2500;

let fallbackCounter = 0;

function nextEvidenceId(prefix: string, nowMs: number): string {
  fallbackCounter = (fallbackCounter + 1) % 100000;
  return `${prefix}_${nowMs}_${fallbackCounter}`;
}

const NON_EVALUATIVE_OUTCOMES = new Set<LearningEvidenceOutcomeKind>([
  'activity_started',
  'activity_completed',
  'activity_abandoned',
]);

const RETRIEVAL_OUTCOMES = new Set<LearningEvidenceOutcomeKind>([
  'correct_response',
  'partial_response',
  'incorrect_response',
  'feynman_evaluation',
  'retrieval_known',
  'retrieval_learning',
  'prediction_evaluated',
  'transfer_evaluated',
]);

export function isEvaluativeOutcome(outcomeKind: LearningEvidenceOutcomeKind): boolean {
  return !NON_EVALUATIVE_OUTCOMES.has(outcomeKind);
}

export function isRetrievalEvidence(event: Pick<LearningEvidenceEvent, 'isRetrieval' | 'outcomeKind'>): boolean {
  return event.isRetrieval === true && RETRIEVAL_OUTCOMES.has(event.outcomeKind);
}

export interface CreateEvidenceInput {
  evidenceId?: string;
  dedupeKey?: string;
  conceptIds: string[];
  sourceType: LearningEvidenceSourceType;
  outcomeKind: LearningEvidenceOutcomeKind;
  dimension: CapabilityDimension;
  scoreNormalized?: number;
  isCorrect?: boolean;
  isEvaluative?: boolean;
  isRetrieval?: boolean;
  questionId?: string;
  sectionId?: string;
  sessionId?: string;
  activityPattern?: ActiveLearningPattern;
  questionType?: string;
  difficultyLikert?: LikertLevel;
  weight?: number;
  recordedAt?: number;
  metadata?: Record<string, string | number | boolean>;
}

export function createEvidenceEvent(input: CreateEvidenceInput): LearningEvidenceEvent {
  const recordedAt = typeof input.recordedAt === 'number' ? input.recordedAt : Date.now();
  const conceptIds = Array.from(
    new Set((input.conceptIds || []).map((c) => String(c || '').trim()).filter(Boolean))
  );
  // Strict invariant: bare activity_started / activity_completed / activity_abandoned are NEVER evaluative
  const evaluative = isEvaluativeOutcome(input.outcomeKind)
    ? input.isEvaluative !== false
    : false;
  const retrieval = evaluative && RETRIEVAL_OUTCOMES.has(input.outcomeKind)
    ? input.isRetrieval !== false
    : false;

  const clampedScore =
    typeof input.scoreNormalized === 'number' && Number.isFinite(input.scoreNormalized)
      ? Math.max(0, Math.min(1, Number(input.scoreNormalized.toFixed(4))))
      : evaluative && typeof input.isCorrect === 'boolean'
      ? input.isCorrect
        ? 1
        : 0
      : undefined;

  return {
    evidenceId: input.evidenceId || nextEvidenceId('ev', recordedAt),
    dedupeKey: input.dedupeKey,
    conceptIds,
    sourceType: input.sourceType,
    outcomeKind: input.outcomeKind,
    dimension: input.dimension,
    scoreNormalized: clampedScore,
    isCorrect: input.isCorrect,
    isEvaluative: evaluative,
    isRetrieval: retrieval,
    questionId: input.questionId,
    sectionId: input.sectionId,
    sessionId: input.sessionId,
    activityPattern: input.activityPattern,
    questionType: input.questionType,
    difficultyLikert: input.difficultyLikert,
    weight: typeof input.weight === 'number' && input.weight > 0 ? input.weight : 1,
    recordedAt,
    metadata: input.metadata,
  };
}

/**
 * Idempotently appends one or more evidence events by `evidenceId` and `dedupeKey`,
 * keeping the log bounded at `MAX_LEARNING_EVIDENCE_EVENTS`.
 */
export function appendEvidenceEvent(
  existing: LearningEvidenceEvent[] | undefined,
  incoming: LearningEvidenceEvent | LearningEvidenceEvent[]
): LearningEvidenceEvent[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  const toAdd = Array.isArray(incoming) ? incoming : [incoming];
  if (toAdd.length === 0) return list;

  const seenIds = new Set(list.map((e) => e.evidenceId));
  const seenKeys = new Set(list.map((e) => e.dedupeKey).filter((k): k is string => Boolean(k)));
  let mutated = false;

  for (const ev of toAdd) {
    if (!ev || !ev.evidenceId) continue;
    if (seenIds.has(ev.evidenceId)) continue;
    if (ev.dedupeKey && seenKeys.has(ev.dedupeKey)) continue;
    list.push(ev);
    seenIds.add(ev.evidenceId);
    if (ev.dedupeKey) seenKeys.add(ev.dedupeKey);
    mutated = true;
  }

  if (!mutated) return existing || list;

  if (list.length <= MAX_LEARNING_EVIDENCE_EVENTS) {
    return list;
  }

  // Drop oldest non-evaluative entries first; if still over cap, drop oldest entries overall
  const excess = list.length - MAX_LEARNING_EVIDENCE_EVENTS;
  const nonEvalIndices: number[] = [];
  for (let i = 0; i < list.length && nonEvalIndices.length < excess; i += 1) {
    if (!list[i].isEvaluative) nonEvalIndices.push(i);
  }
  const dropSet = new Set(nonEvalIndices);
  const pruned = list.filter((_ev, idx) => !dropSet.has(idx));
  if (pruned.length <= MAX_LEARNING_EVIDENCE_EVENTS) return pruned;
  return pruned.slice(pruned.length - MAX_LEARNING_EVIDENCE_EVENTS);
}

function inferQuestionDimension(question: QuestionItem): CapabilityDimension {
  const qType = question.questionType || 'single_choice';
  if (qType === 'short_answer' || qType === 'active_passive_rewrite') {
    return 'retrieval';
  }
  if (
    qType === 'drag_drop' ||
    (Array.isArray(question.proceduralSteps) && question.proceduralSteps.length > 0) ||
    (Array.isArray(question.solutionSteps) && question.solutionSteps.length >= 2)
  ) {
    return 'procedural';
  }
  if (question.difficultyLikert >= 5) {
    return 'transfer';
  }
  if (question.difficultyLikert >= 3 || qType === 'multiple_choice' || qType === 'categorical_matrix') {
    return 'conceptual';
  }
  return 'recognition';
}

export function createAssessmentEvidence(params: {
  question: QuestionItem;
  isCorrect: boolean;
  sourceType: 'smart_study' | 'test' | 'concept_drill';
  conceptIds?: string[];
  sessionId?: string;
  attemptIndex?: number;
  recordedAt?: number;
}): LearningEvidenceEvent {
  const recordedAt = params.recordedAt ?? Date.now();
  const conceptIds =
    params.conceptIds && params.conceptIds.length > 0
      ? params.conceptIds
      : params.question.targetConceptIds || [];
  const attempt = params.attemptIndex ?? 1;
  return createEvidenceEvent({
    dedupeKey: `assess:${params.sourceType}:${params.sessionId || 'default'}:${params.question.id}:${attempt}`,
    conceptIds,
    sourceType: params.sourceType,
    outcomeKind: params.isCorrect ? 'correct_response' : 'incorrect_response',
    dimension: inferQuestionDimension(params.question),
    isCorrect: params.isCorrect,
    scoreNormalized: params.isCorrect ? 1 : 0,
    isEvaluative: true,
    isRetrieval: true,
    questionId: params.question.id,
    sessionId: params.sessionId,
    questionType: params.question.questionType || 'single_choice',
    difficultyLikert: params.question.difficultyLikert,
    weight: params.sourceType === 'test' ? 1.25 : 1.0,
    recordedAt,
  });
}

export function createFeynmanEvidence(params: {
  session: FeynmanSession;
  conceptIds?: string[];
  recordedAt?: number;
}): LearningEvidenceEvent | null {
  const evaluation = params.session.latestEvaluation;
  if (!evaluation) return null;
  const recordedAt = params.recordedAt ?? params.session.updatedAt ?? Date.now();
  const conceptIds =
    params.conceptIds && params.conceptIds.length > 0
      ? params.conceptIds
      : params.session.conceptIds || [];
  const avgScore =
    ((evaluation.scoreClarity || 0) +
      (evaluation.scoreLogic || 0) +
      (evaluation.scoreAnalogy || 0)) /
    15; // 3 * 5 = 15
  const clamped = Math.max(0, Math.min(1, avgScore));
  return createEvidenceEvent({
    dedupeKey: `feynman:${params.session.id}:${params.session.turns.length}:${evaluation.statusLabel}`,
    conceptIds,
    sourceType: 'feynman',
    outcomeKind: 'feynman_evaluation',
    dimension: 'conceptual',
    scoreNormalized: clamped,
    isCorrect: evaluation.isMastered || clamped >= 0.72,
    isEvaluative: true,
    isRetrieval: true,
    sessionId: params.session.id,
    activityPattern: 'explain_back',
    weight: 1.35,
    recordedAt,
    metadata: {
      clarity: evaluation.scoreClarity,
      logic: evaluation.scoreLogic,
      analogy: evaluation.scoreAnalogy,
      statusLabel: evaluation.statusLabel,
    },
  });
}

export function createFlashcardEvidence(params: {
  card: FlashcardItem;
  outcome: 'known' | 'learning';
  conceptIds?: string[];
  recordedAt?: number;
}): LearningEvidenceEvent {
  const recordedAt = params.recordedAt ?? Date.now();
  const conceptIds =
    params.conceptIds && params.conceptIds.length > 0
      ? params.conceptIds
      : params.card.conceptIds || [];
  return createEvidenceEvent({
    dedupeKey: `fc:${params.card.id}:${params.card.reviewCount + 1}:${params.outcome}:${recordedAt}`,
    conceptIds,
    sourceType: 'flashcard',
    outcomeKind: params.outcome === 'known' ? 'retrieval_known' : 'retrieval_learning',
    dimension: 'recall',
    scoreNormalized: params.outcome === 'known' ? 0.85 : 0.25,
    isCorrect: params.outcome === 'known',
    isEvaluative: true,
    isRetrieval: true,
    difficultyLikert: params.card.difficultyLikert,
    activityPattern: 'retrieval_flashcard',
    weight: 0.75,
    recordedAt,
    metadata: { flashcardId: params.card.id },
  });
}

export function createActiveLearningEvidence(params: {
  sessionId: string;
  pattern: ActiveLearningPattern;
  conceptIds: string[];
  outcomeKind: LearningEvidenceOutcomeKind;
  dimension: CapabilityDimension;
  scoreNormalized?: number;
  isCorrect?: boolean;
  questionId?: string;
  sectionId?: string;
  recordedAt?: number;
  metadata?: Record<string, string | number | boolean>;
}): LearningEvidenceEvent {
  const recordedAt = params.recordedAt ?? Date.now();
  return createEvidenceEvent({
    dedupeKey: `al:${params.sessionId}:${params.outcomeKind}`,
    conceptIds: params.conceptIds,
    sourceType: 'active_learning',
    outcomeKind: params.outcomeKind,
    dimension: params.dimension,
    scoreNormalized: params.scoreNormalized,
    isCorrect: params.isCorrect,
    questionId: params.questionId,
    sectionId: params.sectionId,
    sessionId: params.sessionId,
    activityPattern: params.pattern,
    weight: params.pattern === 'transfer_challenge' ? 1.4 : 1.0,
    recordedAt,
    metadata: params.metadata,
  });
}

export function getEvidenceForConcept(
  events: LearningEvidenceEvent[] | undefined,
  conceptId: string
): LearningEvidenceEvent[] {
  if (!Array.isArray(events) || !conceptId) return [];
  return events.filter((ev) => ev.conceptIds.includes(conceptId));
}

export function getEvaluativeEvidenceForConcept(
  events: LearningEvidenceEvent[] | undefined,
  conceptId: string
): LearningEvidenceEvent[] {
  return getEvidenceForConcept(events, conceptId).filter(
    (ev) => ev.isEvaluative && isEvaluativeOutcome(ev.outcomeKind)
  );
}

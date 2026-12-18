import type {
  ActiveLearningPattern,
  CapabilityDimension,
  DistractorMisconceptionCategory,
  FeynmanSession,
  FlashcardItem,
  LearningEvaluationMethod,
  LearningEvaluationStatus,
  LearningEvidenceClass,
  LearningEvidenceEvent,
  LearningEvidenceOutcomeKind,
  LearningEvidenceSourceType,
  LikertLevel,
  PrunedEvidenceArchiveSummary,
  QuestionItem,
} from '../types';

/**
 * Bounded event retention limit so local storage remains predictable.
 * Policy: oldest telemetry -> self_report -> legacy_unverified -> oldest evaluated_performance
 * are dropped first; pruned evaluated events are summarized into `PrunedEvidenceArchiveSummary`.
 */
export const MAX_LEARNING_EVIDENCE_EVENTS = 2500;
export const EVIDENCE_EVALUATOR_VERSIONS = {
  answerKey: 'answer-key-v2',
  deterministicRule: 'deterministic-rule-v2',
  feynmanRubric: 'feynman-rubric-v2',
  flashcardRecall: 'flashcard-recall-v2',
} as const;

let fallbackCounter = 0;

function nextEvidenceId(prefix: string, nowMs: number): string {
  fallbackCounter = (fallbackCounter + 1) % 100000;
  return `${prefix}_${nowMs}_${fallbackCounter}`;
}

/**
 * Strict explicit allowlist of outcome kinds permitted to represent objective evaluated performance.
 * Unknown or legacy completion-scored outcome kinds (`guided_application_completed`, `contrast_completed`)
 * return false by default.
 */
export const EVALUATIVE_OUTCOMES = new Set<LearningEvidenceOutcomeKind>([
  'correct_response',
  'partial_response',
  'incorrect_response',
  'feynman_evaluation',
  'retrieval_known',
  'retrieval_learning',
  'guided_problem_evaluated',
  'contrast_evaluated',
  'prediction_evaluated',
  'transfer_evaluated',
]);

export const RETRIEVAL_OUTCOMES = new Set<LearningEvidenceOutcomeKind>([
  'correct_response',
  'partial_response',
  'incorrect_response',
  'feynman_evaluation',
  'retrieval_known',
  'retrieval_learning',
  'guided_problem_evaluated',
  'contrast_evaluated',
  'prediction_evaluated',
  'transfer_evaluated',
]);

const TELEMETRY_OUTCOMES = new Set<LearningEvidenceOutcomeKind>([
  'activity_started',
  'activity_completed',
  'activity_abandoned',
  'hint_revealed',
  'activity_skipped',
  'note_submitted',
]);

const SELF_REPORT_OUTCOMES = new Set<LearningEvidenceOutcomeKind>([
  'confidence_reported',
  'self_rating_reported',
]);

const LEGACY_UNVERIFIED_OUTCOMES = new Set<LearningEvidenceOutcomeKind>([
  'guided_application_completed',
  'contrast_completed',
]);

const VALID_EVIDENCE_CLASSES = new Set<LearningEvidenceClass>([
  'telemetry',
  'self_report',
  'evaluated_performance',
  'legacy_unverified',
]);

const VALID_EVALUATION_STATUSES = new Set<LearningEvaluationStatus>([
  'evaluated',
  'unevaluated',
  'uncertain',
  'needs_review',
]);

/**
 * Returns true ONLY if `outcomeKind` is in the explicit evaluative allowlist.
 * Any unknown, telemetry, self-report, or legacy completion outcome returns false.
 */
export function isEvaluativeOutcome(outcomeKind: string): boolean {
  return EVALUATIVE_OUTCOMES.has(outcomeKind as LearningEvidenceOutcomeKind);
}

/**
 * Strict guard: returns true ONLY when an event is verified `evaluated_performance`
 * with status `evaluated`, `isEvaluative === true`, allowlisted `outcomeKind`, and a
 * real score or boolean correctness value.
 * Telemetry, self-report, legacy_unverified, uncertain, and needs_review return false.
 */
export function isEvaluatedPerformanceEvent(
  event: Pick<
    LearningEvidenceEvent,
    | 'evidenceClass'
    | 'evaluationStatus'
    | 'evaluationMethod'
    | 'isEvaluative'
    | 'outcomeKind'
    | 'scoreNormalized'
    | 'isCorrect'
  > | null | undefined
): boolean {
  if (!event) return false;
  if (event.evidenceClass !== 'evaluated_performance') return false;
  if (event.evaluationStatus !== 'evaluated') return false;
  if (event.evaluationMethod === 'self_report' || event.evaluationMethod === 'none') return false;
  if (event.isEvaluative !== true) return false;
  if (!isEvaluativeOutcome(event.outcomeKind)) return false;
  const hasScore =
    (typeof event.scoreNormalized === 'number' && Number.isFinite(event.scoreNormalized)) ||
    typeof event.isCorrect === 'boolean';
  return hasScore;
}

/**
 * Strict guard for P6 SM-2 eligibility: must be a valid evaluated performance event,
 * flagged as retrieval, in the retrieval allowlist, AND NOT answered after the answer
 * was already exposed.
 */
export function isEligibleRetrievalEvent(
  event: Pick<
    LearningEvidenceEvent,
    | 'evidenceClass'
    | 'evaluationStatus'
    | 'evaluationMethod'
    | 'isEvaluative'
    | 'isRetrieval'
    | 'outcomeKind'
    | 'scoreNormalized'
    | 'isCorrect'
    | 'answerExposedBeforeResponse'
  > | null | undefined
): boolean {
  if (!isEvaluatedPerformanceEvent(event)) return false;
  if (!event || event.isRetrieval !== true) return false;
  if (!RETRIEVAL_OUTCOMES.has(event.outcomeKind)) return false;
  if (event.answerExposedBeforeResponse === true) return false;
  return true;
}

/**
 * Backward-compatible alias that delegates to `isEligibleRetrievalEvent`.
 */
export function isRetrievalEvidence(
  event: Pick<
    LearningEvidenceEvent,
    | 'evidenceClass'
    | 'evaluationStatus'
    | 'evaluationMethod'
    | 'isEvaluative'
    | 'isRetrieval'
    | 'outcomeKind'
    | 'scoreNormalized'
    | 'isCorrect'
    | 'answerExposedBeforeResponse'
  > | null | undefined
): boolean {
  return isEligibleRetrievalEvent(event);
}

export interface CreateEvidenceInput {
  evidenceId?: string;
  dedupeKey?: string;
  conceptIds: string[];
  sourceType: LearningEvidenceSourceType;
  outcomeKind: LearningEvidenceOutcomeKind;
  dimension: CapabilityDimension;
  evidenceClass?: LearningEvidenceClass;
  evaluationStatus?: LearningEvaluationStatus;
  evaluationMethod?: LearningEvaluationMethod;
  assessmentType?: string;
  optionId?: string;
  selectedOptionIndex?: number;
  evaluatorVersion?: string;
  sourceReferences?: string[];
  confidence?: number;
  reliability?: number;
  hintsUsedBeforeAnswer?: number;
  answerExposedBeforeResponse?: boolean;
  contextKey?: string;
  legacyReason?: string;
  distractorCategory?: DistractorMisconceptionCategory;
  misconceptionHypothesis?: string;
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

function clampUnit(value: number | undefined, fallback: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, Number(value.toFixed(4))));
}

function inferDefaultMethod(
  outcomeKind: LearningEvidenceOutcomeKind,
  evidenceClass: LearningEvidenceClass
): LearningEvaluationMethod {
  if (evidenceClass === 'self_report') return 'self_report';
  if (evidenceClass === 'telemetry' || evidenceClass === 'legacy_unverified') return 'none';
  if (outcomeKind === 'feynman_evaluation') return 'rubric_ai';
  if (outcomeKind === 'retrieval_known' || outcomeKind === 'retrieval_learning') {
    return 'flashcard_recall';
  }
  if (outcomeKind === 'contrast_evaluated') return 'deterministic_rule';
  return 'answer_key';
}

export function createEvidenceEvent(input: CreateEvidenceInput): LearningEvidenceEvent {
  const recordedAt =
    typeof input.recordedAt === 'number' && Number.isFinite(input.recordedAt)
      ? input.recordedAt
      : Date.now();
  const conceptIds = Array.from(
    new Set((input.conceptIds || []).map((c) => String(c || '').trim()).filter(Boolean))
  );

  const allowlisted = isEvaluativeOutcome(input.outcomeKind);

  // Determine evidenceClass strictly (non-allowlisted outcomes can NEVER be evaluated_performance)
  let evidenceClass: LearningEvidenceClass;
  if (TELEMETRY_OUTCOMES.has(input.outcomeKind)) {
    evidenceClass = 'telemetry';
  } else if (SELF_REPORT_OUTCOMES.has(input.outcomeKind) || input.evaluationMethod === 'self_report') {
    evidenceClass = 'self_report';
  } else if (LEGACY_UNVERIFIED_OUTCOMES.has(input.outcomeKind)) {
    evidenceClass = 'legacy_unverified';
  } else if (!allowlisted) {
    evidenceClass = 'telemetry';
  } else if (
    input.evidenceClass &&
    VALID_EVIDENCE_CLASSES.has(input.evidenceClass)
  ) {
    evidenceClass = input.evidenceClass;
  } else if (input.isEvaluative === false) {
    evidenceClass = 'telemetry';
  } else {
    evidenceClass = 'evaluated_performance';
  }

  let evaluationStatus: LearningEvaluationStatus;
  if (evidenceClass === 'evaluated_performance') {
    evaluationStatus =
      input.evaluationStatus && VALID_EVALUATION_STATUSES.has(input.evaluationStatus)
        ? input.evaluationStatus
        : 'evaluated';
  } else {
    evaluationStatus =
      input.evaluationStatus === 'uncertain' || input.evaluationStatus === 'needs_review'
        ? input.evaluationStatus
        : 'unevaluated';
  }

  const evaluationMethod: LearningEvaluationMethod =
    input.evaluationMethod ?? inferDefaultMethod(input.outcomeKind, evidenceClass);

  // Strict invariants: only evaluated_performance + evaluated + allowlisted + non-self-report method
  const evaluative =
    evidenceClass === 'evaluated_performance' &&
    evaluationStatus === 'evaluated' &&
    evaluationMethod !== 'self_report' &&
    evaluationMethod !== 'none' &&
    allowlisted &&
    input.isEvaluative !== false;

  const answerExposed = input.answerExposedBeforeResponse === true;
  const retrieval =
    evaluative &&
    RETRIEVAL_OUTCOMES.has(input.outcomeKind) &&
    !answerExposed &&
    input.isRetrieval !== false;

  const clampedScore =
    typeof input.scoreNormalized === 'number' && Number.isFinite(input.scoreNormalized)
      ? Math.max(0, Math.min(1, Number(input.scoreNormalized.toFixed(4))))
      : evaluative && typeof input.isCorrect === 'boolean'
      ? input.isCorrect
        ? 1
        : 0
      : undefined;

  const finalEvaluative =
    evaluative && (clampedScore !== undefined || typeof input.isCorrect === 'boolean');
  const finalRetrieval = finalEvaluative && retrieval;

  const defaultReliability =
    evidenceClass !== 'evaluated_performance'
      ? undefined
      : evaluationMethod === 'flashcard_recall'
      ? 0.72
      : evaluationMethod === 'rubric_ai'
      ? 0.8
      : 1.0;

  const hintsUsed =
    typeof input.hintsUsedBeforeAnswer === 'number' && Number.isFinite(input.hintsUsedBeforeAnswer)
      ? Math.max(0, Math.floor(input.hintsUsedBeforeAnswer))
      : undefined;

  const sourceRefs = Array.isArray(input.sourceReferences)
    ? Array.from(new Set(input.sourceReferences.map((s) => String(s || '').trim()).filter(Boolean)))
    : undefined;

  return {
    evidenceId: input.evidenceId || nextEvidenceId('ev', recordedAt),
    dedupeKey: input.dedupeKey,
    conceptIds,
    sourceType: input.sourceType,
    outcomeKind: input.outcomeKind,
    dimension: input.dimension,
    evidenceClass,
    evaluationStatus:
      evidenceClass === 'evaluated_performance' && !finalEvaluative && evaluationStatus === 'evaluated'
        ? 'unevaluated'
        : evaluationStatus,
    evaluationMethod,
    assessmentType: input.assessmentType,
    optionId: input.optionId,
    selectedOptionIndex:
      typeof input.selectedOptionIndex === 'number' && input.selectedOptionIndex >= 0
        ? input.selectedOptionIndex
        : undefined,
    evaluatorVersion: input.evaluatorVersion,
    sourceReferences: sourceRefs && sourceRefs.length > 0 ? sourceRefs : undefined,
    confidence: clampUnit(input.confidence, undefined),
    reliability: clampUnit(input.reliability, defaultReliability),
    hintsUsedBeforeAnswer: hintsUsed,
    answerExposedBeforeResponse: answerExposed ? true : undefined,
    contextKey: input.contextKey,
    legacyReason: input.legacyReason,
    distractorCategory: input.distractorCategory,
    misconceptionHypothesis: input.misconceptionHypothesis,
    scoreNormalized: clampedScore,
    isCorrect: input.isCorrect,
    isEvaluative: finalEvaluative,
    isRetrieval: finalRetrieval,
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

export function createTelemetryEvidence(params: {
  conceptIds: string[];
  sourceType: LearningEvidenceSourceType;
  outcomeKind:
    | 'activity_started'
    | 'activity_completed'
    | 'activity_abandoned'
    | 'hint_revealed'
    | 'activity_skipped'
    | 'note_submitted';
  dimension?: CapabilityDimension;
  sessionId?: string;
  questionId?: string;
  sectionId?: string;
  activityPattern?: ActiveLearningPattern;
  dedupeKey?: string;
  recordedAt?: number;
  metadata?: Record<string, string | number | boolean>;
}): LearningEvidenceEvent {
  return createEvidenceEvent({
    ...params,
    dimension: params.dimension ?? 'conceptual',
    evidenceClass: 'telemetry',
    evaluationStatus: 'unevaluated',
    evaluationMethod: 'none',
    isEvaluative: false,
    isRetrieval: false,
  });
}

export function createSelfReportEvidence(params: {
  conceptIds: string[];
  sourceType: LearningEvidenceSourceType;
  outcomeKind: 'confidence_reported' | 'self_rating_reported';
  dimension?: CapabilityDimension;
  sessionId?: string;
  questionId?: string;
  sectionId?: string;
  activityPattern?: ActiveLearningPattern;
  dedupeKey?: string;
  recordedAt?: number;
  metadata?: Record<string, string | number | boolean>;
}): LearningEvidenceEvent {
  return createEvidenceEvent({
    ...params,
    dimension: params.dimension ?? 'conceptual',
    evidenceClass: 'self_report',
    evaluationStatus: 'unevaluated',
    evaluationMethod: 'self_report',
    isEvaluative: false,
    isRetrieval: false,
  });
}

function recordPrunedEventIntoArchive(
  archive: Record<string, PrunedEvidenceArchiveSummary>,
  ev: LearningEvidenceEvent,
  nowMs: number
): void {
  const cids = ev.conceptIds.length > 0 ? ev.conceptIds : ['_unmapped'];
  const isEval = isEvaluatedPerformanceEvent(ev);
  for (const cid of cids) {
    const prev = archive[cid];
    if (!prev) {
      archive[cid] = {
        conceptId: cid,
        prunedCount: 1,
        prunedEvaluativeCount: isEval ? 1 : 0,
        oldestRecordedAt: ev.recordedAt,
        newestRecordedAt: ev.recordedAt,
        outcomeCounts: { [ev.outcomeKind]: 1 },
        sourceCounts: { [ev.sourceType]: 1 },
        lastPrunedAt: nowMs,
      };
    } else {
      prev.prunedCount += 1;
      if (isEval) prev.prunedEvaluativeCount += 1;
      prev.oldestRecordedAt = Math.min(prev.oldestRecordedAt, ev.recordedAt);
      prev.newestRecordedAt = Math.max(prev.newestRecordedAt, ev.recordedAt);
      prev.outcomeCounts[ev.outcomeKind] = (prev.outcomeCounts[ev.outcomeKind] || 0) + 1;
      prev.sourceCounts[ev.sourceType] = (prev.sourceCounts[ev.sourceType] || 0) + 1;
      prev.lastPrunedAt = nowMs;
    }
  }
}

/**
 * Idempotently appends one or more evidence events by `evidenceId` and `dedupeKey`,
 * keeping the log bounded at `MAX_LEARNING_EVIDENCE_EVENTS`.
 * Drop priority when over cap: telemetry -> self_report -> legacy_unverified -> non-evaluative -> oldest evaluated_performance.
 * When evaluated events (or any events) are dropped, summarizes them into `archiveSummary`.
 */
export function appendEvidenceWithArchive(
  existing: LearningEvidenceEvent[] | undefined,
  incoming: LearningEvidenceEvent | LearningEvidenceEvent[],
  existingArchive?: Record<string, PrunedEvidenceArchiveSummary>,
  nowMs = Date.now()
): {
  events: LearningEvidenceEvent[];
  archiveSummary: Record<string, PrunedEvidenceArchiveSummary> | undefined;
  prunedCount: number;
} {
  const list = Array.isArray(existing) ? [...existing] : [];
  const toAdd = Array.isArray(incoming) ? incoming : [incoming];
  if (toAdd.length === 0) {
    return { events: list, archiveSummary: existingArchive, prunedCount: 0 };
  }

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

  if (!mutated) {
    return { events: existing || list, archiveSummary: existingArchive, prunedCount: 0 };
  }

  if (list.length <= MAX_LEARNING_EVIDENCE_EVENTS) {
    return { events: list, archiveSummary: existingArchive, prunedCount: 0 };
  }

  const excess = list.length - MAX_LEARNING_EVIDENCE_EVENTS;
  const dropSet = new Set<number>();

  const pickOldestMatching = (predicate: (ev: LearningEvidenceEvent) => boolean) => {
    for (let i = 0; i < list.length && dropSet.size < excess; i += 1) {
      if (dropSet.has(i)) continue;
      if (predicate(list[i])) dropSet.add(i);
    }
  };

  pickOldestMatching((ev) => ev.evidenceClass === 'telemetry' || (!ev.evidenceClass && !ev.isEvaluative));
  pickOldestMatching((ev) => ev.evidenceClass === 'self_report');
  pickOldestMatching((ev) => ev.evidenceClass === 'legacy_unverified');
  pickOldestMatching((ev) => !isEvaluatedPerformanceEvent(ev));
  pickOldestMatching(() => true);

  let nextArchive: Record<string, PrunedEvidenceArchiveSummary> | undefined = existingArchive;
  let prunedEvaluative = false;
  const droppedIndices = Array.from(dropSet);
  for (const idx of droppedIndices) {
    if (isEvaluatedPerformanceEvent(list[idx])) {
      prunedEvaluative = true;
      break;
    }
  }

  if (prunedEvaluative) {
    const cloned: Record<string, PrunedEvidenceArchiveSummary> = {};
    for (const [k, v] of Object.entries(existingArchive || {})) {
      cloned[k] = {
        ...v,
        outcomeCounts: { ...v.outcomeCounts },
        sourceCounts: { ...v.sourceCounts },
      };
    }
    for (const idx of droppedIndices) {
      if (isEvaluatedPerformanceEvent(list[idx])) {
        recordPrunedEventIntoArchive(cloned, list[idx], nowMs);
      }
    }
    nextArchive = cloned;
  }

  const pruned = list.filter((_ev, idx) => !dropSet.has(idx));
  return { events: pruned, archiveSummary: nextArchive, prunedCount: droppedIndices.length };
}

/**
 * Idempotently appends one or more evidence events by `evidenceId` and `dedupeKey`,
 * keeping the log bounded at `MAX_LEARNING_EVIDENCE_EVENTS`.
 */
export function appendEvidenceEvent(
  existing: LearningEvidenceEvent[] | undefined,
  incoming: LearningEvidenceEvent | LearningEvidenceEvent[]
): LearningEvidenceEvent[] {
  return appendEvidenceWithArchive(existing, incoming).events;
}

export interface LegacyMigrationResult {
  event: LearningEvidenceEvent;
  changed: boolean;
  downgradedToLegacy: boolean;
}

/**
 * Classifies a legacy (v1/v2) `LearningEvidenceEvent` into the strict 3-category + `legacy_unverified`
 * model without deleting any historical record. Idempotent for already-classified events.
 */
export function classifyAndMigrateLegacyEvidence(
  raw: LearningEvidenceEvent
): LegacyMigrationResult {
  const hasValidClass =
    raw.evidenceClass !== undefined && VALID_EVIDENCE_CLASSES.has(raw.evidenceClass);
  const hasValidStatus =
    raw.evaluationStatus !== undefined && VALID_EVALUATION_STATUSES.has(raw.evaluationStatus);
  const validDimension: CapabilityDimension = raw.dimension || 'recognition';

  // Already migrated? Verify strict invariants and return untouched if consistent.
  if (hasValidClass && hasValidStatus && raw.dimension) {
    const expectedEval = isEvaluatedPerformanceEvent(raw);
    const expectedRet = expectedEval && raw.isRetrieval === true && raw.answerExposedBeforeResponse !== true;
    const isConsistent =
      raw.isEvaluative === expectedEval &&
      raw.isRetrieval === expectedRet &&
      (raw.evidenceClass !== 'evaluated_performance' || isEvaluativeOutcome(raw.outcomeKind));
    if (isConsistent) {
      return { event: raw, changed: false, downgradedToLegacy: false };
    }
  }

  const kind = raw.outcomeKind;

  if (TELEMETRY_OUTCOMES.has(kind)) {
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'telemetry',
        evaluationStatus: 'unevaluated',
        evaluationMethod: 'none',
        isEvaluative: false,
        isRetrieval: false,
      },
      changed: true,
      downgradedToLegacy: false,
    };
  }

  if (SELF_REPORT_OUTCOMES.has(kind)) {
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'self_report',
        evaluationStatus: 'unevaluated',
        evaluationMethod: 'self_report',
        isEvaluative: false,
        isRetrieval: false,
      },
      changed: true,
      downgradedToLegacy: raw.isEvaluative === true,
    };
  }

  if (LEGACY_UNVERIFIED_OUTCOMES.has(kind)) {
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'legacy_unverified',
        evaluationStatus: 'unevaluated',
        evaluationMethod: 'self_report',
        isEvaluative: false,
        isRetrieval: false,
        legacyReason:
          raw.legacyReason ||
          'Legacy v1/v2 completion, self-confidence, or text-length scored activity (preserved, excluded from objective mastery).',
      },
      changed: true,
      downgradedToLegacy: true,
    };
  }

  // Legacy self-rated prediction_evaluated / transfer_evaluated from active_learning
  const looksLikeLegacySelfRatedActiveLearning =
    (kind === 'prediction_evaluated' || kind === 'transfer_evaluated') &&
    raw.sourceType === 'active_learning' &&
    raw.evaluationMethod !== 'answer_key' &&
    raw.evaluationMethod !== 'deterministic_rule' &&
    (raw.evaluationMethod === 'self_report' ||
      raw.metadata?.matchAssessment !== undefined ||
      raw.metadata?.selfRating !== undefined ||
      !raw.evaluatorVersion);

  if (looksLikeLegacySelfRatedActiveLearning) {
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'legacy_unverified',
        evaluationStatus: 'unevaluated',
        evaluationMethod: 'self_report',
        isEvaluative: false,
        isRetrieval: false,
        legacyReason:
          raw.legacyReason ||
          'Legacy v1/v2 self-rated active learning outcome (preserved, excluded from objective mastery & SM-2).',
      },
      changed: true,
      downgradedToLegacy: true,
    };
  }

  if (kind === 'correct_response' || kind === 'partial_response' || kind === 'incorrect_response') {
    const isCorrect =
      typeof raw.isCorrect === 'boolean'
        ? raw.isCorrect
        : kind === 'correct_response'
        ? true
        : kind === 'incorrect_response'
        ? false
        : undefined;
    const score =
      typeof raw.scoreNormalized === 'number' && Number.isFinite(raw.scoreNormalized)
        ? Math.max(0, Math.min(1, raw.scoreNormalized))
        : kind === 'correct_response'
        ? 1
        : kind === 'partial_response'
        ? 0.5
        : 0;
    const exposed = raw.answerExposedBeforeResponse === true;
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'evaluated_performance',
        evaluationStatus: 'evaluated',
        evaluationMethod: raw.evaluationMethod || 'answer_key',
        reliability: raw.reliability ?? 1.0,
        isCorrect,
        scoreNormalized: score,
        isEvaluative: true,
        isRetrieval: !exposed,
      },
      changed: true,
      downgradedToLegacy: false,
    };
  }

  if (kind === 'retrieval_known' || kind === 'retrieval_learning') {
    const exposed = raw.answerExposedBeforeResponse === true;
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'evaluated_performance',
        evaluationStatus: 'evaluated',
        evaluationMethod: raw.evaluationMethod || 'flashcard_recall',
        reliability: raw.reliability ?? 0.72,
        isCorrect: typeof raw.isCorrect === 'boolean' ? raw.isCorrect : kind === 'retrieval_known',
        scoreNormalized:
          typeof raw.scoreNormalized === 'number' && Number.isFinite(raw.scoreNormalized)
            ? raw.scoreNormalized
            : kind === 'retrieval_known'
            ? 0.85
            : 0.25,
        isEvaluative: true,
        isRetrieval: !exposed,
      },
      changed: true,
      downgradedToLegacy: false,
    };
  }

  if (kind === 'feynman_evaluation') {
    const hasScore =
      (typeof raw.scoreNormalized === 'number' && Number.isFinite(raw.scoreNormalized)) ||
      typeof raw.isCorrect === 'boolean';
    const exposed = raw.answerExposedBeforeResponse === true;
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'evaluated_performance',
        evaluationStatus: hasScore ? 'evaluated' : 'needs_review',
        evaluationMethod: raw.evaluationMethod || 'rubric_ai',
        reliability: raw.reliability ?? 0.8,
        isEvaluative: hasScore,
        isRetrieval: hasScore && !exposed,
      },
      changed: true,
      downgradedToLegacy: false,
    };
  }

  if (EVALUATIVE_OUTCOMES.has(kind)) {
    // e.g. guided_problem_evaluated, contrast_evaluated, or objective prediction/transfer with answer_key
    const hasScore =
      (typeof raw.scoreNormalized === 'number' && Number.isFinite(raw.scoreNormalized)) ||
      typeof raw.isCorrect === 'boolean';
    const exposed = raw.answerExposedBeforeResponse === true;
    return {
      event: {
        ...raw,
        dimension: validDimension,
        evidenceClass: 'evaluated_performance',
        evaluationStatus: hasScore ? 'evaluated' : 'unevaluated',
        evaluationMethod: raw.evaluationMethod || inferDefaultMethod(kind, 'evaluated_performance'),
        reliability: raw.reliability ?? 1.0,
        isEvaluative: hasScore,
        isRetrieval: hasScore && !exposed,
      },
      changed: true,
      downgradedToLegacy: false,
    };
  }

  // Unrecognized outcome kind -> safely preserved as legacy_unverified, never evaluative
  return {
    event: {
      ...raw,
      dimension: validDimension,
      evidenceClass: 'legacy_unverified',
      evaluationStatus: 'unevaluated',
      evaluationMethod: 'none',
      isEvaluative: false,
      isRetrieval: false,
      legacyReason: raw.legacyReason || `Unrecognized outcome kind "${String(kind)}".`,
    },
    changed: true,
    downgradedToLegacy: raw.isEvaluative === true,
  };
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
  selectedOptionIndex?: number;
  optionId?: string;
  hintsUsedBeforeAnswer?: number;
  answerExposedBeforeResponse?: boolean;
  assessmentType?: string;
  contextKey?: string;
  sourceReferences?: string[];
  distractorCategory?: DistractorMisconceptionCategory;
  misconceptionHypothesis?: string;
  dimension?: CapabilityDimension;
  recordedAt?: number;
}): LearningEvidenceEvent {
  const recordedAt = params.recordedAt ?? Date.now();
  const conceptIds =
    params.conceptIds && params.conceptIds.length > 0
      ? params.conceptIds
      : params.question.targetConceptIds || [];
  const attempt = params.attemptIndex ?? 1;
  const qType = params.question.questionType || 'single_choice';
  const sourceReferences =
    params.sourceReferences ??
    Array.from(
      new Set(
        [
          ...(params.question.evidenceIds || []),
          ...(params.question.sourceMaterialId ? [params.question.sourceMaterialId] : []),
        ].filter(Boolean)
      )
    );
  const evaluationMethod: LearningEvaluationMethod =
    qType === 'short_answer' || qType === 'active_passive_rewrite'
      ? 'deterministic_rule'
      : 'answer_key';
  return createEvidenceEvent({
    dedupeKey: `assess:${params.sourceType}:${params.sessionId || 'default'}:${params.question.id}:${attempt}`,
    conceptIds,
    sourceType: params.sourceType,
    outcomeKind: params.isCorrect ? 'correct_response' : 'incorrect_response',
    dimension: params.dimension ?? inferQuestionDimension(params.question),
    evidenceClass: 'evaluated_performance',
    evaluationStatus: 'evaluated',
    evaluationMethod,
    assessmentType: params.assessmentType ?? `${params.sourceType}:${qType}`,
    optionId: params.optionId,
    selectedOptionIndex: params.selectedOptionIndex,
    evaluatorVersion:
      evaluationMethod === 'deterministic_rule'
        ? EVIDENCE_EVALUATOR_VERSIONS.deterministicRule
        : EVIDENCE_EVALUATOR_VERSIONS.answerKey,
    sourceReferences,
    reliability: params.sourceType === 'test' ? 1.0 : 0.95,
    hintsUsedBeforeAnswer: params.hintsUsedBeforeAnswer,
    answerExposedBeforeResponse: params.answerExposedBeforeResponse,
    contextKey: params.contextKey ?? `${params.sourceType}:${params.question.id}`,
    distractorCategory: params.distractorCategory,
    misconceptionHypothesis: params.misconceptionHypothesis,
    isCorrect: params.isCorrect,
    scoreNormalized: params.isCorrect ? 1 : 0,
    isEvaluative: true,
    isRetrieval: params.answerExposedBeforeResponse !== true,
    questionId: params.question.id,
    sessionId: params.sessionId,
    questionType: qType,
    difficultyLikert: params.question.difficultyLikert,
    weight: params.sourceType === 'test' ? 1.25 : 1.0,
    recordedAt,
  });
}

function isValidRubricScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 5;
}

export function createFeynmanEvidence(params: {
  session: FeynmanSession;
  conceptIds?: string[];
  sourceReferences?: string[];
  recordedAt?: number;
}): LearningEvidenceEvent | null {
  const evaluation = params.session.latestEvaluation;
  if (!evaluation) return null;
  const recordedAt = params.recordedAt ?? params.session.updatedAt ?? Date.now();
  const conceptIds =
    params.conceptIds && params.conceptIds.length > 0
      ? params.conceptIds
      : params.session.conceptIds || [];

  const userTurns = (params.session.turns || []).filter(
    (t) => t.role === 'user' && typeof t.content === 'string' && t.content.trim().length > 0
  );
  const combinedUserText = userTurns.map((t) => t.content.trim()).join(' ').trim();
  const tokens = combinedUserText
    .toLowerCase()
    .split(/[^a-z0-9\u00c0-\u024f]+/i)
    .filter((tok) => tok.length >= 2);
  const uniqueTokenCount = new Set(tokens).size;
  const hasSubstantiveResponse =
    userTurns.length > 0 && combinedUserText.length >= 10 && tokens.length >= 3 && uniqueTokenCount >= 3;

  const scoresValid =
    isValidRubricScore(evaluation.scoreClarity) &&
    isValidRubricScore(evaluation.scoreLogic) &&
    isValidRubricScore(evaluation.scoreAnalogy);

  const sourceRefs =
    params.sourceReferences ??
    (params.session.sourceMaterialId ? [params.session.sourceMaterialId] : []);

  if (!scoresValid) {
    return createEvidenceEvent({
      dedupeKey: `feynman:${params.session.id}:${params.session.turns.length}:needs_review`,
      conceptIds,
      sourceType: 'feynman',
      outcomeKind: 'feynman_evaluation',
      dimension: 'conceptual',
      evidenceClass: 'evaluated_performance',
      evaluationStatus: 'needs_review',
      evaluationMethod: 'rubric_ai',
      assessmentType: 'feynman_rubric',
      evaluatorVersion: EVIDENCE_EVALUATOR_VERSIONS.feynmanRubric,
      sourceReferences: sourceRefs,
      confidence: 0,
      reliability: 0,
      isEvaluative: false,
      isRetrieval: false,
      sessionId: params.session.id,
      activityPattern: 'explain_back',
      recordedAt,
      metadata: {
        validationIssue: 'malformed_rubric_scores',
        statusLabel: String(evaluation.statusLabel || 'unknown'),
      },
    });
  }

  if (!hasSubstantiveResponse) {
    return createEvidenceEvent({
      dedupeKey: `feynman:${params.session.id}:${params.session.turns.length}:uncertain`,
      conceptIds,
      sourceType: 'feynman',
      outcomeKind: 'feynman_evaluation',
      dimension: 'conceptual',
      evidenceClass: 'evaluated_performance',
      evaluationStatus: 'uncertain',
      evaluationMethod: 'rubric_ai',
      assessmentType: 'feynman_rubric',
      evaluatorVersion: EVIDENCE_EVALUATOR_VERSIONS.feynmanRubric,
      sourceReferences: sourceRefs,
      confidence: 0.2,
      reliability: 0.2,
      isEvaluative: false,
      isRetrieval: false,
      sessionId: params.session.id,
      activityPattern: 'explain_back',
      recordedAt,
      metadata: {
        validationIssue: 'insufficient_user_explanation',
        wordCount: tokens.length,
        uniqueWordCount: uniqueTokenCount,
        statusLabel: String(evaluation.statusLabel || 'unknown'),
      },
    });
  }

  const avgScore =
    (evaluation.scoreClarity + evaluation.scoreLogic + evaluation.scoreAnalogy) / 15; // 3 * 5 = 15
  const clamped = Math.max(0, Math.min(1, avgScore));
  const issuePenalty = Math.min(0.2, (evaluation.detectedIssues?.length || 0) * 0.04);
  const groundedBonus = sourceRefs.length > 0 || Boolean(params.session.conceptContext) ? 0.06 : 0;
  const depthBonus = uniqueTokenCount >= 12 ? 0.06 : uniqueTokenCount >= 6 ? 0.03 : 0;
  const reliability = Math.max(0.55, Math.min(0.92, Number((0.76 + groundedBonus + depthBonus - issuePenalty).toFixed(3))));
  const confidence = Math.max(0.45, Math.min(0.9, Number((0.68 + depthBonus + groundedBonus - issuePenalty).toFixed(3))));

  return createEvidenceEvent({
    dedupeKey: `feynman:${params.session.id}:${params.session.turns.length}:${evaluation.statusLabel}`,
    conceptIds,
    sourceType: 'feynman',
    outcomeKind: 'feynman_evaluation',
    dimension: 'conceptual',
    evidenceClass: 'evaluated_performance',
    evaluationStatus: 'evaluated',
    evaluationMethod: 'rubric_ai',
    assessmentType: 'feynman_rubric',
    evaluatorVersion: EVIDENCE_EVALUATOR_VERSIONS.feynmanRubric,
    sourceReferences: sourceRefs,
    confidence,
    reliability,
    contextKey: `feynman:${params.session.id}`,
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
      uniqueWordCount: uniqueTokenCount,
    },
  });
}

export function createFlashcardEvidence(params: {
  card: FlashcardItem;
  outcome: 'known' | 'learning';
  conceptIds?: string[];
  hintsUsedBeforeAnswer?: number;
  answerExposedBeforeResponse?: boolean;
  reliability?: number;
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
    evidenceClass: 'evaluated_performance',
    evaluationStatus: 'evaluated',
    evaluationMethod: 'flashcard_recall',
    assessmentType: 'flashcard',
    evaluatorVersion: EVIDENCE_EVALUATOR_VERSIONS.flashcardRecall,
    reliability: params.reliability ?? 0.72,
    hintsUsedBeforeAnswer: params.hintsUsedBeforeAnswer,
    answerExposedBeforeResponse: params.answerExposedBeforeResponse,
    contextKey: `flashcard:${params.card.id}`,
    questionId: `fc:${params.card.id}`,
    scoreNormalized: params.outcome === 'known' ? 0.85 : 0.25,
    isCorrect: params.outcome === 'known',
    isEvaluative: true,
    isRetrieval: params.answerExposedBeforeResponse !== true,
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
  evidenceClass?: LearningEvidenceClass;
  evaluationStatus?: LearningEvaluationStatus;
  evaluationMethod?: LearningEvaluationMethod;
  assessmentType?: string;
  evaluatorVersion?: string;
  optionId?: string;
  selectedOptionIndex?: number;
  hintsUsedBeforeAnswer?: number;
  answerExposedBeforeResponse?: boolean;
  reliability?: number;
  confidence?: number;
  contextKey?: string;
  sourceReferences?: string[];
  distractorCategory?: DistractorMisconceptionCategory;
  misconceptionHypothesis?: string;
  scoreNormalized?: number;
  isCorrect?: boolean;
  isEvaluative?: boolean;
  isRetrieval?: boolean;
  questionId?: string;
  sectionId?: string;
  difficultyLikert?: LikertLevel;
  dedupeKey?: string;
  recordedAt?: number;
  metadata?: Record<string, string | number | boolean>;
}): LearningEvidenceEvent {
  const recordedAt = params.recordedAt ?? Date.now();
  return createEvidenceEvent({
    dedupeKey: params.dedupeKey ?? `al:${params.sessionId}:${params.outcomeKind}`,
    conceptIds: params.conceptIds,
    sourceType: 'active_learning',
    outcomeKind: params.outcomeKind,
    dimension: params.dimension,
    evidenceClass: params.evidenceClass,
    evaluationStatus: params.evaluationStatus,
    evaluationMethod: params.evaluationMethod,
    assessmentType: params.assessmentType ?? `active_learning:${params.pattern}`,
    evaluatorVersion: params.evaluatorVersion,
    optionId: params.optionId,
    selectedOptionIndex: params.selectedOptionIndex,
    hintsUsedBeforeAnswer: params.hintsUsedBeforeAnswer,
    answerExposedBeforeResponse: params.answerExposedBeforeResponse,
    reliability: params.reliability,
    confidence: params.confidence,
    contextKey: params.contextKey ?? `al:${params.pattern}:${params.questionId || params.sessionId}`,
    sourceReferences: params.sourceReferences,
    distractorCategory: params.distractorCategory,
    misconceptionHypothesis: params.misconceptionHypothesis,
    scoreNormalized: params.scoreNormalized,
    isCorrect: params.isCorrect,
    isEvaluative: params.isEvaluative,
    isRetrieval: params.isRetrieval,
    questionId: params.questionId,
    sectionId: params.sectionId,
    sessionId: params.sessionId,
    activityPattern: params.pattern,
    difficultyLikert: params.difficultyLikert,
    weight: params.pattern === 'transfer_challenge' ? 1.35 : 1.0,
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
  return getEvidenceForConcept(events, conceptId).filter((ev) =>
    isEvaluatedPerformanceEvent(ev)
  );
}

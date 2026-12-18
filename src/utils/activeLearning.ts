import type {
  ActiveLearningContext,
  ActiveLearningPattern,
  ConceptMasteryAnalytics,
  KnowledgeGraphData,
  KnowledgeNode,
  LearningEvidenceEvent,
  QuestionItem,
  QuestionOptionMetadata,
  StudyGuideSection,
  StudySet,
} from '../types';
import { isLearningDependencyEdge, resolveSectionsForConcept } from './knowledgeArchitecture';
import {
  createActiveLearningEvidence,
  createSelfReportEvidence,
  createTelemetryEvidence,
  EVIDENCE_EVALUATOR_VERSIONS,
} from './learningEvidence';
import {
  type DistractorSelectionInterpretation,
  extractQuestionOptionMetadata,
  interpretDistractorSelection,
  makeStableOptionId,
} from './distractorEngineering';
import { evaluateQuestionSubmission } from './questionHelpers';

export interface ActivityDefinition {
  pattern: ActiveLearningPattern;
  labelId: string;
  labelEn: string;
  descriptionId: string;
  descriptionEn: string;
  requiresDrawer: boolean;
  defaultDimension: LearningEvidenceEvent['dimension'];
}

export const ACTIVITY_REGISTRY: Record<ActiveLearningPattern, ActivityDefinition> = {
  explain_back: {
    pattern: 'explain_back',
    labelId: 'Jelaskan Kembali (Opsional · Feynman)',
    labelEn: 'Explain Back (Optional · Feynman)',
    descriptionId:
      'Jalur opsional: jelaskan konsep dengan bahasamu sendiri untuk evaluasi rubrik AI berbasis materi.',
    descriptionEn:
      'Optional path: explain the concept in your own words for material-grounded AI rubric evaluation.',
    requiresDrawer: true,
    defaultDimension: 'conceptual',
  },
  guided_application: {
    pattern: 'guided_application',
    labelId: 'Pemecahan Masalah Cepat',
    labelEn: 'Rapid Guided Problem Solving',
    descriptionId:
      'Jawab langsung masalah yang dipilih untuk pemeriksaan objektif instan. Petunjuk, langkah, catatan, dan keyakinan sepenuhnya opsional.',
    descriptionEn:
      'Solve a targeted problem directly for instant objective checking. Hints, steps, scratchpad, and confidence are strictly optional.',
    requiresDrawer: true,
    defaultDimension: 'procedural',
  },
  conceptual_contrast: {
    pattern: 'conceptual_contrast',
    labelId: 'Kontras Konseptual',
    labelEn: 'Conceptual Contrast',
    descriptionId:
      'Bedakan dua konsep terkait melalui pencocokan cepat tanpa wajib menulis. Refleksi tertulis bersifat opsional.',
    descriptionEn:
      'Distinguish two related concepts via quick matching with no required writing. Written reflection is optional.',
    requiresDrawer: true,
    defaultDimension: 'conceptual',
  },
  predict_and_explore: {
    pattern: 'predict_and_explore',
    labelId: 'Prediksi & Eksplorasi',
    labelEn: 'Predict & Explore',
    descriptionId:
      'Pilih prediksi hasil dari skenario terverifikasi sebelum membuka penjelasan dan kunci jawabannya.',
    descriptionEn:
      'Pick a predicted outcome for a verified scenario before revealing the explanation and verified answer.',
    requiresDrawer: true,
    defaultDimension: 'conceptual',
  },
  transfer_challenge: {
    pattern: 'transfer_challenge',
    labelId: 'Tantangan Transfer',
    labelEn: 'Transfer Challenge',
    descriptionId:
      'Terapkan konsep pada skenario baru melalui soal objektif adaptif (atau catatan opsional & drill jika soal berbeda belum tersedia).',
    descriptionEn:
      'Apply the concept to a new scenario via an adaptive objective item (or optional note & drill when no distinct question exists).',
    requiresDrawer: true,
    defaultDimension: 'transfer',
  },
  retrieval_flashcard: {
    pattern: 'retrieval_flashcard',
    labelId: 'Latihan Recall Flashcard',
    labelEn: 'Flashcard Retrieval',
    descriptionId: 'Panggil kembali istilah, rumus, atau fakta inti melalui kartu belajar.',
    descriptionEn: 'Retrieve key terms, formulas, or facts via flashcards.',
    requiresDrawer: false,
    defaultDimension: 'recall',
  },
  study_guide_review: {
    pattern: 'study_guide_review',
    labelId: 'Tinjau Study Guide',
    labelEn: 'Review Study Guide',
    descriptionId: 'Pelajari kembali bagian Study Guide yang terhubung ke konsep ini.',
    descriptionEn: 'Revisit the Study Guide section bound to this concept.',
    requiresDrawer: false,
    defaultDimension: 'conceptual',
  },
};

export interface ActivityEligibility {
  eligible: boolean;
  reason?: string;
}

export interface RapidGuidedProblemPayload {
  title: string;
  conceptId: string;
  problemStatement: string;
  sourceKind: 'question' | 'worked_example' | 'concept';
  canEvaluateObjectively: boolean;
  question?: QuestionItem;
  questionType: 'single_choice' | 'multiple_choice' | 'short_answer' | 'none';
  options: QuestionOptionMetadata[];
  correctIndex?: number;
  correctIndices?: number[];
  acceptedAnswers?: string[];
  hints: string[];
  solutionSteps: string[];
  explanationBullets: string[];
  finalTakeaway: string;
  studyGuideSectionId?: string;
  sourceReferences: string[];
}

export interface RapidGuidedProblemSubmission {
  selectedIndex?: number;
  selectedIndices?: number[];
  shortAnswer?: string;
  hintsRevealed?: number;
  solutionRevealedBeforeAnswer?: boolean;
  optionalConfidence?: number; // 1..5, recorded strictly as self_report
  optionalNote?: string; // recorded strictly as telemetry, never scored
  nowMs?: number;
}

export interface RapidGuidedProblemResult {
  evaluated: boolean;
  isCorrect: boolean | null;
  selectedOption?: QuestionOptionMetadata;
  correctOption?: QuestionOptionMetadata;
  explanationBullets: string[];
  whyOthersWrong: Array<{ index: number; text: string; reason: string }>;
  diagnosticHint?: DistractorSelectionInterpretation | null;
  feedbackSummaryId: string;
  feedbackSummaryEn: string;
  context: ActiveLearningContext;
  events: LearningEvidenceEvent[];
}

export interface ContrastDiscriminationItem {
  itemId: string;
  statement: string;
  correctTarget: 'primary' | 'counterpart';
  explanation: string;
}

export interface ConceptualContrastPayload {
  primary: {
    conceptId: string;
    label: string;
    summary: string;
    keyPoints: string[];
    pitfalls: string[];
  };
  counterpart: {
    conceptId: string;
    label: string;
    summary: string;
    keyPoints: string[];
    pitfalls: string[];
  };
  relationReason: string;
  relationType: string;
  canEvaluateObjectively: boolean;
  quizItems: ContrastDiscriminationItem[];
  reflectionPromptId: string;
  reflectionPromptEn: string;
}

export interface ConceptualContrastSubmission {
  answers: Record<string, 'primary' | 'counterpart'>;
  referenceViewedBeforeAnswer?: boolean;
  optionalReflection?: string;
  optionalConfidence?: number;
  nowMs?: number;
}

export interface ConceptualContrastResult {
  evaluated: boolean;
  answeredCount: number;
  correctCount: number;
  totalItems: number;
  scoreNormalized: number | null;
  itemResults: Array<{
    itemId: string;
    selected?: 'primary' | 'counterpart';
    correctTarget: 'primary' | 'counterpart';
    isCorrect: boolean;
    explanation: string;
  }>;
  context: ActiveLearningContext;
  events: LearningEvidenceEvent[];
}

export interface PredictAndExplorePayload {
  scenarioTitle: string;
  scenarioPrompt: string;
  predictionQuestionId: string;
  predictionQuestionEn: string;
  canEvaluateObjectively: boolean;
  options: QuestionOptionMetadata[];
  correctIndex?: number;
  questionId?: string;
  verifiedOutcome: string;
  explanation: string;
  sourceReferences: string[];
  verificationSource: 'worked_example' | 'answered_question' | 'target_question' | 'common_pitfall';
}

export interface PredictAndExploreSubmission {
  selectedOptionIndex?: number;
  openPredictionText?: string;
  optionalSelfRating?: 'accurate' | 'partial' | 'incorrect';
  optionalConfidence?: number;
  outcomeRevealedBeforeChoice?: boolean;
  nowMs?: number;
}

export interface PredictAndExploreResult {
  evaluated: boolean;
  isCorrect: boolean | null;
  selectedOption?: QuestionOptionMetadata;
  correctOption?: QuestionOptionMetadata;
  context: ActiveLearningContext;
  events: LearningEvidenceEvent[];
}

export interface TransferChallengePayload {
  difficultyTier: 'foundational' | 'applied' | 'novel_transfer';
  difficultyRationaleId: string;
  difficultyRationaleEn: string;
  conceptLabel: string;
  canEvaluateObjectively: boolean;
  question?: QuestionItem;
  questionType: 'single_choice' | 'multiple_choice' | 'short_answer' | 'none';
  options: QuestionOptionMetadata[];
  scenarioPromptId: string;
  scenarioPromptEn: string;
  guidingCriteria: string[];
  sourceReferences: string[];
}

export interface TransferChallengeSubmission {
  selectedIndex?: number;
  selectedIndices?: number[];
  shortAnswer?: string;
  optionalResponseText?: string;
  optionalSelfRating?: 'strong' | 'developing' | 'needs_work';
  optionalConfidence?: number;
  answerExposedBeforeResponse?: boolean;
  nowMs?: number;
}

export interface TransferChallengeResult {
  evaluated: boolean;
  isCorrect: boolean | null;
  correctOption?: QuestionOptionMetadata;
  explanationBullets: string[];
  context: ActiveLearningContext;
  events: LearningEvidenceEvent[];
}

function getConceptNode(
  kg: KnowledgeGraphData | null | undefined,
  conceptId: string
): KnowledgeNode | null {
  if (!kg || !conceptId) return null;
  return kg.nodes.find((n) => n.id === conceptId) ?? null;
}

function findPrimarySectionEntry(
  studySet: StudySet,
  conceptId: string
): { sectionId: string; index: number; section: StudyGuideSection } | null {
  const linked = resolveSectionsForConcept(studySet.studyGuide, conceptId);
  return linked[0] ?? null;
}

function findPrimarySection(studySet: StudySet, conceptId: string): StudyGuideSection | null {
  return findPrimarySectionEntry(studySet, conceptId)?.section ?? null;
}

function getObjectivelyEvaluableType(
  q: QuestionItem | undefined
): 'single_choice' | 'multiple_choice' | 'short_answer' | null {
  if (!q) return null;
  const qType = q.questionType || 'single_choice';
  if (
    qType === 'single_choice' &&
    Array.isArray(q.options) &&
    q.options.length >= 2 &&
    Number.isInteger(q.correctIndex) &&
    q.correctIndex >= 0 &&
    q.correctIndex < q.options.length
  ) {
    return 'single_choice';
  }
  if (
    qType === 'multiple_choice' &&
    Array.isArray(q.options) &&
    q.options.length >= 2 &&
    Array.isArray(q.correctIndices) &&
    q.correctIndices.length > 0
  ) {
    return 'multiple_choice';
  }
  if (
    qType === 'short_answer' &&
    Array.isArray(q.shortAnswerConfig?.acceptedAnswers) &&
    q.shortAnswerConfig!.acceptedAnswers.some((a) => String(a || '').trim().length > 0)
  ) {
    return 'short_answer';
  }
  return null;
}

function collectQuestionSources(q?: QuestionItem, section?: StudyGuideSection | null): string[] {
  return Array.from(
    new Set(
      [
        ...(q?.evidenceIds || []),
        ...(q?.sourceMaterialId ? [q.sourceMaterialId] : []),
        ...(section?.sectionId ? [section.sectionId] : []),
      ].filter(Boolean)
    )
  );
}

/**
 * Builds the Rapid Guided Problem Solving payload (replaces the forced 5-textbox workflow).
 * Presents an objectively evaluable question immediately when available; otherwise displays a
 * read-only worked example / concept card with `canEvaluateObjectively: false` so it never
 * fabricates mastery scores.
 */
export function buildRapidGuidedProblemPayload(
  studySet: StudySet,
  conceptId: string,
  question?: QuestionItem
): RapidGuidedProblemPayload {
  const concept = getConceptNode(studySet.knowledgeGraph, conceptId);
  const sectionEntry = findPrimarySectionEntry(studySet, conceptId);
  const section = sectionEntry?.section ?? null;

  const directType = getObjectivelyEvaluableType(question);
  const fallbackQuestion = directType
    ? question
    : (studySet.questions || []).find(
        (q) =>
          (q.targetConceptIds || []).includes(conceptId) &&
          getObjectivelyEvaluableType(q) !== null
      );
  const activeQuestion = directType ? question : fallbackQuestion;
  const activeType = getObjectivelyEvaluableType(activeQuestion);

  const worked = section?.workedExamples?.find(
    (we) => we.problemOrCase && Array.isArray(we.stepByStepSolution) && we.stepByStepSolution.length > 0
  );

  const hints: string[] = [];
  if (concept?.keywords && concept.keywords.length > 0) {
    hints.push(
      `Fokus pada kata kunci inti "${concept.label}": ${concept.keywords.slice(0, 3).join(', ')}.`
    );
  }
  if (section?.keyPoints?.[0]) {
    hints.push(`Prinsip relevan: ${section.keyPoints[0]}`);
  } else if (concept?.definition) {
    hints.push(`Definisi inti: ${concept.definition}`);
  }
  if (activeQuestion?.solutionSteps && activeQuestion.solutionSteps.length > 0) {
    // Only add the first step as a progressive hint (do NOT leak the final step/answer as hint 1)
    if (activeQuestion.solutionSteps.length > 1) {
      hints.push(`Langkah awal: ${activeQuestion.solutionSteps[0]}`);
    }
  } else if (worked?.stepByStepSolution?.[0] && worked.stepByStepSolution.length > 1) {
    hints.push(`Langkah awal: ${worked.stepByStepSolution[0]}`);
  }

  if (activeQuestion && activeType) {
    const options = activeType === 'short_answer' ? [] : extractQuestionOptionMetadata(activeQuestion);
    const solutionSteps =
      activeQuestion.solutionSteps && activeQuestion.solutionSteps.length > 0
        ? activeQuestion.solutionSteps
        : worked?.stepByStepSolution || [];
    const correctOption =
      activeType === 'single_choice' ? options[activeQuestion.correctIndex] : undefined;
    return {
      title: concept?.label || section?.title || 'Pemecahan Masalah Cepat',
      conceptId,
      problemStatement: activeQuestion.question,
      sourceKind: 'question',
      canEvaluateObjectively: true,
      question: activeQuestion,
      questionType: activeType,
      options,
      correctIndex: activeType === 'single_choice' ? activeQuestion.correctIndex : undefined,
      correctIndices: activeType === 'multiple_choice' ? activeQuestion.correctIndices : undefined,
      acceptedAnswers:
        activeType === 'short_answer' ? activeQuestion.shortAnswerConfig?.acceptedAnswers : undefined,
      hints,
      solutionSteps,
      explanationBullets: activeQuestion.explanationBullets || [],
      finalTakeaway:
        activeQuestion.explanationBullets?.[0] ||
        (correctOption ? `Jawaban tepat: ${correctOption.text}` : worked?.takeaway || ''),
      studyGuideSectionId: sectionEntry?.sectionId,
      sourceReferences: collectQuestionSources(activeQuestion, section),
    };
  }

  if (worked) {
    return {
      title: worked.title || concept?.label || section?.title || 'Contoh Kasus',
      conceptId,
      problemStatement: worked.problemOrCase,
      sourceKind: 'worked_example',
      canEvaluateObjectively: false,
      questionType: 'none',
      options: [],
      hints,
      solutionSteps: worked.stepByStepSolution,
      explanationBullets: worked.takeaway ? [worked.takeaway] : [],
      finalTakeaway: worked.takeaway || '',
      studyGuideSectionId: sectionEntry?.sectionId,
      sourceReferences: collectQuestionSources(undefined, section),
    };
  }

  return {
    title: concept?.label || section?.title || 'Tinjauan Konsep',
    conceptId,
    problemStatement: concept
      ? concept.definition || concept.summary || `Tinjau konsep "${concept.label}" lalu lanjutkan ke drill soal.`
      : 'Belum ada soal objektif untuk konsep ini. Gunakan tombol Drill Soal untuk menghasilkan soal tervalidasi.',
    sourceKind: 'concept',
    canEvaluateObjectively: false,
    questionType: 'none',
    options: [],
    hints,
    solutionSteps: section?.keyPoints || [],
    explanationBullets: section?.synthesisNote ? [section.synthesisNote] : [],
    finalTakeaway: concept?.summary || '',
    studyGuideSectionId: sectionEntry?.sectionId,
    sourceReferences: collectQuestionSources(undefined, section),
  };
}

function appendOptionalCompanionEvents(
  events: LearningEvidenceEvent[],
  context: ActiveLearningContext,
  dimension: LearningEvidenceEvent['dimension'],
  nowMs: number,
  options: {
    optionalConfidence?: number;
    optionalNote?: string;
    optionalSelfRating?: string;
    questionId?: string;
    hintsRevealed?: number;
  }
): void {
  if (typeof options.hintsRevealed === 'number' && options.hintsRevealed > 0) {
    events.push(
      createTelemetryEvidence({
        dedupeKey: `al:${context.sessionId}:hint_revealed`,
        conceptIds: context.conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'hint_revealed',
        dimension,
        sessionId: context.sessionId,
        questionId: options.questionId ?? context.questionId,
        activityPattern: context.pattern,
        recordedAt: nowMs,
        metadata: { hintsRevealed: Math.floor(options.hintsRevealed) },
      })
    );
  }
  if (
    typeof options.optionalConfidence === 'number' &&
    Number.isFinite(options.optionalConfidence)
  ) {
    const clamped = Math.max(1, Math.min(5, Math.round(options.optionalConfidence)));
    events.push(
      createSelfReportEvidence({
        dedupeKey: `al:${context.sessionId}:confidence_reported`,
        conceptIds: context.conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'confidence_reported',
        dimension,
        sessionId: context.sessionId,
        questionId: options.questionId ?? context.questionId,
        activityPattern: context.pattern,
        recordedAt: nowMs,
        metadata: { selfConfidence: clamped },
      })
    );
  }
  if (options.optionalSelfRating) {
    events.push(
      createSelfReportEvidence({
        dedupeKey: `al:${context.sessionId}:self_rating_reported`,
        conceptIds: context.conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'self_rating_reported',
        dimension,
        sessionId: context.sessionId,
        questionId: options.questionId ?? context.questionId,
        activityPattern: context.pattern,
        recordedAt: nowMs,
        metadata: { selfRating: options.optionalSelfRating },
      })
    );
  }
  const trimmedNote = options.optionalNote?.trim();
  if (trimmedNote) {
    events.push(
      createTelemetryEvidence({
        dedupeKey: `al:${context.sessionId}:note_submitted`,
        conceptIds: context.conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'note_submitted',
        dimension,
        sessionId: context.sessionId,
        questionId: options.questionId ?? context.questionId,
        activityPattern: context.pattern,
        recordedAt: nowMs,
        metadata: {
          noteLength: trimmedNote.length,
          preview: trimmedNote.slice(0, 120),
        },
      })
    );
  }
}

/**
 * Evaluates a Rapid Guided Problem Solving submission objectively.
 * - Empty submissions or non-objective worked examples emit ONLY `telemetry` (no mastery score).
 * - Hints NEVER convert a wrong answer into a correct answer.
 * - Optional notes & confidence are recorded as separate `telemetry` / `self_report` events.
 */
export function submitRapidGuidedProblem(
  context: ActiveLearningContext,
  payload: RapidGuidedProblemPayload,
  input: RapidGuidedProblemSubmission
): RapidGuidedProblemResult {
  const nowMs = input.nowMs ?? Date.now();
  const events: LearningEvidenceEvent[] = [];
  const hintsUsed = Math.max(0, Math.floor(input.hintsRevealed ?? 0));
  const solutionExposed = input.solutionRevealedBeforeAnswer === true;
  const conceptIds = Array.from(
    new Set([...context.conceptIds, ...(payload.conceptId ? [payload.conceptId] : [])].filter(Boolean))
  );
  const effectiveContext: ActiveLearningContext = { ...context, conceptIds };

  const hasChoice =
    payload.questionType === 'single_choice' &&
    typeof input.selectedIndex === 'number' &&
    Number.isInteger(input.selectedIndex) &&
    input.selectedIndex >= 0 &&
    input.selectedIndex < payload.options.length;
  const hasMulti =
    payload.questionType === 'multiple_choice' &&
    Array.isArray(input.selectedIndices) &&
    input.selectedIndices.length > 0;
  const hasShort =
    payload.questionType === 'short_answer' &&
    typeof input.shortAnswer === 'string' &&
    input.shortAnswer.trim().length > 0;

  if (!payload.canEvaluateObjectively || !payload.question || (!hasChoice && !hasMulti && !hasShort)) {
    events.push(
      createTelemetryEvidence({
        dedupeKey: `al:${context.sessionId}:activity_completed`,
        conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'activity_completed',
        dimension: 'procedural',
        sessionId: context.sessionId,
        questionId: payload.question?.id ?? context.questionId,
        activityPattern: 'guided_application',
        recordedAt: nowMs,
        metadata: {
          reason: !payload.canEvaluateObjectively
            ? 'no_objective_answer_key'
            : 'empty_submission',
          hintsUsed,
        },
      })
    );
    appendOptionalCompanionEvents(events, effectiveContext, 'procedural', nowMs, {
      optionalConfidence: input.optionalConfidence,
      optionalNote: input.optionalNote,
      questionId: payload.question?.id,
      hintsRevealed: hintsUsed,
    });
    return {
      evaluated: false,
      isCorrect: null,
      explanationBullets: payload.explanationBullets,
      whyOthersWrong: [],
      diagnosticHint: null,
      feedbackSummaryId: !payload.canEvaluateObjectively
        ? 'Tidak ada kunci jawaban objektif pada contoh ini — dicatat sebagai aktivitas belajar tanpa mengubah skor penguasaan.'
        : 'Tidak ada jawaban yang dipilih — tidak ada skor penguasaan yang dicatat.',
      feedbackSummaryEn: !payload.canEvaluateObjectively
        ? 'No objective answer key is available for this item — logged as activity telemetry without changing mastery.'
        : 'No answer was submitted — no mastery score was recorded.',
      context: {
        ...effectiveContext,
        completionStatus: 'completed',
        completedAt: nowMs,
        outcomeSummary: 'Selesai tanpa evaluasi objektif (telemetri saja).',
      },
      events,
    };
  }

  const evalRes = evaluateQuestionSubmission(payload.question, {
    singleIndex: hasChoice ? input.selectedIndex : undefined,
    multipleIndices: hasMulti ? input.selectedIndices : undefined,
    shortAnswer: hasShort ? input.shortAnswer : undefined,
  });
  const isCorrect = evalRes.isCorrect === true;

  const selectedOption = hasChoice ? payload.options[input.selectedIndex!] : undefined;
  const correctOption =
    payload.questionType === 'single_choice' && typeof payload.correctIndex === 'number'
      ? payload.options[payload.correctIndex]
      : payload.options.find((o) => o.isCorrect);
  const diagnosticHint = hasChoice
    ? interpretDistractorSelection(payload.question, input.selectedIndex!)
    : null;

  const whyOthersWrong = payload.options
    .filter((o) => !o.isCorrect)
    .map((o) => ({
      index: o.index,
      text: o.text,
      reason:
        o.whyIncorrect ||
        (o.misconceptionHypothesis
          ? `Kemungkinan pola keliru: ${o.misconceptionHypothesis}`
          : 'Tidak memenuhi syarat atau kunci jawaban yang tepat.'),
    }));

  const evalMethod = payload.questionType === 'short_answer' ? 'deterministic_rule' : 'answer_key';
  const reliability = solutionExposed ? 0.5 : hintsUsed >= 2 ? 0.8 : hintsUsed === 1 ? 0.9 : 0.95;

  events.push(
    createActiveLearningEvidence({
      dedupeKey: `al:${context.sessionId}:guided_problem_evaluated`,
      sessionId: context.sessionId,
      pattern: 'guided_application',
      conceptIds,
      outcomeKind: 'guided_problem_evaluated',
      dimension: 'procedural',
      evidenceClass: 'evaluated_performance',
      evaluationStatus: 'evaluated',
      evaluationMethod: evalMethod,
      evaluatorVersion:
        evalMethod === 'deterministic_rule'
          ? EVIDENCE_EVALUATOR_VERSIONS.deterministicRule
          : EVIDENCE_EVALUATOR_VERSIONS.answerKey,
      assessmentType: `guided_problem:${payload.questionType}`,
      optionId: selectedOption?.optionId,
      selectedOptionIndex: hasChoice ? input.selectedIndex : undefined,
      hintsUsedBeforeAnswer: hintsUsed,
      answerExposedBeforeResponse: solutionExposed,
      reliability,
      contextKey: `guided_problem:${payload.question.id}`,
      sourceReferences: payload.sourceReferences,
      distractorCategory: diagnosticHint && !diagnosticHint.isCorrect ? diagnosticHint.category : undefined,
      misconceptionHypothesis:
        diagnosticHint && !diagnosticHint.isCorrect ? diagnosticHint.hypothesis : undefined,
      scoreNormalized: isCorrect ? 1 : 0,
      isCorrect,
      isEvaluative: true,
      isRetrieval: !solutionExposed,
      questionId: payload.question.id,
      sectionId: payload.studyGuideSectionId ?? context.sectionId,
      difficultyLikert: payload.question.difficultyLikert,
      recordedAt: nowMs,
      metadata: {
        hintsUsed,
        solutionExposedBeforeAnswer: solutionExposed,
      },
    })
  );

  appendOptionalCompanionEvents(events, effectiveContext, 'procedural', nowMs, {
    optionalConfidence: input.optionalConfidence,
    optionalNote: input.optionalNote,
    questionId: payload.question.id,
    hintsRevealed: hintsUsed,
  });

  const feedbackSummaryId = isCorrect
    ? solutionExposed
      ? 'Jawaban tepat, tetapi langkah solusi sudah dibuka sebelum menjawab sehingga tidak dihitung sebagai recall mandiri (SM-2).'
      : 'Jawaban tepat! Bukti evaluasi objektif telah dicatat.'
    : 'Jawaban belum tepat. Periksa penjelasan kunci dan alasan opsi lain di bawah ini.';
  const feedbackSummaryEn = isCorrect
    ? solutionExposed
      ? 'Correct, though the solution was revealed beforehand so it does not count as independent recall (SM-2).'
      : 'Correct! Objective evaluated performance has been recorded.'
    : 'Not quite right. Review the verified explanation and why the other options fall short.';

  return {
    evaluated: true,
    isCorrect,
    selectedOption,
    correctOption,
    explanationBullets: payload.explanationBullets,
    whyOthersWrong,
    diagnosticHint,
    feedbackSummaryId,
    feedbackSummaryEn,
    context: {
      ...effectiveContext,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized: isCorrect ? 1 : 0,
      outcomeSummary: isCorrect
        ? `Pemecahan masalah cepat: benar (${hintsUsed} petunjuk).`
        : `Pemecahan masalah cepat: belum tepat (${hintsUsed} petunjuk).`,
    },
    events,
  };
}

/**
 * Selects a semantically related / confusable counterpart concept from the KG.
 * Priority: CONTRASTS_WITH -> shared prerequisite -> sibling PART_OF -> RELATED_TO.
 * Never returns an unrelated random node.
 */
function findContrastCounterpart(
  kg: KnowledgeGraphData | null | undefined,
  conceptId: string
): { node: KnowledgeNode; relationType: string; reason: string } | null {
  if (!kg || !conceptId) return null;
  const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
  if (!nodeById.has(conceptId)) return null;

  for (const e of kg.edges) {
    if (e.relationType !== 'CONTRASTS_WITH') continue;
    const otherId = e.from === conceptId ? e.to : e.to === conceptId ? e.from : null;
    if (otherId && otherId !== conceptId && nodeById.has(otherId)) {
      return {
        node: nodeById.get(otherId)!,
        relationType: 'CONTRASTS_WITH',
        reason: e.description || 'Terhubung langsung sebagai pasangan kontras pada Knowledge Graph.',
      };
    }
  }

  const prereqsOf = (cid: string): Set<string> => {
    const out = new Set<string>();
    for (const e of kg.edges) {
      if (!isLearningDependencyEdge(e)) continue;
      if (e.relationType === 'PREREQUISITE_OF' && e.to === cid) out.add(e.from);
      if ((e.relationType === 'DEPENDS_ON' || e.relationType === 'DERIVED_FROM') && e.from === cid) {
        out.add(e.to);
      }
    }
    return out;
  };
  const myPrereqs = prereqsOf(conceptId);
  if (myPrereqs.size > 0) {
    for (const candidate of kg.nodes) {
      if (candidate.id === conceptId) continue;
      const candPrereqs = prereqsOf(candidate.id);
      for (const p of myPrereqs) {
        if (candPrereqs.has(p)) {
          const pLabel = nodeById.get(p)?.label || p;
          return {
            node: candidate,
            relationType: 'SHARED_PREREQUISITE',
            reason: `Keduanya bertumpu pada prasyarat yang sama: ${pLabel}.`,
          };
        }
      }
    }
  }

  const parentsOf = (cid: string): Set<string> => {
    const out = new Set<string>();
    for (const e of kg.edges) {
      if ((e.relationType === 'PART_OF' || e.relationType === 'IS_A') && e.from === cid) {
        out.add(e.to);
      }
    }
    return out;
  };
  const myParents = parentsOf(conceptId);
  if (myParents.size > 0) {
    for (const candidate of kg.nodes) {
      if (candidate.id === conceptId) continue;
      const candParents = parentsOf(candidate.id);
      for (const parent of myParents) {
        if (candParents.has(parent)) {
          const pLabel = nodeById.get(parent)?.label || parent;
          return {
            node: candidate,
            relationType: 'SIBLING_CONCEPT',
            reason: `Keduanya merupakan sub-bagian dari topik yang sama: ${pLabel}.`,
          };
        }
      }
    }
  }

  for (const e of kg.edges) {
    if (e.relationType !== 'RELATED_TO') continue;
    const otherId = e.from === conceptId ? e.to : e.to === conceptId ? e.from : null;
    if (otherId && otherId !== conceptId && nodeById.has(otherId)) {
      return {
        node: nodeById.get(otherId)!,
        relationType: 'RELATED_TO',
        reason: e.description || 'Memiliki asosiasi semantik langsung pada Knowledge Graph.',
      };
    }
  }

  return null;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskConceptLabel(statement: string, labels: string[]): string {
  let out = statement.trim();
  for (const label of labels) {
    const clean = label.trim();
    if (clean.length < 3) continue;
    const re = new RegExp(`\\b${escapeRegex(clean)}\\b`, 'gi');
    out = out.replace(re, '[konsep ini]');
  }
  return out;
}

function buildContrastQuizItems(
  primary: KnowledgeNode,
  counterpart: KnowledgeNode,
  primaryKeyPoints: string[],
  counterKeyPoints: string[]
): ContrastDiscriminationItem[] {
  const labels = [primary.label, counterpart.label];
  const primaryPool = [
    primary.definition || primary.summary,
    ...primaryKeyPoints,
  ]
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 8);
  const counterPool = [
    counterpart.definition || counterpart.summary,
    ...counterKeyPoints,
  ]
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 8);

  const primaryNormSet = new Set(primaryPool.map((s) => s.toLowerCase()));
  const counterNormSet = new Set(counterPool.map((s) => s.toLowerCase()));

  const uniquePrimary = primaryPool.filter((s) => !counterNormSet.has(s.toLowerCase()));
  const uniqueCounter = counterPool.filter((s) => !primaryNormSet.has(s.toLowerCase()));

  const items: ContrastDiscriminationItem[] = [];
  const seenMasked = new Set<string>();

  const pushItem = (
    raw: string,
    target: 'primary' | 'counterpart',
    targetNode: KnowledgeNode
  ) => {
    const masked = maskConceptLabel(raw, labels);
    const key = masked.toLowerCase();
    if (masked.length < 8 || masked === '[konsep ini]' || seenMasked.has(key)) return;
    seenMasked.add(key);
    items.push({
      itemId: makeStableOptionId(`contrast_${primary.id}_${counterpart.id}`, items.length, raw),
      statement: masked,
      correctTarget: target,
      explanation: `Ciri ini milik "${targetNode.label}": ${raw}`,
    });
  };

  if (uniquePrimary[0]) pushItem(uniquePrimary[0], 'primary', primary);
  if (uniqueCounter[0]) pushItem(uniqueCounter[0], 'counterpart', counterpart);
  if (uniquePrimary[1]) pushItem(uniquePrimary[1], 'primary', primary);
  else if (uniqueCounter[1]) pushItem(uniqueCounter[1], 'counterpart', counterpart);

  // Need at least 1 primary and 1 counterpart statement for fair discrimination
  const hasBothSides =
    items.some((i) => i.correctTarget === 'primary') &&
    items.some((i) => i.correctTarget === 'counterpart');
  return hasBothSides ? items.slice(0, 3) : [];
}

export function buildConceptualContrastPayload(
  studySet: StudySet,
  conceptId: string
): ConceptualContrastPayload | null {
  const kg = studySet.knowledgeGraph;
  const primaryNode = getConceptNode(kg, conceptId);
  if (!primaryNode) return null;
  const match = findContrastCounterpart(kg, conceptId);
  if (!match) return null;

  const primarySec = findPrimarySection(studySet, conceptId);
  const counterSec = findPrimarySection(studySet, match.node.id);
  const primaryKeyPoints = (primarySec?.keyPoints || primaryNode.keywords || []).slice(0, 4);
  const counterKeyPoints = (counterSec?.keyPoints || match.node.keywords || []).slice(0, 4);
  const quizItems = buildContrastQuizItems(primaryNode, match.node, primaryKeyPoints, counterKeyPoints);

  return {
    primary: {
      conceptId: primaryNode.id,
      label: primaryNode.label,
      summary: primaryNode.definition || primaryNode.summary,
      keyPoints: primaryKeyPoints,
      pitfalls: (primarySec?.commonPitfalls || [])
        .map((p) => `${p.misconception} → ${p.correction}`)
        .slice(0, 2),
    },
    counterpart: {
      conceptId: match.node.id,
      label: match.node.label,
      summary: match.node.definition || match.node.summary,
      keyPoints: counterKeyPoints,
      pitfalls: (counterSec?.commonPitfalls || [])
        .map((p) => `${p.misconception} → ${p.correction}`)
        .slice(0, 2),
    },
    relationReason: match.reason,
    relationType: match.relationType,
    canEvaluateObjectively: quizItems.length >= 2,
    quizItems,
    reflectionPromptId: `Catatan opsional: tulis satu perbedaan kunci antara "${primaryNode.label}" dan "${match.node.label}" (tidak wajib & tidak dinilai dari panjang teks).`,
    reflectionPromptEn: `Optional note: jot down one key difference between "${primaryNode.label}" and "${match.node.label}" (not required & never graded by length).`,
  };
}

/**
 * Evaluates a Conceptual Contrast matching submission objectively.
 * Links evaluated evidence to BOTH compared conceptIds. Written reflection is strictly optional
 * telemetry and never contributes to score.
 */
export function submitConceptualContrast(
  context: ActiveLearningContext,
  payload: ConceptualContrastPayload,
  input: ConceptualContrastSubmission
): ConceptualContrastResult {
  const nowMs = input.nowMs ?? Date.now();
  const conceptIds = Array.from(
    new Set([payload.primary.conceptId, payload.counterpart.conceptId].filter(Boolean))
  );
  const effectiveContext: ActiveLearningContext = { ...context, conceptIds };
  const events: LearningEvidenceEvent[] = [];

  const itemResults = payload.quizItems.map((item) => {
    const selected = input.answers[item.itemId];
    return {
      itemId: item.itemId,
      selected,
      correctTarget: item.correctTarget,
      isCorrect: selected === item.correctTarget,
      explanation: item.explanation,
    };
  });
  const answered = itemResults.filter((r) => r.selected !== undefined);
  const correctCount = answered.filter((r) => r.isCorrect).length;

  if (!payload.canEvaluateObjectively || answered.length === 0) {
    events.push(
      createTelemetryEvidence({
        dedupeKey: `al:${context.sessionId}:activity_completed`,
        conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'activity_completed',
        dimension: 'conceptual',
        sessionId: context.sessionId,
        activityPattern: 'conceptual_contrast',
        recordedAt: nowMs,
        metadata: { reason: 'no_objective_contrast_answers' },
      })
    );
    appendOptionalCompanionEvents(events, effectiveContext, 'conceptual', nowMs, {
      optionalConfidence: input.optionalConfidence,
      optionalNote: input.optionalReflection,
    });
    return {
      evaluated: false,
      answeredCount: 0,
      correctCount: 0,
      totalItems: payload.quizItems.length,
      scoreNormalized: null,
      itemResults,
      context: {
        ...effectiveContext,
        completionStatus: 'completed',
        completedAt: nowMs,
        outcomeSummary: 'Kontras konseptual ditinjau (tanpa jawaban evaluatif).',
      },
      events,
    };
  }

  const scoreNormalized = Number((correctCount / answered.length).toFixed(4));
  const refViewed = input.referenceViewedBeforeAnswer === true;
  events.push(
    createActiveLearningEvidence({
      dedupeKey: `al:${context.sessionId}:contrast_evaluated`,
      sessionId: context.sessionId,
      pattern: 'conceptual_contrast',
      conceptIds,
      outcomeKind: 'contrast_evaluated',
      dimension: 'conceptual',
      evidenceClass: 'evaluated_performance',
      evaluationStatus: 'evaluated',
      evaluationMethod: 'deterministic_rule',
      evaluatorVersion: EVIDENCE_EVALUATOR_VERSIONS.deterministicRule,
      assessmentType: 'conceptual_contrast_matching',
      answerExposedBeforeResponse: refViewed,
      reliability: refViewed ? 0.65 : 0.9,
      contextKey: `contrast:${[payload.primary.conceptId, payload.counterpart.conceptId].sort().join(':')}`,
      scoreNormalized,
      isCorrect: correctCount === answered.length,
      isEvaluative: true,
      isRetrieval: !refViewed,
      recordedAt: nowMs,
      metadata: {
        correctCount,
        answeredCount: answered.length,
        totalItems: payload.quizItems.length,
        referenceViewedBeforeAnswer: refViewed,
      },
    })
  );

  appendOptionalCompanionEvents(events, effectiveContext, 'conceptual', nowMs, {
    optionalConfidence: input.optionalConfidence,
    optionalNote: input.optionalReflection,
  });

  return {
    evaluated: true,
    answeredCount: answered.length,
    correctCount,
    totalItems: payload.quizItems.length,
    scoreNormalized,
    itemResults,
    context: {
      ...effectiveContext,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized,
      outcomeSummary: `Kontras konseptual: ${correctCount}/${answered.length} tepat.`,
    },
    events,
  };
}

/**
 * Builds a Predict & Explore payload strictly from verified existing artifacts.
 * Prefers artifacts with deterministic selectable options (`target_question`, `common_pitfall`).
 * When only a `worked_example` exists, sets `canEvaluateObjectively: false` instead of
 * fabricating distractors. Refuses to invent outcomes — returns `null` when none exists.
 */
export function buildPredictAndExplorePayload(
  studySet: StudySet,
  conceptId: string,
  question?: QuestionItem
): PredictAndExplorePayload | null {
  const section = findPrimarySection(studySet, conceptId);

  // 1. Target question / answered question with real options & answer key
  const candidateQuestion =
    getObjectivelyEvaluableType(question) === 'single_choice'
      ? question
      : (studySet.questions || []).find(
          (q) =>
            (q.targetConceptIds || []).includes(conceptId) &&
            getObjectivelyEvaluableType(q) === 'single_choice'
        );

  if (candidateQuestion && candidateQuestion.options[candidateQuestion.correctIndex]) {
    const options = extractQuestionOptionMetadata(candidateQuestion);
    return {
      scenarioTitle: 'Prediksi dari Soal Terkait',
      scenarioPrompt: candidateQuestion.question,
      predictionQuestionId: 'Pilih hasil yang paling tepat menurutmu sebelum membuka verifikasi.',
      predictionQuestionEn: 'Select the outcome you predict before revealing the verified answer.',
      canEvaluateObjectively: true,
      options,
      correctIndex: candidateQuestion.correctIndex,
      questionId: candidateQuestion.id,
      verifiedOutcome: candidateQuestion.options[candidateQuestion.correctIndex],
      explanation:
        (candidateQuestion.explanationBullets || []).join(' ') ||
        (candidateQuestion.solutionSteps || []).join(' → '),
      sourceReferences: collectQuestionSources(candidateQuestion, section),
      verificationSource: question && candidateQuestion.id === question.id ? 'target_question' : 'answered_question',
    };
  }

  // 2. Common pitfall (deterministic objective check: accurate vs misconception)
  const pitfall = section?.commonPitfalls?.find((p) => p.misconception && p.correction);
  if (pitfall) {
    const baseId = `pitfall_${conceptId}_${section?.sectionId || 'sec'}`;
    const options: QuestionOptionMetadata[] = [
      {
        optionId: makeStableOptionId(baseId, 0, 'accurate'),
        index: 0,
        text: 'Tepat — pernyataan ini sesuai dengan konsep pada materi',
        isCorrect: false,
        misconceptionCategory: 'conceptual_confusion',
        misconceptionHypothesis: pitfall.misconception,
        whyIncorrect: pitfall.correction,
      },
      {
        optionId: makeStableOptionId(baseId, 1, 'flawed'),
        index: 1,
        text: 'Keliru — pernyataan ini mengandung miskonsepsi umum',
        isCorrect: true,
        rationale: pitfall.correction,
      },
    ];
    return {
      scenarioTitle: `Uji Intuisi: ${section?.title || 'Konsep'}`,
      scenarioPrompt: `Pertimbangkan pernyataan berikut: "${pitfall.misconception}"`,
      predictionQuestionId: 'Apakah pernyataan tersebut tepat atau keliru? Pilih sebelum membuka klarifikasi.',
      predictionQuestionEn: 'Is this statement accurate or flawed? Choose before revealing the clarification.',
      canEvaluateObjectively: true,
      options,
      correctIndex: 1,
      verifiedOutcome: 'Keliru — pernyataan tersebut mengandung miskonsepsi umum.',
      explanation: pitfall.correction,
      sourceReferences: collectQuestionSources(undefined, section),
      verificationSource: 'common_pitfall',
    };
  }

  // 3. Worked example (no fabricated distractors -> honest open prediction, unevaluated)
  const worked = section?.workedExamples?.find(
    (we) => we.problemOrCase && Array.isArray(we.stepByStepSolution) && we.stepByStepSolution.length > 0
  );
  if (worked) {
    const finalStep = worked.stepByStepSolution[worked.stepByStepSolution.length - 1];
    return {
      scenarioTitle: worked.title || 'Contoh Kasus Terverifikasi',
      scenarioPrompt: worked.problemOrCase,
      predictionQuestionId:
        'Prediksikan hasil akhirnya (opsional) sebelum membuka penyelesaian. Karena tidak ada opsi objektif, ini dicatat sebagai latihan terbuka tanpa mengubah skor mastery.',
      predictionQuestionEn:
        'Optionally predict the outcome before revealing the solution. Without objective options, this is logged as open exploration and does not affect mastery.',
      canEvaluateObjectively: false,
      options: [],
      verifiedOutcome: worked.takeaway ? `${finalStep} (${worked.takeaway})` : finalStep,
      explanation: worked.stepByStepSolution.join(' → '),
      sourceReferences: collectQuestionSources(undefined, section),
      verificationSource: 'worked_example',
    };
  }

  return null;
}

/**
 * Evaluates a Predict & Explore submission.
 * - Objective choice selection -> `evaluated_performance` (`prediction_evaluated`, `isRetrieval: !exposed`).
 * - Open prediction / self-rating -> strictly `telemetry` + `self_report` (NEVER mastery or SM-2).
 */
export function submitPredictAndExplore(
  context: ActiveLearningContext,
  payload: PredictAndExplorePayload,
  input: PredictAndExploreSubmission
): PredictAndExploreResult {
  const nowMs = input.nowMs ?? Date.now();
  const events: LearningEvidenceEvent[] = [];
  const exposed = input.outcomeRevealedBeforeChoice === true;

  const hasValidChoice =
    payload.canEvaluateObjectively &&
    typeof payload.correctIndex === 'number' &&
    typeof input.selectedOptionIndex === 'number' &&
    Number.isInteger(input.selectedOptionIndex) &&
    input.selectedOptionIndex >= 0 &&
    input.selectedOptionIndex < payload.options.length;

  if (!hasValidChoice) {
    events.push(
      createTelemetryEvidence({
        dedupeKey: `al:${context.sessionId}:activity_completed`,
        conceptIds: context.conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'activity_completed',
        dimension: 'conceptual',
        sessionId: context.sessionId,
        questionId: payload.questionId ?? context.questionId,
        activityPattern: 'predict_and_explore',
        recordedAt: nowMs,
        metadata: {
          verificationSource: payload.verificationSource,
          reason: payload.canEvaluateObjectively ? 'no_choice_selected' : 'open_prediction_unevaluated',
        },
      })
    );
    appendOptionalCompanionEvents(events, context, 'conceptual', nowMs, {
      optionalConfidence: input.optionalConfidence,
      optionalNote: input.openPredictionText,
      optionalSelfRating: input.optionalSelfRating,
      questionId: payload.questionId,
    });
    return {
      evaluated: false,
      isCorrect: null,
      context: {
        ...context,
        completionStatus: 'completed',
        completedAt: nowMs,
        outcomeSummary: 'Prediksi terbuka selesai (tidak dinilai secara objektif).',
      },
      events,
    };
  }

  const chosenIdx = input.selectedOptionIndex!;
  const isCorrect = chosenIdx === payload.correctIndex;
  const selectedOption = payload.options[chosenIdx];
  const correctOption = payload.options[payload.correctIndex!];

  events.push(
    createActiveLearningEvidence({
      dedupeKey: `al:${context.sessionId}:prediction_evaluated`,
      sessionId: context.sessionId,
      pattern: 'predict_and_explore',
      conceptIds: context.conceptIds,
      outcomeKind: 'prediction_evaluated',
      dimension: 'conceptual',
      evidenceClass: 'evaluated_performance',
      evaluationStatus: 'evaluated',
      evaluationMethod: 'answer_key',
      evaluatorVersion: EVIDENCE_EVALUATOR_VERSIONS.answerKey,
      assessmentType: `predict:${payload.verificationSource}`,
      optionId: selectedOption?.optionId,
      selectedOptionIndex: chosenIdx,
      answerExposedBeforeResponse: exposed,
      reliability: exposed ? 0.5 : 0.9,
      contextKey: `predict:${payload.questionId || context.sessionId}`,
      sourceReferences: payload.sourceReferences,
      distractorCategory: !isCorrect ? selectedOption?.misconceptionCategory : undefined,
      misconceptionHypothesis: !isCorrect ? selectedOption?.misconceptionHypothesis : undefined,
      scoreNormalized: isCorrect ? 1 : 0,
      isCorrect,
      isEvaluative: true,
      isRetrieval: !exposed,
      questionId: payload.questionId ?? context.questionId,
      recordedAt: nowMs,
      metadata: {
        verificationSource: payload.verificationSource,
        outcomeRevealedBeforeChoice: exposed,
      },
    })
  );

  appendOptionalCompanionEvents(events, context, 'conceptual', nowMs, {
    optionalConfidence: input.optionalConfidence,
    optionalNote: input.openPredictionText,
    optionalSelfRating: input.optionalSelfRating,
    questionId: payload.questionId,
  });

  return {
    evaluated: true,
    isCorrect,
    selectedOption,
    correctOption,
    context: {
      ...context,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized: isCorrect ? 1 : 0,
      outcomeSummary: isCorrect ? 'Prediksi tepat.' : 'Prediksi belum tepat.',
    },
    events,
  };
}

export function buildTransferChallengePayload(
  studySet: StudySet,
  conceptId: string,
  mastery?: ConceptMasteryAnalytics | null,
  excludeQuestionId?: string
): TransferChallengePayload {
  const concept = getConceptNode(studySet.knowledgeGraph, conceptId);
  const label = concept?.label || 'Konsep';
  const score = mastery?.estimatedMastery ?? null;
  const hasWeakPrereq = (mastery?.weakPrerequisiteIds?.length ?? 0) > 0;

  let difficultyTier: TransferChallengePayload['difficultyTier'] = 'foundational';
  let difficultyRationaleId =
    'Bukti penguasaan masih terbatas, sehingga tantangan difokuskan pada transfer kontekstual dasar.';
  let difficultyRationaleEn =
    'Mastery evidence is still limited, so this challenge focuses on foundational contextual transfer.';

  if (score !== null && score >= 80 && !hasWeakPrereq && (mastery?.evidenceCount ?? 0) >= 3) {
    difficultyTier = 'novel_transfer';
    difficultyRationaleId = `Estimasi penguasaan kuat (${score}%) tanpa celah prasyarat — siap untuk skenario lintas konteks baru.`;
    difficultyRationaleEn = `Strong estimated mastery (${score}%) with no weak prerequisites — ready for a novel cross-context scenario.`;
  } else if (score !== null && score >= 55 && !hasWeakPrereq) {
    difficultyTier = 'applied';
    difficultyRationaleId = `Estimasi penguasaan berkembang (${score}%) — cocok untuk aplikasi pada variasi kasus baru.`;
    difficultyRationaleEn = `Developing estimated mastery (${score}%) — suited for applying the concept to a varied case.`;
  }

  // Pick a distinct, objectively evaluable question targeting this concept (preferring higher difficulty / scenario)
  const candidates = (studySet.questions || [])
    .filter(
      (q) =>
        q.id !== excludeQuestionId &&
        (q.targetConceptIds || []).includes(conceptId) &&
        getObjectivelyEvaluableType(q) !== null
    )
    .sort((a, b) => {
      const aScore = (a.difficultyLikert || 2) + (a.readingPassage ? 1.5 : 0) + ((a.targetConceptIds?.length || 0) > 1 ? 1 : 0);
      const bScore = (b.difficultyLikert || 2) + (b.readingPassage ? 1.5 : 0) + ((b.targetConceptIds?.length || 0) > 1 ? 1 : 0);
      if (difficultyTier === 'novel_transfer' || difficultyTier === 'applied') {
        return bScore - aScore || a.id.localeCompare(b.id);
      }
      return aScore - bScore || a.id.localeCompare(b.id);
    });

  const picked = candidates[0];
  const pickedType = getObjectivelyEvaluableType(picked);

  const prompts: Record<
    TransferChallengePayload['difficultyTier'],
    { id: string; en: string; criteria: string[] }
  > = {
    foundational: {
      id: `Belum ada soal transfer berbeda untuk "${label}". Mulai Drill Soal untuk evaluasi objektif, atau tulis catatan contoh sederhana di bawah (opsional, tidak mengubah skor mastery).`,
      en: `No distinct transfer question exists yet for "${label}". Launch Concept Drill for objective evaluation, or jot an optional everyday example below (does not change mastery).`,
      criteria: ['Menyebutkan ciri inti konsep dengan tepat', 'Memberi contoh konkret yang valid'],
    },
    applied: {
      id: `Belum ada soal transfer berbeda untuk "${label}". Mulai Drill Soal untuk evaluasi objektif, atau catat bagaimana perubahan satu variabel memengaruhi kasus standar (opsional).`,
      en: `No distinct transfer question exists yet for "${label}". Launch Concept Drill for objective evaluation, or optionally note how changing one variable alters the standard case.`,
      criteria: ['Mengidentifikasi variabel yang berubah', 'Menjelaskan dampaknya secara runtut'],
    },
    novel_transfer: {
      id: `Belum ada soal transfer berbeda untuk "${label}". Mulai Drill Soal untuk evaluasi objektif, atau catat rancangan skenario baru beserta batas keberlakuannya (opsional).`,
      en: `No distinct transfer question exists yet for "${label}". Launch Concept Drill for objective evaluation, or optionally note a novel scenario with its boundary conditions.`,
      criteria: [
        'Menghubungkan konsep ke konteks baru yang realistis',
        'Menyertakan batasan/syarat kapan konsep tidak lagi berlaku',
        'Menyusun alur penalaran yang konsisten',
      ],
    },
  };

  if (picked && pickedType) {
    return {
      difficultyTier,
      difficultyRationaleId,
      difficultyRationaleEn,
      conceptLabel: label,
      canEvaluateObjectively: true,
      question: picked,
      questionType: pickedType,
      options: pickedType === 'short_answer' ? [] : extractQuestionOptionMetadata(picked),
      scenarioPromptId: picked.question,
      scenarioPromptEn: picked.question,
      guidingCriteria: prompts[difficultyTier].criteria,
      sourceReferences: collectQuestionSources(picked),
    };
  }

  return {
    difficultyTier,
    difficultyRationaleId,
    difficultyRationaleEn,
    conceptLabel: label,
    canEvaluateObjectively: false,
    questionType: 'none',
    options: [],
    scenarioPromptId: prompts[difficultyTier].id,
    scenarioPromptEn: prompts[difficultyTier].en,
    guidingCriteria: prompts[difficultyTier].criteria,
    sourceReferences: [],
  };
}

/**
 * Evaluates a Transfer Challenge submission.
 * - Objective question -> `evaluated_performance` (`transfer_evaluated`, `dimension: 'transfer'`, `isRetrieval: !exposed`).
 * - Open response / self-rating (`strong`/`developing`/`needs_work`) -> strictly `telemetry` + `self_report` (NEVER mastery/SM-2).
 */
export function submitTransferChallenge(
  context: ActiveLearningContext,
  payload: TransferChallengePayload,
  input: TransferChallengeSubmission
): TransferChallengeResult {
  const nowMs = input.nowMs ?? Date.now();
  const events: LearningEvidenceEvent[] = [];
  const exposed = input.answerExposedBeforeResponse === true;

  const hasChoice =
    payload.questionType === 'single_choice' &&
    typeof input.selectedIndex === 'number' &&
    Number.isInteger(input.selectedIndex) &&
    input.selectedIndex >= 0 &&
    input.selectedIndex < payload.options.length;
  const hasMulti =
    payload.questionType === 'multiple_choice' &&
    Array.isArray(input.selectedIndices) &&
    input.selectedIndices.length > 0;
  const hasShort =
    payload.questionType === 'short_answer' &&
    typeof input.shortAnswer === 'string' &&
    input.shortAnswer.trim().length > 0;

  if (!payload.canEvaluateObjectively || !payload.question || (!hasChoice && !hasMulti && !hasShort)) {
    events.push(
      createTelemetryEvidence({
        dedupeKey: `al:${context.sessionId}:activity_completed`,
        conceptIds: context.conceptIds,
        sourceType: 'active_learning',
        outcomeKind: 'activity_completed',
        dimension: 'transfer',
        sessionId: context.sessionId,
        activityPattern: 'transfer_challenge',
        recordedAt: nowMs,
        metadata: {
          difficultyTier: payload.difficultyTier,
          reason: payload.canEvaluateObjectively ? 'empty_submission' : 'no_distinct_transfer_question',
        },
      })
    );
    appendOptionalCompanionEvents(events, context, 'transfer', nowMs, {
      optionalConfidence: input.optionalConfidence,
      optionalNote: input.optionalResponseText,
      optionalSelfRating: input.optionalSelfRating,
    });
    return {
      evaluated: false,
      isCorrect: null,
      explanationBullets: [],
      context: {
        ...context,
        completionStatus: 'completed',
        completedAt: nowMs,
        outcomeSummary: `Tantangan transfer (${payload.difficultyTier}) selesai tanpa evaluasi objektif.`,
      },
      events,
    };
  }

  const evalRes = evaluateQuestionSubmission(payload.question, {
    singleIndex: hasChoice ? input.selectedIndex : undefined,
    multipleIndices: hasMulti ? input.selectedIndices : undefined,
    shortAnswer: hasShort ? input.shortAnswer : undefined,
  });
  const isCorrect = evalRes.isCorrect === true;
  const selectedOption = hasChoice ? payload.options[input.selectedIndex!] : undefined;
  const correctOption =
    payload.questionType === 'single_choice'
      ? payload.options[payload.question.correctIndex]
      : payload.options.find((o) => o.isCorrect);
  const diagnosticHint = hasChoice
    ? interpretDistractorSelection(payload.question, input.selectedIndex!)
    : null;
  const evalMethod = payload.questionType === 'short_answer' ? 'deterministic_rule' : 'answer_key';

  events.push(
    createActiveLearningEvidence({
      dedupeKey: `al:${context.sessionId}:transfer_evaluated`,
      sessionId: context.sessionId,
      pattern: 'transfer_challenge',
      conceptIds: context.conceptIds,
      outcomeKind: 'transfer_evaluated',
      dimension: 'transfer',
      evidenceClass: 'evaluated_performance',
      evaluationStatus: 'evaluated',
      evaluationMethod: evalMethod,
      evaluatorVersion:
        evalMethod === 'deterministic_rule'
          ? EVIDENCE_EVALUATOR_VERSIONS.deterministicRule
          : EVIDENCE_EVALUATOR_VERSIONS.answerKey,
      assessmentType: `transfer:${payload.difficultyTier}:${payload.questionType}`,
      optionId: selectedOption?.optionId,
      selectedOptionIndex: hasChoice ? input.selectedIndex : undefined,
      answerExposedBeforeResponse: exposed,
      reliability: exposed ? 0.5 : 0.95,
      contextKey: `transfer:${payload.question.id}`,
      sourceReferences: payload.sourceReferences,
      distractorCategory: diagnosticHint && !diagnosticHint.isCorrect ? diagnosticHint.category : undefined,
      misconceptionHypothesis:
        diagnosticHint && !diagnosticHint.isCorrect ? diagnosticHint.hypothesis : undefined,
      scoreNormalized: isCorrect ? 1 : 0,
      isCorrect,
      isEvaluative: true,
      isRetrieval: !exposed,
      questionId: payload.question.id,
      difficultyLikert: payload.question.difficultyLikert,
      recordedAt: nowMs,
      metadata: { difficultyTier: payload.difficultyTier },
    })
  );

  appendOptionalCompanionEvents(events, context, 'transfer', nowMs, {
    optionalConfidence: input.optionalConfidence,
    optionalNote: input.optionalResponseText,
    optionalSelfRating: input.optionalSelfRating,
    questionId: payload.question.id,
  });

  return {
    evaluated: true,
    isCorrect,
    correctOption,
    explanationBullets: payload.question.explanationBullets || [],
    context: {
      ...context,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized: isCorrect ? 1 : 0,
      outcomeSummary: `Tantangan transfer (${payload.difficultyTier}): ${isCorrect ? 'benar' : 'belum tepat'}.`,
    },
    events,
  };
}

export function checkActivityEligibility(
  pattern: ActiveLearningPattern,
  studySet: StudySet,
  conceptIds: string[],
  question?: QuestionItem
): ActivityEligibility {
  const primaryId = conceptIds[0] || '';
  switch (pattern) {
    case 'explain_back':
      return { eligible: true };
    case 'guided_application': {
      const section = findPrimarySection(studySet, primaryId);
      const concept = getConceptNode(studySet.knowledgeGraph, primaryId);
      const hasLinkedQ = (studySet.questions || []).some(
        (q) => (q.targetConceptIds || []).includes(primaryId) && getObjectivelyEvaluableType(q) !== null
      );
      if (question || hasLinkedQ || section?.workedExamples?.length || concept) {
        return { eligible: true };
      }
      return { eligible: false, reason: 'Membutuhkan soal, contoh kasus, atau konsep kanonis.' };
    }
    case 'conceptual_contrast': {
      const payload = buildConceptualContrastPayload(studySet, primaryId);
      return payload
        ? { eligible: true }
        : { eligible: false, reason: 'Belum ada konsep pembanding yang terhubung pada Knowledge Graph.' };
    }
    case 'predict_and_explore': {
      const payload = buildPredictAndExplorePayload(studySet, primaryId, question);
      return payload
        ? { eligible: true }
        : { eligible: false, reason: 'Tidak ada contoh terverifikasi atau soal untuk memvalidasi prediksi.' };
    }
    case 'transfer_challenge': {
      const concept = getConceptNode(studySet.knowledgeGraph, primaryId);
      if (!concept && !question) {
        return { eligible: false, reason: 'Membutuhkan konsep target untuk menyusun tantangan transfer.' };
      }
      return { eligible: true };
    }
    case 'retrieval_flashcard':
      return (studySet.flashcards || []).length > 0
        ? { eligible: true }
        : { eligible: false, reason: 'Belum ada flashcard pada set belajar ini.' };
    case 'study_guide_review': {
      const sections = resolveSectionsForConcept(studySet.studyGuide, primaryId);
      return sections.length > 0
        ? { eligible: true }
        : { eligible: false, reason: 'Belum ada bagian Study Guide yang terhubung ke konsep ini.' };
    }
  }
}

let sessionCounter = 0;

/**
 * Starts an active learning session in `in_progress` status and emits a NON-evaluative `activity_started` telemetry event.
 */
export function createActiveLearningContext(params: {
  pattern: ActiveLearningPattern;
  conceptIds: string[];
  conceptLabel: string;
  questionId?: string;
  sectionId?: string;
  diagnosisId?: string;
  interventionId?: string;
  payload?: Record<string, unknown>;
  nowMs?: number;
}): { context: ActiveLearningContext; startEvent: LearningEvidenceEvent } {
  const nowMs = params.nowMs ?? Date.now();
  sessionCounter = (sessionCounter + 1) % 100000;
  const sessionId = `al_${params.pattern}_${nowMs}_${sessionCounter}`;
  const conceptIds = Array.from(new Set(params.conceptIds.filter(Boolean)));
  const primaryConceptId = conceptIds[0] || '';

  const context: ActiveLearningContext = {
    sessionId,
    pattern: params.pattern,
    conceptIds,
    primaryConceptId,
    conceptLabel: params.conceptLabel,
    questionId: params.questionId,
    sectionId: params.sectionId,
    diagnosisId: params.diagnosisId,
    interventionId: params.interventionId,
    completionStatus: 'in_progress',
    startedAt: nowMs,
    payload: params.payload,
  };

  const startEvent = createTelemetryEvidence({
    dedupeKey: `al:${sessionId}:activity_started`,
    sessionId,
    sourceType: 'active_learning',
    activityPattern: params.pattern,
    conceptIds,
    outcomeKind: 'activity_started',
    dimension: ACTIVITY_REGISTRY[params.pattern].defaultDimension,
    questionId: params.questionId,
    sectionId: params.sectionId,
    recordedAt: nowMs,
  });

  return { context, startEvent };
}

/**
 * Marks an active learning session abandoned (never completed) and emits a non-evaluative telemetry event.
 */
export function abandonActiveLearning(
  context: ActiveLearningContext,
  nowMs = Date.now()
): { context: ActiveLearningContext; event: LearningEvidenceEvent } {
  return {
    context: {
      ...context,
      completionStatus: 'abandoned',
      completedAt: nowMs,
    },
    event: createTelemetryEvidence({
      dedupeKey: `al:${context.sessionId}:activity_abandoned`,
      sessionId: context.sessionId,
      sourceType: 'active_learning',
      activityPattern: context.pattern,
      conceptIds: context.conceptIds,
      outcomeKind: 'activity_abandoned',
      dimension: ACTIVITY_REGISTRY[context.pattern].defaultDimension,
      recordedAt: nowMs,
    }),
  };
}

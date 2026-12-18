import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  ActiveLearningPattern,
  FeynmanSession,
  KnowledgeGraphData,
  LearningEvidenceEvent,
  QuestionItem,
  StudySet,
} from '../src/types';
import {
  appendEvidenceWithArchive,
  classifyAndMigrateLegacyEvidence,
  createAssessmentEvidence,
  createEvidenceEvent,
  createFeynmanEvidence,
  createFlashcardEvidence,
  createSelfReportEvidence,
  createTelemetryEvidence,
  isEligibleRetrievalEvent,
  isEvaluatedPerformanceEvent,
  isEvaluativeOutcome,
  MAX_LEARNING_EVIDENCE_EVENTS,
} from '../src/utils/learningEvidence';
import {
  ALL_DISTRACTOR_CATEGORIES,
  interpretDistractorSelection,
  validateQuestionAndDistractors,
} from '../src/utils/distractorEngineering';
import {
  buildRapidGuidedProblemPayload,
  createActiveLearningContext,
  submitRapidGuidedProblem,
} from '../src/utils/activeLearning';
import { diagnoseLearningDifficulty } from '../src/utils/learningDiagnosis';
import {
  applySm2Review,
  mapEvidenceToRetrievalQuality,
  rebuildRetentionStatesFromEvidence,
  updateRetentionStatesFromEvidence,
} from '../src/utils/knowledgeRetention';
import {
  computeAllConceptMastery,
  computeConceptMastery,
  generateMasteryExplanation,
  MASTERY_MODEL_METADATA,
} from '../src/utils/masteryAnalytics';
import {
  CURRENT_STUDY_SET_SCHEMA_VERSION,
  migrateStudySetSchema,
} from '../src/utils/schemaMigration';
import { parseImportedStudySetJson } from '../src/utils/exportImport';
import { ActiveLearningDrawer } from '../src/components/ActiveLearningDrawer';
import { MasteryAnalyticsPanel } from '../src/components/MasteryAnalyticsPanel';

const BASE_TIME = 1_700_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeKg(): KnowledgeGraphData {
  return {
    id: 'kg_rev',
    title: 'Kimia Dasar',
    rootNodeId: 'c_prereq',
    generatedAt: BASE_TIME,
    updatedAt: BASE_TIME,
    nodes: [
      {
        id: 'c_prereq',
        label: 'Konsep Mol',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Satuan jumlah partikel sebesar bilangan Avogadro.',
        stage: 1,
        keywords: ['mol', 'avogadro'],
        evidenceIds: ['ev_src_1'],
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'c_target',
        label: 'Molaritas',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Jumlah mol zat terlarut per liter larutan.',
        stage: 2,
        keywords: ['molaritas', 'volume'],
        evidenceIds: ['ev_src_1'],
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'c_contrast',
        label: 'Molalitas',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Jumlah mol zat terlarut per kilogram pelarut murni.',
        stage: 2,
        keywords: ['molalitas', 'pelarut'],
        evidenceIds: ['ev_src_1'],
        extractionMethod: 'direct',
        confidence: 0.95,
      },
    ],
    edges: [
      {
        id: 'e_pre',
        from: 'c_prereq',
        to: 'c_target',
        relationType: 'PREREQUISITE_OF',
        layer: 'learning_dependency',
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'e_con',
        from: 'c_target',
        to: 'c_contrast',
        relationType: 'CONTRASTS_WITH',
        layer: 'conceptual',
        extractionMethod: 'direct',
        confidence: 0.95,
      },
    ],
    evidence: [],
  };
}

function makeQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: 'q_m1',
    question: 'Larutan 0,5 mol NaCl dalam 2 L larutan memiliki molaritas berapa?',
    options: ['0,25 M', '1,00 M', '2,50 M', '4,00 M'],
    correctIndex: 0,
    explanationBullets: ['M = n / V = 0,5 / 2 = 0,25 M.'],
    solutionSteps: ['Identifikasi n = 0,5 mol dan V = 2 L', 'Hitung M = 0,5 / 2 = 0,25 M'],
    glossaryTerms: [],
    difficultyLikert: 3,
    activeIndicators: [],
    targetConceptIds: ['c_target'],
    sourceMaterialId: 'mat_1',
    evidenceIds: ['ev_src_1'],
    optionMetadata: [
      {
        optionId: 'opt_q_m1_0',
        index: 0,
        text: '0,25 M',
        isCorrect: true,
        rationale: 'M = n / V = 0,5 / 2.',
      },
      {
        optionId: 'opt_q_m1_1',
        index: 1,
        text: '1,00 M',
        isCorrect: false,
        misconceptionCategory: 'formula_misapplication',
        misconceptionHypothesis: 'Mengalikan mol dengan volume (n * V) alih-alih membagi.',
        whyIncorrect: 'Mengalikan 0,5 × 2 keliru; molaritas adalah mol dibagi volume.',
      },
      {
        optionId: 'opt_q_m1_2',
        index: 2,
        text: '2,50 M',
        isCorrect: false,
        misconceptionCategory: 'sign_or_calculation_slip',
        misconceptionHypothesis: 'Menjumlahkan mol dan volume.',
      },
      {
        optionId: 'opt_q_m1_3',
        index: 3,
        text: '4,00 M',
        isCorrect: false,
        misconceptionCategory: 'reversed_relationship',
        misconceptionHypothesis: 'Membagi volume dengan mol (V / n).',
      },
    ],
    ...overrides,
  };
}

function makeStudySet(overrides: Partial<StudySet> = {}): StudySet {
  const q1 = makeQuestion();
  return {
    id: 'set_rev',
    title: 'Larutan',
    promptTopic: 'Molaritas & Molalitas',
    language: 'id',
    materials: [],
    questions: [q1],
    flashcards: [],
    studyGuide: {
      overview: 'Ringkasan konsentrasi larutan.',
      generatedAt: BASE_TIME,
      sections: [
        {
          sectionId: 'sec_target',
          title: 'Molaritas',
          summary: 'Konsentrasi berbasis volume larutan.',
          keyPoints: ['Satuan penyebutnya adalah liter total larutan'],
          workedExamples: [
            {
              title: 'Contoh Molaritas',
              problemOrCase: 'Hitung molaritas 1 mol zat dalam 4 L larutan.',
              stepByStepSolution: ['M = 1 / 4', 'M = 0,25 M'],
              takeaway: '0,25 M',
            },
          ],
          glossary: [],
          conceptIds: ['c_target'],
        },
      ],
    },
    mindMap: null,
    knowledgeGraph: makeKg(),
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 5,
    barRemedialAdded: 0,
    likertLevel: 3,
    enabledIndicators: [],
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function makeFeynmanSession(overrides: Partial<FeynmanSession> = {}): FeynmanSession {
  return {
    id: 'feyn_1',
    topicTitle: 'Molaritas',
    conceptContext: 'Jumlah mol zat terlarut per liter larutan.',
    promptQuestion: 'Jelaskan molaritas dengan bahasamu sendiri.',
    sourceMaterialId: 'mat_1',
    conceptIds: ['c_target'],
    turns: [
      {
        id: 't1',
        role: 'user',
        content: 'Molaritas mengukur banyaknya mol zat terlarut dalam setiap satu liter larutan total.',
        createdAt: BASE_TIME,
      },
    ],
    latestEvaluation: {
      scoreClarity: 4,
      scoreLogic: 5,
      scoreAnalogy: 3,
      isMastered: true,
      statusLabel: 'mastered',
      detectedIssues: [],
      praise: 'Penjelasan runtut.',
      nextProbeQuestion: 'Apa bedanya jika pelarutnya diukur dalam kilogram?',
    },
    updatedAt: BASE_TIME + 1000,
    ...overrides,
  };
}

describe('8.1 Guided Problem Solving (Rapid, Zero Forced Writing)', () => {
  it('evaluates valid correct/wrong answers without typing, keeps empty submissions telemetry-only, and isolates hints/notes/confidence', () => {
    const q = makeQuestion();
    const set = makeStudySet({ questions: [q] });
    const payload = buildRapidGuidedProblemPayload(set, 'c_target', q);
    const { context } = createActiveLearningContext({
      pattern: 'guided_application',
      conceptIds: ['c_target'],
      conceptLabel: 'Molaritas',
      questionId: q.id,
      nowMs: BASE_TIME,
    });

    // Empty submission -> telemetry only, no mastery
    const empty = submitRapidGuidedProblem(context, payload, { nowMs: BASE_TIME + 100 });
    assert.equal(empty.evaluated, false);
    assert.equal(empty.events[0].evidenceClass, 'telemetry');
    const emptyMastery = computeConceptMastery('c_target', makeStudySet({ learningEvidence: empty.events }), undefined, BASE_TIME + 100);
    assert.equal(emptyMastery.state, 'not_evaluated');

    // Wrong answer with 2 hints + max confidence 5 + long note -> STILL wrong (score 0)
    const wrong = submitRapidGuidedProblem(context, payload, {
      selectedIndex: 1,
      hintsRevealed: 2,
      optionalConfidence: 5,
      optionalNote: 'Ini catatan panjang sekali yang menjelaskan panjang lebar mengapa saya memilih 1,00 M.',
      nowMs: BASE_TIME + 200,
    });
    assert.equal(wrong.evaluated, true);
    assert.equal(wrong.isCorrect, false);
    const evalEv = wrong.events.find((e) => e.evidenceClass === 'evaluated_performance')!;
    const hintEv = wrong.events.find((e) => e.outcomeKind === 'hint_revealed')!;
    const confEv = wrong.events.find((e) => e.outcomeKind === 'confidence_reported')!;
    const noteEv = wrong.events.find((e) => e.outcomeKind === 'note_submitted')!;
    assert.ok(evalEv && hintEv && confEv && noteEv);
    assert.equal(evalEv.scoreNormalized, 0);
    assert.equal(evalEv.isCorrect, false);
    assert.equal(evalEv.hintsUsedBeforeAnswer, 2);
    assert.deepEqual(evalEv.conceptIds, ['c_target']);
    assert.equal(hintEv.evidenceClass, 'telemetry');
    assert.equal(confEv.evidenceClass, 'self_report');
    assert.equal(noteEv.evidenceClass, 'telemetry');
    assert.equal(confEv.isEvaluative, false);
    assert.equal(noteEv.isEvaluative, false);
    assert.equal(wrong.diagnosticHint?.status, 'possible');
    assert.equal(wrong.diagnosticHint?.category, 'formula_misapplication');

    // Correct answer with solution revealed before answering -> evaluated but isRetrieval = false
    const exposed = submitRapidGuidedProblem(context, payload, {
      selectedIndex: 0,
      solutionRevealedBeforeAnswer: true,
      nowMs: BASE_TIME + 300,
    });
    const exposedEv = exposed.events[0];
    assert.equal(exposed.isCorrect, true);
    assert.equal(exposedEv.evidenceClass, 'evaluated_performance');
    assert.equal(exposedEv.answerExposedBeforeResponse, true);
    assert.equal(exposedEv.isRetrieval, false);
    assert.equal(isEligibleRetrievalEvent(exposedEv), false);
  });
});

describe('8.2 Distractor Validation & Tentative Diagnosis', () => {
  it('exposes 10 structured categories and detects all 8 quality-criteria defects', () => {
    assert.equal(ALL_DISTRACTOR_CATEGORIES.length, 10);

    const validIds = new Set(['c_target']);
    const validEvIds = new Set(['ev_src_1']);

    // Clean question passes with valid: true
    const clean = validateQuestionAndDistractors(makeQuestion(), {
      validConceptIds: validIds,
      validEvidenceIds: validEvIds,
      requireGrounding: true,
      requireConceptLink: true,
    });
    assert.equal(clean.valid, true, JSON.stringify(clean.errors));

    // 1. Missing answer key
    const noKey = validateQuestionAndDistractors(makeQuestion({ correctIndex: 99 }));
    assert.ok(noKey.errors.some((e) => e.code === 'MISSING_ANSWER_KEY'));

    // 2. >1 correct option in single_choice
    const multiCorrect = validateQuestionAndDistractors(
      makeQuestion({
        optionMetadata: [
          { optionId: 'a', index: 0, text: '0,25 M', isCorrect: true },
          { optionId: 'b', index: 1, text: '1,00 M', isCorrect: true },
        ],
      })
    );
    assert.ok(multiCorrect.errors.some((e) => e.code === 'INVALID_CORRECT_COUNT'));

    // 3. Duplicate & near-duplicate options
    const dup = validateQuestionAndDistractors(
      makeQuestion({ options: ['0,25 M', '0,25 m', '2,50 M', '4,00 M'] })
    );
    assert.ok(dup.errors.some((e) => e.code === 'DUPLICATE_OPTION'));

    const nearDup = validateQuestionAndDistractors(
      makeQuestion({
        options: [
          'air mendidih pada suhu seratus derajat celsius pada tekanan standar',
          'air mendidih pada suhu seratus derajat celsius pada tekanan',
          'es mencair pada suhu nol derajat celsius di ruang terbuka',
          'uap mengembun menjadi cairan ketika didinginkan perlahan',
        ],
      })
    );
    assert.ok(nearDup.warnings.some((w) => w.code === 'NEAR_DUPLICATE_OPTION'));

    // 4. Empty & trivial/implausible distractors + length outlier
    const badOpts = validateQuestionAndDistractors(
      makeQuestion({
        options: ['0,25 M', '', 'semua benar', 'placeholder'],
      })
    );
    assert.ok(badOpts.errors.some((e) => e.code === 'EMPTY_OR_AMBIGUOUS_OPTION'));
    assert.ok(badOpts.errors.some((e) => e.code === 'IMPLAUSIBLE_OR_TRIVIAL_DISTRACTOR'));

    // 5. Invalid misconception category/mapping
    const badMap = validateQuestionAndDistractors(
      makeQuestion({
        optionMetadata: [
          {
            optionId: 'a',
            index: 0,
            text: '0,25 M',
            isCorrect: true,
            misconceptionHypothesis: 'Seharusnya tidak ada di opsi benar',
          },
          {
            optionId: 'b',
            index: 1,
            text: '1,00 M',
            isCorrect: false,
            misconceptionCategory: 'made_up_category' as never,
          },
        ],
      })
    );
    assert.ok(badMap.errors.filter((e) => e.code === 'INVALID_MISCONCEPTION_MAPPING').length >= 2);

    // 6. Invalid KG concept link
    const badConcept = validateQuestionAndDistractors(
      makeQuestion({ targetConceptIds: ['c_nonexistent'] }),
      { validConceptIds: validIds }
    );
    assert.ok(badConcept.errors.some((e) => e.code === 'INVALID_CONCEPT_LINK'));

    // 7. Missing source grounding (requireGrounding: true)
    const noGround = validateQuestionAndDistractors(
      makeQuestion({ sourceMaterialId: undefined, sourceExcerpt: undefined, evidenceIds: [] }),
      { requireGrounding: true }
    );
    assert.ok(noGround.errors.some((e) => e.code === 'MISSING_SOURCE_GROUNDING'));

    // 8. Answer leakage
    const leak = validateQuestionAndDistractors(
      makeQuestion({
        question: 'Berapa molaritasnya? Jawaban: A',
        options: ['0,25 M (benar)', '1,00 M', '2,50 M', '4,00 M'],
      })
    );
    assert.ok(leak.errors.filter((e) => e.code === 'ANSWER_LEAKAGE').length >= 2);
  });

  it('keeps single distractor selection strictly tentative (never CONFIRMED) and ignores non-evaluated priorEvidence', () => {
    const q = makeQuestion();
    const interp = interpretDistractorSelection(q, 1);
    assert.ok(interp);
    assert.equal(interp.status, 'possible');
    assert.equal(interp.category, 'formula_misapplication');

    // Noise priorEvidence (telemetry, self_report, legacy_unverified, uncertain) must be ignored
    const noise: LearningEvidenceEvent[] = [
      createTelemetryEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'activity_completed', recordedAt: BASE_TIME - 5000 }),
      createSelfReportEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'self_rating_reported', recordedAt: BASE_TIME - 4000 }),
      {
        ...createAssessmentEvidence({ question: q, isCorrect: false, sourceType: 'smart_study', recordedAt: BASE_TIME - 3000 }),
        evidenceClass: 'legacy_unverified',
        isEvaluative: false,
      },
      {
        ...createAssessmentEvidence({ question: q, isCorrect: false, sourceType: 'smart_study', recordedAt: BASE_TIME - 2000 }),
        evaluationStatus: 'uncertain',
        isEvaluative: false,
      },
    ];

    const diag = diagnoseLearningDifficulty({
      question: q,
      selectedOptionIndex: 1,
      priorEvidence: noise,
      knowledgeGraph: makeKg(),
      recordedAt: BASE_TIME,
    });
    assert.notEqual(diag.status, 'CONFIRMED');
    assert.equal(diag.observedEvidence.interpretationStatus, 'possible');
    assert.equal(diag.observedEvidence.distractorCategory, 'formula_misapplication');
  });
});

describe('8.3 Evidence Integrity & Strict Allowlist', () => {
  it('enforces explicit allowlist and rejects telemetry/self-report/unknown/legacy from mastery & SM-2', () => {
    assert.equal(isEvaluativeOutcome('correct_response'), true);
    assert.equal(isEvaluativeOutcome('guided_problem_evaluated'), true);
    assert.equal(isEvaluativeOutcome('guided_application_completed'), false);
    assert.equal(isEvaluativeOutcome('contrast_completed'), false);
    assert.equal(isEvaluativeOutcome('some_future_unknown_outcome'), false);

    const nonEval: LearningEvidenceEvent[] = [
      createTelemetryEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'activity_started' }),
      createTelemetryEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'activity_completed' }),
      createTelemetryEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'activity_abandoned' }),
      createTelemetryEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'hint_revealed' }),
      createTelemetryEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'note_submitted' }),
      createSelfReportEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'confidence_reported' }),
      createSelfReportEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'self_rating_reported' }),
      createEvidenceEvent({
        conceptIds: ['c_target'],
        sourceType: 'active_learning',
        outcomeKind: 'unknown_future_event' as never,
        dimension: 'conceptual',
        isEvaluative: true,
        scoreNormalized: 1,
      }),
    ];

    for (const ev of nonEval) {
      assert.equal(isEvaluatedPerformanceEvent(ev), false, `Expected non-evaluative: ${ev.outcomeKind}`);
      assert.equal(isEligibleRetrievalEvent(ev), false);
      assert.equal(mapEvidenceToRetrievalQuality(ev), null);
    }

    const m = computeConceptMastery('c_target', makeStudySet({ learningEvidence: nonEval }), undefined, BASE_TIME);
    assert.equal(m.state, 'not_evaluated');
    assert.equal(m.evidenceCount, 0);
  });

  it('validates Feynman user explanations and AI rubric scores strictly', () => {
    // Valid session
    const ok = createFeynmanEvidence({ session: makeFeynmanSession() });
    assert.ok(ok);
    assert.equal(ok.evidenceClass, 'evaluated_performance');
    assert.equal(ok.evaluationStatus, 'evaluated');
    assert.equal(ok.isEvaluative, true);
    assert.equal(ok.scoreNormalized, Number(((4 + 5 + 3) / 15).toFixed(4)));
    assert.equal(ok.evaluatorVersion, 'feynman-rubric-v2');

    // Empty / trivial / repeated-word input -> uncertain, not evaluative
    const trivial = createFeynmanEvidence({
      session: makeFeynmanSession({
        turns: [{ id: 't1', role: 'user', content: 'ya ya ya ya', createdAt: BASE_TIME }],
      }),
    });
    assert.ok(trivial);
    assert.equal(trivial.evaluationStatus, 'uncertain');
    assert.equal(trivial.isEvaluative, false);
    assert.equal(isEvaluatedPerformanceEvent(trivial), false);

    // Malformed / NaN / out-of-range AI rubric scores -> needs_review, not evaluative
    const nanScore = createFeynmanEvidence({
      session: makeFeynmanSession({
        latestEvaluation: { ...makeFeynmanSession().latestEvaluation!, scoreLogic: Number.NaN },
      }),
    });
    assert.ok(nanScore);
    assert.equal(nanScore.evaluationStatus, 'needs_review');
    assert.equal(nanScore.isEvaluative, false);

    const outOfRange = createFeynmanEvidence({
      session: makeFeynmanSession({
        latestEvaluation: { ...makeFeynmanSession().latestEvaluation!, scoreClarity: 9 },
      }),
    });
    assert.ok(outOfRange);
    assert.equal(outOfRange.evaluationStatus, 'needs_review');
    assert.equal(outOfRange.isEvaluative, false);
  });

  it('excludes invalid concept IDs when a canonical Knowledge Graph has nodes', () => {
    const q = makeQuestion({ targetConceptIds: ['c_ghost_not_in_kg'] });
    const ev = createAssessmentEvidence({ question: q, isCorrect: true, sourceType: 'smart_study', recordedAt: BASE_TIME });
    const all = computeAllConceptMastery(makeStudySet({ learningEvidence: [ev] }), BASE_TIME);
    assert.equal(all['c_ghost_not_in_kg'], undefined);
  });
});

describe('8.4 P6 SM-2 Retention Hardening', () => {
  it('maps quality with format, hints, exposure, and dampens same-session identical-question repeats', () => {
    const mcq = makeQuestion({ id: 'q_mcq', questionType: 'single_choice' });
    const sa = makeQuestion({
      id: 'q_sa',
      questionType: 'short_answer',
      shortAnswerConfig: { acceptedAnswers: ['0.25 M'] },
    });

    assert.equal(
      mapEvidenceToRetrievalQuality(
        createAssessmentEvidence({ question: mcq, isCorrect: true, sourceType: 'smart_study' })
      )?.quality,
      4
    );
    assert.equal(
      mapEvidenceToRetrievalQuality(
        createAssessmentEvidence({ question: sa, isCorrect: true, sourceType: 'smart_study' })
      )?.quality,
      5
    );
    assert.equal(
      mapEvidenceToRetrievalQuality(
        createAssessmentEvidence({ question: mcq, isCorrect: false, sourceType: 'smart_study' })
      )?.quality,
      1
    );
    // 1 hint: 4 -> 3; 2 hints: 4 -> 2
    assert.equal(
      mapEvidenceToRetrievalQuality(
        createAssessmentEvidence({ question: mcq, isCorrect: true, sourceType: 'smart_study', hintsUsedBeforeAnswer: 1 })
      )?.quality,
      3
    );
    assert.equal(
      mapEvidenceToRetrievalQuality(
        createAssessmentEvidence({ question: mcq, isCorrect: true, sourceType: 'smart_study', hintsUsedBeforeAnswer: 2 })
      )?.quality,
      2
    );
    // Exposed answer -> null
    assert.equal(
      mapEvidenceToRetrievalQuality(
        createAssessmentEvidence({ question: mcq, isCorrect: true, sourceType: 'smart_study', answerExposedBeforeResponse: true })
      ),
      null
    );

    // Same-session identical question repeat must NOT inflate repetitions/interval/easeFactor
    const e1 = createAssessmentEvidence({ question: mcq, isCorrect: true, sourceType: 'smart_study', sessionId: 's1', attemptIndex: 1, recordedAt: BASE_TIME });
    const e2 = createAssessmentEvidence({ question: mcq, isCorrect: true, sourceType: 'smart_study', sessionId: 's1', attemptIndex: 2, recordedAt: BASE_TIME + 10_000 });
    const st1 = updateRetentionStatesFromEvidence({}, [e1])['c_target'];
    const st2 = updateRetentionStatesFromEvidence({ c_target: st1 }, [e2])['c_target'];
    assert.equal(st2.repetitions, st1.repetitions);
    assert.equal(st2.intervalDays, st1.intervalDays);
    assert.equal(st2.easeFactor, st1.easeFactor);
    assert.equal(st2.totalReviews, st1.totalReviews);
    assert.equal(st2.reviewHistory[st2.reviewHistory.length - 1].dampenedRepeat, true);

    // Distinct question across a new session advances SM-2
    const mcq2 = makeQuestion({ id: 'q_mcq_2' });
    const e3 = createAssessmentEvidence({ question: mcq2, isCorrect: true, sourceType: 'test', sessionId: 's2', recordedAt: BASE_TIME + DAY_MS });
    const st3 = updateRetentionStatesFromEvidence({ c_target: st2 }, [e3])['c_target'];
    assert.equal(st3.repetitions, 2);
    assert.equal(st3.intervalDays, 6);

    // Classic SM-2 direct sanity check: dampen flag does not mutate state
    const direct = applySm2Review(st1, 'c_target', 4, 'mcq', BASE_TIME + 5000, 'ev_d', { dampenedRepeat: true });
    assert.equal(direct.repetitions, st1.repetitions);

    // Rebuild excludes legacy_unverified
    const legacySelfRated: LearningEvidenceEvent = {
      evidenceId: 'leg_1',
      conceptIds: ['c_target'],
      sourceType: 'active_learning',
      outcomeKind: 'prediction_evaluated',
      dimension: 'conceptual',
      evidenceClass: 'legacy_unverified',
      evaluationStatus: 'unevaluated',
      isEvaluative: false,
      isRetrieval: false,
      scoreNormalized: 0.9,
      recordedAt: BASE_TIME - 1000,
    };
    const rebuilt = rebuildRetentionStatesFromEvidence([legacySelfRated, e1]);
    assert.equal(rebuilt['c_target'].totalReviews, 1);
  });
});

describe('8.5 P7 Mastery Analytics & Heuristic Transparency', () => {
  it('distinguishes 0, 1-2, 5 identical repeats vs 5 distinct items, handles multi-session strongly_demonstrated, inconsistency, and weak prerequisites', () => {
    assert.equal(MASTERY_MODEL_METADATA.version, 'heuristic-v2');
    assert.equal(MASTERY_MODEL_METADATA.isEmpiricallyCalibrated, false);

    // 0 events -> not_evaluated
    assert.equal(computeConceptMastery('c_target', makeStudySet(), undefined, BASE_TIME).state, 'not_evaluated');

    // 2 events -> insufficient_evidence
    const two = [1, 2].map((i) =>
      createAssessmentEvidence({ question: makeQuestion({ id: `q_${i}` }), isCorrect: true, sourceType: 'smart_study', sessionId: `s${i}`, recordedAt: BASE_TIME - i * 1000 })
    );
    assert.equal(computeConceptMastery('c_target', makeStudySet({ learningEvidence: two }), undefined, BASE_TIME).state, 'insufficient_evidence');

    // 5 identical-question repeats vs 5 distinct questions
    const repQ = makeQuestion({ id: 'q_repeat' });
    const fiveRepeats = [1, 2, 3, 4, 5].map((i) =>
      createAssessmentEvidence({ question: repQ, isCorrect: true, sourceType: i % 2 === 0 ? 'test' : 'smart_study', sessionId: `s${i}`, attemptIndex: i, recordedAt: BASE_TIME - (6 - i) * DAY_MS })
    );
    const fiveDistinct = [1, 2, 3, 4, 5].map((i) =>
      createAssessmentEvidence({ question: makeQuestion({ id: `q_u_${i}` }), isCorrect: true, sourceType: i % 2 === 0 ? 'test' : 'smart_study', sessionId: `s${i}`, recordedAt: BASE_TIME - (6 - i) * DAY_MS })
    );
    const mRep = computeConceptMastery('c_target', makeStudySet({ learningEvidence: fiveRepeats }), undefined, BASE_TIME);
    const mDist = computeConceptMastery('c_target', makeStudySet({ learningEvidence: fiveDistinct }), undefined, BASE_TIME);
    assert.equal(mRep.uniqueQuestionCount, 1);
    assert.equal(mDist.uniqueQuestionCount, 5);
    assert.ok(mRep.confidence < mDist.confidence, `Expected ${mRep.confidence} < ${mDist.confidence}`);
    assert.notEqual(mRep.state, 'proficient');
    assert.notEqual(mRep.state, 'strongly_demonstrated');
    assert.equal(mDist.state, 'strongly_demonstrated');

    // Inconsistent answers drop consistency and prevent proficient
    const inconsistent = [true, false, true, false, true].map((ok, i) =>
      createAssessmentEvidence({ question: makeQuestion({ id: `q_inc_${i}` }), isCorrect: ok, sourceType: 'smart_study', sessionId: `s${i}`, recordedAt: BASE_TIME - (5 - i) * 1000 })
    );
    const mInc = computeConceptMastery('c_target', makeStudySet({ learningEvidence: inconsistent }), undefined, BASE_TIME);
    assert.ok(mInc.consistency < 0.6);
    assert.notEqual(mInc.state, 'proficient');
    assert.notEqual(mInc.state, 'strongly_demonstrated');

    // Weak prerequisite triggers possible_learning_bottleneck on weak target
    const prereqQ = makeQuestion({ id: 'q_pre', targetConceptIds: ['c_prereq'] });
    const weakEvents = [
      createAssessmentEvidence({ question: prereqQ, isCorrect: false, sourceType: 'smart_study', recordedAt: BASE_TIME - 2000 }),
      createAssessmentEvidence({ question: makeQuestion({ id: 'q_t1' }), isCorrect: false, sourceType: 'smart_study', recordedAt: BASE_TIME - 1000 }),
    ];
    const all = computeAllConceptMastery(makeStudySet({ learningEvidence: weakEvents }), BASE_TIME);
    assert.equal(all['c_target'].bottleneckStatus, 'possible_learning_bottleneck');
    assert.deepEqual(all['c_target'].weakPrerequisiteIds, ['c_prereq']);

    // Flashcard recall default reliability & explanation includes Estimated Mastery + legacy count
    const fcEv = createFlashcardEvidence({
      card: { id: 'fc_1', front: 'M?', back: 'n/V', difficultyLikert: 2, mastery: 'known', reviewCount: 0, conceptIds: ['c_target'] },
      outcome: 'known',
      recordedAt: BASE_TIME,
    });
    assert.equal(fcEv.reliability, 0.72);
    const explId = generateMasteryExplanation({ ...mDist, legacyExcludedCount: 2 }, 'Molaritas', true);
    const explEn = generateMasteryExplanation({ ...mDist, legacyExcludedCount: 2 }, 'Molaritas', false);
    assert.ok(explId.includes('Estimasi Penguasaan'));
    assert.ok(explId.includes('legacy_unverified'));
    assert.ok(explEn.includes('Estimated Mastery'));
    assert.ok(explEn.includes('legacy_unverified'));
  });
});

describe('Schema Migration v3 & Archive Pruning & SSR Smoke Tests', () => {
  it('migrates v2 StudySet to v3 without deleting legacy events, downgrades 4 legacy events, rebuilds retention/mastery, and is idempotent', () => {
    assert.equal(CURRENT_STUDY_SET_SCHEMA_VERSION, 3);
    const v2Events: LearningEvidenceEvent[] = [
      {
        evidenceId: 'v2_ga',
        conceptIds: ['c_target'],
        sourceType: 'active_learning',
        outcomeKind: 'guided_application_completed',
        dimension: 'procedural',
        scoreNormalized: 0.85,
        isEvaluative: true,
        isRetrieval: false,
        recordedAt: BASE_TIME - 5000,
      },
      {
        evidenceId: 'v2_cc',
        conceptIds: ['c_target'],
        sourceType: 'active_learning',
        outcomeKind: 'contrast_completed',
        dimension: 'conceptual',
        scoreNormalized: 0.78,
        isEvaluative: true,
        isRetrieval: false,
        recordedAt: BASE_TIME - 4000,
      },
      {
        evidenceId: 'v2_pe',
        conceptIds: ['c_target'],
        sourceType: 'active_learning',
        outcomeKind: 'prediction_evaluated',
        dimension: 'conceptual',
        scoreNormalized: 0.9,
        isEvaluative: true,
        isRetrieval: true,
        recordedAt: BASE_TIME - 3000,
        metadata: { matchAssessment: 'accurate' },
      },
      {
        evidenceId: 'v2_tc',
        conceptIds: ['c_target'],
        sourceType: 'active_learning',
        outcomeKind: 'transfer_evaluated',
        dimension: 'transfer',
        scoreNormalized: 0.9,
        isEvaluative: true,
        isRetrieval: true,
        recordedAt: BASE_TIME - 2000,
        metadata: { selfRating: 'strong' },
      },
      {
        evidenceId: 'v2_ok',
        conceptIds: ['c_target'],
        sourceType: 'smart_study',
        outcomeKind: 'correct_response',
        dimension: 'recognition',
        isCorrect: true,
        scoreNormalized: 1,
        isEvaluative: true,
        isRetrieval: true,
        questionId: 'q_m1',
        recordedAt: BASE_TIME - 1000,
      },
    ];

    // Quick direct classifier check
    assert.equal(classifyAndMigrateLegacyEvidence(v2Events[0]).event.evidenceClass, 'legacy_unverified');
    assert.equal(classifyAndMigrateLegacyEvidence(v2Events[4]).event.evidenceClass, 'evaluated_performance');

    const v2Set: StudySet = {
      ...makeStudySet({ learningEvidence: v2Events }),
      studySetSchemaVersion: 2,
    };

    const res1 = migrateStudySetSchema(v2Set, { nowMs: BASE_TIME });
    assert.equal(res1.status, 'migrated');
    assert.ok(res1.studySet);
    assert.equal(res1.studySet.studySetSchemaVersion, 3);
    assert.equal(res1.studySet.learningEvidence?.length, 5); // 0 deleted
    const legacy = res1.studySet.learningEvidence!.filter((e) => e.evidenceClass === 'legacy_unverified');
    const kept = res1.studySet.learningEvidence!.filter((e) => e.evidenceClass === 'evaluated_performance');
    assert.equal(legacy.length, 4);
    assert.ok(legacy.every((e) => e.isEvaluative === false && e.isRetrieval === false));
    assert.equal(kept.length, 1);
    assert.equal(kept[0].evidenceId, 'v2_ok');
    assert.equal(res1.studySet.retentionStates?.['c_target']?.totalReviews, 1);
    assert.equal(res1.studySet.masteryRecords?.['c_target']?.evidenceCount, 1);
    assert.equal(res1.studySet.masteryRecords?.['c_target']?.legacyExcludedCount, 4);
    assert.ok(res1.warnings.length >= 1);

    // Repeat run is idempotent with 0 warnings
    const res2 = migrateStudySetSchema(res1.studySet, { nowMs: BASE_TIME + 1000 });
    assert.equal(res2.status, 'up_to_date');
    assert.equal(res2.warnings.length, 0);
  });

  it('prunes telemetry -> self_report -> legacy_unverified before evaluated_performance and archives pruned evaluated events across import/export', () => {
    const q = makeQuestion();
    const baseEval: LearningEvidenceEvent[] = Array.from({ length: MAX_LEARNING_EVIDENCE_EVENTS - 2 }, (_, i) =>
      createAssessmentEvidence({
        question: q,
        isCorrect: true,
        sourceType: 'smart_study',
        attemptIndex: i + 1,
        recordedAt: BASE_TIME + i,
      })
    );
    const t0 = createTelemetryEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'activity_started', recordedAt: BASE_TIME });
    const sr0 = createSelfReportEvidence({ conceptIds: ['c_target'], sourceType: 'active_learning', outcomeKind: 'confidence_reported', recordedAt: BASE_TIME });
    const leg0: LearningEvidenceEvent = {
      evidenceId: 'leg_prune',
      conceptIds: ['c_target'],
      sourceType: 'active_learning',
      outcomeKind: 'guided_application_completed',
      dimension: 'procedural',
      evidenceClass: 'legacy_unverified',
      evaluationStatus: 'unevaluated',
      isEvaluative: false,
      isRetrieval: false,
      recordedAt: BASE_TIME,
    };

    // Total = MAX + 1 -> drops telemetry first
    const r1 = appendEvidenceWithArchive([t0, sr0, leg0, ...baseEval], [], undefined, BASE_TIME);
    assert.equal(r1.events.length, MAX_LEARNING_EVIDENCE_EVENTS + 1); // no-op on empty incoming
    const extra0 = createAssessmentEvidence({ question: q, isCorrect: true, sourceType: 'smart_study', attemptIndex: 9000, recordedAt: BASE_TIME + 9000 });
    // Start with MAX: t0, sr0, leg0 + (MAX-3) evaluated
    const startEvents = [t0, sr0, leg0, ...baseEval.slice(0, MAX_LEARNING_EVIDENCE_EVENTS - 3)];
    assert.equal(startEvents.length, MAX_LEARNING_EVIDENCE_EVENTS);

    const step1 = appendEvidenceWithArchive(startEvents, extra0, undefined, BASE_TIME + 10_000);
    assert.equal(step1.prunedCount, 1);
    assert.equal(step1.events.some((e) => e.evidenceId === t0.evidenceId), false);
    assert.equal(step1.events.some((e) => e.evidenceId === sr0.evidenceId), true);
    assert.equal(step1.archiveSummary, undefined);

    const extra1 = createAssessmentEvidence({ question: q, isCorrect: true, sourceType: 'smart_study', attemptIndex: 9001, recordedAt: BASE_TIME + 9001 });
    const extra2 = createAssessmentEvidence({ question: q, isCorrect: true, sourceType: 'smart_study', attemptIndex: 9002, recordedAt: BASE_TIME + 9002 });
    const step2 = appendEvidenceWithArchive(step1.events, [extra1, extra2], step1.archiveSummary, BASE_TIME + 11_000);
    assert.equal(step2.prunedCount, 2);
    assert.equal(step2.events.some((e) => e.evidenceId === sr0.evidenceId), false);
    assert.equal(step2.events.some((e) => e.evidenceId === leg0.evidenceId), false);
    assert.equal(step2.archiveSummary, undefined);

    const extra3 = createAssessmentEvidence({ question: q, isCorrect: true, sourceType: 'smart_study', attemptIndex: 9003, recordedAt: BASE_TIME + 9003 });
    const step3 = appendEvidenceWithArchive(step2.events, extra3, step2.archiveSummary, BASE_TIME + 12_000);
    assert.equal(step3.prunedCount, 1);
    assert.equal(step3.archiveSummary?.['c_target']?.prunedEvaluativeCount, 1);

    // JSON import preserves prunedEvidenceSummary
    const exported = makeStudySet({ studySetSchemaVersion: 3, prunedEvidenceSummary: step3.archiveSummary });
    const imported = parseImportedStudySetJson(JSON.stringify(exported));
    assert.equal(imported.prunedEvidenceSummary?.['c_target']?.prunedEvaluativeCount, 1);
  });

  it('renders ActiveLearningDrawer for all 5 interactive patterns and MasteryAnalyticsPanel via SSR without throwing', () => {
    const q = makeQuestion();
    const legacyEv: LearningEvidenceEvent = {
      evidenceId: 'leg_ssr',
      conceptIds: ['c_target'],
      sourceType: 'active_learning',
      outcomeKind: 'guided_application_completed',
      dimension: 'procedural',
      evidenceClass: 'legacy_unverified',
      evaluationStatus: 'unevaluated',
      isEvaluative: false,
      isRetrieval: false,
      recordedAt: BASE_TIME,
    };
    const set = makeStudySet({
      studySetSchemaVersion: 3,
      questions: [q, makeQuestion({ id: 'q_m2', difficultyLikert: 4 })],
      learningEvidence: [
        legacyEv,
        createAssessmentEvidence({ question: q, isCorrect: true, sourceType: 'smart_study', recordedAt: BASE_TIME + 100 }),
      ],
    });

    const patterns: ActiveLearningPattern[] = [
      'guided_application',
      'conceptual_contrast',
      'predict_and_explore',
      'transfer_challenge',
      'explain_back',
    ];
    for (const pattern of patterns) {
      const { context } = createActiveLearningContext({
        pattern,
        conceptIds: ['c_target'],
        conceptLabel: 'Molaritas',
        questionId: q.id,
        nowMs: BASE_TIME,
      });
      const html = renderToStaticMarkup(
        React.createElement(ActiveLearningDrawer, {
          context,
          studySet: set,
          uiLang: 'id',
          slots: [],
          activeSlotIndex: 0,
          selectedModel: 'test-model',
          onSlotsChange: () => undefined,
          onActiveSlotChange: () => undefined,
          onSaveFeynmanSession: () => undefined,
          onComplete: () => undefined,
          onAbandon: () => undefined,
          onOpenStudyGuideSection: () => undefined,
        })
      );
      assert.ok(html.length > 0, `Empty SSR render for pattern ${pattern}`);
    }

    const masteryHtml = renderToStaticMarkup(
      React.createElement(MasteryAnalyticsPanel, { studySet: set, uiLang: 'id' })
    );
    assert.ok(masteryHtml.includes('Estimated Mastery'));
    assert.ok(masteryHtml.includes('heuristic-v2') || masteryHtml.includes('heuristik'));
  });
});

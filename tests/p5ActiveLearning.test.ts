import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConceptMasteryAnalytics, KnowledgeGraphData, QuestionItem, StudySet } from '../src/types';
import {
  abandonActiveLearning,
  buildConceptualContrastPayload,
  buildPredictAndExplorePayload,
  buildRapidGuidedProblemPayload,
  buildTransferChallengePayload,
  checkActivityEligibility,
  createActiveLearningContext,
  submitConceptualContrast,
  submitPredictAndExplore,
  submitRapidGuidedProblem,
  submitTransferChallenge,
} from '../src/utils/activeLearning';

function makeStudySet(): StudySet {
  const kg: KnowledgeGraphData = {
    id: 'kg_1',
    title: 'Kimia',
    rootNodeId: 'kg_acid',
    generatedAt: 1000,
    updatedAt: 1000,
    nodes: [
      {
        id: 'kg_acid',
        label: 'Asam',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Donor proton H+ dalam larutan berair',
        stage: 1,
        keywords: ['asam', 'proton'],
        evidenceIds: ['ev_acid'],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
      {
        id: 'kg_base',
        label: 'Basa',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Akseptor proton H+ menurut teori Bronsted-Lowry',
        stage: 1,
        keywords: ['basa', 'akseptor'],
        evidenceIds: ['ev_base'],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
      {
        id: 'kg_lone',
        label: 'Konsep Terisolasi',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Tidak terhubung ke node mana pun',
        stage: 1,
        keywords: ['terisolasi'],
        evidenceIds: [],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
    ],
    edges: [
      {
        id: 'e1',
        from: 'kg_acid',
        to: 'kg_base',
        relationType: 'CONTRASTS_WITH',
        layer: 'conceptual',
        extractionMethod: 'direct',
        confidence: 0.95,
      },
    ],
    evidence: [],
  };
  return {
    id: 's1',
    title: 'Asam Basa',
    promptTopic: 'Asam Basa',
    language: 'id',
    materials: [],
    questions: [],
    flashcards: [],
    studyGuide: {
      overview: 'Overview',
      generatedAt: 1000,
      sections: [
        {
          sectionId: 'sec_acid_1',
          title: 'Asam dan Basa',
          summary: 'Teori Bronsted-Lowry.',
          keyPoints: ['Asam mendonorkan proton kepada pasangan basa konjugasinya'],
          workedExamples: [
            {
              title: 'Reaksi HCl + H2O',
              problemOrCase: 'Tentukan spesies asam pada HCl + H2O -> Cl- + H3O+',
              stepByStepSolution: ['HCl kehilangan H+', 'HCl bertindak sebagai asam'],
              takeaway: 'HCl adalah asam',
            },
          ],
          glossary: [],
          conceptIds: ['kg_acid'],
        },
        {
          sectionId: 'sec_base_1',
          title: 'Sifat Basa',
          summary: 'Karakteristik akseptor proton.',
          keyPoints: ['Basa menerima proton sehingga membentuk asam konjugasi'],
          glossary: [],
          conceptIds: ['kg_base'],
        },
      ],
    },
    mindMap: null,
    knowledgeGraph: kg,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 5,
    barRemedialAdded: 0,
    likertLevel: 2,
    enabledIndicators: [],
    updatedAt: 1000,
  };
}

function makeAcidQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: 'q1',
    question: 'Hitung pH larutan HCl 0.01 M pada suhu 25°C',
    options: ['1', '2', '3', '4'],
    correctIndex: 1,
    explanationBullets: ['pH = -log(10^-2) = 2'],
    solutionSteps: ['Tuliskan [H+] = 0.01 = 10^-2 M', 'Substitusi ke pH = -log(10^-2) = 2'],
    glossaryTerms: [],
    difficultyLikert: 2,
    activeIndicators: [],
    targetConceptIds: ['kg_acid'],
    evidenceIds: ['ev_acid'],
    ...overrides,
  };
}

describe('P5 Active Learning Engine (Choice-First & Evidence Integrity)', () => {
  it('starts in_progress with telemetry activity_started and abandons cleanly', () => {
    const { context, startEvent } = createActiveLearningContext({
      pattern: 'guided_application',
      conceptIds: ['kg_acid'],
      conceptLabel: 'Asam',
      nowMs: 1000,
    });
    assert.equal(context.completionStatus, 'in_progress');
    assert.equal(startEvent.outcomeKind, 'activity_started');
    assert.equal(startEvent.evidenceClass, 'telemetry');
    assert.equal(startEvent.isEvaluative, false);
    assert.equal(startEvent.isRetrieval, false);

    const { context: abandoned, event: abandonEv } = abandonActiveLearning(context, 2000);
    assert.equal(abandoned.completionStatus, 'abandoned');
    assert.equal(abandonEv.outcomeKind, 'activity_abandoned');
    assert.equal(abandonEv.evidenceClass, 'telemetry');
    assert.equal(abandonEv.isEvaluative, false);
  });

  it('builds Rapid Guided Problem payload with immediate options, non-leaking hint 1, and honest fallback', () => {
    const set = makeStudySet();
    const q = makeAcidQuestion();
    const payload = buildRapidGuidedProblemPayload(set, 'kg_acid', q);
    assert.equal(payload.sourceKind, 'question');
    assert.equal(payload.canEvaluateObjectively, true);
    assert.equal(payload.options.length, 4);
    assert.ok(payload.hints.length >= 1);
    // Hint 1 should NOT reveal the final solution step containing "= 2"
    assert.ok(!payload.hints[0].includes('= 2'));

    const { context } = createActiveLearningContext({
      pattern: 'guided_application',
      conceptIds: ['kg_acid'],
      conceptLabel: 'Asam',
      questionId: q.id,
      nowMs: 1000,
    });

    // Right answer without typing anything
    const ok = submitRapidGuidedProblem(context, payload, { selectedIndex: 1, nowMs: 2000 });
    assert.equal(ok.evaluated, true);
    assert.equal(ok.isCorrect, true);
    assert.equal(ok.events.length, 1);
    assert.equal(ok.events[0].outcomeKind, 'guided_problem_evaluated');
    assert.equal(ok.events[0].evidenceClass, 'evaluated_performance');
    assert.equal(ok.events[0].isEvaluative, true);
    assert.equal(ok.events[0].isRetrieval, true);

    // Wrong answer without typing anything
    const wrong = submitRapidGuidedProblem(context, payload, { selectedIndex: 0, nowMs: 3000 });
    assert.equal(wrong.evaluated, true);
    assert.equal(wrong.isCorrect, false);
    assert.equal(wrong.events[0].scoreNormalized, 0);

    // Empty submission -> telemetry only
    const empty = submitRapidGuidedProblem(context, payload, { nowMs: 4000 });
    assert.equal(empty.evaluated, false);
    assert.equal(empty.isCorrect, null);
    assert.equal(empty.events[0].evidenceClass, 'telemetry');
    assert.equal(empty.events[0].isEvaluative, false);

    // Worked-example-only fallback (no objective options)
    const fallback = buildRapidGuidedProblemPayload(set, 'kg_acid');
    assert.equal(fallback.sourceKind, 'worked_example');
    assert.equal(fallback.canEvaluateObjectively, false);
    const fbRes = submitRapidGuidedProblem(context, fallback, { nowMs: 5000 });
    assert.equal(fbRes.evaluated, false);
    assert.ok(fbRes.events.every((e) => e.evidenceClass === 'telemetry' && !e.isEvaluative));
  });

  it('selects connected KG counterpart for Conceptual Contrast, masks labels, links both concepts, and rejects isolated nodes', () => {
    const set = makeStudySet();
    const contrast = buildConceptualContrastPayload(set, 'kg_acid');
    assert.ok(contrast);
    assert.equal(contrast.counterpart.conceptId, 'kg_base');
    assert.equal(contrast.relationType, 'CONTRASTS_WITH');
    assert.equal(contrast.canEvaluateObjectively, true);
    assert.ok(contrast.quizItems.length >= 2);
    for (const item of contrast.quizItems) {
      assert.ok(!/\basam\b/i.test(item.statement), `Primary label leaked in: ${item.statement}`);
      assert.ok(!/\bbasa\b/i.test(item.statement), `Counterpart label leaked in: ${item.statement}`);
    }

    const { context } = createActiveLearningContext({
      pattern: 'conceptual_contrast',
      conceptIds: ['kg_acid'],
      conceptLabel: 'Asam',
      nowMs: 1000,
    });
    const answers = Object.fromEntries(contrast.quizItems.map((i) => [i.itemId, i.correctTarget]));
    const res = submitConceptualContrast(context, contrast, {
      answers,
      optionalReflection: 'Catatan panjang opsional tidak memengaruhi skor.',
      nowMs: 2000,
    });
    assert.equal(res.evaluated, true);
    assert.equal(res.scoreNormalized, 1);
    const evalEv = res.events.find((e) => e.outcomeKind === 'contrast_evaluated');
    const noteEv = res.events.find((e) => e.outcomeKind === 'note_submitted');
    assert.ok(evalEv);
    assert.deepEqual([...evalEv.conceptIds].sort(), ['kg_acid', 'kg_base']);
    assert.equal(evalEv.evidenceClass, 'evaluated_performance');
    assert.ok(noteEv);
    assert.equal(noteEv.evidenceClass, 'telemetry');
    assert.equal(noteEv.isEvaluative, false);

    const isolated = buildConceptualContrastPayload(set, 'kg_lone');
    assert.equal(isolated, null);
    assert.equal(checkActivityEligibility('conceptual_contrast', set, ['kg_lone']).eligible, false);
  });

  it('keeps worked-example Predict & Explore honest (unevaluated) and evaluates objective pitfall/question choices strictly', () => {
    const set = makeStudySet();
    const workedPayload = buildPredictAndExplorePayload(set, 'kg_acid');
    assert.ok(workedPayload);
    assert.equal(workedPayload.verificationSource, 'worked_example');
    assert.equal(workedPayload.canEvaluateObjectively, false);

    const { context } = createActiveLearningContext({
      pattern: 'predict_and_explore',
      conceptIds: ['kg_acid'],
      conceptLabel: 'Asam',
      nowMs: 1000,
    });
    const openRes = submitPredictAndExplore(context, workedPayload, {
      openPredictionText: 'HCl adalah asam',
      optionalSelfRating: 'accurate',
      nowMs: 2000,
    });
    assert.equal(openRes.evaluated, false);
    assert.equal(openRes.context.completionStatus, 'completed');
    assert.ok(openRes.events.some((e) => e.evidenceClass === 'telemetry' && e.outcomeKind === 'activity_completed'));
    assert.ok(openRes.events.some((e) => e.evidenceClass === 'self_report' && e.outcomeKind === 'self_rating_reported'));
    assert.ok(openRes.events.every((e) => e.isEvaluative === false && e.isRetrieval === false));

    // Refuses to invent outcome for isolated node with no verified artifact
    const missing = buildPredictAndExplorePayload(set, 'kg_lone');
    assert.equal(missing, null);
    assert.equal(checkActivityEligibility('predict_and_explore', set, ['kg_lone']).eligible, false);

    // Common pitfall -> objective evaluation
    const pitfallSet: StudySet = {
      ...set,
      studyGuide: {
        ...set.studyGuide!,
        sections: [
          {
            ...set.studyGuide!.sections[0],
            commonPitfalls: [
              {
                misconception: 'Semua zat yang mengandung H pasti asam.',
                correction: 'Tidak selalu; misalnya CH4 dan NH3 tidak mendonorkan H+ dalam air.',
              },
            ],
          },
        ],
      },
    };
    const pitfallPayload = buildPredictAndExplorePayload(pitfallSet, 'kg_acid');
    assert.ok(pitfallPayload);
    assert.equal(pitfallPayload.verificationSource, 'common_pitfall');
    assert.equal(pitfallPayload.canEvaluateObjectively, true);
    const pitRes = submitPredictAndExplore(context, pitfallPayload, {
      selectedOptionIndex: pitfallPayload.correctIndex,
      nowMs: 3000,
    });
    assert.equal(pitRes.evaluated, true);
    assert.equal(pitRes.isCorrect, true);
    assert.equal(pitRes.events[0].outcomeKind, 'prediction_evaluated');
    assert.equal(pitRes.events[0].evidenceClass, 'evaluated_performance');

    // Target question -> objective evaluation
    const q = makeAcidQuestion();
    const qPayload = buildPredictAndExplorePayload(set, 'kg_acid', q);
    assert.ok(qPayload);
    assert.equal(qPayload.verificationSource, 'target_question');
    assert.equal(qPayload.canEvaluateObjectively, true);
  });

  it('adapts Transfer Challenge tier strictly from mastery and picks a distinct question when available', () => {
    const q1 = makeAcidQuestion({ id: 'q_same', difficultyLikert: 2 });
    const q2 = makeAcidQuestion({ id: 'q_diff', difficultyLikert: 5 });
    const set: StudySet = { ...makeStudySet(), questions: [q1, q2] };

    const low = buildTransferChallengePayload(set, 'kg_acid', null, 'q_same');
    assert.equal(low.difficultyTier, 'foundational');
    assert.equal(low.canEvaluateObjectively, true);
    assert.equal(low.question?.id, 'q_diff');

    const mid = buildTransferChallengePayload(set, 'kg_acid', {
      conceptId: 'kg_acid',
      state: 'in_progress',
      estimatedMastery: 65,
      confidence: 0.5,
      consistency: 0.7,
      trend: 'stable',
      evidenceCount: 3,
      distinctSessionCount: 1,
      distinctSourceTypeCount: 1,
      dimensions: {} as ConceptMasteryAnalytics['dimensions'],
      bottleneckStatus: 'clear',
      weakPrerequisiteIds: [],
      supportingEvidenceIds: [],
      computedAt: 1000,
    });
    assert.equal(mid.difficultyTier, 'applied');

    const high = buildTransferChallengePayload(set, 'kg_acid', {
      conceptId: 'kg_acid',
      state: 'strongly_demonstrated',
      estimatedMastery: 92,
      confidence: 0.85,
      consistency: 0.9,
      trend: 'improving',
      evidenceCount: 5,
      distinctSessionCount: 3,
      distinctSourceTypeCount: 2,
      dimensions: {} as ConceptMasteryAnalytics['dimensions'],
      bottleneckStatus: 'clear',
      weakPrerequisiteIds: [],
      supportingEvidenceIds: [],
      computedAt: 1000,
    });
    assert.equal(high.difficultyTier, 'novel_transfer');

    // Objective submission
    const { context } = createActiveLearningContext({
      pattern: 'transfer_challenge',
      conceptIds: ['kg_acid'],
      conceptLabel: 'Asam',
      nowMs: 1000,
    });
    const res = submitTransferChallenge(context, low, { selectedIndex: q2.correctIndex, nowMs: 2000 });
    assert.equal(res.evaluated, true);
    assert.equal(res.isCorrect, true);
    assert.equal(res.events[0].outcomeKind, 'transfer_evaluated');
    assert.equal(res.events[0].evidenceClass, 'evaluated_performance');

    // Honest open fallback when only excluded question exists
    const singleSet: StudySet = { ...makeStudySet(), questions: [q1] };
    const noDistinct = buildTransferChallengePayload(singleSet, 'kg_acid', null, 'q_same');
    assert.equal(noDistinct.canEvaluateObjectively, false);
    const openTransfer = submitTransferChallenge(context, noDistinct, {
      optionalResponseText: 'Contoh cuka di dapur',
      optionalSelfRating: 'strong',
      nowMs: 3000,
    });
    assert.equal(openTransfer.evaluated, false);
    assert.ok(openTransfer.events.every((e) => !e.isEvaluative && !e.isRetrieval));
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConceptMasteryAnalytics, StudySet } from '../src/types';
import {
  getNextAlternativeIntervention,
  orchestrateNextIntervention,
  orchestrateNextInterventionAsync,
  recordInterventionFeedback,
  validateInterventionRecommendation,
} from '../src/utils/adaptiveOrchestrator';
import { diagnoseLearningDifficulty } from '../src/utils/learningDiagnosis';

function makeStudySet(): StudySet {
  return {
    id: 's1',
    title: 'Kalkulus',
    promptTopic: 'Kalkulus',
    language: 'id',
    materials: [],
    questions: [
      {
        id: 'q1',
        question: 'Hitung turunan x^3',
        options: ['3x', '3x^2', 'x^2', '6x'],
        correctIndex: 1,
        explanationBullets: ['Aturan pangkat'],
        solutionSteps: ['Kalikan pangkat 3', 'Kurangi pangkat menjadi 2'],
        glossaryTerms: [],
        difficultyLikert: 3,
        activeIndicators: [],
        targetConceptIds: ['kg_deriv'],
      },
    ],
    flashcards: [
      { id: 'fc1', front: 'Turunan x^n', back: 'n*x^(n-1)', difficultyLikert: 2, mastery: 'new', reviewCount: 0, conceptIds: ['kg_deriv'] },
    ],
    studyGuide: {
      overview: 'Overview',
      generatedAt: 1000,
      sections: [
        { sectionId: 'sec_limit', title: 'Limit', summary: 'Limit', keyPoints: [], glossary: [], conceptIds: ['kg_limit'] },
        { sectionId: 'sec_deriv', title: 'Turunan', summary: 'Turunan', keyPoints: [], glossary: [], conceptIds: ['kg_deriv'] },
      ],
    },
    mindMap: null,
    knowledgeGraph: {
      id: 'kg',
      title: 'Kalkulus',
      rootNodeId: 'kg_limit',
      generatedAt: 1000,
      updatedAt: 1000,
      nodes: [
        { id: 'kg_limit', label: 'Limit', layer: 'conceptual', entityType: 'concept', summary: 'Limit', stage: 0, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
        { id: 'kg_deriv', label: 'Turunan', layer: 'conceptual', entityType: 'concept', summary: 'Turunan', stage: 1, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      ],
      edges: [
        { id: 'e1', from: 'kg_limit', to: 'kg_deriv', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', extractionMethod: 'direct', confidence: 0.95 },
      ],
      evidence: [],
    },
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

describe('P4 Adaptive Learning Orchestrator', () => {
  it('routes procedural_error to guided_application and prerequisite_gap to prerequisite_review', () => {
    const set = makeStudySet();
    const q = set.questions[0];

    const procDiag = diagnoseLearningDifficulty({
      question: q,
      misconceptionTags: ['wrong_step_order'],
      workingSteps: ['3 * x = 3x'],
    });
    const procRes = orchestrateNextIntervention({
      studySet: set,
      question: q,
      diagnosis: procDiag,
      wasCorrect: false,
    });
    assert.equal(procRes.primary.type, 'guided_application');
    assert.equal(procRes.primary.sourceLayer, 'deterministic');

    const weakMastery: Record<string, ConceptMasteryAnalytics> = {
      kg_limit: {
        conceptId: 'kg_limit',
        state: 'developing',
        estimatedMastery: 30,
        confidence: 0.7,
        consistency: 0.6,
        trend: 'declining',
        evidenceCount: 3,
        distinctSessionCount: 2,
        distinctSourceTypeCount: 1,
        dimensions: {} as ConceptMasteryAnalytics['dimensions'],
        bottleneckStatus: 'no_prerequisites',
        weakPrerequisiteIds: [],
        supportingEvidenceIds: [],
        computedAt: 1000,
      },
    };
    const preDiag = diagnoseLearningDifficulty({
      question: q,
      knowledgeGraph: set.knowledgeGraph,
      masteryRecords: weakMastery,
      workingSteps: ['bingung limit'],
    });
    const preRes = orchestrateNextIntervention({
      studySet: set,
      question: q,
      diagnosis: preDiag,
      wasCorrect: false,
    });
    assert.equal(preRes.primary.type, 'prerequisite_review');
    assert.ok(preRes.primary.action.targetConceptIds.includes('kg_limit'));
  });

  it('rejects hallucinated AI picks and accepts only valid in-candidate selections', async () => {
    const set = makeStudySet();
    const q = set.questions[0];
    const base = orchestrateNextIntervention({ studySet: set, question: q, wasCorrect: false });
    assert.ok(base.candidates.length >= 2);
    const secondId = base.candidates[1].interventionId;

    const validAi = await orchestrateNextInterventionAsync(
      { studySet: set, question: q, wasCorrect: false },
      async () => ({ selectedInterventionId: secondId, reasonId: 'Dipilih AI dari kandidat.' })
    );
    assert.equal(validAi.primary.interventionId, secondId);
    assert.equal(validAi.primary.sourceLayer, 'ai_refined');

    const hallucinated = await orchestrateNextInterventionAsync(
      { studySet: set, question: q, wasCorrect: false },
      async () => ({ selectedInterventionId: 'int_fake_999' })
    );
    assert.equal(hallucinated.primary.interventionId, base.primary.interventionId);
    assert.equal(hallucinated.primary.sourceLayer, 'deterministic');

    const crashed = await orchestrateNextInterventionAsync(
      { studySet: set, question: q, wasCorrect: false },
      async () => {
        throw new Error('timeout');
      }
    );
    assert.equal(crashed.primary.interventionId, base.primary.interventionId);
  });

  it('validates against nonexistent concept/section IDs and falls back on empty StudySet', () => {
    const set = makeStudySet();
    const res = orchestrateNextIntervention({ studySet: set, conceptIds: ['kg_deriv'] });
    const badConcept = {
      ...res.primary,
      action: { ...res.primary.action, targetConceptIds: ['kg_does_not_exist'] },
    };
    assert.equal(validateInterventionRecommendation(badConcept, { studySet: set }).valid, false);

    const badSection = {
      ...res.primary,
      action: { ...res.primary.action, targetSectionIds: ['sec_missing'] },
    };
    assert.equal(validateInterventionRecommendation(badSection, { studySet: set }).valid, false);

    const empty: StudySet = { ...set, knowledgeGraph: null, studyGuide: null, flashcards: [] };
    const fb = orchestrateNextIntervention({ studySet: empty });
    assert.equal(fb.primary.type, 'source_grounding_check');

    const alt = getNextAlternativeIntervention(res.candidates, [res.primary.interventionId]);
    assert.ok(alt && alt.interventionId !== res.primary.interventionId);

    const hist = recordInterventionFeedback([], {
      interventionId: res.primary.interventionId,
      interventionType: res.primary.type,
      conceptIds: ['kg_deriv'],
      action: 'dismissed',
      recordedAt: 5000,
    });
    assert.equal(hist.length, 1);
  });
});

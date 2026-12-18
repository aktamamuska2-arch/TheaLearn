import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConceptMasteryAnalytics, KnowledgeGraphData, QuestionItem, StudySet } from '../src/types';
import {
  abandonActiveLearning,
  buildConceptualContrastPayload,
  buildGuidedApplicationSteps,
  buildPredictAndExplorePayload,
  buildTransferChallengePayload,
  checkActivityEligibility,
  completePredictAndExplore,
  createActiveLearningContext,
} from '../src/utils/activeLearning';

function makeStudySet(): StudySet {
  const kg: KnowledgeGraphData = {
    id: 'kg_1',
    title: 'Kimia',
    rootNodeId: 'kg_acid',
    generatedAt: 1000,
    updatedAt: 1000,
    nodes: [
      { id: 'kg_acid', label: 'Asam', layer: 'conceptual', entityType: 'concept', summary: 'Donor proton H+', stage: 1, keywords: ['asam', 'proton'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      { id: 'kg_base', label: 'Basa', layer: 'conceptual', entityType: 'concept', summary: 'Akseptor proton H+', stage: 1, keywords: ['basa', 'proton'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      { id: 'kg_lone', label: 'Konsep Terisolasi', layer: 'conceptual', entityType: 'concept', summary: 'Tidak terhubung', stage: 1, keywords: ['terisolasi'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
    ],
    edges: [
      { id: 'e1', from: 'kg_acid', to: 'kg_base', relationType: 'CONTRASTS_WITH', layer: 'conceptual', extractionMethod: 'direct', confidence: 0.95 },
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
          keyPoints: ['Asam mendonorkan proton'],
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

describe('P5 Active Learning Engine', () => {
  it('starts in_progress with non-evaluative activity_started and abandons cleanly', () => {
    const { context, startEvent } = createActiveLearningContext({
      pattern: 'guided_application',
      conceptIds: ['kg_acid'],
      conceptLabel: 'Asam',
      nowMs: 1000,
    });
    assert.equal(context.completionStatus, 'in_progress');
    assert.equal(startEvent.outcomeKind, 'activity_started');
    assert.equal(startEvent.isEvaluative, false);

    const { context: abandoned, event: abandonEv } = abandonActiveLearning(context, 2000);
    assert.equal(abandoned.completionStatus, 'abandoned');
    assert.equal(abandonEv.outcomeKind, 'activity_abandoned');
    assert.equal(abandonEv.isEvaluative, false);
  });

  it('builds 5 guided steps without revealing the final answer on step 1', () => {
    const q: QuestionItem = {
      id: 'q1',
      question: 'Hitung pH HCl 0.01 M',
      options: ['1', '2', '3', '4'],
      correctIndex: 1,
      explanationBullets: ['pH = -log(10^-2) = 2'],
      solutionSteps: ['[H+] = 0.01 = 10^-2', 'pH = 2'],
      glossaryTerms: [],
      difficultyLikert: 2,
      activeIndicators: [],
      targetConceptIds: ['kg_acid'],
    };
    const payload = buildGuidedApplicationSteps(q);
    assert.equal(payload.steps.length, 5);
    assert.equal(payload.steps[0].checkpoint, undefined);
    assert.equal(payload.steps[4].checkpoint, '2');
  });

  it('selects connected KG counterpart for Conceptual Contrast and rejects isolated nodes', () => {
    const set = makeStudySet();
    const contrast = buildConceptualContrastPayload(set, 'kg_acid');
    assert.ok(contrast);
    assert.equal(contrast.counterpart.conceptId, 'kg_base');
    assert.equal(contrast.relationType, 'CONTRASTS_WITH');

    const isolated = buildConceptualContrastPayload(set, 'kg_lone');
    assert.equal(isolated, null);
    assert.equal(checkActivityEligibility('conceptual_contrast', set, ['kg_lone']).eligible, false);
  });

  it('refuses to invent Predict & Explore outcome when no verified artifact exists', () => {
    const set = makeStudySet();
    const ok = buildPredictAndExplorePayload(set, 'kg_acid');
    assert.ok(ok);
    assert.equal(ok.verificationSource, 'worked_example');

    const missing = buildPredictAndExplorePayload(set, 'kg_lone');
    assert.equal(missing, null);
    assert.equal(checkActivityEligibility('predict_and_explore', set, ['kg_lone']).eligible, false);

    const { context } = createActiveLearningContext({
      pattern: 'predict_and_explore',
      conceptIds: ['kg_acid'],
      conceptLabel: 'Asam',
    });
    const completed = completePredictAndExplore(context, {
      predictionText: 'HCl adalah asam',
      matchAssessment: 'accurate',
    });
    assert.equal(completed.context.completionStatus, 'completed');
    assert.equal(completed.event.outcomeKind, 'prediction_evaluated');
    assert.equal(completed.event.isEvaluative, true);
  });

  it('adapts Transfer Challenge tier strictly from mastery evidence', () => {
    const set = makeStudySet();
    const low = buildTransferChallengePayload(set, 'kg_acid', null);
    assert.equal(low.difficultyTier, 'foundational');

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
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { StudySet } from '../src/types';
import {
  computeAllConceptMastery,
  computeConceptMastery,
  generateMasteryExplanation,
  recordMasterySnapshot,
  togglePriorityConcept,
  toggleTargetConcept,
} from '../src/utils/masteryAnalytics';
import { createEvidenceEvent } from '../src/utils/learningEvidence';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeSet(): StudySet {
  return {
    id: 's1',
    title: 'Kalkulus',
    promptTopic: 'Kalkulus',
    language: 'id',
    materials: [],
    questions: [],
    flashcards: [],
    studyGuide: null,
    mindMap: null,
    knowledgeGraph: {
      id: 'kg',
      title: 'Kalkulus',
      rootNodeId: 'kg_limit',
      generatedAt: 1000,
      updatedAt: 1000,
      nodes: [
        { id: 'kg_limit', label: 'Limit', layer: 'conceptual', entityType: 'concept', summary: '', stage: 0, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
        { id: 'kg_deriv', label: 'Turunan', layer: 'conceptual', entityType: 'concept', summary: '', stage: 1, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      ],
      edges: [
        { id: 'e1', from: 'kg_limit', to: 'kg_deriv', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', extractionMethod: 'direct', confidence: 0.95 },
      ],
      evidence: [],
    },
    mistakes: [],
    weakSpotAnalysis: null,
    level: 99,
    xpPercent: 100,
    masteryStars: 3, // gamification must NOT inflate mastery!
    barCompleted: 10,
    barBaseTarget: 5,
    barRemedialAdded: 0,
    likertLevel: 2,
    enabledIndicators: [],
    updatedAt: 1000,
  };
}

describe('P7 Mastery Analytics & Learner Control', () => {
  it('ignores non-evaluative events and gamification fields (XP, stars, level)', () => {
    const set = makeSet();
    set.learningEvidence = [
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'active_learning', outcomeKind: 'activity_started', dimension: 'conceptual' }),
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'active_learning', outcomeKind: 'activity_completed', dimension: 'conceptual' }),
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'active_learning', outcomeKind: 'activity_abandoned', dimension: 'conceptual' }),
    ];
    const m = computeConceptMastery('kg_limit', set);
    assert.equal(m.state, 'not_evaluated');
    assert.equal(m.estimatedMastery, null);
    assert.equal(m.evidenceCount, 0);
  });

  it('requires >= 3 evaluative events before leaving insufficient_evidence and distinguishes proficient vs strongly_demonstrated', () => {
    const now = 100 * DAY_MS;
    const set = makeSet();
    set.learningEvidence = [
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'smart_study', outcomeKind: 'correct_response', dimension: 'recognition', scoreNormalized: 1, sessionId: 's1', recordedAt: now - 2000 }),
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'smart_study', outcomeKind: 'correct_response', dimension: 'recognition', scoreNormalized: 1, sessionId: 's1', recordedAt: now - 1000 }),
    ];
    assert.equal(computeConceptMastery('kg_limit', set, undefined, now).state, 'insufficient_evidence');

    // Add diverse strong evaluative evidence including advanced conceptual/transfer dimensions
    set.learningEvidence.push(
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'feynman', outcomeKind: 'feynman_evaluation', dimension: 'conceptual', scoreNormalized: 0.95, sessionId: 's2', recordedAt: now - 500 }),
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'active_learning', outcomeKind: 'transfer_evaluated', dimension: 'transfer', scoreNormalized: 0.95, sessionId: 's3', recordedAt: now - 300 }),
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'test', outcomeKind: 'correct_response', dimension: 'retrieval', scoreNormalized: 1, sessionId: 's4', recordedAt: now - 100 }),
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'flashcard', outcomeKind: 'retrieval_known', dimension: 'recall', scoreNormalized: 0.9, sessionId: 's5', recordedAt: now })
    );
    const strong = computeConceptMastery('kg_limit', set, undefined, now);
    assert.equal(strong.state, 'strongly_demonstrated');
    assert.ok(strong.estimatedMastery! >= 88);
    assert.ok(strong.confidence >= 0.7);
    assert.ok(generateMasteryExplanation(strong, 'Limit', true).includes('Limit'));
  });

  it('detects prerequisite bottleneck and records throttled snapshots without mutating goals', () => {
    const now = 50 * DAY_MS;
    const set = makeSet();
    set.learningEvidence = [
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'smart_study', outcomeKind: 'incorrect_response', dimension: 'recognition', isCorrect: false, scoreNormalized: 0, recordedAt: now - 300 }),
      createEvidenceEvent({ conceptIds: ['kg_limit'], sourceType: 'smart_study', outcomeKind: 'incorrect_response', dimension: 'recognition', isCorrect: false, scoreNormalized: 0, recordedAt: now - 200 }),
      createEvidenceEvent({ conceptIds: ['kg_deriv'], sourceType: 'smart_study', outcomeKind: 'incorrect_response', dimension: 'procedural', isCorrect: false, scoreNormalized: 0, recordedAt: now - 100 }),
    ];
    const all = computeAllConceptMastery(set, now);
    assert.equal(all.kg_deriv.bottleneckStatus, 'possible_learning_bottleneck');
    assert.deepEqual(all.kg_deriv.weakPrerequisiteIds, ['kg_limit']);

    const h1 = recordMasterySnapshot([], all, now);
    assert.equal(h1.length, 1);
    const h2 = recordMasterySnapshot(h1, all, now + 1000); // throttled
    assert.equal(h2.length, 1);
    const h3 = recordMasterySnapshot(h1, all, now + DAY_MS, { force: true });
    assert.equal(h3.length, 2);

    const g1 = togglePriorityConcept(undefined, 'kg_limit', now);
    assert.deepEqual(g1.priorityConceptIds, ['kg_limit']);
    const g2 = toggleTargetConcept(g1, 'kg_deriv', now);
    assert.deepEqual(g2.targetConceptIds, ['kg_deriv']);
    const g3 = togglePriorityConcept(g2, 'kg_limit', now);
    assert.deepEqual(g3.priorityConceptIds, []);
  });
});

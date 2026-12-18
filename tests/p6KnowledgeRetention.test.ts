import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { StudySet } from '../src/types';
import {
  applySm2Review,
  buildReviewQueue,
  computeForgettingRisk,
  mapEvidenceToRetrievalQuality,
  selectInterleavedConcepts,
  updateRetentionStatesFromEvidence,
} from '../src/utils/knowledgeRetention';
import { createEvidenceEvent } from '../src/utils/learningEvidence';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('P6 Knowledge Retention (SM-2)', () => {
  it('follows classic SM-2 intervals (1 -> 6 -> round(6*EF)), ease factor floor, and lapse reset', () => {
    const t0 = 1_000_000;
    const s1 = applySm2Review(undefined, 'kg_a', 5, 'feynman', t0, 'e1');
    assert.equal(s1.algorithm, 'sm2-v1');
    assert.equal(s1.stateVersion, 1);
    assert.equal(s1.repetitions, 1);
    assert.equal(s1.intervalDays, 1);
    assert.equal(s1.easeFactor, 2.6);

    const s2 = applySm2Review(s1, 'kg_a', 5, 'feynman', t0 + DAY_MS, 'e2');
    assert.equal(s2.repetitions, 2);
    assert.equal(s2.intervalDays, 6);

    const s3 = applySm2Review(s2, 'kg_a', 4, 'mcq', t0 + 7 * DAY_MS, 'e3');
    assert.equal(s3.repetitions, 3);
    assert.equal(s3.intervalDays, Math.round(6 * s2.easeFactor));

    // Lapse (q < 3) resets repetitions to 0 and interval to 1, increments lapses
    const s4 = applySm2Review(s3, 'kg_a', 1, 'mcq', t0 + 20 * DAY_MS, 'e4');
    assert.equal(s4.repetitions, 0);
    assert.equal(s4.intervalDays, 1);
    assert.equal(s4.lapses, 1);

    // Repeated q = 0 never drops easeFactor below 1.3
    let floored = s4;
    for (let i = 0; i < 10; i += 1) {
      floored = applySm2Review(floored, 'kg_a', 0, 'flashcard', t0 + (21 + i) * DAY_MS);
    }
    assert.equal(floored.easeFactor, 1.3);
  });

  it('computes transparent forgetting risk (0 at review, 0.5 at intervalDays)', () => {
    const t0 = 5_000_000;
    const s = applySm2Review(undefined, 'kg_a', 4, 'mcq', t0); // intervalDays = 1
    assert.equal(computeForgettingRisk(s, t0), 0);
    assert.equal(computeForgettingRisk(s, t0 + DAY_MS), 0.5);
    assert.ok(computeForgettingRisk(s, t0 + 3 * DAY_MS) > 0.85);
  });

  it('ignores non-retrieval events and caps MCQ correctness at quality 4', () => {
    const started = createEvidenceEvent({
      conceptIds: ['kg_a'],
      sourceType: 'active_learning',
      outcomeKind: 'activity_started',
      dimension: 'conceptual',
    });
    assert.equal(mapEvidenceToRetrievalQuality(started), null);

    const mcqOk = createEvidenceEvent({
      conceptIds: ['kg_a'],
      sourceType: 'smart_study',
      outcomeKind: 'correct_response',
      dimension: 'recognition',
      questionType: 'single_choice',
      isCorrect: true,
    });
    assert.equal(mapEvidenceToRetrievalQuality(mcqOk)?.quality, 4);

    const shortOk = createEvidenceEvent({
      conceptIds: ['kg_a'],
      sourceType: 'smart_study',
      outcomeKind: 'correct_response',
      dimension: 'retrieval',
      questionType: 'short_answer',
      isCorrect: true,
    });
    assert.equal(mapEvidenceToRetrievalQuality(shortOk)?.quality, 5);

    const updated = updateRetentionStatesFromEvidence({}, [started, mcqOk, mcqOk]); // duplicate mcqOk
    assert.equal(updated.kg_a.totalReviews, 1);
  });

  it('ranks review queue with explainable reasons and interleaves only connected KG concepts', () => {
    const now = 100 * DAY_MS;
    const prereqState = applySm2Review(undefined, 'kg_p', 4, 'mcq', now - 3 * DAY_MS); // overdue + prereq
    const childState = applySm2Review(undefined, 'kg_c', 4, 'mcq', now - 2 * DAY_MS); // overdue
    const futureState = applySm2Review(
      applySm2Review(undefined, 'kg_f', 5, 'feynman', now - DAY_MS),
      'kg_f',
      5,
      'feynman',
      now
    ); // due in 6 days

    const set: StudySet = {
      id: 's1',
      title: 'Test',
      promptTopic: 'Test',
      language: 'id',
      materials: [],
      questions: [],
      flashcards: [],
      studyGuide: null,
      mindMap: null,
      knowledgeGraph: {
        id: 'kg',
        title: 'Test',
        rootNodeId: 'kg_p',
        generatedAt: now,
        updatedAt: now,
        nodes: [
          { id: 'kg_p', label: 'Prasyarat', layer: 'conceptual', entityType: 'concept', summary: '', stage: 0, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
          { id: 'kg_c', label: 'Turunan', layer: 'conceptual', entityType: 'concept', summary: '', stage: 1, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
          { id: 'kg_c2', label: 'Turunan Kontras', layer: 'conceptual', entityType: 'concept', summary: '', stage: 1, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
          { id: 'kg_f', label: 'Terpisah', layer: 'conceptual', entityType: 'concept', summary: '', stage: 1, keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
        ],
        edges: [
          { id: 'e1', from: 'kg_p', to: 'kg_c', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', extractionMethod: 'direct', confidence: 0.9 },
          { id: 'e2', from: 'kg_c', to: 'kg_c2', relationType: 'CONTRASTS_WITH', layer: 'conceptual', extractionMethod: 'direct', confidence: 0.9 },
        ],
        evidence: [],
      },
      retentionStates: { kg_p: prereqState, kg_c: childState, kg_f: futureState },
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
      updatedAt: now,
    };

    const queue = buildReviewQueue(set, now);
    assert.equal(queue[0].conceptId, 'kg_p');
    assert.equal(queue[0].isPrerequisiteForOthers, true);
    assert.ok(queue[0].reasons.length >= 2);
    assert.equal(queue[2].isDue, false);

    const interleaved = selectInterleavedConcepts(set, ['kg_c'], 4);
    assert.ok(interleaved.includes('kg_c2'));
    assert.equal(interleaved.includes('kg_f'), false); // disconnected node excluded
  });
});

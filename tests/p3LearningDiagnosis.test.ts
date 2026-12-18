import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  ConceptMasteryAnalytics,
  FeynmanSession,
  KnowledgeGraphData,
  LearningEvidenceEvent,
  QuestionItem,
} from '../src/types';
import {
  appendEvidenceEvent,
  createActiveLearningEvidence,
  createAssessmentEvidence,
  createEvidenceEvent,
  createFeynmanEvidence,
  createFlashcardEvidence,
  getEvaluativeEvidenceForConcept,
  isRetrievalEvidence,
  MAX_LEARNING_EVIDENCE_EVENTS,
} from '../src/utils/learningEvidence';
import {
  ALL_ERROR_CATEGORIES,
  applyDiagnosisOverride,
  diagnoseLearningDifficulty,
  enrichDiagnosisWithAI,
  ERROR_TAXONOMY_REGISTRY,
  getEffectiveDiagnosisCategory,
  summarizeDiagnosisHistory,
} from '../src/utils/learningDiagnosis';

function makeQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: 'q1',
    questionType: 'single_choice',
    question: 'Hitung turunan dari f(x) = 3x^2',
    options: ['3x', '6x', '6x^2', '-6x'],
    correctIndex: 1,
    explanationBullets: ['Gunakan aturan pangkat d/dx(x^n) = n*x^(n-1).'],
    solutionSteps: ['Identifikasi koefisien 3 dan pangkat 2', 'Kalikan 3*2 = 6, kurangi pangkat menjadi 1'],
    glossaryTerms: [],
    difficultyLikert: 3,
    activeIndicators: [],
    targetConceptIds: ['kg_deriv'],
    ...overrides,
  };
}

function makeKg(): KnowledgeGraphData {
  return {
    id: 'kg_1',
    title: 'Kalkulus',
    rootNodeId: 'kg_limit',
    generatedAt: 1000,
    updatedAt: 1000,
    nodes: [
      { id: 'kg_limit', label: 'Limit', layer: 'conceptual', entityType: 'concept', summary: 'Limit', stage: 0, keywords: ['limit'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      { id: 'kg_deriv', label: 'Turunan', layer: 'conceptual', entityType: 'concept', summary: 'Turunan', stage: 1, keywords: ['turunan'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
    ],
    edges: [
      { id: 'e1', from: 'kg_limit', to: 'kg_deriv', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', extractionMethod: 'direct', confidence: 0.95 },
    ],
    evidence: [],
  };
}

describe('Shared Learning Evidence Foundation', () => {
  it('forces bare activity_started/completed/abandoned to be non-evaluative and non-retrieval', () => {
    const started = createEvidenceEvent({
      conceptIds: ['kg_deriv'],
      sourceType: 'active_learning',
      outcomeKind: 'activity_started',
      dimension: 'conceptual',
      isEvaluative: true, // intentionally passed true; must be overridden to false
      isRetrieval: true,
    });
    assert.equal(started.isEvaluative, false);
    assert.equal(started.isRetrieval, false);
    assert.equal(isRetrievalEvidence(started), false);

    const completed = createActiveLearningEvidence({
      sessionId: 'al_1',
      pattern: 'guided_application',
      conceptIds: ['kg_deriv'],
      outcomeKind: 'activity_completed',
      dimension: 'procedural',
    });
    assert.equal(completed.isEvaluative, false);

    const assess = createAssessmentEvidence({
      question: makeQuestion(),
      isCorrect: true,
      sourceType: 'smart_study',
      recordedAt: 2000,
    });
    assert.equal(assess.isEvaluative, true);
    assert.equal(assess.isRetrieval, true);

    const all = appendEvidenceEvent([started, completed], [assess, assess]); // duplicate assess
    assert.equal(all.length, 3);
    assert.equal(getEvaluativeEvidenceForConcept(all, 'kg_deriv').length, 1);
  });

  it('bounds log size at MAX_LEARNING_EVIDENCE_EVENTS, pruning oldest non-evaluative first', () => {
    const events: LearningEvidenceEvent[] = [];
    for (let i = 0; i < MAX_LEARNING_EVIDENCE_EVENTS + 10; i += 1) {
      events.push(
        createEvidenceEvent({
          evidenceId: `e_${i}`,
          conceptIds: ['kg_a'],
          sourceType: 'smart_study',
          outcomeKind: i < 15 ? 'activity_started' : 'correct_response',
          dimension: 'recognition',
          recordedAt: 1000 + i,
        })
      );
    }
    const stored = appendEvidenceEvent([], events);
    assert.equal(stored.length, MAX_LEARNING_EVIDENCE_EVENTS);
    // First 10 non-evaluative entries were dropped; e_10.. remain
    assert.equal(stored.some((e) => e.evidenceId === 'e_0'), false);
    assert.equal(stored.some((e) => e.evidenceId === 'e_15'), true);
  });

  it('creates Feynman and Flashcard evidence events accurately', () => {
    const session: FeynmanSession = {
      id: 'f1',
      topicTitle: 'Turunan',
      promptQuestion: 'Jelaskan turunan',
      conceptIds: ['kg_deriv'],
      turns: [{ id: 't1', role: 'user', content: 'Laju perubahan sesaat', createdAt: 1000 }],
      latestEvaluation: {
        scoreClarity: 4,
        scoreLogic: 5,
        scoreAnalogy: 3,
        isMastered: true,
        statusLabel: 'mastered',
        detectedIssues: [],
        praise: 'Bagus',
        nextProbeQuestion: 'Coba contoh lain?',
      },
      updatedAt: 2000,
    };
    const fEv = createFeynmanEvidence({ session });
    assert.ok(fEv);
    assert.equal(fEv.isEvaluative, true);
    assert.equal(fEv.isRetrieval, true);
    assert.equal(fEv.scoreNormalized, 0.8);

    const fcEv = createFlashcardEvidence({
      card: { id: 'fc1', front: 'f', back: 'b', difficultyLikert: 2, mastery: 'learning', reviewCount: 0, conceptIds: ['kg_deriv'] },
      outcome: 'known',
      recordedAt: 3000,
    });
    assert.equal(fcEv.dimension, 'recall');
    assert.equal(fcEv.isRetrieval, true);
  });
});

describe('P3 Learning Diagnosis Engine', () => {
  it('registers all 8 error taxonomy categories', () => {
    assert.equal(ALL_ERROR_CATEGORIES.length, 8);
    for (const cat of ALL_ERROR_CATEGORIES) {
      assert.ok(ERROR_TAXONOMY_REGISTRY[cat].labelId.length > 0);
      assert.ok(ERROR_TAXONOMY_REGISTRY[cat].labelEn.length > 0);
    }
  });

  it('never marks a single sparse wrong answer as CONFIRMED misconception', () => {
    const d = diagnoseLearningDifficulty({
      question: makeQuestion({ optionMisconceptions: { 0: 'forgot_power_rule_concept' } }),
      selectedOptionIndex: 0,
      userAnswerSummary: '3x',
      expectedAnswerSummary: '6x',
    });
    assert.notEqual(d.status, 'CONFIRMED');
    assert.ok(d.confidence <= 0.45);
    assert.ok(d.missingSignals.length >= 2);
    assert.equal(d.observedEvidence.hasWorkingSteps, false);
  });

  it('returns UNCERTAIN when no diagnostic signals exist', () => {
    const d = diagnoseLearningDifficulty({
      question: makeQuestion(),
      selectedOptionIndex: 0,
      userAnswerSummary: '3x',
      expectedAnswerSummary: '6x',
    });
    assert.equal(d.status, 'UNCERTAIN');
    assert.equal(d.primaryCategory, 'uncertain_cause');
    assert.ok(d.confidence <= 0.35);
  });

  it('detects prerequisite_gap when learning_dependency prerequisite is weak, without mutating inputs', () => {
    const masteryRecords: Record<string, ConceptMasteryAnalytics> = {
      kg_limit: {
        conceptId: 'kg_limit',
        state: 'developing',
        estimatedMastery: 35,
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
    const d = diagnoseLearningDifficulty({
      question: makeQuestion({ optionMisconceptions: { 0: 'prereq_limit_missing' } }),
      selectedOptionIndex: 0,
      knowledgeGraph: makeKg(),
      masteryRecords,
      workingSteps: ['Tidak tahu cara mencari limit saat h -> 0'],
      priorEvidence: [
        createAssessmentEvidence({ question: makeQuestion({ id: 'qp1', targetConceptIds: ['kg_deriv'] }), isCorrect: false, sourceType: 'smart_study' }),
        createAssessmentEvidence({ question: makeQuestion({ id: 'qp2', targetConceptIds: ['kg_deriv'] }), isCorrect: false, sourceType: 'smart_study' }),
      ],
    });
    assert.equal(d.primaryCategory, 'prerequisite_gap');
    assert.deepEqual(d.observedEvidence.weakPrerequisiteIds, ['kg_limit']);
    assert.equal(d.status, 'CONFIRMED');
    // Mastery record must remain untouched
    assert.equal(masteryRecords.kg_limit.estimatedMastery, 35);
  });

  it('detects computational sign-flip error when corroborated', () => {
    const d = diagnoseLearningDifficulty({
      question: makeQuestion(),
      userAnswerSummary: '-6x',
      expectedAnswerSummary: '6x',
      misconceptionTags: ['sign_flip_error'],
      workingSteps: ['d/dx(3x^2) = -6x'],
    });
    assert.equal(d.primaryCategory, 'computational_error');
  });

  it('handles bounded AI enrichment safely (valid, over-claiming, invalid enum, failure)', async () => {
    const sparse = diagnoseLearningDifficulty({
      question: makeQuestion(),
      userAnswerSummary: '3x',
      expectedAnswerSummary: '6x',
    });

    // AI tries to over-claim CONFIRMED (0.99) on a single sparse error -> capped at 0.45, not CONFIRMED
    const enriched = await enrichDiagnosisWithAI(sparse, async () => ({
      suggestedCategory: 'conceptual_misconception',
      confidence: 0.99,
      rationale: 'Siswa tampak keliru memahami aturan pangkat.',
      modelId: 'test-model',
    }));
    assert.notEqual(enriched.status, 'CONFIRMED');
    assert.ok(enriched.confidence <= 0.45);
    assert.equal(enriched.aiInterpretation?.modelId, 'test-model');
    assert.deepEqual(enriched.observedEvidence, sparse.observedEvidence);

    // Invalid category falls back unchanged
    const badEnum = await enrichDiagnosisWithAI(sparse, async () => ({
      suggestedCategory: 'invented_category',
      confidence: 0.8,
      rationale: 'Bad',
    }));
    assert.deepEqual(badEnum, sparse);

    // Thrown error falls back unchanged
    const failed = await enrichDiagnosisWithAI(sparse, async () => {
      throw new Error('network down');
    });
    assert.deepEqual(failed, sparse);
  });

  it('summarizes diagnosis history with recency decay and preserves observedEvidence on override', () => {
    const now = 1_000_000_000;
    const oldTime = now - 60 * 24 * 60 * 60 * 1000; // 60 days ago
    const oldDiag = diagnoseLearningDifficulty({
      question: makeQuestion(),
      misconceptionTags: ['recall_formula'],
      workingSteps: ['lupa rumus'],
      recordedAt: oldTime,
    });
    const recent1 = diagnoseLearningDifficulty({
      question: makeQuestion(),
      misconceptionTags: ['sign_error'],
      workingSteps: ['-6x'],
      recordedAt: now - 1000,
    });
    const recent2 = applyDiagnosisOverride(
      diagnoseLearningDifficulty({
        question: makeQuestion(),
        recordedAt: now,
      }),
      { category: 'computational_error', note: 'Saya salah tulis tanda minus' },
      now
    );

    assert.equal(getEffectiveDiagnosisCategory(recent2), 'computational_error');
    assert.equal(recent2.primaryCategory, 'uncertain_cause'); // original preserved
    assert.equal(recent2.observedEvidence.hasWorkingSteps, false); // observed evidence untouched

    const summary = summarizeDiagnosisHistory([oldDiag, recent1, recent2], 'kg_deriv', now);
    assert.equal(summary.dominantCategory, 'computational_error');
    assert.equal(summary.repeatedPatterns[0].category, 'computational_error');
    assert.equal(summary.repeatedPatterns[0].count, 2);
  });
});

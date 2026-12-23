import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudySet } from '../src/types.ts';
import {
  buildCanonicalSourceSegments,
  computeAdaptiveSegmentBudget,
} from '../src/utils/sourceSegmentation.ts';

/**
 * Reproducible OFFLINE simulated comparison harness (Old vs New orchestration).
 * NOTE: Measures deterministic request counts & estimated input tokens using offline pipeline math.
 * Live upstream Gemini API latency/cost/quality metrics are NOT measured here.
 */
function makeBenchStudySet(chars: number): StudySet {
  const unit = 'Konsep turunan mengukur laju perubahan sesaat suatu fungsi terhadap variabel bebasnya. ';
  const body = unit.repeat(Math.ceil(chars / unit.length)).slice(0, chars);
  return {
    id: 'bench',
    title: 'Benchmark Calculus',
    promptTopic: 'Derivatives',
    subjectFocus: 'mathematics',
    language: 'id',
    explanationLanguage: 'id',
    optionCount: 4,
    materials: [{ id: 'm1', title: 'Lecture', sourceType: 'paste', content: body, charCount: body.length, createdAt: 0 }],
    questions: [],
    mistakes: [],
    flashcards: [],
    updatedAt: 0,
    barBaseTarget: 20,
    barCompleted: 0,
    barRemedialAdded: 0,
    barChecklistStatuses: {},
    completedStarChecklists: [],
    feynmanSessions: {},
    studyGuide: null,
    mindMap: null,
    knowledgeGraph: null,
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    likertLevel: 3,
    enabledIndicators: [],
  };
}

function simulatePipeline(studySet: StudySet, scenario: 'clean' | 'single_issue') {
  // Old pipeline: fixed ~9,200/10,000 char segments + 2 KG verifiers + 2 SG critics + conditional 1 chief editor
  const oldKgSegs = buildCanonicalSourceSegments(studySet, { maxCharsPerSegment: 10000, overlapChars: 350 });
  const oldSgSegs = buildCanonicalSourceSegments(studySet, { maxCharsPerSegment: 9200, overlapChars: 350 });
  const oldCalls =
    oldKgSegs.length +
    2 + // KG Agent Verifier A + B
    oldSgSegs.length +
    2 + // SG Depth Critic + Pedagogy Critic
    (scenario === 'single_issue' ? 1 : 0); // Chief Editor

  // New pipeline: adaptive batch-first segmentation + deferred KG semantic eval + 1 Unified Evaluator + bounded Targeted Repair
  const kgBudget = computeAdaptiveSegmentBudget(studySet, { batchTokenBudget: 9500, multiSegmentMaxChars: 18000 });
  const sgBudget = computeAdaptiveSegmentBudget(studySet, { batchTokenBudget: 9000, multiSegmentMaxChars: 18000 });
  const newKgSegs = buildCanonicalSourceSegments(studySet, {
    maxCharsPerSegment: kgBudget.maxCharsPerSegment,
    overlapChars: kgBudget.overlapChars,
  });
  const newSgSegs = buildCanonicalSourceSegments(studySet, {
    maxCharsPerSegment: sgBudget.maxCharsPerSegment,
    overlapChars: sgBudget.overlapChars,
  });
  const newCalls =
    newKgSegs.length +
    newSgSegs.length +
    1 + // Unified Quality Evaluation (covers KG + SG + cross-artifact)
    (scenario === 'single_issue' ? 1 : 0); // Bounded Targeted Repair

  return {
    oldKgSegs: oldKgSegs.length,
    oldSgSegs: oldSgSegs.length,
    oldCalls,
    newKgSegs: newKgSegs.length,
    newSgSegs: newSgSegs.length,
    newCalls,
    callReductionPct: Math.round(((oldCalls - newCalls) / oldCalls) * 100),
  };
}

test('offline benchmark confirms V2 reduces LLM call count on typical and multi-chapter docs', () => {
  const typicalClean = simulatePipeline(makeBenchStudySet(18_000), 'clean');
  const typicalRepair = simulatePipeline(makeBenchStudySet(18_000), 'single_issue');
  const largeClean = simulatePipeline(makeBenchStudySet(48_000), 'clean');

  // 18K chars (~4.5K tokens): old with 350-char overlap splits SG into 3 segments -> 2+2+3+2 = 9 calls; new = 1+1+1 = 3 calls (-67%)
  assert.equal(typicalClean.oldCalls, 9);
  assert.equal(typicalClean.newCalls, 3);
  assert.ok(typicalClean.newCalls < typicalClean.oldCalls);

  // 18K chars with 1 issue: old = 10 calls; new = 4 calls (-60%)
  assert.equal(typicalRepair.oldCalls, 10);
  assert.equal(typicalRepair.newCalls, 4);

  // 48K chars (~12K tokens): old splits aggressively; new uses fewer segments + unified eval
  assert.ok(largeClean.newCalls < largeClean.oldCalls);
  assert.ok(largeClean.callReductionPct >= 40);
});

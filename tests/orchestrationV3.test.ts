import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { KnowledgeGraphData, StudyGuideSection, StudySet } from '../src/types.ts';
import { ServerQuotaLedger } from '../server/quotaLedger.ts';
import {
  ARTIFACT_PROMPT_VERSIONS,
  BoundedArtifactCache,
} from '../src/utils/artifactCache.ts';
import {
  applyKgConflictResolution,
  computeKgQualityMetrics,
  detectAmbiguousGraphConflicts,
} from '../src/utils/knowledgeGraphConsolidation.ts';
import { computeAdaptiveSegmentBudget } from '../src/utils/sourceSegmentation.ts';
import {
  buildStratifiedSourceSample,
  mapUnifiedEvaluationToStudyGuideAuditSummary,
  parseUnifiedQualityEvaluation,
  revalidateAfterRepair,
  runLocalArtifactIntegrityChecks,
  runTargetedKnowledgeGraphRepair,
} from '../src/utils/unifiedQualityEvaluator.ts';

function makeStudySetWithChars(chars: number): StudySet {
  const unit = 'Materi kalkulus dan aljabar linear untuk uji segmentasi adaptif. ';
  const body = unit.repeat(Math.ceil(chars / unit.length)).slice(0, chars);
  return {
    id: 'v3-test',
    title: 'V3 Test Set',
    promptTopic: 'Calculus',
    subjectFocus: 'mathematics',
    language: 'id',
    explanationLanguage: 'id',
    optionCount: 4,
    materials: [{ id: 'm1', title: 'Doc', sourceType: 'paste', content: body, charCount: body.length, createdAt: 0 }],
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

test('ServerQuotaLedger ignores spoofed client bucketKey and derives canonical key server-side', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thealearn-v3-ledger-'));
  const ledgerFile = path.join(tmpDir, 'quota.json');
  try {
    const ledger = new ServerQuotaLedger(ledgerFile);
    const now = Date.now();
    const res = await ledger.reserve({
      bucketKey: 'spoofed::AQ.FakeSecretKey123456',
      projectId: 'proj-alpha',
      modelId: 'gemini-3.5-flash',
      slotIndex: 2,
      inputEstimated: 150,
      nowMs: now,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.bucketKey, 'project:proj-alpha::gemini-3.5-flash');
      assert.ok(!res.bucketKey.includes('spoofed'));
    }

    const unassigned = await ledger.reserve({
      bucketKey: 'evil_override',
      projectId: '',
      modelId: 'gemini-3.5-flash',
      slotIndex: 4,
      inputEstimated: 100,
      nowMs: now + 5,
    });
    assert.equal(unassigned.ok, true);
    if (unassigned.ok) {
      assert.equal(unassigned.bucketKey, 'unassigned:unassigned-slot-4::gemini-3.5-flash');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('computeAdaptiveSegmentBudget selects all 3 tiers accurately', () => {
  const small = computeAdaptiveSegmentBudget(makeStudySetWithChars(10_000));
  const medium = computeAdaptiveSegmentBudget(makeStudySetWithChars(45_000));
  const large = computeAdaptiveSegmentBudget(makeStudySetWithChars(90_000));

  assert.equal(small.strategy, 'batch_first');
  assert.equal(small.mode, 'single_batch');
  assert.equal(small.requiresConditionalConflictPass, false);

  assert.equal(medium.strategy, 'structured_segment');
  assert.equal(medium.mode, 'multi_segment');
  assert.equal(medium.requiresConditionalConflictPass, false);

  assert.equal(large.strategy, 'hierarchical_map_reduce');
  assert.equal(large.mode, 'multi_segment');
  assert.equal(large.requiresConditionalConflictPass, true);
});

test('BoundedArtifactCache supports kg_chunk invalidation by modelId/dependency and tracks hit stats', () => {
  const cache = new BoundedArtifactCache(8);
  const desc = {
    materialFingerprint: 'chunk_abc',
    artifactType: 'kg_chunk' as const,
    promptVersion: ARTIFACT_PROMPT_VERSIONS.kg_chunk,
    schemaVersion: 2,
    modelId: 'gemini-3.5-flash',
    dependencyFingerprint: 'dep1',
  };

  assert.equal(cache.get(desc), null);
  cache.set(desc, { nodes: [{ id: 'n1' }] });
  assert.deepEqual(cache.get(desc), { nodes: [{ id: 'n1' }] });
  // Changing modelId produces a cache miss
  assert.equal(cache.get({ ...desc, modelId: 'gemini-3.1-flash-lite' }), null);

  const stats = cache.getStats();
  assert.equal(stats.hits, 1);
  assert.equal(stats.misses, 2);
  assert.equal(stats.size, 1);
});

test('detectAmbiguousGraphConflicts and applyKgConflictResolution eliminate duplicate & contradictory edges', () => {
  const kg: KnowledgeGraphData = {
    id: 'kg1',
    title: 'Test KG',
    rootNodeId: 'root',
    nodes: [
      { id: 'root', label: 'Kalkulus', layer: 'hierarchy', entityType: 'chapter', stage: 0, summary: 'Root', keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      { id: 'n1', label: 'Aturan Rantai Turunan', layer: 'conceptual', entityType: 'concept', stage: 1, summary: 'A', keywords: ['turunan'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      { id: 'n2', label: 'Aturan Rantai Turunan Fungsi', layer: 'conceptual', entityType: 'concept', stage: 1, summary: 'B', keywords: ['turunan'], evidenceIds: ['ev1'], extractionMethod: 'direct', confidence: 0.9 },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'prasyarat', extractionMethod: 'inferred', confidence: 0.7 },
      { id: 'e2', from: 'n2', to: 'n1', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'kebalikan', extractionMethod: 'inferred', confidence: 0.7 },
    ],
    evidence: [
      { id: 'ev1', kind: 'definition', title: 'Def', content: 'x', relatedConceptIds: ['n2'], extractionMethod: 'direct', confidence: 0.9, verified: true, verificationStatus: 'verified' },
    ],
    version: 1,
    generatedAt: 0,
    updatedAt: 0,
  };

  const report = detectAmbiguousGraphConflicts(kg);
  assert.equal(report.nearDuplicatePairs.length, 1);
  assert.equal(report.contradictoryEdges.length, 1);
  assert.ok(report.cyclePairs.length >= 1);

  const applied = applyKgConflictResolution(kg, {
    mergeNodes: [{ keepId: 'n1', dropId: 'n2', reason: 'same concept' }],
    removeEdgeIds: ['e2'],
  });
  assert.equal(applied.mergedNodes, 1);
  assert.equal(applied.graph.nodes.length, 2);
  assert.deepEqual(applied.graph.evidence[0].relatedConceptIds, ['n1']);

  const metrics = computeKgQualityMetrics(applied.graph);
  assert.equal(metrics.cycleCount, 0);
  assert.equal(metrics.brokenEdgeRate, 0);
  assert.equal(metrics.evidenceCoverageRate, 1);
});

test('buildStratifiedSourceSample covers beginning, middle, and end markers of long documents', () => {
  const longText =
    'START_MARKER_ALPHA ' +
    'a'.repeat(12000) +
    ' MIDDLE_MARKER_BETA ' +
    'b'.repeat(12000) +
    ' END_MARKER_GAMMA';
  const sample = buildStratifiedSourceSample(longText, 4000);
  assert.ok(sample.includes('START_MARKER_ALPHA'));
  assert.ok(sample.includes('MIDDLE_MARKER_BETA'));
  assert.ok(sample.includes('END_MARKER_GAMMA'));
});

test('runTargetedKnowledgeGraphRepair rejects prerequisite cycles and dangling edges', async () => {
  const kg: KnowledgeGraphData = {
    id: 'kg2',
    title: 'DAG KG',
    rootNodeId: 'root',
    nodes: [
      { id: 'root', label: 'Root', layer: 'hierarchy', entityType: 'chapter', stage: 0, summary: 'R', keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      { id: 'a', label: 'Konsep A', layer: 'conceptual', entityType: 'concept', stage: 1, summary: 'Old A', keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
      { id: 'b', label: 'Konsep B', layer: 'conceptual', entityType: 'concept', stage: 2, summary: 'Old B', keywords: [], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
    ],
    edges: [
      { id: 'e_ab', from: 'a', to: 'b', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'prasyarat', extractionMethod: 'direct', confidence: 0.9 },
    ],
    evidence: [],
    version: 1,
    generatedAt: 0,
    updatedAt: 0,
  };

  const repaired = await runTargetedKnowledgeGraphRepair({
    knowledgeGraph: kg,
    repairPlan: {
      required: true,
      targetedSections: [],
      targetedSectionIndices: [],
      targetedNodeIds: ['a'],
    },
    sourceExcerpt: 'Konsep A adalah prasyarat untuk Konsep B.',
    language: 'id',
    callAgent: async () => ({
      content: JSON.stringify({
        patchedNodes: [{ id: 'a', summary: 'Ringkasan A baru.' }],
        addEdges: [
          { from: 'b', to: 'a', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'siklus' },
          { from: 'a', to: 'missing_node', relationType: 'RELATED_TO', layer: 'conceptual', label: 'dangling' },
        ],
      }),
      modelId: 'mock',
      usedSlotIndex: 1,
    }),
  });

  assert.deepEqual(repaired.repairedNodeIds, ['a']);
  assert.equal(repaired.addedEdgeCount, 0);
  assert.equal(repaired.knowledgeGraph.nodes.find((n) => n.id === 'a')?.summary, 'Ringkasan A baru.');
  assert.equal(repaired.knowledgeGraph.edges.length, 1);
});

test('revalidateAfterRepair enforces honest reconciled vs unverified semantics', () => {
  const brokenSection: StudyGuideSection = {
    sectionId: 'sec-1',
    title: 'Bagian 1',
    summary: 'Tipis',
    deepExplanation: 'Pendek.',
    keyPoints: [],
    workedExamples: [],
    commonPitfalls: [],
    glossary: [],
  };
  const fixedSection: StudyGuideSection = {
    ...brokenSection,
    deepExplanation:
      'Penjelasan yang sekarang cukup mendalam dan akurat, mencakup definisi, langkah perhitungan, serta contoh terverifikasi langsung dari teks sumber.',
  };

  const before = runLocalArtifactIntegrityChecks({ studyGuide: { overview: '', sections: [brokenSection] } });
  const evalObj = parseUnifiedQualityEvaluation(
    JSON.stringify({
      overallStatus: 'needs_repair',
      knowledgeGraph: { status: 'pass', issues: [] },
      studyGuide: { status: 'needs_repair', issues: [{ targetType: 'sg_section', targetId: '0', severity: 'high', issue: 'Tipis', suggestedRepair: 'Perdalam' }] },
      crossArtifact: { status: 'pass', issues: [] },
      repairPlan: [{ targetType: 'sg_section', targetId: '0', priority: 1, instruction: 'Perdalam' }],
      summary: 'Perlu perbaikan.',
    }),
    1,
    new Set(),
    before
  );

  // If repaired section is STILL thin -> unverified (never blindly reconciled!)
  const stillBad = revalidateAfterRepair({
    beforeIntegrity: before,
    studyGuide: { overview: '', sections: [brokenSection] },
    repairedSectionIndices: [0],
  });
  assert.equal(stillBad.verified, false);
  const summaryBad = mapUnifiedEvaluationToStudyGuideAuditSummary({
    evaluation: evalObj,
    repairedIndices: [0],
    postRepairVerified: stillBad.verified,
    remainingRepairIssues: stillBad.remainingHighIssuesForTargets,
    evaluatorModelId: 'mock',
    evaluatorSlotIndex: 1,
  });
  assert.equal(summaryBad.overallStatus, 'unverified');

  // Once repaired section passes post-validation -> reconciled!
  const good = revalidateAfterRepair({
    beforeIntegrity: before,
    studyGuide: { overview: '', sections: [fixedSection] },
    repairedSectionIndices: [0],
  });
  assert.equal(good.verified, true);
  const summaryGood = mapUnifiedEvaluationToStudyGuideAuditSummary({
    evaluation: evalObj,
    repairedIndices: [0],
    postRepairVerified: good.verified,
    evaluatorModelId: 'mock',
    evaluatorSlotIndex: 1,
  });
  assert.equal(summaryGood.overallStatus, 'reconciled');
});

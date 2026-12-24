import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { KnowledgeGraphData, StudyGuideSection, StudySet } from '../src/types.ts';
import {
  ARTIFACT_PROMPT_VERSIONS,
  BoundedArtifactCache,
  buildArtifactCacheKey,
  buildArtifactConfigSignature,
} from '../src/utils/artifactCache.ts';
import {
  canonicalSerialize,
  computeContentFingerprint,
  computeKnowledgeGraphContentFingerprint,
  computeStudyGuideContentFingerprint,
  FINGERPRINT_ALGO_VERSION,
  sha256Hex,
} from '../src/utils/contentFingerprint.ts';
import {
  getGeminiQuotaPolicy,
  reserveGeminiBucket,
  UNKNOWN_GEMINI_MODEL_POLICY,
} from '../src/utils/geminiSmartRouter.ts';
import {
  applyKgConflictResolution,
  areNodesContextuallyCompatibleForMerge,
  buildKgConflictResolutionPrompt,
  detectAmbiguousGraphConflicts,
} from '../src/utils/knowledgeGraphConsolidation.ts';
import {
  runLivePipelineBenchmark,
  runSimulationBenchmark,
  SIMULATION_BENCHMARK_KIND,
} from '../src/utils/pipelineBenchmark.ts';
import {
  getProductionMetricsSnapshot,
  recordCacheEvent,
  recordProviderRequestMetric,
  resetProductionMetrics,
} from '../src/utils/productionMetrics.ts';
import {
  buildStratifiedGraphSample,
  mapUnifiedEvaluationToStudyGuideAuditSummary,
  parseUnifiedQualityEvaluation,
  runLocalArtifactIntegrityChecks,
  runTargetedSemanticVerification,
} from '../src/utils/unifiedQualityEvaluator.ts';
import {
  resolveQuotaPolicyForModel,
  ServerQuotaLedger,
  UNKNOWN_MODEL_CONSERVATIVE_POLICY,
} from '../server/quotaLedger.ts';

function makeTempLedgerPath(label: string): { dir: string; file: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `thealearn-v31-${label}-`));
  return { dir, file: path.join(dir, 'ledger.json') };
}

function makeRichKg(): KnowledgeGraphData {
  return {
    id: 'kg_test',
    title: 'Kalkulus Uji',
    rootNodeId: 'n_root',
    nodes: [
      {
        id: 'n_root',
        label: 'Kalkulus',
        layer: 'hierarchy',
        entityType: 'chapter',
        stage: 0,
        summary: 'Akar kurikulum kalkulus.',
        keywords: ['kalkulus'],
        evidenceIds: [],
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'n_a',
        label: 'Turunan Fungsi',
        aliases: ['Derivatif'],
        layer: 'conceptual',
        entityType: 'concept',
        stage: 2,
        summary: 'Laju perubahan sesaat fungsi.',
        detailedDescription: 'Mengukur kemiringan garis singgung kurva.',
        keywords: ['turunan', 'limit'],
        evidenceIds: ['ev_1'],
        sourceMaterialIds: ['mat_1'],
        prerequisiteConceptIds: ['n_root'],
        extractionMethod: 'direct',
        confidence: 0.85,
      },
      {
        id: 'n_b',
        label: 'Turunan Fungsi',
        aliases: ['Laju Perubahan Sesaat'],
        layer: 'conceptual',
        entityType: 'concept',
        stage: 1,
        summary: 'Definisi diferensial via limit.',
        detailedDescription: 'Batas selisih bagi ketika h menuju nol.',
        keywords: ['diferensial', 'turunan'],
        evidenceIds: ['ev_2'],
        sourceMaterialIds: ['mat_2'],
        prerequisiteConceptIds: ['n_lim'],
        extractionMethod: 'direct',
        confidence: 0.92,
      },
      {
        id: 'n_lim',
        label: 'Limit Fungsi',
        layer: 'conceptual',
        entityType: 'concept',
        stage: 0,
        summary: 'Nilai pendekatan suatu fungsi.',
        keywords: ['limit'],
        evidenceIds: ['ev_3'],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
      {
        id: 'n_int',
        label: 'Integral Tentu',
        layer: 'conceptual',
        entityType: 'concept',
        stage: 3,
        summary: 'Akumulasi luas di bawah kurva.',
        keywords: ['integral'],
        evidenceIds: [],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
    ],
    edges: [
      {
        id: 'e_1',
        from: 'n_root',
        to: 'n_a',
        relationType: 'PART_OF',
        layer: 'hierarchy',
        label: 'mencakup',
        evidenceIds: ['ev_1'],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
      {
        id: 'e_2',
        from: 'n_root',
        to: 'n_b',
        relationType: 'PART_OF',
        layer: 'hierarchy',
        label: 'mencakup',
        evidenceIds: ['ev_2'],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
      {
        id: 'e_3',
        from: 'n_b',
        to: 'n_int',
        relationType: 'PREREQUISITE_OF',
        layer: 'learning_dependency',
        label: 'prasyarat',
        evidenceIds: ['ev_2'],
        extractionMethod: 'direct',
        confidence: 0.9,
      },
      {
        id: 'e_self',
        from: 'n_a',
        to: 'n_b',
        relationType: 'RELATED_TO',
        layer: 'conceptual',
        label: 'sinonim',
        extractionMethod: 'inferred',
        confidence: 0.5,
      },
    ],
    evidence: [
      {
        id: 'ev_1',
        kind: 'definition',
        title: 'Bukti 1',
        content: 'Turunan f(x) adalah kemiringan garis singgung.',
        relatedConceptIds: ['n_a'],
        relatedRelationshipIds: ['e_1'],
        extractionMethod: 'direct',
        confidence: 0.9,
        verified: true,
        verificationStatus: 'verified',
      },
      {
        id: 'ev_2',
        kind: 'formula',
        title: 'Bukti 2',
        content: 'f\'(x) = lim (f(x+h)-f(x))/h',
        relatedConceptIds: ['n_b'],
        relatedRelationshipIds: ['e_2', 'e_3'],
        extractionMethod: 'direct',
        confidence: 0.95,
        verified: true,
        verificationStatus: 'verified',
      },
      {
        id: 'ev_3',
        kind: 'definition',
        title: 'Bukti 3',
        content: 'Limit mendekati nilai tertentu.',
        relatedConceptIds: ['n_lim'],
        extractionMethod: 'direct',
        confidence: 0.9,
        verified: true,
        verificationStatus: 'verified',
      },
    ],
    hierarchyOutlines: [
      {
        id: 'out_1',
        title: 'Bab 1',
        pageStart: 1,
        pageEnd: 3,
        nodeIds: ['n_root', 'n_a', 'n_b'],
      },
    ],
    version: 1,
    generatedAt: 1000,
    updatedAt: 1000,
  };
}

function makeSection(index: number, deepExplanation: string): StudyGuideSection {
  return {
    sectionId: `sec-${index + 1}`,
    title: `Bagian ${index + 1}`,
    summary: `Ringkasan bagian ${index + 1}`,
    deepExplanation,
    keyPoints: ['Poin A'],
    workedExamples: [
      {
        title: `Contoh ${index + 1}`,
        problemOrCase: 'Kasus uji',
        stepByStepSolution: ['Langkah 1'],
        takeaway: 'Intisari',
      },
    ],
    commonPitfalls: [{ misconception: 'Keliru', correction: 'Benar' }],
    glossary: [{ term: 'Istilah', definition: 'Definisi' }],
  };
}

// ============================================================================
// GATE 1: Content-based SHA-256 Cache Identity & Invalidation
// ============================================================================

test('V3.1 Gate 1: SHA-256 fingerprint is canonical, key-order invariant, and detects subtle content changes', () => {
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  assert.equal(
    canonicalSerialize({ b: 1, a: { y: true, x: 2 } }),
    canonicalSerialize({ a: { x: 2, y: true }, b: 1 })
  );
  assert.equal(
    computeContentFingerprint({ b: 1, a: 2 }),
    computeContentFingerprint({ a: 2, b: 1 })
  );
  assert.match(computeContentFingerprint({ hello: 'world' }), new RegExp(`^${FINGERPRINT_ALGO_VERSION}:[0-9a-f]{64}$`));

  // Semantic array order MUST affect hash
  assert.notEqual(computeContentFingerprint(['a', 'b']), computeContentFingerprint(['b', 'a']));

  const kgA = makeRichKg();
  const kgB = makeRichKg();
  const kgFpA = computeKnowledgeGraphContentFingerprint(kgA);
  assert.equal(kgFpA, computeKnowledgeGraphContentFingerprint(kgB));

  // Equal node/edge counts, only 1 node summary changes -> MUST change fingerprint
  kgB.nodes[1].summary = 'Definisi berbeda sama sekali.';
  assert.notEqual(kgFpA, computeKnowledgeGraphContentFingerprint(kgB));

  // Equal counts, only 1 edge label changes -> MUST change fingerprint
  const kgC = makeRichKg();
  kgC.edges[0].label = 'memuat_subtopik';
  assert.notEqual(kgFpA, computeKnowledgeGraphContentFingerprint(kgC));

  // Equal counts, only 1 evidence content changes -> MUST change fingerprint
  const kgD = makeRichKg();
  kgD.evidence[0].content = 'Bukti berbeda.';
  assert.notEqual(kgFpA, computeKnowledgeGraphContentFingerprint(kgD));

  // Study guide fingerprint detects 1-section content edit with same length
  const sgBase = {
    overview: 'Ringkasan',
    sections: [makeSection(0, 'Penjelasan abcdef')],
    conceptConnections: ['A -> B'],
  };
  const sgChanged = {
    overview: 'Ringkasan',
    sections: [makeSection(0, 'Penjelasan abcdeg')],
    conceptConnections: ['A -> B'],
  };
  assert.notEqual(
    computeStudyGuideContentFingerprint(sgBase),
    computeStudyGuideContentFingerprint(sgChanged)
  );
});

test('V3.1 Gate 1: Cache rejects equal-count stale entries and invalidates on dependency/model/prompt/config changes', () => {
  const cache = new BoundedArtifactCache(16);
  const kgA = makeRichKg();
  const kgB = makeRichKg();
  kgB.nodes[1].summary = 'Ringkasan telah diperbaiki secara terarah.';
  assert.equal(kgA.nodes.length, kgB.nodes.length);

  const baseConfig = buildArtifactConfigSignature({
    language: 'id',
    subjectFocus: 'mathematics',
    segmentationConfig: { maxCharsPerSegment: 18000 },
  });
  const descA = {
    materialFingerprint: computeContentFingerprint({ text: 'source v1' }),
    artifactType: 'unified_evaluation' as const,
    promptVersion: ARTIFACT_PROMPT_VERSIONS.unified_evaluation,
    schemaVersion: 2,
    modelId: 'gemini-3.5-flash',
    dependencyFingerprint: computeKnowledgeGraphContentFingerprint(kgA),
    configSignature: baseConfig,
  };

  cache.set(descA, { ok: true, tag: 'kgA' });
  assert.deepEqual(cache.get(descA), { ok: true, tag: 'kgA' });

  // Same node count, different KG content => MISS
  assert.equal(
    cache.get({ ...descA, dependencyFingerprint: computeKnowledgeGraphContentFingerprint(kgB) }),
    null
  );
  // Different model => MISS
  assert.equal(cache.get({ ...descA, modelId: 'gemini-3.6-flash' }), null);
  // Different prompt version => MISS
  assert.equal(cache.get({ ...descA, promptVersion: 'eval_prompt_v99' }), null);
  // Different config (segmentation) => MISS
  assert.equal(
    cache.get({
      ...descA,
      configSignature: buildArtifactConfigSignature({
        language: 'id',
        subjectFocus: 'mathematics',
        segmentationConfig: { maxCharsPerSegment: 12000 },
      }),
    }),
    null
  );
  assert.notEqual(
    buildArtifactCacheKey(descA),
    buildArtifactCacheKey({ ...descA, dependencyFingerprint: computeKnowledgeGraphContentFingerprint(kgB) })
  );
});

// ============================================================================
// GATE 2: Atomic, Idempotent Quota Ledger & Conservative Unknown Model Policy
// ============================================================================

test('V3.1 Gate 2: Parallel RPD/RPM/TPM enforcement includes active reservations and never overshoots', async () => {
  const { dir, file } = makeTempLedgerPath('parallel');
  try {
    const ledger = new ServerQuotaLedger(file);
    const now = Date.UTC(2026, 11, 23, 18, 0, 0);

    // Dispatch 19 of 20 RPD for gemini-3.5-flash (spacing by >60s so RPM resets)
    for (let i = 0; i < 19; i++) {
      const t = now + i * 65_000;
      const r = await ledger.reserve({
        projectId: 'proj-rpd',
        modelId: 'gemini-3.5-flash',
        leaseId: `seed-${i}`,
        inputEstimated: 1000,
        nowMs: t,
      });
      assert.equal(r.ok, true);
      const d = await ledger.dispatch({
        projectId: 'proj-rpd',
        modelId: 'gemini-3.5-flash',
        leaseId: `seed-${i}`,
        nowMs: t,
      });
      assert.equal(d.ok, true);
      const s = await ledger.settle({
        projectId: 'proj-rpd',
        modelId: 'gemini-3.5-flash',
        leaseId: `seed-${i}`,
        outcome: 'success',
        nowMs: t + 100,
      });
      assert.equal(s.ok, true);
    }

    // Two concurrent reserves at 19/20 RPD -> strictly 1 succeeds, 1 blocked!
    const tFinal = now + 20 * 65_000;
    const [res1, res2] = await Promise.all([
      ledger.reserve({
        projectId: 'proj-rpd',
        modelId: 'gemini-3.5-flash',
        leaseId: 'race-1',
        inputEstimated: 1000,
        nowMs: tFinal,
      }),
      ledger.reserve({
        projectId: 'proj-rpd',
        modelId: 'gemini-3.5-flash',
        leaseId: 'race-2',
        inputEstimated: 1000,
        nowMs: tFinal,
      }),
    ]);
    assert.equal([res1.ok, res2.ok].filter(Boolean).length, 1);

    // Parallel RPM enforcement: gemini-3.5-flash RPM=5 -> at most 5 concurrent reserves win
    const tRpm = now + 30 * 65_000;
    const rpmResults = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        ledger.reserve({
          projectId: 'proj-rpm',
          modelId: 'gemini-3.5-flash',
          leaseId: `rpm-${idx}`,
          inputEstimated: 500,
          nowMs: tRpm,
        })
      )
    );
    assert.equal(rpmResults.filter((r) => r.ok).length, 5);

    // Parallel TPM enforcement: TPM=250_000 -> two 150_000 reservations cannot both pass
    const tTpm = now + 35 * 65_000;
    const [tpm1, tpm2] = await Promise.all([
      ledger.reserve({
        projectId: 'proj-tpm',
        modelId: 'gemini-3.5-flash',
        leaseId: 'tpm-1',
        inputEstimated: 150_000,
        nowMs: tTpm,
      }),
      ledger.reserve({
        projectId: 'proj-tpm',
        modelId: 'gemini-3.5-flash',
        leaseId: 'tpm-2',
        inputEstimated: 150_000,
        nowMs: tTpm,
      }),
    ]);
    assert.equal([tpm1.ok, tpm2.ok].filter(Boolean).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('V3.1 Gate 2: Idempotent state machine, safe TTL, cross-day origin bucket, and unknown model policy', async () => {
  const { dir, file } = makeTempLedgerPath('lifecycle');
  try {
    const ledger = new ServerQuotaLedger(file);
    const t0 = Date.UTC(2026, 11, 23, 23, 59, 0);

    // Reserve + idempotent retry with same leaseId
    const r1 = await ledger.reserve({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      inputEstimated: 1000,
      nowMs: t0,
    });
    assert.equal(r1.ok, true);
    const r1Retry = await ledger.reserve({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      inputEstimated: 1000,
      nowMs: t0 + 10,
    });
    assert.equal(r1Retry.ok, true);
    assert.equal('duplicate' in r1Retry && r1Retry.duplicate, true);

    // settle-before-dispatch => 409!
    const badSettle = await ledger.settle({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      outcome: 'success',
      nowMs: t0 + 20,
    });
    assert.equal(badSettle.ok, false);
    assert.equal(badSettle.httpStatus, 409);

    // dispatch + duplicate dispatch => 200 duplicate:true (no double count!)
    const d1 = await ledger.dispatch({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      nowMs: t0 + 30,
    });
    const d2 = await ledger.dispatch({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      nowMs: t0 + 40,
    });
    assert.equal(d1.ok, true);
    assert.equal(d2.ok, true);
    assert.equal('duplicate' in d2 && d2.duplicate, true);
    assert.equal('dispatchedCount' in d2 && d2.dispatchedCount, 1);

    // release-after-dispatch => 409!
    const badRelease = await ledger.release({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      nowMs: t0 + 50,
    });
    assert.equal(badRelease.ok, false);
    assert.equal(badRelease.httpStatus, 409);

    // Cross-day settle without usage -> pinned to origin bucket & usage_unknown (not refunded!)
    const tNextDay = t0 + 10 * 60 * 60 * 1000;
    const s1 = await ledger.settle({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      outcome: 'success',
      nowMs: tNextDay,
    });
    assert.equal(s1.ok, true);
    assert.equal('usageStatus' in s1 && s1.usageStatus, 'usage_unknown');

    // Duplicate settle => 200 duplicate:true
    const s2 = await ledger.settle({
      projectId: 'proj-lc',
      modelId: 'gemini-3.5-flash',
      leaseId: 'lc-1',
      outcome: 'success',
      nowMs: tNextDay + 100,
    });
    assert.equal(s2.ok, true);
    assert.equal('duplicate' in s2 && s2.duplicate, true);

    // Safe TTL: expired reserved -> released; expired dispatched -> uncertain (still counted!)
    await ledger.reserve({
      projectId: 'proj-ttl',
      modelId: 'gemini-3.5-flash',
      leaseId: 'ttl-res',
      inputEstimated: 500,
      nowMs: t0,
    });
    await ledger.reserve({
      projectId: 'proj-ttl',
      modelId: 'gemini-3.5-flash',
      leaseId: 'ttl-disp',
      inputEstimated: 500,
      nowMs: t0,
    });
    await ledger.dispatch({
      projectId: 'proj-ttl',
      modelId: 'gemini-3.5-flash',
      leaseId: 'ttl-disp',
      nowMs: t0 + 10,
    });
    const afterTtl = await ledger.getState(t0 + 15 * 60 * 1000);
    const ttlBucket = Object.values(afterTtl.buckets).find((b) => b.projectId === 'proj-ttl');
    assert.ok(ttlBucket);
    assert.equal(ttlBucket.leases['ttl-res'].state, 'released');
    assert.equal(ttlBucket.leases['ttl-disp'].state, 'uncertain');
    assert.equal(ttlBucket.dispatchedCount, 1);

    // Unknown model uses conservative policy (never unlimited bypass!)
    const unknownPolicy = resolveQuotaPolicyForModel('gemini-experimental-99');
    assert.equal(unknownPolicy.provenance, 'unknown_conservative');
    assert.equal(unknownPolicy.rpm, UNKNOWN_MODEL_CONSERVATIVE_POLICY.rpm);
    const unkR1 = await ledger.reserve({
      projectId: 'proj-unk',
      modelId: 'gemini-experimental-99',
      leaseId: 'u1',
      inputEstimated: 500,
      nowMs: t0,
    });
    const unkR2 = await ledger.reserve({
      projectId: 'proj-unk',
      modelId: 'gemini-experimental-99',
      leaseId: 'u2',
      inputEstimated: 500,
      nowMs: t0,
    });
    const unkR3 = await ledger.reserve({
      projectId: 'proj-unk',
      modelId: 'gemini-experimental-99',
      leaseId: 'u3',
      inputEstimated: 500,
      nowMs: t0,
    });
    assert.equal(unkR1.ok, true);
    assert.equal(unkR2.ok, true);
    assert.equal(unkR3.ok, false);

    // Client-side router policy also refuses to bypass unknown models
    const clientUnknown = getGeminiQuotaPolicy('gemini-experimental-99');
    assert.equal(clientUnknown.quotaProvenance, 'unknown_conservative');
    assert.equal(clientUnknown.rpm, UNKNOWN_GEMINI_MODEL_POLICY.rpm);
    const localSlot = { slotIndex: 99, apiKey: 'AIzaTestFakeKeyForUnitTestOnly000', projectId: 'proj-client-unk' };
    const c1 = reserveGeminiBucket(localSlot, 'gemini-experimental-99', 500, t0);
    const c2 = reserveGeminiBucket(localSlot, 'gemini-experimental-99', 500, t0);
    const c3 = reserveGeminiBucket(localSlot, 'gemini-experimental-99', 500, t0);
    assert.equal(c1.ok, true);
    assert.equal(c2.ok, true);
    assert.equal(c3.ok, false);
    if (c1.ok) c1.release();
    if (c2.ok) c2.release();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================================
// GATE 3: Metadata-Preserving KG Merge & Full-Graph Candidate Detection
// ============================================================================

test('V3.1 Gate 3: KG merge preserves metadata, remaps references, guards homonyms, and detects duplicates past node 120', () => {
  const kg = makeRichKg();

  // Conflict prompt enriches context when graph is supplied
  const conflicts = detectAmbiguousGraphConflicts(kg);
  assert.ok(conflicts.nearDuplicatePairs.some((c) => c.nodeIdA === 'n_a' && c.nodeIdB === 'n_b'));
  const prompt = buildKgConflictResolutionPrompt(conflicts, 'id', kg);
  assert.match(prompt.userPrompt, /Derivatif/);
  assert.match(prompt.userPrompt, /Bukti|lim/);

  // Apply merge n_b into n_a
  const res = applyKgConflictResolution(kg, {
    mergeNodes: [{ keepId: 'n_a', dropId: 'n_b', reason: 'Same concept' }],
  });
  assert.equal(res.mergedNodes, 1);
  const kept = res.graph.nodes.find((n) => n.id === 'n_a')!;
  assert.ok(kept);
  assert.equal(res.graph.nodes.find((n) => n.id === 'n_b'), undefined);
  // Preserved metadata
  assert.ok(kept.aliases?.includes('Derivatif'));
  assert.ok(kept.aliases?.includes('Laju Perubahan Sesaat'));
  assert.ok(kept.keywords.includes('diferensial'));
  assert.ok(kept.evidenceIds.includes('ev_1') && kept.evidenceIds.includes('ev_2'));
  assert.ok(kept.sourceMaterialIds?.includes('mat_1') && kept.sourceMaterialIds?.includes('mat_2'));
  assert.ok(kept.prerequisiteConceptIds?.includes('n_lim'));
  assert.equal(kept.stage, 1); // min stage
  assert.equal(kept.confidence, 0.92); // max confidence
  assert.match(kept.summary, /Definisi diferensial/);
  assert.match(kept.detailedDescription || '', /selisih bagi/);
  // Self-loop between merged nodes removed; duplicate edge n_root -> n_a deduped with unioned evidence
  assert.equal(res.graph.edges.some((e) => e.from === 'n_a' && e.to === 'n_a'), false);
  const rootToA = res.graph.edges.filter((e) => e.from === 'n_root' && e.to === 'n_a');
  assert.equal(rootToA.length, 1);
  assert.ok(rootToA[0].evidenceIds?.includes('ev_1') && rootToA[0].evidenceIds?.includes('ev_2'));
  // Remapped prerequisite edge, evidence.relatedConceptIds, and hierarchyOutlines
  assert.ok(res.graph.edges.some((e) => e.from === 'n_a' && e.to === 'n_int'));
  const ev2 = res.graph.evidence.find((ev) => ev.id === 'ev_2')!;
  assert.ok(ev2.relatedConceptIds?.includes('n_a'));
  assert.equal(ev2.relatedConceptIds?.includes('n_b'), false);
  assert.equal(res.graph.hierarchyOutlines?.[0].nodeIds.includes('n_b'), false);
  assert.ok(res.graph.contentFingerprint);

  // Repeated merge of same patch is deterministic no-op
  const repeat = applyKgConflictResolution(res.graph, {
    mergeNodes: [{ keepId: 'n_a', dropId: 'n_b' }],
  });
  assert.equal(repeat.mergedNodes, 0);

  // Contextual guard rejects merging homonyms with distinct disambiguation/domainId
  const homA = { ...kg.nodes[1], id: 'h1', label: 'Cell', disambiguation: 'Biology' };
  const homB = { ...kg.nodes[1], id: 'h2', label: 'Cell', disambiguation: 'Spreadsheet' };
  assert.equal(areNodesContextuallyCompatibleForMerge(homA, homB), false);
  const homKg: KnowledgeGraphData = { ...kg, nodes: [kg.nodes[0], homA, homB], edges: [], evidence: [] };
  const guarded = applyKgConflictResolution(homKg, { mergeNodes: [{ keepId: 'h1', dropId: 'h2' }] });
  assert.equal(guarded.mergedNodes, 0);

  // Full-graph blocking detects duplicates beyond the old 120-node cap!
  const bigNodes = Array.from({ length: 165 }, (_, i) => ({
    ...kg.nodes[1],
    id: `bn_${i}`,
    label: i === 155 ? 'Konsep Ujung Khusus' : i === 162 ? 'Konsep Ujung Khusus' : `Konsep Unik ${i}`,
    aliases: [],
    keywords: [`kw_${i}`],
  }));
  const bigReport = detectAmbiguousGraphConflicts({ rootNodeId: kg.rootNodeId, nodes: bigNodes, edges: [] });
  assert.equal(bigReport.scannedNodeCount, 165);
  assert.ok(
    bigReport.nearDuplicatePairs.some((c) => c.nodeIdA === 'bn_155' && c.nodeIdB === 'bn_162')
  );
});

// ============================================================================
// GATE 4: Structural vs Semantic Verification & Stratified Graph Sampling
// ============================================================================

test('V3.1 Gate 4: structuralStatus and semanticStatus stay strictly separated; stratified sample covers tail nodes', async () => {
  const kg = makeRichKg();
  const sections = [makeSection(0, 'Penjelasan mendalam mengenai turunan fungsi dan limit secara lengkap.')];
  const local = runLocalArtifactIntegrityChecks({ knowledgeGraph: kg, studyGuide: { overview: 'OK', sections } });
  const evalObj = parseUnifiedQualityEvaluation(
    JSON.stringify({
      overallStatus: 'needs_repair',
      knowledgeGraph: { status: 'pass', issues: [] },
      studyGuide: {
        status: 'needs_repair',
        issues: [{ targetType: 'sg_section', targetId: '0', severity: 'high', issue: 'Kurang jelas', suggestedRepair: 'Perjelas' }],
      },
      crossArtifact: { status: 'pass', issues: [] },
      repairPlan: [{ targetType: 'sg_section', targetId: '0', priority: 1, instruction: 'Perjelas' }],
      summary: 'Perlu perbaikan terarah.',
    }),
    sections.length,
    new Set(kg.nodes.map((n) => n.id)),
    local
  );

  // Structural repair pass WITHOUT semantic verification => reconciled + semanticStatus: 'pending' (NOT 'passed'!)
  const summaryPending = mapUnifiedEvaluationToStudyGuideAuditSummary({
    evaluation: evalObj,
    repairedIndices: [0],
    postRepairVerified: true,
    evaluatorModelId: 'gemini-3.5-flash',
    evaluatorSlotIndex: 1,
  });
  assert.equal(summaryPending.overallStatus, 'reconciled');
  assert.equal(summaryPending.structuralStatus, 'passed');
  assert.equal(summaryPending.semanticStatus, 'pending');

  // Targeted semantic verification without agent => honestly returns 'unavailable'
  const semUnavailable = await runTargetedSemanticVerification({
    sourceExcerpt: 'Turunan fungsi adalah limit selisih bagi.',
    sections,
    repairedSectionIndices: [0],
    language: 'id',
  });
  assert.equal(semUnavailable.semanticStatus, 'unavailable');

  // Targeted semantic verification with bad JSON => honestly returns 'unavailable'
  const semBadJson = await runTargetedSemanticVerification({
    sourceExcerpt: 'Turunan fungsi adalah limit selisih bagi.',
    sections,
    repairedSectionIndices: [0],
    language: 'id',
    callAgent: async () => ({ content: 'NOT JSON', modelId: 'm', usedSlotIndex: 1 }),
  });
  assert.equal(semBadJson.semanticStatus, 'unavailable');

  // Stratified graph sample covers tail nodes and marks isPartial when capped
  const manyNodes = Array.from({ length: 180 }, (_, i) => ({
    ...kg.nodes[1],
    id: `sg_n_${i}`,
    label: `Simpul ${i}`,
  }));
  const sampled = buildStratifiedGraphSample({ ...kg, nodes: manyNodes, edges: [] }, { maxNodes: 30, priorityNodeIds: ['sg_n_179'] });
  assert.equal(sampled.coverage.isPartial, true);
  assert.equal(sampled.coverage.totalNodes, 180);
  assert.ok(sampled.nodes.some((n) => n.id === 'sg_n_179'));
});

// ============================================================================
// GATE 5: Production Metrics, Simulation vs Live Benchmark Guards
// ============================================================================

test('V3.1 Gate 5: Production metrics separate cache/attempts/actual tokens without leaking secrets; live benchmark is strictly opt-in', async () => {
  resetProductionMetrics();
  recordCacheEvent(true);
  recordProviderRequestMetric({
    modelId: 'gemini-3.5-flash',
    slotId: 'slot-1',
    projectId: 'AIzaSecretShouldBeRedacted12345',
    operation: 'knowledge_graph',
    attempt: 1,
    isRetry: false,
    durationMs: 250,
    ok: false,
    statusCode: 429,
    errorCode: 'rpm_limit',
    estimatedInputTokens: 1200,
    coordinationMode: 'coordinated',
  });
  recordProviderRequestMetric({
    modelId: 'gemini-3.5-flash',
    slotId: 'slot-1',
    projectId: 'proj-safe',
    operation: 'knowledge_graph',
    attempt: 2,
    isRetry: true,
    durationMs: 420,
    ok: true,
    statusCode: 200,
    estimatedInputTokens: 1200,
    actualInputTokens: 1050,
    actualOutputTokens: 310,
    coordinationMode: 'coordinated',
  });

  const snap = getProductionMetricsSnapshot();
  assert.equal(snap.cacheHits, 1);
  assert.equal(snap.actualProviderRequests, 2);
  assert.equal(snap.requestAttempts, 2);
  assert.equal(snap.retries, 1);
  assert.equal(snap.failures, 1);
  assert.equal(snap.actualInputTokens, 1050);
  assert.equal(snap.actualOutputTokens, 310);
  assert.equal(snap.estimatedInputTokens, 2400);
  assert.equal(JSON.stringify(snap).includes('AIzaSecretShouldBeRedacted12345'), false);

  // Simulation benchmark stays clearly labelled
  assert.equal(SIMULATION_BENCHMARK_KIND, 'simulation');
  const simReports = await runSimulationBenchmark();
  assert.ok(simReports.length >= 6);

  // Live benchmark refuses to execute without explicit opt-in confirmation
  const dummySet = { id: 's1' } as StudySet;
  await assert.rejects(
    () =>
      runLivePipelineBenchmark({
        confirmLiveApiCalls: false,
        studySet: dummySet,
        modelId: 'gemini-3.5-flash',
        runKnowledgeGraph: async () => makeRichKg(),
        runStudyGuide: async () => ({ overview: '', sections: [], checklist: [], generatedAt: 0 }),
        readMetrics: () => ({
          actualProviderRequests: 0,
          requestAttempts: 0,
          retries: 0,
          cacheHits: 0,
          cacheMisses: 0,
          actualInputTokens: 0,
          actualOutputTokens: 0,
          actualThinkingTokens: 0,
          estimatedInputTokens: 0,
        }),
      }),
    /confirmLiveApiCalls/
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { runPipelineBenchmark } from '../src/utils/pipelineBenchmark.ts';

/**
 * Instrumented OFFLINE mocked-provider benchmark across 6 scenarios
 * (short, medium, long, dense_conceptual, repeated, slightly_modified).
 * NOTE: Live upstream Gemini API latency/cost/quota savings are NOT measured here.
 */
test('instrumented benchmark verifies Adaptive Hybrid V3 across 6 scenarios vs V2 baseline', async () => {
  const reports = await runPipelineBenchmark();
  assert.equal(reports.length, 6);

  const byId = new Map(reports.map((r) => [r.scenario, r]));
  const shortRep = byId.get('short')!;
  const mediumRep = byId.get('medium')!;
  const longRep = byId.get('long')!;
  const denseRep = byId.get('dense_conceptual')!;
  const repeatedRep = byId.get('repeated')!;
  const modifiedRep = byId.get('slightly_modified')!;

  // Short doc uses batch_first and beats V2 baseline
  assert.equal(shortRep.runs.adaptive_hybrid_v3.kgStrategySelected, 'batch_first');
  assert.ok(shortRep.runs.adaptive_hybrid_v3.requests < shortRep.runs.v2_baseline.requests);

  // Medium doc uses structured_segment and verifies repair honestly
  assert.equal(mediumRep.runs.adaptive_hybrid_v3.kgStrategySelected, 'structured_segment');
  assert.equal(mediumRep.runs.adaptive_hybrid_v3.postRepairStatus, 'reconciled');
  assert.ok(mediumRep.runs.adaptive_hybrid_v3.requests < mediumRep.runs.v2_baseline.requests);

  // Long doc uses hierarchical_map_reduce cleanly with zero broken edges/cycles
  assert.equal(longRep.runs.adaptive_hybrid_v3.kgStrategySelected, 'hierarchical_map_reduce');
  assert.equal(longRep.runs.adaptive_hybrid_v3.kgBrokenEdgeRate, 0);
  assert.equal(longRep.runs.adaptive_hybrid_v3.kgCycleCount, 0);

  // Dense conceptual doc triggers conditional conflict resolution and eliminates contradiction cycle
  assert.equal(denseRep.runs.adaptive_hybrid_v3.conflictPassTriggered, true);
  assert.equal(denseRep.runs.adaptive_hybrid_v3.kgCycleCount, 0);

  // Repeated doc hits full cache with 0 LLM requests
  assert.equal(repeatedRep.runs.adaptive_hybrid_v3.requests, 0);
  assert.equal(repeatedRep.runs.adaptive_hybrid_v3.postRepairStatus, 'cache_hit');

  // Slightly modified doc reuses unchanged KG chunk caches instead of re-extracting every chunk
  assert.ok(modifiedRep.runs.adaptive_hybrid_v3.cacheHits >= 1);
  assert.ok(modifiedRep.runs.adaptive_hybrid_v3.requests < modifiedRep.runs.v2_baseline.requests);

  // Print deterministic summary for inspection
  console.log(
    JSON.stringify(
      reports.map((r) => ({
        scenario: r.scenario,
        sourceChars: r.sourceChars,
        v2Reqs: r.runs.v2_baseline.requests,
        batchFirstReqs: r.runs.batch_first.requests,
        v3Reqs: r.runs.adaptive_hybrid_v3.requests,
        v3CacheHits: r.runs.adaptive_hybrid_v3.cacheHits,
        v3Strategy: r.runs.adaptive_hybrid_v3.kgStrategySelected,
        v3ConflictPass: r.runs.adaptive_hybrid_v3.conflictPassTriggered,
        v3Status: r.runs.adaptive_hybrid_v3.postRepairStatus,
        deltaVsV2Pct: r.v3VsV2RequestDeltaPct,
      })),
      null,
      2
    )
  );
});

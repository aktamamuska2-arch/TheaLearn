import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ApiKeySlot } from '../src/types.ts';
import {
  extractNormalizedUsage,
  getNextPacificResetTimestamp,
  getPacificDateKey,
  getPacificQuotaWindowInfo,
} from '../src/utils/geminiQuotaTime.ts';
import {
  clearAllGeminiRouterState,
  detectProjectMappingWarnings,
  estimateInputTokensOnly,
  getGeminiBucketSnapshot,
  getGeminiPoolSnapshot,
  getGeminiTelemetrySummary,
  isModelAvailableForSlot,
  makeBucketKey,
  markProjectModelUnavailable,
  normalizeProjectId,
  planGeminiAttempts,
  recordGeminiRequestTrace,
  reserveGeminiBucket,
  setProjectModelCapabilities,
} from '../src/utils/geminiSmartRouter.ts';
import { ServerQuotaLedger } from '../server/quotaLedger.ts';

function makeSlot(slotIndex: number, apiKey: string, projectId?: string): ApiKeySlot {
  return {
    slotIndex,
    label: `Slot ${slotIndex}`,
    apiKey,
    provider: 'gemini',
    status: 'ready',
    requestCount: 0,
    ...(projectId ? { projectId } : {}),
  };
}

test('normalizeProjectId rejects accidentally pasted API key prefixes', () => {
  assert.equal(normalizeProjectId('proj-alpha-1'), 'proj-alpha-1');
  assert.equal(normalizeProjectId('AIzaSyFakeKey123456'), '');
  assert.equal(normalizeProjectId('AQ.Ab8RN6FakeKey'), '');
  assert.equal(normalizeProjectId('sk-1234567890'), '');
  assert.equal(normalizeProjectId('gsk_1234567890'), '');
  assert.equal(normalizeProjectId(''), '');
});

test('shared projectId shares one quota bucket and deduplicates combined capacity', () => {
  clearAllGeminiRouterState();
  const slotA = makeSlot(1, 'AQ.keyA_111111', 'shared-proj');
  const slotB = makeSlot(2, 'AQ.keyB_222222', 'shared-proj');
  const slotC = makeSlot(3, 'AQ.keyC_333333', 'distinct-proj');

  assert.equal(makeBucketKey(slotA, 'gemini-3.5-flash'), makeBucketKey(slotB, 'gemini-3.5-flash'));
  assert.notEqual(makeBucketKey(slotA, 'gemini-3.5-flash'), makeBucketKey(slotC, 'gemini-3.5-flash'));

  const now = Date.UTC(2026, 6, 15, 18, 0, 0);
  const leaseA = reserveGeminiBucket(slotA, 'gemini-3.5-flash', 200, now);
  assert.equal(leaseA.ok, true);
  if (leaseA.ok) {
    leaseA.markDispatched(now);
    leaseA.settle('success', { inputActual: 210, outputActual: 90, metadataSource: 'provider' }, now);
  }

  const snapB = getGeminiBucketSnapshot(slotB, 'gemini-3.5-flash', now);
  assert.equal(snapB.rpdUsed, 1, 'slot B must see usage dispatched via slot A in the same project');
  assert.equal(snapB.inputTpmActual, 210);
  assert.equal(snapB.outputTpmActual, 90);

  const pool = getGeminiPoolSnapshot([slotA, slotB, slotC], now);
  assert.equal(pool.activeAccounts, 3);
  assert.equal(pool.distinctProjects, 2);
  assert.equal(pool.sharedProjects.length, 1);
  assert.deepEqual(pool.sharedProjects[0].slotIndices, [1, 2]);
  assert.equal(pool.unassignedSlots.length, 0);

  const warnings = detectProjectMappingWarnings([slotA, slotB, makeSlot(4, 'AQ.keyD_444444')]);
  assert.deepEqual(warnings.unassignedSlots, [4]);
});

test('request lifecycle separates reserved, aborted_before_dispatch, dispatched, and uncertain', () => {
  clearAllGeminiRouterState();
  const slot = makeSlot(1, 'AQ.lifecycle_key', 'proj-life');
  const now = Date.UTC(2026, 6, 15, 19, 0, 0);

  // Abort before dispatch must NOT charge dispatchedCount or rpdUsed
  const abortedLease = reserveGeminiBucket(slot, 'gemini-3.6-flash', 300, now);
  assert.equal(abortedLease.ok, true);
  if (abortedLease.ok) {
    abortedLease.settle('aborted_before_dispatch', undefined, now);
  }
  let snap = getGeminiBucketSnapshot(slot, 'gemini-3.6-flash', now);
  assert.equal(snap.rpdUsed, 0);
  assert.equal(snap.lifecycle.dispatched, 0);
  assert.equal(snap.lifecycle.aborted, 1);

  // Timeout after dispatch marks uncertain and KEEPS dispatchedCount / rpdUsed
  const uncertainLease = reserveGeminiBucket(slot, 'gemini-3.6-flash', 300, now + 100);
  assert.equal(uncertainLease.ok, true);
  if (uncertainLease.ok) {
    uncertainLease.markDispatched(now + 100);
    uncertainLease.settle('uncertain', undefined, now + 150);
  }
  snap = getGeminiBucketSnapshot(slot, 'gemini-3.6-flash', now + 200);
  assert.equal(snap.rpdUsed, 1);
  assert.equal(snap.lifecycle.dispatched, 1);
  assert.equal(snap.lifecycle.uncertain, 1);
});

test('parallel reservation lock prevents exceeding RPM limit before dispatch', () => {
  clearAllGeminiRouterState();
  const slot = makeSlot(1, 'AQ.rpm_lock_key', 'proj-lock');
  const now = Date.UTC(2026, 6, 15, 20, 0, 0);

  // gemini-helium has RPM = 5; reserve 5 leases in parallel without dispatching
  const acquired: Array<Extract<ReturnType<typeof reserveGeminiBucket>, { ok: true }>> = [];
  for (let i = 0; i < 6; i++) {
    const res = reserveGeminiBucket(slot, 'gemini-helium', 100, now);
    if (res.ok) acquired.push(res);
  }
  assert.equal(acquired.length, 5, '6th concurrent reservation must be blocked by RPM lock');
  // Releasing 1 before dispatch frees the slot immediately
  acquired[0].settle('aborted_before_dispatch');
  const sixth = reserveGeminiBucket(slot, 'gemini-helium', 100, now);
  assert.equal(sixth.ok, true);
  if (sixth.ok) sixth.release();
  acquired.slice(1).forEach((l) => l.release());
});

test('America/Los_Angeles quota reset handles PST, PDT, spring-forward, and fall-back DST', () => {
  // Winter PST (UTC-8): 2026-01-15T07:30Z is 2026-01-14 23:30 PST
  const winterBefore = Date.UTC(2026, 0, 15, 7, 30, 0);
  const winterAfter = Date.UTC(2026, 0, 15, 8, 5, 0);
  assert.equal(getPacificDateKey(winterBefore), '2026-01-14');
  assert.equal(getPacificDateKey(winterAfter), '2026-01-15');
  assert.equal(getNextPacificResetTimestamp(winterBefore), Date.UTC(2026, 0, 15, 8, 0, 0));

  // Summer PDT (UTC-7): 2026-07-15T06:30Z is 2026-07-14 23:30 PDT
  const summerBefore = Date.UTC(2026, 6, 15, 6, 30, 0);
  const summerAfter = Date.UTC(2026, 6, 15, 7, 5, 0);
  assert.equal(getPacificDateKey(summerBefore), '2026-07-14');
  assert.equal(getPacificDateKey(summerAfter), '2026-07-15');
  assert.equal(getNextPacificResetTimestamp(summerBefore), Date.UTC(2026, 6, 15, 7, 0, 0));

  // Spring forward 2026-03-08 (23-hour day in America/Los_Angeles: 08:00Z -> 07:00Z)
  const springStart = Date.UTC(2026, 2, 8, 12, 0, 0);
  const springReset = getNextPacificResetTimestamp(springStart);
  assert.equal(getPacificDateKey(springReset - 1000), '2026-03-08');
  assert.equal(getPacificDateKey(springReset), '2026-03-09');
  assert.equal(springReset, Date.UTC(2026, 2, 9, 7, 0, 0));

  // Fall back 2026-11-01 (25-hour day in America/Los_Angeles: 07:00Z -> 08:00Z)
  const fallStart = Date.UTC(2026, 10, 1, 12, 0, 0);
  const fallReset = getNextPacificResetTimestamp(fallStart);
  assert.equal(getPacificDateKey(fallReset - 1000), '2026-11-01');
  assert.equal(getPacificDateKey(fallReset), '2026-11-02');
  assert.equal(fallReset, Date.UTC(2026, 10, 2, 8, 0, 0));

  const info = getPacificQuotaWindowInfo(summerBefore);
  assert.equal(info.timezone, 'America/Los_Angeles');
  assert.ok(info.remainingMs > 0);
});

test('extractNormalizedUsage reconciles Interactions API, GenerateContent, and OpenAI formats', () => {
  const interactions = extractNormalizedUsage({
    total_input_tokens: 1200,
    total_output_tokens: 450,
    total_thought_tokens: 300,
    total_cached_tokens: 100,
    total_tokens: 1950,
  }, 900);
  assert.equal(interactions.metadataSource, 'provider');
  assert.equal(interactions.inputActual, 1200);
  assert.equal(interactions.outputActual, 450);
  assert.equal(interactions.thinkingActual, 300);
  assert.equal(interactions.cachedInputActual, 100);
  assert.equal(interactions.inputEstimated, 900);

  const genContent = extractNormalizedUsage({
    promptTokenCount: 500,
    candidatesTokenCount: 200,
    thoughtsTokenCount: 80,
    cachedContentTokenCount: 50,
    totalTokenCount: 780,
  });
  assert.equal(genContent.metadataSource, 'provider');
  assert.equal(genContent.inputActual, 500);
  assert.equal(genContent.outputActual, 200);
  assert.equal(genContent.thinkingActual, 80);

  const estOnly = extractNormalizedUsage(undefined, 420);
  assert.equal(estOnly.metadataSource, 'estimated');
  assert.equal(estOnly.inputEstimated, 420);
  assert.equal(estOnly.inputActual, undefined);

  const inputToks = estimateInputTokensOnly([{ role: 'user', content: 'a'.repeat(400) }]);
  assert.ok(inputToks >= 90 && inputToks <= 130, 'estimateInputTokensOnly must not inflate with maxTokens');
});

test('per-project capability registry skips unavailable models without affecting other projects', () => {
  clearAllGeminiRouterState();
  const slotA = makeSlot(1, 'AQ.capA', 'proj-cap-a');
  const slotB = makeSlot(2, 'AQ.capB', 'proj-cap-b');

  markProjectModelUnavailable(slotA, 'gemini-helium', '404 model not found');
  assert.equal(isModelAvailableForSlot(slotA, 'gemini-helium').available, false);
  assert.equal(isModelAvailableForSlot(slotB, 'gemini-helium').available, true);

  setProjectModelCapabilities(slotB, ['gemini-3.5-flash', 'gemini-3.1-flash-lite']);
  assert.equal(isModelAvailableForSlot(slotB, 'gemini-3.5-flash').available, true);

  const plan = planGeminiAttempts({
    geminiSlots: [slotA, slotB],
    preferredSlotIndex: 1,
    taskTier: 'high',
    maxAttempts: 4,
  });
  assert.ok(!plan.attempts.some((a) => a.slot.slotIndex === 1 && a.modelId === 'gemini-helium'));
  assert.ok(plan.attempts.length <= 4);
});

test('telemetry records operation metrics cleanly without raw API keys', () => {
  clearAllGeminiRouterState();
  recordGeminiRequestTrace({
    operationId: 'op_test_1',
    requestId: 'req_1',
    artifactType: 'study_guide',
    projectId: 'proj-tel',
    slotIndex: 1,
    modelId: 'gemini-3.5-flash',
    attemptNumber: 1,
    startedAt: 1000,
    latencyMs: 550,
    status: 'success',
    tokenUsage: { inputEstimated: 200, inputActual: 220, outputActual: 180, metadataSource: 'provider' },
  });
  const summary = getGeminiTelemetrySummary();
  assert.equal(summary.totalSucceeded, 1);
  assert.equal(summary.providerUsageCount, 1);
  assert.equal(summary.inputActual, 220);
  assert.equal(summary.outputActual, 180);
  assert.equal(summary.operations[0].artifactType, 'study_guide');
  assert.ok(!JSON.stringify(summary).includes('AQ.'));
});

test('ServerQuotaLedger persists atomically, recovers corrupt JSON, and redacts secrets', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thealearn-ledger-'));
  const ledgerFile = path.join(tmpDir, 'quota.json');
  try {
    const ledger1 = new ServerQuotaLedger(ledgerFile);
    const now = Date.now();
    const res = await ledger1.reserve({
      bucketKey: 'project:p1::gemini-3.5-flash',
      projectId: 'p1',
      modelId: 'gemini-3.5-flash',
      inputEstimated: 250,
      nowMs: now,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      await ledger1.dispatch({
        bucketKey: 'project:p1::gemini-3.5-flash',
        projectId: 'p1',
        modelId: 'gemini-3.5-flash',
        leaseId: res.leaseId,
        inputEstimated: 250,
        nowMs: now + 10,
      });
      await ledger1.settle({
        bucketKey: 'project:p1::gemini-3.5-flash',
        projectId: 'p1',
        modelId: 'gemini-3.5-flash',
        leaseId: res.leaseId,
        outcome: 'failed',
        errorMsg: 'leak test AQ.SuperSecretKey123456789 failed',
        nowMs: now + 50,
      });
    }

    // Simulate backend restart
    const ledger2 = new ServerQuotaLedger(ledgerFile);
    const state = await ledger2.getState(now + 100);
    const bucket = state.buckets['project:p1::gemini-3.5-flash'];
    assert.ok(bucket);
    assert.equal(bucket.dispatchedCount, 1);
    assert.equal(bucket.failedCount, 1);
    assert.ok(!JSON.stringify(state).includes('AQ.SuperSecretKey123456789'));
    assert.ok((bucket.lastError || '').includes('[redacted]'));

    // Simulate corrupt JSON recovery
    fs.writeFileSync(ledgerFile, '{broken-json', 'utf-8');
    const ledger3 = new ServerQuotaLedger(ledgerFile);
    const recovered = await ledger3.getState(now + 200);
    assert.ok(recovered.corruptRecoveryWarning);
    assert.deepEqual(recovered.buckets, {});
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

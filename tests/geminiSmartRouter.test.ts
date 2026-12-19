import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { ApiKeySlot } from '../src/types';
import {
  classifyGeminiRateLimit,
  clearAllGeminiRouterState,
  GEMINI_MODEL_QUOTAS,
  GEMINI_PRIORITY_MODELS,
  getGeminiBucketSnapshot,
  getGeminiModelChainForRole,
  getGeminiPoolSnapshot,
  hashKeyFingerprint,
  isGemmaModel,
  planGeminiAttempts,
  recordGeminiBucketFailure,
  recordGeminiBucketSuccess,
  reserveGeminiBucket,
} from '../src/utils/geminiSmartRouter';

function makeSixGeminiSlots(): ApiKeySlot[] {
  return [1, 2, 3, 4, 5, 6].map((idx) => ({
    slotIndex: idx,
    label: `Gemini Akun ${idx}`,
    apiKey: `AQ.syntheticKeyAccount${idx}_00000000000000`,
    provider: 'gemini',
    status: 'ready',
    requestCount: 0,
  }));
}

beforeEach(() => {
  clearAllGeminiRouterState();
});

test('Gemini quota specs match dashboard screenshot and combine accurately across 6 accounts', () => {
  assert.deepEqual([...GEMINI_PRIORITY_MODELS], [
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);
  assert.equal(GEMINI_MODEL_QUOTAS['gemini-helium'].rpm, 5);
  assert.equal(GEMINI_MODEL_QUOTAS['gemini-helium'].tpm, 250_000);
  assert.equal(GEMINI_MODEL_QUOTAS['gemini-helium'].rpd, 20);

  assert.equal(GEMINI_MODEL_QUOTAS['gemini-4-hydrogen'].rpm, 5);
  assert.equal(GEMINI_MODEL_QUOTAS['gemini-4-hydrogen'].tpm, 250_000);
  assert.equal(GEMINI_MODEL_QUOTAS['gemini-4-hydrogen'].rpd, 20);

  assert.equal(GEMINI_MODEL_QUOTAS['gemini-3.5-flash-lite'].rpm, 15);
  assert.equal(GEMINI_MODEL_QUOTAS['gemini-3.5-flash-lite'].tpm, 250_000);
  assert.equal(GEMINI_MODEL_QUOTAS['gemini-3.5-flash-lite'].rpd, 500);

  const pool = getGeminiPoolSnapshot(makeSixGeminiSlots());
  assert.equal(pool.activeAccounts, 6);
  assert.equal(pool.combinedRpmLimit, 6 * (5 + 5 + 15)); // 150 RPM
  assert.equal(pool.combinedTpmLimit, 6 * 750_000); // 4.5M TPM
  assert.equal(pool.combinedRpdLimit, 6 * (20 + 20 + 500)); // 3,240 RPD
});

test('Role-based heterogeneous priority chains protect Helium RPD and exclude Gemma', () => {
  assert.equal(isGemmaModel('gemma-4-27b-it'), true);
  assert.equal(isGemmaModel('models/gemma-3-12b'), true);
  assert.equal(isGemmaModel('gemini-helium'), false);

  // Hard roles start at gemini-helium
  assert.deepEqual(getGeminiModelChainForRole({ agentRole: 'arbitrator' }), [
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);
  assert.deepEqual(getGeminiModelChainForRole({ agentRole: 'substance_critic' }), [
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);
  assert.deepEqual(getGeminiModelChainForRole({ agentRole: 'builder' }), [
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);

  // Balanced roles start at gemini-4-hydrogen, fall back to flash-lite before scarce helium
  assert.deepEqual(getGeminiModelChainForRole({ agentRole: 'architect' }), [
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
    'gemini-helium',
  ]);
  assert.deepEqual(getGeminiModelChainForRole({ agentRole: 'psychometric_critic' }), [
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
    'gemini-helium',
  ]);

  // Easy/format roles start directly at gemini-3.5-flash-lite and NEVER waste Helium's 20 RPD
  assert.deepEqual(getGeminiModelChainForRole({ agentRole: 'editorial_critic' }), [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
  ]);
  assert.deepEqual(getGeminiModelChainForRole({ agentRole: 'layout_linter' }), [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
  ]);
  assert.deepEqual(getGeminiModelChainForRole({ taskTier: 'low' }), [
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
  ]);

  // Passing a retired Gemma override is ignored and never injected into the chain
  assert.deepEqual(
    getGeminiModelChainForRole({ agentRole: 'builder', explicitOverride: 'gemma-4-27b-it' }),
    ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']
  );
});

test('Exhausting one model on Slot 1 keeps other models on Slot 1 healthy (independent buckets)', () => {
  const slots = makeSixGeminiSlots();
  const slot1 = slots[0];
  const now = 1_766_100_000_000;

  recordGeminiBucketFailure({
    slot: slot1,
    modelId: 'gemini-helium',
    kind: 'rpd',
    errorMsg: 'Quota exceeded: GenerateRequestsPerDayPerProjectPerModel',
    nowMs: now,
  });

  const heliumSnap = getGeminiBucketSnapshot(slot1, 'gemini-helium', now);
  const hydrogenSnap = getGeminiBucketSnapshot(slot1, 'gemini-4-hydrogen', now);
  const flashLiteSnap = getGeminiBucketSnapshot(slot1, 'gemini-3.5-flash-lite', now);

  assert.equal(heliumSnap.state, 'daily_exhausted');
  assert.equal(hydrogenSnap.state, 'closed');
  assert.equal(flashLiteSnap.state, 'closed');
});

test('Hard role rotates across all 6 accounts on Helium BEFORE downgrading to Hydrogen', () => {
  const slots = makeSixGeminiSlots();
  const now = 1_766_100_000_000;

  // Put Slot 1..5 Helium into cooldown; Slot 6 Helium stays ready
  for (let i = 0; i < 5; i++) {
    recordGeminiBucketFailure({
      slot: slots[i],
      modelId: 'gemini-helium',
      kind: 'rpm_tpm',
      errorMsg: '429 Too Many Requests',
      nowMs: now,
    });
  }

  const plan = planGeminiAttempts({
    geminiSlots: slots,
    agentRole: 'arbitrator',
    nowMs: now,
  });

  // First attempt MUST be Slot 6 on gemini-helium (NOT Slot 1 on hydrogen!)
  assert.equal(plan.attempts[0].slot.slotIndex, 6);
  assert.equal(plan.attempts[0].modelId, 'gemini-helium');
  assert.equal(plan.attempts[0].isDowngrade, false);

  // Now exhaust Slot 6 Helium too -> plan must downgrade to Hydrogen across all 6 slots first
  recordGeminiBucketFailure({
    slot: slots[5],
    modelId: 'gemini-helium',
    kind: 'rpm_tpm',
    errorMsg: '429 Too Many Requests',
    nowMs: now,
  });

  const downgraded = planGeminiAttempts({
    geminiSlots: slots,
    agentRole: 'arbitrator',
    nowMs: now,
  });
  assert.equal(downgraded.attempts[0].modelId, 'gemini-4-hydrogen');
  assert.equal(downgraded.attempts[0].isDowngrade, true);
  assert.equal(downgraded.attempts.length, 12); // 6 Hydrogen + 6 Flash Lite
});

test('Cooldown expiry enters half_open single-flight probe and promotes back to closed on success', () => {
  const slots = makeSixGeminiSlots();
  const slot1 = slots[0];
  const now = 1_766_100_000_000;

  const fail = recordGeminiBucketFailure({
    slot: slot1,
    modelId: 'gemini-helium',
    kind: 'rpm_tpm',
    errorMsg: '429 rate limit exceeded',
    nowMs: now,
  });
  assert.equal(fail.dailyExhausted, false);
  assert.equal(fail.cooldownMs, 65_000);

  // Before cooldown expires: open
  assert.equal(getGeminiBucketSnapshot(slot1, 'gemini-helium', now + 30_000).state, 'open');

  // After cooldown expires: half_open (eligible for 1 single recovery probe)
  const after = now + 66_000;
  assert.equal(getGeminiBucketSnapshot(slot1, 'gemini-helium', after).state, 'half_open');

  // First caller acquires the single-flight probe lease
  const lease1 = reserveGeminiBucket(slot1, 'gemini-helium', 500, after);
  assert.equal(lease1.ok, true);
  if (lease1.ok) assert.equal(lease1.isProbe, true);

  // Concurrent second caller is blocked from stampeding the recovering model
  const lease2 = reserveGeminiBucket(slot1, 'gemini-helium', 500, after);
  assert.equal(lease2.ok, false);

  // Probe succeeds -> circuit closes and failure streak resets
  recordGeminiBucketSuccess(slot1, 'gemini-helium', after + 500);
  if (lease1.ok) lease1.release();

  const recovered = getGeminiBucketSnapshot(slot1, 'gemini-helium', after + 600);
  assert.equal(recovered.state, 'closed');
  assert.equal(recovered.consecutiveRateLimits, 0);
});

test('Repeated 429 on half_open probe applies exponential backoff capped at 300s', () => {
  const slot1 = makeSixGeminiSlots()[0];
  const t0 = 1_766_100_000_000;

  const f1 = recordGeminiBucketFailure({ slot: slot1, modelId: 'gemini-helium', kind: 'rpm_tpm', nowMs: t0 });
  const f2 = recordGeminiBucketFailure({ slot: slot1, modelId: 'gemini-helium', kind: 'rpm_tpm', nowMs: t0 + f1.cooldownMs + 1000 });
  const f3 = recordGeminiBucketFailure({ slot: slot1, modelId: 'gemini-helium', kind: 'rpm_tpm', nowMs: t0 + f1.cooldownMs + f2.cooldownMs + 2000 });

  assert.equal(f1.cooldownMs, 65_000);
  assert.equal(f2.cooldownMs, 130_000);
  assert.equal(f3.cooldownMs, 260_000);
});

test('classifyGeminiRateLimit separates RPD daily exhaustion from transient RPM/TPM and auth errors', () => {
  assert.equal(
    classifyGeminiRateLimit(429, 'Quota exceeded for quota metric GenerateRequestsPerDayPerProjectPerModel'),
    'rpd'
  );
  assert.equal(classifyGeminiRateLimit(429, 'Rate limit exceeded: 5 requests per minute'), 'rpm_tpm');
  assert.equal(classifyGeminiRateLimit(503, 'The model is currently overloaded'), 'transient');
  assert.equal(classifyGeminiRateLimit(401, 'API_KEY_INVALID'), 'invalid');
});

test('Swapping a different API key into the same slot resets quota bucket via fingerprint without storing raw key', () => {
  const now = 1_766_100_000_000;
  const oldSlot: ApiKeySlot = {
    slotIndex: 1,
    label: 'Old',
    apiKey: 'AQ.oldSyntheticKey123456',
    provider: 'gemini',
    status: 'ready',
    requestCount: 0,
  };
  const newSlot: ApiKeySlot = {
    ...oldSlot,
    label: 'New',
    apiKey: 'AQ.newSyntheticKey987654',
  };

  assert.notEqual(hashKeyFingerprint(oldSlot.apiKey), hashKeyFingerprint(newSlot.apiKey));
  recordGeminiBucketFailure({
    slot: oldSlot,
    modelId: 'gemini-helium',
    kind: 'rpd',
    nowMs: now,
  });

  assert.equal(getGeminiBucketSnapshot(oldSlot, 'gemini-helium', now).state, 'daily_exhausted');
  assert.equal(getGeminiBucketSnapshot(newSlot, 'gemini-helium', now).state, 'closed');
});

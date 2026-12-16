import test from 'node:test';
import assert from 'node:assert/strict';
import type { ApiKeySlot } from '../src/types';
import {
  areCustomRateLimitsEqual,
  clearAllCustomRateLimiterState,
  computeEffectivePacing,
  CUSTOM_RATE_DAILY_STORAGE_KEY,
  formatCustomRateBlockMessage,
  formatCustomRateLimitsSummary,
  getCustomRateBucketKey,
  getCustomSlotRateSnapshot,
  getLocalDateKey,
  hasActiveCustomRateLimits,
  isCustomSlotDailyExhausted,
  pickPrimaryWaitableBlock,
  resetCustomRateDailyUsage,
  sanitizeCustomRateLimits,
  tryAcquireCustomSlotLimit,
  waitForCustomRateAvailability,
} from '../src/utils/customRateLimiter';
import { syncCustomConfigToSlots } from '../src/utils/customProvider';

function makeSlot(overrides: Partial<ApiKeySlot> = {}): ApiKeySlot {
  return {
    slotIndex: 1,
    label: 'Key 1',
    apiKey: 'sk-test-1',
    provider: 'custom',
    customBaseUrl: 'https://api.example.com/v1',
    customApiFormat: 'openai',
    customModel: 'gpt-4o-mini',
    status: 'ready',
    requestCount: 0,
    ...overrides,
  };
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test('default and empty custom rate limits are sanitized to undefined and completely ignored', () => {
  clearAllCustomRateLimiterState();

  assert.equal(sanitizeCustomRateLimits(undefined), undefined);
  assert.equal(sanitizeCustomRateLimits(null), undefined);
  assert.equal(sanitizeCustomRateLimits({}), undefined);
  assert.equal(sanitizeCustomRateLimits({ scope: 'shared' }), undefined);
  assert.equal(
    sanitizeCustomRateLimits({ requestsPerMinute: 0, requestsPerDay: -5, maxConcurrent: NaN }),
    undefined
  );
  assert.equal(hasActiveCustomRateLimits(undefined), false);
  assert.equal(hasActiveCustomRateLimits({ scope: 'per_slot' }), false);

  const slot = makeSlot({ customRateLimits: undefined });
  for (let i = 0; i < 50; i++) {
    const res = tryAcquireCustomSlotLimit(slot, 1_000);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.enforced, false);
    }
  }
  assert.equal(getCustomSlotRateSnapshot(slot, 1_000).enforced, false);

  // Non-custom providers always ignore customRateLimits
  const groqSlot = makeSlot({ provider: 'groq', customRateLimits: { requestsPerMinute: 1 } });
  const groqRes = tryAcquireCustomSlotLimit(groqSlot, 1_000);
  assert.equal(groqRes.ok, true);
  if (groqRes.ok) assert.equal(groqRes.enforced, false);
});

test('sanitizeCustomRateLimits clamps extreme values and compares equality cleanly', () => {
  const clean = sanitizeCustomRateLimits({
    requestsPerMinute: 99_999,
    requestsPerDay: 9_999_999,
    maxConcurrent: 500,
    minDelayMs: 25,
    scope: 'shared',
  });
  assert.deepEqual(clean, {
    requestsPerMinute: 10_000,
    requestsPerDay: 1_000_000,
    maxConcurrent: 100,
    minDelayMs: 100,
    scope: 'shared',
  });
  assert.equal(areCustomRateLimitsEqual({ requestsPerMinute: 5 }, { requestsPerMinute: 5, scope: 'per_slot' }), true);
  assert.equal(areCustomRateLimitsEqual({ requestsPerMinute: 5 }, { requestsPerMinute: 5, scope: 'shared' }), false);
  assert.equal(areCustomRateLimitsEqual(undefined, {}), true);
});

test('requestsPerMinute enforces a 60-second sliding window with accurate retryAfterMs', () => {
  clearAllCustomRateLimiterState();
  const slot = makeSlot({ customRateLimits: { requestsPerMinute: 2 } });

  const r1 = tryAcquireCustomSlotLimit(slot, 10_000);
  assert.equal(r1.ok, true);
  if (r1.ok) r1.release();

  const r2 = tryAcquireCustomSlotLimit(slot, 25_000);
  assert.equal(r2.ok, true);
  if (r2.ok) r2.release();

  const r3 = tryAcquireCustomSlotLimit(slot, 30_000);
  assert.equal(r3.ok, false);
  if (!r3.ok) {
    assert.equal(r3.block.reason, 'rpm');
    assert.equal(r3.block.used, 2);
    assert.equal(r3.block.limit, 2);
    assert.equal(r3.block.retryAfterMs, 40_000);
  }

  // After oldest (10_000) exits 60s window at 70_000
  const r4 = tryAcquireCustomSlotLimit(slot, 70_000);
  assert.equal(r4.ok, true);
  if (r4.ok) r4.release();
});

test('minDelayMs blocks rapid back-to-back calls and allows once elapsed', () => {
  clearAllCustomRateLimiterState();
  const slot = makeSlot({ customRateLimits: { minDelayMs: 2_000 } });

  const r1 = tryAcquireCustomSlotLimit(slot, 5_000);
  assert.equal(r1.ok, true);
  if (r1.ok) r1.release();

  const r2 = tryAcquireCustomSlotLimit(slot, 5_600);
  assert.equal(r2.ok, false);
  if (!r2.ok) {
    assert.equal(r2.block.reason, 'min_delay');
    assert.equal(r2.block.retryAfterMs, 1_400);
  }

  const r3 = tryAcquireCustomSlotLimit(slot, 7_000);
  assert.equal(r3.ok, true);
  if (r3.ok) r3.release();
});

test('maxConcurrent blocks overflow, release is idempotent, and wakes waitForCustomRateAvailability immediately', async () => {
  clearAllCustomRateLimiterState();
  const slot = makeSlot({ customRateLimits: { maxConcurrent: 2 } });

  const l1 = tryAcquireCustomSlotLimit(slot, 1_000);
  const l2 = tryAcquireCustomSlotLimit(slot, 1_000);
  assert.equal(l1.ok, true);
  assert.equal(l2.ok, true);

  const l3 = tryAcquireCustomSlotLimit(slot, 1_000);
  assert.equal(l3.ok, false);
  assert.ok(!l3.ok);
  assert.equal(l3.block.reason, 'concurrency');
  assert.equal(getCustomSlotRateSnapshot(slot, 1_000).inFlight, 2);

  const start = Date.now();
  const waitPromise = waitForCustomRateAvailability([l3.block], { concurrencyMaxWaitMs: 5_000 });

  setTimeout(() => {
    if (l1.ok) {
      l1.release();
      // Second call must be a safe no-op and not underflow inFlight
      l1.release();
    }
  }, 30);

  const waitRes = await waitPromise;
  const elapsed = Date.now() - start;
  assert.equal(waitRes.waited, true);
  assert.equal(waitRes.reason, 'concurrency');
  assert.ok(elapsed < 1_000, `Expected immediate wake-up on release, got ${elapsed}ms`);
  assert.equal(getCustomSlotRateSnapshot(slot, 1_000).inFlight, 1);

  if (l2.ok) l2.release();
  assert.equal(getCustomSlotRateSnapshot(slot, 1_000).inFlight, 0);
});

test('requestsPerDay persists via localStorage, rolls over on a new date, and resets cleanly', () => {
  const originalStorage = globalThis.localStorage;
  const mockStorage = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });

  try {
    clearAllCustomRateLimiterState();
    const day1 = new Date(2026, 5, 10, 14, 0, 0).getTime();
    const day2 = new Date(2026, 5, 11, 8, 0, 0).getTime();
    const slot = makeSlot({ customRateLimits: { requestsPerDay: 2 } });

    const a = tryAcquireCustomSlotLimit(slot, day1);
    const b = tryAcquireCustomSlotLimit(slot, day1 + 100);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    if (a.ok) a.release();
    if (b.ok) b.release();

    assert.equal(isCustomSlotDailyExhausted(slot, day1 + 200), true);

    const blocked = tryAcquireCustomSlotLimit(slot, day1 + 200);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.block.reason, 'rpd');
      assert.equal(blocked.block.retryAfterMs, null);
      assert.equal(blocked.block.used, 2);
    }

    // Simulate reload by dropping in-memory cache while preserving localStorage
    clearAllCustomRateLimiterState({ keepStorage: true });
    assert.equal(isCustomSlotDailyExhausted(slot, day1 + 300), true);

    // Date rollover resets count automatically
    assert.notEqual(getLocalDateKey(day1), getLocalDateKey(day2));
    assert.equal(isCustomSlotDailyExhausted(slot, day2), false);

    // Reset helper removes persisted entry for today
    const nowSlot = makeSlot({ customRateLimits: { requestsPerDay: 1 } });
    const nowRes = tryAcquireCustomSlotLimit(nowSlot);
    if (nowRes.ok) nowRes.release();
    assert.equal(isCustomSlotDailyExhausted(nowSlot), true);
    resetCustomRateDailyUsage(nowSlot);
    assert.equal(isCustomSlotDailyExhausted(nowSlot), false);
    assert.equal(mockStorage.getItem(CUSTOM_RATE_DAILY_STORAGE_KEY), null);
  } finally {
    clearAllCustomRateLimiterState();
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalStorage,
      configurable: true,
      writable: true,
    });
  }
});

test('scope per_slot isolates keys for rotation while scope shared pools normalized endpoints', () => {
  clearAllCustomRateLimiterState();

  const perSlot1 = makeSlot({
    slotIndex: 1,
    apiKey: 'sk-1',
    customRateLimits: { requestsPerMinute: 1, scope: 'per_slot' },
  });
  const perSlot2 = makeSlot({
    slotIndex: 2,
    apiKey: 'sk-2',
    customRateLimits: { requestsPerMinute: 1, scope: 'per_slot' },
  });

  const p1 = tryAcquireCustomSlotLimit(perSlot1, 10_000);
  const p2 = tryAcquireCustomSlotLimit(perSlot2, 10_000);
  assert.equal(p1.ok, true);
  assert.equal(p2.ok, true);
  if (p1.ok) p1.release();
  if (p2.ok) p2.release();

  const shared1 = makeSlot({
    slotIndex: 1,
    customBaseUrl: 'https://api.example.com/v1/chat/completions',
    customRateLimits: { requestsPerMinute: 1, scope: 'shared' },
  });
  const shared2 = makeSlot({
    slotIndex: 2,
    customBaseUrl: 'https://API.EXAMPLE.COM/v1/',
    customRateLimits: { requestsPerMinute: 1, scope: 'shared' },
  });
  assert.equal(
    getCustomRateBucketKey(shared1, shared1.customRateLimits!),
    getCustomRateBucketKey(shared2, shared2.customRateLimits!)
  );

  const s1 = tryAcquireCustomSlotLimit(shared1, 20_000);
  assert.equal(s1.ok, true);
  if (s1.ok) s1.release();
  const s2 = tryAcquireCustomSlotLimit(shared2, 20_000);
  assert.equal(s2.ok, false);
});

test('waitForCustomRateAvailability respects AbortSignal and does not wait on RPD blocks', async () => {
  clearAllCustomRateLimiterState();

  const rpdRes = await waitForCustomRateAvailability([
    { reason: 'rpd', retryAfterMs: null, used: 30, limit: 30, slotIndex: 1, bucketKey: 'k' },
  ]);
  assert.equal(rpdRes.waited, false);
  assert.equal(rpdRes.reason, 'rpd');

  const picked = pickPrimaryWaitableBlock([
    { reason: 'rpd', retryAfterMs: null, used: 30, limit: 30, slotIndex: 1, bucketKey: 'a' },
    { reason: 'rpm', retryAfterMs: 12_000, used: 5, limit: 5, slotIndex: 2, bucketKey: 'b' },
  ]);
  assert.equal(picked?.slotIndex, 2);

  const controller = new AbortController();
  const abortPromise = waitForCustomRateAvailability(
    [{ reason: 'rpm', retryAfterMs: 10_000, used: 5, limit: 5, slotIndex: 1, bucketKey: 'a' }],
    { signal: controller.signal }
  );
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(abortPromise, (err: unknown) => (err as Error)?.name === 'AbortError');
});

test('syncCustomConfigToSlots propagates and clears customRateLimits without touching API keys', () => {
  const initialSlots: ApiKeySlot[] = [1, 2, 3].map((idx) =>
    makeSlot({
      slotIndex: idx,
      label: `Key ${idx}`,
      apiKey: idx === 1 ? 'sk-secret-1' : '',
      provider: 'coarena',
    })
  );

  const synced = syncCustomConfigToSlots(initialSlots, {}, {
    baseUrl: 'https://api.example.com/v1',
    apiFormat: 'openai',
    model: 'gpt-4o-mini',
    rateLimits: { requestsPerMinute: 5, requestsPerDay: 30, maxConcurrent: 5, scope: 'shared' },
  });

  for (const s of synced.slots) {
    assert.equal(s.provider, 'custom');
    assert.deepEqual(s.customRateLimits, {
      requestsPerMinute: 5,
      requestsPerDay: 30,
      maxConcurrent: 5,
      scope: 'shared',
    });
  }
  assert.equal(synced.slots[0].apiKey, 'sk-secret-1');
  assert.equal(synced.slots[1].apiKey, '');
  assert.equal(synced.slots[2].apiKey, '');

  // Omitting rateLimits in config leaves existing customRateLimits intact
  const modelOnly = syncCustomConfigToSlots(synced.slots, synced.overrides, {
    baseUrl: 'https://api.example.com/v1',
    apiFormat: 'openai',
    model: 'gpt-4.1-mini',
  });
  assert.equal(modelOnly.slots[0].customRateLimits?.requestsPerMinute, 5);

  // Passing empty rateLimits clears customRateLimits across slots
  const cleared = syncCustomConfigToSlots(synced.slots, synced.overrides, {
    baseUrl: 'https://api.example.com/v1',
    apiFormat: 'openai',
    model: 'gpt-4o-mini',
    rateLimits: {},
  });
  for (const s of cleared.slots) {
    assert.equal(s.customRateLimits, undefined);
  }
  assert.equal(cleared.slots[0].apiKey, 'sk-secret-1');
});

test('summary, messages, and effective pacing formatting reflect stricter constraint', () => {
  assert.equal(formatCustomRateLimitsSummary(undefined, 'id'), 'Tidak dibatasi');
  assert.equal(formatCustomRateLimitsSummary(undefined, 'en'), 'Unlimited');
  assert.equal(
    formatCustomRateLimitsSummary(
      { requestsPerMinute: 5, requestsPerDay: 30, maxConcurrent: 5, minDelayMs: 1500, scope: 'per_slot' },
      'id'
    ),
    '5/mnt · 30/hari · maks 5 paralel · jeda 1,5 dtk · per slot'
  );

  // 5 RPM = 12s interval (stricter than 1.5s delay)
  const p1 = computeEffectivePacing({ requestsPerMinute: 5, minDelayMs: 1500, scope: 'per_slot' });
  assert.equal(p1.intervalSec, 12);
  assert.equal(p1.effectiveRpm, 5);
  assert.equal(p1.ticksPerMinute, 5);
  assert.equal(p1.sixSlotRpm, 30);

  // 20s delay = 3 RPM (stricter than 10 RPM)
  const p2 = computeEffectivePacing({ requestsPerMinute: 10, minDelayMs: 20_000, scope: 'shared' });
  assert.equal(p2.intervalSec, 20);
  assert.equal(p2.effectiveRpm, 3);
  assert.equal(p2.sixSlotRpm, null);

  const msg = formatCustomRateBlockMessage(
    { reason: 'rpd', retryAfterMs: null, used: 30, limit: 30, slotIndex: 1, bucketKey: 'k' },
    'id'
  );
  assert.match(msg, /30\/30/);
});

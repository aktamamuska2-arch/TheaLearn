import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearHealthMetrics,
  getHealthMetricsList,
  isSlotModelCoolingDown,
  recordSlotModelCall,
  setSlotModelCooldown,
} from '../src/utils/modelHealth';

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

test('clearHealthMetrics wipes cached and persisted metrics while keeping cooldowns by default', () => {
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const mockStorage = createMemoryStorage();
  (globalThis as { localStorage?: Storage }).localStorage = mockStorage;

  try {
    clearHealthMetrics({ includeCooldowns: true });

    recordSlotModelCall({
      slotIndex: 1,
      modelId: 'gemini-helium',
      ok: true,
      latencyMs: 1200,
    });
    setSlotModelCooldown(1, 'gemini-helium', 30_000);

    assert.equal(getHealthMetricsList().length, 1);
    assert.ok(mockStorage.getItem('thealearn_model_health_v1'));
    assert.equal(isSlotModelCoolingDown(1, 'gemini-helium'), true);

    clearHealthMetrics();

    assert.equal(getHealthMetricsList().length, 0);
    assert.equal(mockStorage.getItem('thealearn_model_health_v1'), null);
    assert.equal(isSlotModelCoolingDown(1, 'gemini-helium'), true);

    clearHealthMetrics({ includeCooldowns: true });
    assert.equal(isSlotModelCoolingDown(1, 'gemini-helium'), false);
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
    }
  }
});

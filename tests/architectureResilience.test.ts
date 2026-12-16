/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { ApiKeySlot, StudySet } from '../src/types';
import { compressGzip, decompressGzip } from '../src/utils/compression';
import { createAbortError, isAbortError, sleepWithAbort } from '../src/utils/abort';
import {
  applySingleSlotMutation,
  createSlotCoordinator,
  SlotUpdater,
} from '../src/utils/slotState';
import {
  flushPendingStorageWrites,
  initAppStorage,
  isAppStorageHydrated,
  loadActiveSetId,
  loadExamHistory,
  loadResearchProjects,
  loadStudySets,
  resetAppStorageStateForTests,
  saveActiveSetId,
  saveStudySets,
} from '../src/utils/storage';
import {
  callCoarenaWithFailover,
  generateAdaptiveQuestions,
} from '../src/services/coarenaService';
import { clearSlotModelCooldowns } from '../src/utils/modelHealth';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

interface FakeIdbState {
  tables: Map<string, Map<string, { key: string; data: Uint8Array; updatedAt: number }>>;
  simulateReadError: boolean;
  putCount: number;
  writeDelayMs: number;
}

function createFakeIndexedDb(state: FakeIdbState): IDBFactory {
  return {
    open(_name: string, _version?: number) {
      const req: {
        result: unknown;
        error: Error | null;
        onupgradeneeded: ((ev: unknown) => void) | null;
        onsuccess: ((ev: unknown) => void) | null;
        onerror: ((ev: unknown) => void) | null;
      } = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };

      const fakeDb = {
        objectStoreNames: {
          contains(tableName: string) {
            return state.tables.has(tableName);
          },
        },
        createObjectStore(tableName: string) {
          if (!state.tables.has(tableName)) {
            state.tables.set(tableName, new Map());
          }
          return {};
        },
        close() {
          // no-op
        },
        transaction(tableName: string, _mode: 'readonly' | 'readwrite') {
          const tx: {
            oncomplete: (() => void) | null;
            onerror: (() => void) | null;
            error: Error | null;
            objectStore: (n: string) => unknown;
          } = {
            oncomplete: null,
            onerror: null,
            error: null,
            objectStore(name: string) {
              if (!state.tables.has(name || tableName)) {
                state.tables.set(name || tableName, new Map());
              }
              const map = state.tables.get(name || tableName)!;

              return {
                get(key: string) {
                  const getReq: {
                    result: unknown;
                    error: Error | null;
                    onsuccess: (() => void) | null;
                    onerror: (() => void) | null;
                  } = {
                    result: undefined,
                    error: null,
                    onsuccess: null,
                    onerror: null,
                  };
                  setTimeout(() => {
                    if (state.simulateReadError) {
                      getReq.error = new Error('Simulated IDB read failure');
                      getReq.onerror?.();
                      return;
                    }
                    getReq.result = map.get(key);
                    getReq.onsuccess?.();
                  }, 2);
                  return getReq;
                },
                put(record: { key: string; data: Uint8Array; updatedAt: number }) {
                  setTimeout(() => {
                    state.putCount++;
                    map.set(record.key, record);
                    tx.oncomplete?.();
                  }, Math.max(2, state.writeDelayMs));
                },
              };
            },
          };
          return tx;
        },
      };

      req.result = fakeDb;
      setTimeout(() => {
        req.onupgradeneeded?.({});
        req.onsuccess?.({});
      }, 2);

      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

function makeSampleStudySet(id: string, title: string): StudySet {
  return {
    id,
    title,
    promptTopic: `Topik ${title}`,
    language: 'id',
    materials: [
      {
        id: `mat-${id}`,
        sourceType: 'paste',
        title: 'Catatan Utama',
        content: `Isi materi lengkap untuk ${title}. `.repeat(10),
        charCount: 300,
        createdAt: Date.now(),
      },
    ],
    questions: [],
    flashcards: [],
    studyGuide: null,
    mindMap: null,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 3,
    enabledIndicators: ['bloom_depth'],
    updatedAt: Date.now(),
  };
}

function makeSlots(keys: Record<number, Partial<ApiKeySlot> & { apiKey: string }>): ApiKeySlot[] {
  return Array.from({ length: 6 }, (_, idx) => {
    const slotIndex = idx + 1;
    const cfg = keys[slotIndex];
    return {
      slotIndex,
      label: cfg?.label ?? `Key ${slotIndex}`,
      apiKey: cfg?.apiKey ?? '',
      provider: cfg?.provider,
      customBaseUrl: cfg?.customBaseUrl,
      customApiFormat: cfg?.customApiFormat,
      customModel: cfg?.customModel,
      status: cfg?.apiKey ? 'ready' : 'empty',
      requestCount: 0,
    };
  });
}

describe('Architectural Fix #1: IndexedDB startup hydration & serialized writes', () => {
  it('hydrates custom StudySets from IndexedDB even when localStorage cache was evicted (>800 KB)', async () => {
    const prevLocalStorage = globalThis.localStorage;
    const prevIndexedDB = globalThis.indexedDB;

    try {
      const fakeLs = createMemoryStorage();
      const userSet = makeSampleStudySet('set-user-massive-book', 'Buku Besar Pengguna');
      const compressed = await compressGzip([userSet]);

      const idbState: FakeIdbState = {
        tables: new Map([
          [
            'compressed_records',
            new Map([
              [
                'thealearn_study_sets_v1',
                { key: 'thealearn_study_sets_v1', data: compressed, updatedAt: Date.now() },
              ],
            ]),
          ],
        ]),
        simulateReadError: false,
        putCount: 0,
        writeDelayMs: 2,
      };

      // Simulate evicted localStorage cache for study sets while active set id persists
      fakeLs.setItem('thealearn_active_set_id_v1', JSON.stringify('set-user-massive-book'));

      Object.defineProperty(globalThis, 'localStorage', { value: fakeLs, configurable: true });
      Object.defineProperty(globalThis, 'indexedDB', {
        value: createFakeIndexedDb(idbState),
        configurable: true,
      });

      resetAppStorageStateForTests();
      assert.equal(isAppStorageHydrated(), false);

      await initAppStorage();
      assert.equal(isAppStorageHydrated(), true);

      const loadedSets = loadStudySets();
      assert.equal(loadedSets.length, 1);
      assert.equal(loadedSets[0].id, 'set-user-massive-book');
      assert.equal(loadedSets[0].title, 'Buku Besar Pengguna');

      const activeId = loadActiveSetId(loadedSets);
      assert.equal(activeId, 'set-user-massive-book');
      assert.equal(idbState.putCount, 0, 'Harus membaca IDB tanpa menimpa record dengan katalog bawaan');
    } finally {
      resetAppStorageStateForTests();
      Object.defineProperty(globalThis, 'localStorage', { value: prevLocalStorage, configurable: true });
      Object.defineProperty(globalThis, 'indexedDB', { value: prevIndexedDB, configurable: true });
    }
  });

  it('does NOT overwrite existing IndexedDB records when transient IDB read error occurs', async () => {
    const prevLocalStorage = globalThis.localStorage;
    const prevIndexedDB = globalThis.indexedDB;

    try {
      const fakeLs = createMemoryStorage();
      const userSet = makeSampleStudySet('set-protected-from-error', 'Data Aman');
      const compressed = await compressGzip([userSet]);

      const idbState: FakeIdbState = {
        tables: new Map([
          [
            'compressed_records',
            new Map([
              [
                'thealearn_study_sets_v1',
                { key: 'thealearn_study_sets_v1', data: compressed, updatedAt: Date.now() },
              ],
            ]),
          ],
        ]),
        simulateReadError: true,
        putCount: 0,
        writeDelayMs: 2,
      };

      Object.defineProperty(globalThis, 'localStorage', { value: fakeLs, configurable: true });
      Object.defineProperty(globalThis, 'indexedDB', {
        value: createFakeIndexedDb(idbState),
        configurable: true,
      });

      resetAppStorageStateForTests();
      await initAppStorage();

      assert.equal(idbState.putCount, 0, 'Error baca IDB tidak boleh memicu penimpaan data');
      const rawStored = idbState.tables.get('compressed_records')!.get('thealearn_study_sets_v1')!;
      const decoded = await decompressGzip<StudySet[]>(rawStored.data);
      assert.equal(decoded[0].id, 'set-protected-from-error');
      assert.deepEqual(loadExamHistory(), []);
      assert.deepEqual(loadResearchProjects(), []);
    } finally {
      resetAppStorageStateForTests();
      Object.defineProperty(globalThis, 'localStorage', { value: prevLocalStorage, configurable: true });
      Object.defineProperty(globalThis, 'indexedDB', { value: prevIndexedDB, configurable: true });
    }
  });

  it('serializes rapid concurrent saveStudySets writes per key in exact call order', async () => {
    const prevLocalStorage = globalThis.localStorage;
    const prevIndexedDB = globalThis.indexedDB;

    try {
      const fakeLs = createMemoryStorage();
      const idbState: FakeIdbState = {
        tables: new Map([['compressed_records', new Map()]]),
        simulateReadError: false,
        putCount: 0,
        writeDelayMs: 18,
      };

      Object.defineProperty(globalThis, 'localStorage', { value: fakeLs, configurable: true });
      Object.defineProperty(globalThis, 'indexedDB', {
        value: createFakeIndexedDb(idbState),
        configurable: true,
      });

      resetAppStorageStateForTests();
      await initAppStorage();

      const setV1 = makeSampleStudySet('set-seq', 'Versi 1');
      const setV2 = makeSampleStudySet('set-seq', 'Versi 2');
      const setV3 = makeSampleStudySet('set-seq', 'Versi 3 Final');

      saveStudySets([setV1]);
      saveStudySets([setV2]);
      saveStudySets([setV3]);
      saveActiveSetId('set-seq');

      await flushPendingStorageWrites();

      const stored = idbState.tables.get('compressed_records')!.get('thealearn_study_sets_v1')!;
      const decoded = await decompressGzip<StudySet[]>(stored.data);
      assert.equal(decoded.length, 1);
      assert.equal(decoded[0].title, 'Versi 3 Final');
    } finally {
      resetAppStorageStateForTests();
      Object.defineProperty(globalThis, 'localStorage', { value: prevLocalStorage, configurable: true });
      Object.defineProperty(globalThis, 'indexedDB', { value: prevIndexedDB, configurable: true });
    }
  });
});

describe('Architectural Fix #2: Atomic 6-slot concurrency coordination', () => {
  it('SlotPoolCoordinator tracks overlapping in-flight workers without demoting concurrent active slots', () => {
    let parentSlots = makeSlots({
      1: { apiKey: 'coa_alpha1234567890', provider: 'coarena' },
      3: { apiKey: 'coa_gamma1234567890', provider: 'coarena' },
    });

    const onSlotMutate = (slotIndex: number, updater: SlotUpdater) => {
      parentSlots = applySingleSlotMutation(parentSlots, slotIndex, updater);
    };

    const coord = createSlotCoordinator({
      initialSlots: parentSlots,
      onSlotsChange: (next) => {
        parentSlots = next;
      },
      onSlotMutate,
    });

    coord.acquireSlot(1);
    coord.acquireSlot(1); // overlapping worker on same slot
    coord.acquireSlot(3); // concurrent worker on different slot

    assert.equal(parentSlots[0].status, 'active');
    assert.equal(parentSlots[2].status, 'active');
    assert.equal(coord.isSlotInFlight(1), true);

    // Releasing first worker on slot 1 keeps it active because second worker is still in flight
    coord.releaseSlot(1);
    assert.equal(parentSlots[0].status, 'active');
    assert.equal(parentSlots[2].status, 'active');

    // Releasing second worker on slot 1 without keepActiveOnSuccess returns slot 1 to ready, keeping slot 3 active
    coord.releaseSlot(1);
    assert.equal(parentSlots[0].status, 'ready');
    assert.equal(parentSlots[2].status, 'active');

    coord.releaseSlot(3, { keepActiveOnSuccess: true });
    assert.equal(parentSlots[2].status, 'active');
  });

  it('concurrent callCoarenaWithFailover workers preserve requestCount, active, and exhausted updates across slots', async () => {
    const prevFetch = globalThis.fetch;
    clearSlotModelCooldowns();

    try {
      let parentSlots = makeSlots({
        1: { apiKey: 'coa_slot1KeyAlpha12345', provider: 'coarena' },
        2: { apiKey: 'coa_slot2KeyBeta123456', provider: 'coarena' },
        3: { apiKey: 'coa_slot3KeyGamma12345', provider: 'coarena' },
      });
      // Give Slot 1 higher requestCount so Worker B's failover from Slot 3 ranks Slot 2 ahead of Slot 1
      parentSlots[0] = { ...parentSlots[0], requestCount: 10, lastUsedAt: 5000 };
      parentSlots[1] = { ...parentSlots[1], requestCount: 0, lastUsedAt: 1000 };

      const onSlotMutate = (slotIndex: number, updater: SlotUpdater) => {
        parentSlots = applySingleSlotMutation(parentSlots, slotIndex, updater);
      };

      const sharedCoordinator = createSlotCoordinator({
        initialSlots: parentSlots,
        onSlotsChange: (next) => {
          parentSlots = next;
        },
        onSlotMutate,
      });

      globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const apiKey = headers['x-coarena-key'] || '';

        if (apiKey.includes('slot1KeyAlpha')) {
          await new Promise((r) => setTimeout(r, 35));
          return new Response(
            JSON.stringify({
              id: 'req-slot1',
              choices: [{ message: { content: 'OK from Slot 1' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (apiKey.includes('slot3KeyGamma')) {
          return new Response(
            JSON.stringify({ error: { message: 'Rate limit exceeded on Slot 3' } }),
            { status: 429, headers: { 'Content-Type': 'application/json', 'retry-after': '20' } }
          );
        }

        return new Response(
          JSON.stringify({
            id: 'req-slot2',
            choices: [{ message: { content: 'Fallback OK from Slot 2' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const [resA, resB] = await Promise.all([
        callCoarenaWithFailover({
          slots: parentSlots,
          activeSlotIndex: 1,
          model: 'gemini-3-8-flash',
          messages: [{ role: 'user', content: 'Worker A' }],
          _slotCoordinator: sharedCoordinator,
          onSlotMutate,
          onSlotsChange: (next) => {
            parentSlots = next;
          },
          onActiveSlotChange: () => {},
        }),
        callCoarenaWithFailover({
          slots: parentSlots,
          activeSlotIndex: 3,
          model: 'gemini-3-8-flash',
          messages: [{ role: 'user', content: 'Worker B' }],
          _slotCoordinator: sharedCoordinator,
          onSlotMutate,
          onSlotsChange: (next) => {
            parentSlots = next;
          },
          onActiveSlotChange: () => {},
        }),
      ]);

      assert.equal(resA.usedSlotIndex, 1);
      assert.equal(resB.usedSlotIndex, 2);

      const s1 = parentSlots.find((s) => s.slotIndex === 1)!;
      const s2 = parentSlots.find((s) => s.slotIndex === 2)!;
      const s3 = parentSlots.find((s) => s.slotIndex === 3)!;

      assert.equal(s1.requestCount, 11);
      assert.equal(s1.status, 'active');
      assert.equal(s2.requestCount, 1);
      assert.equal(s2.status, 'active');
      assert.equal(s3.status, 'exhausted');
      assert.ok((s3.cooldownUntil ?? 0) > Date.now());
    } finally {
      globalThis.fetch = prevFetch;
      clearSlotModelCooldowns();
    }
  });
});

describe('Architectural Fix #5: End-to-end AbortController cancellation', () => {
  it('callCoarenaWithFailover aborts cleanly mid-fetch without rotating slots or marking key exhausted', async () => {
    const prevFetch = globalThis.fetch;
    clearSlotModelCooldowns();

    try {
      let parentSlots = makeSlots({
        1: { apiKey: 'coa_abortSlot1_123456', provider: 'coarena' },
        2: { apiKey: 'coa_abortSlot2_123456', provider: 'coarena' },
      });
      let fetchAttempts = 0;

      globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
        fetchAttempts++;
        return new Promise<Response>((_resolve, reject) => {
          const sig = init?.signal;
          if (sig?.aborted) {
            reject(createAbortError('Aborted immediately'));
            return;
          }
          sig?.addEventListener(
            'abort',
            () => {
              reject(createAbortError('Aborted during fetch'));
            },
            { once: true }
          );
        });
      }) as typeof fetch;

      const controller = new AbortController();
      setTimeout(() => controller.abort(), 15);

      await assert.rejects(
        () =>
          callCoarenaWithFailover({
            slots: parentSlots,
            activeSlotIndex: 1,
            model: 'gemini-3-8-flash',
            messages: [{ role: 'user', content: 'Test abort' }],
            signal: controller.signal,
            onSlotMutate: (slotIndex, updater) => {
              parentSlots = applySingleSlotMutation(parentSlots, slotIndex, updater);
            },
            onSlotsChange: (next) => {
              parentSlots = next;
            },
            onActiveSlotChange: () => {},
          }),
        (err) => isAbortError(err)
      );

      assert.equal(fetchAttempts, 1, 'Abort tidak boleh memicu rotasi ke Slot 2');
      assert.equal(parentSlots[0].status, 'ready');
      assert.equal(parentSlots[0].cooldownUntil, undefined);
    } finally {
      globalThis.fetch = prevFetch;
      clearSlotModelCooldowns();
    }
  });

  it('callCoarenaWithFailover aborts cleanly during Groq cooldown sleepWithAbort', async () => {
    const prevFetch = globalThis.fetch;
    clearSlotModelCooldowns();

    try {
      let parentSlots = makeSlots({
        1: { apiKey: 'gsk_dummyGroqAbortKey1234567890', provider: 'groq' },
      });

      globalThis.fetch = (async () => {
        return new Response(
          JSON.stringify({ error: { message: 'TPM limit reached' }, retryAfterSec: 4 }),
          { status: 429, headers: { 'Content-Type': 'application/json', 'retry-after': '4' } }
        );
      }) as typeof fetch;

      const controller = new AbortController();
      const started = Date.now();
      setTimeout(() => controller.abort(), 35);

      await assert.rejects(
        () =>
          callCoarenaWithFailover({
            slots: parentSlots,
            activeSlotIndex: 1,
            model: 'openai/gpt-oss-120b',
            messages: [{ role: 'user', content: 'Test sleep abort' }],
            signal: controller.signal,
            onSlotMutate: (slotIndex, updater) => {
              parentSlots = applySingleSlotMutation(parentSlots, slotIndex, updater);
            },
            onSlotsChange: (next) => {
              parentSlots = next;
            },
            onActiveSlotChange: () => {},
          }),
        (err) => isAbortError(err)
      );

      const elapsed = Date.now() - started;
      assert.ok(elapsed < 1000, `Harus langsung batal tanpa menunggu 4 detik (elapsed=${elapsed}ms)`);

      // Direct sanity check for sleepWithAbort helper as well
      const c2 = new AbortController();
      setTimeout(() => c2.abort(), 10);
      await assert.rejects(() => sleepWithAbort(5000, c2.signal), (err) => isAbortError(err));
    } finally {
      globalThis.fetch = prevFetch;
      clearSlotModelCooldowns();
    }
  });

  it('generateAdaptiveQuestions aborts cleanly without emitting Tier-4 local fallback questions', async () => {
    const prevFetch = globalThis.fetch;
    clearSlotModelCooldowns();

    try {
      let parentSlots = makeSlots({
        1: { apiKey: 'coa_genAbortSlot1_12345', provider: 'coarena' },
      });
      const studySet = makeSampleStudySet('set-abort-gen', 'Termodinamika');

      globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          const sig = init?.signal;
          if (sig?.aborted) {
            reject(createAbortError());
            return;
          }
          sig?.addEventListener('abort', () => reject(createAbortError()), { once: true });
        });
      }) as typeof fetch;

      const controller = new AbortController();
      setTimeout(() => controller.abort(), 20);

      await assert.rejects(
        () =>
          generateAdaptiveQuestions({
            studySet,
            count: 2,
            likertLevel: 3,
            activeIndicators: ['bloom_depth'],
            slots: parentSlots,
            activeSlotIndex: 1,
            model: 'gemini-3-8-flash',
            signal: controller.signal,
            onSlotMutate: (slotIndex, updater) => {
              parentSlots = applySingleSlotMutation(parentSlots, slotIndex, updater);
            },
            onSlotsChange: (next) => {
              parentSlots = next;
            },
            onActiveSlotChange: () => {},
          }),
        (err) => isAbortError(err)
      );
    } finally {
      globalThis.fetch = prevFetch;
      clearSlotModelCooldowns();
    }
  });
});

describe('Reasoning Model Resilience & Identical-Endpoint Deduplication', () => {
  it('self-heals finish_reason=length empty content on reasoning models via reasoning_mode=disabled retry', async () => {
    const prevFetch = globalThis.fetch;
    clearSlotModelCooldowns();

    try {
      let parentSlots = makeSlots({
        1: {
          apiKey: 'rc_test_synthetic_key_1',
          provider: 'custom',
          customBaseUrl: 'https://api.example.com/v1',
          customApiFormat: 'openai',
          customModel: 'deepseek-v4.1-flash-1214-free',
        },
      });

      const recordedPayloads: Array<{ reasoning_mode?: string; max_tokens?: number }> = [];
      globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}')) as {
          reasoning_mode?: string;
          max_tokens?: number;
        };
        recordedPayloads.push(body);

        if (recordedPayloads.length === 1) {
          return new Response(
            JSON.stringify({
              id: 'resp-starved',
              choices: [
                {
                  finish_reason: 'length',
                  message: { content: '', reasoning_content: 'long chain of thought...' },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify({
            id: 'resp-recovered',
            choices: [
              {
                finish_reason: 'stop',
                message: { content: '{"ok":true}' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const res = await callCoarenaWithFailover({
        slots: parentSlots,
        activeSlotIndex: 1,
        model: 'deepseek-v4.1-flash-1214-free',
        maxTokens: 2000,
        messages: [{ role: 'user', content: 'Return JSON' }],
        onSlotMutate: (slotIndex, updater) => {
          parentSlots = applySingleSlotMutation(parentSlots, slotIndex, updater);
        },
        onSlotsChange: (next) => {
          parentSlots = next;
        },
        onActiveSlotChange: () => {},
      });

      assert.equal(res.content, '{"ok":true}');
      assert.equal(recordedPayloads.length, 2);
      assert.equal(recordedPayloads[0].reasoning_mode, 'low');
      assert.ok((recordedPayloads[0].max_tokens ?? 0) >= 6144);
      assert.equal(recordedPayloads[1].reasoning_mode, 'disabled');
      assert.equal(parentSlots[0].status, 'active');
    } finally {
      globalThis.fetch = prevFetch;
      clearSlotModelCooldowns();
    }
  });

  it('deduplicates identical custom endpoint + API key + model across slots so failures do not spin 6x', async () => {
    const prevFetch = globalThis.fetch;
    clearSlotModelCooldowns();

    try {
      const sharedConfig = {
        apiKey: 'rc_test_shared_key_only',
        provider: 'custom' as const,
        customBaseUrl: 'https://api.example.com/v1',
        customApiFormat: 'openai' as const,
        customModel: 'deepseek-v4.1-flash-1214-free',
      };
      let parentSlots = makeSlots({
        1: sharedConfig,
        2: sharedConfig,
        3: sharedConfig,
        4: sharedConfig,
        5: sharedConfig,
        6: sharedConfig,
      });

      let fetchCount = 0;
      globalThis.fetch = (async () => {
        fetchCount++;
        return new Response(
          JSON.stringify({ error: { message: 'Model error 502' } }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      await assert.rejects(() =>
        callCoarenaWithFailover({
          slots: parentSlots,
          activeSlotIndex: 1,
          model: 'deepseek-v4.1-flash-1214-free',
          maxTokens: 1200,
          useJsonMode: true,
          messages: [{ role: 'user', content: 'Test' }],
          onSlotMutate: (slotIndex, updater) => {
            parentSlots = applySingleSlotMutation(parentSlots, slotIndex, updater);
          },
          onSlotsChange: (next) => {
            parentSlots = next;
          },
          onActiveSlotChange: () => {},
        })
      );

      assert.equal(fetchCount, 1, 'Identical custom credential + URL + model should only attempt once per round');
    } finally {
      globalThis.fetch = prevFetch;
      clearSlotModelCooldowns();
    }
  });
});


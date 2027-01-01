/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fflate from 'fflate';

import type { StudySet } from '../src/types';
import {
  flushPendingStorageWrites,
  getLastStorageError,
  getStorageRecoveryState,
  initAppStorage,
  loadStudySets,
  onStorageRecoveryStateChange,
  resetAppStorageStateForTests,
  resolveStorageConflictKeepInMemory,
  resolveStorageConflictUsePersisted,
  retryInitAppStorage,
  saveStudySets,
} from '../src/utils/storage';
import { importStudySetZip } from '../src/utils/exportImport';

function createStudySet(id: string, title: string): StudySet {
  return {
    id,
    title,
    promptTopic: 'Topik uji',
    language: 'id',
    explanationLanguage: 'id',
    subjectFocus: 'general',
    materials: [],
    questions: [],
    flashcards: [],
    studyGuide: null,
    mindMap: null,
    knowledgeGraph: null,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    barChecklistStatuses: {},
    completedStarChecklists: [],
    feynmanSessions: {},
    likertLevel: 3,
    enabledIndicators: ['bloom_depth'],
    updatedAt: 1700000000000,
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
    getItem(k) {
      return map.has(k) ? map.get(k)! : null;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(k) {
      map.delete(k);
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
  };
}

function installIdb(opts: {
  mode: 'missing' | 'found' | 'read_error' | 'write_error' | 'quota_error';
  storeData?: Map<string, Uint8Array>;
  delayMs?: number;
}): void {
  const storeData = opts.storeData ?? new Map<string, Uint8Array>();
  const schedule = (fn: () => void) => {
    if (opts.delayMs) setTimeout(fn, opts.delayMs);
    else queueMicrotask(fn);
  };
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    close: () => undefined,
    transaction: (_name: string, _mode: string) => {
      const tx: Record<string, unknown> = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get: (key: string) => {
            const req: Record<string, unknown> = {
              result: undefined,
              error: opts.mode === 'read_error' ? new Error('IDB read failed') : null,
              onsuccess: null,
              onerror: null,
            };
            schedule(() => {
              if (opts.mode === 'read_error') {
                if (typeof req.onerror === 'function') (req.onerror as () => void)();
                return;
              }
              if (opts.mode !== 'missing') {
                const payload = storeData.get(key);
                req.result = payload ? { key, data: payload } : undefined;
              }
              if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
            });
            return req;
          },
          put: (record: { key: string; data: Uint8Array }) => {
            schedule(() => {
              if (opts.mode === 'quota_error') {
                const err = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
                tx.error = err;
                if (typeof tx.onerror === 'function') (tx.onerror as () => void)();
                return;
              }
              if (opts.mode === 'write_error') {
                tx.error = new Error('Write transaction aborted');
                if (typeof tx.onabort === 'function') (tx.onabort as () => void)();
                return;
              }
              storeData.set(record.key, record.data);
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
            return { onsuccess: null, onerror: null };
          },
        }),
      };
      return tx;
    },
  };
  (globalThis as Record<string, unknown>).indexedDB = {
    open: () => {
      const req: Record<string, unknown> = {
        result: fakeDb,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      schedule(() => {
        if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
      });
      return req;
    },
  };
}

describe('Storage Recovery State Machine & Conflict Protection', () => {
  it('detects unsaved edits during degraded mode and protects them on retry conflict', async () => {
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
    const storeData = new Map<string, Uint8Array>();
    const observedStatuses: string[] = [];
    try {
      (globalThis as Record<string, unknown>).localStorage = createMemoryStorage();
      // Seed real persisted snapshot first
      installIdb({ mode: 'missing', storeData });
      resetAppStorageStateForTests();
      await initAppStorage();
      saveStudySets([createStudySet('set-persisted', 'Versi Tersimpan Lama')]);
      const seedFlush = await flushPendingStorageWrites();
      assert.equal(seedFlush.ok, true);

      // Simulate transient read failure on next boot
      installIdb({ mode: 'read_error', storeData });
      resetAppStorageStateForTests();
      const unsub = onStorageRecoveryStateChange((s) => observedStatuses.push(s.status));
      await initAppStorage();
      assert.equal(getStorageRecoveryState().status, 'read_failed');

      // User mutates study sets while in degraded mode
      saveStudySets([createStudySet('set-unsaved', 'Edit Baru Di Memori')]);
      assert.equal(getStorageRecoveryState().hasUnsavedChanges, true);

      // Retry succeeds reading persisted snapshot -> MUST enter 'conflict', NOT discard in-memory edits
      installIdb({ mode: 'found', storeData });
      const conflictState = await retryInitAppStorage();
      assert.equal(conflictState.status, 'conflict');
      assert.equal(conflictState.conflictDetected, true);
      assert.equal(loadStudySets()[0]?.id, 'set-unsaved');
      assert.equal(conflictState.persistedStudySetCount, 1);
      assert.equal(conflictState.inMemoryStudySetCount, 1);
      assert.ok(observedStatuses.includes('recovering'));

      // Explicit Keep In-Memory persists new snapshot and transitions to 'recovered'
      const keptState = await resolveStorageConflictKeepInMemory();
      assert.equal(keptState.status, 'recovered');
      assert.equal(keptState.hasUnsavedChanges, false);

      // Reload confirms persisted version is now 'set-unsaved'
      resetAppStorageStateForTests();
      await initAppStorage();
      assert.equal(loadStudySets()[0]?.id, 'set-unsaved');
      unsub();
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevLS;
      (globalThis as Record<string, unknown>).indexedDB = prevIDB;
      resetAppStorageStateForTests();
    }
  });

  it('supports Use Persisted conflict resolution cleanly', async () => {
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
    const storeData = new Map<string, Uint8Array>();
    try {
      (globalThis as Record<string, unknown>).localStorage = createMemoryStorage();
      installIdb({ mode: 'missing', storeData });
      resetAppStorageStateForTests();
      await initAppStorage();
      saveStudySets([createStudySet('set-disk', 'Versi Disk')]);
      await flushPendingStorageWrites();

      installIdb({ mode: 'read_error', storeData });
      resetAppStorageStateForTests();
      await initAppStorage();
      saveStudySets([createStudySet('set-mem', 'Versi Memori')]);

      installIdb({ mode: 'found', storeData });
      const conflict = await retryInitAppStorage();
      assert.equal(conflict.status, 'conflict');

      const resolved = resolveStorageConflictUsePersisted();
      assert.equal(resolved.state.status, 'recovered');
      assert.equal(resolved.studySets?.[0]?.id, 'set-disk');
      assert.equal(loadStudySets()[0]?.id, 'set-disk');
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevLS;
      (globalThis as Record<string, unknown>).indexedDB = prevIDB;
      resetAppStorageStateForTests();
    }
  });

  it('distinguishes write failure, quota exceeded, failed retry, and deduplicates concurrent retries', async () => {
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
    try {
      (globalThis as Record<string, unknown>).localStorage = createMemoryStorage();
      // 1. Write error reports ok=false from flushPendingStorageWrites
      installIdb({ mode: 'write_error' });
      resetAppStorageStateForTests();
      await initAppStorage();
      saveStudySets([createStudySet('set-wf', 'Gagal Tulis')]);
      const wfRes = await flushPendingStorageWrites();
      assert.equal(wfRes.ok, false);
      assert.ok(wfRes.failedKeys.includes('thealearn_study_sets_v1'));
      assert.equal(getStorageRecoveryState().status, 'write_failed');
      assert.equal(getLastStorageError()?.code, 'idb_write_failed');

      // 2. Quota exceeded error reports quota_exceeded accurately
      installIdb({ mode: 'quota_error' });
      resetAppStorageStateForTests();
      await initAppStorage();
      saveStudySets([createStudySet('set-q', 'Penuh')]);
      const qRes = await flushPendingStorageWrites();
      assert.equal(qRes.ok, false);
      assert.equal(getLastStorageError()?.code, 'quota_exceeded');
      assert.equal(getStorageRecoveryState().status, 'write_failed');

      // 3. Recovery failure keeps status='recovery_failed' and shares single-flight promise
      installIdb({ mode: 'read_error', delayMs: 15 });
      resetAppStorageStateForTests();
      await initAppStorage();
      const [r1, r2] = await Promise.all([retryInitAppStorage(), retryInitAppStorage()]);
      assert.equal(r1.status, 'recovery_failed');
      assert.equal(r2.status, 'recovery_failed');
      assert.equal(r1.studySetsReadFailed, true);
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevLS;
      (globalThis as Record<string, unknown>).indexedDB = prevIDB;
      resetAppStorageStateForTests();
    }
  });
});

describe('ZIP Import Resource & Malicious Archive Safety', () => {
  it('rejects oversized manifest (>25 MB actual inflated bytes), too many entries (>500), nested path traversal, and malformed archives', async () => {
    // 1. >500 entries
    const manyEntries: Record<string, Uint8Array> = {};
    for (let i = 0; i < 505; i++) {
      manyEntries[`notes/f${i}.txt`] = fflate.strToU8('x');
    }
    const manyZip = fflate.zipSync(manyEntries);
    await assert.rejects(
      () => importStudySetZip(new File([manyZip], 'many.zip', { type: 'application/zip' })),
      /batas maksimum 500/i
    );

    // 2. Nested path traversal
    const nestedZip = fflate.zipSync({
      'materials/../../etc/passwd': fflate.strToU8('root:x:0:0'),
      'studyset.json': fflate.strToU8(
        JSON.stringify({ schema: 'thealearn-studyset-package-v2', studySet: createStudySet('s1', 'Ok') })
      ),
    });
    await assert.rejects(
      () => importStudySetZip(new File([nestedZip], 'nested.zip', { type: 'application/zip' })),
      /tidak aman/i
    );

    // 3. Oversized manifest (>25 MB inflated; compresses to tiny zip)
    const bigManifest = new Uint8Array(26 * 1024 * 1024); // all zeros, compresses tiny
    const bombZip = fflate.zipSync({ 'studyset.json': bigManifest }, { level: 9 });
    assert.ok(bombZip.byteLength < 1024 * 1024, 'Bomb archive itself should be compact (<1 MB)');
    await assert.rejects(
      () => importStudySetZip(new File([bombZip], 'bomb.zip', { type: 'application/zip' })),
      /melebihi batas 25 MB/i
    );

    // 4. Malformed archive
    const garbage = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01, 0x02]);
    await assert.rejects(
      () => importStudySetZip(new File([garbage], 'corrupt.zip', { type: 'application/zip' }))
    );

    // 5. Missing studyset.json
    const noManifestZip = fflate.zipSync({ 'README.txt': fflate.strToU8('hello') });
    await assert.rejects(
      () => importStudySetZip(new File([noManifestZip], 'nomanifest.zip', { type: 'application/zip' })),
      /studyset\.json/i
    );
  });
});

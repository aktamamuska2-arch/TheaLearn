/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fflate from 'fflate';

import type { QuestionItem, StudySet } from '../src/types';
import {
  flushPendingStorageWrites,
  getLastStorageError,
  getStorageRecoveryState,
  initAppStorage,
  loadStudySets,
  resetAppStorageStateForTests,
  retryInitAppStorage,
  saveStudySets,
} from '../src/utils/storage';
import { importStudySetZip, parseImportedStudySetJson } from '../src/utils/exportImport';
import {
  reconcileAiRewriteEvaluation,
  syncStudySetLearningState,
} from '../src/utils/learningSync';
import { createAssessmentEvidence } from '../src/utils/learningEvidence';
import { diagnoseLearningDifficulty } from '../src/utils/learningDiagnosis';
import { updateKnowledgeGraphMastery } from '../src/utils/knowledgeGraph';
import { DEFAULT_SLOT_MODEL_OVERRIDES as ROLE_DEFAULTS } from '../src/constants/agentRoles';
import { DEFAULT_SLOT_MODEL_OVERRIDES as STORAGE_DEFAULTS } from '../src/utils/storage';
import { VALID_SUBJECT_FOCUSES } from '../src/constants/subjectFocuses';

function createMinimalStudySet(overrides: Partial<StudySet> = {}): StudySet {
  return {
    id: 'set-reg-1',
    title: 'Biokimia Enzim Lanjut',
    promptTopic: 'Kinetika Michaelis-Menten',
    language: 'id',
    explanationLanguage: 'id',
    subjectFocus: 'upcoming',
    customSubjectLabel: 'Biokimia Enzim',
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
    likertLevel: 4,
    enabledIndicators: ['bloom_depth'],
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function createMemoryLocalStorage(): Storage {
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

function installMockIndexedDb(options: {
  mode: 'missing' | 'found' | 'error' | 'abort_write';
  initialData?: Map<string, Uint8Array>;
  writes?: Array<{ key: string; data: Uint8Array }>;
  putCounter?: { writes: number };
}): void {
  const storeData = options.initialData ?? new Map<string, Uint8Array>();
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    close: () => undefined,
    transaction: (_name: string, mode: string) => {
      const tx: Record<string, unknown> = {
        error: options.mode === 'error' ? new Error('Simulated IDB failure') : null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get: (key: string) => {
            const req: Record<string, unknown> = {
              result: undefined,
              error: options.mode === 'error' ? new Error('Simulated IDB get error') : null,
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => {
              if (options.mode === 'error') {
                if (typeof req.onerror === 'function') (req.onerror as () => void)();
                return;
              }
              if (options.mode === 'found' || options.mode === 'abort_write') {
                const payload = storeData.get(key);
                req.result = payload ? { key, data: payload } : undefined;
              }
              if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
            });
            return req;
          },
          put: (record: { key: string; data: Uint8Array }) => {
            if (mode === 'readwrite') {
              if (options.putCounter) options.putCounter.writes += 1;
              if (options.mode === 'abort_write') {
                tx.error = new Error('Simulated aborted write transaction');
                queueMicrotask(() => {
                  if (typeof tx.onabort === 'function') (tx.onabort as () => void)();
                });
                return { onsuccess: null, onerror: null };
              }
              storeData.set(record.key, record.data);
              options.writes?.push({ key: record.key, data: record.data });
            }
            const req: Record<string, unknown> = { onsuccess: null, onerror: null };
            queueMicrotask(() => {
              if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
            });
            return req;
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
      queueMicrotask(() => {
        if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
      });
      return req;
    },
  };
}

function makeRewriteQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: 'q-rw-1',
    question: 'Ubah ke bentuk pasif: The researcher analyzed the sample.',
    questionType: 'active_passive_rewrite',
    options: [],
    correctIndex: 0,
    explanationBullets: ['Objek menjadi subjek pada kalimat pasif.'],
    glossaryTerms: [],
    activeIndicators: ['bloom_depth'],
    solutionSteps: ['Identifikasi objek', 'Ubah verb menjadi was/were + V3'],
    sourceMaterialId: 'mat-1',
    sourceExcerpt: 'The sample was analyzed by the researcher.',
    difficultyLikert: 3,
    targetConceptIds: ['c-passive'],
    coveredChecklistIds: ['chk-1'],
    rewriteConfig: {
      direction: 'active_to_passive',
      sourceSentence: 'The researcher analyzed the sample.',
      targetTense: 'Simple Past',
      expectedAnswer: 'The sample was analyzed by the researcher.',
      acceptedVariants: ['The sample was analyzed by the researcher.'],
    },
    userIsCorrect: false,
    userRewriteAnswer: 'The sample is analyzed by researcher.',
    answeredAt: 1700000100000,
    ...overrides,
  };
}

describe('Phase 1 Regression Suite (TD-01, TD-03, TD-07, TD-09)', () => {
  it('TD-01: does not overwrite IndexedDB when initAppStorage fails to read StudySets (no LS cache)', async () => {
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
    const putCounter = { writes: 0 };
    try {
      (globalThis as Record<string, unknown>).localStorage = createMemoryLocalStorage();
      installMockIndexedDb({ mode: 'error', putCounter });
      resetAppStorageStateForTests();

      await initAppStorage();
      const recovery = getStorageRecoveryState();
      assert.equal(recovery.studySetsReadFailed, true);
      assert.equal(recovery.studySetsUsingFallbackPreview, true);
      assert.equal(getLastStorageError()?.code, 'idb_read_failed');

      saveStudySets([createMinimalStudySet({ id: 'set-after-error' })]);
      await flushPendingStorageWrites();

      assert.equal(putCounter.writes, 0);
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevLS;
      (globalThis as Record<string, unknown>).indexedDB = prevIDB;
      resetAppStorageStateForTests();
    }
  });

  it('TD-01: preserves legacy localStorage cache on IDB error and still blocks destructive IDB overwrite', async () => {
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
    const putCounter = { writes: 0 };
    try {
      const ls = createMemoryLocalStorage();
      const cached = [createMinimalStudySet({ id: 'set-ls-cached', title: 'Cache Asli' })];
      ls.setItem('thealearn_study_sets_v1', JSON.stringify(cached));
      (globalThis as Record<string, unknown>).localStorage = ls;
      installMockIndexedDb({ mode: 'error', putCounter });
      resetAppStorageStateForTests();

      await initAppStorage();
      const loaded = loadStudySets();
      assert.equal(loaded[0]?.title, 'Cache Asli');
      assert.equal(getStorageRecoveryState().studySetsReadFailed, true);
      assert.equal(getStorageRecoveryState().studySetsUsingFallbackPreview, false);

      saveStudySets([...loaded, createMinimalStudySet({ id: 'set-2' })]);
      await flushPendingStorageWrites();
      assert.equal(putCounter.writes, 0);
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevLS;
      (globalThis as Record<string, unknown>).indexedDB = prevIDB;
      resetAppStorageStateForTests();
    }
  });

  it('TD-01: coalesces rapid writes in order and recovers cleanly on retryInitAppStorage', async () => {
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
    const storeData = new Map<string, Uint8Array>();
    const writes: Array<{ key: string; data: Uint8Array }> = [];
    try {
      (globalThis as Record<string, unknown>).localStorage = createMemoryLocalStorage();
      installMockIndexedDb({ mode: 'missing', initialData: storeData, writes });
      resetAppStorageStateForTests();

      await initAppStorage();
      const initialWrites = writes.length;
      saveStudySets([createMinimalStudySet({ id: 'set-v1', title: 'Versi 1' })]);
      saveStudySets([createMinimalStudySet({ id: 'set-v2', title: 'Versi 2' })]);
      await flushPendingStorageWrites();

      assert.equal(writes.length, initialWrites + 1, 'Dua mutasi cepat harus ter-coalesce menjadi 1 write');

      // Reload from found IDB
      installMockIndexedDb({ mode: 'found', initialData: storeData, writes });
      resetAppStorageStateForTests();
      await initAppStorage();
      const reloaded = loadStudySets();
      assert.equal(reloaded[0]?.id, 'set-v2');
      assert.equal(reloaded[0]?.title, 'Versi 2');

      // Retry after transient error clears block
      installMockIndexedDb({ mode: 'error', initialData: storeData });
      resetAppStorageStateForTests();
      await initAppStorage();
      assert.equal(getStorageRecoveryState().studySetsReadFailed, true);

      installMockIndexedDb({ mode: 'found', initialData: storeData });
      const recovered = await retryInitAppStorage();
      assert.equal(recovered.studySetsReadFailed, false);
      assert.equal(loadStudySets()[0]?.id, 'set-v2');
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevLS;
      (globalThis as Record<string, unknown>).indexedDB = prevIDB;
      resetAppStorageStateForTests();
    }
  });

  it('TD-01: reports idb_write_failed cleanly when IndexedDB transaction aborts', async () => {
    const prevLS = (globalThis as Record<string, unknown>).localStorage;
    const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
    try {
      (globalThis as Record<string, unknown>).localStorage = createMemoryLocalStorage();
      installMockIndexedDb({ mode: 'abort_write' });
      resetAppStorageStateForTests();

      await initAppStorage();
      saveStudySets([createMinimalStudySet({ id: 'set-abort' })]);
      await flushPendingStorageWrites();

      assert.equal(getLastStorageError()?.code, 'idb_write_failed');
    } finally {
      (globalThis as Record<string, unknown>).localStorage = prevLS;
      (globalThis as Record<string, unknown>).indexedDB = prevIDB;
      resetAppStorageStateForTests();
    }
  });

  it('TD-03: reconciles all P2-P7 learning state when AI rewrite flips false -> true', () => {
    const q = makeRewriteQuestion();
    const initialKg = {
      id: 'kg-test-1',
      title: 'Passive Voice KG',
      rootNodeId: 'c-passive',
      version: 2,
      nodes: [
        {
          id: 'c-passive',
          label: 'Passive Voice',
          canonicalName: 'passive voice',
          entityType: 'concept' as const,
          layer: 'conceptual' as const,
          summary: 'Kalimat pasif menekankan objek.',
          definition: 'Kalimat pasif menekankan objek.',
          stage: 1,
          keywords: ['passive', 'voice'],
          evidenceIds: [],
          extractionMethod: 'direct' as const,
          confidence: 0.9,
          masteryScore: 60,
          prerequisiteConceptIds: [],
        },
      ],
      edges: [],
      evidence: [],
      generatedAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    const kgAfterWrong = updateKnowledgeGraphMastery(initialKg, ['c-passive'], false, q.id);
    const wrongEvidence = createAssessmentEvidence({
      question: q,
      isCorrect: false,
      sourceType: 'smart_study',
      recordedAt: 1700000100000,
    });
    const wrongDiagnosis = diagnoseLearningDifficulty({
      question: q,
      userAnswerSummary: q.userRewriteAnswer || '',
      expectedAnswerSummary: 'The sample was analyzed by the researcher.',
      misconceptionTags: ['passive_be_verb'],
      recordedAt: 1700000100000,
    });

    const baseSet = createMinimalStudySet({
      questions: [q],
      mistakes: [
        {
          id: 'mst-1',
          question: q,
          userSelectedIndex: 0,
          userAnswerSummary: q.userRewriteAnswer || '',
          correctAnswerSummary: 'The sample was analyzed by the researcher.',
          source: 'smart_study',
          recordedAt: 1700000100000,
          resolved: false,
          misconceptionTags: ['passive_be_verb'],
        },
      ],
      barCompleted: 1,
      barBaseTarget: 20,
      barRemedialAdded: 1,
      barChecklistStatuses: { 'chk-1': 'needs_review' },
      knowledgeGraph: kgAfterWrong,
    });
    const syncedWrong = syncStudySetLearningState(baseSet, wrongEvidence, wrongDiagnosis, 1700000100000);
    assert.equal(syncedWrong.mistakes.length, 1);
    assert.equal(syncedWrong.barRemedialAdded, 1);
    assert.equal(syncedWrong.diagnoses?.length, 1);

    const reconciled = reconcileAiRewriteEvaluation(
      syncedWrong,
      q.id,
      {
        scorePercent: 92,
        isCorrect: true,
        passedTense: true,
        passedVoiceV3: true,
        passedObjectSubjectSwap: true,
        passedByAgent: true,
        gradedBy: 'ai_rubric',
        feedback: 'Bentuk pasif sudah tepat.',
      },
      1700000200000
    );

    assert.equal(reconciled.questions[0].userIsCorrect, true);
    assert.equal(reconciled.mistakes.length, 0);
    assert.equal(reconciled.barRemedialAdded, 0);
    assert.equal(reconciled.barChecklistStatuses?.['chk-1'], 'mastered');
    assert.equal(reconciled.diagnoses?.length, 0);
    assert.equal(reconciled.knowledgeGraph?.appliedMasteryLedger?.[q.id]?.isCorrect, true);
    assert.ok((reconciled.knowledgeGraph?.nodes[0].masteryScore ?? 0) > (kgAfterWrong.nodes[0].masteryScore ?? 0));
    const evForQ = (reconciled.learningEvidence || []).filter((e) => e.dedupeKey?.includes(`:${q.id}:`));
    assert.equal(evForQ.length, 1);
    assert.equal(evForQ[0].outcomeKind, 'correct_response');
    assert.equal(evForQ[0].evaluationMethod, 'rubric_ai');
    assert.ok(reconciled.masteryRecords && typeof reconciled.masteryRecords === 'object');
    assert.ok(reconciled.retentionStates && typeof reconciled.retentionStates === 'object');
  });

  it('TD-03: updates mistake errorTag cleanly when AI rewrite remains incorrect', () => {
    const q = makeRewriteQuestion();
    const set = createMinimalStudySet({
      questions: [q],
      mistakes: [
        {
          id: 'mst-1',
          question: q,
          userSelectedIndex: 0,
          userAnswerSummary: 'wrong',
          correctAnswerSummary: 'expected',
          source: 'smart_study',
          recordedAt: 1700000100000,
          resolved: false,
          misconceptionTags: ['old_tag'],
        },
      ],
      barRemedialAdded: 1,
    });

    const updated = reconcileAiRewriteEvaluation(set, q.id, {
      scorePercent: 40,
      isCorrect: false,
      passedTense: false,
      passedVoiceV3: true,
      passedObjectSubjectSwap: true,
      passedByAgent: true,
      gradedBy: 'ai_rubric',
      feedback: 'Tense masih kurang tepat.',
      errorTag: 'tense_shift_error',
    });

    assert.equal(updated.questions[0].userIsCorrect, false);
    assert.equal(updated.barRemedialAdded, 1);
    assert.deepEqual(updated.mistakes[0].misconceptionTags, ['tense_shift_error']);
  });

  it('TD-07: preserves customSubjectLabel across JSON export/import round-trip', () => {
    const original = createMinimalStudySet({
      subjectFocus: 'upcoming',
      customSubjectLabel: 'Biokimia Enzim',
    });
    const raw = JSON.stringify({
      schema: 'thealearn-studyset-v1',
      exportedAt: new Date().toISOString(),
      studySet: original,
    });

    const imported = parseImportedStudySetJson(raw);
    assert.equal(imported.customSubjectLabel, 'Biokimia Enzim');
    assert.equal(imported.subjectFocus, 'upcoming');
  });

  it('TD-07: rejects zip-slip entries and preserves customSubjectLabel on valid ZIP import', async () => {
    const maliciousZipBytes = fflate.zipSync({
      '../evil.txt': fflate.strToU8('malicious'),
      'studyset.json': fflate.strToU8(
        JSON.stringify({ schema: 'thealearn-studyset-package-v2', studySet: createMinimalStudySet() })
      ),
    });
    const maliciousFile = new File([maliciousZipBytes], 'bad.zip', { type: 'application/zip' });
    await assert.rejects(() => importStudySetZip(maliciousFile), /tidak aman/i);

    const validZipBytes = fflate.zipSync({
      'studyset.json': fflate.strToU8(
        JSON.stringify({
          schema: 'thealearn-studyset-package-v2',
          binaryManifest: [],
          studySet: createMinimalStudySet({ customSubjectLabel: 'Fisika Kuantum' }),
        })
      ),
    });
    const validFile = new File([validZipBytes], 'ok.zip', { type: 'application/zip' });
    const imported = await importStudySetZip(validFile);
    assert.equal(imported.customSubjectLabel, 'Fisika Kuantum');
  });

  it('TD-09: shares single-source-of-truth defaults across agentRoles, storage, and subjectFocuses', () => {
    assert.equal(STORAGE_DEFAULTS, ROLE_DEFAULTS);
    assert.equal(VALID_SUBJECT_FOCUSES.has('upcoming'), true);
    assert.equal(VALID_SUBJECT_FOCUSES.has('chemistry'), true);
  });
});

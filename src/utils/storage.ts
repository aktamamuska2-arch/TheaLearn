import {
  ApiKeySlot,
  CoarenaModel,
  ExamSession,
  FeedbackLogEntry,
  QuestionItem,
  ResearchProject,
  SlotModelOverrides,
  StudySet,
  StudySetMigrationReport,
  UiLanguage,
} from '../types';
import { CATALOG_STUDY_SETS } from '../data/catalogSets';
import { normalizeAuditSummary } from './questionAudit';
import { compressGzip, decompressGzip } from './compression';
import { computeCanonicalMaterialFingerprint } from './knowledgeGraph';
import { migrateStudySetSchema } from './schemaMigration';
import { sanitizeCustomRateLimits } from './customRateLimiter';
import { normalizeProjectId } from './geminiSmartRouter';
import { DEFAULT_SLOT_MODEL_OVERRIDES } from '../constants/agentRoles';
import { isValidSubjectFocus } from '../constants/subjectFocuses';

export { DEFAULT_SLOT_MODEL_OVERRIDES };

export interface StorageErrorEvent {
  code: 'quota_exceeded' | 'idb_write_failed' | 'idb_read_failed' | 'local_write_failed';
  key: string;
  message: string;
  occurredAt: number;
}

export type StorageRecoveryStatus =
  | 'normal'
  | 'read_failed'
  | 'write_failed'
  | 'recovering'
  | 'conflict'
  | 'recovered'
  | 'recovery_failed';

export interface StorageRecoveryState {
  status: StorageRecoveryStatus;
  idbReadFailedKeys: string[];
  idbWriteFailedKeys: string[];
  dirtyKeys: string[];
  studySetsReadFailed: boolean;
  studySetsUsingFallbackPreview: boolean;
  writesBlockedForKeys: string[];
  hasUnsavedChanges: boolean;
  isRecovering: boolean;
  conflictDetected: boolean;
  inMemoryStudySetCount: number;
  persistedStudySetCount: number;
  lastErrorCode: StorageErrorEvent['code'] | null;
  lastErrorMessage: string | null;
}

export interface StorageFlushResult {
  ok: boolean;
  failedKeys: string[];
  error?: StorageErrorEvent;
}

const storageErrorListeners = new Set<(event: StorageErrorEvent) => void>();
const storageRecoveryListeners = new Set<(state: StorageRecoveryState) => void>();
let lastStorageError: StorageErrorEvent | null = null;
let lastMigrationReports: StudySetMigrationReport[] = [];

function emitStorageError(event: StorageErrorEvent): void {
  lastStorageError = event;
  storageErrorListeners.forEach((cb) => {
    try {
      cb(event);
    } catch {
      // Listener errors should never break storage writes
    }
  });
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { name?: string; code?: number };
  return (
    record.name === 'QuotaExceededError' ||
    record.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    record.code === 22 ||
    record.code === 1014
  );
}

export function onStorageError(cb: (event: StorageErrorEvent) => void): () => void {
  storageErrorListeners.add(cb);
  return () => {
    storageErrorListeners.delete(cb);
  };
}

export function getLastStorageError(): StorageErrorEvent | null {
  return lastStorageError;
}

export function clearLastStorageError(): void {
  lastStorageError = null;
}

export function getLastMigrationReports(): StudySetMigrationReport[] {
  return [...lastMigrationReports];
}

function normalizeQuestionListAudit(items: unknown): QuestionItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    const q = item as QuestionItem;
    if (!q || typeof q !== 'object') return q;
    return q.auditSummary
      ? { ...q, auditSummary: normalizeAuditSummary(q.auditSummary) }
      : q;
  });
}

const KEYS = {
  STUDY_SETS: 'thealearn_study_sets_v1',
  ACTIVE_SET_ID: 'thealearn_active_set_id_v1',
  API_KEY_SLOTS: 'thealearn_coarena_slots_v1',
  ACTIVE_SLOT_INDEX: 'thealearn_coarena_active_slot_v1',
  SELECTED_MODEL: 'thealearn_coarena_model_v1',
  AVAILABLE_MODELS: 'thealearn_coarena_models_cache_v1',
  UI_LANGUAGE: 'thealearn_ui_lang_v1',
  FEEDBACK_LOGS: 'thealearn_feedback_logs_v1',
  EXAM_HISTORY: 'thealearn_exam_history_v1',
  RESEARCH_PROJECTS: 'thealearn_research_projects_v1',
  SLOT_MODEL_OVERRIDES: 'thealearn_slot_model_overrides_v1',
};

const IDB_STORE_NAME = 'thealearn_compressed_store_v1';
const IDB_STORE_TABLE = 'compressed_records';

function openAppStoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia.'));
      return;
    }
    const req = indexedDB.open(IDB_STORE_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_TABLE)) {
        db.createObjectStore(IDB_STORE_TABLE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB.'));
  });
}

const idbWriteQueues: Map<string, Promise<StorageFlushResult>> = new Map();
const idbPendingPayloads: Map<string, unknown> = new Map();
const idbDebounceTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
const idbReadFailedKeys: Set<string> = new Set();
const idbWriteFailedKeys: Set<string> = new Set();
const dirtyUnsavedKeys: Set<string> = new Set();
let studySetsUsingFallbackPreview = false;
let isRecoveringStorage = false;
let lastRetryFailed = false;
let recoveryJustSucceeded = false;
let pendingConflictStudySets: StudySet[] | null = null;
let inFlightRetryPromise: Promise<StorageRecoveryState> | null = null;

const IDB_WRITE_DEBOUNCE_MS = 120;

export function hasStudySetsReadError(): boolean {
  return idbReadFailedKeys.has(KEYS.STUDY_SETS);
}

function computeRecoveryStatus(): StorageRecoveryStatus {
  if (isRecoveringStorage) return 'recovering';
  if (pendingConflictStudySets !== null) return 'conflict';
  if (lastRetryFailed && idbReadFailedKeys.size > 0) return 'recovery_failed';
  if (idbReadFailedKeys.size > 0) return 'read_failed';
  if (idbWriteFailedKeys.size > 0) return 'write_failed';
  if (recoveryJustSucceeded) return 'recovered';
  return 'normal';
}

export function getStorageRecoveryState(): StorageRecoveryState {
  const failed = Array.from(idbReadFailedKeys);
  const writeFailed = Array.from(idbWriteFailedKeys);
  const dirty = Array.from(dirtyUnsavedKeys);
  return {
    status: computeRecoveryStatus(),
    idbReadFailedKeys: failed,
    idbWriteFailedKeys: writeFailed,
    dirtyKeys: dirty,
    studySetsReadFailed: idbReadFailedKeys.has(KEYS.STUDY_SETS),
    studySetsUsingFallbackPreview,
    writesBlockedForKeys: failed,
    hasUnsavedChanges: dirty.length > 0 || writeFailed.length > 0,
    isRecovering: isRecoveringStorage,
    conflictDetected: pendingConflictStudySets !== null,
    inMemoryStudySetCount: cachedStudySets?.length ?? 0,
    persistedStudySetCount: pendingConflictStudySets?.length ?? 0,
    lastErrorCode: lastStorageError?.code ?? null,
    lastErrorMessage: lastStorageError?.message ?? null,
  };
}

function notifyRecoveryListeners(): void {
  const snapshot = getStorageRecoveryState();
  storageRecoveryListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Never break storage operations due to listener errors
    }
  });
}

export function onStorageRecoveryStateChange(
  cb: (state: StorageRecoveryState) => void
): () => void {
  storageRecoveryListeners.add(cb);
  return () => {
    storageRecoveryListeners.delete(cb);
  };
}

export function dismissRecoverySuccessBanner(): void {
  if (recoveryJustSucceeded) {
    recoveryJustSucceeded = false;
    notifyRecoveryListeners();
  }
}

async function writeCompressedIdbNow(
  key: string,
  data: unknown
): Promise<{ ok: boolean; error?: StorageErrorEvent }> {
  try {
    const compressed = await compressGzip(data);
    const db = await openAppStoreDb();
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = (fn: () => void) => {
        if (settled) return;
        settled = true;
        try {
          db.close();
        } catch {
          // Ignore close errors
        }
        fn();
      };
      const tx = db.transaction(IDB_STORE_TABLE, 'readwrite');
      const store = tx.objectStore(IDB_STORE_TABLE);
      store.put({ key, data: compressed, updatedAt: Date.now() });
      tx.oncomplete = () => done(() => resolve());
      tx.onerror = () => done(() => reject(tx.error || new Error('IndexedDB transaction error')));
      tx.onabort = () => done(() => reject(tx.error || new Error('IndexedDB transaction aborted')));
    });
    const hadWriteFailure = idbWriteFailedKeys.delete(key);
    dirtyUnsavedKeys.delete(key);
    if (hadWriteFailure) {
      if (idbWriteFailedKeys.size === 0 && idbReadFailedKeys.size === 0) {
        lastStorageError = null;
      }
      notifyRecoveryListeners();
    }
    return { ok: true };
  } catch (err) {
    console.warn(`Gagal menulis compressed IndexedDB untuk ${key}:`, err);
    const event: StorageErrorEvent = {
      code: isQuotaExceededError(err) ? 'quota_exceeded' : 'idb_write_failed',
      key,
      message: err instanceof Error ? err.message : 'Gagal menulis data ke IndexedDB.',
      occurredAt: Date.now(),
    };
    idbWriteFailedKeys.add(key);
    dirtyUnsavedKeys.add(key);
    recoveryJustSucceeded = false;
    emitStorageError(event);
    notifyRecoveryListeners();
    return { ok: false, error: event };
  }
}

function enqueueIdbWriteNow(key: string): Promise<StorageFlushResult> {
  if (idbReadFailedKeys.has(key)) {
    idbPendingPayloads.delete(key);
    return Promise.resolve({
      ok: false,
      failedKeys: [key],
      error: lastStorageError ?? undefined,
    });
  }
  const prev = idbWriteQueues.get(key) ?? Promise.resolve<StorageFlushResult>({ ok: true, failedKeys: [] });
  const next: Promise<StorageFlushResult> = prev
    .catch(() => ({ ok: false, failedKeys: [key] }))
    .then(async () => {
      const failedKeys = new Set<string>();
      let lastErr: StorageErrorEvent | undefined;
      while (idbPendingPayloads.has(key)) {
        if (idbReadFailedKeys.has(key)) {
          idbPendingPayloads.delete(key);
          failedKeys.add(key);
          return { ok: false, failedKeys: Array.from(failedKeys), error: lastStorageError ?? undefined };
        }
        const latest = idbPendingPayloads.get(key);
        idbPendingPayloads.delete(key);
        const res = await writeCompressedIdbNow(key, latest);
        if (!res.ok) {
          failedKeys.add(key);
          lastErr = res.error;
        }
      }
      return {
        ok: failedKeys.size === 0,
        failedKeys: Array.from(failedKeys),
        ...(lastErr ? { error: lastErr } : {}),
      };
    });
  const tracked = next.finally(() => {
    if (idbWriteQueues.get(key) === tracked) {
      idbWriteQueues.delete(key);
    }
  });
  idbWriteQueues.set(key, tracked);
  return tracked;
}

function writeCompressedIdb(
  key: string,
  data: unknown,
  options?: { immediate?: boolean }
): Promise<StorageFlushResult> {
  if (idbReadFailedKeys.has(key)) {
    dirtyUnsavedKeys.add(key);
    const event: StorageErrorEvent = {
      code: 'idb_read_failed',
      key,
      message:
        'Penulisan otomatis ke IndexedDB ditahan sementara karena pembacaan awal gagal agar data asli tidak tertimpa.',
      occurredAt: Date.now(),
    };
    emitStorageError(event);
    notifyRecoveryListeners();
    return Promise.resolve({ ok: false, failedKeys: [key], error: event });
  }

  idbPendingPayloads.set(key, data);
  const existingTimer = idbDebounceTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    idbDebounceTimers.delete(key);
  }

  if (options?.immediate) {
    return enqueueIdbWriteNow(key);
  }

  const timer = setTimeout(() => {
    idbDebounceTimers.delete(key);
    void enqueueIdbWriteNow(key);
  }, IDB_WRITE_DEBOUNCE_MS);
  idbDebounceTimers.set(key, timer);
  return idbWriteQueues.get(key) ?? Promise.resolve({ ok: true, failedKeys: [] });
}

export async function flushPendingStorageWrites(): Promise<StorageFlushResult> {
  const timerEntries = Array.from(idbDebounceTimers.entries());
  for (const [key, timer] of timerEntries) {
    clearTimeout(timer);
    idbDebounceTimers.delete(key);
    if (idbPendingPayloads.has(key)) {
      void enqueueIdbWriteNow(key);
    }
  }
  for (const key of Array.from(idbPendingPayloads.keys())) {
    if (!idbWriteQueues.has(key)) {
      void enqueueIdbWriteNow(key);
    }
  }
  const failedKeys = new Set<string>();
  let lastError: StorageErrorEvent | undefined;
  while (idbWriteQueues.size > 0) {
    const results = await Promise.all(Array.from(idbWriteQueues.values()));
    for (const res of results) {
      if (!res.ok) {
        for (const k of res.failedKeys) failedKeys.add(k);
        if (res.error) lastError = res.error;
      }
    }
  }
  return {
    ok: failedKeys.size === 0 && idbWriteFailedKeys.size === 0,
    failedKeys: Array.from(new Set([...failedKeys, ...idbWriteFailedKeys])),
    ...(lastError ? { error: lastError } : {}),
  };
}

type IdbReadResult<T> =
  | { status: 'found'; data: T }
  | { status: 'missing' }
  | { status: 'error'; error?: unknown };

async function readCompressedIdbResult<T>(key: string): Promise<IdbReadResult<T>> {
  let db: IDBDatabase | null = null;
  try {
    db = await openAppStoreDb();
    const openDb = db;
    const record = await new Promise<{ key: string; data: Uint8Array } | null>((resolve, reject) => {
      const tx = openDb.transaction(IDB_STORE_TABLE, 'readonly');
      const store = tx.objectStore(IDB_STORE_TABLE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as { key: string; data: Uint8Array } | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB read transaction aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB read transaction error'));
    });
    openDb.close();
    db = null;
    if (!record || !record.data) return { status: 'missing' };
    const decoded = await decompressGzip<T>(record.data);
    return { status: 'found', data: decoded };
  } catch (err) {
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore close errors
      }
    }
    return { status: 'error', error: err };
  }
}

// In-memory cache for ultra-fast zero-latency reads
let cachedStudySets: StudySet[] | null = null;
let cachedExamHistory: ExamSession[] | null = null;
let cachedResearchProjects: ResearchProject[] | null = null;
const hydrationListeners: Set<() => void> = new Set();
let isStorageHydrated = false;
let initStoragePromise: Promise<void> | null = null;

export function isAppStorageHydrated(): boolean {
  return isStorageHydrated;
}

export function resetAppStorageStateForTests(): void {
  for (const timer of idbDebounceTimers.values()) {
    clearTimeout(timer);
  }
  idbDebounceTimers.clear();
  idbPendingPayloads.clear();
  idbWriteQueues.clear();
  idbReadFailedKeys.clear();
  idbWriteFailedKeys.clear();
  dirtyUnsavedKeys.clear();
  studySetsUsingFallbackPreview = false;
  isRecoveringStorage = false;
  lastRetryFailed = false;
  recoveryJustSucceeded = false;
  pendingConflictStudySets = null;
  inFlightRetryPromise = null;
  cachedStudySets = null;
  cachedExamHistory = null;
  cachedResearchProjects = null;
  isStorageHydrated = false;
  initStoragePromise = null;
  lastStorageError = null;
  hydrationListeners.clear();
  storageRecoveryListeners.clear();
}

export function onStorageHydrated(cb: () => void): () => void {
  hydrationListeners.add(cb);
  if (isStorageHydrated) {
    cb();
  }
  return () => {
    hydrationListeners.delete(cb);
  };
}

/**
 * Initialize high-capacity storage:
 * Loads compressed data from IndexedDB, migrates legacy localStorage data,
 * and notifies subscribers once hydrated (single-flight).
 */
export async function initAppStorage(): Promise<void> {
  if (isStorageHydrated) return;
  if (initStoragePromise) return initStoragePromise;

  initStoragePromise = (async () => {
    try {
      // 1. Study sets
      const idbSetsRes = await readCompressedIdbResult<StudySet[]>(KEYS.STUDY_SETS);
      if (idbSetsRes.status === 'found' && Array.isArray(idbSetsRes.data) && idbSetsRes.data.length > 0) {
        idbReadFailedKeys.delete(KEYS.STUDY_SETS);
        studySetsUsingFallbackPreview = false;
        cachedStudySets = sanitizeLoadedStudySets(idbSetsRes.data);
      } else if (idbSetsRes.status === 'error') {
        idbReadFailedKeys.add(KEYS.STUDY_SETS);
        const legacy = safeRead<StudySet[] | null>(KEYS.STUDY_SETS, null);
        if (legacy && Array.isArray(legacy) && legacy.length > 0) {
          studySetsUsingFallbackPreview = false;
          cachedStudySets = sanitizeLoadedStudySets(legacy);
        } else {
          // Read-only fallback preview: NEVER allow automatic IDB overwrite on failure
          studySetsUsingFallbackPreview = true;
          cachedStudySets = [...CATALOG_STUDY_SETS];
        }
        emitStorageError({
          code: 'idb_read_failed',
          key: KEYS.STUDY_SETS,
          message:
            idbSetsRes.error instanceof Error
              ? `Gagal membaca IndexedDB (${idbSetsRes.error.message}). Penulisan otomatis ditahan untuk mencegah kehilangan data.`
              : 'Gagal membaca IndexedDB. Penulisan otomatis ditahan untuk mencegah kehilangan data.',
          occurredAt: Date.now(),
        });
      } else {
        idbReadFailedKeys.delete(KEYS.STUDY_SETS);
        studySetsUsingFallbackPreview = false;
        const legacy = safeRead<StudySet[] | null>(KEYS.STUDY_SETS, null);
        if (legacy && Array.isArray(legacy) && legacy.length > 0) {
          cachedStudySets = sanitizeLoadedStudySets(legacy);
          await writeCompressedIdb(KEYS.STUDY_SETS, cachedStudySets, { immediate: true });
        } else {
          cachedStudySets = [...CATALOG_STUDY_SETS];
          await writeCompressedIdb(KEYS.STUDY_SETS, cachedStudySets, { immediate: true });
        }
      }

      // 2. Exam history
      const idbExamsRes = await readCompressedIdbResult<ExamSession[]>(KEYS.EXAM_HISTORY);
      if (idbExamsRes.status === 'found' && Array.isArray(idbExamsRes.data)) {
        idbReadFailedKeys.delete(KEYS.EXAM_HISTORY);
        cachedExamHistory = idbExamsRes.data.map((ex) => ({
          ...ex,
          questions: normalizeQuestionListAudit(ex.questions),
        }));
      } else if (idbExamsRes.status === 'error') {
        idbReadFailedKeys.add(KEYS.EXAM_HISTORY);
        const legacy = safeRead<ExamSession[]>(KEYS.EXAM_HISTORY, []);
        cachedExamHistory = legacy.map((ex) => ({
          ...ex,
          questions: normalizeQuestionListAudit(ex.questions),
        }));
        emitStorageError({
          code: 'idb_read_failed',
          key: KEYS.EXAM_HISTORY,
          message: 'Gagal membaca riwayat ujian dari IndexedDB. Penulisan otomatis ditahan.',
          occurredAt: Date.now(),
        });
      } else {
        idbReadFailedKeys.delete(KEYS.EXAM_HISTORY);
        const legacy = safeRead<ExamSession[]>(KEYS.EXAM_HISTORY, []);
        cachedExamHistory = legacy.map((ex) => ({
          ...ex,
          questions: normalizeQuestionListAudit(ex.questions),
        }));
        if (cachedExamHistory.length > 0) {
          await writeCompressedIdb(KEYS.EXAM_HISTORY, cachedExamHistory, { immediate: true });
        }
      }

      // 3. Research projects
      const idbProjectsRes = await readCompressedIdbResult<ResearchProject[]>(KEYS.RESEARCH_PROJECTS);
      if (idbProjectsRes.status === 'found' && Array.isArray(idbProjectsRes.data)) {
        idbReadFailedKeys.delete(KEYS.RESEARCH_PROJECTS);
        cachedResearchProjects = idbProjectsRes.data;
      } else if (idbProjectsRes.status === 'error') {
        idbReadFailedKeys.add(KEYS.RESEARCH_PROJECTS);
        cachedResearchProjects = safeRead<ResearchProject[]>(KEYS.RESEARCH_PROJECTS, []);
        emitStorageError({
          code: 'idb_read_failed',
          key: KEYS.RESEARCH_PROJECTS,
          message: 'Gagal membaca proyek riset dari IndexedDB. Penulisan otomatis ditahan.',
          occurredAt: Date.now(),
        });
      } else {
        idbReadFailedKeys.delete(KEYS.RESEARCH_PROJECTS);
        const legacy = safeRead<ResearchProject[]>(KEYS.RESEARCH_PROJECTS, []);
        cachedResearchProjects = legacy;
        if (cachedResearchProjects.length > 0) {
          await writeCompressedIdb(KEYS.RESEARCH_PROJECTS, cachedResearchProjects, { immediate: true });
        }
      }

      isStorageHydrated = true;
      for (const listener of hydrationListeners) {
        try {
          listener();
        } catch (err) {
          console.error('Error in storage hydration listener:', err);
        }
      }
      notifyRecoveryListeners();
    } catch (err) {
      console.error('initAppStorage error:', err);
      idbReadFailedKeys.add(KEYS.STUDY_SETS);
      idbReadFailedKeys.add(KEYS.EXAM_HISTORY);
      idbReadFailedKeys.add(KEYS.RESEARCH_PROJECTS);
      if (!cachedStudySets) {
        studySetsUsingFallbackPreview = true;
        cachedStudySets = [...CATALOG_STUDY_SETS];
      }
      isStorageHydrated = true;
      emitStorageError({
        code: 'idb_read_failed',
        key: KEYS.STUDY_SETS,
        message: 'Inisialisasi penyimpanan gagal. Penulisan otomatis ditahan untuk menjaga data.',
        occurredAt: Date.now(),
      });
      for (const listener of hydrationListeners) {
        try {
          listener();
        } catch (listenerErr) {
          console.error('Error in storage hydration listener:', listenerErr);
        }
      }
      // Notify UI listeners after initialization finishes
      notifyRecoveryListeners();
    } finally {
      initStoragePromise = null;
    }
  })();

  return initStoragePromise;
}

export async function retryInitAppStorage(): Promise<StorageRecoveryState> {
  if (inFlightRetryPromise) {
    return inFlightRetryPromise;
  }

  const run = (async (): Promise<StorageRecoveryState> => {
    const hadReadFailure = idbReadFailedKeys.size > 0;
    const hadDirtyStudySets = dirtyUnsavedKeys.has(KEYS.STUDY_SETS);
    const prevInMemoryStudySets = cachedStudySets ? [...cachedStudySets] : null;
    const hadDirtyExams = dirtyUnsavedKeys.has(KEYS.EXAM_HISTORY);
    const prevInMemoryExams = cachedExamHistory ? [...cachedExamHistory] : null;
    const hadDirtyProjects = dirtyUnsavedKeys.has(KEYS.RESEARCH_PROJECTS);
    const prevInMemoryProjects = cachedResearchProjects ? [...cachedResearchProjects] : null;

    isRecoveringStorage = true;
    lastRetryFailed = false;
    recoveryJustSucceeded = false;
    notifyRecoveryListeners();

    try {
      // 1. Re-check Study Sets without discarding unsaved in-memory edits
      const idbSetsRes = await readCompressedIdbResult<StudySet[]>(KEYS.STUDY_SETS);
      if (idbSetsRes.status === 'found' && Array.isArray(idbSetsRes.data) && idbSetsRes.data.length > 0) {
        const persistedSets = sanitizeLoadedStudySets(idbSetsRes.data);
        if (hadDirtyStudySets && prevInMemoryStudySets) {
          // Conflict: preserve in-memory changes and let user choose explicitly
          cachedStudySets = prevInMemoryStudySets;
          pendingConflictStudySets = persistedSets;
          idbReadFailedKeys.add(KEYS.STUDY_SETS);
        } else {
          pendingConflictStudySets = null;
          idbReadFailedKeys.delete(KEYS.STUDY_SETS);
          studySetsUsingFallbackPreview = false;
          cachedStudySets = persistedSets;
        }
      } else if (idbSetsRes.status === 'error') {
        idbReadFailedKeys.add(KEYS.STUDY_SETS);
        if (prevInMemoryStudySets) cachedStudySets = prevInMemoryStudySets;
        emitStorageError({
          code: 'idb_read_failed',
          key: KEYS.STUDY_SETS,
          message:
            idbSetsRes.error instanceof Error
              ? `Percobaan ulang gagal membaca IndexedDB (${idbSetsRes.error.message}). Penulisan otomatis tetap ditahan.`
              : 'Percobaan ulang gagal membaca IndexedDB. Penulisan otomatis tetap ditahan.',
          occurredAt: Date.now(),
        });
      } else {
        // Missing in IDB: never overwrite unsaved in-memory sets with catalog preview
        idbReadFailedKeys.delete(KEYS.STUDY_SETS);
        pendingConflictStudySets = null;
        if (hadDirtyStudySets && prevInMemoryStudySets) {
          cachedStudySets = prevInMemoryStudySets;
          studySetsUsingFallbackPreview = false;
          await writeCompressedIdb(KEYS.STUDY_SETS, prevInMemoryStudySets, { immediate: true });
        } else if (prevInMemoryStudySets && prevInMemoryStudySets.length > 0) {
          cachedStudySets = prevInMemoryStudySets;
          if (!studySetsUsingFallbackPreview) {
            await writeCompressedIdb(KEYS.STUDY_SETS, prevInMemoryStudySets, { immediate: true });
          }
        }
      }

      // 2. Re-check Exam History
      const idbExamsRes = await readCompressedIdbResult<ExamSession[]>(KEYS.EXAM_HISTORY);
      if (idbExamsRes.status === 'found' && Array.isArray(idbExamsRes.data)) {
        if (hadDirtyExams && prevInMemoryExams) {
          cachedExamHistory = prevInMemoryExams;
          idbReadFailedKeys.delete(KEYS.EXAM_HISTORY);
          await writeCompressedIdb(KEYS.EXAM_HISTORY, prevInMemoryExams, { immediate: true });
        } else {
          idbReadFailedKeys.delete(KEYS.EXAM_HISTORY);
          cachedExamHistory = idbExamsRes.data.map((ex) => ({
            ...ex,
            questions: normalizeQuestionListAudit(ex.questions),
          }));
        }
      } else if (idbExamsRes.status === 'error') {
        idbReadFailedKeys.add(KEYS.EXAM_HISTORY);
      } else {
        idbReadFailedKeys.delete(KEYS.EXAM_HISTORY);
        if (hadDirtyExams && prevInMemoryExams) {
          await writeCompressedIdb(KEYS.EXAM_HISTORY, prevInMemoryExams, { immediate: true });
        }
      }

      // 3. Re-check Research Projects
      const idbProjectsRes = await readCompressedIdbResult<ResearchProject[]>(KEYS.RESEARCH_PROJECTS);
      if (idbProjectsRes.status === 'found' && Array.isArray(idbProjectsRes.data)) {
        if (hadDirtyProjects && prevInMemoryProjects) {
          cachedResearchProjects = prevInMemoryProjects;
          idbReadFailedKeys.delete(KEYS.RESEARCH_PROJECTS);
          await writeCompressedIdb(KEYS.RESEARCH_PROJECTS, prevInMemoryProjects, { immediate: true });
        } else {
          idbReadFailedKeys.delete(KEYS.RESEARCH_PROJECTS);
          cachedResearchProjects = idbProjectsRes.data;
        }
      } else if (idbProjectsRes.status === 'error') {
        idbReadFailedKeys.add(KEYS.RESEARCH_PROJECTS);
      } else {
        idbReadFailedKeys.delete(KEYS.RESEARCH_PROJECTS);
        if (hadDirtyProjects && prevInMemoryProjects) {
          await writeCompressedIdb(KEYS.RESEARCH_PROJECTS, prevInMemoryProjects, { immediate: true });
        }
      }

      // Also retry any keys that failed writing previously (not in conflict/read-failed)
      if (idbWriteFailedKeys.has(KEYS.STUDY_SETS) && !idbReadFailedKeys.has(KEYS.STUDY_SETS) && cachedStudySets) {
        await writeCompressedIdb(KEYS.STUDY_SETS, cachedStudySets, { immediate: true });
      }
      if (idbWriteFailedKeys.has(KEYS.EXAM_HISTORY) && !idbReadFailedKeys.has(KEYS.EXAM_HISTORY) && cachedExamHistory) {
        await writeCompressedIdb(KEYS.EXAM_HISTORY, cachedExamHistory, { immediate: true });
      }
      if (idbWriteFailedKeys.has(KEYS.RESEARCH_PROJECTS) && !idbReadFailedKeys.has(KEYS.RESEARCH_PROJECTS) && cachedResearchProjects) {
        await writeCompressedIdb(KEYS.RESEARCH_PROJECTS, cachedResearchProjects, { immediate: true });
      }

      isStorageHydrated = true;
      if (pendingConflictStudySets !== null) {
        lastRetryFailed = false;
        recoveryJustSucceeded = false;
      } else if (idbReadFailedKeys.size > 0 || idbWriteFailedKeys.size > 0) {
        lastRetryFailed = hadReadFailure || idbReadFailedKeys.size > 0;
        recoveryJustSucceeded = false;
      } else {
        lastRetryFailed = false;
        recoveryJustSucceeded = true;
        lastStorageError = null;
      }
    } catch (err) {
      lastRetryFailed = true;
      recoveryJustSucceeded = false;
      emitStorageError({
        code: 'idb_read_failed',
        key: KEYS.STUDY_SETS,
        message:
          err instanceof Error
            ? `Pemulihan penyimpanan gagal (${err.message}). Data memori sementara tetap aman.`
            : 'Pemulihan penyimpanan gagal. Data memori sementara tetap aman.',
        occurredAt: Date.now(),
      });
    } finally {
      isRecoveringStorage = false;
      inFlightRetryPromise = null;
      notifyRecoveryListeners();
    }

    return getStorageRecoveryState();
  })();

  inFlightRetryPromise = run;
  return run;
}

/**
 * Explicit user conflict resolution: discard unsaved in-memory StudySets
 * and adopt the persisted IndexedDB snapshot.
 */
export function resolveStorageConflictUsePersisted(): {
  studySets: StudySet[] | null;
  state: StorageRecoveryState;
} {
  if (!pendingConflictStudySets) {
    return { studySets: cachedStudySets, state: getStorageRecoveryState() };
  }
  cachedStudySets = pendingConflictStudySets;
  pendingConflictStudySets = null;
  idbReadFailedKeys.delete(KEYS.STUDY_SETS);
  idbWriteFailedKeys.delete(KEYS.STUDY_SETS);
  dirtyUnsavedKeys.delete(KEYS.STUDY_SETS);
  studySetsUsingFallbackPreview = false;
  lastRetryFailed = false;
  if (idbReadFailedKeys.size === 0 && idbWriteFailedKeys.size === 0) {
    recoveryJustSucceeded = true;
    lastStorageError = null;
  }
  notifyRecoveryListeners();
  return { studySets: cachedStudySets, state: getStorageRecoveryState() };
}

/**
 * Explicit user conflict resolution: keep unsaved in-memory StudySets
 * and immediately persist them to IndexedDB (verifying actual write success).
 */
export async function resolveStorageConflictKeepInMemory(): Promise<StorageRecoveryState> {
  if (!cachedStudySets) {
    return getStorageRecoveryState();
  }
  const setsToPersist = cachedStudySets;
  pendingConflictStudySets = null;
  idbReadFailedKeys.delete(KEYS.STUDY_SETS);
  studySetsUsingFallbackPreview = false;

  const res = await writeCompressedIdb(KEYS.STUDY_SETS, setsToPersist, { immediate: true });
  if (res.ok && idbReadFailedKeys.size === 0 && idbWriteFailedKeys.size === 0) {
    lastRetryFailed = false;
    recoveryJustSucceeded = true;
    lastStorageError = null;
  } else {
    lastRetryFailed = true;
    recoveryJustSucceeded = false;
  }
  notifyRecoveryListeners();
  return getStorageRecoveryState();
}

export function createInitialSlots(): ApiKeySlot[] {
  return Array.from({ length: 6 }, (_, idx) => ({
    slotIndex: idx + 1,
    label: `Key ${idx + 1}`,
    apiKey: '',
    status: 'empty',
    requestCount: 0,
  }));
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const MAX_LOCAL_CACHE_BYTES = 800_000;

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    emitStorageError({
      code: isQuotaExceededError(err) ? 'quota_exceeded' : 'local_write_failed',
      key,
      message: err instanceof Error ? err.message : 'Gagal menyimpan data ke localStorage.',
      occurredAt: Date.now(),
    });
  }
}

function safeWriteBoundedCache(key: string, value: unknown): void {
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length <= MAX_LOCAL_CACHE_BYTES) {
      localStorage.setItem(key, serialized);
    } else {
      // Data lives in compressed IndexedDB; keep localStorage uncluttered
      localStorage.removeItem(key);
    }
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }
}

export function sanitizeLoadedStudySets(saved: StudySet[]): StudySet[] {
  const reports: StudySetMigrationReport[] = [];
  const results: StudySet[] = [];

  for (const s of saved) {
    const migration = migrateStudySetSchema(s);
    const { studySet: migrated, ...report } = migration;
    reports.push(report);
    if (!migrated) continue;

    results.push({
      ...migrated,
      subjectFocus: isValidSubjectFocus(migrated.subjectFocus)
        ? migrated.subjectFocus
        : 'general',
      explanationLanguage:
        migrated.explanationLanguage === 'id' ||
        migrated.explanationLanguage === 'en' ||
        migrated.explanationLanguage === 'auto'
          ? migrated.explanationLanguage
          : 'auto',
      optionCount: migrated.optionCount === 5 ? 5 : 4,
      mindMap: migrated.mindMap ?? null,
      knowledgeGraph: migrated.knowledgeGraph ?? null,
      questions: normalizeQuestionListAudit(migrated.questions),
      mistakes: Array.isArray(migrated.mistakes)
        ? migrated.mistakes.map((m) =>
            m?.question?.auditSummary
              ? {
                  ...m,
                  question: {
                    ...m.question,
                    auditSummary: normalizeAuditSummary(m.question.auditSummary),
                  },
                }
              : m
          )
        : [],
      weakSpotAnalysis: migrated.weakSpotAnalysis ?? null,
      barBaseTarget:
        typeof migrated.barBaseTarget === 'number' && migrated.barBaseTarget > 0
          ? migrated.barBaseTarget
          : 20,
      barCompleted: typeof migrated.barCompleted === 'number' ? migrated.barCompleted : 0,
      barRemedialAdded:
        typeof migrated.barRemedialAdded === 'number' ? migrated.barRemedialAdded : 0,
      barChecklistStatuses:
        migrated.barChecklistStatuses && typeof migrated.barChecklistStatuses === 'object'
          ? migrated.barChecklistStatuses
          : {},
      completedStarChecklists: Array.isArray(migrated.completedStarChecklists)
        ? migrated.completedStarChecklists
        : [],
      feynmanSessions:
        migrated.feynmanSessions && typeof migrated.feynmanSessions === 'object'
          ? migrated.feynmanSessions
          : {},
    });
  }

  lastMigrationReports = reports;
  return results;
}

export function loadStudySets(): StudySet[] {
  if (cachedStudySets && cachedStudySets.length > 0) {
    return cachedStudySets;
  }
  const saved = safeRead<StudySet[] | null>(KEYS.STUDY_SETS, null);
  if (!saved || !Array.isArray(saved) || saved.length === 0) {
    cachedStudySets = [...CATALOG_STUDY_SETS];
    return cachedStudySets;
  }
  cachedStudySets = sanitizeLoadedStudySets(saved);
  return cachedStudySets;
}

export function computeMaterialFingerprint(
  studySet: Pick<StudySet, 'title' | 'promptTopic' | 'materials'>
): string {
  return computeCanonicalMaterialFingerprint(studySet);
}

export function saveStudySets(sets: StudySet[]): void {
  cachedStudySets = sets;
  if (idbReadFailedKeys.has(KEYS.STUDY_SETS)) {
    dirtyUnsavedKeys.add(KEYS.STUDY_SETS);
    emitStorageError({
      code: 'idb_read_failed',
      key: KEYS.STUDY_SETS,
      message:
        'Perubahan disimpan hanya di memori sementara karena pembacaan IndexedDB gagal. Data asli tidak ditimpa.',
      occurredAt: Date.now(),
    });
    notifyRecoveryListeners();
    return;
  }
  // Primary persistence: gzip-compressed IndexedDB (coalesced sequential writes)
  void writeCompressedIdb(KEYS.STUDY_SETS, sets);
  // Bounded cache in localStorage only when small (<800 KB) for instant boot
  safeWriteBoundedCache(KEYS.STUDY_SETS, sets);
}

export function loadActiveSetId(sets: StudySet[]): string {
  const saved = safeRead<string | null>(KEYS.ACTIVE_SET_ID, null);
  if (saved && sets.some((s) => s.id === saved)) {
    return saved;
  }
  return sets[0]?.id ?? '';
}

export function saveActiveSetId(id: string): void {
  safeWrite(KEYS.ACTIVE_SET_ID, id);
}

export function loadApiKeySlots(): ApiKeySlot[] {
  const saved = safeRead<ApiKeySlot[] | null>(KEYS.API_KEY_SLOTS, null);
  if (!saved || !Array.isArray(saved) || saved.length !== 6) {
    return createInitialSlots();
  }
  const now = Date.now();
  return saved.map((slot, idx) => {
    const hasKey = typeof slot.apiKey === 'string' && slot.apiKey.trim().length > 0;
    const cooldownExpired =
      slot.status === 'exhausted' &&
      typeof slot.cooldownUntil === 'number' &&
      slot.cooldownUntil <= now;
    const status = !hasKey
      ? 'empty'
      : slot.status === 'empty' || cooldownExpired
      ? 'ready'
      : slot.status;

    const customRateLimits = sanitizeCustomRateLimits(slot.customRateLimits);

    return {
      slotIndex: idx + 1,
      label: slot.label || `Key ${idx + 1}`,
      apiKey: typeof slot.apiKey === 'string' ? slot.apiKey : '',
      provider:
        slot.provider === 'groq' ||
        slot.provider === 'gemini' ||
        slot.provider === 'coarena' ||
        slot.provider === 'custom'
          ? slot.provider
          : undefined,
      ...(typeof slot.customBaseUrl === 'string' && slot.customBaseUrl.trim()
        ? { customBaseUrl: slot.customBaseUrl.trim() }
        : {}),
      ...(slot.customApiFormat === 'openai' || slot.customApiFormat === 'anthropic'
        ? { customApiFormat: slot.customApiFormat }
        : {}),
      ...(typeof slot.customModel === 'string' && slot.customModel.trim()
        ? { customModel: slot.customModel.trim() }
        : {}),
      ...(customRateLimits ? { customRateLimits } : {}),
      ...(typeof slot.projectId === 'string' && normalizeProjectId(slot.projectId)
        ? { projectId: normalizeProjectId(slot.projectId) }
        : {}),
      status,
      lastError: cooldownExpired ? undefined : slot.lastError,
      lastUsedAt: slot.lastUsedAt,
      cooldownUntil: cooldownExpired ? undefined : slot.cooldownUntil,
      requestCount: typeof slot.requestCount === 'number' ? slot.requestCount : 0,
    };
  });
}

export function saveApiKeySlots(slots: ApiKeySlot[]): void {
  safeWrite(KEYS.API_KEY_SLOTS, slots);
}

export function loadActiveSlotIndex(): number {
  const idx = safeRead<number>(KEYS.ACTIVE_SLOT_INDEX, 1);
  return idx >= 1 && idx <= 6 ? idx : 1;
}

export function saveActiveSlotIndex(slotIndex: number): void {
  safeWrite(KEYS.ACTIVE_SLOT_INDEX, slotIndex);
}

export function loadSelectedModel(): string {
  const saved = safeRead<string>(KEYS.SELECTED_MODEL, 'gemini-helium');
  if (!saved || saved === 'ministral-3-3b') {
    return 'gemini-helium';
  }
  return saved;
}

export function saveSelectedModel(modelId: string): void {
  safeWrite(KEYS.SELECTED_MODEL, modelId);
}

export const AVAILABLE_MODELS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedModelsEnvelope {
  cachedAt: number;
  models: CoarenaModel[];
}

export function loadAvailableModels(): CoarenaModel[] {
  const raw = safeRead<CoarenaModel[] | CachedModelsEnvelope | null>(KEYS.AVAILABLE_MODELS, null);
  if (!raw) return [];
  // Backward-compatible with legacy bare array format
  if (Array.isArray(raw)) return raw;
  if (
    typeof raw === 'object' &&
    typeof raw.cachedAt === 'number' &&
    Array.isArray(raw.models)
  ) {
    if (Date.now() - raw.cachedAt > AVAILABLE_MODELS_CACHE_TTL_MS) {
      return [];
    }
    return raw.models;
  }
  return [];
}

export function saveAvailableModels(models: CoarenaModel[]): void {
  const envelope: CachedModelsEnvelope = {
    cachedAt: Date.now(),
    models,
  };
  safeWrite(KEYS.AVAILABLE_MODELS, envelope);
}

/**
 * Clears ONLY expired temporary caches (and malformed feedback log entries).
 * NEVER removes STUDY_SETS, EXAM_HISTORY, RESEARCH_PROJECTS, or learningEvidence.
 */
export function clearExpiredCaches(options?: { forceModelCache?: boolean }): {
  clearedKeys: string[];
} {
  const clearedKeys: string[] = [];
  if (typeof localStorage === 'undefined') return { clearedKeys };

  try {
    const rawModels = localStorage.getItem(KEYS.AVAILABLE_MODELS);
    if (rawModels !== null) {
      let shouldRemove = options?.forceModelCache === true;
      if (!shouldRemove) {
        try {
          const parsed = JSON.parse(rawModels) as unknown;
          if (
            parsed &&
            typeof parsed === 'object' &&
            !Array.isArray(parsed) &&
            typeof (parsed as CachedModelsEnvelope).cachedAt === 'number'
          ) {
            shouldRemove =
              Date.now() - (parsed as CachedModelsEnvelope).cachedAt >
              AVAILABLE_MODELS_CACHE_TTL_MS;
          } else if (!Array.isArray(parsed)) {
            shouldRemove = true;
          }
        } catch {
          shouldRemove = true;
        }
      }
      if (shouldRemove) {
        localStorage.removeItem(KEYS.AVAILABLE_MODELS);
        clearedKeys.push(KEYS.AVAILABLE_MODELS);
      }
    }
  } catch {
    // Ignore read/remove failures
  }

  try {
    const rawLogs = localStorage.getItem(KEYS.FEEDBACK_LOGS);
    if (rawLogs !== null) {
      let malformed = false;
      try {
        const parsed = JSON.parse(rawLogs) as unknown;
        if (!Array.isArray(parsed)) malformed = true;
      } catch {
        malformed = true;
      }
      if (malformed) {
        localStorage.removeItem(KEYS.FEEDBACK_LOGS);
        clearedKeys.push(KEYS.FEEDBACK_LOGS);
      }
    }
  } catch {
    // Ignore read/remove failures
  }

  return { clearedKeys };
}

export function loadUiLanguage(): UiLanguage {
  const lang = safeRead<string>(KEYS.UI_LANGUAGE, 'id');
  return lang === 'en' ? 'en' : 'id';
}

export function saveUiLanguage(lang: UiLanguage): void {
  safeWrite(KEYS.UI_LANGUAGE, lang);
}

export function loadFeedbackLogs(): FeedbackLogEntry[] {
  return safeRead<FeedbackLogEntry[]>(KEYS.FEEDBACK_LOGS, []);
}

export function saveFeedbackLogs(logs: FeedbackLogEntry[]): void {
  safeWrite(KEYS.FEEDBACK_LOGS, logs.slice(0, 100));
}

export function loadExamHistory(): ExamSession[] {
  if (cachedExamHistory) return cachedExamHistory;
  const exams = safeRead<ExamSession[]>(KEYS.EXAM_HISTORY, []);
  if (!Array.isArray(exams)) return [];
  cachedExamHistory = exams.map((ex) => ({
    ...ex,
    questions: normalizeQuestionListAudit(ex.questions),
  }));
  return cachedExamHistory;
}

export function saveExamHistory(exams: ExamSession[]): void {
  const trimmed = exams.slice(0, 30);
  cachedExamHistory = trimmed;
  if (idbReadFailedKeys.has(KEYS.EXAM_HISTORY)) {
    dirtyUnsavedKeys.add(KEYS.EXAM_HISTORY);
    emitStorageError({
      code: 'idb_read_failed',
      key: KEYS.EXAM_HISTORY,
      message: 'Riwayat ujian disimpan sementara di memori karena pembacaan IndexedDB gagal.',
      occurredAt: Date.now(),
    });
    notifyRecoveryListeners();
    return;
  }
  void writeCompressedIdb(KEYS.EXAM_HISTORY, trimmed);
  safeWriteBoundedCache(KEYS.EXAM_HISTORY, trimmed);
}

export function loadResearchProjects(): ResearchProject[] {
  if (cachedResearchProjects) return cachedResearchProjects;
  const saved = safeRead<ResearchProject[] | null>(KEYS.RESEARCH_PROJECTS, null);
  if (!saved || !Array.isArray(saved)) return [];
  cachedResearchProjects = saved.map((p) => ({
    ...p,
    sources: Array.isArray(p.sources) ? p.sources : [],
    reportSections: Array.isArray(p.reportSections) ? p.reportSections : [],
    diagramNodes: Array.isArray(p.diagramNodes) ? p.diagramNodes : [],
    diagramEdges: Array.isArray(p.diagramEdges) ? p.diagramEdges : [],
    agentTrace: Array.isArray(p.agentTrace) ? p.agentTrace : [],
    roleAssignments: Array.isArray(p.roleAssignments) ? p.roleAssignments : [],
  }));
  return cachedResearchProjects;
}

export function saveResearchProjects(projects: ResearchProject[]): void {
  const trimmed = projects.slice(0, 20);
  cachedResearchProjects = trimmed;
  if (idbReadFailedKeys.has(KEYS.RESEARCH_PROJECTS)) {
    dirtyUnsavedKeys.add(KEYS.RESEARCH_PROJECTS);
    emitStorageError({
      code: 'idb_read_failed',
      key: KEYS.RESEARCH_PROJECTS,
      message: 'Proyek riset disimpan sementara di memori karena pembacaan IndexedDB gagal.',
      occurredAt: Date.now(),
    });
    notifyRecoveryListeners();
    return;
  }
  void writeCompressedIdb(KEYS.RESEARCH_PROJECTS, trimmed);
  safeWriteBoundedCache(KEYS.RESEARCH_PROJECTS, trimmed);
}

export function loadSlotModelOverrides(): SlotModelOverrides {
  const saved = safeRead<SlotModelOverrides | null>(KEYS.SLOT_MODEL_OVERRIDES, null);
  if (!saved || Object.keys(saved).length === 0) {
    return { ...DEFAULT_SLOT_MODEL_OVERRIDES };
  }
  return { ...DEFAULT_SLOT_MODEL_OVERRIDES, ...saved };
}

export function saveSlotModelOverrides(overrides: SlotModelOverrides): void {
  safeWrite(KEYS.SLOT_MODEL_OVERRIDES, overrides);
}

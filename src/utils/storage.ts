import {
  ApiKeySlot,
  CoarenaModel,
  ExamSession,
  FeedbackLogEntry,
  QuestionItem,
  ResearchProject,
  SlotModelOverrides,
  StudySet,
  UiLanguage,
} from '../types';
import { CATALOG_STUDY_SETS } from '../data/catalogSets';
import { normalizeAuditSummary } from './questionAudit';
import { compressGzip, decompressGzip } from './compression';
import {
  computeCanonicalMaterialFingerprint,
  migrateKnowledgeGraphSchema,
} from './knowledgeGraph';
import { sanitizeCustomRateLimits } from './customRateLimiter';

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

const idbWriteQueues: Map<string, Promise<void>> = new Map();

async function writeCompressedIdbNow(key: string, data: unknown): Promise<void> {
  try {
    const compressed = await compressGzip(data);
    const db = await openAppStoreDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_TABLE, 'readwrite');
      const store = tx.objectStore(IDB_STORE_TABLE);
      store.put({ key, data: compressed, updatedAt: Date.now() });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch (err) {
    console.warn(`Gagal menulis compressed IndexedDB untuk ${key}:`, err);
  }
}

function writeCompressedIdb(key: string, data: unknown): Promise<void> {
  const prev = idbWriteQueues.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(() => writeCompressedIdbNow(key, data));
  const tracked = next.finally(() => {
    if (idbWriteQueues.get(key) === tracked) {
      idbWriteQueues.delete(key);
    }
  });
  idbWriteQueues.set(key, tracked);
  return tracked;
}

export async function flushPendingStorageWrites(): Promise<void> {
  await Promise.all(Array.from(idbWriteQueues.values()));
}

type IdbReadResult<T> =
  | { status: 'found'; data: T }
  | { status: 'missing' }
  | { status: 'error' };

async function readCompressedIdbResult<T>(key: string): Promise<IdbReadResult<T>> {
  try {
    const db = await openAppStoreDb();
    const record = await new Promise<{ key: string; data: Uint8Array } | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_TABLE, 'readonly');
      const store = tx.objectStore(IDB_STORE_TABLE);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as { key: string; data: Uint8Array } | undefined) ?? null);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
    db.close();
    if (!record || !record.data) return { status: 'missing' };
    const decoded = await decompressGzip<T>(record.data);
    return { status: 'found', data: decoded };
  } catch {
    return { status: 'error' };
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
  cachedStudySets = null;
  cachedExamHistory = null;
  cachedResearchProjects = null;
  isStorageHydrated = false;
  initStoragePromise = null;
  hydrationListeners.clear();
  idbWriteQueues.clear();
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
        cachedStudySets = sanitizeLoadedStudySets(idbSetsRes.data);
      } else {
        // Check legacy localStorage
        const legacy = safeRead<StudySet[] | null>(KEYS.STUDY_SETS, null);
        if (legacy && Array.isArray(legacy) && legacy.length > 0) {
          cachedStudySets = sanitizeLoadedStudySets(legacy);
          // Migrate to compressed IndexedDB only when IDB is cleanly missing/empty
          if (idbSetsRes.status === 'missing') {
            await writeCompressedIdb(KEYS.STUDY_SETS, cachedStudySets);
          }
        } else {
          cachedStudySets = [...CATALOG_STUDY_SETS];
          if (idbSetsRes.status === 'missing') {
            await writeCompressedIdb(KEYS.STUDY_SETS, cachedStudySets);
          }
        }
      }

      // 2. Exam history
      const idbExamsRes = await readCompressedIdbResult<ExamSession[]>(KEYS.EXAM_HISTORY);
      if (idbExamsRes.status === 'found' && Array.isArray(idbExamsRes.data)) {
        cachedExamHistory = idbExamsRes.data.map((ex) => ({
          ...ex,
          questions: normalizeQuestionListAudit(ex.questions),
        }));
      } else {
        const legacy = safeRead<ExamSession[]>(KEYS.EXAM_HISTORY, []);
        cachedExamHistory = legacy.map((ex) => ({
          ...ex,
          questions: normalizeQuestionListAudit(ex.questions),
        }));
        if (idbExamsRes.status === 'missing' && cachedExamHistory.length > 0) {
          await writeCompressedIdb(KEYS.EXAM_HISTORY, cachedExamHistory);
        }
      }

      // 3. Research projects
      const idbProjectsRes = await readCompressedIdbResult<ResearchProject[]>(KEYS.RESEARCH_PROJECTS);
      if (idbProjectsRes.status === 'found' && Array.isArray(idbProjectsRes.data)) {
        cachedResearchProjects = idbProjectsRes.data;
      } else {
        const legacy = safeRead<ResearchProject[]>(KEYS.RESEARCH_PROJECTS, []);
        cachedResearchProjects = legacy;
        if (idbProjectsRes.status === 'missing' && cachedResearchProjects.length > 0) {
          await writeCompressedIdb(KEYS.RESEARCH_PROJECTS, cachedResearchProjects);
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
    } catch (err) {
      console.error('initAppStorage error:', err);
      isStorageHydrated = true;
      for (const listener of hydrationListeners) {
        try {
          listener();
        } catch (listenerErr) {
          console.error('Error in storage hydration listener:', listenerErr);
        }
      }
    } finally {
      initStoragePromise = null;
    }
  })();

  return initStoragePromise;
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
  } catch {
    // Ignore quota errors gracefully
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

const VALID_SUBJECT_FOCUSES = new Set([
  'general',
  'chemistry',
  'english',
  'mathematics',
  'physics',
  'biology',
  'indonesian',
  'history',
  'economics',
  'upcoming',
]);

export function sanitizeLoadedStudySets(saved: StudySet[]): StudySet[] {
  return saved.map((s) => {
    const sanitizedKg = s.knowledgeGraph
      ? migrateKnowledgeGraphSchema(s.knowledgeGraph, s)
      : null;

    return {
      ...s,
      subjectFocus:
        s.subjectFocus && VALID_SUBJECT_FOCUSES.has(s.subjectFocus)
          ? s.subjectFocus
          : 'general',
      explanationLanguage:
        s.explanationLanguage === 'id' || s.explanationLanguage === 'en' || s.explanationLanguage === 'auto'
          ? s.explanationLanguage
          : 'auto',
      optionCount: s.optionCount === 5 ? 5 : 4,
      mindMap: s.mindMap ?? null,
      knowledgeGraph: sanitizedKg,
      questions: normalizeQuestionListAudit(s.questions),
      mistakes: Array.isArray(s.mistakes)
        ? s.mistakes.map((m) =>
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
      weakSpotAnalysis: s.weakSpotAnalysis ?? null,
      barBaseTarget: typeof s.barBaseTarget === 'number' && s.barBaseTarget > 0 ? s.barBaseTarget : 20,
      barCompleted: typeof s.barCompleted === 'number' ? s.barCompleted : 0,
      barRemedialAdded: typeof s.barRemedialAdded === 'number' ? s.barRemedialAdded : 0,
      barChecklistStatuses: s.barChecklistStatuses && typeof s.barChecklistStatuses === 'object' ? s.barChecklistStatuses : {},
      completedStarChecklists: Array.isArray(s.completedStarChecklists) ? s.completedStarChecklists : [],
      feynmanSessions: s.feynmanSessions && typeof s.feynmanSessions === 'object' ? s.feynmanSessions : {},
    };
  });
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
  // Primary persistence: gzip-compressed IndexedDB (handles gigabytes safely)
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
  const saved = safeRead<string>(KEYS.SELECTED_MODEL, 'gemini-3.5-flash-lite');
  if (!saved || saved === 'ministral-3-3b') {
    return 'gemini-3.5-flash-lite';
  }
  return saved;
}

export function saveSelectedModel(modelId: string): void {
  safeWrite(KEYS.SELECTED_MODEL, modelId);
}

export function loadAvailableModels(): CoarenaModel[] {
  return safeRead<CoarenaModel[]>(KEYS.AVAILABLE_MODELS, []);
}

export function saveAvailableModels(models: CoarenaModel[]): void {
  safeWrite(KEYS.AVAILABLE_MODELS, models);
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
  void writeCompressedIdb(KEYS.RESEARCH_PROJECTS, trimmed);
  safeWriteBoundedCache(KEYS.RESEARCH_PROJECTS, trimmed);
}

export const DEFAULT_SLOT_MODEL_OVERRIDES: SlotModelOverrides = {
  1: 'gemini-3-8-flash',
  2: 'gpt-6-luna',
  3: 'deepseek-v4-1-flash-1017',
  4: 'gemini-3-8-flash',
  5: 'deepseek-v4-1-flash-1017',
  6: 'gpt-6-luna',
};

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

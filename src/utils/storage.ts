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

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors gracefully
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

export function loadStudySets(): StudySet[] {
  const saved = safeRead<StudySet[] | null>(KEYS.STUDY_SETS, null);
  if (!saved || !Array.isArray(saved) || saved.length === 0) {
    return CATALOG_STUDY_SETS;
  }
  return saved.map((s) => ({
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
  }));
}

export function computeMaterialFingerprint(studySet: Pick<StudySet, 'title' | 'promptTopic' | 'materials'>): string {
  const matSig = (studySet.materials || [])
    .map((m) => `${m.id}:${m.charCount}`)
    .join('|');
  return `${(studySet.title || '').trim()}::${(studySet.promptTopic || '').trim().slice(0, 200)}::${matSig}`;
}

export function saveStudySets(sets: StudySet[]): void {
  safeWrite(KEYS.STUDY_SETS, sets);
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

    return {
      slotIndex: idx + 1,
      label: slot.label || `Key ${idx + 1}`,
      apiKey: typeof slot.apiKey === 'string' ? slot.apiKey : '',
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
  const saved = safeRead<string>(KEYS.SELECTED_MODEL, 'gpt-6-luna');
  if (!saved || saved === 'ministral-3-3b') {
    return 'gpt-6-luna';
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
  const exams = safeRead<ExamSession[]>(KEYS.EXAM_HISTORY, []);
  if (!Array.isArray(exams)) return [];
  return exams.map((ex) => ({
    ...ex,
    questions: normalizeQuestionListAudit(ex.questions),
  }));
}

export function saveExamHistory(exams: ExamSession[]): void {
  safeWrite(KEYS.EXAM_HISTORY, exams.slice(0, 30));
}

export function loadResearchProjects(): ResearchProject[] {
  const saved = safeRead<ResearchProject[] | null>(KEYS.RESEARCH_PROJECTS, null);
  if (!saved || !Array.isArray(saved)) return [];
  return saved.map((p) => ({
    ...p,
    sources: Array.isArray(p.sources) ? p.sources : [],
    reportSections: Array.isArray(p.reportSections) ? p.reportSections : [],
    diagramNodes: Array.isArray(p.diagramNodes) ? p.diagramNodes : [],
    diagramEdges: Array.isArray(p.diagramEdges) ? p.diagramEdges : [],
    agentTrace: Array.isArray(p.agentTrace) ? p.agentTrace : [],
    roleAssignments: Array.isArray(p.roleAssignments) ? p.roleAssignments : [],
  }));
}

export function saveResearchProjects(projects: ResearchProject[]): void {
  safeWrite(KEYS.RESEARCH_PROJECTS, projects.slice(0, 20));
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


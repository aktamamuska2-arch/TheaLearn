import type {
  ActiveAiActivity,
  AgentRoleId6,
  AiActivityKind,
  GeminiArtifactType,
  GenerationTraceEvent,
  LiveThinkingSnapshot,
} from '../types.ts';

export type ReasoningPolicyMode = 'disabled' | 'low' | 'default';

export interface AiActivityStateSnapshot {
  activities: ActiveAiActivity[];
  liveThinking: LiveThinkingSnapshot | null;
  traces: GenerationTraceEvent[];
}

const MAX_TRACE_EVENTS = 80;

const ACTIVITY_LABELS: Record<AiActivityKind, { id: string; en: string }> = {
  questions: { id: 'Pembuatan Soal AI', en: 'AI Question Generation' },
  exam: { id: 'Ujian Simulasi AI', en: 'AI Exam Generation' },
  study_guide: { id: 'Study Guide Mendalam', en: 'Deep Study Guide' },
  knowledge_graph: { id: 'Knowledge Graph', en: 'Knowledge Graph' },
  mind_map: { id: 'Peta Konsep', en: 'Concept Mind Map' },
  flashcards: { id: 'Flashcards Aktif', en: 'Active Flashcards' },
  tutor: { id: 'Tutor AI', en: 'AI Tutor' },
  feynman: { id: 'Mode Feynman', en: 'Feynman Coach' },
  mistake_analysis: { id: 'Analisis Kesalahan', en: 'Mistake Pattern Analysis' },
  weak_spot_drill: { id: 'Latih Ulang Kelemahan', en: 'Weak-Spot Drill' },
  deep_research: { id: 'Deep Research', en: 'Deep Research' },
  remedial: { id: 'Soal Remedial', en: 'Remedial Question' },
  vision: { id: 'Pembacaan Vision', en: 'Vision Extraction' },
  visual_lab: { id: 'Visualisasi Grafik & 3D', en: 'Graph & 3D Visual Lab' },
  utility: { id: 'Utilitas AI', en: 'AI Utility' },
};

const UTILITY_ACTIVITY_KINDS = new Set<AiActivityKind>(['utility', 'vision']);
const UTILITY_ARTIFACT_TYPES = new Set<GeminiArtifactType>(['repair']);
const UTILITY_AGENT_ROLES = new Set<AgentRoleId6>([
  'psychometric_critic',
  'editorial_critic',
  'layout_linter',
]);

export function getAiActivityDisplayLabel(
  kind: AiActivityKind,
  lang: 'id' | 'en' = 'id'
): string {
  const entry = ACTIVITY_LABELS[kind] ?? ACTIVITY_LABELS.utility;
  return lang === 'en' ? entry.en : entry.id;
}

export function inferAiActivityKindFromArtifact(
  artifactType?: GeminiArtifactType
): AiActivityKind {
  switch (artifactType) {
    case 'study_guide':
      return 'study_guide';
    case 'knowledge_graph':
      return 'knowledge_graph';
    case 'repair':
      return 'utility';
    case 'audit':
      return 'questions';
    default:
      return 'utility';
  }
}

/**
 * Smart per-task reasoning policy:
 * - Active (`low` + `thinking_summaries: 'auto'`) on study, tutoring, Feynman, KG, diagnosis, research, and question generation.
 * - Lightweight (`disabled`) on fast JSON repair, vision transcription, lean retry sub-batches, and layout/editorial utilities.
 */
export function resolveSmartReasoningMode(params: {
  activityKind?: AiActivityKind;
  artifactType?: GeminiArtifactType;
  agentRole?: AgentRoleId6;
  requestedMode?: ReasoningPolicyMode;
  leanMode?: boolean;
}): ReasoningPolicyMode {
  if (params.requestedMode) {
    return params.requestedMode;
  }
  if (params.leanMode) {
    return 'disabled';
  }
  if (params.activityKind && UTILITY_ACTIVITY_KINDS.has(params.activityKind)) {
    return 'disabled';
  }
  if (params.artifactType && UTILITY_ARTIFACT_TYPES.has(params.artifactType)) {
    return 'disabled';
  }
  if (params.agentRole && UTILITY_AGENT_ROLES.has(params.agentRole)) {
    return 'disabled';
  }
  return 'low';
}

export function shouldEnableGeminiThinkingSummaries(params: {
  reasoningMode?: ReasoningPolicyMode;
  activityKind?: AiActivityKind;
  artifactType?: GeminiArtifactType;
  agentRole?: AgentRoleId6;
  requestedSummaries?: boolean;
}): boolean {
  if (typeof params.requestedSummaries === 'boolean') {
    return params.requestedSummaries;
  }
  if (params.reasoningMode === 'disabled') {
    return false;
  }
  if (params.activityKind && UTILITY_ACTIVITY_KINDS.has(params.activityKind)) {
    return false;
  }
  if (params.artifactType && UTILITY_ARTIFACT_TYPES.has(params.artifactType)) {
    return false;
  }
  if (params.agentRole && UTILITY_AGENT_ROLES.has(params.agentRole)) {
    return false;
  }
  return true;
}

let activitySeq = 0;
let activities: ActiveAiActivity[] = [];
let liveThinking: LiveThinkingSnapshot | null = null;
let traces: GenerationTraceEvent[] = [];
let cachedSnapshot: AiActivityStateSnapshot = {
  activities,
  liveThinking,
  traces,
};

const listeners = new Set<() => void>();

function commitSnapshot(): void {
  cachedSnapshot = {
    activities,
    liveThinking,
    traces,
  };
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Never break activity updates when a listener throws
    }
  });
}

export function subscribeAiActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAiActivitySnapshot(): AiActivityStateSnapshot {
  return cachedSnapshot;
}

export function beginAiActivity(params: {
  id?: string;
  kind: AiActivityKind;
  labelId?: string;
  labelEn?: string;
  phaseLabelId?: string;
  phaseLabelEn?: string;
  slotIndex?: number;
  modelId?: string;
}): string {
  activitySeq += 1;
  const id = params.id || `ai-act-${Date.now()}-${activitySeq}`;
  const now = Date.now();
  const labelId = params.labelId || getAiActivityDisplayLabel(params.kind, 'id');
  const labelEn = params.labelEn || getAiActivityDisplayLabel(params.kind, 'en');
  const phaseLabelId = params.phaseLabelId || 'Menghubungi model AI...';
  const phaseLabelEn = params.phaseLabelEn || 'Contacting AI model...';

  const next: ActiveAiActivity = {
    id,
    kind: params.kind,
    labelId,
    labelEn,
    phaseLabelId,
    phaseLabelEn,
    slotIndex: params.slotIndex,
    modelId: params.modelId,
    startedAt: now,
    updatedAt: now,
    thinkingChars: 0,
    outputChars: 0,
    hasThinking: false,
  };

  activities = [next, ...activities.filter((a) => a.id !== id)];
  commitSnapshot();
  return id;
}

export function updateAiActivity(
  id: string,
  patch: Partial<
    Pick<
      ActiveAiActivity,
      | 'labelId'
      | 'labelEn'
      | 'phaseLabelId'
      | 'phaseLabelEn'
      | 'slotIndex'
      | 'modelId'
      | 'thinkingChars'
      | 'outputChars'
      | 'hasThinking'
    >
  >
): void {
  const idx = activities.findIndex((a) => a.id === id);
  if (idx === -1) return;
  const current = activities[idx];
  const updated: ActiveAiActivity = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  };
  const nextList = [...activities];
  nextList[idx] = updated;
  activities = nextList;
  commitSnapshot();
}

export function endAiActivity(id: string): void {
  if (!activities.some((a) => a.id === id)) return;
  activities = activities.filter((a) => a.id !== id);
  commitSnapshot();
}

export function emitAiTraceEvent(evt: GenerationTraceEvent): void {
  const normalized: GenerationTraceEvent = {
    ...evt,
    activityLabel:
      evt.activityLabel ||
      (evt.activityKind ? getAiActivityDisplayLabel(evt.activityKind, 'id') : undefined),
  };
  const deduped = traces.filter((t) => t.id !== normalized.id);
  traces = [normalized, ...deduped].slice(0, MAX_TRACE_EVENTS);
  commitSnapshot();
}

export function updateLiveThinking(snapshot: LiveThinkingSnapshot | null): void {
  if (snapshot === null) {
    if (liveThinking === null) return;
    liveThinking = null;
    commitSnapshot();
    return;
  }
  liveThinking = {
    ...snapshot,
    updatedAt: snapshot.updatedAt || Date.now(),
  };
  commitSnapshot();
}

export function clearAiTraceLogs(): void {
  traces = [];
  liveThinking = null;
  commitSnapshot();
}

export function resetAiActivityTrackerForTest(): void {
  activitySeq = 0;
  activities = [];
  liveThinking = null;
  traces = [];
  commitSnapshot();
}

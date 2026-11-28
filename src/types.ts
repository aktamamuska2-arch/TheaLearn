export type NavTab =
  | 'home'
  | 'materials'
  | 'smart_study'
  | 'study_guide'
  | 'flashcards'
  | 'test'
  | 'mistakes'
  | 'research';

export type UiLanguage = 'id' | 'en';
export type StudyLanguage = 'auto' | 'id' | 'en';
export type LikertLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type VariabilityIndicatorId =
  | 'bloom_depth'
  | 'scenario_framing'
  | 'multi_hop_reasoning'
  | 'plausible_distractors'
  | 'cross_concept_synthesis'
  | 'stimulus_diversity'
  | 'negation_edge_cases'
  | 'knowledge_transfer'
  | 'information_filtering'
  | 'perspective_shift';

export interface VariabilityIndicator {
  id: VariabilityIndicatorId;
  order: number;
  titleId: string;
  titleEn: string;
  descriptionId: string;
  descriptionEn: string;
  promptDirective: string;
  minRecommendedLikert: LikertLevel;
}

export type ApiKeyStatus = 'empty' | 'ready' | 'active' | 'exhausted' | 'invalid';

export interface ApiKeySlot {
  slotIndex: number; // 1 to 6
  label: string;
  apiKey: string;
  status: ApiKeyStatus;
  lastError?: string;
  lastUsedAt?: number;
  cooldownUntil?: number;
  requestCount: number;
}

export interface CoarenaModel {
  id: string;
  object?: string;
  owned_by?: string;
  created?: number;
}

export type MaterialSourceType =
  | 'upload'
  | 'youtube'
  | 'paste'
  | 'image'
  | 'combined'
  | 'catalog';

export interface ScannedPageNote {
  pageNumber: number;
  extractionMode: 'text' | 'vision' | 'hybrid';
  hasHandwritingOrVisuals?: boolean;
  rawText: string;
  aiSummaryNote: string;
  scribbleTranscript?: string;
}

export interface MaterialItem {
  id: string;
  sourceType: MaterialSourceType;
  title: string;
  content: string;
  charCount: number;
  sourceUrl?: string;
  pageNotes?: ScannedPageNote[];
  createdAt: number;
}

export interface GlossaryTerm {
  term: string;
  definition: string;
}

export interface GraphFunctionSeries {
  expr: string; // e.g. "x^2 - 4*x + 3", "sin(x)", "100*exp(-0.5*(x-7)^2)"
  label: string;
  color?: string;
  dashed?: boolean;
}

export interface GraphDataPoint {
  x: number | string;
  y: number;
  label?: string;
}

export interface GraphDataSeries {
  label: string;
  color?: string;
  points: GraphDataPoint[];
}

export interface GraphMarker {
  x: number;
  y: number;
  label: string;
}

export interface ScientificGraphSpec {
  chartType: 'function_plot' | 'cartesian' | 'line_chart' | 'bar_chart' | 'scatter_chart';
  title: string;
  caption?: string;
  xLabel: string;
  yLabel: string;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  functions?: GraphFunctionSeries[];
  series?: GraphDataSeries[];
  markers?: GraphMarker[];
}

export interface QuestionItem {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanationBullets: string[];
  glossaryTerms: GlossaryTerm[];
  difficultyLikert: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  visualGraph?: ScientificGraphSpec;
  coarenaRequestId?: string;
  generatedBySlot?: number;
  modelId?: string;
  userAnswerIndex?: number | null;
  userRating?: 'up' | 'down' | null;
  answeredAt?: number;
  isRemedial?: boolean;
  remedialOfId?: string;
  coveredChecklistIds?: string[];
  coveredChecklistLabels?: string[];
  isLocalFallback?: boolean;
  reasoningScratchpad?: string;
  modelThinking?: string;
  verificationDerivation?: string;
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  hint?: string;
  difficultyLikert: LikertLevel;
  mastery: 'new' | 'learning' | 'known';
  reviewCount: number;
  isLocalFallback?: boolean;
}

export interface StudyGuideSection {
  title: string;
  summary: string;
  keyPoints: string[];
  glossary: GlossaryTerm[];
  visualGraph?: ScientificGraphSpec;
}

export interface StudyGuideChecklistItem {
  id: string;
  sectionIndex: number;
  sectionTitle: string;
  topic: string;
  keyConcepts: string[];
  sourceKeywords: string[];
  sourceSnippet?: string;
}

export type ChecklistItemStatus = 'pending' | 'in_progress' | 'mastered' | 'needs_review';

export interface BarChecklistRecord {
  starIndex: number; // 1, 2, or 3
  level: number;
  statuses: Record<string, ChecklistItemStatus>;
  completedAt: number;
}

export interface StudyGuideData {
  overview: string;
  sections: StudyGuideSection[];
  checklist?: StudyGuideChecklistItem[];
  materialFingerprint?: string;
  architectSlot?: number;
  architectModelId?: string;
  generatedAt: number;
  modelId?: string;
  coarenaRequestId?: string;
  isLocalFallback?: boolean;
}

export interface MindMapNode {
  id: string;
  label: string;
  category?: string;
  summary: string;
  stage?: number;
}

export interface MindMapEdge {
  from: string;
  to: string;
  label?: string;
}

export interface MindMapData {
  title: string;
  rootId: string;
  nodes: MindMapNode[];
  edges: MindMapEdge[];
  generatedAt: number;
  modelId?: string;
}

export interface MistakeRecord {
  id: string;
  question: QuestionItem;
  userSelectedIndex: number;
  source: 'smart_study' | 'test';
  recordedAt: number;
  resolved: boolean;
}

export interface WeakSpotPattern {
  concept: string;
  frequency: number;
  misconception: string;
  recommendation: string;
}

export interface WeakSpotAnalysis {
  summary: string;
  patterns: WeakSpotPattern[];
  generatedAt: number;
  modelId?: string;
}

export interface ExamSession {
  id: string;
  studySetId: string;
  title: string;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  durationSeconds: number;
  remainingSeconds: number;
  startedAt: number;
  completedAt?: number;
  questions: QuestionItem[];
  answers: Record<string, number>;
  flaggedIds: string[];
  status: 'config' | 'running' | 'completed';
}

export interface StudySet {
  id: string;
  title: string;
  promptTopic: string;
  language: StudyLanguage;
  materials: MaterialItem[];
  questions: QuestionItem[];
  flashcards: FlashcardItem[];
  studyGuide: StudyGuideData | null;
  mindMap: MindMapData | null;
  mistakes: MistakeRecord[];
  weakSpotAnalysis: WeakSpotAnalysis | null;
  level: number;
  xpPercent: number;
  masteryStars: number;
  barCompleted: number;
  barBaseTarget: number;
  barRemedialAdded: number;
  likertLevel: LikertLevel;
  enabledIndicators: VariabilityIndicatorId[];
  barChecklistStatuses?: Record<string, ChecklistItemStatus>;
  completedStarChecklists?: BarChecklistRecord[];
  updatedAt: number;
}

export interface FeedbackLogEntry {
  id: string;
  coarenaRequestId: string;
  questionPreview: string;
  rating: 'up' | 'down';
  note?: string;
  slotIndex: number;
  createdAt: number;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  visualGraph?: ScientificGraphSpec;
  coarenaRequestId?: string;
  rating?: 'up' | 'down' | null;
  createdAt: number;
}

export type ResearchChannel = 'web' | 'wikipedia' | 'arxiv' | 'youtube' | 'url';

export type ResearchSourceType =
  | 'web'
  | 'wikipedia'
  | 'arxiv'
  | 'youtube'
  | 'pdf'
  | 'url'
  | 'upload';

export type ResearchRoleId =
  | 'orchestrator'
  | 'deputy'
  | 'explorer'
  | 'critic'
  | 'writer'
  | 'analyst'
  | 'quiz_architect';

export type ResearchDepth = 'quick' | 'deep';

export type SlotModelOverrides = Record<number, string>;

export interface ResearchRoleAssignment {
  roleId: ResearchRoleId;
  roleTitleId: string;
  roleTitleEn: string;
  responsibilityId: string;
  responsibilityEn: string;
  slotIndex: number;
  slotLabel: string;
  modelId: string;
}

export interface ResearchSource {
  id: string; // e.g. "C1", "C2", ...
  sourceType: ResearchSourceType;
  title: string;
  url?: string;
  authorOrChannel?: string;
  publishedAt?: string;
  excerpt: string;
  fullText: string;
  retrievedAt: number;
}

export interface ResearchDiagramNode {
  id: string;
  title: string;
  category: 'thesis' | 'evidence' | 'mechanism' | 'comparison' | 'data' | 'conclusion' | 'open_question';
  stage: number; // 0..3 left-to-right column
  summary: string;
  detailedAnalysis: string;
  citationIds: string[]; // e.g. ["C1", "C3"]
  visualGraph?: ScientificGraphSpec;
}

export interface ResearchDiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface ResearchMatrixTable {
  title?: string;
  columns: string[];
  rows: string[][];
}

export interface ResearchReportSection {
  id: string;
  heading: string;
  content: string; // Contains Markdown/prose with inline [C1], [C2] citation markers
  matrices?: ResearchMatrixTable[];
  keyTakeaways: string[];
  citationIds: string[];
  visualGraph?: ScientificGraphSpec;
}

export interface AgentExecutionStep {
  id: string;
  roleId: ResearchRoleId;
  roleTitle: string;
  slotIndex: number;
  modelId: string;
  phase:
    | 'plan'
    | 'supervise'
    | 'harvest'
    | 'analyze'
    | 'critique'
    | 'revise'
    | 'recover'
    | 'synthesize'
    | 'quiz_prep';
  authoredPrompt: string; // The custom prompt crafted by Orchestrator (or meta-prompt for Orchestrator)
  outputSummary: string;
  warnings?: string[];
  status: 'running' | 'completed' | 'warning' | 'revised' | 'recovered' | 'error';
  revisionTarget?: string;
  timestamp: number;
}

export interface ResearchProject {
  id: string;
  title: string;
  query: string;
  depth: ResearchDepth;
  language: StudyLanguage;
  enabledChannels: ResearchChannel[];
  status: 'draft' | 'running' | 'completed' | 'error';
  errorMessage?: string;
  roleAssignments: ResearchRoleAssignment[];
  sources: ResearchSource[];
  executiveSummary: string;
  reportSections: ResearchReportSection[];
  diagramNodes: ResearchDiagramNode[];
  diagramEdges: ResearchDiagramEdge[];
  excalidrawElementsJson?: string;
  agentTrace: AgentExecutionStep[];
  starterQuizDraft?: QuestionItem[];
  linkedStudySetId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SlotModelHealthMetric {
  key: string;
  slotIndex: number;
  modelId: string;
  successCount: number;
  failureCount: number;
  avgLatencyMs: number;
  lastLatencyMs: number;
  lastFailureAt?: number;
  lastSuccessAt?: number;
  supportsJsonMode?: boolean;
}

export type GenerationTracePhase =
  | 'dispatch'
  | 'parallel'
  | 'stream_thinking'
  | 'model_fallback'
  | 'parse_repair'
  | 'dedupe'
  | 'verify_hots'
  | 'local_fallback'
  | 'complete'
  | 'error';

export interface GenerationTraceEvent {
  id: string;
  timestamp: number;
  phase: GenerationTracePhase;
  slotIndex?: number;
  modelId?: string;
  batchLabel?: string;
  title: string;
  detail?: string;
  latencyMs?: number;
}


import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ActiveConceptDrillContext,
  ActiveLearningContext,
  ActiveLearningPattern,
  AdaptiveInterventionRecommendation,
  ApiKeySlot,
  ChecklistItemStatus,
  CoarenaModel,
  ConceptMappingSource,
  ExamSession,
  FeedbackLogEntry,
  FeynmanSession,
  FlashcardItem,
  GenerationTraceEvent,
  GroundingRequest,
  KnowledgeGraphData,
  LearnerGoalPreferences,
  LearningDiagnosisRecord,
  LearningErrorCategory,
  LearningEvidenceEvent,
  LikertLevel,
  MaterialItem,
  MindMapNode,
  MistakeRecord,
  NavTab,
  QuestionItem,
  QuestionLearningContextRequest,
  QuestionSubmissionPayload,
  QuestionUserFlag,
  RecoveryReturnContext,
  ResearchProject,
  SlotModelOverrides,
  StudyGuideChecklistItem,
  StudyGuideSectionFocus,
  StudyLanguage,
  StudySet,
  SubjectFocus,
  TestRestoreFocus,
  UiLanguage,
  VariabilityIndicatorId,
} from './types';
import { getDefaultIndicatorsForLikert } from './constants/variability';
import { getQuestionFlagLabel } from './constants/questionFlags';
import { inferMisconceptionTagsForMistake } from './constants/misconceptions';
import {
  evaluateExamAnswer,
  evaluateQuestionSubmission,
  findNextPendingQuestionIndex,
  formatCorrectAnswerSummary,
  formatUserAnswerSummary,
  isExamAnswerComplete,
  isQuestionAnswered,
  isQuestionCorrect,
  resetQuestionAnswer,
} from './utils/questionHelpers';
import {
  buildOfflineRemedialFallback,
  calculateBarPercent,
} from './utils/barProgress';
import {
  computeMaterialFingerprint,
  initAppStorage,
  isAppStorageHydrated,
  loadActiveSetId,
  loadActiveSlotIndex,
  DEFAULT_SLOT_MODEL_OVERRIDES,
  loadApiKeySlots,
  loadAvailableModels,
  loadExamHistory,
  loadFeedbackLogs,
  loadResearchProjects,
  loadSelectedModel,
  loadSlotModelOverrides,
  loadStudySets,
  loadUiLanguage,
  onStorageHydrated,
  saveActiveSetId,
  saveActiveSlotIndex,
  saveApiKeySlots,
  saveAvailableModels,
  saveExamHistory,
  saveFeedbackLogs,
  saveResearchProjects,
  saveSelectedModel,
  saveSlotModelOverrides,
  saveStudySets,
  saveUiLanguage,
} from './utils/storage';
import { isAbortError } from './utils/abort';
import { isCustomSlotDailyExhausted } from './utils/customRateLimiter';
import { applySingleSlotMutation, SlotMutateFn } from './utils/slotState';
import {
  analyzeMistakePatterns,
  fetchCoarenaModels,
  generateAdaptiveQuestions,
  generateFlashcards,
  generateKnowledgeGraph,
  generateKnowledgeGraphAndMindMap,
  generateParaphrasedRemedialQuestion,
  generateStudyGuide,
  generateWeakSpotDrillQuestions,
  gradeActivePassiveRewriteWithAi,
  reauditUnverifiedQuestions,
  selectNextUncoveredChecklistItems,
  sendCoarenaFeedback,
} from './services/coarenaService';
import {
  bindStudyGuideSectionsToGraph,
  convertKnowledgeGraphToMindMap,
  evaluateKnowledgeGraphReadiness,
  shouldSkipAutomaticKnowledgeGraphRegen,
  updateKnowledgeGraphMastery,
  validateCrossArtifactConsistency,
} from './utils/knowledgeGraph';
import {
  canProjectConceptMastery,
  reconcileQuestionsWithKnowledgeGraph,
} from './utils/questionReconciliation';
import { computeOverallAuditStatus } from './utils/questionAudit';
import { exportStudySetJson } from './utils/exportImport';
import { HomeView } from './components/HomeView';
import { MaterialsView } from './components/MaterialsView';
import { SmartStudyView } from './components/SmartStudyView';
import { StudyGuideView } from './components/StudyGuideView';
import { FlashcardsView } from './components/FlashcardsView';
import { TestView } from './components/TestView';
import { MistakeNotebookView } from './components/MistakeNotebookView';
import { DeepResearchView } from './components/DeepResearchView';
import { ProvideMaterialsModal } from './components/ProvideMaterialsModal';
import { ApiKeyManagerModal } from './components/ApiKeyManagerModal';
import { DifficultySettingsModal } from './components/DifficultySettingsModal';
import { ReasoningTraceDrawer } from './components/ReasoningTraceDrawer';
import { SourceGroundingSplitDrawer } from './components/SourceGroundingSplitDrawer';
import {
  OpenStudyGuideSectionPayload,
  QuestionLearningContextDrawer,
} from './components/QuestionLearningContextDrawer';
import { ActiveLearningDrawer } from './components/ActiveLearningDrawer';
import {
  resolveSectionIndexByIdOrFallback,
  resolveSectionsForConcept,
} from './utils/knowledgeArchitecture';
import {
  createAssessmentEvidence,
  createFeynmanEvidence,
  createFlashcardEvidence,
} from './utils/learningEvidence';
import { interpretDistractorSelection } from './utils/distractorEngineering';
import {
  applyDiagnosisOverride,
  diagnoseLearningDifficulty,
} from './utils/learningDiagnosis';
import {
  orchestrateNextIntervention,
  recordInterventionFeedback,
} from './utils/adaptiveOrchestrator';
import { createActiveLearningContext } from './utils/activeLearning';
import { computeAllConceptMastery } from './utils/masteryAnalytics';
import { syncStudySetLearningState } from './utils/learningSync';
import {
  buildContextualDrillRequestParams,
  ContextualDrillTarget,
  isRecoveryContextValidForSet,
  mergeDrillQuestionsSafely,
  resolveQuestionLearningContext,
  resolveReturnQuestionIndex,
  resolveStudyGuideFocus,
  shouldAcceptAsyncRecoveryResult,
} from './utils/learningRecovery';
import { deleteMaterialBinariesBulk } from './utils/nativeBinaryStore';
import {
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  Compass,
  FileText,
  GraduationCap,
  Home,
  KeyRound,
  Layers,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Share2,
  SlidersHorizontal,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';

export default function App() {
  const [storageReady, setStorageReady] = useState<boolean>(() => isAppStorageHydrated());
  const [studySets, setStudySets] = useState<StudySet[]>(() => loadStudySets());
  const [activeSetId, setActiveSetId] = useState<string>(() =>
    loadActiveSetId(loadStudySets())
  );
  const [activeTab, setActiveTab] = useState<NavTab>('smart_study');
  const [questionIndexBySet, setQuestionIndexBySet] = useState<Record<string, number>>({});

  // Coarena 6-slot API key & live models state
  const [slots, setSlots] = useState<ApiKeySlot[]>(() => loadApiKeySlots());
  const [activeSlotIndex, setActiveSlotIndex] = useState<number>(() =>
    loadActiveSlotIndex()
  );
  const [selectedModel, setSelectedModel] = useState<string>(() =>
    loadSelectedModel()
  );
  const [availableModels, setAvailableModels] = useState<CoarenaModel[]>(() =>
    loadAvailableModels()
  );
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  // UI Language, Feedback, Exam history & Deep Research state
  const [uiLang, setUiLang] = useState<UiLanguage>(() => loadUiLanguage());
  const [feedbackLogs, setFeedbackLogs] = useState<FeedbackLogEntry[]>(() =>
    loadFeedbackLogs()
  );
  const [examHistory, setExamHistory] = useState<ExamSession[]>(() =>
    loadExamHistory()
  );
  const [researchProjects, setResearchProjects] = useState<ResearchProject[]>(() =>
    loadResearchProjects()
  );
  const [activeResearchId, setActiveResearchId] = useState<string | null>(() => {
    const list = loadResearchProjects();
    return list[0]?.id ?? null;
  });
  const [slotModelOverrides, setSlotModelOverrides] = useState<SlotModelOverrides>(() =>
    loadSlotModelOverrides()
  );

  // Modals & Drawers
  const [isProvideModalOpen, setIsProvideModalOpen] = useState(false);
  const [isApiKeyModalOpen, setIsApiKeyModalOpen] = useState(false);
  const [isDifficultyModalOpen, setIsDifficultyModalOpen] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );
  const [groundingRequest, setGroundingRequest] = useState<GroundingRequest | null>(null);
  const [learningContextRequest, setLearningContextRequest] =
    useState<QuestionLearningContextRequest | null>(null);
  const [returnToContextAfterGrounding, setReturnToContextAfterGrounding] =
    useState<QuestionLearningContextRequest | null>(null);
  const [activeLearningContext, setActiveLearningContext] =
    useState<ActiveLearningContext | null>(null);
  const [excludedInterventions, setExcludedInterventions] = useState<Record<string, string[]>>({});
  const [dismissedInterventionKeys, setDismissedInterventionKeys] = useState<
    Record<string, boolean>
  >({});
  const [recoveryReturn, setRecoveryReturn] = useState<RecoveryReturnContext | null>(null);
  const [studyGuideFocus, setStudyGuideFocus] = useState<StudyGuideSectionFocus | null>(null);
  const [activeDrillContext, setActiveDrillContext] =
    useState<ActiveConceptDrillContext | null>(null);
  const [drillingConceptId, setDrillingConceptId] = useState<string | null>(null);
  const [contextualDrillError, setContextualDrillError] = useState<string | null>(null);
  const [testRestoreFocus, setTestRestoreFocus] = useState<TestRestoreFocus | null>(null);
  const [mountedTestSetIds, setMountedTestSetIds] = useState<string[]>([]);

  // Generation, Background Prefetch & Celebration state
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationTarget, setGenerationTarget] = useState<
    'questions' | 'guide' | 'flashcards' | null
  >(null);
  const [isGeneratingMindMap, setIsGeneratingMindMap] = useState(false);
  const [isAnalyzingMistakes, setIsAnalyzingMistakes] = useState(false);
  const [isGeneratingDrill, setIsGeneratingDrill] = useState(false);
  const [isBackgroundPrefetching, setIsBackgroundPrefetching] = useState(false);
  const [pendingRemedialCount, setPendingRemedialCount] = useState(0);
  const [generationTrace, setGenerationTrace] = useState<GenerationTraceEvent[]>([]);
  const [liveThinkingText, setLiveThinkingText] = useState('');
  const [guideGenerationProgress, setGuideGenerationProgress] = useState('');
  const [isReasoningPanelOpen, setIsReasoningPanelOpen] = useState(false);
  const [starCelebration, setStarCelebration] = useState<{
    stars: number;
    level: number;
    leveledUp: boolean;
  } | null>(null);
  const reasoningSectionRef = useRef<HTMLElement | null>(null);
  const prefetchLockRef = useRef(false);
  const prefetchCooldownUntilRef = useRef(0);
  const architectInFlightRef = useRef<Set<string>>(new Set());
  const architectCooldownUntilRef = useRef<Record<string, number>>({});
  const kgFallbackCooldownBySetRef = useRef<Record<string, number>>({});
  const reconciliationLockRef = useRef<Set<string>>(new Set());
  const reauditLockRef = useRef(false);
  const reauditCooldownUntilRef = useRef(0);
  const studySetsRef = useRef<StudySet[]>(studySets);
  const activeSetIdRef = useRef<string>(activeSetId);
  const drillingConceptKeyRef = useRef<string | null>(null);
  const slotsRef = useRef<ApiKeySlot[]>(slots);
  const activeSlotRef = useRef<number>(activeSlotIndex);
  const questionResetEpochRef = useRef<number>(0);
  const hasAppliedHydrationRef = useRef<boolean>(isAppStorageHydrated());
  const explicitGenAbortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const reauditAbortRef = useRef<AbortController | null>(null);
  const architectAbortRef = useRef<AbortController | null>(null);
  const secondaryGenAbortRef = useRef<AbortController | null>(null);
  const remedialAbortRef = useRef<Set<AbortController>>(new Set());
  const abortSetOwnerRef = useRef<WeakMap<AbortController, string>>(new WeakMap());

  const appendTraceEvent = useCallback((evt: GenerationTraceEvent) => {
    setGenerationTrace((prev) => [evt, ...prev].slice(0, 60));
  }, []);

  const handleToggleReasoningPanel = useCallback(() => {
    setIsReasoningPanelOpen((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => {
          reasoningSectionRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 50);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let mounted = true;
    const applyHydratedState = () => {
      if (!mounted) return;
      if (!hasAppliedHydrationRef.current) {
        hasAppliedHydrationRef.current = true;
        const hydratedSets = loadStudySets();
        const hydratedProjects = loadResearchProjects();
        setStudySets(hydratedSets);
        setActiveSetId(loadActiveSetId(hydratedSets));
        setExamHistory(loadExamHistory());
        setResearchProjects(hydratedProjects);
        setActiveResearchId((prev) =>
          prev && hydratedProjects.some((p) => p.id === prev)
            ? prev
            : (hydratedProjects[0]?.id ?? null)
        );
      }
      setStorageReady(true);
    };

    const unsub = onStorageHydrated(applyHydratedState);
    void initAppStorage().then(() => {
      if (mounted && isAppStorageHydrated()) {
        applyHydratedState();
      }
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    slotsRef.current = slots;
  }, [slots]);

  useEffect(() => {
    activeSlotRef.current = activeSlotIndex;
  }, [activeSlotIndex]);

  const syncSlots = useCallback((next: ApiKeySlot[]) => {
    slotsRef.current = next;
    setSlots(next);
  }, []);

  const mutateSlot = useCallback<SlotMutateFn>((slotIndex, updater) => {
    const next = applySingleSlotMutation(slotsRef.current, slotIndex, updater);
    slotsRef.current = next;
    setSlots(next);
  }, []);

  const syncActiveSlot = useCallback((idx: number) => {
    activeSlotRef.current = idx;
    setActiveSlotIndex(idx);
  }, []);

  const [toast, setToast] = useState<{
    type: 'info' | 'success' | 'error';
    message: string;
  } | null>(null);

  const isId = uiLang === 'id';

  const showToast = useCallback(
    (message: string, type: 'info' | 'success' | 'error' = 'info') => {
      setToast({ type, message });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Persist to localStorage + IndexedDB ONLY after async startup hydration finishes
  useEffect(() => {
    studySetsRef.current = studySets;
    if (!storageReady) return;
    saveStudySets(studySets);
  }, [studySets, storageReady]);

  useEffect(() => {
    if (!storageReady) return;
    saveActiveSetId(activeSetId);
  }, [activeSetId, storageReady]);

  useEffect(() => {
    saveApiKeySlots(slots);
  }, [slots]);

  useEffect(() => {
    saveActiveSlotIndex(activeSlotIndex);
  }, [activeSlotIndex]);

  useEffect(() => {
    saveSelectedModel(selectedModel);
  }, [selectedModel]);

  useEffect(() => {
    saveAvailableModels(availableModels);
  }, [availableModels]);

  useEffect(() => {
    saveUiLanguage(uiLang);
  }, [uiLang]);

  useEffect(() => {
    saveFeedbackLogs(feedbackLogs);
  }, [feedbackLogs]);

  useEffect(() => {
    if (!storageReady) return;
    saveExamHistory(examHistory);
  }, [examHistory, storageReady]);

  useEffect(() => {
    if (!storageReady) return;
    saveResearchProjects(researchProjects);
  }, [researchProjects, storageReady]);

  useEffect(() => {
    saveSlotModelOverrides(slotModelOverrides);
  }, [slotModelOverrides]);

  const abortBackgroundQuestionTasks = useCallback(() => {
    prefetchAbortRef.current?.abort();
    prefetchAbortRef.current = null;
    reauditAbortRef.current?.abort();
    reauditAbortRef.current = null;
    prefetchLockRef.current = false;
    reauditLockRef.current = false;
    setIsBackgroundPrefetching(false);
  }, []);

  const abortAllSetScopedTasks = useCallback(() => {
    explicitGenAbortRef.current?.abort();
    explicitGenAbortRef.current = null;
    architectAbortRef.current?.abort();
    architectAbortRef.current = null;
    secondaryGenAbortRef.current?.abort();
    secondaryGenAbortRef.current = null;
    prefetchAbortRef.current?.abort();
    prefetchAbortRef.current = null;
    reauditAbortRef.current?.abort();
    reauditAbortRef.current = null;
    remedialAbortRef.current.forEach((ctrl) => ctrl.abort());
    remedialAbortRef.current.clear();

    architectInFlightRef.current.clear();
    prefetchLockRef.current = false;
    reauditLockRef.current = false;
    setPendingRemedialCount(0);
    setIsGenerating(false);
    setGenerationTarget(null);
    setIsGeneratingMindMap(false);
    setIsAnalyzingMistakes(false);
    setIsGeneratingDrill(false);
    setIsBackgroundPrefetching(false);
    setGuideGenerationProgress('');
  }, []);

  const abortTasksForSet = useCallback((closingSetId: string) => {
    const belongsToSet = (ctrl: AbortController | null) => {
      if (!ctrl) return false;
      const owner = abortSetOwnerRef.current.get(ctrl);
      return !owner || owner === closingSetId;
    };

    if (belongsToSet(explicitGenAbortRef.current)) {
      explicitGenAbortRef.current?.abort();
      explicitGenAbortRef.current = null;
      setIsGenerating(false);
      setGenerationTarget(null);
      setIsBackgroundPrefetching(false);
      setGuideGenerationProgress('');
    }
    if (belongsToSet(architectAbortRef.current)) {
      architectAbortRef.current?.abort();
      architectAbortRef.current = null;
      architectInFlightRef.current.delete(closingSetId);
    }
    if (belongsToSet(secondaryGenAbortRef.current)) {
      secondaryGenAbortRef.current?.abort();
      secondaryGenAbortRef.current = null;
      setIsGeneratingMindMap(false);
      setIsAnalyzingMistakes(false);
      setIsGeneratingDrill(false);
    }
    if (belongsToSet(prefetchAbortRef.current)) {
      prefetchAbortRef.current?.abort();
      prefetchAbortRef.current = null;
      prefetchLockRef.current = false;
      setIsBackgroundPrefetching(false);
    }
    if (belongsToSet(reauditAbortRef.current)) {
      reauditAbortRef.current?.abort();
      reauditAbortRef.current = null;
      reauditLockRef.current = false;
    }

    const remainingRemedial: AbortController[] = [];
    remedialAbortRef.current.forEach((ctrl) => {
      if (belongsToSet(ctrl)) {
        ctrl.abort();
      } else {
        remainingRemedial.push(ctrl);
      }
    });
    remedialAbortRef.current = new Set(remainingRemedial);
    setPendingRemedialCount(remainingRemedial.length);
  }, []);

  const clearRecoveryUiState = useCallback((forSetId?: string) => {
    setLearningContextRequest(null);
    setReturnToContextAfterGrounding(null);
    setActiveLearningContext(null);
    setContextualDrillError(null);
    setDrillingConceptId(null);
    drillingConceptKeyRef.current = null;
    setTestRestoreFocus(null);
    if (!forSetId) {
      setRecoveryReturn(null);
      setStudyGuideFocus(null);
      setActiveDrillContext(null);
      setExcludedInterventions({});
      setDismissedInterventionKeys({});
    } else {
      setRecoveryReturn((prev) => (prev?.studySetId === forSetId ? null : prev));
      setStudyGuideFocus((prev) => (prev?.studySetId === forSetId ? null : prev));
      setActiveDrillContext((prev) => (prev?.studySetId === forSetId ? null : prev));
    }
  }, []);

  useEffect(() => {
    activeSetIdRef.current = activeSetId;
    clearRecoveryUiState();
    const closingSetId = activeSetId;
    return () => {
      abortTasksForSet(closingSetId);
    };
  }, [activeSetId, abortTasksForSet, clearRecoveryUiState]);

  useEffect(() => {
    return () => {
      abortAllSetScopedTasks();
    };
  }, [abortAllSetScopedTasks]);

  const activeSet =
    studySets.find((s) => s.id === activeSetId) ?? studySets[0];

  useEffect(() => {
    activeSetIdRef.current = activeSet?.id ?? '';
    if (activeTab === 'test' && activeSet?.id) {
      setMountedTestSetIds((prev) =>
        prev.includes(activeSet.id) ? prev : [...prev, activeSet.id]
      );
    }
  }, [activeTab, activeSet?.id]);

  const updateSetById = useCallback((setId: string, updater: (prev: StudySet) => StudySet) => {
    setStudySets((prev) =>
      prev.map((s) => (s.id === setId ? updater(s) : s))
    );
  }, []);

  const updateActiveSet = useCallback(
    (patch: Partial<StudySet>) => {
      if (!activeSet) return;
      updateSetById(activeSet.id, (prev) => ({
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      }));
    },
    [activeSet, updateSetById]
  );

  const handleOpenGrounding = useCallback((req: GroundingRequest) => {
    setLearningContextRequest(null);
    setReturnToContextAfterGrounding(null);
    setGroundingRequest(req);
  }, []);

  const handleOpenQuestionContext = useCallback((req: QuestionLearningContextRequest) => {
    setGroundingRequest(null);
    setReturnToContextAfterGrounding(null);
    setContextualDrillError(null);
    setLearningContextRequest(req);
  }, []);

  const handleOpenSourceFromContext = useCallback(
    (req: GroundingRequest) => {
      if (learningContextRequest) {
        setReturnToContextAfterGrounding(learningContextRequest);
      }
      setLearningContextRequest(null);
      setGroundingRequest(req);
    },
    [learningContextRequest]
  );

  const handleBackToContextFromGrounding = useCallback(() => {
    setGroundingRequest(null);
    setLearningContextRequest(returnToContextAfterGrounding);
    setReturnToContextAfterGrounding(null);
  }, [returnToContextAfterGrounding]);

  const buildQuestionReturnLabel = useCallback(
    (req: Pick<QuestionLearningContextRequest, 'questionIndex' | 'sourceMode' | 'examStatus'>) => {
      const num = req.questionIndex + 1;
      if (req.sourceMode === 'test') {
        if (req.examStatus === 'completed') {
          return isId ? `Soal #${num} · Review Ujian` : `Question #${num} · Exam Review`;
        }
        return isId ? `Soal #${num} · Ujian` : `Question #${num} · Exam`;
      }
      return isId ? `Soal #${num} · Smart Study` : `Question #${num} · Smart Study`;
    },
    [isId]
  );

  const handleOpenStudyGuideSection = useCallback(
    (sectionIndex: number) => {
      const targetSet = studySetsRef.current.find((s) => s.id === activeSetIdRef.current) ?? activeSet;
      const validIdx = resolveStudyGuideFocus(targetSet?.studyGuide?.sections, sectionIndex);
      if (targetSet && validIdx !== null) {
        setStudyGuideFocus({
          studySetId: targetSet.id,
          sectionIndex: validIdx,
          nonce: Date.now(),
        });
        setActiveTab('study_guide');
      } else if (validIdx !== null) {
        setActiveTab('study_guide');
      }
    },
    [activeSet]
  );

  const handleNavigateToStudyGuideFromContext = useCallback(
    (payload: OpenStudyGuideSectionPayload) => {
      if (!activeSet) return;
      const validIdx = resolveStudyGuideFocus(activeSet.studyGuide?.sections, payload.sectionIndex);
      if (validIdx === null) return;
      if (learningContextRequest && learningContextRequest.studySetId === activeSet.id) {
        const questionLabel = buildQuestionReturnLabel(learningContextRequest);
        setRecoveryReturn({
          studySetId: activeSet.id,
          sourceMode: learningContextRequest.sourceMode,
          questionId: learningContextRequest.question.id,
          questionIndex: learningContextRequest.questionIndex,
          questionLabel,
          conceptLabel: payload.conceptLabel,
          examSessionId: learningContextRequest.examSessionId,
          examStatus: learningContextRequest.examStatus,
          reason: 'study_guide',
        });
        setStudyGuideFocus({
          studySetId: activeSet.id,
          sectionIndex: validIdx,
          conceptId: payload.conceptId,
          conceptLabel: payload.conceptLabel,
          mappingStatus: payload.mappingStatus,
          matchReason: payload.matchReason,
          isConceptualOnly: payload.isConceptualOnly,
          sourceQuestionLabel: questionLabel,
          highlightedPassage: payload.highlightedPassage,
          nonce: Date.now(),
        });
      } else {
        setStudyGuideFocus({
          studySetId: activeSet.id,
          sectionIndex: validIdx,
          conceptId: payload.conceptId,
          conceptLabel: payload.conceptLabel,
          mappingStatus: payload.mappingStatus,
          matchReason: payload.matchReason,
          isConceptualOnly: payload.isConceptualOnly,
          highlightedPassage: payload.highlightedPassage,
          nonce: Date.now(),
        });
      }
      setLearningContextRequest(null);
      setReturnToContextAfterGrounding(null);
      setActiveTab('study_guide');
    },
    [activeSet, buildQuestionReturnLabel, learningContextRequest]
  );

  const handleNavigateFromQuestionToStudyGuide = useCallback(
    (question: QuestionItem, sectionIndex: number, questionIndex: number) => {
      if (!activeSet) return;
      const validIdx = resolveStudyGuideFocus(activeSet.studyGuide?.sections, sectionIndex);
      if (validIdx === null) return;
      const ctx = resolveQuestionLearningContext(activeSet, question);
      const questionLabel = isId
        ? `Soal #${questionIndex + 1} · Smart Study`
        : `Question #${questionIndex + 1} · Smart Study`;
      setRecoveryReturn({
        studySetId: activeSet.id,
        sourceMode: 'smart_study',
        questionId: question.id,
        questionIndex,
        questionLabel,
        conceptLabel: ctx.primaryConcept?.node.label,
        reason: 'study_guide',
      });
      setStudyGuideFocus({
        studySetId: activeSet.id,
        sectionIndex: validIdx,
        conceptId: ctx.primaryConcept?.node.id,
        conceptLabel: ctx.primaryConcept?.node.label,
        mappingStatus: ctx.mappingStatus,
        matchReason: ctx.primarySection?.sectionIndex === validIdx ? ctx.primarySection.matchReason : undefined,
        isConceptualOnly: ctx.primarySection?.isConceptualOnly ?? true,
        sourceQuestionLabel: questionLabel,
        nonce: Date.now(),
      });
      setActiveTab('study_guide');
    },
    [activeSet, isId]
  );

  const handleReturnToAssessment = useCallback(
    (overrideReturn?: RecoveryReturnContext) => {
      const target = overrideReturn || recoveryReturn;
      if (!activeSet || !isRecoveryContextValidForSet(target, activeSet.id) || !target) return;
      if (target.sourceMode === 'test') {
        setTestRestoreFocus({
          examSessionId: target.examSessionId,
          questionId: target.questionId,
          questionIndex: target.questionIndex,
          nonce: Date.now(),
        });
        setActiveTab('test');
      } else {
        const idx = resolveReturnQuestionIndex(activeSet.questions, target);
        setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: idx }));
        setActiveTab('smart_study');
      }
      if (target.reason === 'concept_drill') {
        setActiveDrillContext(null);
      } else {
        setStudyGuideFocus(null);
      }
      setRecoveryReturn(null);
    },
    [activeSet, recoveryReturn]
  );

  const handleSaveFeynmanSession = useCallback(
    (sessionKey: string, session: FeynmanSession) => {
      if (!activeSet) return;
      const feynmanEvent = createFeynmanEvidence({ session });
      updateSetById(activeSet.id, (prev) => {
        const next: StudySet = {
          ...prev,
          feynmanSessions: {
            ...(prev.feynmanSessions || {}),
            [sessionKey]: session,
          },
          updatedAt: Date.now(),
        };
        return feynmanEvent ? syncStudySetLearningState(next, feynmanEvent) : next;
      });
    },
    [activeSet, updateSetById]
  );

  const handleOpenStudyGuideSectionById = useCallback(
    (sectionId: string, fallbackIndex?: number) => {
      const targetSet =
        studySetsRef.current.find((s) => s.id === activeSetIdRef.current) ?? activeSet;
      const idx = resolveSectionIndexByIdOrFallback(
        targetSet?.studyGuide,
        sectionId,
        fallbackIndex
      );
      if (idx >= 0) {
        handleOpenStudyGuideSection(idx);
      } else {
        setActiveTab('study_guide');
      }
    },
    [activeSet, handleOpenStudyGuideSection]
  );

  const handleLaunchActiveLearning = useCallback(
    (
      pattern: ActiveLearningPattern,
      conceptId: string,
      conceptLabel: string,
      opts?: { questionId?: string; diagnosisId?: string; interventionId?: string }
    ) => {
      if (!activeSet) return;
      const { context, startEvent } = createActiveLearningContext({
        pattern,
        conceptIds: conceptId ? [conceptId] : [],
        conceptLabel: conceptLabel || (isId ? 'Konsep' : 'Concept'),
        questionId: opts?.questionId,
        diagnosisId: opts?.diagnosisId,
        interventionId: opts?.interventionId,
      });
      setLearningContextRequest(null);
      setActiveLearningContext(context);
      updateSetById(activeSet.id, (prev) => syncStudySetLearningState(prev, startEvent));
    },
    [activeSet, isId, updateSetById]
  );

  const handleCompleteActiveLearning = useCallback(
    (
      completedContext: ActiveLearningContext,
      events?: LearningEvidenceEvent | LearningEvidenceEvent[]
    ) => {
      if (!activeSet) return;
      const eventList = Array.isArray(events) ? events : events ? [events] : [];
      updateSetById(activeSet.id, (prev) => {
        const existing = Array.isArray(prev.activeLearningSessions)
          ? prev.activeLearningSessions
          : [];
        const updatedSessions = [
          ...existing.filter((s) => s.sessionId !== completedContext.sessionId),
          completedContext,
        ].slice(-150);
        const next: StudySet = {
          ...prev,
          activeLearningSessions: updatedSessions,
          updatedAt: Date.now(),
        };
        return eventList.length > 0 ? syncStudySetLearningState(next, eventList) : next;
      });
      setActiveLearningContext(null);
    },
    [activeSet, updateSetById]
  );

  const handleAbandonActiveLearning = useCallback(
    (abandonedContext: ActiveLearningContext, event: LearningEvidenceEvent) => {
      if (!activeSet) return;
      updateSetById(activeSet.id, (prev) => {
        const existing = Array.isArray(prev.activeLearningSessions)
          ? prev.activeLearningSessions
          : [];
        const updatedSessions = [
          ...existing.filter((s) => s.sessionId !== abandonedContext.sessionId),
          abandonedContext,
        ].slice(-150);
        const next: StudySet = {
          ...prev,
          activeLearningSessions: updatedSessions,
          updatedAt: Date.now(),
        };
        return syncStudySetLearningState(next, event);
      });
      setActiveLearningContext(null);
    },
    [activeSet, updateSetById]
  );

  const handleOverrideDiagnosis = useCallback(
    (diagnosisId: string, category: LearningErrorCategory, note?: string) => {
      if (!activeSet) return;
      const nowMs = Date.now();
      updateSetById(activeSet.id, (prev) => {
        const nextDiagnoses = (prev.diagnoses || []).map((d) =>
          d.diagnosisId === diagnosisId ? applyDiagnosisOverride(d, { category, note }, nowMs) : d
        );
        const draft: StudySet = {
          ...prev,
          diagnoses: nextDiagnoses,
          updatedAt: nowMs,
        };
        return {
          ...draft,
          masteryRecords: computeAllConceptMastery(draft, nowMs),
        };
      });
    },
    [activeSet, updateSetById]
  );

  const handleUpdateLearnerGoals = useCallback(
    (goals: LearnerGoalPreferences) => {
      updateActiveSet({ learnerGoals: goals });
    },
    [updateActiveSet]
  );

  const handleFlashcardReviewed = useCallback(
    (card: FlashcardItem, outcome: 'learning' | 'known') => {
      if (!activeSet) return;
      const event = createFlashcardEvidence({ card, outcome });
      updateSetById(activeSet.id, (prev) => syncStudySetLearningState(prev, event));
    },
    [activeSet, updateSetById]
  );

  const handleRefreshModels = useCallback(async () => {
    setIsLoadingModels(true);
    setModelsError(null);
    try {
      const models = await fetchCoarenaModels(slots, activeSlotIndex);
      setAvailableModels(models);
      if (models.length > 0 && !selectedModel.trim()) {
        const firstCustom = models.find((m) => m.provider === 'custom');
        const defaultHelium = models.find((m) => m.id === 'gemini-helium');
        const defaultHydrogen = models.find((m) => m.id === 'gemini-4-hydrogen');
        const defaultFlashLite = models.find((m) => m.id === 'gemini-3.5-flash-lite');
        const defaultLuna = models.find((m) => m.id === 'gpt-6-luna');
        setSelectedModel(
          firstCustom
            ? firstCustom.id
            : defaultHelium
            ? defaultHelium.id
            : defaultHydrogen
            ? defaultHydrogen.id
            : defaultFlashLite
            ? defaultFlashLite.id
            : defaultLuna
            ? defaultLuna.id
            : models[0].id
        );
      }
      showToast(
        isId
          ? `Berhasil memuat ${models.length} model live.`
          : `Loaded ${models.length} live models.`,
        'success'
      );
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : 'Gagal memuat daftar model.');
    } finally {
      setIsLoadingModels(false);
    }
  }, [slots, activeSlotIndex, selectedModel, isId, showToast]);

  // Fetch models automatically on startup if cache is empty
  useEffect(() => {
    if (availableModels.length === 0) {
      fetchCoarenaModels(slots, activeSlotIndex)
        .then((models) => {
          if (models.length > 0) {
            setAvailableModels(models);
          }
        })
        .catch(() => {
          // Silent on boot
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const markQuestionsOnChecklist = useCallback(
    (
      existing: Record<string, ChecklistItemStatus> | undefined,
      newQuestions: QuestionItem[]
    ): Record<string, ChecklistItemStatus> => {
      const next: Record<string, ChecklistItemStatus> = { ...(existing || {}) };
      for (const q of newQuestions) {
        for (const cid of q.coveredChecklistIds || []) {
          if (!next[cid] || next[cid] === 'pending') {
            next[cid] = 'in_progress';
          }
        }
      }
      return next;
    },
    []
  );

  const reconcileSetQuestionsWithKnowledgeGraph = useCallback(
    (targetSetId: string, kgOverride?: KnowledgeGraphData | null) => {
      if (!targetSetId || reconciliationLockRef.current.has(targetSetId)) return;
      const liveSet = studySetsRef.current.find((s) => s.id === targetSetId);
      if (!liveSet) return;
      const candidateKg = kgOverride ?? liveSet.knowledgeGraph;
      if (!candidateKg || !candidateKg.nodes || candidateKg.nodes.length === 0) return;

      reconciliationLockRef.current.add(targetSetId);
      try {
        updateSetById(targetSetId, (prev) => {
          const prevKg = prev.knowledgeGraph;
          const chosenKg =
            kgOverride &&
            (!prevKg || (kgOverride.version ?? 1) >= (prevKg.version ?? 1))
              ? kgOverride
              : prevKg;
          if (!chosenKg || !chosenKg.nodes || chosenKg.nodes.length === 0) {
            return prev;
          }

          const recon = reconcileQuestionsWithKnowledgeGraph(
            prev.questions,
            prev,
            chosenKg,
            { projectAnsweredMastery: true }
          );
          if (recon.changedCount === 0 && recon.masteryAppliedQuestionIds.length === 0) {
            return prev;
          }

          const nextKg: KnowledgeGraphData = {
            ...recon.knowledgeGraph,
            readiness: evaluateKnowledgeGraphReadiness(recon.knowledgeGraph, prev),
          };
          nextKg.crossArtifactAudit = validateCrossArtifactConsistency({
            ...prev,
            questions: recon.questions,
            knowledgeGraph: nextKg,
          });

          return {
            ...prev,
            questions: recon.questions,
            knowledgeGraph: nextKg,
            updatedAt: Date.now(),
          };
        });
      } finally {
        reconciliationLockRef.current.delete(targetSetId);
      }
    },
    [updateSetById]
  );

  const ensureStudyGuideArchitect = useCallback(
    async (targetSet: StudySet, notifyUser = false): Promise<StudySet> => {
      const hasSource = targetSet.materials.length > 0 || targetSet.promptTopic.trim().length > 0;
      if (!hasSource) return targetSet;

      const fingerprint = computeMaterialFingerprint(targetSet);
      const needsKg = !shouldSkipAutomaticKnowledgeGraphRegen(
        targetSet.knowledgeGraph,
        targetSet,
        kgFallbackCooldownBySetRef.current[targetSet.id]
      );
      const needsGuide =
        !targetSet.studyGuide?.checklist ||
        targetSet.studyGuide.checklist.length === 0 ||
        (targetSet.studyGuide.materialFingerprint &&
          targetSet.studyGuide.materialFingerprint !== fingerprint);

      if (!needsKg && !needsGuide) return targetSet;
      if (architectInFlightRef.current.has(targetSet.id)) return targetSet;
      if (!notifyUser && !needsKg && Date.now() < (architectCooldownUntilRef.current[targetSet.id] ?? 0)) {
        return targetSet;
      }

      const controller = new AbortController();
      architectAbortRef.current = controller;
      architectInFlightRef.current.add(targetSet.id);
      if (notifyUser) {
        showToast(
          isId
            ? 'Agen Arsitek Study Guide menyusun checklist acuan secara paralel...'
            : 'Study Guide Architect Agent is mapping your checklist in parallel...',
          'info'
        );
      }

      try {
        // Knowledge Graph First (decoupled from checklist existence)
        let kg = targetSet.knowledgeGraph ?? null;
        let projectedMap = targetSet.mindMap ?? null;
        if (needsKg) {
          kg = await generateKnowledgeGraph({
            studySet: targetSet,
            slots: slotsRef.current,
            activeSlotIndex: activeSlotRef.current,
            model: selectedModel,
            slotModelOverrides,
            signal: controller.signal,
            onSlotMutate: mutateSlot,
            onSlotsChange: syncSlots,
            onActiveSlotChange: syncActiveSlot,
            onRotationNotice: (msg) => showToast(msg, 'info'),
            onTraceEvent: appendTraceEvent,
          });
          if (kg.isLocalFallback || kg.processingManifest?.isPartial) {
            kgFallbackCooldownBySetRef.current[targetSet.id] = Date.now() + 180_000;
          } else {
            delete kgFallbackCooldownBySetRef.current[targetSet.id];
          }
          projectedMap = convertKnowledgeGraphToMindMap(kg);
        }

        if (controller.signal.aborted) return targetSet;
        const setWithKg: StudySet = { ...targetSet, knowledgeGraph: kg };
        let guide = targetSet.studyGuide ?? null;
        if (needsGuide) {
          guide = await generateStudyGuide({
            studySet: setWithKg,
            slots: slotsRef.current,
            activeSlotIndex: activeSlotRef.current,
            model: selectedModel,
            slotModelOverrides,
            availableModels,
            signal: controller.signal,
            onSlotMutate: mutateSlot,
            onSlotsChange: syncSlots,
            onActiveSlotChange: syncActiveSlot,
            onRotationNotice: (msg) => showToast(msg, 'info'),
            onTraceEvent: appendTraceEvent,
            onLiveThinking: setLiveThinkingText,
          });
        } else if (guide && kg) {
          guide = {
            ...guide,
            sections: bindStudyGuideSectionsToGraph(guide.sections, kg),
            graphId: kg.id,
            graphVersion: kg.version,
          };
        }

        if (controller.signal.aborted) return targetSet;
        const syncedMap = kg ? convertKnowledgeGraphToMindMap(kg) : projectedMap;
        const syncedKg = kg
          ? {
              ...kg,
              staleArtifacts: { ...kg.staleArtifacts, studyGuide: false, mindMap: false },
            }
          : null;

        let committedUpdated: StudySet | null = null;
        updateSetById(targetSet.id, (prev) => {
          const recon = syncedKg
            ? reconcileQuestionsWithKnowledgeGraph(prev.questions, { ...prev, studyGuide: guide ?? prev.studyGuide }, syncedKg, {
                projectAnsweredMastery: true,
              })
            : null;
          const nextQuestions = recon ? recon.questions : prev.questions;
          const finalKg = recon
            ? {
                ...recon.knowledgeGraph,
                readiness: evaluateKnowledgeGraphReadiness(recon.knowledgeGraph, prev),
              }
            : syncedKg;
          if (finalKg) {
            finalKg.crossArtifactAudit = validateCrossArtifactConsistency({
              ...prev,
              questions: nextQuestions,
              knowledgeGraph: finalKg,
              mindMap: syncedMap ?? prev.mindMap,
              studyGuide: guide ?? prev.studyGuide,
            });
          }
          const nextSet: StudySet = {
            ...prev,
            questions: nextQuestions,
            knowledgeGraph: finalKg ?? prev.knowledgeGraph,
            mindMap: syncedMap ?? prev.mindMap,
            studyGuide: guide ?? prev.studyGuide,
            updatedAt: Date.now(),
          };
          committedUpdated = nextSet;
          return nextSet;
        });

        if (guide && (!guide.checklist || guide.checklist.length === 0 || guide.isLocalFallback)) {
          architectCooldownUntilRef.current[targetSet.id] = Date.now() + 120_000;
        }
        return (
          committedUpdated || {
            ...setWithKg,
            knowledgeGraph: syncedKg,
            mindMap: syncedMap,
            studyGuide: guide,
            updatedAt: Date.now(),
          }
        );
      } catch (err) {
        if (isAbortError(err, controller.signal)) return targetSet;
        architectCooldownUntilRef.current[targetSet.id] = Date.now() + 120_000;
        kgFallbackCooldownBySetRef.current[targetSet.id] = Date.now() + 120_000;
        throw err;
      } finally {
        if (architectAbortRef.current === controller) {
          architectAbortRef.current = null;
        }
        architectInFlightRef.current.delete(targetSet.id);
      }
    },
    [selectedModel, slotModelOverrides, availableModels, isId, showToast, updateSetById, mutateSlot, syncSlots, syncActiveSlot, appendTraceEvent]
  );

  const usableSlotSignature = slots
    .map((s) => {
      const hasKey = s.apiKey.trim().length > 0;
      const usable =
        hasKey &&
        s.status !== 'invalid' &&
        s.status !== 'exhausted' &&
        !isCustomSlotDailyExhausted(s);
      const nonInvalid = hasKey && s.status !== 'invalid' && !isCustomSlotDailyExhausted(s);
      return `${s.slotIndex}:${usable ? 'u' : nonInvalid ? 'c' : 'x'}:${s.customBaseUrl || ''}:${s.customModel || ''}`;
    })
    .join('|');

  // Aggressive Zero-Wait Prefetcher: keeps >=5 unanswered questions ready in Smart Study & pre-warms from nearby tabs
  useEffect(() => {
    if (!storageReady || isApiKeyModalOpen) return;
    const isPrefetchTab =
      activeTab === 'smart_study' ||
      activeTab === 'materials' ||
      activeTab === 'study_guide' ||
      activeTab === 'mistakes';
    if (!isPrefetchTab || !activeSet) return;
    if (activeSet.materials.length === 0 && !activeSet.promptTopic.trim()) return;
    if (Date.now() < prefetchCooldownUntilRef.current) return;
    const liveSlots = slotsRef.current;
    const hasConfiguredKey = liveSlots.some(
      (s) =>
        s.apiKey.trim().length > 0 &&
        s.status !== 'invalid' &&
        s.status !== 'exhausted' &&
        !isCustomSlotDailyExhausted(s)
    );
    if (!hasConfiguredKey) return;
    if (prefetchLockRef.current || isGenerating || explicitGenAbortRef.current) return;

    const currentIdx = questionIndexBySet[activeSet.id] ?? 0;
    const unansweredAhead = activeSet.questions
      .slice(currentIdx)
      .filter((q) => !isQuestionAnswered(q)).length;

    const barTarget = (activeSet.barBaseTarget || 20) + (activeSet.barRemedialAdded || 0);
    const barRemainingNeeded = Math.max(0, barTarget - (activeSet.barCompleted || 0));
    const threshold = activeTab === 'smart_study' ? 5 : 2;

    if (unansweredAhead < threshold && barRemainingNeeded > unansweredAhead) {
      prefetchLockRef.current = true;
      setIsBackgroundPrefetching(true);

      const controller = new AbortController();
      prefetchAbortRef.current?.abort();
      prefetchAbortRef.current = controller;

      const epochAtStart = questionResetEpochRef.current;
      const targetSetId = activeSet.id;
      const batchSize =
        activeTab === 'smart_study'
          ? Math.min(6, Math.max(3, barRemainingNeeded - unansweredAhead))
          : 3;

      // Never block prefetch on Study Guide Architect — run in parallel only when not cooling down
      if (Date.now() >= (architectCooldownUntilRef.current[targetSetId] ?? 0)) {
        void ensureStudyGuideArchitect(activeSet, false).catch(() => {});
      }

      const targetChecklistItems = selectNextUncoveredChecklistItems(activeSet, batchSize);
      generateAdaptiveQuestions({
        studySet: activeSet,
        count: batchSize,
        likertLevel: activeSet.likertLevel,
        activeIndicators: activeSet.enabledIndicators,
        targetChecklistItems,
        feedbackLogs,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
        onBatchReady: (batchQuestions) => {
          if (
            controller.signal.aborted ||
            questionResetEpochRef.current !== epochAtStart ||
            batchQuestions.length === 0
          ) {
            return;
          }
          updateSetById(targetSetId, (prev) => {
            const existingIds = new Set(prev.questions.map((q) => q.id));
            const unique = batchQuestions.filter((q) => !existingIds.has(q.id));
            if (unique.length === 0) return prev;
            return {
              ...prev,
              questions: [...prev.questions, ...unique],
              barChecklistStatuses: markQuestionsOnChecklist(prev.barChecklistStatuses, unique),
              updatedAt: Date.now(),
            };
          });
        },
      })
        .then((res) => {
          if (controller.signal.aborted) return;
          const aiCount = res.questions.filter((q) => !q.isLocalFallback).length;
          if (aiCount === 0) {
            prefetchCooldownUntilRef.current = Date.now() + 90_000;
          }
        })
        .catch((err) => {
          if (isAbortError(err, controller.signal)) return;
          // Back off for 90s on failure so background prefetch never loops/spams API keys
          prefetchCooldownUntilRef.current = Date.now() + 90_000;
        })
        .finally(() => {
          if (prefetchAbortRef.current === controller) {
            prefetchAbortRef.current = null;
            prefetchLockRef.current = false;
            setIsBackgroundPrefetching(false);
          }
        });
    }
  }, [
    storageReady,
    activeTab,
    activeSet,
    questionIndexBySet,
    usableSlotSignature,
    selectedModel,
    slotModelOverrides,
    availableModels,
    feedbackLogs,
    isApiKeyModalOpen,
    isGenerating,
    updateSetById,
    showToast,
    ensureStudyGuideArchitect,
    markQuestionsOnChecklist,
    mutateSlot,
    syncSlots,
    syncActiveSlot,
    appendTraceEvent,
  ]);

  // Silent Background Auto-Reauditor: rescues unanswered non-fallback 'unverified' questions when idle
  useEffect(() => {
    if (!storageReady || isApiKeyModalOpen || !activeSet || isGenerating || explicitGenAbortRef.current || prefetchLockRef.current || reauditLockRef.current) return;
    if (Date.now() < reauditCooldownUntilRef.current) return;
    const liveSlots = slotsRef.current;
    const hasHealthyKey = liveSlots.some(
      (s) =>
        s.apiKey.trim().length > 0 &&
        s.status !== 'invalid' &&
        s.status !== 'exhausted' &&
        !isCustomSlotDailyExhausted(s)
    );
    if (!hasHealthyKey) return;

    const now = Date.now();
    const candidates = activeSet.questions
      .filter(
        (q) =>
          !q.isLocalFallback &&
          !isQuestionAnswered(q) &&
          computeOverallAuditStatus(q.auditSummary) === 'unverified' &&
          (!q.auditSummary?.lastAuditAttemptAt || now - q.auditSummary.lastAuditAttemptAt > 120_000)
      )
      .slice(0, 4);

    if (candidates.length === 0) return;

    reauditLockRef.current = true;
    const controller = new AbortController();
    reauditAbortRef.current?.abort();
    reauditAbortRef.current = controller;

    const epochAtStart = questionResetEpochRef.current;
    const targetSetId = activeSet.id;
    const candidateIds = new Set(candidates.map((c) => c.id));

    const stampAttemptedCandidates = (updates?: Map<string, QuestionItem>) => {
      const attemptTs = Date.now();
      updateSetById(targetSetId, (prev) => ({
        ...prev,
        questions: prev.questions.map((q) => {
          const updated = updates?.get(q.id);
          if (updated) {
            return {
              ...updated,
              auditSummary: updated.auditSummary
                ? { ...updated.auditSummary, lastAuditAttemptAt: updated.auditSummary.lastAuditAttemptAt ?? attemptTs }
                : undefined,
            };
          }
          if (candidateIds.has(q.id)) {
            return {
              ...q,
              auditSummary: {
                ...(q.auditSummary || {
                  substanceVerdict: 'unverified',
                  psychometricVerdict: 'unverified',
                  editorialVerdict: 'unverified',
                  arbitratorDecision: 'unverified',
                  overallStatus: 'unverified',
                }),
                lastAuditAttemptAt: attemptTs,
              },
            };
          }
          return q;
        }),
        updatedAt: attemptTs,
      }));
    };

    reauditUnverifiedQuestions({
      studySet: activeSet,
      candidates,
      slots: slotsRef.current,
      activeSlotIndex: activeSlotRef.current,
      model: selectedModel,
      slotModelOverrides,
      availableModels,
      signal: controller.signal,
      onSlotMutate: mutateSlot,
      onSlotsChange: syncSlots,
      onTraceEvent: appendTraceEvent,
    })
      .then(({ updatedById }) => {
        if (controller.signal.aborted || questionResetEpochRef.current !== epochAtStart) {
          return;
        }
        const anyStillUnverified =
          updatedById.size === 0 ||
          Array.from(updatedById.values()).some(
            (uq) => computeOverallAuditStatus(uq.auditSummary) === 'unverified'
          );
        if (anyStillUnverified) {
          reauditCooldownUntilRef.current = Date.now() + 120_000;
        }
        stampAttemptedCandidates(updatedById);
      })
      .catch((err) => {
        if (isAbortError(err, controller.signal)) return;
        reauditCooldownUntilRef.current = Date.now() + 120_000;
        if (questionResetEpochRef.current === epochAtStart) {
          stampAttemptedCandidates();
        }
      })
      .finally(() => {
        if (reauditAbortRef.current === controller) {
          reauditAbortRef.current = null;
          reauditLockRef.current = false;
        }
      });
  }, [
    storageReady,
    activeSet,
    isApiKeyModalOpen,
    isGenerating,
    usableSlotSignature,
    selectedModel,
    slotModelOverrides,
    availableModels,
    updateSetById,
    mutateSlot,
    syncSlots,
    syncActiveSlot,
    appendTraceEvent,
  ]);

  // Background Zero-Wait Question Reconciliation: binds Batch 1 / stale-version questions idempotently when KG is ready
  useEffect(() => {
    if (!storageReady || !activeSet || !activeSet.knowledgeGraph) return;
    const kg = activeSet.knowledgeGraph;
    if (!kg.nodes || kg.nodes.length === 0) return;

    const readiness = evaluateKnowledgeGraphReadiness(kg, activeSet);
    if (!readiness.canReuseForGeneration) return;

    const kgVer = typeof kg.version === 'number' ? kg.version : 1;
    const hasPendingRecon = activeSet.questions.some(
      (q) =>
        q.reconciliationStatus === 'needs_reconciliation' ||
        (!q.targetConceptIds?.length && q.reconciliationStatus !== 'unmapped') ||
        (typeof q.graphVersion === 'number' && q.graphVersion < kgVer) ||
        (q.graphVersion === undefined && q.reconciliationStatus !== 'unmapped')
    );

    if (!hasPendingRecon) return;
    reconcileSetQuestionsWithKnowledgeGraph(activeSet.id, kg);
  }, [storageReady, activeSet, reconcileSetQuestionsWithKnowledgeGraph]);

  const handleUpdateSlot = useCallback((slotIndex: number, patch: Partial<ApiKeySlot>) => {
    const next = applySingleSlotMutation(slotsRef.current, slotIndex, (s) => ({
      ...s,
      ...patch,
    }));
    slotsRef.current = next;
    setSlots(next);
  }, []);

  const handleSetActiveSlot = useCallback((slotIndex: number) => {
    activeSlotRef.current = slotIndex;
    setActiveSlotIndex(slotIndex);
    const next = slotsRef.current.map((s) => {
      if (s.slotIndex === slotIndex && s.apiKey.trim()) {
        return { ...s, status: 'active' as const };
      }
      if (s.status === 'active') {
        return {
          ...s,
          status: (s.apiKey.trim() ? 'ready' : 'empty') as ApiKeySlot['status'],
        };
      }
      return s;
    });
    slotsRef.current = next;
    setSlots(next);
  }, []);

  const handleResetAllExhausted = () => {
    syncSlots(
      slotsRef.current.map((s) =>
        s.apiKey.trim() && (s.status === 'exhausted' || s.status === 'invalid')
          ? { ...s, status: 'ready', lastError: undefined, cooldownUntil: undefined }
          : s
      )
    );
    prefetchCooldownUntilRef.current = 0;
    reauditCooldownUntilRef.current = 0;
    architectCooldownUntilRef.current = {};
    kgFallbackCooldownBySetRef.current = {};
    showToast(
      isId ? 'Semua status limit key direset ke Siap.' : 'Exhausted key statuses reset.',
      'info'
    );
  };

  const handleGenerateQuestions = async (count = 4, overrideSet?: StudySet) => {
    const targetSet = overrideSet ?? activeSet;
    if (!targetSet) return;
    abortBackgroundQuestionTasks();
    explicitGenAbortRef.current?.abort();
    const controller = new AbortController();
    explicitGenAbortRef.current = controller;

    prefetchCooldownUntilRef.current = 0;
    const epochAtStart = questionResetEpochRef.current;
    const initialPrevCount = targetSet.questions.length;
    let unlockedUi = false;

    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      // Zero-wait: run Study Guide Architect in parallel — never block Question Batch 1!
      void ensureStudyGuideArchitect(targetSet, false).catch(() => {});

      const targetChecklistItems = selectNextUncoveredChecklistItems(targetSet, count);

      const res = await generateAdaptiveQuestions({
        studySet: targetSet,
        count,
        likertLevel: targetSet.likertLevel,
        activeIndicators: targetSet.enabledIndicators,
        targetChecklistItems,
        feedbackLogs,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
        onBatchReady: (batchQuestions) => {
          if (
            controller.signal.aborted ||
            questionResetEpochRef.current !== epochAtStart ||
            batchQuestions.length === 0
          ) {
            return;
          }
          updateSetById(targetSet.id, (prev) => {
            const existingIds = new Set(prev.questions.map((q) => q.id));
            const unique = batchQuestions.filter((q) => !existingIds.has(q.id));
            if (unique.length === 0) return prev;
            return {
              ...prev,
              questions: [...prev.questions, ...unique],
              barChecklistStatuses: markQuestionsOnChecklist(prev.barChecklistStatuses, unique),
              updatedAt: Date.now(),
            };
          });
          if (!unlockedUi) {
            unlockedUi = true;
            setQuestionIndexBySet((prev) => ({ ...prev, [targetSet.id]: initialPrevCount }));
            setActiveTab('smart_study');
            setIsGenerating(false);
            setGenerationTarget(null);
            setIsBackgroundPrefetching(true);
          }
        },
      });

      if (controller.signal.aborted) return;

      if (!unlockedUi && questionResetEpochRef.current === epochAtStart && res.questions.length > 0) {
        updateSetById(targetSet.id, (prev) => {
          const existingIds = new Set(prev.questions.map((q) => q.id));
          const unique = res.questions.filter((q) => !existingIds.has(q.id));
          if (unique.length === 0) return prev;
          return {
            ...prev,
            questions: [...prev.questions, ...unique],
            barChecklistStatuses: markQuestionsOnChecklist(prev.barChecklistStatuses, unique),
            updatedAt: Date.now(),
          };
        });
        setQuestionIndexBySet((prev) => ({ ...prev, [targetSet.id]: initialPrevCount }));
        setActiveTab('smart_study');
      }

      const fallbackCount = res.questions.filter((q) => q.isLocalFallback).length;
      showToast(
        fallbackCount === res.questions.length
          ? isId
            ? `${res.questions.length} soal Cadangan Lokal disiapkan dari materi.`
            : `${res.questions.length} Local Fallback questions prepared.`
          : isId
          ? `${res.questions.length} soal Likert ${targetSet.likertLevel}/6 siap dikerjakan (Slot ${res.usedSlotIndex}).`
          : `Generated ${res.questions.length} Likert ${targetSet.likertLevel}/6 questions (Slot ${res.usedSlotIndex}).`,
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(err instanceof Error ? err.message : 'Gagal membuat soal AI.', 'error');
    } finally {
      if (explicitGenAbortRef.current === controller) {
        explicitGenAbortRef.current = null;
        setIsGenerating(false);
        setGenerationTarget(null);
        setIsBackgroundPrefetching(false);
      }
    }
  };

  const handleDrillChecklistItem = async (item: StudyGuideChecklistItem) => {
    if (!activeSet) return;
    abortBackgroundQuestionTasks();
    explicitGenAbortRef.current?.abort();
    const controller = new AbortController();
    explicitGenAbortRef.current = controller;

    const targetSetId = activeSet.id;
    const initialPrevCount = activeSet.questions.length;
    const epochAtStart = questionResetEpochRef.current;
    let unlockedUi = false;

    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      const res = await generateAdaptiveQuestions({
        studySet: activeSet,
        count: 3,
        likertLevel: activeSet.likertLevel,
        activeIndicators: activeSet.enabledIndicators,
        targetChecklistItems: [item],
        feedbackLogs,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
        onBatchReady: (batchQuestions) => {
          if (
            controller.signal.aborted ||
            questionResetEpochRef.current !== epochAtStart ||
            batchQuestions.length === 0
          ) {
            return;
          }
          updateSetById(targetSetId, (prev) => {
            const existingIds = new Set(prev.questions.map((q) => q.id));
            const unique = batchQuestions.filter((q) => !existingIds.has(q.id));
            if (unique.length === 0) return prev;
            return {
              ...prev,
              questions: [...prev.questions, ...unique],
              barChecklistStatuses: {
                ...(prev.barChecklistStatuses || {}),
                [item.id]: 'in_progress',
              },
              updatedAt: Date.now(),
            };
          });
          if (!unlockedUi) {
            unlockedUi = true;
            setQuestionIndexBySet((prev) => ({ ...prev, [targetSetId]: initialPrevCount }));
            setActiveTab('smart_study');
            setIsGenerating(false);
            setGenerationTarget(null);
            setIsBackgroundPrefetching(true);
          }
        },
      });

      if (controller.signal.aborted) return;

      if (!unlockedUi && questionResetEpochRef.current === epochAtStart && res.questions.length > 0) {
        updateSetById(targetSetId, (prev) => {
          const existingIds = new Set(prev.questions.map((q) => q.id));
          const unique = res.questions.filter((q) => !existingIds.has(q.id));
          return {
            ...prev,
            questions: [...prev.questions, ...unique],
            barChecklistStatuses: {
              ...(prev.barChecklistStatuses || {}),
              [item.id]: 'in_progress',
            },
            updatedAt: Date.now(),
          };
        });
        setQuestionIndexBySet((prev) => ({ ...prev, [targetSetId]: initialPrevCount }));
        setActiveTab('smart_study');
      }
      showToast(
        isId
          ? `${res.questions.length} soal terfokus untuk "${item.topic}" siap dilatih.`
          : `${res.questions.length} targeted questions for "${item.topic}" ready.`,
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat soal topik checklist.',
        'error'
      );
    } finally {
      if (explicitGenAbortRef.current === controller) {
        explicitGenAbortRef.current = null;
        setIsGenerating(false);
        setGenerationTarget(null);
        setIsBackgroundPrefetching(false);
      }
    }
  };

  const handleGenerateStudyGuide = async () => {
    if (!activeSet) return;
    explicitGenAbortRef.current?.abort();
    const controller = new AbortController();
    explicitGenAbortRef.current = controller;

    setIsGenerating(true);
    setGenerationTarget('guide');
    setGuideGenerationProgress(
      isId
        ? 'Membangun Knowledge Graph 4-Layer sebagai sumber kebenaran...'
        : 'Building 4-Layer Knowledge Graph as canonical source of truth...'
    );
    const targetSetId = activeSet.id;
    try {
      let kg = activeSet.knowledgeGraph ?? null;
      if (evaluateKnowledgeGraphReadiness(kg, activeSet).readinessStatus !== 'ready') {
        kg = await generateKnowledgeGraph({
          studySet: activeSet,
          slots: slotsRef.current,
          activeSlotIndex: activeSlotRef.current,
          model: selectedModel,
          slotModelOverrides,
          signal: controller.signal,
          onSlotMutate: mutateSlot,
          onSlotsChange: syncSlots,
          onActiveSlotChange: syncActiveSlot,
          onRotationNotice: (msg) => showToast(msg, 'info'),
          onProgress: setGuideGenerationProgress,
          onTraceEvent: appendTraceEvent,
        });
      }

      if (controller.signal.aborted) return;

      setGuideGenerationProgress(
        isId
          ? 'Agen 1 Penulis menyusun eksposisi mendalam terhubung ke Knowledge Graph...'
          : 'Agent 1 Author is drafting deep exposition linked to Knowledge Graph...'
      );
      const setWithKg: StudySet = { ...activeSet, knowledgeGraph: kg };
      const guide = await generateStudyGuide({
        studySet: setWithKg,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onProgress: setGuideGenerationProgress,
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
      });

      if (controller.signal.aborted) return;

      const syncedMindMap = kg ? convertKnowledgeGraphToMindMap(kg) : activeSet.mindMap;
      const syncedKg = kg
        ? {
            ...kg,
            staleArtifacts: { ...kg.staleArtifacts, studyGuide: false, mindMap: false },
          }
        : null;
      updateSetById(targetSetId, (prev) => {
        const recon = syncedKg
          ? reconcileQuestionsWithKnowledgeGraph(
              prev.questions,
              { ...prev, studyGuide: guide },
              syncedKg,
              { projectAnsweredMastery: true }
            )
          : null;
        const nextQuestions = recon ? recon.questions : prev.questions;
        const finalKg = recon
          ? {
              ...recon.knowledgeGraph,
              readiness: evaluateKnowledgeGraphReadiness(recon.knowledgeGraph, prev),
            }
          : syncedKg;
        if (finalKg) {
          finalKg.crossArtifactAudit = validateCrossArtifactConsistency({
            ...prev,
            questions: nextQuestions,
            knowledgeGraph: finalKg,
            mindMap: syncedMindMap ?? prev.mindMap,
            studyGuide: guide,
          });
        }
        return {
          ...prev,
          questions: nextQuestions,
          knowledgeGraph: finalKg,
          mindMap: syncedMindMap ?? prev.mindMap,
          studyGuide: guide,
          updatedAt: Date.now(),
        };
      });
      setActiveTab('study_guide');
      const statusLabel =
        guide.auditSummary?.overallStatus === 'reconciled'
          ? isId
            ? 'Study Guide & Knowledge Graph selesai & diperdalam oleh Dewan 4 Agen.'
            : 'Deep Study Guide & Knowledge Graph completed & enriched by 4-Agent Council.'
          : guide.auditSummary?.overallStatus === 'pass'
          ? isId
            ? 'Study Guide mendalam lolos verifikasi Dewan Agen & tersinkron ke Knowledge Graph.'
            : 'Deep Study Guide verified by Multi-Agent Council & synced to Knowledge Graph.'
          : guide.isLocalFallback
          ? isId
            ? 'Study Guide Cadangan Lokal disusun otomatis dari materi Anda.'
            : 'Local Fallback Study Guide built from your materials.'
          : isId
          ? 'Study Guide berhasil dibuat oleh AI (sebagian verifikasi tertunda).'
          : 'AI Study Guide generated (partial verification pending).';
      showToast(statusLabel, guide.isLocalFallback ? 'info' : 'success');
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat Study Guide.',
        'error'
      );
    } finally {
      if (explicitGenAbortRef.current === controller) {
        explicitGenAbortRef.current = null;
        setIsGenerating(false);
        setGenerationTarget(null);
        setGuideGenerationProgress('');
      }
    }
  };

  const handleGenerateFlashcards = async () => {
    if (!activeSet) return;
    explicitGenAbortRef.current?.abort();
    const controller = new AbortController();
    explicitGenAbortRef.current = controller;

    setIsGenerating(true);
    setGenerationTarget('flashcards');
    try {
      const cards = await generateFlashcards({
        studySet: activeSet,
        count: 8,
        likertLevel: activeSet.likertLevel,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
      if (controller.signal.aborted) return;
      updateActiveSet({ flashcards: [...activeSet.flashcards, ...cards] });
      setActiveTab('flashcards');
      showToast(
        isId
          ? `${cards.length} flashcard baru ditambahkan.`
          : `Added ${cards.length} new flashcards.`,
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat Flashcards.',
        'error'
      );
    } finally {
      if (explicitGenAbortRef.current === controller) {
        explicitGenAbortRef.current = null;
        setIsGenerating(false);
        setGenerationTarget(null);
      }
    }
  };

  const queueRemedialInBackground = useCallback(
    (setSnapshot: StudySet, missedQuestion: QuestionItem) => {
      const hasAvailableKey = slotsRef.current.some(
        (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
      );

      if (!hasAvailableKey) {
        const fallbackQ = buildOfflineRemedialFallback(missedQuestion, uiLang);
        updateSetById(setSnapshot.id, (prev) => ({
          ...prev,
          questions: [...prev.questions, fallbackQ],
          updatedAt: Date.now(),
        }));
        return;
      }

      const controller = new AbortController();
      remedialAbortRef.current.add(controller);
      setPendingRemedialCount((c) => c + 1);
      generateParaphrasedRemedialQuestion({
        studySet: setSnapshot,
        originalQuestion: missedQuestion,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      })
        .then((paraphrasedQ) => {
          if (controller.signal.aborted) return;
          updateSetById(setSnapshot.id, (prev) => ({
            ...prev,
            questions: [...prev.questions, paraphrasedQ],
            updatedAt: Date.now(),
          }));
        })
        .catch((err) => {
          if (isAbortError(err, controller.signal)) return;
          const fallbackQ = buildOfflineRemedialFallback(missedQuestion, uiLang);
          updateSetById(setSnapshot.id, (prev) => ({
            ...prev,
            questions: [...prev.questions, fallbackQ],
            updatedAt: Date.now(),
          }));
        })
        .finally(() => {
          remedialAbortRef.current.delete(controller);
          setPendingRemedialCount((c) => Math.max(0, c - 1));
        });
    },
    [selectedModel, slotModelOverrides, uiLang, updateSetById, showToast, mutateSlot, syncSlots, syncActiveSlot]
  );

  const handleAnswerQuestion = (
    questionId: string,
    answer: number | QuestionSubmissionPayload
  ) => {
    if (!activeSet) return;
    const targetQ = activeSet.questions.find((q) => q.id === questionId);
    if (!targetQ || isQuestionAnswered(targetQ)) return;

    const payload: QuestionSubmissionPayload =
      typeof answer === 'number'
        ? { singleIndex: answer }
        : answer;

    const { isCorrect, updatedFields } = evaluateQuestionSubmission(targetQ, payload);
    const baseTarget = activeSet.barBaseTarget || 20;
    const nextRemedialAdded =
      (activeSet.barRemedialAdded || 0) + (isCorrect ? 0 : 1);
    const nextCompleted = (activeSet.barCompleted || 0) + 1;
    const totalInBar = baseTarget + nextRemedialAdded;

    let nextXp = calculateBarPercent(nextCompleted, baseTarget, nextRemedialAdded);
    let nextLevel = activeSet.level;
    let nextStars = activeSet.masteryStars;
    let finalBarCompleted = nextCompleted;
    let finalRemedialAdded = nextRemedialAdded;

    const nextBarStatuses: Record<string, ChecklistItemStatus> = {
      ...(activeSet.barChecklistStatuses || {}),
    };
    for (const cid of targetQ.coveredChecklistIds || []) {
      nextBarStatuses[cid] = isCorrect ? 'mastered' : 'needs_review';
    }

    let finalBarStatuses = nextBarStatuses;
    let nextCompletedStarsList = activeSet.completedStarChecklists || [];

    // Bar reached 100% -> illuminate next star! (3 stars -> Level Up!)
    if (nextCompleted >= totalInBar) {
      const earnedStarIndex = Math.min(3, (activeSet.masteryStars || 0) + 1);
      nextCompletedStarsList = [
        ...nextCompletedStarsList,
        {
          starIndex: earnedStarIndex,
          level: activeSet.level,
          statuses: nextBarStatuses,
          completedAt: Date.now(),
        },
      ];
      finalBarStatuses = {};

      if (nextStars < 2) {
        nextStars = nextStars + 1;
        setStarCelebration({ stars: nextStars, level: nextLevel, leveledUp: false });
      } else {
        // 3rd star lit -> Level up & reset stars for next level cycle!
        nextLevel = nextLevel + 1;
        nextStars = 0;
        setStarCelebration({ stars: 3, level: nextLevel, leveledUp: true });
      }
      finalBarCompleted = 0;
      finalRemedialAdded = 0;
      nextXp = 0;
    }

    const updatedTargetQ: QuestionItem = {
      ...targetQ,
      ...updatedFields,
      answeredAt: Date.now(),
      isSkipped: false,
      skippedAt: undefined,
    };

    const userAnsSummary = formatUserAnswerSummary(targetQ, uiLang, payload);
    const correctAnsSummary = formatCorrectAnswerSummary(targetQ, uiLang);

    const existingMistakes = activeSet.mistakes || [];
    const chosenIdxForMistake =
      typeof updatedFields.userAnswerIndex === 'number'
        ? updatedFields.userAnswerIndex
        : -1;
    const nextMistakes = isCorrect
      ? existingMistakes
      : existingMistakes.some((m) => m.question.id === questionId)
      ? existingMistakes
      : [
          {
            id: `mst-ss-${questionId}-${Date.now()}`,
            question: updatedTargetQ,
            userSelectedIndex: chosenIdxForMistake >= 0 ? chosenIdxForMistake : 0,
            userAnswerSummary: userAnsSummary,
            correctAnswerSummary: correctAnsSummary,
            source: 'smart_study' as const,
            recordedAt: Date.now(),
            resolved: false,
            misconceptionTags: inferMisconceptionTagsForMistake({
              question: updatedTargetQ,
              chosenIndex: chosenIdxForMistake >= 0 ? chosenIdxForMistake : undefined,
              userAnswerSummary: userAnsSummary,
            }),
          },
          ...existingMistakes,
        ];

    const nextKnowledgeGraph =
      activeSet.knowledgeGraph &&
      targetQ.targetConceptIds?.length &&
      canProjectConceptMastery(targetQ)
        ? updateKnowledgeGraphMastery(
            activeSet.knowledgeGraph,
            targetQ.targetConceptIds,
            isCorrect,
            targetQ.id
          )
        : activeSet.knowledgeGraph;

    const answeredAt = updatedTargetQ.answeredAt ?? Date.now();
    const distractorMeta =
      chosenIdxForMistake >= 0
        ? interpretDistractorSelection(updatedTargetQ, chosenIdxForMistake)
        : null;
    const assessEv = createAssessmentEvidence({
      question: updatedTargetQ,
      isCorrect,
      sourceType: activeDrillContext ? 'concept_drill' : 'smart_study',
      selectedOptionIndex: chosenIdxForMistake >= 0 ? chosenIdxForMistake : undefined,
      optionId: distractorMeta?.optionId,
      distractorCategory: distractorMeta && !distractorMeta.isCorrect ? distractorMeta.category : undefined,
      misconceptionHypothesis:
        distractorMeta && !distractorMeta.isCorrect ? distractorMeta.hypothesis : undefined,
      recordedAt: answeredAt,
    });
    const diagnosisRecord: LearningDiagnosisRecord | null = isCorrect
      ? null
      : diagnoseLearningDifficulty({
          question: updatedTargetQ,
          selectedOptionIndex: chosenIdxForMistake >= 0 ? chosenIdxForMistake : undefined,
          userAnswerSummary: userAnsSummary,
          expectedAnswerSummary: correctAnsSummary,
          misconceptionTags: inferMisconceptionTagsForMistake({
            question: updatedTargetQ,
            chosenIndex: chosenIdxForMistake >= 0 ? chosenIdxForMistake : undefined,
            userAnswerSummary: userAnsSummary,
          }),
          priorDiagnoses: activeSet.diagnoses,
          priorEvidence: activeSet.learningEvidence,
          knowledgeGraph: nextKnowledgeGraph,
          masteryRecords: activeSet.masteryRecords,
          feynmanSessions: Object.values(activeSet.feynmanSessions || {}),
          recordedAt: answeredAt,
        });

    updateSetById(activeSet.id, (prev) =>
      syncStudySetLearningState(
        {
          ...prev,
          level: nextLevel,
          xpPercent: nextXp,
          masteryStars: nextStars,
          barCompleted: finalBarCompleted,
          barBaseTarget: baseTarget,
          barRemedialAdded: finalRemedialAdded,
          barChecklistStatuses: finalBarStatuses,
          completedStarChecklists: nextCompletedStarsList,
          mistakes: nextMistakes,
          knowledgeGraph: nextKnowledgeGraph,
          questions: prev.questions.map((q) =>
            q.id === questionId ? updatedTargetQ : q
          ),
          updatedAt: answeredAt,
        },
        assessEv,
        diagnosisRecord,
        answeredAt
      )
    );

    // If wrong AND bar isn't resetting right now, silently generate paraphrased remedial question at end of bar
    if (!isCorrect && nextCompleted < totalInBar) {
      queueRemedialInBackground(activeSet, targetQ);
    }

    // If active_passive_rewrite missed exact deterministic match and API key is available, refine via AI rubric
    if (
      !isCorrect &&
      targetQ.questionType === 'active_passive_rewrite' &&
      targetQ.rewriteConfig &&
      slotsRef.current.some((s) => s.apiKey.trim().length > 0)
    ) {
      const rwConfig = targetQ.rewriteConfig;
      const rwAnswer = payload.rewriteAnswer || '';
      const targetSetId = activeSet.id;
      const controller = new AbortController();
      remedialAbortRef.current.add(controller);
      void gradeActivePassiveRewriteWithAi({
        userAnswer: rwAnswer,
        config: rwConfig,
        explanationLanguage: activeSet.explanationLanguage || activeSet.language,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      })
        .then((aiEval) => {
          if (controller.signal.aborted || aiEval.gradedBy !== 'ai_rubric') return;
          updateSetById(targetSetId, (prev) => ({
            ...prev,
            questions: prev.questions.map((q) =>
              q.id === questionId
                ? {
                    ...q,
                    rewriteEvaluation: aiEval,
                    userIsCorrect: aiEval.isCorrect,
                  }
                : q
            ),
            mistakes: aiEval.isCorrect
              ? prev.mistakes.filter((m) => m.question.id !== questionId)
              : prev.mistakes.map((m) =>
                  m.question.id === questionId && aiEval.errorTag
                    ? { ...m, misconceptionTags: [aiEval.errorTag] }
                    : m
                ),
          }));
        })
        .catch(() => {
          // Ignore AbortError or transient failure cleanly (deterministic result remains active)
        })
        .finally(() => {
          remedialAbortRef.current.delete(controller);
        });
    }
  };

  const handleSkipQuestion = (questionId: string) => {
    if (!activeSet) return;
    const targetIdx = activeSet.questions.findIndex((q) => q.id === questionId);
    if (targetIdx === -1) return;
    const targetQ = activeSet.questions[targetIdx];
    if (isQuestionAnswered(targetQ)) return;

    const updatedQuestions = activeSet.questions.map((q) =>
      q.id === questionId
        ? {
            ...q,
            isSkipped: true,
            skippedAt: Date.now(),
          }
        : q
    );

    updateActiveSet({
      questions: updatedQuestions,
    });

    const nextIdx = findNextPendingQuestionIndex(updatedQuestions, targetIdx);
    if (nextIdx !== -1) {
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: nextIdx }));
    } else {
      showToast(
        isId
          ? 'Semua soal tersisa sudah ditandai dilewati.'
          : 'All remaining questions are marked as skipped.',
        'info'
      );
    }
  };

  const handleRestartSmartStudy = () => {
    if (!activeSet) return;
    questionResetEpochRef.current += 1;
    abortBackgroundQuestionTasks();
    explicitGenAbortRef.current?.abort();
    explicitGenAbortRef.current = null;
    updateActiveSet({
      barCompleted: 0,
      barRemedialAdded: 0,
      xpPercent: 0,
      barChecklistStatuses: {},
      questions: activeSet.questions.map((q) => resetQuestionAnswer(q)),
    });
    setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: 0 }));
    setStarCelebration(null);
    clearRecoveryUiState(activeSet.id);
    showToast(
      isId
        ? 'Quiz Smart Study dibatalkan & dimulai ulang dari Soal #1.'
        : 'Smart Study quiz canceled & restarted from Question #1.',
      'info'
    );
  };

  const handleClearAllQuestions = () => {
    if (!activeSet) return;
    questionResetEpochRef.current += 1;
    prefetchCooldownUntilRef.current = Date.now() + 120_000;
    abortBackgroundQuestionTasks();
    explicitGenAbortRef.current?.abort();
    explicitGenAbortRef.current = null;
    updateSetById(activeSet.id, (prev) => ({
      ...prev,
      questions: [],
      barCompleted: 0,
      barRemedialAdded: 0,
      xpPercent: 0,
      barChecklistStatuses: {},
      updatedAt: Date.now(),
    }));
    setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: 0 }));
    setStarCelebration(null);
    clearRecoveryUiState(activeSet.id);
    showToast(
      isId
        ? 'Seluruh soal pada Study Set ini telah dihapus.'
        : 'All questions in this Study Set have been deleted.',
      'info'
    );
  };

  const handleClearAndRegenerateQuestions = async () => {
    if (!activeSet) return;
    questionResetEpochRef.current += 1;
    prefetchCooldownUntilRef.current = 0;
    abortBackgroundQuestionTasks();
    explicitGenAbortRef.current?.abort();
    explicitGenAbortRef.current = null;
    const clearedSet: StudySet = {
      ...activeSet,
      questions: [],
      barCompleted: 0,
      barRemedialAdded: 0,
      xpPercent: 0,
      barChecklistStatuses: {},
      updatedAt: Date.now(),
    };
    updateSetById(activeSet.id, () => clearedSet);
    setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: 0 }));
    setStarCelebration(null);
    clearRecoveryUiState(activeSet.id);
    await handleGenerateQuestions(4, clearedSet);
  };

  const handleShuffleQuestions = () => {
    if (!activeSet || activeSet.questions.length < 2) return;
    const shuffled = [...activeSet.questions];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    // Guarantee the first question changes immediately when clicking repeatedly
    if (shuffled[0].id === activeSet.questions[0].id) {
      const swapIdx = 1 + Math.floor(Math.random() * (shuffled.length - 1));
      [shuffled[0], shuffled[swapIdx]] = [shuffled[swapIdx], shuffled[0]];
    }
    updateActiveSet({ questions: shuffled });
    setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: 0 }));
    showToast(
      isId
        ? `${shuffled.length} soal berhasil diacak otomatis.`
        : `Shuffled ${shuffled.length} questions.`,
      'success'
    );
  };

  const handleGenerateMindMap = async () => {
    if (!activeSet) return;
    secondaryGenAbortRef.current?.abort();
    const controller = new AbortController();
    secondaryGenAbortRef.current = controller;

    const targetSetId = activeSet.id;
    setIsGeneratingMindMap(true);
    try {
      const { knowledgeGraph, mindMap } = await generateKnowledgeGraphAndMindMap({
        studySet: activeSet,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
      });
      if (controller.signal.aborted) return;
      updateSetById(targetSetId, (prev) => {
        const recon = reconcileQuestionsWithKnowledgeGraph(prev.questions, prev, knowledgeGraph, {
          projectAnsweredMastery: true,
        });
        const finalKg: KnowledgeGraphData = {
          ...recon.knowledgeGraph,
          readiness: evaluateKnowledgeGraphReadiness(recon.knowledgeGraph, prev),
        };
        finalKg.crossArtifactAudit = validateCrossArtifactConsistency({
          ...prev,
          questions: recon.questions,
          knowledgeGraph: finalKg,
          mindMap,
        });
        return {
          ...prev,
          questions: recon.questions,
          knowledgeGraph: finalKg,
          mindMap,
          updatedAt: Date.now(),
        };
      });
      showToast(
        isId
          ? 'Knowledge Graph 4-Layer & Peta Konsep interaktif berhasil dibangun.'
          : '4-Layer Knowledge Graph & interactive Concept Map built.',
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat Peta Konsep.',
        'error'
      );
    } finally {
      if (secondaryGenAbortRef.current === controller) {
        secondaryGenAbortRef.current = null;
        setIsGeneratingMindMap(false);
      }
    }
  };

  const launchConceptDrill = async (
    target: ContextualDrillTarget,
    options?: {
      sourceReturn?: RecoveryReturnContext;
      mappingSourceHint?: ConceptMappingSource;
      count?: number;
    }
  ) => {
    if (!activeSet) return;
    const targetSetId = activeSet.id;
    const drillParams = buildContextualDrillRequestParams(activeSet, target, {
      mappingSourceHint: options?.mappingSourceHint || 'contextual_drill',
    });
    if (!drillParams) {
      const msg = isId
        ? 'Konsep target tidak valid untuk membuat latihan terarah.'
        : 'Target concept is not valid for starting a focused drill.';
      setContextualDrillError(msg);
      showToast(msg, 'error');
      return;
    }

    const lockKey = `${targetSetId}::${drillParams.conceptId}`;
    if (drillingConceptKeyRef.current === lockKey) return;
    drillingConceptKeyRef.current = lockKey;
    setDrillingConceptId(drillParams.conceptId);
    setContextualDrillError(null);

    abortBackgroundQuestionTasks();
    explicitGenAbortRef.current?.abort();
    const controller = new AbortController();
    explicitGenAbortRef.current = controller;
    abortSetOwnerRef.current.set(controller, targetSetId);

    const epochAtStart = questionResetEpochRef.current;
    let unlockedUi = false;
    let accumulatedInsertedIds: string[] = [];

    const canAccept = () =>
      shouldAcceptAsyncRecoveryResult({
        isAborted: controller.signal.aborted,
        activeSetId: activeSetIdRef.current,
        targetSetId,
        currentEpoch: questionResetEpochRef.current,
        startEpoch: epochAtStart,
      });

    const applyIncomingBatch = (incoming: QuestionItem[]) => {
      if (incoming.length === 0 || !canAccept()) return;
      const latestSet =
        studySetsRef.current.find((s) => s.id === targetSetId) ?? activeSet;
      const projected = mergeDrillQuestionsSafely(latestSet.questions, incoming);
      const newlyAddedIds = projected.insertedIds.filter(
        (id) => !accumulatedInsertedIds.includes(id)
      );
      if (newlyAddedIds.length === 0) return;

      const jumpIndex =
        projected.firstInsertedIndex >= 0
          ? projected.firstInsertedIndex
          : latestSet.questions.length;

      updateSetById(targetSetId, (prev) => {
        const merged = mergeDrillQuestionsSafely(prev.questions, incoming);
        if (merged.insertedIds.length === 0) return prev;
        return {
          ...prev,
          questions: merged.questions,
          updatedAt: Date.now(),
        };
      });

      accumulatedInsertedIds = [...accumulatedInsertedIds, ...newlyAddedIds];

      if (options?.sourceReturn) {
        const drillCtx: ActiveConceptDrillContext = {
          studySetId: targetSetId,
          conceptId: drillParams.conceptId,
          conceptLabel: drillParams.conceptLabel,
          isPrerequisite: drillParams.isPrerequisite,
          parentConceptLabel: drillParams.parentConceptLabel,
          insertedQuestionIds: accumulatedInsertedIds,
          sourceReturn: options.sourceReturn,
          startedAt: Date.now(),
        };
        setActiveDrillContext(drillCtx);
        setRecoveryReturn(options.sourceReturn);
      }

      if (!unlockedUi) {
        unlockedUi = true;
        setQuestionIndexBySet((prev) => ({ ...prev, [targetSetId]: jumpIndex }));
        setLearningContextRequest(null);
        setReturnToContextAfterGrounding(null);
        setActiveTab('smart_study');
        setIsGenerating(false);
        setGenerationTarget(null);
        setIsBackgroundPrefetching(true);
      }
    };

    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      const res = await generateAdaptiveQuestions({
        studySet: activeSet,
        count: options?.count ?? 3,
        likertLevel: activeSet.likertLevel,
        activeIndicators: activeSet.enabledIndicators,
        targetChecklistItems:
          drillParams.matchingChecklistItems.length > 0
            ? drillParams.matchingChecklistItems
            : undefined,
        targetConceptIds: drillParams.targetConceptIds,
        mappingSourceHint: drillParams.mappingSourceHint,
        feedbackLogs,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
        onBatchReady: (batchQuestions) => {
          applyIncomingBatch(batchQuestions);
        },
      });
      if (!canAccept()) return;
      if (res.questions.length > 0) {
        applyIncomingBatch(res.questions);
      }
      if (accumulatedInsertedIds.length === 0) {
        const msg = isId
          ? `Tidak ada soal latihan baru yang dihasilkan untuk "${drillParams.conceptLabel}".`
          : `No new practice questions were generated for "${drillParams.conceptLabel}".`;
        setContextualDrillError(msg);
        showToast(msg, 'error');
        return;
      }
      showToast(
        isId
          ? `${accumulatedInsertedIds.length} soal terarah untuk "${drillParams.conceptLabel}" siap dilatih.`
          : `${accumulatedInsertedIds.length} targeted questions for "${drillParams.conceptLabel}" ready.`,
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      if (!canAccept()) return;
      const msg =
        err instanceof Error
          ? err.message
          : isId
          ? 'Gagal membuat latihan konsep terarah.'
          : 'Failed to generate targeted concept drill.';
      setContextualDrillError(msg);
      showToast(msg, 'error');
    } finally {
      if (drillingConceptKeyRef.current === lockKey) {
        drillingConceptKeyRef.current = null;
        setDrillingConceptId(null);
      }
      if (explicitGenAbortRef.current === controller) {
        explicitGenAbortRef.current = null;
        setIsGenerating(false);
        setGenerationTarget(null);
        setIsBackgroundPrefetching(false);
      }
    }
  };

  const handleDrillMindMapNode = async (node: MindMapNode) => {
    await launchConceptDrill(
      {
        conceptId: node.kgNodeId || node.id,
        conceptLabel: node.label,
        relatedSectionIndex: node.studyGuideSectionIndex,
      },
      { mappingSourceHint: 'mindmap_drill', count: 4 }
    );
  };

  const handleDrillConceptFromContext = async (target: ContextualDrillTarget) => {
    if (!activeSet) return;
    const sourceReturn: RecoveryReturnContext | undefined =
      learningContextRequest && learningContextRequest.studySetId === activeSet.id
        ? {
            studySetId: activeSet.id,
            sourceMode: learningContextRequest.sourceMode,
            questionId: learningContextRequest.question.id,
            questionIndex: learningContextRequest.questionIndex,
            questionLabel: buildQuestionReturnLabel(learningContextRequest),
            conceptLabel: target.conceptLabel,
            examSessionId: learningContextRequest.examSessionId,
            examStatus: learningContextRequest.examStatus,
            reason: 'concept_drill',
          }
        : undefined;
    await launchConceptDrill(target, {
      sourceReturn,
      mappingSourceHint: 'contextual_drill',
      count: 3,
    });
  };

  const handleRecordExamMistakes = (newMistakes: MistakeRecord[]) => {
    if (!activeSet || newMistakes.length === 0) return;
    const current = activeSet.mistakes || [];
    const existingIds = new Set(current.map((m) => m.id));
    const uniqueNew = newMistakes.filter((m) => !existingIds.has(m.id));
    if (uniqueNew.length === 0) return;

    let nextKg = activeSet.knowledgeGraph;
    if (nextKg) {
      for (const m of uniqueNew) {
        if (m.question.targetConceptIds?.length && canProjectConceptMastery(m.question)) {
          nextKg = updateKnowledgeGraphMastery(
            nextKg,
            m.question.targetConceptIds,
            false,
            m.question.id
          );
        }
      }
    }

    updateActiveSet({
      mistakes: [...uniqueNew, ...current],
      ...(nextKg ? { knowledgeGraph: nextKg } : {}),
    });
  };

  const handleInterventionFeedback = (
    rec: AdaptiveInterventionRecommendation,
    action: 'skipped' | 'dismissed' | 'alternative_requested',
    scopeKey: string
  ) => {
    if (!activeSet) return;
    updateSetById(activeSet.id, (prev) => ({
      ...prev,
      interventionHistory: recordInterventionFeedback(prev.interventionHistory, {
        interventionId: rec.interventionId,
        interventionType: rec.type,
        conceptIds: rec.action.targetConceptIds,
        action,
      }),
    }));
    if (action === 'dismissed') {
      setDismissedInterventionKeys((prev) => ({ ...prev, [scopeKey]: true }));
    } else {
      setExcludedInterventions((prev) => ({
        ...prev,
        [scopeKey]: Array.from(new Set([...(prev[scopeKey] || []), rec.interventionId])),
      }));
    }
  };

  const handleExecuteIntervention = (rec: AdaptiveInterventionRecommendation) => {
    if (!activeSet) return;
    updateSetById(activeSet.id, (prev) => ({
      ...prev,
      interventionHistory: recordInterventionFeedback(prev.interventionHistory, {
        interventionId: rec.interventionId,
        interventionType: rec.type,
        conceptIds: rec.action.targetConceptIds,
        action: 'accepted',
      }),
    }));

    const targetConceptId = rec.action.targetConceptIds[0] || '';
    const targetConceptLabel =
      activeSet.knowledgeGraph?.nodes.find((n) => n.id === targetConceptId)?.label ||
      (isId ? rec.action.labelId : rec.action.labelEn);

    switch (rec.action.type) {
      case 'prerequisite_review':
      case 'study_guide_section': {
        const directSecId = rec.action.targetSectionIds[0];
        const mappedSecId =
          directSecId ||
          (targetConceptId
            ? resolveSectionsForConcept(activeSet.studyGuide, targetConceptId)[0]?.sectionId
            : undefined);
        setLearningContextRequest(null);
        if (mappedSecId) {
          handleOpenStudyGuideSectionById(mappedSecId);
        } else {
          setActiveTab('study_guide');
        }
        break;
      }
      case 'explain_back':
      case 'guided_application':
      case 'conceptual_contrast':
      case 'predict_and_explore':
      case 'transfer_challenge': {
        const pattern: ActiveLearningPattern =
          rec.action.activityPattern || rec.action.type;
        handleLaunchActiveLearning(pattern, targetConceptId, targetConceptLabel, {
          questionId: rec.action.questionId,
          diagnosisId: rec.diagnosisId,
          interventionId: rec.interventionId,
        });
        break;
      }
      case 'retrieval_flashcard':
      case 'scheduled_review': {
        setLearningContextRequest(null);
        setActiveTab('flashcards');
        break;
      }
      case 'concept_drill': {
        setLearningContextRequest(null);
        if (targetConceptId) {
          void launchConceptDrill(
            { conceptId: targetConceptId, conceptLabel: targetConceptLabel },
            { mappingSourceHint: 'contextual_drill', count: 3 }
          );
        } else {
          showToast(
            isId
              ? 'Konsep target belum tersedia untuk latihan terfokus.'
              : 'No target concept is available for a focused drill.',
            'info'
          );
        }
        break;
      }
      case 'source_grounding_check': {
        const q =
          (rec.action.questionId
            ? activeSet.questions.find((item) => item.id === rec.action.questionId)
            : undefined) || learningContextRequest?.question;
        setLearningContextRequest(null);
        handleOpenGrounding({
          title:
            targetConceptLabel ||
            q?.question?.slice(0, 60) ||
            (isId ? 'Sumber Materi' : 'Source Material'),
          queryText: q?.question || targetConceptLabel,
          conceptId: targetConceptId || undefined,
          conceptLabel: targetConceptLabel || undefined,
          targetConceptIds: rec.action.targetConceptIds,
          evidenceIds: q?.evidenceIds,
          sourceMaterialId: q?.sourceMaterialId,
          sourcePageNumber: q?.sourcePageNumber,
          sourceExcerpt: q?.sourceExcerpt,
        });
        break;
      }
    }
  };

  const activeSmartStudyQuestion = useMemo(() => {
    if (!activeSet || activeSet.questions.length === 0) return null;
    const idx = Math.min(questionIndexBySet[activeSet.id] ?? 0, activeSet.questions.length - 1);
    return activeSet.questions[idx] ?? null;
  }, [activeSet, questionIndexBySet]);

  const smartStudyRecommendation = useMemo<AdaptiveInterventionRecommendation | null>(() => {
    if (!activeSet || !activeSmartStudyQuestion || !isQuestionAnswered(activeSmartStudyQuestion)) {
      return null;
    }
    const scopeKey = activeSmartStudyQuestion.id;
    if (dismissedInterventionKeys[scopeKey]) return null;
    const latestDiag = [...(activeSet.diagnoses || [])]
      .reverse()
      .find((d) => d.questionId === activeSmartStudyQuestion.id);
    const result = orchestrateNextIntervention({
      studySet: activeSet,
      question: activeSmartStudyQuestion,
      diagnosis: latestDiag ?? null,
      wasCorrect: isQuestionCorrect(activeSmartStudyQuestion),
      excludedInterventionIds: excludedInterventions[scopeKey] || [],
    });
    return result.primary;
  }, [activeSet, activeSmartStudyQuestion, dismissedInterventionKeys, excludedInterventions]);

  const contextDrawerQuestion = useMemo(() => {
    if (!learningContextRequest || !activeSet || learningContextRequest.studySetId !== activeSet.id) {
      return null;
    }
    return learningContextRequest.sourceMode === 'smart_study'
      ? activeSet.questions.find((q) => q.id === learningContextRequest.question.id) ||
          learningContextRequest.question
      : learningContextRequest.question;
  }, [activeSet, learningContextRequest]);

  const contextDrawerDiagnosis = useMemo<LearningDiagnosisRecord | null>(() => {
    if (!activeSet || !contextDrawerQuestion) return null;
    return (
      [...(activeSet.diagnoses || [])]
        .reverse()
        .find((d) => d.questionId === contextDrawerQuestion.id) ?? null
    );
  }, [activeSet, contextDrawerQuestion]);

  const contextDrawerRecommendation = useMemo<AdaptiveInterventionRecommendation | null>(() => {
    if (!activeSet || !contextDrawerQuestion) return null;
    const scopeKey = `ctx:${contextDrawerQuestion.id}`;
    if (dismissedInterventionKeys[scopeKey]) return null;
    const answered = isQuestionAnswered(contextDrawerQuestion);
    const result = orchestrateNextIntervention({
      studySet: activeSet,
      question: contextDrawerQuestion,
      diagnosis: contextDrawerDiagnosis,
      wasCorrect: answered ? isQuestionCorrect(contextDrawerQuestion) : undefined,
      excludedInterventionIds: excludedInterventions[scopeKey] || [],
    });
    return result.primary;
  }, [
    activeSet,
    contextDrawerQuestion,
    contextDrawerDiagnosis,
    dismissedInterventionKeys,
    excludedInterventions,
  ]);

  const handleAnalyzeMistakePatterns = async () => {
    if (!activeSet) return;
    secondaryGenAbortRef.current?.abort();
    const controller = new AbortController();
    secondaryGenAbortRef.current = controller;

    const mistakes = activeSet.mistakes || [];
    setIsAnalyzingMistakes(true);
    try {
      const analysis = await analyzeMistakePatterns({
        studySet: activeSet,
        mistakes,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
      if (controller.signal.aborted) return;
      updateActiveSet({ weakSpotAnalysis: analysis });
      showToast(
        isId ? 'Analisis pola kesalahan selesai.' : 'Error pattern analysis complete.',
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(
        err instanceof Error ? err.message : 'Gagal menganalisis kesalahan.',
        'error'
      );
    } finally {
      if (secondaryGenAbortRef.current === controller) {
        secondaryGenAbortRef.current = null;
        setIsAnalyzingMistakes(false);
      }
    }
  };

  const handleLaunchWeakSpotDrill = async () => {
    if (!activeSet) return;
    secondaryGenAbortRef.current?.abort();
    const controller = new AbortController();
    secondaryGenAbortRef.current = controller;

    const mistakes = activeSet.mistakes || [];
    setIsGeneratingDrill(true);
    try {
      const res = await generateWeakSpotDrillQuestions({
        studySet: activeSet,
        mistakes,
        count: 5,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
      if (controller.signal.aborted) return;
      const prevCount = activeSet.questions.length;
      updateActiveSet({
        questions: [...activeSet.questions, ...res.questions],
      });
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: prevCount }));
      setActiveTab('smart_study');
      showToast(
        isId
          ? `${res.questions.length} soal Latih Ulang Kelemahan siap dikerjakan.`
          : `${res.questions.length} Weak-Spot Drill questions ready.`,
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(
        err instanceof Error ? err.message : 'Gagal membangkitkan Weak-Spot Drill.',
        'error'
      );
    } finally {
      if (secondaryGenAbortRef.current === controller) {
        secondaryGenAbortRef.current = null;
        setIsGeneratingDrill(false);
      }
    }
  };

  const handleToggleMistakeResolved = (mistakeId: string) => {
    if (!activeSet) return;
    updateActiveSet({
      mistakes: (activeSet.mistakes || []).map((m) =>
        m.id === mistakeId ? { ...m, resolved: !m.resolved } : m
      ),
    });
  };

  const handleRemoveMistake = (mistakeId: string) => {
    if (!activeSet) return;
    updateActiveSet({
      mistakes: (activeSet.mistakes || []).filter((m) => m.id !== mistakeId),
    });
  };

  const handleRateQuestion = async (questionId: string, rating: 'up' | 'down') => {
    if (!activeSet) return;
    const q = activeSet.questions.find((item) => item.id === questionId);
    if (!q) return;

    updateActiveSet({
      questions: activeSet.questions.map((item) =>
        item.id === questionId ? { ...item, userRating: rating } : item
      ),
    });

    if (q.coarenaRequestId) {
      const result = await sendCoarenaFeedback({
        slots,
        preferredSlotIndex: q.generatedBySlot,
        requestId: q.coarenaRequestId,
        rating,
        tags: rating === 'up' ? ['helpful', 'correct'] : ['needs_improvement'],
      });

      if (result.ok) {
        setFeedbackLogs((prev) => [
          {
            id: `fb-${Date.now()}`,
            coarenaRequestId: q.coarenaRequestId!,
            questionPreview: q.question.slice(0, 90),
            rating,
            slotIndex: q.generatedBySlot || activeSlotIndex,
            createdAt: Date.now(),
          },
          ...prev,
        ]);
        showToast(
          isId
            ? `Rating "${rating}" dikirim ke Coarena (/v1/feedback).`
            : `Rating "${rating}" submitted to Coarena (/v1/feedback).`,
          'success'
        );
      } else {
        showToast(
          result.error || 'Gagal mengirim feedback ke Coarena.',
          'error'
        );
      }
    } else {
      setFeedbackLogs((prev) => [
        {
          id: `fb-${Date.now()}`,
          coarenaRequestId: 'local-catalog',
          questionPreview: q.question.slice(0, 90),
          rating,
          slotIndex: activeSlotIndex,
          createdAt: Date.now(),
        },
        ...prev,
      ]);
      showToast(
        isId
          ? 'Rating disimpan (soal katalog lokal; soal AI mengirim ke Coarena /v1/feedback).'
          : 'Rating saved locally (AI-generated questions sync directly to Coarena /v1/feedback).',
        'info'
      );
    }
  };

  const handleFlagQuestion = async (questionId: string, flag: QuestionUserFlag | null) => {
    if (!activeSet) return;
    const targetIdx = activeSet.questions.findIndex((item) => item.id === questionId);
    if (targetIdx === -1) return;
    const targetQ = activeSet.questions[targetIdx];

    const updatedQuestions = activeSet.questions.map((item) =>
      item.id === questionId
        ? {
            ...item,
            userFlag: flag,
          }
        : item
    );

    updateActiveSet({
      questions: updatedQuestions,
    });

    if (!flag) {
      showToast(
        isId ? `Flag pada Soal #${targetIdx + 1} dihapus.` : `Flag removed from Question #${targetIdx + 1}.`,
        'info'
      );
      return;
    }

    const reasonLabel = getQuestionFlagLabel(flag.reason, uiLang);

    // Non-blocking negative feedback dispatch when linked to Coarena request
    if (targetQ.coarenaRequestId && slots.some((s) => s.apiKey.trim())) {
      void sendCoarenaFeedback({
        slots,
        preferredSlotIndex: targetQ.generatedBySlot,
        requestId: targetQ.coarenaRequestId,
        rating: 'down',
        tags: ['user_flagged', flag.reason],
        note: flag.note,
      }).then((result) => {
        if (result.ok) {
          setFeedbackLogs((prev) => [
            {
              id: `fb-flag-${Date.now()}`,
              coarenaRequestId: targetQ.coarenaRequestId!,
              questionPreview: targetQ.question.slice(0, 90),
              rating: 'down',
              note: `[${flag.reason}] ${flag.note || ''}`.trim(),
              slotIndex: targetQ.generatedBySlot || activeSlotIndex,
              createdAt: Date.now(),
            },
            ...prev,
          ]);
        }
      });
    }

    // Immediately route user to the next question
    const nextPendingIdx = findNextPendingQuestionIndex(updatedQuestions, targetIdx);
    if (nextPendingIdx !== -1 && nextPendingIdx !== targetIdx) {
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: nextPendingIdx }));
    } else if (targetIdx < updatedQuestions.length - 1) {
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: targetIdx + 1 }));
    } else if (slots.some((s) => s.apiKey.trim())) {
      void handleGenerateQuestions(4);
    } else if (updatedQuestions.length > 1) {
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: 0 }));
    }

    showToast(
      isId
        ? `Soal #${targetIdx + 1} ditandai (${reasonLabel}). Lanjut ke soal berikutnya.`
        : `Question #${targetIdx + 1} flagged (${reasonLabel}). Advancing to next question.`,
      'info'
    );
  };

  const handleSyncQuestionFlagFromTest = (questionId: string, flag: QuestionUserFlag | null) => {
    if (!activeSet) return;
    if (!activeSet.questions.some((q) => q.id === questionId)) return;
    updateActiveSet({
      questions: activeSet.questions.map((q) =>
        q.id === questionId ? { ...q, userFlag: flag } : q
      ),
    });
  };

  const handleFeedbackTutorReply = async (requestId: string, rating: 'up' | 'down') => {
    const res = await sendCoarenaFeedback({
      slots,
      preferredSlotIndex: activeSlotIndex,
      requestId,
      rating,
    });
    if (res.ok) {
      showToast(
        isId ? 'Feedback Tutor AI terkirim ke Coarena.' : 'Tutor feedback sent to Coarena.',
        'success'
      );
    }
  };

  const handleCreateNewSet = () => {
    const newSet: StudySet = {
      id: `set-${Date.now()}`,
      title: 'Untitled',
      promptTopic: '',
      language: 'auto',
      subjectFocus: 'general',
      materials: [],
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
      enabledIndicators: getDefaultIndicatorsForLikert(3),
      updatedAt: Date.now(),
    };
    setStudySets((prev) => [newSet, ...prev]);
    setActiveSetId(newSet.id);
    setActiveTab('materials');
    setIsProvideModalOpen(true);
  };

  const handleAddMaterials = (items: MaterialItem[]) => {
    if (!activeSet) return;
    const updatedMaterials = [...activeSet.materials, ...items];
    const nextTitle =
      activeSet.title === 'Untitled' && items[0]?.title
        ? items[0].title.replace(/\.(pdf|docx|txt|md)$/i, '').slice(0, 60)
        : activeSet.title;

    const nextKg = activeSet.knowledgeGraph
      ? {
          ...activeSet.knowledgeGraph,
          staleArtifacts: { studyGuide: true, questions: true, mindMap: true },
        }
      : activeSet.knowledgeGraph;

    updateActiveSet({
      title: nextTitle,
      materials: updatedMaterials,
      knowledgeGraph: nextKg,
    });
    showToast(
      isId
        ? `${items.length} materi berhasil ditambahkan.`
        : `Added ${items.length} material(s).`,
      'success'
    );
  };

  const handleShare = async () => {
    if (!activeSet) return;
    exportStudySetJson(activeSet);
    const summary = `${activeSet.title} — ${activeSet.questions.length} Soal (Likert ${activeSet.likertLevel}/6), ${activeSet.flashcards.length} Flashcards`;
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(summary).catch(() => {});
    }
    showToast(
      isId
        ? 'Study Set diekspor sebagai JSON & ringkasan disalin ke clipboard.'
        : 'Study Set exported as JSON & summary copied to clipboard.',
      'success'
    );
  };

  const handleUpdateSlotModelOverride = (slotIndex: number, modelId: string) => {
    setSlotModelOverrides((prev) => ({
      ...prev,
      [slotIndex]: modelId.trim(),
    }));
  };

  const handleUpdateAllSlotModelOverrides = useCallback((nextOverrides: SlotModelOverrides) => {
    setSlotModelOverrides(nextOverrides);
  }, []);

  const handleApplyOptimalModelPreset = useCallback(() => {
    setSlotModelOverrides({ ...DEFAULT_SLOT_MODEL_OVERRIDES });
    showToast(
      isId
        ? 'Formasi 3 model rekomendasi diterapkan: Slot 1 & 4 (Gemini), Slot 2 & 6 (Luna), Slot 3 & 5 (DeepSeek).'
        : 'Recommended 3-model combo applied: Slots 1 & 4 (Gemini), Slots 2 & 6 (Luna), Slots 3 & 5 (DeepSeek).',
      'success'
    );
  }, [isId, showToast]);

  const handleSaveResearchProject = useCallback((project: ResearchProject) => {
    setResearchProjects((prev) => {
      const exists = prev.some((p) => p.id === project.id);
      if (exists) {
        return prev.map((p) => (p.id === project.id ? project : p));
      }
      return [project, ...prev];
    });
  }, []);

  const handleUpdateResearchProject = useCallback(
    (id: string, patch: Partial<ResearchProject>) => {
      setResearchProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p))
      );
    },
    []
  );

  const handleDeleteResearchProject = useCallback(
    (id: string) => {
      setResearchProjects((prev) => {
        const next = prev.filter((p) => p.id !== id);
        setActiveResearchId((curr) => (curr === id ? next[0]?.id ?? null : curr));
        return next;
      });
    },
    []
  );

  const handleConvertResearchToStudySet = async (project: ResearchProject) => {
    if (project.linkedStudySetId && studySets.some((s) => s.id === project.linkedStudySetId)) {
      setActiveSetId(project.linkedStudySetId);
      setActiveTab('smart_study');
      return;
    }

    const materials: MaterialItem[] = [
      {
        id: `mat-dossier-${project.id}`,
        sourceType: 'combined',
        title: `Laporan Riset: ${project.title}`,
        content: [
          `RINGKASAN EKSEKUTIF:\n${project.executiveSummary}`,
          ...project.reportSections.map(
            (s, i) =>
              `${i + 1}. ${s.heading}\n${s.content}\nPoin Kunci:\n- ${s.keyTakeaways.join('\n- ')}`
          ),
        ].join('\n\n'),
        charCount:
          project.executiveSummary.length +
          project.reportSections.reduce((acc, s) => acc + s.content.length, 0),
        createdAt: Date.now(),
      },
      ...project.sources.slice(0, 10).map((src) => ({
        id: `mat-src-${project.id}-${src.id}`,
        sourceType: (src.sourceType === 'youtube'
          ? 'youtube'
          : src.sourceType === 'upload' || src.sourceType === 'pdf'
          ? 'upload'
          : 'paste') as MaterialItem['sourceType'],
        title: `[${src.id}] ${src.title}`,
        content: src.fullText || src.excerpt,
        charCount: (src.fullText || src.excerpt).length,
        sourceUrl: src.url,
        createdAt: src.retrievedAt || Date.now(),
      })),
    ];

    const newSetId = `set-res-${Date.now()}`;
    const starterQuestions = project.starterQuizDraft || [];

    const researchChecklist: StudyGuideChecklistItem[] = [];
    project.reportSections.forEach((sec, secIdx) => {
      const points = sec.keyTakeaways.length > 0 ? sec.keyTakeaways : [sec.heading];
      points.slice(0, 3).forEach((kp) => {
        researchChecklist.push({
          id: `chk-res-${researchChecklist.length + 1}`,
          sectionIndex: secIdx,
          sectionTitle: sec.heading,
          topic: kp.slice(0, 110),
          keyConcepts: [sec.heading],
          sourceKeywords: kp.split(/\s+/).filter((w) => w.length > 4).slice(0, 4),
          sourceSnippet: kp,
        });
      });
    });

    const draftSetForFingerprint = {
      promptTopic: project.query,
      materials,
    } as StudySet;

    const newStudySet: StudySet = {
      id: newSetId,
      title: project.title,
      promptTopic: project.query,
      language: project.language,
      materials,
      questions: starterQuestions,
      flashcards: [],
      studyGuide: {
        overview: project.executiveSummary,
        sections: project.reportSections.map((sec) => ({
          title: sec.heading,
          summary: sec.content,
          keyPoints: sec.keyTakeaways,
          glossary: [],
          visualGraph: sec.visualGraph,
        })),
        checklist: researchChecklist,
        materialFingerprint: computeMaterialFingerprint(draftSetForFingerprint),
        generatedAt: Date.now(),
      },
      mindMap:
        project.diagramNodes.length > 0
          ? {
              title: project.title,
              rootId: project.diagramNodes[0].id,
              nodes: project.diagramNodes.map((dn) => ({
                id: dn.id,
                label: dn.title,
                category: dn.category,
                summary: dn.detailedAnalysis || dn.summary,
                stage: dn.stage,
              })),
              edges: project.diagramEdges,
              generatedAt: Date.now(),
            }
          : null,
      mistakes: [],
      weakSpotAnalysis: null,
      level: 1,
      xpPercent: 0,
      masteryStars: 0,
      barCompleted: 0,
      barBaseTarget: 20,
      barRemedialAdded: 0,
      likertLevel: 4,
      enabledIndicators: getDefaultIndicatorsForLikert(4),
      updatedAt: Date.now(),
    };

    setStudySets((prev) => [newStudySet, ...prev]);
    handleUpdateResearchProject(project.id, { linkedStudySetId: newSetId });
    setActiveSetId(newSetId);
    setActiveTab('smart_study');

    if (starterQuestions.length > 0) {
      showToast(
        isId
          ? `Study Set "${newStudySet.title}" dibuat dengan ${starterQuestions.length} soal riset siap-latih!`
          : `Created Study Set "${newStudySet.title}" with ${starterQuestions.length} starter questions!`,
        'success'
      );
      return;
    }

    // Generate initial Smart Study questions automatically from the dossier with progressive streaming
    abortBackgroundQuestionTasks();
    explicitGenAbortRef.current?.abort();
    const controller = new AbortController();
    abortSetOwnerRef.current.set(controller, newSetId);
    explicitGenAbortRef.current = controller;

    let unlockedResearchUi = false;
    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      const res = await generateAdaptiveQuestions({
        studySet: newStudySet,
        count: 5,
        likertLevel: 4,
        activeIndicators: newStudySet.enabledIndicators,
        feedbackLogs,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        signal: controller.signal,
        onSlotMutate: mutateSlot,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
        onBatchReady: (batchQuestions) => {
          if (controller.signal.aborted || batchQuestions.length === 0) return;
          updateSetById(newSetId, (prev) => {
            const existingIds = new Set(prev.questions.map((q) => q.id));
            const unique = batchQuestions.filter((q) => !existingIds.has(q.id));
            if (unique.length === 0) return prev;
            return {
              ...prev,
              questions: [...prev.questions, ...unique],
              updatedAt: Date.now(),
            };
          });
          if (!unlockedResearchUi) {
            unlockedResearchUi = true;
            setIsGenerating(false);
            setGenerationTarget(null);
            setIsBackgroundPrefetching(true);
          }
        },
      });
      if (controller.signal.aborted) return;
      if (!unlockedResearchUi && res.questions.length > 0) {
        updateSetById(newSetId, (prev) => {
          const existingIds = new Set(prev.questions.map((q) => q.id));
          const unique = res.questions.filter((q) => !existingIds.has(q.id));
          return {
            ...prev,
            questions: [...prev.questions, ...unique],
            updatedAt: Date.now(),
          };
        });
      }
      showToast(
        isId
          ? `Riset berhasil dikonversi! ${res.questions.length} soal Smart Study siap dikerjakan.`
          : `Research converted! ${res.questions.length} Smart Study questions ready.`,
        'success'
      );
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      showToast(
        err instanceof Error ? err.message : 'Study Set dibuat; klik Generate untuk membuat soal.',
        'info'
      );
    } finally {
      if (explicitGenAbortRef.current === controller) {
        explicitGenAbortRef.current = null;
        setIsGenerating(false);
        setGenerationTarget(null);
        setIsBackgroundPrefetching(false);
      }
    }
  };

  const configuredKeyCount = slots.filter((s) => s.apiKey.trim().length > 0).length;

  const unresolvedMistakeCount = (activeSet?.mistakes || []).filter((m) => !m.resolved).length;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'home', label: 'Home', icon: <Home className="w-[18px] h-[18px]" /> },
    { id: 'materials', label: 'Materials', icon: <FileText className="w-[18px] h-[18px]" /> },
    { id: 'smart_study', label: 'Smart Study', icon: <GraduationCap className="w-[18px] h-[18px]" /> },
    { id: 'study_guide', label: 'Study Guide', icon: <BookOpen className="w-[18px] h-[18px]" /> },
    { id: 'flashcards', label: 'Flashcards', icon: <Layers className="w-[18px] h-[18px]" /> },
    { id: 'test', label: 'Test', icon: <ClipboardCheck className="w-[18px] h-[18px]" /> },
    {
      id: 'mistakes',
      label: isId ? 'Bank Salah' : 'Mistake Bank',
      icon: <AlertTriangle className="w-[18px] h-[18px]" />,
      badge: unresolvedMistakeCount,
    },
    {
      id: 'research',
      label: 'Deep Research',
      icon: <Compass className="w-[18px] h-[18px]" />,
    },
  ];

  const getSlotColor = (slot: ApiKeySlot) => {
    if (!slot.apiKey.trim()) return 'bg-[#17191C] text-[#686B73] border-[#272A30]';
    if (slot.status === 'active')
      return 'bg-[#0F211B] text-[#34D399] border-[#34D399]/70';
    if (slot.status === 'ready')
      return 'bg-[#1E2025] text-[#F4F3EF] border-[#3E424B]';
    if (slot.status === 'exhausted')
      return 'bg-[#241D0F] text-[#FBBF24] border-[#FBBF24]/60';
    return 'bg-[#261214] text-[#F87171] border-[#F87171]/60';
  };

  return (
    <div className="min-h-screen bg-[#111214] text-[#F4F3EF] flex flex-col">
      {/* Top Bar — 1-Row Editorial Chrome */}
      <header className="h-14 bg-[#0B0C0E]/95 backdrop-blur-md border-b border-[#272A30] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
        {/* Left: Sidebar Toggle (Desktop + Mobile) + Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setIsSidebarOpen((v) => !v)}
            className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#17191C] border border-transparent hover:border-[#272A30] transition-colors"
            title={
              isSidebarOpen
                ? isId
                  ? 'Tutup Sidebar Navigasi (Fokus ke Tengah)'
                  : 'Hide Navigation Sidebar (Focus Mode)'
                : isId
                ? 'Buka Sidebar Navigasi'
                : 'Show Navigation Sidebar'
            }
            aria-label={isSidebarOpen ? 'Close navigation sidebar' : 'Open navigation sidebar'}
          >
            {isSidebarOpen ? (
              <PanelLeftClose className="w-5 h-5 text-[#E8A838]" />
            ) : (
              <PanelLeftOpen className="w-5 h-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('home')}
            title="TheaLearn — Home"
            aria-label="TheaLearn Home"
            className="w-9 h-9 rounded-xl bg-gradient-to-b from-[#1F2229] to-[#13151A] border border-[#E8A838]/55 shadow-[0_0_18px_-3px_rgba(232,168,56,0.45)] hover:border-[#FBBF24] hover:shadow-[0_0_24px_-2px_rgba(251,191,36,0.65)] flex items-center justify-center shrink-0 cursor-pointer transition-all duration-150 group"
          >
            <svg
              viewBox="0 0 32 32"
              className="w-6 h-6 shrink-0 transition-transform duration-150 group-hover:scale-110 drop-shadow-[0_0_8px_rgba(251,191,36,0.45)]"
              fill="none"
              aria-hidden="true"
            >
              <defs>
                <radialGradient id="theaSparkAura" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FCD34D" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#E8A838" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="theaSparkFill" x1="16" y1="2.5" x2="16" y2="12" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#FFFBEB" />
                  <stop offset="55%" stopColor="#FCD34D" />
                  <stop offset="100%" stopColor="#E8A838" />
                </linearGradient>
              </defs>
              <circle cx="16" cy="7.2" r="6.5" fill="url(#theaSparkAura)" />
              <path
                d="M16 14.5C12.7 12.1 8.7 11.6 4.8 12.2V25.2C8.7 24.6 12.7 25.1 16 27.4C19.3 25.1 23.3 24.6 27.2 25.2V12.2C23.3 11.6 19.3 12.1 16 14.5Z"
                fill="#FFFFFF"
                fillOpacity="0.14"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M16 14.5V27.4"
                stroke="#FBBF24"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M20.2 16.4C21.6 16.1 23 16.1 24.2 16.3"
                stroke="#34D399"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M16 2.5C16.65 5.45 17.75 6.55 20.7 7.2C17.75 7.85 16.65 8.95 16 11.9C15.35 8.95 14.25 7.85 11.3 7.2C14.25 6.55 15.35 5.45 16 2.5Z"
                fill="url(#theaSparkFill)"
              />
            </svg>
          </button>
        </div>

        {/* Center: 6-Slot Coarena API Key Auto-Rotation Indicator */}
        <button
          type="button"
          onClick={() => setIsApiKeyModalOpen(true)}
          className="hidden md:flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] transition-colors whitespace-nowrap"
          title={
            isId
              ? 'Kelola maks. 6 API Key (Coarena / Groq / Google AI Studio) & pilih model live'
              : 'Manage up to 6 API Keys (Coarena / Groq / Google AI Studio) & pick live model'
          }
        >
          <KeyRound className="w-3.5 h-3.5 text-[#E8A838] shrink-0" />
          <div className="flex items-center gap-1">
            {slots.map((slot) => (
              <span
                key={slot.slotIndex}
                className={`w-5 h-5 rounded border text-[10px] font-mono font-semibold flex items-center justify-center tabular-nums transition-colors ${getSlotColor(
                  slot
                )}`}
              >
                {slot.slotIndex}
              </span>
            ))}
          </div>
          <span className="text-xs font-mono text-[#94969C] truncate max-w-[150px]">
            {configuredKeyCount > 0 ? selectedModel || (isId ? 'Atur Model' : 'Set Model') : isId ? 'Isi API Key' : 'Add Key'}
          </span>
        </button>

        {/* Right: Quiet Ghost Actions + Calibration Trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsApiKeyModalOpen(true)}
            className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#17191C] border border-[#272A30] text-xs font-mono text-[#E8A838] whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {configuredKeyCount}/6
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Share</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFeedbackModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Feedback</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDifficultyModalOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-xs font-mono tabular-nums text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            title={`Level ${activeSet?.level ?? 1} · Likert ${activeSet?.likertLevel ?? 3}/6`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#E8A838]" />
            <span>Lv.{activeSet?.level ?? 1}</span>
            <span className="text-[#686B73]" aria-hidden="true">·</span>
            <span className="text-[#94969C]">L{activeSet?.likertLevel ?? 3}/6</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 relative">
        {/* Mobile Backdrop when Sidebar is open */}
        {isSidebarOpen && (
          <div
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 top-14 bg-black/55 backdrop-blur-[1px] z-30 lg:hidden"
            aria-hidden="true"
          />
        )}

        {/* Collapsible Left Sidebar Navigation */}
        {isSidebarOpen && (
          <aside className="fixed inset-y-0 left-0 top-14 z-40 lg:static lg:top-auto lg:z-auto w-[220px] shrink-0 bg-[#0B0C0E] border-r border-[#272A30] flex flex-col justify-between p-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between px-2 pb-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#686B73]">
                  {isId ? 'Navigasi Studio' : 'Navigation'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  title={
                    isId
                      ? 'Tutup sidebar agar fokus ke tengah'
                      : 'Close sidebar to focus on center'
                  }
                  aria-label={isId ? 'Tutup sidebar' : 'Close sidebar'}
                  className="p-1 rounded-md text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#17191C] transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1">
                {navItems.map((item) => {
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                          setIsSidebarOpen(false);
                        }
                      }}
                      className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 text-left whitespace-nowrap ${
                        active
                          ? 'text-[#F4F3EF]'
                          : 'text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#17191C]/60'
                      }`}
                    >
                      {active && (
                        <motion.div
                          layoutId="sidebarActiveBg"
                          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                          className="absolute inset-0 rounded-lg bg-[#17191C] border border-[#343840] -z-0"
                        />
                      )}
                      <span className={`relative z-10 ${active ? 'text-[#E8A838]' : 'text-[#94969C]'}`}>
                        {item.icon}
                      </span>
                      <span className="relative z-10 flex-1">{item.label}</span>
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span className="relative z-10 text-[11px] font-mono font-semibold tabular-nums text-[#FBBF24]">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

          {/* Bottom Sidebar Controls */}
          <div className="space-y-3 pt-4 border-t border-[#272A30]">
            <div>
              <span className="block text-[11px] text-[#94969C] mb-1.5">
                {isId ? 'Study Set Aktif' : 'Active Study Set'}
              </span>
              <select
                value={activeSet?.id ?? ''}
                onChange={(e) => {
                  setActiveSetId(e.target.value);
                  setStarCelebration(null);
                  setGroundingRequest(null);
                }}
                className="w-full rounded-lg bg-[#17191C] border border-[#272A30] px-2.5 py-1.5 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#E8A838] truncate"
              >
                {studySets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#94969C]">{isId ? 'Bahasa UI' : 'UI Lang'}</span>
              <div className="flex items-center p-0.5 rounded-lg bg-[#17191C] border border-[#272A30]">
                <button
                  type="button"
                  onClick={() => setUiLang('id')}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                    uiLang === 'id' ? 'bg-[#E8A838] text-[#111214]' : 'text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  ID
                </button>
                <button
                  type="button"
                  onClick={() => setUiLang('en')}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                    uiLang === 'en' ? 'bg-[#E8A838] text-[#111214]' : 'text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>
            </div>
          </aside>
        )}

        {/* Main Content Workspace + Bi-directional Source Grounding Split Pane */}
        <div className="flex-1 flex flex-col lg:flex-row min-w-0 min-h-0">
          <main className="flex-1 overflow-y-auto bg-[#111214] relative min-w-0">
          {/* Keep SmartStudyView & TestView mounted per activeSet.id so learning recovery preserves session state & exam timer */}
          {activeSet && (
            <div
              key={`smart-study-${activeSet.id}`}
              className={activeTab === 'smart_study' ? 'min-h-full' : 'hidden'}
            >
              <SmartStudyView
                studySet={activeSet}
                uiLang={uiLang}
                currentIndex={questionIndexBySet[activeSet.id] ?? 0}
                isGenerating={isGenerating}
                isBackgroundPrefetching={isBackgroundPrefetching}
                pendingRemedialCount={pendingRemedialCount}
                starCelebration={starCelebration}
                slots={slots}
                activeSlotIndex={activeSlotIndex}
                selectedModel={selectedModel}
                slotModelOverrides={slotModelOverrides}
                onSlotsChange={syncSlots}
                onActiveSlotChange={syncActiveSlot}
                onRotationNotice={(msg) => showToast(msg, 'info')}
                onSelectIndex={(idx) =>
                  setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: idx }))
                }
                onAnswerQuestion={handleAnswerQuestion}
                onSkipQuestion={handleSkipQuestion}
                onRateQuestion={handleRateQuestion}
                onFlagQuestion={handleFlagQuestion}
                onGenerateMoreQuestions={handleGenerateQuestions}
                onGenerateStudyGuide={handleGenerateStudyGuide}
                onDrillChecklistItem={handleDrillChecklistItem}
                onShuffleQuestions={handleShuffleQuestions}
                onRestartSmartStudy={handleRestartSmartStudy}
                onClearAllQuestions={handleClearAllQuestions}
                onClearAndRegenerateQuestions={handleClearAndRegenerateQuestions}
                onOpenDifficultySettings={() => setIsDifficultyModalOpen(true)}
                onFeedbackTutorReply={handleFeedbackTutorReply}
                onDismissCelebration={() => setStarCelebration(null)}
                onOpenGrounding={handleOpenGrounding}
                onOpenQuestionContext={handleOpenQuestionContext}
                onOpenStudyGuideSection={handleOpenStudyGuideSection}
                onNavigateToStudyGuideFromQuestion={handleNavigateFromQuestionToStudyGuide}
                activeDrillContext={activeDrillContext}
                onReturnFromDrill={() => {
                  if (activeDrillContext) {
                    handleReturnToAssessment(activeDrillContext.sourceReturn);
                  }
                }}
                onDismissDrillBanner={() => setActiveDrillContext(null)}
                onSaveFeynmanSession={handleSaveFeynmanSession}
                adaptiveRecommendation={smartStudyRecommendation}
                onAcceptIntervention={handleExecuteIntervention}
                onInterventionFeedback={(rec, action) => {
                  if (activeSmartStudyQuestion) {
                    handleInterventionFeedback(rec, action, activeSmartStudyQuestion.id);
                  }
                }}
              />
            </div>
          )}

          {activeSet && (activeTab === 'test' || mountedTestSetIds.includes(activeSet.id)) && (
            <div
              key={`test-${activeSet.id}`}
              className={activeTab === 'test' ? 'min-h-full' : 'hidden'}
            >
              <TestView
                studySet={activeSet}
                uiLang={uiLang}
                slots={slots}
                activeSlotIndex={activeSlotIndex}
                selectedModel={selectedModel}
                slotModelOverrides={slotModelOverrides}
                availableModels={availableModels}
                examHistory={examHistory}
                feedbackLogs={feedbackLogs}
                isActiveTab={activeTab === 'test'}
                restoreFocus={testRestoreFocus}
                onConsumedRestoreFocus={() => setTestRestoreFocus(null)}
                onEnsureArchitect={() => {
                  void ensureStudyGuideArchitect(activeSet, false).catch(() => {});
                }}
                onSlotsChange={syncSlots}
                onSlotMutate={mutateSlot}
                onActiveSlotChange={syncActiveSlot}
                onRotationNotice={(msg) => showToast(msg, 'info')}
                onTraceEvent={appendTraceEvent}
                onLiveThinking={setLiveThinkingText}
                onSaveExamResult={(session) => {
                  setExamHistory((prev) => [session, ...prev]);
                  try {
                    const recordedAt = session.completedAt ?? Date.now();
                    const events: LearningEvidenceEvent[] = [];
                    for (const q of session.questions) {
                      const rawAns = session.answers[q.id];
                      if (!isExamAnswerComplete(q, rawAns)) continue;
                      events.push(
                        createAssessmentEvidence({
                          question: q,
                          isCorrect: evaluateExamAnswer(q, rawAns),
                          sourceType: 'test',
                          sessionId: session.id,
                          recordedAt,
                        })
                      );
                    }
                    if (events.length > 0) {
                      updateSetById(session.studySetId, (prev) =>
                        syncStudySetLearningState(prev, events, null, recordedAt)
                      );
                    }
                  } catch {
                    // Never block saving exam history if evidence sync fails
                  }
                }}
                onRecordExamMistakes={handleRecordExamMistakes}
                onSyncQuestionFlag={handleSyncQuestionFlagFromTest}
                onOpenGrounding={handleOpenGrounding}
                onOpenQuestionContext={handleOpenQuestionContext}
              />
            </div>
          )}

          <AnimatePresence mode="wait">
            {activeTab !== 'smart_study' && activeTab !== 'test' && (
              <motion.div
                key={`${activeTab}-${activeSet?.id ?? 'none'}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="min-h-full"
              >
                {activeTab === 'home' && (
                  <HomeView
                    studySets={studySets}
                    activeSetId={activeSet?.id ?? ''}
                    uiLang={uiLang}
                    configuredKeyCount={configuredKeyCount}
                    onSelectSet={(id, nav) => {
                      setActiveSetId(id);
                      setStarCelebration(null);
                      setGroundingRequest(null);
                      if (nav) setActiveTab(nav);
                    }}
                    onCreateNewSet={handleCreateNewSet}
                    onImportStudySet={(imported) => {
                      setStudySets((prev) => [imported, ...prev]);
                      setActiveSetId(imported.id);
                      setActiveTab('smart_study');
                      showToast(
                        isId
                          ? `Study Set "${imported.title}" berhasil diimpor.`
                          : `Imported "${imported.title}".`,
                        'success'
                      );
                    }}
                    onDeleteSet={(id) => {
                      const targetSet = studySets.find((s) => s.id === id);
                      if (targetSet) {
                        void deleteMaterialBinariesBulk(
                          targetSet.materials.map((m) => m.id)
                        );
                      }
                      if (activeSetId === id) {
                        abortAllSetScopedTasks();
                        setGroundingRequest(null);
                        clearRecoveryUiState();
                      }
                      setStudySets((prev) => {
                        const next = prev.filter((s) => s.id !== id);
                        if (activeSetId === id && next[0]) {
                          setActiveSetId(next[0].id);
                        }
                        return next;
                      });
                    }}
                    onUpdateSetSubject={(id: string, subjectFocus: SubjectFocus) => {
                      updateSetById(id, (prev) => ({
                        ...prev,
                        subjectFocus,
                        updatedAt: Date.now(),
                      }));
                    }}
                    onOpenApiKeyModal={() => setIsApiKeyModalOpen(true)}
                  />
                )}

                {activeTab === 'materials' && activeSet && (
                  <MaterialsView
                    studySet={activeSet}
                    allStudySets={studySets}
                    uiLang={uiLang}
                    isGenerating={isGenerating}
                    generationTarget={generationTarget}
                    onUpdateStudySet={updateActiveSet}
                    onMaterialsBinaryRemoved={(removedIds) => {
                      if (removedIds.length === 0) return;
                      const idSet = new Set(removedIds);
                      setStudySets((prev) =>
                        prev.map((s) =>
                          s.materials.some((m) => idSet.has(m.id))
                            ? {
                                ...s,
                                materials: s.materials.map((m) =>
                                  idSet.has(m.id) ? { ...m, hasNativeBinary: false } : m
                                ),
                                updatedAt: Date.now(),
                              }
                            : s
                        )
                      );
                    }}
                    onOpenProvideModal={() => setIsProvideModalOpen(true)}
                    onGenerateQuestions={() => handleGenerateQuestions(4)}
                    onGenerateStudyGuide={handleGenerateStudyGuide}
                    onGenerateFlashcards={handleGenerateFlashcards}
                    onOpenGrounding={handleOpenGrounding}
                  />
                )}

                {activeTab === 'study_guide' && activeSet && (
                  <StudyGuideView
                    studySet={activeSet}
                    uiLang={uiLang}
                    isGenerating={isGenerating && generationTarget === 'guide'}
                    generationProgress={guideGenerationProgress}
                    isGeneratingMindMap={isGeneratingMindMap}
                    slots={slots}
                    activeSlotIndex={activeSlotIndex}
                    selectedModel={selectedModel}
                    slotModelOverrides={slotModelOverrides}
                    onSlotsChange={syncSlots}
                    onActiveSlotChange={syncActiveSlot}
                    onRotationNotice={(msg) => showToast(msg, 'info')}
                    onGenerateStudyGuide={handleGenerateStudyGuide}
                    onGenerateMindMap={handleGenerateMindMap}
                    onDrillMindMapNode={handleDrillMindMapNode}
                    onSaveFeynmanSession={handleSaveFeynmanSession}
                    onOpenGrounding={handleOpenGrounding}
                    sectionFocus={studyGuideFocus}
                    returnContext={recoveryReturn?.reason === 'study_guide' ? recoveryReturn : null}
                    onReturnToAssessment={() => handleReturnToAssessment()}
                    onDismissSectionFocus={() => setStudyGuideFocus(null)}
                  />
                )}

                {activeTab === 'flashcards' && activeSet && (
                  <FlashcardsView
                    studySet={activeSet}
                    uiLang={uiLang}
                    isGenerating={isGenerating && generationTarget === 'flashcards'}
                    onGenerateFlashcards={handleGenerateFlashcards}
                    onUpdateFlashcards={(cards) => updateActiveSet({ flashcards: cards })}
                    onFlashcardReviewed={handleFlashcardReviewed}
                    onLaunchConceptReviewDrill={(conceptIds, label) => {
                      const firstId = conceptIds[0];
                      if (!firstId) return;
                      void launchConceptDrill(
                        { conceptId: firstId, conceptLabel: label },
                        { mappingSourceHint: 'contextual_drill', count: 3 }
                      );
                    }}
                    onLaunchConceptExplainBack={(conceptId) => {
                      const label =
                        activeSet.knowledgeGraph?.nodes.find((n) => n.id === conceptId)?.label ||
                        conceptId;
                      handleLaunchActiveLearning('explain_back', conceptId, label);
                    }}
                    onLaunchInterleavedReview={(conceptIds) => {
                      const firstId = conceptIds[0];
                      if (!firstId) return;
                      const labels = conceptIds
                        .map(
                          (cid) =>
                            activeSet.knowledgeGraph?.nodes.find((n) => n.id === cid)?.label || cid
                        )
                        .slice(0, 3);
                      showToast(
                        isId
                          ? `Memulai review selang-seling: ${labels.join(' · ')}`
                          : `Starting interleaved review: ${labels.join(' · ')}`,
                        'info'
                      );
                      void launchConceptDrill(
                        { conceptId: firstId, conceptLabel: labels[0] || firstId },
                        { mappingSourceHint: 'contextual_drill', count: 4 }
                      );
                    }}
                  />
                )}

                {activeTab === 'mistakes' && activeSet && (
                  <MistakeNotebookView
                    studySet={activeSet}
                    uiLang={uiLang}
                    isAnalyzing={isAnalyzingMistakes}
                    isGeneratingDrill={isGeneratingDrill}
                    onAnalyzePatterns={handleAnalyzeMistakePatterns}
                    onLaunchWeakSpotDrill={handleLaunchWeakSpotDrill}
                    onToggleResolved={handleToggleMistakeResolved}
                    onRemoveMistake={handleRemoveMistake}
                    onOpenGrounding={handleOpenGrounding}
                    onOverrideDiagnosis={handleOverrideDiagnosis}
                    onUpdateLearnerGoals={handleUpdateLearnerGoals}
                    onRequestConceptReassessment={(conceptId, conceptLabel) => {
                      void launchConceptDrill(
                        { conceptId, conceptLabel },
                        { mappingSourceHint: 'contextual_drill', count: 3 }
                      );
                    }}
                    onOpenStudyGuideSection={handleOpenStudyGuideSectionById}
                    onLaunchActiveLearning={(pattern, conceptId, conceptLabel) => {
                      handleLaunchActiveLearning(pattern, conceptId, conceptLabel);
                    }}
                  />
                )}

                {activeTab === 'research' && (
                  <DeepResearchView
                    projects={researchProjects}
                    activeProjectId={activeResearchId}
                    slots={slots}
                    selectedModel={selectedModel}
                    availableModels={availableModels}
                    slotModelOverrides={slotModelOverrides}
                    uiLang={uiLang}
                    onSelectProject={setActiveResearchId}
                    onSaveProject={handleSaveResearchProject}
                    onUpdateProject={handleUpdateResearchProject}
                    onDeleteProject={handleDeleteResearchProject}
                    onUpdateSlotModelOverride={handleUpdateSlotModelOverride}
                    onSlotsChange={syncSlots}
                    onOpenApiKeyModal={() => setIsApiKeyModalOpen(true)}
                    onConvertToStudySet={handleConvertResearchToStudySet}
                    onToast={showToast}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Expandable AI Reasoning & Generation Trace + Floating Corner Toggle */}
          <ReasoningTraceDrawer
            isOpen={isReasoningPanelOpen}
            onToggle={handleToggleReasoningPanel}
            onClose={() => setIsReasoningPanelOpen(false)}
            sectionRef={reasoningSectionRef}
            uiLang={uiLang}
            isGenerating={isGenerating}
            isBackgroundPrefetching={isBackgroundPrefetching}
            activeQuestion={
              activeSet && activeSet.questions.length > 0
                ? activeSet.questions[
                    Math.min(
                      questionIndexBySet[activeSet.id] ?? 0,
                      activeSet.questions.length - 1
                    )
                  ]
                : undefined
            }
            activeQuestionNumber={
              activeSet && activeSet.questions.length > 0
                ? Math.min(
                    questionIndexBySet[activeSet.id] ?? 0,
                    activeSet.questions.length - 1
                  ) + 1
                : undefined
            }
            liveThinkingText={liveThinkingText}
            traceEvents={generationTrace}
            slots={slots}
            activeSlotIndex={activeSlotIndex}
            selectedModel={selectedModel}
            slotModelOverrides={slotModelOverrides}
            onClearTrace={() => {
              setGenerationTrace([]);
              setLiveThinkingText('');
            }}
          />
        </main>

        <AnimatePresence>
          {learningContextRequest &&
            activeSet &&
            learningContextRequest.studySetId === activeSet.id && (
              <QuestionLearningContextDrawer
                key={`ctx-${activeSet.id}-${learningContextRequest.question.id}`}
                studySet={activeSet}
                request={{
                  ...learningContextRequest,
                  question:
                    learningContextRequest.sourceMode === 'smart_study'
                      ? activeSet.questions.find(
                          (q) => q.id === learningContextRequest.question.id
                        ) || learningContextRequest.question
                      : learningContextRequest.question,
                }}
                uiLang={uiLang}
                isGenerating={isGenerating}
                isGeneratingGuide={isGenerating && generationTarget === 'guide'}
                drillingConceptId={drillingConceptId}
                drillError={contextualDrillError}
                onClose={() => {
                  setLearningContextRequest(null);
                  setContextualDrillError(null);
                }}
                onOpenStudyGuideSection={handleNavigateToStudyGuideFromContext}
                onGenerateStudyGuide={handleGenerateStudyGuide}
                onDrillConcept={(target) => {
                  void handleDrillConceptFromContext(target);
                }}
                onOpenSourceGrounding={handleOpenSourceFromContext}
                diagnosis={contextDrawerDiagnosis}
                recommendation={contextDrawerRecommendation}
                onAcceptIntervention={handleExecuteIntervention}
                onInterventionFeedback={(rec, action) => {
                  handleInterventionFeedback(
                    rec,
                    action,
                    `ctx:${learningContextRequest.question.id}`
                  );
                }}
              />
            )}
          {activeLearningContext && activeSet && (
            <ActiveLearningDrawer
              key={`al-${activeLearningContext.sessionId}`}
              context={activeLearningContext}
              studySet={activeSet}
              uiLang={uiLang}
              slots={slots}
              activeSlotIndex={activeSlotIndex}
              selectedModel={selectedModel}
              slotModelOverrides={slotModelOverrides}
              onSlotsChange={syncSlots}
              onActiveSlotChange={syncActiveSlot}
              onRotationNotice={(msg) => showToast(msg, 'info')}
              onSaveFeynmanSession={handleSaveFeynmanSession}
              onComplete={handleCompleteActiveLearning}
              onAbandon={handleAbandonActiveLearning}
              onLaunchConceptDrill={(conceptId, conceptLabel) => {
                setActiveLearningContext(null);
                void launchConceptDrill(
                  { conceptId, conceptLabel },
                  { mappingSourceHint: 'contextual_drill', count: 3 }
                );
              }}
              onOpenStudyGuideSection={(sectionId) => {
                setActiveLearningContext(null);
                handleOpenStudyGuideSectionById(sectionId);
              }}
            />
          )}
          {groundingRequest && activeSet && (
            <SourceGroundingSplitDrawer
              key={`grounding-${activeSet.id}`}
              studySet={activeSet}
              request={groundingRequest}
              uiLang={uiLang}
              onOpenStudyGuideSection={handleOpenStudyGuideSection}
              onBackToContext={
                returnToContextAfterGrounding ? handleBackToContextFromGrounding : undefined
              }
              onClose={() => {
                setGroundingRequest(null);
                setReturnToContextAfterGrounding(null);
              }}
            />
          )}
        </AnimatePresence>
        </div>
      </div>

      {/* Modals */}
      {activeSet && (
        <ProvideMaterialsModal
          isOpen={isProvideModalOpen}
          onClose={() => setIsProvideModalOpen(false)}
          uiLang={uiLang}
          studyLanguage={activeSet.language}
          allStudySets={studySets}
          activeSetId={activeSet.id}
          slots={slots}
          activeSlotIndex={activeSlotIndex}
          selectedModel={selectedModel}
          onSlotsChange={syncSlots}
          onActiveSlotChange={syncActiveSlot}
          onRotationNotice={(msg) => showToast(msg, 'info')}
          onAddMaterials={handleAddMaterials}
          onProceedWithoutMaterials={() => {
            setActiveTab('materials');
          }}
        />
      )}

      <ApiKeyManagerModal
        isOpen={isApiKeyModalOpen}
        onClose={() => setIsApiKeyModalOpen(false)}
        slots={slots}
        activeSlotIndex={activeSlotIndex}
        selectedModel={selectedModel}
        availableModels={availableModels}
        slotModelOverrides={slotModelOverrides}
        isLoadingModels={isLoadingModels}
        modelsError={modelsError}
        uiLang={uiLang}
        onUpdateSlot={handleUpdateSlot}
        onUpdateAllSlots={syncSlots}
        onSetActiveSlot={handleSetActiveSlot}
        onResetAllExhausted={handleResetAllExhausted}
        onSelectModel={setSelectedModel}
        onUpdateSlotModelOverride={handleUpdateSlotModelOverride}
        onUpdateAllSlotModelOverrides={handleUpdateAllSlotModelOverrides}
        onApplyOptimalPreset={handleApplyOptimalModelPreset}
        onRefreshModels={handleRefreshModels}
      />

      {activeSet && (
        <DifficultySettingsModal
          isOpen={isDifficultyModalOpen}
          onClose={() => setIsDifficultyModalOpen(false)}
          likertLevel={activeSet.likertLevel}
          enabledIndicators={activeSet.enabledIndicators}
          optionCount={activeSet.optionCount || 4}
          explanationLanguage={activeSet.explanationLanguage || 'auto'}
          uiLang={uiLang}
          onChangeLikert={(level: LikertLevel, syncRecommended: boolean) =>
            updateActiveSet({
              likertLevel: level,
              ...(syncRecommended
                ? { enabledIndicators: getDefaultIndicatorsForLikert(level) }
                : {}),
            })
          }
          onToggleIndicator={(id: VariabilityIndicatorId) => {
            const exists = activeSet.enabledIndicators.includes(id);
            const next = exists
              ? activeSet.enabledIndicators.filter((item) => item !== id)
              : [...activeSet.enabledIndicators, id];
            updateActiveSet({
              enabledIndicators: next.length > 0 ? next : [id],
            });
          }}
          onChangeOptionCount={(cnt: 4 | 5) => updateActiveSet({ optionCount: cnt })}
          onChangeExplanationLanguage={(lang: StudyLanguage) =>
            updateActiveSet({ explanationLanguage: lang })
          }
        />
      )}

      {/* Feedback Log Modal */}
      {isFeedbackModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl max-h-[85vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30]">
              <div>
                <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
                  Coarena Reply Feedback History
                </h2>
                <p className="text-xs font-mono text-[#94969C]">
                  POST https://coarena.ai/api/v1/feedback
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFeedbackModalOpen(false)}
                className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-5">
              {feedbackLogs.length === 0 ? (
                <p className="text-xs text-[#94969C] text-center py-8 prose-measure mx-auto">
                  {isId
                    ? 'Belum ada rating balasan yang dikirim. Gunakan tombol Jempol di Smart Study untuk menilai balasan AI.'
                    : 'No reply ratings submitted yet. Use the Thumbs Up/Down buttons in Smart Study.'}
                </p>
              ) : (
                <div className="divide-y divide-[#272A30] border border-[#272A30] rounded-lg bg-[#0E0F11]">
                  {feedbackLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#F4F3EF] truncate">
                          {log.questionPreview}
                        </p>
                        <p className="text-[11px] font-mono text-[#94969C] mt-0.5 tabular-nums">
                          ID: {log.coarenaRequestId} · Slot {log.slotIndex}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                          log.rating === 'up' ? 'text-[#34D399]' : 'text-[#F87171]'
                        }`}
                      >
                        {log.rating === 'up' ? (
                          <ThumbsUp className="w-3.5 h-3.5" />
                        ) : (
                          <ThumbsDown className="w-3.5 h-3.5" />
                        )}
                        {log.rating.toUpperCase()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.16 }}
            className="fixed bottom-[72px] right-5 z-50 max-w-sm rounded-lg border px-4 py-3 text-xs font-medium shadow-2xl flex items-center justify-between gap-3 bg-[#17191C] border-[#343840] text-[#F4F3EF]"
          >
            <span
              className={
                toast.type === 'error'
                  ? 'text-[#F87171]'
                  : toast.type === 'success'
                  ? 'text-[#34D399]'
                  : 'text-[#E8A838]'
              }
            >
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-[#94969C] hover:text-[#F4F3EF] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

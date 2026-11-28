import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ApiKeySlot,
  ChecklistItemStatus,
  CoarenaModel,
  ExamSession,
  FeedbackLogEntry,
  GenerationTraceEvent,
  LikertLevel,
  MaterialItem,
  MindMapNode,
  MistakeRecord,
  NavTab,
  QuestionItem,
  ResearchProject,
  SlotModelOverrides,
  StudyGuideChecklistItem,
  StudySet,
  UiLanguage,
  VariabilityIndicatorId,
} from './types';
import { getDefaultIndicatorsForLikert } from './constants/variability';
import {
  buildOfflineRemedialFallback,
  calculateBarPercent,
} from './utils/barProgress';
import {
  computeMaterialFingerprint,
  loadActiveSetId,
  loadActiveSlotIndex,
  loadApiKeySlots,
  loadAvailableModels,
  loadExamHistory,
  loadFeedbackLogs,
  loadResearchProjects,
  loadSelectedModel,
  loadSlotModelOverrides,
  loadStudySets,
  loadUiLanguage,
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
import {
  analyzeMistakePatterns,
  fetchCoarenaModels,
  generateAdaptiveQuestions,
  generateConceptMindMap,
  generateFlashcards,
  generateParaphrasedRemedialQuestion,
  generateStudyGuide,
  generateWeakSpotDrillQuestions,
  selectNextUncoveredChecklistItems,
  sendCoarenaFeedback,
} from './services/coarenaService';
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
import {
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  Compass,
  Crown,
  FileText,
  Home,
  KeyRound,
  Layers,
  Menu,
  MessageSquare,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  UserPlus,
  X,
} from 'lucide-react';

export default function App() {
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
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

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
  const [isReasoningPanelOpen, setIsReasoningPanelOpen] = useState(false);
  const [starCelebration, setStarCelebration] = useState<{
    stars: number;
    level: number;
    leveledUp: boolean;
  } | null>(null);
  const reasoningSectionRef = useRef<HTMLElement | null>(null);
  const prefetchLockRef = useRef(false);
  const prefetchCooldownUntilRef = useRef(0);
  const slotsRef = useRef<ApiKeySlot[]>(slots);
  const activeSlotRef = useRef<number>(activeSlotIndex);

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
    slotsRef.current = slots;
  }, [slots]);

  useEffect(() => {
    activeSlotRef.current = activeSlotIndex;
  }, [activeSlotIndex]);

  const syncSlots = useCallback((next: ApiKeySlot[]) => {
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

  // Persist to localStorage
  useEffect(() => {
    saveStudySets(studySets);
  }, [studySets]);

  useEffect(() => {
    saveActiveSetId(activeSetId);
  }, [activeSetId]);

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
    saveExamHistory(examHistory);
  }, [examHistory]);

  useEffect(() => {
    saveResearchProjects(researchProjects);
  }, [researchProjects]);

  useEffect(() => {
    saveSlotModelOverrides(slotModelOverrides);
  }, [slotModelOverrides]);

  const activeSet =
    studySets.find((s) => s.id === activeSetId) ?? studySets[0];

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

  const handleRefreshModels = useCallback(async () => {
    setIsLoadingModels(true);
    setModelsError(null);
    try {
      const models = await fetchCoarenaModels(slots, activeSlotIndex);
      setAvailableModels(models);
      if (models.length > 0 && !models.some((m) => m.id === selectedModel)) {
        setSelectedModel(models[0].id);
      }
      showToast(
        isId
          ? `Berhasil memuat ${models.length} model dari Coarena.`
          : `Loaded ${models.length} live models from Coarena.`,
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

  const ensureStudyGuideArchitect = useCallback(
    async (targetSet: StudySet, notifyUser = false): Promise<StudySet> => {
      const hasSource = targetSet.materials.length > 0 || targetSet.promptTopic.trim().length > 0;
      if (!hasSource) return targetSet;

      const fingerprint = computeMaterialFingerprint(targetSet);
      const needsArchitect =
        !targetSet.studyGuide?.checklist ||
        targetSet.studyGuide.checklist.length === 0 ||
        (targetSet.studyGuide.materialFingerprint &&
          targetSet.studyGuide.materialFingerprint !== fingerprint);

      if (!needsArchitect) return targetSet;

      if (notifyUser) {
        showToast(
          isId
            ? 'Agen Arsitek Study Guide menyusun checklist acuan materi terlebih dahulu agar tidak ada topik terlewat...'
            : 'Study Guide Architect Agent is mapping your full material checklist first...',
          'info'
        );
      }

      const guide = await generateStudyGuide({
        studySet: targetSet,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
      });

      const updated: StudySet = {
        ...targetSet,
        studyGuide: guide,
        updatedAt: Date.now(),
      };
      updateSetById(targetSet.id, (prev) => ({
        ...prev,
        studyGuide: guide,
        updatedAt: Date.now(),
      }));
      return updated;
    },
    [selectedModel, slotModelOverrides, availableModels, isId, showToast, updateSetById, syncSlots, syncActiveSlot, appendTraceEvent]
  );

  // Silent Background Question Prefetcher so user never waits while answering in Smart Study
  useEffect(() => {
    if (activeTab !== 'smart_study' || !activeSet) return;
    if (activeSet.materials.length === 0 && !activeSet.promptTopic.trim()) return;
    if (Date.now() < prefetchCooldownUntilRef.current) return;
    const hasConfiguredKey = slots.some(
      (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid'
    );
    if (!hasConfiguredKey) return;
    if (prefetchLockRef.current || isGenerating) return;

    const currentIdx = questionIndexBySet[activeSet.id] ?? 0;
    const unansweredAhead = activeSet.questions
      .slice(currentIdx)
      .filter((q) => typeof q.userAnswerIndex !== 'number').length;

    const barTarget = (activeSet.barBaseTarget || 20) + (activeSet.barRemedialAdded || 0);
    const barRemainingNeeded = Math.max(0, barTarget - (activeSet.barCompleted || 0));

    if (unansweredAhead < 3 && barRemainingNeeded > unansweredAhead) {
      prefetchLockRef.current = true;
      setIsBackgroundPrefetching(true);

      const batchSize = Math.min(4, Math.max(2, barRemainingNeeded - unansweredAhead));

      const prepareSet = async (): Promise<StudySet> => {
        try {
          return await ensureStudyGuideArchitect(activeSet, false);
        } catch {
          return activeSet;
        }
      };

      prepareSet()
        .then((preparedSet) => {
          const targetChecklistItems = selectNextUncoveredChecklistItems(preparedSet, batchSize);
          return generateAdaptiveQuestions({
            studySet: preparedSet,
            count: batchSize,
            likertLevel: preparedSet.likertLevel,
            activeIndicators: preparedSet.enabledIndicators,
            targetChecklistItems,
            slots: slotsRef.current,
            activeSlotIndex: activeSlotRef.current,
            model: selectedModel,
            slotModelOverrides,
            availableModels,
            onSlotsChange: syncSlots,
            onActiveSlotChange: syncActiveSlot,
            onRotationNotice: (msg) => showToast(msg, 'info'),
            onTraceEvent: appendTraceEvent,
            onLiveThinking: setLiveThinkingText,
          });
        })
        .then((res) => {
          updateSetById(activeSet.id, (prev) => ({
            ...prev,
            questions: [...prev.questions, ...res.questions],
            barChecklistStatuses: markQuestionsOnChecklist(prev.barChecklistStatuses, res.questions),
            updatedAt: Date.now(),
          }));
        })
        .catch(() => {
          // Back off for 60s on failure so background prefetch never loops/spams API keys
          prefetchCooldownUntilRef.current = Date.now() + 60_000;
        })
        .finally(() => {
          prefetchLockRef.current = false;
          setIsBackgroundPrefetching(false);
        });
    }
  }, [
    activeTab,
    activeSet,
    questionIndexBySet,
    slots,
    selectedModel,
    slotModelOverrides,
    availableModels,
    isGenerating,
    updateSetById,
    showToast,
    ensureStudyGuideArchitect,
    markQuestionsOnChecklist,
    syncSlots,
    syncActiveSlot,
    appendTraceEvent,
  ]);

  const handleUpdateSlot = (slotIndex: number, patch: Partial<ApiKeySlot>) => {
    setSlots((prev) =>
      prev.map((s) => (s.slotIndex === slotIndex ? { ...s, ...patch } : s))
    );
  };

  const handleSetActiveSlot = (slotIndex: number) => {
    setActiveSlotIndex(slotIndex);
    setSlots((prev) =>
      prev.map((s) => {
        if (s.slotIndex === slotIndex && s.apiKey.trim()) {
          return { ...s, status: 'active' };
        }
        if (s.status === 'active') {
          return { ...s, status: s.apiKey.trim() ? 'ready' : 'empty' };
        }
        return s;
      })
    );
  };

  const handleResetAllExhausted = () => {
    syncSlots(
      slotsRef.current.map((s) =>
        s.apiKey.trim() && (s.status === 'exhausted' || s.status === 'invalid')
          ? { ...s, status: 'ready', lastError: undefined, cooldownUntil: undefined }
          : s
      )
    );
    prefetchCooldownUntilRef.current = 0;
    showToast(
      isId ? 'Semua status limit key direset ke Siap.' : 'Exhausted key statuses reset.',
      'info'
    );
  };

  const handleGenerateQuestions = async (count = 4) => {
    if (!activeSet) return;
    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      // Decoupled Study Guide Architect: enrich if available, NEVER block question generation on failure
      let preparedSet = activeSet;
      try {
        preparedSet = await ensureStudyGuideArchitect(activeSet, true);
      } catch {
        showToast(
          isId
            ? 'Study Guide Architect dilewati — langsung membuat soal dari materi.'
            : 'Study Guide Architect skipped — generating questions directly from materials.',
          'info'
        );
      }

      const targetChecklistItems = selectNextUncoveredChecklistItems(preparedSet, count);

      const res = await generateAdaptiveQuestions({
        studySet: preparedSet,
        count,
        likertLevel: preparedSet.likertLevel,
        activeIndicators: preparedSet.enabledIndicators,
        targetChecklistItems,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
      });

      const prevCount = preparedSet.questions.length;
      updateSetById(activeSet.id, (prev) => ({
        ...prev,
        questions: [...prev.questions, ...res.questions],
        barChecklistStatuses: markQuestionsOnChecklist(prev.barChecklistStatuses, res.questions),
        updatedAt: Date.now(),
      }));
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: prevCount }));
      setActiveTab('smart_study');
      const fallbackCount = res.questions.filter((q) => q.isLocalFallback).length;
      showToast(
        fallbackCount === res.questions.length
          ? isId
            ? `${res.questions.length} soal Cadangan Lokal disiapkan dari materi.`
            : `${res.questions.length} Local Fallback questions prepared.`
          : isId
          ? `${res.questions.length} soal Likert ${preparedSet.likertLevel}/6 berhasil dibuat (Slot ${res.usedSlotIndex}).`
          : `Generated ${res.questions.length} Likert ${preparedSet.likertLevel}/6 questions (Slot ${res.usedSlotIndex}).`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat soal AI.', 'error');
    } finally {
      setIsGenerating(false);
      setGenerationTarget(null);
    }
  };

  const handleDrillChecklistItem = async (item: StudyGuideChecklistItem) => {
    if (!activeSet) return;
    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      const res = await generateAdaptiveQuestions({
        studySet: activeSet,
        count: 3,
        likertLevel: activeSet.likertLevel,
        activeIndicators: activeSet.enabledIndicators,
        targetChecklistItems: [item],
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
      });

      const prevCount = activeSet.questions.length;
      updateSetById(activeSet.id, (prev) => ({
        ...prev,
        questions: [...prev.questions, ...res.questions],
        barChecklistStatuses: {
          ...(prev.barChecklistStatuses || {}),
          [item.id]: 'in_progress',
        },
        updatedAt: Date.now(),
      }));
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: prevCount }));
      setActiveTab('smart_study');
      showToast(
        isId
          ? `${res.questions.length} soal terfokus untuk "${item.topic}" siap dilatih.`
          : `${res.questions.length} targeted questions for "${item.topic}" ready.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat soal topik checklist.',
        'error'
      );
    } finally {
      setIsGenerating(false);
      setGenerationTarget(null);
    }
  };

  const handleGenerateStudyGuide = async () => {
    if (!activeSet) return;
    setIsGenerating(true);
    setGenerationTarget('guide');
    try {
      const guide = await generateStudyGuide({
        studySet: activeSet,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
      });
      updateActiveSet({ studyGuide: guide });
      setActiveTab('study_guide');
      showToast(
        guide.isLocalFallback
          ? isId
            ? 'Study Guide Cadangan Lokal disusun otomatis dari materi Anda.'
            : 'Local Fallback Study Guide built from your materials.'
          : isId
          ? 'Study Guide berhasil dibuat oleh AI.'
          : 'AI Study Guide generated.',
        guide.isLocalFallback ? 'info' : 'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat Study Guide.',
        'error'
      );
    } finally {
      setIsGenerating(false);
      setGenerationTarget(null);
    }
  };

  const handleGenerateFlashcards = async () => {
    if (!activeSet) return;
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
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
      updateActiveSet({ flashcards: [...activeSet.flashcards, ...cards] });
      setActiveTab('flashcards');
      showToast(
        isId
          ? `${cards.length} flashcard baru ditambahkan.`
          : `Added ${cards.length} new flashcards.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat Flashcards.',
        'error'
      );
    } finally {
      setIsGenerating(false);
      setGenerationTarget(null);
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

      setPendingRemedialCount((c) => c + 1);
      generateParaphrasedRemedialQuestion({
        studySet: setSnapshot,
        originalQuestion: missedQuestion,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      })
        .then((paraphrasedQ) => {
          updateSetById(setSnapshot.id, (prev) => ({
            ...prev,
            questions: [...prev.questions, paraphrasedQ],
            updatedAt: Date.now(),
          }));
        })
        .catch(() => {
          const fallbackQ = buildOfflineRemedialFallback(missedQuestion, uiLang);
          updateSetById(setSnapshot.id, (prev) => ({
            ...prev,
            questions: [...prev.questions, fallbackQ],
            updatedAt: Date.now(),
          }));
        })
        .finally(() => {
          setPendingRemedialCount((c) => Math.max(0, c - 1));
        });
    },
    [selectedModel, slotModelOverrides, uiLang, updateSetById, showToast, syncSlots, syncActiveSlot]
  );

  const handleAnswerQuestion = (questionId: string, optionIndex: number) => {
    if (!activeSet) return;
    const targetQ = activeSet.questions.find((q) => q.id === questionId);
    if (!targetQ || typeof targetQ.userAnswerIndex === 'number') return;

    const isCorrect = optionIndex === targetQ.correctIndex;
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

    const existingMistakes = activeSet.mistakes || [];
    const nextMistakes = isCorrect
      ? existingMistakes
      : existingMistakes.some((m) => m.question.id === questionId)
      ? existingMistakes
      : [
          {
            id: `mst-ss-${questionId}-${Date.now()}`,
            question: { ...targetQ, userAnswerIndex: optionIndex },
            userSelectedIndex: optionIndex,
            source: 'smart_study' as const,
            recordedAt: Date.now(),
            resolved: false,
          },
          ...existingMistakes,
        ];

    updateActiveSet({
      level: nextLevel,
      xpPercent: nextXp,
      masteryStars: nextStars,
      barCompleted: finalBarCompleted,
      barBaseTarget: baseTarget,
      barRemedialAdded: finalRemedialAdded,
      barChecklistStatuses: finalBarStatuses,
      completedStarChecklists: nextCompletedStarsList,
      mistakes: nextMistakes,
      questions: activeSet.questions.map((q) =>
        q.id === questionId
          ? { ...q, userAnswerIndex: optionIndex, answeredAt: Date.now() }
          : q
      ),
    });

    // If wrong AND bar isn't resetting right now, silently generate paraphrased remedial question at end of bar
    if (!isCorrect && nextCompleted < totalInBar) {
      queueRemedialInBackground(activeSet, targetQ);
    }
  };

  const handleRestartSmartStudy = () => {
    if (!activeSet) return;
    updateActiveSet({
      barCompleted: 0,
      barRemedialAdded: 0,
      xpPercent: 0,
      barChecklistStatuses: {},
      questions: activeSet.questions.map((q) => ({
        ...q,
        userAnswerIndex: null,
        answeredAt: undefined,
      })),
    });
    setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: 0 }));
    setStarCelebration(null);
    showToast(
      isId
        ? 'Quiz Smart Study dibatalkan & dimulai ulang dari Soal #1.'
        : 'Smart Study quiz canceled & restarted from Question #1.',
      'info'
    );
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
    setIsGeneratingMindMap(true);
    try {
      const map = await generateConceptMindMap({
        studySet: activeSet,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
      updateActiveSet({ mindMap: map });
      showToast(
        isId ? 'Peta Konsep interaktif berhasil dibuat.' : 'Interactive Mind Map generated.',
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat Peta Konsep.',
        'error'
      );
    } finally {
      setIsGeneratingMindMap(false);
    }
  };

  const handleDrillMindMapNode = async (node: MindMapNode) => {
    if (!activeSet) return;
    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      const focusedSet: StudySet = {
        ...activeSet,
        promptTopic: `${activeSet.promptTopic ? `${activeSet.promptTopic}\n` : ''}Fokus Konsep Peta Konsep: ${node.label} — ${node.summary}`,
      };
      const res = await generateAdaptiveQuestions({
        studySet: focusedSet,
        count: 4,
        likertLevel: activeSet.likertLevel,
        activeIndicators: activeSet.enabledIndicators,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        availableModels,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
        onTraceEvent: appendTraceEvent,
        onLiveThinking: setLiveThinkingText,
      });
      const prevCount = activeSet.questions.length;
      updateActiveSet({
        questions: [...activeSet.questions, ...res.questions],
      });
      setQuestionIndexBySet((prev) => ({ ...prev, [activeSet.id]: prevCount }));
      setActiveTab('smart_study');
      showToast(
        isId
          ? `${res.questions.length} soal terarah untuk "${node.label}" siap dilatih.`
          : `${res.questions.length} targeted questions for "${node.label}" ready.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat latihan konsep.',
        'error'
      );
    } finally {
      setIsGenerating(false);
      setGenerationTarget(null);
    }
  };

  const handleRecordExamMistakes = (newMistakes: MistakeRecord[]) => {
    if (!activeSet || newMistakes.length === 0) return;
    const current = activeSet.mistakes || [];
    const existingIds = new Set(current.map((m) => m.id));
    const uniqueNew = newMistakes.filter((m) => !existingIds.has(m.id));
    if (uniqueNew.length === 0) return;
    updateActiveSet({
      mistakes: [...uniqueNew, ...current],
    });
  };

  const handleAnalyzeMistakePatterns = async () => {
    if (!activeSet) return;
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
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
      updateActiveSet({ weakSpotAnalysis: analysis });
      showToast(
        isId ? 'Analisis pola kesalahan selesai.' : 'Error pattern analysis complete.',
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menganalisis kesalahan.',
        'error'
      );
    } finally {
      setIsAnalyzingMistakes(false);
    }
  };

  const handleLaunchWeakSpotDrill = async () => {
    if (!activeSet) return;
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
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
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
      showToast(
        err instanceof Error ? err.message : 'Gagal membangkitkan Weak-Spot Drill.',
        'error'
      );
    } finally {
      setIsGeneratingDrill(false);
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

    updateActiveSet({
      title: nextTitle,
      materials: updatedMaterials,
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
    setSlotModelOverrides((prev) => {
      const next = { ...prev };
      if (modelId.trim()) {
        next[slotIndex] = modelId.trim();
      } else {
        delete next[slotIndex];
      }
      return next;
    });
  };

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

    // Generate initial Smart Study questions automatically from the dossier
    setIsGenerating(true);
    setGenerationTarget('questions');
    try {
      const res = await generateAdaptiveQuestions({
        studySet: newStudySet,
        count: 5,
        likertLevel: 4,
        activeIndicators: newStudySet.enabledIndicators,
        slots: slotsRef.current,
        activeSlotIndex: activeSlotRef.current,
        model: selectedModel,
        slotModelOverrides,
        onSlotsChange: syncSlots,
        onActiveSlotChange: syncActiveSlot,
        onRotationNotice: (msg) => showToast(msg, 'info'),
      });
      updateSetById(newSetId, (prev) => ({
        ...prev,
        questions: [...prev.questions, ...res.questions],
        updatedAt: Date.now(),
      }));
      showToast(
        isId
          ? `Riset berhasil dikonversi! ${res.questions.length} soal Smart Study siap dikerjakan.`
          : `Research converted! ${res.questions.length} Smart Study questions ready.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Study Set dibuat; klik Generate untuk membuat soal.',
        'info'
      );
    } finally {
      setIsGenerating(false);
      setGenerationTarget(null);
    }
  };

  const configuredKeyCount = slots.filter((s) => s.apiKey.trim().length > 0).length;

  const unresolvedMistakeCount = (activeSet?.mistakes || []).filter((m) => !m.resolved).length;

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'home', label: 'Home', icon: <Home className="w-[18px] h-[18px]" /> },
    { id: 'materials', label: 'Materials', icon: <FileText className="w-[18px] h-[18px]" /> },
    { id: 'smart_study', label: 'Smart Study', icon: <Sparkles className="w-[18px] h-[18px]" /> },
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
    if (!slot.apiKey.trim()) return 'bg-[#1D143B] text-slate-500 border-[#2E2252]';
    if (slot.status === 'active')
      return 'bg-[#152B2B] text-[#4ADE80] border-[#4ADE80]/80';
    if (slot.status === 'ready')
      return 'bg-[#231747] text-[#C4A5E8] border-[#614CA3]';
    if (slot.status === 'exhausted')
      return 'bg-amber-500/20 text-amber-300 border-amber-400/70';
    return 'bg-[#2D1426] text-[#F87171] border-[#F87171]/70';
  };

  return (
    <div className="min-h-screen bg-[#0D061F] text-slate-50 flex flex-col">
      {/* Top Bar matching Thea Screenshots */}
      <header className="h-16 bg-[#080315]/95 backdrop-blur-md border-b border-[#211640] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
        {/* Left: Mobile Menu + Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setIsMobileNavOpen((v) => !v)}
            className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-[#181032]"
            aria-label="Toggle navigation"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2 text-white whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <svg
              viewBox="0 0 32 32"
              className="w-7 h-7 text-white shrink-0 transition-transform duration-200 group-hover:scale-105"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M25.5 5.5C18.5 5.5 11.5 10.5 8.5 18.5L13.5 23.5C21.5 20.5 26.5 13.5 26.5 6.5L25.5 5.5Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="M11 21L6.5 25.5M14 14L18 18"
                stroke="#C4A5E8"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M7 7L8 9.5L10.5 10.5L8 11.5L7 14L6 11.5L3.5 10.5L6 9.5L7 7Z"
                fill="#C4A5E8"
              />
            </svg>
            <span className="text-2xl font-display font-bold tracking-tight">Thea</span>
          </button>
        </div>

        {/* Center: 6-Slot Coarena API Key Auto-Rotation Indicator */}
        <button
          type="button"
          onClick={() => setIsApiKeyModalOpen(true)}
          className="hidden md:flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#130A2B] hover:bg-[#1A0F3B] border border-[#2E2252] transition-colors"
          title={
            isId
              ? 'Kelola maks. 6 Coarena API Key & pilih model live'
              : 'Manage up to 6 Coarena API Keys & pick live model'
          }
        >
          <KeyRound className="w-3.5 h-3.5 text-[#C4A5E8] shrink-0" />
          <div className="flex items-center gap-1">
            {slots.map((slot) => (
              <span
                key={slot.slotIndex}
                className={`w-5 h-5 rounded-md border text-[10px] font-mono font-bold flex items-center justify-center tabular-nums transition-colors ${getSlotColor(
                  slot
                )}`}
              >
                {slot.slotIndex}
              </span>
            ))}
          </div>
          <span className="text-xs font-mono text-slate-300 truncate max-w-[140px]">
            {configuredKeyCount > 0 ? selectedModel : isId ? 'Isi API Key' : 'Add Key'}
          </span>
        </button>

        {/* Right: Share + Feedback + Avatar Crown Badge */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsApiKeyModalOpen(true)}
            className="md:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1C123B] border border-[#3B2B6E] text-xs font-mono text-[#C4A5E8]"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {configuredKeyCount}/6
          </button>

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-slate-100 text-[#0D061F] text-xs font-semibold transition-transform active:scale-95 whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Share</span>
          </button>

          <button
            type="button"
            onClick={() => setIsFeedbackModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-slate-100 text-[#0D061F] text-xs font-semibold transition-transform active:scale-95 whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Feedback</span>
          </button>

          {/* Avatar with Crown Level Badge */}
          <button
            type="button"
            onClick={() => setIsDifficultyModalOpen(true)}
            className="relative w-10 h-10 rounded-full bg-[#241848] border-2 border-[#C4A5E8]/60 flex items-center justify-center shrink-0 hover:border-white transition-colors"
            title={`Level ${activeSet?.level ?? 1} · Likert ${activeSet?.likertLevel ?? 3}/6`}
          >
            <svg viewBox="0 0 36 36" className="w-8 h-8" aria-hidden="true">
              <circle cx="18" cy="18" r="16" fill="#E9D8FD" />
              <ellipse cx="14" cy="10" rx="2.5" ry="6" fill="#FFFFFF" />
              <ellipse cx="22" cy="10" rx="2.5" ry="6" fill="#FFFFFF" />
              <circle cx="18" cy="21" r="7.5" fill="#FFFFFF" />
              <circle cx="15.5" cy="20" r="1.2" fill="#2A174D" />
              <circle cx="20.5" cy="20" r="1.2" fill="#2A174D" />
              <ellipse cx="18" cy="22.5" rx="1.5" ry="1" fill="#F472B6" />
            </svg>
            <span className="absolute -top-1.5 -right-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FACC15] text-[#1C1200] text-[10px] font-mono font-extrabold leading-none shadow">
              <Crown className="w-2.5 h-2.5 fill-current" />
              {activeSet?.level ?? 1}
            </span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Left Sidebar Navigation */}
        <aside
          className={`${
            isMobileNavOpen ? 'fixed inset-y-0 left-0 z-40 pt-16 flex' : 'hidden'
          } lg:static lg:flex w-[210px] shrink-0 bg-[#080315] border-r border-[#211640] flex-col justify-between p-4`}
        >
          <div className="space-y-1.5">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setIsMobileNavOpen(false);
                  }}
                  className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors text-left whitespace-nowrap ${
                    active ? 'text-[#E9D8FD]' : 'text-slate-200 hover:text-white hover:bg-[#120A28]'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="sidebarActiveBg"
                      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                      className="absolute inset-0 rounded-xl bg-[#1A0F3B] border border-[#3B2B6E]/60 -z-0"
                    />
                  )}
                  <span className={`relative z-10 ${active ? 'text-[#C4A5E8]' : 'text-slate-300'}`}>
                    {item.icon}
                  </span>
                  <span className="relative z-10 flex-1">{item.label}</span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="relative z-10 text-[10px] font-mono font-bold tabular-nums px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 border border-amber-400/35">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Bottom Sidebar Controls */}
          <div className="space-y-3 pt-4 border-t border-[#211640]">
            <div>
              <span className="block text-[11px] text-slate-400 mb-1">
                {isId ? 'Study Set Aktif' : 'Active Study Set'}
              </span>
              <select
                value={activeSet?.id ?? ''}
                onChange={(e) => {
                  setActiveSetId(e.target.value);
                  setStarCelebration(null);
                }}
                className="w-full rounded-lg bg-[#130A2B] border border-[#2E2252] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#C4A5E8] truncate"
              >
                {studySets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">UI</span>
              <div className="flex items-center p-0.5 rounded-lg bg-[#130A2B] border border-[#2E2252]">
                <button
                  type="button"
                  onClick={() => setUiLang('id')}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                    uiLang === 'id' ? 'bg-[#C4A5E8] text-[#0D061F]' : 'text-slate-300'
                  }`}
                >
                  ID
                </button>
                <button
                  type="button"
                  onClick={() => setUiLang('en')}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                    uiLang === 'en' ? 'bg-[#C4A5E8] text-[#0D061F]' : 'text-slate-300'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content Workspace with Celestial Aura */}
        <main className="flex-1 overflow-y-auto bg-[#0D061F] celestial-aura relative">
          <AnimatePresence mode="wait">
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
                    setStudySets((prev) => {
                      const next = prev.filter((s) => s.id !== id);
                      if (activeSetId === id && next[0]) {
                        setActiveSetId(next[0].id);
                      }
                      return next;
                    });
                  }}
                  onOpenApiKeyModal={() => setIsApiKeyModalOpen(true)}
                />
              )}

              {activeTab === 'materials' && activeSet && (
                <MaterialsView
                  studySet={activeSet}
                  uiLang={uiLang}
                  isGenerating={isGenerating}
                  generationTarget={generationTarget}
                  onUpdateStudySet={updateActiveSet}
                  onOpenProvideModal={() => setIsProvideModalOpen(true)}
                  onGenerateQuestions={() => handleGenerateQuestions(4)}
                  onGenerateStudyGuide={handleGenerateStudyGuide}
                  onGenerateFlashcards={handleGenerateFlashcards}
                />
              )}

              {activeTab === 'smart_study' && activeSet && (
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
                  onRateQuestion={handleRateQuestion}
                  onGenerateMoreQuestions={handleGenerateQuestions}
                  onGenerateStudyGuide={handleGenerateStudyGuide}
                  onDrillChecklistItem={handleDrillChecklistItem}
                  onShuffleQuestions={handleShuffleQuestions}
                  onRestartSmartStudy={handleRestartSmartStudy}
                  onOpenDifficultySettings={() => setIsDifficultyModalOpen(true)}
                  onFeedbackTutorReply={handleFeedbackTutorReply}
                  onDismissCelebration={() => setStarCelebration(null)}
                />
              )}

              {activeTab === 'study_guide' && activeSet && (
                <StudyGuideView
                  studySet={activeSet}
                  uiLang={uiLang}
                  isGenerating={isGenerating && generationTarget === 'guide'}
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
                />
              )}

              {activeTab === 'flashcards' && activeSet && (
                <FlashcardsView
                  studySet={activeSet}
                  uiLang={uiLang}
                  isGenerating={isGenerating && generationTarget === 'flashcards'}
                  onGenerateFlashcards={handleGenerateFlashcards}
                  onUpdateFlashcards={(cards) => updateActiveSet({ flashcards: cards })}
                />
              )}

              {activeTab === 'test' && activeSet && (
                <TestView
                  studySet={activeSet}
                  uiLang={uiLang}
                  slots={slots}
                  activeSlotIndex={activeSlotIndex}
                  selectedModel={selectedModel}
                  slotModelOverrides={slotModelOverrides}
                  availableModels={availableModels}
                  examHistory={examHistory}
                  onSlotsChange={syncSlots}
                  onActiveSlotChange={syncActiveSlot}
                  onRotationNotice={(msg) => showToast(msg, 'info')}
                  onTraceEvent={appendTraceEvent}
                  onLiveThinking={setLiveThinkingText}
                  onSaveExamResult={(session) =>
                    setExamHistory((prev) => [session, ...prev])
                  }
                  onRecordExamMistakes={handleRecordExamMistakes}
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
                  onSlotsChange={setSlots}
                  onOpenApiKeyModal={() => setIsApiKeyModalOpen(true)}
                  onConvertToStudySet={handleConvertResearchToStudySet}
                  onToast={showToast}
                />
              )}
            </motion.div>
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
            onClearTrace={() => {
              setGenerationTrace([]);
              setLiveThinkingText('');
            }}
          />
        </main>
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
          onSlotsChange={setSlots}
          onActiveSlotChange={setActiveSlotIndex}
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
        onSetActiveSlot={handleSetActiveSlot}
        onResetAllExhausted={handleResetAllExhausted}
        onSelectModel={setSelectedModel}
        onUpdateSlotModelOverride={handleUpdateSlotModelOverride}
        onRefreshModels={handleRefreshModels}
      />

      {activeSet && (
        <DifficultySettingsModal
          isOpen={isDifficultyModalOpen}
          onClose={() => setIsDifficultyModalOpen(false)}
          likertLevel={activeSet.likertLevel}
          enabledIndicators={activeSet.enabledIndicators}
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
        />
      )}

      {/* Feedback Log Modal */}
      {isFeedbackModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl max-h-[85vh] overflow-hidden rounded-2xl bg-[#130A2B] border border-[#2E2252] shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#2E2252]">
              <div>
                <h2 className="text-base font-display font-semibold text-white">
                  Coarena Reply Feedback History
                </h2>
                <p className="text-xs text-slate-400">
                  POST https://coarena.ai/api/v1/feedback
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFeedbackModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-5 space-y-2.5">
              {feedbackLogs.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">
                  {isId
                    ? 'Belum ada rating balasan yang dikirim. Gunakan tombol Jempol Hijau/Merah di Smart Study untuk menilai balasan AI.'
                    : 'No reply ratings submitted yet. Use the Thumbs Up/Down buttons in Smart Study.'}
                </p>
              ) : (
                feedbackLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl bg-[#181032] border border-[#2E2252] p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">
                        {log.questionPreview}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                        ID: {log.coarenaRequestId} · Slot {log.slotIndex}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                        log.rating === 'up' ? 'text-[#4ADE80]' : 'text-[#F87171]'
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
                ))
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
            transition={{ duration: 0.18 }}
            className="fixed bottom-[72px] right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl flex items-center justify-between gap-3 bg-[#181032] border-[#C4A5E8]/70 text-white"
          >
            <span
              className={
                toast.type === 'error'
                  ? 'text-[#FCA5A5]'
                  : toast.type === 'success'
                  ? 'text-[#4ADE80]'
                  : 'text-[#E9D8FD]'
              }
            >
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-slate-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

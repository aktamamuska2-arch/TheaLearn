import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ActiveConceptDrillContext,
  AdaptiveInterventionRecommendation,
  ApiKeySlot,
  ChecklistItemStatus,
  FeynmanSession,
  GroundingRequest,
  QuestionItem,
  QuestionLearningContextRequest,
  QuestionSubmissionPayload,
  QuestionUserFlag,
  SlotModelOverrides,
  StudyGuideChecklistItem,
  StudySet,
  TutorMessage,
  UiLanguage,
} from '../types';
import { getQuestionFlagLabel } from '../constants/questionFlags';
import { VARIABILITY_INDICATORS } from '../constants/variability';
import { computeMaterialFingerprint } from '../utils/storage';
import { computeOverallAuditStatus } from '../utils/questionAudit';
import { sanitizeAndLintQuestion } from '../utils/questionLayoutLinter';
import { resolveQuestionKnowledgeContext } from '../utils/knowledgeGraph';
import { isRecoveryContextValidForSet, resolveStudyGuideFocus } from '../utils/learningRecovery';
import {
  computeQuizNavStats,
  getQuestionStatus,
  getQuestionType,
  getQuestionTypeLabel,
  isQuestionAnswered,
  isQuestionCorrect,
} from '../utils/questionHelpers';
import { GlossaryText } from './GlossaryText';
import { RichStudyText } from './RichStudyText';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { Calculus3DVisualPanel } from './Calculus3DVisualPanel';
import { CalculusMiniLabModal } from './CalculusMiniLabModal';
import { ChemistryVisualPanel } from './ChemistryVisualPanel';
import { ChemistryMiniLabModal } from './ChemistryMiniLabModal';
import { MatrixVisualPanel } from './MatrixVisualPanel';
import { EnglishVisualPanel } from './EnglishVisualPanel';
import { EnglishMiniLabModal } from './EnglishMiniLabModal';
import { InteractiveQuestionBody } from './InteractiveQuestionBody';
import { FeynmanCoachPanel } from './FeynmanCoachPanel';
import { QuestionFlagModal } from './QuestionFlagModal';
import { QuizNavigationPanel } from './QuizNavigationPanel';
import { askLearnMoreTutor } from '../services/coarenaService';
import {
  evaluateStudyFoundation,
  getFoundationBlockingMessage,
} from '../utils/studyFoundationGate';
import { isAbortError } from '../utils/abort';
import {
  ArrowLeft,
  Award,
  BookOpen,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Compass,
  FileSearch,
  Flag,
  FlaskConical,
  GraduationCap,
  History,
  Languages,
  Lightbulb,
  Loader2,
  Lock,
  Network,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Shuffle,
  SkipForward,
  Star,
  Target,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';

interface SmartStudyViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  currentIndex: number;
  isGenerating: boolean;
  isBackgroundPrefetching: boolean;
  pendingRemedialCount: number;
  isSideDrawerOpen?: boolean;
  starCelebration: {
    stars: number;
    level: number;
    leveledUp: boolean;
  } | null;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice: (msg: string) => void;
  onSelectIndex: (idx: number) => void;
  onAnswerQuestion: (questionId: string, answer: number | QuestionSubmissionPayload) => void;
  onSkipQuestion?: (questionId: string) => void;
  onRateQuestion: (questionId: string, rating: 'up' | 'down') => Promise<void>;
  onFlagQuestion?: (questionId: string, flag: QuestionUserFlag | null) => Promise<void> | void;
  onGenerateMoreQuestions: (count?: number) => Promise<void>;
  onGenerateStudyGuide: () => Promise<void>;
  onDrillChecklistItem: (item: StudyGuideChecklistItem) => Promise<void>;
  onShuffleQuestions: () => void;
  onRestartSmartStudy: () => void;
  onClearAllQuestions: () => void;
  onClearAndRegenerateQuestions: () => Promise<void>;
  onOpenDifficultySettings: () => void;
  onFeedbackTutorReply: (requestId: string, rating: 'up' | 'down') => Promise<void>;
  onDismissCelebration: () => void;
  onOpenGrounding?: (req: GroundingRequest) => void;
  onOpenQuestionContext?: (req: QuestionLearningContextRequest) => void;
  onOpenStudyGuideSection?: (sectionIndex: number) => void;
  onNavigateToStudyGuideFromQuestion?: (
    question: QuestionItem,
    sectionIndex: number,
    questionIndex: number
  ) => void;
  activeDrillContext?: ActiveConceptDrillContext | null;
  onReturnFromDrill?: () => void;
  onDismissDrillBanner?: () => void;
  onSaveFeynmanSession?: (sessionKey: string, session: FeynmanSession) => void;
  adaptiveRecommendation?: AdaptiveInterventionRecommendation | null;
  onAcceptIntervention?: (rec: AdaptiveInterventionRecommendation) => void;
  onInterventionFeedback?: (
    rec: AdaptiveInterventionRecommendation,
    action: 'skipped' | 'dismissed' | 'alternative_requested'
  ) => void;
}

export const SmartStudyView: React.FC<SmartStudyViewProps> = ({
  studySet,
  uiLang,
  currentIndex,
  isGenerating,
  isBackgroundPrefetching,
  pendingRemedialCount,
  isSideDrawerOpen = false,
  starCelebration,
  slots,
  activeSlotIndex,
  selectedModel,
  slotModelOverrides,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onSelectIndex,
  onAnswerQuestion,
  onSkipQuestion,
  onRateQuestion,
  onGenerateMoreQuestions,
  onGenerateStudyGuide,
  onDrillChecklistItem,
  onShuffleQuestions,
  onRestartSmartStudy,
  onClearAllQuestions,
  onClearAndRegenerateQuestions,
  onOpenDifficultySettings,
  onFeedbackTutorReply,
  onDismissCelebration,
  onOpenGrounding,
  onOpenQuestionContext,
  onOpenStudyGuideSection,
  onNavigateToStudyGuideFromQuestion,
  activeDrillContext,
  onReturnFromDrill,
  onDismissDrillBanner,
  onSaveFeynmanSession,
  onFlagQuestion,
  adaptiveRecommendation,
  onAcceptIntervention,
  onInterventionFeedback,
}) => {
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showFlagModal, setShowFlagModal] = useState(false);
  const [showTutorDrawer, setShowTutorDrawer] = useState(false);
  const [tutorByQuestion, setTutorByQuestion] = useState<Record<string, TutorMessage[]>>({});
  const [tutorInput, setTutorInput] = useState('');
  const [isTutorLoading, setIsTutorLoading] = useState(false);
  const [ratingBusyId, setRatingBusyId] = useState<string | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmHistoryClear, setConfirmHistoryClear] = useState(false);
  const [shuffleSpinCount, setShuffleSpinCount] = useState(0);
  const [showChecklistPanel, setShowChecklistPanel] = useState(false);
  const [selectedChecklistTab, setSelectedChecklistTab] = useState<string>('active');
  const [showChemistryLab, setShowChemistryLab] = useState(false);
  const [showEnglishLab, setShowEnglishLab] = useState(false);
  const [showCalculusLab, setShowCalculusLab] = useState(false);
  const [evidenceUnlockedByQId, setEvidenceUnlockedByQId] = useState<Record<string, boolean>>({});
  const [showFeynmanByQId, setShowFeynmanByQId] = useState<Record<string, boolean>>({});
  const [showDesktopNav, setShowDesktopNav] = useState(true);
  const [showMobileNav, setShowMobileNav] = useState(false);

  const isId = uiLang === 'id';
  const questions = studySet.questions;
  const navStats = useMemo(() => computeQuizNavStats(questions), [questions]);
  const rawActiveQuestion: QuestionItem | undefined = questions[currentIndex];
  const activeQuestion: QuestionItem | undefined = useMemo(
    () => (rawActiveQuestion ? sanitizeAndLintQuestion(rawActiveQuestion).question : undefined),
    [rawActiveQuestion]
  );

  const tutorAbortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      tutorAbortRef.current?.abort();
      tutorAbortRef.current = null;
    };
  }, [studySet.id, activeQuestion?.id]);

  const barBase = studySet.barBaseTarget || 20;
  const barRemedial = studySet.barRemedialAdded || 0;
  const totalInBar = barBase + barRemedial;
  const completedInBar = Math.min(studySet.barCompleted || 0, totalInBar);
  const midpoint = totalInBar / 2;
  const isAcceleratedPhase = completedInBar >= midpoint;

  const currentStarNumber = Math.min(3, (studySet.masteryStars || 0) + 1);
  const checklist = studySet.studyGuide?.checklist || [];
  const currentFingerprint = computeMaterialFingerprint(studySet);
  const isGuideStale =
    Boolean(studySet.studyGuide) &&
    Boolean(studySet.studyGuide?.materialFingerprint) &&
    studySet.studyGuide?.materialFingerprint !== currentFingerprint;
  const activeBarStatuses = studySet.barChecklistStatuses || {};
  const completedStarRecords = studySet.completedStarChecklists || [];
  const foundation = useMemo(() => evaluateStudyFoundation(studySet), [studySet]);
  const effectiveShowDesktopNav = showDesktopNav && !isSideDrawerOpen;
  const hasConfiguredSlotKey = slots.some((s) => s.apiKey.trim().length > 0);
  const canRequestMoreAtEnd =
    currentIndex >= questions.length - 1 &&
    foundation.canGenerateQuestions &&
    hasConfiguredSlotKey;

  const handleNext = async () => {
    if (questions.length === 0) {
      if (foundation.canGenerateQuestions) {
        await onGenerateMoreQuestions(4);
      }
      return;
    }
    if (currentIndex < questions.length - 1) {
      onSelectIndex(currentIndex + 1);
      setShowTutorDrawer(false);
      return;
    }

    if (canRequestMoreAtEnd) {
      await onGenerateMoreQuestions(4);
      setShowTutorDrawer(false);
    } else {
      // Loop smoothly if foundation isn't ready yet or offline/no key
      onSelectIndex(0);
    }
  };

  const handleOpenLearnMore = async () => {
    if (!activeQuestion) return;
    setShowTutorDrawer(true);
    const existing = tutorByQuestion[activeQuestion.id];
    if (!existing || existing.length === 0) {
      const hasKey = slots.some((s) => s.apiKey.trim().length > 0);
      if (!hasKey) return;

      tutorAbortRef.current?.abort();
      const controller = new AbortController();
      tutorAbortRef.current = controller;

      setIsTutorLoading(true);
      try {
        const prompt = isId
          ? 'Jelaskan lebih dalam mengapa jawaban benarnya bekerja dan berikan analogi sederhana agar mudah diingat.'
          : 'Explain in greater depth why the correct answer works and give a memorable analogy.';
        const res = await askLearnMoreTutor({
          studySet,
          question: activeQuestion,
          history: [],
          userPrompt: prompt,
          slots,
          activeSlotIndex,
          model: selectedModel,
          slotModelOverrides,
          signal: controller.signal,
          onSlotsChange,
          onActiveSlotChange,
          onRotationNotice,
        });
        if (controller.signal.aborted) return;
        setTutorByQuestion((prev) => ({
          ...prev,
          [activeQuestion.id]: [
            {
              id: `tm-${Date.now()}`,
              role: 'assistant',
              content: res.reply,
              visualGraph: res.visualGraph,
              calculus3D: res.calculus3D,
              coarenaRequestId: res.requestId,
              rating: null,
              createdAt: Date.now(),
            },
          ],
        }));
      } catch (err) {
        if (isAbortError(err, controller.signal)) return;
        setTutorByQuestion((prev) => ({
          ...prev,
          [activeQuestion.id]: [
            {
              id: `tm-err-${Date.now()}`,
              role: 'assistant',
              content: err instanceof Error ? err.message : 'Gagal memuat penjelasan Tutor AI.',
              createdAt: Date.now(),
            },
          ],
        }));
      } finally {
        if (tutorAbortRef.current === controller) {
          tutorAbortRef.current = null;
          setIsTutorLoading(false);
        }
      }
    }
  };

  const sendTutorPromptText = async (rawText: string) => {
    if (!activeQuestion || !rawText.trim() || isTutorLoading) return;
    const text = rawText.trim();

    tutorAbortRef.current?.abort();
    const controller = new AbortController();
    tutorAbortRef.current = controller;

    const currentHistory = tutorByQuestion[activeQuestion.id] ?? [];
    const userMsg: TutorMessage = {
      id: `tm-u-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };

    const updated = [...currentHistory, userMsg];
    setTutorByQuestion((prev) => ({ ...prev, [activeQuestion.id]: updated }));
    setIsTutorLoading(true);

    try {
      const res = await askLearnMoreTutor({
        studySet,
        question: activeQuestion,
        history: currentHistory,
        userPrompt: text,
        slots,
        activeSlotIndex,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });

      if (controller.signal.aborted) return;

      setTutorByQuestion((prev) => ({
        ...prev,
        [activeQuestion.id]: [
          ...updated,
          {
            id: `tm-a-${Date.now()}`,
            role: 'assistant',
            content: res.reply,
            visualGraph: res.visualGraph,
            calculus3D: res.calculus3D,
            coarenaRequestId: res.requestId,
            rating: null,
            createdAt: Date.now(),
          },
        ],
      }));
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      setTutorByQuestion((prev) => ({
        ...prev,
        [activeQuestion.id]: [
          ...updated,
          {
            id: `tm-err-${Date.now()}`,
            role: 'assistant',
            content: err instanceof Error ? err.message : 'Tutor AI error.',
            createdAt: Date.now(),
          },
        ],
      }));
    } finally {
      if (tutorAbortRef.current === controller) {
        tutorAbortRef.current = null;
        setIsTutorLoading(false);
      }
    }
  };

  const handleSendTutorMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tutorInput.trim() || isTutorLoading) return;
    const text = tutorInput.trim();
    setTutorInput('');
    await sendTutorPromptText(text);
  };

  // Top Level Progress Bar + 3 Stars + Settings Gear (faithful + kinetic)
  const renderLevelHeader = () => {
    const fillScale = Math.max(0.08, Math.min(1, studySet.xpPercent / 100));

    return (
      <div className="border-b border-[#272A30] pb-5 mb-6">
        <div className="max-w-3xl mx-auto flex flex-col items-center gap-2.5 px-4">
          <div className="w-full flex items-center justify-center gap-4">
            {/* Editorial Progress Track */}
            <div className="relative flex-1 max-w-[460px] h-7 rounded-full bg-[#1E2025] overflow-hidden border border-[#272A30]">
              <div
                className="absolute top-0 bottom-0 left-[30%] w-px bg-white/15 z-10 pointer-events-none"
                title={
                  isId
                    ? 'Titik akselerasi: setelah 50% soal selesai (30% bar), progres naik lebih cepat'
                    : 'Acceleration point: after 50% of questions (30% bar), progress accelerates'
                }
              />

              <motion.div
                className="relative h-full w-full origin-left rounded-full bg-[#E8A838]"
                initial={false}
                animate={{ scaleX: fillScale }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              />

              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="text-[11px] font-bold font-mono tabular-nums text-[#F4F3EF] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                  Level {studySet.level}: {studySet.xpPercent}%
                </span>
              </div>
            </div>

            {/* 3 Mastery Stars */}
            <div className="flex items-center gap-1.5 shrink-0" aria-label="Mastery stars">
              {[1, 2, 3].map((star) => {
                const lit = studySet.masteryStars >= star;
                return (
                  <motion.div
                    key={star}
                    animate={lit ? { scale: [1, 1.2, 1] } : { scale: 1 }}
                    transition={{ duration: 0.2 }}
                    className={lit ? 'star-unlocked-bloom' : ''}
                  >
                    <Star
                      className={`w-4 h-4 transition-colors ${
                        lit
                          ? 'text-[#E8A838] fill-[#E8A838]'
                          : 'text-[#343840]'
                      }`}
                    />
                  </motion.div>
                );
              })}
            </div>

            {/* Settings Gear */}
            <button
              type="button"
              onClick={onOpenDifficultySettings}
              className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
              title={
                isId
                  ? 'Pengaturan Likert 1–6 & 10 Indikator Kebervariasian'
                  : 'Likert 1–6 & 10 Variability Indicators'
              }
              aria-label="Difficulty and variability settings"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={isGenerating || !foundation.canGenerateQuestions}
              onClick={() => onGenerateMoreQuestions(4)}
              title={
                foundation.canGenerateQuestions
                  ? undefined
                  : getFoundationBlockingMessage(foundation, uiLang)
              }
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8A838]" />
              ) : foundation.canGenerateQuestions ? (
                <Plus className="w-3.5 h-3.5 text-[#E8A838]" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-[#686B73]" />
              )}
              {isId ? 'Soal AI Baru' : 'New AI Questions'}
            </button>
          </div>

          {/* Quiet Inline Bar Telemetry */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono tabular-nums text-[#94969C]">
            <span>
              {completedInBar}/{totalInBar} {isId ? 'soal di bar ini' : 'questions in bar'}
            </span>
            {barRemedial > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#FBBF24]">
                  +{barRemedial} {isId ? 'soal penguatan' : 'remedial'}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className={isAcceleratedPhase ? 'text-[#34D399]' : 'text-[#E8A838]'}>
              {isAcceleratedPhase
                ? isId
                  ? 'Fase Akselerasi (30%→100%)'
                  : 'Accelerated Phase (30%→100%)'
                : isId
                ? `Menuju titik tengah (${Math.ceil(midpoint)} soal = 30%)`
                : `To midpoint (${Math.ceil(midpoint)} Q = 30%)`}
            </span>
            {(isBackgroundPrefetching || pendingRemedialCount > 0) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[#E8A838]">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  {pendingRemedialCount > 0
                    ? isId
                      ? 'Memparafrase soal salah...'
                      : 'Paraphrasing missed Q...'
                    : isId
                    ? 'Menyiapkan soal berikutnya...'
                    : 'Prefetching next Q...'}
                </span>
              </>
            )}
          </div>

          {/* Study Guide Architect Checklist Tracker */}
          <div className="w-full max-w-3xl pt-1">
            <div className="rounded-xl bg-[#17191C] border border-[#272A30] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <ClipboardList className="w-4 h-4 text-[#E8A838] shrink-0" />
                <span className="font-semibold text-[#F4F3EF]">
                  {isId
                    ? `Bintang ${currentStarNumber}/3 · Checklist Acuan`
                    : `Star ${currentStarNumber}/3 · Material Checklist`}
                </span>
                {checklist.length > 0 ? (
                  (() => {
                    const masteredCount = checklist.filter(
                      (c) => activeBarStatuses[c.id] === 'mastered'
                    ).length;
                    const queuedCount = checklist.filter(
                      (c) => activeBarStatuses[c.id] === 'in_progress'
                    ).length;
                    const reviewCount = checklist.filter(
                      (c) => activeBarStatuses[c.id] === 'needs_review'
                    ).length;
                    return (
                      <span className="text-[11px] font-mono tabular-nums text-[#94969C]">
                        <span className="text-[#34D399] font-semibold">
                          {masteredCount}/{checklist.length}
                        </span>{' '}
                        {isId ? 'tercapai' : 'mastered'}
                        {queuedCount > 0
                          ? ` · ${queuedCount} ${isId ? 'di antrean' : 'queued'}`
                          : ''}
                        {reviewCount > 0
                          ? ` · ${reviewCount} ${isId ? 'perlu ulang' : 'review'}`
                          : ''}
                      </span>
                    );
                  })()
                ) : (
                  <span className="text-[11px] text-[#FBBF24]">
                    {isId
                      ? 'Acuan belum disusun — bangun Knowledge Graph & Study Guide terlebih dahulu'
                      : 'Checklist not built yet — build Knowledge Graph & Study Guide first'}
                  </span>
                )}
                {isGuideStale && (
                  <span className="text-[#FBBF24] text-[11px] font-mono">
                    · {isId ? 'Materi berubah' : 'Materials updated'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(checklist.length === 0 || isGuideStale) && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onGenerateStudyGuide()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#343840] text-[11px] font-medium text-[#F4F3EF] transition-colors disabled:opacity-50"
                  >
                    <BookOpenCheck className="w-3 h-3 text-[#E8A838]" />
                    {isId
                      ? isGuideStale
                        ? 'Perbarui Acuan'
                        : 'Susun Acuan'
                      : isGuideStale
                      ? 'Refresh Guide'
                      : 'Build Guide'}
                  </button>
                )}

                {checklist.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowChecklistPanel((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111214] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-medium text-[#D4D3CE] transition-colors"
                  >
                    {showChecklistPanel ? (
                      <>
                        {isId ? 'Tutup Checklist' : 'Hide Checklist'}
                        <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        {isId ? 'Lihat Checklist' : 'Open Checklist'}
                        <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {showChecklistPanel && checklist.length > 0 && (
              <div className="mt-2 rounded-xl bg-[#17191C] border border-[#272A30] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#272A30] bg-[#0E0F11]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedChecklistTab('active')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        selectedChecklistTab === 'active'
                          ? 'bg-[#E8A838] text-[#111214] font-semibold'
                          : 'bg-[#17191C] text-[#94969C] hover:text-[#F4F3EF]'
                      }`}
                    >
                      {isId
                        ? `Bar Aktif (Lv.${studySet.level} ★${currentStarNumber})`
                        : `Active Bar (Lv.${studySet.level} ★${currentStarNumber})`}
                    </button>
                    {completedStarRecords.map((rec, idx) => {
                      const key = `hist-${idx}`;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedChecklistTab(key)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                            selectedChecklistTab === key
                              ? 'bg-[#E8A838] text-[#111214] font-semibold'
                              : 'bg-[#17191C] text-[#94969C] hover:text-[#F4F3EF]'
                          }`}
                        >
                          Lv.{rec.level} ★{rec.starIndex}
                        </button>
                      );
                    })}
                  </div>

                  {studySet.studyGuide?.architectSlot && (
                    <span className="text-[11px] font-mono text-[#94969C]">
                      {isId
                        ? `Arsitek: Slot ${studySet.studyGuide.architectSlot}`
                        : `Architect: Slot ${studySet.studyGuide.architectSlot}`}
                      {studySet.studyGuide.architectModelId
                        ? ` · ${studySet.studyGuide.architectModelId}`
                        : ''}
                    </span>
                  )}
                </div>

                {(() => {
                  const statusMap: Record<string, ChecklistItemStatus> =
                    selectedChecklistTab === 'active'
                      ? activeBarStatuses
                      : completedStarRecords[Number(selectedChecklistTab.replace('hist-', ''))]
                          ?.statuses || {};

                  return (
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#272A30]">
                      {checklist.map((item) => {
                        const st: ChecklistItemStatus = statusMap[item.id] || 'pending';
                        const badge =
                          st === 'mastered'
                            ? {
                                label: isId ? 'Tercapai' : 'Mastered',
                                cls: 'text-[#34D399]',
                              }
                            : st === 'needs_review'
                            ? {
                                label: isId ? 'Perlu Penguatan' : 'Needs Review',
                                cls: 'text-[#FBBF24]',
                              }
                            : st === 'in_progress'
                            ? {
                                label: isId ? 'Di Antrean' : 'Queued',
                                cls: 'text-[#E8A838]',
                              }
                            : {
                                label: isId ? 'Belum Diuji' : 'Pending',
                                cls: 'text-[#686B73]',
                              };

                        return (
                          <div
                            key={item.id}
                            className="px-4 py-2.5 flex items-start justify-between gap-3 hover:bg-[#1E2025]/50 transition-colors"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                                <span className="text-[#94969C]">{item.sectionTitle}</span>
                                <span className="text-[#686B73]" aria-hidden="true">·</span>
                                <span className={badge.cls}>{badge.label}</span>
                              </div>
                              <p className="text-xs font-medium text-[#F4F3EF] leading-snug">
                                {item.topic}
                              </p>
                              {item.sourceSnippet && (
                                <p className="text-[11px] text-[#94969C] line-clamp-1">
                                  {item.sourceSnippet}
                                </p>
                              )}
                            </div>

                            {selectedChecklistTab === 'active' && (
                              <button
                                type="button"
                                disabled={isGenerating || !foundation.canGenerateQuestions}
                                onClick={() => onDrillChecklistItem(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111214] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-medium text-[#D4D3CE] hover:text-[#F4F3EF] shrink-0 transition-colors disabled:opacity-50"
                                title={
                                  foundation.canGenerateQuestions
                                    ? isId
                                      ? 'Buat soal khusus untuk topik checklist ini'
                                      : 'Generate targeted questions for this checklist item'
                                    : getFoundationBlockingMessage(foundation, uiLang)
                                }
                              >
                                <Play className="w-3 h-3 text-[#E8A838]" />
                                {isId ? 'Uji Topik' : 'Drill'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (!activeQuestion) {
    return (
      <div className="px-6 py-6">
        {renderLevelHeader()}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          className="max-w-2xl mx-auto rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center space-y-5"
        >
          <h3 className="text-xl font-display font-semibold text-[#F4F3EF]">
            {isId ? 'Belum Ada Soal pada Study Set Ini' : 'No Questions Yet in This Study Set'}
          </h3>

          {!foundation.canGenerateQuestions ? (
            <>
              <p className="text-sm text-[#94969C] prose-measure mx-auto leading-relaxed">
                {getFoundationBlockingMessage(foundation, uiLang)}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left max-w-lg mx-auto text-xs">
                <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 flex items-center gap-2">
                  {foundation.kgStatus === 'ready' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
                  ) : (
                    <Network className="w-4 h-4 text-[#E8A838] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-[#F4F3EF]">
                      {isId ? '1. Knowledge Graph' : '1. Knowledge Graph'}
                    </p>
                    <p className="text-[11px] text-[#94969C] truncate">
                      {foundation.kgStatus === 'ready'
                        ? `${foundation.kgNodeCount} konsep`
                        : isId
                        ? 'Belum dibuat / perlu disegarkan'
                        : 'Pending'}
                    </p>
                  </div>
                </div>
                <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 flex items-center gap-2">
                  {foundation.guideStatus === 'ready' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
                  ) : (
                    <BookOpenCheck className="w-4 h-4 text-[#E8A838] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-[#F4F3EF]">
                      {isId ? '2. Study Guide' : '2. Study Guide'}
                    </p>
                    <p className="text-[11px] text-[#94969C] truncate">
                      {foundation.guideStatus === 'ready'
                        ? `${foundation.guideSectionCount} bab`
                        : isId
                        ? 'Belum dibuat / perlu disegarkan'
                        : 'Pending'}
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {foundation.hasSource && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => void onGenerateStudyGuide()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-sm font-semibold transition-colors disabled:opacity-60"
                  >
                    {isGenerating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <BookOpenCheck className="w-4 h-4" />
                    )}
                    {isId
                      ? 'Susun Knowledge Graph & Study Guide'
                      : 'Build Knowledge Graph & Study Guide'}
                  </button>
                )}
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E0F11] border border-[#272A30] text-[#686B73] text-sm font-medium cursor-not-allowed"
                >
                  <Lock className="w-4 h-4" />
                  {isId ? 'Generate Soal AI (Terkunci)' : 'Generate AI Questions (Locked)'}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[#94969C] prose-measure mx-auto leading-relaxed">
                {isId
                  ? `Knowledge Graph & Study Guide sudah siap. Klik tombol di bawah untuk membuat soal dengan tingkat kesulitan Likert ${studySet.likertLevel}/6 dan ${studySet.enabledIndicators.length} indikator kebervariasian.`
                  : `Knowledge Graph & Study Guide are ready. Click below to generate questions at Likert ${studySet.likertLevel}/6 with ${studySet.enabledIndicators.length} variability indicators.`}
              </p>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => onGenerateMoreQuestions(4)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {isGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
                {isGenerating
                  ? isId
                    ? 'AI Sedang Membuat Soal Baru...'
                    : 'AI Is Generating Questions...'
                  : isId
                  ? 'Generate Soal AI Sekarang'
                  : 'Generate AI Questions Now'}
              </button>
            </>
          )}
        </motion.div>
      </div>
    );
  }

  const qType = getQuestionType(activeQuestion);
  const isAnswered = isQuestionAnswered(activeQuestion);
  const isCorrect = isAnswered && isQuestionCorrect(activeQuestion);
  const wasWrong = isAnswered && !isCorrect;

  const appliedIndicatorNames = activeQuestion.activeIndicators
    .map((id) => {
      const found = VARIABILITY_INDICATORS.find((v) => v.id === id);
      return found ? (isId ? found.titleId : found.titleEn).replace(/^\d+\.\s*/, '') : id;
    })
    .slice(0, 4);

  const canOpenContextPanel = Boolean(
    onOpenQuestionContext || (studySet.materials.length > 0 && onOpenGrounding)
  );

  const handleOpenActiveQuestionContext = (includeExplanationKeyword = false) => {
    const sourceQ = rawActiveQuestion || activeQuestion;
    if (!sourceQ) return;
    if (onOpenQuestionContext) {
      onOpenQuestionContext({
        studySetId: studySet.id,
        question: sourceQ,
        questionIndex: currentIndex,
        totalQuestions: questions.length,
        sourceMode: 'smart_study',
      });
      return;
    }
    if (studySet.materials.length > 0 && onOpenGrounding) {
      const kgCtx = resolveQuestionKnowledgeContext(studySet, sourceQ);
      onOpenGrounding({
        title: sourceQ.question.slice(0, 80),
        queryText: sourceQ.question,
        sourceMaterialId: sourceQ.sourceMaterialId,
        sourcePageNumber: sourceQ.sourcePageNumber,
        sourceExcerpt: sourceQ.sourceExcerpt,
        keywords: [
          sourceQ.question,
          ...(sourceQ.coveredChecklistLabels || []),
          ...(includeExplanationKeyword ? sourceQ.explanationBullets.slice(0, 1) : []),
        ],
        ...kgCtx,
      });
    }
  };

  const hasValidDrillBanner = isRecoveryContextValidForSet(activeDrillContext, studySet.id);

  return (
    <div className="px-4 sm:px-8 py-6">
      {renderLevelHeader()}

      {/* Active Contextual Concept Drill Banner */}
      {hasValidDrillBanner && activeDrillContext && (
        <div className="max-w-3xl mx-auto mb-5 rounded-xl bg-[#17191C] border border-[#E8A838]/55 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Target className="w-4 h-4 text-[#E8A838] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F4F3EF] leading-snug">
                {activeDrillContext.isPrerequisite
                  ? isId
                    ? `Sedang melatih prasyarat: ${activeDrillContext.conceptLabel}`
                    : `Practicing prerequisite: ${activeDrillContext.conceptLabel}`
                  : isId
                  ? `Sedang melatih konsep: ${activeDrillContext.conceptLabel}`
                  : `Practicing concept: ${activeDrillContext.conceptLabel}`}
              </p>
              <p className="text-[11px] text-[#94969C] mt-0.5">
                {activeDrillContext.isPrerequisite && activeDrillContext.parentConceptLabel
                  ? isId
                    ? `Mendukung konsep ${activeDrillContext.parentConceptLabel}`
                    : `Supporting concept ${activeDrillContext.parentConceptLabel}`
                  : activeDrillContext.sourceReturn.questionLabel}
                {activeDrillContext.sourceReturn.sourceMode === 'test' &&
                activeDrillContext.sourceReturn.examStatus === 'running'
                  ? isId
                    ? ' · Ujian asal dijeda'
                    : ' · Original exam paused'
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onReturnFromDrill && (
              <button
                type="button"
                onClick={onReturnFromDrill}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#0B0C0E] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>
                  {activeDrillContext.sourceReturn.sourceMode === 'test'
                    ? isId
                      ? 'Kembali ke Ujian'
                      : 'Return to Exam'
                    : isId
                    ? 'Kembali ke Soal Asal'
                    : 'Return to Original Question'}
                </span>
              </button>
            )}
            {onDismissDrillBanner && (
              <button
                type="button"
                onClick={onDismissDrillBanner}
                aria-label={isId ? 'Tutup banner latihan' : 'Dismiss drill banner'}
                className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Star / Level-Up Celebration Banner */}
      <AnimatePresence>
        {starCelebration && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="max-w-3xl mx-auto mb-6 rounded-xl bg-[#17191C] border border-[#E8A838]/60 px-5 py-3.5 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#E8A838]/15 border border-[#E8A838]/40 flex items-center justify-center text-[#E8A838] shrink-0">
                {starCelebration.leveledUp ? (
                  <Award className="w-5 h-5" />
                ) : (
                  <Star className="w-5 h-5 fill-current" />
                )}
              </div>
              <div>
                <p className="text-sm font-display font-bold text-[#F4F3EF]">
                  {starCelebration.leveledUp
                    ? isId
                      ? `Luar Biasa! Naik ke Level ${starCelebration.level}!`
                      : `Level Up! Reached Level ${starCelebration.level}!`
                    : isId
                    ? `Bar Penuh! Bintang ${starCelebration.stars}/3 Menyala!`
                    : `Bar Complete! Star ${starCelebration.stars}/3 Unlocked!`}
                </p>
                <p className="text-xs text-[#94969C]">
                  {isId
                    ? 'Putaran bar 20 soal berikutnya telah dimulai dengan ritme progres adaptif.'
                    : 'Your next 20-question bar cycle is ready.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismissCelebration}
              className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF]"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="max-w-6xl mx-auto">
        {/* Compact Responsive Navigasi Quiz Toggle Bar (auto-collapses desktop sidebar when side drawer opens) */}
        <div
          className={`mb-4 ${
            effectiveShowDesktopNav ? 'lg:hidden' : 'flex flex-col items-end gap-2.5'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (!isSideDrawerOpen && typeof window !== 'undefined' && window.innerWidth >= 1024) {
                setShowDesktopNav(true);
              } else {
                setShowMobileNav((v) => !v);
              }
            }}
            aria-expanded={showMobileNav}
            className="w-full lg:w-auto inline-flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs transition-colors"
          >
            <span className="inline-flex items-center gap-2 font-semibold text-[#F4F3EF]">
              <Compass className="w-4 h-4 text-[#E8A838]" />
              <span>{isId ? 'Navigasi Quiz' : 'Quiz Navigation'}</span>
            </span>
            <span className="inline-flex items-center gap-2 font-mono tabular-nums text-[11px]">
              <span className="text-[#34D399]">{navStats.correct}✓</span>
              <span className="text-[#F87171]">{navStats.wrong}✕</span>
              <span className="text-[#E8A838]">{navStats.skipped}↷</span>
              <span className="text-[#94969C]">{navStats.unanswered}○</span>
              <span className={isSideDrawerOpen ? 'text-[#94969C]' : 'lg:hidden text-[#94969C]'}>
                {showMobileNav ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </span>
          </button>

          {showMobileNav && (
            <div className={isSideDrawerOpen ? 'w-full' : 'w-full lg:hidden'}>
              <QuizNavigationPanel
                questions={questions}
                currentIndex={currentIndex}
                level={studySet.level}
                masteryStars={studySet.masteryStars}
                xpPercent={studySet.xpPercent}
                completedInBar={completedInBar}
                totalInBar={totalInBar}
                barRemedial={barRemedial}
                uiLang={uiLang}
                isGenerating={isGenerating}
                canGenerateQuestions={foundation.canGenerateQuestions}
                onSelectIndex={(idx) => {
                  setShowTutorDrawer(false);
                  onSelectIndex(idx);
                  setShowMobileNav(false);
                }}
                onGenerateMoreQuestions={onGenerateMoreQuestions}
                onClose={() => setShowMobileNav(false)}
              />
            </div>
          )}
        </div>

        <div
          className={
            effectiveShowDesktopNav
              ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-6'
              : 'max-w-4xl mx-auto'
          }
        >
          <div className="min-w-0">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeQuestion.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
            {/* Clean Two-Row Editorial Question Metadata */}
            {(() => {
              const rawAcuan = activeQuestion.coveredChecklistLabels?.[0] || '';
              const cleanAcuan = rawAcuan
                .replace(/\*\*/g, '')
                .replace(/__/g, '')
                .replace(/`+/g, '')
                .replace(
                  /^(?:soal|pertanyaan|latihan|nomor|no\.?)\s*\d*\s*(?:\([^)]*\))?\s*[:.)-]?\s*/i,
                  ''
                )
                .trim();

              const cleanQuestionText = activeQuestion.question
                .replace(/^\[(?:Cadangan Lokal|Local Fallback)\]\s*/i, '')
                .replace(/\*\*/g, '')
                .trim();

              const visibleIndicators = appliedIndicatorNames.slice(0, 2);
              const extraIndicatorCount = Math.max(
                0,
                appliedIndicatorNames.length - visibleIndicators.length
              );

              return (
                <>
                  <div className="space-y-1.5 mb-4">
                    {/* Row 1: Primary Question Identity & Execution Source */}
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums">
                        <span className="text-[#D4D3CE] font-medium">
                          {isId ? 'Soal' : 'Question'} {currentIndex + 1}/{questions.length}
                        </span>
                        <span aria-hidden="true" className="text-[#686B73]">
                          ·
                        </span>
                        <span className="text-[#E8A838] font-semibold">
                          {getQuestionTypeLabel(qType, uiLang)}
                        </span>
                        <span aria-hidden="true" className="text-[#686B73]">
                          ·
                        </span>
                        <span className="text-[#94969C]">
                          Likert {activeQuestion.difficultyLikert}/6
                        </span>
                        {!isAnswered && activeQuestion.isSkipped && (
                          <>
                            <span aria-hidden="true" className="text-[#686B73]">
                              ·
                            </span>
                            <span className="text-[#E8A838]">
                              {isId ? 'Dilewati' : 'Skipped'}
                            </span>
                          </>
                        )}
                        {activeQuestion.isRemedial && (
                          <>
                            <span aria-hidden="true" className="text-[#686B73]">
                              ·
                            </span>
                            <span className="text-[#FBBF24]">
                              {isId ? 'Penguatan Terparafrase' : 'Paraphrased Remedial'}
                            </span>
                          </>
                        )}
                        {activeQuestion.readingSkillTag && (
                          <>
                            <span aria-hidden="true" className="text-[#686B73]">
                              ·
                            </span>
                            <span className="text-[#94969C]">{activeQuestion.readingSkillTag}</span>
                          </>
                        )}
                        {isAnswered && activeQuestion.isTrapQuestion && (
                          <>
                            <span aria-hidden="true" className="text-[#686B73]">
                              ·
                            </span>
                            <span className="text-[#F87171]">
                              {isId ? 'Soal Jebakan (Active Voice)' : 'Trap Question (Active)'}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                        {(() => {
                          const auditStatus = activeQuestion.isLocalFallback
                            ? 'unverified'
                            : computeOverallAuditStatus(activeQuestion.auditSummary);
                          return (
                            <span
                              className={
                                auditStatus === 'pass'
                                  ? 'text-[#34D399]'
                                  : auditStatus === 'rejected'
                                  ? 'text-[#F87171]'
                                  : 'text-[#FBBF24]'
                              }
                            >
                              {auditStatus === 'pass'
                                ? isId
                                  ? 'Terverifikasi Audit'
                                  : 'Audit Passed'
                                : auditStatus === 'rejected'
                                ? isId
                                  ? 'Ditolak Audit'
                                  : 'Audit Rejected'
                                : isId
                                ? 'Belum Terverifikasi'
                                : 'Unverified'}
                            </span>
                          );
                        })()}
                        {(activeQuestion.isLocalFallback || activeQuestion.generatedBySlot) && (
                          <span aria-hidden="true" className="text-[#686B73]">
                            ·
                          </span>
                        )}
                        {activeQuestion.isLocalFallback ? (
                          <span className="text-[#FBBF24]">
                            {isId ? 'Mode Lokal' : 'Local Mode'}
                          </span>
                        ) : activeQuestion.generatedBySlot ? (
                          <span className="text-[#94969C]">
                            Slot {activeQuestion.generatedBySlot}
                            {activeQuestion.modelId ? ` · ${activeQuestion.modelId}` : ''}
                          </span>
                        ) : null}

                        {canOpenContextPanel && (
                          <button
                            type="button"
                            onClick={() => handleOpenActiveQuestionContext(false)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[11px] font-sans font-medium text-[#E8A838] transition-colors"
                            title={
                              isId
                                ? 'Buka konteks belajar, catatan terkait, prasyarat & sumber materi'
                                : 'Open learning context, related notes, prerequisites & source material'
                            }
                          >
                            <FileSearch className="w-3 h-3" />
                            <span>{isId ? 'Cek Materi' : 'Source'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Row 2: Secondary Syllabus Anchor & Variability Indicators */}
                    {(cleanAcuan || visibleIndicators.length > 0) && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#94969C]">
                        {cleanAcuan && (
                          <span className="text-[#34D399]/90 truncate max-w-md">
                            {isId ? 'Acuan: ' : 'Syllabus: '}
                            {cleanAcuan}
                          </span>
                        )}
                        {cleanAcuan && visibleIndicators.length > 0 && (
                          <span aria-hidden="true" className="text-[#686B73]">
                            ·
                          </span>
                        )}
                        {visibleIndicators.length > 0 && (
                          <span className="truncate max-w-lg">
                            {visibleIndicators.join(' · ')}
                            {extraIndicatorCount > 0 ? ` (+${extraIndicatorCount})` : ''}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Active User Flag Banner */}
                  {activeQuestion.userFlag && (
                    <div className="mb-4 rounded-lg bg-[#261214]/75 border border-[#F87171]/45 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-start gap-2 min-w-0">
                        <Flag className="w-3.5 h-3.5 text-[#F87171] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="font-semibold text-[#FCA5A5]">
                            {isId ? 'Diflag Pengguna: ' : 'User Flagged: '}
                            {getQuestionFlagLabel(activeQuestion.userFlag.reason, uiLang)}
                          </span>
                          {activeQuestion.userFlag.note && (
                            <p className="text-[11px] text-[#D4D3CE] mt-0.5 break-words">
                              {activeQuestion.userFlag.note}
                            </p>
                          )}
                        </div>
                      </div>
                      {onFlagQuestion && (
                        <button
                          type="button"
                          onClick={() => setShowFlagModal(true)}
                          className="text-[11px] font-medium text-[#FCA5A5] hover:text-[#F4F3EF] underline underline-offset-2 shrink-0"
                        >
                          {isId ? 'Ubah Flag' : 'Edit Flag'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Question Stem Constrained to 68ch */}
                  <div
                    role="heading"
                    aria-level={2}
                    className="text-xl sm:text-[22px] font-display font-semibold text-[#F4F3EF] leading-snug mb-6 prose-measure"
                  >
                    <GlossaryText text={cleanQuestionText} terms={activeQuestion.glossaryTerms} />
                  </div>
                </>
              );
            })()}

            {activeQuestion.visualGraph && (
              <div className="mb-6">
                <ScientificGraphRenderer
                  spec={activeQuestion.visualGraph}
                  uiLang={uiLang}
                  isAnswered={isAnswered}
                />
              </div>
            )}

            {activeQuestion.calculus3D && (
              <div className="mb-6">
                <Calculus3DVisualPanel
                  spec={activeQuestion.calculus3D}
                  uiLang={uiLang}
                  isAnswered={isAnswered}
                />
              </div>
            )}

            {activeQuestion.chemistryVisual && (
              <div className="mb-6">
                <ChemistryVisualPanel
                  spec={activeQuestion.chemistryVisual}
                  isAnswered={isAnswered}
                  uiLang={uiLang}
                />
              </div>
            )}

            {activeQuestion.matrixVisual && (
              <div className="mb-6">
                <MatrixVisualPanel
                  spec={activeQuestion.matrixVisual}
                  isAnswered={isAnswered}
                  uiLang={uiLang}
                />
              </div>
            )}

            {(activeQuestion.readingPassage ||
              activeQuestion.englishVisual ||
              activeQuestion.errorCorrectionConfig ||
              (activeQuestion.cueWords && activeQuestion.cueWords.length > 0)) && (
              <div className="mb-6">
                <EnglishVisualPanel
                  question={activeQuestion}
                  isAnswered={isAnswered}
                  uiLang={uiLang}
                  evidenceVerified={Boolean(evidenceUnlockedByQId[activeQuestion.id])}
                  onEvidenceVerified={() =>
                    setEvidenceUnlockedByQId((prev) => ({
                      ...prev,
                      [activeQuestion.id]: true,
                    }))
                  }
                />
              </div>
            )}

            {/* Dynamic Interactive Question Body */}
            <div className="mb-6">
              <InteractiveQuestionBody
                question={activeQuestion}
                uiLang={uiLang}
                isAnswered={isAnswered}
                studySetLevel={studySet.level}
                evidenceLocked={
                  !isAnswered &&
                  Boolean(activeQuestion.readingPassage && activeQuestion.readingEvidence?.quote) &&
                  !evidenceUnlockedByQId[activeQuestion.id]
                }
                onSubmit={(payload) => onAnswerQuestion(activeQuestion.id, payload)}
              />
            </div>

            {/* Action Row: Quiet Ghost Controls + Semantic Rating */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <History className="w-3.5 h-3.5 text-[#E8A838]" />
                  Question History
                </button>

                {(studySet.subjectFocus === 'chemistry' || Boolean(activeQuestion.chemistryVisual)) && (
                  <button
                    type="button"
                    onClick={() => setShowChemistryLab(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#E8A838]/45 text-[#E8A838] hover:text-[#F0B954] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    {isId ? 'Lab Simulasi Kimia' : 'Chemistry Mini-Lab'}
                  </button>
                )}

                {(studySet.subjectFocus === 'english' ||
                  Boolean(activeQuestion.readingPassage || activeQuestion.englishVisual)) && (
                  <button
                    type="button"
                    onClick={() => setShowEnglishLab(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#E8A838]/45 text-[#E8A838] hover:text-[#F0B954] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    {isId ? 'Studio Bahasa Inggris' : 'English Lab'}
                  </button>
                )}

                {(studySet.subjectFocus === 'mathematics' ||
                  Boolean(activeQuestion.visualGraph || activeQuestion.calculus3D)) && (
                  <button
                    type="button"
                    onClick={() => setShowCalculusLab(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#60A5FA]/45 text-[#60A5FA] hover:text-[#93C5FD] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {isId ? 'Lab Kalkulus 2D/3D' : '2D/3D Calculus Lab'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={questions.length < 2}
                  onClick={() => {
                    setShuffleSpinCount((c) => c + 1);
                    setShowTutorDrawer(false);
                    setConfirmRestart(false);
                    onShuffleQuestions();
                  }}
                  title={
                    isId
                      ? 'Klik untuk langsung mengacak urutan soal tanpa AI'
                      : 'Click to instantly shuffle question order locally'
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] text-xs font-medium transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <motion.span
                    key={shuffleSpinCount}
                    initial={{ rotate: -180, scale: 0.85 }}
                    animate={{ rotate: 0, scale: 1 }}
                    transition={{ duration: 0.2 }}
                    className="inline-flex"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </motion.span>
                  {isId ? 'Acak Soal' : 'Shuffle'}
                </button>

                {!confirmRestart ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearAll(false);
                      setConfirmRestart(true);
                    }}
                    title={
                      isId
                        ? 'Batalkan sesi Smart Study dan mulai quiz dari awal'
                        : 'Cancel current Smart Study session and restart from question #1'
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#94969C] hover:text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {isId ? 'Mulai Awal' : 'Restart Quiz'}
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#261214] border border-[#F87171]/60 text-xs">
                    <span className="text-[#F4F3EF] font-medium">
                      {isId ? 'Ulang dari #1?' : 'Restart #1?'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmRestart(false);
                        setShowTutorDrawer(false);
                        onRestartSmartStudy();
                      }}
                      className="px-2 py-0.5 rounded bg-[#F87171] hover:bg-[#fb8a8a] text-[#1F0911] font-semibold transition-colors"
                    >
                      {isId ? 'Ya' : 'Yes'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRestart(false)}
                      className="px-2 py-0.5 rounded bg-[#1E2025] hover:bg-[#272A30] text-[#D4D3CE] transition-colors"
                    >
                      {isId ? 'Batal' : 'No'}
                    </button>
                  </div>
                )}

                {!confirmClearAll ? (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => {
                      setConfirmRestart(false);
                      setConfirmClearAll(true);
                    }}
                    title={
                      isId
                        ? 'Hapus seluruh soal yang sudah dibuat dan buat ulang dengan AI'
                        : 'Delete all generated questions and regenerate with AI'
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#261214] border border-[#272A30] hover:border-[#F87171]/50 text-[#94969C] hover:text-[#FCA5A5] text-xs font-medium transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isId ? 'Hapus & Buat Ulang' : 'Clear & Regenerate'}
                  </button>
                ) : (
                  <div className="inline-flex flex-wrap items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1415] border border-[#F87171]/60 text-xs">
                    <span className="text-[#F4F3EF] font-medium">
                      {isId
                        ? `Hapus ${questions.length} soal?`
                        : `Delete all ${questions.length}?`}
                    </span>
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setConfirmClearAll(false);
                        setShowTutorDrawer(false);
                        void onClearAndRegenerateQuestions();
                      }}
                      className="px-2.5 py-0.5 rounded bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold transition-colors disabled:opacity-50"
                    >
                      {isId ? 'Hapus & Buat Ulang AI' : 'Clear & Regenerate AI'}
                    </button>
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setConfirmClearAll(false);
                        setShowTutorDrawer(false);
                        onClearAllQuestions();
                      }}
                      className="px-2 py-0.5 rounded bg-[#F87171] hover:bg-[#fb8a8a] text-[#1F0911] font-semibold transition-colors disabled:opacity-50"
                    >
                      {isId ? 'Hapus Saja' : 'Delete Only'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-2 py-0.5 rounded bg-[#1E2025] hover:bg-[#272A30] text-[#D4D3CE] transition-colors"
                    >
                      {isId ? 'Batal' : 'Cancel'}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {onFlagQuestion && (
                  <button
                    type="button"
                    onClick={() => setShowFlagModal(true)}
                    title={
                      isId
                        ? 'Tandai masalah soal (KaTeX error, jawaban salah, tidak nyambung) & lanjut soal berikutnya'
                        : 'Flag a question issue (broken KaTeX, wrong key, off-topic) & advance'
                    }
                    aria-label={isId ? 'Flag masalah soal' : 'Flag question issue'}
                    className={`h-9 px-3 rounded-lg border inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activeQuestion.userFlag
                        ? 'bg-[#261214] border-[#F87171] text-[#F87171]'
                        : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F87171] hover:border-[#F87171]/60'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>
                      {activeQuestion.userFlag
                        ? isId
                          ? 'Diflag'
                          : 'Flagged'
                        : isId
                        ? 'Flag Soal'
                        : 'Flag Issue'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={ratingBusyId === activeQuestion.id}
                  onClick={async () => {
                    setRatingBusyId(activeQuestion.id);
                    await onRateQuestion(activeQuestion.id, 'up');
                    setRatingBusyId(null);
                  }}
                  title={
                    activeQuestion.coarenaRequestId
                      ? 'Rate reply UP via Coarena /api/v1/feedback'
                      : 'Helpful question'
                  }
                  aria-label="Thumbs up"
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors ${
                    activeQuestion.userRating === 'up'
                      ? 'bg-[#0F211B] border-[#34D399] text-[#34D399]'
                      : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#34D399] hover:border-[#34D399]/60'
                  }`}
                >
                  <ThumbsUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={ratingBusyId === activeQuestion.id}
                  onClick={async () => {
                    setRatingBusyId(activeQuestion.id);
                    await onRateQuestion(activeQuestion.id, 'down');
                    setRatingBusyId(null);
                  }}
                  title={
                    activeQuestion.coarenaRequestId
                      ? 'Rate reply DOWN via Coarena /api/v1/feedback'
                      : 'Needs improvement'
                  }
                  aria-label="Thumbs down"
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors ${
                    activeQuestion.userRating === 'down'
                      ? 'bg-[#261214] border-[#F87171] text-[#F87171]'
                      : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F87171] hover:border-[#F87171]/60'
                  }`}
                >
                  <ThumbsDown className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Action CTA Row: Optional Skip + Primary Next Question */}
            <div className="flex flex-wrap items-center justify-center gap-3 mb-8">
              {!isAnswered && onSkipQuestion && (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    setShowTutorDrawer(false);
                    onSkipQuestion(activeQuestion.id);
                  }}
                  className="px-4 py-2.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[#D4D3CE] hover:text-[#F4F3EF] text-sm font-medium transition-colors disabled:opacity-50 inline-flex items-center gap-2"
                >
                  <SkipForward className="w-4 h-4 text-[#E8A838]" />
                  <span>{isId ? 'Lewati Soal' : 'Skip Question'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={isGenerating}
                onClick={handleNext}
                className="px-6 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center gap-2"
              >
                {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
                {canRequestMoreAtEnd
                  ? isId
                    ? 'Buat 4 Soal Berikutnya (AI)'
                    : 'Generate Next 4 Questions (AI)'
                  : isId
                  ? 'Soal Berikutnya'
                  : 'Next question'}
              </button>
            </div>

            {/* Explanation + Remedial Queue Note + Learn More */}
            <AnimatePresence>
              {isAnswered && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className="prose-measure mx-auto space-y-5 border-t border-[#272A30] pt-6"
                >
                  {wasWrong && (
                    <div className="rounded-lg bg-[#241D0F] border border-[#FBBF24]/40 px-4 py-3 text-xs text-[#FDE68A] flex items-center gap-2.5">
                      <RefreshCw
                        className={`w-3.5 h-3.5 shrink-0 text-[#FBBF24] ${
                          pendingRemedialCount > 0 ? 'animate-spin' : ''
                        }`}
                      />
                      <span>
                        {isId
                          ? 'Jawaban kurang tepat — sistem sedang menyiapkan versi parafrase (dengan variasi angka jika relevan) di akhir bar ini tanpa membuat Anda menunggu.'
                          : 'Missed question — a paraphrased version (with varied numbers if applicable) is being queued at the end of this bar.'}
                      </span>
                    </div>
                  )}

                  {/* Step-by-Step Solution (Cara Penyelesaian) */}
                  {activeQuestion.solutionSteps && activeQuestion.solutionSteps.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-xs font-mono font-semibold uppercase tracking-wider text-[#E8A838]">
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>{isId ? 'Cara Penyelesaian' : 'Step-by-Step Solution'}</span>
                      </div>
                      <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-4 py-3 space-y-2.5">
                        {activeQuestion.solutionSteps.map((step, sIdx) => {
                          const hasPrefix =
                            /^(langkah|step|pasangan|pair|slot)/i.test(step.trim());
                          return (
                            <div key={sIdx} className="text-[14px] text-[#F4F3EF] leading-relaxed">
                              {!hasPrefix && (
                                <span className="font-mono text-xs font-semibold text-[#E8A838] mr-2">
                                  {isId ? 'Langkah' : 'Step'} {sIdx + 1}:
                                </span>
                              )}
                              <GlossaryText text={step} terms={activeQuestion.glossaryTerms} />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Conceptual Takeaways */}
                  <div className="space-y-2">
                    <div className="text-xs font-mono font-semibold uppercase tracking-wider text-[#94969C]">
                      {isId ? 'Penjelasan Konsep' : 'Conceptual Takeaway'}
                    </div>
                    <ul className="space-y-2.5 text-[15px] text-[#D4D3CE] leading-relaxed list-disc pl-5">
                      {activeQuestion.explanationBullets.map((bullet, bIdx) => (
                        <li key={bIdx}>
                          <GlossaryText text={bullet} terms={activeQuestion.glossaryTerms} />
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* P4: Compact Next Best Step recommendation bar */}
                  {adaptiveRecommendation && onAcceptIntervention && (
                    <div className="rounded-lg bg-[#0E0F11] border border-[#E8A838]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-[#E8A838]">
                          {isId ? 'Langkah Berikutnya' : 'Next Step'}
                        </div>
                        <div className="font-semibold text-[#F4F3EF]">
                          {isId ? adaptiveRecommendation.titleId : adaptiveRecommendation.titleEn}
                        </div>
                        <p className="text-[11px] text-[#94969C] line-clamp-2">
                          {isId ? adaptiveRecommendation.reasonId : adaptiveRecommendation.reasonEn}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onAcceptIntervention(adaptiveRecommendation)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold whitespace-nowrap"
                        >
                          {isId
                            ? adaptiveRecommendation.action.labelId
                            : adaptiveRecommendation.action.labelEn}
                        </button>
                        {onInterventionFeedback && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onInterventionFeedback(
                                  adaptiveRecommendation,
                                  'alternative_requested'
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-[#17191C] border border-[#272A30] text-[11px] text-[#D4D3CE] hover:text-[#F4F3EF] whitespace-nowrap"
                            >
                              {isId ? 'Alternatif' : 'Alternative'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onInterventionFeedback(adaptiveRecommendation, 'dismissed')
                              }
                              className="px-2 py-1.5 rounded-lg text-[11px] text-[#94969C] hover:text-[#F4F3EF]"
                              aria-label={isId ? 'Abaikan rekomendasi' : 'Dismiss recommendation'}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {(() => {
                    const sourceQ = rawActiveQuestion || activeQuestion;
                    const kgCtx = resolveQuestionKnowledgeContext(studySet, sourceQ);
                    const validSecIdx = resolveStudyGuideFocus(
                      studySet.studyGuide?.sections,
                      kgCtx.relatedSectionIndex
                    );
                    if (!kgCtx.conceptLabel && validSecIdx === null && !kgCtx.prerequisiteLabels?.length) {
                      return null;
                    }
                    return (
                      <div className="rounded-lg bg-[#0E0F11]/90 border border-[#272A30] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#E8A838] font-semibold">
                            <Network className="w-3.5 h-3.5" />
                            {isId ? 'Konsep KG:' : 'KG Concept:'}
                          </span>
                          {kgCtx.conceptLabel && (
                            <span className="px-2 py-0.5 rounded bg-[#17191C] border border-[#E8A838]/40 text-[#F4F3EF] font-medium">
                              {kgCtx.conceptLabel}
                            </span>
                          )}
                          {kgCtx.prerequisiteLabels && kgCtx.prerequisiteLabels.length > 0 && (
                            <span className="text-[11px] text-[#34D399]">
                              {isId ? 'Prasyarat:' : 'Prereq:'} {kgCtx.prerequisiteLabels.join(' · ')}
                            </span>
                          )}
                        </div>
                        {validSecIdx !== null && (onNavigateToStudyGuideFromQuestion || onOpenStudyGuideSection) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (onNavigateToStudyGuideFromQuestion) {
                                onNavigateToStudyGuideFromQuestion(sourceQ, validSecIdx, currentIndex);
                              } else {
                                onOpenStudyGuideSection?.(validSecIdx);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#34D399]/50 text-[11px] font-medium text-[#34D399] transition-colors"
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>{`Study Guide #${validSecIdx + 1}`}</span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleOpenLearnMore}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[#F4F3EF] text-xs font-semibold transition-colors"
                    >
                      <span>Learn more</span>
                      <Plus className="w-3.5 h-3.5 text-[#E8A838]" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setShowFeynmanByQId((prev) => ({
                          ...prev,
                          [activeQuestion.id]: !prev[activeQuestion.id],
                        }))
                      }
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                        showFeynmanByQId[activeQuestion.id]
                          ? 'bg-[#34D399]/15 border-[#34D399]/60 text-[#34D399]'
                          : 'bg-[#17191C] hover:bg-[#1E2025] border-[#272A30] hover:border-[#34D399]/60 text-[#F4F3EF]'
                      }`}
                    >
                      <GraduationCap className="w-3.5 h-3.5 text-[#34D399]" />
                      <span>{isId ? 'Ajari AI (Mode Feynman)' : 'Teach AI (Feynman Mode)'}</span>
                    </button>

                    {canOpenContextPanel && (
                      <button
                        type="button"
                        onClick={() => handleOpenActiveQuestionContext(true)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[#E8A838] text-xs font-semibold transition-colors"
                      >
                        <FileSearch className="w-3.5 h-3.5" />
                        <span>{isId ? 'Lihat Asal Soal & Materi' : 'Check Source & Context'}</span>
                      </button>
                    )}
                  </div>

                  {showFeynmanByQId[activeQuestion.id] && onSaveFeynmanSession && (
                    <div className="pt-2">
                      <FeynmanCoachPanel
                        studySet={studySet}
                        sessionKey={`smart-q-${activeQuestion.id}`}
                        topicTitle={
                          activeQuestion.coveredChecklistLabels?.[0] ||
                          activeQuestion.question.replace(/\*\*/g, '').slice(0, 90)
                        }
                        conceptContext={`${activeQuestion.question}\n${activeQuestion.explanationBullets.join('\n')}`}
                        sourceMaterialId={activeQuestion.sourceMaterialId}
                        sourcePageNumber={activeQuestion.sourcePageNumber}
                        sourceExcerpt={activeQuestion.sourceExcerpt}
                        uiLang={uiLang}
                        slots={slots}
                        activeSlotIndex={activeSlotIndex}
                        selectedModel={selectedModel}
                        slotModelOverrides={slotModelOverrides}
                        onSlotsChange={onSlotsChange}
                        onActiveSlotChange={onActiveSlotChange}
                        onRotationNotice={onRotationNotice}
                        onSaveSession={onSaveFeynmanSession}
                        onOpenGrounding={
                          onOpenGrounding
                            ? () => {
                                const kgCtx = resolveQuestionKnowledgeContext(studySet, activeQuestion);
                                onOpenGrounding({
                                  title: activeQuestion.question.slice(0, 80),
                                  queryText: activeQuestion.question,
                                  sourceMaterialId: activeQuestion.sourceMaterialId,
                                  sourcePageNumber: activeQuestion.sourcePageNumber,
                                  sourceExcerpt: activeQuestion.sourceExcerpt,
                                  keywords: [
                                    activeQuestion.question,
                                    ...(activeQuestion.coveredChecklistLabels || []),
                                  ],
                                  ...kgCtx,
                                });
                              }
                            : undefined
                        }
                      />
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
              </motion.div>
            </AnimatePresence>
          </div>

          {effectiveShowDesktopNav && (
            <div className="hidden lg:block lg:sticky lg:top-6">
              <QuizNavigationPanel
                questions={questions}
                currentIndex={currentIndex}
                level={studySet.level}
                masteryStars={studySet.masteryStars}
                xpPercent={studySet.xpPercent}
                completedInBar={completedInBar}
                totalInBar={totalInBar}
                barRemedial={barRemedial}
                uiLang={uiLang}
                isGenerating={isGenerating}
                canGenerateQuestions={foundation.canGenerateQuestions}
                onSelectIndex={(idx) => {
                  setShowTutorDrawer(false);
                  onSelectIndex(idx);
                }}
                onGenerateMoreQuestions={onGenerateMoreQuestions}
                onClose={() => setShowDesktopNav(false)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Question History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#272A30]">
              <h3 className="text-base font-display font-semibold text-[#F4F3EF]">
                Question History ({questions.length})
              </h3>
              <div className="flex items-center gap-2">
                {questions.length > 0 && !confirmHistoryClear && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setConfirmHistoryClear(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111214] hover:bg-[#261214] border border-[#272A30] hover:border-[#F87171]/50 text-[#D4D3CE] hover:text-[#FCA5A5] text-xs font-medium transition-colors disabled:opacity-45"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isId ? 'Hapus Semua Soal' : 'Delete All'}
                  </button>
                )}
                {questions.length > 0 && confirmHistoryClear && (
                  <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1E1415] border border-[#F87171]/60 text-xs">
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setConfirmHistoryClear(false);
                        setShowHistoryModal(false);
                        setShowTutorDrawer(false);
                        void onClearAndRegenerateQuestions();
                      }}
                      className="px-2.5 py-0.5 rounded bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold transition-colors"
                    >
                      {isId ? 'Hapus & Buat Ulang AI' : 'Clear & Regenerate AI'}
                    </button>
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setConfirmHistoryClear(false);
                        setShowHistoryModal(false);
                        setShowTutorDrawer(false);
                        onClearAllQuestions();
                      }}
                      className="px-2 py-0.5 rounded bg-[#F87171] hover:bg-[#fb8a8a] text-[#1F0911] font-semibold transition-colors"
                    >
                      {isId ? 'Hapus Saja' : 'Delete Only'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmHistoryClear(false)}
                      className="px-2 py-0.5 rounded bg-[#1E2025] hover:bg-[#272A30] text-[#D4D3CE] transition-colors"
                    >
                      {isId ? 'Batal' : 'Cancel'}
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setConfirmHistoryClear(false);
                    setShowHistoryModal(false);
                  }}
                  className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-4">
              <div className="divide-y divide-[#272A30] border border-[#272A30] rounded-lg bg-[#0E0F11]">
                {questions.map((q, idx) => {
                  const navStatus = getQuestionStatus(q);
                  const qItemType = getQuestionType(q);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        onSelectIndex(idx);
                        setShowHistoryModal(false);
                      }}
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        idx === currentIndex
                          ? 'bg-[#1E2025]'
                          : 'hover:bg-[#17191C]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-mono mb-1">
                        <span className={idx === currentIndex ? 'text-[#E8A838]' : 'text-[#94969C]'}>
                          #{idx + 1} · {getQuestionTypeLabel(qItemType, uiLang)} · L{q.difficultyLikert}/6
                          {q.isRemedial ? ' · Remedial' : ''}
                          {q.userFlag ? (
                            <span className="ml-1.5 text-[#F87171]">
                              · ⚑ {getQuestionFlagLabel(q.userFlag.reason, uiLang)}
                            </span>
                          ) : null}
                        </span>
                        <span
                          className={
                            navStatus === 'correct'
                              ? 'text-[#34D399]'
                              : navStatus === 'wrong'
                              ? 'text-[#F87171]'
                              : navStatus === 'skipped'
                              ? 'text-[#E8A838]'
                              : 'text-[#686B73]'
                          }
                        >
                          {navStatus === 'correct'
                            ? isId
                              ? 'Benar'
                              : 'Correct'
                            : navStatus === 'wrong'
                            ? isId
                              ? 'Salah'
                              : 'Incorrect'
                            : navStatus === 'skipped'
                            ? isId
                              ? 'Dilewati'
                              : 'Skipped'
                            : isId
                            ? 'Belum dijawab'
                            : 'Unanswered'}
                        </span>
                      </div>
                      <div className="text-sm text-[#F4F3EF] line-clamp-2">
                        <RichStudyText text={q.question} inlineOnly />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive AI Tutor Drawer ("Learn more +") */}
      {showTutorDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg h-full bg-[#111214] border-l border-[#272A30] flex flex-col shadow-2xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#272A30] bg-[#0B0C0E]">
              <div>
                <h3 className="text-base font-display font-semibold text-[#F4F3EF]">
                  {isId ? 'Tutor AI Interaktif (Learn More)' : 'Interactive AI Tutor (Learn More)'}
                </h3>
                <div className="text-xs text-[#94969C] truncate max-w-xs">
                  <RichStudyText text={activeQuestion.question} inlineOnly />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTutorDrawer(false)}
                className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#17191C]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {!slots.some((s) => s.apiKey.trim()) && (
                <div className="rounded-xl bg-[#17191C] border border-[#E8A838]/40 p-3.5 text-xs text-[#D4D3CE]">
                  {isId
                    ? 'Masukkan minimal 1 Coarena API key di panel API Keys untuk bercakap langsung dengan Tutor AI.'
                    : 'Add at least 1 Coarena API key in the API Keys panel to chat with the AI Tutor.'}
                </div>
              )}

              {(tutorByQuestion[activeQuestion.id] ?? []).map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl p-4 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#1E2025] border border-[#343840] text-[#F4F3EF] ml-8'
                      : 'bg-[#17191C] border border-[#272A30] text-[#D4D3CE] mr-4'
                  }`}
                >
                  <RichStudyText text={msg.content} className="text-sm" />
                  {msg.visualGraph && (
                    <div className="mt-3">
                      <ScientificGraphRenderer spec={msg.visualGraph} uiLang={uiLang} />
                    </div>
                  )}
                  {msg.calculus3D && (
                    <div className="mt-3">
                      <Calculus3DVisualPanel spec={msg.calculus3D} uiLang={uiLang} />
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.coarenaRequestId && (
                    <div className="mt-3 pt-2 border-t border-[#272A30] flex items-center justify-between text-[11px] text-[#94969C]">
                      <span>Coarena Feedback:</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await onFeedbackTutorReply(msg.coarenaRequestId!, 'up');
                            setTutorByQuestion((prev) => ({
                              ...prev,
                              [activeQuestion.id]: prev[activeQuestion.id].map((m) =>
                                m.id === msg.id ? { ...m, rating: 'up' } : m
                              ),
                            }));
                          }}
                          className={`p-1 rounded ${
                            msg.rating === 'up' ? 'text-[#34D399]' : 'hover:text-[#F4F3EF]'
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onFeedbackTutorReply(msg.coarenaRequestId!, 'down');
                            setTutorByQuestion((prev) => ({
                              ...prev,
                              [activeQuestion.id]: prev[activeQuestion.id].map((m) =>
                                m.id === msg.id ? { ...m, rating: 'down' } : m
                              ),
                            }));
                          }}
                          className={`p-1 rounded ${
                            msg.rating === 'down' ? 'text-[#F87171]' : 'hover:text-[#F4F3EF]'
                          }`}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {isTutorLoading && (
                <div className="flex items-center gap-2 text-xs text-[#E8A838]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isId ? 'Tutor sedang menyusun penjelasan...' : 'Tutor is thinking...'}</span>
                </div>
              )}
            </div>

            <div className="px-4 pt-3 pb-1 border-t border-[#272A30] bg-[#0B0C0E] flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={isTutorLoading}
                onClick={() =>
                  sendTutorPromptText(
                    isId
                      ? 'Buatkan visualisasi grafik / diagram kartesius dalam blok graph-spec untuk menjelaskan konsep soal ini.'
                      : 'Create a visual graph or Cartesian diagram (in a graph-spec block) to illustrate this concept.'
                  )
                }
                className="px-3 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#E8A838] transition-colors disabled:opacity-45"
              >
                {isId ? '+ Buatkan Grafik / Kurva 2D' : '+ Plot 2D Graph / Field'}
              </button>
              <button
                type="button"
                disabled={isTutorLoading}
                onClick={() =>
                  sendTutorPromptText(
                    isId
                      ? 'Buatkan visualisasi 3D WebGL dalam blok calculus-3d (permukaan, benda putar, atau medan vektor 3D) untuk memperjelas konsep soal ini.'
                      : 'Create an interactive 3D calculus visualization (in a calculus-3d block) to illustrate this concept.'
                  )
                }
                className="px-3 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#60A5FA] transition-colors disabled:opacity-45"
              >
                {isId ? '+ Visualisasi Kalkulus 3D' : '+ Plot 3D Calculus'}
              </button>
            </div>

            <form
              onSubmit={handleSendTutorMessage}
              className="px-4 pb-4 pt-2 bg-[#0B0C0E] flex items-center gap-2"
            >
              <input
                type="text"
                value={tutorInput}
                onChange={(e) => setTutorInput(e.target.value)}
                placeholder={
                  isId
                    ? 'Tanyakan hal yang belum jelas dari soal ini...'
                    : 'Ask a follow-up question about this concept...'
                }
                className="flex-1 rounded-lg bg-[#17191C] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!tutorInput.trim() || isTutorLoading}
                className="p-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-40 text-[#111214] transition-colors"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        </div>
      )}

      <ChemistryMiniLabModal
        isOpen={showChemistryLab}
        uiLang={uiLang}
        onClose={() => setShowChemistryLab(false)}
      />

      <EnglishMiniLabModal
        isOpen={showEnglishLab}
        uiLang={uiLang}
        onClose={() => setShowEnglishLab(false)}
      />

      <CalculusMiniLabModal
        isOpen={showCalculusLab}
        uiLang={uiLang}
        onClose={() => setShowCalculusLab(false)}
      />

      <QuestionFlagModal
        isOpen={showFlagModal}
        question={activeQuestion}
        questionNumber={currentIndex + 1}
        uiLang={uiLang}
        mode="smart_study"
        onClose={() => setShowFlagModal(false)}
        onSubmitFlag={async (flag) => {
          setShowFlagModal(false);
          setShowTutorDrawer(false);
          await onFlagQuestion?.(activeQuestion.id, flag);
        }}
        onClearFlag={async () => {
          setShowFlagModal(false);
          await onFlagQuestion?.(activeQuestion.id, null);
        }}
      />
    </div>
  );
};

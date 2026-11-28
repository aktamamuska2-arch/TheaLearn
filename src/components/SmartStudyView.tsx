import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ApiKeySlot,
  ChecklistItemStatus,
  QuestionItem,
  SlotModelOverrides,
  StudyGuideChecklistItem,
  StudySet,
  TutorMessage,
  UiLanguage,
} from '../types';
import { VARIABILITY_INDICATORS } from '../constants/variability';
import { computeMaterialFingerprint } from '../utils/storage';
import { GlossaryText } from './GlossaryText';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { askLearnMoreTutor } from '../services/coarenaService';
import {
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Crown,
  History,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Shuffle,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';

interface SmartStudyViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  currentIndex: number;
  isGenerating: boolean;
  isBackgroundPrefetching: boolean;
  pendingRemedialCount: number;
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
  onAnswerQuestion: (questionId: string, optionIndex: number) => void;
  onRateQuestion: (questionId: string, rating: 'up' | 'down') => Promise<void>;
  onGenerateMoreQuestions: (count?: number) => Promise<void>;
  onGenerateStudyGuide: () => Promise<void>;
  onDrillChecklistItem: (item: StudyGuideChecklistItem) => Promise<void>;
  onShuffleQuestions: () => void;
  onRestartSmartStudy: () => void;
  onOpenDifficultySettings: () => void;
  onFeedbackTutorReply: (requestId: string, rating: 'up' | 'down') => Promise<void>;
  onDismissCelebration: () => void;
}

export const SmartStudyView: React.FC<SmartStudyViewProps> = ({
  studySet,
  uiLang,
  currentIndex,
  isGenerating,
  isBackgroundPrefetching,
  pendingRemedialCount,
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
  onRateQuestion,
  onGenerateMoreQuestions,
  onGenerateStudyGuide,
  onDrillChecklistItem,
  onShuffleQuestions,
  onRestartSmartStudy,
  onOpenDifficultySettings,
  onFeedbackTutorReply,
  onDismissCelebration,
}) => {
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showTutorDrawer, setShowTutorDrawer] = useState(false);
  const [tutorByQuestion, setTutorByQuestion] = useState<Record<string, TutorMessage[]>>({});
  const [tutorInput, setTutorInput] = useState('');
  const [isTutorLoading, setIsTutorLoading] = useState(false);
  const [ratingBusyId, setRatingBusyId] = useState<string | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [shuffleSpinCount, setShuffleSpinCount] = useState(0);
  const [showChecklistPanel, setShowChecklistPanel] = useState(false);
  const [selectedChecklistTab, setSelectedChecklistTab] = useState<string>('active');

  const isId = uiLang === 'id';
  const questions = studySet.questions;
  const activeQuestion: QuestionItem | undefined = questions[currentIndex];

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

  const handleNext = async () => {
    if (questions.length === 0) {
      await onGenerateMoreQuestions(4);
      return;
    }
    if (currentIndex < questions.length - 1) {
      onSelectIndex(currentIndex + 1);
      setShowTutorDrawer(false);
      return;
    }

    const hasKey = slots.some((s) => s.apiKey.trim().length > 0);
    if (hasKey) {
      await onGenerateMoreQuestions(4);
      setShowTutorDrawer(false);
    } else {
      // Loop smoothly if offline/no key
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
          onSlotsChange,
          onActiveSlotChange,
          onRotationNotice,
        });
        setTutorByQuestion((prev) => ({
          ...prev,
          [activeQuestion.id]: [
            {
              id: `tm-${Date.now()}`,
              role: 'assistant',
              content: res.reply,
              visualGraph: res.visualGraph,
              coarenaRequestId: res.requestId,
              rating: null,
              createdAt: Date.now(),
            },
          ],
        }));
      } catch (err) {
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
        setIsTutorLoading(false);
      }
    }
  };

  const sendTutorPromptText = async (rawText: string) => {
    if (!activeQuestion || !rawText.trim() || isTutorLoading) return;
    const text = rawText.trim();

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
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });

      setTutorByQuestion((prev) => ({
        ...prev,
        [activeQuestion.id]: [
          ...updated,
          {
            id: `tm-a-${Date.now()}`,
            role: 'assistant',
            content: res.reply,
            visualGraph: res.visualGraph,
            coarenaRequestId: res.requestId,
            rating: null,
            createdAt: Date.now(),
          },
        ],
      }));
    } catch (err) {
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
      setIsTutorLoading(false);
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
      <div className="border-b border-[#251A47] pb-4 mb-6">
        <div className="max-w-3xl mx-auto flex flex-col items-center gap-2 px-4">
          <div className="w-full flex items-center justify-center gap-4">
            {/* Kinetic Progress Bar */}
            <div className="relative flex-1 max-w-[460px] h-7 rounded-full bg-[#221746] overflow-hidden border border-[#38286B] shadow-inner">
              {/* Midpoint subtle tick at 30% visual mark or 50% marker */}
              <div
                className="absolute top-0 bottom-0 left-[30%] w-px bg-white/15 z-10 pointer-events-none"
                title={
                  isId
                    ? 'Titik akselerasi: setelah 50% soal selesai (30% bar), progres naik lebih cepat'
                    : 'Acceleration point: after 50% of questions (30% bar), progress accelerates'
                }
              />

              <motion.div
                className="relative h-full w-full origin-left rounded-full bg-gradient-to-r from-[#A78BFA] via-[#C4A5E8] to-[#E9D8FD]"
                initial={false}
                animate={{ scaleX: fillScale }}
                transition={{ type: 'spring', stiffness: 180, damping: 24 }}
              >
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent w-1/3 progress-shimmer" />
              </motion.div>

              {/* Centered readable level text overlay */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="text-[11px] font-bold font-mono tabular-nums text-white drop-shadow-[0_1px_2px_rgba(13,6,31,0.9)]">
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
                    animate={lit ? { scale: [1, 1.25, 1] } : { scale: 1 }}
                    transition={{ duration: 0.4 }}
                    className={lit ? 'star-unlocked-bloom' : ''}
                  >
                    <Sparkles
                      className={`w-5 h-5 transition-colors ${
                        lit
                          ? 'text-[#FACC15] fill-[#FACC15]/50'
                          : 'text-[#392B6B]'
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
              className="p-1.5 rounded-lg text-slate-200 hover:text-[#C4A5E8] hover:bg-[#1E1442] transition-colors"
              title={
                isId
                  ? 'Pengaturan Likert 1–6 & 10 Indikator Kebervariasian'
                  : 'Likert 1–6 & 10 Variability Indicators'
              }
              aria-label="Difficulty and variability settings"
            >
              <Settings className="w-5 h-5" />
            </button>

            <button
              type="button"
              disabled={isGenerating}
              onClick={() => onGenerateMoreQuestions(4)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1E1442] hover:bg-[#2A1C5B] border border-[#392B6B] text-xs font-medium text-[#C4A5E8] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              {isId ? 'Soal AI Baru' : 'New AI Questions'}
            </button>
          </div>

          {/* Unboxed Bar Telemetry Line */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
            <span>
              {completedInBar}/{totalInBar} {isId ? 'soal di bar ini' : 'questions in bar'}
            </span>
            {barRemedial > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">
                  +{barRemedial} {isId ? 'soal penguatan' : 'remedial'}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className={isAcceleratedPhase ? 'text-[#4ADE80]' : 'text-[#C4A5E8]'}>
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
                <span className="inline-flex items-center gap-1 text-[#C4A5E8]">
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

          {/* Study Guide Architect Checklist Tracker for Every Bar & Every Star */}
          <div className="w-full max-w-3xl pt-1">
            <div className="rounded-xl bg-[#160E32]/90 border border-[#2E2252] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <ClipboardList className="w-4 h-4 text-[#C4A5E8] shrink-0" />
                <span className="font-semibold text-white">
                  {isId
                    ? `Bintang ${currentStarNumber}/3 · Checklist Acuan Materi`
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
                      <span className="text-[11px] font-mono tabular-nums text-slate-300">
                        <span className="text-[#4ADE80] font-semibold">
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
                  <span className="text-[11px] text-amber-300">
                    {isId
                      ? 'Acuan Study Guide belum disusun (otomatis disusun sebelum buat soal)'
                      : 'Study Guide checklist not built yet'}
                  </span>
                )}
                {isGuideStale && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-mono">
                    {isId ? 'Materi berubah' : 'Materials updated'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(checklist.length === 0 || isGuideStale) && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onGenerateStudyGuide()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#271B4D] hover:bg-[#362669] border border-[#4E3B8A] text-[11px] font-medium text-[#E9D8FD] transition-colors disabled:opacity-50"
                  >
                    <BookOpenCheck className="w-3 h-3" />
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1F1540] hover:bg-[#2B1D57] border border-[#3B2B6E] text-[11px] font-medium text-slate-200 transition-colors"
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
              <div className="mt-2 rounded-xl bg-[#120A2A] border border-[#2E2252] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#251A47] pb-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedChecklistTab('active')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        selectedChecklistTab === 'active'
                          ? 'bg-[#C4A5E8] text-[#0D061F] font-semibold'
                          : 'bg-[#1D143B] text-slate-300 hover:text-white'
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
                              ? 'bg-[#FACC15] text-[#0D061F] font-semibold'
                              : 'bg-[#1D143B] text-slate-300 hover:text-white'
                          }`}
                        >
                          Lv.{rec.level} ★{rec.starIndex}
                        </button>
                      );
                    })}
                  </div>

                  {studySet.studyGuide?.architectSlot && (
                    <span className="text-[10px] font-mono text-slate-400">
                      {isId
                        ? `Agen Arsitek: Slot ${studySet.studyGuide.architectSlot}`
                        : `Architect Agent: Slot ${studySet.studyGuide.architectSlot}`}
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
                    <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                      {checklist.map((item) => {
                        const st: ChecklistItemStatus = statusMap[item.id] || 'pending';
                        const badge =
                          st === 'mastered'
                            ? {
                                label: isId ? 'Tercapai' : 'Mastered',
                                cls: 'bg-[#152B2B] text-[#4ADE80] border-[#4ADE80]/40',
                              }
                            : st === 'needs_review'
                            ? {
                                label: isId ? 'Perlu Penguatan' : 'Needs Review',
                                cls: 'bg-[#2D1426] text-amber-300 border-amber-400/40',
                              }
                            : st === 'in_progress'
                            ? {
                                label: isId ? 'Di Antrean Soal' : 'Queued',
                                cls: 'bg-[#241848] text-[#C4A5E8] border-[#C4A5E8]/40',
                              }
                            : {
                                label: isId ? 'Belum Diuji' : 'Pending',
                                cls: 'bg-[#191135] text-slate-400 border-[#2E2252]',
                              };

                        return (
                          <div
                            key={item.id}
                            className="rounded-lg bg-[#170E34] border border-[#2A1E4D] px-3 py-2 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-mono text-[#C4A5E8]">
                                  {item.sectionTitle}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <p className="text-xs font-medium text-white leading-snug">
                                {item.topic}
                              </p>
                              {item.sourceSnippet && (
                                <p className="text-[11px] text-slate-400 line-clamp-1">
                                  {item.sourceSnippet}
                                </p>
                              )}
                            </div>

                            {selectedChecklistTab === 'active' && (
                              <button
                                type="button"
                                disabled={isGenerating}
                                onClick={() => onDrillChecklistItem(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#24194A] hover:bg-[#342468] border border-[#473580] text-[11px] font-medium text-[#E9D8FD] shrink-0 transition-colors disabled:opacity-50"
                                title={
                                  isId
                                    ? 'Buat soal khusus untuk topik checklist ini'
                                    : 'Generate targeted questions for this checklist item'
                                }
                              >
                                <Play className="w-3 h-3" />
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
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-2xl mx-auto rounded-2xl bg-[#181032]/90 border border-[#2E2252] p-10 text-center space-y-4 shadow-2xl"
        >
          <h3 className="text-xl font-display font-semibold text-white">
            {isId ? 'Belum Ada Soal pada Study Set Ini' : 'No Questions Yet in This Study Set'}
          </h3>
          <p className="text-sm text-slate-300">
            {isId
              ? `Klik tombol di bawah untuk membuat soal otomatis menggunakan Coarena AI dengan tingkat kesulitan Likert ${studySet.likertLevel}/6 dan ${studySet.enabledIndicators.length} indikator kebervariasian.`
              : `Click below to generate adaptive questions via Coarena AI at Likert ${studySet.likertLevel}/6 with ${studySet.enabledIndicators.length} variability indicators.`}
          </p>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onGenerateMoreQuestions(4)}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-sm font-semibold transition-colors disabled:opacity-60"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {isId ? 'Generate Soal AI Sekarang' : 'Generate AI Questions Now'}
          </button>
        </motion.div>
      </div>
    );
  }

  const isAnswered = typeof activeQuestion.userAnswerIndex === 'number';
  const wasWrong = isAnswered && activeQuestion.userAnswerIndex !== activeQuestion.correctIndex;

  const appliedIndicatorNames = activeQuestion.activeIndicators
    .map((id) => {
      const found = VARIABILITY_INDICATORS.find((v) => v.id === id);
      return found ? (isId ? found.titleId : found.titleEn).replace(/^\d+\.\s*/, '') : id;
    })
    .slice(0, 4);

  return (
    <div className="px-4 sm:px-8 py-5">
      {renderLevelHeader()}

      {/* Star / Level-Up Artistic Celebration Banner */}
      <AnimatePresence>
        {starCelebration && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.25 }}
            className="max-w-3xl mx-auto mb-6 rounded-2xl bg-gradient-to-r from-[#281854] via-[#341E6B] to-[#23154B] border border-[#FACC15]/50 px-5 py-3.5 flex items-center justify-between gap-4 shadow-xl"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FACC15]/20 border border-[#FACC15]/50 flex items-center justify-center text-[#FACC15]">
                {starCelebration.leveledUp ? (
                  <Crown className="w-5 h-5 fill-current" />
                ) : (
                  <Sparkles className="w-5 h-5 fill-current" />
                )}
              </div>
              <div>
                <p className="text-sm font-display font-bold text-white">
                  {starCelebration.leveledUp
                    ? isId
                      ? `Luar Biasa! Naik ke Level ${starCelebration.level}!`
                      : `Level Up! Reached Level ${starCelebration.level}!`
                    : isId
                    ? `Bar Penuh! Bintang ${starCelebration.stars}/3 Menyala!`
                    : `Bar Complete! Star ${starCelebration.stars}/3 Unlocked!`}
                </p>
                <p className="text-xs text-slate-300">
                  {isId
                    ? 'Putaran bar 20 soal berikutnya telah dimulai dengan ritme progres adaptif.'
                    : 'Your next 20-question bar cycle is ready.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismissCelebration}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="max-w-4xl mx-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeQuestion.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Unboxed Question Metadata */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-3">
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <span>
                  {isId ? 'Soal' : 'Question'} {currentIndex + 1}/{questions.length}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#C4A5E8]">
                  Likert {activeQuestion.difficultyLikert}/6
                </span>
                {activeQuestion.isRemedial && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300">
                      {isId ? 'Penguatan Terparafrase' : 'Paraphrased Remedial'}
                    </span>
                  </>
                )}
                {appliedIndicatorNames.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans text-slate-400 truncate max-w-md">
                      {appliedIndicatorNames.join(' · ')}
                    </span>
                  </>
                )}
                {activeQuestion.coveredChecklistLabels &&
                  activeQuestion.coveredChecklistLabels.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans text-[#4ADE80] truncate max-w-xs">
                        {isId ? 'Acuan: ' : 'Syllabus: '}
                        {activeQuestion.coveredChecklistLabels[0]}
                      </span>
                    </>
                  )}
              </div>
              {activeQuestion.isLocalFallback ? (
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/35">
                  {isId ? 'Cadangan Lokal' : 'Local Fallback'}
                </span>
              ) : (
                activeQuestion.generatedBySlot && (
                  <span className="font-mono text-[11px] text-slate-400">
                    Coarena Slot {activeQuestion.generatedBySlot}
                    {activeQuestion.modelId ? ` · ${activeQuestion.modelId}` : ''}
                  </span>
                )
              )}
            </div>

            {/* Question Headline */}
            <h2 className="text-xl sm:text-[23px] font-display font-semibold text-white leading-snug mb-6 text-balance">
              <GlossaryText text={activeQuestion.question} terms={activeQuestion.glossaryTerms} />
            </h2>

            {activeQuestion.visualGraph && (
              <div className="mb-6">
                <ScientificGraphRenderer spec={activeQuestion.visualGraph} uiLang={uiLang} />
              </div>
            )}

            {/* 2x2 Interactive Options Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-5">
              {activeQuestion.options.map((opt, idx) => {
                const isCorrect = idx === activeQuestion.correctIndex;
                const isSelected = activeQuestion.userAnswerIndex === idx;

                let cardClasses =
                  'bg-[#1B1238]/95 border-[#2E2252] hover:border-[#7E66C9] hover:bg-[#231847] text-slate-100';
                let badgeClasses = 'bg-[#C4A5E8] text-[#110829]';

                if (isAnswered) {
                  if (isCorrect) {
                    cardClasses =
                      'bg-[#152B2B] border-[#4ADE80] correct-card-glow text-white';
                    badgeClasses = 'bg-[#4ADE80] text-[#071A10]';
                  } else if (isSelected && !isCorrect) {
                    cardClasses = 'bg-[#2D1528] border-[#F87171] text-slate-100';
                    badgeClasses = 'bg-[#F87171] text-[#1F0911]';
                  } else {
                    cardClasses = 'bg-[#170F30] border-[#271C47] text-slate-400 opacity-75';
                    badgeClasses = 'bg-[#C4A5E8]/55 text-[#110829]';
                  }
                }

                return (
                  <motion.button
                    key={idx}
                    type="button"
                    disabled={isAnswered}
                    whileHover={!isAnswered ? { y: -2 } : undefined}
                    whileTap={!isAnswered ? { scale: 0.985 } : undefined}
                    animate={
                      isAnswered && isSelected && !isCorrect
                        ? { x: [0, -6, 6, -4, 4, 0] }
                        : isAnswered && isCorrect
                        ? { scale: [1, 1.015, 1] }
                        : undefined
                    }
                    transition={{ duration: 0.22 }}
                    onClick={() => onAnswerQuestion(activeQuestion.id, idx)}
                    className={`w-full rounded-xl border px-4 py-4 text-left transition-colors duration-150 flex items-center gap-3.5 min-h-[64px] ${cardClasses}`}
                  >
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold font-mono tabular-nums shrink-0 ${badgeClasses}`}
                    >
                      {isAnswered && isCorrect ? (
                        <Check className="w-4 h-4 stroke-[3]" />
                      ) : isAnswered && isSelected && !isCorrect ? (
                        <X className="w-4 h-4 stroke-[3]" />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span className="text-[15px] font-medium leading-snug flex-1">{opt}</span>
                  </motion.button>
                );
              })}
            </div>

            {/* Action Row: Question History + Shuffle + Cancel/Restart + Coarena Thumbs Up / Down */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white hover:bg-slate-100 text-[#0D061F] text-xs font-semibold transition-transform active:scale-95 shadow-sm"
                >
                  <History className="w-3.5 h-3.5" />
                  Question History
                </button>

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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1E1442] hover:bg-[#2A1C5B] border border-[#392B6B] text-[#C4A5E8] text-xs font-semibold transition-all active:scale-95 disabled:opacity-45"
                >
                  <motion.span
                    key={shuffleSpinCount}
                    initial={{ rotate: -180, scale: 0.85 }}
                    animate={{ rotate: 0, scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className="inline-flex"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </motion.span>
                  {isId ? 'Acak Soal' : 'Shuffle'}
                </button>

                {!confirmRestart ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRestart(true)}
                    title={
                      isId
                        ? 'Batalkan sesi Smart Study dan mulai quiz dari awal'
                        : 'Cancel current Smart Study session and restart from question #1'
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#191036] hover:bg-[#28194E] border border-[#352666] text-slate-300 hover:text-white text-xs font-medium transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {isId ? 'Mulai Awal' : 'Restart Quiz'}
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#2A142D] border border-[#F87171]/60 text-xs">
                    <span className="text-slate-200 font-medium">
                      {isId ? 'Ulang dari #1?' : 'Restart #1?'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmRestart(false);
                        setShowTutorDrawer(false);
                        onRestartSmartStudy();
                      }}
                      className="px-2 py-0.5 rounded-full bg-[#F87171] hover:bg-[#fb8a8a] text-[#1F0911] font-semibold transition-colors"
                    >
                      {isId ? 'Ya' : 'Yes'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRestart(false)}
                      className="px-2 py-0.5 rounded-full bg-[#24194A] hover:bg-[#312263] text-slate-200 transition-colors"
                    >
                      {isId ? 'Batal' : 'No'}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5">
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
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform active:scale-90 ${
                    activeQuestion.userRating === 'up'
                      ? 'bg-[#4ADE80] text-[#071A10] ring-2 ring-white'
                      : 'bg-[#7CE374] hover:bg-[#5DD953] text-[#0D210B]'
                  }`}
                >
                  <ThumbsUp className="w-4 h-4 fill-current" />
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
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform active:scale-90 ${
                    activeQuestion.userRating === 'down'
                      ? 'bg-[#F87171] text-[#2B0A0A] ring-2 ring-white'
                      : 'bg-[#F57E74] hover:bg-[#f06559] text-[#2B0A0A]'
                  }`}
                >
                  <ThumbsDown className="w-4 h-4 fill-current" />
                </button>
              </div>
            </div>

            {/* Centered Next Question CTA */}
            <div className="flex justify-center mb-7">
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                disabled={isGenerating}
                onClick={handleNext}
                className="px-6 py-2.5 rounded-full bg-[#C4A5E8] hover:bg-[#d6bcf2] text-[#110829] text-sm font-semibold transition-colors shadow-[0_0_20px_rgba(196,165,232,0.28)] disabled:opacity-60 inline-flex items-center gap-2"
              >
                {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
                Next question
              </motion.button>
            </div>

            {/* Explanation + Remedial Queue Note + Learn More */}
            <AnimatePresence>
              {isAnswered && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22 }}
                  className="max-w-2xl mx-auto space-y-5"
                >
                  {wasWrong && (
                    <div className="rounded-xl bg-[#271538] border border-amber-400/40 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2.5">
                      <RefreshCw
                        className={`w-3.5 h-3.5 shrink-0 ${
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

                  <ul className="space-y-3 text-[15px] text-slate-200 leading-relaxed list-disc pl-5">
                    {activeQuestion.explanationBullets.map((bullet, bIdx) => (
                      <li key={bIdx}>
                        <GlossaryText text={bullet} terms={activeQuestion.glossaryTerms} />
                      </li>
                    ))}
                  </ul>

                  <div className="flex justify-center pt-1">
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.97 }}
                      onClick={handleOpenLearnMore}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white hover:bg-slate-100 text-[#0D061F] text-sm font-semibold transition-colors shadow-md"
                    >
                      Learn more
                      <span className="w-4 h-4 rounded-full bg-[#0D061F] text-white flex items-center justify-center">
                        <Plus className="w-3 h-3 stroke-[3]" />
                      </span>
                    </motion.button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Question History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-2xl bg-[#130A2B] border border-[#2E2252] shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#2E2252]">
              <h3 className="text-base font-display font-semibold text-white">
                Question History ({questions.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-4 space-y-2.5">
              {questions.map((q, idx) => {
                const answered = typeof q.userAnswerIndex === 'number';
                const correct = answered && q.userAnswerIndex === q.correctIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      onSelectIndex(idx);
                      setShowHistoryModal(false);
                    }}
                    className={`w-full text-left rounded-xl p-3.5 border transition-colors ${
                      idx === currentIndex
                        ? 'bg-[#221649] border-[#C4A5E8]'
                        : 'bg-[#181032] border-[#2E2252] hover:border-[#4B3985]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-mono mb-1">
                      <span className="text-[#C4A5E8]">
                        #{idx + 1} · Likert {q.difficultyLikert}/6
                        {q.isRemedial ? ' · Remedial' : ''}
                      </span>
                      <span
                        className={
                          !answered
                            ? 'text-slate-400'
                            : correct
                            ? 'text-[#4ADE80]'
                            : 'text-[#F87171]'
                        }
                      >
                        {!answered
                          ? isId
                            ? 'Belum dijawab'
                            : 'Unanswered'
                          : correct
                          ? isId
                            ? 'Benar'
                            : 'Correct'
                          : isId
                          ? 'Salah'
                          : 'Incorrect'}
                      </span>
                    </div>
                    <p className="text-sm text-white line-clamp-2">{q.question}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Interactive AI Tutor Drawer ("Learn more +") */}
      {showTutorDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-lg h-full bg-[#120929] border-l border-[#2E2252] flex flex-col shadow-2xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#2E2252]">
              <div>
                <h3 className="text-base font-display font-semibold text-white">
                  {isId ? 'Tutor AI Interaktif (Learn More)' : 'Interactive AI Tutor (Learn More)'}
                </h3>
                <p className="text-xs text-slate-400 truncate max-w-xs">
                  {activeQuestion.question}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTutorDrawer(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#1E1442]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {!slots.some((s) => s.apiKey.trim()) && (
                <div className="rounded-xl bg-[#1E1442] border border-[#C4A5E8]/40 p-3.5 text-xs text-slate-200">
                  {isId
                    ? 'Masukkan minimal 1 Coarena API key di panel API Keys untuk bercakap langsung dengan Tutor AI.'
                    : 'Add at least 1 Coarena API key in the API Keys panel to chat with the AI Tutor.'}
                </div>
              )}

              {(tutorByQuestion[activeQuestion.id] ?? []).map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl p-3.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#281C52] text-white ml-8'
                      : 'bg-[#191036] border border-[#2E2252] text-slate-100 mr-4'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                  {msg.visualGraph && (
                    <div className="mt-3">
                      <ScientificGraphRenderer spec={msg.visualGraph} uiLang={uiLang} />
                    </div>
                  )}
                  {msg.role === 'assistant' && msg.coarenaRequestId && (
                    <div className="mt-2.5 pt-2 border-t border-[#2E2252] flex items-center justify-between text-[11px] text-slate-400">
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
                            msg.rating === 'up' ? 'text-[#4ADE80]' : 'hover:text-white'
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
                            msg.rating === 'down' ? 'text-[#F87171]' : 'hover:text-white'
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
                <div className="flex items-center gap-2 text-xs text-[#C4A5E8]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isId ? 'Tutor sedang menyusun penjelasan...' : 'Tutor is thinking...'}</span>
                </div>
              )}
            </div>

            <div className="px-4 pt-3 pb-1 border-t border-[#2E2252] bg-[#0D061F] flex flex-wrap gap-1.5">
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
                className="px-2.5 py-1 rounded-lg bg-[#1B1238] hover:bg-[#271B4D] border border-[#38296B] text-[11px] text-[#C4A5E8] transition-colors disabled:opacity-45"
              >
                {isId ? '+ Buatkan Grafik / Diagram Kartesius' : '+ Plot Graph / Cartesian Plane'}
              </button>
            </div>

            <form
              onSubmit={handleSendTutorMessage}
              className="px-4 pb-4 pt-2 bg-[#0D061F] flex items-center gap-2"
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
                className="flex-1 rounded-xl bg-[#181032] border border-[#2E2252] focus:border-[#C4A5E8] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!tutorInput.trim() || isTutorLoading}
                className="p-2.5 rounded-xl bg-[#C4A5E8] hover:bg-[#d2b8f0] disabled:opacity-40 text-[#0D061F] transition-colors"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
};

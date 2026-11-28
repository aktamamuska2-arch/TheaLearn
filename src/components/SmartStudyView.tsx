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
import { RichStudyText } from './RichStudyText';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { askLearnMoreTutor } from '../services/coarenaService';
import {
  Award,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  History,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Shuffle,
  Star,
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
              disabled={isGenerating}
              onClick={() => onGenerateMoreQuestions(4)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8A838]" />
              ) : (
                <Plus className="w-3.5 h-3.5 text-[#E8A838]" />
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
                      ? 'Acuan belum disusun (otomatis disusun sebelum buat soal)'
                      : 'Checklist not built yet'}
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
                                disabled={isGenerating}
                                onClick={() => onDrillChecklistItem(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111214] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-medium text-[#D4D3CE] hover:text-[#F4F3EF] shrink-0 transition-colors disabled:opacity-50"
                                title={
                                  isId
                                    ? 'Buat soal khusus untuk topik checklist ini'
                                    : 'Generate targeted questions for this checklist item'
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
          className="max-w-2xl mx-auto rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center space-y-4"
        >
          <h3 className="text-xl font-display font-semibold text-[#F4F3EF]">
            {isId ? 'Belum Ada Soal pada Study Set Ini' : 'No Questions Yet in This Study Set'}
          </h3>
          <p className="text-sm text-[#94969C] prose-measure mx-auto leading-relaxed">
            {isId
              ? `Klik tombol di bawah untuk membuat soal otomatis menggunakan Coarena AI dengan tingkat kesulitan Likert ${studySet.likertLevel}/6 dan ${studySet.enabledIndicators.length} indikator kebervariasian.`
              : `Click below to generate adaptive questions via Coarena AI at Likert ${studySet.likertLevel}/6 with ${studySet.enabledIndicators.length} variability indicators.`}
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
    <div className="px-4 sm:px-8 py-6">
      {renderLevelHeader()}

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

      <div className="max-w-4xl mx-auto">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeQuestion.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Quiet Inline Question Metadata */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94969C] mb-3">
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <span className="text-[#D4D3CE]">
                  {isId ? 'Soal' : 'Question'} {currentIndex + 1}/{questions.length}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#E8A838]">
                  Likert {activeQuestion.difficultyLikert}/6
                </span>
                {activeQuestion.isRemedial && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#FBBF24]">
                      {isId ? 'Penguatan Terparafrase' : 'Paraphrased Remedial'}
                    </span>
                  </>
                )}
                {appliedIndicatorNames.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans text-[#94969C] truncate max-w-md">
                      {appliedIndicatorNames.join(' · ')}
                    </span>
                  </>
                )}
                {activeQuestion.coveredChecklistLabels &&
                  activeQuestion.coveredChecklistLabels.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans text-[#34D399] truncate max-w-xs">
                        {isId ? 'Acuan: ' : 'Syllabus: '}
                        {activeQuestion.coveredChecklistLabels[0]}
                      </span>
                    </>
                  )}
              </div>
              {activeQuestion.isLocalFallback ? (
                <span className="font-mono text-[11px] text-[#FBBF24]">
                  {isId ? 'Cadangan Lokal' : 'Local Fallback'}
                </span>
              ) : (
                activeQuestion.generatedBySlot && (
                  <span className="font-mono text-[11px] text-[#94969C]">
                    Slot {activeQuestion.generatedBySlot}
                    {activeQuestion.modelId ? ` · ${activeQuestion.modelId}` : ''}
                  </span>
                )
              )}
            </div>

            {/* Question Stem Constrained to 68ch */}
            <div
              role="heading"
              aria-level={2}
              className="text-xl sm:text-[22px] font-display font-semibold text-[#F4F3EF] leading-snug mb-6 prose-measure"
            >
              <GlossaryText text={activeQuestion.question} terms={activeQuestion.glossaryTerms} />
            </div>

            {activeQuestion.visualGraph && (
              <div className="mb-6">
                <ScientificGraphRenderer spec={activeQuestion.visualGraph} uiLang={uiLang} />
              </div>
            )}

            {/* 2x2 Interactive Options Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-6">
              {activeQuestion.options.map((opt, idx) => {
                const isCorrect = idx === activeQuestion.correctIndex;
                const isSelected = activeQuestion.userAnswerIndex === idx;

                let cardClasses =
                  'bg-[#17191C] border-[#272A30] hover:border-[#E8A838]/70 hover:bg-[#1E2025] text-[#F4F3EF]';
                let badgeClasses = 'bg-[#23262C] text-[#F4F3EF]';

                if (isAnswered) {
                  if (isCorrect) {
                    cardClasses =
                      'bg-[#0F211B] border-[#34D399] correct-card-glow text-[#F4F3EF]';
                    badgeClasses = 'bg-[#34D399] text-[#071A10]';
                  } else if (isSelected && !isCorrect) {
                    cardClasses = 'bg-[#261214] border-[#F87171] text-[#F4F3EF]';
                    badgeClasses = 'bg-[#F87171] text-[#1F0911]';
                  } else {
                    cardClasses = 'bg-[#141619] border-[#22252A] text-[#686B73] opacity-75';
                    badgeClasses = 'bg-[#1E2025] text-[#686B73]';
                  }
                }

                return (
                  <motion.button
                    key={idx}
                    type="button"
                    disabled={isAnswered}
                    whileHover={!isAnswered ? { y: -1 } : undefined}
                    whileTap={!isAnswered ? { scale: 0.99 } : undefined}
                    animate={
                      isAnswered && isSelected && !isCorrect
                        ? { x: [0, -5, 5, -3, 3, 0] }
                        : isAnswered && isCorrect
                        ? { scale: [1, 1.01, 1] }
                        : undefined
                    }
                    transition={{ duration: 0.18 }}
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
                    <span className="text-[15px] font-medium leading-snug flex-1">
                      <RichStudyText text={opt} inlineOnly />
                    </span>
                  </motion.button>
                );
              })}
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
                    onClick={() => setConfirmRestart(true)}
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
              </div>

              <div className="flex items-center gap-2">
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

            {/* Single Centered Primary CTA */}
            <div className="flex justify-center mb-8">
              <button
                type="button"
                disabled={isGenerating}
                onClick={handleNext}
                className="px-6 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center gap-2"
              >
                {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
                Next question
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

                  <ul className="space-y-3 text-[15px] text-[#D4D3CE] leading-relaxed list-disc pl-5">
                    {activeQuestion.explanationBullets.map((bullet, bIdx) => (
                      <li key={bIdx}>
                        <GlossaryText text={bullet} terms={activeQuestion.glossaryTerms} />
                      </li>
                    ))}
                  </ul>

                  <div className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={handleOpenLearnMore}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[#F4F3EF] text-xs font-semibold transition-colors"
                    >
                      <span>Learn more</span>
                      <Plus className="w-3.5 h-3.5 text-[#E8A838]" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Question History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30]">
              <h3 className="text-base font-display font-semibold text-[#F4F3EF]">
                Question History ({questions.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-4">
              <div className="divide-y divide-[#272A30] border border-[#272A30] rounded-lg bg-[#0E0F11]">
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
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        idx === currentIndex
                          ? 'bg-[#1E2025]'
                          : 'hover:bg-[#17191C]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-mono mb-1">
                        <span className={idx === currentIndex ? 'text-[#E8A838]' : 'text-[#94969C]'}>
                          #{idx + 1} · Likert {q.difficultyLikert}/6
                          {q.isRemedial ? ' · Remedial' : ''}
                        </span>
                        <span
                          className={
                            !answered
                              ? 'text-[#686B73]'
                              : correct
                              ? 'text-[#34D399]'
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
                {isId ? '+ Buatkan Grafik / Diagram Kartesius' : '+ Plot Graph / Cartesian Plane'}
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
    </div>
  );
};

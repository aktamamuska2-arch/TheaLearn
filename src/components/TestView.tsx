import React, { useEffect, useRef, useState } from 'react';
import {
  ApiKeySlot,
  CoarenaModel,
  ExamSession,
  GenerationTraceEvent,
  LikertLevel,
  MistakeRecord,
  QuestionItem,
  SlotModelOverrides,
  StudySet,
  UiLanguage,
  VariabilityIndicatorId,
} from '../types';
import {
  getDefaultIndicatorsForLikert,
  LIKERT_LEVELS,
  VARIABILITY_INDICATORS,
} from '../constants/variability';
import { generateAdaptiveQuestions } from '../services/coarenaService';
import { RichStudyText } from './RichStudyText';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import {
  BarChart3,
  Check,
  Clock,
  Flag,
  Loader2,
  Play,
  RotateCcw,
  Trophy,
  X,
} from 'lucide-react';

interface TestViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  slotModelOverrides?: SlotModelOverrides;
  availableModels?: CoarenaModel[];
  examHistory: ExamSession[];
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onLiveThinking?: (text: string) => void;
  onSaveExamResult: (session: ExamSession) => void;
  onRecordExamMistakes?: (mistakes: MistakeRecord[]) => void;
}

export const TestView: React.FC<TestViewProps> = ({
  studySet,
  uiLang,
  slots,
  activeSlotIndex,
  selectedModel,
  slotModelOverrides,
  availableModels,
  examHistory,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onTraceEvent,
  onLiveThinking,
  onSaveExamResult,
  onRecordExamMistakes,
}) => {
  const isId = uiLang === 'id';

  const [questionCount, setQuestionCount] = useState(5);
  const [durationMinutes, setDurationMinutes] = useState(10);
  const [examLikert, setExamLikert] = useState<LikertLevel>(studySet.likertLevel);
  const [examIndicators, setExamIndicators] = useState<VariabilityIndicatorId[]>(
    studySet.enabledIndicators
  );
  const [sourceMode, setSourceMode] = useState<'ai' | 'existing'>(
    slots.some((s) => s.apiKey.trim()) ? 'ai' : 'existing'
  );

  const [session, setSession] = useState<ExamSession | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const finalizedSessionsRef = useRef<Set<string>>(new Set());

  const finalizeCompletedExam = (completed: ExamSession) => {
    if (finalizedSessionsRef.current.has(completed.id)) return;
    finalizedSessionsRef.current.add(completed.id);
    onSaveExamResult(completed);

    if (onRecordExamMistakes) {
      const mistakes: MistakeRecord[] = completed.questions
        .filter((q) => completed.answers[q.id] !== q.correctIndex)
        .map((q) => ({
          id: `mst-test-${completed.id}-${q.id}`,
          question: q,
          userSelectedIndex:
            typeof completed.answers[q.id] === 'number' ? completed.answers[q.id] : -1,
          source: 'test' as const,
          recordedAt: Date.now(),
          resolved: false,
        }));
      if (mistakes.length > 0) {
        onRecordExamMistakes(mistakes);
      }
    }
  };

  // Countdown timer
  useEffect(() => {
    if (!session || session.status !== 'running') return;
    const timer = window.setInterval(() => {
      setSession((prev) => {
        if (!prev || prev.status !== 'running') return prev;
        if (prev.remainingSeconds <= 1) {
          return {
            ...prev,
            remainingSeconds: 0,
            completedAt: Date.now(),
            status: 'completed',
          };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session?.status]);

  useEffect(() => {
    if (session && session.status === 'completed') {
      finalizeCompletedExam(session);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.status, session?.id]);

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleStartExam = async () => {
    setErrorMsg(null);
    setIsStarting(true);

    try {
      let examQuestions: QuestionItem[] = [];

      if (sourceMode === 'ai') {
        const res = await generateAdaptiveQuestions({
          studySet,
          count: questionCount,
          likertLevel: examLikert,
          activeIndicators: examIndicators,
          slots,
          activeSlotIndex,
          model: selectedModel,
          slotModelOverrides,
          availableModels,
          onSlotsChange,
          onActiveSlotChange,
          onRotationNotice,
          onTraceEvent,
          onLiveThinking,
        });
        examQuestions = res.questions;
      } else {
        if (studySet.questions.length === 0) {
          throw new Error(
            isId
              ? 'Study set belum memiliki soal. Pilih mode Generate AI atau tambahkan soal di Smart Study.'
              : 'No questions available in this set. Choose AI generation mode.'
          );
        }
        examQuestions = [...studySet.questions]
          .sort(() => Math.random() - 0.5)
          .slice(0, questionCount);
      }

      const newSession: ExamSession = {
        id: `exam-${Date.now()}`,
        studySetId: studySet.id,
        title: `${studySet.title} · Exam`,
        likertLevel: examLikert,
        activeIndicators: examIndicators,
        durationSeconds: durationMinutes * 60,
        remainingSeconds: durationMinutes * 60,
        startedAt: Date.now(),
        questions: examQuestions,
        answers: {},
        flaggedIds: [],
        status: 'running',
      };

      setSession(newSession);
      setActiveIdx(0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulai ujian.');
    } finally {
      setIsStarting(false);
    }
  };

  const handleSubmitExam = () => {
    if (!session) return;
    const completed: ExamSession = {
      ...session,
      completedAt: Date.now(),
      status: 'completed',
    };
    setSession(completed);
    finalizeCompletedExam(completed);
  };

  // CONFIG VIEW
  if (!session) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-10 space-y-8">
        <div className="border-b border-[#272A30] pb-5">
          <h1 className="text-2xl font-display font-bold tracking-tight text-[#F4F3EF]">
            {isId ? 'Mode Ujian & Analitik Skor' : 'Timed Exam Mode & Score Analytics'}
          </h1>
          <p className="text-xs text-[#94969C] mt-1">
            {studySet.title} ·{' '}
            {isId
              ? 'Atur durasi waktu, jumlah soal, skala Likert 1–6, dan 10 indikator kebervariasian.'
              : 'Configure timer, question count, Likert 1–6 difficulty, and 10 variability indicators.'}
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-[#261214] border border-[#F87171]/40 px-4 py-3 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}

        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#D4D3CE] mb-2">
                {isId ? 'Jumlah Soal' : 'Question Count'}
              </label>
              <select
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 text-sm text-[#F4F3EF] font-mono focus:outline-none focus:border-[#E8A838]"
              >
                {[3, 5, 10, 15, 20].map((n) => (
                  <option key={n} value={n}>
                    {n} {isId ? 'Soal' : 'Questions'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#D4D3CE] mb-2">
                {isId ? 'Batas Waktu (Menit)' : 'Time Limit (Minutes)'}
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 text-sm text-[#F4F3EF] font-mono focus:outline-none focus:border-[#E8A838]"
              >
                {[5, 10, 15, 30, 45].map((m) => (
                  <option key={m} value={m}>
                    {m} {isId ? 'Menit' : 'Minutes'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#D4D3CE] mb-2">
                {isId ? 'Sumber Soal Ujian' : 'Question Source'}
              </label>
              <select
                value={sourceMode}
                onChange={(e) => setSourceMode(e.target.value as 'ai' | 'existing')}
                className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 text-sm text-[#F4F3EF] focus:outline-none focus:border-[#E8A838]"
              >
                <option value="ai">
                  {isId ? 'Generate Soal Baru (Coarena AI)' : 'Generate Fresh AI Questions'}
                </option>
                <option value="existing">
                  {isId
                    ? `Bank Soal Set Ini (${studySet.questions.length})`
                    : `Existing Set Questions (${studySet.questions.length})`}
                </option>
              </select>
            </div>
          </div>

          {/* Likert Difficulty */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#D4D3CE]">
                {isId ? 'Target Kesulitan Ujian (Likert 1–6)' : 'Exam Difficulty (Likert 1–6)'}
              </span>
              <span className="font-mono text-[#E8A838] tabular-nums">
                {examIndicators.length}/10 {isId ? 'indikator kebervariasian' : 'indicators'}
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {LIKERT_LEVELS.map((l) => (
                <button
                  key={l.level}
                  type="button"
                  onClick={() => {
                    setExamLikert(l.level);
                    setExamIndicators(getDefaultIndicatorsForLikert(l.level));
                  }}
                  className={`py-2 px-3 rounded-lg border text-center transition-colors ${
                    examLikert === l.level
                      ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF] font-semibold'
                      : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:border-[#3E424B] hover:text-[#F4F3EF]'
                  }`}
                >
                  <span className="block font-mono text-sm text-[#E8A838]">{l.level}</span>
                  <span className="block text-[11px] truncate">
                    {(isId ? l.labelId : l.labelEn).replace(/^\d+\s*·\s*/, '')}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isStarting}
              onClick={handleStartExam}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isStarting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              {isId ? 'Mulai Ujian Sekarang' : 'Start Exam Now'}
            </button>
          </div>
        </div>

        {/* Recent Exam History */}
        {examHistory.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-sm font-display font-semibold text-[#F4F3EF]">
              {isId ? 'Riwayat Ujian Terakhir' : 'Recent Exam Results'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {examHistory.slice(0, 4).map((ex) => {
                const total = ex.questions.length;
                const correct = ex.questions.filter(
                  (q) => ex.answers[q.id] === q.correctIndex
                ).length;
                const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
                return (
                  <div
                    key={ex.id}
                    className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F4F3EF] truncate">{ex.title}</p>
                      <p className="text-xs text-[#94969C] font-mono tabular-nums mt-0.5">
                        Likert {ex.likertLevel}/6 · {correct}/{total} {isId ? 'benar' : 'correct'}
                      </p>
                    </div>
                    <span className="text-lg font-mono font-bold tabular-nums text-[#E8A838] shrink-0">
                      {pct}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // RUNNING VIEW
  if (session.status === 'running') {
    const q = session.questions[activeIdx];
    const answeredCount = Object.keys(session.answers).length;
    const isFlagged = session.flaggedIds.includes(q.id);

    return (
      <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        {/* Top Timer & Progress */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#17191C] border border-[#272A30] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="text-sm font-display font-semibold text-[#F4F3EF]">
              {session.title}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#94969C]">
              {answeredCount}/{session.questions.length} {isId ? 'terjawab' : 'answered'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg font-mono text-sm font-bold tabular-nums border ${
                session.remainingSeconds < 60
                  ? 'bg-[#261214] border-[#F87171] text-[#F87171]'
                  : 'bg-[#0E0F11] border-[#272A30] text-[#E8A838]'
              }`}
            >
              <Clock className="w-4 h-4" />
              {formatTime(session.remainingSeconds)}
            </div>
            <button
              type="button"
              onClick={handleSubmitExam}
              className="px-4 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {isId ? 'Selesaikan Ujian' : 'Submit Exam'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
          {/* Question Area */}
          <div className="lg:col-span-3 rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-5">
            <div className="flex items-center justify-between text-xs text-[#94969C] font-mono">
              <span>
                {isId ? 'Soal' : 'Question'} {activeIdx + 1} / {session.questions.length} · Likert{' '}
                {q.difficultyLikert}/6
              </span>
              <button
                type="button"
                onClick={() =>
                  setSession((prev) =>
                    prev
                      ? {
                          ...prev,
                          flaggedIds: prev.flaggedIds.includes(q.id)
                            ? prev.flaggedIds.filter((id) => id !== q.id)
                            : [...prev.flaggedIds, q.id],
                        }
                      : prev
                  )
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors ${
                  isFlagged
                    ? 'bg-[#241D0F] border-[#FBBF24]/70 text-[#FBBF24]'
                    : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                {isFlagged ? (isId ? 'Ditandai' : 'Flagged') : isId ? 'Tandai' : 'Flag'}
              </button>
            </div>

            <div
              role="heading"
              aria-level={2}
              className="text-lg sm:text-xl font-display font-semibold text-[#F4F3EF] leading-snug prose-measure"
            >
              <RichStudyText text={q.question} terms={q.glossaryTerms} />
            </div>

            {q.visualGraph && (
              <ScientificGraphRenderer spec={q.visualGraph} uiLang={uiLang} />
            )}

            <div className="space-y-2.5">
              {q.options.map((opt, oIdx) => {
                const selected = session.answers[q.id] === oIdx;
                return (
                  <button
                    key={oIdx}
                    type="button"
                    onClick={() =>
                      setSession((prev) =>
                        prev
                          ? { ...prev, answers: { ...prev.answers, [q.id]: oIdx } }
                          : prev
                      )
                    }
                    className={`w-full rounded-xl border px-4 py-3.5 text-left flex items-center gap-3.5 transition-colors ${
                      selected
                        ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                        : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#3E424B]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                        selected
                          ? 'bg-[#E8A838] text-[#111214]'
                          : 'bg-[#1E2025] text-[#94969C]'
                      }`}
                    >
                      {oIdx + 1}
                    </span>
                    <span className="text-sm font-medium flex-1">
                      <RichStudyText text={opt} inlineOnly />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={activeIdx === 0}
                onClick={() => setActiveIdx((i) => i - 1)}
                className="px-4 py-2 rounded-lg bg-[#0E0F11] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] disabled:opacity-40 transition-colors"
              >
                {isId ? 'Sebelumnya' : 'Previous'}
              </button>
              <button
                type="button"
                disabled={activeIdx >= session.questions.length - 1}
                onClick={() => setActiveIdx((i) => i + 1)}
                className="px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold disabled:opacity-40 transition-colors"
              >
                {isId ? 'Berikutnya' : 'Next'}
              </button>
            </div>
          </div>

          {/* Navigator */}
          <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
            <h3 className="text-xs font-display font-semibold text-[#D4D3CE]">
              {isId ? 'Navigasi Soal' : 'Question Map'}
            </h3>
            <div className="grid grid-cols-5 gap-2">
              {session.questions.map((item, idx) => {
                const answered = typeof session.answers[item.id] === 'number';
                const flagged = session.flaggedIds.includes(item.id);
                const current = idx === activeIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={`h-9 rounded-lg font-mono text-xs font-semibold tabular-nums border transition-colors ${
                      current
                        ? 'border-[#E8A838] bg-[#1E2025] text-[#F4F3EF]'
                        : flagged
                        ? 'border-[#FBBF24]/70 bg-[#241D0F] text-[#FBBF24]'
                        : answered
                        ? 'border-[#34D399]/50 bg-[#0F211B] text-[#34D399]'
                        : 'border-[#272A30] bg-[#0E0F11] text-[#686B73]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // COMPLETED ANALYTICS VIEW
  const total = session.questions.length;
  const correctCount = session.questions.filter(
    (q) => session.answers[q.id] === q.correctIndex
  ).length;
  const scorePct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
  const spentSec = Math.max(
    1,
    session.durationSeconds - session.remainingSeconds
  );

  // Analytics per Variability Indicator
  const indicatorStats = VARIABILITY_INDICATORS.map((ind) => {
    const matching = session.questions.filter((q) =>
      q.activeIndicators.includes(ind.id)
    );
    const hit = matching.filter(
      (q) => session.answers[q.id] === q.correctIndex
    ).length;
    return {
      ind,
      total: matching.length,
      hit,
      pct: matching.length > 0 ? Math.round((hit / matching.length) * 100) : null,
    };
  }).filter((row) => row.total > 0);

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-8">
      <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-lg bg-[#0E0F11] border border-[#272A30] flex items-center justify-center text-[#E8A838]">
            <Trophy className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-display font-bold tracking-tight text-[#F4F3EF]">
              {isId ? 'Hasil & Analitik Ujian' : 'Exam Results & Analytics'}
            </h1>
            <p className="text-xs text-[#94969C] font-mono tabular-nums mt-1">
              {correctCount}/{total} {isId ? 'Benar' : 'Correct'} · {isId ? 'Waktu:' : 'Time:'}{' '}
              {formatTime(spentSec)} · Likert {session.likertLevel}/6
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <span className="block text-3xl font-mono font-bold tabular-nums text-[#34D399]">
              {scorePct}%
            </span>
            <span className="text-xs text-[#94969C]">
              {isId ? 'Skor Akhir' : 'Final Score'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSession(null)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isId ? 'Ujian Baru' : 'New Exam'}
          </button>
        </div>
      </div>

      {/* Variability Indicator Breakdown (flat hairline-divided rows) */}
      {indicatorStats.length > 0 && (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#272A30] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#E8A838]" />
            <h2 className="text-sm font-display font-semibold text-[#F4F3EF]">
              {isId
                ? 'Akurasi per Indikator Kebervariasian'
                : 'Accuracy by Variability Indicator'}
            </h2>
          </div>
          <div className="divide-y divide-[#272A30]">
            {indicatorStats.map(({ ind, total: t, hit, pct }) => (
              <div key={ind.id} className="px-6 py-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#D4D3CE] truncate">
                    {isId ? ind.titleId : ind.titleEn}
                  </span>
                  <span className="font-mono tabular-nums text-[#E8A838] shrink-0">
                    {hit}/{t} ({pct}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#0E0F11] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#E8A838]"
                    style={{ width: `${pct ?? 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Question Review */}
      <div className="space-y-4">
        <h2 className="text-sm font-display font-semibold text-[#F4F3EF]">
          {isId ? 'Pembahasan Soal' : 'Answer Review'}
        </h2>
        <div className="space-y-3">
          {session.questions.map((q, idx) => {
            const userAns = session.answers[q.id];
            const isCorrect = userAns === q.correctIndex;
            return (
              <div
                key={q.id}
                className={`rounded-xl border p-5 space-y-2.5 ${
                  isCorrect
                    ? 'bg-[#0F211B]/60 border-[#34D399]/40'
                    : 'bg-[#261214]/60 border-[#F87171]/40'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#94969C]">
                    #{idx + 1} · Likert {q.difficultyLikert}/6
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      isCorrect ? 'text-[#34D399]' : 'text-[#F87171]'
                    }`}
                  >
                    {isCorrect ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                    {isCorrect ? (isId ? 'Benar' : 'Correct') : isId ? 'Salah' : 'Incorrect'}
                  </span>
                </div>
                <div className="text-sm font-semibold text-[#F4F3EF] prose-measure">
                  <RichStudyText text={q.question} terms={q.glossaryTerms} />
                </div>
                {q.visualGraph && (
                  <ScientificGraphRenderer spec={q.visualGraph} uiLang={uiLang} />
                )}
                <div className="text-xs text-[#D4D3CE] flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <strong>{isId ? 'Jawaban Anda:' : 'Your Answer:'}</strong>
                  <span>
                    {typeof userAns === 'number' ? (
                      <RichStudyText text={q.options[userAns]} inlineOnly />
                    ) : isId ? (
                      '(Kosong)'
                    ) : (
                      '(Skipped)'
                    )}
                  </span>
                  <span aria-hidden="true">·</span>
                  <strong className="text-[#34D399]">
                    {isId ? 'Kunci:' : 'Correct:'}
                  </strong>
                  <span className="text-[#34D399] font-medium">
                    <RichStudyText text={q.options[q.correctIndex]} inlineOnly />
                  </span>
                </div>
                {q.explanationBullets.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-[#D4D3CE] space-y-1.5 pt-1 prose-measure">
                    {q.explanationBullets.map((b, bIdx) => (
                      <li key={bIdx}>
                        <RichStudyText text={b} terms={q.glossaryTerms} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

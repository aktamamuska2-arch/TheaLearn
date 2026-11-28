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
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import {
  Check,
  Clock,
  Flag,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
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
      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        <div className="border-b border-[#2E2252] pb-5">
          <h1 className="text-2xl font-display font-bold text-white">
            {isId ? 'Mode Ujian & Analitik Skor' : 'Timed Exam Mode & Score Analytics'}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {studySet.title} ·{' '}
            {isId
              ? 'Atur durasi waktu, jumlah soal, skala Likert 1–6, dan 10 indikator kebervariasian.'
              : 'Configure timer, question count, Likert 1–6 difficulty, and 10 variability indicators.'}
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-[#2D1426] border border-[#F87171]/40 px-4 py-3 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}

        <div className="rounded-2xl bg-[#181032] border border-[#2E2252] p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-2">
                {isId ? 'Jumlah Soal' : 'Question Count'}
              </label>
              <select
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full rounded-xl bg-[#0D061F] border border-[#2E2252] px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-[#C4A5E8]"
              >
                {[3, 5, 10, 15, 20].map((n) => (
                  <option key={n} value={n}>
                    {n} {isId ? 'Soal' : 'Questions'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-2">
                {isId ? 'Batas Waktu (Menit)' : 'Time Limit (Minutes)'}
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full rounded-xl bg-[#0D061F] border border-[#2E2252] px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-[#C4A5E8]"
              >
                {[5, 10, 15, 30, 45].map((m) => (
                  <option key={m} value={m}>
                    {m} {isId ? 'Menit' : 'Minutes'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-2">
                {isId ? 'Sumber Soal Ujian' : 'Question Source'}
              </label>
              <select
                value={sourceMode}
                onChange={(e) => setSourceMode(e.target.value as 'ai' | 'existing')}
                className="w-full rounded-xl bg-[#0D061F] border border-[#2E2252] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#C4A5E8]"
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
              <span className="font-medium text-slate-300">
                {isId ? 'Target Kesulitan Ujian (Likert 1–6)' : 'Exam Difficulty (Likert 1–6)'}
              </span>
              <span className="font-mono text-[#C4A5E8]">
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
                  className={`py-2 px-3 rounded-xl border text-center transition-colors ${
                    examLikert === l.level
                      ? 'bg-[#2C1E57] border-[#C4A5E8] text-white font-semibold'
                      : 'bg-[#120929] border-[#2E2252] text-slate-300 hover:border-[#4B3985]'
                  }`}
                >
                  <span className="block font-mono text-sm text-[#C4A5E8]">{l.level}</span>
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
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-sm font-semibold transition-colors disabled:opacity-60"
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
            <h2 className="text-sm font-display font-semibold text-slate-200">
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
                    className="rounded-xl bg-[#150D2D] border border-[#2E2252] p-4 flex items-center justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{ex.title}</p>
                      <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                        Likert {ex.likertLevel}/6 · {correct}/{total} {isId ? 'benar' : 'correct'}
                      </p>
                    </div>
                    <span className="text-lg font-mono font-bold tabular-nums text-[#C4A5E8]">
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
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        {/* Top Timer & Progress */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#181032] border border-[#2E2252] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="text-sm font-display font-semibold text-white">
              {session.title}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {answeredCount}/{session.questions.length} {isId ? 'terjawab' : 'answered'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full font-mono text-sm font-bold tabular-nums border ${
                session.remainingSeconds < 60
                  ? 'bg-[#2D1426] border-[#F87171] text-[#FCA5A5]'
                  : 'bg-[#120929] border-[#392B6B] text-[#C4A5E8]'
              }`}
            >
              <Clock className="w-4 h-4" />
              {formatTime(session.remainingSeconds)}
            </div>
            <button
              type="button"
              onClick={handleSubmitExam}
              className="px-4 py-1.5 rounded-full bg-white text-[#0D061F] hover:bg-slate-100 text-xs font-semibold transition-colors"
            >
              {isId ? 'Selesaikan Ujian' : 'Submit Exam'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
          {/* Question Area */}
          <div className="lg:col-span-3 rounded-2xl bg-[#160E31] border border-[#2E2252] p-6 space-y-5">
            <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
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
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'border-[#2E2252] text-slate-400 hover:text-white'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                {isFlagged ? (isId ? 'Ditandai' : 'Flagged') : isId ? 'Tandai' : 'Flag'}
              </button>
            </div>

            <h2 className="text-lg sm:text-xl font-display font-semibold text-white leading-snug">
              {q.question}
            </h2>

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
                        ? 'bg-[#281C52] border-[#C4A5E8] text-white'
                        : 'bg-[#1D133B] border-[#2E2252] text-slate-200 hover:border-[#4D3B88]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                        selected
                          ? 'bg-[#C4A5E8] text-[#0D061F]'
                          : 'bg-[#2C2054] text-slate-300'
                      }`}
                    >
                      {oIdx + 1}
                    </span>
                    <span className="text-sm font-medium">{opt}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={activeIdx === 0}
                onClick={() => setActiveIdx((i) => i - 1)}
                className="px-4 py-2 rounded-full bg-[#24194A] text-xs font-medium text-white disabled:opacity-40"
              >
                {isId ? 'Sebelumnya' : 'Previous'}
              </button>
              <button
                type="button"
                disabled={activeIdx >= session.questions.length - 1}
                onClick={() => setActiveIdx((i) => i + 1)}
                className="px-4 py-2 rounded-full bg-[#C4A5E8] text-[#0D061F] text-xs font-semibold disabled:opacity-40"
              >
                {isId ? 'Berikutnya' : 'Next'}
              </button>
            </div>
          </div>

          {/* Navigator */}
          <div className="rounded-2xl bg-[#160E31] border border-[#2E2252] p-4 space-y-3">
            <h3 className="text-xs font-display font-semibold text-slate-300">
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
                        ? 'border-[#C4A5E8] bg-[#2D1F5E] text-white'
                        : flagged
                        ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                        : answered
                        ? 'border-[#4ADE80]/50 bg-[#152B2B] text-[#4ADE80]'
                        : 'border-[#2E2252] bg-[#120929] text-slate-400'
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
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      <div className="rounded-2xl bg-[#181032] border border-[#2E2252] p-6 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#271B4D] border border-[#C4A5E8]/40 flex items-center justify-center text-[#C4A5E8]">
            <Trophy className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-2xl font-display font-bold text-white">
              {isId ? 'Hasil & Analitik Ujian' : 'Exam Results & Analytics'}
            </h1>
            <p className="text-xs text-slate-400 font-mono tabular-nums mt-1">
              {correctCount}/{total} {isId ? 'Benar' : 'Correct'} · {isId ? 'Waktu:' : 'Time:'}{' '}
              {formatTime(spentSec)} · Likert {session.likertLevel}/6
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <span className="block text-3xl font-mono font-bold tabular-nums text-[#4ADE80]">
              {scorePct}%
            </span>
            <span className="text-xs text-slate-400">
              {isId ? 'Skor Akhir' : 'Final Score'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSession(null)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#C4A5E8] text-[#0D061F] text-xs font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isId ? 'Ujian Baru' : 'New Exam'}
          </button>
        </div>
      </div>

      {/* Variability Indicator Breakdown */}
      {indicatorStats.length > 0 && (
        <div className="rounded-2xl bg-[#150D2D] border border-[#2E2252] p-6 space-y-4">
          <h2 className="text-sm font-display font-semibold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#C4A5E8]" />
            {isId
              ? 'Akurasi per Indikator Kebervariasian'
              : 'Accuracy by Variability Indicator'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {indicatorStats.map(({ ind, total: t, hit, pct }) => (
              <div
                key={ind.id}
                className="rounded-xl bg-[#1B1238] border border-[#2E2252] p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-100 truncate">
                    {isId ? ind.titleId : ind.titleEn}
                  </span>
                  <span className="font-mono tabular-nums text-[#C4A5E8] shrink-0">
                    {hit}/{t} ({pct}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#0D061F] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#C4A5E8]"
                    style={{ width: `${pct ?? 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Question Review */}
      <div className="space-y-3">
        <h2 className="text-sm font-display font-semibold text-white">
          {isId ? 'Pembahasan Soal' : 'Answer Review'}
        </h2>
        {session.questions.map((q, idx) => {
          const userAns = session.answers[q.id];
          const isCorrect = userAns === q.correctIndex;
          return (
            <div
              key={q.id}
              className={`rounded-2xl border p-5 space-y-2.5 ${
                isCorrect
                  ? 'bg-[#122223] border-[#4ADE80]/40'
                  : 'bg-[#231122] border-[#F87171]/40'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300">
                  #{idx + 1} · Likert {q.difficultyLikert}/6
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    isCorrect ? 'text-[#4ADE80]' : 'text-[#F87171]'
                  }`}
                >
                  {isCorrect ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                  {isCorrect ? (isId ? 'Benar' : 'Correct') : isId ? 'Salah' : 'Incorrect'}
                </span>
              </div>
              <p className="text-sm font-semibold text-white">{q.question}</p>
              {q.visualGraph && (
                <ScientificGraphRenderer spec={q.visualGraph} uiLang={uiLang} />
              )}
              <p className="text-xs text-slate-300">
                <strong>{isId ? 'Jawaban Anda:' : 'Your Answer:'}</strong>{' '}
                {typeof userAns === 'number' ? q.options[userAns] : isId ? '(Kosong)' : '(Skipped)'}
                {' · '}
                <strong className="text-[#4ADE80]">
                  {isId ? 'Kunci:' : 'Correct:'} {q.options[q.correctIndex]}
                </strong>
              </p>
              {q.explanationBullets.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-slate-300 space-y-1 pt-1">
                  {q.explanationBullets.map((b, bIdx) => (
                    <li key={bIdx}>{b}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiKeySlot,
  CoarenaModel,
  ExamSession,
  FeedbackLogEntry,
  GenerationTraceEvent,
  GroundingRequest,
  LikertLevel,
  MistakeRecord,
  QuestionItem,
  QuestionLearningContextRequest,
  QuestionSubmissionPayload,
  QuestionUserFlag,
  SlotModelOverrides,
  StudySet,
  TestRestoreFocus,
  UiLanguage,
  VariabilityIndicatorId,
} from '../types';
import { getQuestionFlagLabel } from '../constants/questionFlags';
import {
  getDefaultIndicatorsForLikert,
  LIKERT_LEVELS,
  VARIABILITY_INDICATORS,
} from '../constants/variability';
import {
  evaluateExamAnswer,
  formatCorrectAnswerSummary,
  formatUserAnswerSummary,
  getQuestionTypeLabel,
  isExamAnswerComplete,
  normalizeExamAnswer,
} from '../utils/questionHelpers';
import { sanitizeAndLintQuestion } from '../utils/questionLayoutLinter';
import { computeOverallAuditStatus } from '../utils/questionAudit';
import { resolveQuestionKnowledgeContext } from '../utils/knowledgeGraph';
import { resolveReturnQuestionIndex } from '../utils/learningRecovery';
import { generateAdaptiveQuestions } from '../services/coarenaService';
import {
  evaluateStudyFoundation,
  getFoundationBlockingMessage,
} from '../utils/studyFoundationGate';
import { isAbortError } from '../utils/abort';
import { SlotMutateFn } from '../utils/slotState';
import { inferMisconceptionTagsForMistake } from '../constants/misconceptions';
import { InteractiveQuestionBody } from './InteractiveQuestionBody';
import { RichStudyText } from './RichStudyText';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { Calculus3DVisualPanel } from './Calculus3DVisualPanel';
import { ChemistryVisualPanel } from './ChemistryVisualPanel';
import { MatrixVisualPanel } from './MatrixVisualPanel';
import { EnglishVisualPanel } from './EnglishVisualPanel';
import { QuestionFlagModal } from './QuestionFlagModal';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Clock,
  FileSearch,
  Flag,
  Lightbulb,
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
  feedbackLogs?: FeedbackLogEntry[];
  onBuildFoundation?: () => void;
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onSlotMutate?: SlotMutateFn;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice: (msg: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
  onLiveThinking?: (text: string) => void;
  onSaveExamResult: (session: ExamSession) => void;
  onRecordExamMistakes?: (mistakes: MistakeRecord[]) => void;
  onSyncQuestionFlag?: (questionId: string, flag: QuestionUserFlag | null) => void;
  onOpenGrounding?: (req: GroundingRequest) => void;
  isActiveTab?: boolean;
  onOpenQuestionContext?: (req: QuestionLearningContextRequest) => void;
  restoreFocus?: TestRestoreFocus | null;
  onConsumedRestoreFocus?: () => void;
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
  feedbackLogs,
  onBuildFoundation,
  onSlotsChange,
  onSlotMutate,
  onActiveSlotChange,
  onRotationNotice,
  onTraceEvent,
  onLiveThinking,
  onSaveExamResult,
  onRecordExamMistakes,
  onSyncQuestionFlag,
  onOpenGrounding,
  isActiveTab = true,
  onOpenQuestionContext,
  restoreFocus,
  onConsumedRestoreFocus,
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
  const [expectedTotalCount, setExpectedTotalCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showFlagModal, setShowFlagModal] = useState(false);
  const [highlightedReviewQId, setHighlightedReviewQId] = useState<string | null>(null);
  const finalizedSessionsRef = useRef<Set<string>>(new Set());
  const examGenAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      examGenAbortRef.current?.abort();
      examGenAbortRef.current = null;
    };
  }, [studySet.id]);

  const sanitizedSessionQuestions = useMemo(
    () => (session ? session.questions.map((item) => sanitizeAndLintQuestion(item).question) : []),
    [session]
  );

  const finalizeCompletedExam = (completed: ExamSession) => {
    if (finalizedSessionsRef.current.has(completed.id)) return;
    finalizedSessionsRef.current.add(completed.id);
    onSaveExamResult(completed);

    if (onRecordExamMistakes) {
      const mistakes: MistakeRecord[] = completed.questions
        .filter((q) => !evaluateExamAnswer(q, completed.answers[q.id]))
        .map((q) => {
          const userAns = completed.answers[q.id];
          const payload = normalizeExamAnswer(q, userAns);
          const userAnsSummary = formatUserAnswerSummary(q, uiLang, payload);
          const chosenIdx =
            typeof userAns === 'number'
              ? userAns
              : (payload?.singleIndex ?? -1);
          return {
            id: `mst-test-${completed.id}-${q.id}`,
            question: q,
            userSelectedIndex: chosenIdx,
            userAnswerSummary: userAnsSummary,
            correctAnswerSummary: formatCorrectAnswerSummary(q, uiLang),
            source: 'test' as const,
            recordedAt: Date.now(),
            resolved: false,
            misconceptionTags: inferMisconceptionTagsForMistake({
              question: q,
              chosenIndex: chosenIdx,
              userAnswerSummary: userAnsSummary,
            }),
          };
        });
      if (mistakes.length > 0) {
        onRecordExamMistakes(mistakes);
      }
    }
  };

  // Countdown timer (automatically pauses while user temporarily visits Study Guide or a drill)
  useEffect(() => {
    if (!session || session.status !== 'running' || !isActiveTab) return;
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
  }, [session?.status, isActiveTab]);

  // Restore exact exam question or completed review card after returning from learning recovery
  useEffect(() => {
    if (!restoreFocus || !session || !isActiveTab) return;
    if (restoreFocus.examSessionId && session.id !== restoreFocus.examSessionId) {
      onConsumedRestoreFocus?.();
      return;
    }
    let rafId = 0;
    let scrollTimer = 0;
    let clearHighlightTimer = 0;
    if (session.status === 'running') {
      const nextIdx = resolveReturnQuestionIndex(session.questions, restoreFocus);
      setActiveIdx(nextIdx);
    } else if (session.status === 'completed') {
      setHighlightedReviewQId(restoreFocus.questionId);
      const scrollToCard = () => {
        const el = document.getElementById(`exam-review-q-${restoreFocus.questionId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      rafId = window.requestAnimationFrame(scrollToCard);
      scrollTimer = window.setTimeout(scrollToCard, 120);
      clearHighlightTimer = window.setTimeout(() => {
        setHighlightedReviewQId((prev) => (prev === restoreFocus.questionId ? null : prev));
      }, 2800);
    }
    onConsumedRestoreFocus?.();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (scrollTimer) window.clearTimeout(scrollTimer);
      if (clearHighlightTimer) window.clearTimeout(clearHighlightTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreFocus?.nonce, isActiveTab, session?.id, session?.status]);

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

  const foundation = useMemo(() => evaluateStudyFoundation(studySet), [studySet]);

  const handleStartExam = async () => {
    if (sourceMode === 'ai' && !foundation.canGenerateQuestions) {
      setErrorMsg(getFoundationBlockingMessage(foundation, uiLang));
      return;
    }

    examGenAbortRef.current?.abort();
    const controller = new AbortController();
    examGenAbortRef.current = controller;

    setErrorMsg(null);
    setIsStarting(true);

    try {
      if (sourceMode === 'ai') {
        setExpectedTotalCount(questionCount);
        const sessionId = `exam-${Date.now()}`;
        let sessionStarted = false;

        const res = await generateAdaptiveQuestions({
          studySet,
          count: questionCount,
          likertLevel: examLikert,
          activeIndicators: examIndicators,
          feedbackLogs,
          activityKind: 'exam',
          slots,
          activeSlotIndex,
          model: selectedModel,
          slotModelOverrides,
          availableModels,
          signal: controller.signal,
          onSlotMutate,
          onSlotsChange,
          onActiveSlotChange,
          onRotationNotice,
          onTraceEvent,
          onLiveThinking,
          onBatchReady: (batchQuestions) => {
            if (controller.signal.aborted || batchQuestions.length === 0) return;
            if (!sessionStarted) {
              sessionStarted = true;
              const newSession: ExamSession = {
                id: sessionId,
                studySetId: studySet.id,
                title: `${studySet.title} · Exam`,
                likertLevel: examLikert,
                activeIndicators: examIndicators,
                durationSeconds: durationMinutes * 60,
                remainingSeconds: durationMinutes * 60,
                startedAt: Date.now(),
                questions: batchQuestions,
                answers: {},
                flaggedIds: [],
                status: 'running',
              };
              setSession(newSession);
              setActiveIdx(0);
              setIsStarting(false);
            } else {
              setSession((prev) => {
                if (!prev || prev.id !== sessionId) return prev;
                const existingIds = new Set(prev.questions.map((q) => q.id));
                const unique = batchQuestions.filter((q) => !existingIds.has(q.id));
                if (unique.length === 0) return prev;
                return {
                  ...prev,
                  questions: [...prev.questions, ...unique],
                };
              });
            }
          },
        });

        if (controller.signal.aborted) return;

        if (!sessionStarted) {
          const newSession: ExamSession = {
            id: sessionId,
            studySetId: studySet.id,
            title: `${studySet.title} · Exam`,
            likertLevel: examLikert,
            activeIndicators: examIndicators,
            durationSeconds: durationMinutes * 60,
            remainingSeconds: durationMinutes * 60,
            startedAt: Date.now(),
            questions: res.questions,
            answers: {},
            flaggedIds: [],
            status: 'running',
          };
          setSession(newSession);
          setActiveIdx(0);
        }
        setExpectedTotalCount(res.questions.length);
      } else {
        if (studySet.questions.length === 0) {
          throw new Error(
            isId
              ? 'Study set belum memiliki soal. Pilih mode Generate AI atau tambahkan soal di Smart Study.'
              : 'No questions available in this set. Choose AI generation mode.'
          );
        }
        const examQuestions = [...studySet.questions]
          .sort(() => Math.random() - 0.5)
          .slice(0, questionCount);
        setExpectedTotalCount(examQuestions.length);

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
      }
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memulai ujian.');
      setExpectedTotalCount(0);
    } finally {
      if (examGenAbortRef.current === controller) {
        examGenAbortRef.current = null;
        setIsStarting(false);
      }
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
                {isId ? 'Durasi Waktu' : 'Duration'}
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 text-sm text-[#F4F3EF] font-mono focus:outline-none focus:border-[#E8A838]"
              >
                {[3, 5, 10, 15, 20, 30, 45].map((m) => (
                  <option key={m} value={m}>
                    {m} {isId ? 'Menit' : 'Minutes'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#D4D3CE] mb-2">
                {isId ? 'Sumber Soal' : 'Question Source'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSourceMode('ai')}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    sourceMode === 'ai'
                      ? 'border-[#E8A838] bg-[#1E2025] text-[#E8A838]'
                      : 'border-[#272A30] bg-[#0E0F11] text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  {isId ? 'Generate AI' : 'AI Generate'}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('existing')}
                  className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                    sourceMode === 'existing'
                      ? 'border-[#E8A838] bg-[#1E2025] text-[#E8A838]'
                      : 'border-[#272A30] bg-[#0E0F11] text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  {isId ? 'Katalog Set' : 'Existing Set'}
                </button>
              </div>
            </div>
          </div>

          {sourceMode === 'ai' && (
            <div className="space-y-4 pt-4 border-t border-[#272A30]">
              <div>
                <label className="block text-xs font-medium text-[#D4D3CE] mb-2">
                  {isId ? 'Tingkat Kesulitan Likert' : 'Likert Difficulty Scale'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  {LIKERT_LEVELS.map((lvl) => (
                    <button
                      key={lvl.level}
                      type="button"
                      onClick={() => {
                        setExamLikert(lvl.level);
                        setExamIndicators(getDefaultIndicatorsForLikert(lvl.level));
                      }}
                      className={`p-2.5 rounded-lg border text-left transition-colors ${
                        examLikert === lvl.level
                          ? 'border-[#E8A838] bg-[#1E2025]'
                          : 'border-[#272A30] bg-[#0E0F11] hover:border-[#3E424B]'
                      }`}
                    >
                      <span className="block font-mono text-xs font-bold text-[#E8A838]">
                        L{lvl.level}
                      </span>
                      <span className="block text-[11px] font-medium text-[#F4F3EF] truncate mt-0.5">
                        {isId ? lvl.labelId : lvl.labelEn}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#D4D3CE] mb-2">
                  {isId
                    ? '10 Indikator Kebervariasian Coarena'
                    : '10 Coarena Variability Indicators'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {VARIABILITY_INDICATORS.map((ind) => {
                    const active = examIndicators.includes(ind.id);
                    return (
                      <button
                        key={ind.id}
                        type="button"
                        onClick={() =>
                          setExamIndicators((prev) =>
                            active
                              ? prev.filter((id) => id !== ind.id)
                              : [...prev, ind.id]
                          )
                        }
                        className={`p-2.5 rounded-lg border text-left flex items-start gap-2.5 transition-colors ${
                          active
                            ? 'border-[#E8A838]/60 bg-[#1E2025]'
                            : 'border-[#272A30] bg-[#0E0F11] opacity-60 hover:opacity-100'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center text-[10px] shrink-0 ${
                            active
                              ? 'bg-[#E8A838] text-[#111214]'
                              : 'border border-[#3E424B]'
                          }`}
                        >
                          {active && '✓'}
                        </span>
                        <div className="min-w-0">
                          <span className="block text-xs font-medium text-[#F4F3EF]">
                            {isId ? ind.titleId : ind.titleEn}
                          </span>
                          <span className="block text-[10px] text-[#94969C] truncate">
                            {isId ? ind.descriptionId : ind.descriptionEn}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {sourceMode === 'ai' && !foundation.canGenerateQuestions && (
            <div className="rounded-xl bg-[#0E0F11] border border-[#E8A838]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 min-w-0">
                <p className="font-semibold text-[#F4F3EF]">
                  {isId
                    ? 'Knowledge Graph & Study Guide Diperlukan Sebelum Ujian AI'
                    : 'Knowledge Graph & Study Guide Required Before AI Exam'}
                </p>
                <p className="text-[#94969C]">
                  {getFoundationBlockingMessage(foundation, uiLang)}
                </p>
              </div>
              {onBuildFoundation && foundation.hasSource && (
                <button
                  type="button"
                  onClick={onBuildFoundation}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold shrink-0 whitespace-nowrap"
                >
                  {isId ? 'Susun KG & Study Guide' : 'Build KG & Study Guide'}
                </button>
              )}
            </div>
          )}

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={isStarting || (sourceMode === 'ai' && !foundation.canGenerateQuestions)}
              onClick={handleStartExam}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isStarting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {isId ? 'Menyiapkan Ujian...' : 'Preparing Exam...'}
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  {isId ? 'Mulai Ujian Sekarang' : 'Start Exam Now'}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Exam History */}
        {examHistory.length > 0 && (
          <div className="space-y-4">
            <h2 className="text-sm font-display font-semibold text-[#F4F3EF]">
              {isId ? 'Riwayat Ujian Terakhir' : 'Recent Exam History'}
            </h2>
            <div className="rounded-xl bg-[#17191C] border border-[#272A30] divide-y divide-[#272A30] overflow-hidden">
              {examHistory.slice(0, 5).map((h) => {
                const totalH = h.questions.length;
                const correctH = h.questions.filter((q) =>
                  evaluateExamAnswer(q, h.answers[q.id])
                ).length;
                const pct = totalH > 0 ? Math.round((correctH / totalH) * 100) : 0;
                return (
                  <div
                    key={h.id}
                    className="p-4 flex items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#F4F3EF]">{h.title}</span>
                      <p className="text-[11px] text-[#94969C] mt-0.5">
                        {new Date(h.startedAt).toLocaleString(
                          isId ? 'id-ID' : 'en-US'
                        )}{' '}
                        · Likert {h.likertLevel}/6
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-sm font-bold text-[#E8A838]">
                        {correctH}/{totalH} ({pct}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSession(h);
                          setActiveIdx(0);
                        }}
                        className="px-3 py-1 rounded bg-[#0E0F11] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors"
                      >
                        {isId ? 'Lihat Hasil' : 'View Result'}
                      </button>
                    </div>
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
    const q = sanitizedSessionQuestions[activeIdx] || session.questions[activeIdx];
    const answeredCount = session.questions.filter((item) =>
      isExamAnswerComplete(item, session.answers[item.id])
    ).length;
    const isFlagged = session.flaggedIds.includes(q.id);
    const typeLabel = getQuestionTypeLabel(q.questionType, uiLang);

    return (
      <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
        {/* Top Timer & Progress */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#17191C] border border-[#272A30] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-display font-semibold text-[#F4F3EF]">
              {session.title}
            </span>
            <span className="text-xs font-mono tabular-nums text-[#94969C]">
              {answeredCount}/{session.questions.length} {isId ? 'terjawab' : 'answered'}
            </span>
            {expectedTotalCount > session.questions.length && (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#E8A838]">
                <Loader2 className="w-3 h-3 animate-spin" />
                {isId
                  ? `Menyiapkan soal ${session.questions.length}/${expectedTotalCount}...`
                  : `Streaming ${session.questions.length}/${expectedTotalCount}...`}
              </span>
            )}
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
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  {isId ? 'Soal' : 'Question'} {activeIdx + 1} / {session.questions.length} · {typeLabel} · Likert{' '}
                  {q.difficultyLikert}/6
                </span>
                <span aria-hidden="true" className="text-[#686B73]">·</span>
                {(() => {
                  const auditStatus = q.isLocalFallback
                    ? 'unverified'
                    : computeOverallAuditStatus(q.auditSummary);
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
              </span>
              <div className="flex items-center gap-2">
                {onOpenQuestionContext && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQuestionContext({
                        studySetId: studySet.id,
                        question: session.questions[activeIdx] || q,
                        questionIndex: activeIdx,
                        totalQuestions: session.questions.length,
                        sourceMode: 'test',
                        examSessionId: session.id,
                        examStatus: 'running',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-xs font-medium text-[#E8A838] transition-colors"
                    title={
                      isId
                        ? 'Buka konteks belajar, catatan terkait & prasyarat (tanpa kunci jawaban)'
                        : 'Open learning context, related notes & prerequisites (no answer key)'
                    }
                  >
                    <FileSearch className="w-3.5 h-3.5" />
                    <span>{isId ? 'Cek Materi' : 'Source'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowFlagModal(true)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors ${
                    q.userFlag
                      ? 'bg-[#261214] border-[#F87171]/70 text-[#F87171]'
                      : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F87171] hover:border-[#F87171]/50'
                  }`}
                  title={
                    isId
                      ? 'Laporkan masalah soal (KaTeX error, kunci salah, melenceng) & lanjut soal berikutnya'
                      : 'Flag question issue (broken KaTeX, wrong key, off-topic) & advance'
                  }
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {q.userFlag
                    ? isId
                      ? 'Diflag'
                      : 'Issue Flagged'
                    : isId
                    ? 'Lapor Soal'
                    : 'Flag Issue'}
                </button>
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
                  {isFlagged ? (isId ? 'Ditandai' : 'Flagged') : isId ? 'Tandai' : 'Bookmark'}
                </button>
              </div>
            </div>

            {q.userFlag && (
              <div className="rounded-lg bg-[#261214]/70 border border-[#F87171]/45 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#FCA5A5] font-medium">
                  {isId ? 'Laporan Masalah Soal: ' : 'Reported Issue: '}
                  {getQuestionFlagLabel(q.userFlag.reason, uiLang)}
                  {q.userFlag.note ? ` — ${q.userFlag.note}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setShowFlagModal(true)}
                  className="text-[11px] text-[#FCA5A5] hover:text-[#F4F3EF] underline underline-offset-2"
                >
                  {isId ? 'Ubah' : 'Edit'}
                </button>
              </div>
            )}

            <div
              role="heading"
              aria-level={2}
              className="text-lg sm:text-xl font-display font-semibold text-[#F4F3EF] leading-snug prose-measure"
            >
              <RichStudyText text={q.question} terms={q.glossaryTerms} />
            </div>

            {q.visualGraph && (
              <ScientificGraphRenderer spec={q.visualGraph} uiLang={uiLang} isAnswered={false} />
            )}

            {q.calculus3D && (
              <Calculus3DVisualPanel spec={q.calculus3D} uiLang={uiLang} isAnswered={false} />
            )}

            {q.chemistryVisual && (
              <ChemistryVisualPanel spec={q.chemistryVisual} isAnswered={false} uiLang={uiLang} />
            )}

            {q.matrixVisual && (
              <MatrixVisualPanel spec={q.matrixVisual} isAnswered={false} uiLang={uiLang} />
            )}

            {(q.readingPassage || q.englishVisual || q.errorCorrectionConfig) && (
              <EnglishVisualPanel
                question={q}
                isAnswered={false}
                isExamMode={true}
                uiLang={uiLang}
              />
            )}

            {/* Interactive Question Body supporting single_choice, multiple_choice, matching, drag_drop, short_answer */}
            <div className="pt-1">
              <InteractiveQuestionBody
                question={q}
                uiLang={uiLang}
                isAnswered={false}
                isExamMode={true}
                draftSubmission={normalizeExamAnswer(q, session.answers[q.id])}
                onChangeDraft={(payload) =>
                  setSession((prev) =>
                    prev
                      ? {
                          ...prev,
                          answers: { ...prev.answers, [q.id]: payload },
                        }
                      : prev
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-[#272A30]/50">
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
              {Array.from({ length: Math.max(session.questions.length, expectedTotalCount) }).map(
                (_, idx) => {
                  const item = session.questions[idx];
                  if (!item) {
                    return (
                      <div
                        key={`pending-${idx}`}
                        aria-label={isId ? `Soal ${idx + 1} sedang dimuat` : `Loading question ${idx + 1}`}
                        className="h-9 rounded-lg font-mono text-xs border border-[#272A30]/70 bg-[#0E0F11]/60 text-[#686B73] flex items-center justify-center animate-pulse"
                      >
                        ...
                      </div>
                    );
                  }
                  const answered = isExamAnswerComplete(item, session.answers[item.id]);
                  const flagged = session.flaggedIds.includes(item.id);
                  const hasIssueFlag = Boolean(item.userFlag);
                  const current = idx === activeIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      className={`relative h-9 rounded-lg font-mono text-xs font-semibold tabular-nums border transition-colors ${
                        current
                          ? 'border-[#E8A838] bg-[#1E2025] text-[#F4F3EF]'
                          : hasIssueFlag
                          ? 'border-[#F87171]/70 bg-[#261214] text-[#FCA5A5]'
                          : flagged
                          ? 'border-[#FBBF24]/70 bg-[#241D0F] text-[#FBBF24]'
                          : answered
                          ? 'border-[#34D399]/50 bg-[#0F211B] text-[#34D399]'
                          : 'border-[#272A30] bg-[#0E0F11] text-[#686B73]'
                      }`}
                    >
                      {hasIssueFlag && (
                        <AlertTriangle
                          className="absolute top-0.5 right-0.5 w-2.5 h-2.5 text-[#F87171]"
                          aria-hidden="true"
                        />
                      )}
                      {idx + 1}
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>

        <QuestionFlagModal
          isOpen={showFlagModal}
          question={q}
          questionNumber={activeIdx + 1}
          uiLang={uiLang}
          mode="test"
          onClose={() => setShowFlagModal(false)}
          onSubmitFlag={(flag) => {
            setShowFlagModal(false);
            setSession((prev) => {
              if (!prev) return prev;
              const nextQuestions = prev.questions.map((item) =>
                item.id === q.id ? { ...item, userFlag: flag } : item
              );
              return { ...prev, questions: nextQuestions };
            });
            onSyncQuestionFlag?.(q.id, flag);
            if (activeIdx < session.questions.length - 1) {
              setActiveIdx((i) => i + 1);
            } else if (session.questions.length > 1) {
              setActiveIdx(0);
            }
          }}
          onClearFlag={() => {
            setShowFlagModal(false);
            setSession((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                questions: prev.questions.map((item) =>
                  item.id === q.id ? { ...item, userFlag: null } : item
                ),
              };
            });
            onSyncQuestionFlag?.(q.id, null);
          }}
        />
      </div>
    );
  }

  // COMPLETED ANALYTICS VIEW
  const total = session.questions.length;
  const correctCount = session.questions.filter((q) =>
    evaluateExamAnswer(q, session.answers[q.id])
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
    const hit = matching.filter((q) =>
      evaluateExamAnswer(q, session.answers[q.id])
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
        <div className="space-y-4">
          {sanitizedSessionQuestions.map((q, idx) => {
            const userAns = session.answers[q.id];
            const isCorrect = evaluateExamAnswer(q, userAns);
            const userSummary = formatUserAnswerSummary(q, uiLang, userAns);
            const correctSummary = formatCorrectAnswerSummary(q, uiLang);
            const typeLabel = getQuestionTypeLabel(q.questionType, uiLang);

            return (
              <div
                id={`exam-review-q-${q.id}`}
                key={q.id}
                className={`rounded-xl border p-5 space-y-3 scroll-mt-6 transition-shadow ${
                  isCorrect
                    ? 'bg-[#0F211B]/60 border-[#34D399]/40'
                    : 'bg-[#261214]/60 border-[#F87171]/40'
                } ${highlightedReviewQId === q.id ? 'ring-2 ring-[#E8A838]/75' : ''}`}
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-[#94969C] flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>
                      #{idx + 1} · {typeLabel} · Likert {q.difficultyLikert}/6
                    </span>
                    <span aria-hidden="true" className="text-[#686B73]">·</span>
                    {(() => {
                      const auditStatus = q.isLocalFallback
                        ? 'unverified'
                        : computeOverallAuditStatus(q.auditSummary);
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
                  </span>
                  <div className="flex items-center gap-3">
                    {(onOpenQuestionContext || (studySet.materials.length > 0 && onOpenGrounding)) && (
                      <button
                        type="button"
                        onClick={() => {
                          const rawQ = session.questions[idx] || q;
                          if (onOpenQuestionContext) {
                            onOpenQuestionContext({
                              studySetId: studySet.id,
                              question: rawQ,
                              questionIndex: idx,
                              totalQuestions: session.questions.length,
                              sourceMode: 'test',
                              examSessionId: session.id,
                              examStatus: 'completed',
                            });
                            return;
                          }
                          if (onOpenGrounding) {
                            const kgCtx = resolveQuestionKnowledgeContext(studySet, rawQ);
                            onOpenGrounding({
                              title: rawQ.question.slice(0, 80),
                              queryText: rawQ.question,
                              sourceMaterialId: rawQ.sourceMaterialId,
                              sourcePageNumber: rawQ.sourcePageNumber,
                              sourceExcerpt: rawQ.sourceExcerpt,
                              keywords: [
                                rawQ.question,
                                ...(rawQ.coveredChecklistLabels || []),
                              ],
                              ...kgCtx,
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[11px] font-sans font-medium text-[#E8A838] transition-colors"
                      >
                        <FileSearch className="w-3 h-3" />
                        <span>{isId ? 'Lihat Asal Soal' : 'Source'}</span>
                      </button>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        isCorrect ? 'text-[#34D399]' : 'text-[#F87171]'
                      }`}
                    >
                      {isCorrect ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                      {isCorrect ? (isId ? 'Benar' : 'Correct') : isId ? 'Salah' : 'Incorrect'}
                    </span>
                  </div>
                </div>
                <div className="text-sm font-semibold text-[#F4F3EF] prose-measure">
                  <RichStudyText text={q.question} terms={q.glossaryTerms} />
                </div>
                {q.userFlag && (
                  <div className="text-[11px] font-mono text-[#FCA5A5] bg-[#261214]/70 border border-[#F87171]/40 rounded-lg px-3 py-1.5">
                    ⚑ {isId ? 'Diflag Pengguna: ' : 'User Flagged: '}
                    {getQuestionFlagLabel(q.userFlag.reason, uiLang)}
                    {q.userFlag.note ? ` — ${q.userFlag.note}` : ''}
                  </div>
                )}
                {q.visualGraph && (
                  <ScientificGraphRenderer spec={q.visualGraph} uiLang={uiLang} isAnswered={true} />
                )}
                {q.calculus3D && (
                  <Calculus3DVisualPanel spec={q.calculus3D} uiLang={uiLang} isAnswered={true} />
                )}
                {q.chemistryVisual && (
                  <ChemistryVisualPanel spec={q.chemistryVisual} isAnswered={true} uiLang={uiLang} />
                )}
                {q.matrixVisual && (
                  <MatrixVisualPanel spec={q.matrixVisual} isAnswered={true} uiLang={uiLang} />
                )}
                {(q.readingPassage || q.englishVisual || q.errorCorrectionConfig) && (
                  <EnglishVisualPanel
                    question={q}
                    isAnswered={true}
                    isExamMode={true}
                    uiLang={uiLang}
                  />
                )}
                <div className="text-xs text-[#D4D3CE] flex flex-wrap items-center gap-x-2 gap-y-1 py-1">
                  <strong>{isId ? 'Jawaban Anda:' : 'Your Answer:'}</strong>
                  <span className={isCorrect ? 'text-[#34D399] font-medium' : 'text-[#FCA5A5] font-medium'}>
                    {userSummary}
                  </span>
                  <span aria-hidden="true" className="text-[#686B73]">·</span>
                  <strong className="text-[#34D399]">
                    {isId ? 'Kunci Jawaban:' : 'Correct Answer:'}
                  </strong>
                  <span className="text-[#34D399] font-medium">
                    {correctSummary}
                  </span>
                </div>

                {/* Cara Penyelesaian (Structured Step-by-Step Solution) */}
                {q.solutionSteps && q.solutionSteps.length > 0 && (
                  <div className="pt-2 border-t border-[#272A30]/60 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-[#E8A838]">
                      <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                      <span>{isId ? 'Cara Penyelesaian' : 'Step-by-Step Solution'}</span>
                    </div>
                    <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 space-y-1.5">
                      {q.solutionSteps.map((step, sIdx) => (
                        <div key={sIdx} className="text-xs text-[#D4D3CE] leading-relaxed flex items-start gap-2">
                          <span className="font-mono text-[11px] text-[#E8A838] font-bold shrink-0 mt-0.5">
                            {sIdx + 1}.
                          </span>
                          <span className="flex-1">
                            <RichStudyText text={step} terms={q.glossaryTerms} inlineOnly />
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {q.explanationBullets.length > 0 && (
                  <div className="pt-1 border-t border-[#272A30]/40">
                    <ul className="list-disc pl-5 text-xs text-[#D4D3CE] space-y-1.5 prose-measure">
                      {q.explanationBullets.map((b, bIdx) => (
                        <li key={bIdx}>
                          <RichStudyText text={b} terms={q.glossaryTerms} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

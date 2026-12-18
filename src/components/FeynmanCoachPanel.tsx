import React, { useEffect, useRef, useState } from 'react';
import {
  ApiKeySlot,
  FeynmanDiagnosisStatus,
  FeynmanSession,
  FeynmanTurn,
  SlotModelOverrides,
  StudySet,
  UiLanguage,
} from '../types';
import {
  evaluateFeynmanExplanation,
  startFeynmanChallenge,
} from '../services/coarenaService';
import { isAbortError } from '../utils/abort';
import { RichStudyText } from './RichStudyText';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';

interface FeynmanCoachPanelProps {
  studySet: StudySet;
  sessionKey: string;
  topicTitle: string;
  conceptContext?: string;
  sourceMaterialId?: string;
  sourcePageNumber?: number;
  sourceExcerpt?: string;
  uiLang: UiLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onSaveSession: (key: string, session: FeynmanSession) => void;
  onOpenGrounding?: () => void;
  targetConceptIds?: string[];
  onEvaluationRecorded?: (session: FeynmanSession) => void;
}

export const FeynmanCoachPanel: React.FC<FeynmanCoachPanelProps> = ({
  studySet,
  sessionKey,
  topicTitle,
  conceptContext,
  sourceMaterialId,
  sourcePageNumber,
  sourceExcerpt,
  uiLang,
  slots,
  activeSlotIndex,
  selectedModel,
  slotModelOverrides,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onSaveSession,
  onOpenGrounding,
  targetConceptIds,
  onEvaluationRecorded,
}) => {
  const isId = uiLang === 'id';
  const savedSession = studySet.feynmanSessions?.[sessionKey];

  const [session, setSession] = useState<FeynmanSession | null>(savedSession ?? null);
  const [input, setInput] = useState('');
  const [isStarting, setIsStarting] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const feynmanAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setSession(studySet.feynmanSessions?.[sessionKey] ?? null);
  }, [sessionKey, studySet.feynmanSessions]);

  useEffect(() => {
    return () => {
      feynmanAbortRef.current?.abort();
      feynmanAbortRef.current = null;
    };
  }, [sessionKey]);

  const initChallenge = async (forceReset = false) => {
    if (!forceReset && session) return;
    feynmanAbortRef.current?.abort();
    const controller = new AbortController();
    feynmanAbortRef.current = controller;

    setErrorMsg(null);
    setIsStarting(true);
    try {
      const res = await startFeynmanChallenge({
        studySet,
        topicTitle,
        conceptContext,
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

      const created: FeynmanSession = {
        id: `fey-${Date.now()}`,
        topicTitle,
        conceptContext,
        promptQuestion: res.promptQuestion,
        sourceMaterialId,
        sourcePageNumber,
        sourceExcerpt,
        turns: [
          {
            id: `ft-${Date.now()}`,
            role: 'ai',
            content: res.promptQuestion,
            createdAt: Date.now(),
          },
        ],
        coarenaRequestId: res.requestId,
        conceptIds: targetConceptIds && targetConceptIds.length > 0 ? targetConceptIds : undefined,
        updatedAt: Date.now(),
      };
      setSession(created);
      onSaveSession(sessionKey, created);
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isId
          ? 'Gagal memulai tantangan Mode Feynman.'
          : 'Failed to start Feynman challenge.'
      );
    } finally {
      if (feynmanAbortRef.current === controller) {
        feynmanAbortRef.current = null;
        setIsStarting(false);
      }
    }
  };

  useEffect(() => {
    if (!savedSession && !session && !isStarting) {
      void initChallenge(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey]);

  const handleSubmitExplanation = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = input.trim();
    if (!text || !session || isEvaluating) return;

    const hasKey = slots.some((s) => s.apiKey.trim().length > 0 && s.status !== 'invalid');
    if (!hasKey) {
      setErrorMsg(
        isId
          ? 'Tambahkan minimal 1 Coarena API key di pengaturan API Keys agar siswa AI dapat mengevaluasi penjelasan Anda.'
          : 'Add at least 1 Coarena API key so the AI student can evaluate your explanation.'
      );
      return;
    }

    setErrorMsg(null);
    const userTurn: FeynmanTurn = {
      id: `ft-u-${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
    };
    const updatedTurns = [...session.turns, userTurn];
    const optimistic: FeynmanSession = {
      ...session,
      turns: updatedTurns,
      updatedAt: Date.now(),
    };
    feynmanAbortRef.current?.abort();
    const controller = new AbortController();
    feynmanAbortRef.current = controller;

    setSession(optimistic);
    setInput('');
    setIsEvaluating(true);

    try {
      const res = await evaluateFeynmanExplanation({
        studySet,
        topicTitle,
        conceptContext,
        history: updatedTurns,
        userExplanation: text,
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

      const aiTurn: FeynmanTurn = {
        id: `ft-a-${Date.now()}`,
        role: 'ai',
        content: res.reply,
        createdAt: Date.now(),
      };
      const completed: FeynmanSession = {
        ...optimistic,
        turns: [...updatedTurns, aiTurn],
        latestEvaluation: res.evaluation,
        coarenaRequestId: res.requestId || optimistic.coarenaRequestId,
        conceptIds:
          optimistic.conceptIds && optimistic.conceptIds.length > 0
            ? optimistic.conceptIds
            : targetConceptIds && targetConceptIds.length > 0
            ? targetConceptIds
            : undefined,
        updatedAt: Date.now(),
      };
      setSession(completed);
      onSaveSession(sessionKey, completed);
      onEvaluationRecorded?.(completed);
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      setErrorMsg(
        err instanceof Error ? err.message : isId ? 'Gagal menganalisis penjelasan.' : 'Evaluation failed.'
      );
    } finally {
      if (feynmanAbortRef.current === controller) {
        feynmanAbortRef.current = null;
        setIsEvaluating(false);
      }
    }
  };

  const getStatusMeta = (status: FeynmanDiagnosisStatus) => {
    switch (status) {
      case 'mastered':
        return {
          label: isId ? 'Pemahaman Solid' : 'Concept Mastered',
          color: 'text-[#34D399]',
          border: 'border-[#34D399]/40 bg-[#0F211B]/60',
        };
      case 'memorized_only':
        return {
          label: isId ? 'Terdeteksi Hafalan Rumus' : 'Formula Memorization',
          color: 'text-[#FBBF24]',
          border: 'border-[#FBBF24]/40 bg-[#241D0F]/60',
        };
      case 'logic_leap':
        return {
          label: isId ? 'Ada Lompatan Logika' : 'Logic Leap Detected',
          color: 'text-[#F87171]',
          border: 'border-[#F87171]/40 bg-[#261214]/60',
        };
      case 'analogy_flaw':
        return {
          label: isId ? 'Analogi Kurang Tepat' : 'Flawed Analogy',
          color: 'text-[#FBBF24]',
          border: 'border-[#FBBF24]/40 bg-[#241D0F]/60',
        };
      default:
        return {
          label: isId ? 'Perlu Pendalaman Mekanisme' : 'Needs Deeper Mechanism',
          color: 'text-[#E8A838]',
          border: 'border-[#E8A838]/40 bg-[#1B1710]',
        };
    }
  };

  return (
    <div className="rounded-xl bg-[#121418] border border-[#2D3139] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#272A30]">
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-[#E8A838] shrink-0" />
          <div>
            <h4 className="text-xs font-display font-semibold text-[#F4F3EF]">
              {isId ? 'Mode Feynman AI · Ajari Siswa Pemula yang Kritis' : 'Feynman AI · Teach a Critical Beginner'}
            </h4>
            <p className="text-[11px] text-[#94969C]">
              {isId
                ? 'Opsional · Jelaskan dengan kata-katamu sendiri & analogi — dinilai via rubrik AI tervalidasi (jawaban kosong/sangat singkat tidak dihitung ke mastery).'
                : 'Optional · Explain in plain words & analogies — scored via a validated AI rubric (blank/trivial replies are excluded from mastery).'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenGrounding && studySet.materials.length > 0 && (
            <button
              type="button"
              onClick={onOpenGrounding}
              className="px-2.5 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap"
            >
              {isId ? 'Cek Halaman Materi' : 'Verify in Material'}
            </button>
          )}
          <button
            type="button"
            disabled={isStarting || isEvaluating}
            onClick={() => void initChallenge(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#94969C] hover:text-[#F4F3EF] transition-colors disabled:opacity-45 whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${isStarting ? 'animate-spin' : ''}`} />
            {isId ? 'Tantangan Baru' : 'New Prompt'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg bg-[#261214] border border-[#F87171]/40 px-3 py-2 text-xs text-[#FCA5A5]">
          {errorMsg}
        </div>
      )}

      {isStarting && !session ? (
        <div className="flex items-center gap-2 py-4 text-xs text-[#E8A838]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isId ? 'Siswa Pemula AI sedang menyiapkan pertanyaan...' : 'AI Student is preparing a question...'}</span>
        </div>
      ) : (
        session && (
          <div className="space-y-3.5">
            {/* Turns conversation */}
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {session.turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`rounded-lg px-3.5 py-2.5 text-xs leading-relaxed ${
                    turn.role === 'ai'
                      ? 'bg-[#17191C] border border-[#272A30] text-[#D4D3CE]'
                      : 'bg-[#1E2025] border border-[#343840] text-[#F4F3EF] ml-6'
                  }`}
                >
                  <span className="block font-mono text-[10px] mb-1 text-[#E8A838]">
                    {turn.role === 'ai'
                      ? isId
                        ? 'Siswa Pemula (AI)'
                        : 'Beginner Student (AI)'
                      : isId
                      ? 'Penjelasan Kamu'
                      : 'Your Explanation'}
                  </span>
                  <RichStudyText text={turn.content} className="text-xs" />
                </div>
              ))}

              {isEvaluating && (
                <div className="flex items-center gap-2 text-xs text-[#E8A838] py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isId ? 'Menganalisis alur logika & analogimu...' : 'Analyzing logic & analogy...'}</span>
                </div>
              )}
            </div>

            {/* Diagnostic Readout Card */}
            {session.latestEvaluation && (() => {
              const ev = session.latestEvaluation;
              const meta = getStatusMeta(ev.statusLabel);
              return (
                <div className={`rounded-lg border p-3.5 space-y-2.5 ${meta.border}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${meta.color}`}>
                      {ev.isMastered ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {meta.label}
                    </span>
                    <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#D4D3CE]">
                      <span>{isId ? 'Jelas' : 'Clarity'} {ev.scoreClarity}/5</span>
                      <span aria-hidden="true">·</span>
                      <span>{isId ? 'Logika' : 'Logic'} {ev.scoreLogic}/5</span>
                      <span aria-hidden="true">·</span>
                      <span>{isId ? 'Analogi' : 'Analogy'} {ev.scoreAnalogy}/5</span>
                    </div>
                  </div>

                  {ev.detectedIssues.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 text-[11px] text-[#FDE68A]">
                      {ev.detectedIssues.map((iss, idx) => (
                        <li key={idx}>{iss}</li>
                      ))}
                    </ul>
                  )}

                  {ev.analogyFeedback && (
                    <p className="text-[11px] text-[#D4D3CE] flex items-start gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#E8A838] shrink-0 mt-0.5" />
                      <span>{ev.analogyFeedback}</span>
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Free-form input */}
            <form onSubmit={handleSubmitExplanation} className="space-y-2">
              <textarea
                rows={3}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleSubmitExplanation();
                  }
                }}
                placeholder={
                  isId
                    ? 'Ketik penjelasanmu dengan bahasa sederhana + analogi sehari-hari... (Ctrl+Enter kirim)'
                    : 'Explain in simple words + an everyday analogy... (Ctrl+Enter to send)'
                }
                className="w-full rounded-lg bg-[#0B0C0E] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none resize-y leading-relaxed"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#686B73]">
                  {isId ? 'Hindari sekadar menyalin definisi/rumus.' : 'Avoid copying textbook formulas verbatim.'}
                </span>
                <button
                  type="submit"
                  disabled={!input.trim() || isEvaluating}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-40 text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {isEvaluating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  {isId ? 'Kirim Penjelasan' : 'Submit Explanation'}
                </button>
              </div>
            </form>
          </div>
        )
      )}
    </div>
  );
};

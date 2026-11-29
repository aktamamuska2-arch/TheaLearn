import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  QuestionItem,
  QuestionSubmissionPayload,
  UiLanguage,
} from '../types';
import {
  checkShortAnswerDetailed,
  evaluateQuestionSubmission,
  getQuestionType,
  shuffleStringArrayDeterministic,
  toSubmissionPayloadFromQuestion,
} from '../utils/questionHelpers';
import { RichStudyText } from './RichStudyText';
import { getMisconceptionLabel } from '../constants/misconceptions';
import { Check, ChevronRight, GripVertical, HelpCircle, Lock, RotateCcw, X } from 'lucide-react';

interface InteractiveQuestionBodyProps {
  question: QuestionItem;
  uiLang: UiLanguage;
  isAnswered: boolean;
  isExamMode?: boolean;
  studySetLevel?: number;
  evidenceLocked?: boolean;
  draftSubmission?: QuestionSubmissionPayload;
  onChangeDraft?: (payload: QuestionSubmissionPayload) => void;
  onSubmit?: (payload: QuestionSubmissionPayload) => void;
}

export const InteractiveQuestionBody: React.FC<InteractiveQuestionBodyProps> = ({
  question,
  uiLang,
  isAnswered,
  isExamMode = false,
  studySetLevel = 1,
  evidenceLocked = false,
  draftSubmission,
  onChangeDraft,
  onSubmit,
}) => {
  const isId = uiLang === 'id';
  const qType = getQuestionType(question);
  const lockedPreEvidence = evidenceLocked && !isAnswered && !isExamMode;

  // Local draft state for Smart Study before user clicks "Periksa Jawaban"
  const [localSingleIndex, setLocalSingleIndex] = useState<number | null>(null);
  const [localMultiple, setLocalMultiple] = useState<number[]>([]);
  const [localMatching, setLocalMatching] = useState<Record<string, string>>({});
  const [activeMatchingLeftId, setActiveMatchingLeftId] = useState<string | null>(null);
  const [localDragDrop, setLocalDragDrop] = useState<Record<string, string>>({});
  const [activeSelectedTokenId, setActiveSelectedTokenId] = useState<string | null>(null);
  const [localShortAnswer, setLocalShortAnswer] = useState<string>('');
  const [localMatrix, setLocalMatrix] = useState<Record<string, number>>({});
  const [localRewrite, setLocalRewrite] = useState<string>('');

  // Mode Prosedural Bertahap (C5 & Passive Blocks) state
  const [procStepIdx, setProcStepIdx] = useState(0);
  const [procInput, setProcInput] = useState('');
  const [procBlocks, setProcBlocks] = useState<string[]>([]);
  const [procFeedback, setProcFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [procCompleted, setProcCompleted] = useState(false);
  const [procBypassed, setProcBypassed] = useState(false);
  const [showProcHint, setShowProcHint] = useState(studySetLevel < 4);

  // Sync draft state from props or question state when question or submission changes
  useEffect(() => {
    const existing = draftSubmission || toSubmissionPayloadFromQuestion(question);
    if (existing?.singleIndex !== undefined) {
      setLocalSingleIndex(existing.singleIndex);
    } else {
      setLocalSingleIndex(question.userAnswerIndex ?? null);
    }

    if (Array.isArray(existing?.multipleIndices)) {
      setLocalMultiple(existing.multipleIndices);
    } else {
      setLocalMultiple(question.userSelectedIndices || []);
    }

    if (existing?.matchingAnswers) {
      setLocalMatching({ ...existing.matchingAnswers });
    } else {
      setLocalMatching({ ...(question.userMatchingAnswers || {}) });
    }
    setActiveMatchingLeftId(null);

    if (existing?.dragDropAnswers) {
      setLocalDragDrop({ ...existing.dragDropAnswers });
    } else {
      setLocalDragDrop({ ...(question.userDragDropAnswers || {}) });
    }
    setActiveSelectedTokenId(null);

    if (typeof existing?.shortAnswer === 'string') {
      setLocalShortAnswer(existing.shortAnswer);
    } else {
      setLocalShortAnswer(question.userShortAnswer || '');
    }

    if (existing?.matrixAnswers) {
      setLocalMatrix({ ...existing.matrixAnswers });
    } else {
      setLocalMatrix({ ...(question.userMatrixAnswers || {}) });
    }

    if (typeof existing?.rewriteAnswer === 'string') {
      setLocalRewrite(existing.rewriteAnswer);
    } else {
      setLocalRewrite(question.userRewriteAnswer || '');
    }

    setProcStepIdx(0);
    setProcInput('');
    setProcBlocks([]);
    setProcFeedback(null);
    setProcCompleted(false);
    setProcBypassed(false);
    setShowProcHint(studySetLevel < 4);
  }, [question, draftSubmission, studySetLevel]);

  // Current submission payload for evaluation / display
  const currentPayload: QuestionSubmissionPayload = isAnswered
    ? toSubmissionPayloadFromQuestion(question) || draftSubmission || {}
    : draftSubmission || {
        singleIndex: localSingleIndex ?? undefined,
        multipleIndices: localMultiple,
        matchingAnswers: localMatching,
        dragDropAnswers: localDragDrop,
        shortAnswer: localShortAnswer,
        matrixAnswers: localMatrix,
        rewriteAnswer: localRewrite,
      };

  const evalResult = isAnswered
    ? evaluateQuestionSubmission(question, currentPayload)
    : null;

  const proceduralSteps = question.proceduralSteps || [];
  const showProceduralGuide =
    !isExamMode &&
    !isAnswered &&
    !procBypassed &&
    !procCompleted &&
    proceduralSteps.length > 0;

  const renderProceduralBlock = () => {
    if (!showProceduralGuide) return null;
    const activeStep = proceduralSteps[procStepIdx];
    if (!activeStep) return null;

    const verifyStepOption = (optIdx: number) => {
      const ok = optIdx === (activeStep.correctIndex ?? 0);
      if (ok) {
        setProcFeedback({ ok: true, msg: activeStep.explanation });
      } else {
        setProcFeedback({
          ok: false,
          msg: isId
            ? 'Belum tepat. Periksa rasio/langkah sebelum lanjut ke tahap berikutnya.'
            : 'Not quite right. Re-check this step before continuing.',
        });
      }
    };

    const verifyStepText = () => {
      if (!procInput.trim() || !activeStep.acceptedAnswers?.length) return;
      const res = checkShortAnswerDetailed(procInput, activeStep.acceptedAnswers, {
        numericTolerancePercent: 1,
        unit: activeStep.unit,
      });
      if (res.isCorrect) {
        setProcFeedback({ ok: true, msg: activeStep.explanation });
      } else if (res.unitMismatch) {
        setProcFeedback({
          ok: false,
          msg: isId
            ? `Angka sudah tepat, periksa satuan (${res.expectedUnit}).`
            : `Number is close, check unit (${res.expectedUnit}).`,
        });
      } else {
        setProcFeedback({
          ok: false,
          msg: isId ? 'Nilai langkah ini belum tepat. Coba hitung lagi.' : 'Step value is off. Try again.',
        });
      }
    };

    const verifyStepPassiveBlocks = () => {
      const expected = (activeStep.expectedBlocks || []).map((b) => b.trim().toLowerCase());
      const built = procBlocks.map((b) => b.trim().toLowerCase());
      const ok =
        expected.length > 0 &&
        built.length === expected.length &&
        built.every((b, idx) => b === expected[idx]);
      if (ok) {
        setProcFeedback({ ok: true, msg: activeStep.explanation });
      } else {
        setProcFeedback({
          ok: false,
          msg: isId
            ? 'Susunan auxiliary + be/being/been + V3 belum tepat. Periksa urutan rumus pasif.'
            : 'Passive block order is off. Re-check auxiliary + be/being/been + V3.',
        });
      }
    };

    const advanceStep = () => {
      setProcFeedback(null);
      setProcInput('');
      setProcBlocks([]);
      setShowProcHint(studySetLevel < 4);
      if (procStepIdx + 1 < proceduralSteps.length) {
        setProcStepIdx((i) => i + 1);
      } else {
        setProcCompleted(true);
      }
    };

    return (
      <div className="mb-5 rounded-xl bg-[#0E0F11] border border-[#E8A838]/40 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-mono font-semibold text-[#E8A838]">
            {isId
              ? `Mode Prosedural Bertahap · Langkah ${procStepIdx + 1}/${proceduralSteps.length}`
              : `Guided Procedural Mode · Step ${procStepIdx + 1}/${proceduralSteps.length}`}
          </div>
          <div className="flex items-center gap-3">
            {activeStep.hint && studySetLevel >= 4 && !showProcHint && (
              <button
                type="button"
                onClick={() => setShowProcHint(true)}
                className="inline-flex items-center gap-1 text-[11px] text-[#94969C] hover:text-[#E8A838]"
              >
                <HelpCircle className="w-3 h-3" />
                {isId ? 'Lihat Petunjuk' : 'Show Hint'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setProcBypassed(true)}
              className="text-[11px] text-[#94969C] hover:text-[#F4F3EF]"
            >
              {isId ? 'Jawab Langsung' : 'Answer Directly'}
            </button>
          </div>
        </div>

        <div className="text-sm text-[#F4F3EF] leading-relaxed">
          <RichStudyText text={activeStep.prompt} inlineOnly />
        </div>

        {activeStep.hint && showProcHint && (
          <div className="text-xs text-[#94969C] italic">
            {isId ? 'Petunjuk: ' : 'Hint: '}
            <RichStudyText text={activeStep.hint} inlineOnly />
          </div>
        )}

        {activeStep.stepKind === 'passive_blocks' && Array.isArray(activeStep.blockBank) ? (
          <div className="space-y-3">
            <div className="min-h-[42px] rounded-lg bg-[#17191C] border border-[#272A30] px-3 py-2 flex flex-wrap items-center gap-2">
              {procBlocks.length === 0 ? (
                <span className="text-xs text-[#686B73]">
                  {isId ? 'Klik blok di bawah berurutan untuk menyusun frasa pasif...' : 'Click blocks below in order...'}
                </span>
              ) : (
                procBlocks.map((blk, bIdx) => (
                  <button
                    key={`${blk}-${bIdx}`}
                    type="button"
                    onClick={() => {
                      setProcFeedback(null);
                      setProcBlocks((prev) => prev.filter((_, i) => i !== bIdx));
                    }}
                    className="px-2.5 py-1 rounded bg-[#E8A838]/20 border border-[#E8A838] text-xs font-mono font-semibold text-[#F4F3EF]"
                    title={isId ? 'Klik untuk hapus blok' : 'Click to remove'}
                  >
                    {blk} ×
                  </button>
                ))
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeStep.blockBank.map((blk, bIdx) => (
                <button
                  key={`${blk}-bank-${bIdx}`}
                  type="button"
                  onClick={() => {
                    setProcFeedback(null);
                    setProcBlocks((prev) => [...prev, blk]);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-mono text-[#D4D3CE] hover:text-[#F4F3EF]"
                >
                  + {blk}
                </button>
              ))}
              <button
                type="button"
                disabled={procBlocks.length === 0}
                onClick={verifyStepPassiveBlocks}
                className="ml-auto px-3.5 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold disabled:opacity-45"
              >
                {isId ? 'Susun & Cek' : 'Check Blocks'}
              </button>
            </div>
          </div>
        ) : Array.isArray(activeStep.options) && activeStep.options.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {activeStep.options.map((opt, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => verifyStepOption(idx)}
                className="px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/70 text-xs font-medium text-[#F4F3EF]"
              >
                <RichStudyText text={opt} inlineOnly />
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={procInput}
              onChange={(e) => setProcInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  verifyStepText();
                }
              }}
              placeholder={isId ? 'Masukkan hasil langkah ini...' : 'Enter step result...'}
              className="flex-1 min-w-[180px] rounded-lg bg-[#17191C] border border-[#272A30] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#E8A838]"
            />
            {activeStep.unit && (
              <span className="font-mono text-xs text-[#94969C]">{activeStep.unit}</span>
            )}
            <button
              type="button"
              onClick={verifyStepText}
              disabled={!procInput.trim()}
              className="px-3.5 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold disabled:opacity-45"
            >
              {isId ? 'Cek Langkah' : 'Check Step'}
            </button>
          </div>
        )}

        {procFeedback && (
          <div
            className={`rounded-lg px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 border ${
              procFeedback.ok
                ? 'bg-[#0F211B] border-[#34D399]/50 text-[#34D399]'
                : 'bg-[#261214] border-[#F87171]/50 text-[#FCA5A5]'
            }`}
          >
            <span className="flex-1">
              <RichStudyText text={procFeedback.msg} inlineOnly />
            </span>
            {procFeedback.ok && (
              <button
                type="button"
                onClick={advanceStep}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#34D399] text-[#071A10] font-semibold"
              >
                {procStepIdx + 1 < proceduralSteps.length
                  ? isId
                    ? 'Langkah Berikutnya'
                    : 'Next Step'
                  : isId
                  ? 'Selesai · Pilih Jawaban Akhir'
                  : 'Done · Final Answer'}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderEvidenceGateNotice = () => {
    if (!lockedPreEvidence) return null;
    return (
      <div className="rounded-lg bg-[#17191C] border border-[#E8A838]/40 px-4 py-3 flex items-center gap-2.5 text-xs text-[#FBBF24]">
        <Lock className="w-4 h-4 shrink-0" />
        <span>
          {isId
            ? 'Klik kalimat bukti pada teks bacaan di atas (atau tekan "Lewati Mode Bukti") untuk membuka pilihan jawaban.'
            : 'Click the evidence sentence in the passage above (or click "Skip Evidence") to unlock answering.'}
        </span>
      </div>
    );
  };

  // -------------------------------------------------------------
  // 1. SINGLE CHOICE (Pilihan Ganda - Satu Jawaban Benar, 4 atau 5 Opsi A-E)
  // -------------------------------------------------------------
  if (qType === 'single_choice') {
    const selectedIdx = isAnswered
      ? question.userAnswerIndex ?? localSingleIndex
      : isExamMode
      ? draftSubmission?.singleIndex ?? localSingleIndex
      : null;

    return (
      <div className="space-y-4">
        {renderProceduralBlock()}
        {renderEvidenceGateNotice()}
        <div className={`grid grid-cols-1 md:grid-cols-2 gap-3.5 ${lockedPreEvidence ? 'opacity-45 pointer-events-none' : ''}`}>
          {question.options.map((opt, idx) => {
            const isCorrect = idx === question.correctIndex;
            const isSelected = selectedIdx === idx;
            const letterLabel = String.fromCharCode(65 + idx);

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
            } else if (isExamMode && isSelected) {
              cardClasses = 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]';
              badgeClasses = 'bg-[#E8A838] text-[#111214]';
            }

            return (
              <motion.button
                key={idx}
                type="button"
                disabled={isAnswered || lockedPreEvidence}
                whileHover={!isAnswered && !lockedPreEvidence ? { y: -1 } : undefined}
                whileTap={!isAnswered && !lockedPreEvidence ? { scale: 0.99 } : undefined}
                animate={
                  isAnswered && isSelected && !isCorrect
                    ? { x: [0, -5, 5, -3, 3, 0] }
                    : isAnswered && isCorrect
                    ? { scale: [1, 1.01, 1] }
                    : undefined
                }
                transition={{ duration: 0.18 }}
                onClick={() => {
                  if (isAnswered || lockedPreEvidence) return;
                  if (isExamMode) {
                    setLocalSingleIndex(idx);
                    onChangeDraft?.({ singleIndex: idx });
                  } else {
                    setLocalSingleIndex(idx);
                    onSubmit?.({ singleIndex: idx });
                  }
                }}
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
                    letterLabel
                  )}
                </span>
                <span className="text-[15px] font-medium leading-snug flex-1">
                  <RichStudyText text={opt} inlineOnly />
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // 2. MULTIPLE CHOICE (Pilihan Ganda Kompleks - Jawaban > 1)
  // -------------------------------------------------------------
  if (qType === 'multiple_choice') {
    const selectedIndices = isAnswered
      ? question.userSelectedIndices || []
      : isExamMode
      ? draftSubmission?.multipleIndices || localMultiple
      : localMultiple;

    const correctIndicesSet = new Set(
      Array.isArray(question.correctIndices) && question.correctIndices.length > 0
        ? question.correctIndices
        : [question.correctIndex]
    );

    const exactNeed =
      typeof question.expectedSelectCount === 'number' && question.expectedSelectCount > 0
        ? question.expectedSelectCount
        : null;

    const toggleOption = (idx: number) => {
      if (isAnswered || lockedPreEvidence) return;
      const next = selectedIndices.includes(idx)
        ? selectedIndices.filter((i) => i !== idx)
        : [...selectedIndices, idx].sort((a, b) => a - b);
      setLocalMultiple(next);
      if (isExamMode) {
        onChangeDraft?.({ multipleIndices: next });
      }
    };

    const submitDisabled = exactNeed
      ? selectedIndices.length !== exactNeed
      : selectedIndices.length === 0;

    return (
      <div className="space-y-4">
        {renderEvidenceGateNotice()}
        <div className="flex items-center justify-between text-xs text-[#94969C]">
          <span>
            {exactNeed
              ? isId
                ? `Pilihan Ganda Kompleks (MCMA): Pilih TEPAT ${exactNeed} jawaban yang benar.`
                : `Multiple Select: Choose EXACTLY ${exactNeed} correct answers.`
              : isId
                ? 'Pilihan Ganda Kompleks: Centang semua jawaban yang benar.'
                : 'Multiple Select: Check all correct statements.'}
          </span>
          <span className="font-mono tabular-nums text-[#E8A838]">
            {exactNeed
              ? `${selectedIndices.length}/${exactNeed} ${isId ? 'dipilih' : 'selected'}`
              : `${selectedIndices.length} ${isId ? 'dipilih' : 'selected'}`}
          </span>
        </div>

        <div className={`space-y-3 ${lockedPreEvidence ? 'opacity-45 pointer-events-none' : ''}`}>
          {question.options.map((opt, idx) => {
            const isSelected = selectedIndices.includes(idx);
            const isCorrect = correctIndicesSet.has(idx);

            let cardClasses =
              'bg-[#17191C] border-[#272A30] hover:border-[#E8A838]/70 hover:bg-[#1E2025] text-[#F4F3EF]';
            let checkClasses = 'border-[#3E424B] bg-[#0E0F11] text-transparent';

            if (isSelected) {
              cardClasses = 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]';
              checkClasses = 'border-[#E8A838] bg-[#E8A838] text-[#111214]';
            }

            if (isAnswered) {
              if (isCorrect) {
                cardClasses =
                  'bg-[#0F211B] border-[#34D399] text-[#F4F3EF]';
                checkClasses = 'border-[#34D399] bg-[#34D399] text-[#071A10]';
              } else if (isSelected && !isCorrect) {
                cardClasses = 'bg-[#261214] border-[#F87171] text-[#F4F3EF]';
                checkClasses = 'border-[#F87171] bg-[#F87171] text-[#1F0911]';
              } else {
                cardClasses = 'bg-[#141619] border-[#22252A] text-[#686B73] opacity-75';
                checkClasses = 'border-[#272A30] bg-[#141619] text-transparent';
              }
            }

            return (
              <motion.button
                key={idx}
                type="button"
                disabled={isAnswered}
                whileHover={!isAnswered ? { y: -1 } : undefined}
                whileTap={!isAnswered ? { scale: 0.99 } : undefined}
                onClick={() => toggleOption(idx)}
                className={`w-full rounded-xl border px-4 py-3.5 text-left transition-colors duration-150 flex items-center gap-3.5 ${cardClasses}`}
              >
                <div
                  className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors ${checkClasses}`}
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                </div>
                <span className="text-[15px] font-medium leading-snug flex-1">
                  <RichStudyText text={opt} inlineOnly />
                </span>
                {isAnswered && (
                  <span className="text-xs font-mono font-semibold shrink-0">
                    {isCorrect ? (
                      <span className="text-[#34D399]">
                        {isId ? 'Kunci' : 'Correct'}
                      </span>
                    ) : isSelected ? (
                      <span className="text-[#F87171]">
                        {isId ? 'Salah' : 'Wrong'}
                      </span>
                    ) : null}
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>

        {!isAnswered && !isExamMode && (
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={submitDisabled || lockedPreEvidence}
              onClick={() => onSubmit?.({ multipleIndices: selectedIndices })}
              className="px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-45"
            >
              {isId ? 'Periksa Jawaban' : 'Submit Answer'}
            </button>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // 3. MATCHING (Menjodohkan - Pasangkan Kiri & Kanan)
  // -------------------------------------------------------------
  if (qType === 'matching') {
    const pairs = question.matchingPairs || [];
    const rightOptions =
      question.matchingRightOptions ||
      shuffleStringArrayDeterministic(
        pairs.map((p) => p.right),
        question.id
      );

    const matchState = isAnswered
      ? question.userMatchingAnswers || {}
      : isExamMode
      ? draftSubmission?.matchingAnswers || localMatching
      : localMatching;

    const assignedRights = new Set(Object.values(matchState));
    const allPaired = pairs.length > 0 && pairs.every((p) => Boolean(matchState[p.id]));

    const handleLeftClick = (leftId: string) => {
      if (isAnswered) return;
      if (activeMatchingLeftId === leftId) {
        setActiveMatchingLeftId(null);
      } else {
        setActiveMatchingLeftId(leftId);
      }
    };

    const handleRightClick = (rightText: string) => {
      if (isAnswered) return;
      if (!activeMatchingLeftId) return;

      const next = { ...matchState };
      // If rightText is already used by another leftId, swap or clear
      for (const [k, v] of Object.entries(next)) {
        if (v === rightText) {
          delete next[k];
        }
      }
      next[activeMatchingLeftId] = rightText;
      setLocalMatching(next);
      setActiveMatchingLeftId(null);
      if (isExamMode) {
        onChangeDraft?.({ matchingAnswers: next });
      }
    };

    const handleRemovePair = (leftId: string) => {
      if (isAnswered) return;
      const next = { ...matchState };
      delete next[leftId];
      setLocalMatching(next);
      if (isExamMode) {
        onChangeDraft?.({ matchingAnswers: next });
      }
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94969C]">
          <span>
            {isId
              ? 'Menjodohkan: Klik item di kolom kiri, lalu klik pasangannya di kolom kanan.'
              : 'Matching: Click an item on the left, then click its pair on the right.'}
          </span>
          {!isAnswered && Object.keys(matchState).length > 0 && (
            <button
              type="button"
              onClick={() => {
                setLocalMatching({});
                setActiveMatchingLeftId(null);
                if (isExamMode) onChangeDraft?.({ matchingAnswers: {} });
              }}
              className="inline-flex items-center gap-1 text-[#D4D3CE] hover:text-[#F4F3EF]"
            >
              <RotateCcw className="w-3 h-3" />
              {isId ? 'Reset Pasangan' : 'Reset Pairs'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left Column (Prompts) */}
          <div className="space-y-2.5">
            <span className="text-xs font-mono font-semibold text-[#E8A838] uppercase tracking-wider block mb-1">
              {isId ? 'Kolom Kiri' : 'Left Items'}
            </span>
            {pairs.map((p, idx) => {
              const pairedRight = matchState[p.id];
              const isActive = activeMatchingLeftId === p.id;
              const isPairCorrect = isAnswered && pairedRight === p.right;
              const isPairWrong = isAnswered && pairedRight && pairedRight !== p.right;

              let cardClasses = 'bg-[#17191C] border-[#272A30] hover:border-[#E8A838]/60';
              if (isActive) cardClasses = 'bg-[#1E2025] border-[#E8A838] ring-1 ring-[#E8A838]';
              if (isAnswered) {
                if (isPairCorrect) cardClasses = 'bg-[#0F211B] border-[#34D399]';
                else if (isPairWrong) cardClasses = 'bg-[#261214] border-[#F87171]';
                else cardClasses = 'bg-[#141619] border-[#22252A] opacity-75';
              }

              return (
                <div
                  key={p.id}
                  onClick={() => handleLeftClick(p.id)}
                  className={`rounded-xl border p-3.5 transition-colors cursor-pointer select-none space-y-2 ${cardClasses}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-bold text-[#94969C]">
                      #{idx + 1}
                    </span>
                    {pairedRight && !isAnswered && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemovePair(p.id);
                        }}
                        className="text-[11px] text-[#94969C] hover:text-[#F87171]"
                      >
                        {isId ? 'Hapus' : 'Remove'}
                      </button>
                    )}
                  </div>
                  <div className="text-sm font-medium text-[#F4F3EF]">
                    <RichStudyText text={p.left} inlineOnly />
                  </div>
                  <div className="pt-1.5 border-t border-[#272A30] flex items-center justify-between text-xs font-mono">
                    <span className="text-[#94969C]">{isId ? 'Pasangan:' : 'Pair:'}</span>
                    <span
                      className={`truncate max-w-[240px] font-sans font-medium ${
                        !pairedRight
                          ? 'text-[#686B73] italic'
                          : isAnswered && isPairCorrect
                          ? 'text-[#34D399]'
                          : isAnswered && isPairWrong
                          ? 'text-[#F87171]'
                          : 'text-[#E8A838]'
                      }`}
                    >
                      {pairedRight || (isId ? '(Belum dipasangkan)' : '(Unpaired)')}
                    </span>
                  </div>
                  {isAnswered && !isPairCorrect && (
                    <div className="text-xs text-[#34D399] font-sans">
                      {isId ? 'Kunci:' : 'Correct:'} {p.right}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right Column (Options Bank) */}
          <div className="space-y-2.5">
            <span className="text-xs font-mono font-semibold text-[#E8A838] uppercase tracking-wider block mb-1">
              {isId ? 'Kolom Kanan (Pilihan Pasangan)' : 'Right Options'}
            </span>
            {rightOptions.map((opt, rIdx) => {
              const isUsed = assignedRights.has(opt);
              const canSelect = !isAnswered && Boolean(activeMatchingLeftId);

              return (
                <button
                  key={rIdx}
                  type="button"
                  disabled={isAnswered || !activeMatchingLeftId}
                  onClick={() => handleRightClick(opt)}
                  className={`w-full rounded-xl border p-3.5 text-left text-sm transition-colors ${
                    isUsed
                      ? 'bg-[#1E2025]/50 border-[#343840] text-[#94969C]'
                      : canSelect
                      ? 'bg-[#17191C] border-[#272A30] hover:border-[#E8A838] hover:bg-[#1E2025] text-[#F4F3EF]'
                      : 'bg-[#141619] border-[#22252A] text-[#94969C]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span className="font-mono text-xs font-semibold text-[#94969C] shrink-0 mt-0.5">
                      {String.fromCharCode(65 + rIdx)}.
                    </span>
                    <span className="flex-1 font-medium leading-relaxed">
                      <RichStudyText text={opt} inlineOnly />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {!isAnswered && !isExamMode && (
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={!allPaired}
              onClick={() => onSubmit?.({ matchingAnswers: matchState })}
              className="px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-45"
            >
              {isId ? 'Periksa Jawaban' : 'Submit Answer'}
            </button>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // 4. DRAG AND DROP (Menyeret/Memasangkan Jawaban ke Rumpang)
  // -------------------------------------------------------------
  if (qType === 'drag_drop') {
    const config = question.dragDropConfig || { slots: [], tokens: [] };
    const slots = config.slots;
    const tokens = config.tokens;

    const dragDropState = isAnswered
      ? question.userDragDropAnswers || {}
      : isExamMode
      ? draftSubmission?.dragDropAnswers || localDragDrop
      : localDragDrop;

    const assignedTokenIds = new Set(Object.values(dragDropState));
    const tokenMap = new Map(tokens.map((t) => [t.id, t.text]));
    const allFilled = slots.length > 0 && slots.every((s) => Boolean(dragDropState[s.id]));

    const handleSelectToken = (tokenId: string) => {
      if (isAnswered) return;
      setActiveSelectedTokenId((prev) => (prev === tokenId ? null : tokenId));
    };

    const handlePlaceTokenInSlot = (slotId: string, tokenId?: string) => {
      if (isAnswered) return;
      const tId = tokenId || activeSelectedTokenId;
      if (!tId) return;

      const next = { ...dragDropState };
      // Clear token if assigned elsewhere
      for (const [k, v] of Object.entries(next)) {
        if (v === tId) delete next[k];
      }
      next[slotId] = tId;
      setLocalDragDrop(next);
      setActiveSelectedTokenId(null);
      if (isExamMode) onChangeDraft?.({ dragDropAnswers: next });
    };

    const handleClearSlot = (slotId: string) => {
      if (isAnswered) return;
      const next = { ...dragDropState };
      delete next[slotId];
      setLocalDragDrop(next);
      if (isExamMode) onChangeDraft?.({ dragDropAnswers: next });
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94969C]">
          <span>
            {isId
              ? 'Drag & Drop: Seret token kata ke slot rumpang, atau klik token lalu klik slot tujuan.'
              : 'Drag & Drop: Drag a token into a slot, or click a token then click the target slot.'}
          </span>
          {!isAnswered && Object.keys(dragDropState).length > 0 && (
            <button
              type="button"
              onClick={() => {
                setLocalDragDrop({});
                setActiveSelectedTokenId(null);
                if (isExamMode) onChangeDraft?.({ dragDropAnswers: {} });
              }}
              className="inline-flex items-center gap-1 text-[#D4D3CE] hover:text-[#F4F3EF]"
            >
              <RotateCcw className="w-3 h-3" />
              {isId ? 'Reset Slot' : 'Reset Slots'}
            </button>
          )}
        </div>

        {/* Token Bank */}
        <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-2">
          <span className="text-xs font-mono font-semibold text-[#94969C] uppercase tracking-wider block">
            {isId ? 'Bank Jawaban' : 'Answer Tokens'}
          </span>
          <div className="flex flex-wrap gap-2.5">
            {tokens.map((tok) => {
              const isUsed = assignedTokenIds.has(tok.id);
              const isSelected = activeSelectedTokenId === tok.id;

              return (
                <div
                  key={tok.id}
                  draggable={!isAnswered && !isUsed}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', tok.id);
                  }}
                  onClick={() => handleSelectToken(tok.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium transition-all select-none cursor-pointer ${
                    isUsed
                      ? 'bg-[#141619] border-[#22252A] text-[#686B73] opacity-45 cursor-not-allowed'
                      : isSelected
                      ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF] shadow-lg ring-1 ring-[#E8A838]'
                      : 'bg-[#17191C] border-[#272A30] hover:border-[#E8A838]/60 text-[#F4F3EF]'
                  }`}
                >
                  <GripVertical className="w-3.5 h-3.5 text-[#94969C]" />
                  <span>{tok.text}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Target Slots */}
        <div className="space-y-3">
          {slots.map((slot, sIdx) => {
            const placedTokenId = dragDropState[slot.id];
            const placedTokenText = placedTokenId ? tokenMap.get(placedTokenId) : undefined;
            const isCorrect = isAnswered && placedTokenId === slot.correctTokenId;
            const isWrong = isAnswered && placedTokenId && placedTokenId !== slot.correctTokenId;
            const correctText = tokenMap.get(slot.correctTokenId);

            let slotBorder = 'border-[#272A30] hover:border-[#E8A838]/50';
            if (activeSelectedTokenId) slotBorder = 'border-[#E8A838] bg-[#1E2025]/30';
            if (isAnswered) {
              if (isCorrect) slotBorder = 'border-[#34D399] bg-[#0F211B]/40';
              else if (isWrong) slotBorder = 'border-[#F87171] bg-[#261214]/40';
            }

            return (
              <div
                key={slot.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const tokId = e.dataTransfer.getData('text/plain');
                  if (tokId) handlePlaceTokenInSlot(slot.id, tokId);
                }}
                onClick={() => {
                  if (activeSelectedTokenId) {
                    handlePlaceTokenInSlot(slot.id, activeSelectedTokenId);
                  }
                }}
                className={`rounded-xl border p-4 transition-colors space-y-2.5 bg-[#17191C] ${slotBorder}`}
              >
                <div className="flex items-center justify-between text-xs font-mono text-[#94969C]">
                  <span>Slot #{sIdx + 1}</span>
                  {placedTokenId && !isAnswered && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClearSlot(slot.id);
                      }}
                      className="text-[#94969C] hover:text-[#F87171]"
                    >
                      {isId ? 'Kosongkan' : 'Clear'}
                    </button>
                  )}
                </div>

                <div className="text-sm font-medium text-[#D4D3CE] leading-relaxed">
                  <RichStudyText text={slot.prompt} inlineOnly />
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <span className="text-xs text-[#94969C] font-mono">
                    {isId ? 'Isian:' : 'Value:'}
                  </span>
                  <div
                    className={`px-3 py-1.5 rounded-lg border text-sm font-semibold min-w-[140px] text-center ${
                      placedTokenText
                        ? isAnswered && isCorrect
                          ? 'bg-[#0F211B] border-[#34D399] text-[#34D399]'
                          : isAnswered && isWrong
                          ? 'bg-[#261214] border-[#F87171] text-[#F87171]'
                          : 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                        : 'bg-[#0E0F11] border-dashed border-[#343840] text-[#686B73]'
                    }`}
                  >
                    {placedTokenText || (isId ? '[ Tempatkan Token ]' : '[ Drop Token Here ]')}
                  </div>
                </div>

                {isAnswered && isWrong && correctText && (
                  <div className="text-xs text-[#34D399] font-sans">
                    {isId ? 'Kunci Benar:' : 'Correct Token:'} {correctText}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!isAnswered && !isExamMode && (
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={!allFilled}
              onClick={() => onSubmit?.({ dragDropAnswers: dragDropState })}
              className="px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-45"
            >
              {isId ? 'Periksa Jawaban' : 'Submit Answer'}
            </button>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // 5. CATEGORICAL MATRIX (Matriks Pernyataan: True/False atau Fact/Opinion)
  // -------------------------------------------------------------
  if (qType === 'categorical_matrix') {
    const cfg = question.matrixConfig || { columns: ['True', 'False'], rows: [] };
    const matrixState = isAnswered
      ? question.userMatrixAnswers || {}
      : isExamMode
      ? draftSubmission?.matrixAnswers || localMatrix
      : localMatrix;
    const allSelected =
      cfg.rows.length > 0 && cfg.rows.every((r) => typeof matrixState[r.id] === 'number');

    const handlePickCell = (rowId: string, colIdx: 0 | 1) => {
      if (isAnswered || lockedPreEvidence) return;
      const next = { ...matrixState, [rowId]: colIdx };
      setLocalMatrix(next);
      if (isExamMode) onChangeDraft?.({ matrixAnswers: next });
    };

    return (
      <div className="space-y-4">
        {renderEvidenceGateNotice()}
        <div className="text-xs text-[#94969C]">
          {isId
            ? `Matriks Kategori: Pilih "${cfg.columns[0]}" atau "${cfg.columns[1]}" untuk setiap pernyataan.`
            : `Categorical Matrix: Classify each statement as "${cfg.columns[0]}" or "${cfg.columns[1]}".`}
        </div>

        <div className={`rounded-xl bg-[#17191C] border border-[#272A30] overflow-x-auto ${lockedPreEvidence ? 'opacity-45 pointer-events-none' : ''}`}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[#272A30] bg-[#141619] text-xs font-mono text-[#94969C] text-left">
                <th className="px-4 py-3 w-10">#</th>
                <th className="px-4 py-3">{isId ? 'Pernyataan' : 'Statement'}</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">{cfg.columns[0]}</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">{cfg.columns[1]}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#22252A]">
              {cfg.rows.map((row, rIdx) => {
                const chosen = matrixState[row.id];
                const isRowCorrect = isAnswered && chosen === row.correctColumnIndex;
                return (
                  <tr
                    key={row.id}
                    className={
                      isAnswered
                        ? isRowCorrect
                          ? 'bg-[#0F211B]/45'
                          : 'bg-[#261214]/45'
                        : ''
                    }
                  >
                    <td className="px-4 py-3 font-mono tabular-nums text-xs text-[#94969C] align-top">
                      {rIdx + 1}.
                    </td>
                    <td className="px-4 py-3 text-[#F4F3EF] align-top space-y-1">
                      <RichStudyText text={row.statement} inlineOnly />
                      {isAnswered && (
                        <p className={`text-xs mt-1 ${isRowCorrect ? 'text-[#34D399]' : 'text-[#FCA5A5]'}`}>
                          {isId ? 'Kunci:' : 'Key:'} {cfg.columns[row.correctColumnIndex]}
                          {row.explanation ? ` — ${row.explanation}` : ''}
                        </p>
                      )}
                    </td>
                    {([0, 1] as const).map((colIdx) => {
                      const active = chosen === colIdx;
                      const isKey = row.correctColumnIndex === colIdx;
                      return (
                        <td key={colIdx} className="px-4 py-3 text-center align-middle">
                          <button
                            type="button"
                            disabled={isAnswered || lockedPreEvidence}
                            onClick={() => handlePickCell(row.id, colIdx)}
                            className={`w-7 h-7 rounded-full border inline-flex items-center justify-center transition-colors ${
                              isAnswered
                                ? isKey
                                  ? 'bg-[#34D399] border-[#34D399] text-[#071A10]'
                                  : active
                                    ? 'bg-[#F87171] border-[#F87171] text-[#1F0911]'
                                    : 'bg-[#0E0F11] border-[#272A30] text-transparent'
                                : active
                                  ? 'bg-[#E8A838] border-[#E8A838] text-[#111214]'
                                  : 'bg-[#0E0F11] border-[#343840] hover:border-[#E8A838]'
                            }`}
                            aria-label={`${row.statement} - ${cfg.columns[colIdx]}`}
                          >
                            {(active || (isAnswered && isKey)) && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!isAnswered && !isExamMode && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={!allSelected || lockedPreEvidence}
              onClick={() => onSubmit?.({ matrixAnswers: matrixState })}
              className="px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-45"
            >
              {isId ? 'Periksa Matriks' : 'Submit Matrix'}
            </button>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // 6. ACTIVE <-> PASSIVE REWRITE (Transformasi Kalimat + Rubrik)
  // -------------------------------------------------------------
  if (qType === 'active_passive_rewrite') {
    const rw = question.rewriteConfig;
    const rewriteVal = isAnswered
      ? question.userRewriteAnswer || ''
      : isExamMode
      ? draftSubmission?.rewriteAnswer ?? localRewrite
      : localRewrite;
    const evalRw = question.rewriteEvaluation || evalResult?.updatedFields?.rewriteEvaluation;

    return (
      <div className="space-y-4">
        {renderProceduralBlock()}
        {rw && (
          <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="text-[#E8A838] font-semibold">
                {rw.direction === 'active_to_passive'
                  ? 'Active → Passive Rewrite'
                  : 'Passive → Active Rewrite'}
              </span>
              <span className="text-[#94969C]">{rw.targetTense}</span>
            </div>
            <p className="text-sm font-medium text-[#F4F3EF]">"{rw.sourceSentence}"</p>
            {rw.allowOptionalByAgent !== false && rw.direction === 'active_to_passive' && (
              <p className="text-[11px] text-[#94969C]">
                {isId
                  ? 'Catatan: Pelengkap "by + pelaku" boleh ditulis atau dihilangkan bila tidak esensial.'
                  : 'Note: Optional "by + agent" may be included or omitted.'}
              </p>
            )}
          </div>
        )}

        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
          <textarea
            rows={2}
            disabled={isAnswered}
            value={rewriteVal}
            onChange={(e) => {
              const v = e.target.value;
              setLocalRewrite(v);
              if (isExamMode) onChangeDraft?.({ rewriteAnswer: v });
            }}
            placeholder={
              isId
                ? 'Tulis kalimat hasil transformasi dengan lengkap...'
                : 'Type your transformed sentence here...'
            }
            className={`w-full rounded-lg bg-[#0E0F11] border px-4 py-3 text-sm text-[#F4F3EF] focus:outline-none resize-none ${
              isAnswered
                ? evalResult?.isCorrect
                  ? 'border-[#34D399] bg-[#0F211B]/40'
                  : 'border-[#F87171] bg-[#261214]/40'
                : 'border-[#272A30] focus:border-[#E8A838]'
            }`}
          />

          {!isAnswered && !isExamMode && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!rewriteVal.trim()}
                onClick={() => onSubmit?.({ rewriteAnswer: rewriteVal })}
                className="px-5 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold disabled:opacity-45"
              >
                {isId ? 'Periksa Kalimat' : 'Check Sentence'}
              </button>
            </div>
          )}

          {isAnswered && (
            <div className="pt-3 border-t border-[#272A30] space-y-2.5 text-xs">
              {evalRw && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                  {[
                    ['Tense', evalRw.passedTense],
                    ['Aux + V3 / Voice', evalRw.passedVoiceV3],
                    ['Subj ↔ Obj / Case', evalRw.passedObjectSubjectSwap],
                    ['"by" Agent', evalRw.passedByAgent],
                  ].map(([label, ok]) => (
                    <div
                      key={String(label)}
                      className={`rounded-lg px-2.5 py-1.5 border flex items-center justify-between gap-1 ${
                        ok
                          ? 'bg-[#0F211B]/60 border-[#34D399]/40 text-[#6EE7B7]'
                          : 'bg-[#261214]/60 border-[#F87171]/40 text-[#FCA5A5]'
                      }`}
                    >
                      <span>{label}</span>
                      <span>{ok ? 'OK' : 'X'}</span>
                    </div>
                  ))}
                </div>
              )}

              {evalRw?.feedback && (
                <p className="text-[#D4D3CE]">{evalRw.feedback}</p>
              )}
              {evalRw?.errorTag && !evalRw.isCorrect && (
                <p className="font-mono text-[#FBBF24]">
                  {isId ? 'Tag Analisis: ' : 'Error Tag: '}
                  {getMisconceptionLabel(evalRw.errorTag, isId)}
                </p>
              )}
              {rw && (
                <div className="text-[#34D399]">
                  <strong>{isId ? 'Kalimat Acuan:' : 'Expected:'}</strong> {rw.expectedAnswer}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // 7. SHORT ANSWER (Isian Singkat - Ketik Nilai / Istilah / Cloze)
  // -------------------------------------------------------------
  const shortAnswerVal = isAnswered
    ? question.userShortAnswer || ''
    : isExamMode
    ? draftSubmission?.shortAnswer ?? localShortAnswer
    : localShortAnswer;

  const handleShortChange = (val: string) => {
    if (isAnswered) return;
    setLocalShortAnswer(val);
    if (isExamMode) onChangeDraft?.({ shortAnswer: val });
  };

  const handleShortSubmit = () => {
    if (isAnswered || !shortAnswerVal.trim() || lockedPreEvidence) return;
    onSubmit?.({ shortAnswer: shortAnswerVal });
  };

  return (
    <div className="space-y-4">
      {renderProceduralBlock()}
      {renderEvidenceGateNotice()}
      <div className="text-xs text-[#94969C]">
        {isId
          ? 'Isian Singkat: Ketik jawaban singkat Anda di bawah ini (misal hasil hitungan atau istilah tepat).'
          : 'Short Answer: Type your concise answer below (e.g. calculation result or exact term).'}
      </div>

      <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <input
              type="text"
              disabled={isAnswered}
              value={shortAnswerVal}
              onChange={(e) => handleShortChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleShortSubmit();
                }
              }}
              placeholder={
                question.shortAnswerConfig?.placeholder ||
                (isId ? 'Ketik jawaban Anda di sini...' : 'Type your answer here...')
              }
              className={`w-full rounded-lg bg-[#0E0F11] border px-4 py-3 text-sm text-[#F4F3EF] font-mono focus:outline-none transition-colors ${
                isAnswered
                  ? evalResult?.isCorrect
                    ? 'border-[#34D399] bg-[#0F211B]/40 text-[#34D399]'
                    : 'border-[#F87171] bg-[#261214]/40 text-[#F87171]'
                  : 'border-[#272A30] focus:border-[#E8A838]'
              }`}
            />
          </div>

          {question.shortAnswerConfig?.unit && (
            <span className="font-mono text-sm text-[#E8A838] px-3 py-2 rounded-lg bg-[#0E0F11] border border-[#272A30] shrink-0">
              {question.shortAnswerConfig.unit}
            </span>
          )}

          {!isAnswered && !isExamMode && (
            <button
              type="button"
              disabled={!shortAnswerVal.trim()}
              onClick={handleShortSubmit}
              className="px-5 py-3 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-45 shrink-0"
            >
              {isId ? 'Periksa' : 'Submit'}
            </button>
          )}
        </div>

        {isAnswered && (
          <div className="pt-2 border-t border-[#272A30] space-y-1.5 text-xs">
            {evalResult?.unitMismatch && evalResult.expectedUnit && (
              <div className="text-[#FBBF24] font-medium">
                {isId
                  ? `Angka sudah dalam toleransi ±1%, tetapi satuan harus "${evalResult.expectedUnit}".`
                  : `Numeric value is within ±1% tolerance, but the required unit is "${evalResult.expectedUnit}".`}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-[#94969C]">
                {isId ? 'Kunci Jawaban yang Diterima:' : 'Accepted Answer(s):'}
              </span>
              <span className="font-mono font-bold text-[#34D399]">
                {(question.shortAnswerConfig?.acceptedAnswers || []).join(' / ')}
                {question.shortAnswerConfig?.unit ? ` ${question.shortAnswerConfig.unit}` : ''}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import type {
  ActiveLearningContext,
  ApiKeySlot,
  FeynmanSession,
  LearningEvidenceEvent,
  SlotModelOverrides,
  StudySet,
  UiLanguage,
} from '../types';
import {
  abandonActiveLearning,
  ACTIVITY_REGISTRY,
  buildConceptualContrastPayload,
  buildPredictAndExplorePayload,
  buildRapidGuidedProblemPayload,
  buildTransferChallengePayload,
  type ConceptualContrastResult,
  type PredictAndExploreResult,
  type RapidGuidedProblemResult,
  submitConceptualContrast,
  submitPredictAndExplore,
  submitRapidGuidedProblem,
  submitTransferChallenge,
  type TransferChallengeResult,
} from '../utils/activeLearning';
import { resolveSectionsForConcept } from '../utils/knowledgeArchitecture';
import { FeynmanCoachPanel } from './FeynmanCoachPanel';
import {
  AlertCircle,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  GitCompare,
  HelpCircle,
  Info,
  ListChecks,
  PenLine,
  Target,
  X,
  XCircle,
} from 'lucide-react';

interface ActiveLearningDrawerProps {
  context: ActiveLearningContext;
  studySet: StudySet;
  uiLang: UiLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onSaveFeynmanSession: (key: string, session: FeynmanSession) => void;
  onComplete: (
    completedContext: ActiveLearningContext,
    events?: LearningEvidenceEvent | LearningEvidenceEvent[]
  ) => void;
  onAbandon: (abandonedContext: ActiveLearningContext, event: LearningEvidenceEvent) => void;
  onLaunchConceptDrill?: (conceptId: string, conceptLabel: string) => void;
  onOpenStudyGuideSection?: (sectionId: string) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const ActiveLearningDrawer: React.FC<ActiveLearningDrawerProps> = ({
  context,
  studySet,
  uiLang,
  slots,
  activeSlotIndex,
  selectedModel,
  slotModelOverrides,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onSaveFeynmanSession,
  onComplete,
  onAbandon,
  onLaunchConceptDrill,
  onOpenStudyGuideSection,
}) => {
  const isId = uiLang === 'id';
  const def = ACTIVITY_REGISTRY[context.pattern];
  const [feynmanEvaluated, setFeynmanEvaluated] = useState(false);

  // Rapid Guided Problem Solving state (all helpers strictly optional)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [shortAnswer, setShortAnswer] = useState('');
  const [hintsShownCount, setHintsShownCount] = useState(0);
  const [showSolutionSteps, setShowSolutionSteps] = useState(false);
  const [solutionExposedBeforeAnswer, setSolutionExposedBeforeAnswer] = useState(false);
  const [showOptionalTools, setShowOptionalTools] = useState(false);
  const [optionalNote, setOptionalNote] = useState('');
  const [optionalConfidence, setOptionalConfidence] = useState<number | null>(null);
  const [guidedResult, setGuidedResult] = useState<RapidGuidedProblemResult | null>(null);

  // Conceptual Contrast state
  const [contrastAnswers, setContrastAnswers] = useState<Record<string, 'primary' | 'counterpart'>>({});
  const [showContrastRef, setShowContrastRef] = useState(false);
  const [contrastRefViewedBefore, setContrastRefViewedBefore] = useState(false);
  const [contrastReflection, setContrastReflection] = useState('');
  const [contrastResult, setContrastResult] = useState<ConceptualContrastResult | null>(null);

  // Predict & Explore state
  const [predictChoiceIdx, setPredictChoiceIdx] = useState<number | null>(null);
  const [predictOpenText, setPredictOpenText] = useState('');
  const [predictRevealed, setPredictRevealed] = useState(false);
  const [predictSelfRating, setPredictSelfRating] = useState<'accurate' | 'partial' | 'incorrect' | null>(null);
  const [predictResult, setPredictResult] = useState<PredictAndExploreResult | null>(null);

  // Transfer Challenge state
  const [transferIdx, setTransferIdx] = useState<number | null>(null);
  const [transferMulti, setTransferMulti] = useState<number[]>([]);
  const [transferShort, setTransferShort] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [transferSelfRating, setTransferSelfRating] = useState<'strong' | 'developing' | 'needs_work' | null>(null);
  const [transferResult, setTransferResult] = useState<TransferChallengeResult | null>(null);

  const targetQuestion = useMemo(
    () => (context.questionId ? studySet.questions.find((q) => q.id === context.questionId) : undefined),
    [studySet.questions, context.questionId]
  );
  const targetConcept = useMemo(
    () => studySet.knowledgeGraph?.nodes.find((n) => n.id === context.primaryConceptId) ?? null,
    [studySet.knowledgeGraph, context.primaryConceptId]
  );
  const primarySection = useMemo(
    () => resolveSectionsForConcept(studySet.studyGuide, context.primaryConceptId)[0]?.section ?? null,
    [studySet.studyGuide, context.primaryConceptId]
  );

  const guidedPayload = useMemo(
    () =>
      context.pattern === 'guided_application'
        ? buildRapidGuidedProblemPayload(studySet, context.primaryConceptId, targetQuestion)
        : null,
    [context.pattern, studySet, context.primaryConceptId, targetQuestion]
  );
  const contrastPayload = useMemo(
    () =>
      context.pattern === 'conceptual_contrast'
        ? buildConceptualContrastPayload(studySet, context.primaryConceptId)
        : null,
    [context.pattern, studySet, context.primaryConceptId]
  );
  const predictPayload = useMemo(
    () =>
      context.pattern === 'predict_and_explore'
        ? buildPredictAndExplorePayload(studySet, context.primaryConceptId, targetQuestion)
        : null,
    [context.pattern, studySet, context.primaryConceptId, targetQuestion]
  );
  const transferPayload = useMemo(
    () =>
      context.pattern === 'transfer_challenge'
        ? buildTransferChallengePayload(
            studySet,
            context.primaryConceptId,
            studySet.masteryRecords?.[context.primaryConceptId],
            context.questionId
          )
        : null,
    [context.pattern, studySet, context.primaryConceptId, context.questionId]
  );

  const finalizeIfSubmitted = (): boolean => {
    if (guidedResult) {
      onComplete(guidedResult.context, guidedResult.events);
      return true;
    }
    if (contrastResult) {
      onComplete(contrastResult.context, contrastResult.events);
      return true;
    }
    if (predictResult) {
      onComplete(predictResult.context, predictResult.events);
      return true;
    }
    if (transferResult) {
      onComplete(transferResult.context, transferResult.events);
      return true;
    }
    if (context.pattern === 'explain_back' && feynmanEvaluated) {
      onComplete({
        ...context,
        completionStatus: 'completed',
        completedAt: Date.now(),
        outcomeSummary: 'Penjelasan Feynman telah dievaluasi.',
      });
      return true;
    }
    return false;
  };

  const handleClose = () => {
    if (finalizeIfSubmitted()) return;
    const { context: abandoned, event } = abandonActiveLearning(context);
    onAbandon(abandoned, event);
  };

  const renderIcon = () => {
    switch (context.pattern) {
      case 'explain_back':
        return <Brain className="w-4 h-4 text-[#E8A838]" />;
      case 'guided_application':
        return <ListChecks className="w-4 h-4 text-[#E8A838]" />;
      case 'conceptual_contrast':
        return <GitCompare className="w-4 h-4 text-[#A78BFA]" />;
      case 'predict_and_explore':
        return <Eye className="w-4 h-4 text-[#60A5FA]" />;
      default:
        return <Compass className="w-4 h-4 text-[#34D399]" />;
    }
  };

  const renderConfidencePicker = (
    value: number | null,
    onChange: (v: number | null) => void,
    disabled = false
  ) => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-[#94969C]">
        <span>
          {isId
            ? 'Keyakinan diri (opsional · tidak memengaruhi skor mastery)'
            : 'Confidence (optional · never affects mastery score)'}
        </span>
        {value !== null && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(null)}
            className="text-[10px] text-[#686B73] hover:text-[#D4D3CE]"
          >
            {isId ? 'Hapus' : 'Clear'}
          </button>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            disabled={disabled}
            onClick={() => onChange(value === n ? null : n)}
            className={`w-8 h-7 rounded-md font-mono text-xs border transition-colors ${
              value === n
                ? 'bg-[#E8A838] text-[#111214] border-[#E8A838] font-semibold'
                : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <button
        type="button"
        aria-label={isId ? 'Tutup panel aktivitas' : 'Close activity panel'}
        onClick={handleClose}
        className="flex-1 cursor-default"
      />
      <motion.aside
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 28, stiffness: 280 }}
        className="w-full max-w-2xl bg-[#111214] border-l border-[#272A30] h-full flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#272A30] flex items-start justify-between gap-4 bg-[#17191C]">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#94969C]">
              {renderIcon()}
              <span>{isId ? def.labelId : def.labelEn}</span>
            </div>
            <h2 className="text-lg font-display font-semibold text-[#F4F3EF] truncate">
              {context.conceptLabel}
            </h2>
            <p className="text-xs text-[#94969C]">{isId ? def.descriptionId : def.descriptionEn}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#E8A838] text-[#94969C] hover:text-[#F4F3EF] transition-colors shrink-0"
            title={isId ? 'Tutup' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 1. Explain Back (optional, reuses FeynmanCoachPanel directly) */}
          {context.pattern === 'explain_back' && (
            <div className="space-y-3">
              <div className="rounded-lg bg-[#17191C] border border-[#272A30] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-[#94969C]">
                <Info className="w-3.5 h-3.5 text-[#E8A838] shrink-0 mt-0.5" />
                <span>
                  {isId
                    ? 'Aktivitas ini opsional. Penjelasan dievaluasi menggunakan rubrik AI tervalidasi; jawaban kosong atau terlalu singkat ditandai uncertain dan tidak masuk ke estimasi penguasaan.'
                    : 'This activity is optional. Explanations are scored with a validated AI rubric; blank or trivial replies are marked uncertain and excluded from mastery estimates.'}
                </span>
              </div>
              <FeynmanCoachPanel
                studySet={studySet}
                sessionKey={`al-feynman-${context.primaryConceptId || context.sessionId}`}
                topicTitle={context.conceptLabel}
                conceptContext={
                  [targetConcept?.definition, targetConcept?.summary, primarySection?.summary]
                    .filter(Boolean)
                    .join('\n\n') || undefined
                }
                sourceMaterialId={targetConcept?.sourceMaterialId}
                sourcePageNumber={targetConcept?.sourcePageNumber}
                sourceExcerpt={targetConcept?.sourceExcerpt}
                uiLang={uiLang}
                slots={slots}
                activeSlotIndex={activeSlotIndex}
                selectedModel={selectedModel}
                slotModelOverrides={slotModelOverrides}
                onSlotsChange={onSlotsChange}
                onActiveSlotChange={onActiveSlotChange}
                onRotationNotice={onRotationNotice}
                onSaveSession={onSaveFeynmanSession}
                targetConceptIds={context.conceptIds}
                onEvaluationRecorded={() => setFeynmanEvaluated(true)}
              />
            </div>
          )}

          {/* 2. Rapid Guided Problem Solving (zero forced writing) */}
          {context.pattern === 'guided_application' && guidedPayload && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase text-[#E8A838]">
                    {guidedPayload.canEvaluateObjectively
                      ? isId
                        ? 'Soal Evaluasi Objektif'
                        : 'Objective Problem'
                      : isId
                      ? 'Contoh / Tinjauan (Tanpa Kunci Objektif)'
                      : 'Worked Example / Review (No Objective Key)'}
                  </span>
                  {guidedPayload.question?.difficultyLikert && (
                    <span className="text-[10px] font-mono text-[#94969C]">
                      Lv.{guidedPayload.question.difficultyLikert}
                    </span>
                  )}
                </div>
                <p className="text-sm text-[#F4F3EF] leading-relaxed whitespace-pre-line">
                  {guidedPayload.problemStatement}
                </p>
              </div>

              {/* Objective answer controls */}
              {guidedPayload.canEvaluateObjectively && guidedPayload.questionType !== 'short_answer' && (
                <div className="space-y-2">
                  {guidedPayload.options.map((opt) => {
                    const isSelected =
                      guidedPayload.questionType === 'single_choice'
                        ? selectedIndex === opt.index
                        : selectedIndices.includes(opt.index);
                    let borderClass = 'border-[#272A30] bg-[#17191C] hover:border-[#E8A838]/60';
                    if (guidedResult?.evaluated) {
                      if (opt.isCorrect) borderClass = 'border-[#34D399] bg-[#0F211B]/70';
                      else if (isSelected && !opt.isCorrect) borderClass = 'border-[#F87171] bg-[#261214]/70';
                      else borderClass = 'border-[#272A30]/60 bg-[#121418] opacity-75';
                    } else if (isSelected) {
                      borderClass = 'border-[#E8A838] bg-[#1F1B12]';
                    }
                    return (
                      <button
                        key={opt.optionId}
                        type="button"
                        disabled={Boolean(guidedResult)}
                        onClick={() => {
                          if (guidedPayload.questionType === 'single_choice') {
                            setSelectedIndex(opt.index);
                          } else {
                            setSelectedIndices((prev) =>
                              prev.includes(opt.index)
                                ? prev.filter((i) => i !== opt.index)
                                : [...prev, opt.index]
                            );
                          }
                        }}
                        className={`w-full text-left rounded-xl border px-4 py-3 flex items-start gap-3 transition-colors ${borderClass}`}
                      >
                        <span className="font-mono text-xs text-[#E8A838] mt-0.5 shrink-0">
                          {OPTION_LETTERS[opt.index] || opt.index + 1}.
                        </span>
                        <span className="text-xs text-[#F4F3EF] leading-relaxed flex-1">
                          {opt.text}
                        </span>
                        {guidedResult?.evaluated && opt.isCorrect && (
                          <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                        )}
                        {guidedResult?.evaluated && isSelected && !opt.isCorrect && (
                          <XCircle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {guidedPayload.canEvaluateObjectively && guidedPayload.questionType === 'short_answer' && (
                <div className="space-y-1.5">
                  <label className="text-xs text-[#D4D3CE]">
                    {isId ? 'Jawaban singkat / numerik:' : 'Short / numeric answer:'}
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(guidedResult)}
                    value={shortAnswer}
                    onChange={(e) => setShortAnswer(e.target.value)}
                    placeholder={isId ? 'Ketik jawaban singkat...' : 'Enter short answer...'}
                    className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-xs text-[#F4F3EF] focus:outline-none"
                  />
                </div>
              )}

              {/* Optional helper buttons (never required) */}
              {!guidedResult && (
                <div className="flex flex-wrap items-center gap-2">
                  {guidedPayload.hints.length > 0 && hintsShownCount < guidedPayload.hints.length && (
                    <button
                      type="button"
                      onClick={() => setHintsShownCount((c) => Math.min(guidedPayload.hints.length, c + 1))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] border border-[#272A30] hover:border-[#E8A838]/60 text-xs text-[#E8A838]"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      {isId
                        ? `Buka Petunjuk (${hintsShownCount}/${guidedPayload.hints.length})`
                        : `Reveal Hint (${hintsShownCount}/${guidedPayload.hints.length})`}
                    </button>
                  )}
                  {guidedPayload.solutionSteps.length > 0 && !showSolutionSteps && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowSolutionSteps(true);
                        if (guidedPayload.canEvaluateObjectively) {
                          setSolutionExposedBeforeAnswer(true);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] border border-[#272A30] hover:border-[#94969C] text-xs text-[#D4D3CE]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isId ? 'Lihat Langkah Solusi (Opsional)' : 'Show Step-by-Step (Optional)'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowOptionalTools((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] border border-[#272A30] text-xs text-[#94969C] hover:text-[#F4F3EF]"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    {isId ? 'Catatan & Keyakinan (Opsional)' : 'Notes & Confidence (Optional)'}
                    {showOptionalTools ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                </div>
              )}

              {/* Progressive hints */}
              {hintsShownCount > 0 && (
                <div className="space-y-2">
                  {guidedPayload.hints.slice(0, hintsShownCount).map((h, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-[#0E0F11] border border-[#E8A838]/35 px-3.5 py-2.5 text-xs text-[#FDE68A]"
                    >
                      <span className="font-mono text-[10px] mr-1.5">#{i + 1}</span>
                      {h}
                    </div>
                  ))}
                </div>
              )}

              {/* Optional step-by-step walkthrough */}
              {(showSolutionSteps || guidedResult) && guidedPayload.solutionSteps.length > 0 && (
                <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-2">
                  <div className="text-[10px] font-mono uppercase text-[#94969C]">
                    {isId ? 'Langkah Penyelesaian' : 'Step-by-Step Walkthrough'}
                  </div>
                  <ol className="list-decimal pl-4 space-y-1 text-xs text-[#D4D3CE]">
                    {guidedPayload.solutionSteps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Collapsible optional scratchpad & confidence */}
              {showOptionalTools && !guidedResult && (
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
                  <textarea
                    rows={2}
                    value={optionalNote}
                    onChange={(e) => setOptionalNote(e.target.value)}
                    placeholder={
                      isId
                        ? 'Catatan coretan pribadi (opsional, tidak wajib & tidak memengaruhi skor)...'
                        : 'Optional personal scratchpad (not required & never scored)...'
                    }
                    className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] p-2.5 text-xs text-[#F4F3EF] focus:outline-none"
                  />
                  {renderConfidencePicker(optionalConfidence, setOptionalConfidence)}
                </div>
              )}

              {/* Submit or Feedback */}
              {!guidedResult ? (
                guidedPayload.canEvaluateObjectively ? (
                  <button
                    type="button"
                    disabled={
                      (guidedPayload.questionType === 'single_choice' && selectedIndex === null) ||
                      (guidedPayload.questionType === 'multiple_choice' && selectedIndices.length === 0) ||
                      (guidedPayload.questionType === 'short_answer' && !shortAnswer.trim())
                    }
                    onClick={() => {
                      const res = submitRapidGuidedProblem(context, guidedPayload, {
                        selectedIndex: selectedIndex ?? undefined,
                        selectedIndices,
                        shortAnswer,
                        hintsRevealed: hintsShownCount,
                        solutionRevealedBeforeAnswer: solutionExposedBeforeAnswer,
                        optionalConfidence: optionalConfidence ?? undefined,
                        optionalNote,
                      });
                      setGuidedResult(res);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-45 text-[#111214] text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isId ? 'Periksa Jawaban' : 'Check Answer'}
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const res = submitRapidGuidedProblem(context, guidedPayload, {
                          hintsRevealed: hintsShownCount,
                          optionalConfidence: optionalConfidence ?? undefined,
                          optionalNote,
                        });
                        onComplete(res.context, res.events);
                      }}
                      className="flex-1 px-4 py-2 rounded-lg bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838] text-xs text-[#F4F3EF] font-medium"
                    >
                      {isId ? 'Tandai Selesai Ditinjau (Telemetri)' : 'Mark Reviewed (Telemetry)'}
                    </button>
                    {onLaunchConceptDrill && context.primaryConceptId && (
                      <button
                        type="button"
                        onClick={() => onLaunchConceptDrill(context.primaryConceptId, context.conceptLabel)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E8A838] text-[#111214] text-xs font-semibold"
                      >
                        <Target className="w-3.5 h-3.5" />
                        {isId ? 'Mulai Drill Soal' : 'Launch Concept Drill'}
                      </button>
                    )}
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  <div
                    className={`rounded-xl border p-4 space-y-2 ${
                      guidedResult.isCorrect
                        ? 'bg-[#0F211B]/70 border-[#34D399]/50'
                        : 'bg-[#261214]/70 border-[#F87171]/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F4F3EF]">
                      {guidedResult.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-[#34D399]" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#F87171]" />
                      )}
                      <span>{isId ? guidedResult.feedbackSummaryId : guidedResult.feedbackSummaryEn}</span>
                    </div>
                    {guidedResult.correctOption && !guidedResult.isCorrect && (
                      <p className="text-xs text-[#D4D3CE]">
                        <span className="font-semibold text-[#34D399]">
                          {isId ? 'Kunci: ' : 'Correct: '}
                        </span>
                        {guidedResult.correctOption.text}
                      </p>
                    )}
                    {guidedResult.diagnosticHint && !guidedResult.diagnosticHint.isCorrect && (
                      <p className="text-[11px] text-[#FDE68A]">
                        {isId
                          ? `${guidedResult.diagnosticHint.tentativeLabelId}: ${guidedResult.diagnosticHint.tentativeHintId || ''}`
                          : `${guidedResult.diagnosticHint.tentativeLabelEn}: ${guidedResult.diagnosticHint.tentativeHintEn || ''}`}
                      </p>
                    )}
                    {guidedResult.explanationBullets.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1 text-xs text-[#D4D3CE]">
                        {guidedResult.explanationBullets.map((b, i) => (
                          <li key={i}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {guidedResult.whyOthersWrong.length > 0 && (
                    <details className="rounded-xl bg-[#17191C] border border-[#272A30] p-3.5 text-xs">
                      <summary className="cursor-pointer font-medium text-[#D4D3CE]">
                        {isId ? 'Mengapa opsi lain keliru?' : 'Why are the other options incorrect?'}
                      </summary>
                      <ul className="mt-2.5 space-y-1.5 text-[11px] text-[#94969C]">
                        {guidedResult.whyOthersWrong.map((w) => (
                          <li key={w.index}>
                            <span className="font-mono text-[#E8A838]">
                              {OPTION_LETTERS[w.index] || w.index + 1}.
                            </span>{' '}
                            <span className="text-[#D4D3CE]">{w.text}</span> — {w.reason}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onComplete(guidedResult.context, guidedResult.events)}
                      className="flex-1 px-4 py-2.5 rounded-lg bg-[#34D399] hover:bg-[#4ADE80] text-[#111214] text-xs font-semibold"
                    >
                      {isId ? 'Simpan & Selesai' : 'Save & Done'}
                    </button>
                    {onOpenStudyGuideSection && guidedPayload.studyGuideSectionId && (
                      <button
                        type="button"
                        onClick={() => {
                          onComplete(guidedResult.context, guidedResult.events);
                          onOpenStudyGuideSection(guidedPayload.studyGuideSectionId!);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#17191C] border border-[#272A30] hover:border-[#E8A838] text-xs text-[#F4F3EF]"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-[#E8A838]" />
                        Study Guide
                      </button>
                    )}
                    {onLaunchConceptDrill && context.primaryConceptId && (
                      <button
                        type="button"
                        onClick={() => {
                          onComplete(guidedResult.context, guidedResult.events);
                          onLaunchConceptDrill(context.primaryConceptId, context.conceptLabel);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#17191C] border border-[#272A30] hover:border-[#E8A838] text-xs text-[#F4F3EF]"
                      >
                        <Target className="w-3.5 h-3.5 text-[#E8A838]" />
                        {isId ? 'Soal Serupa' : 'Similar Drill'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. Conceptual Contrast (quick matching, no required writing) */}
          {context.pattern === 'conceptual_contrast' && (
            contrastPayload ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#94969C]">{contrastPayload.relationReason}</p>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !showContrastRef;
                      setShowContrastRef(next);
                      if (next && !contrastResult) setContrastRefViewedBefore(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#17191C] border border-[#272A30] text-[11px] text-[#D4D3CE] hover:border-[#E8A838]"
                  >
                    <Eye className="w-3 h-3" />
                    {showContrastRef
                      ? isId
                        ? 'Sembunyikan Ringkasan'
                        : 'Hide Comparison'
                      : isId
                      ? 'Lihat Ringkasan Berdampingan'
                      : 'View Side-by-Side Reference'}
                  </button>
                </div>

                {(showContrastRef || !contrastPayload.canEvaluateObjectively || contrastResult) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {[contrastPayload.primary, contrastPayload.counterpart].map((side) => (
                      <div
                        key={side.conceptId}
                        className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2"
                      >
                        <h3 className="text-sm font-display font-semibold text-[#F4F3EF]">
                          {side.label}
                        </h3>
                        <p className="text-xs text-[#D4D3CE] leading-relaxed">{side.summary}</p>
                        {side.keyPoints.length > 0 && (
                          <ul className="list-disc pl-4 space-y-1 text-xs text-[#94969C]">
                            {side.keyPoints.map((kp, i) => (
                              <li key={i}>{kp}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {contrastPayload.canEvaluateObjectively && (
                  <div className="space-y-3">
                    <div className="text-[11px] font-mono uppercase text-[#A78BFA]">
                      {isId
                        ? 'Cocokkan pernyataan berikut ke konsep yang tepat'
                        : 'Match each statement to the right concept'}
                    </div>
                    {contrastPayload.quizItems.map((item, idx) => {
                      const picked = contrastAnswers[item.itemId];
                      const resItem = contrastResult?.itemResults.find((r) => r.itemId === item.itemId);
                      return (
                        <div
                          key={item.itemId}
                          className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2.5"
                        >
                          <p className="text-xs text-[#F4F3EF] leading-relaxed">
                            <span className="font-mono text-[#A78BFA] mr-1.5">{idx + 1}.</span>
                            {item.statement}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            {(
                              [
                                ['primary', contrastPayload.primary.label],
                                ['counterpart', contrastPayload.counterpart.label],
                              ] as const
                            ).map(([sideKey, label]) => {
                              const active = picked === sideKey;
                              let cls = 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#A78BFA]';
                              if (resItem) {
                                if (resItem.correctTarget === sideKey) {
                                  cls = 'bg-[#0F211B] border-[#34D399] text-[#6EE7B7] font-semibold';
                                } else if (active && !resItem.isCorrect) {
                                  cls = 'bg-[#261214] border-[#F87171] text-[#FCA5A5]';
                                }
                              } else if (active) {
                                cls = 'bg-[#1D162B] border-[#A78BFA] text-[#F4F3EF] font-semibold';
                              }
                              return (
                                <button
                                  key={sideKey}
                                  type="button"
                                  disabled={Boolean(contrastResult)}
                                  onClick={() =>
                                    setContrastAnswers((prev) => ({ ...prev, [item.itemId]: sideKey }))
                                  }
                                  className={`px-3 py-2 rounded-lg border text-xs transition-colors truncate ${cls}`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                          {resItem && (
                            <p className="text-[11px] text-[#94969C]">{resItem.explanation}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {!contrastResult && (
                  <details className="rounded-xl bg-[#17191C] border border-[#272A30] p-3.5 text-xs space-y-2">
                    <summary className="cursor-pointer text-[#94969C] hover:text-[#F4F3EF]">
                      {isId ? 'Catatan refleksi (opsional)' : 'Optional reflection note'}
                    </summary>
                    <p className="text-[11px] text-[#94969C] mt-2">
                      {isId ? contrastPayload.reflectionPromptId : contrastPayload.reflectionPromptEn}
                    </p>
                    <textarea
                      rows={2}
                      value={contrastReflection}
                      onChange={(e) => setContrastReflection(e.target.value)}
                      placeholder={isId ? 'Opsional...' : 'Optional...'}
                      className="w-full mt-1.5 rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] p-2.5 text-xs text-[#F4F3EF] focus:outline-none"
                    />
                  </details>
                )}

                {!contrastResult ? (
                  <button
                    type="button"
                    disabled={
                      contrastPayload.canEvaluateObjectively &&
                      Object.keys(contrastAnswers).length === 0
                    }
                    onClick={() => {
                      const res = submitConceptualContrast(context, contrastPayload, {
                        answers: contrastAnswers,
                        referenceViewedBeforeAnswer: contrastRefViewedBefore,
                        optionalReflection: contrastReflection,
                      });
                      if (res.evaluated) setContrastResult(res);
                      else onComplete(res.context, res.events);
                    }}
                    className="w-full px-4 py-2.5 rounded-lg bg-[#A78BFA] hover:bg-[#C4B5FD] disabled:opacity-45 text-[#111214] text-xs font-semibold"
                  >
                    {contrastPayload.canEvaluateObjectively
                      ? isId
                        ? 'Periksa Pencocokan'
                        : 'Check Matches'
                      : isId
                      ? 'Selesai Meninjau (Telemetri)'
                      : 'Done Reviewing (Telemetry)'}
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-[#17191C] border border-[#34D399]/40 p-3.5 text-xs text-[#F4F3EF]">
                      {isId
                        ? `Skor pencocokan: ${contrastResult.correctCount}/${contrastResult.answeredCount} tepat (terkait ke kedua konsep).`
                        : `Matching score: ${contrastResult.correctCount}/${contrastResult.answeredCount} correct (linked to both concepts).`}
                    </div>
                    <button
                      type="button"
                      onClick={() => onComplete(contrastResult.context, contrastResult.events)}
                      className="w-full px-4 py-2.5 rounded-lg bg-[#34D399] text-[#111214] text-xs font-semibold"
                    >
                      {isId ? 'Simpan & Selesai' : 'Save & Done'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 text-xs text-[#94969C] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#E8A838]" />
                {isId
                  ? 'Belum ada konsep pembanding yang terhubung pada Knowledge Graph.'
                  : 'No connected counterpart concept is available in the Knowledge Graph.'}
              </div>
            )
          )}

          {/* 4. Predict & Explore (selectable verified options) */}
          {context.pattern === 'predict_and_explore' && (
            predictPayload ? (
              <div className="space-y-4">
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2">
                  <div className="text-[11px] font-mono uppercase text-[#60A5FA]">
                    {predictPayload.scenarioTitle}
                  </div>
                  <p className="text-sm text-[#F4F3EF] leading-relaxed">
                    {predictPayload.scenarioPrompt}
                  </p>
                  <p className="text-xs text-[#94969C]">
                    {isId ? predictPayload.predictionQuestionId : predictPayload.predictionQuestionEn}
                  </p>
                </div>

                {predictPayload.canEvaluateObjectively ? (
                  <>
                    <div className="space-y-2">
                      {predictPayload.options.map((opt) => {
                        const isSelected = predictChoiceIdx === opt.index;
                        let cls = 'bg-[#17191C] border-[#272A30] hover:border-[#60A5FA]';
                        if (predictResult?.evaluated) {
                          if (opt.isCorrect) cls = 'bg-[#0F211B]/70 border-[#34D399]';
                          else if (isSelected) cls = 'bg-[#261214]/70 border-[#F87171]';
                        } else if (isSelected) {
                          cls = 'bg-[#101D2E] border-[#60A5FA]';
                        }
                        return (
                          <button
                            key={opt.optionId}
                            type="button"
                            disabled={Boolean(predictResult)}
                            onClick={() => setPredictChoiceIdx(opt.index)}
                            className={`w-full text-left rounded-xl border px-4 py-3 flex items-start gap-3 text-xs text-[#F4F3EF] transition-colors ${cls}`}
                          >
                            <span className="font-mono text-[#60A5FA] shrink-0">
                              {OPTION_LETTERS[opt.index] || opt.index + 1}.
                            </span>
                            <span className="flex-1 leading-relaxed">{opt.text}</span>
                          </button>
                        );
                      })}
                    </div>

                    {!predictResult && (
                      <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-3.5">
                        {renderConfidencePicker(optionalConfidence, setOptionalConfidence)}
                      </div>
                    )}

                    {!predictResult ? (
                      <button
                        type="button"
                        disabled={predictChoiceIdx === null}
                        onClick={() => {
                          const res = submitPredictAndExplore(context, predictPayload, {
                            selectedOptionIndex: predictChoiceIdx ?? undefined,
                            optionalConfidence: optionalConfidence ?? undefined,
                            outcomeRevealedBeforeChoice: predictRevealed,
                          });
                          setPredictRevealed(true);
                          setPredictResult(res);
                        }}
                        className="w-full px-4 py-2.5 rounded-lg bg-[#60A5FA] hover:bg-[#93C5FD] disabled:opacity-45 text-[#111214] text-xs font-semibold"
                      >
                        {isId ? 'Kunci Prediksi & Buka Hasil' : 'Lock Prediction & Reveal Outcome'}
                      </button>
                    ) : (
                      <div className="space-y-3">
                        <div className="rounded-xl bg-[#0E0F11] border border-[#34D399]/40 p-4 space-y-1.5">
                          <div className="text-[10px] font-mono uppercase text-[#34D399]">
                            {isId ? 'Hasil Terverifikasi' : 'Verified Outcome'} ({predictPayload.verificationSource})
                          </div>
                          <p className="text-xs font-semibold text-[#F4F3EF]">
                            {predictResult.isCorrect
                              ? isId
                                ? 'Prediksimu tepat! '
                                : 'Your prediction matched! '
                              : isId
                              ? 'Prediksimu berbeda dari hasil terverifikasi: '
                              : 'Your prediction differed from the verified outcome: '}
                            {predictPayload.verifiedOutcome}
                          </p>
                          {predictPayload.explanation && (
                            <p className="text-xs text-[#D4D3CE] leading-relaxed">
                              {predictPayload.explanation}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onComplete(predictResult.context, predictResult.events)}
                          className="w-full px-4 py-2.5 rounded-lg bg-[#34D399] text-[#111214] text-xs font-semibold"
                        >
                          {isId ? 'Simpan & Selesai' : 'Save & Done'}
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
                    <textarea
                      rows={2}
                      disabled={predictRevealed}
                      value={predictOpenText}
                      onChange={(e) => setPredictOpenText(e.target.value)}
                      placeholder={
                        isId
                          ? 'Prediksi singkat (opsional, tidak wajib)...'
                          : 'Brief prediction (optional, not required)...'
                      }
                      className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 text-xs text-[#F4F3EF] focus:outline-none"
                    />
                    {!predictRevealed ? (
                      <button
                        type="button"
                        onClick={() => setPredictRevealed(true)}
                        className="w-full px-4 py-2 rounded-lg bg-[#E8A838] text-[#111214] text-xs font-semibold"
                      >
                        {isId ? 'Buka Hasil Terverifikasi' : 'Reveal Verified Outcome'}
                      </button>
                    ) : (
                      <div className="space-y-3">
                        <div className="rounded-lg bg-[#0E0F11] border border-[#34D399]/40 p-3.5 space-y-1">
                          <div className="text-[10px] font-mono uppercase text-[#34D399]">
                            {isId ? 'Hasil Terverifikasi' : 'Verified Outcome'} (worked_example)
                          </div>
                          <p className="text-xs font-semibold text-[#F4F3EF]">
                            {predictPayload.verifiedOutcome}
                          </p>
                          <p className="text-xs text-[#D4D3CE]">{predictPayload.explanation}</p>
                        </div>
                        <div className="space-y-1.5">
                          <span className="text-[11px] text-[#94969C]">
                            {isId
                              ? 'Catatan diri (opsional · self-report, tidak masuk mastery/SM-2):'
                              : 'Optional self-check (self-report only, excluded from mastery/SM-2):'}
                          </span>
                          <div className="flex flex-wrap gap-2">
                            {(
                              [
                                ['accurate', isId ? 'Sesuai' : 'Matched'],
                                ['partial', isId ? 'Sebagian' : 'Partial'],
                                ['incorrect', isId ? 'Berbeda' : 'Different'],
                              ] as const
                            ).map(([val, label]) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => setPredictSelfRating(predictSelfRating === val ? null : val)}
                                className={`px-3 py-1.5 rounded-lg text-xs border ${
                                  predictSelfRating === val
                                    ? 'bg-[#E8A838] text-[#111214] border-[#E8A838] font-semibold'
                                    : 'bg-[#0E0F11] text-[#D4D3CE] border-[#272A30]'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const res = submitPredictAndExplore(context, predictPayload, {
                              openPredictionText: predictOpenText,
                              optionalSelfRating: predictSelfRating ?? undefined,
                            });
                            onComplete(res.context, res.events);
                          }}
                          className="w-full px-4 py-2 rounded-lg bg-[#34D399] text-[#111214] text-xs font-semibold"
                        >
                          {isId ? 'Selesai & Tutup' : 'Done & Close'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 text-xs text-[#94969C] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#E8A838]" />
                {isId
                  ? 'Tidak ada contoh terverifikasi pada materi untuk memvalidasi prediksi.'
                  : 'No verified example is available in your material to validate a prediction.'}
              </div>
            )
          )}

          {/* 5. Transfer Challenge (distinct objective scenario item or honest fallback) */}
          {context.pattern === 'transfer_challenge' && transferPayload && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase text-[#34D399]">
                    {transferPayload.difficultyTier.replace(/_/g, ' ')}
                  </span>
                  <span className="text-[10px] font-mono text-[#94969C]">
                    {transferPayload.canEvaluateObjectively
                      ? isId
                        ? 'Soal Objektif'
                        : 'Objective Item'
                      : isId
                      ? 'Mode Terbuka (Non-Skor)'
                      : 'Open Mode (Unscored)'}
                  </span>
                </div>
                <p className="text-[11px] text-[#94969C]">
                  {isId ? transferPayload.difficultyRationaleId : transferPayload.difficultyRationaleEn}
                </p>
                <p className="text-sm text-[#F4F3EF] leading-relaxed pt-1 whitespace-pre-line">
                  {isId ? transferPayload.scenarioPromptId : transferPayload.scenarioPromptEn}
                </p>
              </div>

              {transferPayload.canEvaluateObjectively ? (
                <>
                  {transferPayload.questionType !== 'short_answer' ? (
                    <div className="space-y-2">
                      {transferPayload.options.map((opt) => {
                        const isSelected =
                          transferPayload.questionType === 'single_choice'
                            ? transferIdx === opt.index
                            : transferMulti.includes(opt.index);
                        let cls = 'bg-[#17191C] border-[#272A30] hover:border-[#34D399]';
                        if (transferResult?.evaluated) {
                          if (opt.isCorrect) cls = 'bg-[#0F211B]/70 border-[#34D399]';
                          else if (isSelected) cls = 'bg-[#261214]/70 border-[#F87171]';
                        } else if (isSelected) {
                          cls = 'bg-[#0F241C] border-[#34D399]';
                        }
                        return (
                          <button
                            key={opt.optionId}
                            type="button"
                            disabled={Boolean(transferResult)}
                            onClick={() => {
                              if (transferPayload.questionType === 'single_choice') {
                                setTransferIdx(opt.index);
                              } else {
                                setTransferMulti((prev) =>
                                  prev.includes(opt.index)
                                    ? prev.filter((i) => i !== opt.index)
                                    : [...prev, opt.index]
                                );
                              }
                            }}
                            className={`w-full text-left rounded-xl border px-4 py-3 flex items-start gap-3 text-xs text-[#F4F3EF] transition-colors ${cls}`}
                          >
                            <span className="font-mono text-[#34D399] shrink-0">
                              {OPTION_LETTERS[opt.index] || opt.index + 1}.
                            </span>
                            <span className="flex-1 leading-relaxed">{opt.text}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <input
                      type="text"
                      disabled={Boolean(transferResult)}
                      value={transferShort}
                      onChange={(e) => setTransferShort(e.target.value)}
                      placeholder={isId ? 'Ketik jawaban singkat...' : 'Enter short answer...'}
                      className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#34D399] px-3.5 py-2.5 text-xs text-[#F4F3EF] focus:outline-none"
                    />
                  )}

                  {!transferResult ? (
                    <button
                      type="button"
                      disabled={
                        (transferPayload.questionType === 'single_choice' && transferIdx === null) ||
                        (transferPayload.questionType === 'multiple_choice' && transferMulti.length === 0) ||
                        (transferPayload.questionType === 'short_answer' && !transferShort.trim())
                      }
                      onClick={() => {
                        const res = submitTransferChallenge(context, transferPayload, {
                          selectedIndex: transferIdx ?? undefined,
                          selectedIndices: transferMulti,
                          shortAnswer: transferShort,
                        });
                        setTransferResult(res);
                      }}
                      className="w-full px-4 py-2.5 rounded-lg bg-[#34D399] hover:bg-[#4ADE80] disabled:opacity-45 text-[#111214] text-xs font-semibold"
                    >
                      {isId ? 'Periksa Jawaban Transfer' : 'Check Transfer Answer'}
                    </button>
                  ) : (
                    <div className="space-y-3">
                      <div
                        className={`rounded-xl border p-4 space-y-2 text-xs ${
                          transferResult.isCorrect
                            ? 'bg-[#0F211B]/70 border-[#34D399]/50'
                            : 'bg-[#261214]/70 border-[#F87171]/50'
                        }`}
                      >
                        <div className="font-semibold text-[#F4F3EF]">
                          {transferResult.isCorrect
                            ? isId
                              ? 'Benar! Transfer konsep tercatat.'
                              : 'Correct! Transfer evidence recorded.'
                            : isId
                            ? 'Belum tepat. Tinjau penjelasannya di bawah.'
                            : 'Not quite right. Review the explanation below.'}
                        </div>
                        {transferResult.explanationBullets.length > 0 && (
                          <ul className="list-disc pl-4 space-y-1 text-[#D4D3CE]">
                            {transferResult.explanationBullets.map((b, i) => (
                              <li key={i}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onComplete(transferResult.context, transferResult.events)}
                        className="w-full px-4 py-2.5 rounded-lg bg-[#34D399] text-[#111214] text-xs font-semibold"
                      >
                        {isId ? 'Simpan & Selesai' : 'Save & Done'}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
                  <textarea
                    rows={3}
                    value={transferNote}
                    onChange={(e) => setTransferNote(e.target.value)}
                    placeholder={
                      isId
                        ? 'Catatan skenario opsional (tidak wajib & tidak dinilai)...'
                        : 'Optional scenario note (not required & unscored)...'
                    }
                    className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 text-xs text-[#F4F3EF] focus:outline-none"
                  />
                  <div className="space-y-1.5">
                    <span className="text-[11px] text-[#94969C]">
                      {isId
                        ? 'Refleksi metakognitif (opsional · tidak masuk skor mastery/SM-2):'
                        : 'Metacognitive check (optional · excluded from mastery/SM-2):'}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ['strong', isId ? 'Siap' : 'Confident'],
                          ['developing', isId ? 'Berkembang' : 'Developing'],
                          ['needs_work', isId ? 'Perlu Latihan' : 'Needs Practice'],
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setTransferSelfRating(transferSelfRating === val ? null : val)}
                          className={`px-3 py-1.5 rounded-lg text-xs border ${
                            transferSelfRating === val
                              ? 'bg-[#34D399] text-[#111214] border-[#34D399] font-semibold'
                              : 'bg-[#0E0F11] text-[#D4D3CE] border-[#272A30]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const res = submitTransferChallenge(context, transferPayload, {
                          optionalResponseText: transferNote,
                          optionalSelfRating: transferSelfRating ?? undefined,
                        });
                        onComplete(res.context, res.events);
                      }}
                      className="flex-1 px-4 py-2 rounded-lg bg-[#1E2025] border border-[#272A30] hover:border-[#34D399] text-[#F4F3EF] text-xs font-medium"
                    >
                      {isId ? 'Simpan Catatan & Tutup' : 'Save Note & Close'}
                    </button>
                    {onLaunchConceptDrill && context.primaryConceptId && (
                      <button
                        type="button"
                        onClick={() => onLaunchConceptDrill(context.primaryConceptId, context.conceptLabel)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#34D399] text-[#111214] text-xs font-semibold"
                      >
                        <Target className="w-3.5 h-3.5" />
                        {isId ? 'Lanjut Drill Soal' : 'Launch Concept Drill'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </motion.aside>
    </div>
  );
};

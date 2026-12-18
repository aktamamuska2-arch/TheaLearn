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
  buildGuidedApplicationSteps,
  buildPredictAndExplorePayload,
  buildTransferChallengePayload,
  completeConceptualContrast,
  completeGuidedApplication,
  completePredictAndExplore,
  completeTransferChallenge,
} from '../utils/activeLearning';
import { resolveSectionsForConcept } from '../utils/knowledgeArchitecture';
import { FeynmanCoachPanel } from './FeynmanCoachPanel';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  Compass,
  Eye,
  GitCompare,
  HelpCircle,
  ListChecks,
  Target,
  X,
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
  onComplete: (completedContext: ActiveLearningContext, event?: LearningEvidenceEvent) => void;
  onAbandon: (abandonedContext: ActiveLearningContext, event: LearningEvidenceEvent) => void;
  onLaunchConceptDrill?: (conceptId: string, conceptLabel: string) => void;
}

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
}) => {
  const isId = uiLang === 'id';
  const def = ACTIVITY_REGISTRY[context.pattern];
  const [feynmanEvaluated, setFeynmanEvaluated] = useState(false);

  // Guided application state
  const [stepIdx, setStepIdx] = useState(0);
  const [stepNotes, setStepNotes] = useState<Record<number, string>>({});
  const [revealedHints, setRevealedHints] = useState<Record<number, boolean>>({});
  const [guidedConfidence, setGuidedConfidence] = useState(3);

  // Conceptual contrast state
  const [contrastReflection, setContrastReflection] = useState('');
  const [contrastIdentified, setContrastIdentified] = useState(true);

  // Predict & explore state
  const [predictionText, setPredictionText] = useState('');
  const [outcomeRevealed, setOutcomeRevealed] = useState(false);
  const [predictionMatch, setPredictionMatch] = useState<'accurate' | 'partial' | 'incorrect'>('partial');

  // Transfer challenge state
  const [transferResponse, setTransferResponse] = useState('');
  const [transferRating, setTransferRating] = useState<'strong' | 'developing' | 'needs_work'>('developing');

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
        ? buildGuidedApplicationSteps(targetQuestion, primarySection, targetConcept)
        : null,
    [context.pattern, targetQuestion, primarySection, targetConcept]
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
            studySet.masteryRecords?.[context.primaryConceptId]
          )
        : null,
    [context.pattern, studySet, context.primaryConceptId]
  );

  const handleClose = () => {
    if (context.pattern === 'explain_back' && feynmanEvaluated) {
      onComplete({
        ...context,
        completionStatus: 'completed',
        completedAt: Date.now(),
        outcomeSummary: 'Penjelasan Feynman telah dievaluasi.',
      });
      return;
    }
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
          {/* 1. Explain Back (reuses FeynmanCoachPanel directly) */}
          {context.pattern === 'explain_back' && (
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
          )}

          {/* 2. Guided Application (5 progressive scaffolded steps) */}
          {context.pattern === 'guided_application' && guidedPayload && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 text-sm text-[#F4F3EF] leading-relaxed">
                <div className="text-[11px] font-mono uppercase text-[#E8A838] mb-1">
                  {isId ? 'Kasus / Soal' : 'Problem Statement'}
                </div>
                {guidedPayload.problemStatement}
              </div>

              <div className="flex items-center gap-1.5">
                {guidedPayload.steps.map((s, idx) => (
                  <button
                    key={s.stepNumber}
                    type="button"
                    onClick={() => setStepIdx(idx)}
                    className={`flex-1 h-1.5 rounded-full transition-colors ${
                      idx <= stepIdx ? 'bg-[#E8A838]' : 'bg-[#272A30]'
                    }`}
                    aria-label={`Step ${s.stepNumber}`}
                  />
                ))}
              </div>

              {(() => {
                const step = guidedPayload.steps[stepIdx];
                const hintVisible = Boolean(revealedHints[stepIdx]);
                return (
                  <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-3">
                    <h3 className="text-sm font-display font-semibold text-[#F4F3EF]">
                      {isId ? step.stageTitleId : step.stageTitleEn}
                    </h3>
                    <p className="text-xs text-[#D4D3CE]">
                      {isId ? step.promptId : step.promptEn}
                    </p>
                    <textarea
                      rows={3}
                      value={stepNotes[stepIdx] || ''}
                      onChange={(e) =>
                        setStepNotes((prev) => ({ ...prev, [stepIdx]: e.target.value }))
                      }
                      placeholder={isId ? 'Tulis jawaban atau catatan langkahmu...' : 'Write your note for this step...'}
                      className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] p-3 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedHints((prev) => ({ ...prev, [stepIdx]: !prev[stepIdx] }))
                        }
                        className="inline-flex items-center gap-1.5 text-xs text-[#E8A838] hover:underline"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        {hintVisible
                          ? isId
                            ? 'Sembunyikan Petunjuk'
                            : 'Hide Hint'
                          : isId
                          ? 'Buka Petunjuk Langkah Ini'
                          : 'Reveal Step Hint'}
                      </button>
                      <div className="flex items-center gap-2">
                        {stepIdx > 0 && (
                          <button
                            type="button"
                            onClick={() => setStepIdx((i) => i - 1)}
                            className="px-3 py-1.5 rounded-lg bg-[#0E0F11] border border-[#272A30] text-xs text-[#D4D3CE]"
                          >
                            {isId ? 'Sebelumnya' : 'Back'}
                          </button>
                        )}
                        {stepIdx < guidedPayload.steps.length - 1 && (
                          <button
                            type="button"
                            onClick={() => setStepIdx((i) => i + 1)}
                            className="px-3 py-1.5 rounded-lg bg-[#E8A838] text-[#111214] text-xs font-semibold"
                          >
                            {isId ? 'Langkah Berikutnya' : 'Next Step'}
                          </button>
                        )}
                      </div>
                    </div>
                    {hintVisible && (
                      <div className="rounded-lg bg-[#0E0F11] border border-[#E8A838]/40 p-3 text-xs text-[#FDE68A]">
                        {step.hint}
                      </div>
                    )}
                  </div>
                );
              })()}

              {stepIdx === guidedPayload.steps.length - 1 && (
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs text-[#D4D3CE]">
                    <span>{isId ? 'Seberapa yakin kamu memahami alur ini?' : 'How confident are you with these steps?'}</span>
                    <span className="font-mono text-[#E8A838]">{guidedConfidence}/5</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    value={guidedConfidence}
                    onChange={(e) => setGuidedConfidence(Number(e.target.value))}
                    className="w-full accent-[#E8A838]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const completedSteps = Object.values(stepNotes).filter((v) => v.trim()).length;
                      const hintsRevealed = Object.values(revealedHints).filter(Boolean).length;
                      const res = completeGuidedApplication(context, {
                        completedSteps: Math.max(1, completedSteps),
                        totalSteps: guidedPayload.steps.length,
                        hintsRevealed,
                        selfConfidence: guidedConfidence,
                      });
                      onComplete(res.context, res.event);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#34D399] hover:bg-[#4ADE80] text-[#111214] text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isId ? 'Selesaikan & Catat Bukti' : 'Complete & Record Evidence'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 3. Conceptual Contrast */}
          {context.pattern === 'conceptual_contrast' && (
            contrastPayload ? (
              <div className="space-y-4">
                <p className="text-xs text-[#94969C]">{contrastPayload.relationReason}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[contrastPayload.primary, contrastPayload.counterpart].map((side) => (
                    <div
                      key={side.conceptId}
                      className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2.5"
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
                      {side.pitfalls.length > 0 && (
                        <div className="rounded-lg bg-[#0E0F11] border border-[#E8A838]/30 p-2.5 text-[11px] text-[#FDE68A]">
                          {side.pitfalls[0]}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
                  <p className="text-xs text-[#F4F3EF]">
                    {isId ? contrastPayload.reflectionPromptId : contrastPayload.reflectionPromptEn}
                  </p>
                  <textarea
                    rows={3}
                    value={contrastReflection}
                    onChange={(e) => setContrastReflection(e.target.value)}
                    placeholder={isId ? 'Tulis perbedaan kunci menurutmu...' : 'Write the key distinction...'}
                    className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] p-3 text-xs text-[#F4F3EF] focus:outline-none"
                  />
                  <label className="flex items-center gap-2 text-xs text-[#D4D3CE]">
                    <input
                      type="checkbox"
                      checked={contrastIdentified}
                      onChange={(e) => setContrastIdentified(e.target.checked)}
                      className="accent-[#E8A838]"
                    />
                    {isId ? 'Saya sudah jelas melihat perbedaannya.' : 'I can clearly tell them apart now.'}
                  </label>
                  <button
                    type="button"
                    disabled={!contrastReflection.trim()}
                    onClick={() => {
                      const res = completeConceptualContrast(context, {
                        reflectionText: contrastReflection,
                        identifiedDifference: contrastIdentified,
                      });
                      onComplete(res.context, res.event);
                    }}
                    className="w-full px-4 py-2 rounded-lg bg-[#34D399] disabled:opacity-50 text-[#111214] text-xs font-semibold"
                  >
                    {isId ? 'Simpan Refleksi Kontras' : 'Save Contrast Reflection'}
                  </button>
                </div>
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

          {/* 4. Predict & Explore */}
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
                </div>
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
                  <p className="text-xs text-[#D4D3CE]">
                    {isId ? predictPayload.predictionQuestionId : predictPayload.predictionQuestionEn}
                  </p>
                  <textarea
                    rows={3}
                    disabled={outcomeRevealed}
                    value={predictionText}
                    onChange={(e) => setPredictionText(e.target.value)}
                    placeholder={isId ? 'Tulis prediksimu terlebih dahulu...' : 'Write your prediction first...'}
                    className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] p-3 text-xs text-[#F4F3EF] disabled:opacity-70 focus:outline-none"
                  />
                  {!outcomeRevealed ? (
                    <button
                      type="button"
                      disabled={predictionText.trim().length < 5}
                      onClick={() => setOutcomeRevealed(true)}
                      className="w-full px-4 py-2 rounded-lg bg-[#E8A838] disabled:opacity-50 text-[#111214] text-xs font-semibold"
                    >
                      {isId ? 'Kunci Prediksi & Buka Hasil Terverifikasi' : 'Lock Prediction & Reveal Outcome'}
                    </button>
                  ) : (
                    <div className="space-y-3 pt-2 border-t border-[#272A30]">
                      <div className="rounded-lg bg-[#0E0F11] border border-[#34D399]/40 p-3.5 space-y-1.5">
                        <div className="text-[10px] font-mono uppercase text-[#34D399]">
                          {isId ? 'Hasil Terverifikasi' : 'Verified Outcome'} ({predictPayload.verificationSource})
                        </div>
                        <p className="text-xs font-semibold text-[#F4F3EF]">
                          {predictPayload.verifiedOutcome}
                        </p>
                        {predictPayload.explanation && (
                          <p className="text-xs text-[#D4D3CE] leading-relaxed">
                            {predictPayload.explanation}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            ['accurate', isId ? 'Tepat' : 'Accurate'],
                            ['partial', isId ? 'Sebagian Tepat' : 'Partially Right'],
                            ['incorrect', isId ? 'Keliru' : 'Incorrect'],
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setPredictionMatch(val)}
                            className={`px-3 py-1.5 rounded-lg text-xs border ${
                              predictionMatch === val
                                ? 'bg-[#E8A838] text-[#111214] border-[#E8A838] font-semibold'
                                : 'bg-[#0E0F11] text-[#D4D3CE] border-[#272A30]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const res = completePredictAndExplore(context, {
                            predictionText,
                            matchAssessment: predictionMatch,
                          });
                          onComplete(res.context, res.event);
                        }}
                        className="w-full px-4 py-2 rounded-lg bg-[#34D399] text-[#111214] text-xs font-semibold"
                      >
                        {isId ? 'Simpan Evaluasi Prediksi' : 'Save Prediction Outcome'}
                      </button>
                    </div>
                  )}
                </div>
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

          {/* 5. Transfer Challenge */}
          {context.pattern === 'transfer_challenge' && transferPayload && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase text-[#34D399]">
                    {transferPayload.difficultyTier.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-[11px] text-[#94969C]">
                  {isId ? transferPayload.difficultyRationaleId : transferPayload.difficultyRationaleEn}
                </p>
                <p className="text-sm text-[#F4F3EF] leading-relaxed pt-1">
                  {isId ? transferPayload.scenarioPromptId : transferPayload.scenarioPromptEn}
                </p>
                <ul className="list-disc pl-4 text-xs text-[#94969C] space-y-0.5 pt-1">
                  {transferPayload.guidingCriteria.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
                <textarea
                  rows={4}
                  value={transferResponse}
                  onChange={(e) => setTransferResponse(e.target.value)}
                  placeholder={isId ? 'Tulis jawaban atau skenario transfermu...' : 'Write your transfer response...'}
                  className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] p-3 text-xs text-[#F4F3EF] focus:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['strong', isId ? 'Kuat' : 'Strong'],
                      ['developing', isId ? 'Berkembang' : 'Developing'],
                      ['needs_work', isId ? 'Perlu Latihan' : 'Needs Work'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTransferRating(val)}
                      className={`px-3 py-1.5 rounded-lg text-xs border ${
                        transferRating === val
                          ? 'bg-[#34D399] text-[#111214] border-[#34D399] font-semibold'
                          : 'bg-[#0E0F11] text-[#D4D3CE] border-[#272A30]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={transferResponse.trim().length < 10}
                    onClick={() => {
                      const res = completeTransferChallenge(context, {
                        responseText: transferResponse,
                        selfRating: transferRating,
                        difficultyTier: transferPayload.difficultyTier,
                      });
                      onComplete(res.context, res.event);
                    }}
                    className="flex-1 px-4 py-2 rounded-lg bg-[#34D399] disabled:opacity-50 text-[#111214] text-xs font-semibold"
                  >
                    {isId ? 'Selesaikan Tantangan' : 'Complete Challenge'}
                  </button>
                  {onLaunchConceptDrill && context.primaryConceptId && (
                    <button
                      type="button"
                      onClick={() => onLaunchConceptDrill(context.primaryConceptId, context.conceptLabel)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#E8A838] text-xs text-[#F4F3EF]"
                    >
                      <Target className="w-3.5 h-3.5 text-[#E8A838]" />
                      {isId ? 'Lanjut Drill Soal' : 'Launch Concept Drill'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </motion.aside>
    </div>
  );
};

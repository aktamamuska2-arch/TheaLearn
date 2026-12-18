import React, { useState } from 'react';
import {
  ActiveLearningPattern,
  GroundingRequest,
  LearnerGoalPreferences,
  LearningErrorCategory,
  MistakeRecord,
  StudySet,
  UiLanguage,
} from '../types';
import {
  formatCorrectAnswerSummary,
  formatUserAnswerSummary,
  getQuestionTypeLabel,
} from '../utils/questionHelpers';
import { resolveQuestionKnowledgeContext } from '../utils/knowledgeGraph';
import {
  ALL_ERROR_CATEGORIES,
  ERROR_TAXONOMY_REGISTRY,
  getEffectiveDiagnosisCategory,
} from '../utils/learningDiagnosis';
import { MasteryAnalyticsPanel } from './MasteryAnalyticsPanel';
import { RichStudyText } from './RichStudyText';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { Calculus3DVisualPanel } from './Calculus3DVisualPanel';
import { ChemistryVisualPanel } from './ChemistryVisualPanel';
import { MatrixVisualPanel } from './MatrixVisualPanel';
import { EnglishVisualPanel } from './EnglishVisualPanel';
import {
  getMisconceptionLabel,
  inferMisconceptionTagsForMistake,
  MISCONCEPTION_TAXONOMY,
} from '../constants/misconceptions';
import {
  AlertCircle,
  BarChart3,
  BrainCircuit,
  CheckCircle2,
  FileSearch,
  Lightbulb,
  Loader2,
  Target,
  Trash2,
} from 'lucide-react';

interface MistakeNotebookViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  isAnalyzing: boolean;
  isGeneratingDrill: boolean;
  onAnalyzePatterns: () => Promise<void>;
  onLaunchWeakSpotDrill: () => Promise<void>;
  onToggleResolved: (mistakeId: string) => void;
  onRemoveMistake: (mistakeId: string) => void;
  onOpenGrounding?: (req: GroundingRequest) => void;
  onOverrideDiagnosis?: (diagnosisId: string, category: LearningErrorCategory, note?: string) => void;
  onUpdateLearnerGoals?: (goals: LearnerGoalPreferences) => void;
  onRequestConceptReassessment?: (conceptId: string, conceptLabel: string) => void;
  onOpenStudyGuideSection?: (sectionId: string, fallbackIndex?: number) => void;
  onLaunchActiveLearning?: (pattern: ActiveLearningPattern, conceptId: string, conceptLabel: string) => void;
}

export const MistakeNotebookView: React.FC<MistakeNotebookViewProps> = ({
  studySet,
  uiLang,
  isAnalyzing,
  isGeneratingDrill,
  onAnalyzePatterns,
  onLaunchWeakSpotDrill,
  onToggleResolved,
  onRemoveMistake,
  onOpenGrounding,
  onOverrideDiagnosis,
  onUpdateLearnerGoals,
  onRequestConceptReassessment,
  onOpenStudyGuideSection,
  onLaunchActiveLearning,
}) => {
  const [subTab, setSubTab] = useState<'mistakes' | 'mastery'>('mistakes');
  const [filter, setFilter] = useState<'all' | 'unresolved' | 'resolved' | 'smart_study' | 'test'>(
    'unresolved'
  );
  const isId = uiLang === 'id';

  const mistakes: MistakeRecord[] = studySet.mistakes || [];
  const unresolvedCount = mistakes.filter((m) => !m.resolved).length;
  const resolvedCount = mistakes.filter((m) => m.resolved).length;

  const filtered = mistakes.filter((m) => {
    if (filter === 'unresolved') return !m.resolved;
    if (filter === 'resolved') return m.resolved;
    if (filter === 'smart_study') return m.source === 'smart_study';
    if (filter === 'test') return m.source === 'test';
    return true;
  });

  const analysis = studySet.weakSpotAnalysis;

  const taxonomySummary = (() => {
    const counts = new Map<string, number>();
    const sourceList = unresolvedCount > 0 ? mistakes.filter((m) => !m.resolved) : mistakes;
    for (const m of sourceList) {
      const tags =
        m.misconceptionTags && m.misconceptionTags.length > 0
          ? m.misconceptionTags
          : inferMisconceptionTagsForMistake({
              question: m.question,
              chosenIndex: m.userSelectedIndex,
              userAnswerSummary: m.userAnswerSummary,
            });
      for (const t of tags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([tagId, count]) => ({
        tagId,
        count,
        label: getMisconceptionLabel(tagId, isId),
        tip: MISCONCEPTION_TAXONOMY[tagId]?.remediationTipId,
      }));
  })();

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#272A30] pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-[#F4F3EF]">
            {isId ? 'Bank Soal Salah & Analisis Kelemahan' : 'Mistake Notebook & Weak-Spot Drill'}
          </h1>
          <p className="text-xs text-[#94969C] font-mono tabular-nums mt-1">
            {mistakes.length} {isId ? 'total salah' : 'total logged'} · {unresolvedCount}{' '}
            {isId ? 'belum tuntas' : 'unresolved'} · {resolvedCount}{' '}
            {isId ? 'sudah dikuasai' : 'mastered'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isAnalyzing || mistakes.length === 0}
            onClick={onAnalyzePatterns}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {isAnalyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <BrainCircuit className="w-3.5 h-3.5 text-[#E8A838]" />
            )}
            {isId ? 'Analisis Pola Kesalahan AI' : 'Analyze Error Patterns'}
          </button>

          <button
            type="button"
            disabled={isGeneratingDrill || unresolvedCount === 0}
            onClick={onLaunchWeakSpotDrill}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {isGeneratingDrill ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Target className="w-3.5 h-3.5" />
            )}
            {isId ? 'Latih Ulang Kelemahan' : 'Weak-Spot Drill'}
          </button>
        </div>
      </div>

      {/* Segmented sub-tab: Mistakes & Diagnosis vs Mastery Analytics (P7) */}
      <div className="inline-flex items-center rounded-xl bg-[#17191C] border border-[#272A30] p-1 gap-1">
        <button
          type="button"
          onClick={() => setSubTab('mistakes')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            subTab === 'mistakes'
              ? 'bg-[#E8A838] text-[#111214] font-semibold'
              : 'text-[#94969C] hover:text-[#F4F3EF]'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5" />
          {isId ? 'Bank Soal Salah & Diagnosis' : 'Mistakes & Diagnosis'}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('mastery')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
            subTab === 'mastery'
              ? 'bg-[#E8A838] text-[#111214] font-semibold'
              : 'text-[#94969C] hover:text-[#F4F3EF]'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          {isId ? 'Penguasaan & Analitik' : 'Mastery & Analytics'}
        </button>
      </div>

      {subTab === 'mastery' ? (
        <MasteryAnalyticsPanel
          studySet={studySet}
          uiLang={uiLang}
          onUpdateLearnerGoals={onUpdateLearnerGoals}
          onRequestConceptReassessment={onRequestConceptReassessment}
          onOpenStudyGuideSection={onOpenStudyGuideSection}
          onLaunchActiveLearning={onLaunchActiveLearning}
          onOverrideDiagnosis={onOverrideDiagnosis}
        />
      ) : (
        <>
      {/* Taxonomy Misconception Frequency Strip */}
      {taxonomySummary.length > 0 && (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] px-5 py-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-mono font-semibold text-[#E8A838]">
              {isId ? 'Pola Miskonsepsi Terdeteksi (Taksonomi Bab)' : 'Detected Misconception Patterns'}
            </span>
            <span className="text-[11px] font-mono text-[#94969C]">
              {isId ? 'Otomatis dari riwayat salah' : 'Auto-tagged'}
            </span>
          </div>
          <div className="divide-y divide-[#22252A]">
            {taxonomySummary.map((row) => (
              <div key={row.tagId} className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <span className="font-semibold text-[#F4F3EF]">{row.label}</span>
                  {row.tip && (
                    <p className="text-[11px] text-[#94969C]">{row.tip}</p>
                  )}
                </div>
                <span className="font-mono tabular-nums text-[#FBBF24] shrink-0">
                  {row.count}x
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI Misconception Pattern Analysis (flat hairline-divided panel) */}
      {analysis && (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#272A30] flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-[#E8A838] flex items-center gap-2">
              <BrainCircuit className="w-4 h-4" />
              {isId ? 'Ringkasan Pola Kesalahan Konsep' : 'Misconception Pattern Summary'}
            </h2>
            {analysis.modelId && (
              <span className="text-[11px] font-mono text-[#94969C]">{analysis.modelId}</span>
            )}
          </div>
          <div className="px-6 py-4">
            <RichStudyText
              text={analysis.summary}
              className="text-sm text-[#D4D3CE] prose-measure"
            />
          </div>

          {analysis.patterns.length > 0 && (
            <div className="border-t border-[#272A30] divide-y divide-[#272A30] bg-[#0E0F11]">
              {analysis.patterns.map((pat, idx) => (
                <div key={idx} className="px-6 py-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F4F3EF]">{pat.concept}</span>
                    <span className="text-[11px] font-mono tabular-nums text-[#FBBF24]">
                      {pat.frequency}x
                    </span>
                  </div>
                  <div className="text-xs text-[#94969C] prose-measure">
                    <RichStudyText text={pat.misconception} />
                  </div>
                  <div className="text-xs text-[#E8A838] prose-measure">
                    <RichStudyText text={pat.recommendation} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0E0F11] border border-[#272A30] w-fit">
        {(
          [
            ['unresolved', isId ? `Belum Tuntas (${unresolvedCount})` : `Unresolved (${unresolvedCount})`],
            ['all', isId ? `Semua (${mistakes.length})` : `All (${mistakes.length})`],
            ['resolved', isId ? `Dikuasai (${resolvedCount})` : `Mastered (${resolvedCount})`],
            ['smart_study', 'Smart Study'],
            ['test', 'Test'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              filter === key
                ? 'bg-[#17191C] text-[#F4F3EF] border border-[#343840]'
                : 'text-[#94969C] hover:text-[#F4F3EF]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Mistakes List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center space-y-2">
          <p className="text-sm text-[#94969C] prose-measure mx-auto">
            {mistakes.length === 0
              ? isId
                ? 'Belum ada kesalahan tercatat. Setiap jawaban salah di Smart Study atau Test akan otomatis masuk ke sini.'
                : 'No mistakes recorded yet. Wrong answers in Smart Study or Test will automatically appear here.'
              : isId
              ? 'Tidak ada soal pada filter ini.'
              : 'No items match this filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const typeLabel = getQuestionTypeLabel(item.question.questionType, uiLang);
            const userSummary =
              item.userAnswerSummary ||
              formatUserAnswerSummary(item.question, uiLang, item.userSelectedIndex);
            const correctSummary =
              item.correctAnswerSummary ||
              formatCorrectAnswerSummary(item.question, uiLang);

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-5 space-y-3 transition-colors ${
                  item.resolved
                    ? 'bg-[#0F211B]/50 border-[#34D399]/35'
                    : 'bg-[#17191C] border-[#272A30]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-mono tabular-nums text-[#94969C]">
                    <span className="text-[#E8A838]">
                      {item.source === 'test' ? 'Test Mode' : 'Smart Study'}
                    </span>
                    <span>·</span>
                    <span className="text-[#D4D3CE]">{typeLabel}</span>
                    <span>·</span>
                    <span>Likert {item.question.difficultyLikert}/6</span>
                    <span>·</span>
                    <span
                      className={`inline-flex items-center gap-1 font-sans font-semibold ${
                        item.resolved ? 'text-[#34D399]' : 'text-[#FBBF24]'
                      }`}
                    >
                      {item.resolved ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5" />
                      )}
                      {item.resolved
                        ? isId
                          ? 'Sudah Dikuasai'
                          : 'Mastered'
                        : isId
                        ? 'Perlu Dilatih'
                        : 'Needs Drill'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {studySet.materials.length > 0 && onOpenGrounding && (
                      <button
                        type="button"
                        onClick={() => {
                          const kgCtx = resolveQuestionKnowledgeContext(studySet, item.question);
                          onOpenGrounding({
                            title: item.question.question.slice(0, 80),
                            queryText: item.question.question,
                            sourceMaterialId: item.question.sourceMaterialId,
                            sourcePageNumber: item.question.sourcePageNumber,
                            sourceExcerpt: item.question.sourceExcerpt,
                            keywords: [
                              item.question.question,
                              ...(item.question.coveredChecklistLabels || []),
                            ],
                            ...kgCtx,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-xs font-medium text-[#E8A838] transition-colors whitespace-nowrap shrink-0"
                      >
                        <FileSearch className="w-3.5 h-3.5" />
                        {isId ? 'Lihat Asal Soal & Materi' : 'Check Source & Context'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleResolved(item.id)}
                      className="px-3 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                    >
                      {item.resolved
                        ? isId
                          ? 'Buka Lagi'
                          : 'Reopen'
                        : isId
                        ? 'Tandai Paham'
                        : 'Mark Mastered'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveMistake(item.id)}
                      className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F87171] hover:bg-[#261214] transition-colors"
                      aria-label="Remove mistake"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="text-base font-display font-semibold text-[#F4F3EF] prose-measure">
                  <RichStudyText text={item.question.question} terms={item.question.glossaryTerms} />
                </div>

                {item.question.visualGraph && (
                  <ScientificGraphRenderer spec={item.question.visualGraph} uiLang={uiLang} />
                )}

                {item.question.calculus3D && (
                  <Calculus3DVisualPanel spec={item.question.calculus3D} uiLang={uiLang} />
                )}

                {item.question.matrixVisual && (
                  <MatrixVisualPanel spec={item.question.matrixVisual} isAnswered={true} uiLang={uiLang} />
                )}

                {item.question.chemistryVisual && (
                  <ChemistryVisualPanel spec={item.question.chemistryVisual} isAnswered={true} uiLang={uiLang} />
                )}

                {(item.question.readingPassage ||
                  item.question.englishVisual ||
                  item.question.errorCorrectionConfig) && (
                  <EnglishVisualPanel
                    question={item.question}
                    isAnswered={true}
                    uiLang={uiLang}
                  />
                )}

                {(() => {
                  const rowTags =
                    item.misconceptionTags && item.misconceptionTags.length > 0
                      ? item.misconceptionTags
                      : inferMisconceptionTagsForMistake({
                          question: item.question,
                          chosenIndex: item.userSelectedIndex,
                          userAnswerSummary: item.userAnswerSummary,
                        });
                  if (rowTags.length === 0) return null;
                  return (
                    <div className="text-[11px] font-mono text-[#FBBF24]">
                      {isId ? 'Tag Kesalahan: ' : 'Misconception Tag: '}
                      {rowTags.map((t) => getMisconceptionLabel(t, isId)).join(' · ')}
                    </div>
                  );
                })()}

                {/* P3: Structured Learning Diagnosis & inline learner override */}
                {(() => {
                  const diag = [...(studySet.diagnoses || [])]
                    .reverse()
                    .find((d) => d.questionId === item.question.id);
                  if (!diag) return null;
                  const eff = getEffectiveDiagnosisCategory(diag);
                  const meta = ERROR_TAXONOMY_REGISTRY[eff];
                  return (
                    <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#E8A838]">
                            {isId ? 'Diagnosis:' : 'Diagnosis:'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#17191C] border border-[#E8A838]/40 text-[#F4F3EF] text-[11px] font-medium">
                            {isId ? meta.labelId : meta.labelEn}
                          </span>
                          <span className="font-mono text-[10px] text-[#94969C]">
                            {diag.status} · {Math.round(diag.confidence * 100)}%
                            {diag.userOverride ? ` · ${isId ? 'dikoreksi' : 'overridden'}` : ''}
                          </span>
                        </div>
                        {onOverrideDiagnosis && (
                          <select
                            aria-label={isId ? 'Ubah kategori diagnosis' : 'Override diagnosis category'}
                            value={eff}
                            onChange={(e) =>
                              onOverrideDiagnosis(
                                diag.diagnosisId,
                                e.target.value as LearningErrorCategory
                              )
                            }
                            className="rounded bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] text-[#D4D3CE] focus:outline-none"
                          >
                            {ALL_ERROR_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {isId
                                  ? ERROR_TAXONOMY_REGISTRY[cat].labelId
                                  : ERROR_TAXONOMY_REGISTRY[cat].labelEn}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <p className="text-[11px] text-[#94969C]">{diag.reasoning}</p>
                      {diag.missingSignals.length > 0 && (
                        <p className="text-[10px] text-[#686B73]">
                          {isId ? 'Sinyal belum tersedia: ' : 'Missing signals: '}
                          {diag.missingSignals.slice(0, 2).join(' ')}
                        </p>
                      )}
                    </div>
                  );
                })()}

                <div className="text-xs space-y-1.5 text-[#D4D3CE] prose-measure py-1">
                  <div className="flex items-start gap-1.5">
                    <strong className="text-[#F87171] shrink-0">
                      {isId ? 'Jawaban Anda:' : 'Your Answer:'}
                    </strong>{' '}
                    <span className="text-[#FCA5A5]">{userSummary}</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <strong className="text-[#34D399] shrink-0">
                      {isId ? 'Jawaban Benar:' : 'Correct Answer:'}
                    </strong>{' '}
                    <span className="text-[#34D399] font-medium">{correctSummary}</span>
                  </div>
                </div>

                {/* Cara Penyelesaian (Structured Step-by-Step Solution) */}
                {item.question.solutionSteps && item.question.solutionSteps.length > 0 && (
                  <div className="pt-2 border-t border-[#272A30]/60 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-[#E8A838]">
                      <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                      <span>{isId ? 'Cara Penyelesaian' : 'Step-by-Step Solution'}</span>
                    </div>
                    <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 space-y-1.5">
                      {item.question.solutionSteps.map((step, sIdx) => (
                        <div key={sIdx} className="text-xs text-[#D4D3CE] leading-relaxed flex items-start gap-2">
                          <span className="font-mono text-[11px] text-[#E8A838] font-bold shrink-0 mt-0.5">
                            {sIdx + 1}.
                          </span>
                          <span className="flex-1">
                            <RichStudyText text={step} terms={item.question.glossaryTerms} inlineOnly />
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {item.question.explanationBullets.length > 0 && (
                  <div className="pt-1 border-t border-[#272A30]/40">
                    <ul className="list-disc pl-5 text-xs text-[#D4D3CE] space-y-1.5 prose-measure">
                      {item.question.explanationBullets.map((b, i) => (
                        <li key={i}>
                          <RichStudyText text={b} terms={item.question.glossaryTerms} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};

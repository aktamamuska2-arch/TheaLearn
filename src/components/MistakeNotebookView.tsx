import React, { useState } from 'react';
import { MistakeRecord, StudySet, UiLanguage } from '../types';
import { RichStudyText } from './RichStudyText';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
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
}) => {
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
          {filtered.map((item) => (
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

                <div className="flex items-center gap-2">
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

              <div className="text-xs space-y-1 text-[#D4D3CE] prose-measure">
                <div>
                  <strong className="text-[#F87171]">
                    {isId ? 'Jawaban Anda:' : 'Your Answer:'}
                  </strong>{' '}
                  {item.question.options[item.userSelectedIndex] ? (
                    <RichStudyText text={item.question.options[item.userSelectedIndex]} inlineOnly />
                  ) : (
                    '-'
                  )}
                </div>
                <div>
                  <strong className="text-[#34D399]">
                    {isId ? 'Jawaban Benar:' : 'Correct Answer:'}
                  </strong>{' '}
                  <RichStudyText text={item.question.options[item.question.correctIndex]} inlineOnly />
                </div>
              </div>

              {item.question.explanationBullets.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-[#D4D3CE] space-y-1.5 pt-1 prose-measure">
                  {item.question.explanationBullets.map((b, i) => (
                    <li key={i}>
                      <RichStudyText text={b} terms={item.question.glossaryTerms} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { MistakeRecord, StudySet, UiLanguage } from '../types';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  Loader2,
  Sparkles,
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
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2E2252] pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">
            {isId ? 'Bank Soal Salah & Analisis Kelemahan' : 'Mistake Notebook & Weak-Spot Drill'}
          </h1>
          <p className="text-xs text-slate-400 font-mono tabular-nums mt-1">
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
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#38296B] text-xs font-medium text-slate-100 transition-colors disabled:opacity-45"
          >
            {isAnalyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <BrainCircuit className="w-3.5 h-3.5 text-[#C4A5E8]" />
            )}
            {isId ? 'Analisis Pola Kesalahan AI' : 'Analyze Error Patterns'}
          </button>

          <button
            type="button"
            disabled={isGeneratingDrill || unresolvedCount === 0}
            onClick={onLaunchWeakSpotDrill}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors disabled:opacity-45"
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

      {/* AI Misconception Pattern Analysis */}
      {analysis && (
        <div className="rounded-2xl bg-[#181032] border border-[#3B2B6E] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-display font-semibold text-[#C4A5E8] flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              {isId ? 'Ringkasan Pola Kesalahan Konsep' : 'Misconception Pattern Summary'}
            </h2>
            {analysis.modelId && (
              <span className="text-[11px] font-mono text-slate-400">{analysis.modelId}</span>
            )}
          </div>
          <p className="text-sm text-slate-200 leading-relaxed">{analysis.summary}</p>

          {analysis.patterns.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {analysis.patterns.map((pat, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-[#120A28] border border-[#2E2252] p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{pat.concept}</span>
                    <span className="text-[11px] font-mono tabular-nums text-amber-300">
                      {pat.frequency}x
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{pat.misconception}</p>
                  <p className="text-[11px] text-[#C4A5E8]">{pat.recommendation}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#140B2D] border border-[#2E2252] w-fit">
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
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              filter === key
                ? 'bg-[#2C1E57] text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Mistakes List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#181032] border border-[#2E2252] p-10 text-center space-y-2">
          <p className="text-sm text-slate-200">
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
              className={`rounded-2xl border p-5 space-y-3 transition-colors ${
                item.resolved
                  ? 'bg-[#122023] border-[#4ADE80]/35'
                  : 'bg-[#190E2E] border-[#38296B]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-mono tabular-nums text-slate-400">
                  <span className="text-[#C4A5E8]">
                    {item.source === 'test' ? 'Test Mode' : 'Smart Study'}
                  </span>
                  <span>·</span>
                  <span>Likert {item.question.difficultyLikert}/6</span>
                  <span>·</span>
                  <span
                    className={`inline-flex items-center gap-1 font-sans font-semibold ${
                      item.resolved ? 'text-[#4ADE80]' : 'text-amber-300'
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
                    className="px-3 py-1 rounded-full bg-[#24194A] hover:bg-[#312263] text-xs font-medium text-white transition-colors"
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
                    className="p-1.5 rounded-lg text-slate-400 hover:text-[#F87171]"
                    aria-label="Remove mistake"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <h3 className="text-base font-display font-semibold text-white">
                {item.question.question}
              </h3>

              {item.question.visualGraph && (
                <ScientificGraphRenderer spec={item.question.visualGraph} uiLang={uiLang} />
              )}

              <div className="text-xs space-y-1 text-slate-300">
                <p>
                  <strong className="text-[#F87171]">
                    {isId ? 'Jawaban Anda:' : 'Your Answer:'}
                  </strong>{' '}
                  {item.question.options[item.userSelectedIndex] ?? '-'}
                </p>
                <p>
                  <strong className="text-[#4ADE80]">
                    {isId ? 'Jawaban Benar:' : 'Correct Answer:'}
                  </strong>{' '}
                  {item.question.options[item.question.correctIndex]}
                </p>
              </div>

              {item.question.explanationBullets.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-slate-300 space-y-1 pt-1">
                  {item.question.explanationBullets.map((b, i) => (
                    <li key={i}>{b}</li>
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

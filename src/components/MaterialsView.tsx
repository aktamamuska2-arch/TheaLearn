import React, { useState } from 'react';
import {
  StudyLanguage,
  StudySet,
  UiLanguage,
} from '../types';
import {
  BookOpenCheck,
  ChevronDown,
  ChevronUp,
  FileText,
  Globe2,
  Image as ImageIcon,
  Layers,
  Loader2,
  PenTool,
  Plus,
  Sparkles,
  Trash2,
  Youtube,
} from 'lucide-react';

interface MaterialsViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  isGenerating: boolean;
  generationTarget: 'questions' | 'guide' | 'flashcards' | null;
  onUpdateStudySet: (patch: Partial<StudySet>) => void;
  onOpenProvideModal: () => void;
  onGenerateQuestions: () => void;
  onGenerateStudyGuide: () => void;
  onGenerateFlashcards: () => void;
}

export const MaterialsView: React.FC<MaterialsViewProps> = ({
  studySet,
  uiLang,
  isGenerating,
  generationTarget,
  onUpdateStudySet,
  onOpenProvideModal,
  onGenerateQuestions,
  onGenerateStudyGuide,
  onGenerateFlashcards,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pageViewById, setPageViewById] = useState<Record<string, 'notes' | 'raw'>>({});
  const isId = uiLang === 'id';

  const getSourceIcon = (type: string) => {
    switch (type) {
      case 'youtube':
        return <Youtube className="w-4 h-4 text-[#F87171]" />;
      case 'image':
        return <ImageIcon className="w-4 h-4 text-[#C4A5E8]" />;
      case 'combined':
        return <Layers className="w-4 h-4 text-amber-300" />;
      default:
        return <FileText className="w-4 h-4 text-[#C4A5E8]" />;
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      {/* Editable Title matching Screenshot 2 background */}
      <div className="space-y-3">
        <input
          type="text"
          value={studySet.title}
          onChange={(e) => onUpdateStudySet({ title: e.target.value })}
          placeholder="Untitled"
          className="w-full bg-transparent text-3xl font-display font-bold text-white placeholder:text-slate-500 focus:outline-none border-b border-transparent focus:border-[#3B2B6E] pb-1"
        />

        {/* Prompt / Topic box */}
        <div className="rounded-xl bg-[#160E31] border border-[#2E2252] focus-within:border-[#C4A5E8]/70 p-3.5 transition-colors">
          <textarea
            rows={2}
            value={studySet.promptTopic}
            onChange={(e) => onUpdateStudySet({ promptTopic: e.target.value })}
            placeholder={
              isId
                ? 'Start typing to create... (misal: Fokus pada mekanisme enzim pencernaan & soal analisis klinis)'
                : 'Start typing to create... (e.g., Focus on digestive enzymes and clinical analysis questions)'
            }
            className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none resize-none"
          />
        </div>

        {/* Language selector matching Screenshot 2 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-xs text-slate-300">
            <Globe2 className="w-4 h-4 text-[#C4A5E8]" />
            <span className="text-slate-400">{isId ? 'Bahasa Materi:' : 'Language:'}</span>
            <select
              value={studySet.language}
              onChange={(e) =>
                onUpdateStudySet({ language: e.target.value as StudyLanguage })
              }
              className="rounded-lg bg-[#181032] border border-[#2E2252] px-2.5 py-1 text-xs text-white focus:outline-none focus:border-[#C4A5E8]"
            >
              <option value="auto">Default (Auto ID / EN)</option>
              <option value="id">Bahasa Indonesia</option>
              <option value="en">English</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={onGenerateQuestions}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {isGenerating && generationTarget === 'questions' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {isId
                ? `Buat Soal AI (Likert ${studySet.likertLevel}/6)`
                : `Generate AI Questions (Likert ${studySet.likertLevel}/6)`}
            </button>
            <button
              type="button"
              disabled={isGenerating}
              onClick={onGenerateStudyGuide}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#2E2252] text-slate-100 text-xs font-medium transition-colors disabled:opacity-50"
            >
              {isGenerating && generationTarget === 'guide' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BookOpenCheck className="w-3.5 h-3.5 text-[#C4A5E8]" />
              )}
              {isId ? 'Buat Study Guide' : 'Generate Study Guide'}
            </button>
            <button
              type="button"
              disabled={isGenerating}
              onClick={onGenerateFlashcards}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#2E2252] text-slate-100 text-xs font-medium transition-colors disabled:opacity-50"
            >
              {isGenerating && generationTarget === 'flashcards' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Layers className="w-3.5 h-3.5 text-[#C4A5E8]" />
              )}
              {isId ? 'Buat Flashcards' : 'Generate Flashcards'}
            </button>
          </div>
        </div>
      </div>

      {/* Materials Divider & + Add button matching Screenshot 2 */}
      <div className="border-t border-[#2E2252] pt-4">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <span className="text-sm font-display font-semibold text-white">
              {studySet.materials.length}{' '}
              {studySet.materials.length === 1 ? 'Material' : 'Materials'}
            </span>
            <button
              type="button"
              onClick={onOpenProvideModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#24194A] hover:bg-[#312263] border border-[#3D2D75] text-xs font-medium text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </div>

        {studySet.materials.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#342661] bg-[#130A2B] p-10 text-center space-y-3">
            <p className="text-sm text-slate-300">
              {isId
                ? 'Belum ada file atau catatan yang ditambahkan. Anda bisa menambahkan PDF, YouTube, gambar, atau langsung membuat soal dari prompt topik di atas.'
                : 'No materials added yet. Upload PDF, YouTube, images, or generate directly from the topic prompt above.'}
            </p>
            <button
              type="button"
              onClick={onOpenProvideModal}
              className="px-4 py-2 rounded-full bg-white text-[#0D061F] text-xs font-semibold hover:bg-slate-100 transition-colors"
            >
              {isId ? '+ Tambah Materi Sekarang' : '+ Add Materials'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {studySet.materials.map((mat) => {
              const expanded = expandedId === mat.id;
              const pageNotes = mat.pageNotes || [];
              const hasPages = pageNotes.length > 0;
              const visionCount = pageNotes.filter(
                (p) => p.extractionMode === 'vision' || p.extractionMode === 'hybrid'
              ).length;
              const activeMode = pageViewById[mat.id] ?? (hasPages ? 'notes' : 'raw');

              return (
                <div
                  key={mat.id}
                  className="rounded-xl bg-[#181032] border border-[#2E2252] overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#231847] flex items-center justify-center shrink-0">
                        {getSourceIcon(mat.sourceType)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">{mat.title}</p>
                        <p className="text-xs text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-1.5">
                          <span>
                            {mat.sourceType} · {mat.charCount.toLocaleString()} chars
                          </span>
                          {hasPages && (
                            <span className="px-1.5 py-0.5 rounded bg-[#251A4B] text-[#D8C5F3] text-[10px]">
                              {pageNotes.length} {isId ? 'hal' : 'pages'}
                              {visionCount > 0 ? ` · ${visionCount} Vision` : ''}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : mat.id)}
                        className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-[#24194A] transition-colors"
                        aria-label="Toggle preview"
                      >
                        {expanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStudySet({
                            materials: studySet.materials.filter((m) => m.id !== mat.id),
                          })
                        }
                        className="p-2 rounded-lg text-slate-400 hover:text-[#F87171] hover:bg-[#2D1426] transition-colors"
                        aria-label="Delete material"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="px-4 pb-4 pt-2 border-t border-[#2E2252]/70 space-y-3">
                      {hasPages && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setPageViewById((prev) => ({ ...prev, [mat.id]: 'notes' }))
                            }
                            className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                              activeMode === 'notes'
                                ? 'bg-[#C4A5E8] text-[#0D061F] font-semibold'
                                : 'bg-[#221647] text-slate-300 hover:text-white'
                            }`}
                          >
                            {isId
                              ? `Catatan AI per Halaman (${pageNotes.length})`
                              : `AI Page Notes (${pageNotes.length})`}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPageViewById((prev) => ({ ...prev, [mat.id]: 'raw' }))
                            }
                            className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                              activeMode === 'raw'
                                ? 'bg-[#C4A5E8] text-[#0D061F] font-semibold'
                                : 'bg-[#221647] text-slate-300 hover:text-white'
                            }`}
                          >
                            {isId ? 'Teks Lengkap' : 'Full Raw Text'}
                          </button>
                        </div>
                      )}

                      {hasPages && activeMode === 'notes' ? (
                        <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                          {pageNotes.map((pn) => (
                            <div
                              key={pn.pageNumber}
                              className="rounded-lg bg-[#120A2A] border border-[#2C2054] p-3 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                                <span className="text-white font-semibold">
                                  {isId ? `Halaman ${pn.pageNumber}` : `Page ${pn.pageNumber}`}
                                </span>
                                <span className="text-[#C4A5E8]">
                                  {pn.extractionMode.toUpperCase()}
                                </span>
                              </div>
                              <p className="text-xs text-slate-100 whitespace-pre-wrap leading-relaxed">
                                {pn.aiSummaryNote}
                              </p>
                              {pn.scribbleTranscript && (
                                <div className="rounded bg-[#211536] border border-amber-400/30 px-2.5 py-1.5 text-[11px] text-amber-100">
                                  <span className="font-mono text-amber-300 inline-flex items-center gap-1 mr-1.5">
                                    <PenTool className="w-3 h-3" />
                                    {isId ? 'Coretan:' : 'Scribbles:'}
                                  </span>
                                  {pn.scribbleTranscript}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <pre className="whitespace-pre-wrap font-sans text-xs text-slate-300 leading-relaxed max-h-60 overflow-y-auto">
                          {mat.content}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

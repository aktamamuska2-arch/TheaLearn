import React, { useRef, useState } from 'react';
import { NavTab, StudySet, UiLanguage } from '../types';
import {
  exportStudySetJson,
  parseImportedStudySetJson,
} from '../utils/exportImport';
import {
  BookOpen,
  Download,
  FilePlus2,
  FolderOpen,
  KeyRound,
  Layers,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

interface HomeViewProps {
  studySets: StudySet[];
  activeSetId: string;
  uiLang: UiLanguage;
  configuredKeyCount: number;
  onSelectSet: (id: string, navigateTo?: NavTab) => void;
  onCreateNewSet: () => void;
  onImportStudySet: (imported: StudySet) => void;
  onDeleteSet: (id: string) => void;
  onOpenApiKeyModal: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  studySets,
  activeSetId,
  uiLang,
  configuredKeyCount,
  onSelectSet,
  onCreateNewSet,
  onImportStudySet,
  onDeleteSet,
  onOpenApiKeyModal,
}) => {
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const isId = uiLang === 'id';

  const handleImportJson = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const setObj = parseImportedStudySetJson(text);
      onImportStudySet(setObj);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Gagal membaca JSON Study Set.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      {/* Hero Workspace Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1C113D] via-[#150C2F] to-[#110824] border border-[#2E2252] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-white text-balance">
            {isId
              ? 'Ruang Belajar Adaptif Bertenaga Coarena AI'
              : 'Adaptive Study Workspace Powered by Coarena AI'}
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            {isId
              ? 'Unggah PDF, dokumen, gambar catatan, atau tautan YouTube untuk membuat soal adaptif Likert 1–6 dengan 10 indikator kebervariasian, Study Guide, Flashcard Anki, dan Mode Ujian.'
              : 'Upload PDFs, docs, study images, or YouTube links to generate Likert 1–6 adaptive questions with 10 variability indicators, Study Guides, Anki Flashcards, and Timed Tests.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => handleImportJson(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#38296B] text-xs font-medium text-slate-100 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            {isId ? 'Impor JSON' : 'Import JSON'}
          </button>
          <button
            type="button"
            onClick={onCreateNewSet}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors"
          >
            <FilePlus2 className="w-4 h-4" />
            {isId ? 'Study Set Baru' : 'New Study Set'}
          </button>
        </div>
      </div>

      {configuredKeyCount === 0 && (
        <div className="rounded-xl bg-[#1D133E] border border-[#C4A5E8]/50 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-slate-200">
            <KeyRound className="w-4 h-4 text-[#C4A5E8] shrink-0" />
            <span>
              {isId
                ? 'Tambahkan hingga 6 API key Coarena gratis Anda agar AI dapat membuat soal baru, menganalisis gambar, dan mengaktifkan Tutor Learn More.'
                : 'Add up to 6 Coarena API keys to unlock AI question generation, image OCR, and the Learn More AI Tutor.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenApiKeyModal}
            className="px-4 py-1.5 rounded-full bg-white text-[#0D061F] text-xs font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            {isId ? 'Atur 6 API Key' : 'Configure 6 Keys'}
          </button>
        </div>
      )}

      {importError && (
        <div className="rounded-xl bg-[#2D1426] border border-[#F87171]/40 px-4 py-3 text-xs text-[#FCA5A5]">
          {importError}
        </div>
      )}

      {/* Study Sets Grid */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-display font-semibold text-white">
            {isId ? 'Study Set Tersimpan (Browser Lokal)' : 'Saved Study Sets (Local Browser)'}
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {studySets.length} {isId ? 'set' : 'sets'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {studySets.map((set) => {
            const isActive = set.id === activeSetId;
            return (
              <div
                key={set.id}
                className={`rounded-2xl p-5 border transition-colors flex flex-col justify-between gap-4 ${
                  isActive
                    ? 'bg-[#1D133E] border-[#C4A5E8]/70'
                    : 'bg-[#150D2D] border-[#2E2252] hover:border-[#493780]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-display font-semibold text-white leading-snug">
                      {set.title}
                    </h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => exportStudySetJson(set)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#271B4D]"
                        title={isId ? 'Ekspor JSON' : 'Export JSON'}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      {studySets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteSet(set.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#F87171] hover:bg-[#2D1426]"
                          title={isId ? 'Hapus Study Set' : 'Delete Study Set'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 line-clamp-2">
                    {set.promptTopic ||
                      (isId ? 'Belum ada deskripsi topik.' : 'No topic description yet.')}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums pt-1">
                    <span>Level {set.level} ({set.xpPercent}%)</span>
                    <span aria-hidden="true">·</span>
                    <span>{set.questions.length} Q</span>
                    <span aria-hidden="true">·</span>
                    <span>{set.flashcards.length} FC</span>
                    <span aria-hidden="true">·</span>
                    <span>Likert {set.likertLevel}/6</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#2E2252]/70">
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'smart_study')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Smart Study
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'materials')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#24194A] hover:bg-[#312263] text-xs font-medium text-slate-100 transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Materials
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'flashcards')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#24194A] hover:bg-[#312263] text-xs font-medium text-slate-100 transition-colors"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Flashcards
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'study_guide')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#24194A] hover:bg-[#312263] text-xs font-medium text-slate-100 transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Guide
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

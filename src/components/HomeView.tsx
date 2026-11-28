import React, { useRef, useState } from 'react';
import { NavTab, StudySet, UiLanguage } from '../types';
import {
  exportStudySetJson,
  parseImportedStudySetJson,
} from '../utils/exportImport';
import {
  ArrowRight,
  BookOpen,
  Download,
  FilePlus2,
  FolderOpen,
  KeyRound,
  Layers,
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
    <div className="max-w-5xl mx-auto px-6 py-10 space-y-8">
      {/* Editorial Studio Header */}
      <section className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2.5 prose-measure">
          <h1 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[#F4F3EF]">
            {isId
              ? 'Ruang Belajar Adaptif Bertenaga Coarena AI'
              : 'Adaptive Study Workspace Powered by Coarena AI'}
          </h1>
          <p className="text-sm text-[#D4D3CE] leading-relaxed">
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
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#111214] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {isId ? 'Impor JSON' : 'Import JSON'}
          </button>
          <button
            type="button"
            onClick={onCreateNewSet}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-4 h-4" />
            {isId ? 'Study Set Baru' : 'New Study Set'}
          </button>
        </div>
      </section>

      {configuredKeyCount === 0 && (
        <div className="rounded-xl bg-[#17191C] border border-[#E8A838]/45 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-[#D4D3CE] prose-measure">
            <KeyRound className="w-4 h-4 text-[#E8A838] shrink-0" />
            <span>
              {isId
                ? 'Tambahkan hingga 6 API key Coarena gratis Anda agar AI dapat membuat soal baru, menganalisis gambar, dan mengaktifkan Tutor Learn More.'
                : 'Add up to 6 Coarena API keys to unlock AI question generation, image OCR, and the Learn More AI Tutor.'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenApiKeyModal}
            className="px-4 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {isId ? 'Atur 6 API Key' : 'Configure 6 Keys'}
          </button>
        </div>
      )}

      {importError && (
        <div className="rounded-xl bg-[#261214] border border-[#F87171]/40 px-4 py-3 text-xs text-[#FCA5A5]">
          {importError}
        </div>
      )}

      {/* Study Sets Ledger */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#272A30] pb-3">
          <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
            {isId ? 'Study Set Tersimpan (Browser Lokal)' : 'Saved Study Sets (Local Browser)'}
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#94969C]">
            {studySets.length} {isId ? 'set' : 'sets'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {studySets.map((set) => {
            const isActive = set.id === activeSetId;
            return (
              <div
                key={set.id}
                className={`rounded-xl p-5 border transition-colors flex flex-col justify-between gap-4 ${
                  isActive
                    ? 'bg-[#17191C] border-[#E8A838]/70'
                    : 'bg-[#17191C] border-[#272A30] hover:border-[#3E424B]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-display font-semibold text-[#F4F3EF] leading-snug">
                      {set.title}
                    </h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => exportStudySetJson(set)}
                        className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
                        title={isId ? 'Ekspor JSON' : 'Export JSON'}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      {studySets.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteSet(set.id)}
                          className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F87171] hover:bg-[#261214] transition-colors"
                          title={isId ? 'Hapus Study Set' : 'Delete Study Set'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-[#94969C] line-clamp-2 leading-relaxed">
                    {set.promptTopic ||
                      (isId ? 'Belum ada deskripsi topik.' : 'No topic description yet.')}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#94969C] font-mono tabular-nums pt-1">
                    <span className={isActive ? 'text-[#E8A838]' : 'text-[#D4D3CE]'}>
                      Level {set.level} ({set.xpPercent}%)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{set.questions.length} Q</span>
                    <span aria-hidden="true">·</span>
                    <span>{set.flashcards.length} FC</span>
                    <span aria-hidden="true">·</span>
                    <span>Likert {set.likertLevel}/6</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#272A30]">
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'smart_study')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Smart Study</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'materials')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Materials
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'flashcards')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Flashcards
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSet(set.id, 'study_guide')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Guide
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

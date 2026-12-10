import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { NavTab, StudySet, SubjectFocus, UiLanguage } from '../types';
import {
  exportStudySetJson,
  exportStudySetZip,
  importStudySetZip,
  parseImportedStudySetJson,
} from '../utils/exportImport';
import {
  AlertCircle,
  Archive,
  ArrowRight,
  BookOpen,
  Download,
  FileCheck2,
  FilePlus2,
  FolderOpen,
  GraduationCap,
  KeyRound,
  Layers,
  Loader2,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { getSubjectCatalogMeta, SubjectFocusSelector } from './SubjectFocusSelector';

interface HomeViewProps {
  studySets: StudySet[];
  activeSetId: string;
  uiLang: UiLanguage;
  configuredKeyCount: number;
  onSelectSet: (id: string, navigateTo?: NavTab) => void;
  onCreateNewSet: () => void;
  onImportStudySet: (imported: StudySet) => void;
  onDeleteSet: (id: string) => void;
  onUpdateSetSubject: (id: string, subjectFocus: SubjectFocus) => void;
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
  onUpdateSetSubject,
  onOpenApiKeyModal,
}) => {
  const [importError, setImportError] = useState<string | null>(null);
  const [isExportingZip, setIsExportingZip] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const isId = uiLang === 'id';

  const activeSet = studySets.find((s) => s.id === activeSetId) ?? studySets[0];

  const telemetry = useMemo(() => {
    let totalNativeDocs = 0;
    let totalMaterials = 0;
    let totalFeynmanSessions = 0;
    let masteredFeynman = 0;
    let unresolvedMistakes = 0;
    let totalQuestions = 0;

    for (const s of studySets) {
      totalMaterials += s.materials.length;
      totalNativeDocs += s.materials.filter((m) => m.hasNativeBinary).length;
      const sessions = Object.values(s.feynmanSessions || {});
      totalFeynmanSessions += sessions.length;
      masteredFeynman += sessions.filter((fs) => fs.latestEvaluation?.isMastered).length;
      unresolvedMistakes += (s.mistakes || []).filter((m) => !m.resolved).length;
      totalQuestions += s.questions.length;
    }

    return {
      totalNativeDocs,
      totalMaterials,
      totalFeynmanSessions,
      masteredFeynman,
      unresolvedMistakes,
      totalQuestions,
    };
  }, [studySets]);

  const handleExportZip = async (set: StudySet) => {
    if (isExportingZip) return;
    setImportError(null);
    setIsExportingZip(set.id);
    try {
      await exportStudySetZip(set, (msg) => {
        setExportNotice(msg ? msg : null);
      });
    } catch (err) {
      setExportNotice(null);
      setImportError(
        err instanceof Error
          ? err.message
          : isId
          ? 'Gagal mengekspor arsip ZIP Study Set.'
          : 'Failed to export Study Set ZIP archive.'
      );
    } finally {
      setIsExportingZip(null);
      setTimeout(() => setExportNotice(null), 4500);
    }
  };

  const handleImportFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      if (file.name.toLowerCase().endsWith('.zip')) {
        setExportNotice(isId ? 'Membuka dan memulihkan berkas ZIP...' : 'Unpacking and restoring ZIP...');
        const setObj = await importStudySetZip(file, (msg) => setExportNotice(msg));
        onImportStudySet(setObj);
        setTimeout(() => setExportNotice(null), 3500);
      } else {
        const text = await file.text();
        const setObj = parseImportedStudySetJson(text);
        onImportStudySet(setObj);
      }
    } catch (err) {
      setExportNotice(null);
      setImportError(err instanceof Error ? err.message : 'Gagal membaca berkas Study Set.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-7">
      {/* Dark Studio Bento Hero + Live Telemetry */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 7 cols: Active Studio Command Deck */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-7 rounded-xl bg-gradient-to-br from-[#17191C] via-[#17191C] to-[#131715] border border-[#272A30] p-6 flex flex-col justify-between gap-6 relative overflow-hidden"
        >
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono uppercase tracking-wider">
              <span className="text-[#E8A838] font-semibold">
                {isId ? 'Dark Studio Bento · TheaLearn' : 'Dark Studio Bento · TheaLearn'}
              </span>
              {activeSet && (
                <span className="text-[#94969C] tabular-nums">
                  Lv.{activeSet.level} · {activeSet.xpPercent}% · Likert {activeSet.likertLevel}/6
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-[26px] font-display font-bold tracking-tight text-[#F4F3EF] leading-snug">
              {activeSet
                ? activeSet.title
                : isId
                ? 'Ruang Belajar Adaptif Bertenaga AI'
                : 'Adaptive AI Study Workspace'}
            </h1>
            <p className="text-xs sm:text-sm text-[#D4D3CE] leading-relaxed prose-measure line-clamp-2">
              {activeSet?.promptTopic ||
                (isId
                  ? 'Simpan PDF asli di browser, uji pemahaman lewat Mode Feynman AI ("Ajari AI"), dan lompat langsung ke halaman buku sumber.'
                  : 'Keep original PDFs locally in IndexedDB, stress-test concepts with Feynman AI ("Teach AI"), and jump straight to source pages.')}
            </p>
          </div>

          <div className="space-y-4">
            {activeSet && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#94969C]">
                  <span className="flex items-center gap-1.5 text-[#D4D3CE]">
                    <Star className="w-3.5 h-3.5 text-[#E8A838] fill-current" />
                    {activeSet.masteryStars}/3 {isId ? 'Bintang Siklus' : 'Cycle Stars'}
                  </span>
                  <span>{activeSet.xpPercent}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#0E0F11] border border-[#272A30] overflow-hidden">
                  <div
                    className="h-full bg-[#E8A838] transition-all duration-300"
                    style={{ width: `${Math.max(3, activeSet.xpPercent)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              {activeSet && (
                <button
                  type="button"
                  onClick={() => onSelectSet(activeSet.id, 'smart_study')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-all duration-150 hover:-translate-y-0.5 whitespace-nowrap shrink-0"
                >
                  <span>{isId ? 'Lanjut Smart Study' : 'Resume Smart Study'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onCreateNewSet}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#3E424B] text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[#E8A838]" />
                {isId ? 'Study Set Baru' : 'New Study Set'}
              </button>

              <input
                ref={fileRef}
                type="file"
                accept=".json,.zip"
                className="hidden"
                onChange={(e) => handleImportFile(e.target.files)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                {isId ? 'Impor JSON / ZIP' : 'Import JSON / ZIP'}
              </button>
            </div>
          </div>
        </motion.div>

        {/* Right 5 cols: 2x2 Bento Telemetry Tiles */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-5 grid grid-cols-2 gap-3"
        >
          <button
            type="button"
            onClick={() => activeSet && onSelectSet(activeSet.id, 'materials')}
            className="text-left rounded-xl bg-[#17191C] hover:bg-[#1C1F23] border border-[#272A30] hover:border-[#34D399]/50 p-4 flex flex-col justify-between gap-2 transition-all duration-150 hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between text-[#34D399]">
              <FileCheck2 className="w-4 h-4" />
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#94969C]">
                IndexedDB
              </span>
            </div>
            <div>
              <p className="text-xl font-display font-bold text-[#F4F3EF] tabular-nums">
                {telemetry.totalNativeDocs}
                <span className="text-xs font-mono font-normal text-[#94969C] ml-1">
                  /{telemetry.totalMaterials}
                </span>
              </p>
              <p className="text-[11px] text-[#94969C] mt-0.5">
                {isId ? 'PDF & File Asli Tersimpan' : 'Native Docs Stored'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => activeSet && onSelectSet(activeSet.id, 'study_guide')}
            className="text-left rounded-xl bg-[#17191C] hover:bg-[#1C1F23] border border-[#272A30] hover:border-[#34D399]/50 p-4 flex flex-col justify-between gap-2 transition-all duration-150 hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between text-[#34D399]">
              <GraduationCap className="w-4 h-4" />
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#94969C]">
                Feynman AI
              </span>
            </div>
            <div>
              <p className="text-xl font-display font-bold text-[#F4F3EF] tabular-nums">
                {telemetry.totalFeynmanSessions}
                <span className="text-xs font-mono font-normal text-[#34D399] ml-1.5">
                  ({telemetry.masteredFeynman} ✓)
                </span>
              </p>
              <p className="text-[11px] text-[#94969C] mt-0.5">
                {isId ? 'Sesi Ajari AI' : 'Teach-AI Sessions'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => activeSet && onSelectSet(activeSet.id, 'mistakes')}
            className="text-left rounded-xl bg-[#17191C] hover:bg-[#1C1F23] border border-[#272A30] hover:border-[#FBBF24]/50 p-4 flex flex-col justify-between gap-2 transition-all duration-150 hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between text-[#FBBF24]">
              <AlertCircle className="w-4 h-4" />
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#94969C]">
                Drill
              </span>
            </div>
            <div>
              <p className="text-xl font-display font-bold text-[#F4F3EF] tabular-nums">
                {telemetry.unresolvedMistakes}
              </p>
              <p className="text-[11px] text-[#94969C] mt-0.5">
                {isId ? 'Salah Belum Tuntas' : 'Unresolved Mistakes'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenApiKeyModal}
            className="text-left rounded-xl bg-[#17191C] hover:bg-[#1C1F23] border border-[#272A30] hover:border-[#E8A838]/50 p-4 flex flex-col justify-between gap-2 transition-all duration-150 hover:-translate-y-0.5"
          >
            <div className="flex items-center justify-between text-[#E8A838]">
              <KeyRound className="w-4 h-4" />
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#94969C]">
                Failover
              </span>
            </div>
            <div>
              <p className="text-xl font-display font-bold text-[#F4F3EF] tabular-nums">
                {configuredKeyCount}
                <span className="text-xs font-mono font-normal text-[#94969C] ml-1">/6</span>
              </p>
              <p className="text-[11px] text-[#94969C] mt-0.5">
                {isId ? 'Slot API Coarena Aktif' : 'Active AI Key Slots'}
              </p>
            </div>
          </button>
        </motion.div>
      </section>

      {configuredKeyCount === 0 && (
        <div className="rounded-xl bg-[#17191C] border border-[#E8A838]/45 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-[#D4D3CE] prose-measure">
            <KeyRound className="w-4 h-4 text-[#E8A838] shrink-0" />
            <span>
              {isId
                ? 'Tambahkan hingga 6 API key Coarena gratis Anda agar AI dapat membuat soal baru, menjalankan Mode Feynman, dan mengaktifkan Mochi AI.'
                : 'Add up to 6 Coarena API keys to unlock AI question generation, Feynman Mode, and Mochi AI.'}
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

      {exportNotice && (
        <div className="rounded-xl bg-[#17191C] border border-[#E8A838]/40 px-4 py-3 flex items-center gap-2.5 text-xs text-[#F4F3EF]">
          {isExportingZip ? (
            <Loader2 className="w-4 h-4 text-[#E8A838] animate-spin shrink-0" />
          ) : (
            <Archive className="w-4 h-4 text-[#34D399] shrink-0" />
          )}
          <span>{exportNotice}</span>
        </div>
      )}

      {importError && (
        <div className="rounded-xl bg-[#261214] border border-[#F87171]/40 px-4 py-3 text-xs text-[#FCA5A5]">
          {importError}
        </div>
      )}

      {/* Study Sets Bento Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#272A30] pb-3">
          <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
            {isId ? 'Koleksi Study Set (Lokal & IndexedDB)' : 'Saved Study Sets (Local & IndexedDB)'}
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#94969C]">
            {studySets.length} {isId ? 'set' : 'sets'} · {telemetry.totalQuestions} Q
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {studySets.map((set, idx) => {
            const isActive = set.id === activeSetId;
            const nativeCount = set.materials.filter((m) => m.hasNativeBinary).length;
            const feynmanCount = Object.keys(set.feynmanSessions || {}).length;
            return (
              <motion.div
                key={set.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.18,
                  delay: Math.min(0.24, idx * 0.04),
                  ease: [0.16, 1, 0.3, 1],
                }}
                className={`rounded-xl p-5 border transition-all duration-150 hover:-translate-y-0.5 flex flex-col justify-between gap-4 ${
                  isActive
                    ? 'bg-[#17191C] border-[#E8A838]/75 shadow-[0_10px_28px_-14px_rgba(232,168,56,0.22)]'
                    : 'bg-[#17191C] border-[#272A30] hover:border-[#3E424B]'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-display font-semibold text-[#F4F3EF] leading-snug">
                      {set.title}
                    </h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleExportZip(set)}
                        disabled={Boolean(isExportingZip)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono text-[#E8A838] hover:text-[#F0B954] hover:bg-[#1E2025] disabled:opacity-50 transition-colors"
                        title={
                          isId
                            ? 'Ekspor Arsip ZIP (JSON + Semua PDF Asli)'
                            : 'Export ZIP Archive (JSON + Original PDFs)'
                        }
                      >
                        {isExportingZip === set.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                        <span>ZIP</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => exportStudySetJson(set)}
                        className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
                        title={isId ? 'Ekspor JSON Saja' : 'Export JSON Only'}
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

                  {/* Thin Progress Bar */}
                  <div className="h-1 w-full rounded-full bg-[#0E0F11] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        isActive ? 'bg-[#E8A838]' : 'bg-[#34D399]/70'
                      }`}
                      style={{ width: `${Math.max(4, set.xpPercent)}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#94969C] font-mono tabular-nums pt-0.5">
                    <span className={isActive ? 'text-[#E8A838]' : 'text-[#D4D3CE]'}>
                      Lv.{set.level} ({set.xpPercent}%)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{set.questions.length} Q</span>
                    <span aria-hidden="true">·</span>
                    <span>{set.flashcards.length} FC</span>
                    {nativeCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#34D399]">{nativeCount} PDF Asli</span>
                      </>
                    )}
                    {feynmanCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#60A5FA]">{feynmanCount} Feynman</span>
                      </>
                    )}
                    {set.subjectFocus && set.subjectFocus !== 'general' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={getSubjectCatalogMeta(set.subjectFocus).accentClass}>
                          {isId
                            ? getSubjectCatalogMeta(set.subjectFocus).labelId
                            : getSubjectCatalogMeta(set.subjectFocus).labelEn}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                    <span className="text-[11px] font-mono text-[#94969C]">
                      {isId ? 'Fokus Mapel:' : 'Subject Focus:'}
                    </span>
                    <SubjectFocusSelector
                      value={set.subjectFocus || 'general'}
                      uiLang={uiLang}
                      compact
                      onChange={(mode) => onUpdateSetSubject(set.id, mode)}
                    />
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
              </motion.div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

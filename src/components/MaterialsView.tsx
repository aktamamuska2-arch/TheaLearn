import React, { useState } from 'react';
import {
  GroundingRequest,
  MaterialItem,
  StudyLanguage,
  StudySet,
  UiLanguage,
} from '../types';
import { RichStudyText } from './RichStudyText';
import { SubjectFocusSelector } from './SubjectFocusSelector';
import { deleteMaterialBinary } from '../utils/nativeBinaryStore';
import {
  autoHighlightMaterialText,
  stripStabiloHighlights,
} from '../utils/mathFormat';
import { StorageManagerModal } from './StorageManagerModal';
import { formatBytes, getStorageQuotaEstimate, StorageEstimateResult } from '../utils/storageQuota';
import { evaluateStudyFoundation, getFoundationBlockingMessage } from '../utils/studyFoundationGate';
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eraser,
  ExternalLink,
  FileText,
  Globe2,
  HardDrive,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Network,
  PenTool,
  Play,
  Plus,
  Trash2,
  Youtube,
} from 'lucide-react';

interface MaterialsViewProps {
  studySet: StudySet;
  allStudySets?: StudySet[];
  uiLang: UiLanguage;
  isGenerating: boolean;
  isGeneratingMindMap?: boolean;
  generationTarget: 'questions' | 'guide' | 'flashcards' | null;
  onUpdateStudySet: (patch: Partial<StudySet>) => void;
  onMaterialsBinaryRemoved?: (removedMaterialIds: string[]) => void;
  onOpenProvideModal: () => void;
  onGenerateKnowledgeGraph?: () => void;
  onGenerateQuestions: () => void;
  onGenerateStudyGuide: () => void;
  onGenerateFlashcards: () => void;
  onOpenStudyGuideTab?: () => void;
  onOpenGrounding?: (req: GroundingRequest) => void;
}

export const MaterialsView: React.FC<MaterialsViewProps> = ({
  studySet,
  allStudySets,
  uiLang,
  isGenerating,
  isGeneratingMindMap = false,
  generationTarget,
  onUpdateStudySet,
  onMaterialsBinaryRemoved,
  onOpenProvideModal,
  onGenerateKnowledgeGraph,
  onGenerateQuestions,
  onGenerateStudyGuide,
  onGenerateFlashcards,
  onOpenStudyGuideTab,
  onOpenGrounding,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pageViewById, setPageViewById] = useState<Record<string, 'notes' | 'raw'>>({});
  const [selectedSnippet, setSelectedSnippet] = useState<string>('');
  const [isStorageModalOpen, setIsStorageModalOpen] = useState(false);
  const [quota, setQuota] = useState<StorageEstimateResult | null>(null);
  const isId = uiLang === 'id';
  const foundation = evaluateStudyFoundation(studySet);
  const isAnyAiBusy = isGenerating || isGeneratingMindMap;

  const refreshQuota = () => {
    getStorageQuotaEstimate().then(setQuota).catch(() => {});
  };

  React.useEffect(() => {
    refreshQuota();
  }, [studySet.materials.length]);

  const getSourceIcon = (type: string) => {
    switch (type) {
      case 'youtube':
        return <Youtube className="w-4 h-4 text-[#F87171]" />;
      case 'image':
        return <ImageIcon className="w-4 h-4 text-[#60A5FA]" />;
      case 'combined':
        return <Layers className="w-4 h-4 text-[#E8A838]" />;
      default:
        return <FileText className="w-4 h-4 text-[#E8A838]" />;
    }
  };

  const captureSelection = () => {
    const sel = window.getSelection()?.toString().trim() || '';
    if (sel.length >= 3 && sel.length <= 240) {
      setSelectedSnippet(sel);
    } else {
      setSelectedSnippet('');
    }
  };

  const toggleHighlightPhraseInText = (source: string, snippet: string): string => {
    const cleanSnippet = snippet.trim();
    if (!cleanSnippet) return source;
    if (source.includes(`==${cleanSnippet}==`)) {
      return source.replace(`==${cleanSnippet}==`, cleanSnippet);
    }
    const idx = source.indexOf(cleanSnippet);
    if (idx !== -1) {
      return (
        source.slice(0, idx) +
        `==${cleanSnippet}==` +
        source.slice(idx + cleanSnippet.length)
      );
    }
    return source;
  };

  const handleToggleSelectionHighlight = (mat: MaterialItem) => {
    if (!selectedSnippet) return;
    const updatedMat: MaterialItem = {
      ...mat,
      content: toggleHighlightPhraseInText(mat.content, selectedSnippet),
      pageNotes: mat.pageNotes?.map((pn) => ({
        ...pn,
        aiSummaryNote: toggleHighlightPhraseInText(pn.aiSummaryNote, selectedSnippet),
      })),
    };
    onUpdateStudySet({
      materials: studySet.materials.map((m) => (m.id === mat.id ? updatedMat : m)),
    });
    setSelectedSnippet('');
    window.getSelection()?.removeAllRanges();
  };

  const handleAutoHighlight = (mat: MaterialItem) => {
    const updatedMat: MaterialItem = {
      ...mat,
      content: autoHighlightMaterialText(mat.content),
      pageNotes: mat.pageNotes?.map((pn) => ({
        ...pn,
        aiSummaryNote: autoHighlightMaterialText(pn.aiSummaryNote),
      })),
    };
    onUpdateStudySet({
      materials: studySet.materials.map((m) => (m.id === mat.id ? updatedMat : m)),
    });
  };

  const handleClearHighlights = (mat: MaterialItem) => {
    const updatedMat: MaterialItem = {
      ...mat,
      content: stripStabiloHighlights(mat.content),
      pageNotes: mat.pageNotes?.map((pn) => ({
        ...pn,
        aiSummaryNote: stripStabiloHighlights(pn.aiSummaryNote),
      })),
    };
    onUpdateStudySet({
      materials: studySet.materials.map((m) => (m.id === mat.id ? updatedMat : m)),
    });
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-8">
      {/* Document Title & Focus Prompt */}
      <section className="space-y-4">
        <input
          type="text"
          value={studySet.title}
          onChange={(e) => onUpdateStudySet({ title: e.target.value })}
          placeholder="Untitled"
          className="w-full bg-transparent text-3xl font-display font-bold tracking-tight text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none border-b border-transparent focus:border-[#272A30] pb-1"
        />

        <div className="rounded-xl bg-[#17191C] border border-[#272A30] focus-within:border-[#E8A838]/70 p-4 transition-colors">
          <textarea
            rows={2}
            value={studySet.promptTopic}
            onChange={(e) => onUpdateStudySet({ promptTopic: e.target.value })}
            placeholder={
              isId
                ? 'Tulis fokus materi atau arahan soal... (misal: Fokus pada mekanisme enzim pencernaan & soal analisis klinis)'
                : 'Start typing to create... (e.g., Focus on digestive enzymes and clinical analysis questions)'
            }
            className="w-full bg-transparent text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none resize-none leading-relaxed prose-measure"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#94969C]">
            <div className="inline-flex items-center gap-2">
              <span>{isId ? 'Fokus Mapel:' : 'Subject:'}</span>
              <SubjectFocusSelector
                value={studySet.subjectFocus || 'general'}
                uiLang={uiLang}
                compact
                onChange={(mode) => onUpdateStudySet({ subjectFocus: mode })}
              />
            </div>

            <div className="inline-flex items-center gap-1.5">
              <Globe2 className="w-3.5 h-3.5 text-[#E8A838]" />
              <span>{isId ? 'Soal:' : 'Questions:'}</span>
              <select
                value={studySet.language}
                onChange={(e) =>
                  onUpdateStudySet({ language: e.target.value as StudyLanguage })
                }
                className="rounded-lg bg-[#17191C] border border-[#272A30] px-2 py-1.5 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#E8A838]"
              >
                <option value="auto">Auto (ID / EN)</option>
                <option value="id">Indonesia</option>
                <option value="en">English</option>
              </select>
            </div>

            <div className="inline-flex items-center gap-1.5">
              <span>{isId ? 'Pembahasan:' : 'Explanations:'}</span>
              <select
                value={studySet.explanationLanguage || 'auto'}
                onChange={(e) =>
                  onUpdateStudySet({
                    explanationLanguage: e.target.value as StudyLanguage,
                  })
                }
                className="rounded-lg bg-[#17191C] border border-[#272A30] px-2 py-1.5 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#E8A838]"
              >
                <option value="auto">{isId ? 'Ikuti Soal' : 'Match Question'}</option>
                <option value="id">Bahasa Indonesia</option>
                <option value="en">English</option>
              </select>
            </div>

            <div className="inline-flex items-center gap-1.5">
              <span>{isId ? 'Opsi PG:' : 'MCQ Options:'}</span>
              <select
                value={String(studySet.optionCount === 5 ? 5 : 4)}
                onChange={(e) =>
                  onUpdateStudySet({
                    optionCount: Number(e.target.value) === 5 ? 5 : 4,
                  })
                }
                className="rounded-lg bg-[#17191C] border border-[#272A30] px-2 py-1.5 text-xs font-mono tabular-nums text-[#F4F3EF] focus:outline-none focus:border-[#E8A838]"
              >
                <option value="4">4 (A–D)</option>
                <option value="5">5 (A–E)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGenerateKnowledgeGraph && (
              <button
                type="button"
                disabled={isAnyAiBusy || !foundation.canBuildKnowledgeGraph}
                onClick={onGenerateKnowledgeGraph}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isGeneratingMindMap ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8A838]" />
                ) : (
                  <Network className="w-3.5 h-3.5 text-[#E8A838]" />
                )}
                {foundation.kgStatus === 'ready'
                  ? isId
                    ? 'Knowledge Graph Siap'
                    : 'KG Ready'
                  : foundation.kgStatus === 'stale'
                  ? isId
                    ? 'Perbarui Knowledge Graph'
                    : 'Refresh KG'
                  : isId
                  ? '1. Bangun Knowledge Graph'
                  : '1. Build Knowledge Graph'}
              </button>
            )}
            <button
              type="button"
              disabled={isAnyAiBusy || !foundation.canBuildStudyGuide}
              onClick={onGenerateStudyGuide}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                !foundation.canGenerateQuestions && foundation.hasSource
                  ? 'bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold'
                  : 'bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] font-medium'
              }`}
            >
              {isGenerating && generationTarget === 'guide' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BookOpenCheck
                  className={`w-3.5 h-3.5 ${
                    !foundation.canGenerateQuestions && foundation.hasSource
                      ? 'text-[#111214]'
                      : 'text-[#E8A838]'
                  }`}
                />
              )}
              {foundation.guideStatus === 'ready' && foundation.kgStatus === 'ready'
                ? isId
                  ? 'Perbarui Study Guide'
                  : 'Refresh Study Guide'
                : isId
                ? '2. Buat Study Guide'
                : '2. Generate Study Guide'}
            </button>
            <button
              type="button"
              disabled={isAnyAiBusy || !foundation.canGenerateQuestions}
              onClick={onGenerateQuestions}
              title={
                foundation.canGenerateQuestions
                  ? undefined
                  : getFoundationBlockingMessage(foundation, uiLang)
              }
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                foundation.canGenerateQuestions
                  ? 'bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] disabled:opacity-50'
                  : 'bg-[#17191C] border border-[#272A30] text-[#686B73] cursor-not-allowed'
              }`}
            >
              {isGenerating && generationTarget === 'questions' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : foundation.canGenerateQuestions ? (
                <Play className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              {isId
                ? `Buat Soal AI (Likert ${studySet.likertLevel}/6)`
                : `Generate AI Questions (Likert ${studySet.likertLevel}/6)`}
            </button>
            <button
              type="button"
              disabled={isAnyAiBusy || !foundation.canGenerateQuestions}
              onClick={onGenerateFlashcards}
              title={
                foundation.canGenerateQuestions
                  ? undefined
                  : getFoundationBlockingMessage(foundation, uiLang)
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] text-xs font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {isGenerating && generationTarget === 'flashcards' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : foundation.canGenerateQuestions ? (
                <Layers className="w-3.5 h-3.5 text-[#E8A838]" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-[#686B73]" />
              )}
              {isId ? 'Buat Flashcards' : 'Generate Flashcards'}
            </button>
          </div>
        </div>

        {/* 3-Stage Strict Knowledge Pipeline Strip */}
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-3.5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {/* Stage 1: Knowledge Graph */}
            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#94969C]">
                  {foundation.kgStatus === 'ready' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                  ) : (
                    <Network className="w-3.5 h-3.5 text-[#E8A838] shrink-0" />
                  )}
                  <span>{isId ? 'TAHAP 1 · KNOWLEDGE GRAPH' : 'STAGE 1 · KNOWLEDGE GRAPH'}</span>
                </div>
                <p className="font-medium text-[#F4F3EF] truncate">
                  {foundation.kgStatus === 'ready'
                    ? isId
                      ? `${foundation.kgNodeCount} konsep terpetakan`
                      : `${foundation.kgNodeCount} concepts mapped`
                    : foundation.kgStatus === 'stale'
                    ? isId
                      ? 'Perlu disegarkan ke materi baru'
                      : 'Needs refresh for new materials'
                    : isId
                    ? 'Eksplorasi & verifikasi multi-agen'
                    : 'Deep exploration & verification'}
                </p>
              </div>
              {foundation.kgStatus === 'ready' && onOpenStudyGuideTab && (
                <button
                  type="button"
                  onClick={onOpenStudyGuideTab}
                  className="text-[11px] font-medium text-[#E8A838] hover:underline shrink-0"
                >
                  {isId ? 'Lihat' : 'View'}
                </button>
              )}
            </div>

            {/* Stage 2: Deep Study Guide */}
            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#94969C]">
                  {foundation.guideStatus === 'ready' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                  ) : (
                    <BookOpenCheck className="w-3.5 h-3.5 text-[#E8A838] shrink-0" />
                  )}
                  <span>{isId ? 'TAHAP 2 · STUDY GUIDE' : 'STAGE 2 · STUDY GUIDE'}</span>
                </div>
                <p className="font-medium text-[#F4F3EF] truncate">
                  {foundation.guideStatus === 'ready'
                    ? isId
                      ? `${foundation.guideSectionCount} bab mendalam siap dibaca`
                      : `${foundation.guideSectionCount} deep chapters ready`
                    : foundation.guideStatus === 'stale'
                    ? isId
                      ? 'Perlu diperbarui sesuai materi'
                      : 'Needs refresh with new materials'
                    : isId
                    ? 'Menunggu KG terverifikasi'
                    : 'Follows verified Knowledge Graph'}
                </p>
              </div>
              {foundation.guideStatus === 'ready' && onOpenStudyGuideTab && (
                <button
                  type="button"
                  onClick={onOpenStudyGuideTab}
                  className="text-[11px] font-medium text-[#E8A838] hover:underline shrink-0"
                >
                  {isId ? 'Buka' : 'Open'}
                </button>
              )}
            </div>

            {/* Stage 3: On-Demand Questions */}
            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 space-y-0.5">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#94969C]">
                {foundation.canGenerateQuestions ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-[#686B73] shrink-0" />
                )}
                <span>{isId ? 'TAHAP 3 · SOAL AI (ON-DEMAND)' : 'STAGE 3 · AI QUESTIONS'}</span>
              </div>
              <p
                className={`font-medium truncate ${
                  foundation.canGenerateQuestions ? 'text-[#34D399]' : 'text-[#94969C]'
                }`}
              >
                {foundation.canGenerateQuestions
                  ? isId
                    ? 'Siap — dibuat hanya saat Anda klik'
                    : 'Unlocked — generates only on click'
                  : isId
                  ? 'Terkunci hingga Tahap 1 & 2 selesai'
                  : 'Locked until Stages 1 & 2 complete'}
              </p>
            </div>
          </div>
          {!foundation.canGenerateQuestions && foundation.hasSource && (
            <p className="mt-2.5 text-[11px] text-[#94969C]">
              {getFoundationBlockingMessage(foundation, uiLang)}
            </p>
          )}
        </div>
      </section>

      {/* Materials Ledger */}
      <section className="border-t border-[#272A30] pt-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-display font-semibold text-[#F4F3EF]">
              {studySet.materials.length}{' '}
              {studySet.materials.length === 1 ? 'Material' : 'Materials'}
            </h2>
            {quota && (
              <span className="text-[11px] font-mono text-[#94969C] hidden sm:inline">
                · Disk: {formatBytes(quota.usageBytes)} / {quota.quotaBytes > 0 ? formatBytes(quota.quotaBytes) : '...'}
                {quota.persisted ? ' (Anti-Hapus)' : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsStorageModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
              title={isId ? 'Kelola Kuota & Brankas File' : 'Manage Storage Quota & Files'}
            >
              <HardDrive className="w-3.5 h-3.5 text-[#E8A838]" />
              {isId ? 'Kelola Brankas & Kuota' : 'Storage Vault'}
            </button>
            <button
              type="button"
              onClick={onOpenProvideModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {isId ? 'Tambah Materi' : 'Add Material'}
            </button>
          </div>
        </div>

        {studySet.materials.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#343840] bg-[#17191C] p-10 text-center space-y-4">
            <p className="text-sm text-[#94969C] prose-measure mx-auto leading-relaxed">
              {isId
                ? 'Belum ada file atau catatan yang ditambahkan. Anda bisa menambahkan PDF, YouTube, gambar, atau langsung membuat soal dari prompt topik di atas.'
                : 'No materials added yet. Upload PDF, YouTube, images, or generate directly from the topic prompt above.'}
            </p>
            <button
              type="button"
              onClick={onOpenProvideModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              {isId ? 'Tambah Materi Sekarang' : 'Add Materials'}
            </button>
          </div>
        ) : (
          <div className="rounded-xl bg-[#17191C] border border-[#272A30] divide-y divide-[#272A30] overflow-hidden">
            {studySet.materials.map((mat) => {
              const expanded = expandedId === mat.id;
              const pageNotes = mat.pageNotes || [];
              const hasPages = pageNotes.length > 0;
              const visionCount = pageNotes.filter(
                (p) => p.extractionMode === 'vision' || p.extractionMode === 'hybrid'
              ).length;
              const activeMode = pageViewById[mat.id] ?? (hasPages ? 'notes' : 'raw');
              const hasStabilo =
                /==[^=\n]+==/.test(mat.content) ||
                pageNotes.some((p) => /==[^=\n]+==/.test(p.aiSummaryNote));

              return (
                <div key={mat.id}>
                  <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedId(expanded ? null : mat.id);
                        setSelectedSnippet('');
                      }}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#0E0F11] border border-[#272A30] flex items-center justify-center shrink-0">
                        {getSourceIcon(mat.sourceType)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F4F3EF] truncate">{mat.title}</p>
                        <p className="text-xs text-[#94969C] font-mono tabular-nums mt-0.5">
                          {mat.sourceType} · {mat.charCount.toLocaleString()} chars
                          {mat.hasNativeBinary && mat.nativeFileSize && (
                            <>
                              {' · '}
                              <span className="text-[#34D399]">
                                {mat.nativeMimeType === 'application/pdf'
                                  ? isId
                                    ? 'PDF Asli'
                                    : 'Native PDF'
                                  : isId
                                  ? 'File Asli'
                                  : 'Native File'}{' '}
                                ({(mat.nativeFileSize / (1024 * 1024)).toFixed(1)} MB)
                              </span>
                            </>
                          )}
                          {hasPages && (
                            <>
                              {' · '}
                              {pageNotes.length} {isId ? 'hal' : 'pages'}
                              {visionCount > 0 ? ` · ${visionCount} Vision` : ''}
                            </>
                          )}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {onOpenGrounding && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenGrounding({
                              title: mat.title,
                              queryText: mat.title,
                              sourceMaterialId: mat.id,
                              sourcePageNumber: 1,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[11px] font-medium text-[#E8A838] transition-colors whitespace-nowrap"
                          title={
                            isId
                              ? 'Buka tampilan dokumen asli berdampingan'
                              : 'Open native document split viewer'
                          }
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">
                            {mat.hasNativeBinary
                              ? isId
                                ? 'Buka Dokumen Asli'
                                : 'View Original'
                              : isId
                              ? 'Buka Side-by-Side'
                              : 'Split View'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedId(expanded ? null : mat.id);
                          setSelectedSnippet('');
                        }}
                        className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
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
                        onClick={() => {
                          void deleteMaterialBinary(mat.id);
                          onUpdateStudySet({
                            materials: studySet.materials.filter((m) => m.id !== mat.id),
                          });
                        }}
                        className="p-2 rounded-lg text-[#94969C] hover:text-[#F87171] hover:bg-[#261214] transition-colors"
                        aria-label="Delete material"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="px-5 pb-5 pt-4 bg-[#0E0F11] border-t border-[#272A30] space-y-4">
                      {/* Material Reader Controls: Notes/Raw toggle + Yellow Stabilo Tools */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#272A30]">
                        <div className="flex items-center gap-2">
                          {hasPages && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setPageViewById((prev) => ({ ...prev, [mat.id]: 'notes' }))
                                }
                                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                                  activeMode === 'notes'
                                    ? 'bg-[#E8A838] text-[#111214] font-semibold'
                                    : 'bg-[#17191C] border border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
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
                                    ? 'bg-[#E8A838] text-[#111214] font-semibold'
                                    : 'bg-[#17191C] border border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                                }`}
                              >
                                {isId ? 'Mode Baca Lengkap' : 'Full Readable Text'}
                              </button>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {selectedSnippet && (
                            <button
                              type="button"
                              onClick={() => handleToggleSelectionHighlight(mat)}
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FACC15]/20 hover:bg-[#FACC15]/30 border border-[#FACC15]/60 text-xs font-semibold text-[#FEF08A] transition-colors"
                            >
                              <Highlighter className="w-3.5 h-3.5 text-[#FACC15]" />
                              {isId ? 'Stabilo Pilihan' : 'Highlight Selection'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleAutoHighlight(mat)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#FEF08A] transition-colors"
                            title={
                              isId
                                ? 'Otomatis menandai kalimat definisi, rumus, dan poin penting dengan stabilo kuning'
                                : 'Automatically mark key rules and takeaways in yellow'
                            }
                          >
                            <Highlighter className="w-3.5 h-3.5 text-[#FACC15]" />
                            {isId ? 'Stabilo Poin Penting' : 'Auto-Highlight Key Points'}
                          </button>
                          {hasStabilo && (
                            <button
                              type="button"
                              onClick={() => handleClearHighlights(mat)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs text-[#94969C] hover:text-[#F4F3EF] transition-colors"
                            >
                              <Eraser className="w-3.5 h-3.5" />
                              {isId ? 'Hapus Stabilo' : 'Clear'}
                            </button>
                          )}
                        </div>
                      </div>

                      {hasPages && activeMode === 'notes' ? (
                        <div
                          onMouseUp={captureSelection}
                          onKeyUp={captureSelection}
                          className="divide-y divide-[#272A30] max-h-[34rem] overflow-y-auto pr-2"
                        >
                          {pageNotes.map((pn) => (
                            <div
                              key={pn.pageNumber}
                              className="py-4 first:pt-1 last:pb-1 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                                <span className="text-[#F4F3EF] font-semibold">
                                  {isId ? `Halaman ${pn.pageNumber}` : `Page ${pn.pageNumber}`}
                                </span>
                                <span className="text-[#E8A838]">
                                  {pn.extractionMode.toUpperCase()}
                                </span>
                              </div>
                              <RichStudyText
                                text={pn.aiSummaryNote}
                                className="text-sm text-[#D4D3CE] prose-measure"
                              />
                              {pn.scribbleTranscript && (
                                <div className="pt-1 text-xs text-[#FBBF24] prose-measure space-y-1">
                                  <span className="font-mono inline-flex items-center gap-1 mr-1.5">
                                    <PenTool className="w-3 h-3" />
                                    {isId ? 'Coretan:' : 'Scribbles:'}
                                  </span>
                                  <RichStudyText text={pn.scribbleTranscript} inlineOnly />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div
                          onMouseUp={captureSelection}
                          onKeyUp={captureSelection}
                          className="max-h-[34rem] overflow-y-auto pr-2"
                        >
                          <RichStudyText
                            text={mat.content}
                            className="text-sm text-[#D4D3CE] prose-measure"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <StorageManagerModal
        isOpen={isStorageModalOpen}
        onClose={() => {
          setIsStorageModalOpen(false);
          refreshQuota();
        }}
        uiLang={uiLang}
        allStudySets={allStudySets || [studySet]}
        onStorageChanged={refreshQuota}
        onMaterialsBinaryRemoved={onMaterialsBinaryRemoved}
      />
    </div>
  );
};

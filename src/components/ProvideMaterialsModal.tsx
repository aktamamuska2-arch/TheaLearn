import React, { useRef, useState } from 'react';
import {
  ApiKeySlot,
  MaterialItem,
  StudyLanguage,
  StudySet,
  UiLanguage,
} from '../types';
import { CATALOG_STUDY_SETS } from '../data/catalogSets';
import { extractImageTextWithVision } from '../services/coarenaService';
import { extractDocumentText } from '../utils/clientFileExtractor';
import {
  PdfScanMode,
  PdfScanSession,
  scanPdfWithTransparency,
} from '../utils/pdfVisionScanner';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
import {
  cloneMaterialBinary,
  saveMaterialBinary,
  saveMaterialExternalHandle,
} from '../utils/nativeBinaryStore';
import { buildDocumentHierarchy, saveDocumentHierarchy } from '../utils/documentHierarchy';
import {
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  GitMerge,
  GraduationCap,
  HardDrive,
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  PenTool,
  ScanSearch,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react';

type MaterialTab = 'upload' | 'youtube' | 'paste' | 'combine' | 'catalog';

interface ProvideMaterialsModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLang: UiLanguage;
  studyLanguage: StudyLanguage;
  allStudySets: StudySet[];
  activeSetId: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice: (msg: string) => void;
  onAddMaterials: (items: MaterialItem[]) => void;
  onProceedWithoutMaterials: () => void;
}

export const ProvideMaterialsModal: React.FC<ProvideMaterialsModalProps> = ({
  isOpen,
  onClose,
  uiLang,
  studyLanguage,
  allStudySets,
  activeSetId,
  slots,
  activeSlotIndex,
  selectedModel,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onAddMaterials,
  onProceedWithoutMaterials,
}) => {
  const [activeTab, setActiveTab] = useState<MaterialTab>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Transparent PDF Scanning & Storage Mode state
  const [pdfScanMode, setPdfScanMode] = useState<PdfScanMode>('native_fast');
  const [storageMode, setStorageMode] = useState<'opfs' | 'handle'>('opfs');
  const [scanSession, setScanSession] = useState<PdfScanSession | null>(null);
  const [isProcessExpanded, setIsProcessExpanded] = useState(false);
  const [pendingMaterials, setPendingMaterials] = useState<MaterialItem[] | null>(null);
  const [expandedPageText, setExpandedPageText] = useState<Record<number, boolean>>({});
  const abortControllerRef = useRef<AbortController | null>(null);

  // YouTube state
  const [youtubeUrl, setYoutubeUrl] = useState('');

  // Paste state
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');

  // Combine state
  const [selectedCombineIds, setSelectedCombineIds] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const supportsFileSystemAccess =
    typeof window !== 'undefined' && 'showOpenFilePicker' in window;

  if (!isOpen) return null;
  const isId = uiLang === 'id';

  const hasHealthyKey = slots.some(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );

  const tabs: Array<{ id: MaterialTab; label: string; icon: React.ReactNode }> = [
    { id: 'upload', label: 'Upload', icon: <UploadCloud className="w-3.5 h-3.5" /> },
    { id: 'youtube', label: 'YouTube', icon: <Youtube className="w-3.5 h-3.5" /> },
    { id: 'paste', label: 'Paste', icon: <ClipboardPaste className="w-3.5 h-3.5" /> },
    { id: 'combine', label: 'Combine', icon: <GitMerge className="w-3.5 h-3.5" /> },
    { id: 'catalog', label: 'Catalog', icon: <GraduationCap className="w-3.5 h-3.5" /> },
  ];

  const resetPdfInspector = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setScanSession(null);
    setPendingMaterials(null);
    setIsProcessExpanded(false);
    setExpandedPageText({});
  };

  const handleCloseModal = () => {
    if (isProcessing) {
      abortControllerRef.current?.abort();
    }
    resetPdfInspector();
    setErrorMsg(null);
    setStatusMsg(null);
    onClose();
  };

  const processIncomingEntries = async (
    entries: Array<{ file: File; handle?: FileSystemFileHandle }>,
    forceHandleMode = false
  ) => {
    if (!entries || entries.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setPendingMaterials(null);
    setScanSession(null);
    setIsProcessing(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const added: MaterialItem[] = [];
    let hadPdf = false;
    const useHandleMode = forceHandleMode || storageMode === 'handle';

    const persistBinaryForMaterial = async (
      matId: string,
      file: File,
      handle?: FileSystemFileHandle,
      defaultMime?: string
    ): Promise<boolean> => {
      try {
        if (useHandleMode && handle) {
          await saveMaterialExternalHandle(matId, handle, {
            filename: file.name,
            mimeType: file.type || defaultMime,
          });
          return true;
        }
        await saveMaterialBinary(matId, file, {
          filename: file.name,
          mimeType: file.type || defaultMime,
        });
        return true;
      } catch {
        return false;
      }
    };

    try {
      for (const entry of entries) {
        if (controller.signal.aborted) break;
        const { file, handle } = entry;
        const lower = file.name.toLowerCase();

        // Image files -> Coarena Vision extraction
        if (
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif)$/i.test(lower)
        ) {
          setStatusMsg(
            isId
              ? `Processing... Mengekstrak teks & catatan dari gambar "${file.name}" dengan Coarena Vision...`
              : `Processing... Extracting text & notes from image "${file.name}" via Coarena Vision...`
          );

          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read image file'));
            reader.readAsDataURL(file);
          });

          const extracted = await extractImageTextWithVision({
            imageDataUrl: dataUrl,
            filename: file.name,
            language: studyLanguage,
            slots,
            activeSlotIndex,
            model: selectedModel,
            signal: controller.signal,
            onSlotsChange,
            onActiveSlotChange,
            onRotationNotice,
          });

          const imgMatId = `mat-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const savedImgBinary = await persistBinaryForMaterial(
            imgMatId,
            file,
            handle,
            file.type || 'image/png'
          );

          const imgItem: MaterialItem = {
            id: imgMatId,
            sourceType: 'image',
            title: file.name,
            content: extracted,
            charCount: extracted.length,
            hasNativeBinary: savedImgBinary,
            nativeMimeType: file.type || 'image/png',
            nativeFileSize: file.size,
            createdAt: Date.now(),
          };
          void saveDocumentHierarchy(buildDocumentHierarchy(imgItem.id, imgItem.title, imgItem.content));
          added.push(imgItem);
          continue;
        }

        // PDF files -> Preserve native PDF in OPFS/Zero-Copy Handle + transparent page indexing
        if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
          hadPdf = true;
          setStatusMsg(
            isId
              ? `Processing... Menyimpan PDF asli & memindai "${file.name}" halaman demi halaman...`
              : `Processing... Saving native PDF & indexing "${file.name}" page by page...`
          );

          const pdfMatId = `mat-pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const savedPdfBinary = await persistBinaryForMaterial(
            pdfMatId,
            file,
            handle,
            'application/pdf'
          );

          const pdfResult = await scanPdfWithTransparency({
            file,
            scanMode: pdfScanMode,
            language: studyLanguage,
            slots,
            activeSlotIndex,
            model: selectedModel,
            onSlotsChange,
            onActiveSlotChange,
            onRotationNotice,
            abortSignal: controller.signal,
            onProgress: (session) => {
              setScanSession(session);
              setStatusMsg(`Processing... ${session.currentStepLabel}`);
            },
          });

          const pdfItem: MaterialItem = {
            id: pdfMatId,
            sourceType: 'upload',
            title: pdfResult.filename,
            content: pdfResult.content,
            charCount: pdfResult.charCount,
            pageNotes: pdfResult.pageNotes,
            hasNativeBinary: savedPdfBinary,
            nativeMimeType: 'application/pdf',
            nativeFileSize: file.size,
            nativePageCount: pdfResult.totalPages,
            createdAt: Date.now(),
          };
          void saveDocumentHierarchy(
            buildDocumentHierarchy(pdfItem.id, pdfItem.title, pdfItem.content, pdfItem.pageNotes)
          );
          added.push(pdfItem);
          continue;
        }

        // DOCX / TXT / CSV / JSON / MD -> Server extraction with automatic client-side fallback
        setStatusMsg(
          isId
            ? `Processing... Mengekstrak isi dokumen "${file.name}"...`
            : `Processing... Extracting document "${file.name}"...`
        );

        const data = await extractDocumentText(file);
        const docMatId = `mat-file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const docItem: MaterialItem = {
          id: docMatId,
          sourceType: 'upload',
          title: data.filename || file.name,
          content: data.extractedText,
          charCount: data.charCount || data.extractedText.length,
          createdAt: Date.now(),
        };
        void saveDocumentHierarchy(buildDocumentHierarchy(docItem.id, docItem.title, docItem.content));
        added.push(docItem);
      }

      if (added.length > 0) {
        if (hadPdf) {
          setPendingMaterials(added);
          setStatusMsg(null);
        } else {
          onAddMaterials(added);
          resetPdfInspector();
          onClose();
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekstrak berkas.');
    } finally {
      setIsProcessing(false);
      abortControllerRef.current = null;
      if (!hadPdf) {
        setStatusMsg(null);
      }
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await processIncomingEntries(Array.from(files).map((file) => ({ file })));
  };

  const handlePickExternalFile = async (forceZeroCopy = true) => {
    if (typeof window !== 'undefined' && 'showOpenFilePicker' in window) {
      try {
        const handles: FileSystemFileHandle[] = await (window as any).showOpenFilePicker({
          multiple: true,
          types: [
            {
              description: 'Dokumen & PDF',
              accept: {
                'application/pdf': ['.pdf'],
                'text/*': ['.txt', '.md', '.csv', '.json'],
                'image/*': ['.png', '.jpg', '.jpeg', '.webp'],
              },
            },
          ],
        });
        if (!handles || handles.length === 0) return;
        const entries: Array<{ file: File; handle: FileSystemFileHandle }> = [];
        for (const h of handles) {
          const f = await h.getFile();
          entries.push({ file: f, handle: h });
        }
        await processIncomingEntries(entries, forceZeroCopy);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka berkas lokal.');
        }
      }
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleConfirmPendingMaterials = () => {
    if (!pendingMaterials || pendingMaterials.length === 0) return;
    onAddMaterials(pendingMaterials);
    resetPdfInspector();
    setStatusMsg(null);
    onClose();
  };

  const handleExtractYouTube = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim()) return;
    setErrorMsg(null);
    setStatusMsg(
      isId
        ? 'Processing... Mengambil metadata & transkrip YouTube...'
        : 'Processing... Fetching YouTube transcript...'
    );
    setIsProcessing(true);

    try {
      const res = await fetch('/api/extract/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl.trim() }),
      });
      const parsed = await parseJsonResponseSafe<{
        error?: string;
        transcriptAvailable?: boolean;
        extractedText?: string;
        title?: string;
        canonicalUrl?: string;
        charCount?: number;
      }>(res);

      if (parsed.isHtml) {
        throw new Error(formatHtmlBackendError('/api/extract/youtube', parsed.status));
      }

      const data = parsed.data;
      if (!parsed.ok || !data) {
        throw new Error(data?.error || `Gagal mengambil video YouTube (HTTP ${res.status})`);
      }

      if (!data.transcriptAvailable || !data.extractedText) {
        setErrorMsg(
          isId
            ? `Video "${data.title}" tidak memiliki transkrip/subtitle publik. Anda dapat menempelkan ringkasan materi lewat tab Paste.`
            : `Video "${data.title}" has no public captions. You can paste notes via the Paste tab.`
        );
        return;
      }

      const ytMat: MaterialItem = {
        id: `mat-yt-${Date.now()}`,
        sourceType: 'youtube',
        title: `YouTube: ${data.title}`,
        sourceUrl: data.canonicalUrl,
        content: data.extractedText,
        charCount: data.charCount || data.extractedText.length,
        createdAt: Date.now(),
      };
      void saveDocumentHierarchy(buildDocumentHierarchy(ytMat.id, ytMat.title, ytMat.content));
      onAddMaterials([ytMat]);
      setYoutubeUrl('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses tautan YouTube.');
    } finally {
      setIsProcessing(false);
      setStatusMsg(null);
    }
  };

  const handleSavePaste = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteContent.trim()) {
      setErrorMsg(isId ? 'Isi teks materi tidak boleh kosong.' : 'Material text cannot be empty.');
      return;
    }

    const pasteMat: MaterialItem = {
      id: `mat-paste-${Date.now()}`,
      sourceType: 'paste',
      title: pasteTitle.trim() || (isId ? 'Catatan Materi' : 'Pasted Study Notes'),
      content: pasteContent.trim(),
      charCount: pasteContent.trim().length,
      createdAt: Date.now(),
    };
    void saveDocumentHierarchy(buildDocumentHierarchy(pasteMat.id, pasteMat.title, pasteMat.content));
    onAddMaterials([pasteMat]);
    setPasteTitle('');
    setPasteContent('');
    onClose();
  };

  const handleCombineSets = async () => {
    const setsToMerge = allStudySets.filter((s) => selectedCombineIds.includes(s.id));
    if (setsToMerge.length === 0) return;

    const mergedItems: MaterialItem[] = [];
    for (const s of setsToMerge) {
      for (const m of s.materials) {
        const nextId = `mat-comb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        let copiedNative = false;
        if (m.hasNativeBinary) {
          copiedNative = await cloneMaterialBinary(m.id, nextId);
        }
        mergedItems.push({
          ...m,
          id: nextId,
          sourceType: 'combined',
          title: `${s.title} · ${m.title}`,
          hasNativeBinary: copiedNative,
          createdAt: Date.now(),
        });
      }
    }

    if (mergedItems.length === 0) {
      setErrorMsg(
        isId
          ? 'Study set yang dipilih belum memiliki materi teks.'
          : 'Selected study sets have no materials yet.'
      );
      return;
    }

    onAddMaterials(mergedItems);
    setSelectedCombineIds([]);
    onClose();
  };

  const otherSets = allStudySets.filter((s) => s.id !== activeSetId);

  const getPageStatusBadge = (status: string) => {
    switch (status) {
      case 'inspecting':
        return { label: isId ? 'Inspeksi...' : 'Inspecting...', cls: 'text-[#E8A838]' };
      case 'rendering':
        return { label: isId ? 'Render Halaman...' : 'Rendering...', cls: 'text-[#60A5FA]' };
      case 'vision_ocr':
        return { label: isId ? 'Vision Membaca...' : 'Vision OCR...', cls: 'text-[#FBBF24]' };
      case 'ai_notes':
        return { label: isId ? 'Catatan AI...' : 'AI Notes...', cls: 'text-[#E8A838]' };
      case 'done':
        return { label: isId ? 'Selesai' : 'Done', cls: 'text-[#34D399]' };
      case 'error':
        return { label: isId ? 'Gagal' : 'Error', cls: 'text-[#F87171]' };
      default:
        return { label: isId ? 'Antre' : 'Queued', cls: 'text-[#94969C]' };
    }
  };

  const progressPct =
    scanSession && scanSession.totalPages > 0
      ? Math.round((scanSession.completedPages / scanSession.totalPages) * 100)
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        className={`w-full rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl p-6 relative transition-all duration-200 max-h-[92vh] flex flex-col ${
          isProcessExpanded ? 'max-w-[820px]' : 'max-w-[580px]'
        }`}
      >
        {/* Close X */}
        <button
          type="button"
          onClick={handleCloseModal}
          className="absolute right-4 top-4 text-[#94969C] hover:text-[#F4F3EF] p-1.5 rounded-lg hover:bg-[#1E2025] transition-colors"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Title */}
        <div className="flex items-center gap-2 mb-4 shrink-0">
          <h2 className="text-xl font-display font-semibold text-[#F4F3EF]">
            Provide your materials
          </h2>
          <span
            className="text-[#94969C] hover:text-[#F4F3EF] cursor-help"
            title={
              isId
                ? 'PDF dipindai secara transparan per halaman (teks + Vision OCR untuk coretan/scan + Catatan AI halaman).'
                : 'PDFs are scanned transparently page by page (text + Vision OCR for handwriting/scans + AI page notes).'
            }
          >
            <Info className="w-4 h-4" />
          </span>
        </div>

        {/* 5 Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 mb-4 pb-4 border-b border-[#272A30] shrink-0">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  setActiveTab(tab.id);
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-[#E8A838] text-[#111214] border-[#E8A838] font-semibold'
                    : 'bg-[#0E0F11] text-[#94969C] border-[#272A30] hover:text-[#F4F3EF] hover:border-[#343840]'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="overflow-y-auto pr-0.5 space-y-4 flex-1">
          {errorMsg && (
            <div className="rounded-lg bg-[#261214] border border-[#F87171]/40 px-3.5 py-2.5 text-xs text-[#F87171]">
              {errorMsg}
            </div>
          )}

          {/* Transparent Expandable "Processing..." Inspector Banner */}
          {(statusMsg || scanSession) && (
            <div className="rounded-lg bg-[#0E0F11] border border-[#343840] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {isProcessing ? (
                    <Loader2 className="w-4 h-4 text-[#E8A838] animate-spin shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F4F3EF] truncate">
                      {isProcessing
                        ? isId
                          ? 'Processing... Memindai Dokumen'
                          : 'Processing... Scanning Document'
                        : isId
                        ? `Pemindaian Selesai · ${scanSession?.totalPages ?? 0} Halaman`
                        : `Scan Complete · ${scanSession?.totalPages ?? 0} Pages`}
                    </p>
                    <p className="text-[11px] text-[#D4D3CE] truncate">
                      {scanSession?.currentStepLabel || statusMsg}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {scanSession && (
                    <button
                      type="button"
                      onClick={() => setIsProcessExpanded((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#343840] text-[11px] font-medium text-[#E8A838] transition-colors"
                    >
                      {isProcessExpanded ? (
                        <>
                          <Minimize2 className="w-3 h-3" />
                          {isId ? 'Kecilkan' : 'Collapse'}
                        </>
                      ) : (
                        <>
                          <Maximize2 className="w-3 h-3" />
                          {isId ? 'Perbesar Proses' : 'Inspect Process'}
                        </>
                      )}
                    </button>
                  )}
                  {isProcessing && abortControllerRef.current && (
                    <button
                      type="button"
                      onClick={() => abortControllerRef.current?.abort()}
                      className="px-2.5 py-1 rounded-lg bg-[#261214] hover:bg-[#35181B] border border-[#F87171]/40 text-[11px] font-medium text-[#F87171] transition-colors"
                    >
                      {isId ? 'Batalkan' : 'Cancel'}
                    </button>
                  )}
                </div>
              </div>

              {/* Progress Bar */}
              {scanSession && scanSession.totalPages > 0 && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-[#17191C] overflow-hidden border border-[#272A30]">
                    <div
                      className="h-full bg-[#E8A838] transition-all duration-300"
                      style={{ width: `${Math.max(4, progressPct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#94969C]">
                    <span>
                      {scanSession.completedPages}/{scanSession.totalPages}{' '}
                      {isId ? 'halaman diproses' : 'pages processed'}
                    </span>
                    <span>{progressPct}%</span>
                  </div>
                </div>
              )}

              {/* Expanded Live Page-by-Page Transparency Inspector */}
              {scanSession && isProcessExpanded && (
                <div className="pt-2 border-t border-[#272A30] divide-y divide-[#272A30] max-h-[380px] overflow-y-auto pr-1">
                  {scanSession.pages.map((p) => {
                    const badge = getPageStatusBadge(p.status);
                    const showFullText = Boolean(expandedPageText[p.pageNumber]);
                    return (
                      <div
                        key={p.pageNumber}
                        className="py-3 first:pt-1 last:pb-1 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                          <div className="flex flex-wrap items-center gap-2 text-[#94969C]">
                            <span className="text-xs font-bold text-[#F4F3EF]">
                              {isId ? `Hal. ${p.pageNumber}` : `Page ${p.pageNumber}`}
                            </span>
                            <span>·</span>
                            <span
                              className={
                                p.route === 'vision'
                                  ? 'text-[#E8A838]'
                                  : p.route === 'hybrid'
                                  ? 'text-[#60A5FA]'
                                  : 'text-[#D4D3CE]'
                              }
                            >
                              {p.route === 'vision'
                                ? 'Vision OCR'
                                : p.route === 'hybrid'
                                ? 'Hybrid (Teks + Vision)'
                                : 'Teks Digital'}
                            </span>
                            {p.detectedSignals.length > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-[#94969C]">
                                  {p.detectedSignals.join(', ')}
                                </span>
                              </>
                            )}
                          </div>
                          <span className={`font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>

                        <div className="flex gap-3 items-start">
                          {p.thumbnailUrl && (
                            <img
                              src={p.thumbnailUrl}
                              alt={`Preview halaman ${p.pageNumber}`}
                              className="w-20 h-28 object-cover rounded-lg border border-[#343840] shrink-0 bg-white"
                            />
                          )}

                          <div className="flex-1 min-w-0 space-y-2">
                            {p.aiSummaryNote && (
                              <div className="rounded-lg bg-[#17191C] border border-[#272A30] px-3 py-2">
                                <p className="text-[11px] font-mono text-[#E8A838] mb-0.5 flex items-center gap-1">
                                  <BookOpen className="w-3 h-3" />
                                  {isId
                                    ? `Catatan AI Halaman ${p.pageNumber}`
                                    : `AI Page Note ${p.pageNumber}`}
                                </p>
                                <p className="text-xs text-[#D4D3CE] whitespace-pre-wrap leading-relaxed prose-measure">
                                  {p.aiSummaryNote}
                                </p>
                              </div>
                            )}

                            {p.scribbleTranscript && (
                              <div className="rounded-lg bg-[#17191C] border border-[#FBBF24]/30 px-3 py-2">
                                <p className="text-[11px] font-mono text-[#FBBF24] mb-0.5 flex items-center gap-1">
                                  <PenTool className="w-3 h-3" />
                                  {isId
                                    ? 'Transkrip Coretan / Anotasi'
                                    : 'Handwriting / Annotation Transcript'}
                                </p>
                                <p className="text-xs text-[#D4D3CE] whitespace-pre-wrap leading-relaxed prose-measure">
                                  {p.scribbleTranscript}
                                </p>
                              </div>
                            )}

                            {p.transcribedText && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPageText((prev) => ({
                                      ...prev,
                                      [p.pageNumber]: !prev[p.pageNumber],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] text-[#94969C] hover:text-[#F4F3EF]"
                                >
                                  <Eye className="w-3 h-3" />
                                  {showFullText
                                    ? isId
                                      ? 'Sembunyikan hasil teks mentah'
                                      : 'Hide raw extracted text'
                                    : isId
                                    ? `Lihat teks hasil baca (${p.transcribedText.length} kar.)`
                                    : `View extracted text (${p.transcribedText.length} chars)`}
                                </button>
                                {showFullText && (
                                  <pre className="mt-1.5 rounded-lg bg-[#17191C] border border-[#272A30] p-2.5 text-[11px] text-[#D4D3CE] whitespace-pre-wrap font-sans max-h-32 overflow-y-auto">
                                    {p.transcribedText}
                                  </pre>
                                )}
                              </div>
                            )}

                            {p.errorMessage && (
                              <p className="text-[11px] text-[#F87171]">{p.errorMessage}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Confirm / Discard after transparent PDF inspection */}
              {pendingMaterials && !isProcessing && (
                <div className="pt-3 border-t border-[#272A30] flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-[#D4D3CE]">
                    {isId
                      ? 'Periksa Catatan AI tiap halaman di atas (klik Perbesar Proses), lalu simpan ke Study Set.'
                      : 'Review AI page notes above, then save to your Study Set.'}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        resetPdfInspector();
                        setStatusMsg(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs text-[#D4D3CE]"
                    >
                      {isId ? 'Buang' : 'Discard'}
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmPendingMaterials}
                      className="px-4 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold"
                    >
                      {isId ? 'Simpan ke Materi Study Set' : 'Save to Study Set'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab Body */}
          {activeTab === 'upload' && !pendingMaterials && (
            <div className="space-y-4">
              {/* Transparent PDF Scan Mode Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F4F3EF] flex items-center gap-1.5">
                    <ScanSearch className="w-3.5 h-3.5 text-[#E8A838]" />
                    {isId ? 'Mode Pemindaian PDF & Coretan' : 'PDF & Scribble Scan Mode'}
                  </span>
                  {!hasHealthyKey && (
                    <span className="text-[11px] text-[#FBBF24] font-mono">
                      {isId ? 'Key AI belum aktif → mode teks' : 'No AI key → text only'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: 'native_fast' as PdfScanMode,
                        title: isId
                          ? 'Simpan PDF Asli + Indeks Cepat (Disarankan)'
                          : 'Native PDF + Fast Index (Recommended)',
                        desc: isId
                          ? 'File PDF asli utuh disimpan di IndexedDB + indeks halaman instan tanpa OCR paksa'
                          : 'Original PDF saved natively in IndexedDB + instant page index without forced OCR',
                      },
                      {
                        id: 'auto_hybrid' as PdfScanMode,
                        title: isId ? 'Auto Hybrid + Catatan AI' : 'Auto Hybrid + AI Notes',
                        desc: isId
                          ? 'Simpan PDF asli + Vision OCR untuk scan/coretan & ringkasan tiap halaman'
                          : 'Native PDF + auto Vision OCR for scans/handwriting & AI page summaries',
                      },
                      {
                        id: 'force_vision_all' as PdfScanMode,
                        title: isId ? 'Vision Semua Halaman' : 'Vision All Pages',
                        desc: isId
                          ? 'Simpan PDF asli + semua halaman dibaca visual AI (ideal untuk coretan penuh)'
                          : 'Native PDF + AI Vision reads every page visually',
                      },
                      {
                        id: 'text_only' as PdfScanMode,
                        title: isId ? 'Teks Saja (Offline)' : 'Text Only (Offline)',
                        desc: isId
                          ? 'Simpan PDF asli + ekstraksi teks langsung tanpa memanggil AI'
                          : 'Native PDF + direct text layer extraction without AI',
                      },
                    ] as const
                  ).map((mode) => {
                    const active = pdfScanMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => setPdfScanMode(mode.id)}
                        className={`text-left rounded-lg p-2.5 border transition-colors ${
                          active
                            ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                            : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#343840]'
                        }`}
                      >
                        <p className="text-[11px] font-semibold">{mode.title}</p>
                        <p className="text-[11px] text-[#94969C] mt-0.5 leading-snug">
                          {mode.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Storage Mode Toggle (Chrome/Edge OPFS vs Zero-Copy Handle) */}
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#94969C]">
                    {isId ? 'Mode Simpan PDF Asli:' : 'Native PDF Storage Mode:'}
                  </span>
                  {supportsFileSystemAccess && (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => void handlePickExternalFile(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#343840] text-[11px] font-medium text-[#E8A838] transition-colors"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      {isId ? 'Pilih File (Zero-Copy)' : 'Pick File (Zero-Copy)'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => setStorageMode('opfs')}
                    className={`text-left rounded-lg px-3 py-2 border transition-colors ${
                      storageMode === 'opfs'
                        ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                        : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#343840]'
                    }`}
                  >
                    <p className="text-[11px] font-semibold">
                      {isId ? 'Simpan ke Brankas OPFS (Aman)' : 'Copy to OPFS Vault (Safe)'}
                    </p>
                    <p className="text-[10px] text-[#94969C] mt-0.5">
                      {isId
                        ? 'Tersimpan permanen di brankas Chrome/Edge + deduplikasi SHA-256'
                        : 'Saved in Chrome/Edge OPFS with SHA-256 deduplication'}
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing || !supportsFileSystemAccess}
                    onClick={() => setStorageMode('handle')}
                    className={`text-left rounded-lg px-3 py-2 border transition-colors disabled:opacity-45 ${
                      storageMode === 'handle'
                        ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                        : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#343840]'
                    }`}
                  >
                    <p className="text-[11px] font-semibold">
                      {isId ? 'Tautkan Zero-Copy (0 MB Browser)' : 'Link Zero-Copy (0 MB Browser)'}
                    </p>
                    <p className="text-[10px] text-[#94969C] mt-0.5">
                      {isId
                        ? 'Baca langsung dari disk komputer tanpa menyalin PDF ke browser'
                        : 'Reads directly from local disk without copying PDF bytes'}
                    </p>
                  </button>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={async (e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (isProcessing) return;

                  // Synchronously capture FileSystemFileHandles and Files on tick 1 before any await
                  const fallbackFiles = Array.from(e.dataTransfer.files);
                  const items = Array.from(e.dataTransfer.items || []);
                  const handlePromises = items.map(async (item) => {
                    const anyItem = item as DataTransferItem & {
                      getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
                    };
                    if (
                      item.kind === 'file' &&
                      typeof anyItem.getAsFileSystemHandle === 'function'
                    ) {
                      try {
                        const h = await anyItem.getAsFileSystemHandle();
                        if (h && h.kind === 'file') {
                          return h as FileSystemFileHandle;
                        }
                      } catch {
                        // Ignore
                      }
                    }
                    return undefined;
                  });

                  const resolvedHandles = await Promise.all(handlePromises);
                  const entries: Array<{ file: File; handle?: FileSystemFileHandle }> = [];
                  for (let i = 0; i < fallbackFiles.length; i++) {
                    entries.push({
                      file: fallbackFiles[i],
                      handle: resolvedHandles[i],
                    });
                  }
                  if (entries.length > 0) {
                    await processIncomingEntries(entries, false);
                  }
                }}
                onClick={() => {
                  if (isProcessing) return;
                  if (storageMode === 'handle' && supportsFileSystemAccess) {
                    void handlePickExternalFile(true);
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors ${
                  isProcessing
                    ? 'border-[#272A30] bg-[#0E0F11] opacity-60 cursor-wait'
                    : isDragging
                    ? 'border-[#E8A838] bg-[#1E2025]'
                    : 'border-[#343840] bg-[#0E0F11] hover:border-[#E8A838]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
                <div className="flex items-center justify-center gap-3 text-[#F4F3EF] mb-2">
                  <UploadCloud className="w-10 h-10 text-[#E8A838] shrink-0" />
                  <div className="text-left">
                    <p className="text-sm text-[#F4F3EF]">
                      <strong className="font-semibold">Click</strong> to select or{' '}
                      <strong className="font-semibold">drag and drop</strong> to add files
                    </p>
                    <div className="flex items-center gap-2 mt-1.5 text-[#94969C]">
                      <FileAudio className="w-4 h-4" />
                      <FileVideo className="w-4 h-4" />
                      <FileText className="w-4 h-4" />
                      <FileImage className="w-4 h-4" />
                      <span className="text-[11px] text-[#94969C]">
                        PDF (Hybrid Vision), DOCX, TXT, CSV, PNG/JPG
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'youtube' && (
            <form onSubmit={handleExtractYouTube} className="space-y-3">
              <label className="block text-xs text-[#D4D3CE]">
                {isId
                  ? 'Tempel link video YouTube (sistem akan mengekstrak judul & transkrip subtitle secara otomatis):'
                  : 'Paste a YouTube video URL to extract title and captions:'}
              </label>
              <input
                type="url"
                required
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isProcessing}
                className="w-full py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold text-xs transition-colors disabled:opacity-60"
              >
                {isProcessing
                  ? isId
                    ? 'Mengekstrak Transkrip...'
                    : 'Extracting Transcript...'
                  : isId
                  ? 'Ambil Transkrip YouTube'
                  : 'Extract YouTube Transcript'}
              </button>
            </form>
          )}

          {activeTab === 'paste' && (
            <form onSubmit={handleSavePaste} className="space-y-3">
              <input
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder={isId ? 'Judul catatan (opsional)...' : 'Note title (optional)...'}
                className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
              <textarea
                rows={5}
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                placeholder={
                  isId
                    ? 'Tempel ringkasan materi, teks buku, atau catatan kuliah di sini...'
                    : 'Paste lecture notes, textbook paragraphs, or raw study text here...'
                }
                className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none resize-none"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold text-xs transition-colors"
              >
                {isId ? 'Tambahkan Materi Teks' : 'Add Text Material'}
              </button>
            </form>
          )}

          {activeTab === 'combine' && (
            <div className="space-y-3">
              <p className="text-xs text-[#D4D3CE]">
                {isId
                  ? 'Gabungkan materi dari Study Set lain yang tersimpan di browser:'
                  : 'Combine materials from other saved Study Sets:'}
              </p>
              {otherSets.length === 0 ? (
                <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-4 text-xs text-[#94969C]">
                  {isId
                    ? 'Belum ada Study Set lain yang tersedia untuk digabungkan.'
                    : 'No other Study Sets available to combine.'}
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto rounded-lg bg-[#0E0F11] border border-[#272A30] divide-y divide-[#272A30]">
                  {otherSets.map((setItem) => {
                    const checked = selectedCombineIds.includes(setItem.id);
                    return (
                      <label
                        key={setItem.id}
                        className={`flex items-center justify-between gap-3 px-3.5 py-3 cursor-pointer transition-colors ${
                          checked ? 'bg-[#1E2025]' : 'hover:bg-[#1E2025]/60'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedCombineIds((prev) =>
                                prev.includes(setItem.id)
                                  ? prev.filter((id) => id !== setItem.id)
                                  : [...prev, setItem.id]
                              )
                            }
                            className="accent-[#E8A838]"
                          />
                          <span className="text-xs font-medium text-[#F4F3EF] truncate">
                            {setItem.title}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[#94969C] shrink-0">
                          {setItem.materials.length} mat
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                disabled={selectedCombineIds.length === 0}
                onClick={handleCombineSets}
                className="w-full py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-40 text-[#111214] font-semibold text-xs transition-colors"
              >
                {isId ? 'Gabungkan Materi Terpilih' : 'Merge Selected Materials'}
              </button>
            </div>
          )}

          {activeTab === 'catalog' && (
            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] divide-y divide-[#272A30] max-h-56 overflow-y-auto">
              {CATALOG_STUDY_SETS.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#F4F3EF] truncate">{cat.title}</p>
                    <p className="text-[11px] text-[#94969C] truncate mt-0.5">{cat.promptTopic}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddMaterials(
                        cat.materials.map((m) => ({
                          ...m,
                          id: `mat-cat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                          createdAt: Date.now(),
                        }))
                      );
                      onClose();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#343840] text-xs font-medium text-[#E8A838] whitespace-nowrap shrink-0"
                  >
                    {isId ? 'Pakai Materi' : 'Use Material'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Proceed without materials */}
        <div className="mt-4 pt-4 border-t border-[#272A30] flex justify-end shrink-0">
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => {
              onProceedWithoutMaterials();
              handleCloseModal();
            }}
            className="px-4 py-2 rounded-lg border border-[#343840] hover:border-[#E8A838] text-xs font-medium text-[#D4D3CE] hover:bg-[#1E2025] transition-colors disabled:opacity-50"
          >
            Proceed without materials
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { GroundingRequest, MaterialItem, StudySet, UiLanguage } from '../types';
import {
  getMaterialBinaryWithStatus,
  requestMaterialHandlePermission,
} from '../utils/nativeBinaryStore';
import { resolveSourceGrounding } from '../utils/sourceGrounding';
import { RichStudyText } from './RichStudyText';
import { resolveStudyGuideFocus } from '../utils/learningRecovery';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Loader2,
  Network,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface SourceGroundingSplitDrawerProps {
  studySet: StudySet;
  request: GroundingRequest;
  uiLang: UiLanguage;
  onOpenStudyGuideSection?: (sectionIndex: number) => void;
  onBackToContext?: () => void;
  onClose: () => void;
}

interface PdfHighlightBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  str: string;
}

export const SourceGroundingSplitDrawer: React.FC<SourceGroundingSplitDrawerProps> = ({
  studySet,
  request,
  uiLang,
  onOpenStudyGuideSection,
  onBackToContext,
  onClose,
}) => {
  const isId = uiLang === 'id';
  const resolved = useMemo(
    () => resolveSourceGrounding(studySet, request),
    [studySet, request]
  );

  const [selectedMaterialId, setSelectedMaterialId] = useState<string>(
    resolved.material?.id || studySet.materials[0]?.id || ''
  );
  const [pageNumber, setPageNumber] = useState<number>(
    resolved.pageNumber ?? resolved.displayFallbackPage
  );
  const [totalPages, setTotalPages] = useState<number>(
    resolved.material?.nativePageCount || resolved.material?.pageNotes?.length || 1
  );
  const [zoomScale, setZoomScale] = useState<number>(1.0);
  const [viewMode, setViewMode] = useState<'native' | 'text'>('native');

  const [binaryMime, setBinaryMime] = useState<string | null>(null);
  const [imageObjectUrl, setImageObjectUrl] = useState<string | null>(null);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [isLoadingBinary, setIsLoadingBinary] = useState(false);
  const [isRenderingPage, setIsRenderingPage] = useState(false);
  const [binaryMissingNotice, setBinaryMissingNotice] = useState<string | null>(null);
  const [needsHandlePermission, setNeedsHandlePermission] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [highlightBoxes, setHighlightBoxes] = useState<PdfHighlightBox[]>([]);
  const [localSearch, setLocalSearch] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<any>(null);

  const activeMaterial: MaterialItem | undefined =
    studySet.materials.find((m) => m.id === selectedMaterialId) || studySet.materials[0];

  // Sync whenever request changes
  useEffect(() => {
    const nextResolved = resolveSourceGrounding(studySet, request);
    if (nextResolved.material) {
      setSelectedMaterialId(nextResolved.material.id);
      setPageNumber(nextResolved.pageNumber ?? nextResolved.displayFallbackPage);
      setTotalPages(
        nextResolved.material.nativePageCount || nextResolved.material.pageNotes?.length || 1
      );
      setViewMode(nextResolved.material.hasNativeBinary ? 'native' : 'text');
    }
  }, [request, studySet]);

  // Close on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Load binary from IndexedDB when activeMaterial changes
  useEffect(() => {
    let cancelled = false;
    let createdObjUrl: string | null = null;
    let loadedPdf: any = null;

    setPdfDoc(null);
    setBinaryMime(null);
    setImageObjectUrl(null);
    setBinaryMissingNotice(null);
    setNeedsHandlePermission(false);
    setHighlightBoxes([]);

    if (!activeMaterial) return;

    const loadBinary = async () => {
      setIsLoadingBinary(true);
      try {
        const lookup = await getMaterialBinaryWithStatus(activeMaterial.id);
        if (cancelled) return;

        if (lookup.needsPermission) {
          setNeedsHandlePermission(true);
          setBinaryMissingNotice(
            isId
              ? `File "${lookup.handleFilename || activeMaterial.title}" ditautkan secara Zero-Copy dari komputer Anda. Klik tombol di bawah untuk mengizinkan akses baca di sesi ini.`
              : `File "${lookup.handleFilename || activeMaterial.title}" is linked via Zero-Copy from your disk. Click below to grant read access for this session.`
          );
          setViewMode('text');
          return;
        }

        const stored = lookup.binary;
        if (!stored) {
          setBinaryMissingNotice(
            activeMaterial.hasNativeBinary
              ? isId
                ? 'Berkas asli belum tersimpan di brankas lokal sesi ini — menampilkan teks & catatan halaman.'
                : 'Native file not found in local vault — displaying extracted text & page notes.'
              : null
          );
          if (!activeMaterial.hasNativeBinary) {
            setViewMode('text');
          }
          return;
        }

        setBinaryMime(stored.mimeType);

        if (stored.mimeType.startsWith('image/')) {
          const blob = new Blob([stored.data], { type: stored.mimeType });
          createdObjUrl = URL.createObjectURL(blob);
          setImageObjectUrl(createdObjUrl);
          setTotalPages(1);
          setPageNumber(1);
          setViewMode('native');
          return;
        }

        if (stored.mimeType === 'application/pdf' || activeMaterial.title.toLowerCase().endsWith('.pdf')) {
          const [pdfjsLib, workerModule] = await Promise.all([
            import('pdfjs-dist'),
            import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          ]);
          if (workerModule.default) {
            pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;
          }
          const task = pdfjsLib.getDocument({
            data: new Uint8Array(stored.data),
            useSystemFonts: true,
          });
          loadedPdf = await task.promise;
          if (cancelled) {
            await loadedPdf.destroy().catch(() => {});
            return;
          }
          setPdfDoc(loadedPdf);
          setTotalPages(loadedPdf.numPages || 1);
          setPageNumber((prev) => Math.min(Math.max(1, prev), loadedPdf.numPages || 1));
          setViewMode('native');
        }
      } catch {
        if (!cancelled) {
          setBinaryMissingNotice(
            isId
              ? 'Gagal merender biner PDF asli — beralih ke tampilan teks sumber.'
              : 'Failed to load native PDF binary — showing source text.'
          );
          setViewMode('text');
        }
      } finally {
        if (!cancelled) setIsLoadingBinary(false);
      }
    };

    void loadBinary();

    return () => {
      cancelled = true;
      if (createdObjUrl) URL.revokeObjectURL(createdObjUrl);
      if (loadedPdf) {
        loadedPdf.destroy().catch(() => {});
      }
    };
  }, [activeMaterial?.id, activeMaterial?.title, activeMaterial?.hasNativeBinary, isId, reloadNonce]);

  const activeKeywords = useMemo(() => {
    const manual = localSearch
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    return manual.length > 0 ? manual : resolved.highlightKeywords;
  }, [localSearch, resolved.highlightKeywords]);

  // Render active PDF page + compute text-layer highlight boxes
  useEffect(() => {
    if (!pdfDoc || viewMode !== 'native') return;
    let cancelled = false;

    const renderPage = async () => {
      setIsRenderingPage(true);
      setHighlightBoxes([]);
      try {
        if (renderTaskRef.current?.cancel) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }
        const safePage = Math.min(Math.max(1, pageNumber), pdfDoc.numPages || 1);
        const page = await pdfDoc.getPage(safePage);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = 540 * zoomScale;
        const scale = Math.max(0.75, targetWidth / Math.max(1, baseViewport.width));
        const viewport = page.getViewport({ scale });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;

        // Compute highlight overlays for matched keywords on this PDF page
        try {
          const textContent = await page.getTextContent();
          if (cancelled) return;
          const boxes: PdfHighlightBox[] = [];
          const vpWidth = Math.max(1, viewport.width);
          const vpHeight = Math.max(1, viewport.height);

          for (const item of textContent.items) {
            if (!('str' in item) || !item.str) continue;
            const textStr = String(item.str);
            const lower = textStr.toLowerCase();
            const matchesKeyword = activeKeywords.some((kw) => lower.includes(kw));
            if (!matchesKeyword) continue;

            // Convert PDF coordinates to viewport pixels
            const tx = item.transform;
            if (!Array.isArray(tx) || tx.length < 6) continue;
            const [vx, vy] = viewport.convertToViewportPoint(tx[4], tx[5]);
            const itemW = Math.max(18, (item.width || textStr.length * 5) * scale);
            const itemH = Math.max(12, Math.hypot(tx[2], tx[3]) * scale || 13 * scale);

            boxes.push({
              leftPct: Math.max(0, Math.min(98, (vx / vpWidth) * 100)),
              topPct: Math.max(0, Math.min(98, ((vy - itemH * 0.85) / vpHeight) * 100)),
              widthPct: Math.min(98, (itemW / vpWidth) * 100),
              heightPct: Math.min(20, (itemH * 1.15 / vpHeight) * 100),
              str: textStr,
            });
          }
          setHighlightBoxes(boxes.slice(0, 45));
        } catch {
          // Highlight overlay optional
        }
      } catch {
        // Ignore cancelled render task
      } finally {
        if (!cancelled) setIsRenderingPage(false);
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNumber, zoomScale, viewMode, activeKeywords]);

  const currentPageNote = activeMaterial?.pageNotes?.find((p) => p.pageNumber === pageNumber);

  const highlightTextReact = (raw: string) => {
    const clean = raw.replace(/==/g, '');
    if (activeKeywords.length === 0) return clean;
    const escaped = activeKeywords
      .filter((k) => k.length >= 3)
      .slice(0, 8)
      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (escaped.length === 0) return clean;
    const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
    const parts = clean.split(regex);
    return parts.map((part, idx) =>
      regex.test(part) ? (
        <mark
          key={idx}
          className="bg-[#E8A838]/30 text-[#FEF08A] rounded px-0.5 border-b border-[#E8A838]"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  return (
    <motion.aside
      initial={{ x: 40, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 40, opacity: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      aria-label={isId ? 'Panel Halaman Materi Asli' : 'Source Grounding Material Viewer'}
      className="fixed inset-y-0 right-0 top-14 w-full sm:w-[480px] lg:static lg:inset-auto lg:w-[46vw] xl:w-[44vw] shrink-0 border-l border-[#272A30] bg-[#0E0F11] flex flex-col h-[calc(100vh-3.5rem)] lg:sticky lg:top-14 z-30 shadow-2xl"
    >
      {/* Top Bar with Prominent Corner Close Button */}
      <div className="px-4 py-3 border-b border-[#272A30] bg-[#0B0C0E] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#E8A838] shrink-0" />
            <h2 className="text-sm font-display font-semibold text-[#F4F3EF] truncate">
              {isId ? 'Cek di Halaman Materi Asli' : 'Verify in Source Material'}
            </h2>
          </div>
          <p className="text-[11px] font-mono text-[#94969C] truncate mt-0.5" title={resolved.verificationNote}>
            {resolved.groundingTier === 'explicit_page_verified' && typeof resolved.pageNumber === 'number'
              ? isId
                ? `Terhubung langsung ke Hal. ${resolved.pageNumber}`
                : `Pinned to Page ${resolved.pageNumber}`
              : resolved.groundingTier === 'explicit_page_unverified' && typeof resolved.pageNumber === 'number'
              ? isId
                ? `Hal. ${resolved.pageNumber} (kutipan belum terverifikasi)`
                : `Page ${resolved.pageNumber} (unverified excerpt)`
              : resolved.groundingTier === 'excerpt_page_matched' && typeof resolved.pageNumber === 'number'
              ? isId
                ? `Kecocokan terbaik · Hal. ${resolved.pageNumber}`
                : `Best match · Page ${resolved.pageNumber}`
              : resolved.groundingTier === 'document_only'
              ? isId
                ? 'Dokumen terkait · Halaman tidak spesifik'
                : 'Linked document · Page not specified'
              : isId
              ? 'Sumber halaman spesifik belum terverifikasi'
              : 'Specific source page unverified'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onBackToContext && (
            <button
              type="button"
              onClick={onBackToContext}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap"
              title={isId ? 'Kembali ke Konteks Belajar' : 'Back to Learning Context'}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isId ? 'Konteks' : 'Context'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title={isId ? 'Tutup panel materi (Esc)' : 'Close source panel (Esc)'}
            aria-label={isId ? 'Tutup panel materi' : 'Close source panel'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2025] hover:bg-[#261214] border border-[#343840] hover:border-[#F87171]/60 text-xs font-semibold text-[#F4F3EF] hover:text-[#FCA5A5] transition-colors shrink-0 whitespace-nowrap"
          >
            <span>{isId ? 'Tutup' : 'Close'}</span>
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Knowledge Graph Concept Path & Learning Dependencies Ribbon */}
      {(request.conceptLabel || request.conceptId || (request.prerequisiteLabels && request.prerequisiteLabels.length > 0)) && (
        <div className="px-4 py-2.5 bg-[#17191C] border-b border-[#272A30] space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#E8A838]">
              <Network className="w-3.5 h-3.5" />
              <span className="font-semibold uppercase tracking-wider">{isId ? 'Jalur Konsep Knowledge Graph' : 'KG Concept Path'}</span>
            </div>
            {(() => {
              const validSecIdx = resolveStudyGuideFocus(
                studySet.studyGuide?.sections,
                request.relatedSectionIndex
              );
              if (validSecIdx === null) return null;
              return onOpenStudyGuideSection ? (
                <button
                  type="button"
                  onClick={() => onOpenStudyGuideSection(validSecIdx)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0E0F11] hover:bg-[#1E2025] border border-[#34D399]/40 text-[10px] font-mono text-[#34D399] transition-colors"
                >
                  <BookOpen className="w-3 h-3" />
                  {isId ? `Buka Study Guide #${validSecIdx + 1}` : `Open Study Guide #${validSecIdx + 1}`}
                </button>
              ) : (
                <span className="text-[10px] font-mono text-[#94969C]">
                  {isId ? `Bagian Study Guide #${validSecIdx + 1}` : `Study Guide Section #${validSecIdx + 1}`}
                </span>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-[#0E0F11] border border-[#E8A838]/60 text-xs font-semibold text-[#F4F3EF]">
              {request.conceptLabel || request.title}
            </span>
            {request.prerequisiteLabels && request.prerequisiteLabels.length > 0 && (
              <div className="flex items-center gap-1 text-[11px] flex-wrap">
                <span className="text-[#94969C]">{isId ? 'Prasyarat:' : 'Prereq:'}</span>
                {request.prerequisiteLabels.slice(0, 3).map((pl, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-[#0E0F11] border border-[#34D399]/40 text-[#34D399]">
                    {pl}
                  </span>
                ))}
              </div>
            )}
          </div>

          {request.evidenceIds && request.evidenceIds.length > 0 && studySet.knowledgeGraph?.evidence && (
            <div className="space-y-1 pt-1 border-t border-[#272A30]/70">
              {studySet.knowledgeGraph.evidence
                .filter((ev) => request.evidenceIds!.includes(ev.id))
                .slice(0, 2)
                .map((ev) => (
                  <div key={ev.id} className="rounded bg-[#0E0F11] border border-[#272A30] px-2.5 py-1.5 text-[11px] text-[#D4D3CE]">
                    <span className="font-mono text-[10px] uppercase text-[#60A5FA] mr-1.5">
                      [{ev.kind}]
                    </span>
                    <span className="font-semibold text-[#F4F3EF] mr-1">{ev.title}:</span>
                    <span>{ev.content}</span>
                    {ev.verificationStatus && (
                      <span
                        className={`ml-1.5 font-mono text-[10px] ${
                          ev.verificationStatus === 'verified'
                            ? 'text-[#34D399]'
                            : ev.verificationStatus === 'inferred' ||
                              ev.verificationStatus === 'unverified'
                            ? 'text-[#FBBF24]'
                            : 'text-[#94969C]'
                        }`}
                      >
                        ({ev.verificationStatus})
                      </span>
                    )}
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Material Switcher + Page & Zoom Controls */}
      <div className="px-4 py-2.5 border-b border-[#272A30] bg-[#14161A] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {studySet.materials.length > 1 ? (
            <select
              value={activeMaterial?.id || ''}
              onChange={(e) => {
                setSelectedMaterialId(e.target.value);
                setPageNumber(1);
              }}
              className="max-w-[210px] rounded-lg bg-[#17191C] border border-[#272A30] px-2.5 py-1 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#E8A838] truncate"
            >
              {studySet.materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-medium text-[#D4D3CE] truncate max-w-[220px]">
              {activeMaterial?.title || (isId ? 'Tidak ada materi' : 'No material')}
            </span>
          )}

          {activeMaterial?.hasNativeBinary && (
            <div className="flex items-center p-0.5 rounded-lg bg-[#0E0F11] border border-[#272A30] shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('native')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'native'
                    ? 'bg-[#E8A838] text-[#111214] font-semibold'
                    : 'text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                {binaryMime?.startsWith('image/')
                  ? isId
                    ? 'Gambar Asli'
                    : 'Original Image'
                  : isId
                  ? 'PDF Asli'
                  : 'Native PDF'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'text'
                    ? 'bg-[#E8A838] text-[#111214] font-semibold'
                    : 'text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                {isId ? 'Teks & Catatan' : 'Text & Notes'}
              </button>
            </div>
          )}
        </div>

        {/* Page & Zoom controls */}
        {pdfDoc && viewMode === 'native' && (
          <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums shrink-0">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className="p-1 rounded bg-[#17191C] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] disabled:opacity-35"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-[#D4D3CE] px-1">
              {pageNumber}/{totalPages}
            </span>
            <button
              type="button"
              disabled={pageNumber >= totalPages}
              onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
              className="p-1 rounded bg-[#17191C] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] disabled:opacity-35"
              aria-label="Next page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <span className="text-[#343840] mx-0.5">|</span>

            <button
              type="button"
              onClick={() => setZoomScale((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
              className="p-1 rounded bg-[#17191C] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF]"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] text-[#94969C] w-10 text-center">
              {Math.round(zoomScale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoomScale((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
              className="p-1 rounded bg-[#17191C] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF]"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Grounding Context Banner + Keyword Filter */}
      <div className="px-4 py-2.5 border-b border-[#272A30] bg-[#17191C] space-y-2 shrink-0">
        {resolved.excerpt && (
          <div className="text-xs text-[#D4D3CE] leading-relaxed">
            <span className="font-mono text-[11px] text-[#E8A838] mr-2">
              {typeof resolved.pageNumber === 'number'
                ? isId
                  ? `Kutipan Terkait (Hal. ${resolved.pageNumber}):`
                  : `Matched Excerpt (P.${resolved.pageNumber}):`
                : isId
                ? 'Kutipan Terkait (Halaman tidak spesifik):'
                : 'Related Excerpt (Page unspecified):'}
            </span>
            <span className="text-[#F4F3EF]">{resolved.excerpt}</span>
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#686B73] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder={
                isId
                  ? 'Cari & sorot kata tertentu di halaman...'
                  : 'Search & highlight terms on page...'
              }
              className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] pl-8 pr-3 py-1.5 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
            />
          </div>
          {pdfDoc &&
            typeof resolved.pageNumber === 'number' &&
            resolved.pageNumber !== pageNumber && (
              <button
                type="button"
                onClick={() => setPageNumber(resolved.pageNumber!)}
                className="px-2.5 py-1.5 rounded-lg bg-[#E8A838]/15 hover:bg-[#E8A838]/25 border border-[#E8A838]/50 text-[11px] font-mono text-[#E8A838] whitespace-nowrap shrink-0"
              >
                {isId ? `Ke Hal. ${resolved.pageNumber}` : `Jump P.${resolved.pageNumber}`}
              </button>
            )}
        </div>
      </div>

      {/* Scrollable Viewer Body */}
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {!activeMaterial ? (
          <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-8 text-center text-xs text-[#94969C]">
            {isId
              ? 'Study Set ini belum memiliki materi sumber. Tambahkan PDF atau catatan di menu Materials.'
              : 'No source materials attached to this Study Set yet.'}
          </div>
        ) : (
          <>
            {binaryMissingNotice && (
              <div className="rounded-lg bg-[#241D0F] border border-[#E8A838]/40 px-3.5 py-2.5 text-xs text-[#FDE68A] flex flex-wrap items-center justify-between gap-2">
                <span>{binaryMissingNotice}</span>
                {needsHandlePermission && activeMaterial && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await requestMaterialHandlePermission(activeMaterial.id);
                      if (ok) {
                        setNeedsHandlePermission(false);
                        setBinaryMissingNotice(null);
                        setReloadNonce((n) => n + 1);
                      }
                    }}
                    className="px-3 py-1 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold text-[11px] whitespace-nowrap shrink-0"
                  >
                    {isId ? 'Izinkan Akses File Lokal' : 'Grant Local File Access'}
                  </button>
                )}
              </div>
            )}

            {isLoadingBinary && (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#E8A838]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isId ? 'Memuat dokumen asli dari IndexedDB...' : 'Loading native document...'}</span>
              </div>
            )}

            {/* Native PDF Canvas + Highlight Overlay */}
            {!isLoadingBinary && viewMode === 'native' && pdfDoc && (
              <div className="flex flex-col items-center space-y-3">
                <div className="relative inline-block rounded-lg overflow-hidden border border-[#343840] shadow-2xl bg-white">
                  <canvas ref={canvasRef} className="block" />
                  {/* Translucent Amber Highlight Overlay matching keywords */}
                  {highlightBoxes.length > 0 && (
                    <div className="absolute inset-0 pointer-events-none">
                      {highlightBoxes.map((box, bIdx) => (
                        <div
                          key={bIdx}
                          style={{
                            left: `${box.leftPct}%`,
                            top: `${box.topPct}%`,
                            width: `${box.widthPct}%`,
                            height: `${box.heightPct}%`,
                          }}
                          className="absolute bg-[#E8A838]/35 border-b-2 border-[#E8A838] rounded-[2px]"
                          title={box.str}
                        />
                      ))}
                    </div>
                  )}
                  {isRenderingPage && (
                    <div className="absolute top-3 right-3 rounded-md bg-[#111214]/85 px-2.5 py-1 text-[11px] font-mono text-[#E8A838] flex items-center gap-1.5">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Render...
                    </div>
                  )}
                </div>

                {highlightBoxes.length > 0 && (
                  <p className="text-[11px] font-mono text-[#34D399]">
                    {highlightBoxes.length}{' '}
                    {isId ? 'frasa cocok disorot di halaman ini' : 'matched spans highlighted on page'}
                  </p>
                )}

                {currentPageNote?.aiSummaryNote && (
                  <div className="w-full rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-1.5">
                    <p className="text-[11px] font-mono text-[#E8A838]">
                      {isId ? `Ringkasan Halaman ${pageNumber}` : `Page ${pageNumber} Summary`}
                    </p>
                    <RichStudyText text={currentPageNote.aiSummaryNote} className="text-xs text-[#D4D3CE]" />
                  </div>
                )}
              </div>
            )}

            {/* Native Image Preview */}
            {!isLoadingBinary && viewMode === 'native' && imageObjectUrl && (
              <div className="flex flex-col items-center space-y-3">
                <div className="rounded-lg overflow-hidden border border-[#343840] bg-[#17191C] p-2">
                  <img
                    src={imageObjectUrl}
                    alt={activeMaterial.title}
                    className="max-w-full rounded"
                  />
                </div>
                <div className="w-full rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-1.5">
                  <p className="text-[11px] font-mono text-[#60A5FA] flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" />
                    {isId ? 'Transkrip Gambar' : 'Image Transcript'}
                  </p>
                  <p className="text-xs text-[#D4D3CE] whitespace-pre-wrap leading-relaxed">
                    {highlightTextReact(activeMaterial.content)}
                  </p>
                </div>
              </div>
            )}

            {/* Structured Text / Page Notes Fallback or Toggle */}
            {!isLoadingBinary && (viewMode === 'text' || (!pdfDoc && !imageObjectUrl)) && (
              <div className="space-y-4">
                {activeMaterial.pageNotes && activeMaterial.pageNotes.length > 0 ? (
                  <div className="space-y-3">
                    {activeMaterial.pageNotes.map((pn) => {
                      const isTargetPage = pn.pageNumber === pageNumber;
                      return (
                        <div
                          key={pn.pageNumber}
                          onClick={() => setPageNumber(pn.pageNumber)}
                          className={`rounded-xl border p-4 space-y-2 transition-colors cursor-pointer ${
                            isTargetPage
                              ? 'bg-[#17191C] border-[#E8A838]/70'
                              : 'bg-[#14161A] border-[#272A30] hover:border-[#343840]'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span className={isTargetPage ? 'text-[#E8A838] font-semibold' : 'text-[#94969C]'}>
                              {isId ? `Halaman ${pn.pageNumber}` : `Page ${pn.pageNumber}`}
                            </span>
                            <span className="text-[#686B73]">{pn.extractionMode.toUpperCase()}</span>
                          </div>
                          {pn.rawText && (
                            <p className="text-xs text-[#D4D3CE] leading-relaxed whitespace-pre-wrap">
                              {highlightTextReact(pn.rawText)}
                            </p>
                          )}
                          {pn.aiSummaryNote && (
                            <div className="pt-2 border-t border-[#272A30] text-xs text-[#94969C]">
                              <RichStudyText text={pn.aiSummaryNote} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-mono text-[#E8A838]">
                      <FileText className="w-3.5 h-3.5" />
                      <span>{activeMaterial.title}</span>
                    </div>
                    <div className="text-sm text-[#D4D3CE] leading-relaxed whitespace-pre-wrap prose-measure">
                      {highlightTextReact(activeMaterial.content)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </motion.aside>
  );
};

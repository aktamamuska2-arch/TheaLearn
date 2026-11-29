import { ApiKeySlot, ScannedPageNote, StudyLanguage } from '../types';
import { cleanAcademicImportText } from './importCleanup';
import {
  analyzePdfPageWithVision,
  summarizeDigitalPdfPagesBatch,
} from '../services/coarenaService';

export type PdfScanMode = 'native_fast' | 'auto_hybrid' | 'force_vision_all' | 'text_only';

export type PdfPageStatus =
  | 'queued'
  | 'inspecting'
  | 'rendering'
  | 'vision_ocr'
  | 'ai_notes'
  | 'done'
  | 'error';

export interface PdfPageScanState {
  pageNumber: number;
  status: PdfPageStatus;
  route: 'text' | 'vision' | 'hybrid';
  detectedSignals: string[];
  rawTextLength: number;
  hasHandwritingOrVisuals: boolean;
  thumbnailUrl?: string; // Transient UI preview only (never persisted to localStorage)
  transcribedText: string;
  scribbleTranscript?: string;
  aiSummaryNote: string;
  errorMessage?: string;
}

export interface PdfScanSession {
  filename: string;
  scanMode: PdfScanMode;
  totalPages: number;
  completedPages: number;
  currentStepLabel: string;
  pages: PdfPageScanState[];
  finished: boolean;
  aborted: boolean;
}

export interface PdfScanResult {
  filename: string;
  content: string;
  charCount: number;
  pageNotes: ScannedPageNote[];
  visionPagesCount: number;
  textPagesCount: number;
  totalPages: number;
}

function buildFallbackPageNote(rawText: string, pageNumber: number): string {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return `Halaman ${pageNumber}: tidak ditemukan teks yang dapat dibaca langsung.`;
  }
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sentences.length <= 2) return cleaned.slice(0, 420);
  return sentences.slice(0, 4).join(' ').slice(0, 520);
}

async function renderPdfPageToJpegDataUrl(
  page: any,
  maxWidth = 1280
): Promise<{ fullDataUrl: string; thumbDataUrl: string }> {
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2.0, Math.max(1.15, maxWidth / Math.max(baseViewport.width, 1)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  await page.render({ canvas, viewport }).promise;
  const fullDataUrl = canvas.toDataURL('image/jpeg', 0.84);

  // Small lightweight preview thumbnail for the expandable inspector UI
  const thumbScale = Math.min(1, 320 / Math.max(canvas.width, 1));
  let thumbDataUrl = fullDataUrl;
  if (thumbScale < 0.95) {
    const tCanvas = document.createElement('canvas');
    tCanvas.width = Math.max(1, Math.floor(canvas.width * thumbScale));
    tCanvas.height = Math.max(1, Math.floor(canvas.height * thumbScale));
    const tCtx = tCanvas.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(canvas, 0, 0, tCanvas.width, tCanvas.height);
      thumbDataUrl = tCanvas.toDataURL('image/jpeg', 0.7);
    }
  }

  return { fullDataUrl, thumbDataUrl };
}

export async function scanPdfWithTransparency(params: {
  file: File;
  scanMode: PdfScanMode;
  language: StudyLanguage;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  model: string;
  onSlotsChange: (s: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice?: (msg: string) => void;
  onProgress: (session: PdfScanSession) => void;
  abortSignal?: AbortSignal;
}): Promise<PdfScanResult> {
  const { file, scanMode, abortSignal } = params;

  const hasHealthyKey = params.slots.some(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  );

  const [pdfjsLib, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
  const totalPages = pdf.numPages;

  const pages: PdfPageScanState[] = Array.from({ length: totalPages }, (_, i) => ({
    pageNumber: i + 1,
    status: 'queued',
    route: 'text',
    detectedSignals: [],
    rawTextLength: 0,
    hasHandwritingOrVisuals: false,
    transcribedText: '',
    aiSummaryNote: '',
  }));

  const emit = (currentStepLabel: string, finished = false, aborted = false) => {
    const completedPages = pages.filter((p) => p.status === 'done' || p.status === 'error').length;
    params.onProgress({
      filename: file.name,
      scanMode,
      totalPages,
      completedPages,
      currentStepLabel,
      pages: pages.map((p) => ({ ...p })),
      finished,
      aborted,
    });
  };

  emit(`Membuka PDF (${totalPages} halaman) & menganalisis struktur tiap halaman...`);

  const pageObjects: any[] = [];

  // Phase 1: Inspect all pages (text layer, annotations, images, vector paths/scribbles)
  for (let i = 1; i <= totalPages; i++) {
    if (abortSignal?.aborted) {
      emit('Pemindaian dibatalkan oleh pengguna.', false, true);
      throw new Error('Pemindaian PDF dibatalkan.');
    }

    const state = pages[i - 1];
    state.status = 'inspecting';
    emit(`Menginspeksi halaman ${i}/${totalPages}...`);

    const page = await pdf.getPage(i);
    pageObjects.push(page);

    const textContent = await page.getTextContent();
    const rawText = cleanAcademicImportText(
      textContent.items
        .map((item: any) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
    );

    let annotationCount = 0;
    try {
      const annots = await page.getAnnotations();
      annotationCount = Array.isArray(annots) ? annots.length : 0;
    } catch {
      annotationCount = 0;
    }

    let imageDrawCount = 0;
    let vectorPathCount = 0;
    try {
      const opList = await page.getOperatorList();
      const fnArray: number[] = opList?.fnArray || [];
      for (const fn of fnArray) {
        if (
          fn === pdfjsLib.OPS.paintImageXObject ||
          fn === pdfjsLib.OPS.paintImageMaskXObject ||
          fn === pdfjsLib.OPS.paintImageXObjectRepeat ||
          fn === pdfjsLib.OPS.paintImageMaskXObjectRepeat
        ) {
          imageDrawCount++;
        } else if (fn === pdfjsLib.OPS.constructPath) {
          vectorPathCount++;
        }
      }
    } catch {
      // Non-critical if operator list unavailable
    }

    const signals: string[] = [];
    if (rawText.length >= 140) {
      signals.push(`Teks digital (${rawText.length} kar.)`);
    } else if (rawText.length > 0) {
      signals.push(`Teks minim (${rawText.length} kar.)`);
    } else {
      signals.push('Halaman scan / tanpa teks selectable');
    }
    if (imageDrawCount > 0) {
      signals.push(`${imageDrawCount} gambar/scan`);
    }
    if (annotationCount > 0) {
      signals.push(`${annotationCount} anotasi PDF`);
    }
    if (vectorPathCount > 35) {
      signals.push(`Coretan/diagram vektor (${vectorPathCount})`);
    }

    const looksVisualOrMessy =
      scanMode === 'native_fast'
        ? rawText.length < 40 && imageDrawCount > 0
        : rawText.length < 140 || imageDrawCount > 0 || annotationCount > 0 || vectorPathCount > 35;

    const useVision =
      scanMode !== 'text_only' &&
      hasHealthyKey &&
      (scanMode === 'force_vision_all' || looksVisualOrMessy);

    state.rawTextLength = rawText.length;
    state.transcribedText = rawText;
    state.detectedSignals = signals;
    state.hasHandwritingOrVisuals = looksVisualOrMessy;
    state.route = useVision ? (rawText.length >= 140 ? 'hybrid' : 'vision') : 'text';
  }

  // Phase 2: Render & Vision-analyze visual/scribbled/scanned pages
  const digitalPagesForBatch: Array<{ pageNumber: number; text: string }> = [];

  for (let i = 0; i < pages.length; i++) {
    if (abortSignal?.aborted) {
      emit('Pemindaian dibatalkan oleh pengguna.', false, true);
      throw new Error('Pemindaian PDF dibatalkan.');
    }

    const state = pages[i];
    const page = pageObjects[i];

    if (state.route === 'vision' || state.route === 'hybrid') {
      try {
        state.status = 'rendering';
        emit(`Merender Halaman ${state.pageNumber}/${totalPages} ke gambar untuk dibaca AI Vision...`);
        const { fullDataUrl, thumbDataUrl } = await renderPdfPageToJpegDataUrl(page);
        state.thumbnailUrl = thumbDataUrl;

        state.status = 'vision_ocr';
        emit(
          `AI Vision membaca teks, diagram & coretan Halaman ${state.pageNumber}/${totalPages}...`
        );

        const vision = await analyzePdfPageWithVision({
          imageDataUrl: fullDataUrl,
          filename: file.name,
          pageNumber: state.pageNumber,
          totalPages,
          selectableTextHint: state.transcribedText,
          detectedSignals: state.detectedSignals,
          language: params.language,
          slots: params.slots,
          activeSlotIndex: params.activeSlotIndex,
          model: params.model,
          onSlotsChange: params.onSlotsChange,
          onActiveSlotChange: params.onActiveSlotChange,
          onRotationNotice: params.onRotationNotice,
        });

        state.transcribedText = vision.transcribedText || state.transcribedText;
        state.scribbleTranscript = vision.scribbleTranscript || undefined;
        state.aiSummaryNote =
          vision.aiSummaryNote || buildFallbackPageNote(state.transcribedText, state.pageNumber);
        state.status = 'done';
        emit(`Halaman ${state.pageNumber}/${totalPages} selesai dipindai (Vision + Catatan AI).`);
      } catch (err) {
        state.errorMessage = err instanceof Error ? err.message : 'Vision OCR gagal';
        state.aiSummaryNote = buildFallbackPageNote(state.transcribedText, state.pageNumber);
        state.status = state.transcribedText ? 'done' : 'error';
        emit(`Halaman ${state.pageNumber} fallback ke teks lapisan PDF.`);
      }
    } else {
      digitalPagesForBatch.push({
        pageNumber: state.pageNumber,
        text: state.transcribedText,
      });
    }
  }

  // Phase 3: For digital text pages, either instant local indexing (native_fast / text_only) or AI batch notes (auto_hybrid)
  if (digitalPagesForBatch.length > 0) {
    if (scanMode === 'native_fast' || scanMode === 'text_only' || !hasHealthyKey) {
      for (const b of digitalPagesForBatch) {
        const st = pages[b.pageNumber - 1];
        st.aiSummaryNote = buildFallbackPageNote(st.transcribedText, b.pageNumber);
        st.status = 'done';
      }
      emit(
        scanMode === 'native_fast'
          ? `PDF asli siap — ${digitalPagesForBatch.length} halaman terindeks instan.`
          : `${digitalPagesForBatch.length} halaman teks digital terindeks.`
      );
    } else {
      const batchSize = 4;
      for (let start = 0; start < digitalPagesForBatch.length; start += batchSize) {
        if (abortSignal?.aborted) {
          emit('Pemindaian dibatalkan oleh pengguna.', false, true);
          throw new Error('Pemindaian PDF dibatalkan.');
        }

        const batch = digitalPagesForBatch.slice(start, start + batchSize);
        for (const b of batch) {
          pages[b.pageNumber - 1].status = 'ai_notes';
        }
        emit(
          `Menyusun Catatan AI Halaman ${batch[0].pageNumber}–${batch[batch.length - 1].pageNumber}...`
        );

        let notesMap: Record<number, string> = {};
        try {
          notesMap = await summarizeDigitalPdfPagesBatch({
            filename: file.name,
            pages: batch,
            language: params.language,
            slots: params.slots,
            activeSlotIndex: params.activeSlotIndex,
            model: params.model,
            onSlotsChange: params.onSlotsChange,
            onActiveSlotChange: params.onActiveSlotChange,
            onRotationNotice: params.onRotationNotice,
          });
        } catch {
          notesMap = {};
        }

        for (const b of batch) {
          const st = pages[b.pageNumber - 1];
          st.aiSummaryNote =
            notesMap[b.pageNumber] || buildFallbackPageNote(st.transcribedText, b.pageNumber);
          st.status = 'done';
        }
        emit(
          `Catatan AI Halaman ${batch[0].pageNumber}–${batch[batch.length - 1].pageNumber} selesai.`
        );
      }
    }
  }

  // Assemble clean consolidated content + compact pageNotes (NO image thumbnails saved)
  const pageNotes: ScannedPageNote[] = pages.map((p) => ({
    pageNumber: p.pageNumber,
    extractionMode: p.route,
    hasHandwritingOrVisuals: p.hasHandwritingOrVisuals,
    rawText: p.transcribedText,
    aiSummaryNote: p.aiSummaryNote,
    scribbleTranscript: p.scribbleTranscript,
  }));

  const consolidatedContent = cleanAcademicImportText(
    pages
      .map((p) => {
        const parts = [
          `=== HALAMAN ${p.pageNumber} (${p.route.toUpperCase()}) ===`,
          p.aiSummaryNote ? `[Catatan AI Halaman ${p.pageNumber}]\n${p.aiSummaryNote}` : '',
          p.scribbleTranscript
            ? `[Transkrip Coretan/Anotasi]\n${p.scribbleTranscript}`
            : '',
          p.transcribedText ? `[Isi Lengkap Halaman]\n${p.transcribedText}` : '',
        ].filter(Boolean);
        return parts.join('\n\n');
      })
      .join('\n\n────────────────────────\n\n')
      .trim()
  );

  // Allow purely scanned PDFs even without API key when original PDF binary is preserved in IndexedDB
  const finalContent =
    consolidatedContent ||
    `=== HALAMAN 1 (NATIVE PDF) ===\nDokumen PDF asli "${file.name}" (${totalPages} halaman) tersimpan utuh secara lokal di IndexedDB.`;

  const visionPagesCount = pages.filter((p) => p.route === 'vision' || p.route === 'hybrid').length;
  const textPagesCount = pages.length - visionPagesCount;

  emit(
    `Selesai: ${totalPages} halaman tersimpan utuh (${visionPagesCount} Vision, ${textPagesCount} Indeks Teks).`,
    true,
    false
  );

  return {
    filename: file.name,
    content: finalContent,
    charCount: finalContent.length,
    pageNotes,
    visionPagesCount,
    textPagesCount,
    totalPages,
  };
}

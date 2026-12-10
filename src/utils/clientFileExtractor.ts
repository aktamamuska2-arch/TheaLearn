import { parseJsonResponseSafe } from './apiResponse';
import { cleanAcademicImportText } from './importCleanup';

export interface ExtractedDocumentResult {
  filename: string;
  extractedText: string;
  charCount: number;
  truncated: boolean;
  extractedVia: 'server' | 'client';
}

const MAX_EXTRACTED_CHARS = 1200000;
const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.html',
  '.htm',
  '.xml',
  '.yaml',
  '.yml',
  '.log',
]);

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function normalizeExtractedText(raw: string): string {
  return cleanAcademicImportText(raw);
}

async function extractPdfInBrowser(file: File): Promise<string> {
  const [pdfjsLib, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  const workerUrl = workerModule.default;
  if (workerUrl && pdfjsLib.GlobalWorkerOptions.workerSrc !== workerUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  }

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  const pageTexts: string[] = [];
  let totalChars = 0;

  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      try {
        const textContent = await page.getTextContent();
        let pageLine = '';
        let lastY: number | null = null;

        for (const item of textContent.items) {
          if (!('str' in item)) continue;
          const str = item.str;
          const transform = Array.isArray(item.transform) ? item.transform : null;
          const y = transform && typeof transform[5] === 'number' ? transform[5] : null;

          if (lastY !== null && y !== null && Math.abs(y - lastY) > 5) {
            pageLine += '\n';
          } else if (pageLine && !pageLine.endsWith('\n') && !pageLine.endsWith(' ') && str && !str.startsWith(' ')) {
            pageLine += ' ';
          }

          pageLine += str;
          if ('hasEOL' in item && item.hasEOL) {
            pageLine += '\n';
          }
          if (y !== null) {
            lastY = y;
          }
        }

        const cleanedPage = pageLine.trim();
        if (cleanedPage) {
          pageTexts.push(`=== HALAMAN ${pageNum} ===\n${cleanedPage}`);
          totalChars += cleanedPage.length + 30;
        }
      } finally {
        page.cleanup();
      }

      if (totalChars >= MAX_EXTRACTED_CHARS + 5000) {
        break;
      }
    }
  } finally {
    await pdfDoc.destroy().catch(() => {});
  }

  return pageTexts.join('\n\n');
}

async function extractDocxInBrowser(file: File): Promise<string> {
  const mammothModule = await import('mammoth');
  const mammothApi =
    (mammothModule as unknown as { default?: { extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> } }).default ||
    (mammothModule as unknown as { extractRawText: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> });

  const arrayBuffer = await file.arrayBuffer();
  const result = await mammothApi.extractRawText({ arrayBuffer });
  return result?.value || '';
}

async function extractInBrowser(file: File): Promise<ExtractedDocumentResult> {
  const ext = getExtension(file.name);
  const mime = (file.type || '').toLowerCase();
  let rawText = '';

  if (ext === '.pdf' || mime === 'application/pdf') {
    rawText = await extractPdfInBrowser(file);
  } else if (
    ext === '.docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    rawText = await extractDocxInBrowser(file);
  } else if (TEXT_EXTENSIONS.has(ext) || mime.startsWith('text/')) {
    rawText = await file.text();
  } else {
    throw new Error(
      `Format berkas "${file.name}" (${ext || mime || 'tidak dikenal'}) belum didukung. Gunakan PDF, DOCX, TXT, MD, CSV, JSON, atau gambar (PNG/JPG).`
    );
  }

  const normalized = normalizeExtractedText(rawText);
  if (!normalized) {
    throw new Error(
      `Berkas "${file.name}" tidak memiliki teks yang dapat dibaca (mungkin PDF hasil scan gambar atau file kosong).`
    );
  }

  return {
    filename: file.name,
    extractedText: normalized.slice(0, MAX_EXTRACTED_CHARS),
    charCount: normalized.length,
    truncated: normalized.length > MAX_EXTRACTED_CHARS,
    extractedVia: 'client',
  };
}

/**
 * Attempts server-side extraction via `/api/extract/file`, and automatically
 * falls back to client-side extraction (pdfjs-dist / mammoth / File.text)
 * whenever the backend returns HTML (e.g. SPA fallback on static hosting),
 * proxy error pages, or network failures.
 */
export async function extractDocumentText(file: File): Promise<ExtractedDocumentResult> {
  try {
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch('/api/extract/file', {
      method: 'POST',
      body: formData,
    });

    const parsed = await parseJsonResponseSafe<{
      filename?: string;
      extractedText?: string;
      charCount?: number;
      truncated?: boolean;
      error?: string;
    }>(res);

    if (parsed.ok && parsed.data && typeof parsed.data.extractedText === 'string') {
      const normalized = normalizeExtractedText(parsed.data.extractedText);
      if (!normalized) {
        throw new Error(
          `Berkas "${file.name}" tidak memiliki teks yang dapat dibaca (mungkin PDF hasil scan gambar).`
        );
      }
      return {
        filename: parsed.data.filename || file.name,
        extractedText: normalized.slice(0, MAX_EXTRACTED_CHARS),
        charCount: parsed.data.charCount || normalized.length,
        truncated: Boolean(parsed.data.truncated || normalized.length > MAX_EXTRACTED_CHARS),
        extractedVia: 'server',
      };
    }

    // If server returned an explicit 415 unsupported media type JSON, honor it
    if (!parsed.isHtml && parsed.status === 415 && parsed.data?.error) {
      throw new Error(parsed.data.error);
    }

    // Otherwise (HTML fallback <!DOCTYPE, 404/405/413/500/502, non-JSON), extract locally in browser
    return await extractInBrowser(file);
  } catch (serverOrEmptyErr) {
    // Re-throw if it's already a definitive empty-PDF or unsupported format message
    if (
      serverOrEmptyErr instanceof Error &&
      (serverOrEmptyErr.message.includes('tidak memiliki teks yang dapat dibaca') ||
        serverOrEmptyErr.message.includes('belum didukung'))
    ) {
      throw serverOrEmptyErr;
    }

    // Network failure or unexpected fetch error -> fall back to browser extraction
    return await extractInBrowser(file);
  }
}

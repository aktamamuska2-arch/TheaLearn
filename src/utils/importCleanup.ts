/**
 * Shared academic document import cleanup utilities (client + server safe).
 * - Repairs known curriculum typos (e.g., "nomor molekul relatif" -> "massa molekul relatif (Mr)").
 * - Removes repetitive header/footer artifacts and standalone page numbers.
 * - Rejoins sentences broken across page breaks (e.g., indicator #18 Kalorimeter) without corrupting numbered lists.
 */

const REPEATED_HEADER_LINE_RE =
  /^(?:(?:halaman|hal\.?|page)\s+\d+(?:\s*(?:\/|of|dari)\s*\d+)?|[-–—]{1,4}\s*\d+(?:\s*(?:\/|of|dari)\s*\d+)?\s*[-–—]{1,4}|(?:sumber|kisi-kisi|dokumen)\s*:\s*(?:kisi-kisi|asesmen).*)$/i;

function fixKnownAcademicTypos(text: string): string {
  return text
    .replace(/\bnomor\s+molekul\s+relatif\b/gi, 'massa molekul relatif (Mr)')
    .replace(/\bmassa\s+atom\s+relatif\s*\(\s*Mr\s*\)/gi, 'massa molekul relatif (Mr)')
    .replace(/\bkalor\s+jenis\s+larutan\s+air\b/gi, 'kalor jenis larutan')
    .replace(/\u00a0/g, ' ');
}

function shouldMergeLines(prevLine: string, nextLine: string): boolean {
  const prev = prevLine.trim();
  const next = nextLine.trim();
  if (!prev || !next) return false;

  // Never merge into numbered/bulleted items, headings, or page separators
  if (
    /^(?:\d+[.)]|[a-zA-Z][.)]|[-•*]|\[\s*|===\s*HALAMAN|#{1,4}\s|Soal\s+\d+|Indikator\s+\d+|Bab\s+\d+|BAB\s+[IVX0-9]+)/i.test(
      next
    )
  ) {
    return false;
  }

  // If previous line explicitly ends a sentence/header, do not force-merge unless next starts lowercase
  const prevEndsTerminal = /[.!?:;)]$/.test(prev);
  const nextStartsLowerOrContinuation =
    /^[a-z(,;%\d]/.test(next) ||
    /^(?:dan|atau|serta|yang|dengan|untuk|pada|dari|ke|dalam|jika|sehingga|terhadap|berdasarkan|menggunakan)\b/i.test(
      next
    );

  if (!prevEndsTerminal && nextStartsLowerOrContinuation) {
    return true;
  }

  // Also merge mid-word hyphenation across line/page break
  if (/[a-zA-Z]-$/.test(prev) && /^[a-z]/.test(next)) {
    return true;
  }

  return false;
}

export function cleanAcademicImportText(rawText: string): string {
  if (!rawText) return '';

  let text = rawText
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  text = fixKnownAcademicTypos(text);

  // If a page separator splits an ongoing sentence (e.g. indicator 18 Kalorimeter broken across page 1 -> page 2),
  // unwrap the inline page break when the text before lacks terminal punctuation and text after continues the phrase.
  text = text.replace(
    /([^\n.!?:])\n+(?:={2,}\s*HALAMAN\s+\d+[^=\n]*={2,}|---\s*HALAMAN\s+\d+\s*---|\[\s*HALAMAN\s+\d+\s*\])\n+([a-z(])/gi,
    '$1 $2'
  );

  const lines = text.split('\n');
  const filteredLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (REPEATED_HEADER_LINE_RE.test(trimmed)) {
      continue;
    }
    if (/^\d{1,3}$/.test(trimmed) && filteredLines.length > 0) {
      // Skip isolated page numbers sitting alone on a line
      continue;
    }
    filteredLines.push(rawLine.replace(/[ \t]+/g, ' ').trimEnd());
  }

  // Rejoin broken lines/sentences across soft wraps & stripped page-break gaps
  const merged: string[] = [];
  for (const line of filteredLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (merged.length > 0 && merged[merged.length - 1] !== '') {
        merged.push('');
      }
      continue;
    }

    if (merged.length > 0) {
      let targetIdx = merged.length - 1;
      if (merged[targetIdx] === '' && merged.length >= 2) {
        targetIdx = merged.length - 2;
      }
      const prev = merged[targetIdx];
      if (prev && shouldMergeLines(prev, trimmed)) {
        if (targetIdx < merged.length - 1) {
          merged.pop();
        }
        if (/[a-zA-Z]-$/.test(prev) && /^[a-z]/.test(trimmed)) {
          merged[targetIdx] = prev.slice(0, -1) + trimmed;
        } else {
          merged[targetIdx] = `${prev} ${trimmed}`;
        }
        continue;
      }
    }

    merged.push(trimmed);
  }

  return merged
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

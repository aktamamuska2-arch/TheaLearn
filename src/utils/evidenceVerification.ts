import {
  EvidenceRole,
  EvidenceVerificationStatus,
  KnowledgeEvidence,
  MaterialItem,
} from '../types';

export interface MaterialPageEntry {
  materialId: string;
  materialTitle: string;
  pageNumber: number;
  primaryText: string;
  supplementaryText: string;
  combinedText: string;
  hasExplicitPageMarker: boolean;
}

export interface DeterministicEvidenceCheckResult {
  verificationStatus: EvidenceVerificationStatus;
  verified: boolean;
  evidenceRole: EvidenceRole;
  verificationMethod: NonNullable<KnowledgeEvidence['verificationMethod']>;
  verifiedAgainstPage?: number;
  verificationNote: string;
  matchScore: number;
  confidenceCap?: number;
  stripSourcePageNumber?: boolean;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '−': '-', '×': '*', '·': '*', '÷': '/', '≤': '<=', '≥': '>=', '≠': '!=', '→': '->',
};

/**
 * Normalizes prose and basic math/chemical expressions safely so small punctuation,
 * whitespace, or LaTeX formatting differences ($E = mc^2$ vs E=mc²) do not break
 * deterministic source comparison.
 */
export function normalizeTextForVerification(input: string): string {
  if (!input) return '';
  let text = String(input);

  // Replace unicode superscripts/subscripts & math operators
  text = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉−×·÷≤≥≠→]/g, (ch) => SUPERSCRIPT_MAP[ch] ?? ch);

  // Unwrap common LaTeX wrappers while keeping mathematical symbols intact
  text = text
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\$([^$]*)\$/g, ' $1 ')
    .replace(/\\frac\s*\{([^}]*)\}\s*\{([^}]*)\}/g, ' $1 / $2 ')
    .replace(/\\(?:ce|text|mathrm|mathbf|mathit|operatorname)\s*\{([^}]*)\}/g, ' $1 ')
    .replace(/\\(?:cdot|times)/g, ' * ')
    .replace(/\\(?:rightarrow|to|longrightarrow)/g, ' -> ')
    .replace(/\\(?:le|leq)/g, ' <= ')
    .replace(/\\(?:ge|geq)/g, ' >= ')
    .replace(/\\(?:approx)/g, ' ~ ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, ' ');

  // Preserve exponents/subscripts like mc^2 or H_2O consistently with unicode superscripts/subscripts
  text = text
    .replace(/\^\{?\s*([a-zA-Z0-9+\-]+)\s*\}?/g, '$1')
    .replace(/_\{?\s*([a-zA-Z0-9]+)\s*\}?/g, '$1');

  return text
    .toLowerCase()
    .replace(/==/g, ' ')
    .replace(/[^\p{L}\p{N}=+\-/*<>().\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compact alphanumeric-only stream for tolerant formula/punctuation comparison.
 */
export function compactMathAlphaNum(input: string): string {
  return normalizeTextForVerification(input).replace(/[\s().,]/g, '');
}

const TOKEN_STOPWORDS = new Set([
  'yang', 'dan', 'atau', 'dari', 'pada', 'untuk', 'dengan', 'dalam', 'adalah',
  'yaitu', 'sebagai', 'oleh', 'karena', 'jika', 'maka', 'akan', 'tidak',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was', 'were',
]);

export function extractSubstantiveTokens(input: string): string[] {
  const norm = normalizeTextForVerification(input)
    .replace(/[=+\-/*<>().]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return [];
  return Array.from(
    new Set(
      norm
        .split(' ')
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !TOKEN_STOPWORDS.has(t))
    )
  );
}

const PAGE_MARKER_RE =
  /(?:^|\n)(?:===+\s*(?:HALAMAN|PAGE)\s+(\d+)[^\n]*===+|---\s*(?:HALAMAN|PAGE)\s+(\d+)\s*---)/gi;

export function getKnownMaterialPageBounds(material: MaterialItem): {
  explicitPageNumbers: Set<number>;
  maxKnownPage: number | null;
} {
  const explicit = new Set<number>();
  let maxPage = 0;

  if (typeof material.nativePageCount === 'number' && material.nativePageCount >= 1) {
    maxPage = Math.max(maxPage, Math.round(material.nativePageCount));
  }
  for (const pn of material.pageNotes || []) {
    if (typeof pn.pageNumber === 'number' && pn.pageNumber >= 1) {
      const p = Math.round(pn.pageNumber);
      explicit.add(p);
      maxPage = Math.max(maxPage, p);
    }
  }

  const content = material.content || '';
  PAGE_MARKER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PAGE_MARKER_RE.exec(content)) !== null) {
    const p = Number(m[1] || m[2]);
    if (Number.isFinite(p) && p >= 1) {
      explicit.add(Math.round(p));
      maxPage = Math.max(maxPage, Math.round(p));
    }
  }

  return {
    explicitPageNumbers: explicit,
    maxKnownPage: maxPage > 0 ? maxPage : null,
  };
}

export function extractMaterialPages(material: MaterialItem): MaterialPageEntry[] {
  const byPage = new Map<number, MaterialPageEntry>();
  const content = material.content || '';

  PAGE_MARKER_RE.lastIndex = 0;
  const markers: Array<{ pageNumber: number; headerEnd: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = PAGE_MARKER_RE.exec(content)) !== null) {
    const p = Number(m[1] || m[2]) || markers.length + 1;
    markers.push({ pageNumber: p, headerEnd: m.index + m[0].length });
  }

  if (markers.length > 0) {
    for (let i = 0; i < markers.length; i++) {
      const cur = markers[i];
      const nextStart =
        i + 1 < markers.length ? content.lastIndexOf('\n', markers[i + 1].headerEnd - 1) : content.length;
      const safeEnd = nextStart > cur.headerEnd ? nextStart : content.length;
      const slice = content.slice(cur.headerEnd, i + 1 < markers.length ? safeEnd : content.length).trim();
      byPage.set(cur.pageNumber, {
        materialId: material.id,
        materialTitle: material.title,
        pageNumber: cur.pageNumber,
        primaryText: slice,
        supplementaryText: '',
        combinedText: slice,
        hasExplicitPageMarker: true,
      });
    }
  }

  for (const pn of material.pageNotes || []) {
    const pageNum = Math.max(1, Math.round(Number(pn.pageNumber) || 1));
    const rawText = (pn.rawText || '').trim();
    const suppText = [pn.aiSummaryNote || '', pn.scribbleTranscript || '']
      .map((s) => s.trim())
      .filter(Boolean)
      .join('\n');
    const existing = byPage.get(pageNum);
    if (existing) {
      const primaryMerged =
        rawText && !existing.primaryText.includes(rawText.slice(0, 40))
          ? `${existing.primaryText}\n${rawText}`.trim()
          : existing.primaryText || rawText;
      const suppMerged = [existing.supplementaryText, suppText].filter(Boolean).join('\n').trim();
      byPage.set(pageNum, {
        ...existing,
        primaryText: primaryMerged,
        supplementaryText: suppMerged,
        combinedText: [primaryMerged, suppMerged].filter(Boolean).join('\n').trim(),
        hasExplicitPageMarker: true,
      });
    } else {
      byPage.set(pageNum, {
        materialId: material.id,
        materialTitle: material.title,
        pageNumber: pageNum,
        primaryText: rawText,
        supplementaryText: suppText,
        combinedText: [rawText, suppText].filter(Boolean).join('\n').trim(),
        hasExplicitPageMarker: true,
      });
    }
  }

  // If no page markers and no pageNotes exist, treat entire content as an unnumbered single block
  if (byPage.size === 0 && content.trim()) {
    byPage.set(1, {
      materialId: material.id,
      materialTitle: material.title,
      pageNumber: 1,
      primaryText: content.trim(),
      supplementaryText: '',
      combinedText: content.trim(),
      hasExplicitPageMarker: false,
    });
  }

  return Array.from(byPage.values()).sort((a, b) => a.pageNumber - b.pageNumber);
}

export function matchExcerptAgainstText(
  excerpt: string,
  candidateText: string
): {
  kind: 'exact_normalized' | 'fuzzy_quote' | 'paraphrase_support' | 'no_match';
  score: number;
} {
  const normExc = normalizeTextForVerification(excerpt);
  const normCand = normalizeTextForVerification(candidateText);
  if (!normExc || !normCand) {
    return { kind: 'no_match', score: 0 };
  }

  if (normExc.length >= 10 && normCand.includes(normExc)) {
    return { kind: 'exact_normalized', score: 1 };
  }

  // Compare math/equation stream (handles spacing differences around =, +, *, /)
  const eqNormalize = (s: string) =>
    normalizeTextForVerification(s).replace(/\s*([=+\-/*<>])\s*/g, '$1');
  const eqExc = eqNormalize(excerpt);
  const eqCand = eqNormalize(candidateText);
  if (eqExc.length >= 4 && /[=<>+\-/*]/.test(eqExc) && !/\s/.test(eqExc)) {
    const paddedCand = ` ${eqCand} `;
    const escapedEq = eqExc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const eqBoundaryRe = new RegExp(`(?:^|[\\s(.,;:])${escapedEq}(?=$|[\\s).,;:])`);
    if (eqBoundaryRe.test(paddedCand)) {
      return { kind: 'exact_normalized', score: 0.97 };
    }
  }

  const compactExc = compactMathAlphaNum(excerpt);
  const compactCand = compactMathAlphaNum(candidateText);
  if (compactExc.length >= 8 && compactCand.includes(compactExc)) {
    return { kind: 'exact_normalized', score: 0.96 };
  }

  // Check substantive token containment & sequential trigram overlap
  const excTokens = extractSubstantiveTokens(excerpt);
  if (excTokens.length === 0) {
    return { kind: 'no_match', score: 0 };
  }

  const candTokensList = normCand.split(' ').filter(Boolean);
  const candSet = new Set(candTokensList);
  const matchedCount = excTokens.filter((t) => candSet.has(t)).length;
  const tokenCoverage = matchedCount / excTokens.length;

  // Ordered bigrams boost confidence toward fuzzy quote vs mere shared topic keywords
  const excWords = normExc.split(' ').filter(Boolean);
  let bigramHits = 0;
  let totalBigrams = Math.max(0, excWords.length - 1);
  if (totalBigrams > 0) {
    for (let i = 0; i < excWords.length - 1; i++) {
      const bi = `${excWords[i]} ${excWords[i + 1]}`;
      if (normCand.includes(bi)) bigramHits++;
    }
  }
  const bigramRatio = totalBigrams > 0 ? bigramHits / totalBigrams : 0;

  if (tokenCoverage >= 0.8 && (bigramRatio >= 0.45 || excTokens.length <= 3)) {
    return { kind: 'fuzzy_quote', score: Math.min(0.92, 0.72 + tokenCoverage * 0.2) };
  }
  if (tokenCoverage >= 0.45 && matchedCount >= 2) {
    return { kind: 'paraphrase_support', score: Math.min(0.74, 0.35 + tokenCoverage * 0.35) };
  }
  return { kind: 'no_match', score: tokenCoverage * 0.3 };
}

/**
 * Deterministic evidence verifier.
 * An LLM statement (`verified: true` / `verificationStatus: 'verified'`) is NEVER trusted blindly.
 */
export function verifyEvidenceItemAgainstMaterials(
  ev: Partial<KnowledgeEvidence>,
  materials?: MaterialItem[]
): DeterministicEvidenceCheckResult {
  const evMethod =
    ev.extractionMethod === 'synthetic_fallback'
      ? 'synthetic_fallback'
      : ev.extractionMethod === 'inferred'
      ? 'inferred'
      : 'direct';

  // Rule 1: Synthetic fallback is never verified and cannot assert source pages
  if (evMethod === 'synthetic_fallback') {
    return {
      verificationStatus: 'generated',
      verified: false,
      evidenceRole: 'synthetic_summary',
      verificationMethod: 'synthetic',
      verificationNote: 'Bukti cadangan sintetis tidak dihitung sebagai kutipan sumber terverifikasi.',
      matchScore: 0.4,
      confidenceCap: 0.6,
      stripSourcePageNumber: true,
    };
  }

  // Rule 2: Inferred claims remain inferred (never upgraded to verified by AI self-report)
  if (evMethod === 'inferred') {
    return {
      verificationStatus: ev.verificationStatus === 'unresolved' ? 'unresolved' : 'inferred',
      verified: false,
      evidenceRole: 'inferred_claim',
      verificationMethod: 'unverified_model_claim',
      verificationNote: 'Relasi/klaim inferensi AI ditandai sebagai inferred dan tidak diklaim terverifikasi langsung.',
      matchScore: 0.5,
      confidenceCap: 0.8,
    };
  }

  const mats = Array.isArray(materials) ? materials : [];
  if (mats.length === 0) {
    // No raw materials passed -> cannot deterministically verify AI self-assertions
    return {
      verificationStatus: ev.verificationStatus === 'unresolved' ? 'unresolved' : 'unverified',
      verified: false,
      evidenceRole: ev.evidenceType === 'paraphrased_summary' ? 'paraphrase_support' : 'unresolved',
      verificationMethod: 'unverified_model_claim',
      verificationNote: 'Teks sumber asli tidak tersedia saat validasi sehingga klaim tidak dapat diverifikasi secara deterministik.',
      matchScore: 0,
      confidenceCap: 0.72,
    };
  }

  const targetMat = ev.sourceMaterialId
    ? mats.find((m) => m.id === ev.sourceMaterialId)
    : mats.length === 1
    ? mats[0]
    : undefined;

  if (ev.sourceMaterialId && !targetMat) {
    return {
      verificationStatus: 'unresolved',
      verified: false,
      evidenceRole: 'unresolved',
      verificationMethod: 'deterministic_page_mismatch',
      verificationNote: `sourceMaterialId "${ev.sourceMaterialId}" tidak ditemukan di materi Study Set.`,
      matchScore: 0,
      confidenceCap: 0.45,
    };
  }

  const candidateMats = targetMat ? [targetMat] : mats;
  const claimedPage =
    typeof ev.sourcePageNumber === 'number' && Number.isFinite(ev.sourcePageNumber) && ev.sourcePageNumber >= 1
      ? Math.round(ev.sourcePageNumber)
      : undefined;

  // Validate claimed page bounds when material page metadata exists
  if (claimedPage !== undefined && targetMat) {
    const bounds = getKnownMaterialPageBounds(targetMat);
    const exceedsMax = bounds.maxKnownPage !== null && claimedPage > bounds.maxKnownPage;
    const missingExplicit =
      bounds.explicitPageNumbers.size > 0 && !bounds.explicitPageNumbers.has(claimedPage);
    if (exceedsMax || missingExplicit) {
      return {
        verificationStatus: 'unresolved',
        verified: false,
        evidenceRole: 'unresolved',
        verificationMethod: 'deterministic_page_mismatch',
        verificationNote: `Halaman sumber Hal. ${claimedPage} tidak valid/tidak ditemukan pada "${targetMat.title}".`,
        matchScore: 0,
        confidenceCap: 0.45,
      };
    }
  }

  const explicitQuote = (ev.quotedText || ev.sourceExcerpt || '').trim();
  const textToCheck = explicitQuote || (ev.content || '').trim();
  if (!textToCheck) {
    return {
      verificationStatus: 'unverified',
      verified: false,
      evidenceRole: 'unresolved',
      verificationMethod: 'none',
      verificationNote: 'Tidak ada kutipan atau isi klaim untuk diverifikasi.',
      matchScore: 0,
      confidenceCap: 0.5,
    };
  }

  // Evaluate against claimed page first if present, otherwise across all pages of candidateMats
  let bestKind: 'exact_normalized' | 'fuzzy_quote' | 'paraphrase_support' | 'no_match' = 'no_match';
  let bestScore = 0;
  let bestPage: number | undefined;
  let matchedExplicitPage = false;

  for (const mat of candidateMats) {
    const pages = extractMaterialPages(mat);
    const targetPages =
      claimedPage !== undefined
        ? pages.filter((p) => p.pageNumber === claimedPage)
        : pages;

    const searchPool = targetPages.length > 0 ? targetPages : pages;
    for (const pg of searchPool) {
      const m = matchExcerptAgainstText(textToCheck, pg.primaryText || pg.combinedText);
      if (m.score > bestScore) {
        bestScore = m.score;
        bestKind = m.kind;
        bestPage = pg.hasExplicitPageMarker ? pg.pageNumber : undefined;
        matchedExplicitPage = claimedPage !== undefined && pg.pageNumber === claimedPage && pg.hasExplicitPageMarker;
      }
    }

    // Fallback check against full raw content when page slicing didn't catch boundary text
    if ((bestKind === 'no_match' || bestKind === 'paraphrase_support') && claimedPage === undefined) {
      const fullMatch = matchExcerptAgainstText(textToCheck, mat.content || '');
      if (fullMatch.score > bestScore) {
        bestScore = fullMatch.score;
        bestKind = fullMatch.kind;
      }
    }
  }

  // If explicit quote was provided, it MUST meet quote threshold (exact_normalized or fuzzy_quote)
  if (explicitQuote) {
    if (bestKind === 'exact_normalized' || bestKind === 'fuzzy_quote') {
      return {
        verificationStatus: 'verified',
        verified: true,
        evidenceRole: 'direct_quote',
        verificationMethod: 'deterministic_text_match',
        verifiedAgainstPage: matchedExplicitPage ? claimedPage : bestPage,
        verificationNote:
          bestKind === 'exact_normalized'
            ? `Kutipan terverifikasi deterministik${bestPage ? ` di Hal. ${bestPage}` : ''}.`
            : `Kutipan cocok kuat secara tekstual${bestPage ? ` di Hal. ${bestPage}` : ''}.`,
        matchScore: bestScore,
      };
    }

    if (bestKind === 'paraphrase_support') {
      return {
        verificationStatus: 'unverified',
        verified: false,
        evidenceRole: 'paraphrase_support',
        verificationMethod: 'deterministic_page_mismatch',
        verificationNote: claimedPage
          ? `Teks pada Hal. ${claimedPage} hanya mendukung secara parafrase; kutipan verbatim tidak ditemukan persis.`
          : 'Isi didukung secara parafrase, namun kutipan eksplisit tidak ditemukan persis di teks sumber.',
        matchScore: bestScore,
        confidenceCap: 0.72,
      };
    }

    // Explicit quote not found in claimed source -> reject/unresolved!
    return {
      verificationStatus: 'unresolved',
      verified: false,
      evidenceRole: 'unresolved',
      verificationMethod: 'deterministic_page_mismatch',
      verificationNote: claimedPage
        ? `Kutipan "${explicitQuote.slice(0, 60)}..." tidak ditemukan di Hal. ${claimedPage} maupun isi materi.`
        : `Kutipan "${explicitQuote.slice(0, 60)}..." tidak ditemukan di teks materi asli.`,
      matchScore: bestScore,
      confidenceCap: 0.45,
    };
  }

  // No explicit quote provided: only content claim exists
  if (bestKind === 'exact_normalized' || bestKind === 'fuzzy_quote') {
    return {
      verificationStatus: 'verified',
      verified: true,
      evidenceRole: 'direct_quote',
      verificationMethod: 'deterministic_text_match',
      verifiedAgainstPage: matchedExplicitPage ? claimedPage : bestPage,
      verificationNote: `Pernyataan bukti ditemukan persis dalam teks sumber${bestPage ? ` (Hal. ${bestPage})` : ''}.`,
      matchScore: bestScore,
    };
  }

  if (bestKind === 'paraphrase_support') {
    return {
      verificationStatus: 'unverified',
      verified: false,
      evidenceRole: 'paraphrase_support',
      verificationMethod: 'unverified_model_claim',
      verificationNote: 'Bukti berupa parafrase konseptual yang selaras dengan materi namun belum berupa kutipan terverifikasi.',
      matchScore: bestScore,
      confidenceCap: 0.72,
    };
  }

  return {
    verificationStatus: 'unverified',
    verified: false,
    evidenceRole: 'unresolved',
    verificationMethod: 'unverified_model_claim',
    verificationNote: 'Klaim belum dapat dicocokkan ke kutipan eksplisit pada sumber materi.',
    matchScore: bestScore,
    confidenceCap: 0.55,
  };
}

import { GroundingRequest, MaterialItem, StudySet } from '../types';
import {
  extractMaterialPages,
  getKnownMaterialPageBounds,
  matchExcerptAgainstText,
} from './evidenceVerification';

export interface ResolvedGroundingTarget {
  material: MaterialItem | null;
  pageNumber?: number;
  displayFallbackPage: number;
  excerpt: string;
  highlightKeywords: string[];
  groundingTier:
    | 'explicit_page_verified'
    | 'explicit_page_unverified'
    | 'excerpt_page_matched'
    | 'document_only'
    | 'unresolved';
  confidence: 'explicit' | 'matched' | 'inferred' | 'fallback' | 'unresolved';
  verificationNote?: string;
}

const STOPWORDS = new Set([
  'yang', 'dan', 'atau', 'dari', 'pada', 'untuk', 'dengan', 'dalam', 'adalah',
  'yaitu', 'sebagai', 'oleh', 'karena', 'jika', 'maka', 'akan', 'tidak',
  'bukan', 'harus', 'dapat', 'bisa', 'saat', 'ketika', 'sebelum', 'sesudah',
  'antara', 'tersebut', 'berikut', 'manakah', 'apakah', 'mengapa', 'bagaimana',
  'berapa', 'sebutkan', 'jelaskan', 'pernyataan', 'benar', 'salah', 'paling',
  'tepat', 'kecuali', 'berdasarkan', 'langkah', 'soal', 'jawaban', 'opsi',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was',
  'were', 'what', 'which', 'when', 'where', 'why', 'how', 'most', 'true',
  'false', 'except', 'following', 'statement', 'correct', 'answer', 'because',
  'about', 'does', 'have', 'been', 'being', 'will', 'would', 'could', 'should',
]);

export function extractGroundingKeywords(text: string, maxKeywords = 8): string[] {
  const cleaned = text
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$]*\$/g, ' ')
    .replace(/==|[*_`#[\](){}<>.,!?;:"'\\/]/g, ' ')
    .toLowerCase();

  const counts = new Map<string, number>();
  for (const rawWord of cleaned.split(/\s+/)) {
    const word = rawWord.trim();
    if (word.length < 4 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, maxKeywords)
    .map(([w]) => w);
}

function findBestSentenceExcerpt(blockText: string, keywords: string[]): string {
  const cleanText = blockText.replace(/==/g, '').replace(/\s+/g, ' ').trim();
  if (!cleanText) return '';
  if (keywords.length === 0) return cleanText.slice(0, 240);

  const sentences = cleanText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);

  if (sentences.length === 0) return cleanText.slice(0, 240);

  let bestSentence = sentences[0];
  let bestScore = -1;
  for (const s of sentences) {
    const lower = s.toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) score += kw.length >= 7 ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestSentence = s;
    }
  }
  return bestSentence.slice(0, 280);
}

function isValidPageForMaterial(mat: MaterialItem, pageNumber: number): boolean {
  if (!Number.isFinite(pageNumber) || pageNumber < 1) return false;
  const bounds = getKnownMaterialPageBounds(mat);
  if (bounds.maxKnownPage !== null && pageNumber > bounds.maxKnownPage) {
    return false;
  }
  if (bounds.explicitPageNumbers.size > 0 && !bounds.explicitPageNumbers.has(pageNumber)) {
    return false;
  }
  return true;
}

export function resolveSourceGrounding(
  studySet: StudySet,
  request: GroundingRequest
): ResolvedGroundingTarget {
  const materials = studySet.materials || [];
  const keywords = Array.from(
    new Set([
      ...(request.keywords || []).map((k) => k.toLowerCase().trim()).filter((k) => k.length >= 3),
      ...extractGroundingKeywords(`${request.title} ${request.queryText} ${request.sourceExcerpt || ''}`),
    ])
  ).slice(0, 10);

  if (materials.length === 0) {
    return {
      material: null,
      pageNumber: undefined,
      displayFallbackPage: 1,
      excerpt: request.sourceExcerpt || '',
      highlightKeywords: keywords,
      groundingTier: 'unresolved',
      confidence: 'unresolved',
      verificationNote: 'Tidak ada materi sumber yang tersedia di Study Set.',
    };
  }

  const explicitMat = request.sourceMaterialId
    ? materials.find((m) => m.id === request.sourceMaterialId) || null
    : null;

  const hasExplicitPage =
    typeof request.sourcePageNumber === 'number' &&
    Number.isFinite(request.sourcePageNumber) &&
    request.sourcePageNumber >= 1;
  const requestedPage = hasExplicitPage ? Math.round(request.sourcePageNumber!) : undefined;

  // 1. Explicit material + explicit page check (strictly validated; NEVER silently fabricate page 1)
  if (explicitMat && requestedPage !== undefined) {
    const pageValid = isValidPageForMaterial(explicitMat, requestedPage);
    if (pageValid) {
      const pages = extractMaterialPages(explicitMat);
      const matchedPage = pages.find((p) => p.pageNumber === requestedPage);
      const pageText = matchedPage?.combinedText || explicitMat.content || '';
      const excerptCandidate = (request.sourceExcerpt || '').trim();
      const excerptCheck = excerptCandidate
        ? matchExcerptAgainstText(excerptCandidate, pageText)
        : null;
      const isVerified = Boolean(
        !excerptCandidate ||
          excerptCheck?.kind === 'exact_normalized' ||
          excerptCheck?.kind === 'fuzzy_quote' ||
          (matchedPage && keywords.some((kw) => pageText.toLowerCase().includes(kw)))
      );

      const excerpt =
        excerptCandidate || findBestSentenceExcerpt(pageText, keywords);

      return {
        material: explicitMat,
        pageNumber: requestedPage,
        displayFallbackPage: requestedPage,
        excerpt,
        highlightKeywords: keywords,
        groundingTier: isVerified ? 'explicit_page_verified' : 'explicit_page_unverified',
        confidence: isVerified ? 'explicit' : 'inferred',
        verificationNote: isVerified
          ? `Terverifikasi ke dokumen "${explicitMat.title}" Hal. ${requestedPage}.`
          : `Halaman ${requestedPage} valid pada "${explicitMat.title}", namun kutipan tidak cocok verbatim.`,
      };
    }
  }

  // 2. Excerpt / keyword search across explicitMat (if present) or all materials
  const searchMaterials = explicitMat ? [explicitMat] : materials;
  let bestMatch: {
    material: MaterialItem;
    pageNumber?: number;
    hasExplicitMarker: boolean;
    excerpt: string;
    score: number;
    excerptKind: 'exact_normalized' | 'fuzzy_quote' | 'paraphrase_support' | 'no_match';
  } | null = null;

  for (const mat of searchMaterials) {
    const pages = extractMaterialPages(mat);
    const nativeBonus = mat.hasNativeBinary ? 0.15 : 0;

    for (const pg of pages) {
      const hay = `${pg.primaryText}\n${pg.supplementaryText}`.toLowerCase();
      let score = nativeBonus;
      let excerptKind: 'exact_normalized' | 'fuzzy_quote' | 'paraphrase_support' | 'no_match' =
        'no_match';

      if (request.sourceExcerpt?.trim()) {
        const m = matchExcerptAgainstText(request.sourceExcerpt, pg.combinedText);
        excerptKind = m.kind;
        if (m.kind === 'exact_normalized') score += 16;
        else if (m.kind === 'fuzzy_quote') score += 12;
        else if (m.kind === 'paraphrase_support') score += 6;
      }

      if (requestedPage !== undefined && pg.pageNumber === requestedPage && pg.hasExplicitPageMarker) {
        score += 4;
      }

      let kwHits = 0;
      for (const kw of keywords) {
        if (hay.includes(kw)) {
          score += kw.length >= 7 ? 2 : 1;
          kwHits++;
        }
      }

      if (!bestMatch || score > bestMatch.score) {
        bestMatch = {
          material: mat,
          pageNumber: pg.hasExplicitPageMarker ? pg.pageNumber : undefined,
          hasExplicitMarker: pg.hasExplicitPageMarker,
          excerpt:
            request.sourceExcerpt?.trim() ||
            (kwHits > 0 ? findBestSentenceExcerpt(pg.combinedText, keywords) : findBestSentenceExcerpt(pg.combinedText, [])),
          score,
          excerptKind,
        };
      }
    }
  }

  // Only claim 'matched' with an actual pageNumber if an explicit page marker exists and match is genuine
  if (bestMatch && bestMatch.score >= 3) {
    const hasSpecificPage = typeof bestMatch.pageNumber === 'number' && bestMatch.pageNumber >= 1;
    if (
      hasSpecificPage &&
      (bestMatch.excerptKind === 'exact_normalized' ||
        bestMatch.excerptKind === 'fuzzy_quote' ||
        bestMatch.score >= 5)
    ) {
      return {
        material: bestMatch.material,
        pageNumber: bestMatch.pageNumber,
        displayFallbackPage: bestMatch.pageNumber!,
        excerpt: bestMatch.excerpt,
        highlightKeywords: keywords,
        groundingTier: 'excerpt_page_matched',
        confidence: 'matched',
        verificationNote: `Cocok ke "${bestMatch.material.title}" Hal. ${bestMatch.pageNumber}.`,
      };
    }

    return {
      material: bestMatch.material,
      pageNumber: bestMatch.pageNumber,
      displayFallbackPage: bestMatch.pageNumber || 1,
      excerpt: bestMatch.excerpt,
      highlightKeywords: keywords,
      groundingTier: explicitMat || bestMatch.pageNumber === undefined ? 'document_only' : 'explicit_page_unverified',
      confidence: explicitMat ? 'matched' : 'inferred',
      verificationNote: hasSpecificPage
        ? `Ditemukan relevansi lemah/parafrase pada "${bestMatch.material.title}" sekitar Hal. ${bestMatch.pageNumber}.`
        : `Terhubung ke dokumen "${bestMatch.material.title}" (halaman tidak spesifik).`,
    };
  }

  // 3. Document-only link (explicitMat existed without valid page or match) vs unresolved
  if (explicitMat) {
    return {
      material: explicitMat,
      pageNumber: undefined,
      displayFallbackPage: 1,
      excerpt:
        request.sourceExcerpt ||
        findBestSentenceExcerpt(explicitMat.content, keywords),
      highlightKeywords: keywords,
      groundingTier: 'document_only',
      confidence: 'inferred',
      verificationNote: requestedPage
        ? `Halaman ${requestedPage} tidak ditemukan pada "${explicitMat.title}"; menampilkan dokumen terkait tanpa halaman spesifik.`
        : `Terhubung ke dokumen "${explicitMat.title}" tanpa penanda halaman spesifik.`,
    };
  }

  const firstMat = materials.find((m) => m.hasNativeBinary) || materials[0] || null;
  return {
    material: firstMat,
    pageNumber: undefined,
    displayFallbackPage: 1,
    excerpt: request.sourceExcerpt || '',
    highlightKeywords: keywords,
    groundingTier: 'unresolved',
    confidence: 'unresolved',
    verificationNote: 'Sumber halaman/kutipan spesifik tidak dapat diverifikasi secara deterministik.',
  };
}

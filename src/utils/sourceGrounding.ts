import { GroundingRequest, MaterialItem, StudySet } from '../types';

export interface ResolvedGroundingTarget {
  material: MaterialItem | null;
  pageNumber: number;
  excerpt: string;
  highlightKeywords: string[];
  confidence: 'explicit' | 'matched' | 'fallback';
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

function splitContentIntoPageSections(content: string): Array<{ pageNumber: number; text: string }> {
  const markers = Array.from(
    content.matchAll(/===\s*HALAMAN\s+(\d+)[^=]*===/gi)
  );
  if (markers.length === 0) {
    return [{ pageNumber: 1, text: content }];
  }

  const sections: Array<{ pageNumber: number; text: string }> = [];
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    const startIdx = (m.index ?? 0) + m[0].length;
    const endIdx = i + 1 < markers.length ? (markers[i + 1].index ?? content.length) : content.length;
    const pageNum = Number(m[1]) || i + 1;
    sections.push({
      pageNumber: pageNum,
      text: content.slice(startIdx, endIdx).trim(),
    });
  }
  return sections;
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
      pageNumber: 1,
      excerpt: request.sourceExcerpt || '',
      highlightKeywords: keywords,
      confidence: 'fallback',
    };
  }

  // 1. Explicit grounding match (e.g., AI recorded sourceMaterialId or sourcePageNumber)
  if (request.sourceMaterialId) {
    const explicitMat = materials.find((m) => m.id === request.sourceMaterialId);
    if (explicitMat) {
      const pageNum = Math.max(1, request.sourcePageNumber || 1);
      const matchedPage = explicitMat.pageNotes?.find((p) => p.pageNumber === pageNum);
      const excerpt =
        request.sourceExcerpt ||
        (matchedPage
          ? findBestSentenceExcerpt(
              `${matchedPage.rawText} ${matchedPage.aiSummaryNote}`,
              keywords
            )
          : findBestSentenceExcerpt(explicitMat.content, keywords));

      return {
        material: explicitMat,
        pageNumber: pageNum,
        excerpt,
        highlightKeywords: keywords,
        confidence: 'explicit',
      };
    }
  }

  // 2. Score every page across all materials
  let bestScore = -1;
  let bestTarget: ResolvedGroundingTarget | null = null;

  for (const mat of materials) {
    // Prefer PDF/native binary materials slightly when scores tie
    const nativeBonus = mat.hasNativeBinary ? 0.25 : 0;

    if (mat.pageNotes && mat.pageNotes.length > 0) {
      for (const pn of mat.pageNotes) {
        const haystack = `${pn.rawText || ''} ${pn.aiSummaryNote || ''} ${pn.scribbleTranscript || ''}`.toLowerCase();
        let score = nativeBonus;

        if (request.sourceExcerpt && haystack.includes(request.sourceExcerpt.toLowerCase().slice(0, 48))) {
          score += 12;
        }
        if (request.sourcePageNumber && pn.pageNumber === request.sourcePageNumber) {
          score += 5;
        }
        for (const kw of keywords) {
          if (haystack.includes(kw)) {
            score += kw.length >= 7 ? 2 : 1;
          }
        }

        if (score > bestScore) {
          bestScore = score;
          bestTarget = {
            material: mat,
            pageNumber: pn.pageNumber,
            excerpt:
              request.sourceExcerpt ||
              findBestSentenceExcerpt(`${pn.rawText}\n${pn.aiSummaryNote}`, keywords),
            highlightKeywords: keywords,
            confidence: score >= 2 ? 'matched' : 'fallback',
          };
        }
      }
    } else {
      const sections = splitContentIntoPageSections(mat.content || '');
      for (const sec of sections) {
        const haystack = sec.text.toLowerCase();
        let score = nativeBonus;
        if (request.sourceExcerpt && haystack.includes(request.sourceExcerpt.toLowerCase().slice(0, 48))) {
          score += 12;
        }
        if (request.sourcePageNumber && sec.pageNumber === request.sourcePageNumber) {
          score += 5;
        }
        for (const kw of keywords) {
          if (haystack.includes(kw)) {
            score += kw.length >= 7 ? 2 : 1;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestTarget = {
            material: mat,
            pageNumber: sec.pageNumber,
            excerpt: request.sourceExcerpt || findBestSentenceExcerpt(sec.text, keywords),
            highlightKeywords: keywords,
            confidence: score >= 2 ? 'matched' : 'fallback',
          };
        }
      }
    }
  }

  if (bestTarget) return bestTarget;

  const firstMat = materials.find((m) => m.hasNativeBinary) || materials[0];
  return {
    material: firstMat,
    pageNumber: Math.max(1, request.sourcePageNumber || 1),
    excerpt: request.sourceExcerpt || findBestSentenceExcerpt(firstMat.content, keywords),
    highlightKeywords: keywords,
    confidence: 'fallback',
  };
}

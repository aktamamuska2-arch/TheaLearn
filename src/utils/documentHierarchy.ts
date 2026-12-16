import { ScannedPageNote, StudySet } from '../types';
import {
  formatSourceLabelForPrompt,
  isLowSubstanceMetaPage,
  stripAdminMetadataLines,
  stripRepeatedRunningHeadersFooters,
} from './substanceFilter';

export interface DocumentChapterOutline {
  id: string;
  title: string;
  pageStart: number;
  pageEnd: number;
  summary: string;
  keyTerms: string[];
}

export interface ParentBlock {
  id: string;
  materialId: string;
  materialTitle: string;
  chapterTitle?: string;
  pageNumber: number;
  content: string;
  charCount: number;
  isVisionSummary?: boolean;
}

export interface ChildChunk {
  id: string;
  parentId: string;
  materialId: string;
  materialTitle: string;
  pageNumber: number;
  chapterTitle?: string;
  breadcrumb: string;
  text: string;
  keywords: string[];
}

export interface DocumentMap {
  materialId: string;
  materialTitle: string;
  totalPages: number;
  totalChars: number;
  outlines: DocumentChapterOutline[];
  globalSummary: string;
  detectedTopics: string[];
}

export interface DocumentHierarchy {
  docMap: DocumentMap;
  parentBlocks: ParentBlock[];
  childChunks: ChildChunk[];
}

const HIERARCHY_DB_NAME = 'thealearn_hierarchy_store_v1';
const HIERARCHY_STORE = 'document_hierarchies';

function openHierarchyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia.'));
      return;
    }
    const req = indexedDB.open(HIERARCHY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HIERARCHY_STORE)) {
        db.createObjectStore(HIERARCHY_STORE, { keyPath: 'materialId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB hierarki.'));
  });
}

// In-memory cache for fast lookups
const hierarchyMemoryCache = new Map<string, DocumentHierarchy>();

export async function saveDocumentHierarchy(hierarchy: DocumentHierarchy): Promise<void> {
  hierarchyMemoryCache.set(hierarchy.docMap.materialId, hierarchy);
  try {
    const db = await openHierarchyDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HIERARCHY_STORE, 'readwrite');
      const store = tx.objectStore(HIERARCHY_STORE);
      store.put({
        materialId: hierarchy.docMap.materialId,
        docMap: hierarchy.docMap,
        parentBlocks: hierarchy.parentBlocks,
        childChunks: hierarchy.childChunks,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch (err) {
    console.warn('Gagal menyimpan document hierarchy ke IndexedDB:', err);
  }
}

export async function getDocumentHierarchy(materialId: string): Promise<DocumentHierarchy | null> {
  const cached = hierarchyMemoryCache.get(materialId);
  if (cached) return cached;

  try {
    const db = await openHierarchyDb();
    const result = await new Promise<DocumentHierarchy | null>((resolve) => {
      const tx = db.transaction(HIERARCHY_STORE, 'readonly');
      const store = tx.objectStore(HIERARCHY_STORE);
      const req = store.get(materialId);
      req.onsuccess = () => {
        const val = req.result as DocumentHierarchy | undefined;
        resolve(val || null);
      };
      req.onerror = () => resolve(null);
    });
    db.close();
    if (result) {
      hierarchyMemoryCache.set(materialId, result);
    }
    return result;
  } catch {
    return null;
  }
}

function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'dan', 'atau', 'yang', 'untuk', 'pada', 'dengan', 'adalah', 'sebagai', 'dalam', 'dari',
    'the', 'and', 'or', 'for', 'with', 'that', 'this', 'from', 'into', 'which', 'about',
  ]);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  const freq = new Map<string, number>();
  for (const w of words) {
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([w]) => w);
}

/**
 * Builds a hierarchical structure (Global Map -> Parent Page Blocks -> Searchable Child Chunks)
 * from extracted document content or page notes.
 */
export function buildDocumentHierarchy(
  materialId: string,
  materialTitle: string,
  content: string,
  pageNotes?: ScannedPageNote[]
): DocumentHierarchy {
  const parentBlocks: ParentBlock[] = [];
  const childChunks: ChildChunk[] = [];
  const outlines: DocumentChapterOutline[] = [];
  const detectedTopicsSet = new Set<string>();

  // Check if content has page split markers like "=== HALAMAN X"
  const pageRegex = /(?:^|\n)(?:===+\s*(?:HALAMAN|PAGE)\s+(\d+)[^\n]*===+|---\s*(?:HALAMAN|PAGE)\s+(\d+)\s*---)/gi;
  const matches: Array<{ index: number; pageNumber: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = pageRegex.exec(content)) !== null) {
    const pageNum = parseInt(match[1] || match[2] || '1', 10);
    matches.push({ index: match.index, pageNumber: pageNum });
  }

  let rawPages: Array<{ pageNumber: number; text: string }> = [];

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const nextIndex = i + 1 < matches.length ? matches[i + 1].index : content.length;
      const pageText = content.slice(cur.index, nextIndex).trim();
      if (pageText) {
        rawPages.push({ pageNumber: cur.pageNumber, text: pageText });
      }
    }
  } else if (pageNotes && pageNotes.length > 0) {
    rawPages = pageNotes.map((pn) => ({
      pageNumber: pn.pageNumber,
      text: [pn.aiSummaryNote, pn.scribbleTranscript, pn.rawText].filter(Boolean).join('\n\n'),
    }));
  } else {
    // Arbitrary length chunking per ~2,500 characters as logical pages
    const chunkSize = 2500;
    let pageNum = 1;
    for (let offset = 0; offset < content.length; offset += chunkSize) {
      rawPages.push({
        pageNumber: pageNum++,
        text: content.slice(offset, offset + chunkSize).trim(),
      });
    }
  }

  if (rawPages.length === 0) {
    rawPages.push({ pageNumber: 1, text: content });
  }

  let currentChapter = 'Pengantar & Fondasi';
  let chapterStartPage = rawPages[0].pageNumber;

  for (const page of rawPages) {
    // Detect chapter headings e.g. "BAB 1: ...", "CHAPTER 2 ...", "## Subjek ..."
    const chapterMatch = page.text.match(
      /(?:^|\n)(?:#{1,3}\s+|BAB\s+\d+[:\s]+|CHAPTER\s+\d+[:\s]+|BAGIAN\s+\d+[:\s]+)([^\n]{4,80})/i
    );
    if (chapterMatch && chapterMatch[1]) {
      const detected = chapterMatch[1].trim();
      if (detected !== currentChapter) {
        outlines.push({
          id: `ch-${outlines.length + 1}`,
          title: currentChapter,
          pageStart: chapterStartPage,
          pageEnd: Math.max(chapterStartPage, page.pageNumber - 1),
          summary: `Membahas konsep ${currentChapter}`,
          keyTerms: extractKeywords(page.text).slice(0, 5),
        });
        currentChapter = detected;
        chapterStartPage = page.pageNumber;
        detectedTopicsSet.add(detected);
      }
    }

    const parentId = `pb-${materialId}-${page.pageNumber}`;
    parentBlocks.push({
      id: parentId,
      materialId,
      materialTitle,
      chapterTitle: currentChapter,
      pageNumber: page.pageNumber,
      content: page.text,
      charCount: page.text.length,
    });

    // Create child chunks for fine-grained retrieval
    const childSize = 1200;
    const overlap = 200;
    let childIndex = 0;

    for (let offset = 0; offset < page.text.length; offset += childSize - overlap) {
      const slice = page.text.slice(offset, offset + childSize).trim();
      if (!slice) continue;

      const breadcrumb = `[${materialTitle} · Bab: ${currentChapter} · Hal. ${page.pageNumber}]`;
      childChunks.push({
        id: `cc-${materialId}-${page.pageNumber}-${childIndex++}`,
        parentId,
        materialId,
        materialTitle,
        pageNumber: page.pageNumber,
        chapterTitle: currentChapter,
        breadcrumb,
        text: slice,
        keywords: extractKeywords(slice),
      });
    }
  }

  // Finalize last outline
  outlines.push({
    id: `ch-${outlines.length + 1}`,
    title: currentChapter,
    pageStart: chapterStartPage,
    pageEnd: rawPages[rawPages.length - 1].pageNumber,
    summary: `Membahas topik lanjutan ${currentChapter}`,
    keyTerms: extractKeywords(rawPages[rawPages.length - 1].text).slice(0, 5),
  });

  const docMap: DocumentMap = {
    materialId,
    materialTitle,
    totalPages: rawPages.length,
    totalChars: content.length,
    outlines,
    globalSummary: `Dokumen "${materialTitle}" (${rawPages.length} halaman) memuat ${outlines.length} bagian utama: ${outlines.map((o) => o.title).join(', ')}.`,
    detectedTopics: Array.from(detectedTopicsSet),
  };

  return { docMap, parentBlocks, childChunks };
}

/**
 * Score a child chunk's relevance to a list of query terms (BM25-style keyword matching).
 */
function scoreChunkRelevance(chunk: ChildChunk, queryTerms: string[]): number {
  if (queryTerms.length === 0) return 0;
  const chunkTextLower = chunk.text.toLowerCase();
  const breadcrumbLower = chunk.breadcrumb.toLowerCase();
  let score = 0;

  for (const term of queryTerms) {
    if (!term || term.length < 3) continue;
    const termLower = term.toLowerCase();

    // Direct breadcrumb / title match (high weight)
    if (breadcrumbLower.includes(termLower)) {
      score += 4.0;
    }

    // Exact phrase match in body
    if (chunkTextLower.includes(termLower)) {
      score += 2.0;
      // Frequency boost
      const occurrences = chunkTextLower.split(termLower).length - 1;
      score += Math.min(3, occurrences * 0.5);
    }

    // Keyword list match
    if (chunk.keywords.some((k) => k.includes(termLower) || termLower.includes(k))) {
      score += 1.5;
    }
  }

  return score;
}

export interface HierarchicalContextOptions {
  queryTerms?: string[];
  targetPageNumbers?: number[];
  targetChecklistLabels?: string[];
  maxTotalChars?: number;
  includeGlobalOutline?: boolean;
}

/**
 * Retrieve a rich hierarchical context with Lost-in-the-Middle defense:
 * Places the global outline and the highest-relevance evidence at the top and bottom,
 * with supporting context in the middle.
 */
export function buildHierarchicalContextForPrompt(
  studySet: StudySet,
  options: HierarchicalContextOptions = {}
): string {
  const {
    queryTerms = [],
    targetPageNumbers = [],
    targetChecklistLabels = [],
    maxTotalChars = 24000,
    includeGlobalOutline = true,
  } = options;

  if (!studySet.materials || studySet.materials.length === 0) {
    return [
      studySet.title ? `Judul Study Set: ${formatSourceLabelForPrompt(studySet.title)}` : '',
      studySet.promptTopic ? `Fokus Topik: ${studySet.promptTopic}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  // Combine query terms
  const allTerms = new Set<string>();
  for (const t of queryTerms) {
    for (const w of t.split(/[\s,;:/()[\]-]+/)) {
      if (w.length >= 3) allTerms.add(w.toLowerCase());
    }
  }
  for (const chk of targetChecklistLabels) {
    for (const w of chk.split(/[\s,;:/()[\]-]+/)) {
      if (w.length >= 3) allTerms.add(w.toLowerCase());
    }
  }
  if (studySet.promptTopic) {
    for (const w of studySet.promptTopic.split(/[\s,;:/()[\]-]+/)) {
      if (w.length >= 3) allTerms.add(w.toLowerCase());
    }
  }

  const termsList = Array.from(allTerms);

  // Collect or build hierarchies for all materials
  const allHierarchies: DocumentHierarchy[] = [];
  for (const m of studySet.materials) {
    let h = hierarchyMemoryCache.get(m.id);
    if (!h) {
      h = buildDocumentHierarchy(m.id, m.title, m.content, m.pageNotes);
      hierarchyMemoryCache.set(m.id, h);
    }
    allHierarchies.push(h);
  }

  // Compute non-destructive per-page substance cleanup (keeps raw cached hierarchy & source grounding intact)
  const cleanedByParentId = new Map<string, { cleaned: string; isMetaOnly: boolean }>();
  for (const h of allHierarchies) {
    const strippedPages = stripRepeatedRunningHeadersFooters(
      h.parentBlocks.map((p) => ({ pageNumber: p.pageNumber, text: p.content }))
    );
    const totalPages = h.parentBlocks.length;
    h.parentBlocks.forEach((p, idx) => {
      const pageText = strippedPages[idx]?.text ?? p.content;
      const res = stripAdminMetadataLines(pageText);
      const isBoundary = p.pageNumber <= 1 || p.pageNumber >= totalPages;
      const isMetaOnly =
        isLowSubstanceMetaPage(pageText, p.pageNumber, totalPages) ||
        (totalPages >= 2 &&
          isBoundary &&
          pageText.length < p.content.trim().length &&
          res.substantiveCharCount < 140);
      cleanedByParentId.set(p.id, {
        cleaned: res.substantiveCharCount > 0 ? res.cleaned : '',
        isMetaOnly,
      });
    });
  }

  // 1. Build Global Chapter Outline Header
  const outlineLines: string[] = [];
  if (includeGlobalOutline) {
    outlineLines.push('=== PETA BAB & STRUKTUR DOKUMEN GLOBAL ===');
    outlineLines.push(
      '(Rujukan lokasi internal saja — JANGAN jadikan nama dokumen, nama file, atau nomor halaman sebagai pertanyaan.)'
    );
    for (const h of allHierarchies) {
      outlineLines.push(
        `• Referensi: ${formatSourceLabelForPrompt(h.docMap.materialTitle)} (${h.docMap.totalPages} Halaman)`
      );
      for (const ch of h.docMap.outlines) {
        outlineLines.push(`  - ${ch.title} (Hal. ${ch.pageStart}–${ch.pageEnd})`);
      }
    }
    outlineLines.push('===========================================\n');
  }

  // 2. Score child chunks and gather top parent blocks
  interface ScoredParent {
    parent: ParentBlock;
    score: number;
    matchReasons: string[];
  }

  const parentScores = new Map<string, ScoredParent>();

  for (const h of allHierarchies) {
    for (const chunk of h.childChunks) {
      let score = scoreChunkRelevance(chunk, termsList);

      // Prioritize target page numbers if provided
      if (targetPageNumbers.length > 0 && targetPageNumbers.includes(chunk.pageNumber)) {
        score += 10.0;
      }

      if (score > 0 || targetPageNumbers.includes(chunk.pageNumber)) {
        const parentIdx = h.parentBlocks.findIndex((p) => p.id === chunk.parentId);
        if (parentIdx !== -1) {
          const parent = h.parentBlocks[parentIdx];
          const parentInfo = cleanedByParentId.get(parent.id);
          const isExplicitTarget = targetPageNumbers.includes(parent.pageNumber);
          const effectiveScore =
            parentInfo?.isMetaOnly && !isExplicitTarget ? score * 0.05 : score;
          const existing = parentScores.get(parent.id);
          if (!existing || existing.score < effectiveScore) {
            parentScores.set(parent.id, {
              parent,
              score: effectiveScore,
              matchReasons: [chunk.breadcrumb],
            });
          }

          // Neighbor expansion (page - 1 and page + 1) so multi-page proofs/examples remain intact
          for (const offset of [-1, 1]) {
            const neighbor = h.parentBlocks[parentIdx + offset];
            if (neighbor) {
              const neighborInfo = cleanedByParentId.get(neighbor.id);
              if (neighborInfo?.isMetaOnly && !targetPageNumbers.includes(neighbor.pageNumber)) {
                continue;
              }
              const neighborScore = Math.max(0.4, effectiveScore * 0.45);
              const existingNeighbor = parentScores.get(neighbor.id);
              if (!existingNeighbor || existingNeighbor.score < neighborScore) {
                parentScores.set(neighbor.id, {
                  parent: neighbor,
                  score: neighborScore,
                  matchReasons: ['Halaman tetangga'],
                });
              }
            }
          }
        }
      }
    }
  }

  // If no parent matched (e.g. empty search terms or global overview), sample uniformly across substantive pages
  if (parentScores.size === 0) {
    for (const h of allHierarchies) {
      const substantiveBlocks = h.parentBlocks.filter(
        (p) => !cleanedByParentId.get(p.id)?.isMetaOnly
      );
      const samplePool = substantiveBlocks.length > 0 ? substantiveBlocks : h.parentBlocks;
      const total = samplePool.length;
      if (total === 0) continue;
      const sampleCount = Math.min(total, 8);
      for (let i = 0; i < sampleCount; i++) {
        const idx =
          sampleCount === 1 ? 0 : Math.round((i * (total - 1)) / (sampleCount - 1));
        const p = samplePool[idx];
        if (p && !parentScores.has(p.id)) {
          parentScores.set(p.id, {
            parent: p,
            score: Math.max(0.5, 2.0 - i * 0.1),
            matchReasons: ['Sampel merata dokumen'],
          });
        }
      }
    }
  }

  // Sort matched parents by score descending
  const sortedParents = Array.from(parentScores.values()).sort((a, b) => b.score - a.score);
  const hasSubstantiveParent = sortedParents.some(
    (item) => !cleanedByParentId.get(item.parent.id)?.isMetaOnly
  );

  // Format parent blocks with clean internal reference headers
  const selectedBlocks: string[] = [];
  let currentChars = outlineLines.join('\n').length;

  for (const item of sortedParents) {
    const pageInfo = cleanedByParentId.get(item.parent.id);
    const isExplicitTarget = targetPageNumbers.includes(item.parent.pageNumber);
    if (hasSubstantiveParent && pageInfo?.isMetaOnly && !isExplicitTarget) {
      continue;
    }
    const bodyText = pageInfo?.cleaned || item.parent.content;
    const formatted = `[Kutipan Referensi: ${formatSourceLabelForPrompt(item.parent.materialTitle)} · Bab: ${item.parent.chapterTitle || '-'} · Hal. ${item.parent.pageNumber}]\n${bodyText}`;
    if (currentChars + formatted.length > maxTotalChars && selectedBlocks.length > 0) {
      break;
    }
    selectedBlocks.push(formatted);
    currentChars += formatted.length;
  }

  // 3. Lost-In-The-Middle Reordering:
  // Place #1 highest score at beginning, #2 at end, #3.. in middle
  let reorderedBlocks: string[] = [];
  if (selectedBlocks.length <= 2) {
    reorderedBlocks = selectedBlocks;
  } else {
    const topFirst = selectedBlocks[0];
    const topSecond = selectedBlocks[1];
    const middleItems = selectedBlocks.slice(2);
    reorderedBlocks = [topFirst, ...middleItems, topSecond];
  }

  return [outlineLines.join('\n'), ...reorderedBlocks].filter(Boolean).join('\n\n---\n\n');
}

export interface EvidenceAuditCandidate {
  question?: string;
  options?: string[];
  sourcePageNumber?: number;
  sourceMaterialId?: string;
  sourceExcerpt?: string;
  coveredChecklistLabels?: string[];
}

/**
 * Evidence-Bound retrieval specifically for Substance Critic (blind) and Arbitrator:
 * Pulls the exact sourcePageNumber (+ neighbor pages) and keyword-matched pages across ALL PDFs,
 * ensuring Critic #3 & Arbitrator #6 never audit against truncated first-6.5k chars.
 * Strictly reads stems/citations/labels only (never exposes answer keys).
 */
export function buildEvidenceBoundAuditContext(
  studySet: StudySet | undefined,
  candidates: EvidenceAuditCandidate[],
  fallbackContext: string,
  maxTotalChars = 22000
): string {
  if (!studySet || !studySet.materials || studySet.materials.length === 0) {
    return fallbackContext.slice(0, maxTotalChars);
  }

  const targetPageNumbers = new Set<number>();
  const queryTerms: string[] = [];
  const checklistLabels: string[] = [];

  for (const c of candidates) {
    if (typeof c.sourcePageNumber === 'number' && c.sourcePageNumber >= 1) {
      targetPageNumbers.add(c.sourcePageNumber);
    }
    if (c.sourceExcerpt) {
      queryTerms.push(c.sourceExcerpt);
    }
    if (c.question) {
      queryTerms.push(c.question.slice(0, 260));
    }
    if (Array.isArray(c.coveredChecklistLabels)) {
      checklistLabels.push(...c.coveredChecklistLabels);
    }
  }

  const retrieved = buildHierarchicalContextForPrompt(studySet, {
    queryTerms,
    targetPageNumbers: Array.from(targetPageNumbers),
    targetChecklistLabels: checklistLabels,
    maxTotalChars,
    includeGlobalOutline: true,
  });

  if (!retrieved.trim()) {
    return fallbackContext.slice(0, maxTotalChars);
  }
  return retrieved;
}

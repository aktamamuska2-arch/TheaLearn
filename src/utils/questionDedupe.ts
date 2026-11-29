import { QuestionItem } from '../types';
import { formatCorrectAnswerSummary } from './questionHelpers';

const STOP_WORDS = new Set([
  'yang', 'dan', 'atau', 'untuk', 'dengan', 'pada', 'dari', 'dalam', 'adalah',
  'yaitu', 'sebagai', 'oleh', 'akan', 'dapat', 'karena', 'agar', 'juga', 'ini',
  'itu', 'tersebut', 'tidak', 'lebih', 'saat', 'ketika', 'antara', 'sehingga',
  'manakah', 'berikut', 'pernyataan', 'konsep', 'tepat', 'berdasarkan', 'bagian',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was',
  'were', 'which', 'when', 'where', 'have', 'has', 'had', 'their', 'about',
  'following', 'statement', 'accurately', 'correct', 'based',
]);

function tokenizeNormalized(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/\[(?:cadangan lokal|local fallback)\]/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

export function computeQuestionSimilarity(a: string, b: string): number {
  const setA = tokenizeNormalized(a);
  const setB = tokenizeNormalized(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Filters out near-duplicate questions against existing questions and prior items in the batch.
 */
export function filterSemanticDuplicates(
  candidates: QuestionItem[],
  existingQuestions: QuestionItem[],
  similarityThreshold = 0.62
): { kept: QuestionItem[]; droppedCount: number } {
  const kept: QuestionItem[] = [];
  let droppedCount = 0;

  const buildSig = (q: QuestionItem) =>
    `${q.question || ''} ${formatCorrectAnswerSummary(q, 'id')}`;

  const anchorSignatures: string[] = existingQuestions.map(buildSig);

  for (const cand of candidates) {
    const sig = buildSig(cand);
    const isDuplicate = anchorSignatures.some(
      (anchor) => computeQuestionSimilarity(sig, anchor) >= similarityThreshold
    );
    if (isDuplicate) {
      droppedCount++;
    } else {
      kept.push(cand);
      anchorSignatures.push(sig);
    }
  }

  return { kept, droppedCount };
}

import { QuestionItem, UiLanguage } from '../types';

/**
 * Non-linear accelerating progress bar calculation:
 * - Each bar has `total = baseTarget (20) + remedialAdded` questions.
 * - First half (`0 .. total/2`): rises gently from 0% to 30%.
 *   So at exact halfway (`total / 2`), progress = 30%.
 * - Second half (`total/2 .. total`): accelerates from 30% to 100%.
 */
export function calculateBarPercent(
  completed: number,
  baseTarget = 20,
  remedialAdded = 0
): number {
  const total = Math.max(2, baseTarget + remedialAdded);
  const clamped = Math.max(0, Math.min(completed, total));
  if (clamped === 0) return 0;
  if (clamped >= total) return 100;

  const midpoint = total / 2;
  if (clamped <= midpoint) {
    return Math.round((clamped / midpoint) * 30);
  }

  const secondHalfSpan = total - midpoint;
  const ratio = (clamped - midpoint) / secondHalfSpan;
  return Math.min(100, Math.round(30 + ratio * 70));
}

/**
 * Offline / no-key fallback paraphrase builder so remedial re-queueing still works
 * even before the user supplies Coarena API keys.
 */
export function buildOfflineRemedialFallback(
  original: QuestionItem,
  uiLang: UiLanguage
): QuestionItem {
  const prefix =
    uiLang === 'id'
      ? '[Penguatan] Tinjau kembali konsep berikut: '
      : '[Reinforcement] Revisit this concept: ';

  // Permute options deterministically so visual position changes
  const indexed = original.options.map((opt, idx) => ({
    opt,
    isCorrect: idx === original.correctIndex,
  }));
  const rotated = [indexed[2], indexed[0], indexed[3], indexed[1]];
  const newCorrectIndex = rotated.findIndex((item) => item.isCorrect);

  return {
    ...original,
    id: `q-rem-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    question: original.question.startsWith('[') ? original.question : `${prefix}${original.question}`,
    options: [rotated[0].opt, rotated[1].opt, rotated[2].opt, rotated[3].opt],
    correctIndex: newCorrectIndex >= 0 ? newCorrectIndex : 0,
    userAnswerIndex: null,
    userRating: null,
    answeredAt: undefined,
    isRemedial: true,
    remedialOfId: original.id,
  };
}

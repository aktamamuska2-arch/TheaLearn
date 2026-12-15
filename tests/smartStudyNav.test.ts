import test from 'node:test';
import assert from 'node:assert/strict';
import { QuestionItem } from '../src/types';
import {
  buildQuizNavBarSlots,
  computeQuizNavStats,
  findNextPendingQuestionIndex,
  getQuestionStatus,
  isQuestionSkipped,
  resetQuestionAnswer,
} from '../src/utils/questionHelpers';

function makeQ(
  id: string,
  overrides: Partial<QuestionItem> = {}
): QuestionItem {
  return {
    id,
    question: `Soal ${id}`,
    options: ['A', 'B', 'C', 'D'],
    correctIndex: 0,
    explanationBullets: ['Penjelasan'],
    difficultyLikert: 3,
    activeIndicators: [],
    glossaryTerms: [],
    ...overrides,
  };
}

test('getQuestionStatus classifies correct, wrong, skipped, and unanswered accurately', () => {
  const qCorrect = makeQ('q1', { userAnswerIndex: 0, userIsCorrect: true });
  const qWrong = makeQ('q2', { userAnswerIndex: 1, userIsCorrect: false });
  const qSkipped = makeQ('q3', { isSkipped: true, skippedAt: 2000 });
  const qUnanswered = makeQ('q4');
  // Answered question takes precedence even if isSkipped was stale
  const qAnsweredAfterSkip = makeQ('q5', {
    userAnswerIndex: 0,
    userIsCorrect: true,
    isSkipped: true,
  });

  assert.equal(getQuestionStatus(qCorrect), 'correct');
  assert.equal(getQuestionStatus(qWrong), 'wrong');
  assert.equal(getQuestionStatus(qSkipped), 'skipped');
  assert.equal(getQuestionStatus(qUnanswered), 'unanswered');
  assert.equal(getQuestionStatus(qAnsweredAfterSkip), 'correct');

  assert.equal(isQuestionSkipped(qSkipped), true);
  assert.equal(isQuestionSkipped(qUnanswered), false);
  assert.equal(isQuestionSkipped(qAnsweredAfterSkip), false);
});

test('findNextPendingQuestionIndex prefers forward unskipped unanswered then falls back to skipped', () => {
  const qs: QuestionItem[] = [
    makeQ('q1', { userAnswerIndex: 0, userIsCorrect: true }), // 0: correct
    makeQ('q2', { isSkipped: true }), // 1: skipped
    makeQ('q3', { isSkipped: true }), // 2: skipped (just skipped)
    makeQ('q4'), // 3: unanswered
    makeQ('q5', { userAnswerIndex: 2, userIsCorrect: false }), // 4: wrong
  ];

  // From index 2 (just skipped q3), forward unskipped unanswered is q4 (index 3)
  assert.equal(findNextPendingQuestionIndex(qs, 2), 3);

  // Wrap-around: if q4 is also answered, next unskipped unanswered from index 2 is none -> jumps to skipped forward (wrap to index 1)
  const qsOnlySkippedLeft: QuestionItem[] = [
    makeQ('q1', { userAnswerIndex: 0, userIsCorrect: true }),
    makeQ('q2', { isSkipped: true }),
    makeQ('q3', { isSkipped: true }),
    makeQ('q4', { userAnswerIndex: 0, userIsCorrect: true }),
  ];
  assert.equal(findNextPendingQuestionIndex(qsOnlySkippedLeft, 2), 1);

  // If all questions are answered, returns -1
  const qsAllDone: QuestionItem[] = [
    makeQ('q1', { userAnswerIndex: 0, userIsCorrect: true }),
    makeQ('q2', { userAnswerIndex: 1, userIsCorrect: false }),
  ];
  assert.equal(findNextPendingQuestionIndex(qsAllDone, 0), -1);

  // Single skipped question left at current index -> returns -1
  const qsSingleSkipped = [
    makeQ('q1', { userAnswerIndex: 0, userIsCorrect: true }),
    makeQ('q2', { isSkipped: true }),
  ];
  assert.equal(findNextPendingQuestionIndex(qsSingleSkipped, 1), -1);
});

test('computeQuizNavStats computes totals and accuracy correctly', () => {
  const qs: QuestionItem[] = [
    makeQ('q1', { userAnswerIndex: 0, userIsCorrect: true }),
    makeQ('q2', { userAnswerIndex: 0, userIsCorrect: true }),
    makeQ('q3', { userAnswerIndex: 1, userIsCorrect: false }),
    makeQ('q4', { isSkipped: true }),
    makeQ('q5'),
    makeQ('q6'),
  ];

  const stats = computeQuizNavStats(qs);
  assert.deepEqual(stats, {
    total: 6,
    correct: 2,
    wrong: 1,
    skipped: 1,
    unanswered: 2,
    answered: 3,
    accuracyPercent: 67,
  });

  const emptyStats = computeQuizNavStats([makeQ('q1')]);
  assert.equal(emptyStats.accuracyPercent, null);
});

test('resetQuestionAnswer clears skip state alongside answer fields', () => {
  const skippedAndWrong = makeQ('q1', {
    userAnswerIndex: 1,
    userIsCorrect: false,
    answeredAt: 5000,
    isSkipped: true,
    skippedAt: 4000,
  });

  const reset = resetQuestionAnswer(skippedAndWrong);
  assert.equal(reset.userAnswerIndex, null);
  assert.equal(reset.userIsCorrect, null);
  assert.equal(reset.answeredAt, undefined);
  assert.equal(reset.isSkipped, false);
  assert.equal(reset.skippedAt, undefined);
  assert.equal(getQuestionStatus(reset), 'unanswered');
});

test('buildQuizNavBarSlots projects full 20+ dynamic Star Bar slots alongside 5-ahead generated questions', () => {
  const nineQuestions = Array.from({ length: 9 }, (_, i) => makeQ(`q-${i + 1}`));
  const proj20 = buildQuizNavBarSlots(nineQuestions, 20);
  assert.equal(proj20.displayTotal, 20);
  assert.equal(proj20.queuedCount, 11);
  assert.equal(proj20.slots.length, 20);
  assert.equal(proj20.slots[0].kind, 'generated');
  assert.equal(proj20.slots[8].kind, 'generated');
  assert.equal(proj20.slots[9].kind, 'queued');
  assert.equal(proj20.slots[19].kind, 'queued');

  // Dynamic expansion when remedial (+2R) makes totalInBar = 22
  const proj22 = buildQuizNavBarSlots(nineQuestions, 22);
  assert.equal(proj22.displayTotal, 22);
  assert.equal(proj22.queuedCount, 13);
  assert.equal(proj22.slots[21].kind, 'queued');

  // Multi-star overflow (e.g. 25 accumulated questions while bar goal is 20) keeps all 25 reachable
  const twentyFive = Array.from({ length: 25 }, (_, i) => makeQ(`q-${i + 1}`));
  const projOverflow = buildQuizNavBarSlots(twentyFive, 20);
  assert.equal(projOverflow.displayTotal, 25);
  assert.equal(projOverflow.queuedCount, 0);
  assert.equal(projOverflow.slots.every((s) => s.kind === 'generated'), true);
});

import { countFlaggedQuestions } from '../src/utils/questionHelpers';
import {
  buildLearnerAdaptiveProfile,
  formatLearnerProfilePromptBlock,
} from '../src/utils/learnerProfile';
import type { StudySet } from '../src/types';

test('findNextPendingQuestionIndex skips user-flagged broken questions before clean pending ones', () => {
  const qs: QuestionItem[] = [
    makeQ('q1', {
      userFlag: { reason: 'katex_unreadable', flaggedAt: 1000, flaggedInMode: 'smart_study' },
    }),
    makeQ('q2', {
      userFlag: { reason: 'wrong_answer_key', flaggedAt: 1100, flaggedInMode: 'smart_study' },
    }),
    makeQ('q3'), // Clean unanswered question
  ];

  assert.equal(countFlaggedQuestions(qs), 2);
  // From q1 (just flagged), it should jump past flagged q2 directly to clean q3 (index 2)
  assert.equal(findNextPendingQuestionIndex(qs, 0), 2);
});

test('buildLearnerAdaptiveProfile propagates userFlag issues into AI prompt guidance', () => {
  const studySet: StudySet = {
    id: 'set-flag-test',
    title: 'Kalkulus Dasar',
    promptTopic: 'Limit & Turunan',
    language: 'id',
    materials: [],
    questions: [
      makeQ('q1', {
        question: 'Hitung nilai $\\frac{1}{0}$ dengan KaTeX rusak',
        userFlag: {
          reason: 'katex_unreadable',
          note: 'Tag $ terpotong dan simbol pecahan tidak terbaca',
          flaggedAt: Date.now(),
          flaggedInMode: 'smart_study',
        },
      }),
    ],
    flashcards: [],
    studyGuide: null,
    mindMap: null,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 3,
    enabledIndicators: [],
    updatedAt: Date.now(),
  };

  const profile = buildLearnerAdaptiveProfile(studySet);
  assert.equal(profile.flaggedIssues?.length, 1);
  assert.equal(profile.flaggedIssues?.[0].reason, 'katex_unreadable');

  const promptBlock = formatLearnerProfilePromptBlock(profile);
  assert.ok(promptBlock.includes('USER-FLAGGED QUALITY ISSUES'));
  assert.ok(promptBlock.includes('Tag $ terpotong'));
});



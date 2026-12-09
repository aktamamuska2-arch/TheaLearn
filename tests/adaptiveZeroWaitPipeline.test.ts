/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type {
  FeedbackLogEntry,
  QuestionItem,
  StudyGuideChecklistItem,
  StudySet,
} from '../src/types';
import {
  computeOverallAuditStatus,
  isQuestionAuditPassed,
  runMultiAgentAuditEngine,
  type MultiAgentAuditDependencies,
} from '../src/utils/questionAudit';
import {
  buildLearnerAdaptiveProfile,
  formatLearnerProfilePromptBlock,
  selectDynamicChecklistTargets,
} from '../src/utils/learnerProfile';
import {
  computeHealthScore,
  getSlotHealthBonus,
  recordSlotModelAuditOutcome,
  recordSlotModelCall,
} from '../src/utils/modelHealth';
import { sanitizeAndLintQuestion } from '../src/utils/questionLayoutLinter';

function makeQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: overrides.id ?? 'q-adv-1',
    questionType: overrides.questionType ?? 'single_choice',
    question:
      overrides.question ??
      'Mengapa kesetimbangan bergeser ke kanan ketika konsentrasi pereaksi dinaikkan?',
    options: overrides.options ?? [
      'Laju reaksi maju meningkat sesaat hingga Qc kembali sama dengan Kc',
      'Konstanta Kc membesar secara permanen',
      'Energi aktivasi turun menjadi nol',
      'Tekanan parsial produk menghilang',
    ],
    correctIndex: overrides.correctIndex ?? 0,
    solutionSteps: overrides.solutionSteps ?? [
      'Langkah 1: Q < K sesaat setelah reaktan ditambah.',
      'Langkah 2: Sistem mengonsumsi kelebihan reaktan menuju kesetimbangan baru.',
    ],
    explanationBullets: overrides.explanationBullets ?? [
      'Prinsip Le Chatelier menjaga Qc = Kc pada suhu tetap.',
    ],
    glossaryTerms: overrides.glossaryTerms ?? [],
    difficultyLikert: overrides.difficultyLikert ?? 4,
    activeIndicators: overrides.activeIndicators ?? ['bloom_depth'],
    generatedBySlot: 2,
    modelId: 'gpt-6-luna',
    ...overrides,
  };
}

function makeDeps(
  candidates: QuestionItem[],
  overrides: Partial<MultiAgentAuditDependencies> = {}
): MultiAgentAuditDependencies {
  return {
    candidates,
    substanceSlot: 3,
    psychometricSlot: 4,
    editorialSlot: 5,
    arbitratorSlot: 6,
    arbitratorModelId: 'gpt-6-luna',
    buildHumanPreviewFn: (q) => q.question,
    sanitizeStemFn: (q, stem) => sanitizeAndLintQuestion({ ...q, question: stem }).question.question,
    sanitizeQuestionFn: (q) => sanitizeAndLintQuestion(q).question,
    invokeSubstanceCritic: async () => ({
      content: JSON.stringify({
        findings: candidates.map((q, idx) => ({
          index: idx,
          verdict: 'pass',
          blindCorrectIndex: q.correctIndex,
          reason: 'Kunci dan penalaran valid.',
        })),
      }),
      usedSlotIndex: 3,
      modelId: 'gpt-6-luna',
    }),
    invokePsychometricCritic: async () => ({
      content: JSON.stringify({
        findings: candidates.map((_, idx) => ({
          index: idx,
          verdict: 'pass',
          bloomMatch: true,
          distractorQuality: 'strong',
          reason: 'Sesuai target Bloom.',
        })),
      }),
      usedSlotIndex: 4,
      modelId: 'gpt-6-luna',
    }),
    invokeEditorialCritic: async () => ({
      content: JSON.stringify({
        findings: candidates.map((_, idx) => ({
          index: idx,
          verdict: 'pass',
          reason: 'Tata letak bersih.',
        })),
      }),
      usedSlotIndex: 5,
      modelId: 'gpt-6-luna',
    }),
    invokeArbitrator: async () => ({
      content: JSON.stringify({ decisions: [] }),
      usedSlotIndex: 6,
      modelId: 'gpt-6-luna',
    }),
    ...overrides,
  };
}

describe('1. Post-Reconciliation Blind Verification (Ends Arbitrator Monopoly)', () => {
  it('certifies reconciled question as pass ONLY when blind post-check agrees without leaking new keys', async () => {
    const q = makeQuestion({ id: 'q-post-ok', correctIndex: 0 });
    let serializedPostCheckPayload = '';

    const res = await runMultiAgentAuditEngine(
      makeDeps([q], {
        invokeSubstanceCritic: async () => ({
          content: JSON.stringify({
            findings: [{ index: 0, verdict: 'revise', blindCorrectIndex: 1, reason: 'Seharusnya 1.' }],
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
        invokeArbitrator: async () => ({
          content: JSON.stringify({
            decisions: [
              {
                index: 0,
                decision: 'reconcile',
                correctIndex: 1,
                arbitratorNote: 'Kunci dikoreksi ke indeks 1.',
              },
            ],
          }),
          usedSlotIndex: 6,
          modelId: 'gpt-6-luna',
        }),
        invokePostReconcileCheck: async (payload) => {
          serializedPostCheckPayload = JSON.stringify(payload);
          return {
            content: JSON.stringify({
              findings: [{ index: 0, verdict: 'pass', blindCorrectIndex: 1, reason: 'Indeks 1 terkonfirmasi buta.' }],
            }),
            usedSlotIndex: 3,
            modelId: 'gpt-6-luna',
          };
        },
      })
    );

    assert.equal(serializedPostCheckPayload.includes('correctIndex'), false);
    const audited = res.auditedQuestions[0];
    assert.equal(audited.correctIndex, 1);
    assert.equal(audited.auditSummary?.reconciledPostCheckVerdict, 'pass');
    assert.equal(audited.auditSummary?.overallStatus, 'pass');
    assert.equal(isQuestionAuditPassed(audited), true);
  });

  it('fails closed to unverified when post-reconcile blind check disagrees on key, returns revise, or throws', async () => {
    const q = makeQuestion({ id: 'q-post-disagree', correctIndex: 0 });
    const qualityEvents: string[] = [];

    // Case A: Blind post-check picks index 2 while Arbitrator set index 1
    const resDisagree = await runMultiAgentAuditEngine(
      makeDeps([q], {
        invokeSubstanceCritic: async () => ({
          content: JSON.stringify({
            findings: [{ index: 0, verdict: 'revise', blindCorrectIndex: 1, reason: 'Revisi.' }],
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
        invokeArbitrator: async () => ({
          content: JSON.stringify({
            decisions: [{ index: 0, decision: 'reconcile', correctIndex: 1 }],
          }),
          usedSlotIndex: 6,
          modelId: 'gpt-6-luna',
        }),
        invokePostReconcileCheck: async () => ({
          content: JSON.stringify({
            findings: [{ index: 0, verdict: 'pass', blindCorrectIndex: 2, reason: 'Saya pilih 2.' }],
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
        onRecordAgentQuality: (e) => qualityEvents.push(e.outcome),
      })
    );

    assert.equal(resDisagree.auditedQuestions[0].auditSummary?.reconciledPostCheckVerdict, 'revise');
    assert.equal(resDisagree.auditedQuestions[0].auditSummary?.arbitratorDecision, 'unverified');
    assert.equal(resDisagree.auditedQuestions[0].auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(resDisagree.auditedQuestions[0]), false);
    assert.equal(qualityEvents.length, 0);

    // Case B: Blind post-check throws network error
    const resThrow = await runMultiAgentAuditEngine(
      makeDeps([q], {
        invokeSubstanceCritic: async () => ({
          content: JSON.stringify({
            findings: [{ index: 0, verdict: 'revise', blindCorrectIndex: 1, reason: 'Revisi.' }],
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
        invokeArbitrator: async () => ({
          content: JSON.stringify({
            decisions: [{ index: 0, decision: 'reconcile', correctIndex: 1 }],
          }),
          usedSlotIndex: 6,
          modelId: 'gpt-6-luna',
        }),
        invokePostReconcileCheck: async () => {
          throw new Error('Timeout 504');
        },
      })
    );

    assert.equal(resThrow.auditedQuestions[0].auditSummary?.reconciledPostCheckVerdict, 'unverified');
    assert.equal(computeOverallAuditStatus(resThrow.auditedQuestions[0].auditSummary), 'unverified');
  });
});

describe('2. Non-MCQ Arbitrator Reconciliation Support', () => {
  it('reconciles multiple_choice, short_answer, categorical_matrix, and matching keys cleanly', async () => {
    const qMulti = makeQuestion({
      id: 'q-rec-multi',
      questionType: 'multiple_choice',
      options: ['A', 'B', 'C', 'D'],
      correctIndices: [0],
    });
    const qShort = makeQuestion({
      id: 'q-rec-short',
      questionType: 'short_answer',
      options: [],
      shortAnswerConfig: {
        acceptedAnswers: ['10'],
        unit: 'mol',
        caseSensitive: false,
      },
    });
    const qMatrix = makeQuestion({
      id: 'q-rec-matrix',
      questionType: 'categorical_matrix',
      options: [],
      matrixConfig: {
        columns: ['Benar', 'Salah'],
        rows: [
          { id: 'r1', statement: 'Air mendidih pada 100 C di 1 atm.', correctColumnIndex: 1 },
          { id: 'r2', statement: 'Es mencair menyerap kalor.', correctColumnIndex: 0 },
        ],
      },
    });
    const qMatch = makeQuestion({
      id: 'q-rec-match',
      questionType: 'matching',
      options: [],
      matchingPairs: [
        { id: 'p1', left: 'HCl', right: 'Basa kuat' },
        { id: 'p2', left: 'NaOH', right: 'Asam kuat' },
      ],
      matchingRightOptions: ['Basa kuat', 'Asam kuat'],
    });

    const batch = [qMulti, qShort, qMatrix, qMatch];
    const res = await runMultiAgentAuditEngine(
      makeDeps(batch, {
        invokeSubstanceCritic: async () => ({
          content: JSON.stringify({
            findings: batch.map((_, idx) => ({
              index: idx,
              verdict: 'revise',
              reason: 'Kunci non-MCQ perlu diperbaiki.',
            })),
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
        invokeArbitrator: async () => ({
          content: JSON.stringify({
            decisions: [
              { index: 0, decision: 'reconcile', correctIndices: [0, 2] },
              { index: 1, decision: 'reconcile', shortAnswerAcceptedAnswers: ['12', '12.0'] },
              {
                index: 2,
                decision: 'reconcile',
                matrixCorrectColumnIndices: [{ rowId: 'r1', correctColumnIndex: 0 }],
              },
              {
                index: 3,
                decision: 'reconcile',
                matchingPairs: [
                  { id: 'p1', left: 'HCl', right: 'Asam kuat' },
                  { id: 'p2', left: 'NaOH', right: 'Basa kuat' },
                ],
              },
            ],
          }),
          usedSlotIndex: 6,
          modelId: 'gpt-6-luna',
        }),
        invokePostReconcileCheck: async () => ({
          content: JSON.stringify({
            findings: batch.map((_, idx) => ({
              index: idx,
              verdict: 'pass',
              reason: 'Semua kunci non-MCQ telah benar.',
            })),
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
      })
    );

    const [aMulti, aShort, aMatrix, aMatch] = res.auditedQuestions;
    assert.deepEqual(aMulti.correctIndices, [0, 2]);
    assert.deepEqual(aShort.shortAnswerConfig?.acceptedAnswers, ['12', '12.0']);
    assert.equal(aMatrix.matrixConfig?.rows[0].correctColumnIndex, 0);
    assert.equal(aMatrix.matrixConfig?.rows[1].correctColumnIndex, 0);
    assert.equal(aMatch.matchingPairs?.[0].right, 'Asam kuat');
    assert.equal(aMatch.matchingPairs?.[1].right, 'Basa kuat');
    assert.equal(isQuestionAuditPassed(aMulti), true);
    assert.equal(isQuestionAuditPassed(aShort), true);
    assert.equal(isQuestionAuditPassed(aMatrix), true);
    assert.equal(isQuestionAuditPassed(aMatch), true);
  });
});

describe('3. Psychometric Critic Receives Syllabus Anchor & Bounded Material Excerpt', () => {
  it('enriches psychometricPayload with syllabusAnchor and <= 500-char materialExcerpt', async () => {
    const longExcerpt = 'Termodinamika mempelajari kalor dan usaha. '.repeat(25);
    const q = makeQuestion({
      id: 'q-psy-ctx',
      coveredChecklistLabels: ['Hukum Termodinamika I'],
      sourceExcerpt: longExcerpt,
    });
    let capturedPayload: Array<Record<string, unknown>> = [];

    await runMultiAgentAuditEngine(
      makeDeps([q], {
        materialSummary: 'Fallback summary',
        invokePsychometricCritic: async (payload) => {
          capturedPayload = payload;
          return {
            content: JSON.stringify({
              findings: [{ index: 0, verdict: 'pass', reason: 'Selaras dengan silabus.' }],
            }),
            usedSlotIndex: 4,
            modelId: 'gpt-6-luna',
          };
        },
      })
    );

    assert.equal(capturedPayload.length, 1);
    assert.equal(capturedPayload[0].syllabusAnchor, 'Hukum Termodinamika I');
    assert.equal(typeof capturedPayload[0].materialExcerpt, 'string');
    assert.ok((capturedPayload[0].materialExcerpt as string).length <= 500);
    assert.ok((capturedPayload[0].materialExcerpt as string).includes('Termodinamika'));
  });
});

describe('4. Agent Audit Reputation Scoring in Model Health', () => {
  it('penalizes chronically rejected (slot, model) builders and rewards high audit pass rates', () => {
    const slotGood = 21;
    const slotBad = 22;
    const model = 'model-reputation-test';

    recordSlotModelCall({ slotIndex: slotGood, modelId: model, ok: true, latencyMs: 1200 });
    recordSlotModelCall({ slotIndex: slotBad, modelId: model, ok: true, latencyMs: 1200 });

    recordSlotModelAuditOutcome({ slotIndex: slotGood, modelId: model, outcome: 'pass' });
    recordSlotModelAuditOutcome({ slotIndex: slotGood, modelId: model, outcome: 'pass' });
    recordSlotModelAuditOutcome({ slotIndex: slotGood, modelId: model, outcome: 'pass' });

    recordSlotModelAuditOutcome({ slotIndex: slotBad, modelId: model, outcome: 'reject' });
    recordSlotModelAuditOutcome({ slotIndex: slotBad, modelId: model, outcome: 'reject' });
    recordSlotModelAuditOutcome({ slotIndex: slotBad, modelId: model, outcome: 'reject' });

    const goodScore = getSlotHealthBonus(slotGood, model);
    const badScore = getSlotHealthBonus(slotBad, model);
    assert.ok(goodScore > badScore, `Expected goodScore (${goodScore}) > badScore (${badScore})`);

    // Direct formula check
    assert.ok(
      computeHealthScore({
        key: 'x',
        slotIndex: 1,
        modelId: 'm',
        successCount: 5,
        failureCount: 0,
        avgLatencyMs: 1000,
        lastLatencyMs: 1000,
        auditEvaluatedCount: 4,
        auditPassCount: 4,
        auditRejectCount: 0,
      }) >
        computeHealthScore({
          key: 'y',
          slotIndex: 2,
          modelId: 'm',
          successCount: 5,
          failureCount: 0,
          avgLatencyMs: 1000,
          lastLatencyMs: 1000,
          auditEvaluatedCount: 4,
          auditPassCount: 0,
          auditRejectCount: 4,
        })
    );
  });
});

describe('5. Closed-Loop Learner Profile, Dynamic Checklist Targeting & Meso Auto-Pacing', () => {
  const checklist: StudyGuideChecklistItem[] = [
    {
      id: 'chk-1',
      sectionIndex: 0,
      sectionTitle: 'Bagian 1: Kinetika',
      topic: 'Laju Reaksi & Orde',
      keyConcepts: ['Orde reaksi'],
      sourceKeywords: ['kinetika'],
    },
    {
      id: 'chk-2',
      sectionIndex: 0,
      sectionTitle: 'Bagian 1: Kinetika',
      topic: 'Energi Aktivasi & Katalis',
      keyConcepts: ['Arrhenius'],
      sourceKeywords: ['katalis'],
    },
    {
      id: 'chk-3',
      sectionIndex: 1,
      sectionTitle: 'Bagian 2: Kesetimbangan',
      topic: 'Prinsip Le Chatelier',
      keyConcepts: ['Pergeseran kesetimbangan'],
      sourceKeywords: ['Qc', 'Kc'],
    },
    {
      id: 'chk-4',
      sectionIndex: 2,
      sectionTitle: 'Bagian 3: Asam Basa',
      topic: 'Larutan Penyangga',
      keyConcepts: ['Henderson-Hasselbalch'],
      sourceKeywords: ['buffer'],
    },
  ];

  function makeSet(questions: QuestionItem[]): StudySet {
    return {
      id: 'set-loop',
      title: 'Kimia Fisik',
      promptTopic: 'Kinetika & Kesetimbangan',
      language: 'id',
      materials: [],
      questions,
      flashcards: [
        {
          id: 'fc-1',
          front: 'Hubungan Qc dan Kc',
          back: 'Qc < Kc mendorong reaksi ke kanan.',
          hint: 'Bandingkan hasil kali konsentrasi awal.',
          difficultyLikert: 4,
          mastery: 'learning',
          reviewCount: 2,
        },
        {
          id: 'fc-2',
          front: 'Definisi Katalis',
          back: 'Menurunkan energi aktivasi.',
          hint: 'Tidak habis bereaksi.',
          difficultyLikert: 3,
          mastery: 'known',
          reviewCount: 4,
        },
      ],
      studyGuide: {
        overview: 'Ringkasan',
        sections: [],
        checklist,
        generatedAt: Date.now(),
      },
      mindMap: null,
      mistakes: [
        {
          id: 'm1',
          question: makeQuestion({ id: 'qm1' }),
          userSelectedIndex: 1,
          userAnswerSummary: 'B',
          correctAnswerSummary: 'A',
          source: 'smart_study',
          recordedAt: Date.now(),
          resolved: false,
          misconceptionTags: ['causal_reversal', 'formula_confusion'],
        },
      ],
      weakSpotAnalysis: {
        summary: 'Sering tertukar Qc vs Kc.',
        patterns: [
          {
            concept: 'Pergeseran Kesetimbangan',
            frequency: 2,
            misconception: 'Tertukar arah reaksi saat Qc < Kc',
            recommendation: 'Bandingkan Qc dan Kc terlebih dahulu.',
          },
        ],
        generatedAt: Date.now(),
      },
      feynmanSessions: {
        'sec-2': {
          id: 'feyn-2',
          topicTitle: 'Prinsip Le Chatelier',
          promptQuestion: 'Jelaskan mengapa reaksi bergeser saat pereaksi ditambah.',
          turns: [],
          latestEvaluation: {
            scoreClarity: 3,
            scoreLogic: 3,
            scoreAnalogy: 2,
            isMastered: false,
            statusLabel: 'logic_leap',
            detectedIssues: ['Belum menjelaskan mengapa tumbukan efektif meningkat.'],
            praise: 'Ingat definisi dasar.',
            nextProbeQuestion: 'Mengapa?',
          },
          updatedAt: Date.now(),
        },
      },
      barChecklistStatuses: {
        'chk-1': 'mastered',
        'chk-2': 'needs_review',
        'chk-3': 'pending',
        'chk-4': 'pending',
      },
      level: 1,
      xpPercent: 20,
      masteryStars: 0,
      barCompleted: 0,
      barBaseTarget: 20,
      barRemedialAdded: 0,
      likertLevel: 4,
      enabledIndicators: ['bloom_depth'],
      updatedAt: Date.now(),
    };
  }

  it('captures weak spots, misconceptions, Feynman gaps, learning flashcards, downvoted previews & stretch pacing', () => {
    const answered3Right = [
      makeQuestion({ id: 'q1', correctIndex: 0, userAnswerIndex: 0, userIsCorrect: true, answeredAt: 100 }),
      makeQuestion({ id: 'q2', correctIndex: 0, userAnswerIndex: 0, userIsCorrect: true, answeredAt: 200 }),
      makeQuestion({
        id: 'q3',
        question: 'Soal membingungkan dengan dua negatif ganda.',
        correctIndex: 0,
        userAnswerIndex: 0,
        userIsCorrect: true,
        answeredAt: 300,
        userRating: 'down',
      }),
    ];
    const feedbackLogs: FeedbackLogEntry[] = [
      {
        id: 'fb-1',
        coarenaRequestId: 'req-9',
        questionPreview: 'Soal lain yang ambigu.',
        rating: 'down',
        slotIndex: 1,
        createdAt: 400,
      },
    ];

    const set = makeSet(answered3Right);
    const profile = buildLearnerAdaptiveProfile(set, feedbackLogs);

    assert.equal(profile.correctStreak, 3);
    assert.equal(profile.wrongStreak, 0);
    assert.equal(profile.pacingDirective, 'stretch_challenge');
    assert.deepEqual(profile.weakChecklistIds, ['chk-2']);
    assert.ok(profile.dominantMisconceptions.includes('causal_reversal'));
    assert.equal(profile.feynmanGaps[0]?.topic, 'Prinsip Le Chatelier');
    assert.deepEqual(profile.strugglingFlashcardFronts, ['Hubungan Qc dan Kc']);
    assert.equal(profile.downvotedQuestionPreviews.length, 2);

    // Dynamic checklist targeting puts needs_review + Feynman gaps first, then pending interleaved, mastered last
    const selected = selectDynamicChecklistTargets(set, 4, profile);
    assert.equal(selected[0].id, 'chk-2'); // needs_review
    assert.equal(selected[1].id, 'chk-3'); // matches Feynman gap ('Prinsip Le Chatelier')
    assert.equal(selected[2].id, 'chk-4'); // pending
    assert.equal(selected[3].id, 'chk-1'); // mastered goes last

    const promptBlock = formatLearnerProfilePromptBlock(profile, [
      'Pastikan hanya ada 1 jawaban benar yang tak terbantahkan.',
    ]);
    assert.ok(promptBlock.includes('STRETCH_CHALLENGE'));
    assert.ok(promptBlock.includes('causal_reversal'));
    assert.ok(promptBlock.includes('FEYNMAN REASONING GAPS'));
    assert.ok(promptBlock.includes('USER DOWNVOTED ANTI-PATTERNS'));
    assert.ok(promptBlock.includes('COUNCIL SESSION LESSONS'));
  });

  it('triggers reinforce_scaffold pacing on 2+ consecutive wrong answers', () => {
    const answered2Wrong = [
      makeQuestion({ id: 'q1', correctIndex: 0, userAnswerIndex: 0, userIsCorrect: true, answeredAt: 100 }),
      makeQuestion({ id: 'q2', correctIndex: 0, userAnswerIndex: 1, userIsCorrect: false, answeredAt: 200 }),
      makeQuestion({ id: 'q3', correctIndex: 0, userAnswerIndex: 2, userIsCorrect: false, answeredAt: 300 }),
    ];
    const profile = buildLearnerAdaptiveProfile(makeSet(answered2Wrong));
    assert.equal(profile.wrongStreak, 2);
    assert.equal(profile.correctStreak, 0);
    assert.equal(profile.pacingDirective, 'reinforce_scaffold');
  });
});

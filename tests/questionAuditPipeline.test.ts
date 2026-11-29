/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { QuestionAuditSummary, QuestionItem } from '../src/types';
import {
  computeOverallAuditStatus,
  isQuestionAuditPassed,
  normalizeAuditSummary,
  parseStrictArbitratorDecisions,
  parseStrictCriticFindings,
  runMultiAgentAuditEngine,
  sanitizeQuestionForSubstanceCritic,
  type MultiAgentAuditDependencies,
} from '../src/utils/questionAudit';
import { parseImportedStudySetJson } from '../src/utils/exportImport';
import { sanitizeAndLintQuestion } from '../src/utils/questionLayoutLinter';

function makeBaseQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: overrides.id ?? 'q-test-1',
    questionType: overrides.questionType ?? 'single_choice',
    question:
      overrides.question ??
      'Dalam reaksi X + Y -> P, tentukan orde reaksi total berdasarkan data percobaan.',
    options: overrides.options ?? ['Orde 1', 'Orde 2', 'Orde 3', 'Orde 0'],
    correctIndex: overrides.correctIndex ?? 2,
    solutionSteps: overrides.solutionSteps ?? [
      'Langkah 1: Bandingkan percobaan 1 dan 2.',
      'Langkah 2: Diperoleh orde total 3.',
    ],
    explanationBullets: overrides.explanationBullets ?? [
      'Laju berbanding kuadrat terhadap Y dan linear terhadap X.',
    ],
    glossaryTerms: overrides.glossaryTerms ?? [],
    difficultyLikert: overrides.difficultyLikert ?? 4,
    activeIndicators: overrides.activeIndicators ?? ['bloom_depth'],
    generatedBySlot: 2,
    modelId: 'gpt-6-luna',
    ...overrides,
  };
}

function makeEngineDeps(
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
          defensibleDistractors: [],
          reason: 'Terverifikasi secara independen.',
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
          reason: 'Kedalaman Bloom dan pengecoh sesuai target.',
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
          polishedQuestion: null,
          reason: 'Tata letak rapi dan mudah dibaca.',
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

describe('1. Substance Critic Payload Sanitization (Zero Key Leakage)', () => {
  it('strips answer keys across ALL 7 supported question types, chemistryVisual, errorCorrection, and unknown future keys while retaining problem context', () => {
    const qSingle = makeBaseQuestion({
      id: 'q-single',
      questionType: 'single_choice',
      correctIndex: 1,
      reasoningScratchpad: 'SECRET_SCRATCHPAD_SINGLE',
      verificationDerivation: 'SECRET_DERIVATION',
      chemistryVisual: {
        kind: 'kinetics_table',
        equation: 'X + Y -> P',
        labelA: '[X]',
        labelB: '[Y]',
        experiments: [{ run: 1, concA: 0.1, concB: 0.1, rate: 0.02 }],
        orderA: 2,
        orderB: 1,
        kValue: 20,
        kUnit: 'M^-2 s^-1',
      },
    });

    const qMulti = makeBaseQuestion({
      id: 'q-multi',
      questionType: 'multiple_choice',
      correctIndex: 0,
      correctIndices: [0, 3],
      expectedSelectCount: 2,
    });

    const qMatching = makeBaseQuestion({
      id: 'q-match',
      questionType: 'matching',
      options: [],
      matchingPairs: [
        { id: 'm1', left: 'Enzim Amilase', right: 'Memecah amilum menjadi maltosa' },
        { id: 'm2', left: 'Enzim Pepsin', right: 'Memecah protein di lambung' },
        { id: 'm3', left: 'Enzim Lipase', right: 'Menguraikan lemak menjadi asam lemak' },
      ],
      matchingRightOptions: [
        'Menguraikan lemak menjadi asam lemak',
        'Memecah amilum menjadi maltosa',
        'Memecah protein di lambung',
      ],
    });

    const qDragDrop = makeBaseQuestion({
      id: 'q-dd',
      questionType: 'drag_drop',
      options: [],
      dragDropConfig: {
        slots: [
          { id: 's1', prompt: 'Proses glikolisis terjadi di [ ____ ]', correctTokenId: 'tok-cyto' },
          { id: 's2', prompt: 'Siklus Krebs berlangsung di [ ____ ]', correctTokenId: 'tok-mito' },
        ],
        tokens: [
          { id: 'tok-cyto', text: 'Sitoplasma' },
          { id: 'tok-mito', text: 'Matriks mitokondria' },
          { id: 'tok-dist', text: 'Ribosom' },
        ],
      },
    });

    const qShort = makeBaseQuestion({
      id: 'q-short',
      questionType: 'short_answer',
      options: [],
      shortAnswerConfig: {
        acceptedAnswers: ['12.5', '12,5'],
        unit: 'mol',
        placeholder: 'Masukkan angka dalam mol',
        caseSensitive: false,
        numericTolerance: 0.1,
        requireUnit: false,
      },
    });

    const qMatrix = makeBaseQuestion({
      id: 'q-matrix',
      questionType: 'categorical_matrix',
      options: [],
      matrixConfig: {
        columns: ['Fakta', 'Opini'],
        rows: [
          {
            id: 'r1',
            statement: 'Titik didih air pada 1 atm adalah 100 derajat C.',
            correctColumnIndex: 0,
            explanation: 'SECRET_MATRIX_EXPLANATION_1',
          },
          {
            id: 'r2',
            statement: 'Pelajaran kimia lebih menarik daripada fisika.',
            correctColumnIndex: 1,
            explanation: 'SECRET_MATRIX_EXPLANATION_2',
          },
        ],
      },
    });

    const qRewrite = makeBaseQuestion({
      id: 'q-rewrite',
      questionType: 'active_passive_rewrite',
      options: [],
      rewriteConfig: {
        direction: 'active_to_passive',
        sourceSentence: 'The researchers published the clinical findings yesterday.',
        targetTense: 'Simple Past',
        expectedAnswer: 'The clinical findings were published by the researchers yesterday.',
        acceptedVariants: ['The clinical findings were published yesterday.'],
        rubricNotes: 'SECRET_RUBRIC_NOTE',
        allowOptionalByAgent: true,
      },
      errorCorrectionConfig: {
        sentenceSegments: [
          { id: 'seg-1', text: 'Each of the students', isError: false },
          { id: 'seg-2', text: 'were required', isError: true, correction: 'was required' },
        ],
        cueWords: ['Each of'],
      },
    });

    // Future/unknown question type carrying nested secret keys
    const qFuture = {
      ...makeBaseQuestion({
        id: 'q-future',
        questionType: 'future_sequence_builder' as QuestionItem['questionType'],
      }),
      futureConfig: {
        promptHint: 'Urutkan fase mitosis',
        items: ['Profase', 'Metafase', 'Anafase', 'Telofase'],
        correctOrder: [0, 1, 2, 3],
        expectedSequence: '0-1-2-3',
        answerKeyToken: 'SECRET_FUTURE_TOKEN',
      },
    } as QuestionItem;

    const batch = [qSingle, qMulti, qMatching, qDragDrop, qShort, qMatrix, qRewrite, qFuture];
    const payloads = batch.map((q, idx) => sanitizeQuestionForSubstanceCritic(q, idx));
    const serialized = JSON.stringify(payloads);

    // Must NOT leak any answer-key metadata anywhere in serialized JSON
    assert.equal(serialized.includes('correctIndex'), false);
    assert.equal(serialized.includes('correctIndices'), false);
    assert.equal(serialized.includes('correctTokenId'), false);
    assert.equal(serialized.includes('acceptedAnswers'), false);
    assert.equal(serialized.includes('correctColumnIndex'), false);
    assert.equal(serialized.includes('expectedAnswer'), false);
    assert.equal(serialized.includes('acceptedVariants'), false);
    assert.equal(serialized.includes('matchingPairs'), false);
    assert.equal(serialized.includes('rubricNotes'), false);
    assert.equal(serialized.includes('SECRET_SCRATCHPAD_SINGLE'), false);
    assert.equal(serialized.includes('SECRET_DERIVATION'), false);
    assert.equal(serialized.includes('SECRET_MATRIX_EXPLANATION_1'), false);
    assert.equal(serialized.includes('SECRET_RUBRIC_NOTE'), false);
    assert.equal(serialized.includes('isError'), false);
    assert.equal(serialized.includes('was required'), false);
    assert.equal(serialized.includes('orderA'), false);
    assert.equal(serialized.includes('kValue'), false);
    assert.equal(serialized.includes('correctOrder'), false);
    assert.equal(serialized.includes('expectedSequence'), false);
    assert.equal(serialized.includes('SECRET_FUTURE_TOKEN'), false);

    // Must RETAIN full problem context needed for blind solving
    assert.equal(payloads[0].chemistryVisualKind, 'kinetics_table');
    assert.ok(payloads[0].chemistryVisualContext?.experiments);
    assert.equal(payloads[1].expectedSelectCount, 2);
    assert.equal(payloads[2].matchingLeftItems?.length, 3);
    assert.equal(payloads[2].matchingRightOptions?.length, 3);
    assert.equal(payloads[3].dragDropConfig?.slots.length, 2);
    assert.equal(payloads[3].dragDropConfig?.tokens.length, 3);
    assert.equal(payloads[4].shortAnswerConfig?.unit, 'mol');
    assert.equal(payloads[4].shortAnswerConfig?.numericTolerance, 0.1);
    assert.deepEqual(payloads[5].matrixConfig?.columns, ['Fakta', 'Opini']);
    assert.equal(payloads[5].matrixConfig?.rows.length, 2);
    assert.equal(
      payloads[6].rewriteConfig?.sourceSentence,
      'The researchers published the clinical findings yesterday.'
    );
    assert.equal(payloads[6].errorCorrectionConfig?.sentenceSegments.length, 2);
    assert.equal((payloads[7].extraConfig?.futureConfig as Record<string, unknown>)?.promptHint, 'Urutkan fase mitosis');
  });
});

describe('2. No Fail-Open Behavior on Critic Failures', () => {
  it('marks question as unverified (never pass) when Substance Critic throws an API/timeout error', async () => {
    const q = makeBaseQuestion({ id: 'q-sub-fail' });
    const result = await runMultiAgentAuditEngine(
      makeEngineDeps([q], {
        invokeSubstanceCritic: async () => {
          throw new Error('Request timeout 504');
        },
      })
    );

    assert.equal(result.auditedQuestions.length, 1);
    const audited = result.auditedQuestions[0];
    assert.equal(audited.auditSummary?.substanceVerdict, 'unverified');
    assert.equal(audited.auditSummary?.psychometricVerdict, 'pass');
    assert.equal(audited.auditSummary?.editorialVerdict, 'pass');
    assert.equal(audited.auditSummary?.arbitratorDecision, 'unverified');
    assert.equal(audited.auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(audited), false);
  });

  it('marks question as unverified when Psychometric or Editorial Critic throws an error', async () => {
    const q1 = makeBaseQuestion({ id: 'q-psy-fail' });
    const resPsy = await runMultiAgentAuditEngine(
      makeEngineDeps([q1], {
        invokePsychometricCritic: async () => {
          throw new Error('Rate limit 429');
        },
      })
    );
    assert.equal(resPsy.auditedQuestions[0].auditSummary?.psychometricVerdict, 'unverified');
    assert.equal(resPsy.auditedQuestions[0].auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(resPsy.auditedQuestions[0]), false);

    const q2 = makeBaseQuestion({ id: 'q-ed-fail' });
    const resEd = await runMultiAgentAuditEngine(
      makeEngineDeps([q2], {
        invokeEditorialCritic: async () => {
          throw new Error('Network error');
        },
      })
    );
    assert.equal(resEd.auditedQuestions[0].auditSummary?.editorialVerdict, 'unverified');
    assert.equal(resEd.auditedQuestions[0].auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(resEd.auditedQuestions[0]), false);
  });
});

describe('3. Incomplete / Malformed / Invalid Critic Outputs Are Never Treated as Pass', () => {
  it('flags missing index, malformed JSON, or invalid verdict string as unverified', async () => {
    const q0 = makeBaseQuestion({ id: 'q-0' });
    const q1 = makeBaseQuestion({ id: 'q-1' });

    // Substance Critic returns only index 0 (omits index 1!) and invalid verdict for index 0
    const strictSub = parseStrictCriticFindings(
      JSON.stringify({
        findings: [{ index: 0, verdict: 'looks_okay', reason: 'Maybe fine' }],
      }),
      2,
      'Kritikus Ilmu'
    );
    assert.equal(strictSub.findingsByIndex.get(0)?.verdict, 'unverified');
    assert.equal(strictSub.findingsByIndex.has(1), false);

    const resPartial = await runMultiAgentAuditEngine(
      makeEngineDeps([q0, q1], {
        invokeSubstanceCritic: async () => ({
          content: JSON.stringify({
            findings: [{ index: 0, verdict: 'pass', blindCorrectIndex: q0.correctIndex, reason: 'OK' }],
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
        invokeEditorialCritic: async () => ({
          content: 'NOT VALID JSON AT ALL {{{',
          usedSlotIndex: 5,
          modelId: 'gpt-6-luna',
        }),
      })
    );

    // q0 has valid substance + psy, but malformed editorial JSON -> MUST be unverified!
    assert.equal(resPartial.auditedQuestions[0].auditSummary?.editorialVerdict, 'unverified');
    assert.equal(resPartial.auditedQuestions[0].auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(resPartial.auditedQuestions[0]), false);

    // q1 omitted by Substance AND malformed editorial -> MUST be unverified!
    assert.equal(resPartial.auditedQuestions[1].auditSummary?.substanceVerdict, 'unverified');
    assert.equal(resPartial.auditedQuestions[1].auditSummary?.editorialVerdict, 'unverified');
    assert.equal(resPartial.auditedQuestions[1].auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(resPartial.auditedQuestions[1]), false);
  });
});

describe('4. Arbitrator Failure / Omission Never Produces "approved"', () => {
  it('yields arbitratorDecision: "unverified" and overallStatus: "unverified" when Arbitrator throws', async () => {
    const q = makeBaseQuestion({ id: 'q-arb-throw' });
    const res = await runMultiAgentAuditEngine(
      makeEngineDeps([q], {
        invokeSubstanceCritic: async () => ({
          content: JSON.stringify({
            findings: [
              {
                index: 0,
                verdict: 'revise',
                blindCorrectIndex: 1,
                reason: 'Kunci berbeda dengan derivasi buta.',
              },
            ],
          }),
          usedSlotIndex: 3,
          modelId: 'gpt-6-luna',
        }),
        invokeArbitrator: async () => {
          throw new Error('Arbitrator slot unreachable');
        },
      })
    );

    const audited = res.auditedQuestions[0];
    assert.equal(audited.auditSummary?.arbitratorDecision, 'unverified');
    assert.notEqual(audited.auditSummary?.arbitratorDecision, 'approved');
    assert.equal(audited.auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(audited), false);
  });

  it('yields arbitratorDecision: "unverified" when Arbitrator returns malformed JSON or omits the disputed question', async () => {
    const q = makeBaseQuestion({ id: 'q-arb-omit' });

    const strictArb = parseStrictArbitratorDecisions('{"decisions": [{"index": 0, "decision": "maybe"}]}', 1);
    assert.equal(strictArb.decisionsByIndex.size, 0);

    const res = await runMultiAgentAuditEngine(
      makeEngineDeps([q], {
        invokePsychometricCritic: async () => ({
          content: JSON.stringify({
            findings: [
              {
                index: 0,
                verdict: 'reject',
                bloomMatch: false,
                distractorQuality: 'weak',
                reason: 'Terlalu dangkal untuk Likert 4.',
              },
            ],
          }),
          usedSlotIndex: 4,
          modelId: 'gpt-6-luna',
        }),
        invokeArbitrator: async () => ({
          content: JSON.stringify({ decisions: [] }),
          usedSlotIndex: 6,
          modelId: 'gpt-6-luna',
        }),
      })
    );

    assert.equal(res.rejectedQuestions.length, 0);
    assert.equal(res.auditedQuestions.length, 1);
    const audited = res.auditedQuestions[0];
    assert.equal(audited.auditSummary?.arbitratorDecision, 'unverified');
    assert.equal(audited.auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(audited), false);
  });
});

describe('5. Unverified Status Cannot Be Treated as Audit-Passed Across Storage/Serialization/Helpers', () => {
  it('enforces fail-closed overallStatus computation and JSON import normalization', () => {
    // Missing overallStatus or incomplete critic verdicts even if arbitratorDecision claims 'approved'
    const spoofedSummary: QuestionAuditSummary = {
      substanceVerdict: 'unverified',
      psychometricVerdict: 'pass',
      editorialVerdict: 'pass',
      arbitratorDecision: 'approved',
    };
    assert.equal(computeOverallAuditStatus(spoofedSummary), 'unverified');
    const normalized = normalizeAuditSummary(spoofedSummary);
    assert.equal(normalized?.overallStatus, 'unverified');

    const unverifiedQ = makeBaseQuestion({
      id: 'q-spoof',
      auditSummary: spoofedSummary,
    });
    assert.equal(isQuestionAuditPassed(unverifiedQ), false);

    // Local fallback question can NEVER pass audit even if summary is tampered
    const fallbackQ = makeBaseQuestion({
      id: 'q-fallback',
      isLocalFallback: true,
      auditSummary: {
        substanceVerdict: 'pass',
        psychometricVerdict: 'pass',
        editorialVerdict: 'pass',
        arbitratorDecision: 'not_required',
        overallStatus: 'pass',
      },
    });
    assert.equal(isQuestionAuditPassed(fallbackQ), false);

    // 'rebuilt' without subsequent critic audit MUST remain unverified
    assert.equal(
      computeOverallAuditStatus({
        substanceVerdict: 'pass',
        psychometricVerdict: 'pass',
        editorialVerdict: 'pass',
        arbitratorDecision: 'rebuilt',
      }),
      'unverified'
    );

    // Serialization / JSON import normalizes partial/spoofed auditSummary
    const imported = parseImportedStudySetJson(
      JSON.stringify({
        studySet: {
          title: 'Kimia Laju',
          questions: [unverifiedQ],
        },
      })
    );
    assert.equal(imported.questions[0].auditSummary?.overallStatus, 'unverified');
    assert.equal(isQuestionAuditPassed(imported.questions[0]), false);
  });
});

describe('6. Valid Multi-Agent Audits Pass Normally Without Regression', () => {
  it('assigns arbitratorDecision: "not_required" and overallStatus: "pass" on unanimous 3-critic pass (Arbitrator skipped)', async () => {
    let arbitratorCalled = false;
    const q = makeBaseQuestion({ id: 'q-clean' });
    const res = await runMultiAgentAuditEngine(
      makeEngineDeps([q], {
        invokeArbitrator: async () => {
          arbitratorCalled = true;
          return { content: '{"decisions":[]}', usedSlotIndex: 6, modelId: 'gpt-6-luna' };
        },
      })
    );

    assert.equal(arbitratorCalled, false);
    const audited = res.auditedQuestions[0];
    assert.equal(audited.auditSummary?.substanceVerdict, 'pass');
    assert.equal(audited.auditSummary?.psychometricVerdict, 'pass');
    assert.equal(audited.auditSummary?.editorialVerdict, 'pass');
    assert.equal(audited.auditSummary?.arbitratorDecision, 'not_required');
    assert.equal(audited.auditSummary?.overallStatus, 'pass');
    assert.equal(isQuestionAuditPassed(audited), true);
  });

  it('reconciles disputed questions via Arbitrator and certifies overallStatus: "pass"', async () => {
    const q = makeBaseQuestion({ id: 'q-reconcile', correctIndex: 0 });
    const res = await runMultiAgentAuditEngine(
      makeEngineDeps([q], {
        invokeSubstanceCritic: async () => ({
          content: JSON.stringify({
            findings: [
              {
                index: 0,
                verdict: 'revise',
                blindCorrectIndex: 2,
                reason: 'Perhitungan menghasilkan indeks 2.',
              },
            ],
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
                correctIndex: 2,
                solutionSteps: ['Langkah 1: Hitung ulang.', 'Langkah 2: Jawaban benar indeks 2.'],
                arbitratorNote: 'Kunci disinkronkan ke indeks 2 sesuai verifikasi substansi.',
              },
            ],
          }),
          usedSlotIndex: 6,
          modelId: 'gpt-6-luna',
        }),
      })
    );

    const audited = res.auditedQuestions[0];
    assert.equal(audited.correctIndex, 2);
    assert.equal(audited.auditSummary?.arbitratorDecision, 'reconciled');
    assert.equal(audited.auditSummary?.overallStatus, 'pass');
    assert.equal(isQuestionAuditPassed(audited), true);
  });
});

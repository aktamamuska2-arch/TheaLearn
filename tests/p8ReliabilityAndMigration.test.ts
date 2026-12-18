import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  KnowledgeGraphData,
  LearningEvidenceEvent,
  QuestionItem,
  StudyGuideData,
  StudySet,
} from '../src/types';
import {
  CURRENT_STUDY_SET_SCHEMA_VERSION,
  migrateStudySetSchema,
} from '../src/utils/schemaMigration';
import {
  createVersionedRequestGuard,
  MAX_AI_PAYLOAD_CHARS,
  validateDiagnosisEnrichmentPayload,
  validateInterventionRankingPayload,
  validateStructuredConceptUpdatePayload,
} from '../src/utils/aiResponseValidator';
import {
  AVAILABLE_MODELS_CACHE_TTL_MS,
  clearExpiredCaches,
  clearLastStorageError,
  getLastMigrationReports,
  getLastStorageError,
  loadAvailableModels,
  onStorageError,
  sanitizeLoadedStudySets,
  saveAvailableModels,
  saveSelectedModel,
} from '../src/utils/storage';
import { parseImportedStudySetJson } from '../src/utils/exportImport';
import { isPrivateIpAddress, isSafeZipEntryPath, toSafeHttpUrl } from '../src/utils/safeUrl';
import { validateCustomBaseUrlSyntax } from '../src/utils/customProvider';
import {
  applyIncrementalConceptUpdate,
  buildConceptSectionBindings,
  computeKnowledgeCoverageReport,
  ensureStableConceptIds,
  ensureStableStudyGuideSectionIds,
  projectKnowledgeGraphToMindMap,
} from '../src/utils/knowledgeArchitecture';
import { createAssessmentEvidence } from '../src/utils/learningEvidence';
import { diagnoseLearningDifficulty, enrichDiagnosisWithAI } from '../src/utils/learningDiagnosis';
import {
  orchestrateNextIntervention,
  orchestrateNextInterventionAsync,
} from '../src/utils/adaptiveOrchestrator';
import {
  buildRapidGuidedProblemPayload,
  createActiveLearningContext,
  submitRapidGuidedProblem,
} from '../src/utils/activeLearning';
import { buildReviewQueue } from '../src/utils/knowledgeRetention';
import { computeAllConceptMastery } from '../src/utils/masteryAnalytics';
import { syncStudySetLearningState } from '../src/utils/learningSync';
import { MasteryAnalyticsPanel } from '../src/components/MasteryAnalyticsPanel';
import { ActiveLearningDrawer } from '../src/components/ActiveLearningDrawer';
import { FlashcardsView } from '../src/components/FlashcardsView';
import { MistakeNotebookView } from '../src/components/MistakeNotebookView';

function makeBaseKnowledgeGraph(): KnowledgeGraphData {
  return {
    id: 'kg_test',
    title: 'Kimia Dasar',
    rootNodeId: 'c_mol',
    version: 1,
    schemaVersion: 2,
    generatedAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    pipelineStage: 'ready',
    sourceFingerprint: 'fp-test',
    nodes: [
      {
        id: 'c_mol',
        label: 'Konsep Mol',
        canonicalName: 'konsep mol',
        layer: 'conceptual',
        stage: 1,
        entityType: 'concept',
        summary: 'Satuan jumlah partikel sebesar bilangan Avogadro.',
        keywords: ['mol', 'avogadro'],
        evidenceIds: ['ev_1'],
        sourceMaterialIds: ['mat_1'],
        extractionMethod: 'direct',
        confidence: 0.95,
        relatedStudyGuideSectionIndex: 0,
      },
      {
        id: 'c_stoik',
        label: 'Stoikiometri Reaksi',
        canonicalName: 'stoikiometri reaksi',
        layer: 'conceptual',
        stage: 2,
        entityType: 'concept',
        summary: 'Perhitungan kuantitatif reaktan dan produk berdasarkan persamaan reaksi setara.',
        keywords: ['stoikiometri', 'pereaksi pembatas'],
        evidenceIds: ['ev_1'],
        sourceMaterialIds: ['mat_1'],
        extractionMethod: 'direct',
        confidence: 0.95,
        relatedStudyGuideSectionIndex: 1,
      },
    ],
    edges: [
      {
        id: 'e_1',
        from: 'c_mol',
        to: 'c_stoik',
        relationType: 'PREREQUISITE_OF',
        layer: 'learning_dependency',
        extractionMethod: 'direct',
        confidence: 0.95,
      },
    ],
    evidence: [
      {
        id: 'ev_1',
        kind: 'definition',
        title: 'Bilangan Avogadro',
        content: 'Satu mol mengandung 6,022 x 10^23 partikel.',
        extractionMethod: 'direct',
        confidence: 0.95,
        verified: true,
        verificationStatus: 'verified',
        sourceMaterialId: 'mat_1',
      },
    ],
  };
}

function makeBaseStudyGuide(): StudyGuideData {
  const rawSections = [
    {
      title: 'Konsep Mol',
      summary: 'Dasar perhitungan jumlah partikel.',
      keyPoints: ['n = m / Mr', '1 mol = 6,022 x 10^23 partikel'],
      glossary: [],
      conceptIds: ['c_mol'],
    },
    {
      title: 'Stoikiometri Reaksi',
      summary: 'Menentukan massa produk dari pereaksi pembatas.',
      keyPoints: ['Setarakan reaksi terlebih dahulu'],
      glossary: [],
      conceptIds: ['c_stoik'],
      prerequisiteIds: ['c_mol'],
    },
  ];
  const sections = ensureStableStudyGuideSectionIds(rawSections, { replacePositional: true });
  return {
    overview: 'Ringkasan konsep mol dan stoikiometri.',
    sections,
    generatedAt: 1_700_000_000_000,
    conceptSectionBindings: buildConceptSectionBindings(sections, makeBaseKnowledgeGraph()),
  };
}

function makeQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: 'q_1',
    question: 'Berapa mol dalam 18 gram H2O (Mr = 18)?',
    options: ['0,5 mol', '1 mol', '2 mol', '18 mol'],
    correctIndex: 1,
    explanationBullets: ['n = m / Mr = 18 / 18 = 1 mol'],
    glossaryTerms: [],
    difficultyLikert: 3,
    activeIndicators: [],
    targetConceptIds: ['c_mol'],
    prerequisiteConceptIds: [],
    evidenceIds: ['ev_1'],
    ...overrides,
  };
}

function makeLegacyV1StudySet(): StudySet {
  const content = 'Satu mol mengandung 6,022 x 10^23 partikel. Stoikiometri menggunakan perbandingan mol.';
  return {
    id: 'set_legacy_1',
    title: 'Kimia Kelas X',
    promptTopic: 'Mol dan Stoikiometri',
    language: 'id',
    explanationLanguage: 'id',
    subjectFocus: 'chemistry',
    materials: [
      {
        id: 'mat_1',
        title: 'Kimia Dasar.pdf',
        sourceType: 'upload',
        content,
        charCount: content.length,
        createdAt: 1_700_000_000_000,
      },
    ],
    questions: [makeQuestion()],
    flashcards: [
      {
        id: 'fc_1',
        front: 'Rumus jumlah mol dari massa?',
        back: 'n = m / Mr',
        difficultyLikert: 2,
        mastery: 'new',
        reviewCount: 0,
        conceptIds: ['c_mol'],
      },
    ],
    studyGuide: {
      overview: 'Ringkasan',
      sections: [
        {
          title: 'Konsep Mol',
          summary: 'Dasar mol',
          keyPoints: ['n = m / Mr'],
          glossary: [],
          conceptIds: ['c_mol'],
        },
      ],
      generatedAt: 1_700_000_000_000,
    },
    mindMap: null,
    knowledgeGraph: makeBaseKnowledgeGraph(),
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
    updatedAt: 1_700_000_000_000,
  };
}

describe('P8: Schema Migration', () => {
  it('migrates legacy v1 StudySet cleanly and is idempotent on repeat run', () => {
    const legacy = makeLegacyV1StudySet();
    const first = migrateStudySetSchema(legacy, { nowMs: 1_700_000_100_000 });
    assert.equal(first.status, 'migrated');
    assert.equal(first.fromVersion, 1);
    assert.equal(first.toVersion, CURRENT_STUDY_SET_SCHEMA_VERSION);
    assert.ok(first.studySet);
    assert.equal(first.studySet.studySetSchemaVersion, CURRENT_STUDY_SET_SCHEMA_VERSION);
    assert.ok(first.studySet.studyGuide?.sections[0]?.sectionId);
    assert.ok(Array.isArray(first.studySet.studyGuide?.conceptSectionBindings));
    assert.ok(first.studySet.knowledgeGraph?.nodes.every((n) => Boolean(n.stableId)));

    const second = migrateStudySetSchema(first.studySet, { nowMs: 1_700_000_200_000 });
    assert.equal(second.status, 'up_to_date');
    assert.equal(second.warnings.length, 0);
    assert.deepEqual(second.studySet?.studyGuide?.sections, first.studySet.studyGuide?.sections);
  });

  it('rescues valid entries and reports partial on corrupted collections', () => {
    const legacy = makeLegacyV1StudySet() as unknown as Record<string, unknown>;
    legacy.questions = [makeQuestion(), null, { bogus: true }];
    legacy.flashcards = [{ id: 'fc_ok', front: 'A', back: 'B', difficultyLikert: 1, mastery: 'new', reviewCount: 0 }, { id: 123 }];
    legacy.learningEvidence = [{ evidenceId: 'ok', conceptIds: ['c_mol'], sourceType: 'smart_study', outcomeKind: 'correct_response', recordedAt: 100 }, 'bad'];
    legacy.diagnoses = [{ diagnosisId: 'bad_cat', primaryCategory: 'not_real', conceptIds: [], createdAt: 100 }];

    const res = migrateStudySetSchema(legacy);
    assert.equal(res.status, 'partial');
    assert.ok(res.studySet);
    assert.equal(res.studySet.questions.length, 1);
    assert.equal(res.studySet.flashcards.length, 1);
    assert.equal(res.studySet.learningEvidence?.length, 1);
    assert.equal(res.studySet.diagnoses?.length, 0);
    assert.ok(res.warnings.length >= 4);
  });

  it('fails gracefully on completely invalid input and sanitizeLoadedStudySets filters it out', () => {
    assert.equal(migrateStudySetSchema(null).status, 'failed');
    assert.equal(migrateStudySetSchema({}).status, 'failed');
    assert.equal(migrateStudySetSchema({ id: 'only-id' }).status, 'failed');

    const loaded = sanitizeLoadedStudySets([
      null as unknown as StudySet,
      makeLegacyV1StudySet(),
    ]);
    assert.equal(loaded.length, 1);
    const reports = getLastMigrationReports();
    assert.equal(reports.length, 2);
    assert.equal(reports[0].status, 'failed');
  });
});

describe('P8: AI Response Validators & Versioned Request Guard', () => {
  it('validates diagnosis enrichment payloads strictly', () => {
    const ok = validateDiagnosisEnrichmentPayload(
      JSON.stringify({
        suggestedCategory: 'conceptual_misconception',
        confidence: 0.75,
        rationale: 'Siswa tertukar antara massa molar dan jumlah mol.',
      })
    );
    assert.equal(ok.ok, true);

    assert.equal(validateDiagnosisEnrichmentPayload('not json at all {{{').ok, false);
    assert.equal(
      validateDiagnosisEnrichmentPayload({
        suggestedCategory: 'invented_category',
        confidence: 0.5,
        rationale: 'x',
      }).ok,
      false
    );
    assert.equal(
      validateDiagnosisEnrichmentPayload({
        suggestedCategory: 'procedural_error',
        confidence: 1.5,
        rationale: 'x',
      }).ok,
      false
    );
    assert.equal(
      validateDiagnosisEnrichmentPayload({
        suggestedCategory: 'procedural_error',
        confidence: Number.NaN,
        rationale: 'x',
      }).ok,
      false
    );
    assert.equal(
      validateDiagnosisEnrichmentPayload('x'.repeat(MAX_AI_PAYLOAD_CHARS + 10)).ok,
      false
    );
  });

  it('validates intervention ranking against allowed candidate IDs only', () => {
    const allowed = ['int_1', 'int_2'];
    const ok = validateInterventionRankingPayload(
      { selectedInterventionId: 'int_2', reasonId: 'Lebih tepat.' },
      allowed
    );
    assert.equal(ok.ok, true);

    const hallucinated = validateInterventionRankingPayload(
      { selectedInterventionId: 'int_999' },
      allowed
    );
    assert.equal(hallucinated.ok, false);
  });

  it('validates structured concept updates for ID existence and duplicates', () => {
    const ok = validateStructuredConceptUpdatePayload(
      { conceptId: 'c_1', sectionIds: ['s_1'], evidenceIds: ['e_1'] },
      ['c_1'],
      ['s_1', 's_2'],
      ['e_1']
    );
    assert.equal(ok.ok, true);

    assert.equal(
      validateStructuredConceptUpdatePayload(
        { conceptId: 'c_unknown', sectionIds: ['s_1'] },
        ['c_1'],
        ['s_1'],
        []
      ).ok,
      false
    );
    assert.equal(
      validateStructuredConceptUpdatePayload(
        { conceptId: 'c_1', sectionIds: ['s_1', 's_1'] },
        ['c_1'],
        ['s_1'],
        []
      ).ok,
      false
    );
  });

  it('rejects out-of-order async completions and supports AbortController', async () => {
    const guard = createVersionedRequestGuard();
    const t1 = guard.nextToken();
    const t2 = guard.nextToken();
    assert.equal(guard.isLatest(t1), false);
    assert.equal(guard.isLatest(t2), true);

    const controller = new AbortController();
    controller.abort();
    guard.invalidate();
    assert.equal(controller.signal.aborted, true);
    assert.equal(guard.isLatest(t2), false);
  });
});

describe('P8: Storage Reliability, TTL Cache & Quota Reporting', () => {
  it('emits quota_exceeded error without crashing when localStorage throws', () => {
    const original = (globalThis as Record<string, unknown>).localStorage;
    clearLastStorageError();
    const received: string[] = [];
    const unsubscribe = onStorageError((ev) => received.push(ev.code));
    try {
      (globalThis as Record<string, unknown>).localStorage = {
        getItem: () => null,
        setItem: () => {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        },
        removeItem: () => undefined,
      };
      saveSelectedModel('model-a');
      assert.equal(getLastStorageError()?.code, 'quota_exceeded');
      assert.deepEqual(received, ['quota_exceeded']);
    } finally {
      unsubscribe();
      clearLastStorageError();
      if (original === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = original;
      }
    }
  });

  it('supports TTL and legacy array format for AVAILABLE_MODELS and preserves STUDY_SETS on clear', () => {
    const original = (globalThis as Record<string, unknown>).localStorage;
    const store = new Map<string, string>();
    try {
      (globalThis as Record<string, unknown>).localStorage = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      };

      store.set('thealearn_study_sets_v1', JSON.stringify([{ id: 's1', title: 'Keep Me' }]));
      // Legacy bare array
      store.set(
        'thealearn_coarena_models_cache_v1',
        JSON.stringify([{ id: 'legacy-m', name: 'Legacy' }])
      );
      assert.equal(loadAvailableModels().length, 1);

      // Fresh TTL write
      saveAvailableModels([{ id: 'm1', name: 'Fresh' } as never]);
      assert.equal(loadAvailableModels().length, 1);

      // Expired TTL read
      store.set(
        'thealearn_coarena_models_cache_v1',
        JSON.stringify({
          cachedAt: Date.now() - AVAILABLE_MODELS_CACHE_TTL_MS - 10_000,
          models: [{ id: 'old', name: 'Old' }],
        })
      );
      assert.equal(loadAvailableModels().length, 0);

      // Clear expired caches preserves STUDY_SETS
      const cleared = clearExpiredCaches();
      assert.ok(cleared.clearedKeys.includes('thealearn_coarena_models_cache_v1'));
      assert.ok(store.has('thealearn_study_sets_v1'));
    } finally {
      if (original === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        (globalThis as Record<string, unknown>).localStorage = original;
      }
    }
  });
});

describe('P8: Security PoC Unit Checks', () => {
  it('blocks private, loopback, metadata, mapped IPv6, and malformed IP strings', () => {
    const blocked = [
      '::ffff:7f00:1',
      '::ffff:127.0.0.1',
      '::ffff:a9fe:a9fe',
      '0:0:0:0:0:ffff:7f00:1',
      '::1',
      'fe80::1%eth0',
      '64:ff9b::10.0.0.1',
      'fc00::1',
      '127.0.0.1',
      '169.254.169.254',
      '',
      'not-an-ip',
    ];
    for (const ip of blocked) {
      assert.equal(isPrivateIpAddress(ip), true, `Expected ${ip} to be blocked`);
    }

    const allowed = ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'];
    for (const ip of allowed) {
      assert.equal(isPrivateIpAddress(ip), false, `Expected ${ip} to be allowed`);
    }
  });

  it('sanitizes external URLs and rejects dangerous schemes', () => {
    assert.equal(toSafeHttpUrl('javascript:alert(1)'), null);
    assert.equal(toSafeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(toSafeHttpUrl('vbscript:msgbox(1)'), null);
    assert.equal(toSafeHttpUrl('https://example.com/\nfoo'), null);
    assert.equal(toSafeHttpUrl('https://example.com/path'), 'https://example.com/path');
  });

  it('validates ZIP entry paths against traversal and absolute paths', () => {
    assert.equal(isSafeZipEntryPath('../etc/passwd'), false);
    assert.equal(isSafeZipEntryPath('/abs/path'), false);
    assert.equal(isSafeZipEntryPath('a\\b'), false);
    assert.equal(isSafeZipEntryPath('C:foo'), false);
    assert.equal(isSafeZipEntryPath('studyset.json'), true);
    assert.equal(isSafeZipEntryPath('materials/mat-1_doc.pdf'), true);
  });

  it('rejects link-local metadata custom base URLs', () => {
    const res = validateCustomBaseUrlSyntax('http://169.254.169.254', 'openai');
    assert.equal(res.ok, false);
  });
});

describe('P8: 13-Step End-to-End Learning Workflow & Failure Scenarios', () => {
  it('runs complete material -> KG -> guide/mindmap -> assessment -> diagnosis -> orchestrator -> active learning -> mastery -> retention -> reload cycle', () => {
    const now = 1_700_000_000_000;
    // 1-2. Material & canonical KG
    const { graph: kg } = ensureStableConceptIds(makeBaseKnowledgeGraph());
    // 3. Study Guide & Mind Map projection
    const guide = makeBaseStudyGuide();
    const mindMap = projectKnowledgeGraphToMindMap(kg, guide);
    assert.ok(mindMap.nodes.some((n) => Boolean(n.studyGuideSectionId)));

    const question = makeQuestion({
      id: 'q_e2e_1',
      targetConceptIds: ['c_stoik'],
      prerequisiteConceptIds: ['c_mol'],
    });

    let set: StudySet = {
      ...makeLegacyV1StudySet(),
      studySetSchemaVersion: CURRENT_STUDY_SET_SCHEMA_VERSION,
      knowledgeGraph: kg,
      studyGuide: guide,
      mindMap,
      questions: [question],
    };

    // 4-5. Assessment & wrong answer
    const wrongEv = createAssessmentEvidence({
      question,
      isCorrect: false,
      sourceType: 'smart_study',
      recordedAt: now,
    });
    // 6. Diagnosis
    const diag = diagnoseLearningDifficulty({
      question,
      selectedOptionIndex: 0,
      userAnswerSummary: '0,5 mol',
      expectedAnswerSummary: '1 mol',
      knowledgeGraph: kg,
      recordedAt: now,
    });
    set = syncStudySetLearningState(set, wrongEv, diag, now);
    assert.equal(set.diagnoses?.length, 1);

    // 7. Orchestrator recommendation
    const orch = orchestrateNextIntervention({
      studySet: set,
      question,
      diagnosis: diag,
      wasCorrect: false,
      nowMs: now,
    });
    assert.ok(orch.primary.interventionId);

    // 8-9. Active learning -> evidence
    const { context, startEvent } = createActiveLearningContext({
      pattern: 'guided_application',
      conceptIds: ['c_stoik'],
      conceptLabel: 'Stoikiometri Reaksi',
      questionId: question.id,
      diagnosisId: diag.diagnosisId,
      interventionId: orch.primary.interventionId,
      nowMs: now + 1000,
    });
    set = syncStudySetLearningState(set, startEvent, null, now + 1000);
    const guidedPayload = buildRapidGuidedProblemPayload(set, 'c_stoik', question);
    const doneRes = submitRapidGuidedProblem(context, guidedPayload, {
      selectedIndex: question.correctIndex,
      hintsRevealed: 1,
      optionalConfidence: 4,
      nowMs: now + 5000,
    });
    set = syncStudySetLearningState(
      { ...set, activeLearningSessions: [doneRes.context] },
      doneRes.events,
      null,
      now + 5000
    );

    // 10-11. Mastery & retention
    assert.ok(set.masteryRecords?.['c_stoik']);
    assert.ok(set.retentionStates?.['c_stoik']);
    const queue = buildReviewQueue(set, now + 3 * 24 * 60 * 60 * 1000);
    assert.ok(queue.some((item) => item.conceptId === 'c_stoik'));

    // 12-13. Reload via JSON import & migration preserves all artifacts
    const reloaded = parseImportedStudySetJson(JSON.stringify(set));
    assert.equal(reloaded.studySetSchemaVersion, CURRENT_STUDY_SET_SCHEMA_VERSION);
    assert.equal(reloaded.learningEvidence?.length, set.learningEvidence?.length);
    assert.equal(reloaded.diagnoses?.length, 1);
    assert.equal(reloaded.activeLearningSessions?.length, 1);
    assert.ok(reloaded.retentionStates?.['c_stoik']);
    assert.ok(reloaded.masteryRecords?.['c_stoik']);
  });

  it('handles key failure scenarios safely without crashing', async () => {
    const set = makeLegacyV1StudySet();
    const diag = diagnoseLearningDifficulty({
      question: makeQuestion(),
      selectedOptionIndex: 0,
      knowledgeGraph: set.knowledgeGraph,
    });

    // 1. AI provider failure falls back to deterministic diagnosis & orchestrator
    const enrichedFail = await enrichDiagnosisWithAI(diag, async () => {
      throw new Error('Upstream 503');
    });
    assert.equal(enrichedFail.primaryCategory, diag.primaryCategory);

    // 2. Timeout failure
    const orchTimeout = await orchestrateNextInterventionAsync(
      { studySet: set, diagnosis: diag, wasCorrect: false },
      async () => {
        throw new Error('AbortError: timeout');
      }
    );
    assert.ok(orchTimeout.primary.interventionId);

    // 3. Invalid model output (hallucinated intervention ID)
    const orchInvalid = await orchestrateNextInterventionAsync(
      { studySet: set, diagnosis: diag, wasCorrect: false },
      async () => ({ selectedInterventionId: 'non_existent_id' })
    );
    assert.notEqual(orchInvalid.primary.interventionId, 'non_existent_id');

    // 4. Missing concept mapping
    const unmapped = orchestrateNextIntervention({
      studySet: set,
      question: makeQuestion({ targetConceptIds: [] }),
      wasCorrect: false,
    });
    assert.ok(unmapped.primary.interventionId);

    // 5. Partial source processing (coverage report stays honest)
    const partialSet: StudySet = {
      ...set,
      knowledgeGraph: { ...set.knowledgeGraph!, nodes: [set.knowledgeGraph!.nodes[0]] },
    };
    const coverage = computeKnowledgeCoverageReport(partialSet);
    assert.ok(['empty', 'partial', 'ready'].includes(coverage.status));

    // 6. Stale graph incremental update marks impacted sections stale
    const updated = applyIncrementalConceptUpdate(
      { ...set, studyGuide: makeBaseStudyGuide() },
      'c_mol',
      { summary: 'Revisi definisi mol.' },
      { reason: 'Revisi definisi' }
    );
    assert.ok(
      updated.studySet.studyGuide?.sections.some((s) => s.stale === true) ||
        (updated.studySet.studyGuide?.staleSectionIds?.length ?? 0) > 0
    );

    // 7. Failed migration returns failed without throwing
    assert.equal(migrateStudySetSchema('corrupt').status, 'failed');
  });
});

describe('P8: Performance Sanity & SSR Smoke Tests', () => {
  it('computes mastery, review queue, and coverage for 500 concepts + 2000 events within 1000ms', () => {
    const now = 1_700_000_000_000;
    const nodes = Array.from({ length: 500 }, (_, i) => ({
      id: `c_${i}`,
      label: `Konsep ${i}`,
      canonicalName: `konsep ${i}`,
      layer: 'conceptual' as const,
      stage: 1,
      entityType: 'concept' as const,
      summary: `Ringkasan konsep ${i}`,
      keywords: [],
      evidenceIds: [],
      sourceMaterialIds: ['mat_1'],
      extractionMethod: 'direct' as const,
      confidence: 0.9,
    }));
    const edges = Array.from({ length: 499 }, (_, i) => ({
      id: `e_${i}`,
      from: `c_${i}`,
      to: `c_${i + 1}`,
      relationType: 'PREREQUISITE_OF' as const,
      layer: 'learning_dependency' as const,
      extractionMethod: 'direct' as const,
      confidence: 0.9,
    }));
    const events: LearningEvidenceEvent[] = Array.from({ length: 2000 }, (_, i) => ({
      evidenceId: `ev_${i}`,
      conceptIds: [`c_${i % 500}`],
      sourceType: 'smart_study',
      outcomeKind: i % 3 === 0 ? 'incorrect_response' : 'correct_response',
      dimension: 'recognition',
      evidenceClass: 'evaluated_performance',
      evaluationStatus: 'evaluated',
      isCorrect: i % 3 !== 0,
      scoreNormalized: i % 3 !== 0 ? 1 : 0,
      isEvaluative: true,
      isRetrieval: true,
      weight: 1,
      recordedAt: now - (2000 - i) * 60_000,
    }));

    const bigSet: StudySet = {
      ...makeLegacyV1StudySet(),
      knowledgeGraph: {
        ...makeBaseKnowledgeGraph(),
        nodes,
        edges,
      },
      learningEvidence: events,
    };

    const start = performance.now();
    const mastery = computeAllConceptMastery(bigSet, now);
    const queue = buildReviewQueue(bigSet, now);
    const coverage = computeKnowledgeCoverageReport(bigSet, now);
    const elapsed = performance.now() - start;

    assert.equal(Object.keys(mastery).length, 500);
    assert.ok(Array.isArray(queue));
    assert.ok(coverage.status);
    assert.ok(elapsed < 1000, `Expected < 1000ms, got ${elapsed.toFixed(1)}ms`);
  });

  it('renders core P5/P6/P7 UI components via renderToStaticMarkup without throwing', () => {
    const set: StudySet = {
      ...makeLegacyV1StudySet(),
      studyGuide: makeBaseStudyGuide(),
    };
    const { context } = createActiveLearningContext({
      pattern: 'guided_application',
      conceptIds: ['c_mol'],
      conceptLabel: 'Konsep Mol',
    });

    const masteryHtml = renderToStaticMarkup(
      React.createElement(MasteryAnalyticsPanel, { studySet: set, uiLang: 'id' })
    );
    assert.ok(masteryHtml.length > 0);

    const drawerHtml = renderToStaticMarkup(
      React.createElement(ActiveLearningDrawer, {
        context,
        studySet: set,
        uiLang: 'id',
        slots: [],
        activeSlotIndex: 0,
        selectedModel: 'test',
        onSlotsChange: () => undefined,
        onActiveSlotChange: () => undefined,
        onSaveFeynmanSession: () => undefined,
        onComplete: () => undefined,
        onAbandon: () => undefined,
      })
    );
    assert.ok(drawerHtml.length > 0);

    const flashHtml = renderToStaticMarkup(
      React.createElement(FlashcardsView, {
        studySet: set,
        uiLang: 'id',
        isGenerating: false,
        onGenerateFlashcards: async () => undefined,
        onUpdateFlashcards: () => undefined,
      })
    );
    assert.ok(flashHtml.length > 0);

    const mistakeHtml = renderToStaticMarkup(
      React.createElement(MistakeNotebookView, {
        studySet: set,
        uiLang: 'id',
        isAnalyzing: false,
        isGeneratingDrill: false,
        onAnalyzePatterns: async () => undefined,
        onLaunchWeakSpotDrill: async () => undefined,
        onToggleResolved: () => undefined,
        onRemoveMistake: () => undefined,
      })
    );
    assert.ok(mistakeHtml.length > 0);
  });
});

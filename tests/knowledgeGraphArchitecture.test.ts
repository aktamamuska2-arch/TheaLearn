/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type {
  KnowledgeGraphData,
  QuestionItem,
  StudySet,
} from '../src/types';
import type { DocumentChapterOutline } from '../src/utils/documentHierarchy';
import {
  auditKnowledgeGraphCoverage,
  buildFallbackKnowledgeGraph,
  buildKnowledgeGraphPromptContext,
  convertKnowledgeGraphToMindMap,
  findPrerequisiteAncestors,
  identifyRootPrerequisiteGap,
  resolveQuestionKnowledgeContext,
  updateKnowledgeGraphMastery,
  validateKnowledgeGraphIntegrity,
} from '../src/utils/knowledgeGraph';
import {
  buildLearnerAdaptiveProfile,
  formatLearnerProfilePromptBlock,
} from '../src/utils/learnerProfile';
import { parseImportedStudySetJson } from '../src/utils/exportImport';

function buildSampleKnowledgeGraph(): KnowledgeGraphData {
  const { graph } = validateKnowledgeGraphIntegrity({
    id: 'kg_calc_test',
    title: 'Kalkulus Diferensial',
    subjectFocus: 'mathematics',
    rootNodeId: 'kg_c_fungsi',
    nodes: [
      {
        id: 'kg_c_fungsi',
        label: 'Fungsi & Pemetaan',
        layer: 'hierarchy',
        entityType: 'concept',
        summary: 'Relasi himpunan domain ke kodomain secara tunggal.',
        chapterTitle: 'Bab 1: Fungsi dan Limit',
        stage: 0,
        keywords: ['fungsi', 'domain', 'pemetaan'],
        evidenceIds: ['ev_func_1'],
        relatedStudyGuideSectionIndex: 0,
        extractionMethod: 'direct',
        confidence: 0.96,
      },
      {
        id: 'kg_c_fungsi_komposisi',
        label: 'Fungsi Komposisi',
        layer: 'conceptual',
        entityType: 'concept',
        summary: 'Penggabungan f(g(x)) dimana output fungsi dalam menjadi input fungsi luar.',
        chapterTitle: 'Bab 1: Fungsi dan Limit',
        stage: 1,
        keywords: ['komposisi', 'f(g(x))'],
        evidenceIds: [],
        relatedStudyGuideSectionIndex: 0,
        extractionMethod: 'direct',
        confidence: 0.94,
      },
      {
        id: 'kg_c_turunan',
        label: 'Turunan Dasar',
        layer: 'conceptual',
        entityType: 'formula',
        summary: 'Laju perubahan sesaat menggunakan limit hasil bagi beda.',
        chapterTitle: 'Bab 2: Turunan',
        stage: 2,
        keywords: ['turunan', 'derivatif', 'limit'],
        evidenceIds: ['ev_deriv_1'],
        relatedStudyGuideSectionIndex: 1,
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'kg_c_aturan_rantai',
        label: 'Aturan Rantai',
        layer: 'learning_dependency',
        entityType: 'procedure',
        summary: 'Diferensiasi fungsi komposisi d/dx[f(g(x))] = f\'(g(x)) * g\'(x).',
        chapterTitle: 'Bab 2: Turunan',
        stage: 3,
        keywords: ['aturan rantai', 'chain rule'],
        evidenceIds: ['ev_chain_1'],
        relatedStudyGuideSectionIndex: 2,
        extractionMethod: 'direct',
        confidence: 0.98,
      },
    ],
    edges: [
      {
        id: 'e1',
        from: 'kg_c_fungsi',
        to: 'kg_c_fungsi_komposisi',
        relationType: 'PREREQUISITE_OF',
        layer: 'learning_dependency',
        label: 'prasyarat untuk',
        pedagogicalWeight: 5,
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'e2',
        from: 'kg_c_fungsi_komposisi',
        to: 'kg_c_aturan_rantai',
        relationType: 'PREREQUISITE_OF',
        layer: 'learning_dependency',
        label: 'prasyarat untuk',
        pedagogicalWeight: 5,
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'e3',
        from: 'kg_c_turunan',
        to: 'kg_c_aturan_rantai',
        relationType: 'PREREQUISITE_OF',
        layer: 'learning_dependency',
        label: 'prasyarat untuk',
        pedagogicalWeight: 5,
        extractionMethod: 'direct',
        confidence: 0.95,
      },
      {
        id: 'e4',
        from: 'kg_c_aturan_rantai',
        to: 'kg_c_fungsi_komposisi',
        relationType: 'APPLIED_IN',
        layer: 'conceptual',
        label: 'diterapkan dalam',
        pedagogicalWeight: 3,
        extractionMethod: 'inferred',
        confidence: 0.85,
      },
    ],
    evidence: [
      {
        id: 'ev_func_1',
        kind: 'definition',
        title: 'Definisi Fungsi',
        content: 'Setiap elemen domain tepat memiliki satu pasangan di kodomain.',
        sourcePageNumber: 2,
        extractionMethod: 'direct',
        confidence: 0.96,
        verified: true,
      },
      {
        id: 'ev_deriv_1',
        kind: 'formula',
        title: 'Definisi Turunan',
        content: 'f\'(x) = lim_{h->0} (f(x+h) - f(x)) / h',
        sourcePageNumber: 12,
        extractionMethod: 'direct',
        confidence: 0.98,
        verified: true,
      },
      {
        id: 'ev_chain_1',
        kind: 'formula',
        title: 'Rumus Aturan Rantai',
        content: 'd/dx [f(g(x))] = f\'(g(x)) · g\'(x)',
        sourcePageNumber: 18,
        extractionMethod: 'direct',
        confidence: 0.99,
        verified: true,
      },
    ],
  });
  return graph;
}

function makeQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: overrides.id ?? 'q-kg-1',
    questionType: 'single_choice',
    question: overrides.question ?? 'Hitung turunan dari (3x^2 + 1)^4 menggunakan Aturan Rantai.',
    options: overrides.options ?? ['24x(3x^2+1)^3', '4(3x^2+1)^3', '6x(3x^2+1)^3', '12x(3x^2+1)^4'],
    correctIndex: overrides.correctIndex ?? 0,
    solutionSteps: ['Identifikasi fungsi luar u^4 dan fungsi dalam u = 3x^2+1.'],
    explanationBullets: ['Gunakan Aturan Rantai: 4u^3 · u\'.'],
    glossaryTerms: [],
    difficultyLikert: 4,
    activeIndicators: ['bloom_depth'],
    ...overrides,
  };
}

function makeStudySet(kg: KnowledgeGraphData, questions: QuestionItem[]): StudySet {
  return {
    id: 'set-kg-1',
    title: 'Kalkulus Diferensial',
    promptTopic: 'Fungsi, Turunan, Aturan Rantai',
    language: 'id',
    subjectFocus: 'mathematics',
    materials: [],
    questions,
    flashcards: [],
    studyGuide: null,
    mindMap: convertKnowledgeGraphToMindMap(kg),
    knowledgeGraph: kg,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 4,
    enabledIndicators: ['bloom_depth'],
    updatedAt: Date.now(),
  };
}

describe('Knowledge Graph First Architecture', () => {
  it('validates integrity: deduplicates synonymous concepts, drops dangling/self-loop edges, and keeps valid root', () => {
    const res = validateKnowledgeGraphIntegrity({
      title: 'Test KG',
      rootNodeId: 'non_existent_root',
      nodes: [
        {
          id: 'n1',
          label: 'Aturan Rantai',
          layer: 'conceptual',
          entityType: 'concept',
          summary: 'Ringkasan 1',
          stage: 1,
          keywords: ['chain'],
          evidenceIds: ['ev1'],
          extractionMethod: 'direct',
          confidence: 0.9,
        },
        {
          id: 'n1_dup',
          label: 'aturan rantai!!',
          layer: 'conceptual',
          entityType: 'concept',
          summary: 'Duplikat',
          stage: 1,
          keywords: ['rantai'],
          evidenceIds: ['ev_missing'],
          extractionMethod: 'direct',
          confidence: 0.9,
        },
        {
          id: 'n0',
          label: 'Fungsi',
          layer: 'hierarchy',
          entityType: 'chapter',
          summary: 'Fondasi',
          stage: 0,
          keywords: ['fungsi'],
          evidenceIds: [],
          extractionMethod: 'direct',
          confidence: 0.95,
        },
      ],
      edges: [
        {
          id: 'e_ok',
          from: 'n0',
          to: 'n1',
          relationType: 'PREREQUISITE_OF',
          layer: 'learning_dependency',
          label: 'prasyarat',
          extractionMethod: 'direct',
          confidence: 0.9,
        },
        {
          id: 'e_self',
          from: 'n1',
          to: 'n1',
          relationType: 'RELATED_TO',
          layer: 'conceptual',
          label: 'self',
          extractionMethod: 'direct',
          confidence: 0.9,
        },
        {
          id: 'e_dangle',
          from: 'n1',
          to: 'ghost_node',
          relationType: 'CAUSES',
          layer: 'conceptual',
          label: 'ghost',
          extractionMethod: 'direct',
          confidence: 0.9,
        },
      ],
      evidence: [
        {
          id: 'ev1',
          kind: 'formula',
          title: 'Aturan Rantai',
          content: 'd/dx[f(g(x))] = f\'(g(x))g\'(x)',
          extractionMethod: 'direct',
          confidence: 0.95,
          verified: true,
        },
      ],
    });

    assert.equal(res.graph.nodes.length, 2);
    assert.equal(res.graph.edges.length, 1);
    assert.equal(res.graph.rootNodeId, 'n0');
    const merged = res.graph.nodes.find((n) => n.id === 'n1')!;
    assert.ok(merged.keywords.includes('rantai'));
    assert.deepEqual(merged.evidenceIds, ['ev1']);
    assert.ok(res.warnings.length >= 3);
  });

  it('audits coverage against document chapter outlines and detects missing topics', () => {
    const kg = buildSampleKnowledgeGraph();
    const outlinesMatched: DocumentChapterOutline[] = [
      {
        id: 'o1',
        title: 'Bab 1: Fungsi dan Limit',
        pageStart: 1,
        pageEnd: 10,
        keyTerms: ['Fungsi'],
        summary: 'Dasar fungsi',
      },
      {
        id: 'o2',
        title: 'Bab 2: Turunan',
        pageStart: 11,
        pageEnd: 20,
        keyTerms: ['Aturan Rantai'],
        summary: 'Turunan',
      },
    ];
    const passAudit = auditKnowledgeGraphCoverage(kg, outlinesMatched, '');
    assert.equal(passAudit.overallStatus, 'pass');
    assert.equal(passAudit.missingConceptsDetected.length, 0);

    const outlinesWithMissing: DocumentChapterOutline[] = [
      ...outlinesMatched,
      {
        id: 'o3',
        title: 'Bab 3: Integral Tentu',
        pageStart: 21,
        pageEnd: 35,
        keyTerms: ['Teorema Dasar Kalkulus', 'Jumlah Riemann'],
        summary: 'Integral',
      },
    ];
    const incompleteAudit = auditKnowledgeGraphCoverage(kg, outlinesWithMissing, '');
    assert.notEqual(incompleteAudit.overallStatus, 'pass');
    assert.ok(incompleteAudit.missingConceptsDetected.some((m) => m.includes('Integral Tentu')));
  });

  it('traverses prerequisite ancestors and identifies root prerequisite gaps', () => {
    const kg = buildSampleKnowledgeGraph();
    const ancestors = findPrerequisiteAncestors(kg, 'kg_c_aturan_rantai');
    const ancestorIds = ancestors.map((a) => a.id);

    assert.ok(ancestorIds.includes('kg_c_fungsi'));
    assert.ok(ancestorIds.includes('kg_c_fungsi_komposisi'));
    assert.ok(ancestorIds.includes('kg_c_turunan'));
    // Deepest prerequisite (`kg_c_fungsi` at depth 2) appears before immediate prerequisite (`kg_c_fungsi_komposisi`)
    assert.ok(ancestorIds.indexOf('kg_c_fungsi') < ancestorIds.indexOf('kg_c_fungsi_komposisi'));

    const gap = identifyRootPrerequisiteGap(kg, 'kg_c_aturan_rantai', {
      kg_c_fungsi: {
        attempts: 3,
        correctCount: 3,
        score: 100,
        lastTestedAt: 100,
      },
      kg_c_fungsi_komposisi: {
        attempts: 3,
        correctCount: 1,
        score: 33,
        lastTestedAt: 200,
      },
    });
    assert.ok(gap);
    assert.equal(gap!.failedPrerequisiteId, 'kg_c_fungsi_komposisi');
  });

  it('guards against single careless slips while flagging repeated struggles in adaptive profile', () => {
    const kg = buildSampleKnowledgeGraph();

    // Single isolated slip on Aturan Rantai + untested/mastered prerequisites should NOT prematurely flag repeated struggle
    const singleSlipSet = makeStudySet(kg, [
      makeQuestion({
        id: 'q1',
        targetConceptIds: ['kg_c_aturan_rantai'],
        userAnswerIndex: 1,
        userIsCorrect: false,
        answeredAt: 100,
      }),
    ]);
    const singleProfile = buildLearnerAdaptiveProfile(singleSlipSet);
    assert.equal(singleProfile.rootPrerequisiteGaps, undefined);

    // Repeated misses on Aturan Rantai + low mastery on Fungsi Komposisi SHOULD detect root gap
    const repeatedSet = makeStudySet(kg, [
      makeQuestion({
        id: 'q-comp-1',
        targetConceptIds: ['kg_c_fungsi_komposisi'],
        userAnswerIndex: 1,
        userIsCorrect: false,
        answeredAt: 50,
      }),
      makeQuestion({
        id: 'q-comp-2',
        targetConceptIds: ['kg_c_fungsi_komposisi'],
        userAnswerIndex: 2,
        userIsCorrect: false,
        answeredAt: 60,
      }),
      makeQuestion({
        id: 'q-chain-1',
        targetConceptIds: ['kg_c_aturan_rantai'],
        userAnswerIndex: 1,
        userIsCorrect: false,
        answeredAt: 100,
      }),
      makeQuestion({
        id: 'q-chain-2',
        targetConceptIds: ['kg_c_aturan_rantai'],
        userAnswerIndex: 2,
        userIsCorrect: false,
        answeredAt: 200,
      }),
    ]);

    const repeatedProfile = buildLearnerAdaptiveProfile(repeatedSet);
    assert.ok(repeatedProfile.rootPrerequisiteGaps && repeatedProfile.rootPrerequisiteGaps.length > 0);
    assert.equal(repeatedProfile.pacingDirective, 'reinforce_scaffold');

    const promptBlock = formatLearnerProfilePromptBlock(repeatedProfile);
    assert.ok(promptBlock.includes('KNOWLEDGE GRAPH PREREQUISITE GAPS TO REMEDIATE'));
    assert.ok(promptBlock.includes('Fungsi Komposisi'));
  });

  it('projects MindMapData, resolves contextual Lihat Asal Soal links, updates EMA mastery, and preserves KG on import', () => {
    const kg = buildSampleKnowledgeGraph();
    const mindMap = convertKnowledgeGraphToMindMap(kg);
    assert.equal(mindMap.kgGraphId, kg.id);
    assert.equal(mindMap.nodes.length, kg.nodes.length);

    const chainNode = mindMap.nodes.find((n) => n.id === 'kg_c_aturan_rantai')!;
    assert.equal(chainNode.kgNodeId, 'kg_c_aturan_rantai');
    assert.equal(chainNode.studyGuideSectionIndex, 2);
    assert.ok(chainNode.prerequisiteIds?.includes('kg_c_fungsi_komposisi'));

    const q = makeQuestion({ targetConceptIds: ['kg_c_aturan_rantai'] });
    const set = makeStudySet(kg, [q]);
    const ctx = resolveQuestionKnowledgeContext(set, q);
    assert.equal(ctx.conceptId, 'kg_c_aturan_rantai');
    assert.equal(ctx.conceptLabel, 'Aturan Rantai');
    assert.equal(ctx.relatedSectionIndex, 2);
    assert.deepEqual(ctx.evidenceIds, ['ev_chain_1']);
    assert.ok(ctx.prerequisiteLabels?.includes('Fungsi Komposisi'));

    // Weighted EMA update does not instantly zero out mastery on a single error
    const updatedKg = updateKnowledgeGraphMastery(
      {
        ...kg,
        nodes: kg.nodes.map((n) => (n.id === 'kg_c_aturan_rantai' ? { ...n, masteryScore: 80 } : n)),
      },
      ['kg_c_aturan_rantai'],
      false
    );
    const updatedScore = updatedKg.nodes.find((n) => n.id === 'kg_c_aturan_rantai')!.masteryScore!;
    assert.ok(updatedScore > 40 && updatedScore < 80);

    // Export/import JSON round-trip preserves knowledgeGraph
    const imported = parseImportedStudySetJson(JSON.stringify(set));
    assert.equal(imported.knowledgeGraph?.id, kg.id);
    assert.equal(imported.knowledgeGraph?.nodes.length, kg.nodes.length);

    // Fallback KG + prompt context work deterministically
    const fallbackKg = buildFallbackKnowledgeGraph(set);
    assert.ok(fallbackKg.nodes.length >= 3);
    assert.equal(fallbackKg.coverageAudit?.overallStatus, 'unverified');
    const promptCtx = buildKnowledgeGraphPromptContext(kg);
    assert.ok(promptCtx.includes('kg_c_aturan_rantai'));
    assert.ok(promptCtx.includes('PREREQUISITE_OF'));
  });
});

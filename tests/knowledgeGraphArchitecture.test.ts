/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type {
  KnowledgeGraphData,
  MaterialItem,
  QuestionItem,
  StudySet,
} from '../src/types';
import {
  buildDocumentHierarchy,
  type DocumentChapterOutline,
} from '../src/utils/documentHierarchy';
import {
  ConceptIdentityRegistry,
  KG_SCHEMA_VERSION,
  auditKnowledgeGraphCoverage,
  bindStudyGuideSectionsToGraph,
  buildFallbackKnowledgeGraph,
  buildKnowledgeGraphPromptContext,
  convertKnowledgeGraphToMindMap,
  findPrerequisiteAncestors,
  identifyRootPrerequisiteGap,
  isKnowledgeGraphFresh,
  mergeExtractedGraphChunks,
  migrateKnowledgeGraphSchema,
  resolveQuestionKnowledgeContext,
  updateKnowledgeGraphMastery,
  validateCrossArtifactConsistency,
  validateKnowledgeGraphIntegrity,
} from '../src/utils/knowledgeGraph';
import {
  buildLearnerAdaptiveProfile,
  formatLearnerProfilePromptBlock,
} from '../src/utils/learnerProfile';
import { parseImportedStudySetJson } from '../src/utils/exportImport';
import { computeMaterialFingerprint, sanitizeLoadedStudySets } from '../src/utils/storage';

function makeMaterial(
  id: string,
  title: string,
  content: string,
  sourceType: MaterialItem['sourceType'] = 'upload'
): MaterialItem {
  return {
    id,
    sourceType,
    title,
    content,
    charCount: content.length,
    createdAt: Date.now(),
  };
}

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

  it('ConceptIdentityRegistry provides deterministic canonical identity, resolves synonyms/aliases, and supports disambiguation', () => {
    const registry = new ConceptIdentityRegistry();

    // Register a concept with aliases
    const nodeA = registry.register({
      label: 'Aturan Rantai',
      canonicalName: 'Aturan Rantai Kalkulus',
      aliases: ['Chain Rule', 'aturan-rantai', 'diferensiasi rantai'],
      domainId: 'kalkulus',
      disambiguation: 'kalkulus diferensial turunan komposisi',
    });

    assert.ok(nodeA.id.startsWith('kg_c_'));
    assert.equal(nodeA.canonicalName, 'Aturan Rantai Kalkulus');
    assert.ok(nodeA.aliases.includes('chain rule'));

    // Resolve by identical label
    assert.equal(registry.resolve('Aturan Rantai'), nodeA.id);
    // Resolve by alias
    assert.equal(registry.resolve('Chain Rule'), nodeA.id);
    assert.equal(registry.resolve('aturan-rantai'), nodeA.id);
    assert.equal(registry.resolve('Diferensiasi Rantai'), nodeA.id);

    // Resolve or create: should return existing ID for known alias
    const resolvedExisting = registry.resolveOrCreate({
      label: 'chain rule',
      domainId: 'kalkulus',
    });
    assert.equal(resolvedExisting.id, nodeA.id);

    // Disambiguation for homonyms in different domains
    const nodeB = registry.register({
      label: 'Aturan Rantai',
      canonicalName: 'Aturan Rantai Probabilitas',
      aliases: ['Chain Rule (Probability)', 'aturan perkalian beruntun'],
      domainId: 'probabilitas',
      disambiguation: 'probabilitas bersama P(A,B)',
    });

    assert.notEqual(nodeA.id, nodeB.id);
    assert.equal(registry.resolve('aturan perkalian beruntun'), nodeB.id);
    assert.equal(registry.resolve('Aturan Rantai', 'probabilitas'), nodeB.id);
    assert.equal(registry.resolve('Aturan Rantai', 'kalkulus'), nodeA.id);
  });

  it('detects cycles in prerequisite edges, converts back-edges to RELATED_TO, and guarantees DAG for prerequisite traversal', () => {
    // Construct intentional cycle: A -> B -> C -> A in PREREQUISITE_OF
    const rawCycleGraph = {
      title: 'Cyclic Prerequisite Test Graph',
      rootNodeId: 'c_a',
      nodes: [
        {
          id: 'c_a',
          label: 'Konsep A',
          layer: 'hierarchy' as const,
          entityType: 'concept' as const,
          summary: 'Konsep awal',
          stage: 0,
          keywords: ['a'],
          evidenceIds: [],
          extractionMethod: 'direct' as const,
          confidence: 0.9,
        },
        {
          id: 'c_b',
          label: 'Konsep B',
          layer: 'learning_dependency' as const,
          entityType: 'concept' as const,
          summary: 'Konsep tengah',
          stage: 1,
          keywords: ['b'],
          evidenceIds: [],
          extractionMethod: 'direct' as const,
          confidence: 0.9,
        },
        {
          id: 'c_c',
          label: 'Konsep C',
          layer: 'learning_dependency' as const,
          entityType: 'concept' as const,
          summary: 'Konsep akhir',
          stage: 2,
          keywords: ['c'],
          evidenceIds: [],
          extractionMethod: 'direct' as const,
          confidence: 0.9,
        },
      ],
      edges: [
        {
          id: 'e_ab',
          from: 'c_a',
          to: 'c_b',
          relationType: 'PREREQUISITE_OF' as const,
          layer: 'learning_dependency' as const,
          label: 'A prasyarat B',
          extractionMethod: 'direct' as const,
          confidence: 0.9,
        },
        {
          id: 'e_bc',
          from: 'c_b',
          to: 'c_c',
          relationType: 'PREREQUISITE_OF' as const,
          layer: 'learning_dependency' as const,
          label: 'B prasyarat C',
          extractionMethod: 'direct' as const,
          confidence: 0.9,
        },
        {
          id: 'e_ca', // Back-edge forming cycle!
          from: 'c_c',
          to: 'c_a',
          relationType: 'PREREQUISITE_OF' as const,
          layer: 'learning_dependency' as const,
          label: 'C prasyarat A (siklus)',
          extractionMethod: 'direct' as const,
          confidence: 0.9,
        },
      ],
      evidence: [],
    };

    const validated = validateKnowledgeGraphIntegrity(rawCycleGraph);

    // The cycle back-edge should be demoted to RELATED_TO, NOT crashing or infinite looping
    const backEdge = validated.graph.edges.find((e) => e.from === 'c_c' && e.to === 'c_a');
    assert.ok(backEdge, 'Back-edge must still exist in the graph');
    assert.equal(
      backEdge!.relationType,
      'RELATED_TO',
      'Cyclic prerequisite back-edge must be demoted to RELATED_TO to ensure DAG'
    );
    assert.ok(
      validated.warnings.some((w) => w.includes('Siklus prasyarat')),
      'Must emit pedagogical cycle warning'
    );

    // Ancestor traversal must terminate cleanly without infinite recursion
    const ancestorsA = findPrerequisiteAncestors(validated.graph, 'c_a');
    assert.ok(Array.isArray(ancestorsA));
    assert.equal(ancestorsA.length, 0); // c_a is now the root of prerequisites

    const ancestorsC = findPrerequisiteAncestors(validated.graph, 'c_c');
    assert.ok(Array.isArray(ancestorsC));
    assert.equal(ancestorsC.length, 2);
    assert.equal(ancestorsC[0].id, 'c_a');
    assert.equal(ancestorsC[1].id, 'c_b');
  });

  it('computes multi-dimensional coverage metrics (hierarchy, concept, evidence) and detects isolated nodes', () => {
    const kg = buildSampleKnowledgeGraph();

    // Add an isolated node with no edges
    const kgWithIsolated: KnowledgeGraphData = {
      ...kg,
      nodes: [
        ...kg.nodes,
        {
          id: 'kg_isolated_1',
          label: 'Konsep Terisolasi',
          layer: 'conceptual',
          entityType: 'concept',
          summary: 'Konsep tanpa keterhubungan',
          stage: 1,
          keywords: ['terisolasi'],
          evidenceIds: [],
          extractionMethod: 'direct',
          confidence: 0.8,
        },
      ],
    };

    const outlines: DocumentChapterOutline[] = [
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

    const audit = auditKnowledgeGraphCoverage(kgWithIsolated, outlines, 'Kalkulus Diferensial');
    assert.ok(audit.hierarchyCoveragePercent !== undefined);
    assert.ok(audit.conceptualCoveragePercent !== undefined);
    assert.ok(audit.learningDependencyCoveragePercent !== undefined);
    assert.ok(audit.evidenceCoveragePercent !== undefined);
    assert.equal(audit.isolatedNodeCount, 1);
    assert.ok(audit.missingRelationshipsDetected.some((m) => m.includes('Konsep Terisolasi')));
  });

  it('builds honest synthetic fallback without fabricated source page numbers and marks verificationStatus as generated/unverified', () => {
    const dummySet: StudySet = {
      id: 'set-honesty-test',
      title: 'Termodinamika Dasar',
      promptTopic: 'Hukum Pertama dan Kedua Termodinamika, Entropi, dan Efisiensi Carnot',
      language: 'id',
      subjectFocus: 'general',
      materials: [
        makeMaterial(
          'mat_1',
          'Catatan Kuliah Termodinamika.txt',
          'Hukum 1 Termodinamika menyatakan kekekalan energi dU = dQ - dW. Siklus Carnot memiliki efisiensi maksimum.',
          'paste'
        ),
      ],
      questions: [],
      flashcards: [],
      studyGuide: null,
      mindMap: null,
      knowledgeGraph: null,
      mistakes: [],
      weakSpotAnalysis: null,
      level: 1,
      xpPercent: 0,
      masteryStars: 0,
      barCompleted: 0,
      barBaseTarget: 20,
      barRemedialAdded: 0,
      likertLevel: 3,
      enabledIndicators: ['bloom_depth'],
      updatedAt: Date.now(),
    };

    const fallbackKg = buildFallbackKnowledgeGraph(dummySet);

    // Must be synthetic_fallback
    assert.ok(fallbackKg.nodes.length >= 3);
    for (const node of fallbackKg.nodes) {
      assert.equal(node.extractionMethod, 'synthetic_fallback');
      assert.equal(node.confidence, 0.55);
    }

    // Evidence must NOT invent fake sourcePageNumber!
    assert.ok(fallbackKg.evidence.length >= 1);
    for (const ev of fallbackKg.evidence) {
      assert.equal(ev.extractionMethod, 'synthetic_fallback');
      assert.equal(ev.verificationStatus, 'generated');
      assert.equal(ev.verified, false);
      assert.equal(ev.sourcePageNumber, undefined, 'Synthetic fallback must NOT fabricate page numbers');
    }

    // Coverage audit must reflect honest unverified status
    assert.equal(fallbackKg.coverageAudit?.overallStatus, 'unverified');
    assert.equal(fallbackKg.coverageAudit?.coverageScorePercent, 45);
  });

  it('validates cross-artifact consistency across Knowledge Graph, Study Guide, Question Bank, and Mind Map', () => {
    const kg = buildSampleKnowledgeGraph();
    const validSet: StudySet = {
      ...makeStudySet(kg, [
        makeQuestion({
          id: 'q1',
          targetConceptIds: ['kg_c_aturan_rantai'],
          sourceMaterialId: 'mat_real',
        }),
      ]),
      materials: [
        makeMaterial('mat_real', 'Buku Ajar.pdf', 'Materi Turunan dan Aturan Rantai', 'upload'),
      ],
      studyGuide: {
        overview: 'Overview ringkasan',
        sections: [
          {
            title: 'Bab Turunan',
            summary: 'Ringkasan',
            keyPoints: ['Aturan rantai'],
            glossary: [],
            conceptIds: ['kg_c_aturan_rantai'],
          },
        ],
        checklist: [],
        materialFingerprint: 'fp-123',
        generatedAt: Date.now(),
        modelId: 'test-model',
      },
    };

    // Valid set should pass cross artifact consistency
    const cleanAudit = validateCrossArtifactConsistency(validSet);
    assert.ok(cleanAudit.isValid);
    assert.equal((cleanAudit.danglingConceptIdsInQuestions ?? []).length, 0);
    assert.equal((cleanAudit.danglingConceptIdsInStudyGuide ?? []).length, 0);
    assert.equal((cleanAudit.unsupportedSourceMaterialIds ?? []).length, 0);

    // Introduce invalid/dangling concept IDs and missing source material
    const brokenSet: StudySet = {
      ...validSet,
      questions: [
        makeQuestion({
          id: 'q_broken',
          targetConceptIds: ['kg_c_ghost_concept_xyz'],
          sourceMaterialId: 'mat_ghost_404',
        }),
      ],
      studyGuide: {
        ...validSet.studyGuide!,
        sections: [
          {
            title: 'Ghost Section',
            summary: 'Summary',
            keyPoints: [],
            glossary: [],
            conceptIds: ['kg_c_missing_concept_abc'],
          },
        ],
      },
    };

    const brokenAudit = validateCrossArtifactConsistency(brokenSet);
    assert.equal(brokenAudit.isValid, false);
    assert.ok((brokenAudit.danglingConceptIdsInQuestions ?? []).includes('kg_c_ghost_concept_xyz'));
    assert.ok((brokenAudit.danglingConceptIdsInStudyGuide ?? []).includes('kg_c_missing_concept_abc'));
    assert.ok((brokenAudit.unsupportedSourceMaterialIds ?? []).includes('mat_ghost_404'));
  });

  it('tracks versioning, detects stale artifacts upon material modification, and computes robust fingerprints', () => {
    const kg = buildSampleKnowledgeGraph();
    const setA: StudySet = {
      ...makeStudySet(kg, []),
      materials: [
        makeMaterial(
          'mat_doc',
          'Fisika Kuantum.pdf',
          'Prinsip ketidakpastian Heisenberg menyatakan delta x * delta p >= hbar / 2.',
          'upload'
        ),
      ],
    };

    const fpA = computeMaterialFingerprint(setA);
    assert.ok(typeof fpA === 'string' && fpA.length >= 8);

    // Same content produces identical fingerprint
    const fpA2 = computeMaterialFingerprint(setA);
    assert.equal(fpA, fpA2);

    // Changing content modifies fingerprint
    const setB: StudySet = {
      ...setA,
      materials: [
        makeMaterial(
          'mat_doc',
          'Fisika Kuantum.pdf',
          'Materi telah direvisi dengan tambahan persamaan Schrodinger 1 dimensi.',
          'upload'
        ),
      ],
    };
    const fpB = computeMaterialFingerprint(setB);
    assert.notEqual(fpA, fpB);

    // Equal-length single-character edit must also change fingerprint
    const setEqualLen: StudySet = {
      ...setA,
      materials: [
        makeMaterial(
          'mat_doc',
          'Fisika Kuantum.pdf',
          'Prinsip ketidakpastian Heisenberg menyatakan delta x * delta p >= hbar / 4.',
          'upload'
        ),
      ],
    };
    assert.equal(setEqualLen.materials[0].charCount, setA.materials[0].charCount);
    assert.notEqual(computeMaterialFingerprint(setEqualLen), fpA);

    // Stale artifacts detection
    const setWithStaleGraph: StudySet = {
      ...setB,
      knowledgeGraph: {
        ...kg,
        sourceFingerprint: fpA, // Older fingerprint!
        staleArtifacts: {},
      },
    };

    const crossAudit = validateCrossArtifactConsistency(setWithStaleGraph);
    assert.ok((crossAudit.staleArtifacts ?? []).includes('knowledgeGraph'));
    assert.ok((crossAudit.warnings ?? []).some((w) => w.includes('Sidik jari')));
  });

  it('ConceptIdentityRegistry prevents cross-domain merges, preserves ID on rename, avoids slug collision, and logs ambiguous lookups', () => {
    const registry = new ConceptIdentityRegistry();

    // Same canonicalName across distinct domains must yield distinct IDs (no overwrite)
    const cellBio = registry.register({ canonicalName: 'Sel', domainId: 'biologi' });
    const cellElec = registry.register({ canonicalName: 'Sel', domainId: 'elektrokimia' });
    assert.notEqual(cellBio.id, cellElec.id);
    assert.equal(registry.resolve('Sel', 'biologi'), cellBio.id);
    assert.equal(registry.resolve('Sel', 'elektrokimia'), cellElec.id);

    // resolveOrCreate with a third conflicting domain creates a new entry instead of merging
    const cellSheet = registry.resolveOrCreate({ label: 'Sel', domainId: 'spreadsheet' });
    assert.equal(cellSheet.isNew, true);
    assert.notEqual(cellSheet.conceptId, cellBio.id);
    assert.notEqual(cellSheet.conceptId, cellElec.id);

    // Unscoped lookup records an ambiguous decision
    registry.resolve('Sel');
    assert.ok(registry.getUnresolvedCases().some((d) => d.input === 'Sel' && d.outcome === 'ambiguous'));

    // rename preserves canonical ID and keeps old name resolvable as an alias
    const renamed = registry.rename(cellBio.id, 'Sel Hidup (Unit Biologis)');
    assert.ok(renamed);
    assert.equal(renamed!.conceptId, cellBio.id);
    assert.equal(registry.resolve('Sel Hidup (Unit Biologis)'), cellBio.id);
    assert.equal(registry.resolve('Sel', 'biologi'), cellBio.id);
    assert.ok(renamed!.aliases.includes('sel'));
  });

  it('preserves homonyms & semantic cycles while enforcing DAG on DEPENDS_ON and strict provenance rules', () => {
    const res = validateKnowledgeGraphIntegrity(
      {
        title: 'Strict Validation',
        nodes: [
          {
            id: 'n_normal_stat',
            label: 'Distribusi',
            domainId: 'statistika',
            layer: 'conceptual',
            entityType: 'concept',
            summary: 'Sebaran probabilitas.',
            stage: 0,
            keywords: [],
            evidenceIds: [],
            extractionMethod: 'direct',
            confidence: 0.9,
          },
          {
            id: 'n_normal_econ',
            label: 'Distribusi',
            domainId: 'ekonomi',
            layer: 'conceptual',
            entityType: 'concept',
            summary: 'Penyaluran barang.',
            stage: 0,
            keywords: [],
            evidenceIds: [],
            extractionMethod: 'direct',
            confidence: 0.9,
          },
        ],
        edges: [
          // Semantic cycle (must be preserved)
          {
            id: 'sem_1',
            from: 'n_normal_stat',
            to: 'n_normal_econ',
            relationType: 'APPLIED_IN',
            layer: 'conceptual',
            label: 'diterapkan pada',
            extractionMethod: 'inferred',
            confidence: 0.75,
          },
          {
            id: 'sem_2',
            from: 'n_normal_econ',
            to: 'n_normal_stat',
            relationType: 'RELATED_TO',
            layer: 'conceptual',
            label: 'terkait dengan',
            extractionMethod: 'inferred',
            confidence: 0.75,
          },
          // DEPENDS_ON cycle (must be broken)
          {
            id: 'dep_1',
            from: 'n_normal_stat',
            to: 'n_normal_econ',
            relationType: 'DEPENDS_ON',
            layer: 'learning_dependency',
            label: 'bergantung pada',
            extractionMethod: 'direct',
            confidence: 0.85,
          },
          {
            id: 'dep_2',
            from: 'n_normal_econ',
            to: 'n_normal_stat',
            relationType: 'DEPENDS_ON',
            layer: 'learning_dependency',
            label: 'bergantung pada',
            extractionMethod: 'direct',
            confidence: 0.85,
          },
        ],
        evidence: [
          {
            id: 'ev_inf',
            kind: 'principle',
            title: 'Inferensi',
            content: 'Klaim hasil inferensi.',
            extractionMethod: 'inferred',
            verified: true, // must be forced false
            confidence: 0.99, // must be capped <= 0.8
            relatedConceptIds: ['n_normal_stat'],
          },
          {
            id: 'ev_missing_status',
            kind: 'fact',
            title: 'Tanpa status',
            content: 'Klaim tanpa status verifikasi.',
            extractionMethod: 'direct',
            confidence: 0.8,
            verified: undefined as unknown as boolean,
          },
          {
            id: 'ev_synth',
            kind: 'definition',
            title: 'Sintetis',
            content: 'Ringkasan buatan.',
            sourcePageNumber: 42, // must be stripped
            extractionMethod: 'synthetic_fallback',
            verified: true, // must be forced false
            confidence: 0.95, // must be capped <= 0.6
          },
          {
            id: 'ev_bad_mat',
            kind: 'fact',
            title: 'Materi tidak dikenal',
            content: 'Merujuk dokumen fiktif.',
            sourceMaterialId: 'mat_does_not_exist',
            extractionMethod: 'direct',
            verified: true,
            confidence: 0.9,
          },
        ],
      },
      { validMaterialIds: ['mat_valid'] }
    );

    // Homonyms in different domains stay distinct
    assert.equal(res.graph.nodes.length, 2);
    // Semantic cycle preserved
    assert.ok(res.graph.edges.some((e) => e.from === 'n_normal_stat' && e.to === 'n_normal_econ' && e.relationType === 'APPLIED_IN'));
    assert.ok(res.graph.edges.some((e) => e.from === 'n_normal_econ' && e.to === 'n_normal_stat' && e.relationType === 'RELATED_TO'));
    // DEPENDS_ON cycle broken
    assert.ok(res.pedagogicalCyclesDetected.length >= 1);
    assert.equal(res.graph.edges.filter((e) => e.relationType === 'DEPENDS_ON').length, 1);

    // Strict provenance checks
    const evInf = res.graph.evidence.find((e) => e.id === 'ev_inf')!;
    assert.equal(evInf.verified, false);
    assert.equal(evInf.verificationStatus, 'inferred');
    assert.ok(evInf.confidence <= 0.8);
    // Explicit relatedConceptIds attached ev_inf to n_normal_stat
    assert.ok(res.graph.nodes.find((n) => n.id === 'n_normal_stat')!.evidenceIds.includes('ev_inf'));

    const evMissing = res.graph.evidence.find((e) => e.id === 'ev_missing_status')!;
    assert.equal(evMissing.verificationStatus, 'unverified');
    assert.equal(evMissing.verified, false);

    const evSynth = res.graph.evidence.find((e) => e.id === 'ev_synth')!;
    assert.equal(evSynth.verificationStatus, 'generated');
    assert.equal(evSynth.verified, false);
    assert.equal(evSynth.sourcePageNumber, undefined);
    assert.ok(evSynth.confidence <= 0.6);

    const evBad = res.graph.evidence.find((e) => e.id === 'ev_bad_mat')!;
    assert.equal(evBad.verificationStatus, 'unresolved');
    assert.equal(evBad.verified, false);
    assert.ok(res.provenanceAnomalies.some((a) => a.includes('mat_does_not_exist')));

    // Empty graph placeholder is synthetic_fallback / generated
    const emptyRes = validateKnowledgeGraphIntegrity({ title: 'Kosong', nodes: [], edges: [], evidence: [] });
    assert.equal(emptyRes.graph.nodes[0].extractionMethod, 'synthetic_fallback');
    assert.equal(emptyRes.graph.nodes[0].verificationStatus, 'generated');

    // Multi-material fallback KG must NOT blindly assign materials[0].id
    const multiSet: StudySet = {
      ...makeStudySet(emptyRes.graph, []),
      promptTopic: 'Aljabar, Geometri, Trigonometri',
      materials: [
        makeMaterial('mat_a', 'Doc A', 'Konten A'),
        makeMaterial('mat_b', 'Doc B', 'Konten B'),
      ],
    };
    const multiFb = buildFallbackKnowledgeGraph(multiSet);
    assert.ok(multiFb.evidence.every((e) => e.sourceMaterialId === undefined));
  });

  it('mergeExtractedGraphChunks merges aliases across chunks, preserves colliding evidence IDs, resolves cross-chunk edges, recovers failed chunks, and retains existing IDs/mastery', () => {
    const priorKg = buildSampleKnowledgeGraph();
    priorKg.version = 1;
    priorKg.nodes = priorKg.nodes.map((n) =>
      n.id === 'kg_c_aturan_rantai' ? { ...n, aliases: ['Chain Rule'], masteryScore: 77 } : n
    );

    const merged = mergeExtractedGraphChunks({
      title: 'Kalkulus Terpadu',
      subjectFocus: 'mathematics',
      existingGraph: priorKg,
      validMaterialIds: ['mat_1', 'mat_2'],
      chunks: [
        {
          chunkIndex: 0,
          ok: true,
          sourceMaterialId: 'mat_1',
          data: {
            nodes: [
              {
                id: 'local_limit',
                label: 'Limit Fungsi',
                layer: 'hierarchy',
                entityType: 'concept',
                summary: 'Nilai pendekatan fungsi.',
                stage: 0,
                keywords: ['limit'],
                evidenceIds: ['ev_1'],
                extractionMethod: 'direct',
                confidence: 0.9,
              },
              {
                id: 'local_chain_1',
                label: 'Aturan Rantai',
                aliases: ['Chain Rule'],
                layer: 'conceptual',
                entityType: 'procedure',
                summary: 'Diferensiasi fungsi komposisi.',
                stage: 2,
                keywords: ['rantai'],
                evidenceIds: [],
                extractionMethod: 'direct',
                confidence: 0.92,
              },
            ],
            edges: [],
            evidence: [
              {
                id: 'ev_1',
                kind: 'definition',
                title: 'Definisi Limit',
                content: 'lim_{x->a} f(x) = L',
                extractionMethod: 'direct',
                confidence: 0.9,
                verified: true,
              },
            ],
          },
        },
        {
          chunkIndex: 1,
          ok: false,
          error: 'Timeout simulasi pada segmen 2',
        },
        {
          chunkIndex: 2,
          ok: true,
          sourceMaterialId: 'mat_2',
          data: {
            nodes: [
              {
                id: 'local_chain_2',
                label: 'Chain Rule', // alias of Aturan Rantai in chunk 0!
                layer: 'conceptual',
                entityType: 'procedure',
                summary: 'Diferensiasi fungsi komposisi bertingkat untuk turunan berantai.',
                stage: 2,
                keywords: ['komposisi'],
                evidenceIds: ['ev_1'], // collides with chunk 0's ev_1
                extractionMethod: 'direct',
                confidence: 0.95,
              },
              {
                id: 'local_deriv',
                label: 'Turunan Implisit',
                layer: 'conceptual',
                entityType: 'procedure',
                summary: 'Menerapkan aturan rantai pada persamaan implisit.',
                stage: 3,
                keywords: ['implisit'],
                evidenceIds: [],
                extractionMethod: 'direct',
                confidence: 0.88,
              },
            ],
            edges: [
              {
                id: 'e_cross_1',
                from: 'local_limit', // from chunk 0
                to: 'local_chain_2',
                relationType: 'PREREQUISITE_OF',
                layer: 'learning_dependency',
                label: 'prasyarat untuk',
                extractionMethod: 'direct',
                confidence: 0.9,
              },
              {
                id: 'e_cross_2',
                from: 'local_chain_2',
                to: 'local_deriv',
                relationType: 'PREREQUISITE_OF',
                layer: 'learning_dependency',
                label: 'prasyarat untuk',
                extractionMethod: 'direct',
                confidence: 0.9,
              },
            ],
            evidence: [
              {
                id: 'ev_1',
                kind: 'formula',
                title: 'Rumus Chain Rule',
                content: 'dy/dx = (dy/du)(du/dx)',
                extractionMethod: 'direct',
                confidence: 0.95,
                verified: true,
              },
            ],
          },
        },
      ],
    });

    // Alias collapsed into single node (Limit, Aturan Rantai, Turunan Implisit = 3)
    assert.equal(merged.graph.nodes.length, 3);
    assert.equal(merged.graph.version, 2);
    assert.deepEqual(merged.failedChunkIndices, [1]);

    // Preserved existing canonical ID & masteryScore from priorKg
    const chain = merged.graph.nodes.find((n) => n.id === 'kg_c_aturan_rantai')!;
    assert.ok(chain);
    assert.equal(chain.masteryScore, 77);
    assert.ok(chain.keywords.includes('rantai') && chain.keywords.includes('komposisi'));

    // Both colliding ev_1 items preserved with distinct IDs
    assert.equal(merged.graph.evidence.length, 2);
    assert.equal(chain.evidenceIds.length, 1);

    // Cross-chunk edge resolved cleanly
    assert.ok(
      merged.graph.edges.some(
        (e) => e.from === 'kg_c_limit_fungsi' && e.to === 'kg_c_aturan_rantai'
      )
    );

    // Chunk recovery telemetry
    const audit = merged.graph.coverageAudit!;
    assert.equal(audit.sourceChunksProcessed, 3);
    assert.equal(audit.sourceChunksExtracted, 2);
    assert.equal(audit.unresolvedChunksCount, 1);
    assert.equal(audit.overallStatus, 'pass_with_warnings');
  });

  it('bindStudyGuideSectionsToGraph honors explicit conceptIds/aliases and populates linkage metadata', () => {
    const kg = buildSampleKnowledgeGraph();
    kg.nodes = kg.nodes.map((n) =>
      n.id === 'kg_c_aturan_rantai'
        ? { ...n, aliases: ['Chain Rule'], sourceMaterialId: 'mat_calc' }
        : n
    );

    const sections = bindStudyGuideSectionsToGraph(
      [
        {
          title: 'Pengantar',
          summary: 'Tidak menyebut kata kunci secara eksplisit.',
          keyPoints: ['Dasar'],
          glossary: [],
          conceptIds: ['kg_c_fungsi_komposisi'],
        },
        {
          title: 'Bagian Lanjutan',
          summary: 'Menyebut Fungsi namun dipetakan eksplisit ke alias Chain Rule.',
          keyPoints: ['Lanjutan'],
          glossary: [],
          conceptIds: ['Chain Rule'], // alias resolution must win over naive text match "Fungsi"
        },
      ],
      kg
    );

    assert.equal(sections[0].sectionId, 'sec-1');
    assert.deepEqual(sections[0].conceptIds, ['kg_c_fungsi_komposisi']);
    assert.equal(sections[1].sectionId, 'sec-2');
    assert.deepEqual(sections[1].conceptIds, ['kg_c_aturan_rantai']);
    assert.ok((sections[1].prerequisiteIds ?? []).includes('kg_c_fungsi_komposisi'));
    assert.ok((sections[1].evidenceIds ?? []).includes('ev_chain_1'));
    assert.deepEqual(sections[1].sourceMaterialIds, ['mat_calc']);
    assert.ok((sections[1].relatedSectionIds ?? []).includes('sec-1'));
    assert.equal(
      kg.nodes.find((n) => n.id === 'kg_c_aturan_rantai')!.relatedStudyGuideSectionIndex,
      1
    );
  });

  it('checks graph freshness and migrates legacy v1 graphs across migration, import, and storage load', () => {
    const mat = makeMaterial('mat_v1', 'Biologi.pdf', 'Fotosintesis mengubah cahaya menjadi glukosa.');
    const set = { ...makeStudySet(buildSampleKnowledgeGraph(), []), materials: [mat] };
    const fp = computeMaterialFingerprint(set);

    const legacyV1: Partial<KnowledgeGraphData> = {
      ...set.knowledgeGraph!,
      schemaVersion: 1,
      sourceFingerprint: undefined,
      version: undefined,
    };

    assert.equal(isKnowledgeGraphFresh(legacyV1 as KnowledgeGraphData, set), false);

    const migrated = migrateKnowledgeGraphSchema(legacyV1, set);
    assert.equal(migrated.schemaVersion, KG_SCHEMA_VERSION);
    assert.equal(migrated.migratedFromSchemaVersion, 1);
    assert.equal(migrated.version, 1);
    assert.equal(migrated.sourceFingerprint, fp);
    assert.equal(migrated.nodes.length, set.knowledgeGraph!.nodes.length);
    assert.equal(isKnowledgeGraphFresh(migrated, set), true);

    // Fallback graphs are never considered fresh
    assert.equal(isKnowledgeGraphFresh({ ...migrated, isLocalFallback: true }, set), false);

    // sanitizeLoadedStudySets flags staleArtifacts when fingerprint mismatches
    const staleLoaded = sanitizeLoadedStudySets([
      {
        ...set,
        knowledgeGraph: {
          ...migrated,
          sourceFingerprint: 'kg_v2::pipe_v2::old_hash',
        },
      },
    ]);
    assert.equal(staleLoaded[0].knowledgeGraph?.staleArtifacts?.studyGuide, true);
    assert.equal(staleLoaded[0].knowledgeGraph?.staleArtifacts?.questions, true);
    assert.equal(staleLoaded[0].knowledgeGraph?.staleArtifacts?.mindMap, true);

    // parseImportedStudySetJson also migrates legacy v1 graphs
    const imported = parseImportedStudySetJson(
      JSON.stringify({ ...set, knowledgeGraph: legacyV1 })
    );
    assert.equal(imported.knowledgeGraph?.schemaVersion, KG_SCHEMA_VERSION);
    assert.equal(imported.knowledgeGraph?.migratedFromSchemaVersion, 1);
  });

  it('end-to-end integration: hierarchy -> chunk merge -> guide & mindmap & question binding -> mutation -> stale detection -> regeneration', () => {
    const rawText = [
      'Bab 1: Energetika',
      'Energi kinetik bergantung pada massa dan kuadrat kecepatan.',
      'Bab 2: Usaha',
      'Usaha sama dengan perubahan energi kinetik benda.',
      'Bab 3: Daya',
      'Daya adalah laju usaha yang dilakukan tiap satuan waktu.',
    ].join('\n');
    const mat = makeMaterial('mat_phys', 'Fisika Dasar.pdf', rawText);
    const hierarchy = buildDocumentHierarchy(mat.id, mat.title, mat.content);

    const baseSet: StudySet = {
      ...makeStudySet(buildSampleKnowledgeGraph(), []),
      title: 'Fisika Dasar',
      materials: [mat],
      knowledgeGraph: null,
      mindMap: null,
    };
    const fp1 = computeMaterialFingerprint(baseSet);

    const { graph: kgV1 } = mergeExtractedGraphChunks({
      title: 'Fisika Dasar',
      subjectFocus: 'general',
      outlines: hierarchy.docMap.outlines,
      sourceFingerprint: fp1,
      validMaterialIds: [mat.id],
      rawSourceSample: rawText,
      chunks: [
        {
          chunkIndex: 0,
          ok: true,
          sourceMaterialId: mat.id,
          data: {
            nodes: [
              {
                id: 'n_ek',
                label: 'Energi Kinetik',
                chapterTitle: 'Bab 1: Energetika',
                layer: 'conceptual',
                entityType: 'concept',
                summary: 'Energi gerak benda.',
                stage: 0,
                keywords: ['energi', 'kinetik'],
                evidenceIds: ['ev_ek'],
                extractionMethod: 'direct',
                confidence: 0.92,
              },
              {
                id: 'n_w',
                label: 'Usaha',
                chapterTitle: 'Bab 2: Usaha',
                layer: 'conceptual',
                entityType: 'concept',
                summary: 'Perubahan energi kinetik.',
                stage: 1,
                keywords: ['usaha'],
                evidenceIds: [],
                extractionMethod: 'direct',
                confidence: 0.92,
              },
              {
                id: 'n_p',
                label: 'Daya',
                chapterTitle: 'Bab 3: Daya',
                layer: 'conceptual',
                entityType: 'concept',
                summary: 'Laju usaha per satuan waktu.',
                stage: 2,
                keywords: ['daya'],
                evidenceIds: [],
                extractionMethod: 'direct',
                confidence: 0.92,
              },
            ],
            edges: [
              {
                id: 'e_ek_w',
                from: 'n_ek',
                to: 'n_w',
                relationType: 'PREREQUISITE_OF',
                layer: 'learning_dependency',
                label: 'prasyarat untuk',
                extractionMethod: 'direct',
                confidence: 0.9,
              },
              {
                id: 'e_w_p',
                from: 'n_w',
                to: 'n_p',
                relationType: 'PREREQUISITE_OF',
                layer: 'learning_dependency',
                label: 'prasyarat untuk',
                extractionMethod: 'direct',
                confidence: 0.9,
              },
            ],
            evidence: [
              {
                id: 'ev_ek',
                kind: 'formula',
                title: 'Energi Kinetik',
                content: 'Ek = 1/2 m v^2',
                sourceMaterialId: mat.id,
                extractionMethod: 'direct',
                confidence: 0.95,
                verified: true,
              },
            ],
          },
        },
      ],
    });
    kgV1.nodes[0].masteryScore = 88;

    const boundSections = bindStudyGuideSectionsToGraph(
      [
        { title: 'Energetika', summary: 'Ek', keyPoints: ['Ek'], glossary: [], conceptIds: ['kg_c_energi_kinetik'] },
        { title: 'Usaha & Daya', summary: 'W & P', keyPoints: ['W', 'P'], glossary: [], conceptIds: ['kg_c_usaha', 'kg_c_daya'] },
      ],
      kgV1
    );
    const mindMapV1 = convertKnowledgeGraphToMindMap(kgV1);
    assert.equal(mindMapV1.graphVersion, kgV1.version);

    const questionV1 = makeQuestion({
      id: 'q_phys_1',
      question: 'Hitung daya bila usaha 100 J dilakukan dalam 5 s.',
      targetConceptIds: ['kg_c_daya'],
      sourceMaterialId: mat.id,
      sourceMaterialIds: [mat.id],
      graphVersion: kgV1.version,
    });

    const syncedSet: StudySet = {
      ...baseSet,
      knowledgeGraph: kgV1,
      mindMap: mindMapV1,
      questions: [questionV1],
      studyGuide: {
        overview: 'Ringkasan fisika',
        sections: boundSections,
        checklist: [],
        materialFingerprint: fp1,
        graphId: kgV1.id,
        graphVersion: kgV1.version,
        generatedAt: Date.now(),
        modelId: 'test-model',
      },
    };

    const initialAudit = validateCrossArtifactConsistency(syncedSet);
    assert.equal(initialAudit.isValid, true);
    assert.equal(initialAudit.overallStatus, 'pass');

    // Mutate source material
    const mutatedSet: StudySet = {
      ...syncedSet,
      materials: [
        makeMaterial('mat_phys', 'Fisika Dasar.pdf', `${rawText}\nBab 4: Momentum\nMomentum p = m * v.`),
      ],
    };
    const staleAudit = validateCrossArtifactConsistency(mutatedSet);
    assert.ok((staleAudit.staleArtifacts ?? []).includes('knowledgeGraph'));
    assert.equal(isKnowledgeGraphFresh(mutatedSet.knowledgeGraph, mutatedSet), false);

    // Regenerate with existingGraph -> version increments, canonical ID & mastery preserved, old artifacts flagged stale
    const fp2 = computeMaterialFingerprint(mutatedSet);
    const { graph: kgV2 } = mergeExtractedGraphChunks({
      title: 'Fisika Dasar',
      subjectFocus: 'general',
      existingGraph: kgV1,
      sourceFingerprint: fp2,
      validMaterialIds: [mat.id],
      chunks: [
        {
          chunkIndex: 0,
          ok: true,
          sourceMaterialId: mat.id,
          data: {
            nodes: kgV1.nodes.map((n) => ({ ...n, id: `re_${n.label}`, masteryScore: undefined })),
            edges: [
              {
                id: 're_e1',
                from: 'Energi Kinetik',
                to: 'Usaha',
                relationType: 'PREREQUISITE_OF',
                layer: 'learning_dependency',
                label: 'prasyarat untuk',
                extractionMethod: 'direct',
                confidence: 0.9,
              },
            ],
            evidence: [],
          },
        },
      ],
    });
    assert.equal(kgV2.version, 2);
    assert.equal(kgV2.id, kgV1.id);
    assert.equal(kgV2.nodes.find((n) => n.id === 'kg_c_energi_kinetik')?.masteryScore, 88);

    const postRegenAudit = validateCrossArtifactConsistency({
      ...mutatedSet,
      knowledgeGraph: kgV2,
    });
    assert.ok((postRegenAudit.staleArtifacts ?? []).includes('studyGuide'));
    assert.ok((postRegenAudit.staleArtifacts ?? []).includes('mindMap'));
    assert.ok((postRegenAudit.staleArtifacts ?? []).includes('questions'));
  });
});

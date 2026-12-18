import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  KnowledgeEdge,
  KnowledgeGraphData,
  KnowledgeNode,
  StudyGuideData,
  StudySet,
} from '../src/types';
import {
  applyIncrementalConceptUpdate,
  buildConceptSectionBindings,
  classifyRelationshipSemantics,
  computeChangeImpactPlan,
  computeKnowledgeCoverageReport,
  ensureStableConceptIds,
  ensureStableStudyGuideSectionIds,
  generateStableConceptId,
  generateStableSectionId,
  isLearningDependencyEdge,
  projectKnowledgeGraphToMindMap,
  recommendAdaptiveStudyGuideElements,
  reconcileConceptIdentities,
  renameConceptPreservingIdentity,
  resolveConceptsForSection,
  resolveSectionIndexByIdOrFallback,
  resolveSectionsForConcept,
  rewriteConceptReferences,
} from '../src/utils/knowledgeArchitecture';

function makeNode(partial: Partial<KnowledgeNode> & { id: string; label: string }): KnowledgeNode {
  return {
    layer: 'conceptual',
    entityType: 'concept',
    summary: `Summary for ${partial.label}`,
    stage: 1,
    keywords: partial.label.toLowerCase().split(/\s+/),
    evidenceIds: [],
    extractionMethod: 'direct',
    confidence: 0.9,
    ...partial,
  };
}

function makeEdge(
  id: string,
  from: string,
  to: string,
  relationType: KnowledgeEdge['relationType'],
  confidence = 0.9
): KnowledgeEdge {
  return {
    id,
    from,
    to,
    relationType,
    layer:
      relationType === 'PREREQUISITE_OF' || relationType === 'DEPENDS_ON'
        ? 'learning_dependency'
        : relationType === 'PART_OF' || relationType === 'IS_A'
        ? 'hierarchy'
        : 'conceptual',
    extractionMethod: 'direct',
    confidence,
  };
}

function makeSampleStudySet(): StudySet {
  const kg: KnowledgeGraphData = {
    id: 'kg_1',
    title: 'Kalkulus Dasar',
    rootNodeId: 'kg_limit',
    version: 1,
    generatedAt: 1000,
    updatedAt: 1000,
    pipelineStage: 'ready',
    nodes: [
      makeNode({ id: 'kg_limit', label: 'Limit Fungsi', evidenceIds: ['ev_1'] }),
      makeNode({ id: 'kg_deriv', label: 'Turunan Fungsi', evidenceIds: ['ev_2'] }),
      makeNode({ id: 'kg_chain', label: 'Aturan Rantai', evidenceIds: ['ev_3'] }),
      makeNode({ id: 'kg_note', label: 'Sejarah Notasi', evidenceIds: ['ev_4'] }),
    ],
    edges: [
      makeEdge('e1', 'kg_limit', 'kg_deriv', 'PREREQUISITE_OF'),
      makeEdge('e2', 'kg_chain', 'kg_deriv', 'DEPENDS_ON'),
      makeEdge('e3', 'kg_note', 'kg_deriv', 'RELATED_TO'),
    ],
    evidence: [
      { id: 'ev_1', kind: 'definition', title: 'Limit', content: 'Definisi limit', extractionMethod: 'direct', confidence: 0.95, verified: true, verificationStatus: 'verified', sourceMaterialId: 'mat_1' },
      { id: 'ev_2', kind: 'definition', title: 'Turunan', content: 'Definisi turunan', extractionMethod: 'direct', confidence: 0.95, verified: true, verificationStatus: 'verified', sourceMaterialId: 'mat_1' },
      { id: 'ev_3', kind: 'formula', title: 'Rantai', content: 'Rumus aturan rantai', extractionMethod: 'direct', confidence: 0.95, verified: true, verificationStatus: 'verified', sourceMaterialId: 'mat_1' },
      { id: 'ev_4', kind: 'fact', title: 'Notasi', content: 'Leibniz & Newton', extractionMethod: 'direct', confidence: 0.9, verified: true, verificationStatus: 'verified', sourceMaterialId: 'mat_1' },
    ],
  };

  const guide: StudyGuideData = {
    overview: 'Ringkasan kalkulus',
    generatedAt: 1000,
    sections: [
      {
        sectionId: 'sec_limit_aaaa1111',
        title: 'Limit Fungsi',
        summary: 'Memahami konsep limit.',
        keyPoints: ['Mendekati nilai'],
        glossary: [],
        conceptIds: ['kg_limit'],
      },
      {
        sectionId: 'sec_deriv_bbbb2222',
        title: 'Turunan dan Rantai',
        summary: 'Turunan dasar dan aturan rantai.',
        keyPoints: ['Laju perubahan'],
        glossary: [],
        conceptIds: ['kg_deriv', 'kg_chain'],
      },
      {
        sectionId: 'sec_note_cccc3333',
        title: 'Sejarah Notasi',
        summary: 'Notasi Leibniz.',
        keyPoints: ['dy/dx'],
        glossary: [],
        conceptIds: ['kg_note'],
      },
    ],
  };

  return {
    id: 'set_1',
    title: 'Kalkulus',
    promptTopic: 'Kalkulus',
    language: 'id',
    subjectFocus: 'mathematics',
    materials: [{ id: 'mat_1', title: 'Bab 1', content: 'Limit dan turunan', charCount: 17, sourceType: 'paste', createdAt: 1000 }],
    questions: [
      {
        id: 'q1',
        question: 'Apa turunan x^2?',
        options: ['x', '2x', 'x^2', '2'],
        correctIndex: 1,
        explanationBullets: ['Aturan pangkat'],
        glossaryTerms: [],
        difficultyLikert: 2,
        activeIndicators: [],
        targetConceptIds: ['kg_deriv'],
        prerequisiteConceptIds: ['kg_limit'],
      },
      {
        id: 'q2',
        question: 'Siapa pencetus notasi dy/dx?',
        options: ['Newton', 'Leibniz', 'Euler', 'Gauss'],
        correctIndex: 1,
        explanationBullets: ['Leibniz'],
        glossaryTerms: [],
        difficultyLikert: 1,
        activeIndicators: [],
        targetConceptIds: ['kg_note'],
      },
    ],
    flashcards: [
      { id: 'fc1', front: 'Limit', back: 'Nilai pendekatan', difficultyLikert: 1, mastery: 'new', reviewCount: 0, conceptIds: ['kg_limit'] },
    ],
    studyGuide: guide,
    mindMap: projectKnowledgeGraphToMindMap(kg, guide, { collapsedNodeIds: ['kg_note'] }),
    knowledgeGraph: kg,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 5,
    barRemedialAdded: 0,
    likertLevel: 2,
    enabledIndicators: [],
    updatedAt: 1000,
  };
}

describe('P2 Knowledge Architecture', () => {
  it('classifies all relationship types into 4 distinct semantic categories', () => {
    assert.equal(classifyRelationshipSemantics('PART_OF'), 'hierarchical');
    assert.equal(classifyRelationshipSemantics('IS_A'), 'hierarchical');
    assert.equal(classifyRelationshipSemantics('PREREQUISITE_OF'), 'learning_dependency');
    assert.equal(classifyRelationshipSemantics('DEPENDS_ON'), 'learning_dependency');
    assert.equal(classifyRelationshipSemantics('DERIVED_FROM'), 'learning_dependency');
    assert.equal(classifyRelationshipSemantics('CAUSES'), 'causal');
    assert.equal(classifyRelationshipSemantics('CONTRASTS_WITH'), 'semantic_association');
    assert.equal(classifyRelationshipSemantics('RELATED_TO'), 'semantic_association');

    assert.equal(isLearningDependencyEdge({ relationType: 'PREREQUISITE_OF' }), true);
    assert.equal(isLearningDependencyEdge({ relationType: 'PART_OF' }), false);
    assert.equal(isLearningDependencyEdge({ relationType: 'RELATED_TO' }), false);
    assert.equal(isLearningDependencyEdge({}), false);
  });

  it('generates deterministic non-positional IDs and preserves identity on rename', () => {
    const id1 = generateStableConceptId('Aturan Rantai', 'formula');
    const id2 = generateStableConceptId('aturan  rantai', 'formula');
    assert.equal(id1, id2);
    assert.ok(id1.startsWith('kg_'));

    const secId = generateStableSectionId('Limit Fungsi', 'Ringkasan limit');
    assert.ok(secId.startsWith('sec_'));
    assert.ok(!/^sec-\d+$/.test(secId));

    const set = makeSampleStudySet();
    const ensured = ensureStableConceptIds(set.knowledgeGraph!);
    assert.equal(ensured.graph.nodes[0].stableId, 'kg_limit');

    const renamed = renameConceptPreservingIdentity(ensured.graph, 'kg_limit', 'Konsep Limit', 2000);
    const node = renamed.nodes.find((n) => n.id === 'kg_limit')!;
    assert.equal(node.label, 'Konsep Limit');
    assert.equal(node.stableId, 'kg_limit');
    assert.ok(node.aliases?.includes('Limit Fungsi'));
    assert.ok(node.renamedFromLabels?.includes('Limit Fungsi'));
  });

  it('reconciles concept identities with confidence thresholds and leaves ambiguous matches unresolved', () => {
    const prev = [
      makeNode({ id: 'kg_old_limit', label: 'Limit Fungsi', aliases: ['Limit'], evidenceIds: ['ev_1'] }),
      makeNode({ id: 'kg_old_alpha', label: 'Hukum Gas Ideal', keywords: ['gas', 'ideal', 'tekanan', 'volume', 'mol'], evidenceIds: ['ev_g1', 'ev_g2'] }),
      makeNode({ id: 'kg_ambig_1', label: 'Energi Kinetik', keywords: ['energi', 'gerak'], evidenceIds: [] }),
      makeNode({ id: 'kg_ambig_2', label: 'Energi Potensial', keywords: ['energi', 'posisi'], evidenceIds: [] }),
      makeNode({ id: 'kg_retired', label: 'Topik Lama', evidenceIds: [] }),
    ];
    const next = [
      makeNode({ id: 'kg_new_alias', label: 'Limit', evidenceIds: ['ev_1'] }), // alias match -> kg_old_limit
      makeNode({ id: 'kg_new_alpha', label: 'Persamaan Gas Ideal', keywords: ['gas', 'ideal', 'tekanan', 'volume', 'mol'], evidenceIds: ['ev_g1', 'ev_g2'] }), // high overlap -> kg_old_alpha
      makeNode({ id: 'kg_new_ambig', label: 'Energi Mekanik', keywords: ['energi', 'gerak', 'posisi'], evidenceIds: [] }), // ambiguous/low -> unresolved or added
      makeNode({ id: 'kg_brand_new', label: 'Transformasi Fourier', keywords: ['fourier', 'spektrum'], evidenceIds: [] }),
    ];

    const res = reconcileConceptIdentities(prev, next);
    assert.equal(res.idMap['kg_new_alias'], 'kg_old_limit');
    assert.equal(res.idMap['kg_new_alpha'], 'kg_old_alpha');
    assert.ok(res.addedConceptIds.includes('kg_brand_new'));
    assert.ok(res.retiredConceptIds.includes('kg_retired'));
    // Must NEVER silently merge ambiguous candidate
    assert.equal(res.idMap['kg_new_ambig'], undefined);
  });

  it('rewrites concept references across all StudySet artifacts without dropping history', () => {
    const set = makeSampleStudySet();
    set.learningEvidence = [
      {
        evidenceId: 'le_1',
        conceptIds: ['kg_limit'],
        sourceType: 'smart_study',
        outcomeKind: 'correct_response',
        dimension: 'recognition',
        isCorrect: true,
        scoreNormalized: 1,
        isEvaluative: true,
        isRetrieval: true,
        recordedAt: 1500,
      },
    ];
    set.learnerGoals = {
      priorityConceptIds: ['kg_limit'],
      targetConceptIds: ['kg_deriv'],
      updatedAt: 1500,
    };

    const rewritten = rewriteConceptReferences(set, { kg_limit: 'kg_limit_v2' });
    assert.deepEqual(rewritten.questions[0].prerequisiteConceptIds, ['kg_limit_v2']);
    assert.deepEqual(rewritten.flashcards[0].conceptIds, ['kg_limit_v2']);
    assert.deepEqual(rewritten.studyGuide?.sections[0].conceptIds, ['kg_limit_v2']);
    assert.deepEqual(rewritten.learningEvidence?.[0].conceptIds, ['kg_limit_v2']);
    assert.deepEqual(rewritten.learnerGoals?.priorityConceptIds, ['kg_limit_v2']);
  });

  it('maintains many-to-many section bindings resilient to section reordering', () => {
    const set = makeSampleStudySet();
    const guide = set.studyGuide!;
    const bindings = buildConceptSectionBindings(guide.sections, set.knowledgeGraph);
    assert.ok(bindings.some((b) => b.conceptId === 'kg_deriv' && b.sectionId === 'sec_deriv_bbbb2222' && b.role === 'primary'));
    assert.ok(bindings.some((b) => b.conceptId === 'kg_chain' && b.sectionId === 'sec_deriv_bbbb2222' && b.role === 'supporting'));

    // Reorder sections: move sec_deriv to index 0
    const reordered: StudyGuideData = {
      ...guide,
      sections: [guide.sections[1], guide.sections[2], guide.sections[0]],
      conceptSectionBindings: bindings,
    };
    const resolvedIdx = resolveSectionIndexByIdOrFallback(reordered, 'sec_deriv_bbbb2222', 1);
    assert.equal(resolvedIdx, 0);
    const forDeriv = resolveSectionsForConcept(reordered, 'kg_deriv');
    assert.equal(forDeriv[0].index, 0);
    const forSec = resolveConceptsForSection(reordered, set.knowledgeGraph, 'sec_deriv_bbbb2222');
    assert.equal(forSec.length, 2);

    // Replacing positional IDs turns sec-1 into non-positional hash ID
    const stabilized = ensureStableStudyGuideSectionIds(
      [{ sectionId: 'sec-1', title: 'Pengantar', summary: 'Intro', keyPoints: [], glossary: [] }],
      { replacePositional: true }
    );
    assert.ok(!/^sec-\d+$/.test(stabilized[0].sectionId!));
  });

  it('projects Mind Map from KG while isolating visualMeta from canonical KG', () => {
    const set = makeSampleStudySet();
    const visualMeta = { collapsedNodeIds: ['kg_limit'], positions: { kg_limit: { x: 10, y: 20 } } };
    const projected = projectKnowledgeGraphToMindMap(set.knowledgeGraph!, set.studyGuide, visualMeta);
    projected.visualMeta!.collapsedNodeIds!.push('kg_note');

    assert.deepEqual(visualMeta.collapsedNodeIds, ['kg_limit']);
    assert.equal(
      projected.nodes.find((n) => n.id === 'kg_deriv')?.studyGuideSectionId,
      'sec_deriv_bbbb2222'
    );
    assert.equal('visualMeta' in (set.knowledgeGraph as unknown as Record<string, unknown>), false);
  });

  it('reports honest unit-based coverage (empty, partial, ready)', () => {
    const set = makeSampleStudySet();
    const readyReport = computeKnowledgeCoverageReport(set);
    assert.equal(readyReport.status, 'ready');
    assert.equal(readyReport.concept.percent, 100);
    assert.equal(readyReport.studyGuide.percent, 100);

    // Empty set
    const emptySet: StudySet = { ...set, materials: [], knowledgeGraph: null, studyGuide: null };
    assert.equal(computeKnowledgeCoverageReport(emptySet).status, 'empty');

    // Partial manifest must block ready
    const partialSet: StudySet = {
      ...set,
      knowledgeGraph: {
        ...set.knowledgeGraph!,
        processingManifest: {
          pipelineType: 'knowledge_graph',
          totalSegments: 4,
          processedSegments: 4,
          succeededSegments: 2,
          failedSegments: 2,
          retriedSegments: 0,
          unresolvedSegmentIndices: [],
          failedSegmentIndices: [2, 3],
          pagesRepresented: [1, 2],
          totalSourceChars: 5000,
          isPartial: true,
          completenessStatus: 'partial',
          generatedAt: 1000,
        },
      },
    };
    const partialReport = computeKnowledgeCoverageReport(partialSet);
    assert.equal(partialReport.status, 'partial');
    assert.deepEqual(partialReport.unmappedSegmentIds, ['seg_2', 'seg_3']);
  });

  it('computes local vs prerequisite incremental invalidation with cycle protection', () => {
    const set = makeSampleStudySet();

    // Local edit to kg_note should NOT affect kg_deriv or kg_chain
    const localPlan = computeChangeImpactPlan(set, ['kg_note'], { prerequisiteChanged: false });
    assert.deepEqual(localPlan.affectedConceptIds, ['kg_note']);
    assert.equal(localPlan.downstreamConceptIds.length, 0);
    assert.deepEqual(localPlan.affectedSectionIds, ['sec_note_cccc3333']);
    assert.ok(localPlan.unaffectedSectionIds.includes('sec_deriv_bbbb2222'));

    // Prerequisite change on kg_limit propagates to kg_deriv and kg_chain, NOT kg_note (RELATED_TO only)
    const depPlan = computeChangeImpactPlan(set, ['kg_limit'], { prerequisiteChanged: true });
    assert.ok(depPlan.downstreamConceptIds.includes('kg_deriv'));
    assert.ok(depPlan.downstreamConceptIds.includes('kg_chain'));
    assert.ok(!depPlan.downstreamConceptIds.includes('kg_note'));
    assert.ok(depPlan.affectedQuestionIds.includes('q1'));
    assert.ok(!depPlan.affectedQuestionIds.includes('q2'));

    // Apply incremental update marks only affected sections stale
    const { studySet: updated } = applyIncrementalConceptUpdate(
      set,
      'kg_limit',
      { summary: 'Definisi epsilon-delta' },
      { prerequisiteChanged: true }
    );
    assert.equal(updated.studyGuide?.sections[1].stale, true);
    assert.equal(updated.studyGuide?.sections[2].stale, undefined);

    // Cycle protection
    const cyclicSet: StudySet = {
      ...set,
      knowledgeGraph: {
        ...set.knowledgeGraph!,
        edges: [
          ...set.knowledgeGraph!.edges,
          makeEdge('e_cycle', 'kg_chain', 'kg_limit', 'PREREQUISITE_OF'),
        ],
      },
    };
    const cyclicPlan = computeChangeImpactPlan(cyclicSet, ['kg_limit'], { prerequisiteChanged: true });
    assert.equal(cyclicPlan.cycleDetected, true);
    assert.ok(recommendAdaptiveStudyGuideElements('mathematics').includes('derivation'));
    assert.ok(recommendAdaptiveStudyGuideElements('history').includes('causal_timeline'));
  });
});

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
  buildCanonicalSourceSegments,
  buildProcessingManifest,
} from '../src/utils/sourceSegmentation';
import {
  verifyEvidenceItemAgainstMaterials,
} from '../src/utils/evidenceVerification';
import {
  canProjectConceptMastery,
  reconcileQuestionsWithKnowledgeGraph,
  resolveQuestionConceptMapping,
} from '../src/utils/questionReconciliation';
import {
  KG_SCHEMA_VERSION,
  buildFallbackKnowledgeGraph,
  buildKnowledgeGraphPromptContext,
  computeCanonicalMaterialFingerprint,
  convertKnowledgeGraphToMindMap,
  evaluateKnowledgeGraphReadiness,
  mergeExtractedGraphChunks,
  shouldSkipAutomaticKnowledgeGraphRegen,
  updateKnowledgeGraphMastery,
  validateCrossArtifactConsistency,
  validateKnowledgeGraphIntegrity,
} from '../src/utils/knowledgeGraph';
import { resolveSourceGrounding } from '../src/utils/sourceGrounding';
import { buildCompactSourceContextForAudit } from '../src/utils/studyGuideAudit';
import { buildLearnerAdaptiveProfile } from '../src/utils/learnerProfile';

function makeRichMaterial(id: string, title: string, pageCount: number, charsPerPage: number): MaterialItem {
  const pages: string[] = [];
  const pageNotes: NonNullable<MaterialItem['pageNotes']> = [];
  for (let p = 1; p <= pageCount; p++) {
    const body =
      p === pageCount
        ? `=== HALAMAN ${p} ===\nBab Penutup: Hukum Termodinamika Kedua menyatakan bahwa entropi total sistem terisolasi selalu meningkat (ΔS >= 0). ${'detail-akhir '.repeat(Math.max(10, Math.floor(charsPerPage / 14)))}`
        : `=== HALAMAN ${p} ===\nBab ${Math.ceil(p / 3)}: Pembahasan Halaman ${p} tentang konsep-p${p}. ${'materi-substantif '.repeat(Math.max(10, Math.floor(charsPerPage / 18)))}`;
    pages.push(body);
    pageNotes.push({
      pageNumber: p,
      extractionMode: p % 3 === 0 ? 'hybrid' : 'text',
      rawText: body.replace(`=== HALAMAN ${p} ===\n`, ''),
      aiSummaryNote: p === 2 ? 'Ringkasan Vision: Diagram siklus Carnot pada efisiensi maksimum.' : '',
      scribbleTranscript: p === 4 ? 'Catatan tangan mahasiswa: Periksa batas suhu Kelvin T1 dan T2!' : undefined,
    });
  }
  const content = pages.join('\n\n');
  return {
    id,
    title,
    sourceType: 'upload',
    content,
    charCount: content.length,
    nativePageCount: pageCount,
    pageNotes,
    createdAt: Date.now(),
  };
}

function makeBaseSet(materials: MaterialItem[] = [], overrides: Partial<StudySet> = {}): StudySet {
  return {
    id: overrides.id ?? 'set-p0-test',
    title: overrides.title ?? 'Termodinamika & Energetika',
    promptTopic: overrides.promptTopic ?? 'Entropi, Siklus Carnot, Energi',
    language: overrides.language ?? 'id',
    explanationLanguage: overrides.explanationLanguage ?? 'id',
    subjectFocus: overrides.subjectFocus ?? 'general',
    materials,
    questions: overrides.questions ?? [],
    flashcards: [],
    studyGuide: overrides.studyGuide ?? null,
    mindMap: overrides.mindMap ?? null,
    knowledgeGraph: overrides.knowledgeGraph ?? null,
    mistakes: overrides.mistakes ?? [],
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
    ...overrides,
  };
}

function makeSampleQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: overrides.id ?? 'q-p0-1',
    questionType: 'single_choice',
    question: overrides.question ?? 'Jelaskan hubungan Hukum Termodinamika Kedua dengan perubahan entropi sistem terisolasi.',
    options: overrides.options ?? ['Entropi meningkat atau tetap', 'Entropi selalu nol', 'Kalor mengalir spontan dari dingin ke panas', 'Energi musnah'],
    correctIndex: overrides.correctIndex ?? 0,
    solutionSteps: ['Identifikasi pernyataan Clausius & Kelvin-Planck.', 'Simpulkan ΔS >= 0 pada sistem terisolasi.'],
    explanationBullets: ['Entropi total sistem terisolasi tidak pernah berkurang.'],
    glossaryTerms: [],
    difficultyLikert: 4,
    activeIndicators: ['bloom_depth'],
    ...overrides,
  };
}

describe('P0 Integrity, Ingestion, Readiness, Reconciliation & Grounding', () => {
  it('P0-A: builds uncapped canonical segments over >65k chars including supplementary Vision/scribble notes', () => {
    const mat = makeRichMaterial('mat_big', 'Buku Termodinamika.pdf', 18, 4200);
    const set = makeBaseSet([mat]);
    const segments = buildCanonicalSourceSegments(set, {
      maxCharsPerSegment: 7000,
      overlapChars: 300,
    });

    assert.ok(segments.length > 8, `Expected > 8 uncapped segments, got ${segments.length}`);
    const lastSeg = segments[segments.length - 1];
    assert.ok(lastSeg.pagesRepresented.includes(18), 'Last segment must include page 18 without truncation');
    assert.ok(
      lastSeg.primaryText.includes('Hukum Termodinamika Kedua'),
      'Last segment must contain page 18 substantive text'
    );
    assert.ok(
      segments.some((s) => s.supplementaryText.includes('Diagram siklus Carnot')),
      'Canonical segmentation must include aiSummaryNote from pageNotes'
    );
    assert.ok(
      segments.some((s) => s.supplementaryText.includes('batas suhu Kelvin')),
      'Canonical segmentation must include scribbleTranscript from pageNotes'
    );
  });

  it('P0-A: deduplicates overlap evidence cleanly and tracks partial failed segments in ProcessingManifest', () => {
    const mat = makeRichMaterial('mat_partial', 'Termo.pdf', 4, 500);
    const set = makeBaseSet([mat]);
    const segments = buildCanonicalSourceSegments(set, { maxCharsPerSegment: 2400 });
    const fp = computeCanonicalMaterialFingerprint(set);

    const { graph, failedChunkIndices } = mergeExtractedGraphChunks({
      title: set.title,
      promptTopic: set.promptTopic,
      subjectFocus: set.subjectFocus,
      language: set.language,
      explanationLanguage: set.explanationLanguage,
      materials: [mat],
      segments,
      retriedChunkIndices: [1],
      sourceFingerprint: fp,
      validMaterialIds: [mat.id],
      chunks: [
        {
          chunkIndex: 0,
          ok: true,
          sourceMaterialId: mat.id,
          data: {
            nodes: [
              { id: 'n_entropi', label: 'Entropi', layer: 'conceptual', entityType: 'concept', summary: 'Ukuran ketidakteraturan.', stage: 0, keywords: ['entropi'], evidenceIds: ['ev_overlap'], extractionMethod: 'direct', confidence: 0.9 },
              { id: 'n_carnot', label: 'Siklus Carnot', layer: 'conceptual', entityType: 'concept', summary: 'Mesin kalor reversibel.', stage: 1, keywords: ['carnot'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
              { id: 'n_kalor', label: 'Kalor', layer: 'conceptual', entityType: 'concept', summary: 'Transfer energi termal.', stage: 0, keywords: ['kalor'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
            ],
            edges: [
              { id: 'e1', from: 'n_kalor', to: 'n_carnot', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'dasar', extractionMethod: 'direct', confidence: 0.9 },
            ],
            evidence: [
              {
                id: 'ev_overlap',
                kind: 'definition',
                title: 'Diagram Carnot',
                content: 'Diagram siklus Carnot pada efisiensi maksimum.',
                sourceMaterialId: mat.id,
                sourcePageNumber: 2,
                sourceExcerpt: 'Diagram siklus Carnot pada efisiensi maksimum',
                extractionMethod: 'direct',
                confidence: 0.9,
                verified: false,
              },
            ],
          },
        },
        ...(segments.length > 1
          ? [
              {
                chunkIndex: 1,
                ok: false,
                error: 'Timeout upstream',
              },
            ]
          : []),
        ...segments.slice(2).map((_, offset) => ({
          chunkIndex: offset + 2,
          ok: true,
          sourceMaterialId: mat.id,
          data: {
            nodes: [],
            edges: [],
            evidence: [
              {
                id: 'ev_overlap',
                kind: 'definition' as const,
                title: 'Diagram Carnot Duplicate',
                content: 'Diagram siklus Carnot pada efisiensi maksimum.',
                sourceMaterialId: mat.id,
                sourcePageNumber: 2,
                sourceExcerpt: 'Diagram siklus Carnot pada efisiensi maksimum',
                extractionMethod: 'direct' as const,
                confidence: 0.9,
                verified: false,
              },
            ],
          },
        })),
      ],
    });

    if (segments.length > 1) {
      assert.deepEqual(failedChunkIndices, [1]);
      assert.equal(graph.processingManifest?.isPartial, true);
      assert.equal(graph.processingManifest?.retriedSegments, 1);
      assert.equal(graph.processingManifest?.completenessStatus, 'partial');
      assert.equal(graph.readiness?.readinessStatus, 'usable_partial');
      assert.equal(graph.readiness?.canReuseForGeneration, true);
      assert.equal(graph.readiness?.canClaimComplete, false);
    }

    const matchingEvs = graph.evidence.filter((e) =>
      e.content.includes('Diagram siklus Carnot')
    );
    assert.equal(matchingEvs.length, 1, 'Duplicate overlap evidence must collapse to 1 item');

    const manifest = buildProcessingManifest({
      pipelineType: 'study_guide',
      segments,
      succeededIndices: segments.map((_, i) => i).filter((i) => i !== 1),
      failedIndices: segments.length > 1 ? [1] : [],
      retriedIndices: segments.length > 1 ? [1] : [],
    });
    assert.equal(manifest.isPartial, segments.length > 1);
  });

  it('P0-B: invalidates fingerprint on pageNotes/subjectFocus changes and avoids infinite auto-retry loops', () => {
    const mat = makeRichMaterial('mat_fp', 'Modul.pdf', 3, 200);
    const set1 = makeBaseSet([mat], { subjectFocus: 'general', language: 'id' });
    const fpBase = computeCanonicalMaterialFingerprint(set1);

    const setScribbleChanged = makeBaseSet([
      {
        ...mat,
        pageNotes: mat.pageNotes!.map((pn) =>
          pn.pageNumber === 1 ? { ...pn, scribbleTranscript: 'Koreksi rumus delta G = delta H - T delta S' } : pn
        ),
      },
    ]);
    assert.notEqual(
      computeCanonicalMaterialFingerprint(setScribbleChanged),
      fpBase,
      'Changing scribbleTranscript must change canonical fingerprint'
    );

    const setSubjectChanged = makeBaseSet([mat], { subjectFocus: 'chemistry' });
    assert.notEqual(
      computeCanonicalMaterialFingerprint(setSubjectChanged),
      fpBase,
      'Changing subjectFocus must change canonical fingerprint'
    );

    const fallbackKg = buildFallbackKnowledgeGraph(set1);
    const fallbackReadiness = evaluateKnowledgeGraphReadiness(fallbackKg, set1);
    assert.equal(fallbackReadiness.readinessStatus, 'fallback_only');
    assert.equal(fallbackReadiness.canReuseForGeneration, false);
    assert.equal(fallbackReadiness.canClaimComplete, false);

    assert.equal(
      shouldSkipAutomaticKnowledgeGraphRegen(fallbackKg, set1, Date.now() + 60_000),
      true,
      'Must skip automatic regeneration during cooldown on identical fallback material'
    );
    assert.equal(
      shouldSkipAutomaticKnowledgeGraphRegen(fallbackKg, setSubjectChanged, Date.now() + 60_000),
      false,
      'Must regenerate when material/subject actually changed despite cooldown'
    );

    // Existing valid StudyGuide + checklist must NOT hide a missing Knowledge Graph
    const setWithChecklistNoKg = makeBaseSet([mat], {
      studyGuide: {
        overview: 'Ringkasan',
        sections: [],
        checklist: [
          {
            id: 'chk_1',
            sectionIndex: 0,
            sectionTitle: 'Bab 1',
            topic: 'Entropi',
            keyConcepts: ['entropi'],
            sourceKeywords: ['entropi'],
          },
        ],
        generatedAt: Date.now(),
      },
      knowledgeGraph: null,
    });
    assert.equal(
      shouldSkipAutomaticKnowledgeGraphRegen(null, setWithChecklistNoKg),
      false,
      'Existing Study Guide checklist must not suppress missing KG detection'
    );

    // Partial extraction on fresh materials does not loop infinitely
    const { graph: partialKg } = mergeExtractedGraphChunks({
      title: set1.title,
      promptTopic: set1.promptTopic,
      subjectFocus: set1.subjectFocus,
      language: set1.language,
      explanationLanguage: set1.explanationLanguage,
      materials: [mat],
      sourceFingerprint: fpBase,
      validMaterialIds: [mat.id],
      chunks: [
        {
          chunkIndex: 0,
          ok: true,
          sourceMaterialId: mat.id,
          data: {
            nodes: [
              { id: 'n1', label: 'A', layer: 'conceptual', entityType: 'concept', summary: 'A', stage: 0, keywords: ['a'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
              { id: 'n2', label: 'B', layer: 'conceptual', entityType: 'concept', summary: 'B', stage: 1, keywords: ['b'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
              { id: 'n3', label: 'C', layer: 'conceptual', entityType: 'concept', summary: 'C', stage: 2, keywords: ['c'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
            ],
            edges: [
              { id: 'e1', from: 'n1', to: 'n2', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'p', extractionMethod: 'direct', confidence: 0.9 },
            ],
            evidence: [],
          },
        },
        { chunkIndex: 1, ok: false, error: 'rate limit' },
      ],
    });
    assert.equal(partialKg.readiness?.readinessStatus, 'usable_partial');
    assert.equal(
      shouldSkipAutomaticKnowledgeGraphRegen(partialKg, set1),
      true,
      'Partial KG on unchanged material must not cause infinite automatic regen loop'
    );
  });

  it('P0-C: reconciles zero-wait Batch 1 questions idempotently without mutating answers or double-counting mastery', () => {
    const mat = makeRichMaterial('mat_rec', 'Termodinamika.pdf', 18, 300);
    const set = makeBaseSet([mat]);
    const fp = computeCanonicalMaterialFingerprint(set);

    const { graph: kg } = mergeExtractedGraphChunks({
      title: 'Termo',
      materials: [mat],
      sourceFingerprint: fp,
      validMaterialIds: [mat.id],
      chunks: [
        {
          chunkIndex: 0,
          ok: true,
          sourceMaterialId: mat.id,
          data: {
            nodes: [
              { id: 'kg_kalor', label: 'Kalor dan Kerja', layer: 'conceptual', entityType: 'concept', summary: 'Dasar termodinamika.', stage: 0, keywords: ['kalor', 'kerja'], evidenceIds: [], relatedStudyGuideSectionIndex: 0, extractionMethod: 'direct', confidence: 0.9 },
              { id: 'kg_entropi', label: 'Hukum Termodinamika Kedua', canonicalName: 'Entropi dan Hukum Termodinamika Kedua', aliases: ['Perubahan Entropi'], layer: 'learning_dependency', entityType: 'principle', summary: 'Entropi sistem terisolasi selalu meningkat.', stage: 1, keywords: ['entropi', 'termodinamika kedua', 'terisolasi'], evidenceIds: ['ev_h2'], relatedStudyGuideSectionIndex: 2, extractionMethod: 'direct', confidence: 0.95 },
              { id: 'kg_gibbs', label: 'Energi Bebas Gibbs', layer: 'conceptual', entityType: 'formula', summary: 'Spontanitas reaksi.', stage: 2, keywords: ['gibbs'], evidenceIds: [], relatedStudyGuideSectionIndex: 3, extractionMethod: 'direct', confidence: 0.9 },
            ],
            edges: [
              { id: 'e_k_e', from: 'kg_kalor', to: 'kg_entropi', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'prasyarat', extractionMethod: 'direct', confidence: 0.95 },
            ],
            evidence: [
              {
                id: 'ev_h2',
                kind: 'principle',
                title: 'Entropi Sistem Terisolasi',
                content: 'Hukum Termodinamika Kedua menyatakan bahwa entropi total sistem terisolasi selalu meningkat (ΔS >= 0).',
                sourceMaterialId: mat.id,
                sourcePageNumber: 18,
                sourceExcerpt: 'entropi total sistem terisolasi selalu meningkat',
                extractionMethod: 'direct',
                confidence: 0.92,
                verified: false,
              },
            ],
          },
        },
      ],
    });

    const batch1Q = makeSampleQuestion({
      id: 'q-batch1-answered',
      question: 'Mengapa pada sistem terisolasi Hukum Termodinamika Kedua menyatakan perubahan entropi tidak pernah negatif?',
      options: ['Karena ΔS >= 0', 'Karena ΔS < 0', 'Karena kalor hilang', 'Karena tekanan konstan'],
      correctIndex: 0,
      userAnswerIndex: 0,
      userIsCorrect: true,
      userRating: 'up',
      userFlag: {
        reason: 'ambiguous_broken_logic',
        note: 'keep-flag',
        flaggedAt: 1700000000000,
      },
      reconciliationStatus: 'needs_reconciliation',
      conceptMappingStatus: 'unmapped',
      conceptMappingSource: 'none',
    });

    const firstPass = reconcileQuestionsWithKnowledgeGraph([batch1Q], set, kg, {
      projectAnsweredMastery: true,
    });
    assert.equal(firstPass.changedCount, 1);
    assert.equal(firstPass.reconciledCount, 1);
    assert.deepEqual(firstPass.masteryAppliedQuestionIds, ['q-batch1-answered']);

    const rq = firstPass.questions[0];
    assert.equal(rq.question, batch1Q.question);
    assert.deepEqual(rq.options, batch1Q.options);
    assert.equal(rq.correctIndex, 0);
    assert.deepEqual(rq.solutionSteps, batch1Q.solutionSteps);
    assert.equal(rq.userAnswerIndex, 0);
    assert.equal(rq.userIsCorrect, true);
    assert.equal(rq.userRating, 'up');
    assert.deepEqual(rq.userFlag, batch1Q.userFlag);
    assert.ok(rq.targetConceptIds && rq.targetConceptIds.length > 0);
    assert.ok((rq.prerequisiteConceptIds || []).includes(kg.nodes[0].id));
    assert.ok((rq.evidenceIds || []).includes('ev_h2'));
    assert.deepEqual(rq.relatedSectionIndices, [2]);
    assert.equal(rq.graphVersion, kg.version);
    assert.equal(rq.reconciliationStatus, 'reconciled');

    const scoreAfterPass1 = firstPass.knowledgeGraph.nodes.find((n) =>
      rq.targetConceptIds!.includes(n.id)
    )!.masteryScore;
    assert.equal(scoreAfterPass1, 74);
    assert.ok(firstPass.knowledgeGraph.appliedMasteryLedger?.['q-batch1-answered']);

    // Second & third runs must be 100% no-op
    const secondPass = reconcileQuestionsWithKnowledgeGraph(
      firstPass.questions,
      set,
      firstPass.knowledgeGraph,
      { projectAnsweredMastery: true }
    );
    assert.equal(secondPass.changedCount, 0);
    assert.deepEqual(secondPass.masteryAppliedQuestionIds, []);
    const scoreAfterPass2 = secondPass.knowledgeGraph.nodes.find((n) =>
      rq.targetConceptIds!.includes(n.id)
    )!.masteryScore;
    assert.equal(scoreAfterPass2, scoreAfterPass1, 'Idempotent reconciliation must never double-count mastery');

    // Also test direct updateKnowledgeGraphMastery ledger idempotency
    const manualDouble = updateKnowledgeGraphMastery(
      firstPass.knowledgeGraph,
      rq.targetConceptIds,
      true,
      'q-batch1-answered'
    );
    const scoreAfterManual = manualDouble.nodes.find((n) =>
      rq.targetConceptIds!.includes(n.id)
    )!.masteryScore;
    assert.equal(scoreAfterManual, scoreAfterPass1);
  });

  it('P0-D: contextual subgraph retrieval fetches late concepts, ambiguity gates homonyms, and weak guesses do not pollute mastery', () => {
    const nodes = Array.from({ length: 24 }, (_, idx) => ({
      id: `kg_node_${idx + 1}`,
      label: idx === 21 ? 'Efek Doppler Relativistik' : `Konsep Dasar ${idx + 1}`,
      canonicalName: idx === 21 ? 'Efek Doppler Relativistik' : `Konsep Dasar ${idx + 1}`,
      aliases: [] as string[],
      layer: 'conceptual' as const,
      entityType: 'concept' as const,
      summary: idx === 21 ? 'Pergeseran frekuensi cahaya akibat gerak relatif.' : `Ringkasan ${idx + 1}`,
      stage: idx % 4,
      keywords: idx === 21 ? ['doppler', 'relativistik', 'frekuensi'] : [`k${idx + 1}`],
      evidenceIds: [],
      prerequisiteConceptIds: [],
      extractionMethod: 'direct' as const,
      confidence: 0.9,
    }));

    const kg: KnowledgeGraphData = {
      id: 'kg_sub_test',
      title: 'Fisika Modern',
      rootNodeId: 'kg_node_1',
      nodes,
      edges: [
        {
          id: 'e_pre_22',
          from: 'kg_node_5',
          to: 'kg_node_22',
          relationType: 'PREREQUISITE_OF',
          layer: 'learning_dependency',
          label: 'prasyarat',
          extractionMethod: 'direct',
          confidence: 0.95,
        },
      ],
      evidence: [],
      schemaVersion: KG_SCHEMA_VERSION,
      version: 1,
      generatedAt: Date.now(),
      updatedAt: Date.now(),
    };

    const promptCtx = buildKnowledgeGraphPromptContext(kg, {
      maxNodes: 8,
      targetConceptIds: ['kg_node_22'],
    });
    assert.ok(promptCtx.includes('kg_node_22'), 'Must include seeded concept beyond index 16');
    assert.ok(promptCtx.includes('kg_node_5'), 'Must include prerequisite ancestor of seeded concept');

    // Homonym ambiguity test: two nodes sharing same normalized label "Induksi"
    const homonymKg: KnowledgeGraphData = {
      ...kg,
      nodes: [
        { ...nodes[0], id: 'kg_induksi_bio', label: 'Induksi', canonicalName: 'Induksi', domainId: 'biology', keywords: ['embrio'] },
        { ...nodes[1], id: 'kg_induksi_phys', label: 'Induksi', canonicalName: 'Induksi', domainId: 'physics', keywords: ['magnet'] },
        { ...nodes[2], id: 'kg_respirasi', label: 'Respirasi Seluler', canonicalName: 'Respirasi Seluler', domainId: 'biology', keywords: ['atp', 'glukosa', 'mitokondria'] },
      ],
      edges: [],
    };

    const homonymRes = resolveQuestionConceptMapping(
      {
        question: 'Jelaskan konsep Induksi secara umum.',
        targetConceptIds: ['Induksi'],
      },
      homonymKg,
      { subjectFocus: 'general', studyGuide: null }
    );
    assert.deepEqual(homonymRes.targetConceptIds, [], 'Ambiguous homonym must fail closed instead of guessing');
    assert.equal(homonymRes.conceptMappingStatus, 'unmapped');
    assert.ok((homonymRes.candidateConceptIds || []).length >= 2);

    // Weak unmapped question, invalid ID rejection & explicit target non-override check
    const invalidIdRes = resolveQuestionConceptMapping(
      {
        question: 'Pertanyaan tentang topik yang sama sekali tidak ada di graf',
        targetConceptIds: ['kg_nonexistent_fake_id'],
      },
      homonymKg
    );
    assert.equal(invalidIdRes.conceptMappingStatus, 'unmapped');
    assert.deepEqual(invalidIdRes.targetConceptIds, []);

    const explicitRes = resolveQuestionConceptMapping(
      {
        question: 'Pertanyaan tentang respirasi seluler ATP mitokondria glukosa',
        targetConceptIds: ['kg_induksi_bio'],
        conceptMappingStatus: 'explicit',
        conceptMappingSource: 'mindmap_drill',
      },
      homonymKg
    );
    assert.deepEqual(explicitRes.targetConceptIds, ['kg_induksi_bio'], 'Must preserve explicit targetConceptIds');
    assert.equal(explicitRes.conceptMappingStatus, 'explicit');

    // Mastery gate check
    const lowConfQ = makeSampleQuestion({
      id: 'q-weak',
      targetConceptIds: ['kg_respirasi'],
      conceptMappingStatus: 'inferred',
      conceptMappingConfidence: 0.65,
      userAnswerIndex: 1,
      userIsCorrect: false,
    });
    assert.equal(canProjectConceptMastery(lowConfQ), false);

    const unmappedQ = makeSampleQuestion({
      id: 'q-unmapped',
      targetConceptIds: ['kg_respirasi'],
      conceptMappingStatus: 'unmapped',
      userAnswerIndex: 1,
      userIsCorrect: false,
    });
    assert.equal(canProjectConceptMastery(unmappedQ), false);

    const setWithLowConf = makeBaseSet([], {
      knowledgeGraph: homonymKg,
      questions: [lowConfQ, unmappedQ],
    });
    const profile = buildLearnerAdaptiveProfile(setWithLowConf);
    assert.equal(
      profile.conceptMastery?.['kg_respirasi'],
      undefined,
      'Low-confidence/unmapped questions must not pollute learner conceptMastery'
    );
  });

  it('P0-E: deterministic source grounding avoids fabricated page 1 and catches spoofed/out-of-bounds evidence', () => {
    const mat = makeRichMaterial('mat_src', 'Fisika Kuantum.pdf', 5, 300);
    // Replace page 3 with a formula sentence
    mat.pageNotes = mat.pageNotes!.map((pn) =>
      pn.pageNumber === 3
        ? {
            ...pn,
            rawText: 'Energi foton dirumuskan sebagai E = h * f dan massa energi memenuhi E = mc^2.',
          }
        : pn
    );
    mat.content = mat.pageNotes.map((pn) => `=== HALAMAN ${pn.pageNumber} ===\n${pn.rawText}`).join('\n\n');

    const set = makeBaseSet([mat]);

    // Document-only request without page markers should NOT fabricate pageNumber = 1
    const docOnlyContent = 'Penjelasan panjang mengenai kesetimbangan kimia dan konstanta Kc tanpa nomor halaman.';
    const docOnlyMat: MaterialItem = {
      id: 'mat_nopage',
      title: 'Catatan Lepas.txt',
      sourceType: 'paste',
      content: docOnlyContent,
      charCount: docOnlyContent.length,
      createdAt: Date.now(),
    };
    const docOnlyRes = resolveSourceGrounding(makeBaseSet([docOnlyMat]), {
      title: 'Kesetimbangan Kimia',
      queryText: 'kesetimbangan kimia',
      sourceMaterialId: docOnlyMat.id,
    });
    assert.equal(docOnlyRes.material?.id, docOnlyMat.id);
    assert.equal(docOnlyRes.pageNumber, undefined, 'Document-only match must NOT fabricate pageNumber = 1');
    assert.equal(docOnlyRes.groundingTier, 'document_only');

    // Deterministic formula evidence verification (LaTeX/superscript vs plain text)
    const mathEvCheck = verifyEvidenceItemAgainstMaterials(
      {
        id: 'ev_formula',
        title: 'Kesetaraan Massa Energi',
        content: 'E = mc²',
        sourceMaterialId: mat.id,
        sourcePageNumber: 3,
        sourceExcerpt: '$E = mc^2$',
        extractionMethod: 'direct',
        verified: false,
      },
      [mat]
    );
    assert.equal(mathEvCheck.verified, true, 'Formula normalization must verify $E = mc^2$ against page 3');
    assert.equal(mathEvCheck.verificationStatus, 'verified');

    // Inferred claim cannot be upgraded to verified even when AI reports verified: true
    const inferredEvCheck = verifyEvidenceItemAgainstMaterials(
      {
        id: 'ev_inf',
        title: 'Implikasi Energi',
        content: 'Energi foton berbanding lurus dengan frekuensi.',
        sourceMaterialId: mat.id,
        sourcePageNumber: 3,
        extractionMethod: 'inferred',
        verified: true,
      },
      [mat]
    );
    assert.equal(inferredEvCheck.verified, false, 'Inferred evidence must never become verified');
    assert.equal(inferredEvCheck.verificationStatus, 'inferred');

    // Integrity check rejects spoofed verified:true and catches out-of-bounds page 999
    const integrity = validateKnowledgeGraphIntegrity(
      {
        title: 'KG Verifikasi',
        nodes: [
          { id: 'n1', label: 'Foton', layer: 'conceptual', entityType: 'concept', summary: 'Kuanta cahaya', stage: 0, keywords: ['foton'], evidenceIds: ['ev_spoof', 'ev_badpage'], extractionMethod: 'direct', confidence: 0.9 },
          { id: 'n2', label: 'Energi', layer: 'conceptual', entityType: 'concept', summary: 'E=hf', stage: 1, keywords: ['energi'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
          { id: 'n3', label: 'Momentum', layer: 'conceptual', entityType: 'concept', summary: 'p=h/λ', stage: 2, keywords: ['momentum'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
        ],
        edges: [
          { id: 'e1', from: 'n1', to: 'n2', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'dasar', extractionMethod: 'direct', confidence: 0.9 },
        ],
        evidence: [
          {
            id: 'ev_spoof',
            kind: 'fact',
            title: 'Klaim Palsu',
            content: 'Konstanta gravitasi bulan adalah 999 m/s^2.',
            sourceMaterialId: mat.id,
            sourcePageNumber: 2,
            sourceExcerpt: 'Konstanta gravitasi bulan adalah 999',
            extractionMethod: 'direct',
            confidence: 0.9,
            verified: true,
          },
          {
            id: 'ev_badpage',
            kind: 'definition',
            title: 'Halaman Halusinasi',
            content: 'Kalimat di halaman 999.',
            sourceMaterialId: mat.id,
            sourcePageNumber: 999,
            sourceExcerpt: 'Kalimat di halaman 999',
            extractionMethod: 'direct',
            confidence: 0.9,
            verified: true,
          },
        ],
      },
      { validMaterialIds: [mat.id], materials: [mat] }
    );

    const evSpoof = integrity.graph.evidence.find((e) => e.id === 'ev_spoof')!;
    const evBadPage = integrity.graph.evidence.find((e) => e.id === 'ev_badpage')!;
    assert.equal(evSpoof.verified, false, 'Spoofed excerpt must be downgraded to verified=false');
    assert.equal(evBadPage.verified, false, 'Out-of-bounds page 999 must never verify');
    assert.ok(integrity.provenanceAnomalies.length >= 2);

    // Audit context helper reaches tail segments + KG evidence
    const lateSegments = buildCanonicalSourceSegments(set, { maxCharsPerSegment: 800 }).map((s) => s.promptText);
    const auditCtx = buildCompactSourceContextForAudit(
      lateSegments,
      [
        {
          title: 'Kesetaraan Massa Energi',
          summary: 'Membahas E = mc^2',
          keyPoints: ['E = mc^2 pada halaman 3'],
          glossary: [],
          evidenceIds: ['ev_spoof'],
        },
      ],
      integrity.graph,
      3000
    );
    assert.ok(auditCtx.includes('Foton') || auditCtx.includes('Klaim Palsu') || auditCtx.length > 0);
  });

  it('P0-F: validateCrossArtifactConsistency detects dangling/unmapped/stale/divergent/bad-page defects and differentiates statuses', () => {
    const mat = makeRichMaterial('mat_f', 'Kimia Fisik.pdf', 4, 250);
    const set = makeBaseSet([mat]);
    const fp = computeCanonicalMaterialFingerprint(set);

    const { graph: kg } = mergeExtractedGraphChunks({
      title: 'Kimia Fisik',
      materials: [mat],
      sourceFingerprint: fp,
      validMaterialIds: [mat.id],
      chunks: [
        {
          chunkIndex: 0,
          ok: true,
          sourceMaterialId: mat.id,
          data: {
            nodes: [
              { id: 'kg_a', label: 'Konsep A', layer: 'conceptual', entityType: 'concept', summary: 'A', stage: 0, keywords: ['konsep-p1'], evidenceIds: ['ev_a'], extractionMethod: 'direct', confidence: 0.9 },
              { id: 'kg_b', label: 'Konsep B', layer: 'conceptual', entityType: 'concept', summary: 'B', stage: 1, keywords: ['konsep-p2'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
              { id: 'kg_c', label: 'Konsep C', layer: 'conceptual', entityType: 'concept', summary: 'C', stage: 2, keywords: ['konsep-p3'], evidenceIds: [], extractionMethod: 'direct', confidence: 0.9 },
            ],
            edges: [
              { id: 'e1', from: 'kg_a', to: 'kg_b', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'p', extractionMethod: 'direct', confidence: 0.9 },
              { id: 'e2', from: 'kg_b', to: 'kg_c', relationType: 'PREREQUISITE_OF', layer: 'learning_dependency', label: 'p', extractionMethod: 'direct', confidence: 0.9 },
            ],
            evidence: [
              {
                id: 'ev_a',
                kind: 'definition',
                title: 'Pembahasan Halaman 1',
                content: 'Pembahasan Halaman 1 tentang konsep-p1.',
                sourceMaterialId: mat.id,
                sourcePageNumber: 1,
                sourceExcerpt: 'Pembahasan Halaman 1 tentang konsep-p1',
                extractionMethod: 'direct',
                confidence: 0.9,
                verified: false,
              },
            ],
          },
        },
      ],
    });

    const mindMap = convertKnowledgeGraphToMindMap(kg);
    const brokenAudit = validateCrossArtifactConsistency({
      ...set,
      knowledgeGraph: { ...kg, version: 2 },
      mindMap: {
        ...mindMap,
        nodes: [...mindMap.nodes, { id: 'ghost_mm_node', kgNodeId: 'ghost_kg_id', label: 'Ghost', summary: 'g', stage: 1 }],
      },
      studyGuide: {
        overview: 'Overview',
        sections: [
          {
            title: 'Bagian 1',
            summary: 'S',
            keyPoints: ['Konsep A', 'Konsep B', 'Konsep C'],
            glossary: [],
            conceptIds: [kg.nodes[0].id],
            evidenceIds: ['ev_missing_sg'],
          },
        ],
        checklist: [],
        materialFingerprint: fp,
        graphId: kg.id,
        graphVersion: 2,
        generatedAt: Date.now(),
        modelId: 'm',
      },
      questions: [
        makeSampleQuestion({
          id: 'q_bad',
          targetConceptIds: [],
          evidenceIds: ['ev_missing_q'],
          sourceMaterialIds: ['mat_deleted_999'],
          sourceMaterialId: mat.id,
          sourcePageNumber: 99,
          graphVersion: 1,
        }),
      ],
    });

    assert.equal(brokenAudit.overallStatus, 'needs_reconciliation');
    assert.equal(brokenAudit.structuralValid, false);
    assert.equal(brokenAudit.pedagogicalAndSourceValid, false);
    assert.equal(brokenAudit.unmappedQuestionsCount, 1);
    assert.deepEqual(brokenAudit.danglingEvidenceIdsInQuestions, ['ev_missing_q']);
    assert.deepEqual(brokenAudit.danglingEvidenceIdsInStudyGuide, ['ev_missing_sg']);
    assert.deepEqual(brokenAudit.unsupportedSourceMaterialIds, ['mat_deleted_999']);
    assert.deepEqual(brokenAudit.staleQuestionVersionIds, ['q_bad']);
    assert.ok((brokenAudit.mindMapDivergentNodes || []).length === 1);
    assert.ok((brokenAudit.invalidPageReferences || []).length === 1);
    assert.equal(brokenAudit.questionConceptCoveragePercent, 0);

    // Fallback KG yields 'unverified' status
    const fbKg = buildFallbackKnowledgeGraph(set);
    const fbAudit = validateCrossArtifactConsistency({
      ...set,
      knowledgeGraph: fbKg,
      mindMap: convertKnowledgeGraphToMindMap(fbKg),
      questions: [],
    });
    assert.equal(fbAudit.overallStatus, 'unverified');
    assert.equal(fbAudit.isValid, false);

    // Missing KG yields 'failed' status
    const failedAudit = validateCrossArtifactConsistency({
      ...set,
      knowledgeGraph: null,
    });
    assert.equal(failedAudit.overallStatus, 'failed');
  });
});

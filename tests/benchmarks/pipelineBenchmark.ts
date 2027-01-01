import type { KnowledgeGraphData, StudyGuideData, StudySet } from '../../src/types';
import {
  ARTIFACT_PROMPT_VERSIONS,
  BoundedArtifactCache,
  buildArtifactConfigSignature,
} from '../../src/utils/artifactCache';
import {
  applyKgConflictResolution,
  computeKgQualityMetrics,
  detectAmbiguousGraphConflicts,
} from '../../src/utils/knowledgeGraphConsolidation';
import {
  buildCanonicalSourceSegments,
  computeAdaptiveSegmentBudget,
} from '../../src/utils/sourceSegmentation';
import {
  buildStratifiedSourceSample,
  mapUnifiedEvaluationToStudyGuideAuditSummary,
  parseUnifiedQualityEvaluation,
  revalidateAfterRepair,
  runLocalArtifactIntegrityChecks,
  runTargetedKnowledgeGraphRepair,
  runTargetedStudyGuideRepair,
} from '../../src/utils/unifiedQualityEvaluator';

export type BenchmarkScenarioId =
  | 'short'
  | 'medium'
  | 'long'
  | 'dense_conceptual'
  | 'repeated'
  | 'slightly_modified';

export type BenchmarkStrategyId = 'v2_baseline' | 'batch_first' | 'adaptive_hybrid_v3';

export interface BenchmarkRunMetrics {
  scenario: BenchmarkScenarioId;
  strategy: BenchmarkStrategyId;
  kgStrategySelected: string;
  requests: number;
  retries: number;
  cacheHits: number;
  cacheMisses: number;
  estimatedInputTokens: number;
  wallMs: number;
  preprocessMs: number;
  reduceMs: number;
  evalMs: number;
  repairMs: number;
  conflictPassTriggered: boolean;
  kgNodeCount: number;
  kgBrokenEdgeRate: number;
  kgCycleCount: number;
  postRepairStatus: string;
}

export interface BenchmarkScenarioReport {
  scenario: BenchmarkScenarioId;
  sourceChars: number;
  runs: Record<BenchmarkStrategyId, BenchmarkRunMetrics>;
  v3VsV2RequestDeltaPct: number;
  v3VsBatchFirstRequestDeltaPct: number;
}

function makeScenarioStudySet(id: BenchmarkScenarioId): {
  initial: StudySet;
  followUp?: StudySet;
  injectIssue: boolean;
  denseConflicts: boolean;
} {
  const buildSet = (body: string, title: string): StudySet => ({
    id: `bench-${id}`,
    title,
    promptTopic: 'Calculus & Linear Algebra',
    subjectFocus: 'mathematics',
    language: 'id',
    explanationLanguage: 'id',
    optionCount: 4,
    materials: [
      {
        id: 'm1',
        title,
        sourceType: 'paste',
        content: body,
        charCount: body.length,
        createdAt: 0,
      },
    ],
    questions: [],
    mistakes: [],
    flashcards: [],
    updatedAt: 0,
    barBaseTarget: 20,
    barCompleted: 0,
    barRemedialAdded: 0,
    barChecklistStatuses: {},
    completedStarChecklists: [],
    feynmanSessions: {},
    studyGuide: null,
    mindMap: null,
    knowledgeGraph: null,
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    likertLevel: 3,
    enabledIndicators: [],
  });

  const makeParagraph = (chapter: number, text: string) =>
    `=== HALAMAN ${chapter} ===\n# Bab ${chapter}: Topik ${chapter}\n${text}\n`;

  const repeatTo = (targetChars: number, dense = false): string => {
    const base = dense
      ? 'Turunan parsial, gradien, Jacobian, Hessian, teorema Green, dan divergensi medan vektor saling terhubung melalui operator nabla. '
      : 'Konsep turunan mengukur laju perubahan sesaat suatu fungsi terhadap variabel bebasnya dalam kalkulus diferensial. ';
    let out = '';
    let page = 1;
    while (out.length < targetChars) {
      out += makeParagraph(page, base.repeat(18));
      page += 1;
    }
    return out.slice(0, targetChars);
  };

  if (id === 'short') {
    return {
      initial: buildSet(repeatTo(5_500), 'Ringkasan Singkat'),
      injectIssue: false,
      denseConflicts: false,
    };
  }
  if (id === 'medium') {
    return {
      initial: buildSet(repeatTo(36_000), 'Modul Menengah'),
      injectIssue: true,
      denseConflicts: false,
    };
  }
  if (id === 'long') {
    return {
      initial: buildSet(repeatTo(88_000), 'Buku Panjang'),
      injectIssue: false,
      denseConflicts: false,
    };
  }
  if (id === 'dense_conceptual') {
    return {
      initial: buildSet(repeatTo(82_000, true), 'Dokumen Padat Konsep'),
      injectIssue: true,
      denseConflicts: true,
    };
  }
  if (id === 'repeated') {
    const body = repeatTo(24_000);
    return {
      initial: buildSet(body, 'Dokumen Berulang'),
      followUp: buildSet(body, 'Dokumen Berulang'),
      injectIssue: false,
      denseConflicts: false,
    };
  }
  // slightly_modified: only the last segment changes
  const bodyA = repeatTo(52_000);
  const bodyB = bodyA.slice(0, bodyA.length - 600) + '\nRevisi paragraf terakhir: contoh teorema nilai rata-rata tambahan.';
  return {
    initial: buildSet(bodyA, 'Dokumen Revisi Kecil'),
    followUp: buildSet(bodyB, 'Dokumen Revisi Kecil'),
    injectIssue: false,
    denseConflicts: false,
  };
}

function makeMockKgFromSegments(
  segmentCount: number,
  denseConflicts: boolean
): KnowledgeGraphData {
  const nodes: KnowledgeGraphData['nodes'] = [
    {
      id: 'kg_root',
      label: 'Kalkulus Inti',
      layer: 'hierarchy',
      entityType: 'chapter',
      stage: 0,
      summary: 'Akar kurikulum kalkulus.',
      keywords: ['kalkulus'],
      evidenceIds: [],
      extractionMethod: 'direct',
      confidence: 0.95,
    },
  ];
  const edges: KnowledgeGraphData['edges'] = [];
  const evidence: KnowledgeGraphData['evidence'] = [];

  for (let i = 0; i < Math.max(1, segmentCount) * 3; i++) {
    const id = `kg_c_${i + 1}`;
    const evId = `ev_${i + 1}`;
    nodes.push({
      id,
      label: denseConflicts && i % 4 === 1 ? `Teorema Gradien Dasar` : `Konsep Turunan ${i + 1}`,
      layer: 'conceptual',
      entityType: 'concept',
      stage: (i % 4) + 1,
      summary: `Definisi konsep ${i + 1} berbasis sumber.`,
      keywords: ['turunan'],
      evidenceIds: [evId],
      extractionMethod: 'direct',
      confidence: 0.9,
    });
    edges.push({
      id: `e_root_${i + 1}`,
      from: 'kg_root',
      to: id,
      relationType: 'PART_OF',
      layer: 'hierarchy',
      label: 'mencakup',
      extractionMethod: 'direct',
      confidence: 0.9,
    });
    evidence.push({
      id: evId,
      kind: 'definition',
      title: `Bukti ${i + 1}`,
      content: `Fakta untuk konsep ${i + 1}.`,
      relatedConceptIds: [id],
      extractionMethod: 'direct',
      confidence: 0.9,
      verified: true,
      verificationStatus: 'verified',
    });
  }

  if (denseConflicts && nodes.length >= 4) {
    edges.push({
      id: 'e_contra_1',
      from: 'kg_c_1',
      to: 'kg_c_2',
      relationType: 'PREREQUISITE_OF',
      layer: 'learning_dependency',
      label: 'prasyarat',
      extractionMethod: 'inferred',
      confidence: 0.6,
    });
    edges.push({
      id: 'e_contra_2',
      from: 'kg_c_2',
      to: 'kg_c_1',
      relationType: 'PREREQUISITE_OF',
      layer: 'learning_dependency',
      label: 'prasyarat terbalik',
      extractionMethod: 'inferred',
      confidence: 0.6,
    });
  }

  return {
    id: 'kg_bench',
    title: 'Benchmark KG',
    rootNodeId: 'kg_root',
    nodes,
    edges,
    evidence,
    version: 1,
    generatedAt: 0,
    updatedAt: 0,
  };
}

function makeMockStudyGuide(segmentCount: number, injectIssue: boolean): StudyGuideData {
  const sections: StudyGuideData['sections'] = Array.from(
    { length: Math.max(2, segmentCount + 1) },
    (_, i) => ({
      sectionId: `sec-${i + 1}`,
      title: `Bagian ${i + 1}: Pembahasan Kalkulus`,
      summary: `Ringkasan inti untuk bagian ${i + 1} yang mencakup definisi dan intuisi matematis.`,
      deepExplanation:
        injectIssue && i === 0
          ? 'Terlalu singkat.'
          : 'Penjelasan mendalam mengenai laju perubahan, turunan berarah, limit fungsi, dan interpretasi geometris kurva secara bertahap dengan contoh kontekstual yang terhubung dengan teks sumber.',
      keyPoints: ['Definisi limit', 'Aturan rantai'],
      workedExamples: [
        {
          title: `Contoh ${i + 1}`,
          problemOrCase: `Hitung turunan fungsi bagian ${i + 1}.`,
          stepByStepSolution: ['Identifikasi fungsi', 'Terapkan aturan diferensiasi'],
          takeaway: 'Periksa domain terlebih dahulu.',
        },
      ],
      commonPitfalls: [
        {
          misconception: 'Mengira turunan selalu positif.',
          correction: 'Turunan negatif berarti fungsi menurun.',
        },
      ],
      glossary: [{ term: 'Turunan', definition: 'Laju perubahan sesaat fungsi.' }],
    })
  );

  return {
    overview: 'Ringkasan kurikulum benchmark.',
    sections,
    checklist: [],
    generatedAt: 0,
  };
}

async function executeStrategyOnSet(params: {
  scenario: BenchmarkScenarioId;
  strategy: BenchmarkStrategyId;
  studySet: StudySet;
  cache: BoundedArtifactCache;
  injectIssue: boolean;
  denseConflicts: boolean;
}): Promise<BenchmarkRunMetrics> {
  const tStart = performance.now();
  let requests = 0;
  let retries = 0;
  let estimatedInputTokens = 0;
  let conflictPassTriggered = false;
  const cacheBefore = params.cache.getStats();

  const preStart = performance.now();
  const isV2 = params.strategy === 'v2_baseline';
  const isBatchFirst = params.strategy === 'batch_first';

  const kgBudget = isV2
    ? { strategy: 'v2_fixed_segments', maxCharsPerSegment: 10000, overlapChars: 350, requiresConditionalConflictPass: false }
    : isBatchFirst
    ? { strategy: 'batch_first_forced', maxCharsPerSegment: 120000, overlapChars: 0, requiresConditionalConflictPass: false }
    : computeAdaptiveSegmentBudget(params.studySet, {
        batchTokenBudget: 7000,
        structuredSegmentTokenBudget: 18000,
        multiSegmentMaxChars: 18000,
      });

  const sgBudget = isV2
    ? { maxCharsPerSegment: 9200, overlapChars: 350 }
    : isBatchFirst
    ? { maxCharsPerSegment: 120000, overlapChars: 0 }
    : computeAdaptiveSegmentBudget(params.studySet, {
        batchTokenBudget: 7000,
        structuredSegmentTokenBudget: 18000,
        multiSegmentMaxChars: 18000,
      });

  const kgSegments = buildCanonicalSourceSegments(params.studySet, {
    maxCharsPerSegment: kgBudget.maxCharsPerSegment,
    overlapChars: kgBudget.overlapChars,
    includeGlobalOutline: true,
  });
  const sgSegments = buildCanonicalSourceSegments(params.studySet, {
    maxCharsPerSegment: sgBudget.maxCharsPerSegment,
    overlapChars: sgBudget.overlapChars,
    includeGlobalOutline: true,
  });
  const preprocessMs = performance.now() - preStart;

  const matFp = `${params.studySet.materials[0]?.content.length}:${params.studySet.materials[0]?.content.slice(-40)}`;
  const cfgSig = buildArtifactConfigSignature({
    language: params.studySet.language,
    subjectFocus: params.studySet.subjectFocus,
    mode: params.strategy,
  });

  // Full KG cache check (V3 only — V2 had no BoundedArtifactCache wired)
  let kg: KnowledgeGraphData | null = null;
  if (params.strategy === 'adaptive_hybrid_v3') {
    kg = params.cache.get<KnowledgeGraphData>({
      materialFingerprint: matFp,
      artifactType: 'knowledge_graph',
      promptVersion: ARTIFACT_PROMPT_VERSIONS.knowledge_graph,
      schemaVersion: 2,
      configSignature: cfgSig,
    });
  }

  if (!kg) {
    // Map phase (with kg_chunk cache for V3)
    for (const seg of kgSegments) {
      if (params.strategy === 'adaptive_hybrid_v3') {
        const cachedChunk = params.cache.get<{ ok: true }>({
          materialFingerprint: seg.contentFingerprint,
          artifactType: 'kg_chunk',
          promptVersion: ARTIFACT_PROMPT_VERSIONS.kg_chunk,
          schemaVersion: 2,
          configSignature: cfgSig,
        });
        if (cachedChunk) continue;
        params.cache.set(
          {
            materialFingerprint: seg.contentFingerprint,
            artifactType: 'kg_chunk',
            promptVersion: ARTIFACT_PROMPT_VERSIONS.kg_chunk,
            schemaVersion: 2,
            configSignature: cfgSig,
          },
          { ok: true }
        );
      }
      requests += 1;
      estimatedInputTokens += Math.ceil(seg.promptText.length / 4);
    }

    kg = makeMockKgFromSegments(kgSegments.length, params.denseConflicts);

    if (isV2) {
      // V2 baseline had 2 standalone KG verifier agents
      requests += 2;
      estimatedInputTokens += Math.min(6000, Math.ceil(params.studySet.materials[0].content.length / 4));
    }
  }

  const reduceStart = performance.now();
  const conflictReport = detectAmbiguousGraphConflicts(kg);
  if (kgBudget.requiresConditionalConflictPass && conflictReport.ambiguousCount > 0) {
    conflictPassTriggered = true;
    requests += 1;
    estimatedInputTokens += 650;
    const patched = applyKgConflictResolution(kg, {
      removeEdgeIds: conflictReport.contradictoryEdges.slice(0, 1).map((c) => c.edgeIdB),
    });
    kg = patched.graph;
  }
  const reduceMs = performance.now() - reduceStart;

  if (params.strategy === 'adaptive_hybrid_v3') {
    params.cache.set(
      {
        materialFingerprint: matFp,
        artifactType: 'knowledge_graph',
        promptVersion: ARTIFACT_PROMPT_VERSIONS.knowledge_graph,
        schemaVersion: 2,
        configSignature: cfgSig,
      },
      kg
    );
  }

  // Study Guide phase
  let sg: StudyGuideData | null = null;
  if (params.strategy === 'adaptive_hybrid_v3') {
    sg = params.cache.get<StudyGuideData>({
      materialFingerprint: matFp,
      artifactType: 'study_guide',
      promptVersion: ARTIFACT_PROMPT_VERSIONS.study_guide,
      schemaVersion: 2,
      configSignature: cfgSig,
    });
  }

  let postRepairStatus = 'pass';
  const evalStart = performance.now();
  let repairMs = 0;

  if (!sg) {
    for (const seg of sgSegments) {
      requests += 1;
      estimatedInputTokens += Math.ceil(seg.promptText.length / 4);
    }
    sg = makeMockStudyGuide(sgSegments.length, params.injectIssue);

    const localIntegrity = runLocalArtifactIntegrityChecks({
      knowledgeGraph: kg,
      studyGuide: sg,
    });
    const sourceSample = buildStratifiedSourceSample(
      sgSegments.map((s) => s.promptText),
      14000
    );

    if (isV2) {
      // V2: 2 separate critics + optional chief editor
      requests += 2;
      estimatedInputTokens += Math.ceil(sourceSample.length / 4) * 2;
      if (params.injectIssue) {
        requests += 1;
        estimatedInputTokens += 2200;
        postRepairStatus = 'reconciled';
      }
    } else {
      // Unified holistic evaluator (1 call)
      requests += 1;
      estimatedInputTokens += Math.ceil(sourceSample.length / 4);

      const mockEvalJson = JSON.stringify({
        overallStatus: params.injectIssue ? 'needs_repair' : 'pass',
        knowledgeGraph: {
          status: params.denseConflicts && conflictReport.ambiguousCount > 0 ? 'needs_repair' : 'pass',
          issues:
            params.denseConflicts && conflictReport.ambiguousCount > 0
              ? [{ targetType: 'kg_node', targetId: 'kg_c_1', severity: 'high', issue: 'Duplikasi konsep.', suggestedRepair: 'Rapikan label.' }]
              : [],
        },
        studyGuide: {
          status: params.injectIssue ? 'needs_repair' : 'pass',
          issues: params.injectIssue
            ? [{ targetType: 'sg_section', targetId: '0', severity: 'high', issue: 'Bagian terlalu tipis.', suggestedRepair: 'Perdalam penjelasan.' }]
            : [],
        },
        crossArtifact: { status: 'pass', issues: [] },
        repairPlan: params.injectIssue
          ? [
              { targetType: 'sg_section', targetId: '0', priority: 1, instruction: 'Perdalam penjelasan bagian 0.' },
              ...(params.denseConflicts && conflictReport.ambiguousCount > 0
                ? [{ targetType: 'kg_node', targetId: 'kg_c_1', priority: 2, instruction: 'Rapikan duplikasi.' }]
                : []),
            ]
          : [],
        summary: params.injectIssue ? 'Ditemukan isu perbaikan terarah.' : 'Artefak lulus evaluasi.',
      });

      const evaluation = parseUnifiedQualityEvaluation(
        mockEvalJson,
        sg.sections.length,
        new Set(kg.nodes.map((n) => n.id)),
        localIntegrity
      );

      let repairedIndices: number[] = [];
      let repairedNodeIds: string[] = [];
      let postVerified = false;
      let remainingIssues: string[] = [];

      if (evaluation.repairPlan.required) {
        const repStart = performance.now();
        if (evaluation.repairPlan.targetedNodeIds.length > 0) {
          requests += 1;
          estimatedInputTokens += 1200;
          const kgRep = await runTargetedKnowledgeGraphRepair({
            knowledgeGraph: kg,
            repairPlan: evaluation.repairPlan,
            issues: evaluation.knowledgeGraph.issues,
            sourceExcerpt: sourceSample,
            language: 'id',
            callAgent: async () => ({
              content: JSON.stringify({
                patchedNodes: [{ id: 'kg_c_1', summary: 'Ringkasan yang sudah dirapikan.' }],
                removeEdgeIds: [],
                addEdges: [],
              }),
              modelId: 'mock',
              usedSlotIndex: 1,
            }),
          });
          kg = kgRep.knowledgeGraph;
          repairedNodeIds = kgRep.repairedNodeIds;
        }
        if (evaluation.repairPlan.targetedSectionIndices.length > 0) {
          requests += 1;
          estimatedInputTokens += 1800;
          const sgRep = await runTargetedStudyGuideRepair({
            sections: sg.sections,
            repairPlan: evaluation.repairPlan,
            sourceExcerpt: sourceSample,
            language: 'id',
            callAgent: async () => ({
              content: JSON.stringify({
                repairedSections: [
                  {
                    index: 0,
                    section: {
                      ...sg!.sections[0],
                      deepExplanation:
                        'Penjelasan mendalam hasil perbaikan terarah mengenai limit, definisi turunan, interpretasi geometris garis singgung, serta contoh soal yang lengkap berbasis teks sumber.',
                    },
                  },
                ],
              }),
              modelId: 'mock',
              usedSlotIndex: 1,
            }),
          });
          sg = { ...sg, sections: sgRep.sections };
          repairedIndices = sgRep.repairedIndices;
        }
        const post = revalidateAfterRepair({
          beforeIntegrity: localIntegrity,
          knowledgeGraph: kg,
          studyGuide: sg,
          repairedSectionIndices: repairedIndices,
          repairedNodeIds,
        });
        postVerified = post.verified;
        remainingIssues = post.remainingHighIssuesForTargets;
        repairMs = performance.now() - repStart;
      }

      const summary = mapUnifiedEvaluationToStudyGuideAuditSummary({
        evaluation,
        repairedIndices,
        repairedNodeIds,
        postRepairVerified: postVerified,
        remainingRepairIssues: remainingIssues,
        evaluatorModelId: 'mock',
        evaluatorSlotIndex: 1,
      });
      postRepairStatus = summary.overallStatus;
    }

    if (params.strategy === 'adaptive_hybrid_v3') {
      params.cache.set(
        {
          materialFingerprint: matFp,
          artifactType: 'study_guide',
          promptVersion: ARTIFACT_PROMPT_VERSIONS.study_guide,
          schemaVersion: 2,
          configSignature: cfgSig,
        },
        sg
      );
    }
  } else {
    postRepairStatus = 'cache_hit';
  }

  const evalMs = Math.max(0, performance.now() - evalStart - repairMs);
  const cacheAfter = params.cache.getStats();
  const metrics = computeKgQualityMetrics(kg);

  return {
    scenario: params.scenario,
    strategy: params.strategy,
    kgStrategySelected: kgBudget.strategy,
    requests,
    retries,
    cacheHits: cacheAfter.hits - cacheBefore.hits,
    cacheMisses: cacheAfter.misses - cacheBefore.misses,
    estimatedInputTokens,
    wallMs: Number((performance.now() - tStart).toFixed(2)),
    preprocessMs: Number(preprocessMs.toFixed(2)),
    reduceMs: Number(reduceMs.toFixed(2)),
    evalMs: Number(evalMs.toFixed(2)),
    repairMs: Number(repairMs.toFixed(2)),
    conflictPassTriggered,
    kgNodeCount: metrics.nodeCount,
    kgBrokenEdgeRate: metrics.brokenEdgeRate,
    kgCycleCount: metrics.cycleCount,
    postRepairStatus,
  };
}

export const SIMULATION_BENCHMARK_KIND = 'simulation' as const;

export interface LivePipelineBenchmarkResult {
  benchmarkKind: 'live';
  executedAt: string;
  studySetId: string;
  modelId: string;
  kgNodeCount: number;
  kgEdgeCount: number;
  studyGuideSections: number;
  durationMs: number;
  actualProviderRequests: number;
  requestAttempts: number;
  retries: number;
  cacheHits: number;
  cacheMisses: number;
  actualInputTokens: number;
  actualOutputTokens: number;
  actualThinkingTokens: number;
  estimatedInputTokens: number;
  structuralStatus?: 'passed' | 'failed';
  semanticStatus?: 'pending' | 'passed' | 'needs_review' | 'failed' | 'unavailable';
}

/**
 * Runs the instrumented OFFLINE SIMULATION (mocked-provider) benchmark across all 6 scenarios
 * comparing V2 Baseline vs Batch-First vs Adaptive Hybrid V3.
 *
 * IMPORTANT: Uses a deterministic mocked LLM adapter. This does NOT measure live Gemini API
 * latency, TPM, or real quota savings.
 */
export async function runSimulationBenchmark(): Promise<BenchmarkScenarioReport[]> {
  const scenarios: BenchmarkScenarioId[] = [
    'short',
    'medium',
    'long',
    'dense_conceptual',
    'repeated',
    'slightly_modified',
  ];
  const strategies: BenchmarkStrategyId[] = ['v2_baseline', 'batch_first', 'adaptive_hybrid_v3'];
  const reports: BenchmarkScenarioReport[] = [];

  for (const scenario of scenarios) {
    const fixture = makeScenarioStudySet(scenario);
    const runs = {} as Record<BenchmarkStrategyId, BenchmarkRunMetrics>;

    for (const strategy of strategies) {
      const cache = new BoundedArtifactCache(64);
      // Warm cache on repeated / slightly_modified scenarios before measuring follow-up run
      if (fixture.followUp) {
        await executeStrategyOnSet({
          scenario,
          strategy,
          studySet: fixture.initial,
          cache,
          injectIssue: fixture.injectIssue,
          denseConflicts: fixture.denseConflicts,
        });
      }
      runs[strategy] = await executeStrategyOnSet({
        scenario,
        strategy,
        studySet: fixture.followUp || fixture.initial,
        cache,
        injectIssue: fixture.injectIssue,
        denseConflicts: fixture.denseConflicts,
      });
    }

    const v2Reqs = Math.max(1, runs.v2_baseline.requests);
    const bfReqs = Math.max(1, runs.batch_first.requests);
    const v3Reqs = runs.adaptive_hybrid_v3.requests;

    reports.push({
      scenario,
      sourceChars: (fixture.followUp || fixture.initial).materials[0].content.length,
      runs,
      v3VsV2RequestDeltaPct: Math.round(((v3Reqs - v2Reqs) / v2Reqs) * 100),
      v3VsBatchFirstRequestDeltaPct: Math.round(((v3Reqs - bfReqs) / bfReqs) * 100),
    });
  }

  return reports;
}

/**
 * @deprecated Use `runSimulationBenchmark()` so callers explicitly acknowledge mocked simulation results.
 */
export async function runPipelineBenchmark(): Promise<BenchmarkScenarioReport[]> {
  return runSimulationBenchmark();
}

/**
 * Opt-in LIVE pipeline benchmark wrapper. NEVER auto-executed by startup, unit tests, or CI.
 * Callers must explicitly pass `confirmLiveApiCalls: true` and provide real production runner callbacks.
 */
export async function runLivePipelineBenchmark(params: {
  confirmLiveApiCalls: boolean;
  studySet: StudySet;
  modelId: string;
  runKnowledgeGraph: (studySet: StudySet) => Promise<KnowledgeGraphData>;
  runStudyGuide: (studySet: StudySet) => Promise<StudyGuideData>;
  readMetrics: () => {
    actualProviderRequests: number;
    requestAttempts: number;
    retries: number;
    cacheHits: number;
    cacheMisses: number;
    actualInputTokens: number;
    actualOutputTokens: number;
    actualThinkingTokens: number;
    estimatedInputTokens: number;
  };
}): Promise<LivePipelineBenchmarkResult> {
  if (!params.confirmLiveApiCalls) {
    throw new Error('Live benchmark requires explicit confirmLiveApiCalls: true.');
  }
  const before = params.readMetrics();
  const started = performance.now();
  const kg = await params.runKnowledgeGraph(params.studySet);
  const sg = await params.runStudyGuide({ ...params.studySet, knowledgeGraph: kg });
  const durationMs = Math.round(performance.now() - started);
  const after = params.readMetrics();

  return {
    benchmarkKind: 'live',
    executedAt: new Date().toISOString(),
    studySetId: params.studySet.id,
    modelId: params.modelId,
    kgNodeCount: kg.nodes.length,
    kgEdgeCount: kg.edges.length,
    studyGuideSections: sg.sections.length,
    durationMs,
    actualProviderRequests: after.actualProviderRequests - before.actualProviderRequests,
    requestAttempts: after.requestAttempts - before.requestAttempts,
    retries: after.retries - before.retries,
    cacheHits: after.cacheHits - before.cacheHits,
    cacheMisses: after.cacheMisses - before.cacheMisses,
    actualInputTokens: after.actualInputTokens - before.actualInputTokens,
    actualOutputTokens: after.actualOutputTokens - before.actualOutputTokens,
    actualThinkingTokens: after.actualThinkingTokens - before.actualThinkingTokens,
    estimatedInputTokens: after.estimatedInputTokens - before.estimatedInputTokens,
    structuralStatus: sg.auditSummary?.structuralStatus,
    semanticStatus: sg.auditSummary?.semanticStatus,
  };
}

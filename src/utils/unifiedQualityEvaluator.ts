import type {
  CriticVerdict,
  KnowledgeEdge,
  KnowledgeGraphData,
  KnowledgeNode,
  StudyGuideAuditSummary,
  StudyGuideData,
  StudyGuideSection,
  UnifiedEvaluationIssue,
  UnifiedQualityEvaluation,
} from '../types';
import {
  collectStudyGuideSectionKatexErrors,
  sanitizeStudyGuideSection,
} from './studyGuideAudit';
import { computeKgQualityMetrics } from './knowledgeGraphConsolidation';
import { fenceUntrustedSourceMaterial, UNTRUSTED_SOURCE_DIRECTIVE } from './sourceSegmentation';

/**
 * Stratified source sampler covering beginning, middle, and end windows
 * so evaluation and repair never have a "page 1 only" blind spot.
 */
export function buildStratifiedSourceSample(
  input: string | string[],
  maxChars = 14000
): string {
  const safeMax = Math.max(1200, Math.floor(maxChars));
  if (Array.isArray(input)) {
    const clean = input.map((s) => String(s || '').trim()).filter(Boolean);
    if (clean.length === 0) return '';
    const joined = clean.join('\n\n');
    if (joined.length <= safeMax) return joined;

    // Pick evenly spaced representative segments across the entire document
    const sampleCount = Math.min(clean.length, Math.max(3, Math.min(7, Math.ceil(safeMax / 2400))));
    const perSegBudget = Math.max(400, Math.floor((safeMax - sampleCount * 36) / sampleCount));
    const chosenIndices = new Set<number>();
    for (let i = 0; i < sampleCount; i++) {
      const idx =
        sampleCount === 1
          ? 0
          : Math.round((i * (clean.length - 1)) / (sampleCount - 1));
      chosenIndices.add(idx);
    }
    const ordered = Array.from(chosenIndices).sort((a, b) => a - b);
    return ordered
      .map((idx) => {
        const seg = clean[idx];
        const slice =
          seg.length <= perSegBudget
            ? seg
            : `${seg.slice(0, Math.floor(perSegBudget * 0.6))}\n...\n${seg.slice(
                seg.length - Math.floor(perSegBudget * 0.35)
              )}`;
        return `[Sample Segmen ${idx + 1}/${clean.length}]\n${slice}`;
      })
      .join('\n\n')
      .slice(0, safeMax);
  }

  const text = String(input || '').trim();
  if (text.length <= safeMax) return text;
  const separator = '\n\n[...bagian tengah/lain disampling secara stratifikasi...]\n\n';
  const usable = Math.max(600, safeMax - separator.length * 2);
  const startLen = Math.floor(usable * 0.38);
  const midLen = Math.floor(usable * 0.3);
  const endLen = usable - startLen - midLen;
  const midStart = Math.max(startLen, Math.floor((text.length - midLen) / 2));
  return (
    text.slice(0, startLen).trim() +
    separator +
    text.slice(midStart, midStart + midLen).trim() +
    separator +
    text.slice(text.length - endLen).trim()
  );
}

function buildSectionDigestExcerpt(text: string, maxChars = 1100): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxChars) return clean;
  const head = Math.floor(maxChars * 0.45);
  const mid = Math.floor(maxChars * 0.25);
  const tail = maxChars - head - mid;
  const midStart = Math.floor((clean.length - mid) / 2);
  return `${clean.slice(0, head)} [...] ${clean.slice(midStart, midStart + mid)} [...] ${clean.slice(clean.length - tail)}`;
}

export interface DeterministicArtifactIntegrity {
  kgDanglingEdges: string[];
  kgCyclePairs: string[];
  kgOrphanNodes: string[];
  sgDuplicateSectionTitles: string[];
  sgThinSectionIndices: number[];
  sgKatexErrorsBySection: Record<number, string[]>;
  crossUnmappedNodeIds: string[];
}

/**
 * Zero-cost deterministic integrity checks executed before spending any LLM tokens.
 */
export function runLocalArtifactIntegrityChecks(params: {
  knowledgeGraph?: KnowledgeGraphData | null;
  studyGuide?: Pick<StudyGuideData, 'sections' | 'overview'> | null;
}): DeterministicArtifactIntegrity {
  const kg = params.knowledgeGraph;
  const sg = params.studyGuide;

  const kgDanglingEdges: string[] = [];
  const kgCyclePairs: string[] = [];
  const kgOrphanNodes: string[] = [];

  if (kg && Array.isArray(kg.nodes) && Array.isArray(kg.edges)) {
    const nodeIds = new Set(kg.nodes.map((n) => n.id));
    const connected = new Set<string>();
    const prereqAdj = new Map<string, string[]>();

    for (const edge of kg.edges) {
      if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
        kgDanglingEdges.push(`${edge.id}:${edge.from}->${edge.to}`);
        continue;
      }
      connected.add(edge.from);
      connected.add(edge.to);
      if (edge.relationType === 'PREREQUISITE_OF' || edge.relationType === 'DEPENDS_ON') {
        const list = prereqAdj.get(edge.from) || [];
        list.push(edge.to);
        prereqAdj.set(edge.from, list);
      }
    }

    if (kg.nodes.length > 1) {
      for (const node of kg.nodes) {
        if (!connected.has(node.id) && node.id !== kg.rootNodeId) {
          kgOrphanNodes.push(node.id);
        }
      }
    }

    // DFS cycle detection on prerequisite edges
    const visited = new Set<string>();
    const stack = new Set<string>();
    const dfs = (id: string) => {
      visited.add(id);
      stack.add(id);
      for (const next of prereqAdj.get(id) || []) {
        if (!visited.has(next)) {
          dfs(next);
        } else if (stack.has(next)) {
          kgCyclePairs.push(`${id}->${next}`);
        }
      }
      stack.delete(id);
    };
    for (const id of nodeIds) {
      if (!visited.has(id)) dfs(id);
    }
  }

  const sgDuplicateSectionTitles: string[] = [];
  const sgThinSectionIndices: number[] = [];
  const sgKatexErrorsBySection: Record<number, string[]> = {};
  const crossUnmappedNodeIds: string[] = [];

  const seenTitles = new Map<string, number>();
  const sections = sg?.sections || [];
  sections.forEach((sec, idx) => {
    const normTitle = (sec.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (normTitle) {
      if (seenTitles.has(normTitle)) {
        sgDuplicateSectionTitles.push(`#${idx}:${sec.title}`);
      } else {
        seenTitles.set(normTitle, idx);
      }
    }
    const exampleLen = (sec.workedExamples || []).reduce(
      (sum, ex) => sum + (ex.problemOrCase || '').length + (ex.stepByStepSolution || []).join(' ').length,
      0
    );
    const contentLen =
      (sec.deepExplanation || '').trim().length + (sec.summary || '').trim().length + exampleLen;
    if (contentLen < 120) {
      sgThinSectionIndices.push(idx);
    }
    const latexErrs = collectStudyGuideSectionKatexErrors(sec);
    if (latexErrs.length > 0) {
      sgKatexErrorsBySection[idx] = latexErrs;
    }
  });

  // Verify core KG concepts appear somewhere in the Study Guide text
  if (kg && sections.length > 0) {
    const allSgText = [
      sg?.overview || '',
      ...sections.flatMap((s) => [
        s.title,
        s.summary,
        s.deepExplanation || '',
        ...(s.keyPoints || []),
        ...(s.glossary || []).map((g) => g.term),
      ]),
    ]
      .join(' ')
      .toLowerCase();
    for (const node of kg.nodes) {
      if (node.id === kg.rootNodeId) continue;
      if (node.entityType !== 'concept' && node.entityType !== 'principle' && node.entityType !== 'formula') {
        continue;
      }
      const label = (node.label || '').trim().toLowerCase();
      if (label.length >= 4 && !allSgText.includes(label)) {
        crossUnmappedNodeIds.push(node.id);
      }
    }
  }

  return {
    kgDanglingEdges,
    kgCyclePairs,
    kgOrphanNodes,
    sgDuplicateSectionTitles,
    sgThinSectionIndices,
    sgKatexErrorsBySection,
    crossUnmappedNodeIds,
  };
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}

function normalizeStatus(val: unknown): 'pass' | 'needs_repair' | 'unverified' {
  if (val === 'pass' || val === 'needs_repair' || val === 'unverified') return val;
  if (val === 'approved' || val === 'ok') return 'pass';
  if (val === 'revise' || val === 'reject' || val === 'fail') return 'needs_repair';
  return 'unverified';
}

function normalizeIssueList(
  raw: unknown,
  scope: 'kg_node' | 'sg_section' | 'cross_artifact',
  validSectionCount: number,
  validNodeIds: Set<string>
): UnifiedEvaluationIssue[] {
  if (!Array.isArray(raw)) return [];
  const issues: UnifiedEvaluationIssue[] = [];
  for (let i = 0; i < Math.min(raw.length, 20); i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const severity =
      obj.severity === 'high' || obj.severity === 'medium' || obj.severity === 'low'
        ? obj.severity
        : 'medium';

    const targetType =
      obj.targetType === 'kg_node' || obj.targetType === 'sg_section' || obj.targetType === 'cross_artifact'
        ? obj.targetType
        : scope;

    const rawTargetId = typeof obj.targetId === 'string' ? obj.targetId.trim() : '';
    const problem =
      typeof obj.problem === 'string' && obj.problem.trim()
        ? obj.problem.trim()
        : typeof obj.issue === 'string'
        ? obj.issue.trim()
        : '';
    if (!problem) continue;

    const repairInstruction =
      typeof obj.repairInstruction === 'string' && obj.repairInstruction.trim()
        ? obj.repairInstruction.trim()
        : typeof obj.suggestedRepair === 'string' && obj.suggestedRepair.trim()
        ? obj.suggestedRepair.trim()
        : 'Perbaiki berdasarkan teks sumber asli.';

    let sectionIndex: number | undefined;
    let nodeId: string | undefined;

    if (targetType === 'sg_section') {
      const idx =
        typeof obj.sectionIndex === 'number'
          ? Math.floor(obj.sectionIndex)
          : Number.parseInt(rawTargetId.replace(/[^0-9]/g, ''), 10);
      // Validate index against actual sections so hallucinated indices cannot corrupt state
      if (!Number.isFinite(idx) || idx < 0 || idx >= validSectionCount) continue;
      sectionIndex = idx;
    } else if (targetType === 'kg_node') {
      const candidateNode =
        typeof obj.nodeId === 'string' && obj.nodeId.trim() ? obj.nodeId.trim() : rawTargetId;
      if (candidateNode && validNodeIds.size > 0 && !validNodeIds.has(candidateNode)) {
        continue;
      }
      if (candidateNode) nodeId = candidateNode;
    }

    issues.push({
      issueId:
        typeof obj.issueId === 'string' && obj.issueId.trim()
          ? obj.issueId.trim().slice(0, 64)
          : `${scope}_${i + 1}`,
      severity,
      ...(sectionIndex !== undefined ? { sectionIndex, sectionId: String(sectionIndex) } : {}),
      ...(nodeId ? { nodeId } : {}),
      problem: problem.slice(0, 320),
      ...(typeof obj.evidence === 'string' && obj.evidence.trim()
        ? { evidence: obj.evidence.trim().slice(0, 240) }
        : {}),
      repairInstruction: repairInstruction.slice(0, 360),
    });
  }
  return issues;
}

/**
 * Fail-closed parser for UnifiedQualityEvaluation JSON responses.
 * Rejects malformed outputs as `unverified` rather than silently approving them.
 */
export function parseUnifiedQualityEvaluation(
  rawText: string,
  sectionCount: number,
  validNodeIds: Set<string>,
  localIntegrity: DeterministicArtifactIntegrity,
  nowMs = Date.now()
): UnifiedQualityEvaluation {
  const parsed = extractFirstJsonObject(rawText);
  if (!parsed) {
    return {
      overallStatus: 'unverified',
      knowledgeGraph: { status: 'unverified', issues: [] },
      studyGuide: { status: 'unverified', issues: [] },
      crossArtifact: { status: 'unverified', issues: [] },
      repairPlan: {
        required: false,
        targetedSections: [],
        targetedSectionIndices: [],
        targetedNodeIds: [],
        instructionsBySectionIndex: {},
      },
      summary: 'Respons evaluator kualitas tidak berupa JSON valid (fail-closed: unverified).',
      parseError: true,
      evaluatedAt: nowMs,
    };
  }

  const kgObj = (parsed.knowledgeGraph && typeof parsed.knowledgeGraph === 'object'
    ? parsed.knowledgeGraph
    : {}) as Record<string, unknown>;
  const sgObj = (parsed.studyGuide && typeof parsed.studyGuide === 'object'
    ? parsed.studyGuide
    : {}) as Record<string, unknown>;
  const crossObj = (parsed.crossArtifact && typeof parsed.crossArtifact === 'object'
    ? parsed.crossArtifact
    : {}) as Record<string, unknown>;

  const kgIssues = normalizeIssueList(kgObj.issues, 'kg_node', sectionCount, validNodeIds);
  const sgIssues = normalizeIssueList(sgObj.issues, 'sg_section', sectionCount, validNodeIds);
  const crossIssues = normalizeIssueList(crossObj.issues, 'cross_artifact', sectionCount, validNodeIds);

  // Merge deterministic KaTeX & thin-section findings as mandatory sg_section repair issues
  for (const [idxStr, errs] of Object.entries(localIntegrity.sgKatexErrorsBySection)) {
    const idx = Number(idxStr);
    if (idx >= 0 && idx < sectionCount && errs.length > 0) {
      sgIssues.push({
        issueId: `local_katex_${idx}`,
        severity: 'high',
        sectionIndex: idx,
        sectionId: String(idx),
        problem: `Error kompilasi KaTeX: ${errs.slice(0, 2).join('; ')}`,
        repairInstruction: 'Perbaiki delimiter & sintaks LaTeX ($...$ / $$...$$) agar valid di KaTeX.',
      });
    }
  }
  for (const idx of localIntegrity.sgThinSectionIndices) {
    if (!sgIssues.some((i) => i.sectionIndex === idx)) {
      sgIssues.push({
        issueId: `local_thin_${idx}`,
        severity: 'high',
        sectionIndex: idx,
        sectionId: String(idx),
        problem: 'Penjelasan bagian terlalu tipis (<120 karakter).',
        repairInstruction: 'Perdalam penjelasan mekanisme, definisi, dan contoh kerja berbasis sumber.',
      });
    }
  }

  const targetedSectionIndices: number[] = [];
  const targetedSections: string[] = [];
  const targetedNodeIds: string[] = [];
  const instructionsBySectionIndex: Record<number, string> = {};

  const queueSection = (idx: number, instruction: string) => {
    if (!Number.isFinite(idx) || idx < 0 || idx >= sectionCount) return;
    if (targetedSectionIndices.includes(idx) || targetedSectionIndices.length >= 4) return;
    targetedSectionIndices.push(idx);
    targetedSections.push(String(idx));
    instructionsBySectionIndex[idx] = instruction.slice(0, 420);
  };
  const queueNode = (nodeId: string) => {
    if (!nodeId || !validNodeIds.has(nodeId)) return;
    if (targetedNodeIds.includes(nodeId) || targetedNodeIds.length >= 4) return;
    targetedNodeIds.push(nodeId);
  };

  if (Array.isArray(parsed.repairPlan)) {
    for (const item of parsed.repairPlan.slice(0, 6)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const targetType = obj.targetType === 'kg_node' ? 'kg_node' : 'sg_section';
      const targetId = typeof obj.targetId === 'string' ? obj.targetId.trim() : '';
      const instruction = typeof obj.instruction === 'string' ? obj.instruction.trim() : '';
      if (!targetId || !instruction) continue;
      if (targetType === 'sg_section') {
        const idx = Number.parseInt(targetId.replace(/[^0-9]/g, ''), 10);
        queueSection(idx, instruction);
      } else {
        queueNode(targetId);
      }
    }
  } else if (parsed.repairPlan && typeof parsed.repairPlan === 'object') {
    const rp = parsed.repairPlan as Record<string, unknown>;
    if (Array.isArray(rp.targetedSectionIndices)) {
      for (const rawIdx of rp.targetedSectionIndices) {
        if (typeof rawIdx === 'number') {
          queueSection(Math.floor(rawIdx), 'Perbaiki bagian sesuai temuan evaluator kualitas.');
        }
      }
    }
    if (Array.isArray(rp.targetedNodeIds)) {
      for (const rawNode of rp.targetedNodeIds) {
        if (typeof rawNode === 'string') queueNode(rawNode.trim());
      }
    }
  }

  // Ensure high-severity SG issues are automatically queued (bounded)
  for (const issue of sgIssues) {
    if (issue.severity !== 'high' || issue.sectionIndex === undefined) continue;
    queueSection(issue.sectionIndex, issue.repairInstruction || issue.problem);
  }

  const kgStatus =
    kgIssues.some((i) => i.severity === 'high') || localIntegrity.kgDanglingEdges.length > 0
      ? 'needs_repair'
      : kgObj.status === 'skipped'
      ? 'skipped'
      : normalizeStatus(kgObj.status);
  const sgStatus =
    sgIssues.some((i) => i.severity === 'high') || Object.keys(localIntegrity.sgKatexErrorsBySection).length > 0
      ? 'needs_repair'
      : normalizeStatus(sgObj.status);
  const crossStatus = crossIssues.some((i) => i.severity === 'high')
    ? 'needs_repair'
    : crossObj.status === 'skipped'
    ? 'skipped'
    : normalizeStatus(crossObj.status);

  let overallStatus: UnifiedQualityEvaluation['overallStatus'];
  if (kgStatus === 'needs_repair' || sgStatus === 'needs_repair' || crossStatus === 'needs_repair') {
    overallStatus = 'needs_repair';
  } else if (kgStatus === 'pass' && sgStatus === 'pass') {
    overallStatus = 'pass';
  } else {
    overallStatus = normalizeStatus(parsed.overallStatus);
  }

  const targetCount = targetedSectionIndices.length + targetedNodeIds.length;
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 320)
      : overallStatus === 'pass'
      ? 'Knowledge Graph & Study Guide lulus evaluasi terpadu.'
      : `Ditemukan ${targetCount} target perbaikan terarah.`;

  return {
    overallStatus,
    knowledgeGraph: { status: kgStatus, issues: kgIssues },
    studyGuide: { status: sgStatus, notes: summary, issues: sgIssues },
    crossArtifact: { status: crossStatus, issues: crossIssues },
    repairPlan: {
      required: targetedSectionIndices.length > 0 || targetedNodeIds.length > 0,
      targetedSections,
      targetedSectionIndices,
      targetedNodeIds,
      instructionsBySectionIndex,
    },
    summary,
    evaluatedAt: nowMs,
  };
}

export interface UnifiedEvaluatorAgentCall {
  (params: {
    role: 'unified_evaluator' | 'targeted_repair';
    systemPrompt: string;
    userPrompt: string;
    maxTokens: number;
    temperature: number;
  }): Promise<{ content: string; modelId: string; usedSlotIndex: number; latencyMs?: number }>;
}

/**
 * Single-request Unified Quality Evaluation covering Knowledge Graph + Study Guide +
 * cross-artifact consistency + bounded repair plan.
 */
export async function runUnifiedQualityEvaluation(params: {
  sourceExcerpt: string;
  knowledgeGraph?: KnowledgeGraphData | null;
  studyGuide: Pick<StudyGuideData, 'overview' | 'sections' | 'conceptConnections'>;
  language: 'id' | 'en';
  callAgent: UnifiedEvaluatorAgentCall;
}): Promise<{
  evaluation: UnifiedQualityEvaluation;
  localIntegrity: DeterministicArtifactIntegrity;
  modelId: string;
  usedSlotIndex: number;
  latencyMs?: number;
}> {
  const localIntegrity = runLocalArtifactIntegrityChecks({
    knowledgeGraph: params.knowledgeGraph,
    studyGuide: params.studyGuide,
  });

  const validNodeIds = new Set((params.knowledgeGraph?.nodes || []).map((n) => n.id));
  const kgMetrics = params.knowledgeGraph ? computeKgQualityMetrics(params.knowledgeGraph) : null;
  const compactKg = params.knowledgeGraph
    ? {
        metrics: kgMetrics,
        totalNodes: params.knowledgeGraph.nodes.length,
        totalEdges: params.knowledgeGraph.edges.length,
        nodes: params.knowledgeGraph.nodes.slice(0, 120).map((n) => ({
          id: n.id,
          label: n.label,
          layer: n.layer,
          entityType: n.entityType,
          stage: n.stage,
          summary: (n.summary || '').slice(0, 90),
        })),
        edges: params.knowledgeGraph.edges.slice(0, 140).map((e) => ({
          id: e.id,
          from: e.from,
          to: e.to,
          rel: e.relationType,
        })),
        danglingEdges: localIntegrity.kgDanglingEdges,
        cyclePairs: localIntegrity.kgCyclePairs,
        orphanNodes: localIntegrity.kgOrphanNodes.slice(0, 20),
      }
    : null;

  const compactSections = params.studyGuide.sections.map((sec, idx) => ({
    index: idx,
    title: sec.title,
    summary: (sec.summary || '').slice(0, 240),
    explanationChars: (sec.deepExplanation || '').length,
    explanationExcerpt: buildSectionDigestExcerpt(sec.deepExplanation || '', 1100),
    keyPoints: (sec.keyPoints || []).slice(0, 8).map((kp) => String(kp).slice(0, 90)),
    workedExamples: (sec.workedExamples || []).slice(0, 3).map((ex) => (ex.problemOrCase || '').slice(0, 110)),
    pitfalls: (sec.commonPitfalls || []).slice(0, 4).map((p) => (p.misconception || '').slice(0, 100)),
    glossaryTerms: (sec.glossary || []).slice(0, 8).map((g) => g.term),
    katexErrors: localIntegrity.sgKatexErrorsBySection[idx] || [],
  }));

  const isId = params.language === 'id';
  const systemPrompt = `${UNTRUSTED_SOURCE_DIRECTIVE}
Anda adalah Evaluator Kualitas Terpadu (1 panggilan) untuk Knowledge Graph & Study Guide TheaLearn.
Tugas Anda:
1. Periksa akurasi substansi, duplikasi, tepi kontradiktif, dan hierarki Knowledge Graph (jika tersedia).
2. Periksa kedalaman penjelasan, keakuratan rumus/LaTeX, contoh kerja, dan miskonsepsi Study Guide.
3. Periksa konsistensi lintas artefak (apakah konsep inti KG tercakup dalam Study Guide).
4. Jika ada bagian bermasalah, buat repairPlan terarah (maksimal 4 target spesifik) TANPA meminta regenerasi penuh.
Output WAJIB berupa 1 objek JSON valid dengan skema:
{
  "overallStatus": "pass" | "needs_repair" | "unverified",
  "knowledgeGraph": { "status": "pass" | "needs_repair" | "unverified", "issues": [{ "targetType": "kg_node", "targetId": "node_id", "severity": "high" | "medium" | "low", "issue": "...", "suggestedRepair": "..." }] },
  "studyGuide": { "status": "pass" | "needs_repair" | "unverified", "issues": [{ "targetType": "sg_section", "targetId": "0", "severity": "high" | "medium" | "low", "issue": "...", "suggestedRepair": "..." }] },
  "crossArtifact": { "status": "pass" | "needs_repair" | "unverified", "issues": [{ "targetType": "cross_artifact", "targetId": "global", "severity": "high" | "medium" | "low", "issue": "...", "suggestedRepair": "..." }] },
  "repairPlan": [{ "targetType": "sg_section" | "kg_node", "targetId": "0", "priority": 1, "instruction": "..." }],
  "summary": "${isId ? 'Ringkasan 1 kalimat dalam Bahasa Indonesia.' : 'One-sentence summary in English.'}"
}`;

  const stratifiedSource = buildStratifiedSourceSample(params.sourceExcerpt, 14000);
  const userPrompt = [
    fenceUntrustedSourceMaterial(stratifiedSource, 'source_excerpt_stratified'),
    `LOCAL_INTEGRITY_PRECHECK:\n${JSON.stringify(localIntegrity)}`,
    compactKg ? `KNOWLEDGE_GRAPH:\n${JSON.stringify(compactKg)}` : 'KNOWLEDGE_GRAPH: null',
    `STUDY_GUIDE_SECTIONS:\n${JSON.stringify(compactSections)}`,
  ].join('\n\n');

  const res = await params.callAgent({
    role: 'unified_evaluator',
    systemPrompt,
    userPrompt,
    maxTokens: 2400,
    temperature: 0.15,
  });

  const evaluation: UnifiedQualityEvaluation = {
    ...parseUnifiedQualityEvaluation(
      res.content,
      params.studyGuide.sections.length,
      validNodeIds,
      localIntegrity
    ),
    modelId: res.modelId,
    slotIndex: res.usedSlotIndex,
    latencyMs: res.latencyMs,
  };

  return {
    evaluation,
    localIntegrity,
    modelId: res.modelId,
    usedSlotIndex: res.usedSlotIndex,
    latencyMs: res.latencyMs,
  };
}

/**
 * Bounded Targeted Repair for Study Guide sections.
 * Only sends flagged sections (never full document regeneration).
 * Validates repaired output before applying so a corrupt response never overwrites a valid section.
 */
export async function runTargetedStudyGuideRepair(params: {
  sections: StudyGuideSection[];
  repairPlan: UnifiedQualityEvaluation['repairPlan'];
  sourceExcerpt: string;
  language: 'id' | 'en';
  maxRepairAttempts?: number;
  maxSectionsToRepair?: number;
  callAgent: UnifiedEvaluatorAgentCall;
}): Promise<{
  sections: StudyGuideSection[];
  repairedIndices: number[];
  attemptsUsed: number;
  skippedReason?: string;
}> {
  const maxAttempts = Math.max(0, Math.min(2, params.maxRepairAttempts ?? 1));
  const maxSections = Math.max(1, Math.min(4, params.maxSectionsToRepair ?? 3));

  const sgTargets = (params.repairPlan?.targetedSectionIndices || [])
    .map((idx) => ({
      index: Math.floor(idx),
      instruction:
        params.repairPlan.instructionsBySectionIndex?.[idx] ||
        'Perdalam penjelasan, pastikan akurasi fakta & validitas LaTeX sesuai sumber.',
    }))
    .filter((item) => Number.isFinite(item.index) && item.index >= 0 && item.index < params.sections.length)
    .slice(0, maxSections);

  if (sgTargets.length === 0 || maxAttempts === 0) {
    return {
      sections: params.sections,
      repairedIndices: [],
      attemptsUsed: 0,
      skippedReason: sgTargets.length === 0 ? 'no_sg_targets' : 'max_attempts_zero',
    };
  }

  const nextSections = [...params.sections];
  const repairedIndices: number[] = [];
  let attemptsUsed = 0;

  while (attemptsUsed < maxAttempts) {
    attemptsUsed += 1;
    const payload = sgTargets.map((t) => ({
      index: t.index,
      instruction: t.instruction,
      currentSection: nextSections[t.index],
    }));

    const systemPrompt = `${UNTRUSTED_SOURCE_DIRECTIVE}
Anda adalah Editor Perbaikan Terarah TheaLearn.
Perbaiki HANYA bagian (section) yang diminta sesuai instruksi tanpa mengubah struktur JSON atau menghapus fakta valid.
Pastikan seluruh rumus LaTeX ($...$ / $$...$$) valid secara KaTeX.
Bahasa output: ${params.language === 'id' ? 'Bahasa Indonesia' : 'English'}.
Kembalikan JSON:
{
  "repairedSections": [
    {
      "index": 0,
      "section": { "title": "...", "summary": "...", "deepExplanation": "...", "keyPoints": [...], "workedExamples": [...], "commonPitfalls": [...], "glossary": [...] }
    }
  ]
}`;

    const userPrompt = [
      fenceUntrustedSourceMaterial(params.sourceExcerpt.slice(0, 10000), 'repair_source_excerpt'),
      `TARGETS_TO_REPAIR:\n${JSON.stringify(payload)}`,
    ].join('\n\n');

    try {
      const res = await params.callAgent({
        role: 'targeted_repair',
        systemPrompt,
        userPrompt,
        maxTokens: 4800,
        temperature: 0.25,
      });

      const parsed = extractFirstJsonObject(res.content);
      const list = Array.isArray(parsed?.repairedSections) ? parsed.repairedSections : [];
      let appliedAny = false;

      for (const entry of list) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as { index?: unknown; section?: unknown };
        const idx = typeof obj.index === 'number' ? Math.floor(obj.index) : -1;
        if (idx < 0 || idx >= nextSections.length) continue;
        if (!sgTargets.some((t) => t.index === idx)) continue;
        if (!obj.section || typeof obj.section !== 'object') continue;

        const orig = nextSections[idx];
        const cand = obj.section as Partial<StudyGuideSection>;
        const merged = sanitizeStudyGuideSection({
          ...orig,
          title: typeof cand.title === 'string' && cand.title.trim() ? cand.title.trim() : orig.title,
          summary: typeof cand.summary === 'string' && cand.summary.trim() ? cand.summary.trim() : orig.summary,
          deepExplanation:
            typeof cand.deepExplanation === 'string' && cand.deepExplanation.trim().length >= 80
              ? cand.deepExplanation.trim()
              : orig.deepExplanation,
          keyPoints: Array.isArray(cand.keyPoints) && cand.keyPoints.length > 0 ? cand.keyPoints : orig.keyPoints,
          workedExamples:
            Array.isArray(cand.workedExamples) && cand.workedExamples.length > 0
              ? cand.workedExamples
              : orig.workedExamples,
          commonPitfalls:
            Array.isArray(cand.commonPitfalls) && cand.commonPitfalls.length > 0
              ? cand.commonPitfalls
              : orig.commonPitfalls,
          glossary: Array.isArray(cand.glossary) && cand.glossary.length > 0 ? cand.glossary : orig.glossary,
        });

        // Guard: do not replace a LaTeX-clean section with a broken one
        const origErrs = collectStudyGuideSectionKatexErrors(orig).length;
        const newErrs = collectStudyGuideSectionKatexErrors(merged).length;
        if (newErrs > origErrs) continue;

        nextSections[idx] = merged;
        if (!repairedIndices.includes(idx)) repairedIndices.push(idx);
        appliedAny = true;
      }

      if (appliedAny) break;
    } catch {
      // Preserve valid prior sections untouched on repair failure
      break;
    }
  }

  return {
    sections: nextSections,
    repairedIndices,
    attemptsUsed,
  };
}

/**
 * Bounded Targeted Repair for Knowledge Graph nodes & edges.
 * Patches only flagged node IDs / dangling or contradictory links, and strictly
 * rejects dangling edges or prerequisite cycles before committing.
 */
export async function runTargetedKnowledgeGraphRepair(params: {
  knowledgeGraph: KnowledgeGraphData;
  repairPlan: UnifiedQualityEvaluation['repairPlan'];
  issues?: UnifiedEvaluationIssue[];
  sourceExcerpt: string;
  language: 'id' | 'en';
  alreadyRepairedNodeIds?: Set<string>;
  maxNodesToRepair?: number;
  callAgent: UnifiedEvaluatorAgentCall;
}): Promise<{
  knowledgeGraph: KnowledgeGraphData;
  repairedNodeIds: string[];
  removedEdgeCount: number;
  addedEdgeCount: number;
  skippedReason?: string;
}> {
  const maxNodes = Math.max(1, Math.min(4, params.maxNodesToRepair ?? 4));
  const seen = params.alreadyRepairedNodeIds || new Set<string>();
  const validNodeIds = new Set(params.knowledgeGraph.nodes.map((n) => n.id));
  const targetIds = (params.repairPlan?.targetedNodeIds || [])
    .filter((id) => validNodeIds.has(id) && !seen.has(id))
    .slice(0, maxNodes);

  if (targetIds.length === 0) {
    return {
      knowledgeGraph: params.knowledgeGraph,
      repairedNodeIds: [],
      removedEdgeCount: 0,
      addedEdgeCount: 0,
      skippedReason: 'no_kg_targets',
    };
  }

  const targetNodes = params.knowledgeGraph.nodes.filter((n) => targetIds.includes(n.id));
  const relatedEdges = params.knowledgeGraph.edges.filter(
    (e) => targetIds.includes(e.from) || targetIds.includes(e.to)
  );
  const relevantIssues = (params.issues || []).filter((i) => i.nodeId && targetIds.includes(i.nodeId));

  const systemPrompt = `${UNTRUSTED_SOURCE_DIRECTIVE}
Anda adalah Editor Perbaikan Terarah Knowledge Graph TheaLearn.
Perbaiki HANYA simpul/relasi yang ditandai tanpa menghapus simpul root atau membuat siklus prasyarat.
Bahasa: ${params.language === 'id' ? 'Bahasa Indonesia' : 'English'}.
Kembalikan JSON valid:
{
  "patchedNodes": [{ "id": "...", "label": "...", "summary": "...", "detailedDescription": "..." }],
  "removeEdgeIds": ["..."],
  "addEdges": [{ "id": "...", "from": "...", "to": "...", "relationType": "RELATED_TO", "layer": "conceptual", "label": "..." }]
}`;

  const userPrompt = [
    fenceUntrustedSourceMaterial(buildStratifiedSourceSample(params.sourceExcerpt, 8000), 'kg_repair_source'),
    `ISSUES:\n${JSON.stringify(relevantIssues)}`,
    `TARGET_NODES:\n${JSON.stringify(targetNodes)}`,
    `RELATED_EDGES:\n${JSON.stringify(relatedEdges)}`,
    `VALID_NODE_IDS:\n${JSON.stringify(Array.from(validNodeIds).slice(0, 120))}`,
  ].join('\n\n');

  try {
    const res = await params.callAgent({
      role: 'targeted_repair',
      systemPrompt,
      userPrompt,
      maxTokens: 2400,
      temperature: 0.15,
    });
    const parsed = extractFirstJsonObject(res.content);
    if (!parsed) {
      return {
        knowledgeGraph: params.knowledgeGraph,
        repairedNodeIds: [],
        removedEdgeCount: 0,
        addedEdgeCount: 0,
        skippedReason: 'invalid_repair_json',
      };
    }

    const nodeMap = new Map<string, KnowledgeNode>(
      params.knowledgeGraph.nodes.map((n) => [n.id, n])
    );
    const repairedNodeIds: string[] = [];

    if (Array.isArray(parsed.patchedNodes)) {
      for (const raw of parsed.patchedNodes) {
        if (!raw || typeof raw !== 'object') continue;
        const p = raw as Partial<KnowledgeNode>;
        if (typeof p.id !== 'string' || !targetIds.includes(p.id)) continue;
        const orig = nodeMap.get(p.id);
        if (!orig) continue;
        nodeMap.set(p.id, {
          ...orig,
          label: typeof p.label === 'string' && p.label.trim() ? p.label.trim() : orig.label,
          summary: typeof p.summary === 'string' && p.summary.trim() ? p.summary.trim() : orig.summary,
          detailedDescription:
            typeof p.detailedDescription === 'string' && p.detailedDescription.trim()
              ? p.detailedDescription.trim()
              : orig.detailedDescription,
        });
        repairedNodeIds.push(p.id);
      }
    }

    const removeSet = new Set(
      Array.isArray(parsed.removeEdgeIds)
        ? parsed.removeEdgeIds.filter((x): x is string => typeof x === 'string')
        : []
    );
    const nextEdges: KnowledgeEdge[] = params.knowledgeGraph.edges.filter(
      (e) => !removeSet.has(e.id) && validNodeIds.has(e.from) && validNodeIds.has(e.to)
    );
    const removedEdgeCount = params.knowledgeGraph.edges.length - nextEdges.length;

    let addedEdgeCount = 0;
    if (Array.isArray(parsed.addEdges)) {
      const existingKeys = new Set(nextEdges.map((e) => `${e.from}::${e.relationType}::${e.to}`));
      for (const raw of parsed.addEdges.slice(0, 8)) {
        if (!raw || typeof raw !== 'object') continue;
        const e = raw as Partial<KnowledgeEdge>;
        if (
          typeof e.from !== 'string' ||
          typeof e.to !== 'string' ||
          e.from === e.to ||
          !validNodeIds.has(e.from) ||
          !validNodeIds.has(e.to)
        ) {
          continue;
        }
        const rel = typeof e.relationType === 'string' ? e.relationType : 'RELATED_TO';
        const key = `${e.from}::${rel}::${e.to}`;
        if (existingKeys.has(key)) continue;

        const candidateEdge: KnowledgeEdge = {
          id: typeof e.id === 'string' && e.id.trim() ? e.id.trim() : `kg_repair_${nextEdges.length + 1}`,
          from: e.from,
          to: e.to,
          relationType: rel as KnowledgeEdge['relationType'],
          layer: e.layer === 'hierarchy' || e.layer === 'learning_dependency' ? e.layer : 'conceptual',
          label: typeof e.label === 'string' ? e.label.trim() : rel.toLowerCase(),
          extractionMethod: 'inferred',
          confidence: 0.7,
        };

        // Guard: reject any candidate edge that introduces a prerequisite cycle
        const trialIntegrity = runLocalArtifactIntegrityChecks({
          knowledgeGraph: {
            ...params.knowledgeGraph,
            nodes: Array.from(nodeMap.values()),
            edges: [...nextEdges, candidateEdge],
          },
        });
        if (trialIntegrity.kgCyclePairs.length > 0) continue;

        nextEdges.push(candidateEdge);
        existingKeys.add(key);
        addedEdgeCount += 1;
      }
    }

    return {
      knowledgeGraph: {
        ...params.knowledgeGraph,
        nodes: Array.from(nodeMap.values()),
        edges: nextEdges,
      },
      repairedNodeIds,
      removedEdgeCount,
      addedEdgeCount,
    };
  } catch {
    return {
      knowledgeGraph: params.knowledgeGraph,
      repairedNodeIds: [],
      removedEdgeCount: 0,
      addedEdgeCount: 0,
      skippedReason: 'repair_call_failed',
    };
  }
}

export interface PostRepairValidationResult {
  verified: boolean;
  before: DeterministicArtifactIntegrity;
  after: DeterministicArtifactIntegrity;
  remainingHighIssuesForTargets: string[];
  resolvedTargets: string[];
}

/**
 * Mandatory deterministic post-repair re-validation.
 * Ensures `reconciled` is only reported when repaired targets have zero remaining
 * high-severity deterministic defects (KaTeX, thin sections, dangling edges, cycles).
 */
export function revalidateAfterRepair(params: {
  beforeIntegrity: DeterministicArtifactIntegrity;
  knowledgeGraph?: KnowledgeGraphData | null;
  studyGuide?: Pick<StudyGuideData, 'sections' | 'overview'> | null;
  repairedSectionIndices: number[];
  repairedNodeIds?: string[];
}): PostRepairValidationResult {
  const after = runLocalArtifactIntegrityChecks({
    knowledgeGraph: params.knowledgeGraph,
    studyGuide: params.studyGuide,
  });

  const remainingHighIssuesForTargets: string[] = [];
  const resolvedTargets: string[] = [];

  for (const idx of params.repairedSectionIndices) {
    const katexLeft = after.sgKatexErrorsBySection[idx]?.length || 0;
    const stillThin = after.sgThinSectionIndices.includes(idx);
    if (katexLeft > 0) {
      remainingHighIssuesForTargets.push(`sg_section_${idx}:katex_errors(${katexLeft})`);
    }
    if (stillThin) {
      remainingHighIssuesForTargets.push(`sg_section_${idx}:thin_section`);
    }
    if (katexLeft === 0 && !stillThin) {
      resolvedTargets.push(`sg_section_${idx}`);
    }
  }

  for (const nodeId of params.repairedNodeIds || []) {
    const stillDangling = after.kgDanglingEdges.some((d) => d.includes(nodeId));
    const stillCycle = after.kgCyclePairs.some((c) => c.includes(nodeId));
    if (stillDangling) {
      remainingHighIssuesForTargets.push(`kg_node_${nodeId}:dangling_edge`);
    }
    if (stillCycle) {
      remainingHighIssuesForTargets.push(`kg_node_${nodeId}:prereq_cycle`);
    }
    if (!stillDangling && !stillCycle) {
      resolvedTargets.push(`kg_node_${nodeId}`);
    }
  }

  const anyRepairApplied =
    params.repairedSectionIndices.length > 0 || (params.repairedNodeIds || []).length > 0;
  const verified =
    anyRepairApplied &&
    remainingHighIssuesForTargets.length === 0 &&
    after.kgDanglingEdges.length <= params.beforeIntegrity.kgDanglingEdges.length &&
    after.kgCyclePairs.length <= params.beforeIntegrity.kgCyclePairs.length;

  return {
    verified,
    before: params.beforeIntegrity,
    after,
    remainingHighIssuesForTargets,
    resolvedTargets,
  };
}

/**
 * Adapter mapping UnifiedQualityEvaluation -> backward-compatible StudyGuideAuditSummary
 * so existing Study Guide UI cards continue rendering without breakage.
 *
 * V3 Honesty Rule: `overallStatus: 'reconciled'` is set ONLY when repair ran AND
 * post-repair validation confirmed zero remaining high-severity issues on repaired targets.
 */
export function mapUnifiedEvaluationToStudyGuideAuditSummary(params: {
  evaluation: UnifiedQualityEvaluation;
  repairedIndices: number[];
  repairedNodeIds?: string[];
  postRepairVerified?: boolean;
  remainingRepairIssues?: string[];
  authorSlot?: number;
  authorModel?: string;
  evaluatorModelId: string;
  evaluatorSlotIndex: number;
}): StudyGuideAuditSummary {
  const {
    evaluation,
    repairedIndices,
    repairedNodeIds = [],
    postRepairVerified,
    remainingRepairIssues = [],
    authorSlot,
    authorModel,
    evaluatorModelId,
    evaluatorSlotIndex,
  } = params;

  const anyRepair = repairedIndices.length > 0 || repairedNodeIds.length > 0;
  const isVerifiedReconciled = anyRepair && postRepairVerified === true;

  const criticVerdict: CriticVerdict =
    evaluation.overallStatus === 'pass'
      ? 'pass'
      : evaluation.overallStatus === 'needs_repair'
      ? 'revise'
      : 'unverified';

  const overallStatus: StudyGuideAuditSummary['overallStatus'] =
    evaluation.overallStatus === 'pass'
      ? 'pass'
      : isVerifiedReconciled
      ? 'reconciled'
      : 'unverified';

  const fallbackSummary = evaluation.summary || evaluation.studyGuide.notes || '';
  const sgNote = evaluation.studyGuide.issues.map((i) => i.problem).slice(0, 3).join(' · ') || fallbackSummary;
  const crossNote =
    evaluation.crossArtifact.issues.map((i) => i.problem).slice(0, 2).join(' · ') || fallbackSummary;

  const repairNote = isVerifiedReconciled
    ? `Perbaikan terarah terverifikasi (${repairedIndices.length} bagian SG${repairedNodeIds.length > 0 ? `, ${repairedNodeIds.length} simpul KG` : ''}).`
    : anyRepair
    ? `Perbaikan diterapkan, namun re-validasi belum tuntas: ${remainingRepairIssues.slice(0, 2).join('; ') || 'status unverified'}.`
    : fallbackSummary;

  return {
    overallStatus,
    authorSlot,
    authorModel,
    depthCriticSlot: evaluatorSlotIndex,
    depthCriticModel: evaluatorModelId,
    depthVerdict: criticVerdict,
    depthNote: sgNote,
    pedagogyCriticSlot: evaluatorSlotIndex,
    pedagogyCriticModel: evaluatorModelId,
    pedagogyVerdict: criticVerdict,
    pedagogyNote: crossNote,
    ...(anyRepair
      ? {
          reconcilerSlot: evaluatorSlotIndex,
          reconcilerModel: evaluatorModelId,
          reconcilerDecision: isVerifiedReconciled ? ('reconciled' as const) : ('unverified' as const),
          reconcilerNote: repairNote,
          revisedSectionIndices: repairedIndices,
        }
      : {
          reconcilerDecision: 'not_required' as const,
          reconcilerNote: fallbackSummary,
        }),
    auditedAt: Date.now(),
  };
}

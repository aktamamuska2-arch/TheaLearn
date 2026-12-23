import type {
  CriticVerdict,
  KnowledgeGraphData,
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
import { fenceUntrustedSourceMaterial, UNTRUSTED_SOURCE_DIRECTIVE } from './sourceSegmentation';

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
  const compactKg = params.knowledgeGraph
    ? {
        nodes: params.knowledgeGraph.nodes.slice(0, 45).map((n) => ({
          id: n.id,
          label: n.label,
          layer: n.layer,
          entityType: n.entityType,
          stage: n.stage,
        })),
        edgeCount: params.knowledgeGraph.edges.length,
        danglingEdges: localIntegrity.kgDanglingEdges,
        cyclePairs: localIntegrity.kgCyclePairs,
      }
    : null;

  const compactSections = params.studyGuide.sections.map((sec, idx) => ({
    index: idx,
    title: sec.title,
    summary: (sec.summary || '').slice(0, 180),
    explanationChars: (sec.deepExplanation || '').length,
    explanationPreview: (sec.deepExplanation || '').slice(0, 600),
    hasWorkedExample: (sec.workedExamples || []).length > 0,
    pitfallCount: (sec.commonPitfalls || []).length,
    katexErrors: localIntegrity.sgKatexErrorsBySection[idx] || [],
  }));

  const isId = params.language === 'id';
  const systemPrompt = `${UNTRUSTED_SOURCE_DIRECTIVE}
Anda adalah Evaluator Kualitas Terpadu (1 panggilan) untuk Knowledge Graph & Study Guide TheaLearn.
Tugas Anda:
1. Periksa akurasi substansi & hierarki Knowledge Graph (jika tersedia).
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

  const userPrompt = [
    fenceUntrustedSourceMaterial(params.sourceExcerpt.slice(0, 12000), 'source_excerpt'),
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
 * Adapter mapping UnifiedQualityEvaluation -> backward-compatible StudyGuideAuditSummary
 * so existing Study Guide UI cards continue rendering without breakage.
 */
export function mapUnifiedEvaluationToStudyGuideAuditSummary(params: {
  evaluation: UnifiedQualityEvaluation;
  repairedIndices: number[];
  authorSlot?: number;
  authorModel?: string;
  evaluatorModelId: string;
  evaluatorSlotIndex: number;
}): StudyGuideAuditSummary {
  const { evaluation, repairedIndices, authorSlot, authorModel, evaluatorModelId, evaluatorSlotIndex } = params;

  const criticVerdict: CriticVerdict =
    evaluation.overallStatus === 'pass'
      ? 'pass'
      : evaluation.overallStatus === 'needs_repair'
      ? 'revise'
      : 'unverified';

  const overallStatus: StudyGuideAuditSummary['overallStatus'] =
    evaluation.overallStatus === 'pass'
      ? 'pass'
      : repairedIndices.length > 0
      ? 'reconciled'
      : 'unverified';

  const fallbackSummary = evaluation.summary || evaluation.studyGuide.notes || '';
  const sgNote = evaluation.studyGuide.issues.map((i) => i.problem).slice(0, 3).join(' · ') || fallbackSummary;
  const crossNote =
    evaluation.crossArtifact.issues.map((i) => i.problem).slice(0, 2).join(' · ') || fallbackSummary;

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
    ...(repairedIndices.length > 0
      ? {
          reconcilerSlot: evaluatorSlotIndex,
          reconcilerModel: evaluatorModelId,
          reconcilerDecision: 'reconciled' as const,
          reconcilerNote: `Perbaikan terarah diterapkan pada ${repairedIndices.length} bagian.`,
          revisedSectionIndices: repairedIndices,
        }
      : {
          reconcilerDecision: 'not_required' as const,
          reconcilerNote: fallbackSummary,
        }),
    auditedAt: Date.now(),
  };
}

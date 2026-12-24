import type { KnowledgeEdge, KnowledgeEvidence, KnowledgeGraphData, KnowledgeNode } from '../types.ts';
import { computeKnowledgeGraphContentFingerprint } from './contentFingerprint.ts';

export interface KgDuplicateCandidate {
  nodeIdA: string;
  labelA: string;
  nodeIdB: string;
  labelB: string;
  similarity: number;
  reason: string;
  contextA?: string;
  contextB?: string;
}

export interface KgContradictoryEdgePair {
  edgeIdA: string;
  edgeIdB: string;
  from: string;
  to: string;
  relationA: string;
  relationB: string;
}

export interface KgConflictReport {
  nearDuplicatePairs: KgDuplicateCandidate[];
  contradictoryEdges: KgContradictoryEdgePair[];
  orphanNodeIds: string[];
  brokenEdgeIds: string[];
  cyclePairs: string[];
  ambiguousCount: number;
  scannedNodeCount: number;
  totalNodeCount: number;
}

export interface KgQualityMetrics {
  nodeCount: number;
  edgeCount: number;
  evidenceCoverageRate: number;
  duplicateCandidateRate: number;
  brokenEdgeRate: number;
  cycleCount: number;
  orphanRate: number;
}

export interface KgConflictResolutionPatch {
  mergeNodes?: Array<{ keepId: string; dropId: string; reason?: string }>;
  removeEdgeIds?: string[];
}

function tokenizeNormalizedLabel(label: string): string[] {
  return String(label || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

function jaccardSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap += 1;
  }
  const union = setA.size + setB.size - overlap;
  return union > 0 ? overlap / union : 0;
}

function unionStrings(a?: string[], b?: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of [a, b]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const val = String(raw || '').trim();
      if (!val) continue;
      const key = val.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(val);
    }
  }
  return out;
}

function composeUniqueText(primary?: string, secondary?: string, separator = ' '): string | undefined {
  const p = String(primary || '').trim();
  const s = String(secondary || '').trim();
  if (!p && !s) return undefined;
  if (!p) return s;
  if (!s) return p;
  const pNorm = p.toLowerCase().replace(/\s+/g, ' ');
  const sNorm = s.toLowerCase().replace(/\s+/g, ' ');
  if (pNorm === sNorm || pNorm.includes(sNorm)) return p;
  if (sNorm.includes(pNorm)) return s;
  return `${p}${separator}${s}`;
}

function detectPrerequisiteCycles(nodes: KnowledgeNode[], edges: KnowledgeEdge[]): string[] {
  const nodeIds = new Set(nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
    if (edge.relationType === 'PREREQUISITE_OF' || edge.relationType === 'DEPENDS_ON') {
      const list = adj.get(edge.from) || [];
      list.push(edge.to);
      adj.set(edge.from, list);
    }
  }
  const visited = new Set<string>();
  const stack = new Set<string>();
  const cycles: string[] = [];

  const dfs = (id: string) => {
    visited.add(id);
    stack.add(id);
    for (const next of adj.get(id) || []) {
      if (!visited.has(next)) {
        dfs(next);
      } else if (stack.has(next)) {
        cycles.push(`${id}->${next}`);
      }
    }
    stack.delete(id);
  };

  for (const id of nodeIds) {
    if (!visited.has(id)) dfs(id);
  }
  return cycles;
}

/**
 * Checks whether two nodes have explicitly incompatible domain disambiguation
 * (e.g., two concepts both called "Limit" in different chapters/domains).
 */
export function areNodesContextuallyCompatibleForMerge(a: KnowledgeNode, b: KnowledgeNode): boolean {
  const disA = (a.disambiguation || '').trim().toLowerCase();
  const disB = (b.disambiguation || '').trim().toLowerCase();
  if (disA && disB && disA !== disB) {
    return false;
  }
  const domA = (a.domainId || '').trim().toLowerCase();
  const domB = (b.domainId || '').trim().toLowerCase();
  if (domA && domB && domA !== domB) {
    return false;
  }
  return true;
}

/**
 * Scalable deterministic KG conflict, near-duplicate, and contradiction detector.
 * Uses token/alias/normalized-label blocking across ALL nodes in the graph
 * (eliminating the V3 `.slice(0, 120)` blind spot on large graphs).
 */
export function detectAmbiguousGraphConflicts(
  graph: Pick<KnowledgeGraphData, 'rootNodeId' | 'nodes' | 'edges'>,
  options?: { similarityThreshold?: number; maxPairs?: number; maxBlockSize?: number }
): KgConflictReport {
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const similarityThreshold = options?.similarityThreshold ?? 0.65;
  const maxPairs = options?.maxPairs ?? 30;
  const maxBlockSize = options?.maxBlockSize ?? 40;

  const nodeIds = new Set(nodes.map((n) => n.id));
  const brokenEdgeIds: string[] = [];
  const connected = new Set<string>();
  const directionalMap = new Map<string, KnowledgeEdge[]>();

  for (const edge of edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
      brokenEdgeIds.push(edge.id);
      continue;
    }
    connected.add(edge.from);
    connected.add(edge.to);
    const key = `${edge.from}::${edge.to}`;
    const arr = directionalMap.get(key) || [];
    arr.push(edge);
    directionalMap.set(key, arr);
  }

  const orphanNodeIds: string[] = [];
  if (nodes.length > 1) {
    for (const node of nodes) {
      if (!connected.has(node.id) && node.id !== graph.rootNodeId) {
        orphanNodeIds.push(node.id);
      }
    }
  }

  // Detect opposite-direction prerequisite/dependency contradictions (A -> B and B -> A)
  const contradictoryEdges: KgContradictoryEdgePair[] = [];
  const seenEdgePairs = new Set<string>();
  const prereqTypes = new Set(['PREREQUISITE_OF', 'DEPENDS_ON']);
  for (const edge of edges) {
    if (!prereqTypes.has(edge.relationType)) continue;
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
    const reverseEdges = directionalMap.get(`${edge.to}::${edge.from}`) || [];
    for (const rev of reverseEdges) {
      if (!prereqTypes.has(rev.relationType)) continue;
      if (rev.id === edge.id) continue;
      const pairKey = [edge.id, rev.id].sort().join('|');
      if (seenEdgePairs.has(pairKey)) continue;
      seenEdgePairs.add(pairKey);
      contradictoryEdges.push({
        edgeIdA: edge.id,
        edgeIdB: rev.id,
        from: edge.from,
        to: edge.to,
        relationA: edge.relationType,
        relationB: rev.relationType,
      });
    }
  }

  // Full-graph deterministic blocking (indexes normalized label, aliases, and informative tokens)
  const candidates = nodes.filter(
    (n) => n.id !== graph.rootNodeId && (n.label || '').trim().length >= 3
  );
  const meta = candidates.map((node) => {
    const norm = node.label.trim().toLowerCase().replace(/\s+/g, ' ');
    const aliasNorms = (node.aliases || []).map((a) => a.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
    const labelTokens = tokenizeNormalizedLabel(node.label);
    const aliasTokens = aliasNorms.flatMap((a) => tokenizeNormalizedLabel(a));
    const uniqueTokens = Array.from(new Set([...labelTokens, ...aliasTokens]));
    return { node, norm, aliasNorms, labelTokens, uniqueTokens };
  });

  const blocks = new Map<string, number[]>();
  const addToBlock = (key: string, idx: number) => {
    if (!key) return;
    const arr = blocks.get(key) || [];
    if (arr.length < maxBlockSize) {
      arr.push(idx);
      blocks.set(key, arr);
    }
  };

  meta.forEach((entry, idx) => {
    addToBlock(`norm:${entry.norm}`, idx);
    for (const a of entry.aliasNorms) {
      addToBlock(`norm:${a}`, idx);
    }
    for (const tok of entry.labelTokens) {
      if (tok.length >= 3) addToBlock(`tok:${tok}`, idx);
    }
  });

  const nearDuplicatePairs: KgDuplicateCandidate[] = [];
  const checkedPairs = new Set<string>();
  const orderedBlocks = [
    ...Array.from(blocks.entries()).filter(([k]) => k.startsWith('norm:')),
    ...Array.from(blocks.entries()).filter(([k]) => k.startsWith('tok:')),
  ];

  for (const [, indices] of orderedBlocks) {
    if (indices.length < 2) continue;
    for (let x = 0; x < indices.length && nearDuplicatePairs.length < maxPairs; x++) {
      for (let y = x + 1; y < indices.length && nearDuplicatePairs.length < maxPairs; y++) {
        const i = Math.min(indices[x], indices[y]);
        const j = Math.max(indices[x], indices[y]);
        if (i === j) continue;
        const pairKey = `${i}:${j}`;
        if (checkedPairs.has(pairKey)) continue;
        checkedPairs.add(pairKey);

        const a = meta[i];
        const b = meta[j];
        if (!areNodesContextuallyCompatibleForMerge(a.node, b.node)) continue;

        const exactNorm =
          a.norm === b.norm ||
          a.aliasNorms.includes(b.norm) ||
          b.aliasNorms.includes(a.norm);
        if (!exactNorm && a.node.entityType !== b.node.entityType && a.node.layer !== b.node.layer) {
          continue;
        }
        const sim = exactNorm ? 1 : jaccardSimilarity(a.labelTokens, b.labelTokens);
        if (sim >= similarityThreshold) {
          nearDuplicatePairs.push({
            nodeIdA: a.node.id,
            labelA: a.node.label,
            nodeIdB: b.node.id,
            labelB: b.node.label,
            similarity: Number(sim.toFixed(2)),
            reason: exactNorm ? 'exact_normalized_or_alias' : 'token_overlap',
            contextA: a.node.disambiguation || a.node.chapterTitle || a.node.domainId,
            contextB: b.node.disambiguation || b.node.chapterTitle || b.node.domainId,
          });
        }
      }
    }
    if (nearDuplicatePairs.length >= maxPairs) break;
  }

  const cyclePairs = detectPrerequisiteCycles(nodes, edges);
  const ambiguousCount = nearDuplicatePairs.length + contradictoryEdges.length;

  return {
    nearDuplicatePairs,
    contradictoryEdges,
    orphanNodeIds,
    brokenEdgeIds,
    cyclePairs,
    ambiguousCount,
    scannedNodeCount: candidates.length,
    totalNodeCount: nodes.length,
  };
}

/**
 * Deterministic KG quality metrics used by evaluators and benchmarks.
 */
export function computeKgQualityMetrics(
  graph: Pick<KnowledgeGraphData, 'rootNodeId' | 'nodes' | 'edges' | 'evidence'>
): KgQualityMetrics {
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const nodeCount = nodes.length;
  const edgeCount = edges.length;

  if (nodeCount === 0) {
    return {
      nodeCount: 0,
      edgeCount: 0,
      evidenceCoverageRate: 0,
      duplicateCandidateRate: 0,
      brokenEdgeRate: 0,
      cycleCount: 0,
      orphanRate: 0,
    };
  }

  const evidenceNodeIds = new Set<string>();
  for (const ev of graph.evidence || []) {
    for (const cid of ev.relatedConceptIds || []) {
      if (cid) evidenceNodeIds.add(cid);
    }
  }
  const nonRootNodes = nodes.filter((n) => n.id !== graph.rootNodeId);
  const coveredNodes = nonRootNodes.filter(
    (n) => evidenceNodeIds.has(n.id) || (Array.isArray(n.evidenceIds) && n.evidenceIds.length > 0)
  );
  const evidenceCoverageRate =
    nonRootNodes.length > 0 ? Number((coveredNodes.length / nonRootNodes.length).toFixed(3)) : 1;

  const conflicts = detectAmbiguousGraphConflicts(graph);
  const duplicateCandidateRate = Number(
    Math.min(1, conflicts.nearDuplicatePairs.length / Math.max(1, nodeCount)).toFixed(3)
  );
  const brokenEdgeRate =
    edgeCount > 0 ? Number((conflicts.brokenEdgeIds.length / edgeCount).toFixed(3)) : 0;
  const orphanRate =
    nonRootNodes.length > 0 ? Number((conflicts.orphanNodeIds.length / nonRootNodes.length).toFixed(3)) : 0;

  return {
    nodeCount,
    edgeCount,
    evidenceCoverageRate,
    duplicateCandidateRate,
    brokenEdgeRate,
    cycleCount: conflicts.cyclePairs.length,
    orphanRate,
  };
}

/**
 * Rich semantic conflict resolution prompt including full node metadata,
 * aliases, summaries, descriptions, keywords, evidence snippets, and incident edges.
 */
export function buildKgConflictResolutionPrompt(
  conflicts: KgConflictReport,
  language: 'id' | 'en',
  graph?: Pick<KnowledgeGraphData, 'nodes' | 'edges' | 'evidence'>
): { systemPrompt: string; userPrompt: string } {
  const isId = language === 'id';
  const systemPrompt = isId
    ? `Anda adalah Editor Resolusi Konflik Knowledge Graph. Putuskan HANYA pasangan duplikat yang benar-benar merujuk pada konsep identik secara semantik (nama sama dengan konteks/domain berbeda JANGAN digabung, contoh: dua konsep "Limit" di topik berbeda). Sertakan penghapusan tepi prasyarat yang kontradiktif. Kembalikan JSON valid: {"mergeNodes":[{"keepId":"...","dropId":"...","reason":"..."}],"removeEdgeIds":["..."]}`
    : `You are a Knowledge Graph Conflict Resolution Editor. Merge ONLY duplicate node pairs that genuinely represent the same semantic concept (do NOT merge homonyms with different domain/context, e.g., two different "Limit" concepts). Also remove contradictory prerequisite edges. Return valid JSON: {"mergeNodes":[{"keepId":"...","dropId":"...","reason":"..."}],"removeEdgeIds":["..."]}`;

  const nodeMap = new Map<string, KnowledgeNode>((graph?.nodes || []).map((n) => [n.id, n]));
  const evidenceList: KnowledgeEvidence[] = graph?.evidence || [];
  const edgesList: KnowledgeEdge[] = graph?.edges || [];

  const describeNode = (nodeId: string) => {
    const n = nodeMap.get(nodeId);
    if (!n) return { id: nodeId };
    const relEvidence = evidenceList
      .filter((ev) => (ev.relatedConceptIds || []).includes(nodeId) || (n.evidenceIds || []).includes(ev.id))
      .slice(0, 3)
      .map((ev) => ({ id: ev.id, title: ev.title, snippet: (ev.sourceExcerpt || ev.content || '').slice(0, 140) }));
    const incidentEdges = edgesList
      .filter((e) => e.from === nodeId || e.to === nodeId)
      .slice(0, 5)
      .map((e) => `${e.from}-[${e.relationType}]->${e.to}`);
    return {
      id: n.id,
      label: n.label,
      aliases: n.aliases || [],
      disambiguation: n.disambiguation,
      domainId: n.domainId,
      chapterTitle: n.chapterTitle,
      entityType: n.entityType,
      summary: (n.summary || '').slice(0, 220),
      detailedDescription: (n.detailedDescription || '').slice(0, 260),
      keywords: (n.keywords || []).slice(0, 8),
      evidence: relEvidence,
      incidentEdges,
    };
  };

  const enrichedPairs = conflicts.nearDuplicatePairs.slice(0, 12).map((pair) => ({
    similarity: pair.similarity,
    reason: pair.reason,
    nodeA: describeNode(pair.nodeIdA),
    nodeB: describeNode(pair.nodeIdB),
  }));

  const userPrompt = JSON.stringify({
    nearDuplicatePairs: enrichedPairs,
    contradictoryEdges: conflicts.contradictoryEdges.slice(0, 12),
  });

  return { systemPrompt, userPrompt };
}

function mergeTwoNodesDeterministically(keep: KnowledgeNode, drop: KnowledgeNode): KnowledgeNode {
  const sourceMaterialIds = unionStrings(
    [...(keep.sourceMaterialIds || []), ...(keep.sourceMaterialId ? [keep.sourceMaterialId] : [])],
    [...(drop.sourceMaterialIds || []), ...(drop.sourceMaterialId ? [drop.sourceMaterialId] : [])]
  );

  const aliases = unionStrings(
    [...(keep.aliases || []), ...(drop.label && drop.label !== keep.label ? [drop.label] : [])],
    drop.aliases
  );
  const renamedFromLabels = unionStrings(
    keep.renamedFromLabels,
    [...(drop.renamedFromLabels || []), ...(drop.label && drop.label !== keep.label ? [drop.label] : [])]
  );
  const keywords = unionStrings(keep.keywords, drop.keywords);
  const evidenceIds = unionStrings(keep.evidenceIds, drop.evidenceIds);
  const misconceptionNotes = unionStrings(keep.misconceptionNotes, drop.misconceptionNotes);
  const learningObjectives = unionStrings(keep.learningObjectives, drop.learningObjectives);
  const prerequisiteConceptIds = unionStrings(keep.prerequisiteConceptIds, drop.prerequisiteConceptIds).filter(
    (id) => id !== keep.id && id !== drop.id
  );

  return {
    ...keep,
    canonicalName: keep.canonicalName || drop.canonicalName || keep.label,
    aliases: aliases.length > 0 ? aliases : undefined,
    renamedFromLabels: renamedFromLabels.length > 0 ? renamedFromLabels : undefined,
    disambiguation: keep.disambiguation || drop.disambiguation,
    domainId: keep.domainId || drop.domainId,
    subjectId: keep.subjectId || drop.subjectId,
    chapterTitle: keep.chapterTitle || drop.chapterTitle,
    sectionTitle: keep.sectionTitle || drop.sectionTitle,
    summary: composeUniqueText(keep.summary, drop.summary, ' ') || keep.summary,
    definition: composeUniqueText(keep.definition, drop.definition, ' '),
    detailedDescription: composeUniqueText(keep.detailedDescription, drop.detailedDescription, '\n\n'),
    sourceExcerpt: composeUniqueText(keep.sourceExcerpt, drop.sourceExcerpt, ' | '),
    sourceMaterialId: keep.sourceMaterialId || drop.sourceMaterialId,
    sourceMaterialIds: sourceMaterialIds.length > 0 ? sourceMaterialIds : undefined,
    sourcePageNumber: keep.sourcePageNumber ?? drop.sourcePageNumber,
    keywords,
    evidenceIds,
    prerequisiteConceptIds: prerequisiteConceptIds.length > 0 ? prerequisiteConceptIds : undefined,
    misconceptionNotes: misconceptionNotes.length > 0 ? misconceptionNotes : undefined,
    learningObjectives: learningObjectives.length > 0 ? learningObjectives : undefined,
    confidence: Math.max(keep.confidence ?? 0, drop.confidence ?? 0),
    stage: Math.min(keep.stage, drop.stage),
  };
}

/**
 * Deterministic metadata-preserving conflict resolution patcher.
 * Preserves aliases, keywords, evidenceIds, provenance, descriptions, and remaps
 * ALL edges, prerequisiteConceptIds, and evidence.relatedConceptIds without creating
 * dangling edges, self-loops, or deleting the root node.
 * Also updates contentFingerprint and bumps version when the graph mutates.
 */
export function applyKgConflictResolution(
  graph: KnowledgeGraphData,
  patch: KgConflictResolutionPatch
): { graph: KnowledgeGraphData; mergedNodes: number; removedEdges: number } {
  const nodeMap = new Map<string, KnowledgeNode>(graph.nodes.map((n) => [n.id, { ...n }]));
  const remap = new Map<string, string>();
  const dropped = new Set<string>();
  let mergedNodes = 0;

  const resolveChainTarget = (id: string): string => {
    let cur = id;
    const guard = new Set<string>();
    while (remap.has(cur) && !guard.has(cur)) {
      guard.add(cur);
      cur = remap.get(cur)!;
    }
    return cur;
  };

  for (const m of patch.mergeNodes || []) {
    if (!m || typeof m.keepId !== 'string' || typeof m.dropId !== 'string') continue;
    const keepId = resolveChainTarget(m.keepId);
    const dropId = resolveChainTarget(m.dropId);
    if (keepId === dropId) continue;
    if (dropId === graph.rootNodeId) continue;
    if (dropped.has(keepId) || dropped.has(dropId)) continue;
    const keepNode = nodeMap.get(keepId);
    const dropNode = nodeMap.get(dropId);
    if (!keepNode || !dropNode) continue;
    if (!areNodesContextuallyCompatibleForMerge(keepNode, dropNode)) continue;

    nodeMap.set(keepId, mergeTwoNodesDeterministically(keepNode, dropNode));
    nodeMap.delete(dropId);
    remap.set(dropId, keepId);
    dropped.add(dropId);
    mergedNodes += 1;
  }

  const removeEdgeSet = new Set(
    (patch.removeEdgeIds || []).filter((id): id is string => typeof id === 'string')
  );

  // Remap prerequisiteConceptIds on every surviving node
  const nextNodes = Array.from(nodeMap.values()).map((n) => {
    if (!Array.isArray(n.prerequisiteConceptIds) || n.prerequisiteConceptIds.length === 0) return n;
    const remappedPrereqs = Array.from(
      new Set(
        n.prerequisiteConceptIds
          .map((pid) => resolveChainTarget(pid))
          .filter((pid) => pid !== n.id && nodeMap.has(pid))
      )
    );
    return { ...n, prerequisiteConceptIds: remappedPrereqs };
  });
  const nextNodeIds = new Set(nextNodes.map((n) => n.id));

  const seenEdgeKeys = new Map<string, number>();
  const nextEdges: KnowledgeEdge[] = [];
  const edgeRemap = new Map<string, string>();
  let removedEdges = 0;

  for (const edge of graph.edges) {
    if (removeEdgeSet.has(edge.id)) {
      removedEdges += 1;
      continue;
    }
    const from = resolveChainTarget(edge.from);
    const to = resolveChainTarget(edge.to);
    if (from === to || !nextNodeIds.has(from) || !nextNodeIds.has(to)) {
      removedEdges += 1;
      continue;
    }
    const dedupeKey = `${from}::${edge.relationType}::${to}`;
    const existingIdx = seenEdgeKeys.get(dedupeKey);
    if (existingIdx !== undefined) {
      // Preserve evidenceIds & sourceExcerpt from duplicate edge onto surviving edge
      const existing = nextEdges[existingIdx];
      nextEdges[existingIdx] = {
        ...existing,
        evidenceIds: unionStrings(existing.evidenceIds, edge.evidenceIds),
        sourceExcerpt: composeUniqueText(existing.sourceExcerpt, edge.sourceExcerpt, ' | '),
        confidence: Math.max(existing.confidence ?? 0, edge.confidence ?? 0),
      };
      edgeRemap.set(edge.id, existing.id);
      removedEdges += 1;
      continue;
    }
    seenEdgeKeys.set(dedupeKey, nextEdges.length);
    nextEdges.push(from === edge.from && to === edge.to ? edge : { ...edge, from, to });
  }

  const nextEvidence = (graph.evidence || []).map((ev) => ({
    ...ev,
    relatedConceptIds: Array.from(
      new Set(
        (ev.relatedConceptIds || [])
          .map((id) => resolveChainTarget(id))
          .filter((id) => nextNodeIds.has(id))
      )
    ),
    ...(Array.isArray(ev.relatedRelationshipIds)
      ? {
          relatedRelationshipIds: Array.from(
            new Set(
              ev.relatedRelationshipIds
                .map((eid) => edgeRemap.get(eid) || eid)
                .filter((eid) => nextEdges.some((e) => e.id === eid))
            )
          ),
        }
      : {}),
  }));

  const nextOutlines = Array.isArray(graph.hierarchyOutlines)
    ? graph.hierarchyOutlines.map((o) => ({
        ...o,
        nodeIds: Array.from(
          new Set(
            (o.nodeIds || [])
              .map((nid) => resolveChainTarget(nid))
              .filter((nid) => nextNodeIds.has(nid))
          )
        ),
      }))
    : undefined;

  const mutated = mergedNodes > 0 || removedEdges > 0;
  const nextGraphBase: KnowledgeGraphData = {
    ...graph,
    nodes: nextNodes,
    edges: nextEdges,
    evidence: nextEvidence,
    ...(nextOutlines ? { hierarchyOutlines: nextOutlines } : {}),
    ...(mutated ? { version: (graph.version || 1) + 1, updatedAt: Date.now() } : {}),
  };
  nextGraphBase.contentFingerprint = computeKnowledgeGraphContentFingerprint(nextGraphBase);

  return {
    graph: nextGraphBase,
    mergedNodes,
    removedEdges,
  };
}

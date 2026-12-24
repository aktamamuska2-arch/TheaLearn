import type { KnowledgeEdge, KnowledgeGraphData, KnowledgeNode } from '../types';

export interface KgDuplicateCandidate {
  nodeIdA: string;
  labelA: string;
  nodeIdB: string;
  labelB: string;
  similarity: number;
  reason: string;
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
 * Deterministic KG conflict, near-duplicate, and contradiction detector.
 * Runs at zero LLM cost to decide whether a conditional consolidation call is actually needed.
 */
export function detectAmbiguousGraphConflicts(
  graph: Pick<KnowledgeGraphData, 'rootNodeId' | 'nodes' | 'edges'>,
  options?: { similarityThreshold?: number; maxPairs?: number }
): KgConflictReport {
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const similarityThreshold = options?.similarityThreshold ?? 0.65;
  const maxPairs = options?.maxPairs ?? 20;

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
  const seenPairs = new Set<string>();
  const prereqTypes = new Set(['PREREQUISITE_OF', 'DEPENDS_ON']);
  for (const edge of edges) {
    if (!prereqTypes.has(edge.relationType)) continue;
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) continue;
    const reverseEdges = directionalMap.get(`${edge.to}::${edge.from}`) || [];
    for (const rev of reverseEdges) {
      if (!prereqTypes.has(rev.relationType)) continue;
      if (rev.id === edge.id) continue;
      const pairKey = [edge.id, rev.id].sort().join('|');
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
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

  // Detect near-duplicate concept labels (ignoring root and very short labels)
  const nearDuplicatePairs: KgDuplicateCandidate[] = [];
  const candidates = nodes
    .filter((n) => n.id !== graph.rootNodeId && (n.label || '').trim().length >= 4)
    .slice(0, 120);
  const tokenized = candidates.map((n) => ({
    node: n,
    norm: n.label.trim().toLowerCase().replace(/\s+/g, ' '),
    tokens: tokenizeNormalizedLabel(n.label),
  }));

  for (let i = 0; i < tokenized.length && nearDuplicatePairs.length < maxPairs; i++) {
    for (let j = i + 1; j < tokenized.length && nearDuplicatePairs.length < maxPairs; j++) {
      const a = tokenized[i];
      const b = tokenized[j];
      if (a.node.entityType !== b.node.entityType && a.node.layer !== b.node.layer) {
        // Different entity types/layers usually represent distinct concepts unless nearly identical
        if (a.norm !== b.norm) continue;
      }
      const sim = a.norm === b.norm ? 1 : jaccardSimilarity(a.tokens, b.tokens);
      if (sim >= similarityThreshold) {
        nearDuplicatePairs.push({
          nodeIdA: a.node.id,
          labelA: a.node.label,
          nodeIdB: b.node.id,
          labelB: b.node.label,
          similarity: Number(sim.toFixed(2)),
          reason: a.norm === b.norm ? 'exact_normalized_label' : 'token_overlap',
        });
      }
    }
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
  const coveredNodes = nonRootNodes.filter((n) => evidenceNodeIds.has(n.id));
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
 * Compact prompt for conditional LLM ambiguity resolution (only called when
 * deterministic consolidation finds ambiguous duplicate pairs or contradictory edges).
 */
export function buildKgConflictResolutionPrompt(
  conflicts: KgConflictReport,
  language: 'id' | 'en'
): { systemPrompt: string; userPrompt: string } {
  const isId = language === 'id';
  const systemPrompt = isId
    ? `Anda adalah Editor Resolusi Konflik Knowledge Graph. Putuskan HANYA pasangan duplikat yang benar-benar merujuk pada konsep identik dan tepi prasyarat yang kontradiktif. Kembalikan JSON valid: {"mergeNodes":[{"keepId":"...","dropId":"...","reason":"..."}],"removeEdgeIds":["..."]}`
    : `You are a Knowledge Graph Conflict Resolution Editor. Decide ONLY duplicate node pairs that genuinely refer to the same concept and contradictory prerequisite edges. Return valid JSON: {"mergeNodes":[{"keepId":"...","dropId":"...","reason":"..."}],"removeEdgeIds":["..."]}`;

  const userPrompt = JSON.stringify({
    nearDuplicatePairs: conflicts.nearDuplicatePairs.slice(0, 12),
    contradictoryEdges: conflicts.contradictoryEdges.slice(0, 12),
  });

  return { systemPrompt, userPrompt };
}

/**
 * Applies a validated conflict resolution patch to a KnowledgeGraphData without
 * creating dangling edges or deleting the root node.
 */
export function applyKgConflictResolution(
  graph: KnowledgeGraphData,
  patch: KgConflictResolutionPatch
): { graph: KnowledgeGraphData; mergedNodes: number; removedEdges: number } {
  const validNodeIds = new Set(graph.nodes.map((n) => n.id));
  const remap = new Map<string, string>();
  const dropped = new Set<string>();
  let mergedNodes = 0;

  for (const m of patch.mergeNodes || []) {
    if (!m || typeof m.keepId !== 'string' || typeof m.dropId !== 'string') continue;
    if (m.keepId === m.dropId) continue;
    if (m.dropId === graph.rootNodeId) continue;
    if (!validNodeIds.has(m.keepId) || !validNodeIds.has(m.dropId)) continue;
    if (dropped.has(m.keepId) || dropped.has(m.dropId)) continue;
    remap.set(m.dropId, m.keepId);
    dropped.add(m.dropId);
    mergedNodes += 1;
  }

  const removeEdgeSet = new Set(
    (patch.removeEdgeIds || []).filter((id): id is string => typeof id === 'string')
  );

  const nextNodes = graph.nodes.filter((n) => !dropped.has(n.id));
  const nextNodeIds = new Set(nextNodes.map((n) => n.id));
  const seenEdgeKeys = new Set<string>();
  const nextEdges: KnowledgeEdge[] = [];
  let removedEdges = 0;

  for (const edge of graph.edges) {
    if (removeEdgeSet.has(edge.id)) {
      removedEdges += 1;
      continue;
    }
    const from = remap.get(edge.from) || edge.from;
    const to = remap.get(edge.to) || edge.to;
    if (from === to || !nextNodeIds.has(from) || !nextNodeIds.has(to)) {
      removedEdges += 1;
      continue;
    }
    const dedupeKey = `${from}::${edge.relationType}::${to}`;
    if (seenEdgeKeys.has(dedupeKey)) {
      removedEdges += 1;
      continue;
    }
    seenEdgeKeys.add(dedupeKey);
    nextEdges.push(from === edge.from && to === edge.to ? edge : { ...edge, from, to });
  }

  const nextEvidence = (graph.evidence || []).map((ev) => ({
    ...ev,
    relatedConceptIds: Array.from(
      new Set((ev.relatedConceptIds || []).map((id) => remap.get(id) || id).filter((id) => nextNodeIds.has(id)))
    ),
  }));

  return {
    graph: {
      ...graph,
      nodes: nextNodes,
      edges: nextEdges,
      evidence: nextEvidence,
    },
    mergedNodes,
    removedEdges,
  };
}

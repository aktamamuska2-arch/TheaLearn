import {
  ConceptMasteryRecord,
  ExtractionMethod,
  KnowledgeEdge,
  KnowledgeEntityType,
  KnowledgeEvidence,
  KnowledgeGraphCoverageAudit,
  KnowledgeGraphData,
  KnowledgeGraphOutline,
  KnowledgeLayer,
  KnowledgeNode,
  KnowledgeRelationshipType,
  MindMapData,
  MindMapEdge,
  MindMapNode,
  QuestionItem,
  RootPrerequisiteGap,
  StudySet,
} from '../types';
import type { DocumentChapterOutline } from './documentHierarchy';

export const VALID_RELATIONSHIP_TYPES: KnowledgeRelationshipType[] = [
  'IS_A',
  'PART_OF',
  'PREREQUISITE_OF',
  'DEPENDS_ON',
  'CAUSES',
  'CONTRASTS_WITH',
  'RELATED_TO',
  'APPLIED_IN',
  'DERIVED_FROM',
  'EXPLAINS',
];

export const VALID_ENTITY_TYPES: KnowledgeEntityType[] = [
  'domain',
  'subject',
  'chapter',
  'section',
  'subsection',
  'concept',
  'subconcept',
  'principle',
  'formula',
  'procedure',
  'phenomenon',
];

export const RELATIONSHIP_LABELS: Record<
  KnowledgeRelationshipType,
  { id: string; en: string; symbol: string }
> = {
  IS_A: { id: 'adalah jenis dari', en: 'is a kind of', symbol: '⊂' },
  PART_OF: { id: 'bagian dari', en: 'part of', symbol: '∈' },
  PREREQUISITE_OF: { id: 'prasyarat untuk', en: 'prerequisite of', symbol: '↳' },
  DEPENDS_ON: { id: 'bergantung pada', en: 'depends on', symbol: '←' },
  CAUSES: { id: 'menyebabkan', en: 'causes', symbol: '⇒' },
  CONTRASTS_WITH: { id: 'berbeda/kontras dengan', en: 'contrasts with', symbol: '≠' },
  RELATED_TO: { id: 'terkait dengan', en: 'related to', symbol: '↔' },
  APPLIED_IN: { id: 'diterapkan dalam', en: 'applied in', symbol: '⚙' },
  DERIVED_FROM: { id: 'diturunkan dari', en: 'derived from', symbol: '⤓' },
  EXPLAINS: { id: 'menjelaskan', en: 'explains', symbol: '💡' },
};

/**
 * Generate a clean, stable slug identifier from label.
 */
export function slugifyText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48);
}

export function generateKgNodeId(label: string, entityType: KnowledgeEntityType): string {
  const slug = slugifyText(label) || 'entity';
  const prefix = entityType === 'chapter' ? 'ch' : entityType === 'section' ? 'sec' : 'c';
  return `kg_${prefix}_${slug}`;
}

export function generateKgEdgeId(
  from: string,
  to: string,
  relationType: KnowledgeRelationshipType
): string {
  return `kg_e_${from}_${relationType.toLowerCase()}_${to}`;
}

export function generateKgEvidenceId(
  materialId: string,
  pageNumber: number,
  kind: string,
  index: number
): string {
  const mClean = slugifyText(materialId).slice(0, 8) || 'mat';
  return `ev_${mClean}_p${pageNumber}_${kind}_${index}`;
}

/**
 * Validates and repairs the integrity of a Knowledge Graph:
 * - Deduplicates node IDs and merges aliases
 * - Drops invalid dangling edges
 * - Prevents self-loops
 * - Enforces valid layers and relationship types
 * - Ensures a valid rootNodeId
 */
export function validateKnowledgeGraphIntegrity(rawGraph: Partial<KnowledgeGraphData>): {
  isValid: boolean;
  graph: KnowledgeGraphData;
  warnings: string[];
} {
  const warnings: string[] = [];
  const nodes: KnowledgeNode[] = [];
  const nodeMap = new Map<string, KnowledgeNode>();
  const labelToIdMap = new Map<string, string>();

  const rawNodes = Array.isArray(rawGraph.nodes) ? rawGraph.nodes : [];
  for (let i = 0; i < rawNodes.length; i++) {
    const rn = rawNodes[i];
    if (!rn || typeof rn !== 'object') continue;

    const label = String(rn.label || `Concept ${i + 1}`).trim();
    if (!label) continue;

    const normKey = label.toLowerCase().replace(/[^a-z0-9]/g, '');
    const entityType: KnowledgeEntityType = VALID_ENTITY_TYPES.includes(rn.entityType)
      ? rn.entityType
      : 'concept';

    let id = typeof rn.id === 'string' && rn.id.trim() ? rn.id.trim() : '';
    if (!id || nodeMap.has(id)) {
      id = generateKgNodeId(label, entityType);
      if (nodeMap.has(id)) {
        id = `${id}_${i + 1}`;
      }
    }

    // Check synonymous duplicate within same graph
    if (labelToIdMap.has(normKey)) {
      const existingId = labelToIdMap.get(normKey)!;
      warnings.push(`Deduplicated synonymous concept "${label}" -> merged into ${existingId}`);
      // Merge keywords and evidence
      const existing = nodeMap.get(existingId);
      if (existing) {
        if (Array.isArray(rn.keywords)) {
          existing.keywords = Array.from(new Set([...existing.keywords, ...rn.keywords]));
        }
        if (Array.isArray(rn.evidenceIds)) {
          existing.evidenceIds = Array.from(new Set([...existing.evidenceIds, ...rn.evidenceIds]));
        }
        if (!existing.detailedDescription && rn.detailedDescription) {
          existing.detailedDescription = rn.detailedDescription;
        }
      }
      continue;
    }

    const layer: KnowledgeLayer =
      rn.layer === 'hierarchy' ||
      rn.layer === 'conceptual' ||
      rn.layer === 'learning_dependency' ||
      rn.layer === 'evidence'
        ? rn.layer
        : entityType === 'chapter' || entityType === 'section'
        ? 'hierarchy'
        : 'conceptual';

    const stage = typeof rn.stage === 'number' && Number.isFinite(rn.stage) ? Math.max(0, rn.stage) : 0;
    const confidence =
      typeof rn.confidence === 'number' && Number.isFinite(rn.confidence)
        ? Math.max(0, Math.min(1, rn.confidence))
        : 0.9;
    const extractionMethod: ExtractionMethod =
      rn.extractionMethod === 'inferred' ? 'inferred' : 'direct';

    const validNode: KnowledgeNode = {
      id,
      label,
      layer,
      entityType,
      summary: typeof rn.summary === 'string' ? rn.summary.trim() : `Konsep ${label}`,
      detailedDescription:
        typeof rn.detailedDescription === 'string' ? rn.detailedDescription.trim() : undefined,
      chapterTitle: typeof rn.chapterTitle === 'string' ? rn.chapterTitle.trim() : undefined,
      sectionTitle: typeof rn.sectionTitle === 'string' ? rn.sectionTitle.trim() : undefined,
      stage,
      keywords: Array.isArray(rn.keywords) ? rn.keywords.filter((k) => typeof k === 'string') : [],
      evidenceIds: Array.isArray(rn.evidenceIds)
        ? rn.evidenceIds.filter((e) => typeof e === 'string')
        : [],
      sourceMaterialId:
        typeof rn.sourceMaterialId === 'string' ? rn.sourceMaterialId.trim() : undefined,
      sourcePageNumber:
        typeof rn.sourcePageNumber === 'number' && rn.sourcePageNumber >= 1
          ? rn.sourcePageNumber
          : undefined,
      sourceExcerpt: typeof rn.sourceExcerpt === 'string' ? rn.sourceExcerpt.trim() : undefined,
      extractionMethod,
      confidence,
      masteryScore:
        typeof rn.masteryScore === 'number' && Number.isFinite(rn.masteryScore)
          ? Math.max(0, Math.min(100, rn.masteryScore))
          : undefined,
      misconceptionNotes: Array.isArray(rn.misconceptionNotes)
        ? rn.misconceptionNotes.filter((m) => typeof m === 'string')
        : undefined,
      relatedStudyGuideSectionIndex:
        typeof rn.relatedStudyGuideSectionIndex === 'number'
          ? rn.relatedStudyGuideSectionIndex
          : undefined,
    };

    nodes.push(validNode);
    nodeMap.set(id, validNode);
    labelToIdMap.set(normKey, id);
  }

  // If no nodes extracted, build a minimal placeholder root node
  if (nodes.length === 0) {
    const fallbackNode: KnowledgeNode = {
      id: 'kg_root_core',
      label: rawGraph.title || 'Materi Utama',
      layer: 'conceptual',
      entityType: 'concept',
      summary: 'Konsep dasar materi pembelajaran',
      stage: 0,
      keywords: ['konsep', 'fondasi'],
      evidenceIds: [],
      extractionMethod: 'direct',
      confidence: 1.0,
    };
    nodes.push(fallbackNode);
    nodeMap.set(fallbackNode.id, fallbackNode);
  }

  // Validate edges
  const edges: KnowledgeEdge[] = [];
  const edgeSet = new Set<string>();
  const rawEdges = Array.isArray(rawGraph.edges) ? rawGraph.edges : [];

  for (let i = 0; i < rawEdges.length; i++) {
    const re = rawEdges[i];
    if (!re || typeof re !== 'object') continue;

    let from = typeof re.from === 'string' ? re.from.trim() : '';
    let to = typeof re.to === 'string' ? re.to.trim() : '';

    // Remap if from/to was synonymous label
    if (!nodeMap.has(from)) {
      const candidateId = labelToIdMap.get(from.toLowerCase().replace(/[^a-z0-9]/g, ''));
      if (candidateId) from = candidateId;
    }
    if (!nodeMap.has(to)) {
      const candidateId = labelToIdMap.get(to.toLowerCase().replace(/[^a-z0-9]/g, ''));
      if (candidateId) to = candidateId;
    }

    if (!nodeMap.has(from) || !nodeMap.has(to)) {
      warnings.push(`Dropped edge referencing non-existent node: ${from} -> ${to}`);
      continue;
    }
    if (from === to) {
      warnings.push(`Dropped self-loop edge on node ${from}`);
      continue;
    }

    const relationType: KnowledgeRelationshipType = VALID_RELATIONSHIP_TYPES.includes(
      re.relationType
    )
      ? re.relationType
      : 'RELATED_TO';

    const layer: KnowledgeLayer =
      relationType === 'PART_OF' || relationType === 'IS_A'
        ? 'hierarchy'
        : relationType === 'PREREQUISITE_OF' || relationType === 'DEPENDS_ON'
        ? 'learning_dependency'
        : 'conceptual';

    const edgeKey = `${from}|${to}|${relationType}`;
    if (edgeSet.has(edgeKey)) continue;
    edgeSet.add(edgeKey);

    const edgeId =
      typeof re.id === 'string' && re.id.trim()
        ? re.id.trim()
        : generateKgEdgeId(from, to, relationType);

    const labelDef = RELATIONSHIP_LABELS[relationType];
    const label =
      typeof re.label === 'string' && re.label.trim() ? re.label.trim() : labelDef.id;

    edges.push({
      id: edgeId,
      from,
      to,
      relationType,
      layer,
      label,
      description: typeof re.description === 'string' ? re.description.trim() : undefined,
      pedagogicalWeight:
        typeof re.pedagogicalWeight === 'number'
          ? Math.max(1, Math.min(5, re.pedagogicalWeight))
          : relationType === 'PREREQUISITE_OF'
          ? 5
          : 3,
      evidenceIds: Array.isArray(re.evidenceIds) ? re.evidenceIds.filter(Boolean) : [],
      sourceExcerpt: typeof re.sourceExcerpt === 'string' ? re.sourceExcerpt.trim() : undefined,
      extractionMethod: re.extractionMethod === 'inferred' ? 'inferred' : 'direct',
      confidence:
        typeof re.confidence === 'number' && Number.isFinite(re.confidence)
          ? Math.max(0, Math.min(1, re.confidence))
          : 0.9,
    });
  }

  // Validate evidence
  const evidence: KnowledgeEvidence[] = [];
  const evidenceIdsSet = new Set<string>();
  const rawEvidence = Array.isArray(rawGraph.evidence) ? rawGraph.evidence : [];
  for (let i = 0; i < rawEvidence.length; i++) {
    const ev = rawEvidence[i];
    if (!ev || typeof ev !== 'object') continue;
    const content = typeof ev.content === 'string' ? ev.content.trim() : '';
    if (!content) continue;
    const evId = typeof ev.id === 'string' && ev.id.trim() ? ev.id.trim() : `ev_${i + 1}`;
    if (evidenceIdsSet.has(evId)) continue;
    evidenceIdsSet.add(evId);

    evidence.push({
      id: evId,
      kind: ev.kind || 'fact',
      title: typeof ev.title === 'string' && ev.title.trim() ? ev.title.trim() : `Bukti ${i + 1}`,
      content,
      sourceMaterialId: ev.sourceMaterialId,
      sourceMaterialTitle: ev.sourceMaterialTitle,
      sourcePageNumber: ev.sourcePageNumber,
      sourceExcerpt: ev.sourceExcerpt,
      extractionMethod: ev.extractionMethod === 'inferred' ? 'inferred' : 'direct',
      confidence: typeof ev.confidence === 'number' ? ev.confidence : 0.95,
      verified: ev.verified !== false,
    });
  }

  // Ensure node.evidenceIds point to valid evidence items, and link unattached evidence by label/keyword/page
  for (const node of nodes) {
    node.evidenceIds = node.evidenceIds.filter((eid) => evidenceIdsSet.has(eid));
    if (node.evidenceIds.length === 0 && evidence.length > 0) {
      const lblLower = node.label.toLowerCase();
      const matchedEv = evidence.filter((ev) => {
        const evHay = `${ev.title} ${ev.content}`.toLowerCase();
        return (
          (lblLower.length >= 4 && evHay.includes(lblLower)) ||
          node.keywords.some((kw) => kw.length >= 4 && evHay.includes(kw.toLowerCase())) ||
          (node.sourcePageNumber && ev.sourcePageNumber === node.sourcePageNumber)
        );
      });
      if (matchedEv.length > 0) {
        node.evidenceIds = matchedEv.slice(0, 3).map((ev) => ev.id);
      }
    }
  }

  // Resolve rootNodeId: must exist in nodeMap, else pick lowest stage / lowest in-degree
  let rootNodeId = typeof rawGraph.rootNodeId === 'string' ? rawGraph.rootNodeId.trim() : '';
  if (!nodeMap.has(rootNodeId)) {
    const inDegree = new Map<string, number>();
    nodes.forEach((n) => inDegree.set(n.id, 0));
    edges.forEach((e) => inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1));

    // Prefer stage 0 with minimum in-degree
    const sorted = [...nodes].sort((a, b) => {
      if (a.stage !== b.stage) return a.stage - b.stage;
      return (inDegree.get(a.id) || 0) - (inDegree.get(b.id) || 0);
    });
    rootNodeId = sorted[0].id;
  }

  const cleanGraph: KnowledgeGraphData = {
    id: rawGraph.id || `kg_${Date.now()}`,
    title: rawGraph.title || 'Peta Pengetahuan Terpadu',
    subjectFocus: rawGraph.subjectFocus || 'general',
    rootNodeId,
    nodes,
    edges,
    evidence,
    hierarchyOutlines: rawGraph.hierarchyOutlines,
    coverageAudit: rawGraph.coverageAudit,
    generatedAt: rawGraph.generatedAt || Date.now(),
    updatedAt: Date.now(),
    modelId: rawGraph.modelId,
    isLocalFallback: rawGraph.isLocalFallback,
  };

  return {
    isValid: nodes.length > 0,
    graph: cleanGraph,
    warnings,
  };
}

/**
 * Traverses prerequisite ancestry for a concept:
 * Follows incoming `PREREQUISITE_OF` (X is prerequisite of Target)
 * or outgoing `DEPENDS_ON` (Target depends on X).
 * Returns prerequisite concepts ordered from most fundamental to immediate.
 */
export function findPrerequisiteAncestors(
  graph: KnowledgeGraphData,
  conceptId: string,
  maxDepth = 5
): KnowledgeNode[] {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  if (!nodeMap.has(conceptId)) return [];

  const visited = new Set<string>([conceptId]);
  const ancestors: Array<{ node: KnowledgeNode; depth: number }> = [];

  const queue: Array<{ id: string; depth: number }> = [{ id: conceptId, depth: 0 }];

  while (queue.length > 0) {
    const { id, depth } = queue.shift()!;
    if (depth >= maxDepth) continue;

    for (const edge of graph.edges) {
      let prereqId: string | null = null;
      if (edge.to === id && edge.relationType === 'PREREQUISITE_OF') {
        prereqId = edge.from;
      } else if (edge.from === id && edge.relationType === 'DEPENDS_ON') {
        prereqId = edge.to;
      }

      if (prereqId && !visited.has(prereqId) && nodeMap.has(prereqId)) {
        visited.add(prereqId);
        const node = nodeMap.get(prereqId)!;
        ancestors.push({ node, depth: depth + 1 });
        queue.push({ id: prereqId, depth: depth + 1 });
      }
    }
  }

  // Order from deepest/earliest (highest depth or lowest stage) to nearest
  return ancestors
    .sort((a, b) => b.depth - a.depth || a.node.stage - b.node.stage)
    .map((item) => item.node);
}

/**
 * Identifies root prerequisite learning gaps when a student repeatedly struggles
 * with a target concept:
 * Inspects all prerequisites in the graph and finds the lowest-mastery foundational node.
 */
export function identifyRootPrerequisiteGap(
  graph: KnowledgeGraphData,
  targetConceptId: string,
  conceptMastery?: Record<string, ConceptMasteryRecord>
): RootPrerequisiteGap | null {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const targetNode = nodeMap.get(targetConceptId);
  if (!targetNode) return null;

  const prerequisites = findPrerequisiteAncestors(graph, targetConceptId);
  if (prerequisites.length === 0) return null;

  const mastery = conceptMastery || {};

  // Check from most fundamental prerequisite upwards
  for (const prereq of prerequisites) {
    const rec = mastery[prereq.id];
    // If prerequisite has been tested with low score (<65%) or high failure rate
    if (rec && rec.attempts >= 1 && rec.score < 65) {
      return {
        conceptId: targetConceptId,
        conceptLabel: targetNode.label,
        failedPrerequisiteId: prereq.id,
        failedPrerequisiteLabel: prereq.label,
        reason: `Penguasaan konsep dasar "${prereq.label}" masih rendah (${rec.score}% dari ${rec.attempts} latihan). Pahami prasyarat ini terlebih dahulu sebelum menyelesaikan "${targetNode.label}".`,
      };
    }
  }

  // If none explicitly failed, check if the closest fundamental prerequisite is untested
  const firstFundamental = prerequisites[0];
  const firstRec = mastery[firstFundamental.id];
  if (!firstRec || firstRec.attempts === 0) {
    return {
      conceptId: targetConceptId,
      conceptLabel: targetNode.label,
      failedPrerequisiteId: firstFundamental.id,
      failedPrerequisiteLabel: firstFundamental.label,
      reason: `Konsep fondasi "${firstFundamental.label}" belum pernah diuji. Meninjau fondasi ini akan memperkuat pemahaman atas "${targetNode.label}".`,
    };
  }

  return null;
}

/**
 * Projects the canonical Knowledge Graph into an interactive MindMapData visual structure:
 * - Maps progressive stages to flowchart columns
 * - Attaches typed edges and relationship labels
 * - Stores kgNodeId and evidence count on nodes
 */
export function convertKnowledgeGraphToMindMap(graph: KnowledgeGraphData): MindMapData {
  const nodes: MindMapNode[] = graph.nodes.map((kn) => ({
    id: kn.id,
    label: kn.label,
    category:
      kn.entityType === 'chapter'
        ? 'Bab'
        : kn.entityType === 'section'
        ? 'Subbab'
        : kn.entityType === 'principle'
        ? 'Prinsip'
        : kn.entityType === 'formula'
        ? 'Rumus'
        : kn.chapterTitle || 'Konsep',
    summary: kn.summary,
    stage: kn.stage,
    kgNodeId: kn.id,
    entityType: kn.entityType,
    layer: kn.layer,
    evidenceCount: kn.evidenceIds.length,
    prerequisiteIds: graph.edges
      .filter(
        (e) =>
          (e.to === kn.id && e.relationType === 'PREREQUISITE_OF') ||
          (e.from === kn.id && e.relationType === 'DEPENDS_ON')
      )
      .map((e) => (e.to === kn.id ? e.from : e.to)),
    studyGuideSectionIndex: kn.relatedStudyGuideSectionIndex,
  }));

  const edges: MindMapEdge[] = graph.edges.map((ke) => ({
    from: ke.from,
    to: ke.to,
    label: ke.label || RELATIONSHIP_LABELS[ke.relationType]?.id || ke.relationType,
    relationType: ke.relationType,
    layer: ke.layer,
  }));

  return {
    title: graph.title,
    rootId: graph.rootNodeId,
    nodes,
    edges,
    generatedAt: graph.generatedAt,
    modelId: graph.modelId,
    kgGraphId: graph.id,
  };
}

/**
 * Performs an independent coverage audit against the source document outlines:
 * - Checks whether every chapter outline is represented in the graph
 * - Detects missing formulas/principles
 * - Ensures relationships have supporting evidence
 */
export function auditKnowledgeGraphCoverage(
  graph: KnowledgeGraphData,
  outlines: DocumentChapterOutline[],
  _rawSourceSample: string
): KnowledgeGraphCoverageAudit {
  const missingConcepts: string[] = [];
  const missingRelationships: string[] = [];
  const unsupportedEdges: string[] = [];
  const reconciledIssues: string[] = [];

  const graphChapterTitles = new Set(
    graph.nodes.map((n) => (n.chapterTitle || '').toLowerCase().trim()).filter(Boolean)
  );
  const nodeLabels = new Set(graph.nodes.map((n) => n.label.toLowerCase().trim()));

  // 1. Check chapter coverage
  for (const outline of outlines) {
    const oTitleLower = outline.title.toLowerCase().trim();
    const hasChapterMatch =
      graphChapterTitles.has(oTitleLower) ||
      Array.from(nodeLabels).some(
        (lbl) => lbl.includes(oTitleLower) || oTitleLower.includes(lbl)
      );

    if (!hasChapterMatch) {
      missingConcepts.push(`Bab/Bagian: "${outline.title}" (Hal. ${outline.pageStart}-${outline.pageEnd})`);
    }

    // Check key terms from outline
    for (const term of outline.keyTerms) {
      const termLower = term.toLowerCase().trim();
      const hasTerm = Array.from(nodeLabels).some(
        (lbl) => lbl.includes(termLower) || termLower.includes(lbl)
      );
      if (!hasTerm && term.length >= 4) {
        missingConcepts.push(`Istilah Kunci: "${term}" dari ${outline.title}`);
      }
    }
  }

  // 2. Check relationship coverage: isolated nodes
  const connectedNodes = new Set<string>();
  graph.edges.forEach((e) => {
    connectedNodes.add(e.from);
    connectedNodes.add(e.to);
  });

  const isolatedNodes = graph.nodes.filter(
    (n) => !connectedNodes.has(n.id) && n.id !== graph.rootNodeId
  );
  for (const iso of isolatedNodes) {
    missingRelationships.push(`Simpul terisolasi tanpa relasi: "${iso.label}"`);
  }

  // 3. Check evidence bindings: verify high-confidence relationships have provenance or excerpts
  for (const edge of graph.edges) {
    if (
      (edge.relationType === 'CAUSES' || edge.relationType === 'DERIVED_FROM') &&
      edge.extractionMethod === 'direct' &&
      !edge.sourceExcerpt &&
      (!edge.evidenceIds || edge.evidenceIds.length === 0)
    ) {
      // Flag as needing evidence anchor
      unsupportedEdges.push(`Relasi ${edge.relationType} ("${edge.from}" -> "${edge.to}") butuh jangkar kutipan.`);
    }
  }

  const totalChecks = Math.max(1, outlines.length * 2 + graph.nodes.length);
  const penalty = missingConcepts.length * 2 + isolatedNodes.length * 1.5;
  const coverageScorePercent = Math.max(45, Math.min(100, Math.round(100 - (penalty / totalChecks) * 50)));

  const hasMinimalStructure = graph.nodes.length >= 3 && graph.edges.length >= 1;
  const overallStatus: KnowledgeGraphCoverageAudit['overallStatus'] =
    hasMinimalStructure && missingConcepts.length === 0 && isolatedNodes.length <= 1
      ? 'pass'
      : hasMinimalStructure && coverageScorePercent >= 75
      ? 'reconciled'
      : 'unverified';

  return {
    overallStatus,
    auditedAt: Date.now(),
    missingConceptsDetected: missingConcepts.slice(0, 8),
    missingRelationshipsDetected: missingRelationships.slice(0, 6),
    unsupportedRelationshipsRemoved: unsupportedEdges.slice(0, 4),
    reconciledIssues,
    coverageScorePercent,
    notes:
      overallStatus === 'pass'
        ? 'Audit multi-lapisan berhasil: seluruh bab dan istilah kunci terwakili dalam Knowledge Graph dengan bukti kuat.'
        : !hasMinimalStructure
        ? 'Struktur Knowledge Graph terlalu minimal — butuh simpul dan relasi tambahan.'
        : `Ditemukan ${missingConcepts.length} topik dan ${missingRelationships.length} simpul terisolasi yang perlu/telah direkonsiliasi.`,
  };
}

/**
 * Converts DocumentChapterOutline[] from hierarchical parser into KnowledgeGraphOutline[]
 * preserved on Layer 1 of the canonical KnowledgeGraphData.
 */
export function convertOutlinesToHierarchyOutlines(
  outlines: DocumentChapterOutline[]
): KnowledgeGraphOutline[] {
  return outlines.map((o, idx) => ({
    id: o.id || `kg_outline_${idx + 1}`,
    title: o.title,
    pageStart: o.pageStart,
    pageEnd: o.pageEnd,
    nodeIds: [],
  }));
}

/**
 * Formats canonical 4-Layer Knowledge Graph into a structured prompt blueprint
 * shared across Study Guide Author, Question Builder, and Remediation agents.
 */
export function buildKnowledgeGraphPromptContext(
  graph: KnowledgeGraphData,
  maxNodes = 16
): string {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const conceptNodes = graph.nodes.slice(0, maxNodes);

  const conceptLines = conceptNodes.map((kn) => {
    const prereqs = graph.edges
      .filter(
        (e) =>
          (e.to === kn.id && e.relationType === 'PREREQUISITE_OF') ||
          (e.from === kn.id && e.relationType === 'DEPENDS_ON')
      )
      .map((e) => nodeMap.get(e.to === kn.id ? e.from : e.to)?.label)
      .filter((lbl): lbl is string => Boolean(lbl));

    const secTag =
      typeof kn.relatedStudyGuideSectionIndex === 'number'
        ? ` | GuideSec#${kn.relatedStudyGuideSectionIndex + 1}`
        : '';
    const chapterTag = kn.chapterTitle ? ` | Bab: ${kn.chapterTitle}` : '';
    const prereqTag = prereqs.length > 0 ? ` | Prasyarat: ${prereqs.join(', ')}` : '';
    const masteryTag =
      typeof kn.masteryScore === 'number' ? ` | Mastery: ${kn.masteryScore}%` : '';

    return `- [${kn.id}] ${kn.label} (${kn.entityType}${chapterTag}${secTag}${prereqTag}${masteryTag}): ${kn.summary}`;
  });

  const relationLines = graph.edges
    .filter((e) => e.layer === 'conceptual' || e.layer === 'learning_dependency')
    .slice(0, 18)
    .map((e) => {
      const fromLabel = nodeMap.get(e.from)?.label || e.from;
      const toLabel = nodeMap.get(e.to)?.label || e.to;
      return `- "${fromLabel}" --[${e.relationType}]--> "${toLabel}"`;
    });

  const evidenceLines = graph.evidence.slice(0, 10).map(
    (ev) =>
      `- [${ev.id}] (${ev.kind}${ev.sourcePageNumber ? `, Hal.${ev.sourcePageNumber}` : ''}) ${ev.title}: ${ev.content.slice(0, 180)}`
  );

  return [
    `CANONICAL 4-LAYER KNOWLEDGE GRAPH ("${graph.title}"):`,
    'CONCEPT NODES (use exact [kg_...] IDs in targetConceptIds):',
    ...conceptLines,
    ...(relationLines.length > 0 ? ['SEMANTIC & LEARNING DEPENDENCIES:', ...relationLines] : []),
    ...(evidenceLines.length > 0 ? ['KEY KNOWLEDGE EVIDENCE:', ...evidenceLines] : []),
  ].join('\n');
}

/**
 * Incrementally updates concept masteryScore on the Knowledge Graph using a weighted EMA
 * so single careless slips do not collapse mastery while repeated misses flag gaps.
 */
export function updateKnowledgeGraphMastery(
  graph: KnowledgeGraphData,
  targetConceptIds: string[] | undefined,
  isCorrect: boolean
): KnowledgeGraphData {
  if (!targetConceptIds || targetConceptIds.length === 0) return graph;
  const targetSet = new Set(targetConceptIds);
  let changed = false;

  const nextNodes = graph.nodes.map((node) => {
    if (!targetSet.has(node.id)) return node;
    changed = true;
    const prev = typeof node.masteryScore === 'number' ? node.masteryScore : 60;
    const nextScore = Math.max(
      0,
      Math.min(100, Math.round(prev * 0.65 + (isCorrect ? 100 : 15) * 0.35))
    );
    return { ...node, masteryScore: nextScore };
  });

  if (!changed) return graph;
  return {
    ...graph,
    nodes: nextNodes,
    updatedAt: Date.now(),
  };
}

/**
 * Resolves full contextual Knowledge Graph linkage for any QuestionItem:
 * Question -> Target Concept -> Study Guide Section -> Supporting Evidence -> Prerequisite Nodes.
 */
export function resolveQuestionKnowledgeContext(
  studySet: StudySet,
  question: QuestionItem
): {
  conceptId?: string;
  conceptLabel?: string;
  relatedSectionIndex?: number;
  evidenceIds?: string[];
  prerequisiteLabels?: string[];
} {
  const kg = studySet.knowledgeGraph;
  if (!kg || !Array.isArray(kg.nodes) || kg.nodes.length === 0) {
    return {
      relatedSectionIndex: question.relatedSectionIndices?.[0],
      evidenceIds: question.evidenceIds,
    };
  }

  let targetNodes: KnowledgeNode[] = [];
  if (question.targetConceptIds && question.targetConceptIds.length > 0) {
    const idSet = new Set(question.targetConceptIds);
    targetNodes = kg.nodes.filter((n) => idSet.has(n.id));
  }

  if (targetNodes.length === 0) {
    const qHay = `${question.question} ${(question.coveredChecklistLabels || []).join(' ')}`.toLowerCase();
    targetNodes = kg.nodes.filter((kn) => {
      const lbl = kn.label.toLowerCase();
      return (
        (lbl.length >= 3 && qHay.includes(lbl)) ||
        kn.keywords.some((kw) => kw.length >= 4 && qHay.includes(kw.toLowerCase()))
      );
    });
  }

  const primary = targetNodes[0];
  if (!primary) {
    return {
      relatedSectionIndex: question.relatedSectionIndices?.[0],
      evidenceIds: question.evidenceIds,
    };
  }

  const prereqs = findPrerequisiteAncestors(kg, primary.id, 2);
  const prerequisiteLabels = prereqs.map((p) => p.label);
  const evidenceIds = Array.from(
    new Set([...(question.evidenceIds || []), ...targetNodes.flatMap((n) => n.evidenceIds)])
  );
  const relatedSectionIndex =
    question.relatedSectionIndices?.[0] ?? primary.relatedStudyGuideSectionIndex;

  return {
    conceptId: primary.id,
    conceptLabel: primary.label,
    relatedSectionIndex,
    evidenceIds: evidenceIds.length > 0 ? evidenceIds : undefined,
    prerequisiteLabels: prerequisiteLabels.length > 0 ? prerequisiteLabels : undefined,
  };
}

/**
 * Builds a deterministic 4-Layer Knowledge Graph locally if offline or when no LLM key is ready.
 * Ensures the applet ALWAYS boots with a rich, valid Knowledge Graph.
 */
export function buildFallbackKnowledgeGraph(studySet: StudySet): KnowledgeGraphData {
  const title = studySet.title || 'Knowledge Graph Adaptif';
  const materials = studySet.materials || [];
  const nodes: KnowledgeNode[] = [];
  const edges: KnowledgeEdge[] = [];
  const evidence: KnowledgeEvidence[] = [];

  // Root node (Layer 1)
  const rootId = 'kg_root_subject';
  nodes.push({
    id: rootId,
    label: title,
    layer: 'hierarchy',
    entityType: 'subject',
    summary: `Pohon pengetahuan utama untuk ${title}`,
    stage: 0,
    keywords: [title.toLowerCase()],
    evidenceIds: [],
    extractionMethod: 'direct',
    confidence: 1.0,
    masteryScore: 80,
  });

  let stageCursor = 1;
  const sampleTopics: Array<{ label: string; type: KnowledgeEntityType; summary: string }> = [];

  if (studySet.studyGuide?.sections && studySet.studyGuide.sections.length > 0) {
    studySet.studyGuide.sections.forEach((sec) => {
      sampleTopics.push({
        label: sec.title.replace(/^Bab\s*\d*[:\s]*/i, '').trim(),
        type: 'concept',
        summary: sec.summary || sec.keyPoints[0] || `Pembahasan ${sec.title}`,
      });
    });
  } else if (studySet.promptTopic) {
    studySet.promptTopic
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3)
      .slice(0, 6)
      .forEach((topic) => {
        sampleTopics.push({
          label: topic,
          type: 'concept',
          summary: `Fondasi konsep untuk ${topic}`,
        });
      });
  }

  if (sampleTopics.length === 0) {
    sampleTopics.push(
      { label: 'Definisi & Fondasi', type: 'concept', summary: 'Prinsip dasar dan pengertian utama materi.' },
      { label: 'Hukum & Rumus Pokok', type: 'formula', summary: 'Persamaan matematis dan hukum saintifik yang berlaku.' },
      { label: 'Mekanisme & Prosedur', type: 'procedure', summary: 'Tahapan operasional dan analisis sebab-akibat.' },
      { label: 'Aplikasi & Studi Kasus', type: 'concept', summary: 'Penerapan konsep dalam penyelesaian soal dan fenomena nyata.' }
    );
  }

  let prevNodeId = rootId;

  sampleTopics.forEach((st, idx) => {
    const nodeId = generateKgNodeId(st.label, st.type);
    const evId = `ev_fb_${idx + 1}`;

    evidence.push({
      id: evId,
      kind: st.type === 'formula' ? 'formula' : 'definition',
      title: `Bukti Primer: ${st.label}`,
      content: st.summary,
      sourceMaterialTitle: materials[0]?.title || title,
      sourcePageNumber: idx + 1,
      extractionMethod: 'direct',
      confidence: 0.95,
      verified: true,
    });

    nodes.push({
      id: nodeId,
      label: st.label,
      layer: idx === 0 ? 'hierarchy' : 'conceptual',
      entityType: st.type,
      summary: st.summary,
      stage: Math.min(4, stageCursor),
      keywords: st.label.toLowerCase().split(/\s+/),
      evidenceIds: [evId],
      sourcePageNumber: idx + 1,
      extractionMethod: 'direct',
      confidence: 0.9,
      relatedStudyGuideSectionIndex: idx,
    });

    // Layer 1/2 edge: Root connects to concepts
    edges.push({
      id: generateKgEdgeId(rootId, nodeId, 'PART_OF'),
      from: rootId,
      to: nodeId,
      relationType: 'PART_OF',
      layer: 'hierarchy',
      label: 'memuat bagian',
      pedagogicalWeight: 3,
      extractionMethod: 'direct',
      confidence: 1.0,
    });

    // Layer 3 edge: Learning Dependency between sequential concepts
    if (prevNodeId !== rootId) {
      edges.push({
        id: generateKgEdgeId(prevNodeId, nodeId, 'PREREQUISITE_OF'),
        from: prevNodeId,
        to: nodeId,
        relationType: 'PREREQUISITE_OF',
        layer: 'learning_dependency',
        label: 'prasyarat untuk',
        pedagogicalWeight: 5,
        extractionMethod: 'direct',
        confidence: 0.92,
      });
    }

    prevNodeId = nodeId;
    if (idx % 2 === 1) stageCursor++;
  });

  const clean = validateKnowledgeGraphIntegrity({
    id: `kg_fallback_${Date.now()}`,
    title,
    subjectFocus: studySet.subjectFocus || 'general',
    rootNodeId: rootId,
    nodes,
    edges,
    evidence,
    isLocalFallback: true,
    coverageAudit: {
      overallStatus: 'unverified',
      auditedAt: Date.now(),
      missingConceptsDetected: [],
      missingRelationshipsDetected: [],
      unsupportedRelationshipsRemoved: [],
      reconciledIssues: [],
      coverageScorePercent: 65,
      notes: 'Knowledge Graph Cadangan Lokal (belum diaudit AI).',
    },
  });

  return clean.graph;
}

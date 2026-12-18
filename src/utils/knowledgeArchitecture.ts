import type {
  ActiveLearningContext,
  ConceptIdentityReconciliationResult,
  ConceptMasteryAnalytics,
  ConceptRetentionState,
  ConceptSectionBinding,
  FeynmanSession,
  FlashcardItem,
  IncrementalInvalidationPlan,
  KnowledgeCoverageReport,
  KnowledgeCoverageUnit,
  KnowledgeEdge,
  KnowledgeEntityType,
  KnowledgeGraphData,
  KnowledgeNode,
  KnowledgeRelationshipType,
  LearnerGoalPreferences,
  LearningDiagnosisRecord,
  LearningEvidenceEvent,
  MasterySnapshot,
  MindMapData,
  QuestionItem,
  RelationshipSemanticCategory,
  StudyGuideData,
  StudyGuideSection,
  StudySet,
  SubjectFocus,
  UnresolvedConceptMapping,
} from '../types';
import { convertKnowledgeGraphToMindMap } from './knowledgeGraph';

/**
 * Semantic classification for canonical Knowledge Graph edges.
 * Ensures hierarchical, dependency, causal, and associative links are never conflated.
 */
const RELATIONSHIP_SEMANTIC_MAP: Record<KnowledgeRelationshipType, RelationshipSemanticCategory> = {
  IS_A: 'hierarchical',
  PART_OF: 'hierarchical',
  SPECIAL_CASE_OF: 'hierarchical',
  EXAMPLE_OF: 'hierarchical',
  PREREQUISITE_OF: 'learning_dependency',
  DEPENDS_ON: 'learning_dependency',
  DERIVED_FROM: 'learning_dependency',
  CAUSES: 'causal',
  EXPLAINS: 'causal',
  CONTRASTS_WITH: 'semantic_association',
  RELATED_TO: 'semantic_association',
  APPLIED_IN: 'semantic_association',
};

export const RELATIONSHIP_CATEGORY_LABELS: Record<
  RelationshipSemanticCategory,
  { id: string; en: string }
> = {
  hierarchical: { id: 'Hierarki', en: 'Hierarchical' },
  learning_dependency: { id: 'Prasyarat Belajar', en: 'Learning Dependency' },
  causal: { id: 'Kausal & Penjelasan', en: 'Causal & Explanatory' },
  semantic_association: { id: 'Asosiasi Semantik', en: 'Semantic Association' },
};

export function classifyRelationshipSemantics(
  relationType: KnowledgeRelationshipType
): RelationshipSemanticCategory {
  return RELATIONSHIP_SEMANTIC_MAP[relationType] ?? 'semantic_association';
}

export function isLearningDependencyEdge(
  edge: Pick<KnowledgeEdge, 'relationType'> | { relationType?: KnowledgeRelationshipType }
): boolean {
  if (!edge.relationType) return false;
  return classifyRelationshipSemantics(edge.relationType) === 'learning_dependency';
}

/**
 * Deterministic 32-bit FNV-1a hash encoded as base36 (8 chars padded).
 * Used for stable, non-positional IDs.
 */
export function deterministicHashHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function normalizeTokenText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeConcept(raw: string): Set<string> {
  const stopWords = new Set([
    'dan',
    'atau',
    'yang',
    'dari',
    'pada',
    'dalam',
    'untuk',
    'dengan',
    'the',
    'and',
    'for',
    'with',
    'of',
    'in',
    'to',
    'a',
    'an',
  ]);
  const tokens = normalizeTokenText(raw)
    .split(' ')
    .filter((t) => t.length >= 2 && !stopWords.has(t));
  return new Set(tokens);
}

function slugPrefix(raw: string, maxLen = 20): string {
  const slug = normalizeTokenText(raw).replace(/\s+/g, '_').replace(/^_+|_+$/g, '');
  return (slug || 'item').slice(0, maxLen).replace(/_+$/g, '') || 'item';
}

/**
 * Generates a stable, non-positional concept identifier derived from normalized seed text + type.
 */
export function generateStableConceptId(
  seedLabel: string,
  entityType: KnowledgeEntityType | string = 'concept',
  existingIds?: Set<string>
): string {
  const norm = `${entityType}:${normalizeTokenText(seedLabel)}`;
  const hash = deterministicHashHex(norm);
  const slug = slugPrefix(seedLabel, 18);
  const base = `kg_${slug}_${hash}`;
  if (!existingIds || !existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}

/**
 * Generates a stable, non-positional Study Guide section identifier (never sec-1/sec-2).
 */
export function generateStableSectionId(
  title: string,
  summary = '',
  existingIds?: Set<string>
): string {
  const seed = `${normalizeTokenText(title)}::${normalizeTokenText(summary).slice(0, 120)}`;
  const hash = deterministicHashHex(seed || 'untitled_section');
  const slug = slugPrefix(title, 16);
  const base = `sec_${slug}_${hash}`;
  if (!existingIds || !existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}

const POSITIONAL_SECTION_ID_RE = /^sec[-_]\d+$/i;

/**
 * Ensures every node in a KnowledgeGraph has a non-empty `stableId` (mirroring its existing `id`
 * when already present, or assigning a deterministic hash ID when missing).
 */
export function ensureStableConceptIds(kg: KnowledgeGraphData): {
  graph: KnowledgeGraphData;
  assignedCount: number;
} {
  const seen = new Set<string>();
  let assignedCount = 0;

  const nodes = kg.nodes.map((node) => {
    const existingId = typeof node.id === 'string' && node.id.trim() ? node.id.trim() : '';
    const existingStable =
      typeof node.stableId === 'string' && node.stableId.trim() ? node.stableId.trim() : '';

    let finalId = existingId;
    if (!finalId || seen.has(finalId)) {
      finalId = generateStableConceptId(
        node.canonicalName || node.label || 'concept',
        node.entityType || 'concept',
        seen
      );
      assignedCount += 1;
    }
    seen.add(finalId);

    const stableId = existingStable || finalId;
    if (!existingStable) {
      assignedCount += 1;
    }
    return {
      ...node,
      id: finalId,
      stableId,
    };
  });

  if (assignedCount === 0) {
    return { graph: kg, assignedCount: 0 };
  }

  return {
    graph: { ...kg, nodes },
    assignedCount,
  };
}

/**
 * Renames a concept's display label while strictly preserving its canonical ID, stableId,
 * and recording the previous label in `aliases` and `renamedFromLabels`.
 */
export function renameConceptPreservingIdentity(
  kg: KnowledgeGraphData,
  conceptId: string,
  newLabel: string,
  nowMs = Date.now()
): KnowledgeGraphData {
  const trimmed = newLabel.trim();
  if (!trimmed) return kg;

  let changed = false;
  const nodes = kg.nodes.map((node) => {
    if (node.id !== conceptId) return node;
    if (node.label.trim() === trimmed) return node;
    changed = true;
    const prevLabel = node.label.trim();
    const aliases = Array.from(
      new Set([...(node.aliases || []), ...(prevLabel ? [prevLabel] : [])])
    ).filter((a) => a.toLowerCase() !== trimmed.toLowerCase());
    const renamedFromLabels = Array.from(
      new Set([...(node.renamedFromLabels || []), ...(prevLabel ? [prevLabel] : [])])
    );
    return {
      ...node,
      label: trimmed,
      canonicalName: node.canonicalName || trimmed,
      stableId: node.stableId || node.id,
      aliases,
      renamedFromLabels,
    };
  });

  if (!changed) return kg;
  return {
    ...kg,
    nodes,
    updatedAt: nowMs,
  };
}

function getAllNormalizedNames(node: KnowledgeNode): Set<string> {
  const names = new Set<string>();
  const add = (val?: string) => {
    if (!val) return;
    const norm = normalizeTokenText(val);
    if (norm) names.add(norm);
  };
  add(node.label);
  add(node.canonicalName);
  (node.aliases || []).forEach(add);
  (node.renamedFromLabels || []).forEach(add);
  return names;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

const AUTO_MATCH_CONFIDENCE = 0.78;
const AMBIGUOUS_MIN_CONFIDENCE = 0.45;
const AMBIGUOUS_MARGIN = 0.08;

/**
 * Reconciles concept identities across Knowledge Graph regenerations using a strict
 * confidence-aware pipeline:
 *   1. Exact `id` or `stableId` match (confidence 1.0)
 *   2. Exact normalized canonical name / label / alias match (confidence 0.92, only if unique)
 *   3. Token + evidence overlap (auto-match >= 0.78; 0.45..0.77 or close tie -> unresolvedMappings)
 * Never blindly merges ambiguous concepts.
 */
export function reconcileConceptIdentities(
  previousNodes: KnowledgeNode[],
  nextNodes: KnowledgeNode[]
): ConceptIdentityReconciliationResult {
  const idMap: Record<string, string> = {};
  const matched: ConceptIdentityReconciliationResult['matched'] = [];
  const unresolvedMappings: UnresolvedConceptMapping[] = [];
  const claimedPrevIds = new Set<string>();
  const claimedNextIds = new Set<string>();

  const prevById = new Map<string, KnowledgeNode>();
  const prevByStableId = new Map<string, KnowledgeNode>();
  const prevNames = new Map<string, Set<string>>();
  for (const prev of previousNodes) {
    prevById.set(prev.id, prev);
    if (prev.stableId) prevByStableId.set(prev.stableId, prev);
    prevNames.set(prev.id, getAllNormalizedNames(prev));
  }

  // Pass 1: exact ID / stableId
  for (const next of nextNodes) {
    const exact =
      prevById.get(next.id) || (next.stableId ? prevByStableId.get(next.stableId) : undefined);
    if (exact && !claimedPrevIds.has(exact.id)) {
      claimedPrevIds.add(exact.id);
      claimedNextIds.add(next.id);
      const preservedId = exact.id;
      idMap[exact.id] = preservedId;
      if (next.id !== preservedId) {
        idMap[next.id] = preservedId;
      }
      matched.push({
        previousConceptId: exact.id,
        nextConceptId: next.id,
        preservedId,
        confidence: 1.0,
        method: 'exact_id',
      });
    }
  }

  // Pass 2: exact canonical name / alias match (only auto-accept when unambiguous 1-to-1)
  for (const next of nextNodes) {
    if (claimedNextIds.has(next.id)) continue;
    const nNames = getAllNormalizedNames(next);
    const exactNameCandidates: KnowledgeNode[] = [];
    for (const prev of previousNodes) {
      if (claimedPrevIds.has(prev.id)) continue;
      const pNames = prevNames.get(prev.id)!;
      let shared = false;
      for (const nm of nNames) {
        if (pNames.has(nm)) {
          shared = true;
          break;
        }
      }
      if (shared) exactNameCandidates.push(prev);
    }

    if (exactNameCandidates.length === 1) {
      const prev = exactNameCandidates[0];
      claimedPrevIds.add(prev.id);
      claimedNextIds.add(next.id);
      const preservedId = prev.id;
      idMap[prev.id] = preservedId;
      idMap[next.id] = preservedId;
      matched.push({
        previousConceptId: prev.id,
        nextConceptId: next.id,
        preservedId,
        confidence: 0.92,
        method: 'canonical_or_alias',
      });
    } else if (exactNameCandidates.length > 1) {
      claimedNextIds.add(next.id);
      unresolvedMappings.push({
        nextConceptId: next.id,
        nextLabel: next.label,
        candidates: exactNameCandidates.map((prev) => ({
          previousConceptId: prev.id,
          previousLabel: prev.label,
          confidence: 0.65,
          reason: 'Multiple previous concepts share an identical normalized label or alias.',
        })),
        reason: 'Ambiguous exact alias match; manual or explicit disambiguation required.',
      });
    }
  }

  // Pass 3: token + keyword + evidence overlap
  for (const next of nextNodes) {
    if (claimedNextIds.has(next.id)) continue;
    const nextTokens = tokenizeConcept(
      `${next.label} ${next.canonicalName || ''} ${(next.keywords || []).join(' ')}`
    );
    const nextEvidence = new Set(next.evidenceIds || []);

    const scored: Array<{ prev: KnowledgeNode; confidence: number; reason: string }> = [];
    for (const prev of previousNodes) {
      if (claimedPrevIds.has(prev.id)) continue;
      const prevTokens = tokenizeConcept(
        `${prev.label} ${prev.canonicalName || ''} ${(prev.keywords || []).join(' ')}`
      );
      const prevEvidence = new Set(prev.evidenceIds || []);

      const tokenSim = jaccardSimilarity(nextTokens, prevTokens);
      const evSim = jaccardSimilarity(nextEvidence, prevEvidence);
      const typeBonus = prev.entityType === next.entityType ? 0.08 : 0;
      const combined = Math.min(0.95, tokenSim * 0.62 + evSim * 0.3 + typeBonus);

      if (combined >= AMBIGUOUS_MIN_CONFIDENCE) {
        scored.push({
          prev,
          confidence: Number(combined.toFixed(3)),
          reason: `Token overlap ${(tokenSim * 100).toFixed(0)}%, evidence overlap ${(evSim * 100).toFixed(0)}%`,
        });
      }
    }

    scored.sort((a, b) => b.confidence - a.confidence);
    if (scored.length === 0) continue;

    const top = scored[0];
    const second = scored[1];
    const isCloseTie = second !== undefined && top.confidence - second.confidence < AMBIGUOUS_MARGIN;

    if (top.confidence >= AUTO_MATCH_CONFIDENCE && !isCloseTie) {
      claimedPrevIds.add(top.prev.id);
      claimedNextIds.add(next.id);
      const preservedId = top.prev.id;
      idMap[top.prev.id] = preservedId;
      idMap[next.id] = preservedId;
      matched.push({
        previousConceptId: top.prev.id,
        nextConceptId: next.id,
        preservedId,
        confidence: top.confidence,
        method: 'token_evidence_overlap',
      });
    } else {
      claimedNextIds.add(next.id);
      unresolvedMappings.push({
        nextConceptId: next.id,
        nextLabel: next.label,
        candidates: scored.slice(0, 3).map((s) => ({
          previousConceptId: s.prev.id,
          previousLabel: s.prev.label,
          confidence: s.confidence,
          reason: s.reason,
        })),
        reason: isCloseTie
          ? 'Multiple candidates have nearly identical similarity scores.'
          : 'Similarity is below the automatic merge threshold (0.78).',
      });
    }
  }

  const matchedNextSet = new Set(matched.map((m) => m.nextConceptId));
  const unresolvedNextSet = new Set(unresolvedMappings.map((u) => u.nextConceptId));
  const addedConceptIds = nextNodes
    .filter((n) => !matchedNextSet.has(n.id) && !unresolvedNextSet.has(n.id))
    .map((n) => n.id);
  const retiredConceptIds = previousNodes
    .filter((p) => !claimedPrevIds.has(p.id))
    .map((p) => p.id);

  return {
    idMap,
    matched,
    addedConceptIds,
    retiredConceptIds,
    unresolvedMappings,
  };
}

function remapId(id: string, idMap: Record<string, string>): string {
  return Object.prototype.hasOwnProperty.call(idMap, id) ? idMap[id] : id;
}

function remapIdList(ids: string[] | undefined, idMap: Record<string, string>): string[] | undefined {
  if (!ids) return undefined;
  return Array.from(new Set(ids.map((id) => remapId(id, idMap))));
}

function remapRecordByConceptId<T extends { conceptId?: string }>(
  record: Record<string, T> | undefined,
  idMap: Record<string, string>
): Record<string, T> | undefined {
  if (!record) return undefined;
  const next: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    const targetKey = remapId(key, idMap);
    next[targetKey] = value.conceptId !== undefined ? { ...value, conceptId: targetKey } : value;
  }
  return next;
}

/**
 * Rewrites concept references across all StudySet artifacts without dropping learner history.
 */
export function rewriteConceptReferences(
  studySet: StudySet,
  idMap: Record<string, string>
): StudySet {
  const entries = Object.entries(idMap).filter(([from, to]) => from !== to);
  if (entries.length === 0) return studySet;

  const questions: QuestionItem[] = (studySet.questions || []).map((q) => ({
    ...q,
    targetConceptIds: remapIdList(q.targetConceptIds, idMap),
    prerequisiteConceptIds: remapIdList(q.prerequisiteConceptIds, idMap),
    candidateConceptIds: remapIdList(q.candidateConceptIds, idMap),
  }));

  const studyGuide: StudyGuideData | null = studySet.studyGuide
    ? {
        ...studySet.studyGuide,
        sections: studySet.studyGuide.sections.map((sec) => ({
          ...sec,
          conceptIds: remapIdList(sec.conceptIds, idMap),
          prerequisiteIds: remapIdList(sec.prerequisiteIds, idMap),
        })),
        conceptSectionBindings: studySet.studyGuide.conceptSectionBindings?.map((b) => ({
          ...b,
          conceptId: remapId(b.conceptId, idMap),
        })),
      }
    : null;

  const mindMap: MindMapData | null = studySet.mindMap
    ? {
        ...studySet.mindMap,
        rootId: remapId(studySet.mindMap.rootId, idMap),
        nodes: studySet.mindMap.nodes.map((n) => ({
          ...n,
          id: remapId(n.id, idMap),
          kgNodeId: n.kgNodeId ? remapId(n.kgNodeId, idMap) : undefined,
          prerequisiteIds: remapIdList(n.prerequisiteIds, idMap),
        })),
        edges: studySet.mindMap.edges.map((e) => ({
          ...e,
          from: remapId(e.from, idMap),
          to: remapId(e.to, idMap),
        })),
      }
    : null;

  const flashcards: FlashcardItem[] = (studySet.flashcards || []).map((fc) => ({
    ...fc,
    conceptIds: remapIdList(fc.conceptIds, idMap),
  }));

  const feynmanSessions: Record<string, FeynmanSession> | undefined = studySet.feynmanSessions
    ? Object.fromEntries(
        Object.entries(studySet.feynmanSessions).map(([k, s]) => [
          k,
          { ...s, conceptIds: remapIdList(s.conceptIds, idMap) },
        ])
      )
    : undefined;

  const learningEvidence: LearningEvidenceEvent[] | undefined = studySet.learningEvidence?.map(
    (ev) => ({
      ...ev,
      conceptIds: remapIdList(ev.conceptIds, idMap) || [],
    })
  );

  const diagnoses: LearningDiagnosisRecord[] | undefined = studySet.diagnoses?.map((d) => ({
    ...d,
    conceptIds: remapIdList(d.conceptIds, idMap) || [],
    observedEvidence: {
      ...d.observedEvidence,
      conceptIds: remapIdList(d.observedEvidence.conceptIds, idMap) || [],
      weakPrerequisiteIds: remapIdList(d.observedEvidence.weakPrerequisiteIds, idMap) || [],
    },
  }));

  const activeLearningSessions: ActiveLearningContext[] | undefined =
    studySet.activeLearningSessions?.map((s) => ({
      ...s,
      primaryConceptId: remapId(s.primaryConceptId, idMap),
      conceptIds: remapIdList(s.conceptIds, idMap) || [],
    }));

  const retentionStates = remapRecordByConceptId<ConceptRetentionState>(
    studySet.retentionStates,
    idMap
  );
  const masteryRecords = remapRecordByConceptId<ConceptMasteryAnalytics>(
    studySet.masteryRecords,
    idMap
  );

  const masteryHistory: MasterySnapshot[] | undefined = studySet.masteryHistory?.map((snap) => ({
    ...snap,
    conceptScores: Object.fromEntries(
      Object.entries(snap.conceptScores).map(([cid, score]) => [remapId(cid, idMap), score])
    ),
  }));

  const learnerGoals: LearnerGoalPreferences | undefined = studySet.learnerGoals
    ? {
        ...studySet.learnerGoals,
        priorityConceptIds: remapIdList(studySet.learnerGoals.priorityConceptIds, idMap) || [],
        targetConceptIds: remapIdList(studySet.learnerGoals.targetConceptIds, idMap) || [],
      }
    : undefined;

  const interventionHistory = studySet.interventionHistory?.map((fb) => ({
    ...fb,
    conceptIds: remapIdList(fb.conceptIds, idMap) || [],
  }));

  return {
    ...studySet,
    questions,
    studyGuide,
    mindMap,
    flashcards,
    feynmanSessions,
    learningEvidence,
    diagnoses,
    activeLearningSessions,
    retentionStates,
    masteryRecords,
    masteryHistory,
    learnerGoals,
    interventionHistory,
  };
}

/**
 * Ensures Study Guide sections carry stable, non-positional IDs (`sec_<slug>_<hash>`).
 * Replaces legacy positional IDs (`sec-1`, `sec-2`) only when `replacePositional` is true.
 */
export function ensureStableStudyGuideSectionIds(
  sections: StudyGuideSection[],
  options: { replacePositional?: boolean } = {}
): StudyGuideSection[] {
  const replacePositional = options.replacePositional === true;
  const seen = new Set<string>();
  return sections.map((sec) => {
    const raw = typeof sec.sectionId === 'string' ? sec.sectionId.trim() : '';
    const isPositional = POSITIONAL_SECTION_ID_RE.test(raw);
    let sectionId = raw;
    if (!sectionId || (replacePositional && isPositional) || seen.has(sectionId)) {
      sectionId = generateStableSectionId(sec.title || 'section', sec.summary || '', seen);
    }
    seen.add(sectionId);
    if (sectionId === sec.sectionId) return sec;
    return { ...sec, sectionId };
  });
}

/**
 * Builds explicit many-to-many Concept <-> StudyGuideSection bindings using stable IDs.
 */
export function buildConceptSectionBindings(
  sections: StudyGuideSection[],
  kg?: KnowledgeGraphData | null
): ConceptSectionBinding[] {
  const stabilized = ensureStableStudyGuideSectionIds(sections);
  const validNodeIds = kg ? new Set(kg.nodes.map((n) => n.id)) : null;
  const bindings: ConceptSectionBinding[] = [];
  const seen = new Set<string>();

  const pushBinding = (
    conceptId: string,
    sectionId: string,
    role: 'primary' | 'supporting',
    source: ConceptSectionBinding['source']
  ) => {
    if (!conceptId || !sectionId) return;
    if (validNodeIds && !validNodeIds.has(conceptId)) return;
    const key = `${conceptId}::${sectionId}`;
    if (seen.has(key)) return;
    seen.add(key);
    bindings.push({ conceptId, sectionId, role, source });
  };

  stabilized.forEach((sec) => {
    const secId = sec.sectionId!;
    (sec.conceptIds || []).forEach((cid, idx) => {
      pushBinding(cid, secId, idx === 0 ? 'primary' : 'supporting', 'explicit');
    });
    (sec.prerequisiteIds || []).forEach((pid) => {
      pushBinding(pid, secId, 'supporting', 'derived');
    });
  });

  if (kg) {
    kg.nodes.forEach((node) => {
      if (
        typeof node.relatedStudyGuideSectionIndex === 'number' &&
        node.relatedStudyGuideSectionIndex >= 0 &&
        node.relatedStudyGuideSectionIndex < stabilized.length
      ) {
        const secId = stabilized[node.relatedStudyGuideSectionIndex].sectionId!;
        pushBinding(node.id, secId, 'primary', 'derived');
      }
    });
  }

  return bindings;
}

export function resolveSectionIndexByIdOrFallback(
  guide: StudyGuideData | null | undefined,
  sectionId?: string | null,
  fallbackIndex?: number
): number {
  if (!guide || !Array.isArray(guide.sections) || guide.sections.length === 0) return -1;
  if (sectionId) {
    const idx = guide.sections.findIndex((s) => s.sectionId === sectionId);
    if (idx !== -1) return idx;
  }
  if (
    typeof fallbackIndex === 'number' &&
    Number.isInteger(fallbackIndex) &&
    fallbackIndex >= 0 &&
    fallbackIndex < guide.sections.length
  ) {
    return fallbackIndex;
  }
  return -1;
}

export function resolveSectionsForConcept(
  guide: StudyGuideData | null | undefined,
  conceptId: string
): Array<{ section: StudyGuideSection; index: number; sectionId: string; role: 'primary' | 'supporting' }> {
  if (!guide || !conceptId) return [];
  const bindings = guide.conceptSectionBindings || buildConceptSectionBindings(guide.sections);
  const matching = bindings.filter((b) => b.conceptId === conceptId);
  const results: Array<{
    section: StudyGuideSection;
    index: number;
    sectionId: string;
    role: 'primary' | 'supporting';
  }> = [];
  const seenIdx = new Set<number>();

  // Primary bindings first
  const ordered = [
    ...matching.filter((m) => m.role === 'primary'),
    ...matching.filter((m) => m.role === 'supporting'),
  ];

  for (const b of ordered) {
    const idx = guide.sections.findIndex((s) => s.sectionId === b.sectionId);
    if (idx !== -1 && !seenIdx.has(idx)) {
      seenIdx.add(idx);
      results.push({
        section: guide.sections[idx],
        index: idx,
        sectionId: guide.sections[idx].sectionId || b.sectionId,
        role: b.role,
      });
    }
  }
  return results;
}

export function resolveConceptsForSection(
  guide: StudyGuideData | null | undefined,
  kg: KnowledgeGraphData | null | undefined,
  sectionId: string
): KnowledgeNode[] {
  if (!guide || !kg || !sectionId) return [];
  const bindings = guide.conceptSectionBindings || buildConceptSectionBindings(guide.sections, kg);
  const ids = new Set(bindings.filter((b) => b.sectionId === sectionId).map((b) => b.conceptId));
  return kg.nodes.filter((n) => ids.has(n.id));
}

/**
 * Projects a canonical Knowledge Graph into a Mind Map while keeping visual layout state
 * (`visualMeta`) strictly isolated from the graph and attaching stable `studyGuideSectionId` links.
 */
export function projectKnowledgeGraphToMindMap(
  kg: KnowledgeGraphData,
  guide?: StudyGuideData | null,
  existingVisualMeta?: MindMapData['visualMeta']
): MindMapData {
  const base = convertKnowledgeGraphToMindMap(kg);
  const nodes = base.nodes.map((node) => {
    const linked = guide ? resolveSectionsForConcept(guide, node.kgNodeId || node.id) : [];
    const primary = linked[0];
    const sectionIds = linked.map((l) => l.sectionId);
    return {
      ...node,
      studyGuideSectionId: primary?.sectionId ?? node.studyGuideSectionId,
      studyGuideSectionIds: sectionIds.length > 0 ? sectionIds : undefined,
      studyGuideSectionIndex:
        primary !== undefined ? primary.index : node.studyGuideSectionIndex,
    };
  });

  const clonedVisualMeta = existingVisualMeta
    ? {
        collapsedNodeIds: existingVisualMeta.collapsedNodeIds
          ? [...existingVisualMeta.collapsedNodeIds]
          : undefined,
        positions: existingVisualMeta.positions
          ? Object.fromEntries(
              Object.entries(existingVisualMeta.positions).map(([k, v]) => [k, { x: v.x, y: v.y }])
            )
          : undefined,
        layoutMode: existingVisualMeta.layoutMode,
      }
    : undefined;

  return {
    ...base,
    nodes,
    visualMeta: clonedVisualMeta,
  };
}

function makeCoverageUnit(total: number, covered: number, missingIds: string[]): KnowledgeCoverageUnit {
  const safeTotal = Math.max(0, total);
  const safeCovered = Math.min(safeTotal, Math.max(0, covered));
  return {
    total: safeTotal,
    covered: safeCovered,
    percent: safeTotal === 0 ? 0 : Math.round((safeCovered / safeTotal) * 100),
    missingIds,
  };
}

/**
 * Computes an honest, unit-based knowledge coverage report.
 * Never returns `'ready'` when sources are empty, graph is missing/fallback,
 * segments failed/unmapped, or critical bindings/evidence are incomplete.
 */
export function computeKnowledgeCoverageReport(
  studySet: StudySet,
  nowMs = Date.now()
): KnowledgeCoverageReport {
  const materials = studySet.materials || [];
  const kg = studySet.knowledgeGraph ?? null;
  const guide = studySet.studyGuide ?? null;
  const reasons: string[] = [];

  if (materials.length === 0 && (!kg || kg.nodes.length === 0)) {
    return {
      status: 'empty',
      computedAt: nowMs,
      source: makeCoverageUnit(0, 0, []),
      concept: makeCoverageUnit(0, 0, []),
      relationship: makeCoverageUnit(0, 0, []),
      studyGuide: makeCoverageUnit(0, 0, []),
      evidence: makeCoverageUnit(0, 0, []),
      unresolvedConceptIds: [],
      unmappedSegmentIds: [],
      lowConfidenceIds: [],
      staleConceptIds: [],
      staleSectionIds: [],
      reasons: ['Belum ada materi atau Knowledge Graph yang tersedia.'],
    };
  }

  // 1. Source coverage (using ProcessingManifest when available, otherwise material count)
  const manifest = kg?.processingManifest;
  const unmappedSegmentIds: string[] = [];
  let sourceUnit: KnowledgeCoverageUnit;
  if (manifest && manifest.totalSegments > 0) {
    const failedSet = new Set([
      ...(manifest.failedSegmentIndices || []),
      ...(manifest.unresolvedSegmentIndices || []),
    ]);
    failedSet.forEach((idx) => unmappedSegmentIds.push(`seg_${idx}`));
    sourceUnit = makeCoverageUnit(
      manifest.totalSegments,
      manifest.succeededSegments,
      unmappedSegmentIds
    );
    if (manifest.isPartial || unmappedSegmentIds.length > 0) {
      reasons.push(
        `${unmappedSegmentIds.length} dari ${manifest.totalSegments} segmen sumber belum diproses tuntas.`
      );
    }
  } else {
    const coveredMaterialIds = new Set<string>();
    (kg?.nodes || []).forEach((n) => {
      if (n.sourceMaterialId) coveredMaterialIds.add(n.sourceMaterialId);
      (n.sourceMaterialIds || []).forEach((m) => coveredMaterialIds.add(m));
    });
    (kg?.evidence || []).forEach((e) => {
      if (e.sourceMaterialId) coveredMaterialIds.add(e.sourceMaterialId);
    });
    const missingMats = materials.filter((m) => !coveredMaterialIds.has(m.id)).map((m) => m.id);
    sourceUnit = makeCoverageUnit(
      materials.length,
      materials.length - missingMats.length,
      missingMats
    );
  }

  const nodes = kg?.nodes || [];
  const edges = kg?.edges || [];
  const evidence = kg?.evidence || [];
  const validEvidenceIds = new Set(evidence.map((e) => e.id));

  // 2. Concept coverage (concepts with at least one valid evidence link)
  const conceptsWithoutEvidence = nodes
    .filter((n) => !(n.evidenceIds || []).some((eid) => validEvidenceIds.has(eid)))
    .map((n) => n.id);
  const conceptUnit = makeCoverageUnit(
    nodes.length,
    nodes.length - conceptsWithoutEvidence.length,
    conceptsWithoutEvidence
  );

  // 3. Relationship coverage (edges with evidenceIds or confidence >= 0.7)
  const unsupportedEdges = edges
    .filter((e) => {
      const hasEv = (e.evidenceIds || []).some((eid) => validEvidenceIds.has(eid));
      return !hasEv && (e.confidence ?? 0) < 0.7;
    })
    .map((e) => e.id);
  const relationshipUnit = makeCoverageUnit(
    edges.length,
    edges.length - unsupportedEdges.length,
    unsupportedEdges
  );

  // 4. Study Guide coverage (non-structural KG concepts linked to at least one Study Guide section)
  const structuralTypes = new Set<KnowledgeEntityType>(['domain', 'subject', 'chapter']);
  const teachableNodes = nodes.filter((n) => !structuralTypes.has(n.entityType));
  const targetNodesForGuide = teachableNodes.length > 0 ? teachableNodes : nodes;
  const bindings = guide
    ? guide.conceptSectionBindings || buildConceptSectionBindings(guide.sections, kg)
    : [];
  const boundConceptIds = new Set(bindings.map((b) => b.conceptId));
  const missingGuideConcepts = targetNodesForGuide
    .filter((n) => !boundConceptIds.has(n.id))
    .map((n) => n.id);
  const studyGuideUnit = makeCoverageUnit(
    targetNodesForGuide.length,
    targetNodesForGuide.length - missingGuideConcepts.length,
    missingGuideConcepts
  );

  // 5. Evidence verification coverage
  const unverifiedEvidenceIds = evidence
    .filter((e) => !e.verified && e.verificationStatus !== 'verified')
    .map((e) => e.id);
  const evidenceUnit = makeCoverageUnit(
    evidence.length,
    evidence.length - unverifiedEvidenceIds.length,
    unverifiedEvidenceIds
  );

  const unresolvedConceptIds = nodes
    .filter((n) => n.coverageStatus === 'unmapped' || n.verificationStatus === 'unresolved')
    .map((n) => n.id);

  const lowConfidenceIds = [
    ...nodes.filter((n) => (n.confidence ?? 1) < 0.6).map((n) => n.id),
    ...edges.filter((e) => (e.confidence ?? 1) < 0.6).map((e) => e.id),
  ];

  const staleConceptIds = nodes.filter((n) => n.stale === true).map((n) => n.id);
  const staleSectionIds = (guide?.sections || [])
    .filter((s) => s.stale === true)
    .map((s) => s.sectionId || s.title);

  if (!kg || nodes.length === 0) reasons.push('Knowledge Graph belum dibuat.');
  if (kg?.isLocalFallback || kg?.pipelineStage === 'fallback') {
    reasons.push('Knowledge Graph masih menggunakan mode fallback lokal.');
  }
  if (!guide || guide.sections.length === 0) {
    reasons.push('Study Guide belum dibuat.');
  } else if (guide.isPartialCoverage) {
    reasons.push('Study Guide ditandai cakupan parsial.');
  }
  if (missingGuideConcepts.length > 0 && guide && guide.sections.length > 0) {
    reasons.push(`${missingGuideConcepts.length} konsep belum terhubung ke bagian Study Guide.`);
  }
  if (conceptsWithoutEvidence.length > 0) {
    reasons.push(`${conceptsWithoutEvidence.length} konsep belum memiliki tautan bukti sumber.`);
  }
  if (lowConfidenceIds.length > 0) {
    reasons.push(`${lowConfidenceIds.length} entitas/relasi memiliki kepercayaan rendah (< 60%).`);
  }
  if (staleConceptIds.length > 0 || staleSectionIds.length > 0) {
    reasons.push(
      `${staleConceptIds.length} konsep dan ${staleSectionIds.length} bagian Study Guide perlu disegarkan.`
    );
  }

  const isReady =
    nodes.length > 0 &&
    !kg?.isLocalFallback &&
    kg?.pipelineStage !== 'fallback' &&
    unmappedSegmentIds.length === 0 &&
    !manifest?.isPartial &&
    guide !== null &&
    guide.sections.length > 0 &&
    !guide.isPartialCoverage &&
    unresolvedConceptIds.length === 0 &&
    staleConceptIds.length === 0 &&
    staleSectionIds.length === 0 &&
    conceptUnit.percent >= 80 &&
    studyGuideUnit.percent >= 80 &&
    (evidenceUnit.total === 0 || evidenceUnit.percent >= 50);

  return {
    status: isReady ? 'ready' : 'partial',
    computedAt: nowMs,
    source: sourceUnit,
    concept: conceptUnit,
    relationship: relationshipUnit,
    studyGuide: studyGuideUnit,
    evidence: evidenceUnit,
    unresolvedConceptIds,
    unmappedSegmentIds,
    lowConfidenceIds,
    staleConceptIds,
    staleSectionIds,
    reasons,
  };
}

/**
 * Returns direct downstream concepts that depend on `conceptId` via learning_dependency edges only.
 * (Hierarchical and semantic_association edges do NOT trigger prerequisite propagation.)
 */
function getDirectDependentConceptIds(kg: KnowledgeGraphData, conceptId: string): string[] {
  const deps: string[] = [];
  for (const edge of kg.edges) {
    if (!isLearningDependencyEdge(edge)) continue;
    // PREREQUISITE_OF: from is prerequisite of to -> to depends on from
    if (edge.relationType === 'PREREQUISITE_OF' && edge.from === conceptId) {
      deps.push(edge.to);
    }
    // DEPENDS_ON / DERIVED_FROM: from depends on to -> from depends on to
    if (
      (edge.relationType === 'DEPENDS_ON' || edge.relationType === 'DERIVED_FROM') &&
      edge.to === conceptId
    ) {
      deps.push(edge.from);
    }
  }
  return deps;
}

/**
 * Computes the incremental invalidation plan for editing or updating one or more concepts.
 * - Local edits (`prerequisiteChanged: false`) affect only the changed concept(s) and their bound artifacts.
 * - Prerequisite changes (`prerequisiteChanged: true`) traverse downstream `learning_dependency` edges with a cycle guard.
 */
export function computeChangeImpactPlan(
  studySet: StudySet,
  changedConceptIds: string[],
  options: { prerequisiteChanged?: boolean } = {}
): IncrementalInvalidationPlan {
  const prerequisiteChanged = options.prerequisiteChanged === true;
  const kg = studySet.knowledgeGraph ?? null;
  const guide = studySet.studyGuide ?? null;
  const initialSet = new Set(changedConceptIds.filter(Boolean));
  const affectedSet = new Set(initialSet);
  const downstreamSet = new Set<string>();
  let cycleDetected = false;

  if (kg && prerequisiteChanged) {
    const queue = Array.from(initialSet);
    const visited = new Set<string>(initialSet);
    while (queue.length > 0) {
      const current = queue.shift()!;
      const dependents = getDirectDependentConceptIds(kg, current);
      for (const dep of dependents) {
        if (visited.has(dep)) {
          if (initialSet.has(dep)) cycleDetected = true;
          continue;
        }
        visited.add(dep);
        affectedSet.add(dep);
        downstreamSet.add(dep);
        queue.push(dep);
      }
    }
  }

  const affectedSectionIdSet = new Set<string>();
  const allSectionIds: string[] = [];
  if (guide) {
    const bindings = guide.conceptSectionBindings || buildConceptSectionBindings(guide.sections, kg);
    guide.sections.forEach((sec) => {
      const sid = sec.sectionId || '';
      if (sid) allSectionIds.push(sid);
    });
    for (const b of bindings) {
      if (affectedSet.has(b.conceptId)) {
        affectedSectionIdSet.add(b.sectionId);
      }
    }
  }

  const affectedQuestionIds = (studySet.questions || [])
    .filter((q) => {
      const targets = q.targetConceptIds || [];
      const prereqs = prerequisiteChanged ? q.prerequisiteConceptIds || [] : [];
      return targets.some((c) => affectedSet.has(c)) || prereqs.some((c) => affectedSet.has(c));
    })
    .map((q) => q.id);

  const affectedMindMapNodeIds = (studySet.mindMap?.nodes || [])
    .filter((n) => affectedSet.has(n.id) || (n.kgNodeId ? affectedSet.has(n.kgNodeId) : false))
    .map((n) => n.id);

  const unaffectedSectionIds = allSectionIds.filter((sid) => !affectedSectionIdSet.has(sid));

  return {
    changedConceptIds: Array.from(initialSet),
    affectedConceptIds: Array.from(affectedSet),
    downstreamConceptIds: Array.from(downstreamSet),
    affectedSectionIds: Array.from(affectedSectionIdSet),
    affectedQuestionIds,
    affectedMindMapNodeIds,
    unaffectedSectionIds,
    requiresMindMapReprojection: affectedSet.size > 0 && studySet.mindMap !== null,
    prerequisiteChanged,
    cycleDetected,
    summary: prerequisiteChanged
      ? `Perubahan prasyarat pada ${initialSet.size} konsep berdampak pada ${downstreamSet.size} konsep turunan, ${affectedSectionIdSet.size} bagian Study Guide, dan ${affectedQuestionIds.length} soal.`
      : `Perubahan lokal pada ${initialSet.size} konsep berdampak pada ${affectedSectionIdSet.size} bagian Study Guide dan ${affectedQuestionIds.length} soal tanpa menandai konsep lain.`,
  };
}

/**
 * Applies a localized update to a single concept and marks only the impacted downstream artifacts stale.
 */
export function applyIncrementalConceptUpdate(
  studySet: StudySet,
  conceptId: string,
  patch: Partial<
    Pick<
      KnowledgeNode,
      'label' | 'summary' | 'detailedDescription' | 'definition' | 'keywords' | 'learningObjectives'
    >
  >,
  options: { prerequisiteChanged?: boolean; reason?: string; nowMs?: number } = {}
): { studySet: StudySet; plan: IncrementalInvalidationPlan } {
  const nowMs = options.nowMs ?? Date.now();
  const kg = studySet.knowledgeGraph;
  if (!kg) {
    return {
      studySet,
      plan: computeChangeImpactPlan(studySet, [conceptId], options),
    };
  }

  let updatedKg = kg;
  if (typeof patch.label === 'string' && patch.label.trim()) {
    updatedKg = renameConceptPreservingIdentity(updatedKg, conceptId, patch.label, nowMs);
  }

  const plan = computeChangeImpactPlan({ ...studySet, knowledgeGraph: updatedKg }, [conceptId], {
    prerequisiteChanged: options.prerequisiteChanged,
  });
  const downstreamSet = new Set(plan.downstreamConceptIds);
  const affectedSectionSet = new Set(plan.affectedSectionIds);
  const reason = options.reason || 'Konsep terkait diperbarui.';

  updatedKg = {
    ...updatedKg,
    updatedAt: nowMs,
    version: (updatedKg.version || 1) + 1,
    nodes: updatedKg.nodes.map((node) => {
      if (node.id === conceptId) {
        return {
          ...node,
          summary: patch.summary ?? node.summary,
          detailedDescription: patch.detailedDescription ?? node.detailedDescription,
          definition: patch.definition ?? node.definition,
          keywords: patch.keywords ?? node.keywords,
          learningObjectives: patch.learningObjectives ?? node.learningObjectives,
          stale: false,
          staleReason: undefined,
        };
      }
      if (downstreamSet.has(node.id)) {
        return { ...node, stale: true, staleReason: reason };
      }
      return node;
    }),
  };

  const updatedGuide: StudyGuideData | null = studySet.studyGuide
    ? {
        ...studySet.studyGuide,
        sections: studySet.studyGuide.sections.map((sec) => {
          if (sec.sectionId && affectedSectionSet.has(sec.sectionId)) {
            return { ...sec, stale: true, staleReason: reason };
          }
          return sec;
        }),
        staleSectionIds: Array.from(
          new Set([...(studySet.studyGuide.staleSectionIds || []), ...plan.affectedSectionIds])
        ),
      }
    : null;

  return {
    studySet: {
      ...studySet,
      knowledgeGraph: updatedKg,
      studyGuide: updatedGuide,
      updatedAt: nowMs,
    },
    plan,
  };
}

/**
 * Returns domain-aware adaptive Study Guide elements suggested for a given subject focus.
 */
export function recommendAdaptiveStudyGuideElements(subjectFocus?: SubjectFocus): string[] {
  switch (subjectFocus) {
    case 'mathematics':
    case 'physics':
      return ['derivation', 'worked_example', 'visual_graph', 'common_pitfalls'];
    case 'chemistry':
      return ['reaction_mechanism', 'worked_example', 'symbolic_representation', 'common_pitfalls'];
    case 'english':
    case 'indonesian':
      return ['usage_examples', 'contrast_pairs', 'error_analysis', 'reading_evidence'];
    case 'history':
    case 'economics':
      return ['causal_timeline', 'case_study', 'evidence_comparison', 'synthesis_note'];
    case 'biology':
      return ['process_sequence', 'structure_function', 'contrast_pairs', 'common_pitfalls'];
    default:
      return ['deep_explanation', 'key_points', 'worked_example', 'common_pitfalls'];
  }
}

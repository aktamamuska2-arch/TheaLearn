import {
  ConceptMappingConfidence,
  ConceptMappingSource,
  EvidenceRole,
  EvidenceVerificationStatus,
  ExtractionMethod,
  GroundingRequest,
  KnowledgeEvidence,
  KnowledgeGraphData,
  KnowledgeNode,
  KnowledgeRelationshipType,
  QuestionItem,
  RecoveryReturnContext,
  StudyGuideChecklistItem,
  StudyGuideSection,
  StudyGuideSectionMatchReason,
  StudySet,
} from '../types';
import {
  RELATIONSHIP_LABELS,
} from './knowledgeGraph';
import { resolveQuestionConceptMapping } from './questionReconciliation';
import {
  extractGroundingKeywords,
  ResolvedGroundingTarget,
  resolveSourceGrounding,
} from './sourceGrounding';
import {
  matchExcerptAgainstText,
  verifyEvidenceItemAgainstMaterials,
} from './evidenceVerification';

export interface MappedConceptInfo {
  node: KnowledgeNode;
  role: 'primary' | 'secondary';
  status: ConceptMappingConfidence;
  confidence: number;
  source: ConceptMappingSource;
  masteryScore?: number;
}

export interface ConceptRelationshipItem {
  edgeId: string;
  fromId: string;
  fromLabel: string;
  toId: string;
  toLabel: string;
  relationType: KnowledgeRelationshipType;
  relationLabelId: string;
  relationLabelEn: string;
  symbol: string;
  direction: 'outgoing' | 'incoming';
  extractionMethod: ExtractionMethod;
  description?: string;
}

export type SectionMatchProvenance = 'explicit' | 'resolved' | 'inferred';

export interface MappedStudyGuideSection {
  sectionIndex: number;
  section: StudyGuideSection;
  matchReason: StudyGuideSectionMatchReason;
  matchProvenance: SectionMatchProvenance;
  matchedConceptIds: string[];
  matchedConceptLabels: string[];
  matchedEvidenceIds: string[];
  score: number;
  highlightedPassage?: string;
  passageMatchKind?: 'exact_normalized' | 'fuzzy_quote' | 'paraphrase_support' | 'keyword_match';
  /** True when the section is linked conceptually rather than via a verified literal quote from the question. */
  isConceptualOnly: boolean;
}

export interface MappedPrerequisiteInfo {
  node: KnowledgeNode;
  depth: 1 | 2;
  relationType?: KnowledgeRelationshipType;
  reasonId: string;
  reasonEn: string;
  extractionMethod: ExtractionMethod;
  relatedSectionIndex?: number;
  relatedSectionTitle?: string;
}

export interface ResolvedEvidenceItem {
  evidence: KnowledgeEvidence;
  verificationStatus: EvidenceVerificationStatus;
  verified: boolean;
  evidenceRole: EvidenceRole;
  verifiedAgainstPage?: number;
  verificationNote?: string;
  materialTitle?: string;
}

export type LearningRecoveryCondition =
  | 'mapped_with_section'
  | 'mapped_no_guide'
  | 'mapped_prereq_only'
  | 'mapped_no_section'
  | 'unmapped_with_source'
  | 'unmapped_no_mapping';

export interface ResolvedQuestionLearningContext {
  questionId: string;
  studySetId: string;
  mappingStatus: ConceptMappingConfidence;
  mappingConfidence: number;
  mappingSource: ConceptMappingSource;
  isAmbiguous: boolean;
  primaryConcept: MappedConceptInfo | null;
  additionalConcepts: MappedConceptInfo[];
  candidateConcepts: KnowledgeNode[];
  relationships: ConceptRelationshipItem[];
  hasStudyGuide: boolean;
  primarySection: MappedStudyGuideSection | null;
  alternativeSections: MappedStudyGuideSection[];
  rejectedSectionIndices: number[];
  directPrerequisites: MappedPrerequisiteInfo[];
  deeperPrerequisites: MappedPrerequisiteInfo[];
  evidenceItems: ResolvedEvidenceItem[];
  sourceGrounding: ResolvedGroundingTarget;
  groundingRequest: GroundingRequest;
  actions: {
    canOpenStudyGuide: boolean;
    canGenerateStudyGuide: boolean;
    canOpenPrimaryPrerequisite: boolean;
    primaryPrerequisiteToStudy: MappedPrerequisiteInfo | null;
    canDrillPrimaryConcept: boolean;
    canOpenSourceGrounding: boolean;
  };
  condition: LearningRecoveryCondition;
}

export interface ContextualDrillTarget {
  conceptId: string;
  conceptLabel: string;
  isPrerequisite?: boolean;
  parentConceptLabel?: string;
  relatedSectionIndex?: number;
}

export interface ContextualDrillRequestParams {
  targetConceptIds: string[];
  matchingChecklistItems: StudyGuideChecklistItem[];
  conceptId: string;
  conceptLabel: string;
  isPrerequisite: boolean;
  parentConceptLabel?: string;
  relatedSectionIndex?: number;
  mappingSourceHint: ConceptMappingSource;
}

/**
 * Validates that a Study Guide section index is an integer within bounds of `sections`.
 */
export function resolveStudyGuideFocus(
  sections: StudyGuideSection[] | undefined | null,
  sectionIndex: unknown
): number | null {
  if (!Array.isArray(sections) || sections.length === 0) return null;
  if (typeof sectionIndex !== 'number' || !Number.isInteger(sectionIndex)) return null;
  if (sectionIndex < 0 || sectionIndex >= sections.length) return null;
  return sectionIndex;
}

/**
 * Keyboard accessibility helper: Escape closes the contextual panel.
 */
export function isDrawerCloseKey(key: string): boolean {
  return key === 'Escape';
}

/**
 * Checks whether a recovery state object belongs to the currently active Study Set.
 */
export function isRecoveryContextValidForSet(
  ctx: { studySetId: string } | null | undefined,
  activeSetId: string | undefined | null
): boolean {
  if (!ctx || !activeSetId) return false;
  return ctx.studySetId === activeSetId;
}

/**
 * Resolves the exact index of the original question when returning from Study Guide or a drill.
 * Prefers stable `questionId` lookup so shuffling or insertions cannot misplace the user.
 */
export function resolveReturnQuestionIndex(
  questions: Pick<QuestionItem, 'id'>[],
  returnCtx: Pick<RecoveryReturnContext, 'questionId' | 'questionIndex'>
): number {
  if (!Array.isArray(questions) || questions.length === 0) return 0;
  const byId = questions.findIndex((q) => q.id === returnCtx.questionId);
  if (byId >= 0) return byId;
  const safeIdx = Number.isInteger(returnCtx.questionIndex) ? returnCtx.questionIndex : 0;
  return Math.max(0, Math.min(questions.length - 1, safeIdx));
}

/**
 * Guard ensuring async contextual drill / recovery callbacks never apply stale results
 * after an abort, Study Set switch, or quiz reset epoch increment.
 */
export function shouldAcceptAsyncRecoveryResult(params: {
  isAborted: boolean;
  activeSetId: string;
  targetSetId: string;
  currentEpoch: number;
  startEpoch: number;
}): boolean {
  if (params.isAborted) return false;
  if (!params.targetSetId || params.activeSetId !== params.targetSetId) return false;
  if (params.currentEpoch !== params.startEpoch) return false;
  return true;
}

/**
 * Appends newly generated drill questions without mutating or duplicating existing questions.
 * Returns the exact index of the first newly inserted question (or -1 if none were added).
 */
export function mergeDrillQuestionsSafely(
  existingQuestions: QuestionItem[],
  incomingQuestions: QuestionItem[]
): {
  questions: QuestionItem[];
  insertedIds: string[];
  firstInsertedIndex: number;
} {
  if (!Array.isArray(incomingQuestions) || incomingQuestions.length === 0) {
    return { questions: existingQuestions, insertedIds: [], firstInsertedIndex: -1 };
  }
  const existingIds = new Set(existingQuestions.map((q) => q.id));
  const seenIncoming = new Set<string>();
  const unique: QuestionItem[] = [];
  for (const q of incomingQuestions) {
    if (!q?.id || existingIds.has(q.id) || seenIncoming.has(q.id)) continue;
    seenIncoming.add(q.id);
    unique.push(q);
  }
  if (unique.length === 0) {
    return { questions: existingQuestions, insertedIds: [], firstInsertedIndex: -1 };
  }
  const firstInsertedIndex = existingQuestions.length;
  return {
    questions: [...existingQuestions, ...unique],
    insertedIds: unique.map((q) => q.id),
    firstInsertedIndex,
  };
}

/**
 * Finds the best valid Study Guide section index for a single canonical KG node.
 */
function findSectionIndexForConcept(
  node: KnowledgeNode,
  sections: StudyGuideSection[]
): number | undefined {
  const fromNode = resolveStudyGuideFocus(sections, node.relatedStudyGuideSectionIndex);
  if (fromNode !== null) return fromNode;
  const byConceptId = sections.findIndex((sec) => sec.conceptIds?.includes(node.id));
  if (byConceptId >= 0) return byConceptId;
  return undefined;
}

/**
 * Builds canonical drill request parameters strictly targeting the selected concept
 * (never silently falling back to the original question's concept or unrelated checklist items).
 */
export function buildContextualDrillRequestParams(
  studySet: StudySet,
  target: ContextualDrillTarget,
  options?: { mappingSourceHint?: ConceptMappingSource }
): ContextualDrillRequestParams | null {
  const cleanId = (target.conceptId || '').trim();
  if (!cleanId) return null;

  const sections = studySet.studyGuide?.sections || [];
  const kgNode = studySet.knowledgeGraph?.nodes?.find((n) => n.id === cleanId);
  const label = (target.conceptLabel || kgNode?.label || '').trim();
  if (!label) return null;

  const explicitSection = resolveStudyGuideFocus(sections, target.relatedSectionIndex);
  const resolvedSection =
    explicitSection ?? (kgNode ? findSectionIndexForConcept(kgNode, sections) : undefined);

  const matchingChecklistItems =
    typeof resolvedSection === 'number' && Array.isArray(studySet.studyGuide?.checklist)
      ? studySet.studyGuide!.checklist.filter((c) => c.sectionIndex === resolvedSection)
      : [];

  return {
    targetConceptIds: [cleanId],
    matchingChecklistItems,
    conceptId: cleanId,
    conceptLabel: label,
    isPrerequisite: Boolean(target.isPrerequisite),
    parentConceptLabel: target.parentConceptLabel,
    relatedSectionIndex: resolvedSection,
    mappingSourceHint: options?.mappingSourceHint || 'contextual_drill',
  };
}

/**
 * Finds the most relevant passage inside a Study Guide section without claiming
 * that the entire section is the literal origin of the question.
 */
function findRelevantSectionPassage(
  section: StudyGuideSection,
  question: QuestionItem,
  primaryConceptLabel?: string,
  verifiedExcerpt?: string
): {
  passage?: string;
  kind?: 'exact_normalized' | 'fuzzy_quote' | 'paraphrase_support' | 'keyword_match';
  isConceptualOnly: boolean;
} {
  const candidates: string[] = [];
  if (section.summary?.trim()) candidates.push(section.summary.trim());
  for (const kp of section.keyPoints || []) {
    if (kp?.trim()) candidates.push(kp.trim());
  }
  if (section.deepExplanation?.trim()) {
    const paragraphs = section.deepExplanation
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length >= 24 && p.length <= 420 && !p.startsWith('|'));
    candidates.push(...paragraphs.slice(0, 8));
  }
  if (candidates.length === 0) {
    return { isConceptualOnly: true };
  }

  // 1. Check verified or explicit source excerpt deterministically
  const quoteToMatch = (verifiedExcerpt || question.sourceExcerpt || '').trim();
  if (quoteToMatch.length >= 12) {
    let bestQuote: { text: string; kind: 'exact_normalized' | 'fuzzy_quote' | 'paraphrase_support'; score: number } | null = null;
    for (const cand of candidates) {
      const m = matchExcerptAgainstText(quoteToMatch, cand);
      if (m.kind === 'no_match') continue;
      if (!bestQuote || m.score > bestQuote.score) {
        bestQuote = { text: cand, kind: m.kind, score: m.score };
      }
    }
    if (bestQuote && (bestQuote.kind === 'exact_normalized' || bestQuote.kind === 'fuzzy_quote')) {
      return {
        passage: bestQuote.text.slice(0, 320),
        kind: bestQuote.kind,
        isConceptualOnly: false,
      };
    }
    if (bestQuote && bestQuote.kind === 'paraphrase_support') {
      return {
        passage: bestQuote.text.slice(0, 320),
        kind: 'paraphrase_support',
        isConceptualOnly: true,
      };
    }
  }

  // 2. Fall back to focused concept + question keyword passage match (strictly conceptual)
  const keywords = Array.from(
    new Set([
      ...(primaryConceptLabel ? extractGroundingKeywords(primaryConceptLabel, 4) : []),
      ...extractGroundingKeywords(question.question || '', 6),
    ])
  ).filter((kw) => kw.length >= 4);

  if (keywords.length === 0) {
    return { isConceptualOnly: true };
  }

  const labelLower = (primaryConceptLabel || '').trim().toLowerCase();
  let bestText = '';
  let bestScore = 0;
  for (const cand of candidates) {
    const lower = cand.toLowerCase();
    let score = 0;
    if (labelLower.length >= 4 && lower.includes(labelLower)) {
      score += 4;
    }
    let hits = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) {
        score += kw.length >= 7 ? 2 : 1;
        hits += 1;
      }
    }
    if (hits >= 1 && score > bestScore) {
      bestScore = score;
      bestText = cand;
    }
  }

  if (bestScore >= 3 && bestText) {
    return {
      passage: bestText.slice(0, 320),
      kind: 'keyword_match',
      isConceptualOnly: true,
    };
  }

  return { isConceptualOnly: true };
}

function collectPrerequisitesForConcepts(
  kg: KnowledgeGraphData,
  targetNodes: KnowledgeNode[],
  questionPrereqIds: string[] | undefined,
  sections: StudyGuideSection[]
): {
  directPrerequisites: MappedPrerequisiteInfo[];
  deeperPrerequisites: MappedPrerequisiteInfo[];
} {
  const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
  const targetIdSet = new Set(targetNodes.map((n) => n.id));
  const visited = new Set<string>(targetIdSet);

  const directMap = new Map<string, MappedPrerequisiteInfo>();
  const deeperMap = new Map<string, MappedPrerequisiteInfo>();

  const registerPrereq = (params: {
    prereqNode: KnowledgeNode;
    depth: 1 | 2;
    forLabel: string;
    viaLabel?: string;
    relationType?: KnowledgeRelationshipType;
    extractionMethod: ExtractionMethod;
    edgeDescription?: string;
  }) => {
    const { prereqNode, depth, forLabel, viaLabel, relationType, extractionMethod, edgeDescription } = params;
    if (targetIdSet.has(prereqNode.id)) return;
    const secIdx = findSectionIndexForConcept(prereqNode, sections);
    const trimmedDesc = edgeDescription?.trim();
    const reasonId =
      trimmedDesc ||
      (depth === 1
        ? `Prasyarat langsung sebelum memahami "${forLabel}".`
        : `Fondasi lanjutan untuk memahami "${viaLabel || forLabel}" sebelum "${forLabel}".`);
    const reasonEn =
      trimmedDesc ||
      (depth === 1
        ? `Direct prerequisite for understanding "${forLabel}".`
        : `Deeper foundation supporting "${viaLabel || forLabel}" before "${forLabel}".`);

    const info: MappedPrerequisiteInfo = {
      node: prereqNode,
      depth,
      relationType,
      reasonId,
      reasonEn,
      extractionMethod,
      relatedSectionIndex: secIdx,
      relatedSectionTitle: typeof secIdx === 'number' ? sections[secIdx]?.title : undefined,
    };

    if (depth === 1) {
      if (!directMap.has(prereqNode.id)) {
        directMap.set(prereqNode.id, info);
      }
      deeperMap.delete(prereqNode.id);
    } else if (!directMap.has(prereqNode.id) && !deeperMap.has(prereqNode.id)) {
      deeperMap.set(prereqNode.id, info);
    }
  };

  // Depth 1: KG edges first, then node.prerequisiteConceptIds
  for (const target of targetNodes) {
    for (const edge of kg.edges || []) {
      let prereqId: string | null = null;
      if (edge.to === target.id && edge.relationType === 'PREREQUISITE_OF') {
        prereqId = edge.from;
      } else if (edge.from === target.id && edge.relationType === 'DEPENDS_ON') {
        prereqId = edge.to;
      }
      if (!prereqId || visited.has(prereqId)) continue;
      const prereqNode = nodeById.get(prereqId);
      if (!prereqNode) continue;
      visited.add(prereqId);
      registerPrereq({
        prereqNode,
        depth: 1,
        forLabel: target.label,
        relationType: edge.relationType,
        extractionMethod: edge.extractionMethod,
        edgeDescription: edge.description,
      });
    }

    for (const pid of target.prerequisiteConceptIds || []) {
      if (!pid || visited.has(pid)) continue;
      const prereqNode = nodeById.get(pid);
      if (!prereqNode) continue;
      visited.add(pid);
      registerPrereq({
        prereqNode,
        depth: 1,
        forLabel: target.label,
        relationType: 'PREREQUISITE_OF',
        extractionMethod: prereqNode.extractionMethod,
      });
    }
  }

  // Depth 1 fallback: explicit question.prerequisiteConceptIds if not already linked
  const primaryLabel = targetNodes[0]?.label;
  if (primaryLabel && Array.isArray(questionPrereqIds)) {
    for (const pid of questionPrereqIds) {
      if (!pid || visited.has(pid)) continue;
      const prereqNode = nodeById.get(pid);
      if (!prereqNode) continue;
      // Avoid mislabeling a known depth-2 ancestor as depth-1 when edges exist;
      // check if this pid is actually a prerequisite of one of our direct prerequisites.
      const isOfDirect = Array.from(directMap.values()).some((dp) =>
        (kg.edges || []).some(
          (e) =>
            (e.from === pid && e.to === dp.node.id && e.relationType === 'PREREQUISITE_OF') ||
            (e.from === dp.node.id && e.to === pid && e.relationType === 'DEPENDS_ON')
        )
      );
      if (isOfDirect) continue;
      visited.add(pid);
      registerPrereq({
        prereqNode,
        depth: 1,
        forLabel: primaryLabel,
        relationType: 'PREREQUISITE_OF',
        extractionMethod: prereqNode.extractionMethod,
      });
    }
  }

  // Depth 2: immediate prerequisites of each direct prerequisite (kept collapsed by default)
  const directList = Array.from(directMap.values());
  for (const dp of directList) {
    for (const edge of kg.edges || []) {
      let grandId: string | null = null;
      if (edge.to === dp.node.id && edge.relationType === 'PREREQUISITE_OF') {
        grandId = edge.from;
      } else if (edge.from === dp.node.id && edge.relationType === 'DEPENDS_ON') {
        grandId = edge.to;
      }
      if (!grandId || visited.has(grandId)) continue;
      const grandNode = nodeById.get(grandId);
      if (!grandNode) continue;
      visited.add(grandId);
      registerPrereq({
        prereqNode: grandNode,
        depth: 2,
        forLabel: primaryLabel || dp.node.label,
        viaLabel: dp.node.label,
        relationType: edge.relationType,
        extractionMethod: edge.extractionMethod,
        edgeDescription: edge.description,
      });
    }
  }

  const sortPrereqs = (a: MappedPrerequisiteInfo, b: MappedPrerequisiteInfo) => {
    const aDirectMethod = a.extractionMethod === 'direct' ? 0 : 1;
    const bDirectMethod = b.extractionMethod === 'direct' ? 0 : 1;
    if (aDirectMethod !== bDirectMethod) return aDirectMethod - bDirectMethod;
    const aHasSec = typeof a.relatedSectionIndex === 'number' ? 0 : 1;
    const bHasSec = typeof b.relatedSectionIndex === 'number' ? 0 : 1;
    if (aHasSec !== bHasSec) return aHasSec - bHasSec;
    return b.node.confidence - a.node.confidence;
  };

  return {
    directPrerequisites: Array.from(directMap.values()).sort(sortPrereqs).slice(0, 4),
    deeperPrerequisites: Array.from(deeperMap.values()).sort(sortPrereqs).slice(0, 4),
  };
}

function collectConceptRelationships(
  kg: KnowledgeGraphData,
  targetNodes: KnowledgeNode[]
): ConceptRelationshipItem[] {
  if (targetNodes.length === 0) return [];
  const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
  const targetIdSet = new Set(targetNodes.map((n) => n.id));
  const seen = new Set<string>();
  const items: ConceptRelationshipItem[] = [];

  for (const edge of kg.edges || []) {
    // Skip pure prerequisite edges when they are already highlighted in Section C, unless connecting two target nodes
    const isPrereqEdge =
      edge.relationType === 'PREREQUISITE_OF' || edge.relationType === 'DEPENDS_ON';
    const fromIn = targetIdSet.has(edge.from);
    const toIn = targetIdSet.has(edge.to);
    if (!fromIn && !toIn) continue;
    if (isPrereqEdge && !(fromIn && toIn)) continue;

    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) continue;

    const key = `${edge.from}|${edge.relationType}|${edge.to}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const meta = RELATIONSHIP_LABELS[edge.relationType] || {
      id: edge.relationType,
      en: edge.relationType,
      symbol: '↔',
    };

    items.push({
      edgeId: edge.id,
      fromId: fromNode.id,
      fromLabel: fromNode.label,
      toId: toNode.id,
      toLabel: toNode.label,
      relationType: edge.relationType,
      relationLabelId: meta.id,
      relationLabelEn: meta.en,
      symbol: meta.symbol,
      direction: fromIn ? 'outgoing' : 'incoming',
      extractionMethod: edge.extractionMethod,
      description: edge.description,
    });
  }

  return items
    .sort((a, b) => {
      const aDirect = a.extractionMethod === 'direct' ? 0 : 1;
      const bDirect = b.extractionMethod === 'direct' ? 0 : 1;
      return aDirect - bDirect;
    })
    .slice(0, 6);
}

/**
 * Resolves the complete, honest, provenance-aware P1 learning recovery context for a question.
 *
 * Reuses existing P0 engines (`resolveQuestionConceptMapping`, `verifyEvidenceItemAgainstMaterials`,
 * `resolveSourceGrounding`) without inventing sections, fabricating pages, or upgrading inferred links.
 */
export function resolveQuestionLearningContext(
  studySet: StudySet,
  question: QuestionItem
): ResolvedQuestionLearningContext {
  const kg = studySet.knowledgeGraph || null;
  const sections = Array.isArray(studySet.studyGuide?.sections) ? studySet.studyGuide!.sections : [];
  const hasStudyGuide = sections.length > 0;
  const materials = Array.isArray(studySet.materials) ? studySet.materials : [];
  const materialById = new Map(materials.map((m) => [m.id, m]));
  const nodeById = new Map((kg?.nodes || []).map((n) => [n.id, n]));

  // Partition explicit relatedSectionIndices into valid vs rejected (never trust OOB/invalid indices)
  const validExplicitSectionIndices: number[] = [];
  const rejectedSectionIndices: number[] = [];
  const seenSecRaw = new Set<number>();
  for (const rawIdx of question.relatedSectionIndices || []) {
    const valid = resolveStudyGuideFocus(sections, rawIdx);
    if (valid !== null) {
      if (!seenSecRaw.has(valid)) {
        seenSecRaw.add(valid);
        validExplicitSectionIndices.push(valid);
      }
    } else if (typeof rawIdx === 'number') {
      rejectedSectionIndices.push(rawIdx);
    }
  }

  // 1. Resolve canonical concepts while strictly preserving provenance (never upgrade resolved/inferred to explicit)
  let mappingStatus: ConceptMappingConfidence = 'unmapped';
  let mappingConfidence = 0;
  let mappingSource: ConceptMappingSource = 'none';
  let isAmbiguous = false;
  let matchedNodes: KnowledgeNode[] = [];
  let candidateConcepts: KnowledgeNode[] = [];

  if (kg && Array.isArray(kg.nodes) && kg.nodes.length > 0) {
    const rawExplicitIds = Array.isArray(question.targetConceptIds)
      ? question.targetConceptIds.map((id) => String(id || '').trim()).filter(Boolean)
      : [];
    const validExistingNodes = rawExplicitIds
      .map((id) => nodeById.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));

    const isExplicitDrillOrCanonical =
      question.conceptMappingSource === 'canonical_id' ||
      question.conceptMappingSource === 'mindmap_drill' ||
      question.conceptMappingSource === 'contextual_drill';

    if (validExistingNodes.length > 0 && question.conceptMappingStatus === 'explicit') {
      matchedNodes = Array.from(new Map(validExistingNodes.map((n) => [n.id, n])).values());
      mappingStatus = 'explicit';
      mappingConfidence = question.conceptMappingConfidence ?? 1;
      mappingSource =
        question.conceptMappingSource && question.conceptMappingSource !== 'none'
          ? question.conceptMappingSource
          : 'canonical_id';
    } else if (validExistingNodes.length > 0 && question.conceptMappingStatus === 'resolved') {
      matchedNodes = Array.from(new Map(validExistingNodes.map((n) => [n.id, n])).values());
      mappingStatus = 'resolved';
      mappingConfidence = question.conceptMappingConfidence ?? 0.88;
      mappingSource =
        question.conceptMappingSource && question.conceptMappingSource !== 'none'
          ? question.conceptMappingSource
          : 'post_gen_reconciliation';
    } else if (validExistingNodes.length > 0 && question.conceptMappingStatus === 'inferred') {
      // Keep inferred provenance intact; never silently upgrade to explicit!
      matchedNodes = Array.from(new Map(validExistingNodes.map((n) => [n.id, n])).values());
      mappingStatus = 'inferred';
      mappingConfidence = question.conceptMappingConfidence ?? 0.72;
      mappingSource =
        question.conceptMappingSource && question.conceptMappingSource !== 'none'
          ? question.conceptMappingSource
          : 'lexical_heuristic';
    } else if (
      validExistingNodes.length > 0 &&
      (!question.conceptMappingStatus || isExplicitDrillOrCanonical)
    ) {
      matchedNodes = Array.from(new Map(validExistingNodes.map((n) => [n.id, n])).values());
      mappingStatus = 'explicit';
      mappingConfidence = question.conceptMappingConfidence ?? 1;
      mappingSource =
        question.conceptMappingSource && question.conceptMappingSource !== 'none'
          ? question.conceptMappingSource
          : 'canonical_id';
    } else {
      // Delegate to P0 precision-gated resolver (only uses valid section indices for section-binding)
      const safeQuestionForResolver: Partial<QuestionItem> = {
        ...question,
        relatedSectionIndices: validExplicitSectionIndices.length > 0 ? validExplicitSectionIndices : undefined,
      };
      const resolution = resolveQuestionConceptMapping(safeQuestionForResolver, kg, studySet);
      matchedNodes = resolution.matchedNodes;
      mappingStatus = resolution.conceptMappingStatus;
      mappingConfidence = resolution.conceptMappingConfidence;
      mappingSource = resolution.conceptMappingSource;
      isAmbiguous = resolution.isAmbiguous;
      if (resolution.candidateConceptIds?.length) {
        candidateConcepts = resolution.candidateConceptIds
          .map((id) => nodeById.get(id))
          .filter((n): n is KnowledgeNode => Boolean(n));
      }
    }

    if (matchedNodes.length === 0 && candidateConcepts.length === 0 && question.candidateConceptIds?.length) {
      candidateConcepts = question.candidateConceptIds
        .map((id) => nodeById.get(id))
        .filter((n): n is KnowledgeNode => Boolean(n));
    }
  }

  const mappedConcepts: MappedConceptInfo[] = matchedNodes.map((node, idx) => ({
    node,
    role: idx === 0 ? 'primary' : 'secondary',
    status: mappingStatus,
    confidence: mappingConfidence,
    source: mappingSource,
    masteryScore: node.masteryScore,
  }));
  const primaryConcept = mappedConcepts[0] || null;
  const additionalConcepts = mappedConcepts.slice(1);

  // 2. Collect & deterministically verify supporting evidence (never trust AI verified=true blindly)
  const evidenceById = new Map((kg?.evidence || []).map((e) => [e.id, e]));
  const orderedEvidenceIds = Array.from(
    new Set([
      ...(question.evidenceIds || []),
      ...matchedNodes.flatMap((n) => n.evidenceIds || []),
    ])
  ).filter((eid) => evidenceById.has(eid));

  const evidenceItems: ResolvedEvidenceItem[] = orderedEvidenceIds.map((eid) => {
    const ev = evidenceById.get(eid)!;
    const check = verifyEvidenceItemAgainstMaterials(ev, materials);
    const matTitle =
      (ev.sourceMaterialId ? materialById.get(ev.sourceMaterialId)?.title : undefined) ||
      ev.sourceMaterialTitle;
    return {
      evidence: ev,
      verificationStatus: check.verificationStatus,
      verified: check.verified,
      evidenceRole: check.evidenceRole,
      verifiedAgainstPage: check.stripSourcePageNumber ? undefined : check.verifiedAgainstPage,
      verificationNote: check.verificationNote,
      materialTitle: matTitle,
    };
  });

  // Sort verified evidence first, inferred/unverified/unresolved after
  const statusRank: Record<EvidenceVerificationStatus, number> = {
    verified: 0,
    unverified: 1,
    inferred: 2,
    generated: 3,
    unresolved: 4,
  };
  evidenceItems.sort(
    (a, b) => statusRank[a.verificationStatus] - statusRank[b.verificationStatus]
  );

  // 3. Collect prerequisites (depth 1 direct, depth 2 deeper) & KG relationships
  const { directPrerequisites, deeperPrerequisites } =
    kg && matchedNodes.length > 0
      ? collectPrerequisitesForConcepts(kg, matchedNodes, question.prerequisiteConceptIds, sections)
      : { directPrerequisites: [], deeperPrerequisites: [] };

  const relationships =
    kg && matchedNodes.length > 0 ? collectConceptRelationships(kg, matchedNodes) : [];

  // 4. Resolve source grounding by reusing P0's `resolveSourceGrounding`
  // Only seed missing page/excerpt from deterministically VERIFIED evidence that is
  // either directly attached to the question or tied to an EXPLICIT concept mapping
  // (never let an inferred/resolved mapping upgrade an unpaged question into explicit_page_verified).
  const directQuestionEvIds = new Set(question.evidenceIds || []);
  const bestVerifiedEvidence = evidenceItems.find(
    (item) =>
      item.verified &&
      item.verificationStatus === 'verified' &&
      (directQuestionEvIds.has(item.evidence.id) || mappingStatus === 'explicit')
  );
  const seedMaterialId =
    (question.sourceMaterialId && materialById.has(question.sourceMaterialId)
      ? question.sourceMaterialId
      : undefined) ??
    (bestVerifiedEvidence?.evidence.sourceMaterialId &&
    materialById.has(bestVerifiedEvidence.evidence.sourceMaterialId)
      ? bestVerifiedEvidence.evidence.sourceMaterialId
      : undefined);

  const seedPageNumber =
    typeof question.sourcePageNumber === 'number' &&
    Number.isFinite(question.sourcePageNumber) &&
    question.sourcePageNumber >= 1
      ? Math.round(question.sourcePageNumber)
      : bestVerifiedEvidence?.verifiedAgainstPage;

  const seedExcerpt =
    (question.sourceExcerpt || '').trim() ||
    (bestVerifiedEvidence?.evidence.quotedText || bestVerifiedEvidence?.evidence.sourceExcerpt || '').trim() ||
    undefined;

  const baseGroundingReq: GroundingRequest = {
    title: (question.question || primaryConcept?.node.label || studySet.title).slice(0, 80),
    queryText: question.question || primaryConcept?.node.label || '',
    sourceMaterialId: seedMaterialId,
    sourcePageNumber: seedPageNumber,
    sourceExcerpt: seedExcerpt,
    keywords: Array.from(
      new Set([
        ...(primaryConcept ? [primaryConcept.node.label, ...(primaryConcept.node.keywords || []).slice(0, 3)] : []),
        ...(question.coveredChecklistLabels || []),
        ...extractGroundingKeywords(question.question || '', 6),
      ])
    ).slice(0, 10),
    conceptId: primaryConcept?.node.id,
    conceptLabel: primaryConcept?.node.label,
    conceptMappingStatus: mappingStatus,
    targetConceptIds: matchedNodes.length > 0 ? matchedNodes.map((n) => n.id) : undefined,
    evidenceIds: orderedEvidenceIds.length > 0 ? orderedEvidenceIds : undefined,
    prerequisiteLabels:
      directPrerequisites.length > 0 ? directPrerequisites.map((p) => p.node.label) : undefined,
  };

  const sourceGrounding = resolveSourceGrounding(studySet, baseGroundingReq);
  const verifiedPassageExcerpt =
    sourceGrounding.groundingTier === 'explicit_page_verified' ||
    sourceGrounding.groundingTier === 'excerpt_page_matched'
      ? sourceGrounding.excerpt
      : seedExcerpt;

  // 5. Map Study Guide sections strictly using canonical/explicit relationships & bounds validation
  const conceptProvenance: SectionMatchProvenance =
    mappingStatus === 'explicit'
      ? 'explicit'
      : mappingStatus === 'resolved'
      ? 'resolved'
      : 'inferred';

  interface SectionAccum {
    sectionIndex: number;
    score: number;
    matchReason: StudyGuideSectionMatchReason;
    matchProvenance: SectionMatchProvenance;
    matchedConceptIds: Set<string>;
    matchedConceptLabels: Set<string>;
    matchedEvidenceIds: Set<string>;
  }
  const sectionMap = new Map<number, SectionAccum>();
  const upsertSection = (
    idx: number,
    score: number,
    reason: StudyGuideSectionMatchReason,
    provenance: SectionMatchProvenance,
    meta?: { concept?: KnowledgeNode; evidenceId?: string }
  ) => {
    const existing = sectionMap.get(idx);
    if (!existing) {
      sectionMap.set(idx, {
        sectionIndex: idx,
        score,
        matchReason: reason,
        matchProvenance: provenance,
        matchedConceptIds: new Set(meta?.concept ? [meta.concept.id] : []),
        matchedConceptLabels: new Set(meta?.concept ? [meta.concept.label] : []),
        matchedEvidenceIds: new Set(meta?.evidenceId ? [meta.evidenceId] : []),
      });
      return;
    }
    if (meta?.concept) {
      existing.matchedConceptIds.add(meta.concept.id);
      existing.matchedConceptLabels.add(meta.concept.label);
    }
    if (meta?.evidenceId) {
      existing.matchedEvidenceIds.add(meta.evidenceId);
    }
    if (score > existing.score) {
      existing.score = score;
      existing.matchReason = reason;
      existing.matchProvenance = provenance;
    } else {
      // Small corroboration boost without jumping priority tiers wildly
      existing.score = Math.min(115, existing.score + 2);
    }
  };

  if (hasStudyGuide) {
    // Priority 1: Explicit targetConceptIds -> node.relatedStudyGuideSectionIndex & section.conceptIds
    if (primaryConcept && mappingStatus === 'explicit') {
      const nodeSec = resolveStudyGuideFocus(sections, primaryConcept.node.relatedStudyGuideSectionIndex);
      if (nodeSec !== null) {
        upsertSection(nodeSec, 100, 'node_section_link', 'explicit', { concept: primaryConcept.node });
      }
      sections.forEach((sec, idx) => {
        if (sec.conceptIds?.includes(primaryConcept.node.id)) {
          upsertSection(idx, 96, 'concept_id_match', 'explicit', { concept: primaryConcept.node });
        }
      });
    }

    // Priority 2: Explicit valid question.relatedSectionIndices
    validExplicitSectionIndices.forEach((idx, order) => {
      upsertSection(idx, order === 0 ? 90 : 85, 'explicit_section_index', 'explicit');
    });

    // Priority 3: Resolved / inferred primary concept + all additional concepts against section.conceptIds & node link
    for (const cInfo of mappedConcepts) {
      const isPrimary = cInfo.role === 'primary';
      const baseNodeScore = isPrimary
        ? mappingStatus === 'resolved'
          ? 84
          : mappingStatus === 'inferred'
          ? 74
          : 100
        : mappingStatus === 'explicit'
        ? 80
        : mappingStatus === 'resolved'
        ? 75
        : 66;
      const baseSecScore = baseNodeScore - 3;

      const nodeSec = resolveStudyGuideFocus(sections, cInfo.node.relatedStudyGuideSectionIndex);
      if (nodeSec !== null) {
        upsertSection(nodeSec, baseNodeScore, 'node_section_link', conceptProvenance, {
          concept: cInfo.node,
        });
      }
      sections.forEach((sec, idx) => {
        if (sec.conceptIds?.includes(cInfo.node.id)) {
          upsertSection(idx, baseSecScore, 'concept_id_match', conceptProvenance, {
            concept: cInfo.node,
          });
        }
      });
    }

    // Priority 4: Evidence ID overlap (question.evidenceIds prioritized slightly over node-only evidence)
    const questionEvSet = new Set(question.evidenceIds || []);
    if (orderedEvidenceIds.length > 0) {
      const allEvSet = new Set(orderedEvidenceIds);
      sections.forEach((sec, idx) => {
        for (const eid of sec.evidenceIds || []) {
          if (!allEvSet.has(eid)) continue;
          const isDirectQuestionEv = questionEvSet.has(eid);
          upsertSection(idx, isDirectQuestionEv ? 64 : 58, 'evidence_id_match', 'resolved', {
            evidenceId: eid,
          });
        }
      });
    }
  }

  const rankedSections: MappedStudyGuideSection[] = Array.from(sectionMap.values())
    .sort((a, b) => b.score - a.score || a.sectionIndex - b.sectionIndex)
    .map((acc) => {
      const section = sections[acc.sectionIndex];
      const passageInfo = findRelevantSectionPassage(
        section,
        question,
        primaryConcept?.node.label,
        verifiedPassageExcerpt
      );
      return {
        sectionIndex: acc.sectionIndex,
        section,
        matchReason: acc.matchReason,
        matchProvenance: acc.matchProvenance,
        matchedConceptIds: Array.from(acc.matchedConceptIds),
        matchedConceptLabels: Array.from(acc.matchedConceptLabels),
        matchedEvidenceIds: Array.from(acc.matchedEvidenceIds),
        score: acc.score,
        highlightedPassage: passageInfo.passage,
        passageMatchKind: passageInfo.kind,
        isConceptualOnly: passageInfo.isConceptualOnly,
      };
    });

  const primarySection = rankedSections[0] || null;
  const alternativeSections = rankedSections.slice(1, 5);

  const groundingRequest: GroundingRequest = {
    ...baseGroundingReq,
    relatedSectionIndex: primarySection?.sectionIndex,
  };

  // Determine first prerequisite that actually has a navigable Study Guide section
  const primaryPrerequisiteToStudy =
    [...directPrerequisites, ...deeperPrerequisites].find(
      (p) => typeof p.relatedSectionIndex === 'number'
    ) || null;

  const hasReliableSource =
    sourceGrounding.groundingTier !== 'unresolved' && sourceGrounding.material !== null;

  let condition: LearningRecoveryCondition;
  if (primarySection) {
    condition = 'mapped_with_section';
  } else if (primaryConcept && !hasStudyGuide) {
    condition = 'mapped_no_guide';
  } else if (primaryPrerequisiteToStudy) {
    condition = 'mapped_prereq_only';
  } else if (primaryConcept) {
    condition = 'mapped_no_section';
  } else if (hasReliableSource) {
    condition = 'unmapped_with_source';
  } else {
    condition = 'unmapped_no_mapping';
  }

  return {
    questionId: question.id,
    studySetId: studySet.id,
    mappingStatus,
    mappingConfidence,
    mappingSource,
    isAmbiguous,
    primaryConcept,
    additionalConcepts,
    candidateConcepts,
    relationships,
    hasStudyGuide,
    primarySection,
    alternativeSections,
    rejectedSectionIndices,
    directPrerequisites,
    deeperPrerequisites,
    evidenceItems,
    sourceGrounding,
    groundingRequest,
    actions: {
      canOpenStudyGuide: primarySection !== null,
      canGenerateStudyGuide: !hasStudyGuide && (primaryConcept !== null || materials.length > 0),
      canOpenPrimaryPrerequisite: primaryPrerequisiteToStudy !== null,
      primaryPrerequisiteToStudy,
      canDrillPrimaryConcept: primaryConcept !== null,
      canOpenSourceGrounding: materials.length > 0,
    },
    condition,
  };
}

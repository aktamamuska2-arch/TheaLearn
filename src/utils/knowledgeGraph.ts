import {
  CanonicalSourceSegment,
  ConceptMasteryRecord,
  CrossArtifactConsistencyAudit,
  EvidenceRole,
  EvidenceVerificationStatus,
  ExtractionMethod,
  KnowledgeAuditOverallStatus,
  KnowledgeEdge,
  KnowledgeEntityType,
  KnowledgeEvidence,
  KnowledgeGraphCoverageAudit,
  KnowledgeGraphData,
  KnowledgeGraphOutline,
  KnowledgeGraphReadiness,
  KnowledgeLayer,
  KnowledgeMasteryEvent,
  KnowledgeNode,
  KnowledgeRelationshipType,
  MaterialItem,
  MindMapData,
  MindMapEdge,
  MindMapNode,
  ProcessingManifest,
  QuestionItem,
  RootPrerequisiteGap,
  StudyGuideSection,
  StudyLanguage,
  StudySet,
  SubjectFocus,
} from '../types';
import type { DocumentChapterOutline } from './documentHierarchy';
import {
  getKnownMaterialPageBounds,
  verifyEvidenceItemAgainstMaterials,
} from './evidenceVerification';
import { buildProcessingManifest } from './sourceSegmentation';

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
  'EXAMPLE_OF',
  'SPECIAL_CASE_OF',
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
  EXAMPLE_OF: { id: 'contoh dari', en: 'example of', symbol: '◈' },
  SPECIAL_CASE_OF: { id: 'kasus khusus dari', en: 'special case of', symbol: '⊑' },
};

export const KG_SCHEMA_VERSION = 2;
export const KG_PIPELINE_VERSION = 'pipe_v2';

/**
 * Fast, synchronous, deterministic 64-bit FNV-1a content hash (hex).
 * Avoids circular imports with storage.ts and detects even single-character edits.
 */
function hashStringFnv64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Computes a deterministic source fingerprint covering full material contents,
 * all scanned pageNotes (`rawText`, `aiSummaryNote`, `scribbleTranscript`, `extractionMode`),
 * subject focus/language metadata, schema version, and extraction pipeline version.
 */
export function computeCanonicalMaterialFingerprint(
  studySet: Pick<StudySet, 'title' | 'promptTopic' | 'materials'> &
    Partial<Pick<StudySet, 'subjectFocus' | 'language' | 'explanationLanguage'>>
): string {
  const matSig = (studySet.materials || [])
    .map((m) => {
      const content = m.content || '';
      const contentHash = hashStringFnv64(content);
      const sortedNotes = Array.isArray(m.pageNotes)
        ? [...m.pageNotes].sort((a, b) => (a.pageNumber || 0) - (b.pageNumber || 0))
        : [];
      const pageNotesPayload = sortedNotes
        .map(
          (pn) =>
            `${pn.pageNumber}:${pn.extractionMode || ''}:${pn.rawText || ''}::${pn.aiSummaryNote || ''}::${pn.scribbleTranscript || ''}`
        )
        .join('||');
      const pageNotesHash = sortedNotes.length > 0 ? hashStringFnv64(pageNotesPayload) : '0';
      return `${m.id}:${m.sourceType || 'text'}:${content.length}:${sortedNotes.length}:${pageNotesHash}:${contentHash}:${hashStringFnv64(m.title || '')}`;
    })
    .join('|');
  const headerHash = hashStringFnv64(
    `${(studySet.title || '').trim()}::${(studySet.promptTopic || '').trim()}::${studySet.subjectFocus || 'general'}::${studySet.language || 'id'}::${studySet.explanationLanguage || 'auto'}`
  );
  return `kg_v${KG_SCHEMA_VERSION}::${KG_PIPELINE_VERSION}::${headerHash}::${matSig}`;
}

/**
 * Evaluates canonical Knowledge Graph readiness across orthogonal dimensions:
 * freshness, structural validity, completeness, and deterministic evidence verification.
 */
export function evaluateKnowledgeGraphReadiness(
  kg: KnowledgeGraphData | null | undefined,
  studySet: Pick<StudySet, 'title' | 'promptTopic' | 'materials'> &
    Partial<Pick<StudySet, 'subjectFocus' | 'language' | 'explanationLanguage'>>
): KnowledgeGraphReadiness {
  const reasons: string[] = [];
  if (!kg || !Array.isArray(kg.nodes) || kg.nodes.length === 0) {
    return {
      freshnessStatus: 'missing',
      structuralStatus: 'missing',
      completenessStatus: 'missing',
      evidenceStatus: 'missing',
      readinessStatus: 'not_ready',
      canReuseForGeneration: false,
      canClaimComplete: false,
      needsRetrySegments: false,
      reasons: ['Knowledge Graph belum dibuat.'],
    };
  }

  const liveFingerprint = computeCanonicalMaterialFingerprint(studySet);
  const freshnessStatus: KnowledgeGraphReadiness['freshnessStatus'] =
    !kg.sourceFingerprint || kg.sourceFingerprint !== liveFingerprint ? 'stale' : 'fresh';
  if (freshnessStatus === 'stale') {
    reasons.push('Sidik jari materi atau preferensi studi telah berubah sejak graf terakhir dibuat.');
  }

  const nodeIds = new Set(kg.nodes.map((n) => n.id));
  const hasRoot = Boolean(kg.rootNodeId && nodeIds.has(kg.rootNodeId));
  const hasValidNodeCount = kg.nodes.length >= 3;
  const hasStructuralErrors = Boolean(
    kg.coverageAudit?.structuralErrors && kg.coverageAudit.structuralErrors.length > 0
  );
  const structuralStatus: KnowledgeGraphReadiness['structuralStatus'] =
    hasRoot && hasValidNodeCount && !hasStructuralErrors && kg.schemaVersion === KG_SCHEMA_VERSION
      ? 'valid'
      : 'invalid';
  if (structuralStatus === 'invalid') {
    reasons.push('Struktur Knowledge Graph belum memenuhi validitas minimal atau masih skema lama.');
  }

  const manifest = kg.processingManifest;
  const hasFailedSegments = Boolean(
    manifest && (manifest.isPartial || manifest.failedSegments > 0 || manifest.failedSegmentIndices.length > 0)
  );
  let completenessStatus: KnowledgeGraphReadiness['completenessStatus'];
  if (kg.isLocalFallback || kg.pipelineStage === 'fallback') {
    completenessStatus = 'fallback';
    reasons.push('Graf saat ini merupakan fallback lokal sintetis sebelum ekstraksi penuh selesai.');
  } else if (hasFailedSegments || (kg.coverageAudit?.unresolvedChunksCount || 0) > 0) {
    completenessStatus = 'partial';
    reasons.push(
      manifest
        ? `Cakupan parsial: ${manifest.succeededSegments}/${manifest.totalSegments} segmen sumber berhasil diproses.`
        : 'Sebagian segmen materi belum berhasil diekstrak ke graf.'
    );
  } else {
    completenessStatus = 'complete';
  }

  const evList = Array.isArray(kg.evidence) ? kg.evidence : [];
  let evidenceStatus: KnowledgeGraphReadiness['evidenceStatus'];
  if (evList.length === 0) {
    evidenceStatus = 'missing';
  } else {
    const verifiedCount = evList.filter(
      (ev) => ev.verified === true || ev.verificationStatus === 'verified'
    ).length;
    if (verifiedCount === evList.length) {
      evidenceStatus = 'verified';
    } else if (verifiedCount > 0) {
      evidenceStatus = 'partially_verified';
    } else {
      evidenceStatus = 'unverified';
    }
  }

  let readinessStatus: KnowledgeGraphReadiness['readinessStatus'];
  if (structuralStatus === 'invalid') {
    readinessStatus = 'not_ready';
  } else if (completenessStatus === 'fallback') {
    readinessStatus = 'fallback_only';
  } else if (freshnessStatus === 'stale') {
    readinessStatus = 'stale';
  } else if (completenessStatus === 'partial') {
    readinessStatus = 'usable_partial';
  } else {
    readinessStatus = 'ready';
  }

  const canReuseForGeneration =
    readinessStatus === 'ready' || readinessStatus === 'usable_partial';
  const canClaimComplete =
    readinessStatus === 'ready' &&
    freshnessStatus === 'fresh' &&
    completenessStatus === 'complete';

  return {
    freshnessStatus,
    structuralStatus,
    completenessStatus,
    evidenceStatus,
    readinessStatus,
    canReuseForGeneration,
    canClaimComplete,
    needsRetrySegments: Boolean(
      manifest?.isPartial && (manifest.failedSegmentIndices?.length || 0) > 0
    ),
    reasons,
  };
}

export function shouldSkipAutomaticKnowledgeGraphRegen(
  kg: KnowledgeGraphData | null | undefined,
  studySet: Pick<StudySet, 'title' | 'promptTopic' | 'materials'> &
    Partial<Pick<StudySet, 'subjectFocus' | 'language' | 'explanationLanguage'>>,
  fallbackCooldownUntil?: number
): boolean {
  const readiness = evaluateKnowledgeGraphReadiness(kg, studySet);
  if (readiness.readinessStatus === 'ready') return true;
  // Do not enter infinite auto-retry loops when partial upstream extraction already ran on the exact same materials
  if (readiness.readinessStatus === 'usable_partial' && readiness.freshnessStatus === 'fresh') {
    return true;
  }
  if (
    readiness.readinessStatus === 'fallback_only' &&
    readiness.freshnessStatus === 'fresh' &&
    typeof fallbackCooldownUntil === 'number' &&
    Date.now() < fallbackCooldownUntil
  ) {
    return true;
  }
  return false;
}

export function isKnowledgeGraphFresh(
  kg: KnowledgeGraphData | null | undefined,
  studySet: Pick<StudySet, 'title' | 'promptTopic' | 'materials'> &
    Partial<Pick<StudySet, 'subjectFocus' | 'language' | 'explanationLanguage'>>
): boolean {
  if (!kg || !Array.isArray(kg.nodes) || kg.nodes.length < 3) return false;
  if (kg.isLocalFallback) return false;
  if (kg.schemaVersion !== KG_SCHEMA_VERSION) return false;
  if (!kg.sourceFingerprint) return false;
  return kg.sourceFingerprint === computeCanonicalMaterialFingerprint(studySet);
}

export interface ConceptIdentityDecision {
  input: string;
  outcome: 'resolved' | 'created' | 'ambiguous' | 'renamed';
  conceptId?: string;
  candidates?: string[];
  reason?: string;
}

export interface ConceptIdentityEntry {
  conceptId: string;
  id: string;
  canonicalName: string;
  aliases: string[];
  disambiguation?: string;
  domainId?: string;
  subjectId?: string;
  sourceMaterialIds: string[];
}

export class ConceptIdentityRegistry {
  private entries = new Map<string, ConceptIdentityEntry>();
  private nameIndex = new Map<string, string[]>();
  private decisions: ConceptIdentityDecision[] = [];

  constructor(initialEntries?: Array<Partial<ConceptIdentityEntry> & { canonicalName: string }>) {
    if (initialEntries) {
      for (const entry of initialEntries) {
        this.register(entry);
      }
    }
  }

  static fromGraph(graph: KnowledgeGraphData | null | undefined): ConceptIdentityRegistry {
    const reg = new ConceptIdentityRegistry();
    if (!graph || !Array.isArray(graph.nodes)) return reg;
    for (const node of graph.nodes) {
      if (!node?.id || !node?.label) continue;
      reg.register({
        conceptId: node.id,
        label: node.label,
        canonicalName: node.canonicalName || node.label,
        aliases: node.aliases || [],
        disambiguation: node.disambiguation,
        domainId: node.domainId,
        subjectId: node.subjectId,
        sourceMaterialIds:
          node.sourceMaterialIds && node.sourceMaterialIds.length > 0
            ? [...node.sourceMaterialIds]
            : node.sourceMaterialId
            ? [node.sourceMaterialId]
            : [],
      });
    }
    return reg;
  }

  static normalizeKey(name: string): string {
    return (name || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  private addIndex(normKey: string, conceptId: string) {
    if (!normKey) return;
    const existing = this.nameIndex.get(normKey);
    if (!existing) {
      this.nameIndex.set(normKey, [conceptId]);
    } else if (!existing.includes(conceptId)) {
      existing.push(conceptId);
    }
  }

  private matchesScope(entry: ConceptIdentityEntry, scope?: string): boolean {
    if (!scope) return true;
    const scopeLower = scope.toLowerCase().trim();
    if (!scopeLower) return true;
    if (entry.domainId && entry.domainId.toLowerCase() === scopeLower) return true;
    if (entry.disambiguation && entry.disambiguation.toLowerCase().includes(scopeLower)) return true;
    return false;
  }

  private hasConflictingScope(entry: ConceptIdentityEntry, scope?: string): boolean {
    if (!scope) return false;
    const scopeLower = scope.toLowerCase().trim();
    if (!scopeLower) return false;
    const entryHasScope = Boolean(entry.domainId || entry.disambiguation);
    if (!entryHasScope) return false;
    return !this.matchesScope(entry, scopeLower);
  }

  register(input: {
    label?: string;
    canonicalName?: string;
    name?: string;
    conceptId?: string;
    id?: string;
    aliases?: string[];
    disambiguation?: string;
    domainId?: string;
    subjectId?: string;
    sourceMaterialIds?: string[];
  }): ConceptIdentityEntry {
    const canonicalName = (input.canonicalName || input.label || input.name || '').trim();
    const cleanSlug = slugifyText(canonicalName) || 'concept';
    const explicitId = input.conceptId || input.id;
    const incomingScope = input.disambiguation || input.domainId;

    let conceptId = explicitId || `kg_c_${cleanSlug}`;
    if (!explicitId) {
      let counter = 2;
      while (this.entries.has(conceptId)) {
        const current = this.entries.get(conceptId)!;
        if (!this.hasConflictingScope(current, incomingScope)) {
          break;
        }
        conceptId = `kg_c_${cleanSlug}_${counter++}`;
      }
    }

    const existing = this.entries.get(conceptId);
    const mergedAliases = Array.from(
      new Set([
        ...(existing?.aliases || []),
        ...(input.aliases || []).map((a) => a.toLowerCase().trim()).filter(Boolean),
      ])
    );
    const mergedMaterials = Array.from(
      new Set([...(existing?.sourceMaterialIds || []), ...(input.sourceMaterialIds || [])])
    );

    const entry: ConceptIdentityEntry = {
      conceptId,
      id: conceptId,
      canonicalName: canonicalName || existing?.canonicalName || conceptId,
      aliases: mergedAliases,
      disambiguation: input.disambiguation ?? existing?.disambiguation,
      domainId: input.domainId ?? existing?.domainId,
      subjectId: input.subjectId ?? existing?.subjectId,
      sourceMaterialIds: mergedMaterials,
    };

    this.entries.set(conceptId, entry);

    this.addIndex(ConceptIdentityRegistry.normalizeKey(entry.canonicalName), conceptId);
    if (input.label) {
      this.addIndex(ConceptIdentityRegistry.normalizeKey(input.label), conceptId);
    }
    for (const alias of entry.aliases) {
      this.addIndex(ConceptIdentityRegistry.normalizeKey(alias), conceptId);
    }

    return entry;
  }

  rename(conceptId: string, newCanonicalName: string): ConceptIdentityEntry | null {
    const entry = this.entries.get(conceptId);
    const trimmed = newCanonicalName.trim();
    if (!entry || !trimmed) return null;
    const oldLower = entry.canonicalName.toLowerCase().trim();
    if (oldLower && oldLower !== trimmed.toLowerCase() && !entry.aliases.includes(oldLower)) {
      entry.aliases.push(oldLower);
    }
    entry.canonicalName = trimmed;
    this.addIndex(ConceptIdentityRegistry.normalizeKey(trimmed), conceptId);
    this.decisions.push({
      input: trimmed,
      outcome: 'renamed',
      conceptId,
      reason: `Preserved canonical ID while renaming from "${oldLower}" to "${trimmed}".`,
    });
    return entry;
  }

  resolveEntry(name: string, disambiguationOrDomain?: string): ConceptIdentityEntry | null {
    const norm = ConceptIdentityRegistry.normalizeKey(name);
    if (!norm) return null;
    const ids = this.nameIndex.get(norm);
    if (!ids || ids.length === 0) return null;

    if (!disambiguationOrDomain) {
      if (ids.length > 1) {
        this.decisions.push({
          input: name,
          outcome: 'ambiguous',
          candidates: [...ids],
          reason: `Multiple disambiguated concepts match "${name}" without scope.`,
        });
      }
      return this.entries.get(ids[0]) || null;
    }

    let unscopedFallback: ConceptIdentityEntry | null = null;
    for (const cid of ids) {
      const entry = this.entries.get(cid);
      if (!entry) continue;
      if (this.matchesScope(entry, disambiguationOrDomain)) {
        return entry;
      }
      if (!entry.domainId && !entry.disambiguation && !unscopedFallback) {
        unscopedFallback = entry;
      }
    }
    // Never merge into an entry that explicitly belongs to a different domain/disambiguation
    return unscopedFallback;
  }

  resolve(name: string, disambiguationOrDomain?: string): string | null {
    const entry = this.resolveEntry(name, disambiguationOrDomain);
    return entry ? entry.conceptId : null;
  }

  resolveOrCreate(
    nameOrOptions:
      | string
      | {
          label?: string;
          canonicalName?: string;
          name?: string;
          entityType?: KnowledgeEntityType;
          aliases?: string[];
          disambiguation?: string;
          domainId?: string;
          subjectId?: string;
          materialId?: string;
        },
    entityTypeArg?: KnowledgeEntityType,
    disambiguationArg?: string,
    domainIdArg?: string,
    subjectIdArg?: string,
    materialIdArg?: string
  ): { conceptId: string; id: string; isNew: boolean } {
    let name = '';
    let entityType: KnowledgeEntityType = entityTypeArg || 'concept';
    let aliases: string[] = [];
    let disambiguation = disambiguationArg;
    let domainId = domainIdArg;
    let subjectId = subjectIdArg;
    let materialId = materialIdArg;

    if (typeof nameOrOptions === 'object' && nameOrOptions !== null) {
      name = nameOrOptions.canonicalName || nameOrOptions.label || nameOrOptions.name || '';
      if (nameOrOptions.entityType) entityType = nameOrOptions.entityType;
      if (Array.isArray(nameOrOptions.aliases)) aliases = nameOrOptions.aliases;
      if (nameOrOptions.disambiguation) disambiguation = nameOrOptions.disambiguation;
      if (nameOrOptions.domainId) domainId = nameOrOptions.domainId;
      if (nameOrOptions.subjectId) subjectId = nameOrOptions.subjectId;
      if (nameOrOptions.materialId) materialId = nameOrOptions.materialId;
    } else {
      name = String(nameOrOptions || '');
    }

    const scope = disambiguation || domainId;
    let existing = this.resolveEntry(name, scope);
    if (!existing && aliases.length > 0) {
      for (const alias of aliases) {
        const hit = this.resolveEntry(alias, scope);
        if (hit) {
          existing = hit;
          break;
        }
      }
    }

    if (existing) {
      if (materialId && !existing.sourceMaterialIds.includes(materialId)) {
        existing.sourceMaterialIds.push(materialId);
      }
      if (scope && !existing.domainId && !existing.disambiguation) {
        existing.domainId = domainId;
        existing.disambiguation = disambiguation;
      }
      for (const candidateAlias of [name, ...aliases]) {
        const lower = candidateAlias.toLowerCase().trim();
        if (lower && lower !== existing.canonicalName.toLowerCase() && !existing.aliases.includes(lower)) {
          existing.aliases.push(lower);
          this.addIndex(ConceptIdentityRegistry.normalizeKey(lower), existing.conceptId);
        }
      }
      this.decisions.push({ input: name, outcome: 'resolved', conceptId: existing.conceptId });
      return { conceptId: existing.conceptId, id: existing.conceptId, isNew: false };
    }

    const cleanSlug = slugifyText(name) || 'concept';
    const prefix = entityType === 'chapter' ? 'ch' : entityType === 'section' ? 'sec' : 'c';
    const baseId = `kg_${prefix}_${cleanSlug}`;
    let candidate = baseId;
    let counter = 2;
    while (this.entries.has(candidate)) {
      candidate = `${baseId}_${counter++}`;
    }

    const reg = this.register({
      conceptId: candidate,
      canonicalName: name.trim(),
      aliases,
      disambiguation,
      domainId,
      subjectId,
      sourceMaterialIds: materialId ? [materialId] : [],
    });

    this.decisions.push({ input: name, outcome: 'created', conceptId: reg.conceptId });
    return { conceptId: reg.conceptId, id: reg.conceptId, isNew: true };
  }

  getDecisions(): ConceptIdentityDecision[] {
    return [...this.decisions];
  }

  getUnresolvedCases(): ConceptIdentityDecision[] {
    return this.decisions.filter((d) => d.outcome === 'ambiguous');
  }

  getEntry(conceptId: string): ConceptIdentityEntry | undefined {
    return this.entries.get(conceptId);
  }

  getAllEntries(): ConceptIdentityEntry[] {
    return Array.from(this.entries.values());
  }
}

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
export function validateKnowledgeGraphIntegrity(
  rawGraph: Partial<KnowledgeGraphData>,
  options?: { validMaterialIds?: string[]; materials?: MaterialItem[] }
): {
  isValid: boolean;
  graph: KnowledgeGraphData;
  warnings: string[];
  structuralErrors: string[];
  pedagogicalCyclesDetected: string[];
  provenanceAnomalies: string[];
} {
  const warnings: string[] = [];
  const structuralErrors: string[] = [];
  const provenanceAnomalies: string[] = [];
  const combinedMatIds = [
    ...(options?.validMaterialIds || []),
    ...((options?.materials || []).map((m) => m.id).filter(Boolean)),
  ];
  const validMaterialSet = combinedMatIds.length > 0 ? new Set(combinedMatIds) : null;
  const rawMaterials =
    options?.materials && options.materials.length > 0 ? options.materials : undefined;

  const nodes: KnowledgeNode[] = [];
  const nodeMap = new Map<string, KnowledgeNode>();
  const scopedLabelToIdMap = new Map<string, string>();
  const labelToIdMap = new Map<string, string>();
  const remappedRawIds = new Map<string, string>();

  const rawNodes = Array.isArray(rawGraph.nodes) ? rawGraph.nodes : [];
  for (let i = 0; i < rawNodes.length; i++) {
    const rn = rawNodes[i];
    if (!rn || typeof rn !== 'object') continue;

    const label = String(rn.label || `Concept ${i + 1}`).trim();
    if (!label) continue;

    const normKey = label.toLowerCase().replace(/[^a-z0-9]/g, '');
    const scopeKey = `${normKey}::${(rn.domainId || rn.disambiguation || '').toLowerCase().trim()}`;
    const entityType: KnowledgeEntityType = VALID_ENTITY_TYPES.includes(rn.entityType)
      ? rn.entityType
      : 'concept';

    const rawId = typeof rn.id === 'string' && rn.id.trim() ? rn.id.trim() : '';

    // Check synonymous duplicate within same graph AND same disambiguation scope
    if (scopedLabelToIdMap.has(scopeKey)) {
      const existingId = scopedLabelToIdMap.get(scopeKey)!;
      warnings.push(`Deduplicated synonymous concept "${label}" -> merged into ${existingId}`);
      if (rawId && rawId !== existingId) remappedRawIds.set(rawId, existingId);
      const existing = nodeMap.get(existingId);
      if (existing) {
        if (Array.isArray(rn.keywords)) {
          existing.keywords = Array.from(new Set([...existing.keywords, ...rn.keywords]));
        }
        if (Array.isArray(rn.aliases)) {
          existing.aliases = Array.from(
            new Set([...(existing.aliases || []), ...rn.aliases.filter((a) => typeof a === 'string')])
          );
        }
        if (Array.isArray(rn.evidenceIds)) {
          existing.evidenceIds = Array.from(new Set([...existing.evidenceIds, ...rn.evidenceIds]));
        }
        const incomingMats = Array.from(
          new Set([
            ...(Array.isArray(rn.sourceMaterialIds) ? rn.sourceMaterialIds : []),
            ...(rn.sourceMaterialId ? [rn.sourceMaterialId] : []),
          ])
        );
        if (incomingMats.length > 0) {
          existing.sourceMaterialIds = Array.from(
            new Set([...(existing.sourceMaterialIds || []), ...incomingMats])
          );
        }
        if (!existing.detailedDescription && rn.detailedDescription) {
          existing.detailedDescription = rn.detailedDescription;
        }
        if (!existing.definition && rn.definition) {
          existing.definition = rn.definition;
        }
      }
      continue;
    }

    let id = rawId;
    if (!id || nodeMap.has(id)) {
      if (rawId && nodeMap.has(rawId)) {
        structuralErrors.push(`Duplicate canonical node ID "${rawId}" reassigned.`);
      }
      id = generateKgNodeId(label, entityType);
      let suffix = 2;
      while (nodeMap.has(id)) {
        id = `${generateKgNodeId(label, entityType)}_${suffix++}`;
      }
      if (rawId && rawId !== id && !remappedRawIds.has(rawId)) {
        remappedRawIds.set(rawId, id);
      }
    }

    const layer: KnowledgeLayer =
      rn.layer === 'hierarchy' ||
      rn.layer === 'conceptual' ||
      rn.layer === 'learning_dependency' ||
      rn.layer === 'evidence'
        ? rn.layer
        : entityType === 'chapter' || entityType === 'section' || entityType === 'subsection'
        ? 'hierarchy'
        : 'conceptual';

    const stage = typeof rn.stage === 'number' && Number.isFinite(rn.stage) ? Math.max(0, rn.stage) : 0;
    const extractionMethod: ExtractionMethod =
      rn.extractionMethod === 'synthetic_fallback'
        ? 'synthetic_fallback'
        : rn.extractionMethod === 'inferred'
        ? 'inferred'
        : 'direct';

    const rawConfidence =
      typeof rn.confidence === 'number' && Number.isFinite(rn.confidence)
        ? Math.max(0, Math.min(1, rn.confidence))
        : extractionMethod === 'synthetic_fallback'
        ? 0.55
        : extractionMethod === 'inferred'
        ? 0.7
        : 0.75;
    const confidence =
      extractionMethod === 'synthetic_fallback'
        ? Math.min(0.6, rawConfidence)
        : rawConfidence;

    const verificationStatus: EvidenceVerificationStatus | undefined =
      extractionMethod === 'synthetic_fallback'
        ? 'generated'
        : rn.verificationStatus;

    const sourceMaterialId =
      typeof rn.sourceMaterialId === 'string' && rn.sourceMaterialId.trim()
        ? rn.sourceMaterialId.trim()
        : undefined;
    const sourceMaterialIds = Array.from(
      new Set([
        ...(Array.isArray(rn.sourceMaterialIds)
          ? rn.sourceMaterialIds.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
          : []),
        ...(sourceMaterialId ? [sourceMaterialId] : []),
      ])
    );

    const validNode: KnowledgeNode = {
      id,
      label,
      canonicalName:
        typeof rn.canonicalName === 'string' && rn.canonicalName.trim()
          ? rn.canonicalName.trim()
          : label,
      aliases: Array.isArray(rn.aliases)
        ? rn.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        : [],
      disambiguation:
        typeof rn.disambiguation === 'string' && rn.disambiguation.trim()
          ? rn.disambiguation.trim()
          : undefined,
      domainId:
        typeof rn.domainId === 'string' && rn.domainId.trim() ? rn.domainId.trim() : undefined,
      subjectId:
        typeof rn.subjectId === 'string' && rn.subjectId.trim() ? rn.subjectId.trim() : undefined,
      sourceMaterialIds: sourceMaterialIds.length > 0 ? sourceMaterialIds : undefined,
      definition:
        typeof rn.definition === 'string' && rn.definition.trim()
          ? rn.definition.trim()
          : undefined,
      prerequisiteConceptIds: Array.isArray(rn.prerequisiteConceptIds)
        ? rn.prerequisiteConceptIds.filter((p): p is string => typeof p === 'string')
        : undefined,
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
      sourceMaterialId,
      sourcePageNumber:
        typeof rn.sourcePageNumber === 'number' && rn.sourcePageNumber >= 1
          ? rn.sourcePageNumber
          : undefined,
      sourceExcerpt: typeof rn.sourceExcerpt === 'string' ? rn.sourceExcerpt.trim() : undefined,
      extractionMethod,
      verificationStatus,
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
    scopedLabelToIdMap.set(scopeKey, id);
    if (!labelToIdMap.has(normKey)) {
      labelToIdMap.set(normKey, id);
    }
  }

  // If no nodes extracted, build a minimal synthetic placeholder root node (never claims verified/direct)
  if (nodes.length === 0) {
    const fallbackNode: KnowledgeNode = {
      id: 'kg_root_core',
      label: rawGraph.title || 'Materi Utama',
      canonicalName: rawGraph.title || 'Materi Utama',
      aliases: [],
      layer: 'conceptual',
      entityType: 'concept',
      summary: 'Konsep dasar materi pembelajaran (placeholder sintetis)',
      stage: 0,
      keywords: ['konsep', 'fondasi'],
      evidenceIds: [],
      extractionMethod: 'synthetic_fallback',
      verificationStatus: 'generated',
      confidence: 0.4,
    };
    nodes.push(fallbackNode);
    nodeMap.set(fallbackNode.id, fallbackNode);
    warnings.push('Graf kosong — membuat simpul akar placeholder sintetis.');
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

    if (remappedRawIds.has(from)) from = remappedRawIds.get(from)!;
    if (remappedRawIds.has(to)) to = remappedRawIds.get(to)!;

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
      extractionMethod:
        re.extractionMethod === 'synthetic_fallback'
          ? 'synthetic_fallback'
          : re.extractionMethod === 'inferred'
          ? 'inferred'
          : 'direct',
      confidence:
        typeof re.confidence === 'number' && Number.isFinite(re.confidence)
          ? Math.max(0, Math.min(1, re.confidence))
          : 0.9,
    });
  }

  // Cycle detection in learning dependency edges (PREREQUISITE_OF and DEPENDS_ON)
  // Prerequisite relationships must form a Directed Acyclic Graph (DAG) for pedagogical ordering.
  const prereqAdj = new Map<string, Array<{ to: string; edge: KnowledgeEdge }>>();
  nodes.forEach((n) => prereqAdj.set(n.id, []));

  for (const edge of edges) {
    if (edge.relationType === 'PREREQUISITE_OF') {
      prereqAdj.get(edge.from)?.push({ to: edge.to, edge });
    } else if (edge.relationType === 'DEPENDS_ON') {
      // B DEPENDS_ON A means pedagogical prerequisite direction is A -> B
      prereqAdj.get(edge.to)?.push({ to: edge.from, edge });
    }
  }

  const visitedPrereq = new Set<string>();
  const recStackPrereq = new Set<string>();
  const pedagogicalCyclesDetected: string[] = [];

  function detectAndBreakPrereqCycles(nodeId: string): void {
    visitedPrereq.add(nodeId);
    recStackPrereq.add(nodeId);

    const neighbors = prereqAdj.get(nodeId) || [];
    for (const { to, edge } of neighbors) {
      if (!visitedPrereq.has(to)) {
        detectAndBreakPrereqCycles(to);
      } else if (recStackPrereq.has(to)) {
        const msg = `Siklus prasyarat pedagogis terdeteksi: "${edge.from}" -> "${edge.to}". Memutus siklus dan mendemosi relasi menjadi RELATED_TO (lapisan konseptual).`;
        pedagogicalCyclesDetected.push(msg);
        warnings.push(msg);
        edge.relationType = 'RELATED_TO';
        edge.layer = 'conceptual';
        edge.pedagogicalWeight = 3;
        edge.label = RELATIONSHIP_LABELS['RELATED_TO'].id;
      }
    }
    recStackPrereq.delete(nodeId);
  }

  for (const node of nodes) {
    if (!visitedPrereq.has(node.id)) {
      detectAndBreakPrereqCycles(node.id);
    }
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

    const evMethod: ExtractionMethod =
      ev.extractionMethod === 'synthetic_fallback'
        ? 'synthetic_fallback'
        : ev.extractionMethod === 'inferred'
        ? 'inferred'
        : 'direct';

    const hasSourceAnchor = Boolean(
      (typeof ev.sourceExcerpt === 'string' && ev.sourceExcerpt.trim().length > 0) ||
        (typeof ev.quotedText === 'string' && ev.quotedText.trim().length > 0) ||
        (typeof ev.sourcePageNumber === 'number' &&
          Number.isFinite(ev.sourcePageNumber) &&
          ev.sourcePageNumber >= 1) ||
        (typeof ev.sourceBlockId === 'string' && ev.sourceBlockId.trim().length > 0)
    );

    const hasInvalidSourceMaterial = Boolean(
      validMaterialSet && ev.sourceMaterialId && !validMaterialSet.has(ev.sourceMaterialId)
    );
    if (hasInvalidSourceMaterial) {
      provenanceAnomalies.push(
        `Bukti "${evId}" merujuk sourceMaterialId tidak dikenal: "${ev.sourceMaterialId}".`
      );
    }

    let sourcePageNumber: number | undefined =
      evMethod === 'synthetic_fallback'
        ? undefined
        : typeof ev.sourcePageNumber === 'number' &&
          Number.isFinite(ev.sourcePageNumber) &&
          ev.sourcePageNumber >= 1
        ? ev.sourcePageNumber
        : undefined;

    let verificationStatus: EvidenceVerificationStatus;
    let verified: boolean;
    let evidenceRole: EvidenceRole;
    let verificationMethod: NonNullable<KnowledgeEvidence['verificationMethod']>;
    let verifiedAgainstPage: number | undefined = ev.verifiedAgainstPage;
    let verificationNote: string | undefined = ev.verificationNote;
    let confidenceCap: number | undefined;

    if (rawMaterials) {
      const det = verifyEvidenceItemAgainstMaterials(
        {
          ...ev,
          extractionMethod: evMethod,
          sourcePageNumber,
        },
        rawMaterials
      );
      verificationStatus = det.verificationStatus;
      verified = det.verified;
      evidenceRole = det.evidenceRole;
      verificationMethod = det.verificationMethod;
      verifiedAgainstPage = det.verifiedAgainstPage;
      verificationNote = det.verificationNote;
      confidenceCap = det.confidenceCap;
      if (det.stripSourcePageNumber) {
        sourcePageNumber = undefined;
      }
      if (det.verificationStatus === 'unresolved' && det.verificationNote) {
        provenanceAnomalies.push(`Bukti "${evId}": ${det.verificationNote}`);
      }
    } else if (evMethod === 'synthetic_fallback') {
      verificationStatus = 'generated';
      verified = false;
      evidenceRole = 'synthetic_summary';
      verificationMethod = 'synthetic';
      confidenceCap = 0.6;
    } else if (hasInvalidSourceMaterial) {
      verificationStatus = 'unresolved';
      verified = false;
      evidenceRole = 'unresolved';
      verificationMethod = 'deterministic_page_mismatch';
      confidenceCap = 0.45;
    } else if (evMethod === 'inferred') {
      verificationStatus = ev.verificationStatus === 'unresolved' ? 'unresolved' : 'inferred';
      verified = false;
      evidenceRole = 'inferred_claim';
      verificationMethod = 'unverified_model_claim';
      confidenceCap = 0.8;
    } else if (
      ev.verificationMethod === 'deterministic_text_match' &&
      ev.verified === true
    ) {
      verificationStatus = 'verified';
      verified = true;
      evidenceRole = ev.evidenceRole || 'direct_quote';
      verificationMethod = 'deterministic_text_match';
    } else {
      // Never blindly trust AI self-reported verified: true without deterministic source check
      verificationStatus = ev.verificationStatus === 'unresolved' ? 'unresolved' : 'unverified';
      verified = false;
      evidenceRole =
        ev.evidenceType === 'paraphrased_summary' ? 'paraphrase_support' : 'unresolved';
      verificationMethod = ev.verified === true ? 'unverified_model_claim' : 'none';
      if (ev.verified === true && !verificationNote) {
        verificationNote =
          'Klaim verified dari model belum diverifikasi deterministik terhadap teks materi.';
      }
    }

    const rawEvConf =
      typeof ev.confidence === 'number' && Number.isFinite(ev.confidence)
        ? Math.max(0, Math.min(1, ev.confidence))
        : verificationStatus === 'verified'
        ? 0.9
        : verificationStatus === 'inferred'
        ? 0.7
        : hasSourceAnchor
        ? 0.6
        : 0.45;
    let confidence = rawEvConf;
    if (evMethod === 'synthetic_fallback') {
      confidence = Math.min(0.6, confidence);
    } else if (evMethod === 'inferred') {
      confidence = Math.min(0.8, confidence);
    }
    if (typeof confidenceCap === 'number') {
      confidence = Math.min(confidenceCap, confidence);
    }

    evidence.push({
      id: evId,
      kind: ev.kind || 'fact',
      title: typeof ev.title === 'string' && ev.title.trim() ? ev.title.trim() : `Bukti ${i + 1}`,
      content,
      sourceMaterialId: ev.sourceMaterialId,
      sourceMaterialTitle: ev.sourceMaterialTitle,
      sourceBlockId: ev.sourceBlockId,
      sourcePageNumber,
      sourceLocation: ev.sourceLocation,
      sourceExcerpt: ev.sourceExcerpt,
      quotedText: ev.quotedText || ev.sourceExcerpt,
      evidenceType: ev.evidenceType,
      extractionMethod: evMethod,
      confidence,
      verificationStatus,
      verified,
      evidenceRole,
      verificationMethod,
      verifiedAgainstPage,
      verificationNote,
      relatedConceptIds: Array.isArray(ev.relatedConceptIds) ? ev.relatedConceptIds.filter(Boolean) : undefined,
      relatedRelationshipIds: Array.isArray(ev.relatedRelationshipIds) ? ev.relatedRelationshipIds.filter(Boolean) : undefined,
    });
  }

  // Ensure node.evidenceIds point to valid evidence items, and link unattached evidence by label/keyword/page
  for (const node of nodes) {
    const directIds = new Set(node.evidenceIds.filter((eid) => evidenceIdsSet.has(eid)));
    for (const ev of evidence) {
      if (Array.isArray(ev.relatedConceptIds) && ev.relatedConceptIds.includes(node.id)) {
        directIds.add(ev.id);
      }
    }
    node.evidenceIds = Array.from(directIds);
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

  // Clean edge evidenceIds and derive node prerequisiteConceptIds from verified DAG edges
  for (const edge of edges) {
    if (Array.isArray(edge.evidenceIds)) {
      edge.evidenceIds = edge.evidenceIds.filter((eid) => evidenceIdsSet.has(eid));
    }
  }

  for (const node of nodes) {
    const directPrereqs = edges
      .filter(
        (e) =>
          (e.to === node.id && e.relationType === 'PREREQUISITE_OF') ||
          (e.from === node.id && e.relationType === 'DEPENDS_ON')
      )
      .map((e) => (e.to === node.id ? e.from : e.to));
    node.prerequisiteConceptIds = Array.from(new Set(directPrereqs));
  }

  // Resolve rootNodeId: must exist in nodeMap, else pick lowest stage / lowest in-degree
  let rootNodeId = typeof rawGraph.rootNodeId === 'string' ? rawGraph.rootNodeId.trim() : '';
  if (remappedRawIds.has(rootNodeId)) {
    rootNodeId = remappedRawIds.get(rootNodeId)!;
  }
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

  const cleanCoverageAudit = rawGraph.coverageAudit
    ? {
        ...rawGraph.coverageAudit,
        structuralErrors:
          structuralErrors.length > 0 ? structuralErrors : rawGraph.coverageAudit.structuralErrors,
        pedagogicalCyclesDetected:
          pedagogicalCyclesDetected.length > 0
            ? pedagogicalCyclesDetected
            : rawGraph.coverageAudit.pedagogicalCyclesDetected,
        provenanceAnomalies: Array.from(
          new Set([
            ...(rawGraph.coverageAudit.provenanceAnomalies || []),
            ...provenanceAnomalies,
          ])
        ),
      }
    : undefined;

  const cleanGraph: KnowledgeGraphData = {
    id: rawGraph.id || `kg_${Date.now()}`,
    title: rawGraph.title || 'Peta Pengetahuan Terpadu',
    subjectFocus: rawGraph.subjectFocus || 'general',
    rootNodeId,
    nodes,
    edges,
    evidence,
    hierarchyOutlines: rawGraph.hierarchyOutlines,
    coverageAudit: cleanCoverageAudit,
    crossArtifactAudit: rawGraph.crossArtifactAudit,
    processingManifest: rawGraph.processingManifest,
    readiness: rawGraph.readiness,
    appliedMasteryLedger: rawGraph.appliedMasteryLedger,
    schemaVersion: rawGraph.schemaVersion || KG_SCHEMA_VERSION,
    migratedFromSchemaVersion: rawGraph.migratedFromSchemaVersion,
    sourceFingerprint: rawGraph.sourceFingerprint,
    version: rawGraph.version || 1,
    pipelineStage: rawGraph.pipelineStage || 'validated',
    staleArtifacts: rawGraph.staleArtifacts,
    generatedAt: rawGraph.generatedAt || Date.now(),
    updatedAt: Date.now(),
    modelId: rawGraph.modelId,
    isLocalFallback: rawGraph.isLocalFallback,
  };

  return {
    isValid: nodes.length > 0 && structuralErrors.length === 0,
    graph: cleanGraph,
    warnings,
    structuralErrors,
    pedagogicalCyclesDetected,
    provenanceAnomalies,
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
    graphVersion: graph.version || 1,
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
  const totalChapters = outlines.length;
  let matchedChapters = 0;
  for (const outline of outlines) {
    const oTitleLower = outline.title.toLowerCase().trim();
    const hasChapterMatch =
      graphChapterTitles.has(oTitleLower) ||
      Array.from(nodeLabels).some(
        (lbl) => lbl.includes(oTitleLower) || oTitleLower.includes(lbl)
      );

    if (hasChapterMatch) {
      matchedChapters++;
    } else {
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

  const hierarchyCoveragePercent =
    totalChapters > 0 ? Math.round((matchedChapters / totalChapters) * 100) : 100;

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
      unsupportedEdges.push(`Relasi ${edge.relationType} ("${edge.from}" -> "${edge.to}") butuh jangkar kutipan.`);
    }
  }

  const conceptsIdentifiedCount = graph.nodes.length;
  const conceptsWithEvidenceCount = graph.nodes.filter(
    (n) => n.evidenceIds && n.evidenceIds.length > 0
  ).length;
  const conceptCoveragePercent =
    conceptsIdentifiedCount > 0
      ? Math.round((conceptsWithEvidenceCount / conceptsIdentifiedCount) * 100)
      : 0;

  const relationshipsWithEvidenceCount = graph.edges.filter(
    (e) => (e.evidenceIds && e.evidenceIds.length > 0) || Boolean(e.sourceExcerpt)
  ).length;
  const evidenceCoveragePercent =
    graph.edges.length > 0
      ? Math.round((relationshipsWithEvidenceCount / graph.edges.length) * 100)
      : 100;

  const totalChecks = Math.max(1, outlines.length * 2 + graph.nodes.length);
  const penalty = missingConcepts.length * 2 + isolatedNodes.length * 1.5 + unsupportedEdges.length;
  let rawScore = Math.max(30, Math.min(100, Math.round(100 - (penalty / totalChecks) * 50)));

  if (missingConcepts.length > 0 && rawScore > 85) {
    rawScore = 85;
  }
  const coverageScorePercent = rawScore;

  const hasMinimalStructure = graph.nodes.length >= 3 && graph.edges.length >= 1;
  const overallStatus: KnowledgeAuditOverallStatus =
    hasMinimalStructure && missingConcepts.length === 0 && isolatedNodes.length <= 1
      ? 'pass'
      : hasMinimalStructure && coverageScorePercent >= 75
      ? 'reconciled'
      : 'unverified';

  return {
    overallStatus,
    auditedAt: Date.now(),
    hierarchyCoveragePercent,
    conceptsIdentifiedCount,
    conceptsWithEvidenceCount,
    conceptCoveragePercent,
    conceptualCoveragePercent: conceptCoveragePercent,
    learningDependencyCoveragePercent: Math.min(
      100,
      Math.round(
        (graph.edges.filter((e) => e.relationType === 'PREREQUISITE_OF').length /
          Math.max(1, graph.nodes.length - 1)) *
          100
      )
    ),
    relationshipsWithEvidenceCount,
    evidenceCoveragePercent,
    isolatedNodeCount: isolatedNodes.length,
    unverifiedClaimsCount: (graph.evidence || []).filter((e) => !e.verified).length,
    missingConceptsDetected: missingConcepts.slice(0, 8),
    missingRelationshipsDetected: missingRelationships.slice(0, 6),
    unsupportedRelationshipsRemoved: unsupportedEdges.slice(0, 4),
    reconciledIssues,
    coverageScorePercent,
    semanticWarnings: isolatedNodes.map((n) => `Simpul terisolasi: "${n.label}"`),
    provenanceAnomalies: unsupportedEdges.slice(0, 4),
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

export interface ContextualSubgraphOptions {
  maxNodes?: number;
  maxEdges?: number;
  maxEvidence?: number;
  targetConceptIds?: string[];
  relatedSectionIndices?: number[];
  checklistLabels?: string[];
  queryText?: string;
}

/**
 * Formats canonical 4-Layer Knowledge Graph into a contextual subgraph prompt blueprint
 * seeded by target concepts, active checklist labels, sections, prerequisite chains,
 * 1-hop neighbors, and verified supporting evidence (never naive slice(0, N)).
 */
export function buildKnowledgeGraphPromptContext(
  graph: KnowledgeGraphData,
  optionsOrMaxNodes: number | ContextualSubgraphOptions = 16
): string {
  const opts: ContextualSubgraphOptions =
    typeof optionsOrMaxNodes === 'number'
      ? { maxNodes: optionsOrMaxNodes }
      : optionsOrMaxNodes || {};
  const maxNodes = Math.max(1, opts.maxNodes ?? 16);
  const maxEdges = Math.max(1, opts.maxEdges ?? 22);
  const maxEvidence = Math.max(1, opts.maxEvidence ?? 12);

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const selectedIds: string[] = [];
  const selectedSet = new Set<string>();
  const addNodeId = (id: string) => {
    if (!nodeMap.has(id) || selectedSet.has(id) || selectedIds.length >= maxNodes) return;
    selectedSet.add(id);
    selectedIds.push(id);
  };

  // 1. Seed directly targeted concept IDs
  const seedIds: string[] = [];
  for (const cid of opts.targetConceptIds || []) {
    if (nodeMap.has(cid)) {
      seedIds.push(cid);
      addNodeId(cid);
    }
  }

  // 2. Seed nodes belonging to target Study Guide sections
  if (opts.relatedSectionIndices && opts.relatedSectionIndices.length > 0) {
    const secSet = new Set(opts.relatedSectionIndices);
    for (const node of graph.nodes) {
      if (
        typeof node.relatedStudyGuideSectionIndex === 'number' &&
        secSet.has(node.relatedStudyGuideSectionIndex)
      ) {
        if (!seedIds.includes(node.id)) seedIds.push(node.id);
        addNodeId(node.id);
      }
    }
  }

  // 3. Seed nodes relevant to checklist labels or prompt query terms
  const queryHay = [
    ...(opts.checklistLabels || []),
    opts.queryText || '',
  ]
    .join(' ')
    .toLowerCase()
    .trim();
  if (queryHay.length >= 3) {
    const queryTerms = Array.from(
      new Set(
        queryHay
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .split(' ')
          .filter((w) => w.length >= 4)
      )
    );
    const rankedMatches = graph.nodes
      .map((node) => {
        let score = 0;
        const lbl = node.label.toLowerCase();
        const canon = (node.canonicalName || '').toLowerCase();
        if (lbl.length >= 4 && queryHay.includes(lbl)) score += 6;
        if (canon.length >= 4 && queryHay.includes(canon)) score += 5;
        for (const al of node.aliases || []) {
          if (al.length >= 4 && queryHay.includes(al.toLowerCase())) score += 4;
        }
        const hay = `${lbl} ${canon} ${(node.keywords || []).join(' ')} ${node.summary}`.toLowerCase();
        for (const qt of queryTerms) {
          if (hay.includes(qt)) score += 1.5;
        }
        return { node, score };
      })
      .filter((x) => x.score >= 3)
      .sort((a, b) => b.score - a.score || b.node.confidence - a.node.confidence);

    for (const hit of rankedMatches) {
      if (selectedIds.length >= maxNodes) break;
      if (!seedIds.includes(hit.node.id)) seedIds.push(hit.node.id);
      addNodeId(hit.node.id);
    }
  }

  // 4. Expand prerequisite ancestors of seeds
  for (const sid of seedIds) {
    if (selectedIds.length >= maxNodes) break;
    const prereqs = findPrerequisiteAncestors(graph, sid, 3);
    for (const p of prereqs) {
      addNodeId(p.id);
    }
  }

  // 5. Expand 1-hop neighbors of seeds
  for (const sid of seedIds) {
    if (selectedIds.length >= maxNodes) break;
    for (const edge of graph.edges) {
      if (selectedIds.length >= maxNodes) break;
      if (edge.from === sid) addNodeId(edge.to);
      else if (edge.to === sid) addNodeId(edge.from);
    }
  }

  // 6. Fill remaining node budget balanced across stages (never blind slice from front only)
  if (selectedIds.length < maxNodes && selectedIds.length < graph.nodes.length) {
    const remaining = graph.nodes.filter((n) => !selectedSet.has(n.id));
    const byStage = new Map<number, KnowledgeNode[]>();
    for (const n of remaining) {
      const list = byStage.get(n.stage) || [];
      list.push(n);
      byStage.set(n.stage, list);
    }
    const stageQueues = Array.from(byStage.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, list]) => list.sort((a, b) => b.confidence - a.confidence));
    let addedAny = true;
    while (addedAny && selectedIds.length < maxNodes) {
      addedAny = false;
      for (const q of stageQueues) {
        if (selectedIds.length >= maxNodes) break;
        const next = q.shift();
        if (next) {
          addNodeId(next.id);
          addedAny = true;
        }
      }
    }
  }

  const conceptNodes = selectedIds
    .map((id) => nodeMap.get(id)!)
    .filter(Boolean);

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

  // Prioritize edges connecting selected subgraph nodes
  const prioritizedEdges = [...graph.edges]
    .map((e) => {
      const both = selectedSet.has(e.from) && selectedSet.has(e.to);
      const one = selectedSet.has(e.from) || selectedSet.has(e.to);
      const layerBonus = e.layer === 'learning_dependency' ? 3 : e.layer === 'conceptual' ? 2 : 1;
      return { e, priority: (both ? 10 : one ? 4 : 0) + layerBonus };
    })
    .filter((x) => x.priority > 1)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, maxEdges)
    .map((x) => x.e);

  const relationLines = prioritizedEdges.map((e) => {
    const fromLabel = nodeMap.get(e.from)?.label || e.from;
    const toLabel = nodeMap.get(e.to)?.label || e.to;
    return `- "${fromLabel}" --[${e.relationType}]--> "${toLabel}"`;
  });

  // Prioritize evidence bound to selected nodes & deterministically verified
  const selectedEvidenceIds = new Set<string>(
    conceptNodes.flatMap((n) => n.evidenceIds || [])
  );
  const prioritizedEvidence = [...(graph.evidence || [])]
    .sort((a, b) => {
      const aBound = selectedEvidenceIds.has(a.id) || (a.relatedConceptIds || []).some((cid) => selectedSet.has(cid)) ? 1 : 0;
      const bBound = selectedEvidenceIds.has(b.id) || (b.relatedConceptIds || []).some((cid) => selectedSet.has(cid)) ? 1 : 0;
      if (aBound !== bBound) return bBound - aBound;
      const aVer = a.verified || a.verificationStatus === 'verified' ? 1 : 0;
      const bVer = b.verified || b.verificationStatus === 'verified' ? 1 : 0;
      if (aVer !== bVer) return bVer - aVer;
      return (b.confidence || 0) - (a.confidence || 0);
    })
    .slice(0, maxEvidence);

  const evidenceLines = prioritizedEvidence.map(
    (ev) =>
      `- [${ev.id}] (${ev.kind}${ev.sourcePageNumber ? `, Hal.${ev.sourcePageNumber}` : ''}${ev.verified ? ', verified' : ''}) ${ev.title}: ${ev.content.slice(0, 180)}`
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
 * Incrementally updates concept masteryScore on the Knowledge Graph using a weighted EMA.
 * Strictly idempotent per questionId + graphVersion when questionId is provided so
 * background reconciliation or duplicate UI submits never double-count mastery.
 */
export function updateKnowledgeGraphMastery(
  graph: KnowledgeGraphData,
  targetConceptIds: string[] | undefined,
  isCorrect: boolean,
  questionId?: string
): KnowledgeGraphData {
  if (!targetConceptIds || targetConceptIds.length === 0) return graph;
  const graphVersion = typeof graph.version === 'number' && graph.version >= 1 ? graph.version : 1;

  if (questionId) {
    const existingEvent = graph.appliedMasteryLedger?.[questionId];
    if (existingEvent && existingEvent.isCorrect === isCorrect) {
      return graph;
    }
  }

  const targetSet = new Set(targetConceptIds);
  const appliedConceptIds: string[] = [];
  let changed = false;

  const nextNodes = graph.nodes.map((node) => {
    if (!targetSet.has(node.id)) return node;
    changed = true;
    appliedConceptIds.push(node.id);
    const prev = typeof node.masteryScore === 'number' ? node.masteryScore : 60;
    const nextScore = Math.max(
      0,
      Math.min(100, Math.round(prev * 0.65 + (isCorrect ? 100 : 15) * 0.35))
    );
    return { ...node, masteryScore: nextScore };
  });

  if (!changed) return graph;

  const nextLedger: Record<string, KnowledgeMasteryEvent> | undefined = questionId
    ? {
        ...(graph.appliedMasteryLedger || {}),
        [questionId]: {
          questionId,
          conceptIds: appliedConceptIds,
          isCorrect,
          recordedAt: Date.now(),
          graphVersion,
        },
      }
    : graph.appliedMasteryLedger;

  return {
    ...graph,
    nodes: nextNodes,
    appliedMasteryLedger: nextLedger,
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
  const sections = studySet.studyGuide?.sections;
  const isValidSectionIdx = (idx: unknown): idx is number => {
    if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0) return false;
    if (Array.isArray(sections) && sections.length > 0) {
      return idx < sections.length;
    }
    return true;
  };
  const findFirstValidExplicitSection = (): number | undefined =>
    (question.relatedSectionIndices || []).find((idx) => isValidSectionIdx(idx));

  const kg = studySet.knowledgeGraph;
  if (!kg || !Array.isArray(kg.nodes) || kg.nodes.length === 0) {
    return {
      relatedSectionIndex: findFirstValidExplicitSection(),
      evidenceIds: question.evidenceIds,
    };
  }

  let targetNodes: KnowledgeNode[] = [];
  if (question.targetConceptIds && question.targetConceptIds.length > 0) {
    const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
    targetNodes = question.targetConceptIds
      .map((id) => nodeById.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));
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
      relatedSectionIndex: findFirstValidExplicitSection(),
      evidenceIds: question.evidenceIds,
    };
  }

  const prereqs = findPrerequisiteAncestors(kg, primary.id, 2);
  const prerequisiteLabels = prereqs.map((p) => p.label);
  const validEvidenceSet = new Set((kg.evidence || []).map((e) => e.id));
  const rawEvidenceIds = Array.from(
    new Set([...(question.evidenceIds || []), ...targetNodes.flatMap((n) => n.evidenceIds || [])])
  );
  const evidenceIds =
    validEvidenceSet.size > 0
      ? rawEvidenceIds.filter((eid) => validEvidenceSet.has(eid))
      : rawEvidenceIds;

  const conceptMatchedSectionIdx =
    Array.isArray(sections) && sections.length > 0
      ? sections.findIndex((sec) => sec.conceptIds?.includes(primary.id))
      : -1;
  const relatedSectionIndex =
    findFirstValidExplicitSection() ??
    (isValidSectionIdx(primary.relatedStudyGuideSectionIndex)
      ? primary.relatedStudyGuideSectionIndex
      : undefined) ??
    (conceptMatchedSectionIdx >= 0 ? conceptMatchedSectionIdx : undefined);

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
 * Ensures the applet ALWAYS boots with a valid Knowledge Graph while maintaining strict
 * provenance integrity (never fabricating direct citations or inflated confidence).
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
    extractionMethod: 'synthetic_fallback',
    verificationStatus: 'generated',
    confidence: 0.55,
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
      title: `Bukti Sintetis: ${st.label}`,
      content: st.summary,
      sourceMaterialTitle: materials.length === 1 ? materials[0].title : title,
      sourceMaterialId: materials.length === 1 ? materials[0].id : undefined,
      sourcePageNumber: undefined, // Strict: Never fabricate page numbers for fallback
      extractionMethod: 'synthetic_fallback',
      verificationStatus: 'generated',
      confidence: 0.55,
      verified: false,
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
      sourcePageNumber: undefined,
      extractionMethod: 'synthetic_fallback',
      confidence: 0.55,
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
      extractionMethod: 'synthetic_fallback',
      confidence: 0.6,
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
        extractionMethod: 'synthetic_fallback',
        confidence: 0.55,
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
    schemaVersion: KG_SCHEMA_VERSION,
    sourceFingerprint: computeCanonicalMaterialFingerprint(studySet),
    version: (studySet.knowledgeGraph?.version || 0) + 1,
    pipelineStage: 'fallback',
    isLocalFallback: true,
    coverageAudit: {
      overallStatus: 'unverified',
      auditedAt: Date.now(),
      conceptsIdentifiedCount: nodes.length,
      conceptsWithEvidenceCount: nodes.filter((n) => n.evidenceIds.length > 0).length,
      unverifiedClaimsCount: evidence.length,
      missingConceptsDetected: [],
      missingRelationshipsDetected: [],
      unsupportedRelationshipsRemoved: [],
      reconciledIssues: [],
      coverageScorePercent: 45,
      notes: 'Knowledge Graph Cadangan Lokal sintetis (fondasi awal sebelum ekstraksi dokumen oleh AI).',
    },
  });

  return clean.graph;
}

export interface ExtractedGraphChunkInput {
  chunkIndex: number;
  ok: boolean;
  error?: string;
  data?: Partial<KnowledgeGraphData>;
  sourceMaterialId?: string;
}

/**
 * Stages 4 & 5: Global Knowledge Integration across multi-chunk extractions.
 * - Seeds ConceptIdentityRegistry from existingGraph so canonical IDs persist across regenerations.
 * - Resolves synonyms, aliases, and disambiguated homonyms across chunks.
 * - Preserves cross-chapter/cross-chunk edges referencing concepts extracted in separate chunks.
 * - Recovers gracefully when individual chunks fail without discarding successful chunks.
 */
export function mergeExtractedGraphChunks(params: {
  title: string;
  promptTopic?: string;
  subjectFocus?: SubjectFocus;
  language?: StudyLanguage;
  explanationLanguage?: StudyLanguage;
  existingGraph?: KnowledgeGraphData | null;
  chunks: ExtractedGraphChunkInput[];
  outlines?: DocumentChapterOutline[];
  sourceFingerprint?: string;
  modelId?: string;
  validMaterialIds?: string[];
  materials?: MaterialItem[];
  segments?: CanonicalSourceSegment[];
  retriedChunkIndices?: number[];
  rawSourceSample?: string;
}): {
  graph: KnowledgeGraphData;
  unresolvedConceptMatches: string[];
  failedChunkIndices: number[];
  warnings: string[];
} {
  const registry = ConceptIdentityRegistry.fromGraph(params.existingGraph);
  const mergedNodesById = new Map<string, KnowledgeNode>();
  const allEdges: KnowledgeEdge[] = [];
  const allEvidence: KnowledgeEvidence[] = [];
  const seenEvidenceIds = new Set<string>();
  const seenOverlapEvidenceKeys = new Map<string, string>();
  const chunkEvidenceRemaps = new Map<number, Map<string, string>>();
  const globalRemap = new Map<string, string>();
  const failedChunkIndices: number[] = [];
  let extractedChunkCount = 0;

  const normalizeEvidenceOverlapKey = (
    ev: Partial<KnowledgeEvidence>,
    fallbackMatId?: string
  ): string | null => {
    const raw = (ev.quotedText || ev.sourceExcerpt || ev.content || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    if (raw.length < 28) return null;
    const mat = ev.sourceMaterialId || fallbackMatId || '';
    const pg = typeof ev.sourcePageNumber === 'number' ? ev.sourcePageNumber : 0;
    return `${mat}|${pg}|${raw.slice(0, 140)}`;
  };

  // Pass 1: resolve all node identities and assign collision-safe / overlap-deduped evidence IDs
  const chunkRemaps = new Map<number, Map<string, string>>();
  for (const chunk of params.chunks) {
    if (!chunk.ok || !chunk.data) {
      failedChunkIndices.push(chunk.chunkIndex);
      continue;
    }
    const rawNodes = Array.isArray(chunk.data.nodes) ? chunk.data.nodes : [];
    const rawEdges = Array.isArray(chunk.data.edges) ? chunk.data.edges : [];
    const rawEvidence = Array.isArray(chunk.data.evidence) ? chunk.data.evidence : [];
    if (rawNodes.length > 0 || rawEdges.length > 0 || rawEvidence.length > 0) {
      extractedChunkCount++;
    }

    const evRemap = new Map<string, string>();
    const dedupedRawEvidenceIndices = new Set<number>();
    chunkEvidenceRemaps.set(chunk.chunkIndex, evRemap);
    for (let eIdx = 0; eIdx < rawEvidence.length; eIdx++) {
      const ev = rawEvidence[eIdx];
      if (!ev) continue;
      const rawEvId =
        typeof ev.id === 'string' && ev.id.trim()
          ? ev.id.trim()
          : `ev_c${chunk.chunkIndex}_${eIdx + 1}`;
      const overlapKey = normalizeEvidenceOverlapKey(ev, chunk.sourceMaterialId);
      if (overlapKey && seenOverlapEvidenceKeys.has(overlapKey)) {
        evRemap.set(rawEvId, seenOverlapEvidenceKeys.get(overlapKey)!);
        dedupedRawEvidenceIndices.add(eIdx);
        continue;
      }

      let safeEvId = rawEvId;
      if (seenEvidenceIds.has(safeEvId)) {
        safeEvId = `c${chunk.chunkIndex}_${rawEvId}`;
        let suffix = 2;
        while (seenEvidenceIds.has(safeEvId)) {
          safeEvId = `c${chunk.chunkIndex}_${rawEvId}_${suffix++}`;
        }
      }
      seenEvidenceIds.add(safeEvId);
      if (overlapKey) {
        seenOverlapEvidenceKeys.set(overlapKey, safeEvId);
      }
      evRemap.set(rawEvId, safeEvId);
    }

    const localRemap = new Map<string, string>();
    chunkRemaps.set(chunk.chunkIndex, localRemap);

    for (const rn of rawNodes) {
      const label = String(rn?.label || '').trim();
      if (!label) continue;
      const entityType: KnowledgeEntityType = VALID_ENTITY_TYPES.includes(rn.entityType)
        ? rn.entityType
        : 'concept';
      const { conceptId } = registry.resolveOrCreate({
        label,
        canonicalName: rn.canonicalName || label,
        entityType,
        aliases: Array.isArray(rn.aliases) ? rn.aliases : [],
        disambiguation: rn.disambiguation,
        domainId: rn.domainId,
        subjectId: rn.subjectId,
        materialId: rn.sourceMaterialId || chunk.sourceMaterialId,
      });

      if (rn.id) {
        localRemap.set(rn.id, conceptId);
        if (!globalRemap.has(rn.id)) globalRemap.set(rn.id, conceptId);
      }
      localRemap.set(label, conceptId);
      const regEntry = registry.getEntry(conceptId);
      const existingNode = params.existingGraph?.nodes?.find((n) => n.id === conceptId);
      const remappedNodeEvIds = Array.isArray(rn.evidenceIds)
        ? rn.evidenceIds.map((eid) => evRemap.get(eid) || eid)
        : [];
      const prior = mergedNodesById.get(conceptId);

      if (prior) {
        prior.canonicalName = regEntry?.canonicalName || prior.canonicalName || label;
        prior.aliases = Array.from(
          new Set([...(prior.aliases || []), ...(regEntry?.aliases || []), ...(rn.aliases || [])])
        );
        prior.keywords = Array.from(
          new Set([...(prior.keywords || []), ...(Array.isArray(rn.keywords) ? rn.keywords : [])])
        );
        prior.evidenceIds = Array.from(new Set([...(prior.evidenceIds || []), ...remappedNodeEvIds]));
        prior.sourceMaterialIds = regEntry?.sourceMaterialIds || prior.sourceMaterialIds;
        if (!prior.sourceMaterialId && (rn.sourceMaterialId || chunk.sourceMaterialId)) {
          prior.sourceMaterialId = rn.sourceMaterialId || chunk.sourceMaterialId;
        }
        if (typeof rn.stage === 'number' && Number.isFinite(rn.stage) && rn.stage < prior.stage) {
          prior.stage = Math.max(0, rn.stage);
        }
        if (rn.summary && rn.summary.length > (prior.summary?.length || 0)) {
          prior.summary = rn.summary;
        }
        if (
          rn.detailedDescription &&
          rn.detailedDescription.length > (prior.detailedDescription?.length || 0)
        ) {
          prior.detailedDescription = rn.detailedDescription;
        }
        if (!prior.definition && rn.definition) {
          prior.definition = rn.definition;
        }
        if (!prior.chapterTitle && rn.chapterTitle) {
          prior.chapterTitle = rn.chapterTitle;
        }
        if (typeof rn.sourcePageNumber === 'number' && !prior.sourcePageNumber) {
          prior.sourcePageNumber = rn.sourcePageNumber;
        }
        if (typeof rn.confidence === 'number' && rn.confidence > prior.confidence) {
          prior.confidence = rn.confidence;
        }
      } else {
        mergedNodesById.set(conceptId, {
          ...rn,
          id: conceptId,
          label,
          canonicalName: regEntry?.canonicalName || rn.canonicalName || label,
          aliases: regEntry?.aliases || rn.aliases || [],
          keywords: Array.isArray(rn.keywords) ? [...rn.keywords] : [],
          evidenceIds: remappedNodeEvIds,
          sourceMaterialId: rn.sourceMaterialId || chunk.sourceMaterialId,
          sourceMaterialIds: regEntry?.sourceMaterialIds,
          masteryScore: existingNode?.masteryScore ?? rn.masteryScore,
          relatedStudyGuideSectionIndex:
            existingNode?.relatedStudyGuideSectionIndex ?? rn.relatedStudyGuideSectionIndex,
        });
      }
    }

    // Store skipped indices temporarily on map for Pass 2
    (chunk as ExtractedGraphChunkInput & { _dedupedEv?: Set<number> })._dedupedEv =
      dedupedRawEvidenceIndices;
  }
  const allNodes = Array.from(mergedNodesById.values());

  // Pass 2: remap edges and evidence using chunk-local map first, then global cross-chunk map & registry
  for (const chunk of params.chunks) {
    if (!chunk.ok || !chunk.data) continue;
    const localRemap = chunkRemaps.get(chunk.chunkIndex) || new Map<string, string>();
    const evRemap = chunkEvidenceRemaps.get(chunk.chunkIndex) || new Map<string, string>();
    const dedupedEvSet =
      (chunk as ExtractedGraphChunkInput & { _dedupedEv?: Set<number> })._dedupedEv ||
      new Set<number>();

    const resolveEndpoint = (ref: string): string => {
      const trimmed = String(ref || '').trim();
      if (!trimmed) return '';
      if (localRemap.has(trimmed)) return localRemap.get(trimmed)!;
      if (globalRemap.has(trimmed)) return globalRemap.get(trimmed)!;
      if (registry.getEntry(trimmed)) return trimmed;
      const byName = registry.resolve(trimmed);
      return byName || trimmed;
    };

    const rawEdges = Array.isArray(chunk.data.edges) ? chunk.data.edges : [];
    for (const re of rawEdges) {
      if (!re) continue;
      allEdges.push({
        ...re,
        from: resolveEndpoint(re.from),
        to: resolveEndpoint(re.to),
        evidenceIds: Array.isArray(re.evidenceIds)
          ? re.evidenceIds.map((eid) => evRemap.get(eid) || eid)
          : re.evidenceIds,
      });
    }

    const rawEvidence = Array.isArray(chunk.data.evidence) ? chunk.data.evidence : [];
    for (let eIdx = 0; eIdx < rawEvidence.length; eIdx++) {
      if (dedupedEvSet.has(eIdx)) continue;
      const ev = rawEvidence[eIdx];
      if (!ev) continue;
      const rawEvId =
        typeof ev.id === 'string' && ev.id.trim()
          ? ev.id.trim()
          : `ev_c${chunk.chunkIndex}_${eIdx + 1}`;
      allEvidence.push({
        ...ev,
        id: evRemap.get(rawEvId) || rawEvId,
        sourceMaterialId: ev.sourceMaterialId || chunk.sourceMaterialId,
        relatedConceptIds: Array.isArray(ev.relatedConceptIds)
          ? ev.relatedConceptIds.map(resolveEndpoint)
          : undefined,
      });
    }
  }

  const processingManifest: ProcessingManifest =
    params.segments && params.segments.length > 0
      ? buildProcessingManifest({
          pipelineType: 'knowledge_graph',
          segments: params.segments,
          succeededIndices: params.chunks.filter((c) => c.ok).map((c) => c.chunkIndex),
          failedIndices: failedChunkIndices,
          retriedIndices: params.retriedChunkIndices,
        })
      : {
          pipelineType: 'knowledge_graph',
          totalSegments: params.chunks.length,
          processedSegments: params.chunks.length,
          succeededSegments: params.chunks.length - failedChunkIndices.length,
          failedSegments: failedChunkIndices.length,
          retriedSegments: params.retriedChunkIndices?.length || 0,
          unresolvedSegmentIndices: [...failedChunkIndices],
          failedSegmentIndices: [...failedChunkIndices],
          pagesRepresented: [],
          totalSourceChars: params.rawSourceSample?.length || 0,
          isPartial: failedChunkIndices.length > 0,
          completenessStatus:
            failedChunkIndices.length === 0
              ? 'complete'
              : failedChunkIndices.length < params.chunks.length
              ? 'partial'
              : 'failed',
          generatedAt: Date.now(),
        };

  const outlines = params.outlines || [];
  const hierarchyOutlines = convertOutlinesToHierarchyOutlines(outlines);
  const validation = validateKnowledgeGraphIntegrity(
    {
      id: params.existingGraph?.id || `kg_${Date.now()}`,
      title: params.title,
      subjectFocus: params.subjectFocus || 'general',
      nodes: allNodes,
      edges: allEdges,
      evidence: allEvidence,
      hierarchyOutlines,
      processingManifest,
      appliedMasteryLedger: params.existingGraph?.appliedMasteryLedger,
      schemaVersion: KG_SCHEMA_VERSION,
      sourceFingerprint: params.sourceFingerprint,
      version: (params.existingGraph?.version || 0) + 1,
      pipelineStage: failedChunkIndices.length > 0 ? 'reconciled' : 'validated',
      staleArtifacts: { studyGuide: false, questions: false, mindMap: false },
      modelId: params.modelId,
      isLocalFallback: false,
    },
    { validMaterialIds: params.validMaterialIds, materials: params.materials }
  );

  const unresolvedConceptMatches = registry
    .getUnresolvedCases()
    .map((d) => `"${d.input}" (kandidat: ${(d.candidates || []).join(', ')})`);

  const coverageAudit = auditKnowledgeGraphCoverage(
    validation.graph,
    outlines,
    params.rawSourceSample || ''
  );
  coverageAudit.sourceChunksProcessed = params.chunks.length;
  coverageAudit.sourceChunksExtracted = extractedChunkCount;
  coverageAudit.unresolvedChunksCount = failedChunkIndices.length;
  coverageAudit.unresolvedConceptMatches =
    unresolvedConceptMatches.length > 0 ? unresolvedConceptMatches : undefined;
  coverageAudit.structuralErrors =
    validation.structuralErrors.length > 0 ? validation.structuralErrors : undefined;
  coverageAudit.pedagogicalCyclesDetected =
    validation.pedagogicalCyclesDetected.length > 0
      ? validation.pedagogicalCyclesDetected
      : undefined;
  coverageAudit.provenanceAnomalies = Array.from(
    new Set([
      ...(coverageAudit.provenanceAnomalies || []),
      ...validation.provenanceAnomalies,
    ])
  );
  if (failedChunkIndices.length > 0 && coverageAudit.overallStatus === 'pass') {
    coverageAudit.overallStatus = 'pass_with_warnings';
    coverageAudit.notes = `${extractedChunkCount}/${params.chunks.length} segmen berhasil diekstrak; ${failedChunkIndices.length} segmen gagal dan dapat dicoba ulang secara inkremental.`;
  }

  validation.graph.coverageAudit = coverageAudit;

  if (params.materials && params.materials.length > 0) {
    validation.graph.readiness = evaluateKnowledgeGraphReadiness(validation.graph, {
      title: params.title,
      promptTopic: params.promptTopic ?? '',
      materials: params.materials,
      subjectFocus: params.subjectFocus,
      language: params.language,
      explanationLanguage: params.explanationLanguage,
    });
  } else {
    validation.graph.readiness = {
      freshnessStatus: params.sourceFingerprint ? 'fresh' : 'stale',
      structuralStatus:
        validation.isValid && validation.graph.nodes.length >= 3 ? 'valid' : 'invalid',
      completenessStatus: failedChunkIndices.length > 0 ? 'partial' : 'complete',
      evidenceStatus: validation.graph.evidence.some((e) => e.verified)
        ? 'partially_verified'
        : validation.graph.evidence.length > 0
        ? 'unverified'
        : 'missing',
      readinessStatus:
        validation.isValid && validation.graph.nodes.length >= 3
          ? failedChunkIndices.length > 0
            ? 'usable_partial'
            : 'ready'
          : 'not_ready',
      canReuseForGeneration: validation.isValid && validation.graph.nodes.length >= 3,
      canClaimComplete:
        validation.isValid &&
        validation.graph.nodes.length >= 3 &&
        failedChunkIndices.length === 0,
      needsRetrySegments: failedChunkIndices.length > 0,
      reasons: failedChunkIndices.length > 0 ? ['Sebagian segmen sumber gagal diekstrak.'] : [],
    };
  }

  return {
    graph: validation.graph,
    unresolvedConceptMatches,
    failedChunkIndices,
    warnings: validation.warnings,
  };
}

/**
 * Binds Study Guide sections explicitly to canonical Knowledge Graph nodes.
 * Prefers explicit AI-provided conceptIds (validated or alias-resolved via ConceptIdentityRegistry)
 * and falls back to label/keyword/chapter matching only when explicit IDs are absent.
 */
export function bindStudyGuideSectionsToGraph(
  sections: StudyGuideSection[],
  kg: KnowledgeGraphData
): StudyGuideSection[] {
  if (!kg?.nodes || kg.nodes.length === 0) {
    return sections.map((sec, idx) => ({
      ...sec,
      sectionId: sec.sectionId || `sec-${idx + 1}`,
    }));
  }

  const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
  const registry = ConceptIdentityRegistry.fromGraph(kg);

  const bound = sections.map((sec, idx) => {
    const sectionId = sec.sectionId || `sec-${idx + 1}`;
    const explicitResolved: KnowledgeNode[] = [];
    for (const rawCid of sec.conceptIds || []) {
      const trimmed = String(rawCid || '').trim();
      if (!trimmed) continue;
      const direct = nodeById.get(trimmed);
      if (direct) {
        explicitResolved.push(direct);
        continue;
      }
      const viaAlias = registry.resolve(trimmed);
      if (viaAlias && nodeById.has(viaAlias)) {
        explicitResolved.push(nodeById.get(viaAlias)!);
      }
    }

    let matched = explicitResolved;
    if (matched.length === 0) {
      const secHay = `${sec.title} ${sec.summary} ${(sec.keyPoints || []).join(' ')}`.toLowerCase();
      matched = kg.nodes.filter((kn) => {
        const knLower = kn.label.toLowerCase();
        const canonLower = (kn.canonicalName || '').toLowerCase();
        return (
          (knLower.length >= 3 && secHay.includes(knLower)) ||
          (canonLower.length >= 3 && secHay.includes(canonLower)) ||
          (kn.aliases || []).some((al) => al.length >= 3 && secHay.includes(al.toLowerCase())) ||
          kn.keywords.some((kw) => kw.length >= 4 && secHay.includes(kw.toLowerCase())) ||
          (kn.chapterTitle && sec.title.toLowerCase().includes(kn.chapterTitle.toLowerCase()))
        );
      });
    }

    const uniqueMatched = Array.from(new Map(matched.map((m) => [m.id, m])).values());
    if (uniqueMatched.length === 0) {
      return { ...sec, sectionId };
    }

    const conceptIds = uniqueMatched.map((m) => m.id);
    const prereqIds = Array.from(
      new Set(
        uniqueMatched.flatMap((m) => findPrerequisiteAncestors(kg, m.id, 2).map((a) => a.id))
      )
    );
    const explicitEvIds = (sec.evidenceIds || []).filter((eid) =>
      kg.evidence.some((e) => e.id === eid)
    );
    const evidenceIds = Array.from(
      new Set([...explicitEvIds, ...uniqueMatched.flatMap((m) => m.evidenceIds)])
    );
    const sourceMaterialIds = Array.from(
      new Set([
        ...(sec.sourceMaterialIds || []),
        ...(sec.sourceMaterialId ? [sec.sourceMaterialId] : []),
        ...uniqueMatched.flatMap((m) => [
          ...(m.sourceMaterialIds || []),
          ...(m.sourceMaterialId ? [m.sourceMaterialId] : []),
        ]),
      ])
    );

    uniqueMatched.forEach((m) => {
      m.relatedStudyGuideSectionIndex = idx;
    });

    return {
      ...sec,
      sectionId,
      conceptIds,
      prerequisiteIds: prereqIds,
      evidenceIds,
      sourceMaterialIds: sourceMaterialIds.length > 0 ? sourceMaterialIds : undefined,
      sourceMaterialId: sec.sourceMaterialId || (sourceMaterialIds.length === 1 ? sourceMaterialIds[0] : undefined),
    };
  });

  // Compute relatedSectionIds for sections sharing concepts or prerequisites
  for (let i = 0; i < bound.length; i++) {
    const mine = new Set([...(bound[i].conceptIds || []), ...(bound[i].prerequisiteIds || [])]);
    if (mine.size === 0) continue;
    const related: string[] = [];
    for (let j = 0; j < bound.length; j++) {
      if (i === j || !bound[j].sectionId) continue;
      const theirs = bound[j].conceptIds || [];
      if (theirs.some((cid) => mine.has(cid))) {
        related.push(bound[j].sectionId!);
      }
    }
    if (related.length > 0) {
      bound[i].relatedSectionIds = related;
    }
  }

  return bound;
}

/**
 * Safely migrates legacy (schemaVersion < 2 or unversioned) Knowledge Graphs to v2,
 * preserving recoverable data and checking sourceFingerprint staleness.
 */
export function migrateKnowledgeGraphSchema(
  rawGraph: Partial<KnowledgeGraphData>,
  studySet?: Pick<StudySet, 'title' | 'promptTopic' | 'materials'> &
    Partial<Pick<StudySet, 'subjectFocus' | 'language' | 'explanationLanguage'>>
): KnowledgeGraphData {
  const prevSchema = typeof rawGraph.schemaVersion === 'number' ? rawGraph.schemaVersion : 1;
  const migratedFrom =
    prevSchema < KG_SCHEMA_VERSION ? prevSchema : rawGraph.migratedFromSchemaVersion;

  const validMaterialIds = studySet?.materials?.map((m) => m.id);
  const { graph } = validateKnowledgeGraphIntegrity(
    {
      ...rawGraph,
      schemaVersion: KG_SCHEMA_VERSION,
      migratedFromSchemaVersion: migratedFrom,
      version: typeof rawGraph.version === 'number' && rawGraph.version >= 1 ? rawGraph.version : 1,
    },
    { validMaterialIds, materials: studySet?.materials }
  );

  if (studySet) {
    const currentFingerprint = computeCanonicalMaterialFingerprint(studySet);
    if (graph.sourceFingerprint && graph.sourceFingerprint !== currentFingerprint) {
      graph.staleArtifacts = {
        ...graph.staleArtifacts,
        studyGuide: true,
        questions: true,
        mindMap: true,
      };
    } else if (!graph.sourceFingerprint) {
      graph.sourceFingerprint = currentFingerprint;
    }
    graph.readiness = evaluateKnowledgeGraphReadiness(graph, studySet);
  }

  return graph;
}

/**
 * Validates cross-artifact consistency across:
 * Canonical Knowledge Graph <-> Study Guide <-> Concept/Mind Map <-> Question Bank.
 * Detects orphaned concepts, unmapped questions, dangling targets, unverified evidence,
 * out-of-bounds page citations, Mind Map divergences, and obsolete versions.
 */
export function validateCrossArtifactConsistency(studySet: StudySet): CrossArtifactConsistencyAudit {
  const kg = studySet.knowledgeGraph;
  const guide = studySet.studyGuide;
  const questions = studySet.questions || [];
  const mindMap = studySet.mindMap;
  const materials = studySet.materials || [];
  const materialById = new Map(materials.map((m) => [m.id, m]));
  const validMaterialIds = new Set(materials.map((m) => m.id));

  const unmappedGraphConcepts: string[] = [];
  const danglingGuideConcepts: string[] = [];
  const danglingConceptIdsInStudyGuide: string[] = [];
  const danglingQuestionConcepts: string[] = [];
  const danglingConceptIdsInQuestions: string[] = [];
  const unsupportedQuestionSources: string[] = [];
  const unsupportedSourceMaterialIds: string[] = [];
  const unsupportedRelationships: string[] = [];
  const mindMapDivergentEdges: string[] = [];
  const mindMapDivergentNodes: string[] = [];
  const orphanedEvidenceIds: string[] = [];
  const danglingEvidenceIdsInQuestions: string[] = [];
  const danglingEvidenceIdsInStudyGuide: string[] = [];
  const unmappedQuestionIds: string[] = [];
  const staleQuestionVersionIds: string[] = [];
  const invalidPageReferences: string[] = [];
  const staleArtifactsDetected: string[] = [];
  const staleArtifacts: string[] = [];
  let questionsMissingGraphVersionCount = 0;

  if (!kg || !Array.isArray(kg.nodes) || kg.nodes.length === 0) {
    return {
      overallStatus: 'failed',
      isValid: false,
      structuralValid: false,
      pedagogicalAndSourceValid: false,
      auditedAt: Date.now(),
      unmappedGraphConcepts: [],
      danglingGuideConcepts: [],
      danglingConceptIdsInStudyGuide: [],
      danglingQuestionConcepts: [],
      danglingConceptIdsInQuestions: [],
      unsupportedQuestionSources: [],
      unsupportedSourceMaterialIds: [],
      unsupportedRelationships: [],
      mindMapDivergentEdges: [],
      mindMapDivergentNodes: [],
      orphanedEvidenceIds: [],
      danglingEvidenceIdsInQuestions: [],
      danglingEvidenceIdsInStudyGuide: [],
      unmappedQuestionsCount: questions.length,
      unmappedQuestionIds: questions.map((q) => q.id),
      questionsMissingGraphVersionCount: questions.length,
      staleQuestionVersionIds: [],
      invalidPageReferences: [],
      questionConceptCoveragePercent: 0,
      evidenceVerificationPercent: 0,
      staleArtifactsDetected: ['Knowledge Graph belum dibuat.'],
      staleArtifacts: ['knowledgeGraph'],
      warnings: ['Knowledge Graph belum dibuat.'],
      summary: 'Knowledge Graph kosong atau belum diinisialisasi.',
    };
  }

  const kgNodeIds = new Set(kg.nodes.map((n) => n.id));
  const kgEdgeKeys = new Set(kg.edges.map((e) => `${e.from}|${e.to}|${e.relationType}`));
  const kgEvidenceIds = new Set((kg.evidence || []).map((e) => e.id));
  const referencedEvidenceIds = new Set<string>();

  // Check concepts & evidence in Study Guide
  const guideReferencedConceptIds = new Set<string>();
  if (guide?.sections && guide.sections.length > 0) {
    guide.sections.forEach((sec, idx) => {
      for (const cid of sec.conceptIds || []) {
        if (!kgNodeIds.has(cid)) {
          danglingConceptIdsInStudyGuide.push(cid);
          danglingGuideConcepts.push(
            `Bagian Panduan #${idx + 1} ("${sec.title}") merujuk conceptId tidak valid: "${cid}"`
          );
        } else {
          guideReferencedConceptIds.add(cid);
        }
      }
      for (const eid of sec.evidenceIds || []) {
        if (!kgEvidenceIds.has(eid)) {
          danglingEvidenceIdsInStudyGuide.push(eid);
        } else {
          referencedEvidenceIds.add(eid);
        }
      }
      if (
        sec.sourceMaterialId &&
        typeof sec.sourcePageNumber === 'number' &&
        materialById.has(sec.sourceMaterialId)
      ) {
        const mat = materialById.get(sec.sourceMaterialId)!;
        const bounds = getKnownMaterialPageBounds(mat);
        if (
          (bounds.maxKnownPage !== null && sec.sourcePageNumber > bounds.maxKnownPage) ||
          (bounds.explicitPageNumbers.size > 0 &&
            !bounds.explicitPageNumbers.has(sec.sourcePageNumber))
        ) {
          invalidPageReferences.push(
            `Panduan "${sec.title}" merujuk Hal. ${sec.sourcePageNumber} di luar batas "${mat.title}".`
          );
        }
      }
    });

    // Find concepts in graph absent from Study Guide
    for (const node of kg.nodes) {
      if (node.layer === 'conceptual' && !guideReferencedConceptIds.has(node.id)) {
        const mentioned = guide.sections.some(
          (s) =>
            s.title.toLowerCase().includes(node.label.toLowerCase()) ||
            s.keyPoints.some((kp) => kp.toLowerCase().includes(node.label.toLowerCase()))
        );
        if (!mentioned) {
          unmappedGraphConcepts.push(
            `Simpul [${node.id}] "${node.label}" belum tercakup dalam Bab Panduan Belajar.`
          );
        }
      }
    }
  }

  // Check Question Bank mapping, evidence, source attribution, page bounds & versioning
  let mappedQuestionsCount = 0;
  for (const q of questions) {
    const qConceptIds = q.targetConceptIds || [];
    if (qConceptIds.length === 0 || q.conceptMappingStatus === 'unmapped') {
      unmappedQuestionIds.push(q.id);
    } else if (qConceptIds.some((cid) => kgNodeIds.has(cid))) {
      mappedQuestionsCount++;
    }

    for (const cid of qConceptIds) {
      if (!kgNodeIds.has(cid)) {
        danglingConceptIdsInQuestions.push(cid);
        danglingQuestionConcepts.push(
          `Soal "${q.question.slice(0, 40)}..." menguji conceptId tidak valid: "${cid}"`
        );
      }
    }

    for (const eid of q.evidenceIds || []) {
      if (!kgEvidenceIds.has(eid)) {
        danglingEvidenceIdsInQuestions.push(eid);
      } else {
        referencedEvidenceIds.add(eid);
      }
    }

    const qMatsToCheck = Array.from(
      new Set([...(q.sourceMaterialId ? [q.sourceMaterialId] : []), ...(q.sourceMaterialIds || [])])
    );
    if (validMaterialIds.size > 0) {
      for (const mid of qMatsToCheck) {
        if (!validMaterialIds.has(mid)) {
          unsupportedSourceMaterialIds.push(mid);
          unsupportedQuestionSources.push(
            `Soal "${q.question.slice(0, 40)}..." merujuk materi sumber tidak dikenal: "${mid}"`
          );
        }
      }
    }

    if (
      q.sourceMaterialId &&
      typeof q.sourcePageNumber === 'number' &&
      materialById.has(q.sourceMaterialId)
    ) {
      const mat = materialById.get(q.sourceMaterialId)!;
      const bounds = getKnownMaterialPageBounds(mat);
      if (
        (bounds.maxKnownPage !== null && q.sourcePageNumber > bounds.maxKnownPage) ||
        (bounds.explicitPageNumbers.size > 0 &&
          !bounds.explicitPageNumbers.has(q.sourcePageNumber))
      ) {
        invalidPageReferences.push(
          `Soal "${q.id}" merujuk Hal. ${q.sourcePageNumber} di luar batas "${mat.title}".`
        );
      }
    }

    if (typeof q.graphVersion !== 'number') {
      questionsMissingGraphVersionCount++;
    } else if (typeof kg.version === 'number' && q.graphVersion < kg.version) {
      staleQuestionVersionIds.push(q.id);
    }
  }

  // Check MindMap projection fidelity (both nodes and edges)
  if (mindMap?.nodes) {
    for (const mn of mindMap.nodes) {
      const targetId = mn.kgNodeId || mn.id;
      if (targetId && !kgNodeIds.has(targetId)) {
        mindMapDivergentNodes.push(
          `Simpul MindMap "${mn.label}" (${targetId}) tidak ditemukan di Canonical Graph.`
        );
      }
    }
  }
  if (mindMap?.edges) {
    for (const me of mindMap.edges) {
      const rel = me.relationType || 'RELATED_TO';
      const key = `${me.from}|${me.to}|${rel}`;
      if (!kgEdgeKeys.has(key)) {
        mindMapDivergentEdges.push(
          `Garis MindMap "${me.from}" -> "${me.to}" (${rel}) tidak ditemukan di Canonical Graph.`
        );
      }
    }
  }

  // Check relationships lacking supporting evidence (causal/derivation claims marked direct)
  for (const edge of kg.edges) {
    if (
      (edge.relationType === 'CAUSES' || edge.relationType === 'DERIVED_FROM') &&
      edge.extractionMethod === 'direct' &&
      !edge.sourceExcerpt &&
      (!edge.evidenceIds || edge.evidenceIds.length === 0)
    ) {
      unsupportedRelationships.push(`${edge.from} --[${edge.relationType}]--> ${edge.to}`);
    }
  }

  // Check orphaned evidence & evidence verification ratio & page bounds
  const nodeEdgeEvidenceIds = new Set<string>();
  kg.nodes.forEach((n) => (n.evidenceIds || []).forEach((e) => nodeEdgeEvidenceIds.add(e)));
  kg.edges.forEach((e) => (e.evidenceIds || []).forEach((ev) => nodeEdgeEvidenceIds.add(ev)));
  let verifiedEvidenceCount = 0;
  let unresolvedEvidenceCount = 0;
  for (const ev of kg.evidence || []) {
    if (!nodeEdgeEvidenceIds.has(ev.id) && !referencedEvidenceIds.has(ev.id)) {
      orphanedEvidenceIds.push(ev.id);
    }
    if (ev.verified === true || ev.verificationStatus === 'verified') {
      verifiedEvidenceCount++;
    }
    if (ev.verificationStatus === 'unresolved') {
      unresolvedEvidenceCount++;
    }
    if (
      ev.sourceMaterialId &&
      typeof ev.sourcePageNumber === 'number' &&
      materialById.has(ev.sourceMaterialId)
    ) {
      const mat = materialById.get(ev.sourceMaterialId)!;
      const bounds = getKnownMaterialPageBounds(mat);
      if (
        (bounds.maxKnownPage !== null && ev.sourcePageNumber > bounds.maxKnownPage) ||
        (bounds.explicitPageNumbers.size > 0 &&
          !bounds.explicitPageNumbers.has(ev.sourcePageNumber))
      ) {
        invalidPageReferences.push(
          `Bukti "${ev.id}" merujuk Hal. ${ev.sourcePageNumber} di luar batas "${mat.title}".`
        );
      }
    }
  }

  const evidenceListLen = (kg.evidence || []).length;
  const evidenceVerificationPercent =
    evidenceListLen > 0 ? Math.round((verifiedEvidenceCount / evidenceListLen) * 100) : 100;
  const questionConceptCoveragePercent =
    questions.length > 0 ? Math.round((mappedQuestionsCount / questions.length) * 100) : 100;

  // Check live fingerprint staleness
  const liveFingerprint = computeCanonicalMaterialFingerprint(studySet);
  if (kg.sourceFingerprint && kg.sourceFingerprint !== liveFingerprint) {
    staleArtifacts.push('knowledgeGraph');
    staleArtifactsDetected.push(
      'Sidik jari materi berubah: Knowledge Graph usang terhadap versi sumber terbaru.'
    );
  }

  // Check staleness flags & artifact versions
  const guideVersionStale = Boolean(
    guide &&
      ((typeof guide.graphVersion === 'number' &&
        typeof kg.version === 'number' &&
        guide.graphVersion !== kg.version) ||
        (guide.graphId && guide.graphId !== kg.id) ||
        (kg.sourceFingerprint &&
          guide.materialFingerprint &&
          guide.materialFingerprint !== kg.sourceFingerprint))
  );
  if (kg.staleArtifacts?.studyGuide || guideVersionStale) {
    staleArtifacts.push('studyGuide');
    staleArtifactsDetected.push('Panduan Belajar usang terhadap versi materi/Knowledge Graph terbaru.');
  }

  if (kg.staleArtifacts?.questions || staleQuestionVersionIds.length > 0) {
    staleArtifacts.push('questions');
    staleArtifactsDetected.push('Bank Soal usang terhadap versi materi/Knowledge Graph terbaru.');
  }

  const mindMapVersionStale = Boolean(
    mindMap &&
      ((mindMap.kgGraphId && mindMap.kgGraphId !== kg.id) ||
        (typeof mindMap.graphVersion === 'number' &&
          typeof kg.version === 'number' &&
          mindMap.graphVersion !== kg.version))
  );
  if (kg.staleArtifacts?.mindMap || mindMapVersionStale) {
    staleArtifacts.push('mindMap');
    staleArtifactsDetected.push('Mind Map usang terhadap versi materi/Knowledge Graph terbaru.');
  }

  const structuralValid =
    danglingGuideConcepts.length === 0 &&
    danglingQuestionConcepts.length === 0 &&
    danglingEvidenceIdsInQuestions.length === 0 &&
    danglingEvidenceIdsInStudyGuide.length === 0 &&
    mindMapDivergentNodes.length === 0;

  const pedagogicalAndSourceValid =
    unsupportedQuestionSources.length === 0 &&
    invalidPageReferences.length === 0 &&
    unresolvedEvidenceCount === 0 &&
    !kg.isLocalFallback &&
    !kg.processingManifest?.isPartial;

  let overallStatus: CrossArtifactConsistencyAudit['overallStatus'] = 'pass';
  if (
    !structuralValid ||
    unsupportedQuestionSources.length > 0 ||
    staleQuestionVersionIds.length > 0 ||
    (unmappedQuestionIds.length > 0 && !kg.isLocalFallback)
  ) {
    overallStatus = 'needs_reconciliation';
  } else if (
    kg.isLocalFallback ||
    kg.pipelineStage === 'fallback' ||
    Boolean(kg.processingManifest?.isPartial) ||
    invalidPageReferences.length > 0 ||
    unresolvedEvidenceCount > 0
  ) {
    overallStatus = 'unverified';
  } else if (
    unmappedGraphConcepts.length > 3 ||
    mindMapDivergentEdges.length > 2 ||
    staleArtifactsDetected.length > 0 ||
    unsupportedRelationships.length > 0 ||
    questionsMissingGraphVersionCount > 0 ||
    orphanedEvidenceIds.length > 3
  ) {
    overallStatus = 'pass_with_warnings';
  }

  const isValid = overallStatus === 'pass' || overallStatus === 'pass_with_warnings';
  const warnings = [
    ...staleArtifactsDetected,
    ...danglingGuideConcepts,
    ...danglingQuestionConcepts,
    ...unsupportedQuestionSources,
    ...invalidPageReferences,
    ...mindMapDivergentNodes,
    ...mindMapDivergentEdges,
    ...unmappedGraphConcepts,
  ];

  return {
    overallStatus,
    isValid,
    structuralValid,
    pedagogicalAndSourceValid,
    auditedAt: Date.now(),
    unmappedGraphConcepts: unmappedGraphConcepts.slice(0, 10),
    danglingGuideConcepts: danglingGuideConcepts.slice(0, 8),
    danglingConceptIdsInStudyGuide: Array.from(new Set(danglingConceptIdsInStudyGuide)),
    danglingQuestionConcepts: danglingQuestionConcepts.slice(0, 8),
    danglingConceptIdsInQuestions: Array.from(new Set(danglingConceptIdsInQuestions)),
    unsupportedQuestionSources: unsupportedQuestionSources.slice(0, 8),
    unsupportedSourceMaterialIds: Array.from(new Set(unsupportedSourceMaterialIds)),
    unsupportedRelationships: unsupportedRelationships.slice(0, 8),
    mindMapDivergentEdges: mindMapDivergentEdges.slice(0, 8),
    mindMapDivergentNodes: mindMapDivergentNodes.slice(0, 8),
    orphanedEvidenceIds: orphanedEvidenceIds.slice(0, 10),
    danglingEvidenceIdsInQuestions: Array.from(new Set(danglingEvidenceIdsInQuestions)),
    danglingEvidenceIdsInStudyGuide: Array.from(new Set(danglingEvidenceIdsInStudyGuide)),
    unmappedQuestionsCount: unmappedQuestionIds.length,
    unmappedQuestionIds: unmappedQuestionIds.slice(0, 15),
    questionsMissingGraphVersionCount,
    staleQuestionVersionIds: staleQuestionVersionIds.slice(0, 15),
    invalidPageReferences: invalidPageReferences.slice(0, 8),
    questionConceptCoveragePercent,
    evidenceVerificationPercent,
    staleArtifactsDetected,
    staleArtifacts: Array.from(new Set(staleArtifacts)),
    warnings,
    summary:
      overallStatus === 'pass'
        ? 'Konsistensi lintas artefak valid: Panduan Belajar, Mind Map, dan Bank Soal tersinkronisasi penuh dengan Canonical Knowledge Graph.'
        : overallStatus === 'pass_with_warnings'
        ? `Terdapat ${unmappedGraphConcepts.length} simpul belum dipetakan atau ${staleArtifactsDetected.length} artefak yang berpotensi usang.`
        : overallStatus === 'unverified'
        ? 'Sebagian bukti, halaman, atau cakupan ekstraksi graf belum terverifikasi deterministik/penuh.'
        : `Ditemukan kebutuhan rekonsiliasi (${unmappedQuestionIds.length} soal belum terpetakan, ${danglingGuideConcepts.length} referensi panduan, ${danglingQuestionConcepts.length} referensi soal, ${staleQuestionVersionIds.length} versi usang).`,
  };
}

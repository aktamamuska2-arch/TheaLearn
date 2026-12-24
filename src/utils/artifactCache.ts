/**
 * Artifact-level cache keying & invalidation helpers for incremental AI orchestration.
 *
 * Cache key combines:
 * - materialFingerprint
 * - artifactType ('knowledge_graph' | 'study_guide' | 'unified_evaluation')
 * - promptVersion
 * - schemaVersion
 * - configSignature (generation-affecting options such as language/subjectFocus)
 *
 * Pure module safe for both browser and Node.js tests.
 */

export type CacheableArtifactType =
  | 'knowledge_graph'
  | 'kg_chunk'
  | 'study_guide'
  | 'unified_evaluation';

export interface ArtifactCacheDescriptor {
  materialFingerprint: string;
  artifactType: CacheableArtifactType;
  promptVersion: string;
  schemaVersion: number;
  configSignature?: string;
  modelId?: string;
  dependencyFingerprint?: string;
}

export interface ArtifactCacheEntry<T> {
  key: string;
  descriptor: ArtifactCacheDescriptor;
  value: T;
  createdAt: number;
  updatedAt: number;
}

export const ARTIFACT_PROMPT_VERSIONS: Record<CacheableArtifactType, string> = {
  knowledge_graph: 'kg_prompt_v4_adaptive_hybrid',
  kg_chunk: 'kg_chunk_v4_map',
  study_guide: 'sg_prompt_v4_kg_anchored',
  unified_evaluation: 'eval_prompt_v2_holistic',
};

function hashFnv64(input: string): string {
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

export function buildArtifactCacheKey(descriptor: ArtifactCacheDescriptor): string {
  const mat = (descriptor.materialFingerprint || '').trim();
  const cfg = (descriptor.configSignature || 'default').trim();
  const dep = (descriptor.dependencyFingerprint || '').trim();
  const mod = (descriptor.modelId || '').trim().toLowerCase();
  const extra = `${cfg}|dep:${dep}|m:${mod}`;
  const cfgHash = extra === 'default|dep:|m:' ? 'default' : hashFnv64(extra);
  return `artcache::${descriptor.artifactType}::s${descriptor.schemaVersion}::${descriptor.promptVersion}::${cfgHash}::${mat}`;
}

export function buildArtifactConfigSignature(config: {
  language?: string;
  explanationLanguage?: string;
  subjectFocus?: string;
  graphFingerprint?: string;
  mode?: string;
}): string {
  return JSON.stringify({
    l: config.language || 'auto',
    e: config.explanationLanguage || 'auto',
    s: config.subjectFocus || 'general',
    g: config.graphFingerprint || '',
    m: config.mode || 'standard',
  });
}

export function isArtifactCacheEntryValid<T>(
  entry: ArtifactCacheEntry<T> | null | undefined,
  expected: ArtifactCacheDescriptor,
  options?: { maxAgeMs?: number; nowMs?: number }
): entry is ArtifactCacheEntry<T> {
  if (!entry || !entry.descriptor || !entry.key) return false;
  const expectedKey = buildArtifactCacheKey(expected);
  if (entry.key !== expectedKey) return false;
  if (entry.descriptor.artifactType !== expected.artifactType) return false;
  if (entry.descriptor.schemaVersion !== expected.schemaVersion) return false;
  if (entry.descriptor.promptVersion !== expected.promptVersion) return false;
  if (entry.descriptor.materialFingerprint !== expected.materialFingerprint) return false;
  if (options?.maxAgeMs && options.maxAgeMs > 0) {
    const nowMs = options.nowMs ?? Date.now();
    if (nowMs - entry.updatedAt > options.maxAgeMs) return false;
  }
  return true;
}

/**
 * Lightweight bounded in-memory artifact cache (LRU-like eviction by oldest updatedAt).
 * Used to avoid redundant KG/chunk/SG/evaluation calls within a session while respecting
 * schema, prompt, model, dependency, and material fingerprint invalidation.
 */
export class BoundedArtifactCache {
  private readonly store = new Map<string, ArtifactCacheEntry<unknown>>();
  private readonly maxEntries: number;
  private hits = 0;
  private misses = 0;

  constructor(maxEntries = 32) {
    this.maxEntries = Math.max(4, maxEntries);
  }

  get<T>(
    descriptor: ArtifactCacheDescriptor,
    options?: { maxAgeMs?: number; nowMs?: number }
  ): T | null {
    const key = buildArtifactCacheKey(descriptor);
    const entry = this.store.get(key) as ArtifactCacheEntry<T> | undefined;
    if (!isArtifactCacheEntryValid(entry, descriptor, options)) {
      if (entry) this.store.delete(key);
      this.misses += 1;
      return null;
    }
    // Refresh recency for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  set<T>(descriptor: ArtifactCacheDescriptor, value: T, nowMs = Date.now()): ArtifactCacheEntry<T> {
    const key = buildArtifactCacheKey(descriptor);
    const entry: ArtifactCacheEntry<T> = {
      key,
      descriptor: { ...descriptor },
      value,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    this.store.set(key, entry);
    return entry;
  }

  invalidateByMaterial(materialFingerprint: string): number {
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (entry.descriptor.materialFingerprint === materialFingerprint) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  invalidateByArtifactType(artifactType: CacheableArtifactType): number {
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (entry.descriptor.artifactType === artifactType) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  getStats(): { size: number; maxEntries: number; hits: number; misses: number; hitRate: number } {
    const total = this.hits + this.misses;
    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? this.hits / total : 0,
    };
  }

  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }

  size(): number {
    return this.store.size;
  }
}

export const sharedArtifactCache = new BoundedArtifactCache(64);

/**
 * Helper to check whether an existing persisted Study Guide can be reused cleanly
 * without calling the AI again.
 */
export function canReusePersistedStudyGuide(params: {
  studyGuide:
    | {
        sections?: unknown[];
        materialFingerprint?: string;
        isLocalFallback?: boolean;
        isPartialCoverage?: boolean;
        staleSectionIds?: string[];
        graphId?: string;
        graphVersion?: number;
      }
    | null
    | undefined;
  liveMaterialFingerprint: string;
  knowledgeGraph?: { id?: string; version?: number } | null;
  forceRegenerate?: boolean;
}): boolean {
  if (params.forceRegenerate) return false;
  const sg = params.studyGuide;
  if (!sg || !Array.isArray(sg.sections) || sg.sections.length === 0) return false;
  if (sg.isLocalFallback || sg.isPartialCoverage) return false;
  if (Array.isArray(sg.staleSectionIds) && sg.staleSectionIds.length > 0) return false;
  if (!sg.materialFingerprint || sg.materialFingerprint !== params.liveMaterialFingerprint) {
    return false;
  }
  if (
    params.knowledgeGraph?.id &&
    sg.graphId &&
    (sg.graphId !== params.knowledgeGraph.id ||
      (typeof params.knowledgeGraph.version === 'number' &&
        typeof sg.graphVersion === 'number' &&
        sg.graphVersion !== params.knowledgeGraph.version))
  ) {
    return false;
  }
  return true;
}

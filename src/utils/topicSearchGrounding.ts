import { StudySet } from '../types';

export interface AutonomousSearchSource {
  title: string;
  url?: string;
  sourceType: string;
  excerpt: string;
}

export interface TopicSearchGroundingResult {
  query: string;
  contextBlock: string;
  sources: AutonomousSearchSource[];
  fromCache: boolean;
  latencyMs: number;
}

interface SearchApiItem {
  sourceType?: string;
  title?: string;
  url?: string;
  excerpt?: string;
  fullText?: string;
}

const CACHE_TTL_MS = 20 * 60 * 1000;
const cacheStore = new Map<string, { expiresAt: number; value: TopicSearchGroundingResult }>();
const inflightStore = new Map<string, Promise<TopicSearchGroundingResult | null>>();

export function clearTopicSearchCache(): void {
  cacheStore.clear();
  inflightStore.clear();
}

function buildSearchQuery(studySet: StudySet): string {
  const topic = studySet.promptTopic.trim();
  const title = studySet.title.trim();
  const rawBase =
    topic && title && !topic.toLowerCase().includes(title.toLowerCase()) && title.length < 60
      ? `${title} ${topic}`
      : topic || title;

  if (!rawBase) return '';

  const focusHint =
    studySet.subjectFocus === 'mathematics' && !/matemat|math|matriks|kalkulus|aljabar/i.test(rawBase)
      ? 'matematika'
      : studySet.subjectFocus === 'chemistry' && !/kimia|chem/i.test(rawBase)
      ? 'kimia'
      : studySet.subjectFocus === 'physics' && !/fisika|phys/i.test(rawBase)
      ? 'fisika'
      : studySet.subjectFocus === 'biology' && !/biolog/i.test(rawBase)
      ? 'biologi'
      : '';

  return [rawBase, focusHint].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

/**
 * Autonomously retrieves authoritative Wikipedia & Web reference excerpts via `/api/research/search`
 * when a Study Set has NO uploaded materials (`studySet.materials.length === 0`).
 * Uses in-memory TTL cache + in-flight deduplication and fails gracefully on timeout/offline.
 */
export async function fetchAutonomousTopicGrounding(
  studySet: StudySet,
  options?: {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<TopicSearchGroundingResult | null> {
  if (studySet.materials && studySet.materials.length > 0) {
    return null;
  }

  const query = buildSearchQuery(studySet);
  if (query.length < 3) {
    return null;
  }

  const cacheKey = `${query.toLowerCase()}::${studySet.language || 'auto'}::${studySet.subjectFocus || 'general'}`;
  const now = Date.now();
  const cached = cacheStore.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return {
      ...cached.value,
      fromCache: true,
    };
  }

  const existingInflight = inflightStore.get(cacheKey);
  if (existingInflight) {
    return existingInflight;
  }

  const fetchFn = options?.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) {
    return null;
  }

  const promise = (async (): Promise<TopicSearchGroundingResult | null> => {
    const startedAt = Date.now();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = options?.timeoutMs ?? 7000;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const res = await fetchFn('/api/research/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          channels: ['wikipedia', 'web'],
          maxPerChannel: 3,
          fetchTopPages: true,
          language: studySet.language || 'auto',
        }),
        signal: controller?.signal,
      });

      if (!res.ok) return null;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) return null;

      const data = (await res.json()) as { sources?: SearchApiItem[] };
      const rawSources = Array.isArray(data?.sources) ? data.sources : [];
      if (rawSources.length === 0) return null;

      const sources: AutonomousSearchSource[] = [];
      const snippets: string[] = [];
      let totalChars = 0;

      for (const s of rawSources.slice(0, 5)) {
        const title = String(s.title || '').trim();
        const body = String(s.fullText || s.excerpt || '').trim();
        if (!title || body.length < 40) continue;
        const cappedBody = body.slice(0, 1250);
        if (totalChars + cappedBody.length > 5600) break;
        totalChars += cappedBody.length;
        sources.push({
          title,
          url: s.url ? String(s.url) : undefined,
          sourceType: String(s.sourceType || 'web'),
          excerpt: cappedBody.slice(0, 260),
        });
        snippets.push(
          `[Referensi ${s.sourceType === 'wikipedia' ? 'Wikipedia' : 'Web'}: ${title}${
            s.url ? ` (${s.url})` : ''
          }]\n${cappedBody}`
        );
      }

      if (snippets.length === 0) return null;

      const result: TopicSearchGroundingResult = {
        query,
        contextBlock:
          `REFERENSI SEARCH OTOMATIS (ZERO-SOURCE GROUNDING untuk "${query}"):\n` +
          snippets.join('\n\n---\n\n'),
        sources,
        fromCache: false,
        latencyMs: Date.now() - startedAt,
      };

      cacheStore.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value: result,
      });

      return result;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      inflightStore.delete(cacheKey);
    }
  })();

  inflightStore.set(cacheKey, promise);
  return promise;
}

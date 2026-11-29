import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dns from 'dns/promises';
import net from 'net';
import multer from 'multer';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { YoutubeTranscript } from 'youtube-transcript';

dotenv.config();

const REPEATED_HEADER_LINE_RE =
  /^(?:(?:halaman|hal\.?|page)\s+\d+(?:\s*(?:\/|of|dari)\s*\d+)?|[-–—]{1,4}\s*\d+(?:\s*(?:\/|of|dari)\s*\d+)?\s*[-–—]{1,4}|(?:sumber|kisi-kisi|dokumen)\s*:\s*(?:kisi-kisi|asesmen).*)$/i;

function fixKnownAcademicTypos(text: string): string {
  return text
    .replace(/\bnomor\s+molekul\s+relatif\b/gi, 'massa molekul relatif (Mr)')
    .replace(/\bmassa\s+atom\s+relatif\s*\(\s*Mr\s*\)/gi, 'massa molekul relatif (Mr)')
    .replace(/\bkalor\s+jenis\s+larutan\s+air\b/gi, 'kalor jenis larutan')
    .replace(/\u00a0/g, ' ');
}

function cleanAcademicImportText(rawText: string): string {
  if (!rawText) return '';

  let text = rawText
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  text = fixKnownAcademicTypos(text);

  text = text.replace(
    /([^\n.!?:])\n+(?:={2,}\s*HALAMAN\s+\d+[^=\n]*={2,}|---\s*HALAMAN\s+\d+\s*---|\[\s*HALAMAN\s+\d+\s*\])\n+([a-z(])/gi,
    '$1 $2'
  );

  const lines = text.split('\n');
  const filteredLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (REPEATED_HEADER_LINE_RE.test(trimmed)) {
      continue;
    }
    if (/^\d{1,3}$/.test(trimmed) && filteredLines.length > 0) {
      continue;
    }
    filteredLines.push(rawLine.replace(/[ \t]+/g, ' ').trimEnd());
  }

  const merged: string[] = [];
  for (const line of filteredLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (merged.length > 0 && merged[merged.length - 1] !== '') {
        merged.push('');
      }
      continue;
    }

    if (merged.length > 0) {
      let targetIdx = merged.length - 1;
      if (merged[targetIdx] === '' && merged.length >= 2) {
        targetIdx = merged.length - 2;
      }
      const prev = merged[targetIdx].trim();
      const prevEndsTerminal = /[.!?:;)]$/.test(prev);
      const nextStartsLowerOrContinuation =
        /^[a-z(,;%\d]/.test(trimmed) ||
        /^(?:dan|atau|serta|yang|dengan|untuk|pada|dari|ke|dalam|jika|sehingga|terhadap|berdasarkan|menggunakan)\b/i.test(
          trimmed
        );

      if (!prevEndsTerminal && nextStartsLowerOrContinuation) {
        merged[targetIdx] = `${prev} ${trimmed}`;
        continue;
      }

      if (/[a-zA-Z]-$/.test(prev) && /^[a-z]/.test(trimmed)) {
        merged[targetIdx] = `${prev.slice(0, -1)}${trimmed}`;
        continue;
      }
    }

    merged.push(line);
  }

  return merged
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const COARENA_OPENAI_BASE = 'https://coarena.ai/api/v1';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB max
  },
});

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CG-NAT
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // Private
  if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
  if (a === 192 && b === 168) return true; // Private
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const ver = net.isIP(normalized);
  if (ver === 4) {
    return isPrivateIpv4(normalized);
  }
  if (ver === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateIpv4(mapped);
    }
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
    if (/^fe[89ab]/.test(normalized)) return true; // Link-local fe80::/10
    if (normalized.startsWith('ff')) return true; // Multicast
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2000) {
    throw new Error('URL tidak valid.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Format URL tidak valid.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http:// dan https:// yang diizinkan.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL dengan kredensial tersemat tidak diizinkan.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    throw new Error('Host lokal atau internal tidak diizinkan.');
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateIpAddress(host)) {
      throw new Error('Alamat IP privat atau loopback diblokir.');
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`Domain tidak dapat di-resolve: ${host}`);
  }
  if (!resolved || resolved.length === 0) {
    throw new Error(`Domain tidak memiliki alamat publik: ${host}`);
  }
  for (const entry of resolved) {
    if (isPrivateIpAddress(entry.address)) {
      throw new Error('Domain mengarah ke alamat jaringan internal dan diblokir.');
    }
  }
  return parsed;
}

async function readStreamWithLimit(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      return Buffer.from(ab.slice(0, maxBytes));
    }
    return Buffer.from(ab);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        break;
      }
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  }
  return Buffer.concat(chunks);
}

async function safeFetchWithRedirects(
  rawUrl: string,
  opts?: {
    maxRedirects?: number;
    maxBytes?: number;
    timeoutMs?: number;
    accept?: string;
  }
): Promise<{ finalUrl: string; contentType: string; buffer: Buffer; status: number }> {
  const maxRedirects = opts?.maxRedirects ?? 4;
  const maxBytes = opts?.maxBytes ?? 5 * 1024 * 1024;
  const timeoutMs = opts?.timeoutMs ?? 10000;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await assertPublicHttpUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; TheaLearnResearchBot/1.0; +https://thealearn.local)',
          Accept:
            opts?.accept ||
            'text/html,application/xhtml+xml,application/xml,application/pdf,text/plain;q=0.9,*/*;q=0.5',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error(`Redirect tanpa header Location (${response.status})`);
      }
      currentUrl = new URL(location, validated.toString()).toString();
      continue;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const buffer = await readStreamWithLimit(response, maxBytes);
    return {
      finalUrl: validated.toString(),
      contentType,
      buffer,
      status: response.status,
    };
  }

  throw new Error('Terlalu banyak redirect pada URL tujuan.');
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 1114111
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 1114111
        ? String.fromCodePoint(code)
        : '';
    });
}

function extractReadableTextFromHtml(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeBasicHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    : '';

  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|canvas|iframe|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|section|article|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeBasicHtmlEntities(stripped)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return { title, text: decoded };
}

interface SearchChannelResult {
  sourceType: 'web' | 'wikipedia' | 'arxiv' | 'youtube' | 'pdf';
  title: string;
  url: string;
  authorOrChannel?: string;
  publishedAt?: string;
  excerpt: string;
  fullText: string;
}

async function searchWikipediaChannel(query: string, limit = 3): Promise<SearchChannelResult[]> {
  const langs = ['id', 'en'];
  const collected: SearchChannelResult[] = [];
  const seenUrls = new Set<string>();

  for (const lang of langs) {
    try {
      const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        query
      )}&srlimit=${limit}&format=json&utf8=1`;
      const res = await fetch(apiUrl, {
        signal: AbortSignal.timeout(7000),
        headers: { 'User-Agent': 'TheaLearnResearchBot/1.0' },
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        query?: { search?: Array<{ pageid: number; title: string; snippet: string }> };
      };
      const hits = data?.query?.search || [];
      if (hits.length === 0) continue;

      const pageIds = hits.map((h) => h.pageid).join('|');
      const extractUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url&explaintext=1&exchars=4500&pageids=${pageIds}&format=json&utf8=1`;
      const extRes = await fetch(extractUrl, {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'TheaLearnResearchBot/1.0' },
      });
      const extData = extRes.ok
        ? ((await extRes.json()) as {
            query?: {
              pages?: Record<
                string,
                { pageid: number; title: string; extract?: string; fullurl?: string }
              >;
            };
          })
        : null;

      for (const hit of hits) {
        const page = extData?.query?.pages?.[String(hit.pageid)];
        const pageUrl =
          page?.fullurl ||
          `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`;
        if (seenUrls.has(pageUrl)) continue;
        seenUrls.add(pageUrl);

        const cleanSnippet = decodeBasicHtmlEntities(hit.snippet.replace(/<[^>]+>/g, ' '))
          .replace(/\s+/g, ' ')
          .trim();
        const extractText = (page?.extract || cleanSnippet).trim();

        collected.push({
          sourceType: 'wikipedia',
          title: `${hit.title} (${lang.toUpperCase()} Wikipedia)`,
          url: pageUrl,
          authorOrChannel: `Wikipedia (${lang.toUpperCase()})`,
          excerpt: (extractText || cleanSnippet).slice(0, 420),
          fullText: extractText.slice(0, 12000),
        });
        if (collected.length >= limit + 1) break;
      }
    } catch {
      // Continue to other language
    }
    if (collected.length >= limit + 1) break;
  }

  return collected;
}

async function searchArxivChannel(query: string, limit = 4): Promise<SearchChannelResult[]> {
  try {
    const apiUrl = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(
      query
    )}&start=0&max_results=${limit}`;
    const res = await fetch(apiUrl, {
      signal: AbortSignal.timeout(9000),
      headers: { 'User-Agent': 'TheaLearnResearchBot/1.0' },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
    const results: SearchChannelResult[] = [];

    for (const entry of entries) {
      const idMatch = entry.match(/<id>([\s\S]*?)<\/id>/);
      const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
      const summaryMatch = entry.match(/<summary>([\s\S]*?)<\/summary>/);
      const publishedMatch = entry.match(/<published>([\s\S]*?)<\/published>/);
      const authorMatches = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) =>
        decodeBasicHtmlEntities(m[1]).trim()
      );

      const url = (idMatch?.[1] || '').trim();
      const title = decodeBasicHtmlEntities((titleMatch?.[1] || 'arXiv Paper').replace(/\s+/g, ' ')).trim();
      const summary = decodeBasicHtmlEntities(
        (summaryMatch?.[1] || '').replace(/\s+/g, ' ')
      ).trim();

      if (!url || !summary) continue;

      results.push({
        sourceType: 'arxiv',
        title,
        url,
        authorOrChannel: authorMatches.slice(0, 3).join(', ') || 'arXiv',
        publishedAt: publishedMatch?.[1]?.slice(0, 10),
        excerpt: summary.slice(0, 450),
        fullText: `Paper: ${title}\nAuthors: ${authorMatches.join(', ')}\nPublished: ${
          publishedMatch?.[1]?.slice(0, 10) || '-'
        }\nURL: ${url}\n\nAbstract:\n${summary}`,
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchOpenAlexChannel(query: string, limit = 4): Promise<SearchChannelResult[]> {
  try {
    const apiUrl = `https://api.openalex.org/works?search=${encodeURIComponent(
      query
    )}&per-page=${limit}&sort=cited_by_count:desc`;
    const res = await fetch(apiUrl, {
      signal: AbortSignal.timeout(9000),
      headers: { 'User-Agent': 'TheaLearnResearchBot/1.0 (mailto:research@thealearn.local)' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        id?: string;
        doi?: string;
        title?: string;
        publication_year?: number;
        cited_by_count?: number;
        primary_location?: { landing_page_url?: string; pdf_url?: string };
        authorships?: Array<{ author?: { display_name?: string } }>;
        abstract_inverted_index?: Record<string, number[]>;
      }>;
    };

    const items: SearchChannelResult[] = [];
    for (const work of data.results || []) {
      const title = (work.title || '').trim();
      if (!title) continue;

      let abstractText = '';
      if (work.abstract_inverted_index) {
        const pairs: Array<[number, string]> = [];
        for (const [word, positions] of Object.entries(work.abstract_inverted_index)) {
          for (const pos of positions) {
            pairs.push([pos, word]);
          }
        }
        pairs.sort((a, b) => a[0] - b[0]);
        abstractText = pairs.map((p) => p[1]).join(' ').trim();
      }

      const url =
        work.primary_location?.pdf_url ||
        work.primary_location?.landing_page_url ||
        work.doi ||
        work.id ||
        '';
      if (!url) continue;

      const authors = (work.authorships || [])
        .map((a) => a.author?.display_name)
        .filter(Boolean)
        .slice(0, 3)
        .join(', ');

      const summary =
        abstractText ||
        `Jurnal ilmiah OpenAlex "${title}" (${work.publication_year || '-'}, ${
          work.cited_by_count ?? 0
        } sitasi).`;

      items.push({
        sourceType: work.primary_location?.pdf_url ? 'pdf' : 'arxiv',
        title,
        url,
        authorOrChannel: authors ? `${authors} (OpenAlex)` : 'OpenAlex',
        publishedAt: work.publication_year ? String(work.publication_year) : undefined,
        excerpt: summary.slice(0, 440),
        fullText: `Title: ${title}\nAuthors: ${authors || '-'}\nYear: ${
          work.publication_year || '-'
        }\nCitations: ${work.cited_by_count ?? 0}\nURL: ${url}\n\nAbstract:\n${summary}`,
      });
    }
    return items;
  } catch {
    return [];
  }
}

async function searchWebChannel(query: string, limit = 5): Promise<SearchChannelResult[]> {
  const results: SearchChannelResult[] = [];
  const seenUrls = new Set<string>();

  // Primary: DuckDuckGo HTML endpoint
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(ddgUrl, {
      signal: AbortSignal.timeout(9000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html',
      },
    });
    if (res.ok) {
      const html = await res.text();
      const linkRegex =
        /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const snippetRegex =
        /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;

      const links = [...html.matchAll(linkRegex)];
      const snippets = [...html.matchAll(snippetRegex)];

      for (let i = 0; i < links.length && results.length < limit; i++) {
        let rawHref = decodeBasicHtmlEntities(links[i][1]);
        if (rawHref.startsWith('//')) rawHref = `https:${rawHref}`;
        if (rawHref.includes('uddg=')) {
          try {
            const parsedHref = new URL(rawHref, 'https://html.duckduckgo.com');
            const target = parsedHref.searchParams.get('uddg');
            if (target) rawHref = target;
          } catch {
            // keep rawHref
          }
        }
        if (!rawHref.startsWith('http://') && !rawHref.startsWith('https://')) continue;
        if (seenUrls.has(rawHref)) continue;
        seenUrls.add(rawHref);

        const title = decodeBasicHtmlEntities(links[i][2].replace(/<[^>]+>/g, ' '))
          .replace(/\s+/g, ' ')
          .trim();
        const snippetRaw = snippets[i]?.[1] || snippets[i]?.[2] || '';
        const snippet = decodeBasicHtmlEntities(snippetRaw.replace(/<[^>]+>/g, ' '))
          .replace(/\s+/g, ' ')
          .trim();

        if (!title) continue;
        let host = '';
        try {
          host = new URL(rawHref).hostname.replace(/^www\./, '');
        } catch {
          host = 'Web';
        }

        results.push({
          sourceType: rawHref.toLowerCase().endsWith('.pdf') ? 'pdf' : 'web',
          title,
          url: rawHref,
          authorOrChannel: host,
          excerpt: snippet || title,
          fullText: snippet || title,
        });
      }
    }
  } catch {
    // Fall through to Bing RSS fallback
  }

  // Fallback: Bing RSS search
  if (results.length === 0) {
    try {
      const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`;
      const res = await fetch(bingUrl, {
        signal: AbortSignal.timeout(9000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        },
      });
      if (res.ok) {
        const xml = await res.text();
        const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
        for (const item of items) {
          if (results.length >= limit) break;
          const titleM = item.match(/<title>([\s\S]*?)<\/title>/);
          const linkM = item.match(/<link>([\s\S]*?)<\/link>/);
          const descM = item.match(/<description>([\s\S]*?)<\/description>/);
          const pubM = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
          const url = decodeBasicHtmlEntities((linkM?.[1] || '').trim());
          const title = decodeBasicHtmlEntities(
            (titleM?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
          ).trim();
          const desc = decodeBasicHtmlEntities(
            (descM?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
          ).trim();
          if (!url || !title || seenUrls.has(url)) continue;
          seenUrls.add(url);
          let host = 'Web';
          try {
            host = new URL(url).hostname.replace(/^www\./, '');
          } catch {
            // ignore
          }
          results.push({
            sourceType: url.toLowerCase().endsWith('.pdf') ? 'pdf' : 'web',
            title,
            url,
            authorOrChannel: host,
            publishedAt: pubM?.[1]?.trim(),
            excerpt: desc || title,
            fullText: desc || title,
          });
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  // Fallback 2: Google News RSS (reliable for broad & recent topics)
  if (results.length === 0) {
    try {
      const gnewsUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
        query
      )}&hl=id&gl=ID&ceid=ID:id`;
      const res = await fetch(gnewsUrl, {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'TheaLearnResearchBot/1.0' },
      });
      if (res.ok) {
        const xml = await res.text();
        const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
        for (const item of items) {
          if (results.length >= limit) break;
          const titleM = item.match(/<title>([\s\S]*?)<\/title>/);
          const linkM = item.match(/<link>([\s\S]*?)<\/link>/);
          const pubM = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
          const srcM = item.match(/<source[^>]*>([\s\S]*?)<\/source>/);
          const url = decodeBasicHtmlEntities((linkM?.[1] || '').trim());
          const title = decodeBasicHtmlEntities(
            (titleM?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
          ).trim();
          const sourceName = decodeBasicHtmlEntities((srcM?.[1] || 'Google News').trim());
          if (!url || !title || seenUrls.has(url)) continue;
          seenUrls.add(url);
          results.push({
            sourceType: 'web',
            title,
            url,
            authorOrChannel: sourceName,
            publishedAt: pubM?.[1]?.trim(),
            excerpt: `${title} — ${sourceName}`,
            fullText: `${title} (${sourceName}, ${pubM?.[1]?.trim() || ''})`,
          });
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return results;
}

async function searchYouTubeChannel(query: string, limit = 3): Promise<SearchChannelResult[]> {
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const res = await fetch(searchUrl, {
      signal: AbortSignal.timeout(9000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();

    const matches = [
      ...html.matchAll(
        /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,1200}?"title":\{"runs":\[\{"text":"([^"]+)"\}/g
      ),
    ];

    const uniqueIds: Array<{ videoId: string; title: string }> = [];
    const seen = new Set<string>();
    for (const m of matches) {
      const videoId = m[1];
      if (seen.has(videoId)) continue;
      seen.add(videoId);
      uniqueIds.push({
        videoId,
        title: m[2].replace(/\\u0026/g, '&').replace(/\\"/g, '"'),
      });
      if (uniqueIds.length >= limit) break;
    }

    const items = await Promise.all(
      uniqueIds.map(async (vid): Promise<SearchChannelResult> => {
        const canonicalUrl = `https://www.youtube.com/watch?v=${vid.videoId}`;
        let title = vid.title;
        let author = 'YouTube';
        try {
          const oembedRes = await fetch(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
            { signal: AbortSignal.timeout(4000) }
          );
          if (oembedRes.ok) {
            const meta = (await oembedRes.json()) as { title?: string; author_name?: string };
            if (meta.title) title = meta.title;
            if (meta.author_name) author = meta.author_name;
          }
        } catch {
          // keep fallback title
        }

        let transcriptText = '';
        try {
          let segs = await YoutubeTranscript.fetchTranscript(vid.videoId, { lang: 'id' }).catch(
            () => null
          );
          if (!segs || segs.length === 0) {
            segs = await YoutubeTranscript.fetchTranscript(vid.videoId, { lang: 'en' }).catch(
              () => null
            );
          }
          if (!segs || segs.length === 0) {
            segs = await YoutubeTranscript.fetchTranscript(vid.videoId).catch(() => null);
          }
          if (segs && segs.length > 0) {
            transcriptText = segs
              .map((s) => s.text)
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
          }
        } catch {
          transcriptText = '';
        }

        const excerpt = transcriptText
          ? transcriptText.slice(0, 420)
          : `Video YouTube "${title}" oleh ${author}. (Transkrip otomatis tidak tersedia; verifikasi konten langsung dari tautan video.)`;

        return {
          sourceType: 'youtube',
          title,
          url: canonicalUrl,
          authorOrChannel: author,
          excerpt,
          fullText: transcriptText
            ? transcriptText.slice(0, 20000)
            : excerpt,
        };
      })
    );

    return items;
  } catch {
    return [];
  }
}

function extractYouTubeVideoId(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const allowedHosts = ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'];
  if (!allowedHosts.includes(host)) {
    return null;
  }

  let candidateId: string | null = null;
  if (host === 'youtu.be') {
    candidateId = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (parsed.pathname === '/watch') {
    candidateId = parsed.searchParams.get('v');
  } else if (
    parsed.pathname.startsWith('/shorts/') ||
    parsed.pathname.startsWith('/embed/') ||
    parsed.pathname.startsWith('/live/')
  ) {
    candidateId = parsed.pathname.split('/').filter(Boolean)[1] ?? null;
  }

  if (candidateId && /^[a-zA-Z0-9_-]{11}$/.test(candidateId)) {
    return candidateId;
  }
  return null;
}

function resolveServerPort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = Number(process.env.PORT || 0);
  const nginxPort = Number(process.env.NGINX_PORT || 0);
  if (envPort > 0 && envPort !== nginxPort) {
    return envPort;
  }
  return Number(process.env.DEFAULT_APP_PORT || 3000);
}

async function startServer() {
  const app = express();
  const PORT = resolveServerPort();

  app.use(express.json({ limit: '20mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Cloud Run and container probe endpoint
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true, uptime: process.uptime() });
  });

  // Coarena live models list proxy
  app.get('/api/coarena/models', async (req, res) => {
    const apiKey = typeof req.headers['x-coarena-key'] === 'string' ? req.headers['x-coarena-key'].trim() : '';

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      const upstream = await fetch(`${COARENA_OPENAI_BASE}/models`, {
        method: 'GET',
        headers,
      });

      const text = await upstream.text();
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = { error: { message: text || 'Invalid JSON from Coarena /models' } };
      }

      res.status(upstream.status).json(json);
    } catch (error) {
      res.status(502).json({
        error: {
          message: error instanceof Error ? error.message : 'Failed to connect to Coarena models API',
        },
      });
    }
  });

  // Coarena chat completions proxy (OpenAI-compatible)
  app.post('/api/coarena/chat', async (req, res) => {
    const apiKey = typeof req.headers['x-coarena-key'] === 'string' ? req.headers['x-coarena-key'].trim() : '';
    if (!apiKey) {
      res.status(401).json({
        error: {
          message: 'Coarena API key is missing in x-coarena-key header.',
          code: 'missing_api_key',
        },
      });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.model !== 'string' || !body.model.trim() || !Array.isArray(body.messages)) {
      res.status(400).json({
        error: {
          message: 'Request body must include model and messages array.',
        },
      });
      return;
    }

    const temperature =
      typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Math.max(0, Math.min(2, body.temperature))
        : 0.7;
    const maxTokens =
      typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
        ? Math.max(64, Math.min(16000, Math.round(body.max_tokens)))
        : 2400;

    const executeUpstream = async (includeResponseFormat: boolean) => {
      const payload: Record<string, unknown> = {
        model: body.model.trim(),
        messages: body.messages,
        temperature,
        max_tokens: maxTokens,
      };
      if (includeResponseFormat && body.response_format && typeof body.response_format === 'object') {
        payload.response_format = body.response_format;
      }

      const upstream = await fetch(`${COARENA_OPENAI_BASE}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.timeout(85000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });

      const coarenaRequestId =
        upstream.headers.get('x-coarena-request-id') ||
        upstream.headers.get('x-request-id') ||
        '';

      const text = await upstream.text();
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: { message: text || `Upstream returned status ${upstream.status}` } };
      }

      return { upstream, data, coarenaRequestId };
    };

    try {
      const hasResponseFormat = Boolean(body.response_format && typeof body.response_format === 'object');
      let attempt = await executeUpstream(hasResponseFormat);

      // If upstream model rejects response_format (400/422), automatically retry without it
      if (
        hasResponseFormat &&
        !attempt.upstream.ok &&
        (attempt.upstream.status === 400 || attempt.upstream.status === 422)
      ) {
        const errText = JSON.stringify(attempt.data || {}).toLowerCase();
        if (
          errText.includes('response_format') ||
          errText.includes('json_object') ||
          errText.includes('unsupported') ||
          errText.includes('not supported') ||
          errText.includes('invalid_request')
        ) {
          attempt = await executeUpstream(false);
        }
      }

      if (attempt.upstream.ok) {
        const replyId = typeof attempt.data.id === 'string' ? attempt.data.id : '';
        res.status(attempt.upstream.status).json({
          ...attempt.data,
          coarenaRequestId: attempt.coarenaRequestId || replyId,
        });
      } else {
        res.status(attempt.upstream.status).json(attempt.data);
      }
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' ||
          error.name === 'AbortError' ||
          error.message.toLowerCase().includes('aborted') ||
          error.message.toLowerCase().includes('timeout'));
      res.status(isTimeout ? 504 : 502).json({
        error: {
          message: isTimeout
            ? 'Permintaan ke Coarena AI melebihi batas waktu (85 detik).'
            : error instanceof Error
            ? error.message
            : 'Network error reaching Coarena API',
          code: isTimeout ? 'upstream_timeout' : 'upstream_network_error',
        },
      });
    }
  });

  // Coarena chat completions SSE streaming proxy
  app.post('/api/coarena/chat/stream', async (req, res) => {
    const apiKey = typeof req.headers['x-coarena-key'] === 'string' ? req.headers['x-coarena-key'].trim() : '';
    if (!apiKey) {
      res.status(401).json({
        error: {
          message: 'Coarena API key is missing in x-coarena-key header.',
          code: 'missing_api_key',
        },
      });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.model !== 'string' || !body.model.trim() || !Array.isArray(body.messages)) {
      res.status(400).json({
        error: {
          message: 'Request body must include model and messages array.',
        },
      });
      return;
    }

    const temperature =
      typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Math.max(0, Math.min(2, body.temperature))
        : 0.7;
    const maxTokens =
      typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
        ? Math.max(64, Math.min(16000, Math.round(body.max_tokens)))
        : 2400;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(new Error('timeout')), 95000);
    const onResClose = () => {
      if (!res.writableEnded) {
        controller.abort(new Error('client_closed'));
      }
    };
    res.on('close', onResClose);

    const openUpstreamStream = async (includeResponseFormat: boolean) => {
      const payload: Record<string, unknown> = {
        model: body.model.trim(),
        messages: body.messages,
        temperature,
        max_tokens: maxTokens,
        stream: true,
      };
      if (includeResponseFormat && body.response_format && typeof body.response_format === 'object') {
        payload.response_format = body.response_format;
      }

      return fetch(`${COARENA_OPENAI_BASE}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });
    };

    try {
      const hasResponseFormat = Boolean(body.response_format && typeof body.response_format === 'object');
      let upstream = await openUpstreamStream(hasResponseFormat);

      if (
        hasResponseFormat &&
        !upstream.ok &&
        (upstream.status === 400 || upstream.status === 422)
      ) {
        const errText = await upstream.text();
        const lower = errText.toLowerCase();
        if (
          lower.includes('response_format') ||
          lower.includes('json_object') ||
          lower.includes('unsupported') ||
          lower.includes('not supported') ||
          lower.includes('invalid_request')
        ) {
          upstream = await openUpstreamStream(false);
        } else {
          let errData: Record<string, unknown>;
          try {
            errData = JSON.parse(errText);
          } catch {
            errData = { error: { message: errText || `Upstream returned status ${upstream.status}` } };
          }
          res.status(upstream.status).json(errData);
          return;
        }
      }

      if (!upstream.ok) {
        const errText = await upstream.text();
        let errData: Record<string, unknown>;
        try {
          errData = JSON.parse(errText);
        } catch {
          errData = { error: { message: errText || `Upstream returned status ${upstream.status}` } };
        }
        res.status(upstream.status).json(errData);
        return;
      }

      const coarenaRequestId =
        upstream.headers.get('x-coarena-request-id') ||
        upstream.headers.get('x-request-id') ||
        '';
      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      res.write(`event: meta\ndata: ${JSON.stringify({ coarenaRequestId })}\n\n`);

      // Handle upstreams that ignore stream=true and return a single application/json body
      if (contentType.includes('application/json') || !upstream.body) {
        const text = await upstream.text();
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
        const msgObj = (parsed?.choices as Array<{ message?: Record<string, unknown> }> | undefined)?.[0]?.message;
        const deltaPayload = {
          id: parsed?.id || coarenaRequestId,
          choices: [
            {
              delta: {
                content: typeof msgObj?.content === 'string' ? msgObj.content : text,
                ...(typeof msgObj?.reasoning_content === 'string'
                  ? { reasoning_content: msgObj.reasoning_content }
                  : {}),
                ...(typeof msgObj?.reasoning === 'string'
                  ? { reasoning: msgObj.reasoning }
                  : {}),
              },
              finish_reason: 'stop',
            },
          ],
        };
        res.write(`data: ${JSON.stringify(deltaPayload)}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0 && !res.writableEnded) {
          res.write(decoder.decode(value, { stream: true }));
        }
      }
      if (!res.writableEnded) {
        const tail = decoder.decode();
        if (tail) res.write(tail);
        res.end();
      }
    } catch (error) {
      if (!res.headersSent) {
        const isTimeout =
          error instanceof Error &&
          (error.name === 'TimeoutError' ||
            error.name === 'AbortError' ||
            error.message.toLowerCase().includes('aborted') ||
            error.message.toLowerCase().includes('timeout'));
        res.status(isTimeout ? 504 : 502).json({
          error: {
            message: isTimeout
              ? 'Streaming ke Coarena AI melebihi batas waktu (95 detik).'
              : error instanceof Error
              ? error.message
              : 'Network error reaching Coarena API stream',
            code: isTimeout ? 'upstream_timeout' : 'upstream_network_error',
          },
        });
      } else if (!res.writableEnded) {
        res.write(
          `event: error\ndata: ${JSON.stringify({
            message: error instanceof Error ? error.message : 'Stream interrupted',
          })}\n\n`
        );
        res.end();
      }
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onResClose);
    }
  });

  // Coarena reply feedback proxy
  app.post('/api/coarena/feedback', async (req, res) => {
    const apiKey = typeof req.headers['x-coarena-key'] === 'string' ? req.headers['x-coarena-key'].trim() : '';
    if (!apiKey) {
      res.status(401).json({ error: { message: 'Missing x-coarena-key header' } });
      return;
    }

    const { request_id, rating, tags, note } = req.body ?? {};
    if (typeof request_id !== 'string' || !request_id.trim()) {
      res.status(400).json({ error: { message: 'request_id is required' } });
      return;
    }
    if (rating !== 'up' && rating !== 'down' && rating !== null) {
      res.status(400).json({ error: { message: 'rating must be "up", "down", or null' } });
      return;
    }

    try {
      const payload: Record<string, unknown> = {
        request_id: request_id.trim(),
        rating,
      };
      if (Array.isArray(tags) && tags.length > 0) {
        payload.tags = tags.slice(0, 10);
      }
      if (typeof note === 'string' && note.trim()) {
        payload.note = note.trim().slice(0, 2000);
      }

      const upstream = await fetch(`${COARENA_OPENAI_BASE}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });

      const text = await upstream.text();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }

      res.status(upstream.status).json(data);
    } catch (error) {
      res.status(502).json({
        error: {
          message: error instanceof Error ? error.message : 'Failed to submit feedback to Coarena',
        },
      });
    }
  });

  // In-memory document extraction (PDF, DOCX, TXT, MD, CSV, JSON)
  app.post('/api/extract/file', upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No file uploaded' });
        return;
      }

      const originalName = file.originalname || 'document';
      const ext = path.extname(originalName).toLowerCase();
      let extractedText = '';

      if (ext === '.pdf' || file.mimetype === 'application/pdf') {
        const parser = new PDFParse({ data: file.buffer });
        try {
          const parsed = await parser.getText();
          extractedText = (parsed?.text || '').trim();
        } finally {
          await parser.destroy().catch(() => {});
        }
      } else if (
        ext === '.docx' ||
        file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ) {
        const result = await mammoth.extractRawText({ buffer: file.buffer });
        extractedText = (result?.value || '').trim();
      } else if (
        ['.txt', '.md', '.csv', '.json', '.ts', '.js', '.py', '.html'].includes(ext) ||
        file.mimetype.startsWith('text/')
      ) {
        extractedText = file.buffer.toString('utf-8').trim();
      } else {
        res.status(415).json({
          error: `Format berkas (${ext || file.mimetype}) belum didukung untuk ekstraksi teks server. Gunakan PDF, DOCX, TXT, MD, CSV, JSON, atau unggah gambar lewat fitur Vision.`,
        });
        return;
      }

      const normalized = cleanAcademicImportText(extractedText);
      res.json({
        filename: originalName,
        mimeType: file.mimetype,
        extractedText: normalized.slice(0, 60000),
        charCount: normalized.length,
        truncated: normalized.length > 60000,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Gagal mengekstrak isi berkas',
      });
    }
  });

  // SSRF-safe YouTube metadata + transcript extraction
  app.post('/api/extract/youtube', async (req, res) => {
    const rawUrl = req.body?.url;
    const videoId = extractYouTubeVideoId(rawUrl);

    if (!videoId) {
      res.status(400).json({
        error: 'URL YouTube tidak valid. Masukkan tautan youtube.com/watch?v=... atau youtu.be/...',
      });
      return;
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    let title = `YouTube Video (${videoId})`;
    let author = '';

    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`
      );
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as { title?: string; author_name?: string };
        if (meta.title) title = meta.title;
        if (meta.author_name) author = meta.author_name;
      }
    } catch {
      // Non-fatal metadata fetch failure
    }

    let transcriptText = '';
    let transcriptAvailable = false;

    try {
      let segments = await YoutubeTranscript.fetchTranscript(videoId, { lang: 'id' }).catch(() => null);
      if (!segments || segments.length === 0) {
        segments = await YoutubeTranscript.fetchTranscript(videoId, { lang: 'en' }).catch(() => null);
      }
      if (!segments || segments.length === 0) {
        segments = await YoutubeTranscript.fetchTranscript(videoId).catch(() => null);
      }

      if (segments && segments.length > 0) {
        transcriptText = segments
          .map((s) => s.text)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        transcriptAvailable = transcriptText.length > 0;
      }
    } catch {
      transcriptAvailable = false;
    }

    res.json({
      videoId,
      canonicalUrl,
      title,
      author,
      transcriptAvailable,
      extractedText: transcriptText.slice(0, 60000),
      charCount: transcriptText.length,
    });
  });

  // SSRF-guarded URL / remote PDF reader for Deep Research
  app.post('/api/research/fetch-url', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Parameter url wajib diisi.' });
      return;
    }

    // Check if YouTube URL was supplied directly
    const ytId = extractYouTubeVideoId(rawUrl);
    if (ytId) {
      try {
        const canonicalUrl = `https://www.youtube.com/watch?v=${ytId}`;
        let title = `YouTube Video (${ytId})`;
        let author = 'YouTube';
        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
          { signal: AbortSignal.timeout(5000) }
        ).catch(() => null);
        if (oembedRes && oembedRes.ok) {
          const meta = (await oembedRes.json()) as { title?: string; author_name?: string };
          if (meta.title) title = meta.title;
          if (meta.author_name) author = meta.author_name;
        }
        let segs = await YoutubeTranscript.fetchTranscript(ytId, { lang: 'id' }).catch(() => null);
        if (!segs || segs.length === 0) {
          segs = await YoutubeTranscript.fetchTranscript(ytId, { lang: 'en' }).catch(() => null);
        }
        if (!segs || segs.length === 0) {
          segs = await YoutubeTranscript.fetchTranscript(ytId).catch(() => null);
        }
        const transcript = segs ? segs.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim() : '';
        res.json({
          sourceType: 'youtube',
          url: canonicalUrl,
          finalUrl: canonicalUrl,
          title,
          authorOrChannel: author,
          isPdf: false,
          excerpt: (transcript || title).slice(0, 450),
          fullText: (transcript || `Video YouTube ${title} (${canonicalUrl})`).slice(0, 40000),
          charCount: transcript.length,
        });
        return;
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Gagal membaca metadata YouTube.',
        });
        return;
      }
    }

    try {
      const fetched = await safeFetchWithRedirects(rawUrl, {
        maxBytes: 6 * 1024 * 1024,
        timeoutMs: 12000,
      });

      if (fetched.status >= 400) {
        res.status(502).json({
          error: `Situs target mengembalikan status HTTP ${fetched.status}`,
        });
        return;
      }

      const isPdf =
        fetched.contentType.includes('application/pdf') ||
        fetched.finalUrl.toLowerCase().split('?')[0].endsWith('.pdf');

      let title = '';
      let fullText = '';

      if (isPdf) {
        const parser = new PDFParse({ data: fetched.buffer });
        try {
          const parsed = await parser.getText();
          fullText = (parsed?.text || '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
        } finally {
          await parser.destroy().catch(() => {});
        }
        title = path.basename(new URL(fetched.finalUrl).pathname) || 'Dokumen PDF';
      } else if (
        fetched.contentType.includes('text/html') ||
        fetched.contentType.includes('application/xhtml+xml') ||
        !fetched.contentType
      ) {
        const html = fetched.buffer.toString('utf-8');
        const extracted = extractReadableTextFromHtml(html);
        title = extracted.title;
        fullText = extracted.text;
      } else if (
        fetched.contentType.startsWith('text/') ||
        fetched.contentType.includes('application/json') ||
        fetched.contentType.includes('xml')
      ) {
        fullText = fetched.buffer.toString('utf-8').trim();
        title = new URL(fetched.finalUrl).hostname;
      } else {
        res.status(415).json({
          error: `Tipe konten (${fetched.contentType || 'binary'}) tidak didukung untuk ekstraksi teks.`,
        });
        return;
      }

      if (!title) {
        title = new URL(fetched.finalUrl).hostname;
      }

      const host = new URL(fetched.finalUrl).hostname.replace(/^www\./, '');
      const normalized = fullText.slice(0, 40000).trim();

      res.json({
        sourceType: isPdf ? 'pdf' : 'url',
        url: rawUrl,
        finalUrl: fetched.finalUrl,
        title,
        authorOrChannel: host,
        isPdf,
        excerpt: normalized.slice(0, 450),
        fullText: normalized,
        charCount: normalized.length,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengambil URL target.',
      });
    }
  });

  // Multi-source Deep Research channel orchestrator endpoint
  app.post('/api/research/search', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const rawChannels = Array.isArray(req.body?.channels) ? req.body.channels : ['web', 'wikipedia'];
    const channels = rawChannels.filter((c: unknown): c is string => typeof c === 'string');
    const fetchTopPages = req.body?.fetchTopPages !== false;

    if (!query || query.length < 2) {
      res.status(400).json({ error: 'Query pencarian minimal 2 karakter.' });
      return;
    }

    const tasks: Array<Promise<{ channel: string; items: SearchChannelResult[] }>> = [];

    if (channels.includes('wikipedia')) {
      tasks.push(
        searchWikipediaChannel(query, 3).then((items) => ({ channel: 'wikipedia', items }))
      );
    }
    if (channels.includes('arxiv')) {
      tasks.push(searchArxivChannel(query, 4).then((items) => ({ channel: 'arxiv', items })));
      tasks.push(searchOpenAlexChannel(query, 4).then((items) => ({ channel: 'openalex', items })));
    }
    if (channels.includes('web')) {
      tasks.push(searchWebChannel(query, 5).then((items) => ({ channel: 'web', items })));
    }
    if (channels.includes('youtube')) {
      tasks.push(searchYouTubeChannel(query, 3).then((items) => ({ channel: 'youtube', items })));
    }

    const settled = await Promise.allSettled(tasks);
    const channelStats: Record<string, number> = {};
    let combined: SearchChannelResult[] = [];

    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        channelStats[outcome.value.channel] = outcome.value.items.length;
        combined = combined.concat(outcome.value.items);
      }
    }

    // Optionally enrich top web/pdf results with actual full page extraction via SSRF-guarded fetcher
    if (fetchTopPages) {
      const webCandidates = combined
        .filter((item) => item.sourceType === 'web' || item.sourceType === 'pdf')
        .slice(0, 3);

      await Promise.allSettled(
        webCandidates.map(async (item) => {
          try {
            const fetched = await safeFetchWithRedirects(item.url, {
              maxBytes: 2 * 1024 * 1024,
              timeoutMs: 7000,
            });
            if (fetched.status >= 400) return;

            const isPdf =
              fetched.contentType.includes('application/pdf') ||
              fetched.finalUrl.toLowerCase().split('?')[0].endsWith('.pdf');

            if (isPdf) {
              const parser = new PDFParse({ data: fetched.buffer });
              try {
                const parsed = await parser.getText();
                const text = (parsed?.text || '').replace(/\s+/g, ' ').trim();
                if (text.length > 180) {
                  item.sourceType = 'pdf';
                  item.fullText = text.slice(0, 15000);
                  item.excerpt = text.slice(0, 420);
                }
              } finally {
                await parser.destroy().catch(() => {});
              }
            } else if (fetched.contentType.includes('text/html')) {
              const extracted = extractReadableTextFromHtml(fetched.buffer.toString('utf-8'));
              if (extracted.text.length > 200) {
                item.fullText = extracted.text.slice(0, 15000);
                item.excerpt = extracted.text.slice(0, 420);
                if (extracted.title && extracted.title.length > 4) {
                  item.title = extracted.title;
                }
              }
            }
          } catch {
            // Keep snippet if deep fetch fails or is blocked by site/SSRF
          }
        })
      );
    }

    // Deduplicate by URL
    const deduped: SearchChannelResult[] = [];
    const seen = new Set<string>();
    for (const item of combined) {
      const key = item.url.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }

    res.json({
      query,
      results: deduped,
      channelStats,
    });
  });

  // Ensure /api/* errors (e.g., Multer file size or invalid JSON body) always return JSON, never Express HTML error pages
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const anyErr = err as { status?: number; statusCode?: number; code?: string; message?: string };
    const status =
      typeof anyErr?.status === 'number'
        ? anyErr.status
        : typeof anyErr?.statusCode === 'number'
        ? anyErr.statusCode
        : anyErr?.code === 'LIMIT_FILE_SIZE'
        ? 413
        : 500;
    const message =
      anyErr?.code === 'LIMIT_FILE_SIZE'
        ? 'Ukuran berkas melebihi batas unggahan server (15 MB).'
        : anyErr?.message || 'Internal API error';
    res.status(status).json({ error: message, code: anyErr?.code });
  });

  const isExplicitDev = process.env.NODE_ENV === 'development';
  const isCloudRun = Boolean(process.env.K_SERVICE || process.env.K_REVISION);
  const isProduction = !isExplicitDev && (process.env.NODE_ENV === 'production' || isCloudRun);
  const distPath = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distPath, 'index.html');
  const hasDist = fs.existsSync(distIndex);

  if (isExplicitDev || (!isProduction && !hasDist)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      if (hasDist) {
        res.sendFile(distIndex);
      } else {
        res.status(503).send('Application assets are initializing. Please refresh momentarily.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`TheaLearn server successfully listening on 0.0.0.0:${PORT} (mode: ${isProduction ? 'production' : 'development'})`);
  });

  server.on('error', (err) => {
    console.error(`FATAL: Server failed to bind on port ${PORT}:`, err);
  });
}

startServer();

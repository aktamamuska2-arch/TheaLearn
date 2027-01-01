import dns from 'dns/promises';
import net from 'net';
import type express from 'express';
import { isPrivateIpAddress } from '../../shared/safeUrl.ts';
import { readStreamWithLimit } from './httpUtils.ts';

export interface ServerBindConfig {
  host: string;
  mode: 'explicit' | 'managed_preview' | 'local_loopback';
}

export function resolveServerHost(env: Record<string, string | undefined> = process.env): ServerBindConfig {
  const explicit = env.THEALEARN_HOST?.trim();
  if (explicit) {
    return { host: explicit, mode: 'explicit' };
  }
  // Managed Cloud Run / AI Studio preview requires listening on all container interfaces for platform routing.
  if (env.K_SERVICE?.trim() || env.CLOUD_RUN_JOB?.trim()) {
    return { host: '0.0.0.0', mode: 'managed_preview' };
  }
  // Safe default for local execution: loopback only.
  return { host: '127.0.0.1', mode: 'local_loopback' };
}

export function resolveTrustProxy(
  env: Record<string, string | undefined> = process.env
): boolean | number | string {
  const raw = env.THEALEARN_TRUST_PROXY?.trim();
  if (!raw || raw.toLowerCase() === 'false' || raw === '0') {
    return false;
  }
  if (/^\d+$/.test(raw)) {
    const hops = Number(raw);
    return hops > 0 ? hops : false;
  }
  if (raw.toLowerCase() === 'true') {
    // Refuse blind `true` unless the operator configures an explicit hop count or subnet.
    return 1;
  }
  return raw;
}

export function isLoopbackAddress(rawAddr: string | undefined | null): boolean {
  if (!rawAddr) return false;
  const addr = rawAddr.trim().toLowerCase();
  if (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1') {
    return true;
  }
  if (addr.startsWith('127.')) return true;
  if (addr.startsWith('::ffff:127.')) return true;
  return false;
}

export function canAccessPrivilegedQuotaRoute(
  req: Pick<express.Request, 'socket' | 'ip'>,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.THEALEARN_ALLOW_REMOTE_QUOTA_ADMIN?.trim().toLowerCase() === 'true') {
    return true;
  }
  const remote = req.socket?.remoteAddress || req.ip || '';
  return isLoopbackAddress(remote);
}

export interface DnsLookupFn {
  (hostname: string, options: { all: true }): Promise<Array<{ address: string; family: number }>>;
}

export async function assertPublicHttpUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = (h, opts) => dns.lookup(h, opts)
): Promise<URL> {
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
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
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
    resolved = await lookupFn(host, { all: true });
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

export async function safeFetchWithRedirects(
  rawUrl: string,
  opts?: {
    maxRedirects?: number;
    maxBytes?: number;
    timeoutMs?: number;
    accept?: string;
    lookupFn?: DnsLookupFn;
    fetchFn?: typeof fetch;
  }
): Promise<{ finalUrl: string; contentType: string; buffer: Buffer; status: number }> {
  const maxRedirects = opts?.maxRedirects ?? 4;
  const maxBytes = opts?.maxBytes ?? 5 * 1024 * 1024;
  const timeoutMs = opts?.timeoutMs ?? 10000;
  const lookupFn = opts?.lookupFn;
  const fetchFn = opts?.fetchFn ?? fetch;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await assertPublicHttpUrl(currentUrl, lookupFn);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(validated.toString(), {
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

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error(`Redirect tanpa header Location (${response.status})`);
        }
        currentUrl = new URL(location, validated.toString()).toString();
        continue;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      // Keep abort timer active while consuming the response body stream.
      const buffer = await readStreamWithLimit(response, maxBytes);
      return {
        finalUrl: validated.toString(),
        contentType,
        buffer,
        status: response.status,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Terlalu banyak redirect pada URL tujuan.');
}

/**
 * Pure URL, IP-address, and archive-entry validation helpers.
 * Safe for both browser bundles and server.ts (zero Node-only imports).
 */

const IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const HEX_GROUP_REGEX = /^[0-9a-f]{1,4}$/;
const MAX_URL_LENGTH = 2048;
const MAX_ZIP_ENTRY_LENGTH = 512;

/**
 * Accepts only http:// or https:// URLs without control characters.
 * Returns the canonical URL string or null when rejected.
 */
export function toSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  if (CONTROL_CHAR_REGEX.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Checks whether a dotted-quad IPv4 string belongs to a private, loopback,
 * link-local, carrier-grade NAT, documentation, or otherwise non-public range.
 */
export function isPrivateIpv4(ip: string): boolean {
  if (!IPV4_REGEX.test(ip)) return false;
  const [a, b, c] = ip.split('.').map(Number);
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // 10.0.0.0/8 RFC 1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC 1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function groupsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function expandIpv6(raw: string): number[] | null {
  if (!raw || raw.includes(':::')) return null;

  // Handle embedded dotted-quad IPv4 tail (e.g. ::ffff:127.0.0.1)
  let normalized = raw;
  const lastColon = raw.lastIndexOf(':');
  if (lastColon !== -1 && raw.slice(lastColon + 1).includes('.')) {
    const tail = raw.slice(lastColon + 1);
    if (!IPV4_REGEX.test(tail)) return null;
    const [a, b, c, d] = tail.split('.').map(Number);
    const hi = ((a << 8) | b).toString(16);
    const lo = ((c << 8) | d).toString(16);
    normalized = `${raw.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const parseSide = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (const token of tokens) {
      if (!HEX_GROUP_REGEX.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0]);
  const right = parseSide(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/**
 * Checks whether an IPv4 or IPv6 literal is private/non-public.
 * Handles bracketed IPv6, zone identifiers (%eth0), expanded zero forms,
 * and both dotted and hex-encoded IPv4-mapped IPv6 addresses (e.g. ::ffff:7f00:1).
 */
export function isPrivateIpAddress(ip: string): boolean {
  if (typeof ip !== 'string') return true;
  let cleaned = ip.trim().toLowerCase();
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }
  const zoneIdx = cleaned.indexOf('%');
  if (zoneIdx !== -1) {
    cleaned = cleaned.slice(0, zoneIdx);
  }
  if (!cleaned) return true;

  if (IPV4_REGEX.test(cleaned)) {
    return isPrivateIpv4(cleaned);
  }

  const g = expandIpv6(cleaned);
  if (!g) return true;

  // Unspecified ::/128
  if (g.every((v) => v === 0)) return true;
  // Loopback ::1/128
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 && g[7] === 1) {
    return true;
  }
  // IPv4-mapped ::ffff:0:0/96 (both dotted and hex-normalized forms)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    return isPrivateIpv4(groupsToIpv4(g[6], g[7]));
  }
  // IPv4-translated ::ffff:0:0:0/96
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
    return isPrivateIpv4(groupsToIpv4(g[6], g[7]));
  }
  // Deprecated IPv4-compatible ::/96
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return isPrivateIpv4(groupsToIpv4(g[6], g[7]));
  }
  // NAT64 well-known prefix 64:ff9b::/96
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return isPrivateIpv4(groupsToIpv4(g[6], g[7]));
  }
  // NAT64 local-use prefix 64:ff9b:1::/48
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 1) return true;
  // Discard-only 100::/64
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
  // Teredo 2001::/32
  if (g[0] === 0x2001 && g[1] === 0) return true;
  // Documentation 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
  // 6to4 2002::/16 (embeds IPv4 in g[1], g[2])
  if (g[0] === 0x2002) {
    return isPrivateIpv4(groupsToIpv4(g[1], g[2]));
  }
  // Unique local addresses fc00::/7
  if ((g[0] & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10 & deprecated site-local fec0::/10
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8
  if ((g[0] & 0xff00) === 0xff00) return true;

  return false;
}

/**
 * Validates that a ZIP archive entry path cannot escape extraction directories.
 */
export function isSafeZipEntryPath(entryPath: string): boolean {
  if (typeof entryPath !== 'string') return false;
  if (!entryPath || entryPath.length > MAX_ZIP_ENTRY_LENGTH) return false;
  if (CONTROL_CHAR_REGEX.test(entryPath)) return false;
  if (entryPath.includes('\\') || entryPath.startsWith('/')) return false;
  if (/^[a-zA-Z]:/.test(entryPath)) return false;
  const segments = entryPath.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return false;
  }
  return true;
}

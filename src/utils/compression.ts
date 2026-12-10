/**
 * Client-side compression and hashing utilities for high-capacity browser storage.
 * Uses native CompressionStream('gzip') and crypto.subtle.digest('SHA-256').
 */

export async function computeSha256(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  let buffer: ArrayBuffer;
  if (typeof data === 'string') {
    buffer = new TextEncoder().encode(data).buffer;
  } else if (data instanceof Uint8Array) {
    buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  } else {
    buffer = data;
  }

  if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Fallback for non-subtle crypto environments (e.g. testing)
  let hash = 0;
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    hash = (hash << 5) - hash + bytes[i];
    hash |= 0;
  }
  return `fallback_${Math.abs(hash).toString(16)}_${bytes.length}`;
}

export async function compressGzip(data: unknown): Promise<Uint8Array> {
  const jsonStr = typeof data === 'string' ? data : JSON.stringify(data);
  const rawBytes = new TextEncoder().encode(jsonStr);

  if (typeof CompressionStream !== 'undefined') {
    try {
      const stream = new Blob([rawBytes]).stream().pipeThrough(new CompressionStream('gzip'));
      const compressedBuffer = await new Response(stream).arrayBuffer();
      return new Uint8Array(compressedBuffer);
    } catch {
      // Fallback to raw uncompressed bytes if stream fails
    }
  }

  return rawBytes;
}

export async function decompressGzip<T = unknown>(bytes: Uint8Array): Promise<T> {
  // Check if bytes match gzip magic numbers (0x1f, 0x8b)
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

  if (isGzip && typeof DecompressionStream !== 'undefined') {
    try {
      const ownedBytes = new Uint8Array(bytes);
      const stream = new Blob([ownedBytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const text = await new Response(stream).text();
      return JSON.parse(text) as T;
    } catch {
      // If decompression fails, try fallback
    }
  }

  // Not gzip or decompression stream fallback -> decode utf8 directly
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

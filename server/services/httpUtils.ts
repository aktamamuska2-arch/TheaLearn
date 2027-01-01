export const MAX_UPSTREAM_JSON_BYTES = 4 * 1024 * 1024;
export const MAX_UPSTREAM_ERROR_BYTES = 64 * 1024;

export function sanitizePublicErrorMessage(raw: string, maxLen = 400): string {
  return String(raw || '')
    .replace(/(AQ\.|AIza|sk-|gsk_|coa_|ca_)[A-Za-z0-9._-]{6,}/gi, '[redacted]')
    .slice(0, maxLen);
}

export function sanitizeErrorPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') {
    return typeof payload === 'string' ? sanitizePublicErrorMessage(payload) : payload;
  }
  const obj = payload as Record<string, unknown>;
  const errField = obj.error;
  if (errField && typeof errField === 'object') {
    const e = errField as Record<string, unknown>;
    return {
      ...obj,
      error: {
        ...e,
        ...(typeof e.message === 'string' ? { message: sanitizePublicErrorMessage(e.message) } : {}),
      },
    };
  }
  if (typeof errField === 'string') {
    return { ...obj, error: sanitizePublicErrorMessage(errField) };
  }
  return obj;
}

export async function readStreamWithLimit(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  if (maxBytes <= 0) {
    await response.body?.cancel().catch(() => {});
    return Buffer.alloc(0);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const contentLengthHeader = response.headers.get('content-length');
    const declaredLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new Error(`Ukuran respons melebihi batas maksimum (${maxBytes} byte).`);
    }
    if (declaredLength === 0) {
      return Buffer.alloc(0);
    }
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

export async function readTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  const buf = await readStreamWithLimit(response, maxBytes);
  return buf.toString('utf-8');
}

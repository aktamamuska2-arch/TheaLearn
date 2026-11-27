export interface SafeJsonResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  isHtml: boolean;
  rawText: string;
}

export function looksLikeHtmlResponse(rawText: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  const trimmed = rawText.trimStart();
  if (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML')
  ) {
    return true;
  }
  if (ct.includes('text/html') && trimmed.startsWith('<')) {
    return true;
  }
  return false;
}

export function formatHtmlBackendError(endpoint: string, status?: number): string {
  const statusPart = typeof status === 'number' && status > 0 ? ` (HTTP ${status})` : '';
  return `Endpoint server "${endpoint}" mengembalikan halaman HTML bukan JSON${statusPart}. Pastikan aplikasi dijalankan sebagai Node Web Service (bukan Static Site seperti Netlify/Render Static) agar rute /api/* aktif.`;
}

export async function parseJsonResponseSafe<T = Record<string, unknown>>(
  res: Response
): Promise<SafeJsonResult<T>> {
  const rawText = await res.text();
  const contentType = res.headers.get('content-type');
  const isHtml = looksLikeHtmlResponse(rawText, contentType);

  if (isHtml) {
    return {
      ok: false,
      status: res.status,
      data: null,
      isHtml: true,
      rawText,
    };
  }

  if (!rawText.trim()) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      isHtml: false,
      rawText,
    };
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      isHtml: false,
      rawText,
    };
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      isHtml: false,
      rawText,
    };
  }
}

import { formatHtmlBackendError, parseJsonResponseSafe } from '../../utils/apiResponse';

export interface ProviderStatusResponse {
  coarena?: { baseUrl?: string };
  groq?: { baseUrl?: string; serverKeyConfigured?: boolean; defaultModel?: string };
  gemini?: { baseUrl?: string; serverKeyConfigured?: boolean; defaultModel?: string };
  custom?: { supportedFormats?: string[] };
}

export interface ModelsProbeResponse {
  error?: { message?: string };
  data?: unknown;
  availableIds?: string[];
}

export interface ChatPingResponse {
  error?: { message?: string };
}

export interface YouTubeExtractResponse {
  error?: string;
  transcriptAvailable?: boolean;
  extractedText?: string;
  title?: string;
  canonicalUrl?: string;
  charCount?: number;
}

export interface ApiClientResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

export async function fetchProviderStatus(
  signal?: AbortSignal
): Promise<ProviderStatusResponse | null> {
  try {
    const res = await fetch('/api/providers/status', { signal });
    if (!res.ok) return null;
    return (await res.json()) as ProviderStatusResponse;
  } catch {
    return null;
  }
}

export async function fetchProviderModelsProbe(
  headers: Record<string, string>,
  signal?: AbortSignal
): Promise<ApiClientResult<ModelsProbeResponse>> {
  const res = await fetch('/api/ai/models', { headers, signal });
  const parsed = await parseJsonResponseSafe<ModelsProbeResponse>(res);
  if (parsed.isHtml) {
    return {
      ok: false,
      status: parsed.status,
      data: null,
      error: formatHtmlBackendError('/api/ai/models', parsed.status),
    };
  }
  return {
    ok: parsed.ok,
    status: res.status,
    data: parsed.data,
    error: parsed.ok ? undefined : parsed.data?.error?.message || `HTTP ${res.status}`,
  };
}

export async function sendProviderChatPing(
  headers: Record<string, string>,
  model: string,
  signal?: AbortSignal
): Promise<ApiClientResult<ChatPingResponse>> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: 'Reply OK' }],
      max_tokens: 128,
      reasoning_mode: 'disabled',
      temperature: 0,
    }),
  });
  const parsed = await parseJsonResponseSafe<ChatPingResponse>(res);
  if (parsed.isHtml) {
    return {
      ok: false,
      status: parsed.status,
      data: null,
      error: formatHtmlBackendError('/api/ai/chat', parsed.status),
    };
  }
  return {
    ok: parsed.ok,
    status: res.status,
    data: parsed.data,
    error: parsed.ok ? undefined : parsed.data?.error?.message || `HTTP ${res.status}`,
  };
}

export async function extractYouTubeTranscriptApi(
  url: string,
  signal?: AbortSignal
): Promise<ApiClientResult<YouTubeExtractResponse>> {
  const res = await fetch('/api/extract/youtube', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ url }),
  });
  const parsed = await parseJsonResponseSafe<YouTubeExtractResponse>(res);
  if (parsed.isHtml) {
    return {
      ok: false,
      status: parsed.status,
      data: null,
      error: formatHtmlBackendError('/api/extract/youtube', parsed.status),
    };
  }
  return {
    ok: parsed.ok && Boolean(parsed.data),
    status: res.status,
    data: parsed.data,
    error:
      parsed.ok && parsed.data
        ? undefined
        : parsed.data?.error || `Gagal mengambil video YouTube (HTTP ${res.status})`,
  };
}

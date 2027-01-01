import type { ApiKeySlot, CustomApiFormat, CustomRateLimits, SlotModelOverrides } from '../src/types.ts';
import { sanitizeCustomRateLimits } from './customRateLimiter.ts';

export interface CustomProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  apiFormat: CustomApiFormat;
  defaultModel: string;
}

export const CUSTOM_PROVIDER_PRESETS: readonly CustomProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    apiFormat: 'openai',
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiFormat: 'anthropic',
    defaultModel: 'claude-sonnet-4-20250514',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: 'openai',
    defaultModel: 'anthropic/claude-sonnet-4',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiFormat: 'openai',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'xai',
    label: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    apiFormat: 'openai',
    defaultModel: 'grok-3-mini',
  },
];

export const ANTHROPIC_API_VERSION = '2023-06-01';

const KNOWN_OPENAI_COMPAT_HOSTS = [
  'openrouter.ai',
  'api.openai.com',
  'api.deepseek.com',
  'api.groq.com',
  'api.together.xyz',
  'api.fireworks.ai',
  'api.x.ai',
  'api.mistral.ai',
  'generativelanguage.googleapis.com',
];

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.arpa',
  '.home.arpa',
];

const ALLOWED_ANTHROPIC_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

export function normalizeCustomApiFormat(raw: unknown): CustomApiFormat | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (clean === 'anthropic' || clean === 'claude') return 'anthropic';
  if (clean === 'openai') return 'openai';
  return null;
}

/**
 * Infers whether a custom endpoint uses Anthropic Messages API or OpenAI Chat Completions format.
 */
export function detectCustomApiFormat(
  baseUrl?: string,
  model?: string,
  apiKey?: string
): CustomApiFormat {
  const cleanUrl = (baseUrl || '').trim().toLowerCase();
  const cleanModel = (model || '').trim().toLowerCase();
  const cleanKey = (apiKey || '').trim().toLowerCase();

  if (cleanUrl) {
    let hostname = '';
    let pathname = cleanUrl;
    try {
      const parsed = new URL(cleanUrl);
      hostname = parsed.hostname.toLowerCase();
      pathname = parsed.pathname.toLowerCase();
    } catch {
      // Keep raw fallback for partial strings while user is typing
    }

    if (hostname && KNOWN_OPENAI_COMPAT_HOSTS.some((h) => hostname === h || hostname.endsWith(`.${h}`))) {
      return 'openai';
    }
    if (
      hostname.includes('anthropic') ||
      pathname.endsWith('/messages') ||
      pathname.includes('/anthropic')
    ) {
      return 'anthropic';
    }
  }

  if (cleanKey.startsWith('sk-ant-')) {
    return 'anthropic';
  }

  if (cleanModel.startsWith('claude-')) {
    return 'anthropic';
  }

  return 'openai';
}

/**
 * Normalizes a custom provider base URL by stripping trailing slashes and accidental endpoint paths.
 * For Anthropic endpoints with an empty root path (e.g. https://api.anthropic.com), appends /v1.
 */
export function normalizeCustomBaseUrl(
  rawUrl: string,
  format: CustomApiFormat = 'openai'
): string {
  let trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  trimmed = trimmed.replace(/\/+$/, '');
  if (format === 'anthropic') {
    trimmed = trimmed.replace(/\/(?:messages|models)$/i, '').replace(/\/+$/, '');
  } else {
    trimmed = trimmed
      .replace(/\/(?:chat\/completions|completions|models)$/i, '')
      .replace(/\/+$/, '');
  }

  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (format === 'anthropic' && (!cleanPath || cleanPath === '/')) {
      return `${parsed.origin}/v1`;
    }
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return trimmed;
  }
}

function isPrivateIpv4Literal(host: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  const parts = host.split('.').map(Number);
  if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6Literal(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean.includes(':')) return false;
  const zoneIdx = clean.indexOf('%');
  const bare = zoneIdx >= 0 ? clean.slice(0, zoneIdx) : clean;
  if (
    bare === '::' ||
    bare === '::1' ||
    bare === '0:0:0:0:0:0:0:0' ||
    bare === '0:0:0:0:0:0:0:1'
  ) {
    return true;
  }
  if (bare.startsWith('::ffff:') || bare.startsWith('0:0:0:0:0:ffff:')) {
    const tail = bare.slice(bare.lastIndexOf(':') + 1);
    if (isPrivateIpv4Literal(tail)) return true;
    // Block all hex-encoded IPv4-mapped ranges when inspecting literals without Node net
    return /^[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(bare.slice(bare.indexOf('ffff:') + 5));
  }
  if (bare.startsWith('fc') || bare.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(bare)) return true;
  if (bare.startsWith('ff')) return true;
  return false;
}

export type CustomBaseUrlValidationResult =
  | { ok: true; normalized: string }
  | { ok: false; error: string };

/**
 * Lightweight syntax & safety check shared between browser and server.
 * The server additionally performs DNS resolution checks before sending requests.
 */
export function validateCustomBaseUrlSyntax(
  rawUrl: string,
  format: CustomApiFormat = 'openai'
): CustomBaseUrlValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Base URL wajib diisi untuk mode Custom.' };
  }
  if (trimmed.length > 1000) {
    return { ok: false, error: 'Base URL terlalu panjang.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Format Base URL tidak valid (contoh: https://api.openai.com/v1).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Base URL kustom harus menggunakan https:// agar API key aman.',
    };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'Base URL tidak boleh menyertakan username atau password.',
    };
  }
  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      error: 'Base URL tidak boleh menyertakan parameter query (?) atau fragmen (#).',
    };
  }

  const rawHost = parsed.hostname.toLowerCase();
  const host = rawHost.replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    return {
      ok: false,
      error: 'Alamat lokal atau jaringan internal tidak diizinkan.',
    };
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return {
      ok: false,
      error: 'Format host IP numerik tidak diizinkan.',
    };
  }

  if (isPrivateIpv4Literal(host) || isPrivateIpv6Literal(host)) {
    return {
      ok: false,
      error: 'Alamat IP privat atau loopback tidak diizinkan.',
    };
  }

  return {
    ok: true,
    normalized: normalizeCustomBaseUrl(trimmed, format),
  };
}

export function getResolvedCustomEndpointPreview(
  rawUrl: string,
  format: CustomApiFormat
): string {
  const check = validateCustomBaseUrlSyntax(rawUrl, format);
  if (!check.ok) return '';
  return `${check.normalized}/${format === 'anthropic' ? 'messages' : 'chat/completions'}`;
}

export interface CustomSyncConfig {
  baseUrl: string;
  apiFormat: CustomApiFormat;
  model: string;
  rateLimits?: CustomRateLimits;
}

/**
 * Propagates Base URL, API format, model name, and optional rate limits across slots
 * while strictly preserving every slot's manual API key and runtime status fields.
 */
export function syncCustomConfigToSlots(
  slots: ApiKeySlot[],
  overrides: SlotModelOverrides,
  config: CustomSyncConfig,
  options?: {
    targetSlotIndices?: number[];
    onlyCustomSlots?: boolean;
  }
): { slots: ApiKeySlot[]; overrides: SlotModelOverrides } {
  const targetSet = options?.targetSlotIndices ? new Set(options.targetSlotIndices) : null;
  const cleanBaseUrl = config.baseUrl.trim();
  const cleanModel = config.model.trim();
  const hasRateLimitsField = Object.prototype.hasOwnProperty.call(config, 'rateLimits');
  const cleanRateLimits = hasRateLimitsField ? sanitizeCustomRateLimits(config.rateLimits) : undefined;
  const nextOverrides: SlotModelOverrides = { ...overrides };

  const nextSlots = slots.map((slot) => {
    if (targetSet && !targetSet.has(slot.slotIndex)) {
      return slot;
    }
    if (!targetSet && options?.onlyCustomSlots && slot.provider !== 'custom') {
      return slot;
    }
    nextOverrides[slot.slotIndex] = cleanModel;
    const updated: ApiKeySlot = {
      ...slot,
      provider: 'custom' as const,
      customBaseUrl: cleanBaseUrl,
      customApiFormat: config.apiFormat,
      customModel: cleanModel,
      // Explicitly never touch apiKey, label, status, requestCount, or cooldown fields
    };
    if (hasRateLimitsField) {
      if (cleanRateLimits) {
        updated.customRateLimits = cleanRateLimits;
      } else {
        delete updated.customRateLimits;
      }
    }
    return updated;
  });

  return { slots: nextSlots, overrides: nextOverrides };
}

type AnthropicContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'image'; source: { type: 'url'; url: string } };

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

function toAnthropicBlocks(content: unknown): AnthropicContentBlock[] {
  if (typeof content === 'string') {
    return content ? [{ type: 'text', text: content }] : [];
  }
  if (!Array.isArray(content)) return [];
  const blocks: AnthropicContentBlock[] = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { type?: unknown; text?: unknown; image_url?: { url?: unknown } };
    if (rec.type === 'text' && typeof rec.text === 'string' && rec.text) {
      blocks.push({ type: 'text', text: rec.text });
    } else if (rec.type === 'image_url' && typeof rec.image_url?.url === 'string') {
      const url = rec.image_url.url.trim();
      const dataMatch = url.match(/^data:([^;]+);base64,(.+)$/i);
      if (dataMatch) {
        const rawMime = dataMatch[1].toLowerCase().trim();
        const mime = ALLOWED_ANTHROPIC_IMAGE_MIMES.has(rawMime) ? rawMime : 'image/png';
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: mime, data: dataMatch[2] },
        });
      } else if (url.startsWith('https://')) {
        blocks.push({
          type: 'image',
          source: { type: 'url', url },
        });
      }
    }
  }
  return blocks;
}

function normalizeMessageContent(blocks: AnthropicContentBlock[]): string | AnthropicContentBlock[] {
  if (blocks.length === 0) return ' ';
  if (blocks.every((b) => b.type === 'text')) {
    return blocks.map((b) => (b as { type: 'text'; text: string }).text).join('\n');
  }
  return blocks;
}

/**
 * Translates an OpenAI Chat Completions payload into an Anthropic Messages API payload.
 */
export function convertOpenAiToAnthropicPayload(params: {
  model: string;
  messages: unknown[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: Record<string, unknown>;
  stream?: boolean;
}): Record<string, unknown> {
  const systemParts: string[] = [];
  const mergedTurns: Array<{ role: 'user' | 'assistant'; blocks: AnthropicContentBlock[] }> = [];
  let mentionsJson = false;

  for (const rawMsg of params.messages) {
    if (!rawMsg || typeof rawMsg !== 'object') continue;
    const role = (rawMsg as { role?: unknown }).role;
    const content = (rawMsg as { content?: unknown }).content;
    const blocks = toAnthropicBlocks(content);
    const textJoined = blocks
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text)
      .join('\n');

    if (textJoined.toLowerCase().includes('json')) {
      mentionsJson = true;
    }

    if (role === 'system') {
      if (textJoined.trim()) {
        systemParts.push(textJoined.trim());
      }
      continue;
    }

    if (role === 'user' || role === 'assistant') {
      if (blocks.length === 0) continue;
      const prev = mergedTurns[mergedTurns.length - 1];
      if (prev && prev.role === role) {
        prev.blocks.push(...blocks);
      } else {
        mergedTurns.push({ role, blocks: [...blocks] });
      }
    }
  }

  if (mergedTurns.length === 0 || mergedTurns[0].role !== 'user') {
    mergedTurns.unshift({ role: 'user', blocks: [{ type: 'text', text: 'Continue.' }] });
  }

  const fmtType = (params.responseFormat as { type?: unknown } | undefined)?.type;
  if ((fmtType === 'json_object' || fmtType === 'json_schema') && !mentionsJson) {
    systemParts.push('Respond strictly in valid JSON without extra commentary.');
  }

  const anthropicMessages: AnthropicMessage[] = mergedTurns.map((t) => ({
    role: t.role,
    content: normalizeMessageContent(t.blocks),
  }));

  const rawMax = typeof params.maxTokens === 'number' && Number.isFinite(params.maxTokens)
    ? Math.floor(params.maxTokens)
    : 2048;

  const payload: Record<string, unknown> = {
    model: params.model,
    max_tokens: Math.max(64, Math.min(16384, rawMax)),
    messages: anthropicMessages,
  };

  if (systemParts.length > 0) {
    payload.system = systemParts.join('\n\n');
  }

  if (typeof params.temperature === 'number' && Number.isFinite(params.temperature)) {
    payload.temperature = Math.max(0, Math.min(1, params.temperature));
  }

  if (params.stream) {
    payload.stream = true;
  }

  return payload;
}

/**
 * Translates an Anthropic Messages API JSON response into OpenAI Chat Completions shape.
 */
export function convertAnthropicToOpenAiResponse(
  raw: Record<string, unknown>,
  fallbackModel: string
): Record<string, unknown> {
  const blocks = Array.isArray(raw.content) ? raw.content : [];
  const textParts: string[] = [];
  const thinkingParts: string[] = [];

  for (const item of blocks) {
    if (!item || typeof item !== 'object') continue;
    const block = item as { type?: unknown; text?: unknown; thinking?: unknown };
    if (block.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text);
    } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
      thinkingParts.push(block.thinking);
    }
  }

  const stopReason = typeof raw.stop_reason === 'string' ? raw.stop_reason : 'end_turn';
  const finishReason =
    stopReason === 'max_tokens'
      ? 'length'
      : stopReason === 'tool_use'
      ? 'tool_calls'
      : 'stop';

  const usageRaw =
    raw.usage && typeof raw.usage === 'object'
      ? (raw.usage as { input_tokens?: unknown; output_tokens?: unknown })
      : null;
  const promptTokens = typeof usageRaw?.input_tokens === 'number' ? usageRaw.input_tokens : 0;
  const completionTokens = typeof usageRaw?.output_tokens === 'number' ? usageRaw.output_tokens : 0;

  const message: Record<string, unknown> = {
    role: 'assistant',
    content: textParts.join(''),
  };
  if (thinkingParts.length > 0) {
    message.reasoning_content = thinkingParts.join('\n').trim();
  }

  return {
    id: typeof raw.id === 'string' ? raw.id : undefined,
    object: 'chat.completion',
    model: typeof raw.model === 'string' ? raw.model : fallbackModel,
    choices: [
      {
        index: 0,
        message,
        finish_reason: finishReason,
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };
}

/**
 * Stateful translator converting Anthropic SSE text chunks into OpenAI-compatible SSE frames.
 */
export function createAnthropicSseTranslator() {
  let buffer = '';
  let currentEvent = '';
  let dataLines: string[] = [];
  let messageId = '';
  let sentDone = false;

  const dispatchEvent = (out: string[]) => {
    if (dataLines.length === 0) {
      currentEvent = '';
      return;
    }
    const rawData = dataLines.join('\n').trim();
    const evtName = currentEvent.trim();
    currentEvent = '';
    dataLines = [];

    if (!rawData || rawData === '[DONE]') {
      if (!sentDone) {
        sentDone = true;
        out.push('data: [DONE]\n\n');
      }
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof parsed.type === 'string' ? parsed.type : evtName;

    if (type === 'message_start') {
      const msg = parsed.message as { id?: unknown } | undefined;
      if (typeof msg?.id === 'string') {
        messageId = msg.id;
      }
      return;
    }

    if (type === 'content_block_delta') {
      const delta = parsed.delta as {
        type?: unknown;
        text?: unknown;
        thinking?: unknown;
      } | undefined;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text) {
        out.push(
          `data: ${JSON.stringify({
            ...(messageId ? { id: messageId } : {}),
            choices: [{ index: 0, delta: { content: delta.text } }],
          })}\n\n`
        );
      } else if (
        delta?.type === 'thinking_delta' &&
        typeof delta.thinking === 'string' &&
        delta.thinking
      ) {
        out.push(
          `data: ${JSON.stringify({
            ...(messageId ? { id: messageId } : {}),
            choices: [{ index: 0, delta: { reasoning_content: delta.thinking } }],
          })}\n\n`
        );
      }
      return;
    }

    if (type === 'message_stop') {
      if (!sentDone) {
        sentDone = true;
        out.push('data: [DONE]\n\n');
      }
      return;
    }

    if (type === 'error') {
      const errObj = parsed.error as { message?: unknown } | undefined;
      const errMsg =
        (typeof errObj?.message === 'string' && errObj.message) ||
        (typeof parsed.message === 'string' && parsed.message) ||
        'Anthropic stream error';
      out.push(`event: error\ndata: ${JSON.stringify({ message: errMsg })}\n\n`);
    }
  };

  const processLine = (rawLine: string, out: string[]) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      dispatchEvent(out);
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  };

  return {
    push(chunk: string): string[] {
      const out: string[] = [];
      buffer += chunk;
      let nlIdx = buffer.indexOf('\n');
      while (nlIdx !== -1) {
        processLine(buffer.slice(0, nlIdx), out);
        buffer = buffer.slice(nlIdx + 1);
        nlIdx = buffer.indexOf('\n');
      }
      return out;
    },
    flush(): string[] {
      const out: string[] = [];
      if (buffer.length > 0) {
        processLine(buffer, out);
        buffer = '';
      }
      dispatchEvent(out);
      return out;
    },
    hasSentDone(): boolean {
      return sentDone;
    },
  };
}

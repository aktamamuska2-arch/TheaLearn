import express from 'express';
import http from 'http';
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
import { GoogleGenAI } from '@google/genai';
import {
  ANTHROPIC_API_VERSION,
  convertAnthropicToOpenAiResponse,
  convertOpenAiToAnthropicPayload,
  createAnthropicSseTranslator,
  detectCustomApiFormat,
  normalizeCustomApiFormat,
  validateCustomBaseUrlSyntax,
} from './src/utils/customProvider.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiInteractionOutputs,
  extractGeminiThoughtDelta,
  GEMINI_DEFAULT_MODEL,
  GEMINI_PRIORITY_MODELS,
  resolveGeminiModelId,
} from './src/utils/geminiSmartRouter.ts';
import { extractNormalizedUsage } from './src/utils/geminiQuotaTime.ts';
import { sharedServerQuotaLedger } from './server/quotaLedger.ts';
import { isPrivateIpAddress, toSafeHttpUrl } from './src/utils/safeUrl.ts';
import type { CustomApiFormat } from './src/types.ts';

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
const GROQ_OPENAI_BASE = 'https://api.groq.com/openai/v1';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com';
const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b';
const GROQ_NON_CHAT_MODEL_RE = /whisper|tts|orpheus|guard|safeguard/i;
const GEMINI_NON_CHAT_MODEL_RE = /embedding|imagen|veo|lyria|tts|transcribe|live|robotics|computer-use|aqa|gemma/i;

const GEMINI_CURATED_MODELS = [...GEMINI_PRIORITY_MODELS];

type UpstreamProvider = 'coarena' | 'groq' | 'gemini' | 'custom';

interface ResolvedUpstreamConfig {
  provider: UpstreamProvider;
  apiKey: string;
  baseUrl: string;
  displayName: string;
  apiFormat: CustomApiFormat;
  customUrlError?: string;
}

function resolveUpstreamConfig(req: express.Request): ResolvedUpstreamConfig {
  const headerProviderRaw =
    typeof req.headers['x-ai-provider'] === 'string'
      ? req.headers['x-ai-provider'].trim().toLowerCase()
      : '';
  const rawKey =
    (typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '') ||
    (typeof req.headers['x-coarena-key'] === 'string' ? req.headers['x-coarena-key'].trim() : '');
  const lowerKey = rawKey.toLowerCase();

  // Explicit Custom mode always takes precedence so users can route any key prefix through their own gateway.
  // Never attach server-side GROQ_API_KEY or GEMINI_API_KEY to a custom endpoint.
  if (headerProviderRaw === 'custom' || lowerKey.startsWith('sk-')) {
    const explicitBaseUrl =
      typeof req.headers['x-ai-base-url'] === 'string' ? req.headers['x-ai-base-url'].trim() : '';
    const hasExplicitBaseUrl = explicitBaseUrl.length > 0;
    const rawBaseUrl = hasExplicitBaseUrl ? explicitBaseUrl : 'https://api.deepseek.com/v1';
    const explicitFormat = normalizeCustomApiFormat(req.headers['x-ai-format']);
    const apiFormat = explicitFormat ?? detectCustomApiFormat(rawBaseUrl, undefined, rawKey);
    const syntax = validateCustomBaseUrlSyntax(rawBaseUrl, apiFormat);
    const shouldReportUrlError = !syntax.ok && (hasExplicitBaseUrl || headerProviderRaw === 'custom');
    return {
      provider: 'custom',
      apiKey: rawKey,
      baseUrl: syntax.ok ? syntax.normalized : '',
      displayName: apiFormat === 'anthropic' ? 'Custom AI (Anthropic)' : 'DeepSeek / Custom AI (OpenAI)',
      apiFormat,
      ...(shouldReportUrlError ? { customUrlError: syntax.error } : {}),
    };
  }

  let provider: UpstreamProvider = 'coarena';
  if (lowerKey.startsWith('gsk_')) {
    provider = 'groq';
  } else if (rawKey.startsWith('AQ.') || rawKey.startsWith('AIza')) {
    provider = 'gemini';
  } else if (lowerKey.startsWith('coa_') || lowerKey.startsWith('ca_')) {
    provider = 'coarena';
  } else if (headerProviderRaw === 'groq') {
    provider = 'groq';
  } else if (headerProviderRaw === 'gemini') {
    provider = 'gemini';
  }

  const envGroqKey = typeof process.env.GROQ_API_KEY === 'string' ? process.env.GROQ_API_KEY.trim() : '';
  const envGeminiKey = typeof process.env.GEMINI_API_KEY === 'string' ? process.env.GEMINI_API_KEY.trim() : '';
  const apiKey =
    rawKey ||
    (provider === 'groq' ? envGroqKey : provider === 'gemini' ? envGeminiKey : '');

  return {
    provider,
    apiKey,
    baseUrl:
      provider === 'groq'
        ? GROQ_OPENAI_BASE
        : provider === 'gemini'
        ? GEMINI_API_BASE
        : COARENA_OPENAI_BASE,
    displayName:
      provider === 'groq'
        ? 'Groq API'
        : provider === 'gemini'
        ? 'Google AI Studio'
        : 'Coarena AI',
    apiFormat: 'openai',
  };
}

function formatUpstreamFetchError(error: unknown, displayName: string, isCustom: boolean): string {
  const msg = error instanceof Error ? error.message : String(error || '');
  const causeMsg =
    error && typeof error === 'object' && 'cause' in error
      ? String(((error as { cause?: { message?: unknown } }).cause?.message) || '')
      : '';
  const combined = `${msg} ${causeMsg}`.toLowerCase();
  if (isCustom && combined.includes('redirect')) {
    return 'Base URL kustom melakukan redirect (diblokir demi keamanan API key). Gunakan URL endpoint langsung.';
  }
  return msg || `Network error reaching ${displayName}`;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      retryOptions: {
        // Fail fast so our multi-account & 7-model smart router handles 429/503 failover immediately
        attempts: 1,
        initialDelay: 0.4,
        maxDelay: 1.0,
      },
    },
  });
}

type GeminiInputPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type?: string; data?: string; uri?: string };

function toGeminiContentParts(content: unknown): GeminiInputPart[] {
  if (typeof content === 'string') {
    return content ? [{ type: 'text', text: content }] : [];
  }
  if (!Array.isArray(content)) return [];
  const parts: GeminiInputPart[] = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { type?: unknown; text?: unknown; image_url?: { url?: unknown } };
    if (rec.type === 'text' && typeof rec.text === 'string' && rec.text) {
      parts.push({ type: 'text', text: rec.text });
    } else if (rec.type === 'image_url' && typeof rec.image_url?.url === 'string') {
      const url = rec.image_url.url.trim();
      const dataUriMatch = url.match(/^data:([^;]+);base64,(.+)$/i);
      if (dataUriMatch) {
        parts.push({
          type: 'image',
          mime_type: dataUriMatch[1],
          data: dataUriMatch[2],
        });
      } else if (url.startsWith('https://')) {
        parts.push({ type: 'image', uri: url });
      }
    }
  }
  return parts;
}

function convertMessagesToGeminiInput(messages: unknown[]): {
  systemInstruction?: string;
  input: string | Array<GeminiInputPart | { type: 'user_input' | 'model_output'; content: GeminiInputPart[] }>;
} {
  const systemParts: string[] = [];
  const turns: Array<{ role: 'user' | 'assistant'; parts: GeminiInputPart[] }> = [];

  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const role = (msg as { role?: unknown }).role;
    const content = (msg as { content?: unknown }).content;
    if (role === 'system') {
      const text =
        typeof content === 'string'
          ? content.trim()
          : toGeminiContentParts(content)
              .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
              .map((p) => p.text)
              .join('\n')
              .trim();
      if (text) systemParts.push(text);
    } else if (role === 'user' || role === 'assistant') {
      const parts = toGeminiContentParts(content);
      if (parts.length > 0) {
        turns.push({ role, parts });
      }
    }
  }

  const systemInstruction = systemParts.length > 0 ? systemParts.join('\n\n') : undefined;

  if (turns.length === 0) {
    return { systemInstruction, input: '' };
  }

  if (turns.length === 1 && turns[0].role === 'user') {
    const onlyText = turns[0].parts.every((p) => p.type === 'text');
    if (onlyText) {
      return {
        systemInstruction,
        input: turns[0].parts.map((p) => (p as { type: 'text'; text: string }).text).join('\n'),
      };
    }
    return { systemInstruction, input: turns[0].parts };
  }

  return {
    systemInstruction,
    input: turns.map((t) => ({
      type: t.role === 'assistant' ? ('model_output' as const) : ('user_input' as const),
      content: t.parts,
    })),
  };
}

// Gemini interaction extraction helpers are imported from ./src/utils/geminiSmartRouter.ts

function sanitizePublicErrorMessage(raw: string, maxLen = 400): string {
  return String(raw || '')
    .replace(/(AQ\.|AIza|sk-|gsk_|coa_|ca_)[A-Za-z0-9._-]{6,}/gi, '[redacted]')
    .slice(0, maxLen);
}

function sanitizeErrorPayload(payload: unknown): unknown {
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

const API_RATE_WINDOW_MS = 60_000;
const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();

function createApiRateLimiter(maxPerMinute: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = (req.ip || req.socket?.remoteAddress || 'local').slice(0, 64);
    const key = `${ip}:${req.baseUrl || req.path.split('/').slice(0, 3).join('/')}`;
    const now = Date.now();
    if (apiRateBuckets.size > 500) {
      for (const [k, v] of apiRateBuckets.entries()) {
        if (v.resetAt <= now) apiRateBuckets.delete(k);
      }
    }
    const existing = apiRateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      apiRateBuckets.set(key, { count: 1, resetAt: now + API_RATE_WINDOW_MS });
      next();
      return;
    }
    if (existing.count >= maxPerMinute) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: {
          message: `Terlalu banyak permintaan ke server (${retrySec} dtk). Coba sebentar lagi.`,
          code: 'local_rate_limited',
        },
      });
      return;
    }
    existing.count += 1;
    next();
  };
}

async function readTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  const buf = await readStreamWithLimit(response, maxBytes);
  return buf.toString('utf-8');
}

const MAX_UPSTREAM_JSON_BYTES = 4 * 1024 * 1024;
const MAX_UPSTREAM_ERROR_BYTES = 64 * 1024;

function parseGeminiSdkError(err: unknown): { status: number; message: string; retryAfterSec?: number } {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Google AI Studio error');
  let status = typeof (err as { status?: unknown })?.status === 'number' ? ((err as { status: number }).status) : 500;
  let message = rawMsg;

  // Try extracting structured JSON error embedded in SDK error message
  const jsonStart = rawMsg.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMsg.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        message = parsed.error.message;
      }
      if (typeof parsed?.error?.code === 'number') {
        status = parsed.error.code;
      }
    } catch {
      // keep raw message
    }
  }

  const lower = message.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied')
  ) {
    status = 401;
  } else if (lower.includes('resource_exhausted') || lower.includes('quota')) {
    status = 429;
  } else if (
    lower.includes('503 ') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  ) {
    status = 503;
  } else if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('aborted')) {
    status = 504;
  }

  if (status < 400 || status > 599) status = 500;
  const retryMatch = message.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  const retryAfterSec = retryMatch ? Math.min(180, Math.ceil(Number.parseFloat(retryMatch[1]))) : undefined;

  return { status, message: sanitizePublicErrorMessage(message), retryAfterSec };
}

function messagesMentionJson(messages: unknown[]): boolean {
  return messages.some((msg) => {
    if (!msg || typeof msg !== 'object') return false;
    const content = (msg as { content?: unknown }).content;
    if (typeof content === 'string') {
      return content.toLowerCase().includes('json');
    }
    if (Array.isArray(content)) {
      return content.some(
        (part) =>
          part &&
          typeof part === 'object' &&
          typeof (part as { text?: unknown }).text === 'string' &&
          ((part as { text: string }).text).toLowerCase().includes('json')
      );
    }
    return false;
  });
}

const GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';
const GROQ_FREE_TPM_SAFE_CEILING = 7200; // Leaves safety headroom under Groq's 8,000 TPM rolling bucket
const GROQ_FREE_MAX_PROMPT_TOKENS = 5400;
const GROQ_QWEN_SAFE_OTPM_CAP = 920; // Keeps reservation strictly under qwen/qwen3.8-27b's 1,000 OTPM free cap

function messagesContainImage(messages: unknown[]): boolean {
  return messages.some((msg) => {
    if (!msg || typeof msg !== 'object') return false;
    const content = (msg as { content?: unknown }).content;
    return (
      Array.isArray(content) &&
      content.some((part) => part && typeof part === 'object' && (part as { type?: unknown }).type === 'image_url')
    );
  });
}

function estimateMessagesTokens(messages: unknown[]): number {
  let chars = 0;
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;
    const content = (msg as { content?: unknown }).content;
    if (typeof content === 'string') {
      chars += content.length;
    } else if (Array.isArray(content)) {
      for (const part of content) {
        if (!part || typeof part !== 'object') continue;
        if (typeof (part as { text?: unknown }).text === 'string') {
          chars += (part as { text: string }).text.length;
        } else if ((part as { type?: unknown }).type === 'image_url') {
          chars += 900; // Approximate image token overhead
        }
      }
    }
    chars += 40;
  }
  return Math.ceil(chars / 3.2);
}

function trimMessagesForGroqBudget(messages: unknown[]): unknown[] {
  const est = estimateMessagesTokens(messages);
  if (est <= GROQ_FREE_MAX_PROMPT_TOKENS) {
    return messages;
  }
  const cloned = messages.map((m) => (m && typeof m === 'object' ? { ...(m as Record<string, unknown>) } : m));
  const excessChars = Math.ceil((est - GROQ_FREE_MAX_PROMPT_TOKENS) * 3.3);

  // Trim middle of the longest string user message (falling back to system) to keep instructions & tail intact
  let targetIdx = -1;
  let longestLen = 0;
  for (let i = 0; i < cloned.length; i++) {
    const item = cloned[i];
    if (item && typeof item === 'object' && (item as { role?: unknown }).role === 'user' && typeof (item as { content?: unknown }).content === 'string') {
      const len = (item as { content: string }).content.length;
      if (len > longestLen) {
        longestLen = len;
        targetIdx = i;
      }
    }
  }
  if (targetIdx >= 0 && longestLen > 1200) {
    const raw = (cloned[targetIdx] as { content: string }).content;
    const targetLen = Math.max(1000, raw.length - excessChars);
    const headLen = Math.floor(targetLen * 0.65);
    const tailLen = Math.max(250, targetLen - headLen);
    (cloned[targetIdx] as { content: string }).content =
      `${raw.slice(0, headLen)}\n\n[... bagian tengah diringkas otomatis agar muat batas kuota 8.000 token/menit Groq ...]\n\n${raw.slice(-tailLen)}`;
  }
  return cloned;
}

type ReasoningControlMode = 'disabled' | 'low' | 'default';

function normalizeReasoningMode(raw: unknown): ReasoningControlMode | undefined {
  if (raw === 'disabled' || raw === 'low' || raw === 'default') {
    return raw;
  }
  return undefined;
}

function isReasoningHeavyModel(modelId: string): boolean {
  const lower = (modelId || '').toLowerCase();
  return /(deepseek|reasoner|\br1\b|v4\.?\d|thinking|\bqwq\b|\bo1\b|\bo3\b)/i.test(lower);
}

function buildUpstreamChatPayload(params: {
  provider: UpstreamProvider;
  model: string;
  messages: unknown[];
  temperature: number;
  maxTokens: number;
  responseFormat?: Record<string, unknown>;
  includeResponseFormat: boolean;
  includeReasoningEffort: boolean;
  reasoningMode?: ReasoningControlMode;
  stream: boolean;
}): Record<string, unknown> {
  const {
    provider,
    model,
    messages,
    temperature,
    maxTokens,
    responseFormat,
    includeResponseFormat,
    includeReasoningEffort,
    reasoningMode,
    stream,
  } = params;
  const hasVision = messagesContainImage(messages);
  const resolvedModel = provider === 'groq' && hasVision ? GROQ_VISION_MODEL : model;

  const isJsonObjectMode =
    includeResponseFormat &&
    Boolean(responseFormat) &&
    (responseFormat as { type?: unknown }).type === 'json_object';

  const budgetedMessages = provider === 'groq' ? trimMessagesForGroqBudget(messages) : messages;
  const finalMessages =
    provider === 'groq' && isJsonObjectMode && !messagesMentionJson(budgetedMessages)
      ? [{ role: 'system', content: 'Respond strictly in valid JSON.' }, ...budgetedMessages]
      : budgetedMessages;

  const lowerResolvedModel = resolvedModel.toLowerCase();
  const isDeepSeekReasoner = lowerResolvedModel.includes('reasoner');

  const payload: Record<string, unknown> = {
    model: resolvedModel,
    messages: finalMessages,
    ...(isDeepSeekReasoner ? {} : { temperature }),
  };

  if (provider === 'groq') {
    const lowerModel = resolvedModel.toLowerCase();
    const isGptOss120 = lowerModel.startsWith('openai/gpt-oss-120b');
    const isGptOss20 = lowerModel.startsWith('openai/gpt-oss-20b');
    const isQwen38 = lowerModel.startsWith('qwen/qwen3');

    // Keep prompt + reserved output strictly inside Groq's 8,000 TPM rolling bucket to avoid instant 6-slot 429 cascades
    const estPromptTokens = estimateMessagesTokens(finalMessages);
    const availableForOutput = Math.max(380, GROQ_FREE_TPM_SAFE_CEILING - estPromptTokens);

    if (isQwen38) {
      payload.max_completion_tokens = Math.min(GROQ_QWEN_SAFE_OTPM_CAP, maxTokens, availableForOutput);
      if (includeReasoningEffort) {
        payload.reasoning_effort = hasVision ? 'none' : 'low';
        if (!hasVision) {
          payload.reasoning_format = 'parsed';
        }
      }
    } else if (isGptOss120) {
      payload.max_completion_tokens = Math.min(3400, maxTokens, availableForOutput);
      if (includeReasoningEffort) {
        payload.reasoning_effort = 'medium';
      }
    } else if (isGptOss20) {
      payload.max_completion_tokens = Math.min(3000, maxTokens, availableForOutput);
      if (includeReasoningEffort) {
        payload.reasoning_effort = 'low';
      }
    } else {
      payload.max_completion_tokens = Math.min(2800, maxTokens, availableForOutput);
    }
  } else {
    // Ensure always-on reasoning models (e.g. DeepSeek V4/R1/Reasoner) have enough headroom
    // so reasoning_content never starves final content down to empty string.
    const needsReasoningHeadroom =
      isReasoningHeavyModel(resolvedModel) &&
      reasoningMode !== 'disabled' &&
      maxTokens > 512;
    payload.max_tokens = needsReasoningHeadroom
      ? Math.max(maxTokens, 6144)
      : maxTokens;

    if (includeReasoningEffort && reasoningMode && reasoningMode !== 'default') {
      if (reasoningMode === 'disabled') {
        // NEVER send reasoning_effort: "none" to OpenAI-compatible DeepSeek gateways (can trigger 503);
        // thinking: { type: "disabled" } is the safe fast-JSON toggle.
        payload.thinking = { type: 'disabled' };
      } else if (reasoningMode === 'low') {
        payload.reasoning_effort = 'low';
      }
    }
  }

  if (includeResponseFormat && responseFormat) {
    payload.response_format = responseFormat;
  }
  if (stream) {
    payload.stream = true;
  }
  return payload;
}

function shouldRetryWithoutOptionalParams(
  status: number,
  errText: string,
  hadThinkingControl = false
): boolean {
  // Some gateways reject thinking/reasoning_effort with 400/422 or temporary 503
  if (hadThinkingControl && (status === 400 || status === 422 || status === 503)) {
    return true;
  }
  if (status !== 400 && status !== 422) return false;
  const lower = errText.toLowerCase();
  return (
    lower.includes('response_format') ||
    lower.includes('json_object') ||
    lower.includes('json_validate_failed') ||
    lower.includes('failed to generate json') ||
    lower.includes('failed to validate json') ||
    lower.includes('failed_generation') ||
    lower.includes('reasoning_effort') ||
    lower.includes('reasoning_format') ||
    lower.includes('thinking') ||
    lower.includes('unsupported') ||
    lower.includes('not supported') ||
    lower.includes('invalid_request') ||
    lower.includes('temperature') ||
    lower.includes('param')
  );
}

function parseRetryAfterSec(upstream: Response, errorText?: string): number | undefined {
  const raw = upstream.headers.get('retry-after');
  if (raw) {
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(180, Math.ceil(parsed));
    }
  }
  if (errorText) {
    const minSec = errorText.match(/try again in\s+(\d+)m(\d+(?:\.\d+)?)s/i);
    if (minSec) {
      const total = Number.parseInt(minSec[1], 10) * 60 + Number.parseFloat(minSec[2]);
      if (Number.isFinite(total) && total > 0) return Math.min(180, Math.ceil(total));
    }
    const secOnly = errorText.match(/try again in\s+(\d+(?:\.\d+)?)s/i);
    if (secOnly) {
      const val = Number.parseFloat(secOnly[1]);
      if (Number.isFinite(val) && val > 0) return Math.min(180, Math.ceil(val));
    }
  }
  return undefined;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB max
  },
});

// Private/reserved IP validation is imported from ./src/utils/safeUrl.ts (shared & unit-tested).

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

async function assertSafeCustomUpstreamUrl(cfg: ResolvedUpstreamConfig): Promise<string | null> {
  if (cfg.provider !== 'custom') return null;
  if (cfg.customUrlError || !cfg.baseUrl) {
    return cfg.customUrlError || 'Base URL wajib diisi untuk mode Custom.';
  }
  try {
    const parsed = await assertPublicHttpUrl(cfg.baseUrl);
    if (parsed.protocol !== 'https:') {
      return 'Base URL kustom harus menggunakan https:// agar API key aman.';
    }
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Base URL kustom tidak valid.';
  }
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
          const rawLink = decodeBasicHtmlEntities((linkM?.[1] || '').trim());
          const url = toSafeHttpUrl(rawLink);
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
          const rawLink = decodeBasicHtmlEntities((linkM?.[1] || '').trim());
          const url = toSafeHttpUrl(rawLink);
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
  if (envPort > 0) {
    return envPort;
  }
  const nginxPort = Number(process.env.NGINX_PORT || 0);
  if (nginxPort > 0) {
    return nginxPort;
  }
  return Number(process.env.DEFAULT_APP_PORT || 3000);
}

async function startServer() {
  const app = express();
  const PORT = resolveServerPort();

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // Restrict browser features while keeping iframe embedding compatible with preview environments
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '20mb' }));
  app.use(['/api/coarena', '/api/ai', '/api/research', '/api/extract'], createApiRateLimiter(180));
  app.use('/api/gemini/quota', createApiRateLimiter(600));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Cloud Run and container probe endpoint
  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true, uptime: process.uptime() });
  });

  // Provider configuration status (exposes boolean flag only, never secrets)
  app.get('/api/providers/status', (_req, res) => {
    res.status(200).json({
      coarena: {
        baseUrl: COARENA_OPENAI_BASE,
      },
      groq: {
        baseUrl: GROQ_OPENAI_BASE,
        serverKeyConfigured: Boolean(process.env.GROQ_API_KEY?.trim()),
        defaultModel: GROQ_DEFAULT_MODEL,
      },
      gemini: {
        baseUrl: GEMINI_API_BASE,
        serverKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        defaultModel: GEMINI_DEFAULT_MODEL,
      },
      custom: {
        supportedFormats: ['openai', 'anthropic'],
      },
    });
  });

  // Shared backend Gemini quota ledger (strictly secret-free metadata only)
  app.get('/api/gemini/quota/state', async (_req, res) => {
    try {
      const state = await sharedServerQuotaLedger.getState();
      res.status(200).json(state);
    } catch {
      res.status(500).json({ error: { message: 'Failed to read quota ledger state.' } });
    }
  });

  app.post('/api/gemini/quota/reserve', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.modelId !== 'string') {
      res.status(400).json({ error: { message: 'modelId is required.' } });
      return;
    }
    try {
      const result = await sharedServerQuotaLedger.reserve({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: typeof body.leaseId === 'string' ? body.leaseId : undefined,
        inputEstimated: typeof body.inputEstimated === 'number' ? body.inputEstimated : undefined,
      });
      res.status(result.ok ? 200 : result.httpStatus || 429).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to reserve quota bucket.' } });
    }
  });

  app.post('/api/gemini/quota/dispatch', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.modelId !== 'string' || typeof body.leaseId !== 'string') {
      res.status(400).json({ error: { message: 'modelId and leaseId are required.' } });
      return;
    }
    try {
      const result = await sharedServerQuotaLedger.dispatch({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: body.leaseId,
        inputEstimated: typeof body.inputEstimated === 'number' ? body.inputEstimated : undefined,
      });
      res.status(result.ok ? 200 : result.httpStatus || 400).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to mark quota dispatch.' } });
    }
  });

  app.post('/api/gemini/quota/release', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.modelId !== 'string' || typeof body.leaseId !== 'string') {
      res.status(400).json({ error: { message: 'modelId and leaseId are required.' } });
      return;
    }
    try {
      const result = await sharedServerQuotaLedger.release({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: body.leaseId,
      });
      res.status(result.ok ? 200 : result.httpStatus || 409).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to release quota lease.' } });
    }
  });

  app.post('/api/gemini/quota/settle', async (req, res) => {
    const body = req.body;
    const validOutcomes = new Set([
      'success',
      'failed',
      'aborted_before_dispatch',
      'aborted_after_dispatch',
      'uncertain',
    ]);
    if (
      !body ||
      typeof body !== 'object' ||
      typeof body.modelId !== 'string' ||
      typeof body.leaseId !== 'string' ||
      !validOutcomes.has(body.outcome)
    ) {
      res.status(400).json({ error: { message: 'modelId, leaseId, and valid outcome are required.' } });
      return;
    }
    try {
      const result = await sharedServerQuotaLedger.settle({
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        modelId: body.modelId,
        slotIndex: typeof body.slotIndex === 'number' ? body.slotIndex : undefined,
        leaseId: body.leaseId,
        outcome: body.outcome,
        usage: body.usage,
        inputEstimated: typeof body.inputEstimated === 'number' ? body.inputEstimated : undefined,
        cooldownMs: typeof body.cooldownMs === 'number' ? body.cooldownMs : undefined,
        dailyExhausted: Boolean(body.dailyExhausted),
        errorMsg: typeof body.errorMsg === 'string' ? body.errorMsg : undefined,
        trace: body.trace && typeof body.trace === 'object' ? body.trace : undefined,
      });
      res.status(result.ok ? 200 : result.httpStatus || 400).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to settle quota lease.' } });
    }
  });

  app.post('/api/gemini/quota/capabilities', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || typeof body.projectId !== 'string' || !Array.isArray(body.availableModels)) {
      res.status(400).json({ error: { message: 'projectId and availableModels array are required.' } });
      return;
    }
    try {
      const result = await sharedServerQuotaLedger.updateCapabilities({
        projectId: body.projectId,
        availableModels: body.availableModels.slice(0, 200),
      });
      res.status(200).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to update model capabilities.' } });
    }
  });

  app.post('/api/gemini/quota/reset', async (_req, res) => {
    try {
      const result = await sharedServerQuotaLedger.reset();
      res.status(200).json(result);
    } catch {
      res.status(500).json({ error: { message: 'Failed to reset quota ledger.' } });
    }
  });

  // Live models list proxy (Coarena, Groq, Google AI Studio & Custom)
  app.get(['/api/coarena/models', '/api/ai/models'], async (req, res) => {
    const cfg = resolveUpstreamConfig(req);
    const customErr = await assertSafeCustomUpstreamUrl(cfg);
    if (customErr) {
      res.status(400).json({ error: { message: customErr, code: 'invalid_custom_base_url' }, provider: 'custom' });
      return;
    }

    if (cfg.provider === 'gemini') {
      if (!cfg.apiKey) {
        res.status(401).json({
          error: {
            message: 'Google AI Studio API key is missing.',
            code: 'missing_api_key',
          },
        });
        return;
      }

      try {
        const ai = createGeminiClient(cfg.apiKey);
        const pager = await ai.models.list({ config: { pageSize: 50 } });
        const seenIds = new Set<string>();
        const normalized: Array<{
          id: string;
          provider: 'gemini';
          owned_by: string;
          source?: 'curated' | 'discovered';
          capabilityStatus?: 'supported' | 'unsupported' | 'unknown';
        }> = [];

        for (const id of GEMINI_CURATED_MODELS) {
          seenIds.add(id);
          normalized.push({
            id,
            provider: 'gemini',
            owned_by: 'google-ai-studio',
            source: 'curated',
            capabilityStatus: 'unknown',
          });
        }

        const liveIds: string[] = [];
        const modelStatuses: Record<string, 'supported' | 'unsupported' | 'unknown'> = {};
        const classifyTextGenerationCapability = (
          item: Record<string, unknown>
        ): 'supported' | 'unsupported' | 'unknown' => {
          const actions = Array.isArray(item.supportedActions)
            ? item.supportedActions
            : Array.isArray(item.supportedGenerationMethods)
            ? item.supportedGenerationMethods
            : null;
          // Unknown capability metadata MUST NOT be treated as supported
          if (!actions || actions.length === 0) return 'unknown';
          return actions.some((a) => {
            const s = String(a || '').toLowerCase();
            return s.includes('generatecontent') || s.includes('interaction') || s.includes('chat');
          })
            ? 'supported'
            : 'unsupported';
        };

        const rawModels: Array<Record<string, unknown>> = [];
        const pagerPage = (pager as unknown as { page?: unknown }).page;
        try {
          if (pager && typeof (pager as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function') {
            for await (const modelItem of pager as unknown as AsyncIterable<Record<string, unknown>>) {
              if (modelItem && typeof modelItem === 'object') rawModels.push(modelItem);
              if (rawModels.length >= 200) break;
            }
          } else if (Array.isArray(pagerPage)) {
            rawModels.push(...(pagerPage as Array<Record<string, unknown>>));
          }
        } catch {
          if (Array.isArray(pagerPage)) {
            rawModels.push(...(pagerPage as Array<Record<string, unknown>>));
          }
        }

        for (const item of rawModels) {
          const rawName = typeof item?.name === 'string' ? item.name : '';
          const cleanId = rawName.replace(/^models\//i, '').trim();
          if (!cleanId || GEMINI_NON_CHAT_MODEL_RE.test(cleanId)) {
            continue;
          }
          const capStatus = classifyTextGenerationCapability(item);
          modelStatuses[cleanId.toLowerCase()] = capStatus;
          if (capStatus === 'unsupported') {
            continue;
          }
          if (capStatus === 'supported') {
            liveIds.push(cleanId);
          }
          const existing = normalized.find((m) => m.id === cleanId);
          if (existing) {
            existing.source = 'discovered';
            existing.capabilityStatus = capStatus;
          } else if (!seenIds.has(cleanId)) {
            seenIds.add(cleanId);
            normalized.push({
              id: cleanId,
              provider: 'gemini',
              owned_by: 'google-ai-studio',
              source: 'discovered',
              capabilityStatus: capStatus,
            });
          }
        }

        const headerProjectId =
          typeof req.headers['x-project-id'] === 'string' ? req.headers['x-project-id'].trim() : '';
        if (headerProjectId && (liveIds.length > 0 || Object.keys(modelStatuses).length > 0)) {
          await sharedServerQuotaLedger
            .updateCapabilities({
              projectId: headerProjectId,
              availableModels: liveIds,
              modelStatuses,
            })
            .catch(() => undefined);
        }

        res.status(200).json({
          data: normalized,
          availableIds: liveIds,
          modelStatuses,
          provider: 'gemini',
        });
        return;
      } catch (err) {
        const mapped = parseGeminiSdkError(err);
        res.status(mapped.status).json({
          error: { message: mapped.message },
          provider: 'gemini',
        });
        return;
      }
    }

    try {
      const isCustom = cfg.provider === 'custom';
      const isAnthropic = isCustom && cfg.apiFormat === 'anthropic';
      if (isCustom && !cfg.apiKey) {
        res.status(401).json({
          error: { message: `${cfg.displayName} API key is missing.`, code: 'missing_api_key' },
          provider: 'custom',
        });
        return;
      }
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (isAnthropic) {
        headers['x-api-key'] = cfg.apiKey;
        headers['anthropic-version'] = ANTHROPIC_API_VERSION;
      } else if (cfg.apiKey) {
        headers['Authorization'] = `Bearer ${cfg.apiKey}`;
      }

      const upstream = await fetch(`${cfg.baseUrl}/models`, {
        method: 'GET',
        signal: AbortSignal.timeout(20000),
        redirect: isCustom ? 'error' : 'follow',
        headers,
      });

      const text = await readTextWithLimit(
        upstream,
        upstream.ok ? MAX_UPSTREAM_JSON_BYTES : MAX_UPSTREAM_ERROR_BYTES
      );
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = { error: { message: sanitizePublicErrorMessage(text) || `Invalid JSON from ${cfg.displayName} /models` } };
      }

      if (upstream.ok && json && typeof json === 'object' && Array.isArray((json as { data?: unknown[] }).data)) {
        const rawList = (json as { data: Array<Record<string, unknown>> }).data;
        const normalized = rawList
          .filter((item) => {
            const id = typeof item?.id === 'string' ? item.id : '';
            if (!id) return false;
            if (cfg.provider === 'groq' && GROQ_NON_CHAT_MODEL_RE.test(id)) {
              return false;
            }
            return true;
          })
          .map((item) => ({ ...item, provider: cfg.provider }));
        res.status(upstream.status).json({ ...(json as Record<string, unknown>), data: normalized, provider: cfg.provider });
        return;
      }

      res.status(upstream.status).json(json);
    } catch (error) {
      res.status(502).json({
        error: {
          message: formatUpstreamFetchError(error, cfg.displayName, cfg.provider === 'custom'),
        },
        provider: cfg.provider,
      });
    }
  });

  // Chat completions proxy (Coarena, Groq, Google AI Studio & Custom OpenAI/Anthropic)
  app.post(['/api/coarena/chat', '/api/ai/chat'], async (req, res) => {
    const cfg = resolveUpstreamConfig(req);
    const customErr = await assertSafeCustomUpstreamUrl(cfg);
    if (customErr) {
      res.status(400).json({ error: { message: customErr, code: 'invalid_custom_base_url' }, provider: 'custom' });
      return;
    }
    if (!cfg.apiKey) {
      res.status(401).json({
        error: {
          message: `${cfg.displayName} API key is missing.`,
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
        ? Math.max(64, Math.min(24000, Math.round(body.max_tokens)))
        : 2400;
    const responseFormat =
      body.response_format && typeof body.response_format === 'object'
        ? (body.response_format as Record<string, unknown>)
        : undefined;
    const reasoningMode = normalizeReasoningMode(body.reasoning_mode);

    const geminiSdkTimeoutMs = maxTokens <= 1500 ? 75000 : 100000;
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(new Error('timeout')),
      cfg.provider === 'gemini' ? geminiSdkTimeoutMs + 5000 : 105000
    );
    const onResClose = () => {
      if (!res.writableEnded) {
        controller.abort(new Error('client_closed'));
      }
    };
    res.on('close', onResClose);

    if (cfg.provider === 'gemini') {
      const resolvedModel = resolveGeminiModelId(body.model);
      const { systemInstruction, input } = convertMessagesToGeminiInput(body.messages);
      const safeInput = input === '' ? ' ' : input;
      const rfType = (responseFormat as { type?: unknown } | undefined)?.type;
      const wantsJson = rfType === 'json_object' || rfType === 'json_schema';
      const requestedSummaries =
        typeof body.thinking_summaries === 'boolean' ? body.thinking_summaries : undefined;
      const ai = createGeminiClient(cfg.apiKey);

      const runInteraction = async (
        useJsonFormat: boolean,
        useThinkingLevel: boolean,
        useThinkingSummaries: boolean
      ) => {
        const genCfg = buildGeminiGenerationConfig({
          modelId: resolvedModel,
          reasoningMode,
          thinkingSummaries: requestedSummaries,
          useThinkingLevel,
          useThinkingSummaries,
        });
        return ai.interactions.create(
          {
            model: resolvedModel,
            input: safeInput as Parameters<typeof ai.interactions.create>[0]['input'],
            ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
            ...(genCfg ? { generation_config: genCfg } : {}),
            ...(useJsonFormat
              ? { response_format: { type: 'text' as const, mime_type: 'application/json' } }
              : {}),
            store: false,
          },
          { signal: controller.signal, timeout: geminiSdkTimeoutMs }
        );
      };

      try {
        let interaction;
        let useJson = wantsJson;
        let useThinking = Boolean(
          buildGeminiGenerationConfig({
            modelId: resolvedModel,
            reasoningMode,
            thinkingSummaries: false,
          })?.thinking_level
        );
        let useSummaries = Boolean(
          buildGeminiGenerationConfig({
            modelId: resolvedModel,
            reasoningMode,
            thinkingSummaries: requestedSummaries,
            useThinkingLevel: false,
          })?.thinking_summaries
        );

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            interaction = await runInteraction(useJson, useThinking, useSummaries);
            break;
          } catch (err) {
            const parsedErr = parseGeminiSdkError(err);
            const lowerMsg = parsedErr.message.toLowerCase();
            if (parsedErr.status === 400 && attempt < 2) {
              if (useSummaries && lowerMsg.includes('thinking_summaries')) {
                useSummaries = false;
                continue;
              }
              if (
                (useThinking || useSummaries) &&
                (lowerMsg.includes('thinking') || lowerMsg.includes('generation_config'))
              ) {
                useThinking = false;
                useSummaries = false;
                continue;
              }
              if (useJson && (lowerMsg.includes('response_format') || lowerMsg.includes('mime_type'))) {
                useJson = false;
                continue;
              }
            }
            throw err;
          }
        }

        if (!interaction) {
          throw new Error('Gemini interaction failed without a response.');
        }

        const extracted = extractGeminiInteractionOutputs(
          interaction as Parameters<typeof extractGeminiInteractionOutputs>[0]
        );
        const replyId = typeof interaction.id === 'string' && interaction.id ? interaction.id : `gemini-${Date.now()}`;
        const rawUsage = (interaction as { usage?: unknown }).usage;
        const normalizedUsage = rawUsage ? extractNormalizedUsage(rawUsage) : undefined;

        res.status(200).json({
          id: replyId,
          provider: 'gemini',
          coarenaRequestId: replyId,
          ...(rawUsage ? { usage: normalizedUsage } : {}),
          choices: [
            {
              message: {
                role: 'assistant',
                content: extracted.content,
                ...(extracted.thinking ? { reasoning_content: extracted.thinking } : {}),
              },
              finish_reason: 'stop',
            },
          ],
        });
        return;
      } catch (err) {
        if (controller.signal.aborted && (controller.signal.reason as Error | undefined)?.message === 'client_closed') {
          if (!res.writableEnded) res.end();
          return;
        }
        const mapped = parseGeminiSdkError(err);
        if (mapped.retryAfterSec) {
          res.setHeader('Retry-After', String(mapped.retryAfterSec));
        }
        res.status(mapped.status).json({
          error: { message: mapped.message },
          provider: 'gemini',
          ...(mapped.retryAfterSec ? { retryAfterSec: mapped.retryAfterSec } : {}),
        });
        return;
      } finally {
        clearTimeout(timeoutId);
        res.off('close', onResClose);
      }
    }

    if (cfg.provider === 'custom' && cfg.apiFormat === 'anthropic') {
      try {
        const anthropicPayload = convertOpenAiToAnthropicPayload({
          model: body.model.trim(),
          messages: body.messages,
          temperature,
          maxTokens,
          responseFormat,
          stream: false,
        });
        const upstream = await fetch(`${cfg.baseUrl}/messages`, {
          method: 'POST',
          signal: controller.signal,
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-api-key': cfg.apiKey,
            'anthropic-version': ANTHROPIC_API_VERSION,
          },
          body: JSON.stringify(anthropicPayload),
        });
        const requestId =
          upstream.headers.get('request-id') || upstream.headers.get('x-request-id') || '';
        const text = await readTextWithLimit(
          upstream,
          upstream.ok ? MAX_UPSTREAM_JSON_BYTES : MAX_UPSTREAM_ERROR_BYTES
        );
        const retryAfterSec = parseRetryAfterSec(upstream, upstream.ok ? undefined : text);
        let rawData: Record<string, unknown>;
        try {
          rawData = JSON.parse(text);
        } catch {
          rawData = { error: { message: sanitizePublicErrorMessage(text) || `Upstream returned status ${upstream.status}` } };
        }
        if (upstream.ok) {
          const converted = convertAnthropicToOpenAiResponse(rawData, body.model.trim());
          const replyId = typeof converted.id === 'string' ? converted.id : requestId;
          res.status(upstream.status).json({
            ...converted,
            provider: 'custom',
            coarenaRequestId: requestId || replyId,
          });
        } else {
          if (retryAfterSec) res.setHeader('Retry-After', String(retryAfterSec));
          res.status(upstream.status).json({
            ...(sanitizeErrorPayload(rawData) as Record<string, unknown>),
            provider: 'custom',
            ...(retryAfterSec ? { retryAfterSec } : {}),
          });
        }
        return;
      } catch (error) {
        if (controller.signal.aborted && (controller.signal.reason as Error | undefined)?.message === 'client_closed') {
          if (!res.writableEnded) res.end();
          return;
        }
        const isTimeout =
          error instanceof Error &&
          (error.name === 'TimeoutError' ||
            error.name === 'AbortError' ||
            error.message.toLowerCase().includes('aborted') ||
            error.message.toLowerCase().includes('timeout'));
        res.status(isTimeout ? 504 : 502).json({
          error: {
            message: isTimeout
              ? `Permintaan ke ${cfg.displayName} melebihi batas waktu (85 detik).`
              : formatUpstreamFetchError(error, cfg.displayName, true),
            code: isTimeout ? 'upstream_timeout' : 'upstream_network_error',
          },
          provider: 'custom',
        });
        return;
      } finally {
        clearTimeout(timeoutId);
        res.off('close', onResClose);
      }
    }

    const executeUpstream = async (includeResponseFormat: boolean, includeReasoningEffort: boolean) => {
      const payload = buildUpstreamChatPayload({
        provider: cfg.provider,
        model: body.model.trim(),
        messages: body.messages,
        temperature,
        maxTokens,
        responseFormat,
        includeResponseFormat,
        includeReasoningEffort,
        reasoningMode,
        stream: false,
      });

      const upstream = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        redirect: cfg.provider === 'custom' ? 'error' : 'follow',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(payload),
      });

      const coarenaRequestId =
        upstream.headers.get('x-coarena-request-id') ||
        upstream.headers.get('x-request-id') ||
        '';
      const text = await readTextWithLimit(
        upstream,
        upstream.ok ? MAX_UPSTREAM_JSON_BYTES : MAX_UPSTREAM_ERROR_BYTES
      );
      const retryAfterSec = parseRetryAfterSec(upstream, upstream.ok ? undefined : text);
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: { message: sanitizePublicErrorMessage(text) || `Upstream returned status ${upstream.status}` } };
      }

      return { upstream, data, coarenaRequestId, retryAfterSec };
    };

    try {
      const hasResponseFormat = Boolean(responseFormat);
      const hasThinkingControl = Boolean(reasoningMode && reasoningMode !== 'default' && cfg.provider !== 'groq');
      let attempt = await executeUpstream(hasResponseFormat, true);

      // Step 1: if reasoning/thinking control caused 400/422/503, drop thinking control while preserving response_format
      if (!attempt.upstream.ok && hasThinkingControl && shouldRetryWithoutOptionalParams(attempt.upstream.status, JSON.stringify(attempt.data || {}), true)) {
        attempt = await executeUpstream(hasResponseFormat, false);
      }

      // Step 2: if still failing 400/422 on optional params like response_format, retry bare payload
      if (!attempt.upstream.ok && shouldRetryWithoutOptionalParams(attempt.upstream.status, JSON.stringify(attempt.data || {}), false)) {
        attempt = await executeUpstream(false, false);
      }

      if (attempt.upstream.ok) {
        const replyId = typeof attempt.data.id === 'string' ? attempt.data.id : '';
        res.status(attempt.upstream.status).json({
          ...attempt.data,
          provider: cfg.provider,
          coarenaRequestId: attempt.coarenaRequestId || replyId,
        });
      } else {
        if (attempt.retryAfterSec) {
          res.setHeader('Retry-After', String(attempt.retryAfterSec));
        }
        res.status(attempt.upstream.status).json({
          ...(sanitizeErrorPayload(attempt.data) as Record<string, unknown>),
          provider: cfg.provider,
          ...(attempt.retryAfterSec ? { retryAfterSec: attempt.retryAfterSec } : {}),
        });
      }
    } catch (error) {
      if (controller.signal.aborted && (controller.signal.reason as Error | undefined)?.message === 'client_closed') {
        if (!res.writableEnded) res.end();
        return;
      }
      const isTimeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' ||
          error.name === 'AbortError' ||
          error.message.toLowerCase().includes('aborted') ||
          error.message.toLowerCase().includes('timeout'));
      res.status(isTimeout ? 504 : 502).json({
        error: {
          message: isTimeout
            ? `Permintaan ke ${cfg.displayName} melebihi batas waktu (105 detik).`
            : formatUpstreamFetchError(error, cfg.displayName, cfg.provider === 'custom'),
          code: isTimeout ? 'upstream_timeout' : 'upstream_network_error',
        },
        provider: cfg.provider,
      });
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onResClose);
    }
  });

  // Chat completions SSE streaming proxy (Coarena, Groq, Google AI Studio & Custom OpenAI/Anthropic)
  app.post(['/api/coarena/chat/stream', '/api/ai/chat/stream'], async (req, res) => {
    const cfg = resolveUpstreamConfig(req);
    const customErr = await assertSafeCustomUpstreamUrl(cfg);
    if (customErr) {
      res.status(400).json({ error: { message: customErr, code: 'invalid_custom_base_url' }, provider: 'custom' });
      return;
    }
    if (!cfg.apiKey) {
      res.status(401).json({
        error: {
          message: `${cfg.displayName} API key is missing.`,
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
        ? Math.max(64, Math.min(24000, Math.round(body.max_tokens)))
        : 2400;
    const responseFormat =
      body.response_format && typeof body.response_format === 'object'
        ? (body.response_format as Record<string, unknown>)
        : undefined;
    const reasoningMode = normalizeReasoningMode(body.reasoning_mode);

    const geminiStreamTimeoutMs = maxTokens <= 1500 ? 75000 : 100000;
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(new Error('timeout')),
      cfg.provider === 'gemini' ? geminiStreamTimeoutMs + 5000 : 120000
    );
    const onResClose = () => {
      if (!res.writableEnded) {
        controller.abort(new Error('client_closed'));
      }
    };
    res.on('close', onResClose);

    if (cfg.provider === 'gemini') {
      const resolvedModel = resolveGeminiModelId(body.model);
      const { systemInstruction, input } = convertMessagesToGeminiInput(body.messages);
      const safeInput = input === '' ? ' ' : input;
      const rfType = (responseFormat as { type?: unknown } | undefined)?.type;
      const wantsJson = rfType === 'json_object' || rfType === 'json_schema';
      const requestedSummaries =
        typeof body.thinking_summaries === 'boolean' ? body.thinking_summaries : undefined;
      const ai = createGeminiClient(cfg.apiKey);

      try {
        const openGeminiStream = (
          useJsonFormat: boolean,
          useThinkingLevel: boolean,
          useThinkingSummaries: boolean
        ) => {
          const genCfg = buildGeminiGenerationConfig({
            modelId: resolvedModel,
            reasoningMode,
            thinkingSummaries: requestedSummaries,
            useThinkingLevel,
            useThinkingSummaries,
          });
          return ai.interactions.create(
            {
              model: resolvedModel,
              input: safeInput as Parameters<typeof ai.interactions.create>[0]['input'],
              ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
              ...(genCfg ? { generation_config: genCfg } : {}),
              ...(useJsonFormat
                ? { response_format: { type: 'text' as const, mime_type: 'application/json' } }
                : {}),
              stream: true,
              store: false,
            },
            { signal: controller.signal, timeout: geminiStreamTimeoutMs }
          );
        };

        let stream;
        let useJson = wantsJson;
        let useThinking = Boolean(
          buildGeminiGenerationConfig({
            modelId: resolvedModel,
            reasoningMode,
            thinkingSummaries: false,
          })?.thinking_level
        );
        let useSummaries = Boolean(
          buildGeminiGenerationConfig({
            modelId: resolvedModel,
            reasoningMode,
            thinkingSummaries: requestedSummaries,
            useThinkingLevel: false,
          })?.thinking_summaries
        );

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            stream = await openGeminiStream(useJson, useThinking, useSummaries);
            break;
          } catch (err) {
            const parsedErr = parseGeminiSdkError(err);
            const lowerMsg = parsedErr.message.toLowerCase();
            if (parsedErr.status === 400 && attempt < 2) {
              if (useSummaries && lowerMsg.includes('thinking_summaries')) {
                useSummaries = false;
                continue;
              }
              if (
                (useThinking || useSummaries) &&
                (lowerMsg.includes('thinking') || lowerMsg.includes('generation_config'))
              ) {
                useThinking = false;
                useSummaries = false;
                continue;
              }
              if (useJson && (lowerMsg.includes('response_format') || lowerMsg.includes('mime_type'))) {
                useJson = false;
                continue;
              }
            }
            throw err;
          }
        }

        const interactionId = `gemini-${Date.now()}`;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
        res.write(`event: meta\ndata: ${JSON.stringify({ coarenaRequestId: interactionId, provider: 'gemini' })}\n\n`);

        let latestUsage: unknown = undefined;
        let streamedThinkingChars = 0;
        let streamedContentChars = 0;

        for await (const event of stream!) {
          if (res.writableEnded) break;
          const ev = event as {
            event_type?: string;
            interaction?: {
              id?: string;
              usage?: unknown;
              output_text?: string;
              steps?: Array<{
                type?: string;
                content?: Array<{ type?: string; text?: string }>;
                summary?: Array<{ type?: string; text?: string }>;
              }>;
            };
            delta?: {
              type?: string;
              text?: string;
              content?: { type?: string; text?: string } | Array<{ type?: string; text?: string }>;
            };
          };
          if (ev.interaction?.usage) {
            latestUsage = ev.interaction.usage;
          }
          const liveId = ev.interaction?.id || interactionId;
          if (ev.event_type === 'step.delta' && ev.delta) {
            if (ev.delta.type === 'text' && typeof ev.delta.text === 'string' && ev.delta.text) {
              streamedContentChars += ev.delta.text.length;
              res.write(
                `data: ${JSON.stringify({
                  id: liveId,
                  choices: [{ delta: { content: ev.delta.text } }],
                })}\n\n`
              );
            } else {
              const thoughtText = extractGeminiThoughtDelta(ev.delta);
              if (thoughtText) {
                streamedThinkingChars += thoughtText.length;
                res.write(
                  `data: ${JSON.stringify({
                    id: liveId,
                    choices: [{ delta: { reasoning_content: thoughtText } }],
                  })}\n\n`
                );
              }
            }
          } else if (ev.event_type === 'interaction.completed' && ev.interaction) {
            const finalOutputs = extractGeminiInteractionOutputs(ev.interaction);
            if (streamedThinkingChars === 0 && finalOutputs.thinking) {
              streamedThinkingChars += finalOutputs.thinking.length;
              res.write(
                `data: ${JSON.stringify({
                  id: liveId,
                  choices: [{ delta: { reasoning_content: finalOutputs.thinking } }],
                })}\n\n`
              );
            }
            if (streamedContentChars === 0 && finalOutputs.content) {
              streamedContentChars += finalOutputs.content.length;
              res.write(
                `data: ${JSON.stringify({
                  id: liveId,
                  choices: [{ delta: { content: finalOutputs.content } }],
                })}\n\n`
              );
            }
          }
        }

        if (!res.writableEnded) {
          if (latestUsage) {
            res.write(`event: usage\ndata: ${JSON.stringify(extractNormalizedUsage(latestUsage))}\n\n`);
          }
          res.write('data: [DONE]\n\n');
          res.end();
        }
        return;
      } catch (err) {
        const mapped = parseGeminiSdkError(err);
        if (!res.headersSent) {
          if (mapped.retryAfterSec) {
            res.setHeader('Retry-After', String(mapped.retryAfterSec));
          }
          res.status(mapped.status).json({
            error: { message: mapped.message },
            provider: 'gemini',
            ...(mapped.retryAfterSec ? { retryAfterSec: mapped.retryAfterSec } : {}),
          });
        } else if (!res.writableEnded) {
          res.write(`event: error\ndata: ${JSON.stringify({ message: mapped.message })}\n\n`);
          res.end();
        }
        return;
      } finally {
        clearTimeout(timeoutId);
        res.off('close', onResClose);
      }
    }

    if (cfg.provider === 'custom' && cfg.apiFormat === 'anthropic') {
      try {
        const anthropicPayload = convertOpenAiToAnthropicPayload({
          model: body.model.trim(),
          messages: body.messages,
          temperature,
          maxTokens,
          responseFormat,
          stream: true,
        });
        const upstream = await fetch(`${cfg.baseUrl}/messages`, {
          method: 'POST',
          signal: controller.signal,
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/json',
            'x-api-key': cfg.apiKey,
            'anthropic-version': ANTHROPIC_API_VERSION,
          },
          body: JSON.stringify(anthropicPayload),
        });

        if (!upstream.ok) {
          const errText = await readTextWithLimit(upstream, MAX_UPSTREAM_ERROR_BYTES);
          const retryAfterSec = parseRetryAfterSec(upstream, errText);
          if (retryAfterSec) res.setHeader('Retry-After', String(retryAfterSec));
          let errData: Record<string, unknown>;
          try {
            errData = JSON.parse(errText);
          } catch {
            errData = { error: { message: sanitizePublicErrorMessage(errText) || `Upstream returned status ${upstream.status}` } };
          }
          res.status(upstream.status).json({
            ...(sanitizeErrorPayload(errData) as Record<string, unknown>),
            provider: 'custom',
            ...(retryAfterSec ? { retryAfterSec } : {}),
          });
          return;
        }

        const requestId =
          upstream.headers.get('request-id') || upstream.headers.get('x-request-id') || '';
        const contentType = (upstream.headers.get('content-type') || '').toLowerCase();

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
        res.write(`event: meta\ndata: ${JSON.stringify({ coarenaRequestId: requestId, provider: 'custom' })}\n\n`);

        if (contentType.includes('application/json') || !upstream.body) {
          const text = await upstream.text();
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = { content: [{ type: 'text', text }] };
          }
          const converted = convertAnthropicToOpenAiResponse(parsed, body.model.trim());
          const msgObj = (converted.choices as Array<{ message?: Record<string, unknown> }> | undefined)?.[0]?.message;
          res.write(
            `data: ${JSON.stringify({
              id: converted.id || requestId,
              choices: [
                {
                  delta: {
                    content: typeof msgObj?.content === 'string' ? msgObj.content : '',
                    ...(typeof msgObj?.reasoning_content === 'string'
                      ? { reasoning_content: msgObj.reasoning_content }
                      : {}),
                  },
                  finish_reason: 'stop',
                },
              ],
            })}\n\n`
          );
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }

        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        const translator = createAnthropicSseTranslator();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.length > 0 && !res.writableEnded) {
            const frames = translator.push(decoder.decode(value, { stream: true }));
            for (const frame of frames) {
              if (!res.writableEnded) res.write(frame);
            }
          }
        }
        if (!res.writableEnded) {
          const tailFrames = [
            ...translator.push(decoder.decode()),
            ...translator.flush(),
          ];
          for (const frame of tailFrames) {
            if (!res.writableEnded) res.write(frame);
          }
          if (!translator.hasSentDone() && !res.writableEnded) {
            res.write('data: [DONE]\n\n');
          }
          res.end();
        }
        return;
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
                ? `Streaming ke ${cfg.displayName} melebihi batas waktu (95 detik).`
                : formatUpstreamFetchError(error, cfg.displayName, true),
              code: isTimeout ? 'upstream_timeout' : 'upstream_network_error',
            },
            provider: 'custom',
          });
        } else if (!res.writableEnded) {
          res.write(
            `event: error\ndata: ${JSON.stringify({
              message: formatUpstreamFetchError(error, cfg.displayName, true),
            })}\n\n`
          );
          res.end();
        }
        return;
      } finally {
        clearTimeout(timeoutId);
        res.off('close', onResClose);
      }
    }

    const openUpstreamStream = async (includeResponseFormat: boolean, includeReasoningEffort: boolean) => {
      const payload = buildUpstreamChatPayload({
        provider: cfg.provider,
        model: body.model.trim(),
        messages: body.messages,
        temperature,
        maxTokens,
        responseFormat,
        includeResponseFormat,
        includeReasoningEffort,
        reasoningMode,
        stream: true,
      });

      return fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        redirect: cfg.provider === 'custom' ? 'error' : 'follow',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(payload),
      });
    };

    try {
      const hasResponseFormat = Boolean(responseFormat);
      const hasThinkingControl = Boolean(reasoningMode && reasoningMode !== 'default' && cfg.provider !== 'groq');
      let upstream = await openUpstreamStream(hasResponseFormat, true);

      if (!upstream.ok && (upstream.status === 400 || upstream.status === 422 || (hasThinkingControl && upstream.status === 503))) {
        const errText = await readTextWithLimit(upstream, MAX_UPSTREAM_ERROR_BYTES);
        if (hasThinkingControl && shouldRetryWithoutOptionalParams(upstream.status, errText, true)) {
          upstream = await openUpstreamStream(hasResponseFormat, false);
          if (!upstream.ok && (upstream.status === 400 || upstream.status === 422)) {
            const errText2 = await readTextWithLimit(upstream, MAX_UPSTREAM_ERROR_BYTES);
            if (shouldRetryWithoutOptionalParams(upstream.status, errText2, false)) {
              upstream = await openUpstreamStream(false, false);
            } else {
              let errData2: Record<string, unknown>;
              try {
                errData2 = JSON.parse(errText2);
              } catch {
                errData2 = { error: { message: sanitizePublicErrorMessage(errText2) || `Upstream returned status ${upstream.status}` } };
              }
              res.status(upstream.status).json({ ...(sanitizeErrorPayload(errData2) as Record<string, unknown>), provider: cfg.provider });
              return;
            }
          }
        } else if (shouldRetryWithoutOptionalParams(upstream.status, errText, false)) {
          upstream = await openUpstreamStream(false, false);
        } else {
          let errData: Record<string, unknown>;
          try {
            errData = JSON.parse(errText);
          } catch {
            errData = { error: { message: sanitizePublicErrorMessage(errText) || `Upstream returned status ${upstream.status}` } };
          }
          res.status(upstream.status).json({ ...(sanitizeErrorPayload(errData) as Record<string, unknown>), provider: cfg.provider });
          return;
        }
      }

      if (!upstream.ok) {
        const errText = await readTextWithLimit(upstream, MAX_UPSTREAM_ERROR_BYTES);
        const retryAfterSec = parseRetryAfterSec(upstream, errText);
        if (retryAfterSec) {
          res.setHeader('Retry-After', String(retryAfterSec));
        }
        let errData: Record<string, unknown>;
        try {
          errData = JSON.parse(errText);
        } catch {
          errData = { error: { message: sanitizePublicErrorMessage(errText) || `Upstream returned status ${upstream.status}` } };
        }
        res.status(upstream.status).json({
          ...(sanitizeErrorPayload(errData) as Record<string, unknown>),
          provider: cfg.provider,
          ...(retryAfterSec ? { retryAfterSec } : {}),
        });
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

      res.write(`event: meta\ndata: ${JSON.stringify({ coarenaRequestId, provider: cfg.provider })}\n\n`);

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
              ? `Streaming ke ${cfg.displayName} melebihi batas waktu (95 detik).`
              : formatUpstreamFetchError(error, cfg.displayName, cfg.provider === 'custom'),
            code: isTimeout ? 'upstream_timeout' : 'upstream_network_error',
          },
          provider: cfg.provider,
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

  // Coarena reply feedback proxy (skipped gracefully for Groq & Google AI Studio slots)
  app.post('/api/coarena/feedback', async (req, res) => {
    const cfg = resolveUpstreamConfig(req);
    if (cfg.provider === 'groq' || cfg.provider === 'gemini' || cfg.provider === 'custom') {
      res.status(200).json({ ok: true, skipped: true, reason: `${cfg.provider}_no_feedback_endpoint` });
      return;
    }
    if (!cfg.apiKey) {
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
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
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
      console.error('[extract/file] Extraction failed:', error);
      res.status(500).json({
        error: 'Gagal mengekstrak isi berkas. Pastikan file tidak rusak atau terenkripsi.',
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
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: AbortSignal.timeout(5000) }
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
    const ALLOWED_SEARCH_CHANNELS = new Set(['web', 'wikipedia', 'arxiv', 'youtube']);
    const rawChannels = Array.isArray(req.body?.channels) ? req.body.channels : ['web', 'wikipedia'];
    const channels = Array.from(
      new Set(
        rawChannels.filter(
          (c: unknown): c is string => typeof c === 'string' && ALLOWED_SEARCH_CHANNELS.has(c)
        )
      )
    );
    const fetchTopPages = req.body?.fetchTopPages !== false;

    if (!query || query.length < 2) {
      res.status(400).json({ error: 'Query pencarian minimal 2 karakter.' });
      return;
    }
    if (query.length > 400) {
      res.status(400).json({ error: 'Query pencarian maksimal 400 karakter.' });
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
    if (status >= 500) {
      console.error('[api] Unhandled server error:', err);
    }
    const message =
      anyErr?.code === 'LIMIT_FILE_SIZE'
        ? 'Ukuran berkas melebihi batas unggahan server (15 MB).'
        : status >= 500
        ? 'Terjadi kesalahan internal pada server.'
        : anyErr?.message || 'Permintaan API tidak valid.';
    res.status(status).json({ error: message, code: status >= 500 ? undefined : anyErr?.code });
  });

  const httpServer = http.createServer(app);
  const isExplicitDev = process.env.NODE_ENV === 'development';
  const distPath = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distPath, 'index.html');
  const hasDist = fs.existsSync(distIndex);
  const useViteDev = isExplicitDev || !hasDist;

  if (useViteDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Attach Vite's WebSocket upgrade handler directly to port 3000 HTTP server so reverse proxies
        // connect cleanly without hitting blocked standalone port 24678 or throwing Unhandled Rejection.
        ws: { server: httpServer },
        ...(process.env.DISABLE_HMR === 'true' ? { hmr: false, watch: null } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TheaLearn server successfully listening on 0.0.0.0:${PORT} (mode: ${useViteDev ? 'development' : 'production'})`);
  });

  httpServer.on('error', (err) => {
    console.error(`FATAL: Server failed to bind on port ${PORT}:`, err);
  });
}

startServer();

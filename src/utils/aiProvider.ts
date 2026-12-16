import { AiProvider, ApiKeySlot, SlotModelOverrides } from '../types';
import { detectCustomApiFormat, normalizeCustomBaseUrl } from './customProvider';

export const COARENA_BASE_URL = 'https://coarena.ai/api/v1';
export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

/**
 * Default Google AI Studio model requested for fast, lightweight text & multimodal tasks.
 */
export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';

/**
 * Primary Groq default for long-output/burst workloads (no 1,000 OTPM bottleneck on free tier).
 */
export const GROQ_OPTIMAL_MODEL = 'openai/gpt-oss-120b';

/**
 * Only active Groq free-tier chat model with live native image_url vision support.
 */
export const GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';

/**
 * Diversified 6-agent heterogeneous Groq formation (multiplies effective free-tier quota across
 * separate per-model rate-limit buckets while respecting qwen/qwen3.8-27b's 1,000 OTPM cap):
 */
export const GROQ_SLOT_MODEL_OVERRIDES: SlotModelOverrides = {
  1: 'openai/gpt-oss-20b',
  2: 'openai/gpt-oss-120b',
  3: 'qwen/qwen3.8-27b',
  4: 'openai/gpt-oss-20b',
  5: 'openai/gpt-oss-20b',
  6: 'qwen/qwen3.8-27b',
};

/**
 * Google AI Studio 6-slot formation defaulting to gemini-3.5-flash-lite across all roles.
 */
export const GEMINI_SLOT_MODEL_OVERRIDES: SlotModelOverrides = {
  1: GEMINI_DEFAULT_MODEL,
  2: GEMINI_DEFAULT_MODEL,
  3: GEMINI_DEFAULT_MODEL,
  4: GEMINI_DEFAULT_MODEL,
  5: GEMINI_DEFAULT_MODEL,
  6: GEMINI_DEFAULT_MODEL,
};

/**
 * Ordered Groq free-tier fallback chain balancing throughput, OTPM headroom, and reasoning precision.
 */
export const GROQ_FALLBACK_MODELS: readonly string[] = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
];

/**
 * Ordered Google AI Studio fallback chain starting with gemini-3.5-flash-lite.
 */
export const GEMINI_FALLBACK_MODELS: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
];

export interface GroqRecommendedModelMeta {
  id: string;
  label: string;
  noteId: string;
  noteEn: string;
}

export const GROQ_RECOMMENDED_MODELS: readonly GroqRecommendedModelMeta[] = [
  {
    id: 'openai/gpt-oss-120b',
    label: 'openai/gpt-oss-120b (Builder · Output Panjang)',
    noteId: '65K max output · reasoning medium · tahan burst tanpa limit 1.000 OTPM',
    noteEn: '65K max output · medium reasoning · handles burst without 1,000 OTPM cap',
  },
  {
    id: 'qwen/qwen3.8-27b',
    label: 'qwen/qwen3.8-27b (Kritikus · Vision · Tajam)',
    noteId: 'Native vision aktif · tajam di audit & LaTeX · hati-hati limit gratis 1.000 OTPM',
    noteEn: 'Native vision active · sharp on audit & LaTeX · 1,000 OTPM free-tier output cap',
  },
  {
    id: 'openai/gpt-oss-20b',
    label: 'openai/gpt-oss-20b (Arsitek/Editor · ~920 tok/d)',
    noteId: 'Sangat cepat & hemat token · reasoning low · stabil untuk JSON ketat',
    noteEn: 'Ultra-fast & token-efficient · low reasoning · reliable strict JSON',
  },
];

export interface GeminiRecommendedModelMeta {
  id: string;
  label: string;
  paidOnly?: boolean;
  noteId: string;
  noteEn: string;
}

export const GEMINI_RECOMMENDED_MODELS: readonly GeminiRecommendedModelMeta[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'gemini-3.5-flash-lite (Default · Ringan & Latensi Terendah)',
    noteId: 'Default Google AI Studio · super cepat & hemat kuota untuk tugas ringkas',
    noteEn: 'Google AI Studio default · ultra-fast & lightweight for quick tasks',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'gemini-4-hydrogen (Cepat & Seimbang)',
    noteId: 'Mendukung teks, JSON terstruktur & multimodal dengan penalaran seimbang',
    noteEn: 'Supports text, structured JSON & multimodal with balanced reasoning',
  },
  {
    id: 'gemini-4-neon',
    label: 'gemini-4-neon (Pro · Penalaran STEM & Coding)',
    paidOnly: true,
    noteId: 'Penalaran kompleks tingkat lanjut (membutuhkan billing/paid key)',
    noteEn: 'Advanced complex reasoning (requires paid API key)',
  },
  {
    id: 'gemini-4-argon',
    label: 'gemini-4-argon (Analitik Mendalam)',
    paidOnly: true,
    noteId: 'Membutuhkan billing/paid API key',
    noteEn: 'Requires paid API key',
  },
  {
    id: 'gemini-4-carbon',
    label: 'gemini-4-carbon (Deep Reasoning)',
    paidOnly: true,
    noteId: 'Penalaran terdalam (membutuhkan billing/paid API key)',
    noteEn: 'Maximum reasoning depth (requires paid API key)',
  },
];

const GROQ_MODEL_PREFIXES = [
  'openai/gpt-oss-',
  'qwen/qwen3',
  'meta-llama/',
  'llama-',
  'llama3-',
  'groq/',
  'allam-',
  'mixtral-',
  'gemma',
  'moonshotai/',
  'compound-',
];

const GEMINI_STUDIO_MODEL_EXACT = new Set([
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-pro-latest',
]);

const GEMINI_STUDIO_MODEL_PREFIXES = [
  'gemini-4-',
  'gemini-3.5-',
  'gemini-3.1-',
  'gemini-3-pro',
  'gemini-2.5-',
  'gemini-flash-',
  'gemini-pro-',
  'gemma-4-',
  'models/gemini-',
  'models/gemma-',
];

export function detectProviderFromApiKey(apiKey: string): AiProvider {
  const trimmed = (apiKey || '').trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('gsk_')) {
    return 'groq';
  }
  if (trimmed.startsWith('AQ.') || trimmed.startsWith('AIza')) {
    return 'gemini';
  }
  if (lower.startsWith('sk-')) {
    return 'custom';
  }
  return 'coarena';
}

export function resolveSlotProvider(
  slot: Pick<ApiKeySlot, 'apiKey' | 'provider'> | null | undefined
): AiProvider {
  if (!slot) return 'coarena';
  // Explicit Custom mode always wins so users can route any key prefix through a custom gateway
  if (slot.provider === 'custom') return 'custom';
  const trimmed = (slot.apiKey || '').trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('gsk_')) return 'groq';
  if (trimmed.startsWith('AQ.') || trimmed.startsWith('AIza')) return 'gemini';
  if (lower.startsWith('coa_') || lower.startsWith('ca_')) return 'coarena';
  if (lower.startsWith('sk-')) return 'custom';
  if (slot.provider === 'groq' || slot.provider === 'gemini' || slot.provider === 'coarena' || slot.provider === 'custom') {
    return slot.provider;
  }
  return 'coarena';
}

export function isLikelyGroqModel(modelId: string): boolean {
  const lower = (modelId || '').trim().toLowerCase();
  if (!lower) return false;
  return GROQ_MODEL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function isLikelyGeminiModel(modelId: string): boolean {
  const lower = (modelId || '').trim().toLowerCase();
  if (!lower) return false;
  // Coarena uses gemini-3-8-flash; keep it distinct from Google AI Studio models
  if (lower === 'gemini-3-8-flash') return false;
  if (GEMINI_STUDIO_MODEL_EXACT.has(lower)) return true;
  return GEMINI_STUDIO_MODEL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function getDefaultGroqModelForSlot(slotIndex?: number): string {
  if (slotIndex && GROQ_SLOT_MODEL_OVERRIDES[slotIndex]) {
    return GROQ_SLOT_MODEL_OVERRIDES[slotIndex];
  }
  return GROQ_OPTIMAL_MODEL;
}

export function getDefaultGeminiModelForSlot(slotIndex?: number): string {
  if (slotIndex && GEMINI_SLOT_MODEL_OVERRIDES[slotIndex]) {
    return GEMINI_SLOT_MODEL_OVERRIDES[slotIndex];
  }
  return GEMINI_DEFAULT_MODEL;
}

/**
 * Translates requested model IDs across provider boundaries so failover between Coarena, Groq,
 * and Google AI Studio always hits a compatible, role-optimal model.
 */
export function resolveEffectiveModelForProvider(
  provider: AiProvider,
  requestedModel: string,
  slotOverride?: string,
  fallbackCoarenaModel = 'gemini-3-8-flash',
  options?: { slotIndex?: number; hasVision?: boolean; customModel?: string }
): string {
  const cleanOverride = (slotOverride || '').trim();
  const cleanRequested = (requestedModel || '').trim();
  const cleanCustom = (options?.customModel || '').trim();

  if (provider === 'custom') {
    if (cleanCustom) return cleanCustom;
    if (cleanOverride) return cleanOverride;
    if (cleanRequested) return cleanRequested;
    return '';
  }

  if (provider === 'groq') {
    if (options?.hasVision) {
      return GROQ_VISION_MODEL;
    }
    if (cleanOverride && isLikelyGroqModel(cleanOverride)) {
      return cleanOverride;
    }
    if (cleanRequested && isLikelyGroqModel(cleanRequested)) {
      return cleanRequested;
    }
    return getDefaultGroqModelForSlot(options?.slotIndex);
  }

  if (provider === 'gemini') {
    if (cleanOverride && isLikelyGeminiModel(cleanOverride)) {
      return cleanOverride.replace(/^models\//i, '');
    }
    if (cleanRequested && isLikelyGeminiModel(cleanRequested)) {
      return cleanRequested.replace(/^models\//i, '');
    }
    return getDefaultGeminiModelForSlot(options?.slotIndex);
  }

  // provider === 'coarena'
  if (cleanOverride && !isLikelyGroqModel(cleanOverride) && !isLikelyGeminiModel(cleanOverride)) {
    return cleanOverride;
  }
  if (cleanRequested && !isLikelyGroqModel(cleanRequested) && !isLikelyGeminiModel(cleanRequested)) {
    return cleanRequested;
  }
  return fallbackCoarenaModel;
}

export function getProviderDisplayName(provider: AiProvider): string {
  if (provider === 'groq') return 'Groq';
  if (provider === 'gemini') return 'Google AI Studio';
  if (provider === 'custom') return 'Custom AI';
  return 'Coarena';
}

export function getProviderBaseUrl(provider: AiProvider): string {
  if (provider === 'groq') return GROQ_BASE_URL;
  if (provider === 'gemini') return GEMINI_BASE_URL;
  if (provider === 'custom') return '';
  return COARENA_BASE_URL;
}

export function buildProviderRequestHeaders(
  slot: Pick<ApiKeySlot, 'apiKey' | 'provider' | 'customBaseUrl' | 'customApiFormat' | 'customModel'>,
  extra?: Record<string, string>
): Record<string, string> {
  const provider = resolveSlotProvider(slot);
  const headers: Record<string, string> = {
    ...(extra || {}),
    'x-ai-provider': provider,
  };
  const key = (slot.apiKey || '').trim();
  if (key) {
    headers['x-coarena-key'] = key;
  }
  if (provider === 'custom') {
    const format =
      slot.customApiFormat ||
      detectCustomApiFormat(slot.customBaseUrl, slot.customModel, key);
    headers['x-ai-format'] = format;
    const rawBase = (slot.customBaseUrl || '').trim() || (key.toLowerCase().startsWith('sk-') ? 'https://api.deepseek.com/v1' : 'https://api.openai.com/v1');
    if (rawBase) {
      headers['x-ai-base-url'] = normalizeCustomBaseUrl(rawBase, format);
    }
  }
  return headers;
}

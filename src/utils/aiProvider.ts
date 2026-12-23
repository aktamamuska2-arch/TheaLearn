import { AiProvider, ApiKeySlot, SlotModelOverrides } from '../types';
import { detectCustomApiFormat, normalizeCustomBaseUrl } from './customProvider';

export const COARENA_BASE_URL = 'https://coarena.ai/api/v1';
export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

/**
 * Top-priority Google AI Studio model (smart role routing picks Helium / Hydrogen / Flash Lite per role).
 */
export const GEMINI_DEFAULT_MODEL = 'gemini-helium';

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
 * Heterogeneous Google AI Studio 6-slot formation across independent model quota buckets:
 * - High precision (Builder, Substance Critic, Arbitrator): gemini-helium (5 RPM / 250K TPM / 20 RPD)
 * - Balanced (Architect, Psychometric Critic): gemini-4-hydrogen & gemini-3.8-flash (5 RPM / 250K TPM / 20 RPD)
 * - Daily Maintenance / Editorial Checks (Editorial Critic): gemini-3.5-flash-lite (15 RPM / 250K TPM / 500 RPD)
 */
export const GEMINI_SLOT_MODEL_OVERRIDES: SlotModelOverrides = {
  1: 'gemini-4-hydrogen',
  2: 'gemini-helium',
  3: 'gemini-helium',
  4: 'gemini-3.8-flash',
  5: 'gemini-3.5-flash-lite',
  6: 'gemini-helium',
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
 * Ordered Google AI Studio priority chain (highest quality first; Gemma excluded):
 * gemini-helium → gemini-4-hydrogen → gemini-3.8-flash → gemini-3.6-flash → gemini-3.5-flash → gemini-3.5-flash-lite → gemini-3.1-flash-lite.
 */
export const GEMINI_FALLBACK_MODELS: readonly string[] = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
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
  rpm?: number;
  tpm?: number;
  rpd?: number;
  noteId: string;
  noteEn: string;
}

export const GEMINI_RECOMMENDED_MODELS: readonly GeminiRecommendedModelMeta[] = [
  {
    id: 'gemini-helium',
    label: 'gemini-helium (P1 · Terbaik · 5 RPM / 20 RPD)',
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    noteId: 'Terbaik untuk tugas sulit (Builder, Kritikus Ilmu, Arbitrator, Feynman Eval) · jangan dipakai untuk maintenance harian',
    noteEn: 'Best for hard roles (Builder, Substance Critic, Arbitrator, Feynman Eval) · avoid for daily maintenance',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'gemini-4-hydrogen (P2 · Gen 4 Seimbang · 5 RPM / 20 RPD)',
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    noteId: 'Gen 4 seimbang (Arsitek, Psikometrik, KG, Study Guide) · 5 RPM / 250K TPM / 20 RPD per key',
    noteEn: 'Balanced Gen 4 (Architect, Psychometrics, KG, Study Guide) · 5 RPM / 250K TPM / 20 RPD per key',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'gemini-3.8-flash (P3 · Flash Gen 3 Terkuat · 5 RPM / 20 RPD)',
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    noteId: 'Flash terkuat untuk Psikometrik, Study Guide, KG & fallback #2 peran sulit · kuota Flash 5 RPM / 20 RPD',
    noteEn: 'Strongest Gen 3 Flash for Psychometrics, Study Guide, KG & #2 hard-role fallback · 5 RPM / 20 RPD',
  },
  {
    id: 'gemini-3.6-flash',
    label: 'gemini-3.6-flash (P4 · Flash Menengah Stabil · 5 RPM / 20 RPD)',
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    noteId: 'Stabil untuk Study Guide & Knowledge Graph saat Hydrogen/3.8 Flash limit · 5 RPM / 20 RPD per key',
    noteEn: 'Stable workhorse for Study Guide & KG when Hydrogen/3.8 Flash cool down · 5 RPM / 20 RPD per key',
  },
  {
    id: 'gemini-3.5-flash',
    label: 'gemini-3.5-flash (P5 · Flash Cadangan · 5 RPM / 20 RPD)',
    rpm: 5,
    tpm: 250_000,
    rpd: 20,
    noteId: 'Penyangga Flash terakhir sebelum turun ke Flash Lite · 5 RPM / 250K TPM / 20 RPD per key',
    noteEn: 'Final standard Flash buffer before stepping down to Flash Lite · 5 RPM / 250K TPM / 20 RPD per key',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'gemini-3.5-flash-lite (P6 · Perawatan Harian · 15 RPM / 500 RPD)',
    rpm: 15,
    tpm: 250_000,
    rpd: 500,
    noteId: 'Juara perawatan harian (25× RPD!): Editor Visual, Lint Format, JSON repair, Flashcards · 15 RPM / 500 RPD',
    noteEn: 'Daily maintenance champion (25× RPD!): Editorial Critic, Format Lint, JSON repair, Flashcards · 15 RPM / 500 RPD',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'gemini-3.1-flash-lite (P7 · Paling Ringan · 15 RPM / 500 RPD)',
    rpm: 15,
    tpm: 250_000,
    rpd: 500,
    noteId: 'Fallback perawatan harian & cek kilat bervolume tinggi · 15 RPM / 250K TPM / 500 RPD per key',
    noteEn: 'High-volume daily maintenance & fast format fallback · 15 RPM / 250K TPM / 500 RPD per key',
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
  'gemini-helium',
  'gemini-4-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-pro-latest',
]);

const GEMINI_STUDIO_MODEL_PREFIXES = [
  'gemini-helium',
  'gemini-4-',
  'gemini-3.8-',
  'gemini-3.6-',
  'gemini-3.5-',
  'gemini-3.1-',
  'gemini-3-pro',
  'gemini-2.5-',
  'gemini-flash-',
  'gemini-pro-',
  'models/gemini-',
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
  // Ignore Gemma models (no longer used for Google AI Studio routing)
  if (/\bgemma/i.test(lower)) return false;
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

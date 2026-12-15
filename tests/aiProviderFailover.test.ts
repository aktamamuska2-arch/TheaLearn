import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectProviderFromApiKey,
  GEMINI_DEFAULT_MODEL,
  GEMINI_FALLBACK_MODELS,
  getDefaultGeminiModelForSlot,
  getDefaultGroqModelForSlot,
  GROQ_FALLBACK_MODELS,
  GROQ_OPTIMAL_MODEL,
  GROQ_SLOT_MODEL_OVERRIDES,
  GROQ_VISION_MODEL,
  isLikelyGeminiModel,
  isLikelyGroqModel,
  resolveEffectiveModelForProvider,
  resolveSlotProvider,
} from '../src/utils/aiProvider';
import { applyExtractedKeysToSlots, extractApiKeysFromText } from '../src/utils/apiKeyParser';
import { ApiKeySlot } from '../src/types';

test('detectProviderFromApiKey distinguishes Groq gsk_ and Coarena coa_ prefixes', () => {
  assert.equal(detectProviderFromApiKey('gsk_syntheticExampleToken1234567890'), 'groq');
  assert.equal(detectProviderFromApiKey('  GSK_UPPERCASEEXAMPLE1234567890  '), 'groq');
  assert.equal(detectProviderFromApiKey('coa_syntheticExampleToken1234567890'), 'coarena');
  assert.equal(detectProviderFromApiKey(''), 'coarena');
});

test('resolveSlotProvider prioritizes unambiguous key prefixes over stale provider flag', () => {
  assert.equal(
    resolveSlotProvider({ apiKey: 'gsk_fakeGroqKeyForUnitTest000001', provider: 'coarena' }),
    'groq'
  );
  assert.equal(
    resolveSlotProvider({ apiKey: 'coa_fakeCoarenaKeyForUnitTest001', provider: 'groq' }),
    'coarena'
  );
  assert.equal(resolveSlotProvider({ apiKey: '', provider: 'groq' }), 'groq');
});

test('resolveEffectiveModelForProvider translates incompatible models cleanly across providers and diversifies Groq slots', () => {
  assert.equal(GROQ_OPTIMAL_MODEL, 'openai/gpt-oss-120b');
  assert.equal(GROQ_VISION_MODEL, 'qwen/qwen3.8-27b');
  assert.deepEqual([...GROQ_FALLBACK_MODELS], [
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'qwen/qwen3.8-27b',
  ]);
  assert.equal(GROQ_SLOT_MODEL_OVERRIDES[1], 'openai/gpt-oss-20b');
  assert.equal(GROQ_SLOT_MODEL_OVERRIDES[2], 'openai/gpt-oss-120b');
  assert.equal(GROQ_SLOT_MODEL_OVERRIDES[3], 'qwen/qwen3.8-27b');
  assert.equal(GROQ_SLOT_MODEL_OVERRIDES[6], 'qwen/qwen3.8-27b');
  assert.equal(getDefaultGroqModelForSlot(3), 'qwen/qwen3.8-27b');

  // Without slotIndex, maps to primary high-OTPM Groq default
  assert.equal(
    resolveEffectiveModelForProvider('groq', 'gpt-6-luna', 'deepseek-v4-1-flash-1017'),
    'openai/gpt-oss-120b'
  );
  // With slotIndex, maps to diversified role-optimal Groq model (e.g., Slot 3 Critic -> qwen/qwen3.8-27b)
  assert.equal(
    resolveEffectiveModelForProvider('groq', 'deepseek-v4-1-flash-1017', undefined, undefined, { slotIndex: 3 }),
    'qwen/qwen3.8-27b'
  );
  // Vision requests on Groq always route to native-vision qwen/qwen3.8-27b even if slot uses gpt-oss
  assert.equal(
    resolveEffectiveModelForProvider('groq', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', undefined, { hasVision: true }),
    'qwen/qwen3.8-27b'
  );
  // Explicit valid Groq override is preserved for text requests
  assert.equal(
    resolveEffectiveModelForProvider('groq', 'gpt-6-luna', 'qwen/qwen3.8-27b'),
    'qwen/qwen3.8-27b'
  );
  // Failing over from Groq model to a Coarena slot prevents leaking Groq-only model ID
  assert.equal(
    resolveEffectiveModelForProvider('coarena', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'),
    'gemini-3-8-flash'
  );
  assert.equal(
    resolveEffectiveModelForProvider('coarena', 'gemini-3-8-flash', 'gpt-6-luna'),
    'gpt-6-luna'
  );
  assert.equal(isLikelyGroqModel('openai/gpt-oss-120b'), true);
  assert.equal(isLikelyGroqModel('qwen/qwen3.8-27b'), true);
  assert.equal(isLikelyGroqModel('gpt-6-luna'), false);
});

test('extractApiKeysFromText extracts mixed Coarena and Groq keys together and tags provider', () => {
  const sampleNotes = [
    '1. Utama: coa_dummyCoarenaKeyAlpha1234567890',
    '2. Cadangan: gsk_dummyGroqKeyBeta123456789012345678',
    '3. Cadangan2: coa_dummyCoarenaKeyGamma123456789',
  ].join('\n');

  const parsed = extractApiKeysFromText(sampleNotes);
  assert.equal(parsed.totalDetected, 3);
  assert.equal(parsed.assignedSlots[0].provider, 'coarena');
  assert.equal(parsed.assignedSlots[0].slotIndex, 1);
  assert.equal(parsed.assignedSlots[1].provider, 'groq');
  assert.equal(parsed.assignedSlots[1].slotIndex, 2);
  assert.equal(parsed.assignedSlots[2].provider, 'coarena');
  assert.equal(parsed.assignedSlots[2].slotIndex, 3);

  const emptySlots: ApiKeySlot[] = [1, 2, 3, 4, 5, 6].map((slotIndex) => ({
    slotIndex,
    label: `Key ${slotIndex}`,
    apiKey: '',
    status: 'empty',
    requestCount: 0,
  }));

  const merged = applyExtractedKeysToSlots(emptySlots, parsed);
  assert.equal(merged[0].provider, 'coarena');
  assert.equal(merged[1].provider, 'groq');
  assert.equal(merged[1].status, 'ready');
  assert.equal(merged[2].provider, 'coarena');
  assert.equal(merged[3].status, 'empty');
});

test('per-(slot, model) cooldown isolates Groq model buckets and rankHealthySlots spreads load by LRU', async () => {
  const {
    clearSlotModelCooldowns,
    getSoonestCooldownWaitMs,
    isSlotModelCoolingDown,
    rankHealthySlots,
    setSlotModelCooldown,
  } = await import('../src/utils/modelHealth');

  clearSlotModelCooldowns();
  setSlotModelCooldown(1, 'openai/gpt-oss-20b', 8_000);
  assert.equal(isSlotModelCoolingDown(1, 'openai/gpt-oss-20b'), true);
  // Same account's other model buckets stay immediately usable
  assert.equal(isSlotModelCoolingDown(1, 'openai/gpt-oss-120b'), false);
  assert.equal(isSlotModelCoolingDown(1, 'qwen/qwen3.8-27b'), false);

  const soonest = getSoonestCooldownWaitMs([
    { slotIndex: 1, modelId: 'openai/gpt-oss-20b' },
  ]);
  assert.ok(soonest !== null && soonest > 0 && soonest <= 8_000);

  clearSlotModelCooldowns();
  assert.equal(isSlotModelCoolingDown(1, 'openai/gpt-oss-20b'), false);

  const slots: ApiKeySlot[] = [
    { slotIndex: 1, label: 'Groq 1', apiKey: 'gsk_dummy11111111111111111111', provider: 'groq', status: 'ready', requestCount: 15, lastUsedAt: 5000 },
    { slotIndex: 2, label: 'Groq 2', apiKey: 'gsk_dummy22222222222222222222', provider: 'groq', status: 'ready', requestCount: 7, lastUsedAt: 3000 },
    { slotIndex: 5, label: 'Groq 5', apiKey: 'gsk_dummy55555555555555555555', provider: 'groq', status: 'ready', requestCount: 1, lastUsedAt: 1000 },
  ];
  const ranked = rankHealthySlots(slots, 99, 'openai/gpt-oss-120b');
  assert.deepEqual(ranked.map((s) => s.slotIndex), [5, 2, 1]);
});

test('detectProviderFromApiKey & resolveSlotProvider identify Google AI Studio AQ. and AIza keys cleanly', () => {
  assert.equal(detectProviderFromApiKey('AQ.dummyGoogleAiStudioKey1234567890abcdef'), 'gemini');
  assert.equal(detectProviderFromApiKey('AIzaSyDummyGoogleAiStudioKey12345678901234'), 'gemini');
  assert.equal(
    resolveSlotProvider({ apiKey: 'AQ.dummyGoogleAiStudioKey1234567890abcdef', provider: 'coarena' }),
    'gemini'
  );
  assert.equal(
    resolveSlotProvider({ apiKey: 'AIzaSyDummyGoogleAiStudioKey12345678901234', provider: 'groq' }),
    'gemini'
  );
  assert.equal(resolveSlotProvider({ apiKey: '', provider: 'gemini' }), 'gemini');
});

test('resolveEffectiveModelForProvider defaults Google AI Studio slots to gemini-3.5-flash-lite and isolates Coarena gemini-3-8-flash', () => {
  assert.equal(GEMINI_DEFAULT_MODEL, 'gemini-3.5-flash-lite');
  assert.deepEqual([...GEMINI_FALLBACK_MODELS], ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']);
  assert.equal(getDefaultGeminiModelForSlot(1), 'gemini-3.5-flash-lite');

  // Coarena's gemini-3-8-flash must stay distinct from Google AI Studio models
  assert.equal(isLikelyGeminiModel('gemini-3-8-flash'), false);
  assert.equal(isLikelyGeminiModel('gemini-4-hydrogen'), true);
  assert.equal(isLikelyGeminiModel('gemini-3.5-flash-lite'), true);
  assert.equal(isLikelyGeminiModel('models/gemini-4-neon'), true);

  // Translates Coarena / Groq model IDs onto gemini-3.5-flash-lite for Google AI Studio slots
  assert.equal(resolveEffectiveModelForProvider('gemini', 'gpt-6-luna'), 'gemini-3.5-flash-lite');
  assert.equal(resolveEffectiveModelForProvider('gemini', 'gemini-3-8-flash'), 'gemini-3.5-flash-lite');
  assert.equal(
    resolveEffectiveModelForProvider('gemini', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'),
    'gemini-3.5-flash-lite'
  );
  // Preserves valid Google AI Studio model selections
  assert.equal(
    resolveEffectiveModelForProvider('gemini', 'gemini-3.5-flash-lite', 'models/gemini-4-neon'),
    'gemini-4-neon'
  );
  // Prevents Google AI Studio models from leaking to Coarena slots
  assert.equal(
    resolveEffectiveModelForProvider('coarena', 'gemini-3.5-flash-lite', 'gemini-4-neon'),
    'gemini-3-8-flash'
  );
});

test('extractApiKeysFromText parses mixed Google AI Studio (AQ./AIza), Coarena, and Groq keys', () => {
  const sampleNotes = [
    '1. Gemini Utama: AQ.syntheticGeminiTokenAlpha1234567890abcd',
    '2. Gemini Cadangan: AIzaSyDummyGoogleAiStudioKey12345678901234',
    '3. Coarena: coa_dummyCoarenaKeyGamma123456789',
    '4. Groq: gsk_dummyGroqKeyDelta1234567890123456',
  ].join('\n');

  const parsed = extractApiKeysFromText(sampleNotes);
  assert.equal(parsed.totalDetected, 4);
  assert.equal(parsed.assignedSlots[0].provider, 'gemini');
  assert.equal(parsed.assignedSlots[0].slotIndex, 1);
  assert.equal(parsed.assignedSlots[1].provider, 'gemini');
  assert.equal(parsed.assignedSlots[1].slotIndex, 2);
  assert.equal(parsed.assignedSlots[2].provider, 'coarena');
  assert.equal(parsed.assignedSlots[2].slotIndex, 3);
  assert.equal(parsed.assignedSlots[3].provider, 'groq');
  assert.equal(parsed.assignedSlots[3].slotIndex, 4);
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProviderRequestHeaders,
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
import {
  convertAnthropicToOpenAiResponse,
  convertOpenAiToAnthropicPayload,
  createAnthropicSseTranslator,
  detectCustomApiFormat,
  getResolvedCustomEndpointPreview,
  normalizeCustomBaseUrl,
  syncCustomConfigToSlots,
  validateCustomBaseUrlSyntax,
} from '../src/utils/customProvider';
import { applyExtractedKeysToSlots, extractApiKeysFromText } from '../src/utils/apiKeyParser';
import { ApiKeySlot, SlotModelOverrides } from '../src/types';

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

test('resolveEffectiveModelForProvider defaults Google AI Studio slots to 7-model heterogeneous formation and excludes Gemma', () => {
  assert.equal(GEMINI_DEFAULT_MODEL, 'gemini-helium');
  assert.deepEqual(
    [...GEMINI_FALLBACK_MODELS],
    [
      'gemini-helium',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ]
  );
  assert.equal(getDefaultGeminiModelForSlot(1), 'gemini-4-hydrogen');
  assert.equal(getDefaultGeminiModelForSlot(2), 'gemini-helium');
  assert.equal(getDefaultGeminiModelForSlot(4), 'gemini-3.8-flash');
  assert.equal(getDefaultGeminiModelForSlot(5), 'gemini-3.5-flash-lite');

  // Coarena's gemini-3-8-flash and retired Gemma models must NOT be treated as Google AI Studio models
  assert.equal(isLikelyGeminiModel('gemini-3-8-flash'), false);
  assert.equal(isLikelyGeminiModel('gemma-4-27b-it'), false);
  assert.equal(isLikelyGeminiModel('models/gemma-3-12b'), false);
  assert.equal(isLikelyGeminiModel('gemini-helium'), true);
  assert.equal(isLikelyGeminiModel('gemini-4-hydrogen'), true);
  assert.equal(isLikelyGeminiModel('gemini-3.8-flash'), true);
  assert.equal(isLikelyGeminiModel('gemini-3.6-flash'), true);
  assert.equal(isLikelyGeminiModel('gemini-3.5-flash'), true);
  assert.equal(isLikelyGeminiModel('gemini-3.5-flash-lite'), true);
  assert.equal(isLikelyGeminiModel('gemini-3.1-flash-lite'), true);
  assert.equal(isLikelyGeminiModel('models/gemini-4-neon'), true);

  // Translates Coarena / Groq model IDs onto the slot's role-appropriate Gemini model
  assert.equal(resolveEffectiveModelForProvider('gemini', 'gpt-6-luna'), 'gemini-helium');
  assert.equal(resolveEffectiveModelForProvider('gemini', 'gemini-3-8-flash'), 'gemini-helium');
  assert.equal(
    resolveEffectiveModelForProvider('gemini', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'),
    'gemini-helium'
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

test('resolveSlotProvider keeps explicit custom provider regardless of key prefix', () => {
  for (const key of [
    'sk-ant-synthetic123456',
    'sk-proj-synthetic123456',
    'gsk_synthetic123456',
    'coa_synthetic123456',
    'AQ.synthetic123456',
    'AIzaSySynthetic123456',
    '',
  ]) {
    assert.equal(resolveSlotProvider({ apiKey: key, provider: 'custom' }), 'custom');
  }
});

test('detectCustomApiFormat distinguishes Anthropic and OpenAI endpoints including OpenRouter Claude models', () => {
  assert.equal(detectCustomApiFormat('https://api.anthropic.com'), 'anthropic');
  assert.equal(detectCustomApiFormat('https://api.anthropic.com/v1/messages'), 'anthropic');
  assert.equal(detectCustomApiFormat('https://gateway.example.com/anthropic/v1'), 'anthropic');
  assert.equal(detectCustomApiFormat('https://proxy.example.com/v1/messages'), 'anthropic');
  assert.equal(detectCustomApiFormat('', 'claude-sonnet-4-20250514'), 'anthropic');
  assert.equal(detectCustomApiFormat('', '', 'sk-ant-api03-dummy'), 'anthropic');

  // OpenRouter serves Claude models through an OpenAI-compatible schema
  assert.equal(detectCustomApiFormat('https://openrouter.ai/api/v1', 'anthropic/claude-sonnet-4'), 'openai');
  assert.equal(detectCustomApiFormat('https://api.openai.com/v1', 'gpt-4o-mini'), 'openai');
  assert.equal(detectCustomApiFormat('https://api.deepseek.com/v1', 'deepseek-chat'), 'openai');
  assert.equal(detectCustomApiFormat('https://proxy.example.com/v1', 'my-model'), 'openai');
});

test('normalizeCustomBaseUrl and preview handle trailing slashes, endpoint suffixes, and bare Anthropic root', () => {
  assert.equal(normalizeCustomBaseUrl('https://api.openai.com/v1/', 'openai'), 'https://api.openai.com/v1');
  assert.equal(
    normalizeCustomBaseUrl('https://api.openai.com/v1/chat/completions', 'openai'),
    'https://api.openai.com/v1'
  );
  assert.equal(
    normalizeCustomBaseUrl('https://openrouter.ai/api/v1/models/', 'openai'),
    'https://openrouter.ai/api/v1'
  );
  assert.equal(normalizeCustomBaseUrl('https://api.anthropic.com', 'anthropic'), 'https://api.anthropic.com/v1');
  assert.equal(
    normalizeCustomBaseUrl('https://api.anthropic.com/v1/messages', 'anthropic'),
    'https://api.anthropic.com/v1'
  );
  assert.equal(
    normalizeCustomBaseUrl('https://proxy.example.com/anthropic/v1/', 'anthropic'),
    'https://proxy.example.com/anthropic/v1'
  );
  assert.equal(
    getResolvedCustomEndpointPreview('https://api.anthropic.com', 'anthropic'),
    'https://api.anthropic.com/v1/messages'
  );
  assert.equal(
    getResolvedCustomEndpointPreview('https://api.openai.com/v1', 'openai'),
    'https://api.openai.com/v1/chat/completions'
  );
});

test('validateCustomBaseUrlSyntax allows public https URLs and rejects insecure, credentialed, or private hosts', () => {
  const valid = [
    'https://api.openai.com/v1',
    'https://api.anthropic.com',
    'https://openrouter.ai/api/v1',
    'https://llm-gateway.example.org/custom/v2',
  ];
  for (const url of valid) {
    const res = validateCustomBaseUrlSyntax(url, 'openai');
    assert.equal(res.ok, true, `Expected valid: ${url}`);
  }

  const invalid = [
    '',
    'http://api.openai.com/v1',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://localhost/v1',
    'https://sub.localhost/v1',
    'https://service.internal/v1',
    'https://printer.local/v1',
    'https://127.0.0.1:8080/v1',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/v1',
    'https://192.168.1.10/v1',
    'https://172.16.0.1/v1',
    'https://[::1]/v1',
    'https://[fe80::1]/v1',
    'https://[fc00::1]/v1',
    'https://user:pass@api.openai.com/v1',
    'https://api.openai.com/v1?key=leak',
    'https://2130706433/v1',
  ];
  for (const url of invalid) {
    const res = validateCustomBaseUrlSyntax(url, 'openai');
    assert.equal(res.ok, false, `Expected rejected: ${url}`);
  }
});

test('syncCustomConfigToSlots propagates baseUrl, format, and model while strictly preserving manual API keys', () => {
  const initialSlots: ApiKeySlot[] = [1, 2, 3, 4, 5, 6].map((slotIndex) => ({
    slotIndex,
    label: `Key ${slotIndex}`,
    apiKey: slotIndex === 1 ? 'sk-ant-slot1-secret' : slotIndex === 3 ? 'sk-ant-slot3-secret' : '',
    provider: 'coarena',
    status: slotIndex === 1 || slotIndex === 3 ? 'ready' : 'empty',
    requestCount: slotIndex * 2,
  }));
  const initialOverrides: SlotModelOverrides = {
    1: 'gemini-3-8-flash',
    2: 'gpt-6-luna',
  };

  const { slots, overrides } = syncCustomConfigToSlots(initialSlots, initialOverrides, {
    baseUrl: 'https://api.anthropic.com',
    apiFormat: 'anthropic',
    model: 'claude-sonnet-4-20250514',
  });

  for (const s of slots) {
    assert.equal(s.provider, 'custom');
    assert.equal(s.customBaseUrl, 'https://api.anthropic.com');
    assert.equal(s.customApiFormat, 'anthropic');
    assert.equal(s.customModel, 'claude-sonnet-4-20250514');
    assert.equal(overrides[s.slotIndex], 'claude-sonnet-4-20250514');
    assert.equal(s.requestCount, s.slotIndex * 2);
  }
  // Distinct manual API keys untouched; empty slots stay strictly empty
  assert.equal(slots[0].apiKey, 'sk-ant-slot1-secret');
  assert.equal(slots[1].apiKey, '');
  assert.equal(slots[2].apiKey, 'sk-ant-slot3-secret');
  assert.equal(slots[3].apiKey, '');
  assert.equal(slots[4].apiKey, '');
  assert.equal(slots[5].apiKey, '');

  // Scoped update for independent mode only modifies target slot
  const scoped = syncCustomConfigToSlots(
    slots,
    overrides,
    { baseUrl: 'https://api.openai.com/v1', apiFormat: 'openai', model: 'gpt-4o-mini' },
    { targetSlotIndices: [2] }
  );
  assert.equal(scoped.slots[0].customApiFormat, 'anthropic');
  assert.equal(scoped.slots[0].customModel, 'claude-sonnet-4-20250514');
  assert.equal(scoped.slots[1].customApiFormat, 'openai');
  assert.equal(scoped.slots[1].customModel, 'gpt-4o-mini');
  assert.equal(scoped.slots[1].apiKey, '');
});

test('resolveEffectiveModelForProvider and buildProviderRequestHeaders handle custom mode cleanly', () => {
  assert.equal(
    resolveEffectiveModelForProvider('custom', 'gpt-6-luna', 'openai/gpt-oss-120b', 'gemini-3-8-flash', {
      customModel: 'claude-sonnet-4-20250514',
    }),
    'claude-sonnet-4-20250514'
  );
  assert.equal(
    resolveEffectiveModelForProvider('custom', '', '', 'gemini-3-8-flash', { customModel: '' }),
    ''
  );

  const headers = buildProviderRequestHeaders({
    provider: 'custom',
    apiKey: 'sk-ant-demo',
    customBaseUrl: 'https://api.anthropic.com/v1/messages',
    customApiFormat: 'anthropic',
  });
  assert.equal(headers['x-ai-provider'], 'custom');
  assert.equal(headers['x-ai-format'], 'anthropic');
  assert.equal(headers['x-ai-base-url'], 'https://api.anthropic.com/v1');
  assert.equal(headers['x-coarena-key'], 'sk-ant-demo');

  const noKeyHeaders = buildProviderRequestHeaders({
    provider: 'custom',
    apiKey: '   ',
    customBaseUrl: 'https://api.openai.com/v1',
    customApiFormat: 'openai',
  });
  assert.equal('x-coarena-key' in noKeyHeaders, false);
});

test('Anthropic request, JSON response, and chunk-split SSE translation round-trip accurately', () => {
  const payload = convertOpenAiToAnthropicPayload({
    model: 'claude-sonnet-4-20250514',
    temperature: 1.7,
    maxTokens: 1024,
    responseFormat: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'You are a tutor.' },
      { role: 'user', content: 'First line.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Inspect image.' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
          { type: 'image_url', image_url: { url: 'https://example.com/pic.png' } },
        ],
      },
      { role: 'assistant', content: 'Sure.' },
    ],
  });

  assert.equal(payload.model, 'claude-sonnet-4-20250514');
  assert.equal(payload.temperature, 1);
  assert.equal(payload.max_tokens, 1024);
  assert.ok(String(payload.system).includes('You are a tutor.'));
  assert.ok(String(payload.system).toLowerCase().includes('json'));
  const msgs = payload.messages as Array<{ role: string; content: unknown }>;
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'user');
  assert.ok(Array.isArray(msgs[0].content) && msgs[0].content.length === 4);
  assert.equal(msgs[1].role, 'assistant');
  assert.equal(msgs[1].content, 'Sure.');

  const openAiResp = convertAnthropicToOpenAiResponse(
    {
      id: 'msg_123',
      model: 'claude-sonnet-4-20250514',
      stop_reason: 'max_tokens',
      content: [
        { type: 'thinking', thinking: 'step 1' },
        { type: 'text', text: 'Hello ' },
        { type: 'text', text: 'world' },
      ],
      usage: { input_tokens: 12, output_tokens: 8 },
    },
    'fallback'
  ) as {
    id: string;
    choices: Array<{ message: { content: string; reasoning_content: string }; finish_reason: string }>;
    usage: { total_tokens: number };
  };

  assert.equal(openAiResp.id, 'msg_123');
  assert.equal(openAiResp.choices[0].message.content, 'Hello world');
  assert.equal(openAiResp.choices[0].message.reasoning_content, 'step 1');
  assert.equal(openAiResp.choices[0].finish_reason, 'length');
  assert.equal(openAiResp.usage.total_tokens, 20);

  const translator = createAnthropicSseTranslator();
  const f1 = translator.push(
    'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_sse"}}\n\n' +
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hmm'
  );
  const f2 = translator.push(
    '"}}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi!"}}\n\n' +
      'event: message_stop\ndata: {"type":"message_stop"}\n\n'
  );
  const all = [...f1, ...f2, ...translator.flush()];
  assert.equal(translator.hasSentDone(), true);
  assert.ok(all.some((f) => f.includes('"reasoning_content":"hmm"') && f.includes('"id":"msg_sse"')));
  assert.ok(all.some((f) => f.includes('"content":"Hi!"')));
  assert.ok(all.some((f) => f === 'data: [DONE]\n\n'));
});



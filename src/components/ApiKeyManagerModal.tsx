import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AiProvider,
  ApiKeySlot,
  CoarenaModel,
  CustomApiFormat,
  CustomRateLimits,
  SlotModelOverrides,
  UiLanguage,
} from '../types';
import { SIX_AGENT_ROLES, DEFAULT_SLOT_MODEL_OVERRIDES } from '../constants/agentRoles';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
import {
  applyExtractedKeysToSlots,
  extractApiKeysFromText,
  ParseApiKeysResult,
} from '../utils/apiKeyParser';
import {
  buildProviderRequestHeaders,
  detectProviderFromApiKey,
  GEMINI_DEFAULT_MODEL,
  GEMINI_RECOMMENDED_MODELS,
  GEMINI_SLOT_MODEL_OVERRIDES,
  getDefaultGeminiModelForSlot,
  getDefaultGroqModelForSlot,
  getProviderDisplayName,
  GROQ_OPTIMAL_MODEL,
  GROQ_RECOMMENDED_MODELS,
  GROQ_SLOT_MODEL_OVERRIDES,
  isLikelyGeminiModel,
  isLikelyGroqModel,
  resolveSlotProvider,
} from '../utils/aiProvider';
import {
  CUSTOM_PROVIDER_PRESETS,
  detectCustomApiFormat,
  getResolvedCustomEndpointPreview,
  normalizeCustomBaseUrl,
  syncCustomConfigToSlots,
  validateCustomBaseUrlSyntax,
} from '../utils/customProvider';
import { clearSlotModelCooldowns } from '../utils/modelHealth';
import {
  formatDelaySeconds,
  getCustomSlotRateSnapshot,
  resetCustomRateDailyUsage,
  sanitizeCustomRateLimits,
  serializeCustomRateLimits,
} from '../utils/customRateLimiter';
import {
  CustomRateLimitsSection,
  SlotCustomRateLimitsToggle,
} from './CustomRateLimitsPanel';
import { GeminiSmartRoutingPanel } from './GeminiSmartRoutingPanel';
import {
  normalizeProjectId,
  setProjectModelCapabilities,
} from '../utils/geminiSmartRouter';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlink,
  X,
  Zap,
} from 'lucide-react';

interface ApiKeyManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  availableModels: CoarenaModel[];
  slotModelOverrides?: SlotModelOverrides;
  isLoadingModels: boolean;
  modelsError: string | null;
  uiLang: UiLanguage;
  onUpdateSlot: (slotIndex: number, patch: Partial<ApiKeySlot>) => void;
  onUpdateAllSlots?: (slots: ApiKeySlot[]) => void;
  onSetActiveSlot: (slotIndex: number) => void;
  onResetAllExhausted: () => void;
  onSelectModel: (modelId: string) => void;
  onUpdateSlotModelOverride?: (slotIndex: number, modelId: string) => void;
  onUpdateAllSlotModelOverrides?: (overrides: SlotModelOverrides) => void;
  onApplyOptimalPreset?: () => void;
  onRefreshModels: () => void;
}

export const ApiKeyManagerModal: React.FC<ApiKeyManagerModalProps> = ({
  isOpen,
  onClose,
  slots,
  activeSlotIndex,
  selectedModel,
  availableModels,
  slotModelOverrides = {},
  isLoadingModels,
  modelsError,
  uiLang,
  onUpdateSlot,
  onUpdateAllSlots,
  onSetActiveSlot,
  onResetAllExhausted,
  onSelectModel,
  onUpdateSlotModelOverride,
  onUpdateAllSlotModelOverrides,
  onApplyOptimalPreset,
  onRefreshModels,
}) => {
  const [visibleKeys, setVisibleKeys] = useState<Record<number, boolean>>({});
  const [modelQuery, setModelQuery] = useState('');
  const [testingSlot, setTestingSlot] = useState<number | null>(null);
  const [testMessage, setTestMessage] = useState<string | null>(null);

  // Custom Mode (OpenAI & Anthropic compatible) state
  const [providerMode, setProviderMode] = useState<'standard' | 'custom'>('standard');
  const [autoSyncCustom, setAutoSyncCustom] = useState(true);
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customApiFormat, setCustomApiFormat] = useState<CustomApiFormat>('openai');
  const [customModel, setCustomModel] = useState('');
  const [formatManuallyChosen, setFormatManuallyChosen] = useState(false);
  const [formatAutoDetected, setFormatAutoDetected] = useState(false);
  const [customRateLimits, setCustomRateLimits] = useState<CustomRateLimits>({});
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [openSlotAdvanced, setOpenSlotAdvanced] = useState<Record<number, boolean>>({});
  const [rateCounterVersion, setRateCounterVersion] = useState(0);
  const wasOpenRef = useRef(false);
  const slotKeyInputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  // Auto-Detect from Notes (Bulk Input) state
  const [batchInput, setBatchInput] = useState('');
  const [isBatchOpen, setIsBatchOpen] = useState(true);
  const [isBatchTesting, setIsBatchTesting] = useState(false);
  const [batchTestProgress, setBatchTestProgress] = useState<{
    current: number;
    total: number;
    slotIndex: number;
  } | null>(null);
  const [batchNotice, setBatchNotice] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const [serverGroqConfigured, setServerGroqConfigured] = useState(false);
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isId = uiLang === 'id';

  const pickSeedCustomSlot = (list: ApiKeySlot[]): ApiKeySlot | undefined => {
    const active = list.find((s) => s.slotIndex === activeSlotIndex);
    if (active && resolveSlotProvider(active) === 'custom' && (active.customBaseUrl || active.customModel)) {
      return active;
    }
    return (
      list.find((s) => resolveSlotProvider(s) === 'custom' && (s.customBaseUrl || s.customModel)) ||
      (active && resolveSlotProvider(active) === 'custom' ? active : undefined) ||
      list.find((s) => resolveSlotProvider(s) === 'custom')
    );
  };

  // Hydrate Custom Mode controls once each time the modal opens
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const customSlots = slots.filter((s) => resolveSlotProvider(s) === 'custom');
    const seed = pickSeedCustomSlot(slots);
    setIsAdvancedOpen(false);
    setOpenSlotAdvanced({});
    if (customSlots.length > 0 && seed) {
      setProviderMode('custom');
      setIsBatchOpen(false);
      const inferredFmt = detectCustomApiFormat(seed.customBaseUrl, seed.customModel, seed.apiKey);
      setCustomBaseUrl(seed.customBaseUrl || '');
      setCustomApiFormat(seed.customApiFormat || inferredFmt);
      setCustomModel(seed.customModel ?? slotModelOverrides[seed.slotIndex] ?? '');
      setCustomRateLimits(sanitizeCustomRateLimits(seed.customRateLimits) ?? {});
      setFormatManuallyChosen(Boolean(seed.customApiFormat && seed.customApiFormat !== inferredFmt));
      setFormatAutoDetected(false);

      const signatures = new Set(
        slots.map((s) =>
          `${resolveSlotProvider(s)}::${(s.customBaseUrl || '').trim()}::${s.customApiFormat || 'openai'}::${(s.customModel || '').trim()}::${serializeCustomRateLimits(s.customRateLimits)}`
        )
      );
      setAutoSyncCustom(signatures.size <= 1);
    } else {
      setProviderMode('standard');
      setIsBatchOpen(true);
      setAutoSyncCustom(true);
      setCustomRateLimits({});
    }
  }, [isOpen, slots, activeSlotIndex, slotModelOverrides]);

  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    let cancelled = false;
    fetch('/api/providers/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) {
          setServerGroqConfigured(Boolean(data?.groq?.serverKeyConfigured));
          setServerGeminiConfigured(Boolean(data?.gemini?.serverKeyConfigured));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerGroqConfigured(false);
          setServerGeminiConfigured(false);
        }
      });
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen]);

  // Synchronous, deterministic parsing without AI
  const parseResult: ParseApiKeysResult = useMemo(() => {
    return extractApiKeysFromText(batchInput);
  }, [batchInput]);

  const customDatalistModels = useMemo(() => {
    const ids = new Set<string>();
    for (const m of availableModels) {
      if (m.provider === 'custom' && m.id.trim()) {
        ids.add(m.id.trim());
      }
    }
    const matchingPreset = CUSTOM_PROVIDER_PRESETS.find(
      (p) => normalizeCustomBaseUrl(p.baseUrl, p.apiFormat) === normalizeCustomBaseUrl(customBaseUrl, customApiFormat)
    );
    if (matchingPreset) {
      ids.add(matchingPreset.defaultModel);
    }
    return Array.from(ids);
  }, [availableModels, customBaseUrl, customApiFormat]);

  if (!isOpen) return null;

  const isCustomMode = providerMode === 'custom';

  const commitSlotUpdates = (nextSlots: ApiKeySlot[], nextOverrides: SlotModelOverrides) => {
    if (onUpdateAllSlots) {
      onUpdateAllSlots(nextSlots);
    } else {
      for (const s of nextSlots) {
        onUpdateSlot(s.slotIndex, {
          provider: s.provider,
          customBaseUrl: s.customBaseUrl,
          customApiFormat: s.customApiFormat,
          customModel: s.customModel,
          customRateLimits: s.customRateLimits,
        });
      }
    }
    if (onUpdateAllSlotModelOverrides) {
      onUpdateAllSlotModelOverrides(nextOverrides);
    } else if (onUpdateSlotModelOverride) {
      for (const [k, v] of Object.entries(nextOverrides)) {
        onUpdateSlotModelOverride(Number(k), v);
      }
    }
  };

  const applyCustomConfig = (
    patch: Partial<{
      baseUrl: string;
      apiFormat: CustomApiFormat;
      model: string;
      rateLimits: CustomRateLimits;
    }>,
    options?: {
      forceSyncAll?: boolean;
      targetSlotIndex?: number;
      allowAutoDetect?: boolean;
      markFormatManual?: boolean;
    }
  ) => {
    const nextBaseUrl = patch.baseUrl !== undefined ? patch.baseUrl : customBaseUrl;
    const nextModel = patch.model !== undefined ? patch.model : customModel;
    const nextRateLimits = patch.rateLimits !== undefined ? patch.rateLimits : customRateLimits;
    const isManual = options?.markFormatManual ? true : formatManuallyChosen;
    let nextFormat = patch.apiFormat !== undefined ? patch.apiFormat : customApiFormat;

    if (options?.markFormatManual) {
      setFormatManuallyChosen(true);
      setFormatAutoDetected(false);
    } else if (options?.allowAutoDetect && !isManual && (nextBaseUrl.trim() || nextModel.trim())) {
      const inferred = detectCustomApiFormat(nextBaseUrl, nextModel);
      if (inferred !== nextFormat) {
        nextFormat = inferred;
      }
      setFormatAutoDetected(true);
    }

    const syncAll = options?.forceSyncAll ?? autoSyncCustom;
    if (syncAll || typeof options?.targetSlotIndex !== 'number') {
      setCustomBaseUrl(nextBaseUrl);
      setCustomApiFormat(nextFormat);
      setCustomModel(nextModel);
      if (patch.rateLimits !== undefined) {
        setCustomRateLimits(nextRateLimits);
      }
    }

    if (syncAll) {
      const synced = syncCustomConfigToSlots(slots, slotModelOverrides, {
        baseUrl: nextBaseUrl,
        apiFormat: nextFormat,
        model: nextModel,
        rateLimits: nextRateLimits,
      });
      commitSlotUpdates(synced.slots, synced.overrides);
      onSelectModel(nextModel.trim());
    } else if (typeof options?.targetSlotIndex === 'number') {
      const synced = syncCustomConfigToSlots(
        slots,
        slotModelOverrides,
        {
          baseUrl: nextBaseUrl,
          apiFormat: nextFormat,
          model: nextModel,
          ...(patch.rateLimits !== undefined ? { rateLimits: nextRateLimits } : {}),
        },
        { targetSlotIndices: [options.targetSlotIndex] }
      );
      commitSlotUpdates(synced.slots, synced.overrides);
      if (options.targetSlotIndex === activeSlotIndex) {
        onSelectModel(nextModel.trim());
      }
    }
  };

  const handleSelectMode = (nextMode: 'standard' | 'custom') => {
    setProviderMode(nextMode);
    if (nextMode === 'custom') {
      setIsBatchOpen(false);
      const seed = pickSeedCustomSlot(slots);
      const nextUrl = seed?.customBaseUrl ?? customBaseUrl;
      const nextModel = seed?.customModel ?? customModel;
      const nextFmt =
        seed?.customApiFormat ??
        (nextUrl || nextModel ? detectCustomApiFormat(nextUrl, nextModel, seed?.apiKey) : customApiFormat);
      const nextLimits =
        sanitizeCustomRateLimits(seed?.customRateLimits) ??
        sanitizeCustomRateLimits(customRateLimits) ??
        {};
      setCustomBaseUrl(nextUrl);
      setCustomApiFormat(nextFmt);
      setCustomModel(nextModel);
      setCustomRateLimits(nextLimits);

      // Immediately tag slots as custom when no filled standard keys would be affected
      const hasFilledStandardKey = slots.some(
        (s) => s.apiKey.trim().length > 0 && resolveSlotProvider(s) !== 'custom'
      );
      if (!hasFilledStandardKey && autoSyncCustom) {
        const synced = syncCustomConfigToSlots(slots, slotModelOverrides, {
          baseUrl: nextUrl,
          apiFormat: nextFmt,
          model: nextModel,
          rateLimits: nextLimits,
        });
        commitSlotUpdates(synced.slots, synced.overrides);
        if (nextModel.trim()) {
          onSelectModel(nextModel.trim());
        }
      }
    } else {
      setIsBatchOpen(true);
      // Cleanly revert empty custom slots back to default provider when returning to Standard mode
      const hasEmptyCustom = slots.some((s) => !s.apiKey.trim() && s.provider === 'custom');
      if (hasEmptyCustom) {
        const nextSlots = slots.map((s) =>
          !s.apiKey.trim() && s.provider === 'custom' ? { ...s, provider: undefined } : s
        );
        commitSlotUpdates(nextSlots, slotModelOverrides);
      }
    }
  };

  const handleToggleAutoSync = () => {
    const next = !autoSyncCustom;
    setAutoSyncCustom(next);
    if (next) {
      const seed = pickSeedCustomSlot(slots);
      const nextUrl = customBaseUrl.trim() || seed?.customBaseUrl || '';
      const nextModel = customModel.trim() || seed?.customModel || '';
      const nextFmt = customBaseUrl.trim()
        ? customApiFormat
        : seed?.customApiFormat || detectCustomApiFormat(nextUrl, nextModel);
      const nextLimits =
        sanitizeCustomRateLimits(customRateLimits) ??
        sanitizeCustomRateLimits(seed?.customRateLimits) ??
        {};
      setCustomBaseUrl(nextUrl);
      setCustomApiFormat(nextFmt);
      setCustomModel(nextModel);
      setCustomRateLimits(nextLimits);
      const synced = syncCustomConfigToSlots(slots, slotModelOverrides, {
        baseUrl: nextUrl,
        apiFormat: nextFmt,
        model: nextModel,
        rateLimits: nextLimits,
      });
      commitSlotUpdates(synced.slots, synced.overrides);
      onSelectModel(nextModel.trim());
      setTestMessage(
        isId
          ? 'Sinkronisasi 6 slot aktif: Base URL, format, model, dan batas laju disamakan. API key tiap slot tetap tidak berubah.'
          : '6-slot sync enabled: Base URL, format, model, and rate limits aligned. Every slot API key stays untouched.'
      );
    }
  };

  const filteredModels = availableModels.filter((m) =>
    m.id.toLowerCase().includes(modelQuery.toLowerCase())
  );

  const configuredCount = slots.filter((s) => s.apiKey.trim().length > 0).length;
  const healthyCount = slots.filter(
    (s) => s.apiKey.trim().length > 0 && (s.status === 'ready' || s.status === 'active')
  ).length;
  const customUrlCheck = customBaseUrl.trim()
    ? validateCustomBaseUrlSyntax(customBaseUrl, customApiFormat)
    : null;
  const customEndpointPreview = getResolvedCustomEndpointPreview(customBaseUrl, customApiFormat);
  const activePresetId =
    CUSTOM_PROVIDER_PRESETS.find(
      (p) =>
        p.apiFormat === customApiFormat &&
        normalizeCustomBaseUrl(p.baseUrl, p.apiFormat) ===
          normalizeCustomBaseUrl(customBaseUrl, customApiFormat)
    )?.id ?? null;
  const hasTestableCustomSlot = slots.some(
    (s) =>
      resolveSlotProvider(s) === 'custom' &&
      s.apiKey.trim().length > 0 &&
      validateCustomBaseUrlSyntax(s.customBaseUrl || '', s.customApiFormat || 'openai').ok
  );

  const verifySlotConnection = async (
    slot: ApiKeySlot
  ): Promise<{ ok: boolean; status: number; error?: string; viaChatPing?: boolean }> => {
    const provider = resolveSlotProvider(slot);
    if (provider === 'custom') {
      const fmt =
        slot.customApiFormat || detectCustomApiFormat(slot.customBaseUrl, slot.customModel, slot.apiKey);
      const check = validateCustomBaseUrlSyntax(slot.customBaseUrl || '', fmt);
      if (!check.ok) {
        return { ok: false, status: 400, error: check.error };
      }
    }

    const headers = buildProviderRequestHeaders(slot);
    if (provider === 'gemini' && slot.projectId) {
      const safeProject = normalizeProjectId(slot.projectId);
      if (safeProject) headers['x-project-id'] = safeProject;
    }
    const res = await fetch('/api/ai/models', { headers });
    const parsed = await parseJsonResponseSafe<{
      error?: { message?: string };
      data?: unknown;
      availableIds?: string[];
    }>(res);
    if (parsed.isHtml) {
      return { ok: false, status: parsed.status, error: formatHtmlBackendError('/api/ai/models', parsed.status) };
    }
    if (parsed.ok && parsed.data) {
      if (provider === 'gemini' && Array.isArray(parsed.data?.availableIds) && parsed.data.availableIds.length > 0) {
        setProjectModelCapabilities(slot, parsed.data.availableIds);
      }
      return { ok: true, status: res.status };
    }

    // Some custom OpenAI/Anthropic-compatible gateways omit GET /models (404/405); verify with a tiny chat ping if a model is configured
    const modelToPing = (slot.customModel || slotModelOverrides[slot.slotIndex] || '').trim();
    if (provider === 'custom' && (res.status === 404 || res.status === 405) && modelToPing) {
      const pingRes = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: buildProviderRequestHeaders(slot, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          model: modelToPing,
          messages: [{ role: 'user', content: 'Reply OK' }],
          max_tokens: 128,
          reasoning_mode: 'disabled',
          temperature: 0,
        }),
      });
      const pingParsed = await parseJsonResponseSafe<{ error?: { message?: string } }>(pingRes);
      if (pingParsed.ok && !pingParsed.isHtml) {
        return { ok: true, status: pingRes.status, viaChatPing: true };
      }
      return {
        ok: false,
        status: pingRes.status,
        error: pingParsed.data?.error?.message || `HTTP ${pingRes.status}`,
      };
    }

    return {
      ok: false,
      status: res.status,
      error: parsed.data?.error?.message || `HTTP ${res.status}`,
    };
  };

  const handleTestSlot = async (slot: ApiKeySlot): Promise<boolean> => {
    if (!slot.apiKey.trim()) return false;
    const provider = resolveSlotProvider(slot);
    const providerName =
      provider === 'custom'
        ? `Custom (${(slot.customApiFormat || 'openai') === 'anthropic' ? 'Anthropic' : 'OpenAI'})`
        : getProviderDisplayName(provider);
    setTestingSlot(slot.slotIndex);
    setTestMessage(null);
    try {
      const result = await verifySlotConnection(slot);
      if (result.ok) {
        onUpdateSlot(slot.slotIndex, { status: 'active', provider, lastError: undefined });
        onSetActiveSlot(slot.slotIndex);
        if (provider === 'groq' && onUpdateSlotModelOverride) {
          const currentOverride = slotModelOverrides[slot.slotIndex];
          if (!currentOverride || !isLikelyGroqModel(currentOverride)) {
            onUpdateSlotModelOverride(slot.slotIndex, getDefaultGroqModelForSlot(slot.slotIndex));
          }
        } else if (provider === 'gemini') {
          if (onUpdateSlotModelOverride) {
            const currentOverride = slotModelOverrides[slot.slotIndex];
            if (!currentOverride || !isLikelyGeminiModel(currentOverride)) {
              onUpdateSlotModelOverride(slot.slotIndex, getDefaultGeminiModelForSlot(slot.slotIndex));
            }
          }
          if (!isLikelyGeminiModel(selectedModel)) {
            onSelectModel(GEMINI_DEFAULT_MODEL);
          }
        } else if (provider === 'custom') {
          const effective = (slot.customModel || slotModelOverrides[slot.slotIndex] || '').trim();
          if (effective) {
            onSelectModel(effective);
          }
        }
        setTestMessage(
          isId
            ? `Slot ${slot.slotIndex} (${providerName}) terhubung${result.viaChatPing ? ' via uji chat' : ''} dan diaktifkan.`
            : `Slot ${slot.slotIndex} (${providerName}) verified${result.viaChatPing ? ' via chat ping' : ''} and activated.`
        );
        return true;
      } else {
        const errText = result.error || `HTTP ${result.status}`;
        onUpdateSlot(slot.slotIndex, {
          status: result.status === 400 || result.status === 401 || result.status === 403 ? 'invalid' : 'exhausted',
          lastError: errText,
        });
        setTestMessage(`Slot ${slot.slotIndex}: ${errText}`);
        return false;
      }
    } catch (err) {
      setTestMessage(err instanceof Error ? err.message : 'Network error');
      return false;
    } finally {
      setTestingSlot(null);
    }
  };

  // Batch Test All Configured Slots
  const handleTestAllSlots = async (targetSlots: ApiKeySlot[] = slots) => {
    const populated = targetSlots.filter((s) => s.apiKey.trim().length > 0);
    if (populated.length === 0) {
      setBatchNotice({
        type: 'info',
        text: isId
          ? 'Belum ada API key yang terisi untuk diuji.'
          : 'No API keys configured to test.',
      });
      return;
    }

    setIsBatchTesting(true);
    setBatchNotice(null);
    setTestMessage(null);

    let passedCount = 0;
    let failedCount = 0;
    let firstHealthySlot: number | null = null;
    let currentSlotsState = [...targetSlots];

    for (let i = 0; i < populated.length; i++) {
      const slot = populated[i];
      setBatchTestProgress({
        current: i + 1,
        total: populated.length,
        slotIndex: slot.slotIndex,
      });

      try {
        const provider = resolveSlotProvider(slot);
        const result = await verifySlotConnection(slot);

        if (result.ok) {
          passedCount++;
          const nextStatus = firstHealthySlot === null ? 'active' : 'ready';
          if (firstHealthySlot === null) {
            firstHealthySlot = slot.slotIndex;
          }
          currentSlotsState = currentSlotsState.map((s) =>
            s.slotIndex === slot.slotIndex
              ? { ...s, provider, status: nextStatus, lastError: undefined }
              : s
          );
          onUpdateSlot(slot.slotIndex, { provider, status: nextStatus, lastError: undefined });
        } else {
          failedCount++;
          const errText = result.error || `HTTP ${result.status}`;
          const nextStatus =
            result.status === 400 || result.status === 401 || result.status === 403
              ? 'invalid'
              : 'exhausted';
          currentSlotsState = currentSlotsState.map((s) =>
            s.slotIndex === slot.slotIndex
              ? { ...s, status: nextStatus, lastError: errText }
              : s
          );
          onUpdateSlot(slot.slotIndex, { status: nextStatus, lastError: errText });
        }
      } catch (err) {
        failedCount++;
        const errText = err instanceof Error ? err.message : 'Network failure';
        currentSlotsState = currentSlotsState.map((s) =>
          s.slotIndex === slot.slotIndex
            ? { ...s, status: 'invalid', lastError: errText }
            : s
        );
        onUpdateSlot(slot.slotIndex, { status: 'invalid', lastError: errText });
      }
    }

    if (firstHealthySlot !== null) {
      onSetActiveSlot(firstHealthySlot);
      const firstSlotObj = currentSlotsState.find((s) => s.slotIndex === firstHealthySlot);
      if (firstSlotObj && resolveSlotProvider(firstSlotObj) === 'gemini' && !isLikelyGeminiModel(selectedModel)) {
        onSelectModel(GEMINI_DEFAULT_MODEL);
      }
      onRefreshModels();
    }

    if (onUpdateAllSlots) {
      onUpdateAllSlots(currentSlotsState);
    }

    setIsBatchTesting(false);
    setBatchTestProgress(null);

    setBatchNotice({
      type: passedCount > 0 ? 'success' : 'error',
      text: isId
        ? `Hasil Uji Sekaligus: ${passedCount}/${populated.length} key valid.${
            firstHealthySlot !== null
              ? ` Slot ${firstHealthySlot} diaktifkan, model live diperbarui.`
              : ' Semua key gagal verifikasi.'
          }`
        : `Batch test finished: ${passedCount}/${populated.length} keys valid.${
            firstHealthySlot !== null
              ? ` Slot ${firstHealthySlot} activated, live models refreshed.`
              : ' All keys failed validation.'
          }`,
    });
  };

  // Apply parsed keys to slots
  const handleApplyExtracted = (testImmediately = false) => {
    if (parseResult.assignedSlots.length === 0) return;

    const nextSlots = applyExtractedKeysToSlots(slots, parseResult, {
      preserveLabels: true,
    });

    if (onUpdateAllSlots) {
      onUpdateAllSlots(nextSlots);
    } else {
      for (const item of parseResult.assignedSlots) {
        onUpdateSlot(item.slotIndex, {
          apiKey: item.key,
          provider: item.provider,
          label: item.label,
          status: 'ready',
          lastError: undefined,
          cooldownUntil: undefined,
        });
      }
    }

    if (onUpdateSlotModelOverride) {
      for (const item of parseResult.assignedSlots) {
        const cur = slotModelOverrides[item.slotIndex] || '';
        if (item.provider === 'gemini' && !isLikelyGeminiModel(cur)) {
          onUpdateSlotModelOverride(item.slotIndex, getDefaultGeminiModelForSlot(item.slotIndex));
        } else if (item.provider === 'groq' && !isLikelyGroqModel(cur)) {
          onUpdateSlotModelOverride(item.slotIndex, getDefaultGroqModelForSlot(item.slotIndex));
        }
      }
    }

    if (parseResult.assignedSlots.every((a) => a.provider === 'gemini') && !isLikelyGeminiModel(selectedModel)) {
      onSelectModel(GEMINI_DEFAULT_MODEL);
    }

    setBatchNotice({
      type: 'success',
      text: isId
        ? `Berhasil memasukkan ${parseResult.assignedSlots.length} API key ke slot secara otomatis.`
        : `Successfully assigned ${parseResult.assignedSlots.length} API keys across slots.`,
    });

    if (testImmediately) {
      handleTestAllSlots(nextSlots);
    }
  };

  // Read from clipboard automatically
  const handlePasteClipboard = async () => {
    try {
      if (typeof navigator?.clipboard?.readText === 'function') {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          setBatchInput(text);
          const detected = extractApiKeysFromText(text);
          if (detected.totalDetected > 0) {
            setBatchNotice({
              type: 'info',
              text: isId
                ? `Berhasil membaca clipboard! Terdeteksi ${detected.totalDetected} API key.`
                : `Clipboard read! Detected ${detected.totalDetected} API key(s).`,
            });
          } else {
            setBatchNotice({
              type: 'info',
              text: isId
                ? 'Teks clipboard ditempel, namun belum terdeteksi awalan "coa_...", "gsk_...", "AQ....", atau "AIza...". Periksa catatan Anda.'
                : 'Pasted from clipboard, but no "coa_...", "gsk_...", "AQ....", or "AIza..." keys recognized.',
            });
          }
          return;
        }
      }
      setBatchNotice({
        type: 'info',
        text: isId
          ? 'Clipboard kosong atau izin browser ditolak. Silakan tempel manual dengan Ctrl+V / Cmd+V.'
          : 'Clipboard empty or blocked. Please paste manually using Ctrl+V / Cmd+V.',
      });
    } catch {
      setBatchNotice({
        type: 'info',
        text: isId
          ? 'Tidak dapat mengakses clipboard secara otomatis. Silakan tempel manual di kotak teks (Ctrl+V / Cmd+V).'
          : 'Cannot access clipboard automatically. Please paste manually into the textarea.',
      });
    }
  };

  // Clear all slots
  const handleClearAllSlots = () => {
    const cleared = slots.map((s) => ({
      ...s,
      apiKey: '',
      status: 'empty' as const,
      lastError: undefined,
      cooldownUntil: undefined,
    }));
    if (onUpdateAllSlots) {
      onUpdateAllSlots(cleared);
    } else {
      for (const s of slots) {
        onUpdateSlot(s.slotIndex, {
          apiKey: '',
          status: 'empty',
          lastError: undefined,
          cooldownUntil: undefined,
        });
      }
    }
    setBatchNotice({
      type: 'info',
      text: isId ? 'Seluruh slot telah dikosongkan.' : 'All slots have been cleared.',
    });
  };

  // Handle single slot paste that might contain multiple keys
  const handleSlotPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    slotIndex: number
  ) => {
    const pastedText = e.clipboardData.getData('text');
    if (!pastedText) return;

    const detected = extractApiKeysFromText(pastedText);
    if (detected.totalDetected > 1) {
      // User pasted whole notes block into a single slot! Auto-intercept and assign across slots
      e.preventDefault();
      setBatchInput(pastedText);
      setIsBatchOpen(true);
      const nextSlots = applyExtractedKeysToSlots(slots, detected, { preserveLabels: true });
      if (onUpdateAllSlots) {
        onUpdateAllSlots(nextSlots);
      } else {
        for (const item of detected.assignedSlots) {
          onUpdateSlot(item.slotIndex, {
            apiKey: item.key,
            provider: item.provider,
            label: item.label,
            status: 'ready',
            lastError: undefined,
          });
        }
      }
      setBatchNotice({
        type: 'success',
        text: isId
          ? `Mendeteksi ${detected.totalDetected} API key dari tempelan Anda! Seluruh slot (1–${detected.assignedSlots.length}) telah diisi otomatis.`
          : `Detected ${detected.totalDetected} API keys! Automatically populated slots 1–${detected.assignedSlots.length}.`,
      });
    } else if (detected.totalDetected === 1 && detected.assignedSlots[0]) {
      // Just extract the clean key token without line noise
      e.preventDefault();
      const single = detected.assignedSlots[0];
      onUpdateSlot(slotIndex, {
        apiKey: single.key,
        provider: single.provider,
        status: 'ready',
        lastError: undefined,
        cooldownUntil: undefined,
      });
      if (single.provider === 'groq' && onUpdateSlotModelOverride) {
        const cur = slotModelOverrides[slotIndex];
        if (!cur || !isLikelyGroqModel(cur)) {
          onUpdateSlotModelOverride(slotIndex, getDefaultGroqModelForSlot(slotIndex));
        }
      } else if (single.provider === 'gemini') {
        if (onUpdateSlotModelOverride) {
          const cur = slotModelOverrides[slotIndex];
          if (!cur || !isLikelyGeminiModel(cur)) {
            onUpdateSlotModelOverride(slotIndex, getDefaultGeminiModelForSlot(slotIndex));
          }
        }
        if (!isLikelyGeminiModel(selectedModel)) {
          onSelectModel(GEMINI_DEFAULT_MODEL);
        }
      }
    }
  };

  const renderStatusLabel = (slot: ApiKeySlot) => {
    switch (slot.status) {
      case 'active':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#34D399]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isId ? 'Aktif' : 'Active'}
          </span>
        );
      case 'ready':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E8A838]">
            <Check className="w-3.5 h-3.5" />
            {isId ? 'Siap (Cadangan)' : 'Ready (Standby)'}
          </span>
        );
      case 'exhausted': {
        const remainSec =
          slot.cooldownUntil && slot.cooldownUntil > nowMs
            ? Math.ceil((slot.cooldownUntil - nowMs) / 1000)
            : 0;
        if (remainSec <= 0) {
          return (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E8A838]">
              <Check className="w-3.5 h-3.5" />
              {isId ? 'Siap (Pulih)' : 'Ready (Recovered)'}
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FBBF24]">
            <AlertTriangle className="w-3.5 h-3.5" />
            {isId ? `Jeda (${remainSec}d)` : `Cooldown (${remainSec}s)`}
          </span>
        );
      }
      case 'invalid':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F87171]">
            <ShieldAlert className="w-3.5 h-3.5" />
            {isId ? 'Tidak Valid' : 'Invalid Key'}
          </span>
        );
      default:
        return (
          <span className="text-xs text-[#686B73]">
            {isId ? 'Kosong' : 'Empty'}
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2.5 sm:p-4">
      <div className="w-full max-w-5xl max-h-[92vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#272A30] bg-[#0B0C0E]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#17191C] border border-[#272A30] flex items-center justify-center text-[#E8A838] shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-display font-semibold text-[#F4F3EF] truncate">
                {isId
                  ? 'API Keys Multi-Provider & Custom Mode (6 Slot)'
                  : 'Multi-Provider & Custom Mode API Keys (6 Slots)'}
              </h2>
              <p className="text-xs text-[#94969C] truncate tabular-nums">
                {configuredCount}/6 {isId ? 'slot terisi' : 'configured'} · {healthyCount}{' '}
                {isId ? 'siap pakai' : 'healthy'} ·{' '}
                <span className="font-mono text-[#E8A838]">Coarena</span> ·{' '}
                <span className="font-mono text-[#34D399]">Groq</span> ·{' '}
                <span className="font-mono text-[#38BDF8]">Gemini</span> ·{' '}
                <span className="font-mono text-[#A5B4FC]">Custom (OpenAI · Anthropic)</span>
                {serverGroqConfigured && (
                  <span className="text-[#34D399]">
                    {' '}· {isId ? 'GROQ server' : 'GROQ server'}
                  </span>
                )}
                {serverGeminiConfigured && (
                  <span className="text-[#38BDF8]">
                    {' '}· {isId ? 'GEMINI server' : 'GEMINI server'}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-5">
          {/* Provider Mode Switch & Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex max-w-full rounded-lg bg-[#0E0F11] border border-[#272A30] p-1 text-xs"
              role="tablist"
              aria-label={isId ? 'Mode provider AI' : 'AI provider mode'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={!isCustomMode}
                onClick={() => handleSelectMode('standard')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  !isCustomMode
                    ? 'bg-[#1E2025] text-[#F4F3EF] border border-[#343840]'
                    : 'text-[#94969C] hover:text-[#F4F3EF] border border-transparent'
                }`}
              >
                {isId ? 'Standar' : 'Standard'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isCustomMode}
                onClick={() => handleSelectMode('custom')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap min-w-0 truncate ${
                  isCustomMode
                    ? 'bg-[#1E202B] text-[#A5B4FC] border border-[#818CF8]/45'
                    : 'text-[#94969C] hover:text-[#F4F3EF] border border-transparent'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Custom (OpenAI · Anthropic)</span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleTestAllSlots()}
                disabled={isBatchTesting || configuredCount === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                <Zap className={`w-3.5 h-3.5 ${isBatchTesting ? 'animate-spin' : ''}`} />
                {isBatchTesting
                  ? isId
                    ? `Menguji (${batchTestProgress?.current || 1}/${batchTestProgress?.total || configuredCount})...`
                    : `Testing (${batchTestProgress?.current || 1}/${batchTestProgress?.total || configuredCount})...`
                  : isId
                  ? 'Uji Semua Key'
                  : 'Test All Keys'}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearSlotModelCooldowns();
                  onResetAllExhausted();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#343840] text-[#D4D3CE] hover:text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                title={isId ? 'Reset status limit slot' : 'Reset exhausted status'}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {isId ? 'Reset Limit' : 'Reset Cooldown'}
              </button>
            </div>
          </div>

          {/* CUSTOM MODE ENDPOINT SYNC PANEL */}
          {isCustomMode && (
            <div className="rounded-xl border border-[#818CF8]/35 bg-[#121318] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-display font-semibold text-[#F4F3EF]">
                    {isId ? 'Konfigurasi Endpoint Custom' : 'Custom Endpoint Configuration'}
                  </h3>
                  <p className="text-xs text-[#94969C] mt-0.5">
                    {autoSyncCustom
                      ? isId
                        ? 'Ubah Base URL, format, atau model sekali — otomatis diterapkan ke Slot 1–6. API key tetap diisi manual per slot.'
                        : 'Set Base URL, format, or model once — synced across Slots 1–6. API keys remain strictly manual per slot.'
                      : isId
                      ? 'Mode independen aktif — atur Base URL, format, dan model langsung pada masing-masing slot di bawah.'
                      : 'Independent mode active — configure Base URL, format, and model individually on each slot below.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleToggleAutoSync}
                  aria-pressed={autoSyncCustom}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    autoSyncCustom
                      ? 'bg-[#818CF8]/15 border-[#818CF8]/45 text-[#A5B4FC] hover:bg-[#818CF8]/20'
                      : 'bg-[#17191C] border-[#343840] text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  {autoSyncCustom ? <Link2 className="w-3.5 h-3.5" /> : <Unlink className="w-3.5 h-3.5" />}
                  {autoSyncCustom
                    ? isId
                      ? 'Sinkron 6 Slot'
                      : 'Sync 6 Slots'
                    : isId
                    ? 'Independen'
                    : 'Independent'}
                </button>
              </div>

              {autoSyncCustom && (
                <>
                  {/* Quick-fill endpoint presets (never touch API keys) */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[#94969C] mr-1">
                      {isId ? 'Preset cepat:' : 'Quick fill:'}
                    </span>
                    {CUSTOM_PROVIDER_PRESETS.map((preset) => {
                      const isActivePreset = activePresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            applyCustomConfig(
                              {
                                baseUrl: preset.baseUrl,
                                apiFormat: preset.apiFormat,
                                model: preset.defaultModel,
                              },
                              { forceSyncAll: true, markFormatManual: true }
                            )
                          }
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                            isActivePreset
                              ? 'bg-[#818CF8]/18 border-[#818CF8]/55 text-[#C7D2FE]'
                              : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#343840] hover:text-[#F4F3EF]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* 3-field synced config row */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                    <div className="md:col-span-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#D4D3CE]">
                          {isId ? 'Format API' : 'API Format'}
                        </span>
                        {formatAutoDetected && (
                          <span className="text-[10px] font-mono text-[#A5B4FC]">
                            {isId ? 'otomatis' : 'auto'}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 rounded-lg bg-[#0E0F11] border border-[#272A30] p-0.5 text-xs">
                        <button
                          type="button"
                          aria-pressed={customApiFormat === 'openai'}
                          onClick={() =>
                            applyCustomConfig({ apiFormat: 'openai' }, { markFormatManual: true })
                          }
                          className={`py-1.5 rounded-md font-medium transition-colors ${
                            customApiFormat === 'openai'
                              ? 'bg-[#1E202B] text-[#C7D2FE]'
                              : 'text-[#94969C] hover:text-[#F4F3EF]'
                          }`}
                        >
                          OpenAI
                        </button>
                        <button
                          type="button"
                          aria-pressed={customApiFormat === 'anthropic'}
                          onClick={() =>
                            applyCustomConfig({ apiFormat: 'anthropic' }, { markFormatManual: true })
                          }
                          className={`py-1.5 rounded-md font-medium transition-colors ${
                            customApiFormat === 'anthropic'
                              ? 'bg-[#1E202B] text-[#C7D2FE]'
                              : 'text-[#94969C] hover:text-[#F4F3EF]'
                          }`}
                        >
                          Anthropic
                        </button>
                      </div>
                    </div>

                    <div className="md:col-span-5 space-y-1.5 min-w-0">
                      <label
                        htmlFor="custom-sync-base-url"
                        className="block text-[11px] font-medium text-[#D4D3CE]"
                      >
                        Base URL
                      </label>
                      <input
                        id="custom-sync-base-url"
                        type="url"
                        value={customBaseUrl}
                        onChange={(e) => {
                          if (!e.target.value.trim()) {
                            setFormatManuallyChosen(false);
                            setFormatAutoDetected(false);
                          }
                          applyCustomConfig(
                            { baseUrl: e.target.value },
                            { allowAutoDetect: true }
                          );
                        }}
                        placeholder={
                          customApiFormat === 'anthropic'
                            ? 'https://api.anthropic.com/v1'
                            : 'https://api.openai.com/v1'
                        }
                        className={`w-full rounded-lg bg-[#0E0F11] border px-3 py-2 text-xs font-mono text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none ${
                          customUrlCheck && !customUrlCheck.ok
                            ? 'border-[#F87171]/70 focus:border-[#F87171]'
                            : 'border-[#272A30] focus:border-[#818CF8]'
                        }`}
                      />
                      {customUrlCheck && !customUrlCheck.ok ? (
                        <p className="text-[11px] text-[#F87171] leading-snug">
                          {customUrlCheck.error}
                        </p>
                      ) : customEndpointPreview ? (
                        <p
                          className="text-[11px] font-mono text-[#94969C] truncate"
                          title={`POST ${customEndpointPreview}`}
                        >
                          → POST {customEndpointPreview}
                        </p>
                      ) : (
                        <p className="text-[11px] text-[#686B73]">
                          {isId ? 'Wajib https:// (endpoint publik)' : 'Requires public https:// URL'}
                        </p>
                      )}
                    </div>

                    <div className="md:col-span-4 space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="custom-sync-model"
                          className="text-[11px] font-medium text-[#D4D3CE]"
                        >
                          {isId ? 'Nama Model' : 'Model Name'}
                        </label>
                        <button
                          type="button"
                          onClick={onRefreshModels}
                          disabled={isLoadingModels || !hasTestableCustomSlot}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A5B4FC] hover:text-[#C7D2FE] disabled:opacity-40 transition-colors"
                          title={
                            hasTestableCustomSlot
                              ? isId
                                ? 'Ambil daftar model dari endpoint custom'
                                : 'Fetch model list from custom endpoint'
                              : isId
                              ? 'Isi Base URL valid dan minimal 1 API key terlebih dahulu'
                              : 'Enter a valid Base URL and at least 1 API key first'
                          }
                        >
                          <RefreshCw className={`w-3 h-3 ${isLoadingModels ? 'animate-spin' : ''}`} />
                          {isId ? 'Tarik Model' : 'Fetch'}
                        </button>
                      </div>
                      <input
                        id="custom-sync-model"
                        type="text"
                        list="thealearn-custom-models-datalist"
                        value={customModel}
                        onChange={(e) =>
                          applyCustomConfig({ model: e.target.value }, { allowAutoDetect: true })
                        }
                        placeholder={
                          customApiFormat === 'anthropic'
                            ? 'claude-sonnet-4-20250514'
                            : 'gpt-4o-mini'
                        }
                        className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#818CF8] px-3 py-2 text-xs font-mono text-[#C7D2FE] placeholder:text-[#686B73] focus:outline-none"
                      />
                    </div>
                  </div>

                  <CustomRateLimitsSection
                    limits={customRateLimits}
                    isOpen={isAdvancedOpen}
                    onToggleOpen={() => setIsAdvancedOpen((prev) => !prev)}
                    onChange={(nextLimits) =>
                      applyCustomConfig({ rateLimits: nextLimits }, { forceSyncAll: true })
                    }
                    onReset={() => applyCustomConfig({ rateLimits: {} }, { forceSyncAll: true })}
                    hasDailyUsage={
                      rateCounterVersion >= 0 &&
                      slots.some(
                        (s) =>
                          resolveSlotProvider(s) === 'custom' &&
                          getCustomSlotRateSnapshot(s, nowMs).rpdUsed > 0
                      )
                    }
                    onResetDailyUsage={() => {
                      resetCustomRateDailyUsage(
                        slots.filter((s) => resolveSlotProvider(s) === 'custom')
                      );
                      setRateCounterVersion((v) => v + 1);
                    }}
                    uiLang={uiLang}
                  />
                </>
              )}

              {/* Glanceable 6-slot sync & manual API key matrix */}
              <div className="pt-3 border-t border-[#272A30] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="flex items-center gap-1">
                    {slots.map((slot) => {
                      const isCustom = resolveSlotProvider(slot) === 'custom';
                      const hasKey = slot.apiKey.trim().length > 0;
                      const isSynced =
                        isCustom &&
                        (slot.customBaseUrl || '').trim() === customBaseUrl.trim() &&
                        (slot.customModel || '').trim() === customModel.trim() &&
                        Boolean(customBaseUrl.trim() || customModel.trim());
                      return (
                        <button
                          key={slot.slotIndex}
                          type="button"
                          onClick={() => slotKeyInputRefs.current[slot.slotIndex]?.focus()}
                          title={
                            isId
                              ? `Slot ${slot.slotIndex}${!autoSyncCustom && isCustom && !isSynced ? ' (endpoint khusus)' : ''}: ${hasKey ? 'API key terisi' : 'API key belum diisi (klik untuk fokus)'}`
                              : `Slot ${slot.slotIndex}${!autoSyncCustom && isCustom && !isSynced ? ' (custom override)' : ''}: ${hasKey ? 'API key set' : 'API key empty (click to focus)'}`
                          }
                          className={`w-6 h-6 rounded border font-mono text-[11px] font-medium tabular-nums transition-colors ${
                            hasKey && isCustom
                              ? 'bg-[#818CF8]/25 border-[#818CF8] text-[#EEF2FF]'
                              : isSynced
                              ? 'bg-[#171923] border-[#818CF8]/45 text-[#A5B4FC] hover:border-[#818CF8]'
                              : 'bg-[#0E0F11] border-[#272A30] text-[#686B73] hover:text-[#D4D3CE]'
                          }`}
                        >
                          {slot.slotIndex}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-[#94969C] tabular-nums">
                    {autoSyncCustom
                      ? isId
                        ? `Tersinkron ke 6 slot · ${slots.filter((s) => resolveSlotProvider(s) === 'custom' && s.apiKey.trim()).length}/6 API key terisi`
                        : `Synced across 6 slots · ${slots.filter((s) => resolveSlotProvider(s) === 'custom' && s.apiKey.trim()).length}/6 keys entered`
                      : isId
                      ? `${slots.filter((s) => resolveSlotProvider(s) === 'custom').length} slot custom · ${slots.filter((s) => resolveSlotProvider(s) === 'custom' && s.apiKey.trim()).length} API key terisi`
                      : `${slots.filter((s) => resolveSlotProvider(s) === 'custom').length} custom slots · ${slots.filter((s) => resolveSlotProvider(s) === 'custom' && s.apiKey.trim()).length} keys entered`}
                  </span>
                </div>
                <span className="text-[11px] text-[#94969C]">
                  {isId
                    ? 'API key tidak pernah disalin otomatis antar slot.'
                    : 'API keys are never auto-copied across slots.'}
                </span>
              </div>
              <datalist id="thealearn-custom-models-datalist">
                {customDatalistModels.map((id) => (
                  <option key={id} value={id} />
                ))}
              </datalist>
            </div>
          )}

          {/* AUTO-DETECT FROM NOTES / BULK PASTE PANEL (Standard mode only) */}
          {!isCustomMode && (
          <div className="rounded-xl border border-[#272A30] bg-[#121316] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 flex-1 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-[#E8A838]/15 border border-[#E8A838]/40 flex items-center justify-center text-[#E8A838] shrink-0">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-display font-semibold text-[#F4F3EF]">
                      {isId
                        ? 'Input Otomatis dari Catatan (Deteksi Logika 1–6)'
                        : 'Auto-Detect from Notes (Deterministic 1–6)'}
                    </h3>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-[#1F2228] border border-[#343840] text-[#E8A838]">
                      {isId ? 'Tanpa AI · Cepat' : 'Pure Logic'}
                    </span>
                  </div>
                  <p className="text-xs text-[#94969C]">
                    {isId
                      ? 'Tempel catatanmu (campuran AQ...., AIza..., coa_..., dan gsk_...). Sistem otomatis membedakan Google AI Studio, Coarena, dan Groq ke slot 1 sampai 6.'
                      : 'Paste your notes (mixed AQ...., AIza..., coa_..., and gsk_...). Automatically detects Google AI Studio, Coarena, and Groq keys into slots 1–6.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#343840] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap"
                  title="Baca otomatis dari Clipboard"
                >
                  <Clipboard className="w-3.5 h-3.5 text-[#E8A838]" />
                  {isId ? 'Tempel dari Clipboard' : 'Paste from Clipboard'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsBatchOpen((v) => !v)}
                  className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
                  aria-label="Toggle batch panel"
                >
                  {isBatchOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isBatchOpen && (
              <div className="space-y-3 pt-1">
                <div className="relative">
                  <textarea
                    rows={3}
                    value={batchInput}
                    onChange={(e) => setBatchInput(e.target.value)}
                    placeholder={
                      isId
                        ? 'Tempel catatanmu di sini (contoh:\n1. AQ.xxxxxxxxxxxxxxxxxxxx\n2. coa_xxxxxxxxxxxxxxxxxxxx\n3. gsk_xxxxxxxxxxxxxxxxxxxx\natau daftar tanpa nomor). Sistem otomatis mendeteksi Google AI Studio, Coarena & Groq.'
                        : 'Paste notes here (e.g.:\n1. AQ.xxxxxxxxxxxxxxxxxxxx\n2. coa_xxxxxxxxxxxxxxxxxxxx\n3. gsk_xxxxxxxxxxxxxxxxxxxx\nor raw lines). Automatically detects Google AI Studio, Coarena & Groq.'
                    }
                    className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-xs font-mono text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none leading-relaxed resize-y"
                  />
                  {batchInput && (
                    <button
                      type="button"
                      onClick={() => setBatchInput('')}
                      className="absolute right-2.5 top-2.5 text-[#94969C] hover:text-[#F4F3EF] p-1 rounded bg-[#17191C]/80"
                      title={isId ? 'Kosongkan input catatan' : 'Clear notes input'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Real-time detection pill badges & actions */}
                {parseResult.totalDetected > 0 ? (
                  <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
                        <span className="text-xs font-semibold text-[#F4F3EF]">
                          {isId
                            ? `Terdeteksi ${parseResult.totalDetected} API Key:`
                            : `Identified ${parseResult.totalDetected} API Keys:`}
                        </span>
                        {parseResult.unassignedKeys.length > 0 && (
                          <span className="text-[11px] text-[#FBBF24]">
                            ({isId ? `${parseResult.unassignedKeys.length} melebihi 6 slot` : `${parseResult.unassignedKeys.length} exceed 6 slots`})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleApplyExtracted(false)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {isId
                            ? `Terapkan ke Slot (1–${parseResult.assignedSlots.length})`
                            : `Apply to Slots (1–${parseResult.assignedSlots.length})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyExtracted(true)}
                          disabled={isBatchTesting}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#343840] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap disabled:opacity-40"
                        >
                          <Zap className={`w-3.5 h-3.5 text-[#E8A838] ${isBatchTesting ? 'animate-spin' : ''}`} />
                          {isId ? 'Terapkan & Uji Semua' : 'Apply & Test All'}
                        </button>
                      </div>
                    </div>

                    {/* Preview chips */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                      {parseResult.assignedSlots.map((item) => (
                        <div
                          key={item.slotIndex}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#17191C] border border-[#272A30] text-xs"
                        >
                          <span className="w-5 h-5 rounded bg-[#1F2228] text-[#E8A838] font-mono text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                            {item.slotIndex}
                          </span>
                          <span className="font-mono text-[11px] text-[#F4F3EF] truncate flex-1" title={item.key}>
                            {item.key.slice(0, 10)}...{item.key.slice(-6)}
                          </span>
                          <span
                            className={`text-[10px] font-mono font-medium shrink-0 ${
                              item.provider === 'groq'
                                ? 'text-[#34D399]'
                                : item.provider === 'gemini'
                                ? 'text-[#38BDF8]'
                                : 'text-[#E8A838]'
                            }`}
                          >
                            {item.provider === 'groq'
                              ? 'Groq'
                              : item.provider === 'gemini'
                              ? 'Gemini'
                              : 'Coarena'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : batchInput.trim().length > 0 ? (
                  <div className="rounded-lg bg-[#261214] border border-[#F87171]/40 px-3 py-2 text-xs text-[#F87171] flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>
                      {isId
                        ? 'Belum menemukan format API key yang sesuai ("AQ...." / "AIza..." untuk Google AI Studio, "coa_..." untuk Coarena, atau "gsk_..." untuk Groq).'
                        : 'No valid key pattern found yet ("AQ...." / "AIza..." for Google AI Studio, "coa_..." for Coarena, or "gsk_..." for Groq).'}
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </div>
          )}

          {/* Batch Notice or Single Test Message */}
          {batchNotice && (
            <div
              className={`rounded-lg px-4 py-2.5 text-xs flex items-center justify-between gap-2 ${
                batchNotice.type === 'success'
                  ? 'bg-[#0F231A] border border-[#34D399]/40 text-[#34D399]'
                  : batchNotice.type === 'error'
                  ? 'bg-[#261214] border border-[#F87171]/40 text-[#F87171]'
                  : 'bg-[#17191C] border border-[#E8A838]/40 text-[#F4F3EF]'
              }`}
            >
              <span>{batchNotice.text}</span>
              <button
                type="button"
                onClick={() => setBatchNotice(null)}
                className="text-current opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {testMessage && !batchNotice && (
            <div className="rounded-lg bg-[#0E0F11] border border-[#E8A838]/40 px-4 py-2.5 text-xs text-[#F4F3EF] flex items-center justify-between gap-2">
              <span>{testMessage}</span>
              <button
                type="button"
                onClick={() => setTestMessage(null)}
                className="text-[#94969C] hover:text-[#F4F3EF]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Section title for 6 Slots */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94969C]">
                {isCustomMode
                  ? isId
                    ? 'Slot API Key Manual (1–6)'
                    : 'Manual API Key Slots (1–6)'
                  : isId
                  ? 'Daftar Slot Key Individu (1–6)'
                  : 'Individual Key Slots (1–6)'}
              </h3>
              {!isCustomMode && onUpdateSlotModelOverride && (
                <button
                  type="button"
                  onClick={() => {
                    if (onApplyOptimalPreset) {
                      onApplyOptimalPreset();
                    } else {
                      for (let i = 1; i <= 6; i++) {
                        onUpdateSlotModelOverride(i, DEFAULT_SLOT_MODEL_OVERRIDES[i] || '');
                      }
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/50 text-[11px] font-mono text-[#E8A838] transition-colors"
                  title={
                    isId
                      ? 'Terapkan formasi 3 model rekomendasi: Slot 1 & 4 Gemini, Slot 2 & 6 Luna, Slot 3 & 5 DeepSeek'
                      : 'Apply recommended 3-model formation: Slots 1 & 4 Gemini, Slots 2 & 6 Luna, Slots 3 & 5 DeepSeek'
                  }
                >
                  <Sparkles className="w-3 h-3 text-[#E8A838]" />
                  {isId ? 'Formasi 3-Model Coarena' : 'Coarena 3-Model Combo'}
                </button>
              )}
              {!isCustomMode && onUpdateSlotModelOverride && slots.some((s) => resolveSlotProvider(s) === 'gemini') && (
                <button
                  type="button"
                  onClick={() => {
                    let count = 0;
                    for (const s of slots) {
                      if (resolveSlotProvider(s) === 'gemini') {
                        onUpdateSlotModelOverride(
                          s.slotIndex,
                          GEMINI_SLOT_MODEL_OVERRIDES[s.slotIndex] || GEMINI_DEFAULT_MODEL
                        );
                        count++;
                      }
                    }
                    onSelectModel(GEMINI_DEFAULT_MODEL);
                    setBatchNotice({
                      type: 'success',
                      text: isId
                        ? `Formasi 7-model smart routing Gemini (Helium → Hydrogen → 3.8/3.6/3.5 Flash → 3.5/3.1 Flash Lite) diterapkan ke ${count} slot.`
                        : `Applied 7-model Gemini smart routing formation (Helium → Hydrogen → 3.8/3.6/3.5 Flash → 3.5/3.1 Flash Lite) to ${count} slot(s).`,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0E1E2B] hover:bg-[#13293A] border border-[#38BDF8]/40 text-[11px] font-mono text-[#38BDF8] transition-colors"
                >
                  <Sparkles className="w-3 h-3" />
                  {isId ? 'Smart Routing 7-Model Gemini' : 'Gemini 7-Model Smart Routing'}
                </button>
              )}
              {!isCustomMode && onUpdateSlotModelOverride && slots.some((s) => resolveSlotProvider(s) === 'groq') && (
                <button
                  type="button"
                  onClick={() => {
                    let count = 0;
                    for (const s of slots) {
                      if (resolveSlotProvider(s) === 'groq') {
                        onUpdateSlotModelOverride(
                          s.slotIndex,
                          GROQ_SLOT_MODEL_OVERRIDES[s.slotIndex] || GROQ_OPTIMAL_MODEL
                        );
                        count++;
                      }
                    }
                    setBatchNotice({
                      type: 'success',
                      text: isId
                        ? `Formasi 3-model Groq diterapkan ke ${count} slot: Builder (gpt-oss-120b), Kritikus Ilmu/Arbitrator & Vision (qwen3.8-27b), Arsitek/Psikometrik/Editor (gpt-oss-20b).`
                        : `3-model Groq formation applied to ${count} slot(s): Builder (gpt-oss-120b), Critic/Arbitrator & Vision (qwen3.8-27b), Architect/Psychometrician/Editor (gpt-oss-20b).`,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F231A] hover:bg-[#153024] border border-[#34D399]/40 text-[11px] font-mono text-[#34D399] transition-colors"
                >
                  <Zap className="w-3 h-3" />
                  {isId ? 'Formasi 3-Model Groq' : 'Groq 3-Model Combo'}
                </button>
              )}
            </div>
            {configuredCount > 0 && (
              <button
                type="button"
                onClick={handleClearAllSlots}
                className="inline-flex items-center gap-1 text-[11px] text-[#94969C] hover:text-[#F87171] transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                {isId ? 'Kosongkan Semua' : 'Clear All'}
              </button>
            )}
          </div>

          {/* 6 API Key Slots Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {slots.map((slot) => {
              const isCurrent = slot.slotIndex === activeSlotIndex && slot.apiKey.trim().length > 0;
              const isVisible = !!visibleKeys[slot.slotIndex];
              const slotProvider = resolveSlotProvider(slot);
              const isGroqSlot = slotProvider === 'groq';
              const isGeminiSlot = slotProvider === 'gemini';
              const isCustomSlot = slotProvider === 'custom';
              const slotFormat: CustomApiFormat =
                slot.customApiFormat ||
                detectCustomApiFormat(slot.customBaseUrl, slot.customModel, slot.apiKey);
              const slotCustomModelVal =
                slot.customModel ?? slotModelOverrides[slot.slotIndex] ?? '';
              const slotCustomUrlCheck =
                isCustomSlot && !autoSyncCustom && (slot.customBaseUrl || '').trim()
                  ? validateCustomBaseUrlSyntax(slot.customBaseUrl || '', slotFormat)
                  : null;
              const dedicatedRole = SIX_AGENT_ROLES.find((r) => r.preferredSlot === slot.slotIndex);
              const groqModelIds = Array.from(
                new Set([
                  ...GROQ_RECOMMENDED_MODELS.map((m) => m.id),
                  ...availableModels
                    .filter((m) => m.provider === 'groq' || (m.provider !== 'custom' && isLikelyGroqModel(m.id)))
                    .map((m) => m.id),
                ])
              );
              const geminiModelIds = Array.from(
                new Set([
                  ...GEMINI_RECOMMENDED_MODELS.map((m) => m.id),
                  ...availableModels
                    .filter(
                      (m) =>
                        !/\bgemma/i.test(m.id) &&
                        (m.provider === 'gemini' || (m.provider !== 'custom' && isLikelyGeminiModel(m.id)))
                    )
                    .map((m) => m.id.replace(/^models\//i, '')),
                ])
              );
              const coarenaModels = availableModels.filter(
                (m) =>
                  m.provider !== 'groq' &&
                  m.provider !== 'gemini' &&
                  m.provider !== 'custom' &&
                  !isLikelyGroqModel(m.id) &&
                  !isLikelyGeminiModel(m.id)
              );
              const handleSwitchProvider = (nextProvider: AiProvider) => {
                if (nextProvider === 'custom') {
                  const seedUrl = slot.customBaseUrl || customBaseUrl;
                  const seedFmt = slot.customApiFormat || customApiFormat;
                  const seedModel = slot.customModel ?? customModel;
                  const seedLimits =
                    sanitizeCustomRateLimits(slot.customRateLimits) ??
                    sanitizeCustomRateLimits(customRateLimits);
                  onUpdateSlot(slot.slotIndex, {
                    provider: 'custom',
                    customBaseUrl: seedUrl,
                    customApiFormat: seedFmt,
                    customModel: seedModel,
                    customRateLimits: seedLimits,
                  });
                  onUpdateSlotModelOverride?.(slot.slotIndex, seedModel);
                  if (!isCustomMode) {
                    setProviderMode('custom');
                    setIsBatchOpen(false);
                    setCustomBaseUrl(seedUrl);
                    setCustomApiFormat(seedFmt);
                    setCustomModel(seedModel);
                    setCustomRateLimits(seedLimits ?? {});
                  }
                  return;
                }
                onUpdateSlot(slot.slotIndex, { provider: nextProvider });
                if (onUpdateSlotModelOverride) {
                  if (nextProvider === 'groq') {
                    onUpdateSlotModelOverride(slot.slotIndex, getDefaultGroqModelForSlot(slot.slotIndex));
                  } else if (nextProvider === 'gemini') {
                    onUpdateSlotModelOverride(slot.slotIndex, getDefaultGeminiModelForSlot(slot.slotIndex));
                  } else if (
                    isLikelyGroqModel(slotModelOverrides[slot.slotIndex] || '') ||
                    isLikelyGeminiModel(slotModelOverrides[slot.slotIndex] || '') ||
                    isCustomSlot
                  ) {
                    onUpdateSlotModelOverride(slot.slotIndex, DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] || '');
                  }
                }
              };
              return (
                <div
                  key={slot.slotIndex}
                  className={`rounded-xl p-4 border transition-colors ${
                    isCurrent
                      ? isCustomSlot
                        ? 'bg-[#171923] border-[#818CF8]/65'
                        : 'bg-[#1E2025] border-[#E8A838]/70'
                      : 'bg-[#0E0F11] border-[#272A30]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-md bg-[#17191C] border border-[#272A30] font-mono text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums ${
                          isCustomSlot ? 'text-[#A5B4FC]' : 'text-[#E8A838]'
                        }`}
                      >
                        {slot.slotIndex}
                      </span>
                      <input
                        type="text"
                        value={slot.label}
                        onChange={(e) => onUpdateSlot(slot.slotIndex, { label: e.target.value })}
                        placeholder={`Key ${slot.slotIndex}`}
                        aria-label={`Label slot ${slot.slotIndex}`}
                        className="bg-transparent text-sm font-medium text-[#F4F3EF] focus:outline-none border-b border-transparent focus:border-[#E8A838] w-16 sm:w-20 min-w-0 truncate"
                      />
                      <div className="inline-flex rounded border border-[#272A30] bg-[#141619] p-0.5 text-[10px] font-mono shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSwitchProvider('coarena')}
                          title="Coarena"
                          className={`px-1.5 py-0.5 rounded-sm transition-colors ${
                            slotProvider === 'coarena'
                              ? 'bg-[#E8A838]/20 text-[#E8A838] font-semibold'
                              : 'text-[#686B73] hover:text-[#D4D3CE]'
                          }`}
                        >
                          Coa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchProvider('groq')}
                          title="Groq"
                          className={`px-1.5 py-0.5 rounded-sm transition-colors ${
                            isGroqSlot
                              ? 'bg-[#34D399]/20 text-[#34D399] font-semibold'
                              : 'text-[#686B73] hover:text-[#D4D3CE]'
                          }`}
                        >
                          Groq
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchProvider('gemini')}
                          title="Google AI Studio (Gemini)"
                          className={`px-1.5 py-0.5 rounded-sm transition-colors ${
                            isGeminiSlot
                              ? 'bg-[#38BDF8]/20 text-[#38BDF8] font-semibold'
                              : 'text-[#686B73] hover:text-[#D4D3CE]'
                          }`}
                        >
                          Gem
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchProvider('custom')}
                          title="Custom AI (OpenAI / Anthropic)"
                          className={`px-1.5 py-0.5 rounded-sm transition-colors ${
                            isCustomSlot
                              ? 'bg-[#818CF8]/22 text-[#C7D2FE] font-semibold'
                              : 'text-[#686B73] hover:text-[#D4D3CE]'
                          }`}
                        >
                          Custom
                        </button>
                      </div>
                    </div>
                    <div className="shrink-0 whitespace-nowrap">{renderStatusLabel(slot)}</div>
                  </div>

                  {dedicatedRole && (
                    <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-[#141619] border border-[#272A30]">
                      <span className={`font-medium truncate ${isCustomSlot ? 'text-[#A5B4FC]' : 'text-[#E8A838]'}`}>
                        {dedicatedRole.preferredSlot}. {isId ? dedicatedRole.titleId : dedicatedRole.titleEn}
                      </span>
                      <span className="text-[#94969C] truncate max-w-[175px]" title={isId ? dedicatedRole.dimensionId : dedicatedRole.dimensionEn}>
                        {isId ? dedicatedRole.dimensionId : dedicatedRole.dimensionEn}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        ref={(el) => {
                          slotKeyInputRefs.current[slot.slotIndex] = el;
                        }}
                        type={isVisible ? 'text' : 'password'}
                        value={slot.apiKey}
                        aria-label={`API key slot ${slot.slotIndex}`}
                        onPaste={(e) => {
                          // Custom mode keeps API keys strictly manual per slot (no cross-slot auto-fill)
                          if (isCustomSlot || isCustomMode) return;
                          handleSlotPaste(e, slot.slotIndex);
                        }}
                        onChange={(e) => {
                          const val = e.target.value;
                          const trimmed = val.trim();
                          if (isCustomSlot) {
                            onUpdateSlot(slot.slotIndex, {
                              apiKey: val,
                              provider: 'custom',
                              status: trimmed ? 'ready' : 'empty',
                              lastError: undefined,
                              cooldownUntil: undefined,
                            });
                            return;
                          }
                          const hasKnownPrefix =
                            trimmed.toLowerCase().startsWith('gsk_') ||
                            trimmed.toLowerCase().startsWith('coa_') ||
                            trimmed.toLowerCase().startsWith('ca_') ||
                            trimmed.startsWith('AQ.') ||
                            trimmed.startsWith('AIza');
                          const nextProvider = hasKnownPrefix
                            ? detectProviderFromApiKey(trimmed)
                            : slot.provider;
                          onUpdateSlot(slot.slotIndex, {
                            apiKey: val,
                            ...(nextProvider ? { provider: nextProvider } : {}),
                            status: trimmed ? 'ready' : 'empty',
                            lastError: undefined,
                            cooldownUntil: undefined,
                          });
                          if (nextProvider === 'groq' && onUpdateSlotModelOverride) {
                            const cur = slotModelOverrides[slot.slotIndex];
                            if (!cur || !isLikelyGroqModel(cur)) {
                              onUpdateSlotModelOverride(slot.slotIndex, getDefaultGroqModelForSlot(slot.slotIndex));
                            }
                          } else if (nextProvider === 'gemini') {
                            if (onUpdateSlotModelOverride) {
                              const cur = slotModelOverrides[slot.slotIndex];
                              if (!cur || !isLikelyGeminiModel(cur)) {
                                onUpdateSlotModelOverride(slot.slotIndex, getDefaultGeminiModelForSlot(slot.slotIndex));
                              }
                            }
                            if (!isLikelyGeminiModel(selectedModel)) {
                              onSelectModel(GEMINI_DEFAULT_MODEL);
                            }
                          }
                        }}
                        placeholder={
                          isCustomSlot
                            ? slotFormat === 'anthropic'
                              ? isId
                                ? 'sk-ant-... (isi manual)'
                                : 'sk-ant-... (manual entry)'
                              : isId
                              ? 'sk-... (isi manual)'
                              : 'sk-... (manual entry)'
                            : isGeminiSlot
                            ? 'AQ.... / AIza... (Google AI Studio)'
                            : isGroqSlot
                            ? 'gsk_... (Groq API)'
                            : 'AQ.... (Gemini) / coa_... / gsk_...'
                        }
                        className={`w-full rounded-lg bg-[#17191C] border px-3 py-2 pr-9 text-xs font-mono text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none ${
                          isCustomSlot
                            ? 'border-[#272A30] focus:border-[#818CF8]'
                            : 'border-[#272A30] focus:border-[#E8A838]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleKeys((prev) => ({
                            ...prev,
                            [slot.slotIndex]: !prev[slot.slotIndex],
                          }))
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#94969C] hover:text-[#F4F3EF]"
                        aria-label="Toggle visibility"
                      >
                        {isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={!slot.apiKey.trim() || testingSlot === slot.slotIndex || isBatchTesting}
                      onClick={() => handleTestSlot(slot)}
                      className="px-3 py-2 rounded-lg bg-[#17191C] hover:bg-[#272A30] border border-[#343840] disabled:opacity-40 text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                    >
                      {testingSlot === slot.slotIndex
                        ? '...'
                        : isId
                        ? 'Uji & Pakai'
                        : 'Test & Use'}
                    </button>
                  </div>

                  {(() => {
                    const isCooldownExpired =
                      slot.status === 'exhausted' &&
                      (!slot.cooldownUntil || slot.cooldownUntil <= nowMs);
                    const rawErr = isCooldownExpired ? undefined : slot.lastError;
                    const formatCompactError = (msg: string) => {
                      const lower = msg.toLowerCase();
                      const retryMatch = msg.match(/try again in\s+([0-9.ms]+)/i);
                      const suffix = retryMatch ? ` (${retryMatch[1]})` : '';
                      if (lower.includes('otpm') || lower.includes('output tokens per minute')) {
                        return isId ? `Batas output/mnt${suffix}` : `Output TPM limit${suffix}`;
                      }
                      if (lower.includes('request too large')) {
                        return isId ? `Payload terlalu besar${suffix}` : `Request too large${suffix}`;
                      }
                      if (lower.includes('rate limit') || lower.includes('429')) {
                        return isId ? `Batas kuota/mnt${suffix}` : `Rate limit${suffix}`;
                      }
                      return msg.length > 48 ? `${msg.slice(0, 48)}…` : msg;
                    };
                    const rateSnapshot =
                      isCustomSlot && rateCounterVersion >= 0
                        ? getCustomSlotRateSnapshot(slot, nowMs)
                        : null;
                    const rateUsageParts =
                      rateSnapshot?.enforced && rateSnapshot.limits
                        ? [
                            rateSnapshot.limits.requestsPerMinute !== undefined
                              ? `${rateSnapshot.rpmUsed}/${rateSnapshot.limits.requestsPerMinute} ${isId ? 'mnt' : 'min'}`
                              : null,
                            rateSnapshot.limits.requestsPerDay !== undefined
                              ? `${rateSnapshot.rpdUsed}/${rateSnapshot.limits.requestsPerDay} ${isId ? 'hari' : 'day'}`
                              : null,
                            rateSnapshot.limits.maxConcurrent !== undefined &&
                            rateSnapshot.limits.requestsPerMinute === undefined &&
                            rateSnapshot.limits.requestsPerDay === undefined
                              ? `${rateSnapshot.inFlight}/${rateSnapshot.limits.maxConcurrent} ${isId ? 'paralel' : 'parallel'}`
                              : rateSnapshot.inFlight > 0
                              ? `${rateSnapshot.inFlight} ${isId ? 'aktif' : 'active'}`
                              : null,
                            rateSnapshot.limits.minDelayMs !== undefined &&
                            rateSnapshot.limits.requestsPerMinute === undefined &&
                            rateSnapshot.limits.requestsPerDay === undefined &&
                            rateSnapshot.limits.maxConcurrent === undefined
                              ? `${isId ? 'jeda' : 'delay'} ${formatDelaySeconds(rateSnapshot.limits.minDelayMs, uiLang)} ${isId ? 'dtk' : 's'}`
                              : null,
                            rateSnapshot.dailyExhausted ? (isId ? 'habis' : 'exhausted') : null,
                          ].filter((part): part is string => Boolean(part))
                        : [];
                    const isRateAtMinuteOrParallelCap = Boolean(
                      rateSnapshot?.enforced &&
                        rateSnapshot.limits &&
                        ((rateSnapshot.limits.requestsPerMinute !== undefined &&
                          rateSnapshot.rpmUsed >= rateSnapshot.limits.requestsPerMinute) ||
                          (rateSnapshot.limits.maxConcurrent !== undefined &&
                            rateSnapshot.inFlight >= rateSnapshot.limits.maxConcurrent))
                    );
                    return (
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[#94969C] font-mono tabular-nums">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="shrink-0">
                            {isId ? 'Permintaan:' : 'Requests:'} {slot.requestCount}
                          </span>
                          {rateUsageParts.length > 0 && (
                            <span
                              className={`text-[10px] truncate ${
                                rateSnapshot?.dailyExhausted
                                  ? 'text-[#F87171]'
                                  : isRateAtMinuteOrParallelCap
                                  ? 'text-[#FBBF24]'
                                  : 'text-[#94969C]'
                              }`}
                              title={rateUsageParts.join(' · ')}
                            >
                              · {rateUsageParts.join(' · ')}
                            </span>
                          )}
                        </div>
                        {rawErr && (
                          <span className="text-[#F87171] truncate" title={rawErr}>
                            {formatCompactError(rawErr)}
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  {isCustomSlot ? (
                    <div className="mt-2.5 pt-2.5 border-t border-[#272A30] space-y-2">
                      {!autoSyncCustom && (
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <div className="inline-flex rounded border border-[#272A30] bg-[#141619] p-0.5 text-[10px] font-mono shrink-0">
                              <button
                                type="button"
                                aria-label={`Format OpenAI slot ${slot.slotIndex}`}
                                aria-pressed={slotFormat === 'openai'}
                                title="OpenAI-compatible (/v1/chat/completions)"
                                onClick={() =>
                                  onUpdateSlot(slot.slotIndex, { customApiFormat: 'openai' })
                                }
                                className={`px-1.5 py-0.5 rounded-sm transition-colors ${
                                  slotFormat === 'openai'
                                    ? 'bg-[#818CF8]/22 text-[#C7D2FE] font-semibold'
                                    : 'text-[#686B73] hover:text-[#D4D3CE]'
                                }`}
                              >
                                OAI
                              </button>
                              <button
                                type="button"
                                aria-label={`Format Anthropic slot ${slot.slotIndex}`}
                                aria-pressed={slotFormat === 'anthropic'}
                                title="Anthropic-compatible (/v1/messages)"
                                onClick={() =>
                                  onUpdateSlot(slot.slotIndex, { customApiFormat: 'anthropic' })
                                }
                                className={`px-1.5 py-0.5 rounded-sm transition-colors ${
                                  slotFormat === 'anthropic'
                                    ? 'bg-[#818CF8]/22 text-[#C7D2FE] font-semibold'
                                    : 'text-[#686B73] hover:text-[#D4D3CE]'
                                }`}
                              >
                                Anth
                              </button>
                            </div>
                            <input
                              type="url"
                              aria-label={`Base URL slot ${slot.slotIndex}`}
                              value={slot.customBaseUrl || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                const inferred = val.trim()
                                  ? detectCustomApiFormat(val, slot.customModel)
                                  : slotFormat;
                                onUpdateSlot(slot.slotIndex, {
                                  customBaseUrl: val,
                                  customApiFormat: inferred,
                                });
                              }}
                              placeholder={
                                slotFormat === 'anthropic'
                                  ? 'https://api.anthropic.com/v1'
                                  : 'https://api.openai.com/v1'
                              }
                              className={`flex-1 min-w-0 rounded-md bg-[#17191C] border px-2 py-1 text-[11px] font-mono text-[#D4D3CE] placeholder:text-[#686B73] focus:outline-none ${
                                slotCustomUrlCheck && !slotCustomUrlCheck.ok
                                  ? 'border-[#F87171]/70'
                                  : 'border-[#272A30] focus:border-[#818CF8]'
                              }`}
                            />
                          </div>
                          {slotCustomUrlCheck && !slotCustomUrlCheck.ok && (
                            <p className="text-[10px] text-[#F87171]">{slotCustomUrlCheck.error}</p>
                          )}
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[#94969C] shrink-0">
                          {isId ? 'Model:' : 'Model:'}
                        </span>
                        <input
                          type="text"
                          list="thealearn-custom-models-datalist"
                          aria-label={`Model slot ${slot.slotIndex}`}
                          value={slotCustomModelVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (autoSyncCustom) {
                              applyCustomConfig({ model: val }, { forceSyncAll: true });
                            } else {
                              onUpdateSlot(slot.slotIndex, { customModel: val });
                              onUpdateSlotModelOverride?.(slot.slotIndex, val);
                            }
                          }}
                          placeholder={
                            slotFormat === 'anthropic'
                              ? 'claude-sonnet-4-20250514'
                              : 'gpt-4o-mini'
                          }
                          className="flex-1 min-w-0 rounded-md bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#C7D2FE] placeholder:text-[#686B73] focus:outline-none focus:border-[#818CF8]"
                        />
                        {autoSyncCustom && isCustomMode && (
                          <span className="text-[10px] font-mono text-[#94969C] shrink-0">
                            {isId ? 'sinkron' : 'synced'}
                          </span>
                        )}
                      </div>
                      {!autoSyncCustom && (
                        <SlotCustomRateLimitsToggle
                          slotIndex={slot.slotIndex}
                          limits={slot.customRateLimits}
                          isOpen={Boolean(openSlotAdvanced[slot.slotIndex])}
                          onToggleOpen={() =>
                            setOpenSlotAdvanced((prev) => ({
                              ...prev,
                              [slot.slotIndex]: !prev[slot.slotIndex],
                            }))
                          }
                          onChange={(nextLimits) =>
                            onUpdateSlot(slot.slotIndex, { customRateLimits: nextLimits })
                          }
                          rpdUsed={
                            rateCounterVersion >= 0
                              ? getCustomSlotRateSnapshot(slot, nowMs).rpdUsed
                              : 0
                          }
                          onResetDailyUsage={() => {
                            resetCustomRateDailyUsage(slot);
                            setRateCounterVersion((v) => v + 1);
                          }}
                          uiLang={uiLang}
                        />
                      )}
                    </div>
                  ) : onUpdateSlotModelOverride && (
                    <div className="mt-2.5 pt-2.5 border-t border-[#272A30] flex items-center gap-2">
                      <span className="text-[11px] text-[#94969C] shrink-0">
                        {isId ? 'Model Agen:' : 'Agent Model:'}
                      </span>
                      {isGeminiSlot ? (
                        <select
                          value={
                            isLikelyGeminiModel(slotModelOverrides[slot.slotIndex] || '')
                              ? slotModelOverrides[slot.slotIndex]
                              : getDefaultGeminiModelForSlot(slot.slotIndex)
                          }
                          onChange={(e) =>
                            onUpdateSlotModelOverride(slot.slotIndex, e.target.value)
                          }
                          className="flex-1 min-w-0 rounded-md bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#38BDF8] focus:outline-none focus:border-[#38BDF8] truncate"
                        >
                          {geminiModelIds.map((id) => {
                            const rec = GEMINI_RECOMMENDED_MODELS.find((r) => r.id === id);
                            return (
                              <option key={id} value={id}>
                                {rec ? rec.label : id}
                              </option>
                            );
                          })}
                        </select>
                      ) : isGroqSlot ? (
                        <select
                          value={
                            isLikelyGroqModel(slotModelOverrides[slot.slotIndex] || '')
                              ? slotModelOverrides[slot.slotIndex]
                              : getDefaultGroqModelForSlot(slot.slotIndex)
                          }
                          onChange={(e) =>
                            onUpdateSlotModelOverride(slot.slotIndex, e.target.value)
                          }
                          className="flex-1 min-w-0 rounded-md bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#34D399] focus:outline-none focus:border-[#34D399] truncate"
                        >
                          {groqModelIds.map((id) => {
                            const rec = GROQ_RECOMMENDED_MODELS.find((r) => r.id === id);
                            return (
                              <option key={id} value={id}>
                                {rec ? rec.label : id}
                              </option>
                            );
                          })}
                        </select>
                      ) : coarenaModels.length > 0 ? (
                        <select
                          value={
                            !isLikelyGroqModel(slotModelOverrides[slot.slotIndex] || '') &&
                            !isLikelyGeminiModel(slotModelOverrides[slot.slotIndex] || '')
                              ? slotModelOverrides[slot.slotIndex] ||
                                DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] ||
                                ''
                              : DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] ?? ''
                          }
                          onChange={(e) =>
                            onUpdateSlotModelOverride(slot.slotIndex, e.target.value)
                          }
                          className="flex-1 min-w-0 rounded-md bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#E8A838] focus:outline-none focus:border-[#E8A838] truncate"
                        >
                          <option value="">
                            Default ({DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] || selectedModel})
                          </option>
                          {coarenaModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.id}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={
                            !isLikelyGroqModel(slotModelOverrides[slot.slotIndex] || '') &&
                            !isLikelyGeminiModel(slotModelOverrides[slot.slotIndex] || '')
                              ? slotModelOverrides[slot.slotIndex] ||
                                DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] ||
                                ''
                              : ''
                          }
                          onChange={(e) =>
                            onUpdateSlotModelOverride(slot.slotIndex, e.target.value)
                          }
                          placeholder={`Default: ${DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] || selectedModel}`}
                          className="flex-1 min-w-0 rounded-md bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#E8A838] placeholder:text-[#686B73] focus:outline-none focus:border-[#E8A838]"
                        />
                      )}
                    </div>
                  )}
                  {!isCustomSlot && isGeminiSlot && (
                    <div className="mt-2 flex items-center gap-2">
                      <span
                        className="text-[11px] text-[#94969C] shrink-0"
                        title={
                          isId
                            ? 'Opsional (non-rahasia). Slot dengan Project ID sama akan berbagi kuota RPM/TPM/RPD.'
                            : 'Optional (non-secret). Slots sharing the same Project ID share one RPM/TPM/RPD quota bucket.'
                        }
                      >
                        Project ID:
                      </span>
                      <input
                        type="text"
                        aria-label={`Project ID slot ${slot.slotIndex}`}
                        value={slot.projectId || ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const sanitized = raw.trim() ? normalizeProjectId(raw) : '';
                          onUpdateSlot(slot.slotIndex, {
                            projectId: sanitized !== undefined ? raw.replace(/\s+/g, '') : '',
                          });
                        }}
                        onBlur={(e) => {
                          const cleaned = normalizeProjectId(e.target.value);
                          onUpdateSlot(slot.slotIndex, {
                            projectId: cleaned || undefined,
                          });
                        }}
                        placeholder={isId ? 'opsional, mis. proj-utama' : 'optional, e.g. proj-main'}
                        className="flex-1 min-w-0 rounded-md bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#D4D3CE] placeholder:text-[#686B73] focus:outline-none focus:border-[#38BDF8]"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!isCustomMode && slots.some((s) => resolveSlotProvider(s) === 'gemini' && s.apiKey.trim()) && (
            <GeminiSmartRoutingPanel slots={slots} isId={isId} />
          )}

          {/* Live Model Selection */}
          <div className="pt-5 border-t border-[#272A30] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-semibold text-[#F4F3EF]">
                  {isId
                    ? 'Pemilih Model Live (Standar & Custom)'
                    : 'Live Model Picker (Standard & Custom)'}
                </h3>
                <p className="text-xs text-[#94969C]">
                  {isId ? 'Default global:' : 'Global default:'}{' '}
                  <span className={`font-mono ${isCustomMode ? 'text-[#C7D2FE]' : 'text-[#38BDF8]'}`}>
                    {selectedModel || '—'}
                  </span>{' '}
                  · Gemini: <span className="font-mono text-[#38BDF8]">{GEMINI_DEFAULT_MODEL}</span> · Groq:{' '}
                  <span className="font-mono text-[#34D399]">{GROQ_OPTIMAL_MODEL}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshModels}
                disabled={isLoadingModels}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingModels ? 'animate-spin' : ''}`} />
                {isId ? 'Muat Ulang Model' : 'Fetch Live Models'}
              </button>
            </div>

            {modelsError && (
              <div className="rounded-lg bg-[#261214] border border-[#F87171]/40 px-3 py-2 text-xs text-[#F87171]">
                {modelsError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#94969C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={modelQuery}
                  onChange={(e) => setModelQuery(e.target.value)}
                  placeholder={isId ? 'Cari model ID...' : 'Filter model IDs...'}
                  className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] pl-8 pr-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={selectedModel}
                onChange={(e) => {
                  const val = e.target.value;
                  if (isCustomMode && autoSyncCustom) {
                    applyCustomConfig({ model: val }, { forceSyncAll: true });
                  } else {
                    onSelectModel(val);
                  }
                }}
                placeholder="Atau ketik model ID manual..."
                className="sm:w-64 rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3 py-2 text-xs font-mono text-[#E8A838] focus:outline-none"
              />
            </div>

            {filteredModels.length > 0 ? (
              <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                {filteredModels.map((m) => {
                  const active = m.id === selectedModel;
                  const isCustomModel = m.provider === 'custom';
                  const isGroqModel = !isCustomModel && (m.provider === 'groq' || isLikelyGroqModel(m.id));
                  const isGeminiModel = !isCustomModel && (m.provider === 'gemini' || isLikelyGeminiModel(m.id));
                  return (
                    <button
                      key={`${m.provider || 'coa'}:${m.id}`}
                      type="button"
                      onClick={() => {
                        if (isCustomMode && autoSyncCustom) {
                          applyCustomConfig({ model: m.id }, { forceSyncAll: true });
                        } else {
                          onSelectModel(m.id);
                        }
                      }}
                      className={`flex items-center justify-between gap-2 text-left px-3 py-2 rounded-lg border text-xs font-mono transition-colors ${
                        active
                          ? isCustomModel
                            ? 'bg-[#171923] border-[#818CF8] text-[#F4F3EF] font-semibold'
                            : 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF] font-semibold'
                          : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF] hover:border-[#343840]'
                      }`}
                      title={m.id}
                    >
                      <span className="truncate">{m.id}</span>
                      <span
                        className={`text-[10px] shrink-0 ${
                          isCustomModel
                            ? 'text-[#A5B4FC]'
                            : isGroqModel
                            ? 'text-[#34D399]'
                            : isGeminiModel
                            ? 'text-[#38BDF8]'
                            : 'text-[#E8A838]/80'
                        }`}
                      >
                        {isCustomModel ? 'custom' : isGroqModel ? 'groq' : isGeminiModel ? 'gemini' : 'coa'}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#94969C] py-1">
                {isId
                  ? 'Klik "Muat Ulang Model" setelah mengisi minimal 1 API key (atau Base URL + API key pada Custom Mode) untuk menarik daftar model.'
                  : 'Click "Fetch Live Models" after adding at least 1 API key (or Base URL + API key in Custom Mode) to load live models.'}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-[#272A30] bg-[#0B0C0E]">
          <div className="text-xs text-[#94969C] min-w-0">
            {isId ? (
              <span>
                Key tersimpan aman di peramban lokal (<span className="font-mono text-[#E8A838]">localStorage</span>).
              </span>
            ) : (
              <span>
                Keys safely stored in local browser (<span className="font-mono text-[#E8A838]">localStorage</span>).
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#E8A838] text-[#111214] hover:bg-[#F0B954] text-xs font-semibold transition-colors shrink-0 whitespace-nowrap"
          >
            {isId ? 'Selesai' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
};

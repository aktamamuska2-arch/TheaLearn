import React, { useMemo, useState } from 'react';
import { ApiKeySlot, CoarenaModel, SlotModelOverrides, UiLanguage } from '../types';
import { SIX_AGENT_ROLES, DEFAULT_SLOT_MODEL_OVERRIDES } from '../constants/agentRoles';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
import {
  applyExtractedKeysToSlots,
  extractApiKeysFromText,
  ParseApiKeysResult,
} from '../utils/apiKeyParser';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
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
  onApplyOptimalPreset,
  onRefreshModels,
}) => {
  const [visibleKeys, setVisibleKeys] = useState<Record<number, boolean>>({});
  const [modelQuery, setModelQuery] = useState('');
  const [testingSlot, setTestingSlot] = useState<number | null>(null);
  const [testMessage, setTestMessage] = useState<string | null>(null);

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

  const isId = uiLang === 'id';

  // Synchronous, deterministic parsing without AI
  const parseResult: ParseApiKeysResult = useMemo(() => {
    return extractApiKeysFromText(batchInput);
  }, [batchInput]);

  if (!isOpen) return null;

  const filteredModels = availableModels.filter((m) =>
    m.id.toLowerCase().includes(modelQuery.toLowerCase())
  );

  const configuredCount = slots.filter((s) => s.apiKey.trim().length > 0).length;
  const healthyCount = slots.filter(
    (s) => s.apiKey.trim().length > 0 && (s.status === 'ready' || s.status === 'active')
  ).length;

  const handleTestSlot = async (slot: ApiKeySlot): Promise<boolean> => {
    if (!slot.apiKey.trim()) return false;
    setTestingSlot(slot.slotIndex);
    setTestMessage(null);
    try {
      const res = await fetch('/api/coarena/models', {
        headers: { 'x-coarena-key': slot.apiKey.trim() },
      });
      const parsed = await parseJsonResponseSafe<{ error?: { message?: string }; data?: unknown }>(res);

      if (parsed.isHtml) {
        setTestMessage(formatHtmlBackendError('/api/coarena/models', parsed.status));
        return false;
      }

      if (parsed.ok && parsed.data) {
        onUpdateSlot(slot.slotIndex, { status: 'active', lastError: undefined });
        onSetActiveSlot(slot.slotIndex);
        setTestMessage(
          isId
            ? `Slot ${slot.slotIndex} terhubung dan diaktifkan.`
            : `Slot ${slot.slotIndex} verified and activated.`
        );
        return true;
      } else {
        const errText = parsed.data?.error?.message || `HTTP ${res.status}`;
        onUpdateSlot(slot.slotIndex, {
          status: res.status === 401 || res.status === 403 ? 'invalid' : 'exhausted',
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
        const res = await fetch('/api/coarena/models', {
          headers: { 'x-coarena-key': slot.apiKey.trim() },
        });
        const parsed = await parseJsonResponseSafe<{ error?: { message?: string } }>(res);

        const isSuccess = parsed.ok && !parsed.isHtml;
        if (isSuccess) {
          passedCount++;
          const nextStatus = firstHealthySlot === null ? 'active' : 'ready';
          if (firstHealthySlot === null) {
            firstHealthySlot = slot.slotIndex;
          }
          currentSlotsState = currentSlotsState.map((s) =>
            s.slotIndex === slot.slotIndex
              ? { ...s, status: nextStatus, lastError: undefined }
              : s
          );
          onUpdateSlot(slot.slotIndex, { status: nextStatus, lastError: undefined });
        } else {
          failedCount++;
          const errText = parsed.data?.error?.message || `HTTP ${res.status}`;
          const nextStatus = res.status === 401 || res.status === 403 ? 'invalid' : 'exhausted';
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
          label: item.label,
          status: 'ready',
          lastError: undefined,
          cooldownUntil: undefined,
        });
      }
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
                ? 'Teks clipboard ditempel, namun belum terdeteksi awalan "coa_...". Periksa catatan Anda.'
                : 'Pasted from clipboard, but no "coa_..." keys recognized. Check your notes.',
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
      const singleKey = detected.assignedSlots[0].key;
      onUpdateSlot(slotIndex, {
        apiKey: singleKey,
        status: 'ready',
        lastError: undefined,
        cooldownUntil: undefined,
      });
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
          slot.cooldownUntil && slot.cooldownUntil > Date.now()
            ? Math.ceil((slot.cooldownUntil - Date.now()) / 1000)
            : 0;
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FBBF24]">
            <AlertTriangle className="w-3.5 h-3.5" />
            {remainSec > 0
              ? isId
                ? `Jeda (${remainSec}d)`
                : `Cooldown (${remainSec}s)`
              : isId
              ? 'Limit / Siap Coba Ulang'
              : 'Rate Limited (Auto-Retry)'}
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[92vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30] bg-[#0B0C0E]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#17191C] border border-[#272A30] flex items-center justify-center text-[#E8A838]">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-[#F4F3EF]">
                {isId
                  ? 'Coarena API Keys & Model Live (Maks. 6 Key)'
                  : 'Coarena API Keys & Live Models (Up to 6 Keys)'}
              </h2>
              <p className="text-xs text-[#94969C]">
                {configuredCount}/6 {isId ? 'slot terisi' : 'configured'} · {healthyCount}{' '}
                {isId ? 'siap pakai' : 'healthy'} ·{' '}
                {healthyCount >= 2
                  ? isId
                    ? 'Deep Research siap (min. 2 key terpenuhi)'
                    : 'Deep Research ready (2+ keys)'
                  : isId
                  ? 'Isi min. 2 key untuk Deep Research'
                  : 'Need 2+ keys for Deep Research'}{' '}
                · <span className="font-mono text-[#E8A838]">https://coarena.ai/api/v1</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-6 space-y-6">
          {/* Quick Actions & Failover summary bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#0E0F11] border border-[#272A30] px-4 py-3 text-xs text-[#D4D3CE]">
            <p className="leading-relaxed prose-measure">
              {isId
                ? 'Arsitektur 6 Agen Heterogen: Slot 1 (Arsitek) · Slot 2 (Builder) · Slot 3 (Kritikus Ilmu) · Slot 4 (Psikometrik) · Slot 5 (Editor Visual) · Slot 6 (Arbitrator). Jika ada slot kena limit, sistem otomatis berotasi.'
                : '6-Agent Heterogeneous Architecture: Slot 1 (Architect) · Slot 2 (Builder) · Slot 3 (Substance Critic) · Slot 4 (Psychometrician) · Slot 5 (Editorial Critic) · Slot 6 (Arbitrator). Auto-rotates on rate limits.'}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleTestAllSlots()}
                disabled={isBatchTesting || configuredCount === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                <Zap className={`w-3.5 h-3.5 ${isBatchTesting ? 'animate-spin' : ''}`} />
                {isBatchTesting
                  ? isId
                    ? `Menguji (${batchTestProgress?.current || 1}/${batchTestProgress?.total || configuredCount})...`
                    : `Testing (${batchTestProgress?.current || 1}/${batchTestProgress?.total || configuredCount})...`
                  : isId
                  ? 'Uji Semua Key Sekaligus'
                  : 'Batch Test All Keys'}
              </button>
              <button
                type="button"
                onClick={onResetAllExhausted}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#343840] text-[#E8A838] font-medium transition-colors whitespace-nowrap shrink-0"
                title={isId ? 'Reset status limit slot' : 'Reset exhausted status'}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {isId ? 'Reset Limit' : 'Reset Cooldown'}
              </button>
            </div>
          </div>

          {/* AUTO-DETECT FROM NOTES / BULK PASTE PANEL */}
          <div className="rounded-xl border border-[#E8A838]/40 bg-[#141518] p-4.5 space-y-3.5 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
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
                      ? 'Tempel catatanmu (daftar 1. 2. 3... atau paragraf). Logika otomatis mengenali pola "coa_..." dan memasukkannya ke slot 1 sampai 6.'
                      : 'Paste your notes (numbered 1. 2. 3... or raw lines). Logic automatically detects "coa_..." keys and assigns them to slots 1 through 6.'}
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
                        ? 'Tempel seluruh catatanmu di sini (contoh:\n1. coa_eee71a47b9238c5308c14e80a1cb1fe9\n2. coa_...\natau langsung daftar baris tanpa nomor). Sistem otomatis mengekstrak semua key.'
                        : 'Paste notes here (e.g.:\n1. coa_eee71a47b9238c5308c14e80a1cb1fe9\n2. coa_...\nor raw list). System extracts all keys without manual typing.'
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
                            ? `Terdeteksi ${parseResult.totalDetected} API Key Coarena:`
                            : `Identified ${parseResult.totalDetected} Coarena API Keys:`}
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
                          <span className="text-[10px] text-[#94969C] shrink-0">
                            {item.label}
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
                        ? 'Belum menemukan format API key yang sesuai ("coa_..."). Pastikan catatan Anda memuat string API key dari Coarena.'
                        : 'No valid Coarena key pattern ("coa_...") found yet. Make sure your notes contain valid key strings.'}
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </div>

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
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94969C]">
                {isId ? 'Daftar Slot Key Individu (1–6)' : 'Individual Key Slots (1–6)'}
              </h3>
              {onUpdateSlotModelOverride && (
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
                  {isId ? 'Formasi 3-Model Ideal' : 'Apply 3-Model Combo'}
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
              const dedicatedRole = SIX_AGENT_ROLES.find((r) => r.preferredSlot === slot.slotIndex);
              return (
                <div
                  key={slot.slotIndex}
                  className={`rounded-xl p-4 border transition-colors ${
                    isCurrent
                      ? 'bg-[#1E2025] border-[#E8A838]/70 shadow-sm'
                      : 'bg-[#0E0F11] border-[#272A30]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-md bg-[#17191C] border border-[#272A30] text-[#E8A838] font-mono text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums">
                        {slot.slotIndex}
                      </span>
                      <input
                        type="text"
                        value={slot.label}
                        onChange={(e) => onUpdateSlot(slot.slotIndex, { label: e.target.value })}
                        placeholder={`Key ${slot.slotIndex}`}
                        className="bg-transparent text-sm font-medium text-[#F4F3EF] focus:outline-none border-b border-transparent focus:border-[#E8A838] w-28 truncate"
                      />
                    </div>
                    {renderStatusLabel(slot)}
                  </div>

                  {dedicatedRole && (
                    <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-[#141619] border border-[#272A30]">
                      <span className="font-medium text-[#E8A838] truncate">
                        {dedicatedRole.preferredSlot}. {isId ? dedicatedRole.titleId : dedicatedRole.titleEn}
                      </span>
                      <span className="text-[#94969C] truncate max-w-[175px]" title={isId ? dedicatedRole.dimensionId : dedicatedRole.dimensionEn}>
                        {isId ? dedicatedRole.dimensionId : dedicatedRole.dimensionEn}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={isVisible ? 'text' : 'password'}
                        value={slot.apiKey}
                        onPaste={(e) => handleSlotPaste(e, slot.slotIndex)}
                        onChange={(e) => {
                          const val = e.target.value;
                          onUpdateSlot(slot.slotIndex, {
                            apiKey: val,
                            status: val.trim() ? 'ready' : 'empty',
                            lastError: undefined,
                            cooldownUntil: undefined,
                          });
                        }}
                        placeholder="coa_... / ca_..."
                        className="w-full rounded-lg bg-[#17191C] border border-[#272A30] focus:border-[#E8A838] px-3 py-2 pr-9 text-xs font-mono text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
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

                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#94969C] font-mono tabular-nums">
                    <span>
                      {isId ? 'Permintaan:' : 'Requests:'} {slot.requestCount}
                    </span>
                    {slot.lastError && (
                      <span className="text-[#F87171] truncate max-w-[200px]" title={slot.lastError}>
                        {slot.lastError}
                      </span>
                    )}
                  </div>

                  {onUpdateSlotModelOverride && (
                    <div className="mt-2.5 pt-2.5 border-t border-[#272A30] flex items-center gap-2">
                      <span className="text-[11px] text-[#94969C] shrink-0">
                        {isId ? 'Model Agen:' : 'Agent Model:'}
                      </span>
                      {availableModels.length > 0 ? (
                        <select
                          value={
                            slotModelOverrides[slot.slotIndex] ??
                            DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] ??
                            ''
                          }
                          onChange={(e) =>
                            onUpdateSlotModelOverride(slot.slotIndex, e.target.value)
                          }
                          className="flex-1 min-w-0 rounded-md bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] font-mono text-[#E8A838] focus:outline-none focus:border-[#E8A838] truncate"
                        >
                          <option value="">
                            Default ({DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] || selectedModel})
                          </option>
                          {availableModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.id}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={
                            slotModelOverrides[slot.slotIndex] ??
                            DEFAULT_SLOT_MODEL_OVERRIDES[slot.slotIndex] ??
                            ''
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
                </div>
              );
            })}
          </div>

          {/* Live Coarena Model Selection */}
          <div className="pt-5 border-t border-[#272A30] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-semibold text-[#F4F3EF]">
                  {isId ? 'Pemilih Model Live Coarena' : 'Live Coarena Model Picker'}
                </h3>
                <p className="text-xs text-[#94969C]">
                  GET <span className="font-mono">https://coarena.ai/api/v1/models</span> ·{' '}
                  {isId ? 'Aktif:' : 'Selected:'}{' '}
                  <span className="font-mono text-[#E8A838]">{selectedModel}</span>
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
                  placeholder={isId ? 'Cari model ID dari Coarena...' : 'Filter Coarena model IDs...'}
                  className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] pl-8 pr-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={selectedModel}
                onChange={(e) => onSelectModel(e.target.value)}
                placeholder="Atau ketik model ID manual..."
                className="sm:w-64 rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3 py-2 text-xs font-mono text-[#E8A838] focus:outline-none"
              />
            </div>

            {filteredModels.length > 0 ? (
              <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                {filteredModels.map((m) => {
                  const active = m.id === selectedModel;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSelectModel(m.id)}
                      className={`text-left px-3 py-2 rounded-lg border text-xs font-mono transition-colors truncate ${
                        active
                          ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF] font-semibold'
                          : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF] hover:border-[#343840]'
                      }`}
                      title={m.id}
                    >
                      {m.id}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#94969C] py-1">
                {isId
                  ? 'Klik "Muat Ulang Model" setelah mengisi minimal 1 API key Coarena untuk menarik daftar model terbaru, atau ketik model ID langsung di kanan.'
                  : 'Click "Fetch Live Models" after adding at least 1 Coarena API key, or type any model ID manually.'}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[#272A30] bg-[#0B0C0E]">
          <div className="text-xs text-[#94969C]">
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
            className="px-5 py-2 rounded-lg bg-[#E8A838] text-[#111214] hover:bg-[#F0B954] text-xs font-semibold transition-colors"
          >
            {isId ? 'Selesai' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
};

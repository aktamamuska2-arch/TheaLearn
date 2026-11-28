import React, { useState } from 'react';
import { ApiKeySlot, CoarenaModel, SlotModelOverrides, UiLanguage } from '../types';
import { formatHtmlBackendError, parseJsonResponseSafe } from '../utils/apiResponse';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
  AlertTriangle,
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
  onSetActiveSlot: (slotIndex: number) => void;
  onResetAllExhausted: () => void;
  onSelectModel: (modelId: string) => void;
  onUpdateSlotModelOverride?: (slotIndex: number, modelId: string) => void;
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
  onSetActiveSlot,
  onResetAllExhausted,
  onSelectModel,
  onUpdateSlotModelOverride,
  onRefreshModels,
}) => {
  const [visibleKeys, setVisibleKeys] = useState<Record<number, boolean>>({});
  const [modelQuery, setModelQuery] = useState('');
  const [testingSlot, setTestingSlot] = useState<number | null>(null);
  const [testMessage, setTestMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const isId = uiLang === 'id';

  const filteredModels = availableModels.filter((m) =>
    m.id.toLowerCase().includes(modelQuery.toLowerCase())
  );

  const configuredCount = slots.filter((s) => s.apiKey.trim().length > 0).length;
  const healthyCount = slots.filter(
    (s) => s.apiKey.trim().length > 0 && (s.status === 'ready' || s.status === 'active')
  ).length;

  const handleTestSlot = async (slot: ApiKeySlot) => {
    if (!slot.apiKey.trim()) return;
    setTestingSlot(slot.slotIndex);
    setTestMessage(null);
    try {
      const res = await fetch('/api/coarena/models', {
        headers: { 'x-coarena-key': slot.apiKey.trim() },
      });
      const parsed = await parseJsonResponseSafe<{ error?: { message?: string }; data?: unknown }>(res);

      if (parsed.isHtml) {
        setTestMessage(formatHtmlBackendError('/api/coarena/models', parsed.status));
        return;
      }

      if (parsed.ok && parsed.data) {
        onUpdateSlot(slot.slotIndex, { status: 'active', lastError: undefined });
        onSetActiveSlot(slot.slotIndex);
        setTestMessage(
          isId
            ? `Slot ${slot.slotIndex} terhubung dan diaktifkan.`
            : `Slot ${slot.slotIndex} verified and activated.`
        );
      } else {
        const errText = parsed.data?.error?.message || `HTTP ${res.status}`;
        onUpdateSlot(slot.slotIndex, {
          status: res.status === 401 || res.status === 403 ? 'invalid' : 'exhausted',
          lastError: errText,
        });
        setTestMessage(`Slot ${slot.slotIndex}: ${errText}`);
      }
    } catch (err) {
      setTestMessage(err instanceof Error ? err.message : 'Network error');
    } finally {
      setTestingSlot(null);
    }
  };

  const renderStatusLabel = (slot: ApiKeySlot) => {
    switch (slot.status) {
      case 'active':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4ADE80]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isId ? 'Aktif' : 'Active'}
          </span>
        );
      case 'ready':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C4A5E8]">
            <Sparkles className="w-3.5 h-3.5" />
            {isId ? 'Siap (Cadangan)' : 'Ready (Standby)'}
          </span>
        );
      case 'exhausted': {
        const remainSec =
          slot.cooldownUntil && slot.cooldownUntil > Date.now()
            ? Math.ceil((slot.cooldownUntil - Date.now()) / 1000)
            : 0;
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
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
          <span className="text-xs text-slate-500">
            {isId ? 'Kosong' : 'Empty'}
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl bg-[#130A2B] border border-[#2E2252] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2E2252]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#24164A] border border-[#3B2B6E] flex items-center justify-center text-[#C4A5E8]">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-white">
                {isId
                  ? 'Coarena API Keys & Model Live (Maks. 6 Key)'
                  : 'Coarena API Keys & Live Models (Up to 6 Keys)'}
              </h2>
              <p className="text-xs text-slate-400">
                {configuredCount}/6 {isId ? 'slot terisi' : 'configured'} · {healthyCount}{' '}
                {isId ? 'siap pakai' : 'healthy'} ·{' '}
                {healthyCount >= 2
                  ? isId
                    ? 'Deep Research siap (min. 2 key terpenuhi)'
                    : 'Deep Research ready (2+ keys)'
                  : isId
                  ? 'Isi min. 2 key untuk Deep Research'
                  : 'Need 2+ keys for Deep Research'}{' '}
                · <span className="font-mono text-[#C4A5E8]">https://coarena.ai/api/v1</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#1F1542] transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-6 space-y-6">
          {/* Auto-failover summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#1B1238] border border-[#2E2252] px-4 py-3 text-xs text-slate-300">
            <p className="leading-relaxed max-w-2xl">
              {isId
                ? 'Saat slot aktif terkena batas kuota (429/402) atau gagal autentikasi (401), sistem otomatis menandai slot dan beralih ke slot sehat berikutnya secara berurutan.'
                : 'When the active slot hits quota limits (429/402) or auth errors (401), requests automatically rotate to the next healthy key slot.'}
            </p>
            <button
              type="button"
              onClick={onResetAllExhausted}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#271B4D] hover:bg-[#332463] text-[#C4A5E8] font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {isId ? 'Reset Status Limit' : 'Reset Exhausted'}
            </button>
          </div>

          {testMessage && (
            <div className="rounded-xl bg-[#1F1542] border border-[#C4A5E8]/40 px-4 py-2.5 text-xs text-[#E9D8FD]">
              {testMessage}
            </div>
          )}

          {/* 6 API Key Slots */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {slots.map((slot) => {
              const isCurrent = slot.slotIndex === activeSlotIndex && slot.apiKey.trim().length > 0;
              const isVisible = !!visibleKeys[slot.slotIndex];
              return (
                <div
                  key={slot.slotIndex}
                  className={`rounded-xl p-4 border transition-colors ${
                    isCurrent
                      ? 'bg-[#1D133E] border-[#C4A5E8]/70'
                      : 'bg-[#181032] border-[#2E2252]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-[#2B1F54] text-[#C4A5E8] font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                        {slot.slotIndex}
                      </span>
                      <input
                        type="text"
                        value={slot.label}
                        onChange={(e) => onUpdateSlot(slot.slotIndex, { label: e.target.value })}
                        placeholder={`Key ${slot.slotIndex}`}
                        className="bg-transparent text-sm font-medium text-white focus:outline-none border-b border-transparent focus:border-[#C4A5E8] w-28 truncate"
                      />
                    </div>
                    {renderStatusLabel(slot)}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={isVisible ? 'text' : 'password'}
                        value={slot.apiKey}
                        onChange={(e) => {
                          const val = e.target.value;
                          onUpdateSlot(slot.slotIndex, {
                            apiKey: val,
                            status: val.trim() ? 'ready' : 'empty',
                            lastError: undefined,
                            cooldownUntil: undefined,
                          });
                        }}
                        placeholder="ca_... / sk-..."
                        className="w-full rounded-lg bg-[#0E0721] border border-[#2E2252] focus:border-[#C4A5E8] px-3 py-2 pr-9 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleKeys((prev) => ({
                            ...prev,
                            [slot.slotIndex]: !prev[slot.slotIndex],
                          }))
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                        aria-label="Toggle visibility"
                      >
                        {isVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={!slot.apiKey.trim() || testingSlot === slot.slotIndex}
                      onClick={() => handleTestSlot(slot)}
                      className="px-3 py-2 rounded-lg bg-[#271B4D] hover:bg-[#352568] disabled:opacity-40 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      {testingSlot === slot.slotIndex
                        ? '...'
                        : isId
                        ? 'Uji & Pakai'
                        : 'Test & Use'}
                    </button>
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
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
                    <div className="mt-2 pt-2 border-t border-[#2E2252]/60 flex items-center gap-2">
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {isId ? 'Model Agen:' : 'Agent Model:'}
                      </span>
                      {availableModels.length > 0 ? (
                        <select
                          value={slotModelOverrides[slot.slotIndex] || ''}
                          onChange={(e) =>
                            onUpdateSlotModelOverride(slot.slotIndex, e.target.value)
                          }
                          className="flex-1 min-w-0 rounded-md bg-[#0E0721] border border-[#2E2252] px-2 py-1 text-[11px] font-mono text-[#C4A5E8] focus:outline-none focus:border-[#C4A5E8] truncate"
                        >
                          <option value="">Default ({selectedModel})</option>
                          {availableModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.id}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={slotModelOverrides[slot.slotIndex] || ''}
                          onChange={(e) =>
                            onUpdateSlotModelOverride(slot.slotIndex, e.target.value)
                          }
                          placeholder={`Default: ${selectedModel}`}
                          className="flex-1 min-w-0 rounded-md bg-[#0E0721] border border-[#2E2252] px-2 py-1 text-[11px] font-mono text-[#C4A5E8] placeholder:text-slate-600 focus:outline-none focus:border-[#C4A5E8]"
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Live Coarena Model Selection */}
          <div className="rounded-xl bg-[#181032] border border-[#2E2252] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-semibold text-white">
                  {isId ? 'Pemilih Model Live Coarena' : 'Live Coarena Model Picker'}
                </h3>
                <p className="text-xs text-slate-400">
                  GET <span className="font-mono">https://coarena.ai/api/v1/models</span> ·{' '}
                  {isId ? 'Aktif:' : 'Selected:'}{' '}
                  <span className="font-mono text-[#C4A5E8]">{selectedModel}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshModels}
                disabled={isLoadingModels}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingModels ? 'animate-spin' : ''}`} />
                {isId ? 'Muat Ulang Model' : 'Fetch Live Models'}
              </button>
            </div>

            {modelsError && (
              <div className="rounded-lg bg-[#2D1426] border border-[#F87171]/40 px-3 py-2 text-xs text-[#FCA5A5]">
                {modelsError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={modelQuery}
                  onChange={(e) => setModelQuery(e.target.value)}
                  placeholder={isId ? 'Cari model ID dari Coarena...' : 'Filter Coarena model IDs...'}
                  className="w-full rounded-lg bg-[#0E0721] border border-[#2E2252] focus:border-[#C4A5E8] pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                />
              </div>
              <input
                type="text"
                value={selectedModel}
                onChange={(e) => onSelectModel(e.target.value)}
                placeholder="Atau ketik model ID manual..."
                className="sm:w-64 rounded-lg bg-[#0E0721] border border-[#2E2252] focus:border-[#C4A5E8] px-3 py-2 text-xs font-mono text-[#C4A5E8] focus:outline-none"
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
                          ? 'bg-[#2C1E57] border-[#C4A5E8] text-white font-semibold'
                          : 'bg-[#120A28] border-[#2E2252] text-slate-300 hover:border-[#4B3985]'
                      }`}
                      title={m.id}
                    >
                      {m.id}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-1">
                {isId
                  ? 'Klik "Muat Ulang Model" setelah mengisi minimal 1 API key Coarena untuk menarik daftar model terbaru, atau ketik model ID langsung di kanan.'
                  : 'Click "Fetch Live Models" after adding at least 1 Coarena API key, or type any model ID manually.'}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#2E2252] bg-[#0F0724]">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-white text-[#0D061F] hover:bg-slate-100 text-xs font-semibold transition-colors"
          >
            {isId ? 'Selesai' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
};

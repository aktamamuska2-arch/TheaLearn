import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { CustomRateLimits, CustomRateLimitScope, UiLanguage } from '../types';
import {
  computeEffectivePacing,
  formatCustomRateLimitsSummary,
  formatDelaySeconds,
  hasActiveCustomRateLimits,
  sanitizeCustomRateLimits,
} from '../utils/customRateLimiter';

function parseOptionalInt(raw: string): number | undefined {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return undefined;
  const num = Number.parseInt(digits, 10);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function parseOptionalDelayMs(raw: string): number | undefined {
  const normalized = raw.replace(',', '.').replace(/[^0-9.]/g, '');
  if (!normalized || normalized === '.') return undefined;
  const num = Number.parseFloat(normalized);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.round(num * 1000);
}

function formatDelayDraft(minDelayMs: number | undefined, isId: boolean): string {
  if (typeof minDelayMs !== 'number' || !Number.isFinite(minDelayMs) || minDelayMs <= 0) {
    return '';
  }
  return formatDelaySeconds(minDelayMs, isId ? 'id' : 'en');
}

function formatIntervalLabel(sec: number, isId: boolean): string {
  const txt = Number.isInteger(sec) ? String(sec) : sec.toFixed(1).replace(/\.0$/, '');
  return isId ? txt.replace('.', ',') : txt;
}

interface CustomRateLimitsSectionProps {
  limits: CustomRateLimits;
  isOpen: boolean;
  onToggleOpen: () => void;
  onChange: (next: CustomRateLimits) => void;
  onReset: () => void;
  hasDailyUsage: boolean;
  onResetDailyUsage: () => void;
  uiLang: UiLanguage;
}

export const CustomRateLimitsSection: React.FC<CustomRateLimitsSectionProps> = ({
  limits,
  isOpen,
  onToggleOpen,
  onChange,
  onReset,
  hasDailyUsage,
  onResetDailyUsage,
  uiLang,
}) => {
  const isId = uiLang === 'id';
  const [delayDraft, setDelayDraft] = useState(() => formatDelayDraft(limits.minDelayMs, isId));

  useEffect(() => {
    const parsedDraft = parseOptionalDelayMs(delayDraft);
    const externalFormatted = formatDelayDraft(limits.minDelayMs, isId);
    if ((parsedDraft ?? undefined) !== (limits.minDelayMs ?? undefined)) {
      setDelayDraft(externalFormatted);
    }
    // Sync only when external limits.minDelayMs or language changes (e.g. reset or modal re-open)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limits.minDelayMs, isId]);

  const active = hasActiveCustomRateLimits(limits);
  const scope: CustomRateLimitScope = limits.scope === 'shared' ? 'shared' : 'per_slot';
  const summary = formatCustomRateLimitsSummary(limits, uiLang, { includeScope: true });
  const pacing = computeEffectivePacing(limits);

  const updateField = (patch: Partial<CustomRateLimits>) => {
    const merged: CustomRateLimits = { ...limits, ...patch };
    const clean = sanitizeCustomRateLimits(merged);
    if (clean) {
      onChange(clean);
    } else {
      // Preserve selected scope while empty so toggling scope before typing works naturally
      onChange(merged.scope === 'shared' ? { scope: 'shared' } : {});
    }
  };

  const renderPacingDescription = (): string => {
    if (!active) {
      return isId
        ? 'Kosongkan semua kolom agar batas diabaikan sepenuhnya (tanpa antrean atau jeda).'
        : 'Leave all fields blank to ignore limits completely (no queueing or delay).';
    }
    const scopeLabel =
      scope === 'shared'
        ? isId
          ? 'gabungan semua slot'
          : 'shared across slots'
        : isId
        ? 'per key'
        : 'per key';

    if (pacing.intervalSec !== null && pacing.effectiveRpm !== null) {
      const intervalTxt = formatIntervalLabel(pacing.intervalSec, isId);
      const totalSuffix =
        pacing.sixSlotRpm !== null
          ? isId
            ? ` (${pacing.sixSlotRpm}/mnt total 6 key)`
            : ` (${pacing.sixSlotRpm}/min across 6 keys)`
          : '';
      return isId
        ? `Ritme ~1 req tiap ${intervalTxt} dtk · maks ${pacing.effectiveRpm}/mnt ${scopeLabel}${totalSuffix}.`
        : `Pacing ~1 req every ${intervalTxt}s · up to ${pacing.effectiveRpm}/min ${scopeLabel}${totalSuffix}.`;
    }

    if (limits.maxConcurrent !== undefined) {
      return isId
        ? `Maksimal ${limits.maxConcurrent} permintaan berjalan bersamaan (${scopeLabel}) · sisanya antre otomatis.`
        : `Up to ${limits.maxConcurrent} concurrent requests (${scopeLabel}) · extras wait automatically.`;
    }

    if (limits.requestsPerDay !== undefined) {
      return isId
        ? `Kuota harian ${limits.requestsPerDay} permintaan (${scopeLabel}) · reset otomatis setiap hari.`
        : `Daily cap of ${limits.requestsPerDay} requests (${scopeLabel}) · resets automatically each day.`;
    }

    return '';
  };

  const fields = [
    {
      id: 'custom-rate-rpm',
      label: isId ? 'Req / Menit' : 'Req / Min',
      suffix: isId ? '/mnt' : '/min',
      placeholder: '∞',
      value: limits.requestsPerMinute !== undefined ? String(limits.requestsPerMinute) : '',
      hasValue: limits.requestsPerMinute !== undefined,
      inputMode: 'numeric' as const,
      ariaLabel: isId ? 'Batas request per menit' : 'Requests per minute limit',
      onChange: (raw: string) => updateField({ requestsPerMinute: parseOptionalInt(raw) }),
    },
    {
      id: 'custom-rate-rpd',
      label: isId ? 'Req / Hari' : 'Req / Day',
      suffix: isId ? '/hari' : '/day',
      placeholder: '∞',
      value: limits.requestsPerDay !== undefined ? String(limits.requestsPerDay) : '',
      hasValue: limits.requestsPerDay !== undefined,
      inputMode: 'numeric' as const,
      ariaLabel: isId ? 'Batas request per hari' : 'Requests per day limit',
      onChange: (raw: string) => updateField({ requestsPerDay: parseOptionalInt(raw) }),
    },
    {
      id: 'custom-rate-concurrent',
      label: isId ? 'Maks. Paralel' : 'Max Parallel',
      suffix: 'req',
      placeholder: '∞',
      value: limits.maxConcurrent !== undefined ? String(limits.maxConcurrent) : '',
      hasValue: limits.maxConcurrent !== undefined,
      inputMode: 'numeric' as const,
      ariaLabel: isId ? 'Batas request paralel bersamaan' : 'Max concurrent requests',
      onChange: (raw: string) => updateField({ maxConcurrent: parseOptionalInt(raw) }),
    },
    {
      id: 'custom-rate-delay',
      label: isId ? 'Jeda Minimal' : 'Min Delay',
      suffix: isId ? 'dtk' : 'sec',
      placeholder: '0',
      value: delayDraft,
      hasValue: limits.minDelayMs !== undefined,
      inputMode: 'decimal' as const,
      ariaLabel: isId ? 'Jeda minimal antar request dalam detik' : 'Minimum delay between requests in seconds',
      onChange: (raw: string) => {
        const cleaned = raw.replace(/[^0-9.,]/g, '');
        setDelayDraft(cleaned);
        updateField({ minDelayMs: parseOptionalDelayMs(cleaned) });
      },
    },
  ];

  return (
    <div className="pt-3 border-t border-[#272A30]">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        aria-controls="custom-rate-limits-panel"
        className="w-full flex items-center justify-between gap-3 py-1 text-left group focus:outline-none focus-visible:ring-1 focus-visible:ring-[#818CF8] rounded-md"
      >
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#94969C] group-hover:text-[#C7D2FE] shrink-0 transition-colors" />
          <span className="text-xs font-medium text-[#D4D3CE] group-hover:text-[#F4F3EF] whitespace-nowrap shrink-0 transition-colors">
            {isId ? 'Pengaturan Lanjutan' : 'Advanced Settings'}
          </span>
          <span aria-hidden="true" className="text-[#686B73] shrink-0">
            ·
          </span>
          <span
            className={`text-[11px] font-mono tabular-nums truncate ${
              active ? 'text-[#A5B4FC]' : 'text-[#94969C]'
            }`}
            title={summary}
          >
            {summary}
          </span>
        </div>
        {isOpen ? (
          <ChevronUp className="w-3.5 h-3.5 text-[#94969C] group-hover:text-[#F4F3EF] shrink-0 transition-colors" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-[#94969C] group-hover:text-[#F4F3EF] shrink-0 transition-colors" />
        )}
      </button>

      {isOpen && (
        <div id="custom-rate-limits-panel" className="pt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[11px] text-[#94969C] whitespace-nowrap">
                {isId ? 'Batas laju & antrean:' : 'Rate limit scope:'}
              </span>
              <div className="inline-flex rounded-lg bg-[#0E0F11] border border-[#272A30] p-0.5 text-[11px]">
                <button
                  type="button"
                  aria-pressed={scope === 'per_slot'}
                  onClick={() => updateField({ scope: 'per_slot' })}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                    scope === 'per_slot'
                      ? 'bg-[#1E202B] text-[#C7D2FE]'
                      : 'text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  {isId ? 'Per Slot (Key)' : 'Per Slot (Key)'}
                </button>
                <button
                  type="button"
                  aria-pressed={scope === 'shared'}
                  onClick={() => updateField({ scope: 'shared' })}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                    scope === 'shared'
                      ? 'bg-[#1E202B] text-[#C7D2FE]'
                      : 'text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  {isId ? 'Gabungan' : 'Shared'}
                </button>
              </div>
            </div>

            {active && (
              <button
                type="button"
                onClick={() => {
                  setDelayDraft('');
                  onReset();
                }}
                className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-[#94969C] hover:text-[#F4F3EF] whitespace-nowrap transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                {isId ? 'Reset' : 'Reset'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {fields.map((field) => (
              <div key={field.id} className="space-y-1 min-w-0">
                <label
                  htmlFor={field.id}
                  className="block text-[11px] font-medium text-[#D4D3CE] truncate"
                >
                  {field.label}
                </label>
                <div className="relative">
                  <input
                    id={field.id}
                    type="text"
                    inputMode={field.inputMode}
                    aria-label={field.ariaLabel}
                    value={field.value}
                    onChange={(e) => field.onChange(e.target.value)}
                    placeholder={field.placeholder}
                    className={`w-full rounded-lg bg-[#0E0F11] border pl-3 pr-10 py-1.5 text-xs font-mono tabular-nums text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none focus:border-[#818CF8] transition-colors ${
                      field.hasValue ? 'border-[#818CF8]/45 text-[#EEF2FF]' : 'border-[#272A30]'
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#94969C]"
                  >
                    {field.suffix}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            {active && pacing.ticksPerMinute > 0 && (
              <div
                aria-hidden="true"
                className="flex items-center gap-2 text-[10px] font-mono tabular-nums text-[#94969C]"
              >
                <span>0s</span>
                <div className="flex-1 h-2.5 border-b border-[#272A30] flex items-end justify-between px-0.5">
                  {Array.from({ length: pacing.ticksPerMinute }).map((_, idx) => (
                    <span
                      key={idx}
                      className="w-[2px] h-2 rounded-[1px] bg-[#818CF8]/80"
                    />
                  ))}
                </div>
                <span>60s</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94969C]">
              <span className="tabular-nums">{renderPacingDescription()}</span>
              {hasDailyUsage && (
                <button
                  type="button"
                  onClick={onResetDailyUsage}
                  className="text-[11px] font-medium text-[#A5B4FC] hover:text-[#C7D2FE] whitespace-nowrap transition-colors"
                >
                  {isId ? 'Reset hitungan hari ini' : 'Reset today’s count'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface SlotCustomRateLimitsToggleProps {
  slotIndex: number;
  limits?: CustomRateLimits;
  isOpen: boolean;
  onToggleOpen: () => void;
  onChange: (next: CustomRateLimits | undefined) => void;
  rpdUsed: number;
  onResetDailyUsage: () => void;
  uiLang: UiLanguage;
}

export const SlotCustomRateLimitsToggle: React.FC<SlotCustomRateLimitsToggleProps> = ({
  slotIndex,
  limits,
  isOpen,
  onToggleOpen,
  onChange,
  rpdUsed,
  onResetDailyUsage,
  uiLang,
}) => {
  const isId = uiLang === 'id';
  const [delayDraft, setDelayDraft] = useState(() => formatDelayDraft(limits?.minDelayMs, isId));

  useEffect(() => {
    const parsedDraft = parseOptionalDelayMs(delayDraft);
    if ((parsedDraft ?? undefined) !== (limits?.minDelayMs ?? undefined)) {
      setDelayDraft(formatDelayDraft(limits?.minDelayMs, isId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limits?.minDelayMs, isId]);

  const active = hasActiveCustomRateLimits(limits);
  const compactSummary = active
    ? formatCustomRateLimitsSummary(limits, uiLang, { includeScope: false })
    : '';

  const updateSlotField = (patch: Partial<CustomRateLimits>) => {
    const clean = sanitizeCustomRateLimits({ ...(limits || {}), ...patch, scope: 'per_slot' });
    onChange(clean);
  };

  return (
    <div className="pt-1.5 border-t border-[#272A30]/70">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        aria-label={isId ? `Pengaturan lanjutan slot ${slotIndex}` : `Advanced settings slot ${slotIndex}`}
        className="w-full flex items-center justify-between gap-2 py-0.5 text-left text-[11px] text-[#94969C] hover:text-[#F4F3EF] transition-colors"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <SlidersHorizontal className="w-3 h-3 shrink-0" />
          <span className="whitespace-nowrap shrink-0">{isId ? 'Lanjutan' : 'Advanced'}</span>
          {compactSummary && (
            <>
              <span aria-hidden="true" className="text-[#686B73]">
                ·
              </span>
              <span className="font-mono tabular-nums text-[10px] text-[#A5B4FC] truncate">
                {compactSummary}
              </span>
            </>
          )}
        </span>
        {isOpen ? <ChevronUp className="w-3 h-3 shrink-0" /> : <ChevronDown className="w-3 h-3 shrink-0" />}
      </button>

      {isOpen && (
        <div className="pt-2 space-y-2">
          <div className="grid grid-cols-2 gap-1.5">
            <label className="space-y-0.5 min-w-0">
              <span className="block text-[10px] text-[#94969C]">
                {isId ? 'Req / mnt' : 'Req / min'}
              </span>
              <input
                type="text"
                inputMode="numeric"
                aria-label={isId ? `Req per menit slot ${slotIndex}` : `Requests per minute slot ${slotIndex}`}
                value={limits?.requestsPerMinute !== undefined ? String(limits.requestsPerMinute) : ''}
                onChange={(e) => updateSlotField({ requestsPerMinute: parseOptionalInt(e.target.value) })}
                placeholder="∞"
                className="w-full rounded-md bg-[#17191C] border border-[#272A30] focus:border-[#818CF8] px-2 py-1 text-[11px] font-mono tabular-nums text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
            </label>
            <label className="space-y-0.5 min-w-0">
              <span className="block text-[10px] text-[#94969C]">
                {isId ? 'Req / hari' : 'Req / day'}
              </span>
              <input
                type="text"
                inputMode="numeric"
                aria-label={isId ? `Req per hari slot ${slotIndex}` : `Requests per day slot ${slotIndex}`}
                value={limits?.requestsPerDay !== undefined ? String(limits.requestsPerDay) : ''}
                onChange={(e) => updateSlotField({ requestsPerDay: parseOptionalInt(e.target.value) })}
                placeholder="∞"
                className="w-full rounded-md bg-[#17191C] border border-[#272A30] focus:border-[#818CF8] px-2 py-1 text-[11px] font-mono tabular-nums text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
            </label>
            <label className="space-y-0.5 min-w-0">
              <span className="block text-[10px] text-[#94969C]">
                {isId ? 'Maks. paralel' : 'Max parallel'}
              </span>
              <input
                type="text"
                inputMode="numeric"
                aria-label={isId ? `Maks paralel slot ${slotIndex}` : `Max parallel slot ${slotIndex}`}
                value={limits?.maxConcurrent !== undefined ? String(limits.maxConcurrent) : ''}
                onChange={(e) => updateSlotField({ maxConcurrent: parseOptionalInt(e.target.value) })}
                placeholder="∞"
                className="w-full rounded-md bg-[#17191C] border border-[#272A30] focus:border-[#818CF8] px-2 py-1 text-[11px] font-mono tabular-nums text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
            </label>
            <label className="space-y-0.5 min-w-0">
              <span className="block text-[10px] text-[#94969C]">
                {isId ? 'Jeda (dtk)' : 'Delay (sec)'}
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label={isId ? `Jeda detik slot ${slotIndex}` : `Delay seconds slot ${slotIndex}`}
                value={delayDraft}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^0-9.,]/g, '');
                  setDelayDraft(cleaned);
                  updateSlotField({ minDelayMs: parseOptionalDelayMs(cleaned) });
                }}
                placeholder={limits?.minDelayMs ? formatDelaySeconds(limits.minDelayMs, uiLang) : '0'}
                className="w-full rounded-md bg-[#17191C] border border-[#272A30] focus:border-[#818CF8] px-2 py-1 text-[11px] font-mono tabular-nums text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
            </label>
          </div>
          {(active || rpdUsed > 0) && (
            <div className="flex items-center justify-between gap-2 text-[10px]">
              {rpdUsed > 0 ? (
                <button
                  type="button"
                  onClick={onResetDailyUsage}
                  className="text-[#A5B4FC] hover:text-[#C7D2FE] whitespace-nowrap transition-colors"
                >
                  {isId ? 'Reset hari ini' : 'Reset today'}
                </button>
              ) : (
                <span />
              )}
              {active && (
                <button
                  type="button"
                  onClick={() => {
                    setDelayDraft('');
                    onChange(undefined);
                  }}
                  className="text-[#94969C] hover:text-[#F4F3EF] whitespace-nowrap transition-colors"
                >
                  {isId ? 'Reset' : 'Reset'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

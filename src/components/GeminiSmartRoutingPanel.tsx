import React, { useEffect, useMemo, useState } from 'react';
import { Activity, RotateCcw, ShieldCheck } from 'lucide-react';
import type { ApiKeySlot } from '../types';
import {
  clearAllGeminiRouterState,
  getGeminiPoolSnapshot,
  type GeminiBucketCircuitState,
} from '../utils/geminiSmartRouter';

interface GeminiSmartRoutingPanelProps {
  slots: ApiKeySlot[];
  isId: boolean;
}

const ROLE_TIER_SUMMARY_ID: Record<string, string> = {
  'gemini-helium': 'P1 · Tugas Sulit: Builder, Kritikus Ilmu, Arbitrator, Feynman',
  'gemini-4-hydrogen': 'P2 · Gen 4 Seimbang: Arsitek, Study Guide, Knowledge Graph',
  'gemini-3.8-flash': 'P3 · Flash Terkuat: Psikometrik, Study Guide, Fallback Sulit',
  'gemini-3.6-flash': 'P4 · Menengah Stabil: Study Guide, KG, Cadangan Flash',
  'gemini-3.5-flash': 'P5 · Flash Cadangan: Penyangga sebelum Flash Lite',
  'gemini-3.5-flash-lite': 'P6 · Perawatan Harian: Editor Visual, Lint, JSON, Flashcard',
  'gemini-3.1-flash-lite': 'P7 · Paling Ringan: Maintenance Harian & Fallback Akhir',
};

const ROLE_TIER_SUMMARY_EN: Record<string, string> = {
  'gemini-helium': 'P1 · Hard: Builder, Substance Critic, Arbitrator, Feynman',
  'gemini-4-hydrogen': 'P2 · Gen 4 Balanced: Architect, Study Guide, Knowledge Graph',
  'gemini-3.8-flash': 'P3 · Top Flash: Psychometrics, Study Guide, Hard Fallback',
  'gemini-3.6-flash': 'P4 · Mid Stable: Study Guide, KG, Mid-Tier Reserve',
  'gemini-3.5-flash': 'P5 · Reserve Flash: Final Flash buffer before Flash Lite',
  'gemini-3.5-flash-lite': 'P6 · Daily Maint: Editorial Critic, Lint, JSON, Flashcards',
  'gemini-3.1-flash-lite': 'P7 · Lightest: Daily Maintenance & Final Fallback',
};

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

function stateCellClasses(state: GeminiBucketCircuitState): string {
  switch (state) {
    case 'closed':
      return 'bg-[#0D231C] border-[#34D399]/40 text-[#34D399]';
    case 'half_open':
      return 'bg-[#0E1E2B] border-[#38BDF8]/60 text-[#38BDF8]';
    case 'open':
      return 'bg-[#261E0F] border-[#E8A838]/50 text-[#E8A838]';
    case 'daily_exhausted':
      return 'bg-[#261214] border-[#F87171]/45 text-[#F87171]';
  }
}

export const GeminiSmartRoutingPanel: React.FC<GeminiSmartRoutingPanelProps> = ({
  slots,
  isId,
}) => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 2000);
    return () => window.clearInterval(id);
  }, []);

  const snapshot = useMemo(() => {
    void tick;
    return getGeminiPoolSnapshot(slots);
  }, [slots, tick]);

  if (snapshot.activeAccounts === 0) return null;

  const handleReset = () => {
    clearAllGeminiRouterState();
    setTick((t) => t + 1);
  };

  return (
    <div className="rounded-xl bg-[#111214] border border-[#272A30] p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#0E1E2B] border border-[#38BDF8]/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#38BDF8]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-display font-semibold text-[#F4F3EF] flex items-center gap-1.5">
              <span>
                {isId
                  ? 'Smart Routing Google AI Studio'
                  : 'Google AI Studio Smart Routing'}
              </span>
              <span className="text-[11px] font-mono text-[#38BDF8]">
                {snapshot.activeAccounts} key × {snapshot.models.length} model
              </span>
            </div>
            <div className="text-[11px] font-mono text-[#94969C] tabular-nums">
              {isId ? 'Kapasitas gabungan:' : 'Combined capacity:'}{' '}
              <span className="text-[#F4F3EF]">{snapshot.combinedRpmLimit} RPM</span>
              {' · '}
              <span className="text-[#F4F3EF]">{formatCompact(snapshot.combinedTpmLimit)} TPM</span>
              {' · '}
              <span className="text-[#F4F3EF]">
                {snapshot.combinedRpdUsed}/{snapshot.combinedRpdLimit} RPD
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-mono text-[#94969C] hover:text-[#F4F3EF] transition-colors shrink-0"
          title={
            isId
              ? 'Reset pelacak RPM/TPM/RPD lokal & paksa uji ulang semua model'
              : 'Reset local RPM/TPM/RPD tracker & force re-probe all models'
          }
        >
          <RotateCcw className="w-3 h-3" />
          {isId ? 'Reset Kuota' : 'Reset Quota'}
        </button>
      </div>

      <div className="space-y-2">
        {snapshot.models.map((m) => {
          const rpdPct = m.totalRpdLimit > 0 ? Math.min(100, Math.round((m.totalRpdUsed / m.totalRpdLimit) * 100)) : 0;
          const barColor =
            rpdPct >= 95 ? 'bg-[#F87171]' : rpdPct >= 75 ? 'bg-[#E8A838]' : m.spec.dailyMaintenanceFit === 'optimal' ? 'bg-[#34D399]' : 'bg-[#38BDF8]';
          const roleNote = isId
            ? ROLE_TIER_SUMMARY_ID[m.spec.id]
            : ROLE_TIER_SUMMARY_EN[m.spec.id];

          return (
            <div
              key={m.spec.id}
              className="rounded-lg bg-[#17191C] border border-[#272A30] px-3 py-2 space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-mono font-semibold text-[#38BDF8] tabular-nums">
                    P{m.spec.priorityRank}
                  </span>
                  <span className="text-xs font-semibold text-[#F4F3EF] truncate">
                    {m.spec.displayName}
                  </span>
                  <span className="text-[11px] font-mono text-[#686B73] tabular-nums">
                    {m.spec.rpm}/mnt · {formatCompact(m.spec.tpm)} · {m.spec.rpd}/hari
                  </span>
                  {m.spec.dailyMaintenanceFit === 'optimal' && (
                    <span className="text-[10px] font-mono text-[#34D399] px-1.5 py-0.5 rounded bg-[#0D231C] border border-[#34D399]/30">
                      {isId ? 'Perawatan Harian' : 'Daily Maint'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                  <span className="text-[#94969C]">
                    RPD{' '}
                    <span className={rpdPct >= 95 ? 'text-[#F87171]' : 'text-[#F4F3EF]'}>
                      {m.totalRpdUsed}/{m.totalRpdLimit}
                    </span>
                  </span>
                  {m.probingAccounts > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#38BDF8]">
                      <Activity className="w-3 h-3" />
                      {m.probingAccounts}
                    </span>
                  )}
                </div>
              </div>

              <div className="w-full h-1 rounded-full bg-[#272A30] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${barColor}`}
                  style={{ width: `${rpdPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#94969C] truncate">{roleNote}</span>

                <div className="flex items-center gap-1 shrink-0">
                  {m.buckets.map((b) => {
                    const sec = Math.max(1, Math.ceil(b.cooldownRemainingMs / 1000));
                    const statusLabel =
                      b.state === 'closed'
                        ? isId
                          ? 'Siap'
                          : 'Ready'
                        : b.state === 'half_open'
                        ? isId
                          ? 'Uji ulang'
                          : 'Probe'
                        : b.state === 'daily_exhausted'
                        ? isId
                          ? 'RPD habis'
                          : 'RPD hit'
                        : `${sec}s`;

                    return (
                      <div
                        key={`${m.spec.id}-s${b.slotIndex}`}
                        title={`Slot ${b.slotIndex} · ${m.spec.displayName} · ${statusLabel} · RPM ${b.rpmUsed}/${b.rpmLimit} · RPD ${b.rpdUsed}/${b.rpdLimit}`}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums leading-none ${stateCellClasses(b.state)}`}
                      >
                        S{b.slotIndex}
                        {b.state === 'open' ? `·${sec}s` : b.state === 'half_open' ? '↻' : ''}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-[#686B73]">
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm bg-[#34D399]/70" />
          {isId ? 'Siap' : 'Ready'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm bg-[#38BDF8]/80" />
          {isId ? '↻ Siap diuji ulang otomatis' : '↻ Auto re-probe ready'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm bg-[#E8A838]/80" />
          {isId ? 'Cooldown RPM/TPM' : 'RPM/TPM cooldown'}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-sm bg-[#F87171]/80" />
          {isId ? 'RPD habis hari ini' : 'Daily RPD exhausted'}
        </span>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, Clock, RotateCcw, ShieldCheck } from 'lucide-react';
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
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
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

  const { telemetry, quotaWindow, unassignedSlots, sharedProjects } = snapshot;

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
            <div className="text-xs font-display font-semibold text-[#F4F3EF] flex flex-wrap items-center gap-1.5">
              <span>
                {isId
                  ? 'Smart Routing Google AI Studio'
                  : 'Google AI Studio Smart Routing'}
              </span>
              <span className="text-[11px] font-mono text-[#38BDF8] tabular-nums">
                {snapshot.distinctProjects} project · {snapshot.activeAccounts} key × {snapshot.models.length} model
              </span>
            </div>
            <div className="text-[11px] font-mono text-[#94969C] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                {isId ? 'Kapasitas unik:' : 'Unique capacity:'}{' '}
                <span className="text-[#F4F3EF]">{snapshot.combinedRpmLimit} RPM</span>
                {' · '}
                <span className="text-[#F4F3EF]">{formatCompact(snapshot.combinedTpmLimit)} TPM</span>
                {' · '}
                <span className="text-[#F4F3EF]">
                  {snapshot.combinedRpdUsed}/{snapshot.combinedRpdLimit} RPD
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-[#A5B4FC]">
                <Clock className="w-3 h-3" />
                PT {quotaWindow.quotaDay} · reset {quotaWindow.remainingLabel}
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

      {/* Project mapping warnings */}
      {(unassignedSlots.length > 0 || sharedProjects.length > 0) && (
        <div className="rounded-lg bg-[#261E0F]/55 border border-[#E8A838]/35 px-2.5 py-2 space-y-1 text-[11px] text-[#FBBF24]">
          {sharedProjects.length > 0 && (
            <div className="flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {isId
                  ? `Project berbagi kuota: ${sharedProjects
                      .map((p) => `${p.projectId} (S${p.slotIndices.join(', S')})`)
                      .join(' · ')}. Kapasitas dideduplikasi per project.`
                  : `Shared quota projects: ${sharedProjects
                      .map((p) => `${p.projectId} (S${p.slotIndices.join(', S')})`)
                      .join(' · ')}. Capacity deduplicated per project.`}
              </span>
            </div>
          )}
          {unassignedSlots.length > 0 && (
            <div className="flex items-start gap-1.5 text-[#E8A838]/90">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {isId
                  ? `Slot tanpa Project ID: S${unassignedSlots.join(', S')}. Isi Project ID jika beberapa key berasal dari project Google Cloud yang sama.`
                  : `Slots missing Project ID: S${unassignedSlots.join(', S')}. Add Project ID if multiple keys share one Google Cloud project.`}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Lifecycle & Token Accounting Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="rounded-lg bg-[#17191C] border border-[#272A30] px-2.5 py-2 text-[11px] font-mono tabular-nums space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-[#686B73]">
            {isId ? 'Siklus Permintaan' : 'Request Lifecycle'}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[#D4D3CE]">
            <span>
              {isId ? 'Kirim' : 'Disp'} <b className="text-[#F4F3EF]">{telemetry.totalDispatched}</b>
            </span>
            <span className="text-[#34D399]">OK {telemetry.totalSucceeded}</span>
            <span className="text-[#F87171]">Fail {telemetry.totalFailed}</span>
            <span className="text-[#94969C]">Abort {telemetry.totalAborted}</span>
            <span className="text-[#E8A838]">Unc {telemetry.totalUncertain}</span>
          </div>
          <div className="text-[10px] text-[#94969C]">
            Retry {Math.round(telemetry.retryRate * 100)}% · Avg {telemetry.avgLatencyMs}ms
          </div>
        </div>

        <div className="rounded-lg bg-[#17191C] border border-[#272A30] px-2.5 py-2 text-[11px] font-mono tabular-nums space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-[#686B73]">
            {isId ? 'Akuntansi Token' : 'Token Accounting'}{' '}
            <span className="text-[#94969C] normal-case">
              ({telemetry.providerUsageCount > 0 ? `${telemetry.providerUsageCount} actual` : isId ? 'estimasi' : 'estimated'})
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[#D4D3CE]">
            <span>
              In <b className="text-[#F4F3EF]">{formatCompact(telemetry.inputActual || telemetry.inputEstimated)}</b>
              {telemetry.inputActual > 0 ? (
                <span className="text-[#686B73]"> /est {formatCompact(telemetry.inputEstimated)}</span>
              ) : (
                <span className="text-[#686B73]"> (est)</span>
              )}
            </span>
            <span>Out <b className="text-[#38BDF8]">{formatCompact(telemetry.outputActual)}</b></span>
            {telemetry.thinkingActual > 0 && (
              <span>Think <b className="text-[#A5B4FC]">{formatCompact(telemetry.thinkingActual)}</b></span>
            )}
            {telemetry.cachedInputActual > 0 && (
              <span>Cache <b className="text-[#34D399]">{formatCompact(telemetry.cachedInputActual)}</b></span>
            )}
          </div>
        </div>
      </div>

      {/* Per-Model Quota Matrix */}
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
                  {m.unavailableAccounts > 0 && (
                    <span className="text-[10px] font-mono text-[#F87171] px-1.5 py-0.5 rounded bg-[#261214] border border-[#F87171]/30">
                      N/A ×{m.unavailableAccounts}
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
                        key={`${m.spec.id}-s${b.slotIndex}-${b.bucketKey}`}
                        title={`Slot ${b.slotIndex} · Project ${b.projectId} · ${m.spec.displayName} · ${statusLabel} · RPM ${b.rpmUsed}/${b.rpmLimit} · RPD ${b.rpdUsed}/${b.rpdLimit}`}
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

      {/* Recent Operation Trace (strictly secret-free) */}
      {telemetry.operations.length > 0 && (
        <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-2.5 space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#686B73]">
            {isId ? 'Telemetri Operasi Terbaru (tanpa API key)' : 'Recent Operation Telemetry (no API keys)'}
          </div>
          <div className="max-h-36 overflow-y-auto overflow-x-auto">
            <table className="w-full text-[10px] font-mono tabular-nums text-left">
              <thead className="text-[#686B73] border-b border-[#272A30]">
                <tr>
                  <th className="py-1 pr-2 font-normal">{isId ? 'Artefak' : 'Artifact'}</th>
                  <th className="py-1 pr-2 font-normal">Req</th>
                  <th className="py-1 pr-2 font-normal">Retry</th>
                  <th className="py-1 pr-2 font-normal">{isId ? 'Latensi' : 'Latency'}</th>
                  <th className="py-1 pr-2 font-normal">Model</th>
                  <th className="py-1 font-normal">Project</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#272A30]/60 text-[#D4D3CE]">
                {telemetry.operations.slice(0, 6).map((op) => (
                  <tr key={op.operationId}>
                    <td className="py-1 pr-2 text-[#38BDF8] whitespace-nowrap">{op.artifactType}</td>
                    <td className="py-1 pr-2">{op.dispatchedCount}</td>
                    <td className="py-1 pr-2">{op.retries}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{op.totalLatencyMs}ms</td>
                    <td className="py-1 pr-2 truncate max-w-[140px]" title={op.modelsUsed.join(', ')}>
                      {op.modelsUsed.join(', ')}
                    </td>
                    <td className="py-1 truncate max-w-[110px]" title={op.projectsUsed.join(', ')}>
                      {op.projectsUsed.join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
          {isId ? 'RPD habis hari ini (PT)' : 'Daily RPD exhausted (PT)'}
        </span>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  ActiveAiActivity,
  ApiKeySlot,
  GenerationTraceEvent,
  QuestionItem,
  SlotModelHealthMetric,
  SlotModelOverrides,
  UiLanguage,
} from '../types';
import { resolveSixRoleAssignments, SIX_AGENT_ROLES } from '../constants/agentRoles';
import {
  getAiActivityDisplayLabel,
  getAiActivitySnapshot,
  subscribeAiActivity,
} from '../utils/aiActivityTracker';
import { clearHealthMetrics, getHealthMetricsList } from '../utils/modelHealth';
import { computeOverallAuditStatus } from '../utils/questionAudit';
import {
  Activity,
  Brain,
  ChevronDown,
  ChevronUp,
  Cpu,
  GitBranch,
  Loader2,
  RotateCcw,
  Scale,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';

interface ReasoningTraceDrawerProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  sectionRef: React.RefObject<HTMLElement | null>;
  uiLang: UiLanguage;
  isGenerating: boolean;
  isBackgroundPrefetching: boolean;
  activeQuestion?: QuestionItem;
  activeQuestionNumber?: number;
  liveThinkingText: string;
  traceEvents: GenerationTraceEvent[];
  slots: ApiKeySlot[];
  activeSlotIndex?: number;
  selectedModel?: string;
  slotModelOverrides?: SlotModelOverrides;
  onClearTrace: () => void;
}

type TraceFilter = 'all' | 'question' | 'pipeline' | 'health';

export const ReasoningTraceDrawer: React.FC<ReasoningTraceDrawerProps> = ({
  isOpen,
  onToggle,
  onClose,
  sectionRef,
  uiLang,
  isGenerating,
  isBackgroundPrefetching,
  activeQuestion,
  activeQuestionNumber,
  liveThinkingText,
  traceEvents,
  slots,
  activeSlotIndex = 1,
  selectedModel = 'default',
  slotModelOverrides,
  onClearTrace,
}) => {
  const isId = uiLang === 'id';
  const [filter, setFilter] = useState<TraceFilter>('all');
  const [healthMetrics, setHealthMetrics] = useState<SlotModelHealthMetric[]>([]);
  const aiSnapshot = useSyncExternalStore(
    subscribeAiActivity,
    getAiActivitySnapshot,
    getAiActivitySnapshot
  );

  const activeActivities = useMemo<ActiveAiActivity[]>(() => {
    if (aiSnapshot.activities.length > 0) {
      return aiSnapshot.activities;
    }
    if (isGenerating || isBackgroundPrefetching) {
      const fallbackKind = isGenerating ? 'questions' : 'utility';
      return [
        {
          id: 'legacy-stream-fallback',
          kind: fallbackKind,
          labelId: isGenerating
            ? getAiActivityDisplayLabel('questions', 'id')
            : 'Pemrosesan Latar AI',
          labelEn: isGenerating
            ? getAiActivityDisplayLabel('questions', 'en')
            : 'Background AI Task',
          phaseLabelId: isGenerating
            ? 'Menghubungi model AI...'
            : 'Menjalankan audit latar...',
          phaseLabelEn: isGenerating
            ? 'Contacting AI model...'
            : 'Running background audit...',
          slotIndex: activeSlotIndex,
          modelId: selectedModel !== 'default' ? selectedModel : undefined,
          startedAt: Date.now(),
          updatedAt: Date.now(),
          thinkingChars: 0,
          outputChars: 0,
          hasThinking: false,
        },
      ];
    }
    return [];
  }, [aiSnapshot.activities, isGenerating, isBackgroundPrefetching, activeSlotIndex, selectedModel]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (activeActivities.length === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeActivities.length]);

  const mergedTraces = useMemo<GenerationTraceEvent[]>(() => {
    const byId = new Map<string, GenerationTraceEvent>();
    for (const evt of traceEvents) {
      byId.set(evt.id, evt);
    }
    for (const evt of aiSnapshot.traces) {
      const existing = byId.get(evt.id);
      if (!existing || Boolean(evt.activityKind || evt.activityLabel)) {
        byId.set(evt.id, evt);
      }
    }
    return Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp);
  }, [traceEvents, aiSnapshot.traces]);

  const effectiveLiveThinking =
    aiSnapshot.liveThinking?.text || liveThinkingText || '';

  useEffect(() => {
    if (isOpen) {
      setHealthMetrics(getHealthMetricsList());
    }
  }, [isOpen, mergedTraces.length, activeActivities.length]);

  const handleResetHealthMetrics = () => {
    clearHealthMetrics();
    setHealthMetrics([]);
  };

  const roleAssignments = useMemo(
    () => resolveSixRoleAssignments(slots, activeSlotIndex, selectedModel, slotModelOverrides),
    [slots, activeSlotIndex, selectedModel, slotModelOverrides]
  );

  const isStreamingActive =
    activeActivities.length > 0 || isGenerating || isBackgroundPrefetching;
  const hasClearableSessionLog =
    mergedTraces.length > 0 || effectiveLiveThinking.length > 0;

  const formatElapsed = (startedAt: number) => {
    const totalSec = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
    if (totalSec < 60) return `${totalSec}s`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}m ${secs}s`;
  };

  const hasQuestionReasoning = Boolean(
    activeQuestion &&
      (activeQuestion.reasoningScratchpad ||
        activeQuestion.modelThinking ||
        activeQuestion.verificationDerivation ||
        activeQuestion.auditSummary)
  );

  const formatClock = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleTimeString(isId ? 'id-ID' : 'en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const phaseLabel = (phase: GenerationTraceEvent['phase']) => {
    switch (phase) {
      case 'architect':
        return isId ? '1. Arsitek Silabus' : '1. Syllabus Architect';
      case 'builder':
        return isId ? '2. Builder Soal' : '2. Question Builder';
      case 'layout_linter':
        return isId ? 'Pembersih Tata Letak' : 'Layout Linter';
      case 'critic_substance':
        return isId ? '3. Kritikus Ilmu' : '3. Substance Critic';
      case 'critic_psychometric':
        return isId ? '4. Psikometrik Bloom' : '4. Psychometrician';
      case 'critic_editorial':
        return isId ? '5. Editor Visual' : '5. Editorial Critic';
      case 'arbitrator':
        return isId ? '6. Arbitrator' : '6. Arbitrator';
      case 'parallel':
        return isId ? 'Formasi Multi-Key' : 'Multi-Key Formation';
      case 'dispatch':
        return isId ? 'Kirim Batch' : 'Batch Dispatch';
      case 'stream_thinking':
        return isId ? 'Jejak Berpikir' : 'Model Thinking';
      case 'model_fallback':
        return isId ? 'Fallback Model/Batch' : 'Model/Batch Fallback';
      case 'parse_repair':
        return isId ? 'Perbaikan JSON' : 'JSON Repair';
      case 'dedupe':
        return isId ? 'Deduplikasi' : 'Deduplication';
      case 'verify_hots':
        return isId ? 'Verifikasi Silang HOTS' : 'HOTS Cross-Check';
      case 'local_fallback':
        return isId ? 'Cadangan Lokal' : 'Local Fallback';
      case 'complete':
        return isId ? 'Selesai' : 'Completed';
      case 'error':
        return isId ? 'Error' : 'Error';
    }
  };

  const phaseTextTone = (phase: GenerationTraceEvent['phase']) => {
    switch (phase) {
      case 'architect':
        return 'text-[#93C5FD]';
      case 'builder':
      case 'arbitrator':
      case 'parallel':
      case 'stream_thinking':
        return 'text-[#E8A838]';
      case 'complete':
      case 'verify_hots':
      case 'critic_substance':
      case 'critic_psychometric':
      case 'critic_editorial':
        return 'text-[#34D399]';
      case 'layout_linter':
      case 'model_fallback':
      case 'parse_repair':
      case 'dedupe':
      case 'local_fallback':
        return 'text-[#FBBF24]';
      case 'error':
        return 'text-[#F87171]';
      default:
        return 'text-[#D4D3CE]';
    }
  };

  const verdictBadge = (
    verdict?:
      | GenerationTraceEvent['critiqueVerdict']
      | 'approved'
      | 'reconciled'
      | 'rebuilt'
      | 'not_required'
      | 'rejected'
  ) => {
    if (!verdict) return null;
    const map: Record<string, { label: string; cls: string }> = {
      pass: {
        label: isId ? 'LULUS' : 'PASS',
        cls: 'text-[#34D399] bg-[#0F211B] border-[#34D399]/40',
      },
      not_required: {
        label: isId ? 'MUFAKAT (TANPA ARBITRASE)' : 'UNANIMOUS PASS',
        cls: 'text-[#34D399] bg-[#0F211B] border-[#34D399]/40',
      },
      approved: {
        label: isId ? 'DISETUJUI' : 'APPROVED',
        cls: 'text-[#34D399] bg-[#0F211B] border-[#34D399]/40',
      },
      revise: {
        label: isId ? 'REVISI' : 'REVISE',
        cls: 'text-[#FBBF24] bg-[#241D0F] border-[#FBBF24]/40',
      },
      reconciled: {
        label: isId ? 'DIREKONSILIASI' : 'RECONCILED',
        cls: 'text-[#E8A838] bg-[#241D0F] border-[#E8A838]/40',
      },
      fixed: {
        label: isId ? 'DIBERSIHKAN' : 'CLEANED',
        cls: 'text-[#FBBF24] bg-[#241D0F] border-[#FBBF24]/40',
      },
      unverified: {
        label: isId ? 'BELUM TERVERIFIKASI' : 'UNVERIFIED',
        cls: 'text-[#FBBF24] bg-[#241D0F] border-[#FBBF24]/40',
      },
      reject: {
        label: isId ? 'TOLAK' : 'REJECT',
        cls: 'text-[#F87171] bg-[#261214] border-[#F87171]/40',
      },
      rejected: {
        label: isId ? 'DITOLAK' : 'REJECTED',
        cls: 'text-[#F87171] bg-[#261214] border-[#F87171]/40',
      },
      rebuilt: {
        label: isId ? 'DIBUAT ULANG (BELUM DIAUDIT)' : 'REBUILT (UNAUDITED)',
        cls: 'text-[#FBBF24] bg-[#241D0F] border-[#FBBF24]/40',
      },
    };
    const item = map[verdict];
    if (!item) return null;
    return (
      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold tracking-wide ${item.cls}`}>
        {item.label}
      </span>
    );
  };

  const healthySlotCount = slots.filter(
    (s) => s.apiKey.trim().length > 0 && s.status !== 'invalid' && s.status !== 'exhausted'
  ).length;

  return (
    <>
      {/* Expandable Inline Scrollable Section at Bottom of Workspace */}
      {isOpen && (
        <section
          ref={sectionRef}
          aria-label={isId ? 'Alur Reasoning dan Pembuatan Soal AI' : 'AI Reasoning & Generation Trace'}
          className="scroll-mt-20 border-t border-[#272A30] bg-[#0B0C0E] px-6 pt-8 pb-24 mt-10"
        >
          <div className="max-w-4xl mx-auto space-y-6">
            {/* Section Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#272A30]">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <Brain className="w-5 h-5 text-[#E8A838] shrink-0" />
                  <h2 className="text-lg font-display font-semibold text-[#F4F3EF]">
                    {isId
                      ? 'Alur Berpikir AI & Log Pembuatan Soal'
                      : 'AI Reasoning & Question Pipeline Trace'}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#94969C] font-mono tabular-nums">
                  <span>
                    {healthySlotCount}{' '}
                    {isId ? 'API key siap pakai' : 'healthy API key(s)'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {mergedTraces.length}{' '}
                    {isId ? 'langkah tercatat' : 'logged steps'}
                  </span>
                  {activeActivities.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1.5 text-[#E8A838]">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        {activeActivities.length === 1
                          ? `${isId ? activeActivities[0].labelId : activeActivities[0].labelEn} (${formatElapsed(activeActivities[0].startedAt)})`
                          : isId
                          ? `${activeActivities.length} aktivitas AI berjalan`
                          : `${activeActivities.length} AI tasks running`}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {hasClearableSessionLog && (
                  <button
                    type="button"
                    onClick={onClearTrace}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                    title={
                      isId
                        ? 'Bersihkan langkah pipeline & stream berpikir sesi ini (data soal tetap tersimpan)'
                        : 'Clear session pipeline steps & thinking stream (saved question data is preserved)'
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {isId ? 'Bersihkan Log' : 'Clear Log'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                  aria-label={isId ? 'Tutup panel reasoning' : 'Close reasoning panel'}
                >
                  <X className="w-3.5 h-3.5" />
                  {isId ? 'Tutup' : 'Close'}
                </button>
              </div>
            </div>

            {/* Interactive Segmented Filter Controls */}
            <div className="scroll-mt-24 flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#17191C] border border-[#272A30] w-fit">
              {(
                [
                  { id: 'all', label: isId ? 'Semua' : 'All' },
                  { id: 'question', label: isId ? 'Reasoning Soal Aktif' : 'Question Reasoning' },
                  { id: 'pipeline', label: isId ? 'Alur Pipeline & Stream' : 'Pipeline & Stream' },
                  { id: 'health', label: isId ? 'Kesehatan Slot & Model' : 'Slot & Model Health' },
                ] as Array<{ id: TraceFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? 'bg-[#E8A838] text-[#111214]'
                      : 'text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* 1. Active Question Reasoning */}
            {(filter === 'all' || filter === 'question') && (
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-display font-semibold text-[#F4F3EF] flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#E8A838]" />
                      {activeQuestionNumber
                        ? isId
                          ? `Reasoning Soal #${activeQuestionNumber}`
                          : `Question #${activeQuestionNumber} Reasoning`
                        : isId
                        ? 'Reasoning Soal Terakhir'
                        : 'Latest Question Reasoning'}
                    </h3>
                    {hasQuestionReasoning && (
                      <p className="text-[11px] text-[#94969C]">
                        {isId
                          ? 'Melekat pada data soal tersimpan · tidak ikut terhapus saat membersihkan log sesi.'
                          : 'Stored with the question · preserved when clearing session logs.'}
                      </p>
                    )}
                  </div>
                  {activeQuestion && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#94969C] font-mono tabular-nums">
                      <span>Likert {activeQuestion.difficultyLikert}/6</span>
                      {activeQuestion.generatedBySlot && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Slot {activeQuestion.generatedBySlot}</span>
                        </>
                      )}
                      {activeQuestion.modelId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeQuestion.modelId}</span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {!activeQuestion ? (
                  <p className="text-xs text-[#94969C]">
                    {isId
                      ? 'Buka tab Smart Study atau buat soal AI untuk melihat alasan logis dan jejak berpikir tiap soal.'
                      : 'Open Smart Study or generate AI questions to inspect per-question reasoning.'}
                  </p>
                ) : !hasQuestionReasoning ? (
                  <p className="text-xs text-[#94969C] leading-relaxed prose-measure">
                    {activeQuestion.isLocalFallback
                      ? isId
                        ? 'Soal ini dibuat dari modul Cadangan Lokal sebelum metadata penalaran disimpan. Buat soal baru untuk melihat alasan terstrukturnya.'
                        : 'This fallback question has no stored reasoning note.'
                      : isId
                      ? 'Soal ini berasal dari katalog awal atau dibuat sebelum perekaman reasoning diaktifkan. Tekan "Soal AI Baru" untuk melihat reasoning AI secara penuh.'
                      : 'This question predates reasoning capture. Generate fresh AI questions to inspect full reasoning.'}
                  </p>
                ) : (
                  <div className="space-y-4">
                    {activeQuestion.reasoningScratchpad && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-[#E8A838]">
                          {isId
                            ? 'Penalaran Kunci Jawaban (Reasoning Scratchpad)'
                            : 'Answer Verification Reasoning'}
                        </p>
                        <p className="text-sm text-[#D4D3CE] leading-relaxed whitespace-pre-wrap prose-measure">
                          {activeQuestion.reasoningScratchpad}
                        </p>
                      </div>
                    )}

                    {activeQuestion.verificationDerivation && (
                      <div className="pt-3 border-t border-[#272A30] space-y-1">
                        <p className="text-xs font-medium text-[#34D399]">
                          {isId
                            ? 'Derivasi Verifikasi Silang Independen (HOTS)'
                            : 'Independent Blind Cross-Check Derivation'}
                        </p>
                        <p className="text-sm text-[#D4D3CE] leading-relaxed whitespace-pre-wrap prose-measure">
                          {activeQuestion.verificationDerivation}
                        </p>
                      </div>
                    )}

                    {activeQuestion.auditSummary && (
                      <div className="pt-3 border-t border-[#272A30] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-medium text-[#E8A838] flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5" />
                            {isId
                              ? 'Audit Dewan 6 Agen (Check & Balance)'
                              : '6-Agent Check & Balance Audit'}
                          </p>
                          {(() => {
                            const overall = activeQuestion.isLocalFallback
                              ? 'unverified'
                              : computeOverallAuditStatus(activeQuestion.auditSummary);
                            if (overall === 'pass') {
                              return verdictBadge('pass');
                            }
                            if (overall === 'rejected') {
                              return verdictBadge('rejected');
                            }
                            return verdictBadge('unverified');
                          })()}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                          {(activeQuestion.auditSummary.architectTopic || activeQuestion.auditSummary.builderSlot) && (
                            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-1">
                              <span className="font-mono text-[11px] text-[#94969C]">
                                {isId ? '1–2. Arsitek & Builder' : '1–2. Architect & Builder'}
                              </span>
                              {activeQuestion.auditSummary.architectTopic && (
                                <p className="text-[#D4D3CE]">
                                  {isId ? 'Acuan: ' : 'Anchor: '}
                                  <span className="text-[#F4F3EF]">{activeQuestion.auditSummary.architectTopic}</span>
                                </p>
                              )}
                              {activeQuestion.auditSummary.builderSlot && (
                                <p className="font-mono text-[11px] text-[#E8A838]">
                                  Slot {activeQuestion.auditSummary.builderSlot}
                                  {activeQuestion.auditSummary.builderModel
                                    ? ` · ${activeQuestion.auditSummary.builderModel}`
                                    : ''}
                                </p>
                              )}
                            </div>
                          )}

                          {activeQuestion.auditSummary.substanceVerdict && (
                            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] text-[#94969C]">
                                  3. {isId ? 'Kritikus Ilmu' : 'Substance Critic'}
                                  {activeQuestion.auditSummary.substanceSlot
                                    ? ` (Slot ${activeQuestion.auditSummary.substanceSlot})`
                                    : ''}
                                </span>
                                {verdictBadge(activeQuestion.auditSummary.substanceVerdict)}
                              </div>
                              {activeQuestion.auditSummary.substanceNote && (
                                <p className="text-[#D4D3CE] leading-relaxed">
                                  {activeQuestion.auditSummary.substanceNote}
                                </p>
                              )}
                            </div>
                          )}

                          {activeQuestion.auditSummary.psychometricVerdict && (
                            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] text-[#94969C]">
                                  4. {isId ? 'Psikometrik Bloom' : 'Psychometrician'}
                                  {activeQuestion.auditSummary.psychometricSlot
                                    ? ` (Slot ${activeQuestion.auditSummary.psychometricSlot})`
                                    : ''}
                                </span>
                                {verdictBadge(activeQuestion.auditSummary.psychometricVerdict)}
                              </div>
                              {activeQuestion.auditSummary.psychometricNote && (
                                <p className="text-[#D4D3CE] leading-relaxed">
                                  {activeQuestion.auditSummary.psychometricNote}
                                </p>
                              )}
                            </div>
                          )}

                          {activeQuestion.auditSummary.editorialVerdict && (
                            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] text-[#94969C]">
                                  5. {isId ? 'Editor Mata Manusia' : 'Editorial Critic'}
                                  {activeQuestion.auditSummary.editorialSlot
                                    ? ` (Slot ${activeQuestion.auditSummary.editorialSlot})`
                                    : ''}
                                </span>
                                {verdictBadge(activeQuestion.auditSummary.editorialVerdict)}
                              </div>
                              {activeQuestion.auditSummary.editorialNote && (
                                <p className="text-[#D4D3CE] leading-relaxed">
                                  {activeQuestion.auditSummary.editorialNote}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {activeQuestion.auditSummary.layoutAutoFixes &&
                          activeQuestion.auditSummary.layoutAutoFixes.length > 0 && (
                            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-1 text-xs">
                              <span className="font-mono text-[11px] text-[#FBBF24]">
                                {isId
                                  ? 'Pembersihan Tata Letak Otomatis (Pra-Layar):'
                                  : 'Automatic Layout Fixes:'}
                              </span>
                              <ul className="list-disc list-inside text-[#D4D3CE] space-y-0.5">
                                {activeQuestion.auditSummary.layoutAutoFixes.map((fix, idx) => (
                                  <li key={idx}>{fix}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                        {activeQuestion.auditSummary.arbitratorNote && (
                          <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] text-[#E8A838]">
                                6. {isId ? 'Putusan Arbitrator' : 'Arbitrator Decision'}
                                {activeQuestion.auditSummary.arbitratorSlot
                                  ? ` (Slot ${activeQuestion.auditSummary.arbitratorSlot})`
                                  : ''}
                              </span>
                              {verdictBadge(activeQuestion.auditSummary.arbitratorDecision)}
                            </div>
                            <p className="text-[#D4D3CE] leading-relaxed">
                              {activeQuestion.auditSummary.arbitratorNote}
                            </p>
                            {activeQuestion.auditSummary.reconciledPostCheckVerdict && (
                              <div className="pt-1.5 border-t border-[#272A30]/70 flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] text-[#94969C]">
                                  {isId
                                    ? 'Cek Buta Pasca-Rekonsiliasi (Kritikus Ilmu)'
                                    : 'Post-Reconciliation Blind Check'}
                                </span>
                                {verdictBadge(activeQuestion.auditSummary.reconciledPostCheckVerdict)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {activeQuestion.modelThinking && (
                      <div className="pt-3 border-t border-[#272A30] space-y-1.5">
                        <p className="text-xs font-medium text-[#D4D3CE]">
                          {isId
                            ? 'Jejak Berpikir Internal Model (<think> / Reasoning Content)'
                            : 'Model Internal Chain-of-Thought'}
                        </p>
                        <div className="max-h-60 overflow-y-auto rounded-lg bg-[#0E0F11] border border-[#272A30] p-3.5 text-xs font-mono text-[#D4D3CE] leading-relaxed whitespace-pre-wrap">
                          {activeQuestion.modelThinking}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 2. Active Activity Banner + Live 6-Agent Roster + Live Thinking Stream + Pipeline Execution Steps */}
            {(filter === 'all' || filter === 'pipeline') && (
              <div className="space-y-4">
                {activeActivities.length > 0 && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-xl bg-[#17191C] border border-[#E8A838]/40 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-display font-semibold text-[#F4F3EF] flex items-center gap-2">
                        <Loader2 className="w-4 h-4 text-[#E8A838] animate-spin shrink-0" />
                        {activeActivities.length === 1
                          ? isId
                            ? 'Aktivitas AI Sedang Berjalan'
                            : 'Active AI Task'
                          : isId
                          ? `${activeActivities.length} Aktivitas AI Berjalan`
                          : `${activeActivities.length} Active AI Tasks`}
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums text-[#E8A838]">
                        {isId ? 'Pemantauan Real-Time' : 'Real-Time Telemetry'}
                      </span>
                    </div>

                    <div className="divide-y divide-[#272A30]">
                      {activeActivities.map((act) => (
                        <div
                          key={act.id}
                          className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-3"
                        >
                          <div className="space-y-0.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-[#F4F3EF]">
                                {isId ? act.labelId : act.labelEn}
                              </span>
                              <span aria-hidden="true" className="text-[#686B73]">·</span>
                              <span className="text-[#38BDF8] truncate max-w-[320px]">
                                {isId ? act.phaseLabelId : act.phaseLabelEn}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#94969C] tabular-nums">
                              {act.slotIndex ? <span>Slot {act.slotIndex}</span> : null}
                              {act.slotIndex && act.modelId ? (
                                <span aria-hidden="true">·</span>
                              ) : null}
                              {act.modelId ? (
                                <span className="text-[#D4D3CE] truncate max-w-[240px]">
                                  {act.modelId}
                                </span>
                              ) : null}
                              {act.hasThinking && act.thinkingChars > 0 ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[#34D399]">
                                    {isId
                                      ? `Reasoning ${act.thinkingChars} kar.`
                                      : `Reasoning ${act.thinkingChars} chars`}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          <div className="text-xs font-mono tabular-nums text-[#E8A838] shrink-0">
                            {formatElapsed(act.startedAt)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 6-Agent Heterogeneous Roster Grid */}
                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-display font-semibold text-[#F4F3EF] flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#E8A838]" />
                      {isId
                        ? 'Formasi 6 Agen Heterogen (Check & Balance)'
                        : '6-Agent Heterogeneous Roster (Check & Balance)'}
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-[#94969C]">
                      {healthySlotCount >= 6
                        ? isId
                          ? '6/6 Slot Terpisah Penuh'
                          : '6/6 Isolated Slots'
                        : isId
                        ? `${healthySlotCount}/6 Slot Aktif (Distribusi Cerdas)`
                        : `${healthySlotCount}/6 Active (Smart Distribution)`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {SIX_AGENT_ROLES.map((role) => {
                      const assigned = roleAssignments[role.roleId];
                      return (
                        <div
                          key={role.roleId}
                          className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#F4F3EF] truncate">
                              {role.preferredSlot}. {isId ? role.shortNameId : role.shortNameEn}
                            </span>
                            <span
                              className={`font-mono text-[11px] shrink-0 ${
                                assigned.isDedicatedSlot ? 'text-[#34D399]' : 'text-[#E8A838]'
                              }`}
                            >
                              Slot {assigned.assignedSlotIndex}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#94969C] leading-snug">
                            {isId ? role.dimensionId : role.dimensionEn}
                          </p>
                          <p
                            className="font-mono text-[10px] text-[#D4D3CE] truncate"
                            title={assigned.modelId}
                          >
                            {assigned.modelId}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {(effectiveLiveThinking || isStreamingActive) && (
                  <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <h3 className="text-sm font-display font-semibold text-[#F4F3EF] flex items-center gap-2">
                          <Cpu className="w-4 h-4 text-[#E8A838]" />
                          {isId
                            ? 'Stream Berpikir AI Langsung'
                            : 'Live AI Thinking Stream'}
                        </h3>
                        {(aiSnapshot.liveThinking?.activityLabelId ||
                          aiSnapshot.liveThinking?.activityLabelEn) && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#94969C]">
                            <span aria-hidden="true">·</span>
                            <span className="text-[#38BDF8]">
                              {(isId
                                ? aiSnapshot.liveThinking?.activityLabelId
                                : aiSnapshot.liveThinking?.activityLabelEn) ||
                                aiSnapshot.liveThinking?.activityLabelId}
                            </span>
                            {aiSnapshot.liveThinking.slotIndex ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Slot {aiSnapshot.liveThinking.slotIndex}</span>
                              </>
                            ) : null}
                            {aiSnapshot.liveThinking.modelId ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[180px]">
                                  {aiSnapshot.liveThinking.modelId}
                                </span>
                              </>
                            ) : null}
                          </div>
                        )}
                      </div>
                      {isStreamingActive && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#E8A838]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {aiSnapshot.liveThinking?.isWritingOutput
                            ? isId
                              ? 'Menyusun keluaran...'
                              : 'Writing output...'
                            : isId
                            ? 'Ringkasan Reasoning...'
                            : 'Reasoning Summary...'}
                        </span>
                      )}
                    </div>
                    <div className="max-h-64 overflow-y-auto rounded-lg bg-[#0E0F11] border border-[#272A30] p-3.5 text-xs font-mono text-[#D4D3CE] leading-relaxed whitespace-pre-wrap">
                      {effectiveLiveThinking ||
                        (isId
                          ? 'Menunggu ringkasan reasoning atau token keluaran dari model...'
                          : 'Waiting for reasoning summary or model stream tokens...')}
                    </div>
                  </div>
                )}

                <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-display font-semibold text-[#F4F3EF] flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-[#E8A838]" />
                      {isId
                        ? 'Alur Eksekusi Multi-Key & Pengawasan 6 Agen'
                        : 'Multi-Key Pipeline & 6-Agent Audit Trace'}
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-[#94969C]">
                      {mergedTraces.length} {isId ? 'event' : 'events'}
                    </span>
                  </div>

                  {mergedTraces.length === 0 ? (
                    <p className="text-xs text-[#94969C] py-2">
                      {isId
                        ? 'Belum ada aktivitas AI di sesi ini. Mulai fitur AI apa saja (Soal, Ujian, Study Guide, Knowledge Graph, Tutor, Feynman, atau Deep Research) untuk memantau alur berpikir dan statusnya secara real-time.'
                        : 'No AI activity yet in this session. Trigger any AI feature (Questions, Exam, Study Guide, Knowledge Graph, Tutor, Feynman, or Deep Research) to inspect live thinking and phase progress.'}
                    </p>
                  ) : (
                    <div className="max-h-80 overflow-y-auto divide-y divide-[#272A30] pr-1">
                      {mergedTraces.map((evt) => (
                        <div key={evt.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`font-medium ${phaseTextTone(evt.phase)}`}>
                                {phaseLabel(evt.phase)}
                              </span>
                              {verdictBadge(evt.critiqueVerdict)}
                              {(evt.activityLabel || evt.artifactType) && (
                                <>
                                  <span aria-hidden="true" className="text-[#686B73]">·</span>
                                  <span className="text-[#38BDF8] font-mono text-[11px]">
                                    {evt.activityLabel || evt.artifactType}
                                  </span>
                                </>
                              )}
                              {evt.batchLabel && (
                                <>
                                  <span aria-hidden="true" className="text-[#686B73]">·</span>
                                  <span className="text-[#D4D3CE] font-mono">{evt.batchLabel}</span>
                                </>
                              )}
                              {evt.slotIndex && (
                                <>
                                  <span aria-hidden="true" className="text-[#686B73]">·</span>
                                  <span className="text-[#D4D3CE] font-mono">Slot {evt.slotIndex}</span>
                                </>
                              )}
                              {evt.modelId && (
                                <>
                                  <span aria-hidden="true" className="text-[#686B73]">·</span>
                                  <span className="text-[#94969C] font-mono truncate max-w-[200px]">
                                    {evt.modelId}
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#94969C]">
                              {typeof evt.latencyMs === 'number' && evt.latencyMs > 0 && (
                                <span>{(evt.latencyMs / 1000).toFixed(1)}s</span>
                              )}
                              <span>{formatClock(evt.timestamp)}</span>
                            </div>
                          </div>
                          <p className="text-sm text-[#F4F3EF]">{evt.title}</p>
                          {evt.detail && (
                            <p className="text-xs text-[#94969C] leading-relaxed whitespace-pre-wrap prose-measure">
                              {evt.detail}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 3. Slot & Model Health Telemetry */}
            {(filter === 'all' || filter === 'health') && (
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-display font-semibold text-[#F4F3EF] flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#E8A838]" />
                    {isId
                      ? 'Skor Kesehatan & Latensi (Slot, Model)'
                      : 'Per-(Slot, Model) Health & Latency'}
                  </h3>
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-mono tabular-nums text-[#94969C]">
                      {healthMetrics.length} {isId ? 'kombinasi' : 'pairs'}
                    </span>
                    {healthMetrics.length > 0 && (
                      <button
                        type="button"
                        onClick={handleResetHealthMetrics}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                        title={
                          isId
                            ? 'Hapus seluruh riwayat skor kesehatan & latensi dari penyimpanan lokal'
                            : 'Clear all saved health & latency metrics from local storage'
                        }
                      >
                        <RotateCcw className="w-3 h-3" />
                        {isId ? 'Reset Metrik' : 'Reset Metrics'}
                      </button>
                    )}
                  </div>
                </div>

                {healthMetrics.length === 0 ? (
                  <p className="text-xs text-[#94969C]">
                    {isId
                      ? 'Metrik latensi dan keandalan tiap pasangan Slot + Model akan terisi otomatis setelah permintaan AI pertama berjalan.'
                      : 'Latency and success metrics populate automatically after your first AI call.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-[#272A30] text-[#94969C]">
                          <th className="py-2 pr-3 font-medium">Slot</th>
                          <th className="py-2 pr-3 font-medium">Model</th>
                          <th className="py-2 pr-3 font-medium">{isId ? 'Sukses' : 'OK'}</th>
                          <th className="py-2 pr-3 font-medium">{isId ? 'Gagal' : 'Fail'}</th>
                          <th className="py-2 pr-3 font-medium">Audit OK</th>
                          <th className="py-2 pr-3 font-medium">{isId ? 'Latensi Rata²' : 'Avg Latency'}</th>
                          <th className="py-2 font-medium">JSON Mode</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#272A30] text-[#D4D3CE]">
                        {healthMetrics.slice(0, 10).map((m) => (
                          <tr key={m.key}>
                            <td className="py-2 pr-3">
                              {m.slotIndex > 0 ? `Slot ${m.slotIndex}` : '-'}
                            </td>
                            <td className="py-2 pr-3 text-[#E8A838] max-w-[220px] truncate">
                              {m.modelId}
                            </td>
                            <td className="py-2 pr-3 text-[#34D399]">{m.successCount}</td>
                            <td className="py-2 pr-3 text-[#F87171]">{m.failureCount}</td>
                            <td className="py-2 pr-3">
                              {(m.auditEvaluatedCount || 0) > 0
                                ? `${Math.round(((m.auditPassCount || 0) / m.auditEvaluatedCount!) * 100)}% (${m.auditPassCount || 0}/${m.auditEvaluatedCount})`
                                : '-'}
                            </td>
                            <td className="py-2 pr-3">
                              {m.avgLatencyMs > 0 ? `${(m.avgLatencyMs / 1000).toFixed(1)}s` : '-'}
                            </td>
                            <td className="py-2 text-[#94969C]">
                              {m.supportsJsonMode === false ? 'Fallback Teks' : 'Strict JSON'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Compact Floating Toggle Button in Bottom-Right Corner */}
      <button
        type="button"
        onClick={onToggle}
        className={`fixed bottom-5 right-5 z-40 h-10 max-w-[calc(100vw-2.5rem)] px-4 rounded-lg bg-[#17191C]/95 hover:bg-[#1E2025] border text-[#F4F3EF] text-xs font-medium shadow-xl backdrop-blur-md transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E8A838] ${
          isStreamingActive
            ? 'border-[#E8A838]/70'
            : 'border-[#343840] hover:border-[#E8A838]'
        }`}
        title={
          isId
            ? 'Tampilkan/sembunyikan alur reasoning AI & aktivitas model secara langsung'
            : 'Toggle live AI reasoning & activity trace panel'
        }
        aria-expanded={isOpen}
      >
        {isStreamingActive ? (
          <Loader2 className="w-3.5 h-3.5 text-[#E8A838] animate-spin shrink-0" />
        ) : (
          <Brain className="w-3.5 h-3.5 text-[#E8A838] shrink-0" />
        )}
        <span className="truncate">
          {activeActivities.length === 1
            ? `${isId ? activeActivities[0].labelId : activeActivities[0].labelEn} ${
                isId ? 'berjalan' : 'running'
              }`
            : activeActivities.length > 1
            ? `${activeActivities.length} ${isId ? 'aktivitas AI aktif' : 'AI tasks active'}`
            : isStreamingActive
            ? isId
              ? 'Alur AI Berjalan'
              : 'AI Streaming'
            : isId
            ? 'Alur Reasoning'
            : 'AI Reasoning'}
        </span>
        {mergedTraces.length > 0 && (
          <span className="font-mono tabular-nums text-[11px] text-[#E8A838] shrink-0">
            · {mergedTraces.length}
          </span>
        )}
        {isOpen ? (
          <ChevronUp className="w-3.5 h-3.5 text-[#94969C] shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-[#94969C] shrink-0" />
        )}
      </button>
    </>
  );
};

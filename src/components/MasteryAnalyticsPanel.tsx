import React, { useMemo, useState } from 'react';
import type {
  ActiveLearningPattern,
  LearnerGoalPreferences,
  LearningErrorCategory,
  MasteryState,
  StudySet,
  UiLanguage,
} from '../types';
import {
  ALL_DIMENSIONS,
  ALL_MASTERY_STATES,
  computeAllConceptMastery,
  generateMasteryExplanation,
  MASTERY_MODEL_METADATA,
  MASTERY_STATE_META,
  togglePriorityConcept,
} from '../utils/masteryAnalytics';
import { resolveSectionsForConcept } from '../utils/knowledgeArchitecture';
import {
  ALL_ERROR_CATEGORIES,
  ERROR_TAXONOMY_REGISTRY,
  getEffectiveDiagnosisCategory,
} from '../utils/learningDiagnosis';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Brain,
  Info,
  Minus,
  Star,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

interface MasteryAnalyticsPanelProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  onUpdateLearnerGoals?: (goals: LearnerGoalPreferences) => void;
  onRequestConceptReassessment?: (conceptId: string, conceptLabel: string) => void;
  onOpenStudyGuideSection?: (sectionId: string, fallbackIndex?: number) => void;
  onLaunchActiveLearning?: (pattern: ActiveLearningPattern, conceptId: string, conceptLabel: string) => void;
  onOverrideDiagnosis?: (diagnosisId: string, category: LearningErrorCategory, note?: string) => void;
}

const DIMENSION_LABELS: Record<string, { id: string; en: string }> = {
  recall: { id: 'Recall', en: 'Recall' },
  recognition: { id: 'Rekognisi', en: 'Recognition' },
  retrieval: { id: 'Retrieval', en: 'Retrieval' },
  conceptual: { id: 'Konseptual', en: 'Conceptual' },
  procedural: { id: 'Prosedural', en: 'Procedural' },
  transfer: { id: 'Transfer', en: 'Transfer' },
};

export const MasteryAnalyticsPanel: React.FC<MasteryAnalyticsPanelProps> = ({
  studySet,
  uiLang,
  onUpdateLearnerGoals,
  onRequestConceptReassessment,
  onOpenStudyGuideSection,
  onLaunchActiveLearning,
  onOverrideDiagnosis,
}) => {
  const isId = uiLang === 'id';
  const [stateFilter, setStateFilter] = useState<MasteryState | 'all'>('all');
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);

  const masteryMap = useMemo(
    () => studySet.masteryRecords || computeAllConceptMastery(studySet),
    [studySet]
  );

  const labelById = useMemo(
    () => new Map((studySet.knowledgeGraph?.nodes || []).map((n) => [n.id, n.label])),
    [studySet.knowledgeGraph]
  );

  const prioritySet = useMemo(
    () => new Set(studySet.learnerGoals?.priorityConceptIds || []),
    [studySet.learnerGoals]
  );

  const records = useMemo(() => {
    const list = Object.values(masteryMap);
    return list.sort((a, b) => {
      const aPri = prioritySet.has(a.conceptId) ? 1 : 0;
      const bPri = prioritySet.has(b.conceptId) ? 1 : 0;
      if (aPri !== bPri) return bPri - aPri;
      const aScore = a.estimatedMastery ?? 999;
      const bScore = b.estimatedMastery ?? 999;
      if (aScore !== bScore) return aScore - bScore;
      return a.conceptId.localeCompare(b.conceptId);
    });
  }, [masteryMap, prioritySet]);

  const stateCounts = useMemo(() => {
    const counts = Object.fromEntries(ALL_MASTERY_STATES.map((s) => [s, 0])) as Record<
      MasteryState,
      number
    >;
    records.forEach((r) => {
      counts[r.state] += 1;
    });
    return counts;
  }, [records]);

  const filtered = useMemo(
    () => (stateFilter === 'all' ? records : records.filter((r) => r.state === stateFilter)),
    [records, stateFilter]
  );

  const activeRecord =
    filtered.find((r) => r.conceptId === selectedConceptId) ?? filtered[0] ?? null;

  const activeLabel = activeRecord
    ? labelById.get(activeRecord.conceptId) || activeRecord.conceptId
    : '';

  const activeEvidence = useMemo(() => {
    if (!activeRecord) return [];
    const cid = activeRecord.conceptId;
    return (studySet.learningEvidence || [])
      .filter((e) => e.conceptIds.includes(cid))
      .slice(-10)
      .reverse();
  }, [activeRecord, studySet.learningEvidence]);

  const activeDiagnoses = useMemo(() => {
    if (!activeRecord) return [];
    return (studySet.diagnoses || [])
      .filter((d) => d.conceptIds.includes(activeRecord.conceptId))
      .slice(-5)
      .reverse();
  }, [activeRecord, studySet.diagnoses]);

  const snapshots = (studySet.masteryHistory || []).slice(-10);

  if (records.length === 0) {
    return (
      <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center space-y-2">
        <BarChart3 className="w-6 h-6 text-[#E8A838] mx-auto" />
        <h3 className="text-sm font-display font-semibold text-[#F4F3EF]">
          {isId ? 'Belum Ada Data Penguasaan Konsep' : 'No Concept Mastery Data Yet'}
        </h3>
        <p className="text-xs text-[#94969C] max-w-md mx-auto">
          {isId
            ? 'Bangun Knowledge Graph atau jawab beberapa soal untuk mulai memantau penguasaan berbasis bukti.'
            : 'Build a Knowledge Graph or answer questions to start tracking evidence-based mastery.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Separation & heuristic transparency notice */}
      <div className="rounded-xl bg-[#17191C] border border-[#272A30] px-4 py-3 flex items-start gap-2.5 text-xs text-[#94969C]">
        <Info className="w-4 h-4 text-[#E8A838] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold text-[#F4F3EF]">
            {isId ? 'Estimated Mastery (Estimasi Penguasaan)' : 'Estimated Mastery'}
            <span className="ml-2 font-mono text-[10px] font-normal text-[#94969C]">
              {MASTERY_MODEL_METADATA.version}
            </span>
          </div>
          <p>{isId ? MASTERY_MODEL_METADATA.noteId : MASTERY_MODEL_METADATA.noteEn}</p>
          <p className="text-[11px] text-[#686B73]">
            {isId
              ? 'Hanya bukti evaluated_performance yang valid (kuis, ujian, latihan objektif, flashcard recall, Explain Back opsional) yang masuk hitungan. Telemetri, self-report keyakinan, catatan legacy_unverified, XP, dan streak tidak memengaruhi estimasi.'
              : 'Only valid evaluated_performance evidence (quizzes, exams, objective exercises, flashcard recall, optional Explain Back) is counted. Telemetry, self-reported confidence, legacy_unverified records, XP, and streaks never affect estimates.'}
          </p>
        </div>
      </div>

      {/* State filter strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setStateFilter('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            stateFilter === 'all'
              ? 'bg-[#E8A838] text-[#111214] border-[#E8A838] font-semibold'
              : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
          }`}
        >
          {isId ? 'Semua' : 'All'} ({records.length})
        </button>
        {ALL_MASTERY_STATES.map((st) => {
          const meta = MASTERY_STATE_META[st];
          const active = stateFilter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStateFilter(st)}
              className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                active
                  ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF] font-semibold'
                  : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
              }`}
            >
              {isId ? meta.labelId : meta.labelEn} ({stateCounts[st]})
            </button>
          );
        })}
      </div>

      {/* Main split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Concept list */}
        <div className="lg:col-span-5 rounded-xl bg-[#17191C] border border-[#272A30] divide-y divide-[#272A30] max-h-[560px] overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#94969C]">
              {isId ? 'Tidak ada konsep pada filter ini.' : 'No concepts in this state.'}
            </div>
          ) : (
            filtered.map((rec) => {
              const label = labelById.get(rec.conceptId) || rec.conceptId;
              const meta = MASTERY_STATE_META[rec.state];
              const isSelected = activeRecord?.conceptId === rec.conceptId;
              const isPri = prioritySet.has(rec.conceptId);
              return (
                <button
                  key={rec.conceptId}
                  type="button"
                  onClick={() => setSelectedConceptId(rec.conceptId)}
                  className={`w-full px-4 py-3 text-left transition-colors flex items-start justify-between gap-3 ${
                    isSelected ? 'bg-[#1E2025]' : 'hover:bg-[#1B1D22]'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      {isPri && <Star className="w-3 h-3 text-[#E8A838] fill-[#E8A838] shrink-0" />}
                      <span className="text-xs font-semibold text-[#F4F3EF] truncate">{label}</span>
                      {rec.weakPrerequisiteIds.length > 0 && (
                        <AlertTriangle className="w-3 h-3 text-[#FBBF24] shrink-0" />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${meta.badgeClass}`}>
                        {isId ? meta.labelId : meta.labelEn}
                      </span>
                      <span className="text-[10px] font-mono text-[#94969C] tabular-nums">
                        {rec.uniqueQuestionCount ?? rec.evidenceCount} {isId ? 'unik' : 'uniq'} ·{' '}
                        {rec.evidenceCount} {isId ? 'bukti' : 'ev'} · {Math.round(rec.confidence * 100)}%
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 font-mono text-xs tabular-nums text-[#F4F3EF]">
                    {rec.trend === 'improving' && <TrendingUp className="w-3 h-3 text-[#34D399]" />}
                    {rec.trend === 'declining' && <TrendingDown className="w-3 h-3 text-[#F87171]" />}
                    {rec.trend === 'stable' && <Minus className="w-3 h-3 text-[#94969C]" />}
                    <span>{rec.estimatedMastery !== null ? `${rec.estimatedMastery}%` : '—'}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Concept inspector */}
        <div className="lg:col-span-7 rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-5">
          {activeRecord ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-display font-semibold text-[#F4F3EF]">
                      {activeLabel}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded border font-mono text-[10px] ${
                        MASTERY_STATE_META[activeRecord.state].badgeClass
                      }`}
                    >
                      {isId
                        ? MASTERY_STATE_META[activeRecord.state].labelId
                        : MASTERY_STATE_META[activeRecord.state].labelEn}
                    </span>
                  </div>
                  <p className="text-xs text-[#D4D3CE] leading-relaxed">
                    {generateMasteryExplanation(activeRecord, activeLabel, isId)}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] font-mono text-[#94969C] tabular-nums">
                    <span>
                      {isId ? 'Item unik:' : 'Unique items:'}{' '}
                      <strong className="text-[#F4F3EF]">
                        {activeRecord.uniqueQuestionCount ?? activeRecord.evidenceCount}
                      </strong>
                    </span>
                    <span>
                      {isId ? 'Sesi:' : 'Sessions:'}{' '}
                      <strong className="text-[#F4F3EF]">{activeRecord.distinctSessionCount}</strong>
                    </span>
                    <span>
                      {isId ? 'Reliabilitas:' : 'Reliability:'}{' '}
                      <strong className="text-[#F4F3EF]">
                        {Math.round((activeRecord.averageReliability ?? 0) * 100)}%
                      </strong>
                    </span>
                    {(activeRecord.legacyExcludedCount || 0) > 0 && (
                      <span className="text-[#FBBF24]">
                        {activeRecord.legacyExcludedCount}{' '}
                        {isId ? 'legacy dikecualikan' : 'legacy excluded'}
                      </span>
                    )}
                  </div>
                </div>
                {onUpdateLearnerGoals && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLearnerGoals(
                        togglePriorityConcept(studySet.learnerGoals, activeRecord.conceptId)
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors shrink-0 ${
                      prioritySet.has(activeRecord.conceptId)
                        ? 'bg-[#241D0F] border-[#E8A838] text-[#FDE68A]'
                        : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" />
                    {prioritySet.has(activeRecord.conceptId)
                      ? isId
                        ? 'Prioritas'
                        : 'Pinned'
                      : isId
                      ? 'Prioritaskan'
                      : 'Pin Priority'}
                  </button>
                )}
              </div>

              {/* Quick actions */}
              <div className="flex flex-wrap items-center gap-2">
                {onRequestConceptReassessment && (
                  <button
                    type="button"
                    onClick={() =>
                      onRequestConceptReassessment(activeRecord.conceptId, activeLabel)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold"
                  >
                    <Target className="w-3.5 h-3.5" />
                    {isId ? 'Uji Ulang Konsep' : 'Reassess Concept'}
                  </button>
                )}
                {onLaunchActiveLearning && (
                  <button
                    type="button"
                    onClick={() =>
                      onLaunchActiveLearning('explain_back', activeRecord.conceptId, activeLabel)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#34D399] text-[#F4F3EF] text-xs font-medium"
                  >
                    <Brain className="w-3.5 h-3.5 text-[#34D399]" />
                    {isId ? 'Explain Back (Opsional)' : 'Explain Back (Optional)'}
                  </button>
                )}
                {onOpenStudyGuideSection && (() => {
                  const linked = resolveSectionsForConcept(
                    studySet.studyGuide,
                    activeRecord.conceptId
                  )[0];
                  if (!linked) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => onOpenStudyGuideSection(linked.sectionId, linked.index)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#E8A838] text-[#F4F3EF] text-xs font-medium"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-[#E8A838]" />
                      {isId ? 'Buka Study Guide' : 'Open Study Guide'}
                    </button>
                  );
                })()}
              </div>

              {/* 6 Capability Dimensions */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-mono uppercase tracking-wider text-[#94969C]">
                  {isId ? 'Dimensi Kemampuan (6)' : 'Capability Dimensions (6)'}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_DIMENSIONS.map((dim) => {
                    const summary = activeRecord.dimensions[dim];
                    return (
                      <div
                        key={dim}
                        className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#D4D3CE]">
                            {isId ? DIMENSION_LABELS[dim].id : DIMENSION_LABELS[dim].en}
                          </span>
                          <span className="font-mono text-[#F4F3EF] tabular-nums">
                            {summary.score !== null ? `${summary.score}%` : '—'}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-[#686B73]">
                          {summary.evidenceCount} {isId ? 'bukti' : 'ev'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Weak prerequisites */}
              {activeRecord.weakPrerequisiteIds.length > 0 && (
                <div className="rounded-lg bg-[#241D0F] border border-[#E8A838]/40 p-3 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-[#FDE68A]">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#E8A838]" />
                    <span>
                      {isId ? 'Status Prasyarat:' : 'Prerequisite Status:'}{' '}
                      {activeRecord.bottleneckStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#D4D3CE]">
                    {activeRecord.weakPrerequisiteIds
                      .map((pid) => labelById.get(pid) || pid)
                      .join(', ')}
                  </p>
                </div>
              )}

              {/* Linked Diagnoses with Override */}
              {activeDiagnoses.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-mono uppercase tracking-wider text-[#94969C]">
                    {isId ? 'Diagnosis Terkait' : 'Linked Diagnoses'}
                  </h4>
                  <div className="space-y-2">
                    {activeDiagnoses.map((d) => {
                      const eff = getEffectiveDiagnosisCategory(d);
                      return (
                        <div
                          key={d.diagnosisId}
                          className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#F4F3EF]">
                              {isId
                                ? ERROR_TAXONOMY_REGISTRY[eff].labelId
                                : ERROR_TAXONOMY_REGISTRY[eff].labelEn}{' '}
                              <span className="font-mono text-[10px] text-[#94969C]">
                                ({d.status} · {Math.round(d.confidence * 100)}%)
                              </span>
                            </span>
                            {onOverrideDiagnosis && (
                              <select
                                aria-label={isId ? 'Koreksi diagnosis' : 'Override diagnosis'}
                                value={eff}
                                onChange={(e) =>
                                  onOverrideDiagnosis(
                                    d.diagnosisId,
                                    e.target.value as LearningErrorCategory
                                  )
                                }
                                className="rounded bg-[#17191C] border border-[#272A30] px-2 py-1 text-[11px] text-[#D4D3CE] focus:outline-none"
                              >
                                {ALL_ERROR_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {isId
                                      ? ERROR_TAXONOMY_REGISTRY[cat].labelId
                                      : ERROR_TAXONOMY_REGISTRY[cat].labelEn}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                          <p className="text-[11px] text-[#94969C]">{d.reasoning}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Evidence provenance timeline */}
              {activeEvidence.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-mono uppercase tracking-wider text-[#94969C]">
                    {isId ? 'Jejak Bukti & Provenance Terbaru' : 'Recent Evidence & Provenance'}
                  </h4>
                  <div className="space-y-1">
                    {activeEvidence.map((ev) => {
                      const cls = ev.evidenceClass || (ev.isEvaluative ? 'evaluated_performance' : 'telemetry');
                      const badge =
                        cls === 'evaluated_performance' && ev.evaluationStatus === 'evaluated'
                          ? { label: 'Evaluated', style: 'bg-[#0F241C] border-[#34D399]/40 text-[#6EE7B7]' }
                          : cls === 'evaluated_performance'
                          ? { label: ev.evaluationStatus || 'Uncertain', style: 'bg-[#241D0F] border-[#FBBF24]/40 text-[#FDE68A]' }
                          : cls === 'self_report'
                          ? { label: 'Self-Report', style: 'bg-[#101D2E] border-[#60A5FA]/40 text-[#93C5FD]' }
                          : cls === 'legacy_unverified'
                          ? { label: 'Legacy Unverified', style: 'bg-[#241D0F] border-[#E8A838]/40 text-[#FBBF24]' }
                          : { label: 'Telemetry', style: 'bg-[#17191C] border-[#272A30] text-[#94969C]' };
                      return (
                        <div
                          key={ev.evidenceId}
                          className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded bg-[#0E0F11] border border-[#272A30]/70 font-mono"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`px-1.5 py-0.5 rounded border text-[9px] shrink-0 ${badge.style}`}>
                              {badge.label}
                            </span>
                            <span className="text-[#D4D3CE] truncate">
                              {ev.sourceType} · {ev.outcomeKind.replace(/_/g, ' ')} ({ev.dimension})
                            </span>
                          </div>
                          <span className="text-[#E8A838] tabular-nums shrink-0">
                            {ev.isEvaluative && ev.scoreNormalized !== undefined
                              ? `${Math.round(ev.scoreNormalized * 100)}%`
                              : '—'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-xs text-[#94969C]">
              {isId ? 'Pilih konsep untuk melihat detail.' : 'Select a concept to inspect details.'}
            </div>
          )}
        </div>
      </div>

      {/* Concise historical progression strip */}
      {snapshots.length >= 2 && (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#94969C]">
            {isId ? 'Progres Rata-Rata Penguasaan' : 'Average Mastery Progression'}
          </div>
          <div className="flex items-end gap-2 h-16">
            {snapshots.map((snap) => {
              const val = snap.averageMastery ?? 0;
              return (
                <div key={snap.snapshotId} className="flex-1 flex flex-col items-center gap-1">
                  <div
                    className="w-full rounded-t bg-[#E8A838]/75 min-h-[4px]"
                    style={{ height: `${Math.max(8, Math.round((val / 100) * 44))}px` }}
                    title={`${val}% (${snap.evaluatedConceptCount}/${snap.totalConceptCount})`}
                  />
                  <span className="text-[10px] font-mono text-[#686B73] tabular-nums">{val}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

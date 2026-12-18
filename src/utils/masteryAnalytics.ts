import type {
  CapabilityDimension,
  ConceptMasteryAnalytics,
  KnowledgeGraphData,
  LearnerGoalPreferences,
  LearningDiagnosisRecord,
  LearningEvidenceEvent,
  MasteryDimensionSummary,
  MasterySnapshot,
  MasteryState,
  PrerequisiteBottleneckStatus,
  StudySet,
} from '../types';
import { isLearningDependencyEdge } from './knowledgeArchitecture';
import { getEffectiveDiagnosisCategory } from './learningDiagnosis';
import { isEvaluativeOutcome } from './learningEvidence';

export const DIMENSION_WEIGHTS: Record<CapabilityDimension, number> = {
  recall: 0.85,
  recognition: 0.9,
  retrieval: 1.15,
  conceptual: 1.35,
  procedural: 1.25,
  transfer: 1.5,
};

export const ALL_DIMENSIONS: CapabilityDimension[] = [
  'recall',
  'recognition',
  'retrieval',
  'conceptual',
  'procedural',
  'transfer',
];

const ADVANCED_DIMENSIONS = new Set<CapabilityDimension>(['conceptual', 'procedural', 'transfer']);
const RECENCY_HALF_LIFE_MS = 21 * 24 * 60 * 60 * 1000; // 21 days
const MAX_SNAPSHOTS = 90;
const SNAPSHOT_MIN_GAP_MS = 5 * 60 * 1000; // throttle snapshots to at most once every 5 min unless forced

export const MASTERY_STATE_META: Record<
  MasteryState,
  { labelId: string; labelEn: string; colorClass: string; badgeClass: string }
> = {
  not_evaluated: {
    labelId: 'Belum Dievaluasi',
    labelEn: 'Not Evaluated',
    colorClass: 'text-[#94969C]',
    badgeClass: 'bg-[#0E0F11] border-[#272A30] text-[#94969C]',
  },
  insufficient_evidence: {
    labelId: 'Bukti Belum Cukup',
    labelEn: 'Insufficient Evidence',
    colorClass: 'text-[#FBBF24]',
    badgeClass: 'bg-[#241D0F] border-[#E8A838]/40 text-[#FDE68A]',
  },
  developing: {
    labelId: 'Berkembang',
    labelEn: 'Developing',
    colorClass: 'text-[#F87171]',
    badgeClass: 'bg-[#2A1414] border-[#F87171]/40 text-[#FCA5A5]',
  },
  in_progress: {
    labelId: 'Dalam Proses',
    labelEn: 'In Progress',
    colorClass: 'text-[#60A5FA]',
    badgeClass: 'bg-[#101D2E] border-[#60A5FA]/40 text-[#93C5FD]',
  },
  proficient: {
    labelId: 'Cakap',
    labelEn: 'Proficient',
    colorClass: 'text-[#34D399]',
    badgeClass: 'bg-[#0F241C] border-[#34D399]/40 text-[#6EE7B7]',
  },
  strongly_demonstrated: {
    labelId: 'Terbukti Kuat',
    labelEn: 'Strongly Demonstrated',
    colorClass: 'text-[#10B981]',
    badgeClass: 'bg-[#0B291E] border-[#10B981]/60 text-[#A7F3D0]',
  },
};

export const ALL_MASTERY_STATES = Object.keys(MASTERY_STATE_META) as MasteryState[];

function makeEmptyDimensions(): Record<CapabilityDimension, MasteryDimensionSummary> {
  return Object.fromEntries(
    ALL_DIMENSIONS.map((d) => [
      d,
      { dimension: d, score: null, evidenceCount: 0, weight: DIMENSION_WEIGHTS[d] },
    ])
  ) as Record<CapabilityDimension, MasteryDimensionSummary>;
}

function getDirectPrerequisiteIds(kg: KnowledgeGraphData | null | undefined, conceptId: string): string[] {
  if (!kg) return [];
  const out = new Set<string>();
  for (const edge of kg.edges) {
    if (!isLearningDependencyEdge(edge)) continue;
    if (edge.relationType === 'PREREQUISITE_OF' && edge.to === conceptId) out.add(edge.from);
    if ((edge.relationType === 'DEPENDS_ON' || edge.relationType === 'DERIVED_FROM') && edge.from === conceptId) {
      out.add(edge.to);
    }
  }
  return Array.from(out);
}

/**
 * Computes bottleneck status strictly along `learning_dependency` edges.
 */
export function analyzePrerequisiteBottlenecks(
  conceptId: string,
  kg: KnowledgeGraphData | null | undefined,
  masteryMap: Record<string, Pick<ConceptMasteryAnalytics, 'estimatedMastery' | 'evidenceCount' | 'state'>>,
  diagnoses?: LearningDiagnosisRecord[],
  targetWeak = false
): { status: PrerequisiteBottleneckStatus; weakPrerequisiteIds: string[] } {
  const prereqIds = getDirectPrerequisiteIds(kg, conceptId);
  if (prereqIds.length === 0) {
    return { status: 'no_prerequisites', weakPrerequisiteIds: [] };
  }

  const weakPrereqs = prereqIds.filter((pid) => {
    const m = masteryMap[pid];
    return m && m.evidenceCount >= 1 && m.estimatedMastery !== null && m.estimatedMastery < 60;
  });

  if (weakPrereqs.length === 0) {
    return { status: 'clear', weakPrerequisiteIds: [] };
  }

  const hasConfirmedPrereqDiag = (diagnoses || []).some(
    (d) =>
      d.conceptIds.includes(conceptId) &&
      getEffectiveDiagnosisCategory(d) === 'prerequisite_gap' &&
      d.status === 'CONFIRMED'
  );
  const hasAnyPrereqDiag = (diagnoses || []).some(
    (d) =>
      d.conceptIds.includes(conceptId) &&
      getEffectiveDiagnosisCategory(d) === 'prerequisite_gap'
  );

  if (hasConfirmedPrereqDiag) {
    return { status: 'confirmed_dependency_failure', weakPrerequisiteIds: weakPrereqs };
  }
  if (targetWeak || hasAnyPrereqDiag) {
    return { status: 'possible_learning_bottleneck', weakPrerequisiteIds: weakPrereqs };
  }
  return { status: 'observed_weak_prerequisite', weakPrerequisiteIds: weakPrereqs };
}

function computeFromEventList(
  conceptId: string,
  events: LearningEvidenceEvent[],
  nowMs: number
): ConceptMasteryAnalytics {
  // Strict invariant: filter ONLY evaluative events; ignore activity_started/completed/abandoned, XP, streak, stars
  const evaluative = events
    .filter((ev) => ev.isEvaluative && isEvaluativeOutcome(ev.outcomeKind))
    .sort((a, b) => a.recordedAt - b.recordedAt);

  const dimensions = makeEmptyDimensions();

  if (evaluative.length === 0) {
    return {
      conceptId,
      state: 'not_evaluated',
      estimatedMastery: null,
      confidence: 0,
      consistency: 0,
      trend: 'insufficient_data',
      evidenceCount: 0,
      distinctSessionCount: 0,
      distinctSourceTypeCount: 0,
      dimensions,
      bottleneckStatus: 'no_prerequisites',
      weakPrerequisiteIds: [],
      supportingEvidenceIds: [],
      computedAt: nowMs,
    };
  }

  const dimWeightedSum = new Map<CapabilityDimension, number>();
  const dimWeightTotal = new Map<CapabilityDimension, number>();
  const sessions = new Set<string>();
  const sourceTypes = new Set<string>();
  const scores: number[] = [];

  for (const ev of evaluative) {
    const rawScore =
      typeof ev.scoreNormalized === 'number'
        ? Math.max(0, Math.min(1, ev.scoreNormalized))
        : ev.isCorrect
        ? 1
        : 0;
    scores.push(rawScore);

    const ageMs = Math.max(0, nowMs - ev.recordedAt);
    const decay = Math.max(0.2, Math.pow(0.5, ageMs / RECENCY_HALF_LIFE_MS));
    const evWeight = (ev.weight ?? 1) * decay;
    const dim = ALL_DIMENSIONS.includes(ev.dimension) ? ev.dimension : 'recognition';

    dimWeightedSum.set(dim, (dimWeightedSum.get(dim) || 0) + rawScore * evWeight);
    dimWeightTotal.set(dim, (dimWeightTotal.get(dim) || 0) + evWeight);

    dimensions[dim].evidenceCount += 1;
    dimensions[dim].lastRecordedAt = ev.recordedAt;

    if (ev.sessionId) sessions.add(ev.sessionId);
    else sessions.add(`${ev.sourceType}_${Math.floor(ev.recordedAt / (30 * 60 * 1000))}`);
    sourceTypes.add(ev.sourceType);
  }

  let overallNum = 0;
  let overallDen = 0;
  let hasAdvancedDimension = false;

  for (const dim of ALL_DIMENSIONS) {
    const wSum = dimWeightedSum.get(dim) || 0;
    const wTot = dimWeightTotal.get(dim) || 0;
    if (wTot > 0) {
      const dimAvg = wSum / wTot;
      dimensions[dim].score = Math.round(dimAvg * 100);
      overallNum += dimAvg * DIMENSION_WEIGHTS[dim];
      overallDen += DIMENSION_WEIGHTS[dim];
      if (ADVANCED_DIMENSIONS.has(dim)) hasAdvancedDimension = true;
    }
  }

  const estimatedMastery = overallDen > 0 ? Math.round((overallNum / overallDen) * 100) : 0;

  // Consistency = 1 - normalized std dev across evaluative scores
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((acc, s) => acc + Math.pow(s - mean, 2), 0) / scores.length;
  const stdDev = Math.sqrt(variance); // max 0.5 for [0,1]
  const consistency = Number(Math.max(0, Math.min(1, 1 - stdDev * 1.6)).toFixed(3));

  // Confidence rises with evidence count, source diversity, session diversity, and recency
  const latestAt = evaluative[evaluative.length - 1].recordedAt;
  const freshness = Math.max(0.4, Math.pow(0.5, Math.max(0, nowMs - latestAt) / (45 * 24 * 60 * 60 * 1000)));
  const countFactor = Math.min(1, evaluative.length / 6);
  const diversityFactor = Math.min(1, (sourceTypes.size + Math.min(3, sessions.size)) / 5);
  const confidence = Number(
    Math.max(0.15, Math.min(0.95, (countFactor * 0.55 + diversityFactor * 0.3 + consistency * 0.15) * freshness)).toFixed(3)
  );

  // Trend: compare earliest half vs recent half when >= 4 events
  let trend: ConceptMasteryAnalytics['trend'] = 'insufficient_data';
  if (scores.length >= 4) {
    const mid = Math.floor(scores.length / 2);
    const earlyAvg = scores.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
    const recentAvg = scores.slice(mid).reduce((a, b) => a + b, 0) / (scores.length - mid);
    const diff = recentAvg - earlyAvg;
    if (diff >= 0.12) trend = 'improving';
    else if (diff <= -0.12) trend = 'declining';
    else trend = 'stable';
  }

  // 6-state honest classification
  let state: MasteryState;
  if (evaluative.length < 3 || confidence < 0.35) {
    state = 'insufficient_evidence';
  } else if (
    estimatedMastery >= 88 &&
    confidence >= 0.7 &&
    consistency >= 0.75 &&
    hasAdvancedDimension
  ) {
    state = 'strongly_demonstrated';
  } else if (
    estimatedMastery >= 75 &&
    consistency >= 0.6 &&
    (sessions.size >= 2 || sourceTypes.size >= 2)
  ) {
    state = 'proficient';
  } else if (estimatedMastery >= 50) {
    state = 'in_progress';
  } else {
    state = 'developing';
  }

  return {
    conceptId,
    state,
    estimatedMastery,
    confidence,
    consistency,
    trend,
    evidenceCount: evaluative.length,
    distinctSessionCount: sessions.size,
    distinctSourceTypeCount: sourceTypes.size,
    lastEvaluatedAt: latestAt,
    dimensions,
    bottleneckStatus: 'no_prerequisites',
    weakPrerequisiteIds: [],
    supportingEvidenceIds: evaluative.slice(-20).map((e) => e.evidenceId),
    computedAt: nowMs,
  };
}

/**
 * Computes mastery analytics for all canonical concepts in O(N + E) time using Map/Set indexing.
 */
export function computeAllConceptMastery(
  studySet: StudySet,
  nowMs = Date.now()
): Record<string, ConceptMasteryAnalytics> {
  const kg = studySet.knowledgeGraph ?? null;
  const eventsByConcept = new Map<string, LearningEvidenceEvent[]>();

  for (const ev of studySet.learningEvidence || []) {
    if (!ev.isEvaluative || !isEvaluativeOutcome(ev.outcomeKind)) continue;
    for (const cid of ev.conceptIds) {
      if (!cid) continue;
      let bucket = eventsByConcept.get(cid);
      if (!bucket) {
        bucket = [];
        eventsByConcept.set(cid, bucket);
      }
      bucket.push(ev);
    }
  }

  const conceptIds = new Set<string>([
    ...(kg?.nodes || []).map((n) => n.id),
    ...eventsByConcept.keys(),
  ]);

  const records: Record<string, ConceptMasteryAnalytics> = {};
  for (const cid of conceptIds) {
    records[cid] = computeFromEventList(cid, eventsByConcept.get(cid) || [], nowMs);
  }

  // Second pass: attach prerequisite bottleneck analysis (O(V + E))
  if (kg && kg.nodes.length > 0) {
    const prereqsByConcept = new Map<string, string[]>();
    for (const edge of kg.edges) {
      if (!isLearningDependencyEdge(edge)) continue;
      if (edge.relationType === 'PREREQUISITE_OF') {
        const list = prereqsByConcept.get(edge.to) || [];
        list.push(edge.from);
        prereqsByConcept.set(edge.to, list);
      } else if (edge.relationType === 'DEPENDS_ON' || edge.relationType === 'DERIVED_FROM') {
        const list = prereqsByConcept.get(edge.from) || [];
        list.push(edge.to);
        prereqsByConcept.set(edge.from, list);
      }
    }

    const prereqDiagByConcept = new Map<string, { confirmed: boolean; any: boolean }>();
    for (const d of studySet.diagnoses || []) {
      if (getEffectiveDiagnosisCategory(d) !== 'prerequisite_gap') continue;
      for (const cid of d.conceptIds) {
        const prev = prereqDiagByConcept.get(cid) || { confirmed: false, any: false };
        prereqDiagByConcept.set(cid, {
          any: true,
          confirmed: prev.confirmed || d.status === 'CONFIRMED',
        });
      }
    }

    for (const cid of conceptIds) {
      const rec = records[cid];
      const prereqs = prereqsByConcept.get(cid);
      if (!prereqs || prereqs.length === 0) {
        rec.bottleneckStatus = 'no_prerequisites';
        rec.weakPrerequisiteIds = [];
        continue;
      }
      const weak = Array.from(
        new Set(
          prereqs.filter((pid) => {
            const pm = records[pid];
            return pm && pm.evidenceCount >= 1 && pm.estimatedMastery !== null && pm.estimatedMastery < 60;
          })
        )
      );
      rec.weakPrerequisiteIds = weak;
      if (weak.length === 0) {
        rec.bottleneckStatus = 'clear';
      } else {
        const diag = prereqDiagByConcept.get(cid);
        const targetWeak = rec.estimatedMastery !== null && rec.estimatedMastery < 60;
        if (diag?.confirmed) rec.bottleneckStatus = 'confirmed_dependency_failure';
        else if (targetWeak || diag?.any) rec.bottleneckStatus = 'possible_learning_bottleneck';
        else rec.bottleneckStatus = 'observed_weak_prerequisite';
      }
    }
  }

  return records;
}

export function computeConceptMastery(
  conceptId: string,
  studySet: StudySet,
  diagnoses?: LearningDiagnosisRecord[],
  nowMs = Date.now()
): ConceptMasteryAnalytics {
  const all = computeAllConceptMastery(
    diagnoses ? { ...studySet, diagnoses } : studySet,
    nowMs
  );
  return all[conceptId] ?? computeFromEventList(conceptId, [], nowMs);
}

/**
 * Generates an evidence-grounded, deterministic explanation of a concept's mastery state.
 */
export function generateMasteryExplanation(
  record: ConceptMasteryAnalytics,
  conceptLabel: string,
  isId = true
): string {
  if (record.state === 'not_evaluated') {
    return isId
      ? `Konsep "${conceptLabel}" belum memiliki bukti evaluatif. Selesaikan kuis, flashcard, atau Explain Back untuk mulai mengukurnya.`
      : `"${conceptLabel}" has no evaluative evidence yet. Complete a quiz, flashcard, or Explain Back to measure it.`;
  }

  const stateLabel = isId
    ? MASTERY_STATE_META[record.state].labelId
    : MASTERY_STATE_META[record.state].labelEn;
  const confPct = Math.round(record.confidence * 100);
  const consPct = Math.round(record.consistency * 100);

  if (isId) {
    const parts = [
      `Konsep "${conceptLabel}": status ${stateLabel} (${record.estimatedMastery}%) dihitung dari ${record.evidenceCount} bukti evaluatif lintas ${record.distinctSessionCount} sesi (keyakinan ${confPct}%, konsistensi ${consPct}%).`,
    ];
    if (record.state === 'insufficient_evidence') {
      parts.push('Dibutuhkan minimal 3 bukti evaluatif untuk status penguasaan yang lebih stabil.');
    }
    if (record.weakPrerequisiteIds.length > 0) {
      parts.push(
        `Terdapat ${record.weakPrerequisiteIds.length} prasyarat lemah yang berpotensi memengaruhi konsep ini.`
      );
    }
    return parts.join(' ');
  }

  const parts = [
    `Concept "${conceptLabel}": ${stateLabel} (${record.estimatedMastery}%) computed from ${record.evidenceCount} evaluative events across ${record.distinctSessionCount} sessions (${confPct}% confidence, ${consPct}% consistency).`,
  ];
  if (record.state === 'insufficient_evidence') {
    parts.push('At least 3 evaluative events are needed for a more stable mastery status.');
  }
  if (record.weakPrerequisiteIds.length > 0) {
    parts.push(`${record.weakPrerequisiteIds.length} weak prerequisite(s) may affect this concept.`);
  }
  return parts.join(' ');
}

/**
 * Appends a throttled historical mastery snapshot (capped at MAX_SNAPSHOTS).
 */
export function recordMasterySnapshot(
  history: MasterySnapshot[] | undefined,
  masteryMap: Record<string, ConceptMasteryAnalytics>,
  nowMs = Date.now(),
  options: { force?: boolean } = {}
): MasterySnapshot[] {
  const list = Array.isArray(history) ? [...history] : [];
  const last = list[list.length - 1];
  if (!options.force && last && nowMs - last.recordedAt < SNAPSHOT_MIN_GAP_MS) {
    return history || list;
  }

  const records = Object.values(masteryMap);
  const evaluated = records.filter((r) => r.estimatedMastery !== null);
  const stateCounts = Object.fromEntries(
    ALL_MASTERY_STATES.map((s) => [s, 0])
  ) as Record<MasteryState, number>;
  const conceptScores: Record<string, number> = {};
  let sum = 0;

  for (const r of records) {
    stateCounts[r.state] += 1;
    if (r.estimatedMastery !== null) {
      conceptScores[r.conceptId] = r.estimatedMastery;
      sum += r.estimatedMastery;
    }
  }

  const averageMastery = evaluated.length > 0 ? Math.round(sum / evaluated.length) : null;
  if (
    !options.force &&
    last &&
    last.evaluatedConceptCount === evaluated.length &&
    last.averageMastery === averageMastery
  ) {
    return history || list;
  }

  list.push({
    snapshotId: `ms_${nowMs}_${list.length}`,
    recordedAt: nowMs,
    evaluatedConceptCount: evaluated.length,
    totalConceptCount: records.length,
    averageMastery,
    stateCounts,
    conceptScores,
  });

  return list.length > MAX_SNAPSHOTS ? list.slice(list.length - MAX_SNAPSHOTS) : list;
}

export function togglePriorityConcept(
  goals: LearnerGoalPreferences | undefined,
  conceptId: string,
  nowMs = Date.now()
): LearnerGoalPreferences {
  const prev = goals ?? { priorityConceptIds: [], targetConceptIds: [], updatedAt: nowMs };
  const exists = prev.priorityConceptIds.includes(conceptId);
  return {
    ...prev,
    priorityConceptIds: exists
      ? prev.priorityConceptIds.filter((id) => id !== conceptId)
      : [...prev.priorityConceptIds, conceptId],
    updatedAt: nowMs,
  };
}

export function toggleTargetConcept(
  goals: LearnerGoalPreferences | undefined,
  conceptId: string,
  nowMs = Date.now()
): LearnerGoalPreferences {
  const prev = goals ?? { priorityConceptIds: [], targetConceptIds: [], updatedAt: nowMs };
  const exists = prev.targetConceptIds.includes(conceptId);
  return {
    ...prev,
    targetConceptIds: exists
      ? prev.targetConceptIds.filter((id) => id !== conceptId)
      : [...prev.targetConceptIds, conceptId],
    updatedAt: nowMs,
  };
}

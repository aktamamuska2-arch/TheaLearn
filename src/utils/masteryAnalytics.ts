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
import { isEvaluatedPerformanceEvent } from './learningEvidence';

/**
 * Transparent model metadata: all weights, decay half-lives, and state thresholds in this
 * module are explicit system heuristics — NOT empirically calibrated psychometric standards.
 */
export const MASTERY_MODEL_METADATA = {
  version: 'heuristic-v2',
  isEmpiricallyCalibrated: false,
  recencyHalfLifeDays: 21,
  noteId:
    'Skor ini adalah Estimasi Penguasaan (Estimated Mastery). Bobot dimensi, peluruhan waktu, dan ambang status merupakan heuristik sistem yang transparan, bukan standar psikometri terkalibrasi empiris.',
  noteEn:
    'This score is an Estimated Mastery. Dimension weights, recency decay, and state thresholds are transparent system heuristics, not empirically calibrated psychometric standards.',
} as const;

/**
 * Heuristic dimension weights (not empirically calibrated psychometric coefficients).
 */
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
const RECENCY_HALF_LIFE_MS = 21 * 24 * 60 * 60 * 1000; // 21 days (heuristic)
const MAX_SNAPSHOTS = 90;
const SNAPSHOT_MIN_GAP_MS = 5 * 60 * 1000; // throttle snapshots to at most once every 5 min unless forced

const DIMENSION_NAMES_ID: Record<CapabilityDimension, string> = {
  recall: 'recall',
  recognition: 'rekognisi',
  retrieval: 'retrieval',
  conceptual: 'konseptual',
  procedural: 'prosedural',
  transfer: 'transfer',
};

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

function resolveUniqueItemKey(ev: LearningEvidenceEvent): string {
  if (ev.questionId) return `q:${ev.questionId}`;
  if (ev.contextKey) return `ctx:${ev.contextKey}`;
  return `ev:${ev.evidenceId}`;
}

function computeFromEventList(
  conceptId: string,
  events: LearningEvidenceEvent[],
  legacyExcludedCount: number,
  nowMs: number
): ConceptMasteryAnalytics {
  // Strict invariant: filter ONLY verified `evaluated_performance` + `evaluated` events.
  // Telemetry, self_report, legacy_unverified, uncertain, needs_review, XP, stars, streak are ignored.
  const evaluative = events
    .filter((ev) => isEvaluatedPerformanceEvent(ev))
    .sort((a, b) => a.recordedAt - b.recordedAt || a.evidenceId.localeCompare(b.evidenceId));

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
      uniqueQuestionCount: 0,
      distinctContextCount: 0,
      distinctDimensionCount: 0,
      averageReliability: 0,
      legacyExcludedCount,
      modelVersion: MASTERY_MODEL_METADATA.version,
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
  const uniqueItems = new Set<string>();
  const distinctContexts = new Set<string>();
  const seenItemCount = new Map<string, number>();
  const scores: number[] = [];
  let reliabilitySum = 0;

  for (const ev of evaluative) {
    const rawScore =
      typeof ev.scoreNormalized === 'number'
        ? Math.max(0, Math.min(1, ev.scoreNormalized))
        : ev.isCorrect
        ? 1
        : 0;
    scores.push(rawScore);

    const itemKey = resolveUniqueItemKey(ev);
    uniqueItems.add(itemKey);
    const priorSameItem = seenItemCount.get(itemKey) || 0;
    seenItemCount.set(itemKey, priorSameItem + 1);

    // Diminishing heuristic weight for repeated identical question/item (1st=1.0, 2nd~0.54, 3rd~0.37...)
    const repeatFactor = 1 / (1 + 0.85 * priorSameItem);

    const ageMs = Math.max(0, nowMs - ev.recordedAt);
    const decay = Math.max(0.2, Math.pow(0.5, ageMs / RECENCY_HALF_LIFE_MS));

    const reliability =
      typeof ev.reliability === 'number' && Number.isFinite(ev.reliability)
        ? Math.max(0.2, Math.min(1, ev.reliability))
        : 1.0;
    reliabilitySum += reliability;

    const difficulty = ev.difficultyLikert ?? 3;
    const difficultyFactor = 0.85 + 0.06 * (difficulty - 1); // 0.85..1.09 mild scaling
    const exposureFactor = ev.answerExposedBeforeResponse === true ? 0.35 : 1.0;

    const evWeight =
      (ev.weight ?? 1) * decay * repeatFactor * reliability * difficultyFactor * exposureFactor;
    const dim = ALL_DIMENSIONS.includes(ev.dimension) ? ev.dimension : 'recognition';

    dimWeightedSum.set(dim, (dimWeightedSum.get(dim) || 0) + rawScore * evWeight);
    dimWeightTotal.set(dim, (dimWeightTotal.get(dim) || 0) + evWeight);

    dimensions[dim].evidenceCount += 1;
    dimensions[dim].lastRecordedAt = ev.recordedAt;

    if (ev.sessionId) sessions.add(ev.sessionId);
    else sessions.add(`${ev.sourceType}_${Math.floor(ev.recordedAt / (30 * 60 * 1000))}`);
    sourceTypes.add(ev.sourceType);
    distinctContexts.add(ev.contextKey || `${ev.sourceType}:${ev.assessmentType || ev.outcomeKind}`);
  }

  let overallNum = 0;
  let overallDen = 0;
  let hasAdvancedDimension = false;
  let distinctDimensionCount = 0;

  for (const dim of ALL_DIMENSIONS) {
    const wSum = dimWeightedSum.get(dim) || 0;
    const wTot = dimWeightTotal.get(dim) || 0;
    if (wTot > 0) {
      const dimAvg = wSum / wTot;
      dimensions[dim].score = Math.round(dimAvg * 100);
      overallNum += dimAvg * DIMENSION_WEIGHTS[dim];
      overallDen += DIMENSION_WEIGHTS[dim];
      distinctDimensionCount += 1;
      if (ADVANCED_DIMENSIONS.has(dim)) hasAdvancedDimension = true;
    }
  }

  const estimatedMastery = overallDen > 0 ? Math.round((overallNum / overallDen) * 100) : 0;

  // Consistency = 1 - normalized std dev across evaluative scores
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((acc, s) => acc + Math.pow(s - mean, 2), 0) / scores.length;
  const stdDev = Math.sqrt(variance); // max 0.5 for [0,1]
  const consistency = Number(Math.max(0, Math.min(1, 1 - stdDev * 1.6)).toFixed(3));
  const averageReliability = Number((reliabilitySum / evaluative.length).toFixed(3));
  const uniqueQuestionCount = uniqueItems.size;

  // Confidence relies on UNIQUE item diversity (not raw repeat count), sessions, sources,
  // consistency, average evaluator reliability, and freshness (transparent heuristic).
  const latestAt = evaluative[evaluative.length - 1].recordedAt;
  const freshness = Math.max(0.4, Math.pow(0.5, Math.max(0, nowMs - latestAt) / (45 * 24 * 60 * 60 * 1000)));
  const uniqueCountFactor = Math.min(1, uniqueQuestionCount / 5);
  const diversityFactor = Math.min(1, (Math.min(3, sourceTypes.size) + Math.min(3, sessions.size)) / 5);
  const confidence = Number(
    Math.max(
      0.15,
      Math.min(
        0.95,
        (uniqueCountFactor * 0.45 + diversityFactor * 0.3 + consistency * 0.15 + averageReliability * 0.1) *
          freshness
      )
    ).toFixed(3)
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

  // 6-state honest heuristic classification (requires unique item diversity for upper tiers)
  let state: MasteryState;
  if (evaluative.length < 3 || confidence < 0.35) {
    state = 'insufficient_evidence';
  } else if (
    estimatedMastery >= 88 &&
    confidence >= 0.7 &&
    consistency >= 0.75 &&
    uniqueQuestionCount >= 3 &&
    sessions.size >= 2 &&
    hasAdvancedDimension
  ) {
    state = 'strongly_demonstrated';
  } else if (
    estimatedMastery >= 75 &&
    consistency >= 0.6 &&
    uniqueQuestionCount >= 2 &&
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
    uniqueQuestionCount,
    distinctContextCount: distinctContexts.size,
    distinctDimensionCount,
    averageReliability,
    legacyExcludedCount,
    modelVersion: MASTERY_MODEL_METADATA.version,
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
 * When `studySet.knowledgeGraph` has nodes, strictly ignores invalid/unknown concept IDs.
 */
export function computeAllConceptMastery(
  studySet: StudySet,
  nowMs = Date.now()
): Record<string, ConceptMasteryAnalytics> {
  const kg = studySet.knowledgeGraph ?? null;
  const hasCanonicalKg = Boolean(kg && kg.nodes.length > 0);
  const validKgIds = hasCanonicalKg ? new Set(kg!.nodes.map((n) => n.id)) : null;

  const eventsByConcept = new Map<string, LearningEvidenceEvent[]>();
  const legacyCountByConcept = new Map<string, number>();

  for (const ev of studySet.learningEvidence || []) {
    if (ev.evidenceClass === 'legacy_unverified') {
      for (const cid of ev.conceptIds) {
        if (!cid || (validKgIds && !validKgIds.has(cid))) continue;
        legacyCountByConcept.set(cid, (legacyCountByConcept.get(cid) || 0) + 1);
      }
      continue;
    }
    if (!isEvaluatedPerformanceEvent(ev)) continue;
    for (const cid of ev.conceptIds) {
      if (!cid || (validKgIds && !validKgIds.has(cid))) continue;
      let bucket = eventsByConcept.get(cid);
      if (!bucket) {
        bucket = [];
        eventsByConcept.set(cid, bucket);
      }
      bucket.push(ev);
    }
  }

  const conceptIds = hasCanonicalKg
    ? new Set<string>(kg!.nodes.map((n) => n.id))
    : new Set<string>(eventsByConcept.keys());

  const records: Record<string, ConceptMasteryAnalytics> = {};
  for (const cid of conceptIds) {
    records[cid] = computeFromEventList(
      cid,
      eventsByConcept.get(cid) || [],
      legacyCountByConcept.get(cid) || 0,
      nowMs
    );
  }

  // Second pass: attach prerequisite bottleneck analysis (O(V + E))
  if (hasCanonicalKg && kg) {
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
  return all[conceptId] ?? computeFromEventList(conceptId, [], 0, nowMs);
}

/**
 * Generates an evidence-grounded, deterministic explanation of a concept's Estimated Mastery.
 */
export function generateMasteryExplanation(
  record: ConceptMasteryAnalytics,
  conceptLabel: string,
  isId = true
): string {
  const legacyNoteId =
    (record.legacyExcludedCount || 0) > 0
      ? ` ${record.legacyExcludedCount} catatan lama (legacy_unverified) tetap disimpan tetapi dikecualikan dari estimasi objektif.`
      : '';
  const legacyNoteEn =
    (record.legacyExcludedCount || 0) > 0
      ? ` ${record.legacyExcludedCount} legacy record(s) (legacy_unverified) remain preserved but excluded from the objective estimate.`
      : '';

  if (record.state === 'not_evaluated') {
    return isId
      ? `Konsep "${conceptLabel}" belum memiliki bukti performa terevaluasi. Selesaikan kuis, latihan objektif, flashcard recall, atau Explain Back opsional untuk mulai mengestimasi penguasaan.${legacyNoteId}`
      : `"${conceptLabel}" has no evaluated performance evidence yet. Complete a quiz, objective problem, flashcard recall, or optional Explain Back to estimate mastery.${legacyNoteEn}`;
  }

  const stateLabel = isId
    ? MASTERY_STATE_META[record.state].labelId
    : MASTERY_STATE_META[record.state].labelEn;
  const confPct = Math.round(record.confidence * 100);
  const consPct = Math.round(record.consistency * 100);
  const uniqueCount = record.uniqueQuestionCount ?? record.evidenceCount;

  // Identify strongest and weakest evaluated dimensions if >= 2 dimensions have data
  const scoredDims = ALL_DIMENSIONS.map((d) => record.dimensions?.[d])
    .filter((s): s is MasteryDimensionSummary => Boolean(s && s.score !== null && s.evidenceCount > 0))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const strongest = scoredDims[0];
  const weakest = scoredDims.length >= 2 ? scoredDims[scoredDims.length - 1] : undefined;
  const hasGap = Boolean(strongest && weakest && (strongest.score ?? 0) - (weakest.score ?? 0) >= 20);

  if (isId) {
    const parts = [
      `Estimasi Penguasaan "${conceptLabel}": ${stateLabel} (${record.estimatedMastery}%) dari ${record.evidenceCount} bukti terevaluasi (${uniqueCount} soal/item unik, ${record.distinctSessionCount} sesi; keyakinan ${confPct}%, konsistensi ${consPct}%).`,
    ];
    if (record.state === 'insufficient_evidence') {
      parts.push('Dibutuhkan minimal 3 bukti terevaluasi pada soal/sesi beragam untuk estimasi yang lebih stabil.');
    } else if (uniqueCount < 2 && record.evidenceCount >= 3) {
      parts.push('Variasi soal masih terbatas (pengulangan soal sama); kerjakan soal berbeda untuk meningkatkan keyakinan estimasi.');
    }
    if (hasGap && strongest && weakest) {
      parts.push(
        `Terkuat di dimensi ${DIMENSION_NAMES_ID[strongest.dimension]} (${strongest.score}%), lebih rendah di ${DIMENSION_NAMES_ID[weakest.dimension]} (${weakest.score}%).`
      );
    }
    if (record.weakPrerequisiteIds.length > 0) {
      parts.push(
        `Terdapat ${record.weakPrerequisiteIds.length} prasyarat lemah yang berpotensi memengaruhi konsep ini.`
      );
    }
    if (legacyNoteId) parts.push(legacyNoteId.trim());
    return parts.join(' ');
  }

  const parts = [
    `Estimated Mastery for "${conceptLabel}": ${stateLabel} (${record.estimatedMastery}%) from ${record.evidenceCount} evaluated events (${uniqueCount} unique item(s), ${record.distinctSessionCount} session(s); ${confPct}% confidence, ${consPct}% consistency).`,
  ];
  if (record.state === 'insufficient_evidence') {
    parts.push('At least 3 evaluated events across varied items/sessions are needed for a more stable estimate.');
  } else if (uniqueCount < 2 && record.evidenceCount >= 3) {
    parts.push('Question variety is still low (repeated identical item); try distinct questions to raise estimate confidence.');
  }
  if (hasGap && strongest && weakest) {
    parts.push(
      `Strongest in ${strongest.dimension} (${strongest.score}%), lower in ${weakest.dimension} (${weakest.score}%).`
    );
  }
  if (record.weakPrerequisiteIds.length > 0) {
    parts.push(`${record.weakPrerequisiteIds.length} weak prerequisite(s) may affect this concept.`);
  }
  if (legacyNoteEn) parts.push(legacyNoteEn.trim());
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

import type {
  ActiveLearningContext,
  AdaptiveInterventionFeedback,
  LearningDiagnosisRecord,
  LearningEvidenceEvent,
  MasterySnapshot,
  StudyGuideSection,
  StudySet,
  StudySetMigrationReport,
  SubjectFocus,
} from '../types';
import { migrateKnowledgeGraphSchema } from './knowledgeGraph';
import {
  buildConceptSectionBindings,
  ensureStableConceptIds,
  ensureStableStudyGuideSectionIds,
} from './knowledgeArchitecture';
import { isValidErrorCategory } from './learningDiagnosis';
import { classifyAndMigrateLegacyEvidence } from './learningEvidence';
import { rebuildRetentionStatesFromEvidence } from './knowledgeRetention';
import { computeAllConceptMastery } from './masteryAnalytics';

export const CURRENT_STUDY_SET_SCHEMA_VERSION = 3;

const VALID_SUBJECT_FOCUSES = new Set<SubjectFocus>([
  'general',
  'chemistry',
  'english',
  'mathematics',
  'physics',
  'biology',
  'indonesian',
  'history',
  'economics',
  'upcoming',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export interface MigrateStudySetOptions {
  /**
   * When true, replaces legacy positional section IDs (`sec-1`, `sec-2`) with deterministic
   * hash-based `sec_<slug>_<hash>` IDs. Defaults to false so already-saved section IDs stay
   * stable unless explicitly requested.
   */
  replacePositionalSectionIds?: boolean;
  nowMs?: number;
}

export type MigrateStudySetResult = StudySetMigrationReport & {
  studySet: StudySet | null;
};

/**
 * Safely migrates a persisted or imported StudySet into `CURRENT_STUDY_SET_SCHEMA_VERSION`.
 * - Rejects fundamentally malformed records (missing object shape, `id`, or `title`).
 * - Idempotent across repeated runs (`up_to_date` once normalized).
 * - Rescues valid array entries and marks `partial` when individual corrupt entries are dropped.
 */
export function migrateStudySetSchema(
  raw: unknown,
  options: MigrateStudySetOptions = {}
): MigrateStudySetResult {
  const nowMs = options.nowMs ?? Date.now();
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!isRecord(raw)) {
    return {
      studySetId: 'unknown',
      fromVersion: 0,
      toVersion: CURRENT_STUDY_SET_SCHEMA_VERSION,
      status: 'failed',
      warnings,
      errors: ['StudySet record is not a valid object.'],
      migratedAt: nowMs,
      studySet: null,
    };
  }

  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const rawTitle = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!rawId || !rawTitle) {
    return {
      studySetId: rawId || 'unknown',
      fromVersion: typeof raw.studySetSchemaVersion === 'number' ? raw.studySetSchemaVersion : 0,
      toVersion: CURRENT_STUDY_SET_SCHEMA_VERSION,
      status: 'failed',
      warnings,
      errors: ['StudySet is missing required string fields (id or title).'],
      migratedAt: nowMs,
      studySet: null,
    };
  }

  const fromVersion =
    typeof raw.studySetSchemaVersion === 'number' &&
    Number.isFinite(raw.studySetSchemaVersion) &&
    raw.studySetSchemaVersion >= 1
      ? Math.floor(raw.studySetSchemaVersion)
      : 1;

  let changed = fromVersion < CURRENT_STUDY_SET_SCHEMA_VERSION;
  let hadPartial = false;

  const base = raw as unknown as StudySet;

  // 1. Validate core arrays safely
  let materials = base.materials;
  if (!Array.isArray(materials)) {
    materials = [];
    if (raw.materials !== undefined) {
      hadPartial = true;
      warnings.push('Invalid materials field reset to empty list.');
    }
  }

  let questions = base.questions;
  if (!Array.isArray(questions)) {
    questions = [];
    if (raw.questions !== undefined) {
      hadPartial = true;
      warnings.push('Invalid questions field reset to empty list.');
    }
  } else {
    const validQuestions = questions.filter(
      (q) => isRecord(q) && typeof q.id === 'string' && q.id.trim().length > 0 && typeof q.question === 'string'
    );
    if (validQuestions.length !== questions.length) {
      hadPartial = true;
      warnings.push(`Dropped ${questions.length - validQuestions.length} malformed question entries.`);
      questions = validQuestions;
      changed = true;
    }
  }

  let flashcards = base.flashcards;
  if (!Array.isArray(flashcards)) {
    flashcards = [];
    if (raw.flashcards !== undefined) {
      hadPartial = true;
      warnings.push('Invalid flashcards field reset to empty list.');
    }
  } else {
    const validCards = flashcards.filter(
      (c) =>
        isRecord(c) &&
        typeof c.id === 'string' &&
        typeof c.front === 'string' &&
        typeof c.back === 'string'
    );
    if (validCards.length !== flashcards.length) {
      hadPartial = true;
      warnings.push(`Dropped ${flashcards.length - validCards.length} malformed flashcard entries.`);
      flashcards = validCards;
      changed = true;
    }
  }

  const subjectFocus: SubjectFocus =
    typeof raw.subjectFocus === 'string' && VALID_SUBJECT_FOCUSES.has(raw.subjectFocus as SubjectFocus)
      ? (raw.subjectFocus as SubjectFocus)
      : 'general';
  if (raw.subjectFocus !== subjectFocus) {
    changed = true;
  }

  // 2. Migrate Knowledge Graph safely
  let nextKg = base.knowledgeGraph ?? null;
  if (nextKg !== null) {
    try {
      const migratedKg = migrateKnowledgeGraphSchema(nextKg, {
        title: rawTitle,
        promptTopic: typeof raw.promptTopic === 'string' ? raw.promptTopic : '',
        materials,
        subjectFocus,
        language: raw.language === 'en' || raw.language === 'auto' ? raw.language : 'id',
        explanationLanguage:
          raw.explanationLanguage === 'id' || raw.explanationLanguage === 'en'
            ? raw.explanationLanguage
            : 'auto',
      });
      const prevNodeById = new Map((nextKg.nodes || []).map((n) => [n.id, n]));
      const mergedNodes = (migratedKg.nodes || []).map((node) => {
        const prev = prevNodeById.get(node.id);
        if (!prev) return node;
        return {
          ...node,
          ...(prev.stableId && !node.stableId ? { stableId: prev.stableId } : {}),
          ...(prev.renamedFromLabels && !node.renamedFromLabels
            ? { renamedFromLabels: prev.renamedFromLabels }
            : {}),
          ...(prev.learningObjectives && !node.learningObjectives
            ? { learningObjectives: prev.learningObjectives }
            : {}),
          ...(prev.coverageStatus && !node.coverageStatus
            ? { coverageStatus: prev.coverageStatus }
            : {}),
          ...(prev.stale !== undefined && node.stale === undefined ? { stale: prev.stale } : {}),
          ...(prev.staleReason && !node.staleReason ? { staleReason: prev.staleReason } : {}),
        };
      });
      const stabilized = ensureStableConceptIds({ ...migratedKg, nodes: mergedNodes });
      const kgStructurallyChanged =
        stabilized.assignedCount > 0 ||
        migratedKg.schemaVersion !== nextKg.schemaVersion ||
        JSON.stringify({ ...stabilized.graph, updatedAt: 0 }) !==
          JSON.stringify({ ...nextKg, updatedAt: 0 });
      if (kgStructurallyChanged) {
        changed = true;
        nextKg = stabilized.graph;
      } else {
        nextKg = { ...stabilized.graph, updatedAt: nextKg.updatedAt };
      }
    } catch (err) {
      hadPartial = true;
      warnings.push(
        `Knowledge graph migration skipped due to error: ${err instanceof Error ? err.message : 'unknown error'}`
      );
      nextKg = null;
      changed = true;
    }
  }

  // 3. Stabilize Study Guide section IDs and concept-section bindings
  let nextStudyGuide = base.studyGuide ?? null;
  if (nextStudyGuide !== null) {
    if (!isRecord(nextStudyGuide) || !Array.isArray(nextStudyGuide.sections)) {
      hadPartial = true;
      warnings.push('Malformed studyGuide dropped during migration.');
      nextStudyGuide = null;
      changed = true;
    } else {
      try {
        const rawSections = nextStudyGuide.sections.filter(
          (s): s is StudyGuideSection => isRecord(s) && typeof s.title === 'string'
        );
        if (rawSections.length !== nextStudyGuide.sections.length) {
          hadPartial = true;
          warnings.push(
            `Dropped ${nextStudyGuide.sections.length - rawSections.length} malformed study guide sections.`
          );
          changed = true;
        }
        const stabilizedSections = ensureStableStudyGuideSectionIds(rawSections, {
          replacePositional: options.replacePositionalSectionIds === true,
        });
        const sectionsChanged =
          stabilizedSections.length !== nextStudyGuide.sections.length ||
          stabilizedSections.some((sec, i) => sec !== nextStudyGuide!.sections[i]);
        const needsBindings = !Array.isArray(nextStudyGuide.conceptSectionBindings);
        const bindings = needsBindings
          ? buildConceptSectionBindings(stabilizedSections, nextKg)
          : nextStudyGuide.conceptSectionBindings;

        if (sectionsChanged || needsBindings) {
          nextStudyGuide = {
            ...nextStudyGuide,
            sections: stabilizedSections,
            conceptSectionBindings: bindings,
          };
          changed = true;
        }
      } catch (err) {
        hadPartial = true;
        warnings.push(
          `Study guide stabilization encountered an issue: ${err instanceof Error ? err.message : 'unknown error'}`
        );
      }
    }
  }

  // 4. Filter & migrate optional P2-P8 collections (rescue valid items; classify legacy evidence into v3)
  let learningEvidence: LearningEvidenceEvent[] | undefined = base.learningEvidence;
  let downgradedLegacyCount = 0;
  if (raw.learningEvidence !== undefined) {
    if (!Array.isArray(raw.learningEvidence)) {
      hadPartial = true;
      warnings.push('Invalid learningEvidence field reset to empty list.');
      learningEvidence = [];
      changed = true;
    } else {
      const valid = raw.learningEvidence.filter(
        (ev): ev is LearningEvidenceEvent =>
          isRecord(ev) &&
          typeof ev.evidenceId === 'string' &&
          Array.isArray(ev.conceptIds) &&
          typeof ev.sourceType === 'string' &&
          typeof ev.outcomeKind === 'string' &&
          typeof ev.recordedAt === 'number' &&
          Number.isFinite(ev.recordedAt)
      );
      if (valid.length !== raw.learningEvidence.length) {
        hadPartial = true;
        warnings.push(`Dropped ${raw.learningEvidence.length - valid.length} malformed learning evidence events.`);
        changed = true;
      }
      let anyEvClassified = false;
      const classified = valid.map((ev) => {
        const res = classifyAndMigrateLegacyEvidence(ev);
        if (res.changed) anyEvClassified = true;
        if (res.downgradedToLegacy) downgradedLegacyCount += 1;
        return res.event;
      });
      if (anyEvClassified || valid.length !== raw.learningEvidence.length) {
        learningEvidence = classified;
        changed = true;
      } else {
        learningEvidence = valid;
      }
      if (downgradedLegacyCount > 0) {
        warnings.push(
          `Preserved ${downgradedLegacyCount} legacy self-rated/completion-scored event(s) as legacy_unverified (excluded from objective mastery & SM-2).`
        );
      }
    }
  }

  let diagnoses: LearningDiagnosisRecord[] | undefined = base.diagnoses;
  if (raw.diagnoses !== undefined) {
    if (!Array.isArray(raw.diagnoses)) {
      hadPartial = true;
      warnings.push('Invalid diagnoses field reset to empty list.');
      diagnoses = [];
      changed = true;
    } else {
      const valid = raw.diagnoses.filter(
        (d): d is LearningDiagnosisRecord =>
          isRecord(d) &&
          typeof d.diagnosisId === 'string' &&
          isValidErrorCategory(d.primaryCategory) &&
          Array.isArray(d.conceptIds) &&
          typeof d.createdAt === 'number' &&
          Number.isFinite(d.createdAt)
      );
      if (valid.length !== raw.diagnoses.length) {
        hadPartial = true;
        warnings.push(`Dropped ${raw.diagnoses.length - valid.length} malformed diagnosis records.`);
        diagnoses = valid;
        changed = true;
      }
    }
  }

  let activeLearningSessions: ActiveLearningContext[] | undefined = base.activeLearningSessions;
  if (raw.activeLearningSessions !== undefined) {
    if (!Array.isArray(raw.activeLearningSessions)) {
      hadPartial = true;
      warnings.push('Invalid activeLearningSessions field reset to empty list.');
      activeLearningSessions = [];
      changed = true;
    } else {
      const valid = raw.activeLearningSessions.filter(
        (s): s is ActiveLearningContext =>
          isRecord(s) &&
          typeof s.sessionId === 'string' &&
          typeof s.pattern === 'string' &&
          Array.isArray(s.conceptIds) &&
          typeof s.startedAt === 'number'
      );
      if (valid.length !== raw.activeLearningSessions.length) {
        hadPartial = true;
        warnings.push(
          `Dropped ${raw.activeLearningSessions.length - valid.length} malformed active learning sessions.`
        );
        activeLearningSessions = valid;
        changed = true;
      }
    }
  }

  const retentionStates =
    raw.retentionStates !== undefined
      ? isRecord(raw.retentionStates)
        ? base.retentionStates
        : (() => {
            hadPartial = true;
            warnings.push('Invalid retentionStates field reset to empty map.');
            changed = true;
            return {};
          })()
      : undefined;

  const masteryRecords =
    raw.masteryRecords !== undefined
      ? isRecord(raw.masteryRecords)
        ? base.masteryRecords
        : (() => {
            hadPartial = true;
            warnings.push('Invalid masteryRecords field reset to empty map.');
            changed = true;
            return {};
          })()
      : undefined;

  const masteryHistory: MasterySnapshot[] | undefined =
    raw.masteryHistory !== undefined
      ? Array.isArray(raw.masteryHistory)
        ? raw.masteryHistory.filter(
            (snap): snap is MasterySnapshot =>
              isRecord(snap) && typeof snap.snapshotId === 'string' && typeof snap.recordedAt === 'number'
          )
        : (() => {
            hadPartial = true;
            warnings.push('Invalid masteryHistory field reset to empty list.');
            changed = true;
            return [];
          })()
      : undefined;

  const interventionHistory: AdaptiveInterventionFeedback[] | undefined =
    raw.interventionHistory !== undefined
      ? Array.isArray(raw.interventionHistory)
        ? raw.interventionHistory.filter(
            (entry): entry is AdaptiveInterventionFeedback =>
              isRecord(entry) && typeof entry.feedbackId === 'string' && typeof entry.interventionId === 'string'
          )
        : (() => {
            hadPartial = true;
            warnings.push('Invalid interventionHistory field reset to empty list.');
            changed = true;
            return [];
          })()
      : undefined;

  const learnerGoals =
    raw.learnerGoals !== undefined
      ? isRecord(raw.learnerGoals) &&
        Array.isArray(raw.learnerGoals.priorityConceptIds) &&
        Array.isArray(raw.learnerGoals.targetConceptIds)
        ? base.learnerGoals
        : (() => {
            hadPartial = true;
            warnings.push('Invalid learnerGoals field cleared.');
            changed = true;
            return undefined;
          })()
      : undefined;

  const prunedEvidenceSummary =
    raw.prunedEvidenceSummary !== undefined
      ? isRecord(raw.prunedEvidenceSummary)
        ? base.prunedEvidenceSummary
        : (() => {
            hadPartial = true;
            warnings.push('Invalid prunedEvidenceSummary field cleared.');
            changed = true;
            return undefined;
          })()
      : undefined;

  let normalized: StudySet = {
    ...base,
    id: rawId,
    title: rawTitle,
    promptTopic: typeof raw.promptTopic === 'string' ? raw.promptTopic : '',
    language: raw.language === 'id' || raw.language === 'en' ? raw.language : 'auto',
    explanationLanguage:
      raw.explanationLanguage === 'id' || raw.explanationLanguage === 'en' || raw.explanationLanguage === 'auto'
        ? raw.explanationLanguage
        : 'auto',
    subjectFocus,
    optionCount: raw.optionCount === 5 ? 5 : 4,
    materials,
    questions,
    flashcards,
    studyGuide: nextStudyGuide,
    mindMap: base.mindMap ?? null,
    knowledgeGraph: nextKg,
    studySetSchemaVersion: CURRENT_STUDY_SET_SCHEMA_VERSION,
    ...(learningEvidence !== undefined ? { learningEvidence } : {}),
    ...(prunedEvidenceSummary !== undefined ? { prunedEvidenceSummary } : {}),
    ...(diagnoses !== undefined ? { diagnoses } : {}),
    ...(activeLearningSessions !== undefined ? { activeLearningSessions } : {}),
    ...(retentionStates !== undefined ? { retentionStates } : {}),
    ...(masteryRecords !== undefined ? { masteryRecords } : {}),
    ...(masteryHistory !== undefined ? { masteryHistory } : {}),
    ...(learnerGoals !== undefined ? { learnerGoals } : {}),
    ...(interventionHistory !== undefined ? { interventionHistory } : {}),
  };

  // When upgrading from schema < 3 and legacy self-rated/completion events were downgraded,
  // recompute derived retentionStates & masteryRecords so stale scores are cleared safely.
  if (fromVersion < 3 && downgradedLegacyCount > 0 && Array.isArray(learningEvidence)) {
    const rebuiltRetention = rebuildRetentionStatesFromEvidence(learningEvidence);
    const rebuiltMastery = computeAllConceptMastery(
      { ...normalized, retentionStates: rebuiltRetention },
      nowMs
    );
    normalized = {
      ...normalized,
      retentionStates: rebuiltRetention,
      masteryRecords: rebuiltMastery,
    };
    changed = true;
  }

  const status: StudySetMigrationReport['status'] = hadPartial
    ? 'partial'
    : fromVersion >= CURRENT_STUDY_SET_SCHEMA_VERSION && !changed
    ? 'up_to_date'
    : 'migrated';

  return {
    studySetId: rawId,
    fromVersion,
    toVersion: CURRENT_STUDY_SET_SCHEMA_VERSION,
    status,
    warnings,
    errors,
    migratedAt: nowMs,
    studySet: normalized,
  };
}

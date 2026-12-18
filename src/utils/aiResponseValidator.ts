import type { LearningErrorCategory } from '../types';
import { parseJsonResilient } from './jsonResilient';
import { isValidErrorCategory } from './learningDiagnosis';

export const MAX_AI_PAYLOAD_CHARS = 120_000;

export type ValidationResult<T> =
  | { ok: true; data: T; warnings: string[] }
  | { ok: false; error: string; warnings: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseBoundedObject(raw: unknown): ValidationResult<Record<string, unknown>> {
  if (typeof raw === 'string') {
    if (raw.length > MAX_AI_PAYLOAD_CHARS) {
      return {
        ok: false,
        error: `AI payload exceeds maximum allowed size (${MAX_AI_PAYLOAD_CHARS} characters).`,
        warnings: [],
      };
    }
    if (!raw.trim()) {
      return { ok: false, error: 'AI payload is empty.', warnings: [] };
    }
    try {
      const parsed = parseJsonResilient<unknown>(raw);
      if (!isRecord(parsed)) {
        return { ok: false, error: 'AI payload did not parse to a JSON object.', warnings: [] };
      }
      return { ok: true, data: parsed, warnings: [] };
    } catch {
      return { ok: false, error: 'AI payload is not valid JSON.', warnings: [] };
    }
  }

  if (isRecord(raw)) {
    try {
      const serializedLength = JSON.stringify(raw).length;
      if (serializedLength > MAX_AI_PAYLOAD_CHARS) {
        return {
          ok: false,
          error: `AI payload exceeds maximum allowed size (${MAX_AI_PAYLOAD_CHARS} characters).`,
          warnings: [],
        };
      }
    } catch {
      return { ok: false, error: 'AI payload cannot be serialized.', warnings: [] };
    }
    return { ok: true, data: raw, warnings: [] };
  }

  return { ok: false, error: 'AI payload must be a JSON string or object.', warnings: [] };
}

export interface ValidatedDiagnosisEnrichment {
  suggestedCategory: LearningErrorCategory;
  confidence: number;
  rationale: string;
}

export function validateDiagnosisEnrichmentPayload(
  raw: unknown
): ValidationResult<ValidatedDiagnosisEnrichment> {
  const parsed = parseBoundedObject(raw);
  if (!parsed.ok) return parsed;
  const obj = parsed.data;

  if (!isValidErrorCategory(obj.suggestedCategory)) {
    return { ok: false, error: 'Invalid or unknown suggestedCategory.', warnings: [] };
  }
  if (typeof obj.confidence !== 'number' || !Number.isFinite(obj.confidence)) {
    return { ok: false, error: 'confidence must be a finite number.', warnings: [] };
  }
  if (obj.confidence < 0 || obj.confidence > 1) {
    return { ok: false, error: 'confidence must be between 0 and 1.', warnings: [] };
  }
  if (typeof obj.rationale !== 'string' || !obj.rationale.trim()) {
    return { ok: false, error: 'rationale must be a non-empty string.', warnings: [] };
  }
  const rationale = obj.rationale.trim();
  if (rationale.length > 800) {
    return { ok: false, error: 'rationale exceeds 800 characters.', warnings: [] };
  }

  return {
    ok: true,
    data: {
      suggestedCategory: obj.suggestedCategory,
      confidence: obj.confidence,
      rationale,
    },
    warnings: [],
  };
}

export interface ValidatedInterventionRanking {
  selectedInterventionId: string;
  reasonId?: string;
  reasonEn?: string;
}

export function validateInterventionRankingPayload(
  raw: unknown,
  allowedInterventionIds: Iterable<string>
): ValidationResult<ValidatedInterventionRanking> {
  const parsed = parseBoundedObject(raw);
  if (!parsed.ok) return parsed;
  const obj = parsed.data;

  const allowed = new Set(allowedInterventionIds);
  if (typeof obj.selectedInterventionId !== 'string' || !obj.selectedInterventionId.trim()) {
    return { ok: false, error: 'selectedInterventionId is required.', warnings: [] };
  }
  const selectedId = obj.selectedInterventionId.trim();
  if (!allowed.has(selectedId)) {
    return {
      ok: false,
      error: `selectedInterventionId "${selectedId}" is not in the allowed candidate set.`,
      warnings: [],
    };
  }

  const warnings: string[] = [];
  let reasonId: string | undefined;
  let reasonEn: string | undefined;

  if (typeof obj.reasonId === 'string' && obj.reasonId.trim()) {
    reasonId = obj.reasonId.trim().slice(0, 600);
    if (obj.reasonId.trim().length > 600) warnings.push('reasonId truncated to 600 chars.');
  }
  if (typeof obj.reasonEn === 'string' && obj.reasonEn.trim()) {
    reasonEn = obj.reasonEn.trim().slice(0, 600);
    if (obj.reasonEn.trim().length > 600) warnings.push('reasonEn truncated to 600 chars.');
  }

  return {
    ok: true,
    data: { selectedInterventionId: selectedId, reasonId, reasonEn },
    warnings,
  };
}

export interface ValidatedStructuredConceptUpdate {
  conceptId: string;
  sectionIds: string[];
  evidenceIds: string[];
  summary?: string;
}

export function validateStructuredConceptUpdatePayload(
  raw: unknown,
  validConceptIds: Iterable<string>,
  validSectionIds: Iterable<string>,
  validEvidenceIds: Iterable<string>
): ValidationResult<ValidatedStructuredConceptUpdate> {
  const parsed = parseBoundedObject(raw);
  if (!parsed.ok) return parsed;
  const obj = parsed.data;

  const conceptSet = new Set(validConceptIds);
  const sectionSet = new Set(validSectionIds);
  const evidenceSet = new Set(validEvidenceIds);

  if (typeof obj.conceptId !== 'string' || !obj.conceptId.trim()) {
    return { ok: false, error: 'conceptId is required.', warnings: [] };
  }
  const conceptId = obj.conceptId.trim();
  if (!conceptSet.has(conceptId)) {
    return { ok: false, error: `Unknown conceptId "${conceptId}".`, warnings: [] };
  }

  const checkIdArray = (
    field: string,
    allowed: Set<string>,
    required: boolean
  ): { ok: true; ids: string[] } | { ok: false; error: string } => {
    const val = obj[field];
    if (val === undefined) {
      return required
        ? { ok: false, error: `${field} is required.` }
        : { ok: true, ids: [] };
    }
    if (!Array.isArray(val)) {
      return { ok: false, error: `${field} must be an array of strings.` };
    }
    if (val.length > 100) {
      return { ok: false, error: `${field} exceeds maximum length of 100 items.` };
    }
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const item of val) {
      if (typeof item !== 'string' || !item.trim()) {
        return { ok: false, error: `${field} contains an invalid entry.` };
      }
      const trimmed = item.trim();
      if (seen.has(trimmed)) {
        return { ok: false, error: `${field} contains duplicate ID "${trimmed}".` };
      }
      if (!allowed.has(trimmed)) {
        return { ok: false, error: `${field} references unknown ID "${trimmed}".` };
      }
      seen.add(trimmed);
      ids.push(trimmed);
    }
    return { ok: true, ids };
  };

  const secRes = checkIdArray('sectionIds', sectionSet, true);
  if (!secRes.ok) return { ok: false, error: secRes.error, warnings: [] };

  const evRes = checkIdArray('evidenceIds', evidenceSet, false);
  if (!evRes.ok) return { ok: false, error: evRes.error, warnings: [] };

  let summary: string | undefined;
  if (obj.summary !== undefined) {
    if (typeof obj.summary !== 'string' || obj.summary.trim().length > 4000) {
      return { ok: false, error: 'summary must be a string up to 4000 characters.', warnings: [] };
    }
    summary = obj.summary.trim();
  }

  return {
    ok: true,
    data: {
      conceptId,
      sectionIds: secRes.ids,
      evidenceIds: evRes.ids,
      summary,
    },
    warnings: [],
  };
}

export interface VersionedRequestGuard {
  nextToken: () => number;
  isLatest: (token: number) => boolean;
  invalidate: () => void;
  getCurrentVersion: () => number;
}

/**
 * Guards async state updates against out-of-order completion and race conditions.
 */
export function createVersionedRequestGuard(): VersionedRequestGuard {
  let version = 0;
  return {
    nextToken() {
      version += 1;
      return version;
    },
    isLatest(token: number) {
      return token === version;
    },
    invalidate() {
      version += 1;
    },
    getCurrentVersion() {
      return version;
    },
  };
}

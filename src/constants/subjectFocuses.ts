import type { SubjectFocus } from '../types';

export const VALID_SUBJECT_FOCUSES_LIST: readonly SubjectFocus[] = [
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
] as const;

export const VALID_SUBJECT_FOCUSES: ReadonlySet<SubjectFocus> = new Set<SubjectFocus>(
  VALID_SUBJECT_FOCUSES_LIST
);

export function isValidSubjectFocus(value: unknown): value is SubjectFocus {
  return typeof value === 'string' && VALID_SUBJECT_FOCUSES.has(value as SubjectFocus);
}

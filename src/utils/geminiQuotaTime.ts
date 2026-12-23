/**
 * Timezone-aware Google AI Studio daily quota window helpers (`America/Los_Angeles`, DST-aware)
 * and provider usage metadata normalization.
 *
 * Pure module: safe for both browser bundles and Node.js server.ts (zero Node-only imports).
 */

export const GEMINI_QUOTA_TIMEZONE = 'America/Los_Angeles';

export interface PacificQuotaWindowInfo {
  timezone: typeof GEMINI_QUOTA_TIMEZONE;
  /** Current quota day in YYYY-MM-DD formatted in America/Los_Angeles. */
  quotaDay: string;
  /** UTC epoch milliseconds of the next 00:00:00 midnight in America/Los_Angeles. */
  nextResetAt: number;
  /** Remaining milliseconds until the next Pacific midnight reset. */
  remainingMs: number;
  /** Human-readable countdown label (e.g., "14j 22m"). */
  remainingLabel: string;
}

export type TokenMetadataSource = 'provider' | 'estimated' | 'unknown';

export interface NormalizedTokenUsage {
  inputEstimated?: number;
  inputActual?: number;
  outputActual?: number;
  thinkingActual?: number;
  cachedInputActual?: number;
  totalActual?: number;
  metadataSource: TokenMetadataSource;
}

const pacificDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: GEMINI_QUOTA_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const pacificPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: GEMINI_QUOTA_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function getPacificParts(epochMs: number): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = pacificPartsFormatter.formatToParts(new Date(epochMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number.parseInt(part.value, 10);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour || 0;
  return {
    year: map.year || 1970,
    month: map.month || 1,
    day: map.day || 1,
    hour,
    minute: map.minute || 0,
    second: map.second || 0,
  };
}

/**
 * Returns the current Google Cloud / AI Studio quota date key (`YYYY-MM-DD`)
 * in `America/Los_Angeles`, accurately handling PST/PDT transitions.
 */
export function getPacificDateKey(nowMs = Date.now()): string {
  return pacificDateFormatter.format(new Date(nowMs));
}

/**
 * Computes the exact UTC epoch millisecond timestamp of the next `00:00:00` midnight
 * in `America/Los_Angeles`, safely handling DST spring-forward (23h day) and fall-back (25h day).
 */
export function getNextPacificResetTimestamp(nowMs = Date.now()): number {
  const cur = getPacificParts(nowMs);
  // Target calendar date = tomorrow in America/Los_Angeles (using UTC calendar arithmetic on Y-M-D).
  const tomorrowUtc = new Date(Date.UTC(cur.year, cur.month - 1, cur.day + 1, 0, 0, 0));
  const targetYear = tomorrowUtc.getUTCFullYear();
  const targetMonth = tomorrowUtc.getUTCMonth() + 1;
  const targetDay = tomorrowUtc.getUTCDate();
  const targetKey = `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;

  // Midnight Pacific is always UTC+7 (PDT) or UTC+8 (PST); search a safe 2-step fixed-point around 08:00 UTC.
  let candidate = Date.UTC(targetYear, targetMonth - 1, targetDay, 8, 0, 0);
  for (let iter = 0; iter < 4; iter++) {
    const p = getPacificParts(candidate);
    const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const targetAsUtc = Date.UTC(targetYear, targetMonth - 1, targetDay, 0, 0, 0);
    const diffMs = targetAsUtc - localAsUtc;
    if (diffMs === 0) break;
    candidate += diffMs;
  }

  // Safety guard: ensure candidate is strictly after nowMs and actually on targetKey in Pacific time.
  if (candidate <= nowMs || getPacificDateKey(candidate) !== targetKey) {
    // Fallback fine scan in 1-hour then 1-minute steps from nowMs (guaranteed <= 26 iterations).
    let scan = Math.floor(nowMs / 60_000) * 60_000 + 60_000;
    while (getPacificDateKey(scan) !== targetKey && scan - nowMs < 30 * 3600_000) {
      scan += 3600_000;
    }
    while (getPacificDateKey(scan - 60_000) === targetKey) {
      scan -= 60_000;
    }
    candidate = scan;
  }

  return candidate;
}

export function formatRemainingDuration(remainingMs: number, lang: 'id' | 'en' = 'id'): string {
  const safeMs = Math.max(0, remainingMs);
  const totalMinutes = Math.ceil(safeMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return `${minutes}m`;
  }
  return lang === 'id' ? `${hours}j ${minutes}m` : `${hours}h ${minutes}m`;
}

export function getPacificQuotaWindowInfo(
  nowMs = Date.now(),
  lang: 'id' | 'en' = 'id'
): PacificQuotaWindowInfo {
  const quotaDay = getPacificDateKey(nowMs);
  const nextResetAt = getNextPacificResetTimestamp(nowMs);
  const remainingMs = Math.max(0, nextResetAt - nowMs);
  return {
    timezone: GEMINI_QUOTA_TIMEZONE,
    quotaDay,
    nextResetAt,
    remainingMs,
    remainingLabel: formatRemainingDuration(remainingMs, lang),
  };
}

function toNonNegativeInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.round(value);
}

/**
 * Normalizes token usage metadata from:
 * - Gemini Interactions API (`total_input_tokens`, `total_output_tokens`, `total_thought_tokens`, `total_cached_tokens`, `total_tokens`)
 * - Gemini GenerateContent API (`promptTokenCount`, `candidatesTokenCount` / `responseTokenCount`, `thoughtsTokenCount`, `cachedContentTokenCount`, `totalTokenCount`)
 * - OpenAI-compatible API (`prompt_tokens`, `completion_tokens`, `total_tokens`, `completion_tokens_details.reasoning_tokens`, `prompt_tokens_details.cached_tokens`)
 * - Already-normalized `NormalizedTokenUsage`
 *
 * Never fabricates actual values when the provider omits usage metadata.
 */
export function extractNormalizedUsage(
  rawUsage: unknown,
  inputEstimated?: number
): NormalizedTokenUsage {
  const safeEstimated = toNonNegativeInt(inputEstimated);
  if (!rawUsage || typeof rawUsage !== 'object') {
    return {
      ...(safeEstimated !== undefined ? { inputEstimated: safeEstimated } : {}),
      metadataSource: safeEstimated !== undefined ? 'estimated' : 'unknown',
    };
  }

  const u = rawUsage as Record<string, unknown>;
  const completionDetails =
    u.completion_tokens_details && typeof u.completion_tokens_details === 'object'
      ? (u.completion_tokens_details as Record<string, unknown>)
      : undefined;
  const promptDetails =
    u.prompt_tokens_details && typeof u.prompt_tokens_details === 'object'
      ? (u.prompt_tokens_details as Record<string, unknown>)
      : undefined;

  const inputActual =
    toNonNegativeInt(u.inputActual) ??
    toNonNegativeInt(u.total_input_tokens) ??
    toNonNegativeInt(u.promptTokenCount) ??
    toNonNegativeInt(u.prompt_tokens);

  const outputActual =
    toNonNegativeInt(u.outputActual) ??
    toNonNegativeInt(u.total_output_tokens) ??
    toNonNegativeInt(u.candidatesTokenCount) ??
    toNonNegativeInt(u.responseTokenCount) ??
    toNonNegativeInt(u.completion_tokens);

  const thinkingActual =
    toNonNegativeInt(u.thinkingActual) ??
    toNonNegativeInt(u.total_thought_tokens) ??
    toNonNegativeInt(u.thoughtsTokenCount) ??
    toNonNegativeInt(completionDetails?.reasoning_tokens);

  const cachedInputActual =
    toNonNegativeInt(u.cachedInputActual) ??
    toNonNegativeInt(u.total_cached_tokens) ??
    toNonNegativeInt(u.cachedContentTokenCount) ??
    toNonNegativeInt(promptDetails?.cached_tokens);

  const explicitTotal =
    toNonNegativeInt(u.totalActual) ??
    toNonNegativeInt(u.total_tokens) ??
    toNonNegativeInt(u.totalTokenCount);

  const hasAnyProviderField =
    inputActual !== undefined ||
    outputActual !== undefined ||
    thinkingActual !== undefined ||
    cachedInputActual !== undefined ||
    explicitTotal !== undefined;

  const derivedTotal =
    explicitTotal ??
    (hasAnyProviderField
      ? (inputActual ?? 0) + (outputActual ?? 0) + (thinkingActual ?? 0)
      : undefined);

  if (!hasAnyProviderField) {
    return {
      ...(safeEstimated !== undefined ? { inputEstimated: safeEstimated } : {}),
      metadataSource: safeEstimated !== undefined ? 'estimated' : 'unknown',
    };
  }

  return {
    ...(safeEstimated !== undefined ? { inputEstimated: safeEstimated } : {}),
    ...(inputActual !== undefined ? { inputActual } : {}),
    ...(outputActual !== undefined ? { outputActual } : {}),
    ...(thinkingActual !== undefined ? { thinkingActual } : {}),
    ...(cachedInputActual !== undefined ? { cachedInputActual } : {}),
    ...(derivedTotal !== undefined ? { totalActual: derivedTotal } : {}),
    metadataSource: 'provider',
  };
}

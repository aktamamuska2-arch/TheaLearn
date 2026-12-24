import fs from 'fs';
import path from 'path';
import type { GeminiArtifactType, GeminiRequestTrace } from '../src/types.ts';
import {
  extractNormalizedUsage,
  getPacificDateKey,
  getPacificQuotaWindowInfo,
} from '../src/utils/geminiQuotaTime.ts';
import {
  GEMINI_MODEL_QUOTAS,
  normalizeGeminiCoreModel,
  normalizeProjectId,
} from '../src/utils/geminiSmartRouter.ts';

export interface LedgerBucketRecord {
  bucketKey: string;
  projectId: string;
  modelId: string;
  date: string;
  dispatchedCount: number;
  succeededCount: number;
  failedCount: number;
  abortedCount: number;
  uncertainCount: number;
  reservedCount: number;
  dailyExhausted: boolean;
  inputEstimated: number;
  inputActual: number;
  outputActual: number;
  thinkingActual: number;
  cachedInputActual: number;
  totalActual: number;
  lastUpdatedAt: number;
  recentDispatches: Array<{
    leaseId: string;
    at: number;
    inputEstimated: number;
    inputActual?: number;
    outputActual?: number;
    thinkingActual?: number;
    metadataSource: 'provider' | 'estimated' | 'unknown';
  }>;
  pendingLeases: Record<string, { at: number; inputEstimated: number; dispatched: boolean }>;
  cooldownUntil: number;
  lastError?: string;
}

export interface LedgerCapabilityRecord {
  projectId: string;
  modelId: string;
  available: boolean;
  supportsGenerateContent: boolean;
  disabledReason?: string;
  lastCheckedAt: number;
}

export interface PersistedQuotaLedger {
  version: 2;
  quotaDay: string;
  updatedAt: number;
  buckets: Record<string, LedgerBucketRecord>;
  capabilities: Record<string, LedgerCapabilityRecord>;
  traces: GeminiRequestTrace[];
}

const WINDOW_MS = 60_000;
const MAX_PERSISTED_TRACES = 300;
const PENDING_TTL_MS = 5 * 60_000;
const DEFAULT_LEDGER_FILE = path.join(process.cwd(), '.data', 'gemini-quota-ledger.json');

function sanitizeSecretFreeText(raw: string | undefined, maxLen = 180): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  return raw
    .replace(/(AQ\.|AIza|sk-|gsk_|coa_|ca_)[A-Za-z0-9._-]{6,}/gi, '[redacted]')
    .slice(0, maxLen);
}

function makeEmptyLedger(nowMs = Date.now()): PersistedQuotaLedger {
  return {
    version: 2,
    quotaDay: getPacificDateKey(nowMs),
    updatedAt: nowMs,
    buckets: {},
    capabilities: {},
    traces: [],
  };
}

/**
 * Atomic single-backend shared Gemini quota coordinator.
 *
 * Guarantees:
 * - In-process promise mutex serializes concurrent reservations across parallel HTTP requests/tabs.
 * - Atomic temp-file write + rename persists state cleanly across backend restarts.
 * - Corrupt/truncated JSON on disk recovers safely instead of crashing the server.
 * - Strictly excludes raw API keys/secrets from every persisted field.
 */
export class ServerQuotaLedger {
  private readonly filePath: string;
  private state: PersistedQuotaLedger;
  private queue: Promise<unknown> = Promise.resolve();
  private corruptRecoveryWarning?: string;

  constructor(filePath = DEFAULT_LEDGER_FILE) {
    this.filePath = filePath;
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedQuotaLedger {
    const nowMs = Date.now();
    try {
      if (!fs.existsSync(this.filePath)) {
        return makeEmptyLedger(nowMs);
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      if (!raw.trim()) {
        return makeEmptyLedger(nowMs);
      }
      const parsed = JSON.parse(raw) as Partial<PersistedQuotaLedger>;
      if (!parsed || typeof parsed !== 'object' || parsed.version !== 2) {
        return makeEmptyLedger(nowMs);
      }
      const ledger: PersistedQuotaLedger = {
        version: 2,
        quotaDay: typeof parsed.quotaDay === 'string' ? parsed.quotaDay : getPacificDateKey(nowMs),
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : nowMs,
        buckets: parsed.buckets && typeof parsed.buckets === 'object' ? parsed.buckets : {},
        capabilities:
          parsed.capabilities && typeof parsed.capabilities === 'object' ? parsed.capabilities : {},
        traces: Array.isArray(parsed.traces) ? parsed.traces.slice(-MAX_PERSISTED_TRACES) : [],
      };
      this.pruneForDay(ledger, nowMs);
      return ledger;
    } catch (err) {
      this.corruptRecoveryWarning =
        err instanceof Error ? `Recovered corrupt ledger: ${err.message}` : 'Recovered corrupt ledger.';
      return makeEmptyLedger(nowMs);
    }
  }

  private saveToDisk(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const serialized = JSON.stringify(this.state);
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  private withLock<T>(fn: () => T): Promise<T> {
    const run = this.queue.then(() => fn());
    this.queue = run.catch(() => undefined);
    return run;
  }

  private pruneForDay(ledger: PersistedQuotaLedger, nowMs: number): void {
    const today = getPacificDateKey(nowMs);
    const cutoff = nowMs - WINDOW_MS;
    if (ledger.quotaDay !== today) {
      ledger.quotaDay = today;
      ledger.buckets = {};
    }
    for (const [key, b] of Object.entries(ledger.buckets)) {
      if (b.date !== today) {
        delete ledger.buckets[key];
        continue;
      }
      b.recentDispatches = (b.recentDispatches || []).filter((d) => d.at > cutoff);
      for (const [leaseId, pend] of Object.entries(b.pendingLeases || {})) {
        if (pend.dispatched || nowMs - pend.at > PENDING_TTL_MS) {
          delete b.pendingLeases[leaseId];
        }
      }
    }
  }

  private getOrCreateBucket(bucketKey: string, projectId: string, modelId: string, nowMs: number): LedgerBucketRecord {
    const today = getPacificDateKey(nowMs);
    let rec = this.state.buckets[bucketKey];
    if (!rec || rec.date !== today) {
      rec = {
        bucketKey,
        projectId,
        modelId,
        date: today,
        dispatchedCount: 0,
        succeededCount: 0,
        failedCount: 0,
        abortedCount: 0,
        uncertainCount: 0,
        reservedCount: 0,
        dailyExhausted: false,
        inputEstimated: 0,
        inputActual: 0,
        outputActual: 0,
        thinkingActual: 0,
        cachedInputActual: 0,
        totalActual: 0,
        lastUpdatedAt: nowMs,
        recentDispatches: [],
        pendingLeases: {},
        cooldownUntil: 0,
      };
      this.state.buckets[bucketKey] = rec;
    }
    return rec;
  }

  private normalizeIdentity(
    rawProjectId: unknown,
    rawModelId: unknown,
    rawSlotIndex?: unknown
  ): {
    bucketKey: string;
    projectId: string;
    modelId: string;
  } | null {
    const modelRaw = typeof rawModelId === 'string' ? rawModelId.trim().replace(/^models\//i, '').toLowerCase() : '';
    if (!modelRaw || modelRaw.length > 80) return null;
    const modelId = normalizeGeminiCoreModel(modelRaw) || modelRaw;
    const explicitProject = normalizeProjectId(typeof rawProjectId === 'string' ? rawProjectId : '');
    const safeProject =
      explicitProject ||
      (typeof rawSlotIndex === 'number' && Number.isFinite(rawSlotIndex) && rawSlotIndex > 0
        ? `unassigned-slot-${Math.floor(rawSlotIndex)}`
        : 'unassigned');
    // Authoritative server-derived bucket key: never trust a client-supplied raw bucketKey
    const bucketKey = explicitProject
      ? `project:${safeProject}::${modelId}`
      : `unassigned:${safeProject}::${modelId}`;
    return { bucketKey, projectId: safeProject, modelId };
  }

  async getState(nowMs = Date.now()) {
    return this.withLock(() => {
      this.pruneForDay(this.state, nowMs);
      return {
        version: this.state.version,
        quotaWindow: getPacificQuotaWindowInfo(nowMs),
        updatedAt: this.state.updatedAt,
        corruptRecoveryWarning: this.corruptRecoveryWarning,
        buckets: this.state.buckets,
        capabilities: this.state.capabilities,
        traces: this.state.traces.slice(-100),
      };
    });
  }

  async reserve(input: {
    bucketKey?: string;
    projectId: string;
    modelId: string;
    slotIndex?: number;
    leaseId?: string;
    inputEstimated?: number;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      this.pruneForDay(this.state, nowMs);
      const id = this.normalizeIdentity(input.projectId, input.modelId, input.slotIndex);
      if (!id) {
        return { ok: false as const, reason: 'invalid_identity' as const, retryAfterMs: 0 };
      }
      const core = normalizeGeminiCoreModel(id.modelId);
      const spec = core ? GEMINI_MODEL_QUOTAS[core] : null;
      const bucket = this.getOrCreateBucket(id.bucketKey, id.projectId, id.modelId, nowMs);
      const safeInput = Math.max(1, Math.round(Number(input.inputEstimated) || 1));
      const leaseId =
        typeof input.leaseId === 'string' && input.leaseId.trim()
          ? input.leaseId.trim().slice(0, 80)
          : `srv_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

      if (bucket.dailyExhausted || (spec && bucket.dispatchedCount >= spec.rpd)) {
        const win = getPacificQuotaWindowInfo(nowMs);
        return { ok: false as const, reason: 'daily_exhausted' as const, retryAfterMs: win.remainingMs };
      }
      if (bucket.cooldownUntil > nowMs) {
        return {
          ok: false as const,
          reason: 'open' as const,
          retryAfterMs: bucket.cooldownUntil - nowMs,
        };
      }

      const pendingValues = Object.values(bucket.pendingLeases).filter((p) => !p.dispatched);
      const effectiveRpm = bucket.recentDispatches.length + pendingValues.length;
      const recentTokens = bucket.recentDispatches.reduce(
        (sum, d) => sum + (d.metadataSource === 'provider' ? d.inputActual ?? d.inputEstimated : d.inputEstimated),
        0
      );
      const pendingTokens = pendingValues.reduce((sum, p) => sum + p.inputEstimated, 0);

      if (spec && effectiveRpm >= spec.rpm) {
        const oldest = bucket.recentDispatches[0]?.at ?? nowMs;
        return {
          ok: false as const,
          reason: 'rpm_limit' as const,
          retryAfterMs: Math.max(1000, oldest + WINDOW_MS - nowMs),
        };
      }
      if (spec && recentTokens + pendingTokens + safeInput > spec.tpm && recentTokens + pendingTokens > 0) {
        const oldest = bucket.recentDispatches[0]?.at ?? nowMs;
        return {
          ok: false as const,
          reason: 'tpm_limit' as const,
          retryAfterMs: Math.max(1000, oldest + WINDOW_MS - nowMs),
        };
      }

      bucket.reservedCount += 1;
      bucket.pendingLeases[leaseId] = { at: nowMs, inputEstimated: safeInput, dispatched: false };
      bucket.lastUpdatedAt = nowMs;
      this.state.updatedAt = nowMs;
      this.saveToDisk();

      return { ok: true as const, leaseId, bucketKey: id.bucketKey, quotaDay: this.state.quotaDay };
    });
  }

  async dispatch(input: {
    bucketKey?: string;
    projectId: string;
    modelId: string;
    slotIndex?: number;
    leaseId: string;
    inputEstimated?: number;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      this.pruneForDay(this.state, nowMs);
      const id = this.normalizeIdentity(input.projectId, input.modelId, input.slotIndex);
      if (!id) return { ok: false as const };
      const bucket = this.getOrCreateBucket(id.bucketKey, id.projectId, id.modelId, nowMs);
      const leaseId = String(input.leaseId || '').slice(0, 80);
      const pend = bucket.pendingLeases[leaseId];
      const safeInput = Math.max(1, Math.round(Number(input.inputEstimated) || pend?.inputEstimated || 1));

      if (pend?.dispatched) {
        return { ok: true as const, duplicate: true };
      }
      delete bucket.pendingLeases[leaseId];
      bucket.dispatchedCount += 1;
      bucket.inputEstimated += safeInput;
      bucket.recentDispatches.push({
        leaseId,
        at: nowMs,
        inputEstimated: safeInput,
        metadataSource: 'estimated',
      });
      bucket.lastUpdatedAt = nowMs;
      this.state.updatedAt = nowMs;
      this.saveToDisk();
      return { ok: true as const, dispatchedCount: bucket.dispatchedCount };
    });
  }

  async settle(input: {
    bucketKey?: string;
    projectId: string;
    modelId: string;
    slotIndex?: number;
    leaseId: string;
    outcome: 'success' | 'failed' | 'aborted_before_dispatch' | 'aborted_after_dispatch' | 'uncertain';
    usage?: unknown;
    inputEstimated?: number;
    cooldownMs?: number;
    dailyExhausted?: boolean;
    errorMsg?: string;
    trace?: Partial<GeminiRequestTrace>;
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      this.pruneForDay(this.state, nowMs);
      const id = this.normalizeIdentity(input.projectId, input.modelId, input.slotIndex);
      if (!id) return { ok: false as const };
      const bucket = this.getOrCreateBucket(id.bucketKey, id.projectId, id.modelId, nowMs);
      const leaseId = String(input.leaseId || '').slice(0, 80);
      const pend = bucket.pendingLeases[leaseId];

      if (input.outcome === 'aborted_before_dispatch') {
        delete bucket.pendingLeases[leaseId];
        bucket.abortedCount += 1;
      } else {
        if (pend && !pend.dispatched) {
          bucket.dispatchedCount += 1;
          bucket.inputEstimated += Math.max(1, pend.inputEstimated);
          bucket.recentDispatches.push({
            leaseId,
            at: nowMs,
            inputEstimated: pend.inputEstimated,
            metadataSource: 'estimated',
          });
        }
        delete bucket.pendingLeases[leaseId];

        if (input.outcome === 'success') {
          bucket.succeededCount += 1;
          bucket.cooldownUntil = 0;
          bucket.lastError = undefined;
        } else if (input.outcome === 'failed') {
          bucket.failedCount += 1;
          bucket.lastError = sanitizeSecretFreeText(input.errorMsg);
        } else if (input.outcome === 'aborted_after_dispatch') {
          bucket.abortedCount += 1;
        } else if (input.outcome === 'uncertain') {
          bucket.uncertainCount += 1;
          bucket.lastError = sanitizeSecretFreeText(input.errorMsg || 'timeout_after_dispatch');
        }

        if (input.dailyExhausted) {
          bucket.dailyExhausted = true;
        }
        if (typeof input.cooldownMs === 'number' && Number.isFinite(input.cooldownMs) && input.cooldownMs > 0) {
          bucket.cooldownUntil = Math.max(bucket.cooldownUntil, nowMs + Math.min(300_000, Math.round(input.cooldownMs)));
        }

        if (input.usage !== undefined) {
          const norm = extractNormalizedUsage(input.usage, input.inputEstimated);
          if (norm.metadataSource === 'provider') {
            bucket.inputActual += norm.inputActual ?? 0;
            bucket.outputActual += norm.outputActual ?? 0;
            bucket.thinkingActual += norm.thinkingActual ?? 0;
            bucket.cachedInputActual += norm.cachedInputActual ?? 0;
            bucket.totalActual += norm.totalActual ?? 0;
            const target = bucket.recentDispatches.find((d) => d.leaseId === leaseId);
            if (target) {
              target.inputActual = norm.inputActual;
              target.outputActual = norm.outputActual;
              target.thinkingActual = norm.thinkingActual;
              target.metadataSource = 'provider';
            }
          }
        }
      }

      if (input.trace && typeof input.trace === 'object') {
        const normUsage = extractNormalizedUsage(input.usage ?? input.trace.tokenUsage, input.inputEstimated ?? input.trace.tokenUsage?.inputEstimated);
        const safeArtifact: GeminiArtifactType =
          input.trace.artifactType === 'knowledge_graph' ||
          input.trace.artifactType === 'study_guide' ||
          input.trace.artifactType === 'audit' ||
          input.trace.artifactType === 'repair'
            ? input.trace.artifactType
            : 'other';
        this.state.traces.push({
          operationId: String(input.trace.operationId || 'op_default').slice(0, 80),
          requestId: String(input.trace.requestId || leaseId).slice(0, 80),
          artifactType: safeArtifact,
          projectId: id.projectId,
          slotIndex: typeof input.trace.slotIndex === 'number' ? input.trace.slotIndex : undefined,
          modelId: id.modelId,
          attemptNumber: Math.max(1, Math.floor(input.trace.attemptNumber || 1)),
          startedAt: typeof input.trace.startedAt === 'number' ? input.trace.startedAt : nowMs,
          latencyMs: Math.max(0, Math.round(input.trace.latencyMs || 0)),
          status:
            input.outcome === 'aborted_before_dispatch' || input.outcome === 'aborted_after_dispatch'
              ? 'aborted'
              : input.outcome,
          tokenUsage: normUsage,
          retryReason: sanitizeSecretFreeText(input.trace.retryReason, 140),
          httpStatus: typeof input.trace.httpStatus === 'number' ? input.trace.httpStatus : undefined,
        });
        if (this.state.traces.length > MAX_PERSISTED_TRACES) {
          this.state.traces.splice(0, this.state.traces.length - MAX_PERSISTED_TRACES);
        }
      }

      bucket.lastUpdatedAt = nowMs;
      this.state.updatedAt = nowMs;
      this.saveToDisk();
      return { ok: true as const };
    });
  }

  async updateCapabilities(input: {
    projectId: string;
    availableModels: string[];
    nowMs?: number;
  }) {
    return this.withLock(() => {
      const nowMs = input.nowMs ?? Date.now();
      const projectId = normalizeProjectId(input.projectId) || 'unassigned';
      const set = new Set(
        (input.availableModels || [])
          .filter((m): m is string => typeof m === 'string')
          .map((m) => m.trim().replace(/^models\//i, '').toLowerCase())
          .filter(Boolean)
      );
      for (const modelId of Object.keys(GEMINI_MODEL_QUOTAS)) {
        const available = set.size === 0 || set.has(modelId);
        this.state.capabilities[`${projectId}::${modelId}`] = {
          projectId,
          modelId,
          available,
          supportsGenerateContent: available,
          disabledReason: available ? undefined : 'Model tidak tersedia di daftar project.',
          lastCheckedAt: nowMs,
        };
      }
      this.state.updatedAt = nowMs;
      this.saveToDisk();
      return { ok: true as const, projectId };
    });
  }

  async reset(nowMs = Date.now()) {
    return this.withLock(() => {
      this.state = makeEmptyLedger(nowMs);
      this.corruptRecoveryWarning = undefined;
      this.saveToDisk();
      return { ok: true as const, quotaWindow: getPacificQuotaWindowInfo(nowMs) };
    });
  }
}

export const sharedServerQuotaLedger = new ServerQuotaLedger();

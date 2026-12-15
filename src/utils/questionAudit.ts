import {
  ArbitratorDecision,
  CriticVerdict,
  MatchingPair,
  OverallAuditStatus,
  QuestionAuditSummary,
  QuestionItem,
  QuestionType,
} from '../types';
import { parseJsonResilient } from './jsonResilient';
import { shuffleStringArrayDeterministic } from './questionHelpers';
import { isAbortError } from './abort';

export interface SubstanceCriticPayload {
  index: number;
  questionType: QuestionType | string;
  question: string;
  options: string[];
  expectedSelectCount?: number;
  matchingLeftItems?: Array<{ id: string; left: string }>;
  matchingRightOptions?: string[];
  dragDropConfig?: {
    slots: Array<{ id: string; prompt: string }>;
    tokens: Array<{ id: string; text: string }>;
  };
  shortAnswerConfig?: {
    unit?: string;
    placeholder?: string;
    caseSensitive?: boolean;
    numericTolerance?: number;
    numericTolerancePercent?: number;
    requireUnit?: boolean;
  };
  matrixConfig?: {
    columns: [string, string];
    rows: Array<{ id: string; statement: string }>;
  };
  rewriteConfig?: {
    direction: 'active_to_passive' | 'passive_to_active';
    sourceSentence: string;
    targetTense: string;
    allowOptionalByAgent?: boolean;
  };
  errorCorrectionConfig?: {
    sentenceSegments: Array<{ id: string; text: string }>;
    cueWords?: string[];
  };
  chemistryVisualKind?: string;
  chemistryVisualContext?: Record<string, unknown>;
  visualGraphContext?: Record<string, unknown>;
  calculus3DContext?: Record<string, unknown>;
  readingPassage?: string;
  cueWords?: string[];
  extraConfig?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERNS = [
  /^correct/i,
  /^acceptedanswers?$/i,
  /^expected/i,
  /^answer/i,
  /^solution/i,
  /^iserror$/i,
  /^correction$/i,
  /^rubric/i,
  /^reasoningscratchpad$/i,
  /^verificationderivation$/i,
  /^readingevidence$/i,
  /^optionmisconceptions$/i,
  /^proceduralsteps$/i,
  /^explanationbullets$/i,
  /^limitingSpecies$/i,
  /^reactedMoles$/i,
  /^remainingMoles$/i,
  /^totalDeltaH$/i,
  /^adjustedDeltaH$/i,
  /^deltaH$/i,
  /^order[AB]$/i,
  /^kValue$/i,
  /^kUnit$/i,
  /^geometryName$/i,
  /^axeNotation$/i,
  /^hybridization$/i,
  /^bondAngle$/i,
  /^polarity$/i,
  /^imf$/i,
  /^bondPairs$/i,
  /^lonePairs$/i,
];

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((re) => re.test(key));
}

/**
 * Recursively strips any key/answer metadata from arbitrary nested objects or arrays.
 * Protects against leaks in unknown or future question configurations.
 */
export function stripAnswerLeakFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripAnswerLeakFields(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(k)) continue;
      out[k] = stripAnswerLeakFields(v);
    }
    return out as T;
  }
  return value;
}

function deterministicShuffleObjects<T>(items: T[], seed: string): T[] {
  const arr = [...items];
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let i = arr.length - 1; i > 0; i--) {
    hash = Math.imul(hash ^ (i + 1), 16777619) >>> 0;
    const j = hash % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sanitizeChemistryVisualContext(
  visual: QuestionItem['chemistryVisual']
): Record<string, unknown> | undefined {
  if (!visual) return undefined;
  switch (visual.kind) {
    case 'vsepr':
      return {
        kind: visual.kind,
        formula: visual.formula,
        centralAtom: visual.centralAtom,
        outerAtom: visual.outerAtom,
      };
    case 'mbs_table':
      return {
        kind: visual.kind,
        equation: visual.equation,
        species: visual.species,
        coefficients: visual.coefficients,
        initialMoles: visual.initialMoles,
        unitLabel: visual.unitLabel,
      };
    case 'thermo_diagram':
      return {
        kind: visual.kind,
        reactionLabel: visual.reactionLabel,
        eReactant: visual.eReactant,
        eProduct: visual.eProduct,
        eaPeak: visual.eaPeak,
      };
    case 'hess_steps':
      return {
        kind: visual.kind,
        targetEquation: visual.targetEquation,
        steps: visual.steps.map((s) => ({
          equation: s.equation,
          originalDeltaH: s.originalDeltaH,
        })),
      };
    case 'kinetics_table':
      return {
        kind: visual.kind,
        equation: visual.equation,
        labelA: visual.labelA,
        labelB: visual.labelB,
        experiments: visual.experiments,
      };
    case 'maxwell_boltzmann':
      return {
        kind: visual.kind,
        title: visual.title,
        temperatureK: visual.temperatureK,
        eaKj: visual.eaKj,
        catalystEaKj: visual.catalystEaKj,
      };
    case 'lab_beakers':
      return {
        kind: visual.kind,
        title: visual.title,
        trials: visual.trials,
      };
    default:
      return stripAnswerLeakFields(visual as Record<string, unknown>);
  }
}

const KNOWN_QUESTION_TOP_KEYS = new Set<string>([
  'id',
  'questionType',
  'question',
  'options',
  'correctIndex',
  'correctIndices',
  'expectedSelectCount',
  'matchingPairs',
  'matchingRightOptions',
  'dragDropConfig',
  'shortAnswerConfig',
  'matrixConfig',
  'rewriteConfig',
  'solutionSteps',
  'explanationBullets',
  'glossaryTerms',
  'difficultyLikert',
  'activeIndicators',
  'visualGraph',
  'calculus3D',
  'matrixVisual',
  'subjectFocus',
  'chemistryTopic',
  'chemistryVisual',
  'englishSkill',
  'englishVisual',
  'cueWords',
  'isTrapQuestion',
  'readingSkillTag',
  'readingPassage',
  'readingEvidence',
  'errorCorrectionConfig',
  'proceduralSteps',
  'misconceptionTags',
  'optionMisconceptions',
  'coarenaRequestId',
  'generatedBySlot',
  'modelId',
  'userAnswerIndex',
  'userSelectedIndices',
  'userMatchingAnswers',
  'userDragDropAnswers',
  'userShortAnswer',
  'userMatrixAnswers',
  'userRewriteAnswer',
  'rewriteEvaluation',
  'userIsCorrect',
  'userRating',
  'userFlag',
  'answeredAt',
  'isRemedial',
  'remedialOfId',
  'coveredChecklistIds',
  'coveredChecklistLabels',
  'sourceMaterialId',
  'sourcePageNumber',
  'sourceExcerpt',
  'isLocalFallback',
  'reasoningScratchpad',
  'modelThinking',
  'verificationDerivation',
  'auditSummary',
]);

/**
 * Sanitizes a QuestionItem for blind evaluation by the Substance Critic.
 * Preserves all context needed for independent solving while stripping
 * every answer key across all supported and future question types.
 */
export function sanitizeQuestionForSubstanceCritic(
  q: QuestionItem,
  index: number
): SubstanceCriticPayload {
  const qType: QuestionType | string = q.questionType || 'single_choice';

  const base: SubstanceCriticPayload = {
    index,
    questionType: qType,
    question: q.question,
    options: Array.isArray(q.options) ? [...q.options] : [],
  };

  if (q.chemistryVisual?.kind) {
    base.chemistryVisualKind = q.chemistryVisual.kind;
    base.chemistryVisualContext = sanitizeChemistryVisualContext(q.chemistryVisual);
  }

  if (q.visualGraph) {
    base.visualGraphContext = stripAnswerLeakFields(
      q.visualGraph as unknown as Record<string, unknown>
    );
  }

  if (q.calculus3D) {
    base.calculus3DContext = stripAnswerLeakFields(
      q.calculus3D as unknown as Record<string, unknown>
    );
  }

  if (q.readingPassage?.paragraphs?.length) {
    base.readingPassage = q.readingPassage.paragraphs.map((p) => p.text).join('\n');
  }

  if (Array.isArray(q.cueWords) && q.cueWords.length > 0) {
    base.cueWords = [...q.cueWords];
  }

  switch (qType) {
    case 'single_choice':
      break;

    case 'multiple_choice':
      if (typeof q.expectedSelectCount === 'number') {
        base.expectedSelectCount = q.expectedSelectCount;
      } else if (Array.isArray(q.correctIndices) && q.correctIndices.length > 0) {
        base.expectedSelectCount = q.correctIndices.length;
      }
      break;

    case 'matching':
      if (Array.isArray(q.matchingPairs) && q.matchingPairs.length > 0) {
        base.matchingLeftItems = q.matchingPairs.map((p) => ({
          id: p.id,
          left: p.left,
        }));
        const rawRight =
          Array.isArray(q.matchingRightOptions) && q.matchingRightOptions.length > 0
            ? [...q.matchingRightOptions]
            : q.matchingPairs.map((p) => p.right);
        base.matchingRightOptions = shuffleStringArrayDeterministic(
          rawRight,
          `${q.id || index}-substance-matching`
        );
      }
      break;

    case 'drag_drop':
      if (q.dragDropConfig) {
        base.dragDropConfig = {
          slots: (q.dragDropConfig.slots || []).map((s) => ({
            id: s.id,
            prompt: s.prompt,
          })),
          tokens: deterministicShuffleObjects(
            (q.dragDropConfig.tokens || []).map((t) => ({
              id: t.id,
              text: t.text,
            })),
            `${q.id || index}-substance-dd`
          ),
        };
      }
      break;

    case 'short_answer':
      if (q.shortAnswerConfig) {
        base.shortAnswerConfig = {
          unit: q.shortAnswerConfig.unit,
          placeholder: q.shortAnswerConfig.placeholder,
          caseSensitive: q.shortAnswerConfig.caseSensitive,
          numericTolerance: q.shortAnswerConfig.numericTolerance,
          numericTolerancePercent: q.shortAnswerConfig.numericTolerancePercent,
          requireUnit: q.shortAnswerConfig.requireUnit,
        };
      }
      break;

    case 'categorical_matrix':
      if (q.matrixConfig) {
        base.matrixConfig = {
          columns: [...q.matrixConfig.columns] as [string, string],
          rows: (q.matrixConfig.rows || []).map((r) => ({
            id: r.id,
            statement: r.statement,
          })),
        };
      }
      break;

    case 'active_passive_rewrite':
      if (q.rewriteConfig) {
        base.rewriteConfig = {
          direction: q.rewriteConfig.direction,
          sourceSentence: q.rewriteConfig.sourceSentence,
          targetTense: q.rewriteConfig.targetTense,
          allowOptionalByAgent: q.rewriteConfig.allowOptionalByAgent,
        };
      }
      break;

    default: {
      // Forward-compatible handling for any future questionType added later
      if (q.matchingPairs?.length) {
        base.matchingLeftItems = q.matchingPairs.map((p) => ({ id: p.id, left: p.left }));
        base.matchingRightOptions = shuffleStringArrayDeterministic(
          q.matchingPairs.map((p) => p.right),
          `${q.id || index}-future-matching`
        );
      }
      if (q.dragDropConfig) {
        base.dragDropConfig = {
          slots: (q.dragDropConfig.slots || []).map((s) => ({ id: s.id, prompt: s.prompt })),
          tokens: deterministicShuffleObjects(
            (q.dragDropConfig.tokens || []).map((t) => ({ id: t.id, text: t.text })),
            `${q.id || index}-future-dd`
          ),
        };
      }
      if (q.shortAnswerConfig) {
        base.shortAnswerConfig = stripAnswerLeakFields({
          ...q.shortAnswerConfig,
          acceptedAnswers: undefined,
        });
      }
      if (q.matrixConfig) {
        base.matrixConfig = {
          columns: [...q.matrixConfig.columns] as [string, string],
          rows: (q.matrixConfig.rows || []).map((r) => ({ id: r.id, statement: r.statement })),
        };
      }
      if (q.rewriteConfig) {
        base.rewriteConfig = {
          direction: q.rewriteConfig.direction,
          sourceSentence: q.rewriteConfig.sourceSentence,
          targetTense: q.rewriteConfig.targetTense,
          allowOptionalByAgent: q.rewriteConfig.allowOptionalByAgent,
        };
      }
      break;
    }
  }

  if (q.errorCorrectionConfig?.sentenceSegments?.length) {
    base.errorCorrectionConfig = {
      sentenceSegments: q.errorCorrectionConfig.sentenceSegments.map((seg) => ({
        id: seg.id,
        text: seg.text,
      })),
      cueWords: q.errorCorrectionConfig.cueWords ? [...q.errorCorrectionConfig.cueWords] : undefined,
    };
  }

  // Capture any unknown extension properties safely stripped of answer fields
  const extraEntries: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(q as unknown as Record<string, unknown>)) {
    if (KNOWN_QUESTION_TOP_KEYS.has(k) || isSensitiveKey(k) || v === undefined) continue;
    extraEntries[k] = stripAnswerLeakFields(v);
  }
  if (Object.keys(extraEntries).length > 0) {
    base.extraConfig = extraEntries;
  }

  return base;
}

export interface SubstanceFinding {
  index: number;
  verdict: CriticVerdict;
  blindCorrectIndex?: number;
  defensibleDistractors?: number[];
  reason: string;
}

export interface PsychometricFinding {
  index: number;
  verdict: CriticVerdict;
  bloomMatch?: boolean;
  distractorQuality?: 'strong' | 'weak';
  reason: string;
}

export interface EditorialFinding {
  index: number;
  verdict: CriticVerdict;
  polishedQuestion?: string;
  polishedOptions?: string[];
  reason: string;
}

export interface ArbitratorDecisionItem {
  index: number;
  decision: 'approve' | 'reconcile' | 'reject';
  question?: string;
  options?: string[];
  correctIndex?: number;
  correctIndices?: number[];
  shortAnswerAcceptedAnswers?: string[];
  matrixCorrectColumnIndices?: Array<{ rowId: string; correctColumnIndex: 0 | 1 }>;
  matchingPairs?: MatchingPair[];
  solutionSteps?: string[];
  explanationBullets?: string[];
  arbitratorNote?: string;
}

const VALID_CRITIC_VERDICTS = new Set<CriticVerdict>(['pass', 'revise', 'reject']);

export function parseStrictCriticFindings<
  T extends { index: number; verdict: CriticVerdict; reason: string }
>(
  rawContent: string,
  candidateCount: number,
  criticLabelId: string,
  allowedVerdicts: ReadonlyArray<CriticVerdict> = ['pass', 'revise', 'reject']
): {
  findingsByIndex: Map<number, T>;
  parseError?: string;
} {
  const findingsByIndex = new Map<number, T>();
  const allowedSet = new Set<CriticVerdict>(
    allowedVerdicts.filter((v) => VALID_CRITIC_VERDICTS.has(v))
  );

  let parsed: { findings?: unknown[] } | null = null;
  try {
    parsed = parseJsonResilient<{ findings?: unknown[] }>(rawContent);
  } catch {
    parsed = null;
  }

  if (!parsed || !Array.isArray(parsed.findings)) {
    return {
      findingsByIndex,
      parseError: `${criticLabelId}: Output JSON tidak valid atau tidak memuat array "findings".`,
    };
  }

  for (const rawItem of parsed.findings) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    const idx = item.index;
    const verdict = item.verdict;
    if (
      typeof idx !== 'number' ||
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= candidateCount
    ) {
      continue;
    }
    if (typeof verdict !== 'string' || !allowedSet.has(verdict as CriticVerdict)) {
      // Fail-closed: never coerce missing or invalid verdicts to 'pass'
      findingsByIndex.set(idx, {
        ...item,
        index: idx,
        verdict: 'unverified',
        reason:
          typeof item.reason === 'string' && item.reason.trim()
            ? item.reason.trim()
            : `${criticLabelId}: Verdict tidak valid ("${String(verdict)}").`,
      } as T);
      continue;
    }
    if (!findingsByIndex.has(idx)) {
      findingsByIndex.set(idx, {
        ...item,
        index: idx,
        verdict: verdict as CriticVerdict,
        reason: typeof item.reason === 'string' ? item.reason.trim() : '',
      } as T);
    }
  }

  return { findingsByIndex };
}

export function parseStrictArbitratorDecisions(
  rawContent: string,
  disputedCount: number
): {
  decisionsByIndex: Map<number, ArbitratorDecisionItem>;
  parseError?: string;
} {
  const decisionsByIndex = new Map<number, ArbitratorDecisionItem>();
  let parsed: { decisions?: unknown[] } | null = null;
  try {
    parsed = parseJsonResilient<{ decisions?: unknown[] }>(rawContent);
  } catch {
    parsed = null;
  }

  if (!parsed || !Array.isArray(parsed.decisions)) {
    return {
      decisionsByIndex,
      parseError: 'Arbitrator: Output JSON tidak valid atau tidak memuat array "decisions".',
    };
  }

  for (const rawItem of parsed.decisions) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    const idx = item.index;
    const dec = item.decision;
    if (
      typeof idx !== 'number' ||
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= disputedCount
    ) {
      continue;
    }
    if (dec !== 'approve' && dec !== 'reconcile' && dec !== 'reject') {
      continue;
    }
    if (!decisionsByIndex.has(idx)) {
      decisionsByIndex.set(idx, {
        ...(item as unknown as ArbitratorDecisionItem),
        index: idx,
        decision: dec,
      });
    }
  }

  return { decisionsByIndex };
}

/**
 * Computes fail-closed overall audit status from a QuestionAuditSummary.
 * Never returns 'pass' unless ALL 3 required critics explicitly passed/reconciled
 * and the Arbitrator status is verified (not_required / approved / reconciled).
 */
export function computeOverallAuditStatus(
  summary?: QuestionAuditSummary | null
): OverallAuditStatus {
  if (!summary) return 'unverified';

  const verdicts: Array<CriticVerdict | undefined> = [
    summary.substanceVerdict,
    summary.psychometricVerdict,
    summary.editorialVerdict,
  ];

  const arb = summary.arbitratorDecision;
  if (arb === 'rejected') return 'rejected';
  if (arb === 'unverified' || arb === 'rebuilt' || !arb) return 'unverified';

  // All 3 required critics MUST have valid non-unverified verdicts
  if (verdicts.some((v) => !v || v === 'unverified')) {
    return 'unverified';
  }

  // If any critic flagged 'reject', only explicit arbitrator 'approved' or 'reconciled' could resolve it;
  // 'not_required' cannot pass a rejected item.
  if (verdicts.includes('reject') && arb === 'not_required') {
    return 'rejected';
  }

  // If any critic flagged 'revise', 'not_required' is invalid — Arbitrator had to approve/reconcile.
  if (verdicts.includes('revise') && arb === 'not_required') {
    return 'unverified';
  }

  // If Arbitrator modified a question/key and post-reconcile blind verification ran,
  // a failed/unverified/rejected post-check MUST fail-closed to 'unverified'.
  if (
    summary.reconciledPostCheckVerdict &&
    summary.reconciledPostCheckVerdict !== 'pass'
  ) {
    return 'unverified';
  }

  if (arb === 'not_required' || arb === 'approved' || arb === 'reconciled') {
    return 'pass';
  }

  return 'unverified';
}

export function normalizeAuditSummary(
  summary?: QuestionAuditSummary | null
): QuestionAuditSummary | undefined {
  if (!summary) return undefined;
  const normalized: QuestionAuditSummary = {
    ...summary,
    substanceVerdict: summary.substanceVerdict || 'unverified',
    psychometricVerdict: summary.psychometricVerdict || 'unverified',
    editorialVerdict: summary.editorialVerdict || 'unverified',
    arbitratorDecision: summary.arbitratorDecision || 'unverified',
  };
  normalized.overallStatus = computeOverallAuditStatus(normalized);
  return normalized;
}

export function isQuestionAuditPassed(q: QuestionItem): boolean {
  if (q.isLocalFallback) return false;
  return computeOverallAuditStatus(q.auditSummary) === 'pass';
}

export interface AgentInvokeResponse {
  content: string;
  usedSlotIndex: number;
  modelId: string;
  latencyMs?: number;
}

export interface MultiAgentAuditDependencies {
  candidates: QuestionItem[];
  substanceSlot: number;
  psychometricSlot: number;
  editorialSlot: number;
  arbitratorSlot: number;
  arbitratorModelId: string;
  materialSummary?: string;
  lintWarningsByQId?: Map<string, string[]>;
  sanitizeStemFn?: (q: QuestionItem, polishedStem: string) => string;
  sanitizeQuestionFn?: (q: QuestionItem) => QuestionItem;
  invokeSubstanceCritic: (
    payload: SubstanceCriticPayload[]
  ) => Promise<AgentInvokeResponse>;
  invokePostReconcileCheck?: (
    payload: SubstanceCriticPayload[]
  ) => Promise<AgentInvokeResponse>;
  invokePsychometricCritic: (
    payload: Array<Record<string, unknown>>
  ) => Promise<AgentInvokeResponse>;
  invokeEditorialCritic: (
    payload: Array<Record<string, unknown>>
  ) => Promise<AgentInvokeResponse>;
  buildHumanPreviewFn: (q: QuestionItem) => string;
  invokeArbitrator: (
    payload: Array<Record<string, unknown>>
  ) => Promise<AgentInvokeResponse>;
  onSubstanceDone?: (info: {
    usedSlotIndex: number;
    modelId: string;
    latencyMs?: number;
    passCount: number;
    reviseCount: number;
    rejectCount: number;
    unverifiedCount: number;
    notes: string[];
  }) => void;
  onPsychometricDone?: (info: {
    usedSlotIndex: number;
    modelId: string;
    latencyMs?: number;
    passCount: number;
    reviseCount: number;
    rejectCount: number;
    unverifiedCount: number;
    notes: string[];
  }) => void;
  onEditorialDone?: (info: {
    usedSlotIndex: number;
    modelId: string;
    latencyMs?: number;
    passCount: number;
    reviseCount: number;
    rejectCount: number;
    unverifiedCount: number;
    notes: string[];
  }) => void;
  onArbitratorDone?: (info: {
    usedSlotIndex: number;
    modelId: string;
    latencyMs?: number;
    decisionSummaryVerdict: CriticVerdict;
    notRequiredCount: number;
    approvedCount: number;
    reconciledCount: number;
    rejectedCount: number;
    unverifiedCount: number;
    rejectedReasons: string[];
  }) => void;
  onPostReconcileDone?: (info: {
    usedSlotIndex: number;
    modelId: string;
    latencyMs?: number;
    checkedCount: number;
    passedCount: number;
    failedCount: number;
    notes: string[];
  }) => void;
  onRecordAgentQuality?: (entry: {
    slotIndex: number;
    modelId: string;
    outcome: 'pass' | 'revise' | 'reject';
  }) => void;
}

export interface MultiAgentAuditResult {
  auditedQuestions: QuestionItem[];
  rejectedQuestions: QuestionItem[];
  rejectedReasons: string[];
}

/**
 * Runs the 3 parallel critics + fail-closed Arbitrator state machine over a batch of AI candidate questions.
 * Guaranteed fail-closed:
 * - Missing, incomplete, malformed, or failed critic outputs become 'unverified'.
 * - Failed, malformed, or omitted Arbitrator decisions become 'unverified' (never 'approved').
 * - Reconciled items whose stem/options/key were modified undergo a blind post-reconcile Substance re-check when configured.
 * - 'not_required' is ONLY assigned when all 3 critics explicitly returned 'pass' with zero key conflicts.
 */
export async function runMultiAgentAuditEngine(
  deps: MultiAgentAuditDependencies
): Promise<MultiAgentAuditResult> {
  const { candidates } = deps;
  if (candidates.length === 0) {
    return { auditedQuestions: [], rejectedQuestions: [], rejectedReasons: [] };
  }

  const auditTimestamp = Date.now();
  const substancePayload = candidates.map((q, idx) =>
    sanitizeQuestionForSubstanceCritic(q, idx)
  );

  const psychometricPayload = candidates.map((q, idx) => ({
    index: idx,
    targetLikert: q.difficultyLikert,
    questionType: q.questionType || 'single_choice',
    syllabusAnchor:
      q.coveredChecklistLabels?.slice(0, 2).join(' · ') ||
      q.auditSummary?.architectTopic ||
      undefined,
    materialExcerpt:
      (q.sourceExcerpt || deps.materialSummary || '').slice(0, 500) || undefined,
    question: q.question,
    options: q.options,
    correctIndex: q.correctIndex,
    correctIndices: q.correctIndices,
    appliedIndicators: q.activeIndicators,
  }));

  const editorialPayload = candidates.map((q, idx) => ({
    index: idx,
    screenPreview: deps.buildHumanPreviewFn(q),
    linterWarnings: deps.lintWarningsByQId?.get(q.id) || [],
  }));

  const substanceMap = new Map<string, SubstanceFinding>();
  const psychometricMap = new Map<string, PsychometricFinding>();
  const editorialMap = new Map<string, EditorialFinding>();

  let actualSubSlot = deps.substanceSlot;
  let actualPsySlot = deps.psychometricSlot;
  let actualEdSlot = deps.editorialSlot;

  const runSubstance = async () => {
    try {
      const res = await deps.invokeSubstanceCritic(substancePayload);
      actualSubSlot = res.usedSlotIndex;
      const { findingsByIndex, parseError } = parseStrictCriticFindings<SubstanceFinding>(
        res.content,
        candidates.length,
        'Kritikus Ilmu',
        ['pass', 'revise', 'reject']
      );

      let passCount = 0;
      let reviseCount = 0;
      let rejectCount = 0;
      let unverifiedCount = 0;
      const notes: string[] = [];

      candidates.forEach((q, idx) => {
        const found = findingsByIndex.get(idx);
        if (!found) {
          unverifiedCount++;
          const reason =
            parseError || `Kritikus Ilmu tidak mengembalikan hasil evaluasi untuk Soal ${idx + 1}.`;
          substanceMap.set(q.id, { index: idx, verdict: 'unverified', reason });
          notes.push(`Soal ${idx + 1}: ${reason}`);
          return;
        }
        substanceMap.set(q.id, found);
        if (found.verdict === 'pass') passCount++;
        else if (found.verdict === 'revise') reviseCount++;
        else if (found.verdict === 'reject') rejectCount++;
        else unverifiedCount++;
        if (found.verdict !== 'pass' && found.reason) {
          notes.push(`Soal ${idx + 1}: ${found.reason}`);
        }
      });

      deps.onSubstanceDone?.({
        usedSlotIndex: res.usedSlotIndex,
        modelId: res.modelId,
        latencyMs: res.latencyMs,
        passCount,
        reviseCount,
        rejectCount,
        unverifiedCount,
        notes,
      });
    } catch (err) {
      if (isAbortError(err)) throw err;
      const msg =
        err instanceof Error ? err.message : 'Pemanggilan Kritikus Ilmu gagal atau timeout.';
      candidates.forEach((q, idx) => {
        substanceMap.set(q.id, {
          index: idx,
          verdict: 'unverified',
          reason: `Gagal audit Kritikus Ilmu: ${msg}`,
        });
      });
      deps.onSubstanceDone?.({
        usedSlotIndex: deps.substanceSlot,
        modelId: deps.arbitratorModelId,
        passCount: 0,
        reviseCount: 0,
        rejectCount: 0,
        unverifiedCount: candidates.length,
        notes: [`Gagal audit Kritikus Ilmu: ${msg}`],
      });
    }
  };

  const runPsychometric = async () => {
    try {
      const res = await deps.invokePsychometricCritic(psychometricPayload);
      actualPsySlot = res.usedSlotIndex;
      const { findingsByIndex, parseError } = parseStrictCriticFindings<PsychometricFinding>(
        res.content,
        candidates.length,
        'Psikometrik Bloom',
        ['pass', 'revise', 'reject']
      );

      let passCount = 0;
      let reviseCount = 0;
      let rejectCount = 0;
      let unverifiedCount = 0;
      const notes: string[] = [];

      candidates.forEach((q, idx) => {
        const found = findingsByIndex.get(idx);
        if (!found) {
          unverifiedCount++;
          const reason =
            parseError || `Psikometrik tidak mengembalikan hasil evaluasi untuk Soal ${idx + 1}.`;
          psychometricMap.set(q.id, { index: idx, verdict: 'unverified', reason });
          notes.push(`Soal ${idx + 1}: ${reason}`);
          return;
        }
        psychometricMap.set(q.id, found);
        if (found.verdict === 'pass') passCount++;
        else if (found.verdict === 'revise') reviseCount++;
        else if (found.verdict === 'reject') rejectCount++;
        else unverifiedCount++;
        if (found.verdict !== 'pass' && found.reason) {
          notes.push(`Soal ${idx + 1}: ${found.reason}`);
        }
      });

      deps.onPsychometricDone?.({
        usedSlotIndex: res.usedSlotIndex,
        modelId: res.modelId,
        latencyMs: res.latencyMs,
        passCount,
        reviseCount,
        rejectCount,
        unverifiedCount,
        notes,
      });
    } catch (err) {
      if (isAbortError(err)) throw err;
      const msg =
        err instanceof Error ? err.message : 'Pemanggilan Psikometrik gagal atau timeout.';
      candidates.forEach((q, idx) => {
        psychometricMap.set(q.id, {
          index: idx,
          verdict: 'unverified',
          reason: `Gagal audit Psikometrik: ${msg}`,
        });
      });
      deps.onPsychometricDone?.({
        usedSlotIndex: deps.psychometricSlot,
        modelId: deps.arbitratorModelId,
        passCount: 0,
        reviseCount: 0,
        rejectCount: 0,
        unverifiedCount: candidates.length,
        notes: [`Gagal audit Psikometrik: ${msg}`],
      });
    }
  };

  const runEditorial = async () => {
    try {
      const res = await deps.invokeEditorialCritic(editorialPayload);
      actualEdSlot = res.usedSlotIndex;
      const { findingsByIndex, parseError } = parseStrictCriticFindings<EditorialFinding>(
        res.content,
        candidates.length,
        'Editor Visual',
        ['pass', 'revise', 'reject']
      );

      let passCount = 0;
      let reviseCount = 0;
      let rejectCount = 0;
      let unverifiedCount = 0;
      const notes: string[] = [];

      candidates.forEach((q, idx) => {
        const found = findingsByIndex.get(idx);
        if (!found) {
          unverifiedCount++;
          const reason =
            parseError || `Editor Visual tidak mengembalikan hasil evaluasi untuk Soal ${idx + 1}.`;
          editorialMap.set(q.id, { index: idx, verdict: 'unverified', reason });
          notes.push(`Soal ${idx + 1}: ${reason}`);
          return;
        }
        editorialMap.set(q.id, found);
        if (found.verdict === 'pass') passCount++;
        else if (found.verdict === 'revise') reviseCount++;
        else if (found.verdict === 'reject') rejectCount++;
        else unverifiedCount++;
        if (found.verdict !== 'pass' && found.reason) {
          notes.push(`Soal ${idx + 1}: ${found.reason}`);
        }
      });

      deps.onEditorialDone?.({
        usedSlotIndex: res.usedSlotIndex,
        modelId: res.modelId,
        latencyMs: res.latencyMs,
        passCount,
        reviseCount,
        rejectCount,
        unverifiedCount,
        notes,
      });
    } catch (err) {
      if (isAbortError(err)) throw err;
      const msg =
        err instanceof Error ? err.message : 'Pemanggilan Editor Visual gagal atau timeout.';
      candidates.forEach((q, idx) => {
        editorialMap.set(q.id, {
          index: idx,
          verdict: 'unverified',
          reason: `Gagal audit Editor Visual: ${msg}`,
        });
      });
      deps.onEditorialDone?.({
        usedSlotIndex: deps.editorialSlot,
        modelId: deps.arbitratorModelId,
        passCount: 0,
        reviseCount: 0,
        rejectCount: 0,
        unverifiedCount: candidates.length,
        notes: [`Gagal audit Editor Visual: ${msg}`],
      });
    }
  };

  await Promise.all([runSubstance(), runPsychometric(), runEditorial()]);

  // Classify each candidate strictly without ever defaulting to 'approved'
  const needsArbitrationIds = new Set<string>();
  const unverifiedCriticIds = new Set<string>();

  for (const q of candidates) {
    const sub = substanceMap.get(q.id);
    const psy = psychometricMap.get(q.id);
    const ed = editorialMap.get(q.id);

    const hasUnverifiedCritic =
      !sub ||
      !psy ||
      !ed ||
      sub.verdict === 'unverified' ||
      psy.verdict === 'unverified' ||
      ed.verdict === 'unverified';

    if (hasUnverifiedCritic) {
      unverifiedCriticIds.add(q.id);
    }

    const hasKeyConflict =
      sub &&
      sub.verdict !== 'unverified' &&
      (!q.questionType || q.questionType === 'single_choice') &&
      typeof sub.blindCorrectIndex === 'number' &&
      sub.blindCorrectIndex >= 0 &&
      sub.blindCorrectIndex < q.options.length &&
      sub.blindCorrectIndex !== q.correctIndex;

    const hasKatexLintWarning = (deps.lintWarningsByQId?.get(q.id) || []).some((w) =>
      /KaTeX|LaTeX/i.test(w)
    );

    if (
      hasKeyConflict ||
      sub?.verdict === 'reject' ||
      psy?.verdict === 'reject' ||
      ed?.verdict === 'reject' ||
      sub?.verdict === 'revise' ||
      psy?.verdict === 'revise' ||
      ed?.verdict === 'revise' ||
      hasKatexLintWarning
    ) {
      needsArbitrationIds.add(q.id);
    }
  }

  // Apply editorial layout polish & initialize auditSummary WITHOUT pre-approving!
  let workingQuestions: QuestionItem[] = candidates.map((q) => {
    const sub = substanceMap.get(q.id)!;
    const psy = psychometricMap.get(q.id)!;
    const ed = editorialMap.get(q.id)!;

    const updatedQuestionText =
      ed.verdict === 'revise' &&
      typeof ed.polishedQuestion === 'string' &&
      ed.polishedQuestion.trim().length >= 12
        ? deps.sanitizeStemFn
          ? deps.sanitizeStemFn(q, ed.polishedQuestion.trim())
          : ed.polishedQuestion.trim()
        : q.question;

    const hasMissingCritic = unverifiedCriticIds.has(q.id);
    const isDisputed = needsArbitrationIds.has(q.id);

    // Determine pre-arbitration arbitratorDecision honestly:
    // - If disputed -> temporarily 'unverified' until Arbitrator succeeds
    // - Else if any critic failed -> 'unverified' (cannot certify unanimous pass!)
    // - Else all 3 critics explicitly passed -> 'not_required'
    const initialArbDecision: ArbitratorDecision = isDisputed
      ? 'unverified'
      : hasMissingCritic
      ? 'unverified'
      : 'not_required';

    const initialArbNote = isDisputed
      ? 'Menunggu keputusan Arbitrator.'
      : hasMissingCritic
      ? 'Sebagian kritikus gagal/tidak lengkap — soal berstatus belum terverifikasi.'
      : 'Lolos mufakat 3 kritikus (Ilmu, Psikometrik, Tata Letak) tanpa perlu arbitrase.';

    const draftAudit: QuestionAuditSummary = {
      ...(q.auditSummary || {}),
      builderSlot: q.auditSummary?.builderSlot ?? q.generatedBySlot,
      builderModel: q.auditSummary?.builderModel ?? q.modelId,
      substanceSlot: actualSubSlot,
      substanceVerdict: sub.verdict,
      substanceNote: sub.reason,
      psychometricSlot: actualPsySlot,
      psychometricVerdict: psy.verdict,
      psychometricNote: psy.reason,
      editorialSlot: actualEdSlot,
      editorialVerdict: ed.verdict,
      editorialNote: ed.reason,
      arbitratorSlot: isDisputed ? deps.arbitratorSlot : undefined,
      arbitratorDecision: initialArbDecision,
      arbitratorNote: initialArbNote,
      reconciledPostCheckVerdict: undefined,
      lastAuditAttemptAt: auditTimestamp,
    };
    draftAudit.overallStatus = computeOverallAuditStatus(draftAudit);

    return {
      ...q,
      question: updatedQuestionText,
      verificationDerivation: sub.reason || q.verificationDerivation,
      auditSummary: draftAudit,
    };
  });

  const rejectedQuestions: QuestionItem[] = [];
  const rejectedReasons: string[] = [];
  const reconciledModifiedIds = new Set<string>();

  if (needsArbitrationIds.size > 0) {
    const disputed = workingQuestions.filter((q) => needsArbitrationIds.has(q.id));
    const arbPayload = disputed.map((q, idx) => ({
      index: idx,
      id: q.id,
      questionType: q.questionType || 'single_choice',
      question: q.question,
      options: q.options,
      builderCorrectIndex: q.correctIndex,
      correctIndices: q.correctIndices,
      shortAnswerConfig: q.shortAnswerConfig,
      matrixConfig: q.matrixConfig,
      matchingPairs: q.matchingPairs,
      solutionSteps: q.solutionSteps,
      explanationBullets: q.explanationBullets,
      substanceCritique: substanceMap.get(q.id),
      psychometricCritique: psychometricMap.get(q.id),
      editorialCritique: editorialMap.get(q.id),
      linterWarnings: deps.lintWarningsByQId?.get(q.id) || undefined,
    }));

    try {
      const arbRes = await deps.invokeArbitrator(arbPayload);
      const { decisionsByIndex, parseError } = parseStrictArbitratorDecisions(
        arbRes.content,
        disputed.length
      );

      let approvedCount = 0;
      let reconciledCount = 0;
      let rejectedCount = 0;
      let unverifiedCount = 0;

      const decisionById = new Map<string, ArbitratorDecisionItem>();
      disputed.forEach((q, idx) => {
        const d = decisionsByIndex.get(idx);
        if (d) decisionById.set(q.id, d);
      });

      const nextWorking: QuestionItem[] = [];

      for (const q of workingQuestions) {
        if (!needsArbitrationIds.has(q.id)) {
          if (q.auditSummary?.overallStatus === 'unverified') {
            unverifiedCount++;
          }
          nextWorking.push(q);
          continue;
        }

        const d = decisionById.get(q.id);
        const hasMissingCritic = unverifiedCriticIds.has(q.id);

        // Missing or invalid decision from Arbitrator -> FAIL-CLOSED to 'unverified'!
        if (!d) {
          unverifiedCount++;
          const audit: QuestionAuditSummary = {
            ...(q.auditSummary || {}),
            arbitratorSlot: arbRes.usedSlotIndex,
            arbitratorDecision: 'unverified',
            arbitratorNote:
              parseError ||
              'Output Arbitrator tidak memuat keputusan valid untuk soal ini — ditandai belum terverifikasi.',
            lastAuditAttemptAt: auditTimestamp,
          };
          audit.overallStatus = computeOverallAuditStatus(audit);
          nextWorking.push({ ...q, auditSummary: audit });
          continue;
        }

        if (d.decision === 'reject') {
          rejectedCount++;
          const note =
            d.arbitratorNote ||
            substanceMap.get(q.id)?.reason ||
            psychometricMap.get(q.id)?.reason ||
            'Ditolak oleh Arbitrator.';
          rejectedReasons.push(note);
          const audit: QuestionAuditSummary = {
            ...(q.auditSummary || {}),
            arbitratorSlot: arbRes.usedSlotIndex,
            arbitratorDecision: 'rejected',
            arbitratorNote: note,
            lastAuditAttemptAt: auditTimestamp,
            overallStatus: 'rejected',
          };
          rejectedQuestions.push({ ...q, auditSummary: audit });
          continue;
        }

        if (d.decision === 'reconcile') {
          reconciledCount++;
          const nextOpts =
            Array.isArray(d.options) && d.options.length === q.options.length
              ? d.options.map((o) => String(o).trim()).filter(Boolean)
              : q.options;
          const safeOpts = nextOpts.length === q.options.length ? nextOpts : q.options;
          const nextCorrectIdx =
            typeof d.correctIndex === 'number' &&
            d.correctIndex >= 0 &&
            d.correctIndex < safeOpts.length
              ? Math.round(d.correctIndex)
              : q.correctIndex;

          // Non-MCQ structural reconcile support
          let nextCorrectIndices = q.correctIndices;
          if (q.questionType === 'multiple_choice' && Array.isArray(d.correctIndices)) {
            const validMulti = Array.from(
              new Set(
                d.correctIndices
                  .map((n) => Math.round(Number(n)))
                  .filter((n) => Number.isFinite(n) && n >= 0 && n < safeOpts.length)
              )
            );
            if (validMulti.length >= 1) {
              nextCorrectIndices = validMulti;
            }
          }

          let nextShortAnswerConfig = q.shortAnswerConfig;
          if (
            q.questionType === 'short_answer' &&
            q.shortAnswerConfig &&
            Array.isArray(d.shortAnswerAcceptedAnswers)
          ) {
            const cleanAcc = d.shortAnswerAcceptedAnswers
              .map((a) => String(a ?? '').trim())
              .filter(Boolean);
            if (cleanAcc.length >= 1) {
              nextShortAnswerConfig = {
                ...q.shortAnswerConfig,
                acceptedAnswers: cleanAcc,
              };
            }
          }

          let nextMatrixConfig = q.matrixConfig;
          if (
            q.questionType === 'categorical_matrix' &&
            q.matrixConfig &&
            Array.isArray(d.matrixCorrectColumnIndices)
          ) {
            const overrideByRow = new Map<string, 0 | 1>();
            for (const entry of d.matrixCorrectColumnIndices) {
              if (entry && typeof entry.rowId === 'string') {
                overrideByRow.set(entry.rowId, Number(entry.correctColumnIndex) === 1 ? 1 : 0);
              }
            }
            if (overrideByRow.size > 0) {
              nextMatrixConfig = {
                ...q.matrixConfig,
                rows: q.matrixConfig.rows.map((r) =>
                  overrideByRow.has(r.id)
                    ? { ...r, correctColumnIndex: overrideByRow.get(r.id)! }
                    : r
                ),
              };
            }
          }

          let nextMatchingPairs = q.matchingPairs;
          let nextMatchingRights = q.matchingRightOptions;
          if (q.questionType === 'matching' && Array.isArray(d.matchingPairs)) {
            const cleanPairs = d.matchingPairs
              .filter((p) => p && String(p.left || '').trim() && String(p.right || '').trim())
              .map((p, pIdx) => ({
                id: String(p.id || `mp-${pIdx + 1}`),
                left: String(p.left).trim(),
                right: String(p.right).trim(),
              }));
            if (cleanPairs.length >= 2) {
              nextMatchingPairs = cleanPairs;
              nextMatchingRights = shuffleStringArrayDeterministic(
                cleanPairs.map((p) => p.right),
                `${q.id}-arb-reconcile`
              );
            }
          }

          const nextQuestionText = d.question?.trim() ? d.question.trim() : q.question;
          const stemOrKeyChanged =
            nextQuestionText !== q.question ||
            nextCorrectIdx !== q.correctIndex ||
            JSON.stringify(safeOpts) !== JSON.stringify(q.options) ||
            JSON.stringify(nextCorrectIndices) !== JSON.stringify(q.correctIndices) ||
            JSON.stringify(nextShortAnswerConfig) !== JSON.stringify(q.shortAnswerConfig) ||
            JSON.stringify(nextMatrixConfig) !== JSON.stringify(q.matrixConfig) ||
            JSON.stringify(nextMatchingPairs) !== JSON.stringify(q.matchingPairs);

          if (stemOrKeyChanged) {
            reconciledModifiedIds.add(q.id);
          }

          const nextSteps =
            Array.isArray(d.solutionSteps) && d.solutionSteps.length > 0
              ? d.solutionSteps.map(String)
              : q.solutionSteps;
          const nextBullets =
            Array.isArray(d.explanationBullets) && d.explanationBullets.length > 0
              ? d.explanationBullets.map(String)
              : q.explanationBullets;

          const audit: QuestionAuditSummary = {
            ...(q.auditSummary || {}),
            arbitratorSlot: arbRes.usedSlotIndex,
            arbitratorDecision: 'reconciled',
            arbitratorNote: hasMissingCritic
              ? `${d.arbitratorNote || 'Direkonsiliasi Arbitrator.'} [Catatan: masih ada kritikus yang gagal/belum lengkap sehingga status akhir tetap belum terverifikasi]`
              : d.arbitratorNote || 'Kunci, opsi, dan pembahasan disinkronkan oleh Arbitrator.',
            lastAuditAttemptAt: auditTimestamp,
          };
          audit.overallStatus = computeOverallAuditStatus(audit);
          if (audit.overallStatus === 'unverified') unverifiedCount++;

          const updated: QuestionItem = {
            ...q,
            question: nextQuestionText,
            options: safeOpts,
            correctIndex: nextCorrectIdx,
            correctIndices: nextCorrectIndices,
            shortAnswerConfig: nextShortAnswerConfig,
            matrixConfig: nextMatrixConfig,
            matchingPairs: nextMatchingPairs,
            matchingRightOptions: nextMatchingRights,
            solutionSteps: nextSteps,
            explanationBullets: nextBullets,
            auditSummary: audit,
          };
          nextWorking.push(deps.sanitizeQuestionFn ? deps.sanitizeQuestionFn(updated) : updated);
          continue;
        }

        // Explicit d.decision === 'approve'
        const audit: QuestionAuditSummary = {
          ...(q.auditSummary || {}),
          arbitratorSlot: arbRes.usedSlotIndex,
          arbitratorDecision: 'approved',
          arbitratorNote: hasMissingCritic
            ? `${d.arbitratorNote || 'Disetujui Arbitrator.'} [Catatan: ada kritikus wajib yang gagal sehingga status akhir tetap belum terverifikasi]`
            : d.arbitratorNote || 'Disetujui Arbitrator setelah meninjau catatan kritikus.',
          lastAuditAttemptAt: auditTimestamp,
        };
        audit.overallStatus = computeOverallAuditStatus(audit);
        if (audit.overallStatus === 'pass') approvedCount++;
        else unverifiedCount++;

        nextWorking.push({ ...q, auditSummary: audit });
      }

      workingQuestions = nextWorking;

      // =========================================================================
      // POST-RECONCILIATION BLIND VERIFICATION (Ends Arbitrator Monopoly)
      // Any question whose stem, options, or answer key was modified by Arbitrator
      // is verified blindly by Substance Critic WITHOUT leaking the Arbitrator's key.
      // =========================================================================
      if (reconciledModifiedIds.size > 0 && deps.invokePostReconcileCheck) {
        const recheckTargets = workingQuestions.filter((q) => reconciledModifiedIds.has(q.id));
        if (recheckTargets.length > 0) {
          const recheckPayload = recheckTargets.map((q, idx) =>
            sanitizeQuestionForSubstanceCritic(q, idx)
          );
          try {
            const recheckRes = await deps.invokePostReconcileCheck(recheckPayload);
            const { findingsByIndex, parseError: recheckParseError } =
              parseStrictCriticFindings<SubstanceFinding>(
                recheckRes.content,
                recheckTargets.length,
                'Verifikasi Ulang Pasca-Rekonsiliasi',
                ['pass', 'revise', 'reject']
              );

            let passedCount = 0;
            let failedCount = 0;
            const recheckNotes: string[] = [];
            const recheckMap = new Map<string, SubstanceFinding>();
            recheckTargets.forEach((t, idx) => {
              const f = findingsByIndex.get(idx);
              if (f) recheckMap.set(t.id, f);
            });

            workingQuestions = workingQuestions.map((q) => {
              if (!reconciledModifiedIds.has(q.id)) return q;
              const f = recheckMap.get(q.id);
              const singleChoiceDisagrees =
                f &&
                (!q.questionType || q.questionType === 'single_choice') &&
                typeof f.blindCorrectIndex === 'number' &&
                f.blindCorrectIndex >= 0 &&
                f.blindCorrectIndex < q.options.length &&
                f.blindCorrectIndex !== q.correctIndex;

              if (!f || f.verdict !== 'pass' || singleChoiceDisagrees) {
                failedCount++;
                const failReason = !f
                  ? recheckParseError || 'Hasil verifikasi ulang buta tidak tersedia.'
                  : singleChoiceDisagrees
                  ? `Kunci hasil rekonsiliasi Arbitrator (${q.correctIndex}) tidak sepakat dengan verifikasi ulang buta (${f.blindCorrectIndex}).`
                  : f.reason || `Verifikasi ulang menilai ${f.verdict}.`;
                recheckNotes.push(failReason);
                const postVerdict: CriticVerdict = !f
                  ? 'unverified'
                  : f.verdict === 'pass'
                  ? 'revise'
                  : f.verdict;
                const nextAudit: QuestionAuditSummary = {
                  ...(q.auditSummary || {}),
                  substanceSlot: recheckRes.usedSlotIndex,
                  substanceVerdict: postVerdict,
                  substanceNote: failReason,
                  reconciledPostCheckVerdict: postVerdict,
                  arbitratorDecision: 'unverified',
                  arbitratorNote: `${q.auditSummary?.arbitratorNote || ''} [Verifikasi ulang pasca-rekonsiliasi gagal: ${failReason}]`.trim(),
                  lastAuditAttemptAt: auditTimestamp,
                };
                nextAudit.overallStatus = computeOverallAuditStatus(nextAudit);
                return { ...q, auditSummary: nextAudit };
              }

              passedCount++;
              const nextAudit: QuestionAuditSummary = {
                ...(q.auditSummary || {}),
                substanceSlot: recheckRes.usedSlotIndex,
                substanceVerdict: 'pass',
                substanceNote: f.reason || q.auditSummary?.substanceNote,
                reconciledPostCheckVerdict: 'pass',
                arbitratorNote: `${q.auditSummary?.arbitratorNote || 'Direkonsiliasi Arbitrator.'} [Terverifikasi ulang secara buta]`.trim(),
                lastAuditAttemptAt: auditTimestamp,
              };
              nextAudit.overallStatus = computeOverallAuditStatus(nextAudit);
              return { ...q, auditSummary: nextAudit };
            });

            deps.onPostReconcileDone?.({
              usedSlotIndex: recheckRes.usedSlotIndex,
              modelId: recheckRes.modelId,
              latencyMs: recheckRes.latencyMs,
              checkedCount: recheckTargets.length,
              passedCount,
              failedCount,
              notes: recheckNotes,
            });
          } catch (err) {
            if (isAbortError(err)) throw err;
            const msg =
              err instanceof Error
                ? err.message
                : 'Verifikasi ulang pasca-rekonsiliasi gagal atau timeout.';
            workingQuestions = workingQuestions.map((q) => {
              if (!reconciledModifiedIds.has(q.id)) return q;
              const nextAudit: QuestionAuditSummary = {
                ...(q.auditSummary || {}),
                reconciledPostCheckVerdict: 'unverified',
                arbitratorDecision: 'unverified',
                arbitratorNote: `${q.auditSummary?.arbitratorNote || ''} [Verifikasi ulang pasca-rekonsiliasi gagal: ${msg}]`.trim(),
                lastAuditAttemptAt: auditTimestamp,
              };
              nextAudit.overallStatus = computeOverallAuditStatus(nextAudit);
              return { ...q, auditSummary: nextAudit };
            });

            deps.onPostReconcileDone?.({
              usedSlotIndex: deps.substanceSlot,
              modelId: deps.arbitratorModelId,
              checkedCount: recheckTargets.length,
              passedCount: 0,
              failedCount: recheckTargets.length,
              notes: [msg],
            });
          }
        }
      }

      const finalUnverifiedCount = workingQuestions.filter(
        (q) => q.auditSummary?.overallStatus === 'unverified'
      ).length;

      deps.onArbitratorDone?.({
        usedSlotIndex: arbRes.usedSlotIndex,
        modelId: arbRes.modelId,
        latencyMs: arbRes.latencyMs,
        decisionSummaryVerdict:
          finalUnverifiedCount > 0
            ? 'unverified'
            : rejectedCount > 0
            ? 'reject'
            : reconciledCount > 0
            ? 'revise'
            : 'pass',
        notRequiredCount: workingQuestions.filter(
          (q) => q.auditSummary?.arbitratorDecision === 'not_required'
        ).length,
        approvedCount,
        reconciledCount,
        rejectedCount,
        unverifiedCount: finalUnverifiedCount,
        rejectedReasons,
      });
    } catch (err) {
      if (isAbortError(err)) throw err;
      // Arbitrator API failure / timeout -> FAIL-CLOSED: every disputed question MUST stay 'unverified'!
      const msg = err instanceof Error ? err.message : 'Pemanggilan Arbitrator gagal atau timeout.';
      workingQuestions = workingQuestions.map((q) => {
        if (!needsArbitrationIds.has(q.id)) return q;
        const audit: QuestionAuditSummary = {
          ...(q.auditSummary || {}),
          arbitratorSlot: deps.arbitratorSlot,
          arbitratorDecision: 'unverified',
          arbitratorNote: `Arbitrase gagal/timeout (${msg}) — soal ditandai belum terverifikasi dan tidak diluluskan.`,
          lastAuditAttemptAt: auditTimestamp,
        };
        audit.overallStatus = computeOverallAuditStatus(audit);
        return { ...q, auditSummary: audit };
      });

      deps.onArbitratorDone?.({
        usedSlotIndex: deps.arbitratorSlot,
        modelId: deps.arbitratorModelId,
        decisionSummaryVerdict: 'unverified',
        notRequiredCount: workingQuestions.filter(
          (q) => q.auditSummary?.arbitratorDecision === 'not_required'
        ).length,
        approvedCount: 0,
        reconciledCount: 0,
        rejectedCount: 0,
        unverifiedCount: workingQuestions.filter(
          (q) => q.auditSummary?.overallStatus === 'unverified'
        ).length,
        rejectedReasons: [],
      });
    }
  } else {
    // No disputes raised — distinguish strictly between full unanimous pass vs unverified (missing critic)!
    const notRequiredCount = workingQuestions.filter(
      (q) => q.auditSummary?.overallStatus === 'pass'
    ).length;
    const unverifiedCount = workingQuestions.filter(
      (q) => q.auditSummary?.overallStatus !== 'pass'
    ).length;

    deps.onArbitratorDone?.({
      usedSlotIndex: deps.arbitratorSlot,
      modelId: deps.arbitratorModelId,
      decisionSummaryVerdict: unverifiedCount > 0 ? 'unverified' : 'pass',
      notRequiredCount,
      approvedCount: 0,
      reconciledCount: 0,
      rejectedCount: 0,
      unverifiedCount,
      rejectedReasons: [],
    });
  }

  // Feed Builder quality reputation back to health telemetry
  if (deps.onRecordAgentQuality) {
    for (const q of workingQuestions) {
      if (q.generatedBySlot && q.modelId) {
        const st = computeOverallAuditStatus(q.auditSummary);
        if (st === 'pass') {
          const wasRevised =
            q.auditSummary?.arbitratorDecision === 'reconciled' ||
            q.auditSummary?.substanceVerdict === 'revise' ||
            q.auditSummary?.psychometricVerdict === 'revise';
          deps.onRecordAgentQuality({
            slotIndex: q.generatedBySlot,
            modelId: q.modelId,
            outcome: wasRevised ? 'revise' : 'pass',
          });
        }
      }
    }
    for (const rq of rejectedQuestions) {
      if (rq.generatedBySlot && rq.modelId) {
        deps.onRecordAgentQuality({
          slotIndex: rq.generatedBySlot,
          modelId: rq.modelId,
          outcome: 'reject',
        });
      }
    }
  }

  return {
    auditedQuestions: workingQuestions,
    rejectedQuestions,
    rejectedReasons,
  };
}

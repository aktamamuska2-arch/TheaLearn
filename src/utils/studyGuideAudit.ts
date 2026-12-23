import {
  CriticVerdict,
  GenerationTraceEvent,
  KnowledgeGraphData,
  StudyGuideAuditStatus,
  StudyGuideAuditSummary,
  StudyGuidePitfall,
  StudyGuideSection,
  StudyGuideWorkedExample,
  StudyLanguage,
} from '../types';
import { parseJsonResilient, salvageArrayItems } from './jsonResilient';
import {
  expandCollapsedMarkdownTables,
  normalizeBracketMatricesInText,
  repairMangledLatexControlChars,
  validateAndRepairKatexInText,
} from './mathFormat';
import { isAbortError } from './abort';

export interface GuideCriticSectionFinding {
  sectionIndex: number;
  verdict: CriticVerdict;
  missingNuances?: string;
  concreteUpgrade?: string;
}

export interface ParsedGuideCriticResult {
  verdict: CriticVerdict;
  overallNote: string;
  sectionFindings: GuideCriticSectionFinding[];
  parseError?: boolean;
}

export interface ReconciledStudyGuidePatch {
  sectionIndex: number;
  title?: string;
  summary?: string;
  deepExplanation?: string;
  mechanismOrDerivation?: string[];
  keyPoints?: string[];
  workedExamples?: StudyGuideWorkedExample[];
  commonPitfalls?: StudyGuidePitfall[];
  synthesisNote?: string;
  glossary?: Array<{ term: string; definition: string }>;
}

export interface ParsedGuideReconcilerResult {
  improvedOverview?: string;
  conceptConnections?: string[];
  revisedSections: ReconciledStudyGuidePatch[];
  reconcilerNote?: string;
  parseError?: boolean;
}

export type GuideAgentRoleCall = (params: {
  role: 'depth_critic' | 'pedagogy_critic' | 'chief_editor';
  preferredSlot: number;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
}) => Promise<{
  content: string;
  thinking?: string;
  usedSlotIndex: number;
  modelId: string;
  latencyMs: number;
}>;

export interface RunStudyGuideAuditCouncilParams {
  overview: string;
  conceptConnections?: string[];
  sections: StudyGuideSection[];
  sourceSegments: string[];
  knowledgeGraph?: KnowledgeGraphData | null;
  language: StudyLanguage;
  authorSlot: number;
  authorModel: string;
  depthCriticSlot: number;
  depthCriticModel: string;
  pedagogyCriticSlot: number;
  pedagogyCriticModel: string;
  reconcilerSlot: number;
  reconcilerModel: string;
  callAgent: GuideAgentRoleCall;
  onProgress?: (message: string) => void;
  onTraceEvent?: (evt: GenerationTraceEvent) => void;
}

export interface RunStudyGuideAuditCouncilResult {
  overview: string;
  conceptConnections?: string[];
  sections: StudyGuideSection[];
  auditSummary: StudyGuideAuditSummary;
}

function makeGuideTraceId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function balanceDollarSigns(raw: string): string {
  const withoutDisplay = raw.replace(/\$\$[\s\S]*?\$\$/g, '');
  const singleMatches = withoutDisplay.match(/(?<!\\)\$/g) || [];
  if (singleMatches.length % 2 === 1) {
    const lastIdx = raw.lastIndexOf('$');
    if (lastIdx !== -1) {
      return raw.slice(0, lastIdx) + raw.slice(lastIdx + 1);
    }
  }
  return raw;
}

function polishPlainArrows(raw: string): string {
  const segments = raw.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|`[^`\n]+`)/g);
  return segments
    .map((seg) => {
      if (
        (seg.startsWith('$') && seg.endsWith('$')) ||
        (seg.startsWith('`') && seg.endsWith('`'))
      ) {
        return seg;
      }
      return seg.replace(/\s->\s/g, ' → ');
    })
    .join('');
}

export function sanitizeStudyGuideText(raw: string): string {
  if (!raw) return '';
  let text = repairMangledLatexControlChars(String(raw));
  text = text.replace(/\\n(?![a-zA-Z])/g, '\n');
  text = expandCollapsedMarkdownTables(text);
  text = polishPlainArrows(text);
  text = balanceDollarSigns(text);
  text = normalizeBracketMatricesInText(text);
  text = validateAndRepairKatexInText(text).text;
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function collectStudyGuideSectionKatexErrors(sec: StudyGuideSection): string[] {
  const issues: string[] = [];
  const check = (val: string | undefined, label: string, inlineOnly = false) => {
    if (!val || !val.trim()) return;
    const res = validateAndRepairKatexInText(val, { inlineOnly });
    for (const err of res.errors) {
      issues.push(`${label} ("${err.expression.slice(0, 42)}"): ${err.message}`);
    }
  };

  check(sec.title, 'title', true);
  check(sec.summary, 'summary', false);
  check(sec.deepExplanation, 'deepExplanation', false);
  sec.mechanismOrDerivation?.forEach((st, i) => check(st, `mechanismOrDerivation[${i}]`, false));
  sec.keyPoints?.forEach((kp, i) => check(kp, `keyPoints[${i}]`, false));
  sec.workedExamples?.forEach((ex, i) => {
    check(ex.title, `workedExamples[${i}].title`, true);
    check(ex.problemOrCase, `workedExamples[${i}].problemOrCase`, false);
    ex.stepByStepSolution?.forEach((st, j) =>
      check(st, `workedExamples[${i}].stepByStepSolution[${j}]`, false)
    );
    check(ex.takeaway, `workedExamples[${i}].takeaway`, false);
  });
  sec.commonPitfalls?.forEach((pf, i) => {
    check(pf.misconception, `commonPitfalls[${i}].misconception`, false);
    check(pf.correction, `commonPitfalls[${i}].correction`, false);
  });
  check(sec.synthesisNote, 'synthesisNote', false);
  return issues;
}

export function sanitizeStudyGuideSection(sec: StudyGuideSection): StudyGuideSection {
  const cleanGlossary = Array.isArray(sec.glossary)
    ? sec.glossary
        .filter((g) => g && g.term && g.definition)
        .map((g) => ({
          term: sanitizeStudyGuideText(String(g.term)),
          definition: sanitizeStudyGuideText(String(g.definition)),
        }))
        .filter((g) => g.term.length > 0 && g.definition.length > 0)
    : [];

  const cleanMechanism = Array.isArray(sec.mechanismOrDerivation)
    ? sec.mechanismOrDerivation.map((s) => sanitizeStudyGuideText(String(s || ''))).filter(Boolean)
    : undefined;

  const cleanExamples = Array.isArray(sec.workedExamples)
    ? sec.workedExamples
        .filter((ex) => ex && (ex.title || ex.problemOrCase))
        .map((ex) => ({
          title: sanitizeStudyGuideText(String(ex.title || 'Contoh Penerapan')),
          problemOrCase: sanitizeStudyGuideText(String(ex.problemOrCase || '')),
          stepByStepSolution: Array.isArray(ex.stepByStepSolution)
            ? ex.stepByStepSolution
                .map((st) => sanitizeStudyGuideText(String(st || '')))
                .filter(Boolean)
            : [],
          takeaway: ex.takeaway ? sanitizeStudyGuideText(String(ex.takeaway)) : undefined,
        }))
        .filter((ex) => ex.problemOrCase.length > 0 || ex.stepByStepSolution.length > 0)
    : undefined;

  const cleanPitfalls = Array.isArray(sec.commonPitfalls)
    ? sec.commonPitfalls
        .filter((p) => p && p.misconception && p.correction)
        .map((p) => ({
          misconception: sanitizeStudyGuideText(String(p.misconception)),
          correction: sanitizeStudyGuideText(String(p.correction)),
        }))
        .filter((p) => p.misconception.length > 0 && p.correction.length > 0)
    : undefined;

  return {
    ...sec,
    title: sanitizeStudyGuideText(sec.title),
    summary: sanitizeStudyGuideText(sec.summary),
    deepExplanation: sec.deepExplanation
      ? sanitizeStudyGuideText(sec.deepExplanation)
      : undefined,
    mechanismOrDerivation:
      cleanMechanism && cleanMechanism.length > 0 ? cleanMechanism : undefined,
    keyPoints: Array.isArray(sec.keyPoints)
      ? sec.keyPoints.map((kp) => sanitizeStudyGuideText(String(kp || ''))).filter(Boolean)
      : [],
    workedExamples:
      cleanExamples && cleanExamples.length > 0 ? cleanExamples : undefined,
    commonPitfalls:
      cleanPitfalls && cleanPitfalls.length > 0 ? cleanPitfalls : undefined,
    synthesisNote: sec.synthesisNote
      ? sanitizeStudyGuideText(sec.synthesisNote)
      : undefined,
    glossary: cleanGlossary,
    sourceExcerpt: sec.sourceExcerpt
      ? sanitizeStudyGuideText(sec.sourceExcerpt).slice(0, 280)
      : undefined,
  };
}

function normalizeCriticVerdictStrict(raw: unknown): CriticVerdict {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'pass' || s === 'approved') return 'pass';
  if (s === 'revise' || s === 'needs_revision' || s === 'improve') return 'revise';
  if (s === 'reject') return 'reject';
  return 'unverified';
}

export function parseStrictGuideCriticPayload(
  rawContent: string,
  sectionCount: number
): ParsedGuideCriticResult {
  if (!rawContent || !rawContent.trim()) {
    return {
      verdict: 'unverified',
      overallNote: 'Respons kritikus kosong.',
      sectionFindings: [],
      parseError: true,
    };
  }

  let parsed: {
    overallVerdict?: unknown;
    verdict?: unknown;
    overallNote?: unknown;
    note?: unknown;
    sectionFindings?: Array<{
      sectionIndex?: unknown;
      verdict?: unknown;
      missingNuances?: unknown;
      concreteUpgrade?: unknown;
    }>;
  } | null = null;

  try {
    parsed = parseJsonResilient(rawContent);
  } catch {
    parsed = null;
  }

  if (!parsed || typeof parsed !== 'object') {
    const salvaged = salvageArrayItems<{
      sectionIndex?: unknown;
      verdict?: unknown;
      missingNuances?: unknown;
      concreteUpgrade?: unknown;
    }>(rawContent, 'sectionFindings');

    if (salvaged.length === 0) {
      return {
        verdict: 'unverified',
        overallNote: 'JSON audit kritikus tidak valid/terpotong.',
        sectionFindings: [],
        parseError: true,
      };
    }
    parsed = { sectionFindings: salvaged };
  }

  const findings: GuideCriticSectionFinding[] = Array.isArray(parsed.sectionFindings)
    ? parsed.sectionFindings
        .map((f) => {
          const idxRaw = Number(f?.sectionIndex);
          if (!Number.isFinite(idxRaw) || idxRaw < 0 || idxRaw >= sectionCount) {
            return null;
          }
          const v = normalizeCriticVerdictStrict(f?.verdict);
          if (v === 'unverified') return null;
          return {
            sectionIndex: Math.round(idxRaw),
            verdict: v,
            missingNuances: f?.missingNuances ? String(f.missingNuances).trim() : undefined,
            concreteUpgrade: f?.concreteUpgrade ? String(f.concreteUpgrade).trim() : undefined,
          };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null)
    : [];

  let overallVerdict = normalizeCriticVerdictStrict(
    parsed.overallVerdict ?? parsed.verdict
  );

  // Fail-closed: if overallVerdict missing/invalid and findings don't cover decisions, treat as unverified
  if (overallVerdict === 'unverified') {
    if (findings.some((f) => f.verdict === 'reject')) {
      overallVerdict = 'reject';
    } else if (findings.some((f) => f.verdict === 'revise')) {
      overallVerdict = 'revise';
    } else if (findings.length >= Math.max(1, sectionCount)) {
      overallVerdict = 'pass';
    } else {
      return {
        verdict: 'unverified',
        overallNote: 'Kritikus tidak menyertakan putusan yang valid.',
        sectionFindings: findings,
        parseError: true,
      };
    }
  }

  // Never allow overallVerdict='pass' if any section was flagged revise or reject
  if (findings.some((f) => f.verdict === 'reject')) {
    overallVerdict = 'reject';
  } else if (findings.some((f) => f.verdict === 'revise') && overallVerdict === 'pass') {
    overallVerdict = 'revise';
  }

  const overallNote = String(parsed.overallNote ?? parsed.note ?? '').trim();

  return {
    verdict: overallVerdict,
    overallNote:
      overallNote ||
      (overallVerdict === 'pass'
        ? 'Seluruh bagian dinilai memadai dan akurat terhadap sumber.'
        : 'Ditemukan bagian yang masih dapat diperdalam atau diperjelas.'),
    sectionFindings: findings,
  };
}

export function parseStrictGuideReconcilerPayload(
  rawContent: string,
  maxSectionIndex: number
): ParsedGuideReconcilerResult {
  if (!rawContent || !rawContent.trim()) {
    return { revisedSections: [], parseError: true };
  }

  let parsed: {
    improvedOverview?: unknown;
    conceptConnections?: unknown;
    revisedSections?: Array<Record<string, unknown>>;
    reconcilerNote?: unknown;
  } | null = null;

  try {
    parsed = parseJsonResilient(rawContent);
  } catch {
    parsed = null;
  }

  if (!parsed || typeof parsed !== 'object') {
    const salvaged = salvageArrayItems<Record<string, unknown>>(
      rawContent,
      'revisedSections'
    );
    if (salvaged.length === 0) {
      return { revisedSections: [], parseError: true };
    }
    parsed = { revisedSections: salvaged };
  }

  const rawList = Array.isArray(parsed.revisedSections) ? parsed.revisedSections : [];
  const revisedSections: ReconciledStudyGuidePatch[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const idx = Number(item.sectionIndex);
    if (!Number.isFinite(idx) || idx < 0 || idx > maxSectionIndex) continue;

    const patch: ReconciledStudyGuidePatch = {
      sectionIndex: Math.round(idx),
    };
    if (typeof item.title === 'string' && item.title.trim()) {
      patch.title = item.title.trim();
    }
    if (typeof item.summary === 'string' && item.summary.trim()) {
      patch.summary = item.summary.trim();
    }
    if (typeof item.deepExplanation === 'string' && item.deepExplanation.trim()) {
      patch.deepExplanation = item.deepExplanation.trim();
    }
    if (Array.isArray(item.mechanismOrDerivation)) {
      const steps = item.mechanismOrDerivation
        .map((s) => String(s ?? '').trim())
        .filter(Boolean);
      if (steps.length > 0) patch.mechanismOrDerivation = steps;
    }
    if (Array.isArray(item.keyPoints)) {
      const pts = item.keyPoints.map((k) => String(k ?? '').trim()).filter(Boolean);
      if (pts.length > 0) patch.keyPoints = pts;
    }
    if (Array.isArray(item.workedExamples)) {
      const exs = item.workedExamples
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => ({
          title: String(e.title || 'Contoh Kasus').trim(),
          problemOrCase: String(e.problemOrCase || '').trim(),
          stepByStepSolution: Array.isArray(e.stepByStepSolution)
            ? e.stepByStepSolution.map((st) => String(st ?? '').trim()).filter(Boolean)
            : [],
          takeaway: e.takeaway ? String(e.takeaway).trim() : undefined,
        }))
        .filter((e) => e.problemOrCase.length > 0 || e.stepByStepSolution.length > 0);
      if (exs.length > 0) patch.workedExamples = exs;
    }
    if (Array.isArray(item.commonPitfalls)) {
      const pitfalls = item.commonPitfalls
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => ({
          misconception: String(p.misconception || '').trim(),
          correction: String(p.correction || '').trim(),
        }))
        .filter((p) => p.misconception.length > 0 && p.correction.length > 0);
      if (pitfalls.length > 0) patch.commonPitfalls = pitfalls;
    }
    if (typeof item.synthesisNote === 'string' && item.synthesisNote.trim()) {
      patch.synthesisNote = item.synthesisNote.trim();
    }
    if (Array.isArray(item.glossary)) {
      const gloss = item.glossary
        .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
        .map((g) => ({
          term: String(g.term || '').trim(),
          definition: String(g.definition || '').trim(),
        }))
        .filter((g) => g.term.length > 0 && g.definition.length > 0);
      if (gloss.length > 0) patch.glossary = gloss;
    }

    const hasMeaningfulPatch =
      Boolean(patch.deepExplanation) ||
      Boolean(patch.workedExamples?.length) ||
      Boolean(patch.commonPitfalls?.length) ||
      Boolean(patch.mechanismOrDerivation?.length) ||
      Boolean(patch.keyPoints?.length) ||
      Boolean(patch.summary);

    if (hasMeaningfulPatch) {
      revisedSections.push(patch);
    }
  }

  const conceptConnections = Array.isArray(parsed.conceptConnections)
    ? parsed.conceptConnections.map((c) => String(c ?? '').trim()).filter(Boolean)
    : undefined;

  return {
    improvedOverview:
      typeof parsed.improvedOverview === 'string' && parsed.improvedOverview.trim()
        ? parsed.improvedOverview.trim()
        : undefined,
    conceptConnections:
      conceptConnections && conceptConnections.length > 0
        ? conceptConnections
        : undefined,
    revisedSections,
    reconcilerNote:
      typeof parsed.reconcilerNote === 'string' && parsed.reconcilerNote.trim()
        ? parsed.reconcilerNote.trim()
        : undefined,
  };
}

export function computeStudyGuideOverallStatus(params: {
  depthVerdict: CriticVerdict;
  pedagogyVerdict: CriticVerdict;
  reconcilerDecision: 'not_required' | 'reconciled' | 'unverified';
  revisedCount: number;
}): StudyGuideAuditStatus {
  if (params.depthVerdict === 'unverified' || params.pedagogyVerdict === 'unverified') {
    return 'unverified';
  }
  if (
    params.depthVerdict === 'pass' &&
    params.pedagogyVerdict === 'pass' &&
    params.reconcilerDecision === 'not_required'
  ) {
    return 'pass';
  }
  if (params.reconcilerDecision === 'reconciled' && params.revisedCount > 0) {
    return 'reconciled';
  }
  return 'unverified';
}

function extractAuditKeywords(text: string): string[] {
  return Array.from(
    new Set(
      (text || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .split(' ')
        .filter((w) => w.length >= 4)
    )
  ).slice(0, 12);
}

function extractBestWindowFromSegment(segment: string, keywords: string[], windowBudget: number): string {
  const trimmed = (segment || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= windowBudget || keywords.length === 0) {
    return trimmed.slice(0, windowBudget);
  }

  const windowCount = Math.ceil(trimmed.length / windowBudget);
  let bestStart = 0;
  let bestScore = -1;
  for (let i = 0; i < windowCount; i++) {
    const start = i * windowBudget;
    const sliceLower = trimmed.slice(start, start + windowBudget).toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (sliceLower.includes(kw)) score += kw.length >= 7 ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }
  return trimmed.slice(bestStart, bestStart + windowBudget);
}

export function buildCompactSourceContextForAudit(
  sourceSegments: string[],
  sections: StudyGuideSection[] = [],
  knowledgeGraph?: KnowledgeGraphData | null,
  maxTotalChars = 12000
): string {
  if (sourceSegments.length === 0 && !knowledgeGraph?.evidence?.length) return '';

  const parts: string[] = [];
  let usedChars = 0;

  // 1. Section-targeted passages across ALL source segments (spanning early, middle, and late pages)
  const kgEvidenceMap = new Map((knowledgeGraph?.evidence || []).map((e) => [e.id, e]));
  const selectedSegmentIndices = new Set<number>();

  if (sections.length > 0 && sourceSegments.length > 0) {
    const perSecBudget = Math.max(
      700,
      Math.min(1800, Math.floor((maxTotalChars * 0.65) / Math.max(1, sections.length)))
    );

    sections.forEach((sec, secIdx) => {
      if (usedChars >= maxTotalChars * 0.72) return;
      const keywords = extractAuditKeywords(
        `${sec.title} ${sec.summary} ${(sec.keyPoints || []).join(' ')}`
      );

      let bestSegIdx = Math.min(secIdx, sourceSegments.length - 1);
      let bestScore = -1;
      sourceSegments.forEach((seg, segIdx) => {
        const segLower = seg.toLowerCase();
        let score = 0;
        if (sec.sourceExcerpt && segLower.includes(sec.sourceExcerpt.toLowerCase().slice(0, 36))) {
          score += 10;
        }
        if (sec.sourcePageNumber && segLower.includes(`halaman ${sec.sourcePageNumber}`)) {
          score += 8;
        }
        for (const kw of keywords) {
          if (segLower.includes(kw)) score += kw.length >= 7 ? 2 : 1;
        }
        if (score > bestScore) {
          bestScore = score;
          bestSegIdx = segIdx;
        }
      });

      selectedSegmentIndices.add(bestSegIdx);
      const excerpt = extractBestWindowFromSegment(
        sourceSegments[bestSegIdx] || '',
        keywords,
        perSecBudget
      );
      const evSnippets = (sec.evidenceIds || [])
        .map((eid) => kgEvidenceMap.get(eid))
        .filter((ev): ev is NonNullable<typeof ev> => Boolean(ev))
        .slice(0, 2)
        .map(
          (ev) =>
            `  • [Bukti ${ev.id}${ev.verified ? ', verified' : ''}${ev.sourcePageNumber ? `, Hal.${ev.sourcePageNumber}` : ''}]: ${ev.content.slice(0, 180)}`
        )
        .join('\n');

      const block = `[Konteks Bab #${secIdx + 1}: ${sec.title} | Segmen ${bestSegIdx + 1}/${sourceSegments.length}]\n${excerpt}${evSnippets ? `\n${evSnippets}` : ''}`;
      if (usedChars + block.length <= maxTotalChars) {
        parts.push(block);
        usedChars += block.length + 6;
      }
    });
  }

  // 2. Ensure unvisited segments across the full document remain represented within remaining budget
  const remainingSegIndices = sourceSegments
    .map((_, idx) => idx)
    .filter((idx) => !selectedSegmentIndices.has(idx));

  if (remainingSegIndices.length > 0 && usedChars < maxTotalChars - 400) {
    const remBudget = Math.max(
      450,
      Math.floor((maxTotalChars - usedChars) / remainingSegIndices.length)
    );
    for (const segIdx of remainingSegIndices) {
      if (usedChars >= maxTotalChars - 200) break;
      const segText = (sourceSegments[segIdx] || '').trim().slice(0, remBudget);
      if (!segText) continue;
      const block = `[Sumber Segmen ${segIdx + 1}/${sourceSegments.length}]\n${segText}`;
      const truncated = block.slice(0, maxTotalChars - usedChars);
      parts.push(truncated);
      usedChars += truncated.length + 6;
    }
  } else if (parts.length === 0 && sourceSegments.length > 0) {
    const perSegBudget = Math.max(900, Math.floor(maxTotalChars / sourceSegments.length));
    return sourceSegments
      .map((seg, i) => `[Sumber Segmen ${i + 1}]\n${seg.slice(0, perSegBudget)}`)
      .join('\n\n---\n\n')
      .slice(0, maxTotalChars);
  }

  return parts.join('\n\n---\n\n').slice(0, maxTotalChars);
}

function serializeSectionsForCritics(sections: StudyGuideSection[]): string {
  return JSON.stringify(
    sections.map((sec, idx) => ({
      sectionIndex: idx,
      title: sec.title,
      summary: sec.summary,
      deepExplanation: sec.deepExplanation || '',
      mechanismOrDerivation: sec.mechanismOrDerivation || [],
      keyPoints: sec.keyPoints || [],
      workedExamples: sec.workedExamples || [],
      commonPitfalls: sec.commonPitfalls || [],
      synthesisNote: sec.synthesisNote || '',
      glossaryCount: sec.glossary?.length || 0,
    }))
  );
}

export async function runStudyGuideAuditCouncil(
  params: RunStudyGuideAuditCouncilParams
): Promise<RunStudyGuideAuditCouncilResult> {
  const {
    overview,
    conceptConnections,
    sections,
    sourceSegments,
    knowledgeGraph,
    language,
    authorSlot,
    authorModel,
    depthCriticSlot,
    depthCriticModel,
    pedagogyCriticSlot,
    pedagogyCriticModel,
    reconcilerSlot,
    reconcilerModel,
    callAgent,
    onProgress,
    onTraceEvent,
  } = params;

  const langRule =
    language === 'en'
      ? 'Write all feedback and rewritten Study Guide fields in clear academic English.'
      : language === 'id'
      ? 'Tulis seluruh catatan audit dan isi Study Guide yang diperbaiki dalam Bahasa Indonesia akademis yang jelas dan mendalam.'
      : 'Match the dominant academic language of the source material (Indonesian or English) consistently.';

  const sanitizedSections = sections.map(sanitizeStudyGuideSection);
  const katexErrorsBySection = new Map<number, string[]>();
  sanitizedSections.forEach((sec, idx) => {
    const errs = collectStudyGuideSectionKatexErrors(sec);
    if (errs.length > 0) {
      katexErrorsBySection.set(idx, errs);
    }
  });
  const compactSource = buildCompactSourceContextForAudit(
    sourceSegments,
    sanitizedSections,
    knowledgeGraph
  );
  const serializedSections = serializeSectionsForCritics(sanitizedSections);

  onProgress?.(
    `Dewan Study Guide: Kritikus Kedalaman (Slot ${depthCriticSlot}) & Kritikus Pedagogi (Slot ${pedagogyCriticSlot}) mengaudit paralel...`
  );

  // Agent 2: Depth & Source Accuracy Critic
  const depthSystemPrompt = `You are Agent 2: Depth & Source Accuracy Critic in a Study Guide editorial council.
${langRule}
Your mission is to PREVENT OVERSIMPLIFICATION and factual gaps against the original source material.
Inspect every section (0..${sanitizedSections.length - 1}) carefully:
- Did the Author flatten complex mechanisms, proofs, formulas, boundary conditions, exceptions, reactions, or causal chains into shallow 2-sentence blurbs?
- Is "deepExplanation" genuinely thorough (>= 2 substantive paragraphs when source material has technical depth), or missing/too brief?
- Are claims faithful to the source material without invented contradictions?
Return ONLY valid JSON:
{
  "overallVerdict": "pass" | "revise" | "reject",
  "overallNote": "1-2 sentence audit verdict summarizing rigor & source fidelity",
  "sectionFindings": [
    {
      "sectionIndex": 0,
      "verdict": "pass" | "revise" | "reject",
      "missingNuances": "Specific formulas, edge cases, mechanisms, or boundary conditions omitted or oversimplified",
      "concreteUpgrade": "Actionable instruction on what must be expanded or restored"
    }
  ]
}`;

  const depthUserPrompt = `OVERVIEW:\n${overview}\n\nSECTIONS TO AUDIT:\n${serializedSections}\n\nORIGINAL SOURCE EXCERPTS:\n${compactSource}`;

  // Agent 3: Pedagogical Clarity, Worked Examples & Visual Critic
  const pedagogySystemPrompt = `You are Agent 3: Pedagogical Clarity & Learning Utility Critic in a Study Guide editorial council.
${langRule}
Your mission is to verify that a student studying independently can ACTUALLY master complex concepts from this guide.
Inspect every section (0..${sanitizedSections.length - 1}) carefully:
- Does each section include concrete step-by-step "workedExamples" (not vague hand-waving)?
- Does each section surface real "commonPitfalls" (misconception -> why wrong / exact boundary)?
- Is "mechanismOrDerivation" clear step-by-step when rules/processes apply?
- Is KaTeX formatting crisp? Flag any section for revision if matrices use raw bracket lists like [[2, 0, 1], [4, -1, 3]] instead of \\\\begin{pmatrix}...\\\\end{pmatrix}, if Indonesian/English prose words ("dengan", "dan", "atau") are glued naked inside $...$/$$...$$ without \\\\text{...}, if KATEX COMPILER ERRORS are listed below, or if formulas are crammed mid-sentence instead of $$...$$ display lines.
Return ONLY valid JSON:
{
  "overallVerdict": "pass" | "revise" | "reject",
  "overallNote": "1-2 sentence pedagogical verdict on worked examples, pitfalls, clarity & studyability",
  "sectionFindings": [
    {
      "sectionIndex": 0,
      "verdict": "pass" | "revise" | "reject",
      "missingNuances": "Missing worked example, weak misconception warning, unclear step, or formatting/glossary gap",
      "concreteUpgrade": "Specific pedagogical improvement needed"
    }
  ]
}`;

  const katexReportBlock =
    katexErrorsBySection.size > 0
      ? `\n\nKATEX COMPILER ERRORS DETECTED (MUST FLAG & FIX):\n${Array.from(
          katexErrorsBySection.entries()
        )
          .map(([idx, errs]) => `Section ${idx}: ${errs.join('; ')}`)
          .join('\n')}`
      : '';

  const pedagogyUserPrompt = `OVERVIEW:\n${overview}\n\nCONCEPT CONNECTIONS:\n${JSON.stringify(
    conceptConnections || []
  )}\n\nSECTIONS TO AUDIT:\n${serializedSections}${katexReportBlock}`;

  const [depthOutcome, pedagogyOutcome] = await Promise.all([
    (async () => {
      try {
        const res = await callAgent({
          role: 'depth_critic',
          preferredSlot: depthCriticSlot,
          systemPrompt: depthSystemPrompt,
          userPrompt: depthUserPrompt,
          maxTokens: 3200,
          temperature: 0.2,
        });
        const parsed = parseStrictGuideCriticPayload(
          res.content,
          sanitizedSections.length
        );
        return {
          parsed,
          usedSlot: res.usedSlotIndex,
          modelId: res.modelId,
          latencyMs: res.latencyMs,
        };
      } catch (err) {
        if (isAbortError(err)) throw err;
        return {
          parsed: {
            verdict: 'unverified' as CriticVerdict,
            overallNote:
              err instanceof Error
                ? `Kritikus Kedalaman gagal: ${err.message}`
                : 'Kritikus Kedalaman gagal dihubungi.',
            sectionFindings: [],
            parseError: true,
          },
          usedSlot: depthCriticSlot,
          modelId: depthCriticModel,
          latencyMs: undefined,
        };
      }
    })(),
    (async () => {
      try {
        const res = await callAgent({
          role: 'pedagogy_critic',
          preferredSlot: pedagogyCriticSlot,
          systemPrompt: pedagogySystemPrompt,
          userPrompt: pedagogyUserPrompt,
          maxTokens: 3200,
          temperature: 0.2,
        });
        const parsed = parseStrictGuideCriticPayload(
          res.content,
          sanitizedSections.length
        );
        return {
          parsed,
          usedSlot: res.usedSlotIndex,
          modelId: res.modelId,
          latencyMs: res.latencyMs,
        };
      } catch (err) {
        if (isAbortError(err)) throw err;
        return {
          parsed: {
            verdict: 'unverified' as CriticVerdict,
            overallNote:
              err instanceof Error
                ? `Kritikus Pedagogi gagal: ${err.message}`
                : 'Kritikus Pedagogi gagal dihubungi.',
            sectionFindings: [],
            parseError: true,
          },
          usedSlot: pedagogyCriticSlot,
          modelId: pedagogyCriticModel,
          latencyMs: undefined,
        };
      }
    })(),
  ]);

  onTraceEvent?.({
    id: makeGuideTraceId('sg-depth'),
    timestamp: Date.now(),
    phase: 'critic_substance',
    agentRole: 'substance_critic',
    slotIndex: depthOutcome.usedSlot,
    modelId: depthOutcome.modelId,
    batchLabel: 'Audit Study Guide',
    title: 'Agen 2 · Kritikus Kedalaman & Sumber (Study Guide)',
    critiqueVerdict: depthOutcome.parsed.verdict,
    detail: depthOutcome.parsed.overallNote,
    latencyMs: depthOutcome.latencyMs,
  });

  onTraceEvent?.({
    id: makeGuideTraceId('sg-ped'),
    timestamp: Date.now(),
    phase: 'critic_editorial',
    agentRole: 'editorial_critic',
    slotIndex: pedagogyOutcome.usedSlot,
    modelId: pedagogyOutcome.modelId,
    batchLabel: 'Audit Study Guide',
    title: 'Agen 3 · Kritikus Kejelasan & Pedagogi (Study Guide)',
    critiqueVerdict: pedagogyOutcome.parsed.verdict,
    detail: pedagogyOutcome.parsed.overallNote,
  });

  // Deterministic anti-oversimplification guard:
  // Identify flagged section indices from either critic OR any section clearly missing deep content when source is rich
  const flaggedSet = new Set<number>();
  for (const f of depthOutcome.parsed.sectionFindings) {
    if (f.verdict === 'revise' || f.verdict === 'reject') {
      flaggedSet.add(f.sectionIndex);
    }
  }
  for (const f of pedagogyOutcome.parsed.sectionFindings) {
    if (f.verdict === 'revise' || f.verdict === 'reject') {
      flaggedSet.add(f.sectionIndex);
    }
  }

  // If overall critic verdict is revise/reject without explicit sectionIndices, flag thinnest sections
  const eitherRequestedRevision =
    depthOutcome.parsed.verdict === 'revise' ||
    depthOutcome.parsed.verdict === 'reject' ||
    pedagogyOutcome.parsed.verdict === 'revise' ||
    pedagogyOutcome.parsed.verdict === 'reject';

  const sourceCharCount = sourceSegments.reduce((acc, s) => acc + s.length, 0);
  if (eitherRequestedRevision && flaggedSet.size === 0) {
    sanitizedSections.forEach((_, idx) => flaggedSet.add(idx));
  } else if (sourceCharCount >= 600) {
    sanitizedSections.forEach((sec, idx) => {
      const deepLen = (sec.deepExplanation || '').trim().length;
      const hasExample = (sec.workedExamples?.length || 0) > 0;
      const hasPitfall = (sec.commonPitfalls?.length || 0) > 0;
      if (deepLen < 120 || (!hasExample && !hasPitfall)) {
        flaggedSet.add(idx);
      }
    });
  }

  // Guarantee any section with residual KaTeX compiler errors is routed to Agent 4 Chief Editor for repair
  for (const idx of katexErrorsBySection.keys()) {
    flaggedSet.add(idx);
  }

  const flaggedIndices = Array.from(flaggedSet).sort((a, b) => a - b);

  let nextOverview = sanitizeStudyGuideText(overview);
  let nextConnections = conceptConnections?.map(sanitizeStudyGuideText).filter(Boolean);
  const finalSections = [...sanitizedSections];

  let reconcilerDecision: 'not_required' | 'reconciled' | 'unverified' =
    flaggedIndices.length === 0 ? 'not_required' : 'unverified';
  let reconcilerNote =
    flaggedIndices.length === 0
      ? 'Kedua kritikus menyetujui kedalaman dan kejelasan Study Guide tanpa perlu revisi.'
      : 'Menunggu pendalaman Editor Utama.';
  let usedReconcilerSlot = reconcilerSlot;
  let usedReconcilerModel = reconcilerModel;
  let revisedIndices: number[] = [];

  if (flaggedIndices.length === 0) {
    if (
      depthOutcome.parsed.verdict === 'unverified' ||
      pedagogyOutcome.parsed.verdict === 'unverified'
    ) {
      reconcilerDecision = 'unverified';
      reconcilerNote =
        'Salah satu kritikus Study Guide gagal merespons sehingga kelengkapan belum dapat diverifikasi penuh.';
    }
  } else {
    onProgress?.(
      `Agen 4 Editor Utama (Slot ${reconcilerSlot}) memperdalam ${flaggedIndices.length} bagian Study Guide berdasarkan masukan 2 kritikus...`
    );

    const flaggedPayload = flaggedIndices.map((idx) => ({
      sectionIndex: idx,
      currentSection: sanitizedSections[idx],
      katexCompilerErrors: katexErrorsBySection.get(idx) || undefined,
      depthCriticFeedback:
        depthOutcome.parsed.sectionFindings.find((f) => f.sectionIndex === idx) ||
        null,
      pedagogyCriticFeedback:
        pedagogyOutcome.parsed.sectionFindings.find((f) => f.sectionIndex === idx) ||
        null,
    }));

    const reconcilerSystemPrompt = `You are Agent 4: Chief Editor & Reconciler of a textbook-grade Study Guide council.
${langRule}
You received flagged sections from Agent 1 (Author) along with critiques from Agent 2 (Depth & Source Critic) and Agent 3 (Pedagogical Clarity Critic).
YOUR TASK: Deepen, repair, and enrich EVERY flagged section so that complex concepts are NEVER oversimplified.
Mandatory standards for every revised section:
1. "deepExplanation": Write 2–4 thorough, multi-paragraph textbook explanations preserving mechanisms, conditions, formulas (on separate $$...$$ lines), exceptions, and ==key stabilo highlights==.
2. "mechanismOrDerivation": Provide ordered step-by-step derivation, mechanism, or logical workflow whenever applicable.
3. "workedExamples": Include 1–2 concrete worked case walkthroughs with explicit "stepByStepSolution" array and "takeaway".
4. "commonPitfalls": Include 1–2 explicit misconception vs exact correction pairs.
5. "keyPoints" (4–6 dense takeaways), "synthesisNote", and "glossary" (3–5 domain terms).
6. STRICT KATEX & MATRIX FORMATTING (escape backslashes cleanly inside JSON):
   - Always format matrices with \\\\begin{pmatrix} a & b \\\\\\\\ c & d \\\\end{pmatrix} (or \\\\begin{vmatrix} for determinants) inside $$...$$ or $...$. NEVER write Python/JS array literals like P = [[2, 0, 1], [4, -1, 3]] or [1, 2; 3, 4].
   - NEVER leave Indonesian/English words ("dengan", "dan", "atau", "untuk", "where", "and") naked inside $...$ or $$...$$ (which causes KaTeX to glue words to variables like "dengan1" or "mdan1")! Either keep prose words OUTSIDE $...$ (e.g. "$A = (a_{ij})$, dengan $1 \\\\le i \\\\le m$ dan $1 \\\\le j \\\\le n$") OR wrap them inside \\\\text{ dengan }.
   - Wrap individual math/matrix variables ($A$, $B$, $P$, $Q$, $m$, $n$, $i$, $j$, $k$) consistently in $...$ across prose and stepByStepSolution.
7. Do NOT invent facts outside the source material. Keep exact sectionIndex values.
Return ONLY valid JSON:
{
  "improvedOverview": "Optional enriched 4-5 sentence framing if needed",
  "conceptConnections": ["Cross-section conceptual link 1", "Link 2"],
  "reconcilerNote": "Concise summary of depth & clarity upgrades made",
  "revisedSections": [
    {
      "sectionIndex": 0,
      "title": "Section title",
      "summary": "2-3 sentence orientation lead",
      "deepExplanation": "Rich multi-paragraph explanation...",
      "mechanismOrDerivation": ["Step 1...", "Step 2..."],
      "keyPoints": ["Takeaway 1", "Takeaway 2", "Takeaway 3", "Takeaway 4"],
      "workedExamples": [
        {
          "title": "Worked case title",
          "problemOrCase": "Concrete setup or question...",
          "stepByStepSolution": ["Step 1...", "Step 2..."],
          "takeaway": "Core insight"
        }
      ],
      "commonPitfalls": [
        {
          "misconception": "Typical wrong intuition...",
          "correction": "Why wrong & exact rule..."
        }
      ],
      "synthesisNote": "Connection to broader framework or exam traps",
      "glossary": [{ "term": "Term", "definition": "Precise definition" }]
    }
  ]
}`;

    const reconcilerUserPrompt = `DEPTH CRITIC OVERALL NOTE: ${depthOutcome.parsed.overallNote}
PEDAGOGY CRITIC OVERALL NOTE: ${pedagogyOutcome.parsed.overallNote}

CURRENT OVERVIEW:
${overview}

FLAGGED SECTIONS + CRITIC FEEDBACK:
${JSON.stringify(flaggedPayload)}

SOURCE MATERIAL EXCERPTS:
${compactSource}`;

    try {
      const recRes = await callAgent({
        role: 'chief_editor',
        preferredSlot: reconcilerSlot,
        systemPrompt: reconcilerSystemPrompt,
        userPrompt: reconcilerUserPrompt,
        maxTokens: 8200,
        temperature: 0.25,
      });

      usedReconcilerSlot = recRes.usedSlotIndex;
      usedReconcilerModel = recRes.modelId;

      const parsedRec = parseStrictGuideReconcilerPayload(
        recRes.content,
        sanitizedSections.length - 1
      );

      if (parsedRec.improvedOverview) {
        nextOverview = sanitizeStudyGuideText(parsedRec.improvedOverview);
      }
      if (parsedRec.conceptConnections && parsedRec.conceptConnections.length > 0) {
        nextConnections = parsedRec.conceptConnections.map(sanitizeStudyGuideText);
      }

      const appliedSet = new Set<number>();
      for (const patch of parsedRec.revisedSections) {
        const idx = patch.sectionIndex;
        const existing = finalSections[idx];
        if (!existing) continue;

        finalSections[idx] = sanitizeStudyGuideSection({
          ...existing,
          title: patch.title || existing.title,
          summary: patch.summary || existing.summary,
          deepExplanation: patch.deepExplanation || existing.deepExplanation,
          mechanismOrDerivation:
            patch.mechanismOrDerivation || existing.mechanismOrDerivation,
          keyPoints: patch.keyPoints || existing.keyPoints,
          workedExamples: patch.workedExamples || existing.workedExamples,
          commonPitfalls: patch.commonPitfalls || existing.commonPitfalls,
          synthesisNote: patch.synthesisNote || existing.synthesisNote,
          glossary:
            patch.glossary && patch.glossary.length > 0
              ? patch.glossary
              : existing.glossary,
        });
        appliedSet.add(idx);
      }

      revisedIndices = Array.from(appliedSet).sort((a, b) => a - b);

      // Fail-closed check: every flagged section requested by critics must be covered unless >6 sections (allow partial tracking cleanly)
      const allFlaggedCovered = flaggedIndices.every((idx) => appliedSet.has(idx));
      if (!parsedRec.parseError && revisedIndices.length > 0 && allFlaggedCovered) {
        reconcilerDecision = 'reconciled';
        reconcilerNote =
          parsedRec.reconcilerNote ||
          `Editor Utama memperdalam ${revisedIndices.length} bagian Study Guide berdasarkan masukan Kritikus Kedalaman & Pedagogi.`;
      } else if (!parsedRec.parseError && revisedIndices.length > 0) {
        reconcilerDecision = 'unverified';
        reconcilerNote = `Editor Utama memperbarui ${revisedIndices.length}/${flaggedIndices.length} bagian yang ditandai; sebagian masih belum terevisi penuh.`;
      } else {
        reconcilerDecision = 'unverified';
        reconcilerNote = 'Output rekonsiliasi Editor Utama tidak lengkap atau gagal diurai.';
      }

      onTraceEvent?.({
        id: makeGuideTraceId('sg-editor'),
        timestamp: Date.now(),
        phase: 'arbitrator',
        agentRole: 'arbitrator',
        slotIndex: usedReconcilerSlot,
        modelId: usedReconcilerModel,
        batchLabel: 'Audit Study Guide',
        title: 'Agen 4 · Editor Utama & Rekonsiliator (Study Guide)',
        critiqueVerdict: reconcilerDecision === 'reconciled' ? 'fixed' : 'unverified',
        detail: reconcilerNote,
        latencyMs: recRes.latencyMs,
      });
    } catch (err) {
      if (isAbortError(err)) throw err;
      reconcilerDecision = 'unverified';
      reconcilerNote =
        err instanceof Error
          ? `Editor Utama gagal: ${err.message}`
          : 'Editor Utama gagal memproses revisi Study Guide.';

      onTraceEvent?.({
        id: makeGuideTraceId('sg-editor-err'),
        timestamp: Date.now(),
        phase: 'arbitrator',
        agentRole: 'arbitrator',
        slotIndex: reconcilerSlot,
        modelId: reconcilerModel,
        batchLabel: 'Audit Study Guide',
        title: 'Agen 4 · Editor Utama & Rekonsiliator (Study Guide)',
        critiqueVerdict: 'unverified',
        detail: reconcilerNote,
      });
    }
  }

  const overallStatus = computeStudyGuideOverallStatus({
    depthVerdict: depthOutcome.parsed.verdict,
    pedagogyVerdict: pedagogyOutcome.parsed.verdict,
    reconcilerDecision,
    revisedCount: revisedIndices.length,
  });

  const auditSummary: StudyGuideAuditSummary = {
    overallStatus,
    authorSlot,
    authorModel,
    depthCriticSlot: depthOutcome.usedSlot,
    depthCriticModel: depthOutcome.modelId,
    depthVerdict: depthOutcome.parsed.verdict,
    depthNote: depthOutcome.parsed.overallNote,
    pedagogyCriticSlot: pedagogyOutcome.usedSlot,
    pedagogyCriticModel: pedagogyOutcome.modelId,
    pedagogyVerdict: pedagogyOutcome.parsed.verdict,
    pedagogyNote: pedagogyOutcome.parsed.overallNote,
    reconcilerSlot: flaggedIndices.length > 0 ? usedReconcilerSlot : undefined,
    reconcilerModel: flaggedIndices.length > 0 ? usedReconcilerModel : undefined,
    reconcilerDecision,
    reconcilerNote,
    revisedSectionIndices: revisedIndices.length > 0 ? revisedIndices : undefined,
    auditedAt: Date.now(),
  };

  return {
    overview: nextOverview,
    conceptConnections:
      nextConnections && nextConnections.length > 0 ? nextConnections : undefined,
    sections: finalSections,
    auditSummary,
  };
}

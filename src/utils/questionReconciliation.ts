import {
  ConceptMappingConfidence,
  ConceptMappingSource,
  KnowledgeGraphData,
  KnowledgeNode,
  QuestionItem,
  QuestionReconciliationStatus,
  StudyGuideSection,
  StudySet,
} from '../types';
import {
  ConceptIdentityRegistry,
  findPrerequisiteAncestors,
  updateKnowledgeGraphMastery,
} from './knowledgeGraph';
import { isQuestionAnswered, isQuestionCorrect } from './questionHelpers';

export interface QuestionConceptResolution {
  targetConceptIds: string[];
  candidateConceptIds?: string[];
  conceptMappingStatus: ConceptMappingConfidence;
  conceptMappingConfidence: number;
  conceptMappingSource: ConceptMappingSource;
  matchedNodes: KnowledgeNode[];
  isAmbiguous: boolean;
}

export interface ReconcileQuestionsResult {
  questions: QuestionItem[];
  knowledgeGraph: KnowledgeGraphData;
  changedCount: number;
  reconciledCount: number;
  unmappedCount: number;
  masteryAppliedQuestionIds: string[];
}

const GENERIC_WORDS = new Set([
  'yang', 'dan', 'atau', 'dari', 'pada', 'untuk', 'dengan', 'dalam', 'adalah',
  'yaitu', 'sebagai', 'oleh', 'karena', 'jika', 'maka', 'akan', 'tidak',
  'konsep', 'materi', 'prinsip', 'hukum', 'rumus', 'dasar', 'utama', 'sistem',
  'proses', 'bagian', 'metode', 'contoh', 'nilai', 'jenis', 'faktor', 'soal',
  'konsekuensi', 'pengaruh', 'hubungan', 'penerapan', 'definisi', 'teori',
  'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'concept',
  'principle', 'formula', 'method', 'system', 'process', 'value', 'theory',
]);

function normalizeLexical(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeSubstantive(text: string): string[] {
  const norm = normalizeLexical(text);
  if (!norm) return [];
  return Array.from(
    new Set(
      norm
        .split(' ')
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w) && !/^\d+$/.test(w))
    )
  );
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholePhrase(haystackNorm: string, phraseNorm: string): boolean {
  if (!haystackNorm || !phraseNorm || phraseNorm.length < 4) return false;
  if (haystackNorm === phraseNorm) return true;
  const re = new RegExp(`(^| )${escapeRegExp(phraseNorm)}($| )`);
  return re.test(haystackNorm);
}

/**
 * Checks if a question's concept mapping is reliable enough to update mastery analytics.
 * Weak/ambiguous lexical guesses and unmapped questions MUST NOT pollute KG mastery.
 */
export function canProjectConceptMastery(q: QuestionItem): boolean {
  if (!q.targetConceptIds || q.targetConceptIds.length === 0) return false;
  if (q.conceptMappingStatus === 'unmapped') return false;
  if (q.conceptMappingStatus === 'inferred') {
    return typeof q.conceptMappingConfidence === 'number' && q.conceptMappingConfidence >= 0.76;
  }
  return true;
}

/**
 * Resolves question -> canonical KG node IDs with strict confidence gating and ambiguity detection.
 * Priority:
 * 1. Explicit valid canonical node IDs (preserved unless dangling)
 * 2. Exact unambiguous registry / alias / checklist-section match
 * 3. Precision-gated lexical heuristic (>= 0.72 & non-ambiguous winner)
 * 4. Fails cleanly to 'unmapped' with candidateConceptIds (never invents false link)
 */
export function resolveQuestionConceptMapping(
  question: Partial<QuestionItem>,
  kg: KnowledgeGraphData,
  studySet?: Pick<StudySet, 'studyGuide' | 'subjectFocus'> | null,
  options?: {
    preferredTargetConceptIds?: string[];
    mappingSourceHint?: ConceptMappingSource;
    minInferredConfidence?: number;
  }
): QuestionConceptResolution {
  const nodes = Array.isArray(kg?.nodes) ? kg.nodes : [];
  if (nodes.length === 0) {
    return {
      targetConceptIds: [],
      conceptMappingStatus: 'unmapped',
      conceptMappingConfidence: 0,
      conceptMappingSource: 'none',
      matchedNodes: [],
      isAmbiguous: false,
    };
  }

  const minInferred = options?.minInferredConfidence ?? 0.72;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const domainHint = (studySet?.subjectFocus || kg.subjectFocus || '').trim();

  // Helper to check normalized name uniqueness before accepting registry/label matches (homonym safety)
  const nodesMatchingNormalizedTerm = (term: string): KnowledgeNode[] => {
    const norm = ConceptIdentityRegistry.normalizeKey(term);
    if (!norm || norm.length < 3) return [];
    const hits: KnowledgeNode[] = [];
    for (const node of nodes) {
      const candidates = [
        node.label,
        node.canonicalName || '',
        ...(node.aliases || []),
      ]
        .map((c) => ConceptIdentityRegistry.normalizeKey(c))
        .filter(Boolean);
      if (candidates.includes(norm)) {
        hits.push(node);
      }
    }
    return hits;
  };

  // 1. Check explicit preferredTargetConceptIds or existing valid question.targetConceptIds
  const explicitRawIds = Array.from(
    new Set(
      [
        ...(options?.preferredTargetConceptIds || []),
        ...(question.targetConceptIds || []),
      ]
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  );

  const validExplicitNodes = explicitRawIds
    .map((id) => nodeById.get(id))
    .filter((n): n is KnowledgeNode => Boolean(n));

  // Do NOT overwrite an explicit/canonical/mindmap_drill mapping with weaker heuristics
  if (validExplicitNodes.length > 0 && question.conceptMappingStatus !== 'inferred') {
    const source: ConceptMappingSource =
      options?.mappingSourceHint ||
      (question.conceptMappingSource && question.conceptMappingSource !== 'none'
        ? question.conceptMappingSource
        : 'canonical_id');
    return {
      targetConceptIds: validExplicitNodes.map((n) => n.id),
      conceptMappingStatus: 'explicit',
      conceptMappingConfidence: 1,
      conceptMappingSource: source,
      matchedNodes: validExplicitNodes,
      isAmbiguous: false,
    };
  }

  // 2. Check if AI placed concept names/aliases in targetConceptIds (unambiguous registry match)
  const registry = ConceptIdentityRegistry.fromGraph(kg);
  const registryResolvedNodes: KnowledgeNode[] = [];
  const ambiguousCandidates = new Set<string>();

  for (const rawRef of explicitRawIds) {
    if (nodeById.has(rawRef)) continue;
    const directHits = nodesMatchingNormalizedTerm(rawRef);
    if (directHits.length === 1) {
      registryResolvedNodes.push(directHits[0]);
      continue;
    }
    if (directHits.length > 1) {
      // Try domain disambiguation if available
      const scoped = domainHint ? registry.resolveEntry(rawRef, domainHint) : null;
      if (scoped && (scoped.domainId || scoped.disambiguation)) {
        const node = nodeById.get(scoped.conceptId);
        if (node) {
          registryResolvedNodes.push(node);
          continue;
        }
      }
      directHits.forEach((h) => ambiguousCandidates.add(h.id));
    }
  }

  if (registryResolvedNodes.length > 0) {
    const uniq = Array.from(new Map(registryResolvedNodes.map((n) => [n.id, n])).values());
    return {
      targetConceptIds: uniq.map((n) => n.id),
      conceptMappingStatus: 'resolved',
      conceptMappingConfidence: 0.9,
      conceptMappingSource: 'registry_alias',
      matchedNodes: uniq,
      isAmbiguous: false,
    };
  }

  // 2b. Check coveredChecklistLabels + relatedSectionIndices against StudyGuide sections & KG labels
  const checklistLabels = (question.coveredChecklistLabels || [])
    .map((l) => String(l || '').trim())
    .filter(Boolean);

  for (const cl of checklistLabels) {
    const exactHits = nodesMatchingNormalizedTerm(cl);
    if (exactHits.length === 1) {
      return {
        targetConceptIds: [exactHits[0].id],
        conceptMappingStatus: 'resolved',
        conceptMappingConfidence: 0.88,
        conceptMappingSource: 'label_match',
        matchedNodes: [exactHits[0]],
        isAmbiguous: false,
      };
    }
  }

  // Check Study Guide section binding when question explicitly carries relatedSectionIndices
  const guideSections: StudyGuideSection[] = studySet?.studyGuide?.sections || [];
  if (
    guideSections.length > 0 &&
    Array.isArray(question.relatedSectionIndices) &&
    question.relatedSectionIndices.length > 0
  ) {
    const secIdx = question.relatedSectionIndices[0];
    const sec = guideSections[secIdx];
    if (sec?.conceptIds && sec.conceptIds.length === 1 && nodeById.has(sec.conceptIds[0])) {
      const n = nodeById.get(sec.conceptIds[0])!;
      return {
        targetConceptIds: [n.id],
        conceptMappingStatus: 'resolved',
        conceptMappingConfidence: 0.82,
        conceptMappingSource: 'post_gen_reconciliation',
        matchedNodes: [n],
        isAmbiguous: false,
      };
    }
  }

  // 3. Precision-gated lexical scorer across question stem, checklist labels, and explanations
  const primaryText = normalizeLexical(
    [
      question.question || '',
      ...checklistLabels,
    ].join(' ')
  );
  const secondaryText = normalizeLexical(
    [
      ...(question.explanationBullets || []),
      ...(question.solutionSteps || []),
      ...(question.misconceptionTags || []),
    ].join(' ')
  );
  const combinedHaystack = `${primaryText} ${secondaryText}`.trim();
  const questionTokens = new Set(tokenizeSubstantive(combinedHaystack));

  interface ScoredCandidate {
    node: KnowledgeNode;
    score: number;
    hasExactPhraseHit: boolean;
  }

  const scored: ScoredCandidate[] = [];

  for (const node of nodes) {
    const names = Array.from(
      new Set(
        [node.label, node.canonicalName || '', ...(node.aliases || [])]
          .map((s) => normalizeLexical(s))
          .filter((s) => s.length >= 3)
      )
    );

    let bestPhraseScore = 0;
    let hasExactPhraseHit = false;

    for (const nm of names) {
      const nameWords = nm.split(' ').filter(Boolean);
      const isAllGeneric = nameWords.every((w) => GENERIC_WORDS.has(w) || w.length < 4);

      if (containsWholePhrase(primaryText, nm)) {
        // Longer specific multi-word phrases earn higher confidence than 1 short generic word
        const bonus = nameWords.length >= 2 ? 0.92 : !isAllGeneric && nm.length >= 6 ? 0.84 : 0.62;
        if (bonus > bestPhraseScore) bestPhraseScore = bonus;
        if (bonus >= 0.8) hasExactPhraseHit = true;
      } else if (containsWholePhrase(secondaryText, nm)) {
        const bonus = nameWords.length >= 2 ? 0.82 : !isAllGeneric && nm.length >= 6 ? 0.74 : 0.55;
        if (bonus > bestPhraseScore) bestPhraseScore = bonus;
        if (bonus >= 0.78) hasExactPhraseHit = true;
      }
    }

    // Token coverage across label + keywords (weighted toward specific label tokens)
    const labelTokens = tokenizeSubstantive([node.label, node.canonicalName || ''].join(' '));
    const aliasKeywordTokens = tokenizeSubstantive(
      [...(node.aliases || []), ...(node.keywords || [])].join(' ')
    );

    let tokenScore = 0;
    if (labelTokens.length > 0) {
      const matchedLabelTokens = labelTokens.filter((t) => questionTokens.has(t));
      const labelRatio = matchedLabelTokens.length / labelTokens.length;
      if (labelTokens.length >= 2) {
        tokenScore = labelRatio >= 0.5 ? 0.45 + labelRatio * 0.38 : labelRatio * 0.45;
      } else if (matchedLabelTokens.length === 1) {
        // Single-token concept label needs supporting keyword match to cross confidence threshold
        const matchedKw = aliasKeywordTokens.filter((t) => questionTokens.has(t)).length;
        tokenScore = matchedKw >= 2 ? 0.75 : matchedKw === 1 ? 0.64 : 0.5;
      }
    } else if (aliasKeywordTokens.length >= 2) {
      const matchedKw = aliasKeywordTokens.filter((t) => questionTokens.has(t)).length;
      tokenScore = matchedKw >= 2 ? Math.min(0.7, 0.4 + matchedKw * 0.12) : 0;
    }

    // Slight domain match tie-breaker when question is scoped to the same domain
    let domainAdjust = 0;
    if (domainHint && node.domainId) {
      domainAdjust = node.domainId.toLowerCase() === domainHint.toLowerCase() ? 0.05 : -0.15;
    }

    const rawScore = Math.max(bestPhraseScore, tokenScore) + domainAdjust;
    const clampedScore = Math.max(0, Math.min(0.95, Number(rawScore.toFixed(3))));
    if (clampedScore >= 0.25) {
      scored.push({ node, score: clampedScore, hasExactPhraseHit });
    }
  }

  // Include explicit ambiguous refs at top of candidates
  for (const cid of ambiguousCandidates) {
    if (!scored.some((s) => s.node.id === cid)) {
      const n = nodeById.get(cid);
      if (n) scored.push({ node: n, score: 0.65, hasExactPhraseHit: false });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.node.confidence - a.node.confidence);
  const candidateConceptIds = scored.slice(0, 3).map((s) => s.node.id);

  if (scored.length === 0 || scored[0].score < minInferred) {
    return {
      targetConceptIds: [],
      candidateConceptIds: candidateConceptIds.length > 0 ? candidateConceptIds : undefined,
      conceptMappingStatus: 'unmapped',
      conceptMappingConfidence: scored[0]?.score ?? 0,
      conceptMappingSource: scored[0] ? 'lexical_heuristic' : 'none',
      matchedNodes: [],
      isAmbiguous: ambiguousCandidates.size > 1,
    };
  }

  const top = scored[0];
  const runnerUp = scored[1];

  // Ambiguity check:
  // If runner-up is very close AND not two legitimately distinct exact concepts in a multi-concept question
  const topNormLabel = ConceptIdentityRegistry.normalizeKey(top.node.label);
  const runnerNormLabel = runnerUp ? ConceptIdentityRegistry.normalizeKey(runnerUp.node.label) : '';
  const sameNameHomonymTie = Boolean(
    runnerUp && topNormLabel && topNormLabel === runnerNormLabel && top.score - runnerUp.score < 0.15
  );
  const weakRunnerUpTie = Boolean(
    runnerUp &&
      top.score - runnerUp.score < 0.1 &&
      !(top.hasExactPhraseHit && runnerUp.hasExactPhraseHit && topNormLabel !== runnerNormLabel)
  );

  if (sameNameHomonymTie || weakRunnerUpTie) {
    return {
      targetConceptIds: [],
      candidateConceptIds: candidateConceptIds.length > 0 ? candidateConceptIds : undefined,
      conceptMappingStatus: 'unmapped',
      conceptMappingConfidence: Number(Math.min(0.68, top.score).toFixed(2)),
      conceptMappingSource: 'lexical_heuristic',
      matchedNodes: [],
      isAmbiguous: true,
    };
  }

  // Valid inferred (or strong multi-concept) match
  const selected: ScoredCandidate[] = [top];
  for (let i = 1; i < Math.min(3, scored.length); i++) {
    const c = scored[i];
    if (
      c.score >= 0.8 &&
      c.hasExactPhraseHit &&
      ConceptIdentityRegistry.normalizeKey(c.node.label) !== topNormLabel
    ) {
      selected.push(c);
    }
  }

  // Preserve valid previously inferred IDs if score matches, or promote to resolved when exact phrase matched
  const isStrongPhraseResolution =
    selected.length === 1 && top.hasExactPhraseHit && top.score >= 0.88;

  return {
    targetConceptIds: selected.map((s) => s.node.id),
    candidateConceptIds: candidateConceptIds.length > selected.length ? candidateConceptIds : undefined,
    conceptMappingStatus: isStrongPhraseResolution ? 'resolved' : 'inferred',
    conceptMappingConfidence: Number(top.score.toFixed(2)),
    conceptMappingSource: options?.mappingSourceHint || 'post_gen_reconciliation',
    matchedNodes: selected.map((s) => s.node),
    isAmbiguous: false,
  };
}

function arraysEqual(a?: string[], b?: string[]): boolean {
  const aa = a || [];
  const bb = b || [];
  if (aa.length !== bb.length) return false;
  for (let i = 0; i < aa.length; i++) {
    if (aa[i] !== bb[i]) return false;
  }
  return true;
}

function numberArraysEqual(a?: number[], b?: number[]): boolean {
  const aa = a || [];
  const bb = b || [];
  if (aa.length !== bb.length) return false;
  for (let i = 0; i < aa.length; i++) {
    if (aa[i] !== bb[i]) return false;
  }
  return true;
}

/**
 * Reconciles QuestionItems against canonical KnowledgeGraphData AFTER zero-wait generation or KG updates.
 *
 * STRICT INVARIANTS:
 * - Strictly idempotent: running 2x/3x yields zero extra diffs or double-counted mastery.
 * - NEVER mutates question stem, options, correctIndex/correctIndices, solutionSteps, explanationBullets,
 *   user answers, correctness, flags, ratings, timestamps, or StudySet.mistakes.
 * - Skips/re-resolves dangling targetConceptIds cleanly without breaking answered questions.
 */
export function reconcileQuestionsWithKnowledgeGraph(
  questions: QuestionItem[],
  studySet: Pick<StudySet, 'id' | 'studyGuide' | 'subjectFocus' | 'materials'>,
  kg: KnowledgeGraphData,
  options?: {
    projectAnsweredMastery?: boolean;
  }
): ReconcileQuestionsResult {
  if (!kg || !Array.isArray(kg.nodes) || kg.nodes.length === 0) {
    return {
      questions,
      knowledgeGraph: kg,
      changedCount: 0,
      reconciledCount: 0,
      unmappedCount: 0,
      masteryAppliedQuestionIds: [],
    };
  }

  const targetGraphVersion = typeof kg.version === 'number' && kg.version >= 1 ? kg.version : 1;
  const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
  const evidenceIdSet = new Set((kg.evidence || []).map((e) => e.id));
  const validMaterialIds = new Set((studySet.materials || []).map((m) => m.id));
  const shouldProjectMastery = options?.projectAnsweredMastery !== false;

  let nextKg = kg;
  let changedCount = 0;
  let reconciledCount = 0;
  let unmappedCount = 0;
  const masteryAppliedQuestionIds: string[] = [];
  const now = Date.now();

  const nextQuestions = questions.map((q) => {
    const existingTargets = Array.isArray(q.targetConceptIds) ? q.targetConceptIds : [];
    const validExistingTargets = existingTargets.filter((id) => nodeById.has(id));
    const hasDanglingTargets = existingTargets.some((id) => !nodeById.has(id));
    const versionMatches = q.graphVersion === targetGraphVersion;

    // Fast path: already reconciled/mapped at current version with valid target IDs
    const alreadySynced =
      !hasDanglingTargets &&
      versionMatches &&
      (q.reconciliationStatus === 'reconciled' || q.reconciliationStatus === 'mapped') &&
      validExistingTargets.length > 0 &&
      (q.evidenceIds || []).every((eid) => evidenceIdSet.has(eid));

    if (alreadySynced) {
      reconciledCount++;
      if (
        shouldProjectMastery &&
        isQuestionAnswered(q) &&
        canProjectConceptMastery(q) &&
        !nextKg.appliedMasteryLedger?.[q.id]
      ) {
        const beforeLedger = nextKg.appliedMasteryLedger?.[q.id];
        nextKg = updateKnowledgeGraphMastery(
          nextKg,
          q.targetConceptIds,
          isQuestionCorrect(q),
          q.id
        );
        if (!beforeLedger && nextKg.appliedMasteryLedger?.[q.id]) {
          masteryAppliedQuestionIds.push(q.id);
        }
      }
      return q;
    }

    // If explicitly already unmapped at current version with valid candidates, keep idempotent
    if (
      !hasDanglingTargets &&
      versionMatches &&
      q.reconciliationStatus === 'unmapped' &&
      validExistingTargets.length === 0
    ) {
      unmappedCount++;
      return q;
    }

    // Resolve concept mapping safely (never overwriting explicit IDs with weaker guess)
    const resolution = resolveQuestionConceptMapping(
      {
        ...q,
        // Drop dangling IDs so resolver can re-resolve or fail cleanly
        targetConceptIds: validExistingTargets,
      },
      kg,
      studySet,
      {
        mappingSourceHint:
          q.conceptMappingSource === 'mindmap_drill' || q.conceptMappingSource === 'canonical_id'
            ? q.conceptMappingSource
            : 'post_gen_reconciliation',
      }
    );

    const targetConceptIds = resolution.targetConceptIds;
    const matchedNodes = resolution.matchedNodes;

    // Compute prerequisites & evidence & section indices ONLY from verified matched nodes
    const prereqIds = Array.from(
      new Set(
        matchedNodes.flatMap((m) => findPrerequisiteAncestors(kg, m.id, 2).map((a) => a.id))
      )
    );
    const validQuestionEvIds = (q.evidenceIds || []).filter((eid) => evidenceIdSet.has(eid));
    const derivedEvIds = matchedNodes.flatMap((m) =>
      (m.evidenceIds || []).filter((eid) => evidenceIdSet.has(eid))
    );
    const nextEvidenceIds = Array.from(new Set([...validQuestionEvIds, ...derivedEvIds]));

    const derivedSections = matchedNodes
      .map((m) => m.relatedStudyGuideSectionIndex)
      .filter((idx): idx is number => typeof idx === 'number' && idx >= 0);
    const nextSectionIndices =
      derivedSections.length > 0
        ? Array.from(new Set([...(q.relatedSectionIndices || []), ...derivedSections]))
        : q.relatedSectionIndices;

    // Fill sourceMaterialId conservatively ONLY when unambiguously single material exists on matched nodes/ev
    let nextSourceMaterialId = q.sourceMaterialId;
    if (
      nextSourceMaterialId &&
      validMaterialIds.size > 0 &&
      !validMaterialIds.has(nextSourceMaterialId)
    ) {
      nextSourceMaterialId = undefined;
    }
    if (!nextSourceMaterialId && matchedNodes.length > 0) {
      const matSet = new Set<string>();
      for (const m of matchedNodes) {
        if (m.sourceMaterialId && (validMaterialIds.size === 0 || validMaterialIds.has(m.sourceMaterialId))) {
          matSet.add(m.sourceMaterialId);
        }
        for (const mid of m.sourceMaterialIds || []) {
          if (validMaterialIds.size === 0 || validMaterialIds.has(mid)) matSet.add(mid);
        }
      }
      if (matSet.size === 1) {
        nextSourceMaterialId = Array.from(matSet)[0];
      }
    }

    const nextReconStatus: QuestionReconciliationStatus =
      targetConceptIds.length > 0 ? 'reconciled' : 'unmapped';

    if (nextReconStatus === 'reconciled') {
      reconciledCount++;
    } else {
      unmappedCount++;
    }

    const nextConceptIdsOut = targetConceptIds.length > 0 ? targetConceptIds : undefined;
    const nextPrereqOut = prereqIds.length > 0 ? prereqIds : undefined;
    const nextEvOut = nextEvidenceIds.length > 0 ? nextEvidenceIds : undefined;
    const nextSourceMaterialIds = nextSourceMaterialId
      ? Array.from(
          new Set([
            ...(q.sourceMaterialIds || []).filter(
              (id) => validMaterialIds.size === 0 || validMaterialIds.has(id)
            ),
            nextSourceMaterialId,
          ])
        )
      : q.sourceMaterialIds?.filter(
          (id) => validMaterialIds.size === 0 || validMaterialIds.has(id)
        );

    const hasMaterialDiff =
      !arraysEqual(q.targetConceptIds, nextConceptIdsOut) ||
      !arraysEqual(q.prerequisiteConceptIds, nextPrereqOut) ||
      !arraysEqual(q.evidenceIds, nextEvOut) ||
      !numberArraysEqual(q.relatedSectionIndices, nextSectionIndices) ||
      q.graphVersion !== targetGraphVersion ||
      q.conceptMappingStatus !== resolution.conceptMappingStatus ||
      q.reconciliationStatus !== nextReconStatus ||
      q.sourceMaterialId !== nextSourceMaterialId ||
      !arraysEqual(q.candidateConceptIds, resolution.candidateConceptIds);

    if (!hasMaterialDiff) {
      return q;
    }

    changedCount++;
    const updatedQuestion: QuestionItem = {
      ...q,
      targetConceptIds: nextConceptIdsOut,
      prerequisiteConceptIds: nextPrereqOut,
      evidenceIds: nextEvOut,
      relatedSectionIndices: nextSectionIndices,
      sourceMaterialId: nextSourceMaterialId,
      sourceMaterialIds:
        nextSourceMaterialIds && nextSourceMaterialIds.length > 0
          ? nextSourceMaterialIds
          : undefined,
      graphVersion: targetGraphVersion,
      conceptMappingStatus: resolution.conceptMappingStatus,
      conceptMappingConfidence: resolution.conceptMappingConfidence,
      conceptMappingSource: resolution.conceptMappingSource,
      reconciliationStatus: nextReconStatus,
      reconciledAt: q.reconciledAt || now,
      candidateConceptIds: resolution.candidateConceptIds,
    };

    if (
      shouldProjectMastery &&
      isQuestionAnswered(updatedQuestion) &&
      canProjectConceptMastery(updatedQuestion)
    ) {
      const beforeLedger = nextKg.appliedMasteryLedger?.[updatedQuestion.id];
      nextKg = updateKnowledgeGraphMastery(
        nextKg,
        updatedQuestion.targetConceptIds,
        isQuestionCorrect(updatedQuestion),
        updatedQuestion.id
      );
      if (!beforeLedger && nextKg.appliedMasteryLedger?.[updatedQuestion.id]) {
        masteryAppliedQuestionIds.push(updatedQuestion.id);
      }
    }

    return updatedQuestion;
  });

  return {
    questions: nextQuestions,
    knowledgeGraph: nextKg,
    changedCount,
    reconciledCount,
    unmappedCount,
    masteryAppliedQuestionIds,
  };
}

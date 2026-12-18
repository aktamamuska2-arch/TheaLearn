import {
  ConceptMasteryRecord,
  FeedbackLogEntry,
  LearnerAdaptiveProfile,
  RootPrerequisiteGap,
  StudyGuideChecklistItem,
  StudySet,
} from '../types';
import { QUESTION_FLAG_OPTIONS } from '../constants/questionFlags';
import { isQuestionAnswered, isQuestionCorrect } from './questionHelpers';
import { identifyRootPrerequisiteGap } from './knowledgeGraph';

/**
 * Synthesizes a closed-loop learner profile across ALL study modes:
 * - Checklist items marked `needs_review`
 * - Unresolved Mistakes & dominant `misconceptionTags`
 * - Unmastered Feynman Technique diagnoses (`logic_leap`, `memorized_only`, `analogy_flaw`)
 * - Struggling Flashcards (`mastery === 'learning'`)
 * - Downvoted question stems (`userRating === 'down'` / `feedbackLogs`)
 * - Knowledge Graph concept mastery & root prerequisite gap detection
 * - Meso Auto-Pacing from recent consecutive correct vs wrong streaks
 */
export function buildLearnerAdaptiveProfile(
  studySet: StudySet,
  feedbackLogs?: FeedbackLogEntry[]
): LearnerAdaptiveProfile {
  const statuses = studySet.barChecklistStatuses || {};
  const checklist = studySet.studyGuide?.checklist || [];

  const weakChecklistIds = checklist
    .filter((item) => statuses[item.id] === 'needs_review')
    .map((item) => item.id);

  const weakTopicSet = new Set<string>();
  for (const item of checklist) {
    if (statuses[item.id] === 'needs_review') {
      weakTopicSet.add(item.topic);
    }
  }
  for (const pattern of studySet.weakSpotAnalysis?.patterns || []) {
    if (pattern.concept?.trim()) {
      weakTopicSet.add(pattern.concept.trim());
    }
  }

  // Frequency count of unresolved misconception tags
  const misconceptionFreq = new Map<string, number>();
  for (const m of studySet.mistakes || []) {
    if (m.resolved) continue;
    for (const tag of m.misconceptionTags || []) {
      const clean = String(tag).trim();
      if (clean) {
        misconceptionFreq.set(clean, (misconceptionFreq.get(clean) || 0) + 1);
      }
    }
  }
  const dominantMisconceptions = Array.from(misconceptionFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([tag]) => tag);

  // Unmastered Feynman sessions reveal deep causal/analogy gaps
  const feynmanGaps = Object.values(studySet.feynmanSessions || {})
    .filter(
      (s) =>
        s.latestEvaluation &&
        !s.latestEvaluation.isMastered &&
        s.latestEvaluation.statusLabel !== 'mastered'
    )
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 4)
    .map((s) => ({
      topic: s.topicTitle,
      status: s.latestEvaluation!.statusLabel,
      issues: (s.latestEvaluation!.detectedIssues || []).slice(0, 2),
    }));

  // Struggling flashcards (`learning`)
  const strugglingFlashcardFronts = (studySet.flashcards || [])
    .filter((f) => f.mastery === 'learning')
    .slice(0, 5)
    .map((f) => f.front.trim())
    .filter(Boolean);

  // Negative user ratings & explicit user flags as concrete anti-patterns for Question Builder
  const downvotedSet = new Set<string>();
  const flaggedIssues: NonNullable<LearnerAdaptiveProfile['flaggedIssues']> = [];
  for (const q of [...studySet.questions].reverse()) {
    if (q.userFlag && flaggedIssues.length < 5) {
      flaggedIssues.push({
        reason: q.userFlag.reason,
        note: q.userFlag.note,
        questionPreview: (q.question || '').trim().slice(0, 120),
      });
    }
    if (q.userRating === 'down' && q.question?.trim() && downvotedSet.size < 5) {
      downvotedSet.add(q.question.trim().slice(0, 120));
    }
    if (downvotedSet.size >= 5 && flaggedIssues.length >= 5) break;
  }
  if (downvotedSet.size < 5 && Array.isArray(feedbackLogs)) {
    for (const log of feedbackLogs) {
      if (log.rating === 'down' && log.questionPreview?.trim()) {
        downvotedSet.add(log.questionPreview.trim().slice(0, 120));
      }
      if (downvotedSet.size >= 5) break;
    }
  }

  // Trailing streak analysis on answered questions (Meso Auto-Pacing)
  const answeredOrdered = studySet.questions
    .filter((q) => isQuestionAnswered(q))
    .sort((a, b) => (a.answeredAt || 0) - (b.answeredAt || 0));

  let correctStreak = 0;
  let wrongStreak = 0;
  for (let i = answeredOrdered.length - 1; i >= 0; i--) {
    const ok = isQuestionCorrect(answeredOrdered[i]);
    if (i === answeredOrdered.length - 1) {
      if (ok) correctStreak = 1;
      else wrongStreak = 1;
    } else if (ok && correctStreak > 0) {
      correctStreak++;
    } else if (!ok && wrongStreak > 0) {
      wrongStreak++;
    } else {
      break;
    }
  }

  // Knowledge Graph Concept Mastery & Root Prerequisite Gap Detection
  const conceptMastery: Record<string, ConceptMasteryRecord> = {};
  const conceptWrongStreak = new Map<string, number>();

  for (const q of answeredOrdered) {
    const cIds = q.targetConceptIds || [];
    if (cIds.length === 0) continue;
    if (q.conceptMappingStatus === 'unmapped') continue;
    if (
      q.conceptMappingStatus === 'inferred' &&
      (typeof q.conceptMappingConfidence !== 'number' || q.conceptMappingConfidence < 0.76)
    ) {
      continue;
    }
    const ok = isQuestionCorrect(q);
    const ts = q.answeredAt || Date.now();
    for (const cid of cIds) {
      const prev = conceptMastery[cid] || {
        attempts: 0,
        correctCount: 0,
        score: 0,
        lastTestedAt: ts,
      };
      const attempts = prev.attempts + 1;
      const correctCount = prev.correctCount + (ok ? 1 : 0);
      conceptMastery[cid] = {
        attempts,
        correctCount,
        score: Math.round((correctCount / attempts) * 100),
        lastTestedAt: Math.max(prev.lastTestedAt, ts),
      };
      conceptWrongStreak.set(cid, ok ? 0 : (conceptWrongStreak.get(cid) || 0) + 1);
    }
  }

  const rootPrerequisiteGaps: RootPrerequisiteGap[] = [];
  if (studySet.knowledgeGraph?.nodes && studySet.knowledgeGraph.nodes.length > 0) {
    const seenGapKeys = new Set<string>();
    const strugglingConceptIds = Object.entries(conceptMastery)
      .filter(([cid, rec]) => {
        const cWrongStreak = conceptWrongStreak.get(cid) || 0;
        // Guard against single careless slip: require >=2 attempts with low accuracy OR >=2 consecutive wrong
        return (rec.attempts >= 2 && rec.score < 65) || cWrongStreak >= 2;
      })
      .sort((a, b) => a[1].score - b[1].score)
      .map(([cid]) => cid);

    for (const cid of strugglingConceptIds) {
      const gap = identifyRootPrerequisiteGap(studySet.knowledgeGraph, cid, conceptMastery);
      if (gap) {
        const key = `${gap.conceptId}->${gap.failedPrerequisiteId}`;
        if (!seenGapKeys.has(key)) {
          seenGapKeys.add(key);
          rootPrerequisiteGaps.push(gap);
          weakTopicSet.add(gap.failedPrerequisiteLabel);
        }
      } else {
        const node = studySet.knowledgeGraph.nodes.find((n) => n.id === cid);
        if (node) weakTopicSet.add(node.label);
      }
      if (rootPrerequisiteGaps.length >= 4) break;
    }
  }

  let pacingDirective: LearnerAdaptiveProfile['pacingDirective'] = 'balanced';
  let pacingRationale =
    'Pertahankan campuran soal konseptual dan analitis sesuai level Likert aktif.';

  if (correctStreak >= 3) {
    pacingDirective = 'stretch_challenge';
    pacingRationale = `Pelajar mencatat ${correctStreak} jawaban benar beruntun — dorong ke transfer lintas-konsep, skenario multi-langkah, atau format analitis (multiple_choice/short_answer/matrix).`;
  } else if (wrongStreak >= 2 || rootPrerequisiteGaps.length > 0) {
    pacingDirective = 'reinforce_scaffold';
    pacingRationale =
      rootPrerequisiteGaps.length > 0
        ? `Terdeteksi celah prasyarat pada "${rootPrerequisiteGaps[0].failedPrerequisiteLabel}" saat mempelajari "${rootPrerequisiteGaps[0].conceptLabel}" — berikan latihan bertahap dari fondasi prasyarat.`
        : `Pelajar mengalami ${wrongStreak} kesalahan beruntun — perkuat konsep dasar, buat stem jernih tanpa jebakan kalimat membingungkan, dan berikan langkah solusi bertahap.`;
  }

  return {
    weakChecklistIds,
    weakTopics: Array.from(weakTopicSet).slice(0, 6),
    dominantMisconceptions,
    feynmanGaps,
    strugglingFlashcardFronts,
    downvotedQuestionPreviews: Array.from(downvotedSet),
    flaggedIssues,
    correctStreak,
    wrongStreak,
    pacingDirective,
    pacingRationale,
    conceptMastery: Object.keys(conceptMastery).length > 0 ? conceptMastery : undefined,
    rootPrerequisiteGaps: rootPrerequisiteGaps.length > 0 ? rootPrerequisiteGaps : undefined,
  };
}

/**
 * Dynamically prioritizes checklist targets using:
 * 1. `needs_review` items & items linked to unmastered Feynman topics
 * 2. `pending` items interleaved evenly across sections (balanced syllabus coverage)
 * 3. `in_progress` items
 * 4. `mastered` items (for cumulative review)
 */
export function selectDynamicChecklistTargets(
  studySet: StudySet,
  count: number,
  profile?: LearnerAdaptiveProfile
): StudyGuideChecklistItem[] {
  const checklist = studySet.studyGuide?.checklist || [];
  if (checklist.length === 0) return [];
  const statuses = studySet.barChecklistStatuses || {};
  const feynmanKeywords = (profile?.feynmanGaps || []).map((g) => g.topic.toLowerCase());

  const matchesFeynmanGap = (item: StudyGuideChecklistItem) => {
    if (feynmanKeywords.length === 0) return false;
    const hay = `${item.sectionTitle} ${item.topic} ${item.keyConcepts.join(' ')}`.toLowerCase();
    return feynmanKeywords.some(
      (kw) => kw.length >= 4 && (hay.includes(kw) || kw.includes(item.topic.toLowerCase()))
    );
  };

  const urgentWeak: StudyGuideChecklistItem[] = [];
  const pending: StudyGuideChecklistItem[] = [];
  const inProgress: StudyGuideChecklistItem[] = [];
  const mastered: StudyGuideChecklistItem[] = [];

  for (const item of checklist) {
    const st = statuses[item.id];
    if (st === 'needs_review' || (st !== 'mastered' && matchesFeynmanGap(item))) {
      urgentWeak.push(item);
    } else if (!st || st === 'pending') {
      pending.push(item);
    } else if (st === 'in_progress') {
      inProgress.push(item);
    } else {
      mastered.push(item);
    }
  }

  // Interleave pending items across sections so one batch spans different parts of the syllabus
  const bySection = new Map<number, StudyGuideChecklistItem[]>();
  for (const p of pending) {
    const list = bySection.get(p.sectionIndex) || [];
    list.push(p);
    bySection.set(p.sectionIndex, list);
  }
  const interleavedPending: StudyGuideChecklistItem[] = [];
  const queues = Array.from(bySection.values());
  let added = true;
  while (added) {
    added = false;
    for (const q of queues) {
      const next = q.shift();
      if (next) {
        interleavedPending.push(next);
        added = true;
      }
    }
  }

  const ordered = [...urgentWeak, ...interleavedPending, ...inProgress, ...mastered];
  return ordered.slice(0, Math.max(1, count));
}

/**
 * Formats closed-loop learner telemetry into concise prompt guidance for Builder & Architect.
 */
export function formatLearnerProfilePromptBlock(
  profile?: LearnerAdaptiveProfile,
  councilSessionLessons?: string[]
): string {
  const blocks: string[] = [];

  if (profile) {
    if (profile.pacingDirective !== 'balanced') {
      blocks.push(`ADAPTIVE PACING (${profile.pacingDirective.toUpperCase()}):\n- ${profile.pacingRationale}`);
    }
    if (profile.weakTopics.length > 0 || profile.dominantMisconceptions.length > 0) {
      blocks.push(
        `LEARNER WEAK SPOTS & MISCONCEPTIONS TO TARGET:\n${
          profile.weakTopics.length > 0 ? `- Priority weak topics: ${profile.weakTopics.join('; ')}\n` : ''
        }${
          profile.dominantMisconceptions.length > 0
            ? `- Frequent error tags to challenge with plausible distractors: ${profile.dominantMisconceptions.join(', ')}`
            : ''
        }`.trim()
      );
    }
    if (profile.rootPrerequisiteGaps && profile.rootPrerequisiteGaps.length > 0) {
      blocks.push(
        `KNOWLEDGE GRAPH PREREQUISITE GAPS TO REMEDIATE (CRITICAL — scaffold from foundational prerequisite before re-testing advanced concept):\n${profile.rootPrerequisiteGaps
          .map(
            (g) =>
              `- Struggling with "${g.conceptLabel}" (${g.conceptId}) -> Missing prerequisite: "${g.failedPrerequisiteLabel}" (${g.failedPrerequisiteId}). ${g.reason}`
          )
          .join('\n')}\nGenerate at least 1-2 scaffolded questions targeting "${profile.rootPrerequisiteGaps[0].failedPrerequisiteLabel}" and connecting it to "${profile.rootPrerequisiteGaps[0].conceptLabel}".`
      );
    }
    if (profile.feynmanGaps.length > 0) {
      blocks.push(
        `FEYNMAN REASONING GAPS DETECTED:\n${profile.feynmanGaps
          .map(
            (g) =>
              `- Topic "${g.topic}" (${g.status}): ${
                g.issues[0] || 'Needs deeper causal mechanism understanding rather than rote memorization.'
              }`
          )
          .join('\n')}\nCraft at least one question probing the causal mechanism ("Why/How") instead of pure recall.`
      );
    }
    if (profile.strugglingFlashcardFronts.length > 0) {
      blocks.push(
        `STRUGGLING FLASHCARD CONCEPTS (mastery=learning): ${profile.strugglingFlashcardFronts.join(' | ')}`
      );
    }
    if (profile.downvotedQuestionPreviews.length > 0) {
      blocks.push(
        `USER DOWNVOTED ANTI-PATTERNS (NEVER imitate phrasing, ambiguity, or style of these rejected questions):\n${profile.downvotedQuestionPreviews
          .map((p, idx) => `${idx + 1}. "${p}"`)
          .join('\n')}`
      );
    }
    if (profile.flaggedIssues && profile.flaggedIssues.length > 0) {
      const hintLines = profile.flaggedIssues.map((issue, idx) => {
        const meta = QUESTION_FLAG_OPTIONS.find((o) => o.id === issue.reason);
        const hint = meta?.aiHint || '';
        const noteText = issue.note ? ` | Note: "${issue.note}"` : '';
        return `${idx + 1}. [${meta?.labelEn || issue.reason}]${noteText} (${hint}) — Question: "${issue.questionPreview}"`;
      });
      blocks.push(
        `USER-FLAGGED QUALITY ISSUES (HIGHEST AUTHORITY — DO NOT REPEAT THESE BUGS):\n${hintLines.join('\n')}`
      );
    }
  }

  if (councilSessionLessons && councilSessionLessons.length > 0) {
    blocks.push(
      `COUNCIL SESSION LESSONS (Critics already flagged these issues in earlier batches — AVOID repeating them):\n${councilSessionLessons
        .slice(-5)
        .map((note) => `- ${note}`)
        .join('\n')}`
    );
  }

  return blocks.join('\n\n');
}

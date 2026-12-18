import type {
  ActiveLearningContext,
  ActiveLearningPattern,
  ConceptMasteryAnalytics,
  KnowledgeGraphData,
  KnowledgeNode,
  LearningEvidenceEvent,
  QuestionItem,
  StudyGuideSection,
  StudySet,
} from '../types';
import { isLearningDependencyEdge, resolveSectionsForConcept } from './knowledgeArchitecture';
import { createActiveLearningEvidence } from './learningEvidence';

export interface ActivityDefinition {
  pattern: ActiveLearningPattern;
  labelId: string;
  labelEn: string;
  descriptionId: string;
  descriptionEn: string;
  requiresDrawer: boolean;
  defaultDimension: LearningEvidenceEvent['dimension'];
}

export const ACTIVITY_REGISTRY: Record<ActiveLearningPattern, ActivityDefinition> = {
  explain_back: {
    pattern: 'explain_back',
    labelId: 'Jelaskan Kembali (Feynman)',
    labelEn: 'Explain Back (Feynman)',
    descriptionId: 'Jelaskan konsep dengan bahasamu sendiri untuk menguji kedalaman pemahaman.',
    descriptionEn: 'Explain the concept in your own words to verify conceptual depth.',
    requiresDrawer: true,
    defaultDimension: 'conceptual',
  },
  guided_application: {
    pattern: 'guided_application',
    labelId: 'Aplikasi Terpandu',
    labelEn: 'Guided Application',
    descriptionId: 'Latihan bertahap 5 langkah dengan petunjuk progresif tanpa langsung membuka jawaban.',
    descriptionEn: 'Five-stage scaffolded walkthrough with progressive hints.',
    requiresDrawer: true,
    defaultDimension: 'procedural',
  },
  conceptual_contrast: {
    pattern: 'conceptual_contrast',
    labelId: 'Kontras Konseptual',
    labelEn: 'Conceptual Contrast',
    descriptionId: 'Bandingkan dua konsep yang saling terkait atau sering tertukar secara berdampingan.',
    descriptionEn: 'Compare two related or commonly confused concepts side by side.',
    requiresDrawer: true,
    defaultDimension: 'conceptual',
  },
  predict_and_explore: {
    pattern: 'predict_and_explore',
    labelId: 'Prediksi & Eksplorasi',
    labelEn: 'Predict & Explore',
    descriptionId: 'Tulis prediksimu terlebih dahulu sebelum membuka hasil terverifikasi dari materi.',
    descriptionEn: 'Commit to a prediction before revealing a verified outcome from your material.',
    requiresDrawer: true,
    defaultDimension: 'conceptual',
  },
  transfer_challenge: {
    pattern: 'transfer_challenge',
    labelId: 'Tantangan Transfer',
    labelEn: 'Transfer Challenge',
    descriptionId: 'Terapkan konsep pada konteks atau skenario baru sesuai tingkat penguasaanmu.',
    descriptionEn: 'Apply the concept in a novel context adapted to your mastery evidence.',
    requiresDrawer: true,
    defaultDimension: 'transfer',
  },
  retrieval_flashcard: {
    pattern: 'retrieval_flashcard',
    labelId: 'Latihan Recall Flashcard',
    labelEn: 'Flashcard Retrieval',
    descriptionId: 'Panggil kembali istilah, rumus, atau fakta inti melalui kartu belajar.',
    descriptionEn: 'Retrieve key terms, formulas, or facts via flashcards.',
    requiresDrawer: false,
    defaultDimension: 'recall',
  },
  study_guide_review: {
    pattern: 'study_guide_review',
    labelId: 'Tinjau Study Guide',
    labelEn: 'Review Study Guide',
    descriptionId: 'Pelajari kembali bagian Study Guide yang terhubung ke konsep ini.',
    descriptionEn: 'Revisit the Study Guide section bound to this concept.',
    requiresDrawer: false,
    defaultDimension: 'conceptual',
  },
};

export interface ActivityEligibility {
  eligible: boolean;
  reason?: string;
}

export interface GuidedApplicationStep {
  stepNumber: number;
  stageTitleId: string;
  stageTitleEn: string;
  promptId: string;
  promptEn: string;
  hint: string;
  checkpoint?: string;
}

export interface GuidedApplicationPayload {
  title: string;
  problemStatement: string;
  steps: GuidedApplicationStep[];
  finalTakeaway: string;
  sourceKind: 'question' | 'worked_example' | 'concept';
}

export interface ConceptualContrastPayload {
  primary: {
    conceptId: string;
    label: string;
    summary: string;
    keyPoints: string[];
    pitfalls: string[];
  };
  counterpart: {
    conceptId: string;
    label: string;
    summary: string;
    keyPoints: string[];
    pitfalls: string[];
  };
  relationReason: string;
  relationType: string;
  reflectionPromptId: string;
  reflectionPromptEn: string;
}

export interface PredictAndExplorePayload {
  scenarioTitle: string;
  scenarioPrompt: string;
  predictionQuestionId: string;
  predictionQuestionEn: string;
  verifiedOutcome: string;
  explanation: string;
  verificationSource: 'worked_example' | 'answered_question' | 'target_question' | 'common_pitfall';
}

export interface TransferChallengePayload {
  difficultyTier: 'foundational' | 'applied' | 'novel_transfer';
  difficultyRationaleId: string;
  difficultyRationaleEn: string;
  conceptLabel: string;
  scenarioPromptId: string;
  scenarioPromptEn: string;
  guidingCriteria: string[];
}

function getConceptNode(kg: KnowledgeGraphData | null | undefined, conceptId: string): KnowledgeNode | null {
  if (!kg || !conceptId) return null;
  return kg.nodes.find((n) => n.id === conceptId) ?? null;
}

function findPrimarySection(studySet: StudySet, conceptId: string): StudyGuideSection | null {
  const linked = resolveSectionsForConcept(studySet.studyGuide, conceptId);
  return linked[0]?.section ?? null;
}

/**
 * Selects a semantically related / confusable counterpart concept from the KG.
 * Priority: CONTRASTS_WITH -> shared prerequisite -> sibling PART_OF -> RELATED_TO.
 * Never returns an unrelated random node.
 */
function findContrastCounterpart(
  kg: KnowledgeGraphData | null | undefined,
  conceptId: string
): { node: KnowledgeNode; relationType: string; reason: string } | null {
  if (!kg || !conceptId) return null;
  const nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
  if (!nodeById.has(conceptId)) return null;

  // 1. Direct CONTRASTS_WITH
  for (const e of kg.edges) {
    if (e.relationType !== 'CONTRASTS_WITH') continue;
    const otherId = e.from === conceptId ? e.to : e.to === conceptId ? e.from : null;
    if (otherId && otherId !== conceptId && nodeById.has(otherId)) {
      return {
        node: nodeById.get(otherId)!,
        relationType: 'CONTRASTS_WITH',
        reason: e.description || 'Terhubung langsung sebagai pasangan kontras pada Knowledge Graph.',
      };
    }
  }

  // 2. Shared direct prerequisite
  const prereqsOf = (cid: string): Set<string> => {
    const out = new Set<string>();
    for (const e of kg.edges) {
      if (!isLearningDependencyEdge(e)) continue;
      if (e.relationType === 'PREREQUISITE_OF' && e.to === cid) out.add(e.from);
      if ((e.relationType === 'DEPENDS_ON' || e.relationType === 'DERIVED_FROM') && e.from === cid) {
        out.add(e.to);
      }
    }
    return out;
  };
  const myPrereqs = prereqsOf(conceptId);
  if (myPrereqs.size > 0) {
    for (const candidate of kg.nodes) {
      if (candidate.id === conceptId) continue;
      const candPrereqs = prereqsOf(candidate.id);
      for (const p of myPrereqs) {
        if (candPrereqs.has(p)) {
          const pLabel = nodeById.get(p)?.label || p;
          return {
            node: candidate,
            relationType: 'SHARED_PREREQUISITE',
            reason: `Keduanya bertumpu pada prasyarat yang sama: ${pLabel}.`,
          };
        }
      }
    }
  }

  // 3. Sibling PART_OF / IS_A under same parent
  const parentsOf = (cid: string): Set<string> => {
    const out = new Set<string>();
    for (const e of kg.edges) {
      if ((e.relationType === 'PART_OF' || e.relationType === 'IS_A') && e.from === cid) {
        out.add(e.to);
      }
    }
    return out;
  };
  const myParents = parentsOf(conceptId);
  if (myParents.size > 0) {
    for (const candidate of kg.nodes) {
      if (candidate.id === conceptId) continue;
      const candParents = parentsOf(candidate.id);
      for (const parent of myParents) {
        if (candParents.has(parent)) {
          const pLabel = nodeById.get(parent)?.label || parent;
          return {
            node: candidate,
            relationType: 'SIBLING_CONCEPT',
            reason: `Keduanya merupakan sub-bagian dari topik yang sama: ${pLabel}.`,
          };
        }
      }
    }
  }

  // 4. Direct RELATED_TO
  for (const e of kg.edges) {
    if (e.relationType !== 'RELATED_TO') continue;
    const otherId = e.from === conceptId ? e.to : e.to === conceptId ? e.from : null;
    if (otherId && otherId !== conceptId && nodeById.has(otherId)) {
      return {
        node: nodeById.get(otherId)!,
        relationType: 'RELATED_TO',
        reason: e.description || 'Memiliki asosiasi semantik langsung pada Knowledge Graph.',
      };
    }
  }

  return null;
}

export function buildConceptualContrastPayload(
  studySet: StudySet,
  conceptId: string
): ConceptualContrastPayload | null {
  const kg = studySet.knowledgeGraph;
  const primaryNode = getConceptNode(kg, conceptId);
  if (!primaryNode) return null;
  const match = findContrastCounterpart(kg, conceptId);
  if (!match) return null;

  const primarySec = findPrimarySection(studySet, conceptId);
  const counterSec = findPrimarySection(studySet, match.node.id);

  return {
    primary: {
      conceptId: primaryNode.id,
      label: primaryNode.label,
      summary: primaryNode.definition || primaryNode.summary,
      keyPoints: (primarySec?.keyPoints || primaryNode.keywords || []).slice(0, 4),
      pitfalls: (primarySec?.commonPitfalls || [])
        .map((p) => `${p.misconception} → ${p.correction}`)
        .slice(0, 2),
    },
    counterpart: {
      conceptId: match.node.id,
      label: match.node.label,
      summary: match.node.definition || match.node.summary,
      keyPoints: (counterSec?.keyPoints || match.node.keywords || []).slice(0, 4),
      pitfalls: (counterSec?.commonPitfalls || [])
        .map((p) => `${p.misconception} → ${p.correction}`)
        .slice(0, 2),
    },
    relationReason: match.reason,
    relationType: match.relationType,
    reflectionPromptId: `Jelaskan satu perbedaan kunci antara "${primaryNode.label}" dan "${match.node.label}" serta kapan masing-masing digunakan.`,
    reflectionPromptEn: `State one key difference between "${primaryNode.label}" and "${match.node.label}" and when to use each.`,
  };
}

/**
 * Builds a Predict & Explore payload strictly from verified existing artifacts.
 * Refuses to invent unverified numeric simulations — returns null when none exists.
 */
export function buildPredictAndExplorePayload(
  studySet: StudySet,
  conceptId: string,
  question?: QuestionItem
): PredictAndExplorePayload | null {
  const section = findPrimarySection(studySet, conceptId);

  // 1. Worked example from linked Study Guide section
  const worked = section?.workedExamples?.find(
    (we) => we.problemOrCase && Array.isArray(we.stepByStepSolution) && we.stepByStepSolution.length > 0
  );
  if (worked) {
    const finalStep = worked.stepByStepSolution[worked.stepByStepSolution.length - 1];
    return {
      scenarioTitle: worked.title || 'Contoh Kasus Terverifikasi',
      scenarioPrompt: worked.problemOrCase,
      predictionQuestionId: 'Sebelum membuka penyelesaian, prediksikan hasil akhir atau arah perubahan yang terjadi.',
      predictionQuestionEn: 'Before revealing the solution, predict the final outcome or direction of change.',
      verifiedOutcome: worked.takeaway ? `${finalStep} (${worked.takeaway})` : finalStep,
      explanation: worked.stepByStepSolution.join(' → '),
      verificationSource: 'worked_example',
    };
  }

  // 2. Common pitfall (misconception -> verified correction)
  const pitfall = section?.commonPitfalls?.find((p) => p.misconception && p.correction);
  if (pitfall) {
    return {
      scenarioTitle: `Uji Intuisi: ${section?.title || 'Konsep'}`,
      scenarioPrompt: `Pertimbangkan pernyataan berikut: "${pitfall.misconception}"`,
      predictionQuestionId: 'Apakah pernyataan tersebut tepat atau keliru? Tuliskan alasanmu sebelum membuka klarifikasi.',
      predictionQuestionEn: 'Is this statement accurate or flawed? Write your reasoning before revealing the clarification.',
      verifiedOutcome: 'Pernyataan tersebut mengandung miskonsepsi umum.',
      explanation: pitfall.correction,
      verificationSource: 'common_pitfall',
    };
  }

  // 3. Target question (must have valid options + correctIndex or explanation)
  const candidateQuestion =
    question && question.options?.length > 0 && question.options[question.correctIndex]
      ? question
      : (studySet.questions || []).find(
          (q) =>
            (q.targetConceptIds || []).includes(conceptId) &&
            q.userAnswerIndex !== null &&
            q.userAnswerIndex !== undefined &&
            q.options?.[q.correctIndex]
        );

  if (candidateQuestion && candidateQuestion.options[candidateQuestion.correctIndex]) {
    return {
      scenarioTitle: 'Prediksi dari Soal Terkait',
      scenarioPrompt: candidateQuestion.question,
      predictionQuestionId: 'Tuliskan prediksimu dan langkah singkatnya tanpa menebak opsi.',
      predictionQuestionEn: 'Write your prediction and brief reasoning before revealing the verified answer.',
      verifiedOutcome: candidateQuestion.options[candidateQuestion.correctIndex],
      explanation:
        (candidateQuestion.explanationBullets || []).join(' ') ||
        (candidateQuestion.solutionSteps || []).join(' → '),
      verificationSource: question ? 'target_question' : 'answered_question',
    };
  }

  return null;
}

/**
 * Builds 5 scaffolded steps with progressive hints revealed one by one.
 * Step 1 NEVER reveals the final answer directly.
 */
export function buildGuidedApplicationSteps(
  question?: QuestionItem,
  section?: StudyGuideSection | null,
  concept?: KnowledgeNode | null
): GuidedApplicationPayload {
  const worked = section?.workedExamples?.[0];
  const problemStatement =
    question?.question ||
    worked?.problemOrCase ||
    (concept ? `Terapkan konsep "${concept.label}" pada kasus: ${concept.summary}` : '');
  const sourceSteps =
    question?.solutionSteps && question.solutionSteps.length > 0
      ? question.solutionSteps
      : worked?.stepByStepSolution || [];
  const finalAnswer =
    question && question.options?.[question.correctIndex]
      ? question.options[question.correctIndex]
      : worked?.takeaway || section?.synthesisNote || concept?.summary || '';

  const steps: GuidedApplicationStep[] = [
    {
      stepNumber: 1,
      stageTitleId: '1. Identifikasi Informasi & Tujuan',
      stageTitleEn: '1. Identify Knowns & Goal',
      promptId: 'Tuliskan apa yang diketahui dan apa yang diminta dari soal/kasus di atas.',
      promptEn: 'List what is given and what is being asked.',
      hint: concept
        ? `Fokus pada besaran atau kata kunci terkait "${concept.label}": ${(concept.keywords || []).slice(0, 3).join(', ') || 'definisi inti'}.`
        : 'Garis bawahi kata kunci utama dan syarat batas pada pertanyaan.',
    },
    {
      stepNumber: 2,
      stageTitleId: '2. Pilih Prinsip atau Rumus',
      stageTitleEn: '2. Select Principle or Rule',
      promptId: 'Aturan, definisi, atau prinsip mana yang paling tepat untuk menghubungkan data ke tujuan?',
      promptEn: 'Which rule, definition, or principle connects the given data to the goal?',
      hint:
        section?.keyPoints?.[0] ||
        concept?.definition ||
        'Tinjau kembali poin kunci utama dari konsep terkait.',
    },
    {
      stepNumber: 3,
      stageTitleId: '3. Susun Langkah Awal',
      stageTitleEn: '3. Set Up the First Step',
      promptId: 'Tuliskan substitusi atau langkah pengerjaan pertamamu.',
      promptEn: 'Write down your initial substitution or setup.',
      hint:
        sourceSteps[0] ||
        'Mulailah dengan menuliskan struktur umum sebelum memasukkan angka atau rincian.',
    },
    {
      stepNumber: 4,
      stageTitleId: '4. Eksekusi & Cek Perhitungan/Logika',
      stageTitleEn: '4. Execute & Check Steps',
      promptId: 'Lanjutkan penyelesaian hingga memperoleh hasil sementara, lalu periksa tanda/satuan/logika.',
      promptEn: 'Carry out the procedure to an intermediate result and verify signs/units/logic.',
      hint:
        sourceSteps.length > 1
          ? sourceSteps.slice(1, -1).join(' → ') || sourceSteps[1]
          : 'Pastikan tidak ada lompatan logika atau tanda operasi yang terbalik.',
    },
    {
      stepNumber: 5,
      stageTitleId: '5. Verifikasi Jawaban Akhir',
      stageTitleEn: '5. Verify Final Answer',
      promptId: 'Bandingkan hasilmu dengan kriteria pertanyaan, lalu tuliskan kesimpulan akhir.',
      promptEn: 'Compare your result against the question constraints and write your final conclusion.',
      hint: finalAnswer
        ? `Cocokkan hasilmu dengan kunci/ringkasan terverifikasi: ${finalAnswer}`
        : 'Pastikan jawaban menjawab pertanyaan secara lengkap.',
      checkpoint: finalAnswer || undefined,
    },
  ];

  return {
    title: concept?.label || section?.title || 'Latihan Terpandu',
    problemStatement,
    steps,
    finalTakeaway:
      question?.explanationBullets?.[0] ||
      worked?.takeaway ||
      section?.synthesisNote ||
      concept?.summary ||
      '',
    sourceKind: question ? 'question' : worked ? 'worked_example' : 'concept',
  };
}

export function buildTransferChallengePayload(
  studySet: StudySet,
  conceptId: string,
  mastery?: ConceptMasteryAnalytics | null
): TransferChallengePayload {
  const concept = getConceptNode(studySet.knowledgeGraph, conceptId);
  const label = concept?.label || 'Konsep';
  const score = mastery?.estimatedMastery ?? null;
  const hasWeakPrereq = (mastery?.weakPrerequisiteIds?.length ?? 0) > 0;

  let difficultyTier: TransferChallengePayload['difficultyTier'] = 'foundational';
  let difficultyRationaleId = 'Bukti penguasaan masih terbatas, sehingga tantangan difokuskan pada transfer kontekstual dasar.';
  let difficultyRationaleEn = 'Mastery evidence is still limited, so this challenge focuses on foundational contextual transfer.';

  if (score !== null && score >= 80 && !hasWeakPrereq && (mastery?.evidenceCount ?? 0) >= 3) {
    difficultyTier = 'novel_transfer';
    difficultyRationaleId = `Penguasaan kuat (${score}%) tanpa celah prasyarat — siap untuk skenario lintas konteks baru.`;
    difficultyRationaleEn = `Strong mastery (${score}%) with no weak prerequisites — ready for a novel cross-context scenario.`;
  } else if (score !== null && score >= 55 && !hasWeakPrereq) {
    difficultyTier = 'applied';
    difficultyRationaleId = `Penguasaan berkembang (${score}%) — cocok untuk aplikasi pada variasi kasus baru.`;
    difficultyRationaleEn = `Developing mastery (${score}%) — suited for applying the concept to a varied case.`;
  }

  const prompts: Record<
    TransferChallengePayload['difficultyTier'],
    { id: string; en: string; criteria: string[] }
  > = {
    foundational: {
      id: `Buat satu contoh sederhana dari kehidupan sehari-hari atau mata pelajaran ini yang menggambarkan "${label}", lalu jelaskan mengapa contoh tersebut cocok.`,
      en: `Create one simple everyday or course example that illustrates "${label}" and explain why it fits.`,
      criteria: ['Menyebutkan ciri inti konsep dengan tepat', 'Memberi contoh konkret yang valid'],
    },
    applied: {
      id: `Ubah salah satu syarat atau variabel utama dalam kasus standar "${label}". Bagaimana hal tersebut mengubah hasil atau strategi penyelesaiannya?`,
      en: `Modify one core condition or variable in a standard "${label}" problem. How does that change the outcome or strategy?`,
      criteria: ['Mengidentifikasi variabel yang berubah', 'Menjelaskan dampaknya secara runtut'],
    },
    novel_transfer: {
      id: `Rancang skenario atau masalah baru di luar contoh buku ajar yang membutuhkan "${label}" (dan idealnya satu konsep lain dari materi ini) untuk diselesaikan, lengkap dengan batas keberlakuannya.`,
      en: `Design a novel scenario beyond textbook examples that requires "${label}" (ideally paired with another concept from this set), including its boundary conditions.`,
      criteria: [
        'Menghubungkan konsep ke konteks baru yang realistis',
        'Menyertakan batasan/syarat kapan konsep tidak lagi berlaku',
        'Menyusun alur penalaran yang konsisten',
      ],
    },
  };

  return {
    difficultyTier,
    difficultyRationaleId,
    difficultyRationaleEn,
    conceptLabel: label,
    scenarioPromptId: prompts[difficultyTier].id,
    scenarioPromptEn: prompts[difficultyTier].en,
    guidingCriteria: prompts[difficultyTier].criteria,
  };
}

export function checkActivityEligibility(
  pattern: ActiveLearningPattern,
  studySet: StudySet,
  conceptIds: string[],
  question?: QuestionItem
): ActivityEligibility {
  const primaryId = conceptIds[0] || '';
  switch (pattern) {
    case 'explain_back':
      return { eligible: true };
    case 'guided_application': {
      const section = findPrimarySection(studySet, primaryId);
      const concept = getConceptNode(studySet.knowledgeGraph, primaryId);
      if (question || section?.workedExamples?.length || concept) {
        return { eligible: true };
      }
      return { eligible: false, reason: 'Membutuhkan soal, contoh kasus, atau konsep kanonis.' };
    }
    case 'conceptual_contrast': {
      const payload = buildConceptualContrastPayload(studySet, primaryId);
      return payload
        ? { eligible: true }
        : { eligible: false, reason: 'Belum ada konsep pembanding yang terhubung pada Knowledge Graph.' };
    }
    case 'predict_and_explore': {
      const payload = buildPredictAndExplorePayload(studySet, primaryId, question);
      return payload
        ? { eligible: true }
        : { eligible: false, reason: 'Tidak ada contoh terverifikasi atau soal untuk memvalidasi prediksi.' };
    }
    case 'transfer_challenge': {
      const concept = getConceptNode(studySet.knowledgeGraph, primaryId);
      if (!concept && !question) {
        return { eligible: false, reason: 'Membutuhkan konsep target untuk menyusun tantangan transfer.' };
      }
      return { eligible: true };
    }
    case 'retrieval_flashcard':
      return (studySet.flashcards || []).length > 0
        ? { eligible: true }
        : { eligible: false, reason: 'Belum ada flashcard pada set belajar ini.' };
    case 'study_guide_review': {
      const sections = resolveSectionsForConcept(studySet.studyGuide, primaryId);
      return sections.length > 0
        ? { eligible: true }
        : { eligible: false, reason: 'Belum ada bagian Study Guide yang terhubung ke konsep ini.' };
    }
  }
}

let sessionCounter = 0;

/**
 * Starts an active learning session in `in_progress` status and emits a NON-evaluative `activity_started` event.
 */
export function createActiveLearningContext(params: {
  pattern: ActiveLearningPattern;
  conceptIds: string[];
  conceptLabel: string;
  questionId?: string;
  sectionId?: string;
  diagnosisId?: string;
  interventionId?: string;
  payload?: Record<string, unknown>;
  nowMs?: number;
}): { context: ActiveLearningContext; startEvent: LearningEvidenceEvent } {
  const nowMs = params.nowMs ?? Date.now();
  sessionCounter = (sessionCounter + 1) % 100000;
  const sessionId = `al_${params.pattern}_${nowMs}_${sessionCounter}`;
  const conceptIds = Array.from(new Set(params.conceptIds.filter(Boolean)));
  const primaryConceptId = conceptIds[0] || '';

  const context: ActiveLearningContext = {
    sessionId,
    pattern: params.pattern,
    conceptIds,
    primaryConceptId,
    conceptLabel: params.conceptLabel,
    questionId: params.questionId,
    sectionId: params.sectionId,
    diagnosisId: params.diagnosisId,
    interventionId: params.interventionId,
    completionStatus: 'in_progress',
    startedAt: nowMs,
    payload: params.payload,
  };

  const startEvent = createActiveLearningEvidence({
    sessionId,
    pattern: params.pattern,
    conceptIds,
    outcomeKind: 'activity_started',
    dimension: ACTIVITY_REGISTRY[params.pattern].defaultDimension,
    questionId: params.questionId,
    sectionId: params.sectionId,
    recordedAt: nowMs,
  });

  return { context, startEvent };
}

export function completeGuidedApplication(
  context: ActiveLearningContext,
  result: { completedSteps: number; totalSteps: number; hintsRevealed: number; selfConfidence: number; nowMs?: number }
): { context: ActiveLearningContext; event: LearningEvidenceEvent } {
  const nowMs = result.nowMs ?? Date.now();
  const completionRatio = Math.min(1, result.completedSteps / Math.max(1, result.totalSteps));
  const hintPenalty = Math.min(0.35, result.hintsRevealed * 0.07);
  const confFactor = Math.max(0.2, Math.min(1, result.selfConfidence / 5));
  const score = Math.max(0.25, Math.min(0.9, completionRatio * 0.65 + confFactor * 0.35 - hintPenalty));
  return {
    context: {
      ...context,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized: Number(score.toFixed(2)),
      outcomeSummary: `Menyelesaikan ${result.completedSteps}/${result.totalSteps} langkah (${result.hintsRevealed} petunjuk dibuka).`,
    },
    event: createActiveLearningEvidence({
      sessionId: context.sessionId,
      pattern: 'guided_application',
      conceptIds: context.conceptIds,
      outcomeKind: 'guided_application_completed',
      dimension: 'procedural',
      scoreNormalized: score,
      isCorrect: score >= 0.6,
      questionId: context.questionId,
      recordedAt: nowMs,
      metadata: {
        completedSteps: result.completedSteps,
        hintsRevealed: result.hintsRevealed,
      },
    }),
  };
}

export function completeConceptualContrast(
  context: ActiveLearningContext,
  result: { reflectionText: string; identifiedDifference: boolean; nowMs?: number }
): { context: ActiveLearningContext; event: LearningEvidenceEvent } {
  const nowMs = result.nowMs ?? Date.now();
  const trimmed = result.reflectionText.trim();
  const score = result.identifiedDifference ? (trimmed.length >= 25 ? 0.78 : 0.6) : 0.3;
  return {
    context: {
      ...context,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized: score,
      outcomeSummary: trimmed.slice(0, 200) || 'Kontras konseptual selesai.',
    },
    event: createActiveLearningEvidence({
      sessionId: context.sessionId,
      pattern: 'conceptual_contrast',
      conceptIds: context.conceptIds,
      outcomeKind: 'contrast_completed',
      dimension: 'conceptual',
      scoreNormalized: score,
      isCorrect: result.identifiedDifference,
      recordedAt: nowMs,
      metadata: { reflectionLength: trimmed.length, identifiedDifference: result.identifiedDifference },
    }),
  };
}

export function completePredictAndExplore(
  context: ActiveLearningContext,
  result: { predictionText: string; matchAssessment: 'accurate' | 'partial' | 'incorrect'; nowMs?: number }
): { context: ActiveLearningContext; event: LearningEvidenceEvent } {
  const nowMs = result.nowMs ?? Date.now();
  const score =
    result.matchAssessment === 'accurate' ? 0.9 : result.matchAssessment === 'partial' ? 0.55 : 0.2;
  return {
    context: {
      ...context,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized: score,
      outcomeSummary: `Prediksi dinilai ${result.matchAssessment}: ${result.predictionText.trim().slice(0, 160)}`,
    },
    event: createActiveLearningEvidence({
      sessionId: context.sessionId,
      pattern: 'predict_and_explore',
      conceptIds: context.conceptIds,
      outcomeKind: 'prediction_evaluated',
      dimension: 'conceptual',
      scoreNormalized: score,
      isCorrect: result.matchAssessment === 'accurate',
      questionId: context.questionId,
      recordedAt: nowMs,
      metadata: { matchAssessment: result.matchAssessment },
    }),
  };
}

export function completeTransferChallenge(
  context: ActiveLearningContext,
  result: { responseText: string; selfRating: 'strong' | 'developing' | 'needs_work'; difficultyTier: string; nowMs?: number }
): { context: ActiveLearningContext; event: LearningEvidenceEvent } {
  const nowMs = result.nowMs ?? Date.now();
  const score =
    result.selfRating === 'strong' ? 0.9 : result.selfRating === 'developing' ? 0.6 : 0.25;
  return {
    context: {
      ...context,
      completionStatus: 'completed',
      completedAt: nowMs,
      scoreNormalized: score,
      outcomeSummary: `Tantangan transfer (${result.difficultyTier}): ${result.selfRating}.`,
    },
    event: createActiveLearningEvidence({
      sessionId: context.sessionId,
      pattern: 'transfer_challenge',
      conceptIds: context.conceptIds,
      outcomeKind: 'transfer_evaluated',
      dimension: 'transfer',
      scoreNormalized: score,
      isCorrect: result.selfRating === 'strong',
      recordedAt: nowMs,
      metadata: { selfRating: result.selfRating, difficultyTier: result.difficultyTier },
    }),
  };
}

/**
 * Marks an active learning session abandoned (never completed) and emits a non-evaluative event.
 */
export function abandonActiveLearning(
  context: ActiveLearningContext,
  nowMs = Date.now()
): { context: ActiveLearningContext; event: LearningEvidenceEvent } {
  return {
    context: {
      ...context,
      completionStatus: 'abandoned',
      completedAt: nowMs,
    },
    event: createActiveLearningEvidence({
      sessionId: context.sessionId,
      pattern: context.pattern,
      conceptIds: context.conceptIds,
      outcomeKind: 'activity_abandoned',
      dimension: ACTIVITY_REGISTRY[context.pattern].defaultDimension,
      recordedAt: nowMs,
    }),
  };
}

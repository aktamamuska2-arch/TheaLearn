import { LikertLevel, VariabilityIndicator, VariabilityIndicatorId } from '../types';

export interface LikertLevelMeta {
  level: LikertLevel;
  labelId: string;
  labelEn: string;
  shortDescId: string;
  shortDescEn: string;
  recommendedIndicatorCount: number;
}

export const LIKERT_LEVELS: LikertLevelMeta[] = [
  {
    level: 1,
    labelId: '1 · Sangat Mudah',
    labelEn: '1 · Very Easy',
    shortDescId: 'Ingatan langsung & definisi dasar (C1).',
    shortDescEn: 'Direct recall & foundational definitions (C1).',
    recommendedIndicatorCount: 2,
  },
  {
    level: 2,
    labelId: '2 · Mudah',
    labelEn: '2 · Easy',
    shortDescId: 'Pemahaman konsep inti secara lugas (C2).',
    shortDescEn: 'Straightforward conceptual comprehension (C2).',
    recommendedIndicatorCount: 3,
  },
  {
    level: 3,
    labelId: '3 · Sedang',
    labelEn: '3 · Moderate',
    shortDescId: 'Aplikasi konsep pada contoh rutin (C3).',
    shortDescEn: 'Applying concepts to routine examples (C3).',
    recommendedIndicatorCount: 5,
  },
  {
    level: 4,
    labelId: '4 · Menantang',
    labelEn: '4 · Challenging',
    shortDescId: 'Analisis hubungan antar-konsep & pengecoh kuat (C4).',
    shortDescEn: 'Analyzing concept relationships & stronger distractors (C4).',
    recommendedIndicatorCount: 7,
  },
  {
    level: 5,
    labelId: '5 · Sulit',
    labelEn: '5 · Hard',
    shortDescId: 'Sintesis studi kasus kompleks & penalaran multi-langkah (C5).',
    shortDescEn: 'Complex case synthesis & multi-step reasoning (C5).',
    recommendedIndicatorCount: 9,
  },
  {
    level: 6,
    labelId: '6 · Sangat Sulit (HOTS)',
    labelEn: '6 · Very Hard (HOTS)',
    shortDescId: 'Evaluasi kritis ekstrem dengan seluruh 10 indikator kebervariasian aktif (C6).',
    shortDescEn: 'Extreme critical evaluation with all 10 variability indicators active (C6).',
    recommendedIndicatorCount: 10,
  },
];

export const VARIABILITY_INDICATORS: VariabilityIndicator[] = [
  {
    id: 'bloom_depth',
    order: 1,
    titleId: '1. Kedalaman Kognitif Bloom',
    titleEn: '1. Bloom Cognitive Depth',
    descriptionId: 'Menggeser soal dari hafalan C1–C2 menuju analisis, evaluasi, dan sintesis C4–C6.',
    descriptionEn: 'Shifts questions from C1–C2 recall toward C4–C6 analysis, evaluation, and synthesis.',
    promptDirective:
      'Vary cognitive demand according to Likert level: move away from plain definition recall toward mechanism analysis, evaluation, or diagnostic judgment.',
    minRecommendedLikert: 1,
  },
  {
    id: 'scenario_framing',
    order: 2,
    titleId: '2. Kompleksitas Skenario & Konteks',
    titleEn: '2. Scenario & Context Framing',
    descriptionId: 'Membingkai pertanyaan dalam studi kasus klinis, eksperimen, atau situasi dunia nyata.',
    descriptionEn: 'Frames questions inside mini case studies, experiments, or real-world contexts.',
    promptDirective:
      'Embed the question inside a realistic scenario, lab observation, or applied situation rather than an isolated textbook sentence.',
    minRecommendedLikert: 2,
  },
  {
    id: 'multi_hop_reasoning',
    order: 3,
    titleId: '3. Penalaran Multi-Langkah',
    titleEn: '3. Multi-Hop Reasoning',
    descriptionId: 'Memerlukan 2–4 rantai inferensi logis sebelum menyimpulkan jawaban yang tepat.',
    descriptionEn: 'Requires 2–4 chained logical inferences before reaching the correct conclusion.',
    promptDirective:
      'Require at least 2–3 chained reasoning steps (cause -> intermediate mechanism -> outcome) rather than a single-step lookup.',
    minRecommendedLikert: 3,
  },
  {
    id: 'plausible_distractors',
    order: 4,
    titleId: '4. Kualitas Pengecoh (Miskonsepsi)',
    titleEn: '4. Misconception-Based Distractors',
    descriptionId: 'Opsi salah dirancang menyerupai jawaban benar berdasarkan kesalahan berpikir umum.',
    descriptionEn: 'Wrong choices mirror realistic student misconceptions and near-miss reasoning.',
    promptDirective:
      'Craft 3 highly plausible distractors grounded in common misconceptions, subtle boundary errors, or partial truths (never obviously absurd options).',
    minRecommendedLikert: 1,
  },
  {
    id: 'cross_concept_synthesis',
    order: 5,
    titleId: '5. Integrasi Lintas Konsep',
    titleEn: '5. Cross-Concept Synthesis',
    descriptionId: 'Menggabungkan dua atau lebih subtopik sekaligus dalam satu permasalahan terpadu.',
    descriptionEn: 'Combines two or more subtopics or mechanisms within a single question.',
    promptDirective:
      'Connect at least two distinct concepts or stages from the study material so the learner must synthesize relationships across topics.',
    minRecommendedLikert: 4,
  },
  {
    id: 'stimulus_diversity',
    order: 6,
    titleId: '6. Variasi Format Stimulus',
    titleEn: '6. Stimulus Format Diversity',
    descriptionId: 'Mengubah pola stimulus: sebab-akibat, analogi, potongan data/hasil uji, atau audit klaim.',
    descriptionEn: 'Rotates stimulus formats: cause-effect, analogy, mini data snippet, or claim audit.',
    promptDirective:
      'Rotate question stimulus style (e.g., experimental data comparison, analogy evaluation, error diagnosis, or conditional prediction) across questions.',
    minRecommendedLikert: 2,
  },
  {
    id: 'negation_edge_cases',
    order: 7,
    titleId: '7. Logika Pengecualian & Kasus Batas',
    titleEn: '7. Edge-Case & Inversion Logic',
    descriptionId: 'Menguji kondisi anomali, syarat batas, gangguan sistem, atau pengecualian aturan.',
    descriptionEn: 'Tests boundary conditions, system disruptions, anomalies, or rule exceptions.',
    promptDirective:
      'Probe edge cases, limiting conditions, disruptions ("what fails if X is blocked?"), or exception logic rather than standard textbook cases.',
    minRecommendedLikert: 4,
  },
  {
    id: 'knowledge_transfer',
    order: 8,
    titleId: '8. Transfer ke Konteks Baru',
    titleEn: '8. Novel Domain Transfer',
    descriptionId: 'Menerapkan prinsip dari materi ke situasi baru yang tidak disebutkan secara eksplisit.',
    descriptionEn: 'Applies core principles to unfamiliar situations not explicitly stated in the notes.',
    promptDirective:
      'Ask the learner to transfer the underlying principle to a novel or unfamiliar example not literally quoted in the source material.',
    minRecommendedLikert: 5,
  },
  {
    id: 'information_filtering',
    order: 9,
    titleId: '9. Penyaringan & Densitas Informasi',
    titleEn: '9. Information Filtering',
    descriptionId: 'Menyertakan detail kontekstual tambahan agar pembelajar memilah fakta yang benar-benar relevan.',
    descriptionEn: 'Includes realistic contextual details requiring learners to isolate relevant variables.',
    promptDirective:
      'Include realistic peripheral details in the stem so the learner must identify which variables are causally relevant and ignore red herrings.',
    minRecommendedLikert: 5,
  },
  {
    id: 'perspective_shift',
    order: 10,
    titleId: '10. Pergeseran Sudut Pandang & Sintaksis',
    titleEn: '10. Perspective & Syntactic Shift',
    descriptionId: 'Mengubah arah pertanyaan: prediksi dampak, diagnosis akar masalah, atau perbandingan efisiensi.',
    descriptionEn: 'Shifts questioning angle: impact prediction, root-cause diagnosis, or mechanism comparison.',
    promptDirective:
      'Vary sentence structure and epistemic perspective (root-cause diagnosis, comparative trade-off, or downstream consequence prediction).',
    minRecommendedLikert: 3,
  },
];

export function getDefaultIndicatorsForLikert(level: LikertLevel): VariabilityIndicatorId[] {
  const count = LIKERT_LEVELS.find((l) => l.level === level)?.recommendedIndicatorCount ?? 5;
  const sorted = [...VARIABILITY_INDICATORS].sort(
    (a, b) => a.minRecommendedLikert - b.minRecommendedLikert || a.order - b.order
  );
  return sorted.slice(0, count).map((ind) => ind.id);
}

export function getLikertMeta(level: LikertLevel): LikertLevelMeta {
  return LIKERT_LEVELS.find((l) => l.level === level) ?? LIKERT_LEVELS[2];
}

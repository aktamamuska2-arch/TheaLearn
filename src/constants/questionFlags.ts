import { QuestionFlagReason, UiLanguage } from '../types';

export interface QuestionFlagOption {
  id: QuestionFlagReason;
  labelId: string;
  labelEn: string;
  descriptionId: string;
  descriptionEn: string;
  aiHint: string;
}

export const QUESTION_FLAG_OPTIONS: QuestionFlagOption[] = [
  {
    id: 'katex_unreadable',
    labelId: 'KaTeX / Rumus Tidak Terbaca',
    labelEn: 'Unreadable KaTeX / Broken Math',
    descriptionId:
      'Simbol LaTeX mentah ($/$$), rumus bertumpuk, atau ekspresi matematika terpotong.',
    descriptionEn:
      'Raw LaTeX delimiters ($/$$), broken rendering, or truncated mathematical notation.',
    aiHint: 'Ensure valid KaTeX $...$ math delimiters without malformed braces or broken LaTeX commands.',
  },
  {
    id: 'wrong_answer_key',
    labelId: 'Kunci Jawaban / Pembahasan Salah',
    labelEn: 'Wrong Answer Key or Explanation',
    descriptionId:
      'Tidak ada jawaban benar, perhitungan kunci keliru, atau pembahasan bertentangan.',
    descriptionEn:
      'No valid correct option, arithmetic error in the key, or contradictory explanation.',
    aiHint: 'Re-verify mathematical derivation and option alignment so exactly the intended option is mathematically correct.',
  },
  {
    id: 'off_topic_irrelevant',
    labelId: 'Tidak Nyambung dengan Materi',
    labelEn: 'Off-Topic / Irrelevant to Material',
    descriptionId:
      'Topik pertanyaan melenceng jauh dari dokumen sumber atau Study Set aktif.',
    descriptionEn:
      'Question strays outside the uploaded source materials or Study Set focus.',
    aiHint: 'Ground every question strictly in the retrieved source pages and active Study Set syllabus.',
  },
  {
    id: 'ambiguous_broken_logic',
    labelId: 'Pertanyaan Error / Rancu / Kembar',
    labelEn: 'Broken Logic / Ambiguous / Duplicate Options',
    descriptionId:
      'Kalimat terpotong, informasi soal kurang, atau ada lebih dari satu opsi benar/identik.',
    descriptionEn:
      'Truncated stem, missing givens, fatal ambiguity, or duplicate answer options.',
    aiHint: 'Provide complete premises, distinct non-overlapping options, and unambiguous single-answer logic.',
  },
  {
    id: 'broken_visual_or_media',
    labelId: 'Grafik / Diagram / Tabel Bermasalah',
    labelEn: 'Broken Graph / Diagram / Table',
    descriptionId:
      'Grafik tidak muncul, skala sumbu terpotong, atau visual tidak cocok dengan pertanyaan.',
    descriptionEn:
      'Graph fails to render, clipped axes/labels, or visual mismatch with the question.',
    aiHint: 'Keep graph/table specs well-bounded and strictly consistent with the numerical values in the stem.',
  },
  {
    id: 'typo_or_language',
    labelId: 'Typo Berat / Bahasa Kacau',
    labelEn: 'Severe Typo / Garbled Language',
    descriptionId:
      'Salah ketik parah, bahasa tercampur acak, atau kalimat sulit dipahami.',
    descriptionEn:
      'Major spelling errors, mixed garbled phrasing, or incoherent wording.',
    aiHint: 'Write clean, natural, grammatically consistent text matching the requested study language.',
  },
  {
    id: 'other',
    labelId: 'Masalah Lainnya',
    labelEn: 'Other Issue',
    descriptionId:
      'Ada kendala lain pada soal yang ingin Anda catat secara khusus.',
    descriptionEn:
      'Another specific issue with this question that should be noted.',
    aiHint: 'Address user-reported quality issue carefully.',
  },
];

export function getQuestionFlagLabel(reason: QuestionFlagReason, uiLang: UiLanguage): string {
  const found = QUESTION_FLAG_OPTIONS.find((o) => o.id === reason);
  if (!found) return uiLang === 'id' ? 'Bermasalah' : 'Flagged';
  return uiLang === 'id' ? found.labelId : found.labelEn;
}

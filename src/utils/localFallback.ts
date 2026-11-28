import {
  FlashcardItem,
  LikertLevel,
  QuestionItem,
  StudyGuideChecklistItem,
  StudyGuideData,
  StudyGuideSection,
  StudySet,
  VariabilityIndicatorId,
} from '../types';
import { computeMaterialFingerprint } from './storage';

interface ExtractedFact {
  title: string;
  sentence: string;
  keywords: string[];
  sourceLabel: string;
}

function splitSentencesClean(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/===\s*HALAMAN\s+\d+\s*===/gi, '\n')
    .replace(/\[(?:RINGKASAN AI|TRANSKRIP|CATATAN TULISAN TANGAN)\]/gi, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-*•\d.)]+\s*/, '').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 28 && s.length <= 360);
}

function extractKeywordsFromText(text: string, max = 5): string[] {
  const stopWords = new Set([
    'yang', 'dan', 'atau', 'untuk', 'dengan', 'pada', 'dari', 'dalam', 'adalah',
    'yaitu', 'sebagai', 'oleh', 'akan', 'dapat', 'karena', 'agar', 'juga', 'ini',
    'itu', 'tersebut', 'tidak', 'lebih', 'saat', 'ketika', 'antara', 'sehingga',
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was',
    'were', 'which', 'when', 'where', 'have', 'has', 'had', 'their', 'about',
  ]);

  const counts = new Map<string, number>();
  const words = text
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !stopWords.has(w.toLowerCase()));

  for (const w of words) {
    const key = w.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));
}

function collectCorpusBlocks(studySet: StudySet): Array<{ title: string; text: string }> {
  const blocks: Array<{ title: string; text: string }> = [];

  for (const mat of studySet.materials) {
    if (Array.isArray(mat.pageNotes) && mat.pageNotes.length > 0) {
      for (const pn of mat.pageNotes) {
        const body = (pn.aiSummaryNote || pn.rawText || '').trim();
        if (body.length > 30) {
          blocks.push({
            title: `${mat.title} (Hal. ${pn.pageNumber})`,
            text: body,
          });
        }
      }
    } else if (mat.content?.trim()) {
      const content = mat.content.trim();
      const pageSplits = content.split(/(?====\s*HALAMAN\s+\d+)/i).filter((p) => p.trim().length > 30);
      if (pageSplits.length > 1) {
        pageSplits.slice(0, 8).forEach((chunk, idx) => {
          blocks.push({
            title: `${mat.title} · Bagian ${idx + 1}`,
            text: chunk.trim(),
          });
        });
      } else {
        // Split long plain material into 3-4 balanced chunks
        const chunkLen = Math.max(900, Math.ceil(content.length / 4));
        for (let i = 0; i < content.length && blocks.length < 6; i += chunkLen) {
          const slice = content.slice(i, i + chunkLen).trim();
          if (slice.length > 20) {
            blocks.push({
              title: blocks.length === 0 ? mat.title : `${mat.title} · Bagian ${blocks.length + 1}`,
              text: slice,
            });
          }
        }
      }
    }
  }

  if (blocks.length === 0 && studySet.promptTopic.trim()) {
    blocks.push({
      title: studySet.title || 'Topik Belajar',
      text: studySet.promptTopic.trim(),
    });
  }

  return blocks;
}

/**
 * Deterministic local Study Guide + Checklist builder used only when all AI tiers fail.
 */
export function buildLocalStudyGuideFallback(studySet: StudySet): StudyGuideData {
  const isEn = studySet.language === 'en';
  const blocks = collectCorpusBlocks(studySet);
  const fingerprint = computeMaterialFingerprint(studySet);

  const sections: StudyGuideSection[] = [];
  const checklist: StudyGuideChecklistItem[] = [];

  if (blocks.length === 0) {
    const topic = studySet.title || studySet.promptTopic || 'Materi Belajar';
    sections.push({
      title: topic,
      summary: isEn
        ? `Foundational overview for ${topic}. Add notes or upload documents to enrich this guide.`
        : `Ringkasan dasar untuk topik ${topic}. Tambahkan catatan atau dokumen untuk memperkaya panduan ini.`,
      keyPoints: [
        isEn ? `Core principles and definitions of ${topic}` : `Prinsip inti dan definisi dasar ${topic}`,
        isEn ? `Practical application and analysis of ${topic}` : `Penerapan praktis dan analisis konsep ${topic}`,
      ],
      glossary: [],
    });
  } else {
    // Group up to 6 balanced sections
    const capped = blocks.slice(0, 6);
    capped.forEach((blk, idx) => {
      const sentences = splitSentencesClean(blk.text);
      const summary =
        sentences.slice(0, 3).join(' ') || blk.text.slice(0, 420).trim();
      const keyPoints =
        sentences.length > 0
          ? sentences.slice(0, 4)
          : [blk.text.slice(0, 180).trim()];

      const keywords = extractKeywordsFromText(blk.text, 5);
      const glossary = keywords.slice(0, 3).map((kw) => {
        const matchingSentence =
          sentences.find((s) => s.toLowerCase().includes(kw.toLowerCase())) ||
          summary;
        return {
          term: kw,
          definition: matchingSentence.slice(0, 200),
        };
      });

      const sectionTitle =
        blk.title.length > 65 ? `${blk.title.slice(0, 62)}...` : blk.title;

      sections.push({
        title: sectionTitle,
        summary,
        keyPoints,
        glossary,
      });

      keyPoints.slice(0, 3).forEach((kp) => {
        checklist.push({
          id: `chk-local-${checklist.length + 1}`,
          sectionIndex: idx,
          sectionTitle,
          topic: kp.slice(0, 105),
          keyConcepts: keywords.slice(0, 3),
          sourceKeywords: keywords,
          sourceSnippet: kp,
        });
      });
    });
  }

  return {
    overview: isEn
      ? `Structured local fallback guide synthesized from ${blocks.length || 1} material section(s) of "${studySet.title}". You can regenerate with AI anytime once a model/key responds normally.`
      : `Panduan cadangan lokal terstruktur yang disusun otomatis dari ${blocks.length || 1} bagian materi "${studySet.title}". Anda dapat menekan "Perbarui dengan AI" kapan saja saat model/API key siap.`,
    sections,
    checklist,
    materialFingerprint: fingerprint,
    generatedAt: Date.now(),
    modelId: 'local-fallback',
    isLocalFallback: true,
  };
}

function collectFactsForQuestions(studySet: StudySet): ExtractedFact[] {
  const facts: ExtractedFact[] = [];

  if (studySet.studyGuide) {
    for (const sec of studySet.studyGuide.sections) {
      for (const kp of sec.keyPoints) {
        if (kp.trim().length >= 20) {
          facts.push({
            title: sec.title,
            sentence: kp.trim(),
            keywords: extractKeywordsFromText(kp, 4),
            sourceLabel: sec.title,
          });
        }
      }
      for (const g of sec.glossary || []) {
        if (g.term && g.definition) {
          facts.push({
            title: g.term,
            sentence: `${g.term}: ${g.definition}`,
            keywords: [g.term],
            sourceLabel: sec.title,
          });
        }
      }
    }
  }

  for (const blk of collectCorpusBlocks(studySet)) {
    const sentences = splitSentencesClean(blk.text);
    for (const s of sentences.slice(0, 6)) {
      facts.push({
        title: blk.title,
        sentence: s,
        keywords: extractKeywordsFromText(s, 4),
        sourceLabel: blk.title,
      });
    }
  }

  return facts;
}

/**
 * Deterministic local Question builder used only when all AI generation & repair tiers fail.
 */
export function buildLocalQuestionsFallback(params: {
  studySet: StudySet;
  count: number;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  targetChecklistItems?: StudyGuideChecklistItem[];
}): QuestionItem[] {
  const { studySet, count, likertLevel, activeIndicators, targetChecklistItems } = params;
  const isEn = studySet.language === 'en';
  const facts = collectFactsForQuestions(studySet);
  const safeIndicators = activeIndicators.length > 0 ? activeIndicators.slice(0, 4) : ['bloom_depth' as VariabilityIndicatorId];

  const topicFallback = studySet.promptTopic.trim() || studySet.title || 'Topik Belajar';
  const genericStatements = [
    isEn
      ? `Core mechanism and foundational principle of ${topicFallback}`
      : `Mekanisme inti dan prinsip dasar dalam ${topicFallback}`,
    isEn
      ? `Primary relationship between key variables in ${topicFallback}`
      : `Hubungan utama antar variabel penting pada ${topicFallback}`,
    isEn
      ? `Boundary condition and limiting factor in ${topicFallback}`
      : `Kondisi batas dan faktor pembatas pada penerapan ${topicFallback}`,
    isEn
      ? `Diagnostic comparison of concepts within ${topicFallback}`
      : `Perbandingan diagnostik antar konsep dalam ${topicFallback}`,
  ];

  const poolFacts: ExtractedFact[] =
    facts.length > 0
      ? facts
      : genericStatements.map((s, idx) => ({
          title: `${studySet.title} #${idx + 1}`,
          sentence: s,
          keywords: extractKeywordsFromText(topicFallback, 3),
          sourceLabel: studySet.title,
        }));

  const questions: QuestionItem[] = [];

  for (let i = 0; i < count; i++) {
    const primary = poolFacts[i % poolFacts.length];
    const otherFacts = poolFacts.filter((_, idx) => idx !== i % poolFacts.length);
    const keywordFocus = primary.keywords[0] || primary.sourceLabel;
    const secondaryKw = primary.keywords[1] || studySet.title;

    // Rotate 4 pedagogical archetypes: 0 = concept, 1 = cloze, 2 = causal/mechanism, 3 = contrast
    const archetype = i % 4;

    let questionText = '';
    let correctText = primary.sentence.slice(0, 130);
    const distractors: string[] = [];
    let scratchpad = '';

    if (archetype === 1 && keywordFocus.length >= 4 && primary.sentence.toLowerCase().includes(keywordFocus.toLowerCase())) {
      // Archetype 1: Analytical Cloze Completion
      const regex = new RegExp(`\\b${keywordFocus.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      const maskedSentence = primary.sentence.replace(regex, '______');
      if (maskedSentence !== primary.sentence) {
        questionText = isEn
          ? `[Local Fallback] Complete the concept statement from "${primary.sourceLabel}": "${maskedSentence}"`
          : `[Cadangan Lokal] Lengkapi pernyataan konsep dari "${primary.sourceLabel}": "${maskedSentence}"`;
        correctText = keywordFocus;

        const keywordPool = Array.from(
          new Set(
            poolFacts
              .flatMap((f) => f.keywords)
              .filter((kw) => kw.toLowerCase() !== keywordFocus.toLowerCase() && kw.length >= 3)
          )
        );
        for (const kw of keywordPool) {
          if (distractors.length >= 3) break;
          distractors.push(kw);
        }
        const clozeFallbacks = isEn
          ? ['Secondary coefficient', 'Inverse boundary', 'Unrelated catalyst']
          : ['Koefisien sekunder', 'Variabel eksternal', 'Parameter invers'];
        while (distractors.length < 3) {
          distractors.push(clozeFallbacks[distractors.length]);
        }
        scratchpad = isEn
          ? `Cloze anchor on keyword "${keywordFocus}" directly extracted from "${primary.sourceLabel}".`
          : `Soal isian analitis berdasar kata kunci "${keywordFocus}" yang diekstrak langsung dari "${primary.sourceLabel}".`;
      }
    }

    if (!questionText) {
      // Gather sentence distractors from other facts
      for (const cand of otherFacts) {
        const shortened = cand.sentence.slice(0, 125);
        if (shortened !== primary.sentence.slice(0, 125) && !distractors.includes(shortened)) {
          distractors.push(shortened);
        }
        if (distractors.length >= 3) break;
      }

      const craftedDistractors = isEn
        ? [
            `Only applies as an unrelated secondary assumption outside ${primary.sourceLabel}`,
            `Reverses the causal direction described for ${keywordFocus} in ${primary.sourceLabel}`,
            `Ignores the core condition linking ${keywordFocus} and ${secondaryKw}`,
          ]
        : [
            `Hanya berlaku sebagai asumsi sekunder di luar konteks ${primary.sourceLabel}`,
            `Membalik arah mekanisme hubungan ${keywordFocus} yang dijelaskan pada ${primary.sourceLabel}`,
            `Mengabaikan syarat utama yang mengaitkan ${keywordFocus} dengan ${secondaryKw}`,
          ];

      while (distractors.length < 3) {
        distractors.push(craftedDistractors[distractors.length]);
      }

      if (archetype === 2) {
        questionText = isEn
          ? `[Local Fallback] Which mechanism or relationship accurately explains ${keywordFocus} in "${primary.sourceLabel}"?`
          : `[Cadangan Lokal] Mekanisme atau hubungan manakah yang paling tepat menjelaskan ${keywordFocus} pada "${primary.sourceLabel}"?`;
        scratchpad = isEn
          ? `Causal/mechanism verification anchored on "${primary.sentence.slice(0, 90)}..." against contrasting distractors.`
          : `Verifikasi mekanisme berdasar kalimat acuan "${primary.sentence.slice(0, 90)}..." dibandingkan pengecoh kontras.`;
      } else if (archetype === 3) {
        questionText = isEn
          ? `[Local Fallback] When evaluating ${keywordFocus} within "${primary.sourceLabel}", which conclusion aligns with the source material?`
          : `[Cadangan Lokal] Saat mengevaluasi konsep ${keywordFocus} dalam "${primary.sourceLabel}", kesimpulan manakah yang sesuai dengan materi sumber?`;
        scratchpad = isEn
          ? `Contrastive check isolating the verified principle of ${keywordFocus} from inverted or out-of-scope claims.`
          : `Evaluasi kontras memisahkan prinsip terverifikasi tentang ${keywordFocus} dari klaim yang terbalik/di luar cakupan.`;
      } else {
        questionText = isEn
          ? `[Local Fallback] Based on "${primary.sourceLabel}", which statement accurately captures the key concept regarding ${keywordFocus}?`
          : `[Cadangan Lokal] Berdasarkan bagian "${primary.sourceLabel}", pernyataan manakah yang paling tepat menjelaskan konsep terkait ${keywordFocus}?`;
        scratchpad = isEn
          ? `Direct concept anchor from "${primary.sourceLabel}" focused on ${keywordFocus}.`
          : `Penjangkaran konsep langsung dari "${primary.sourceLabel}" yang berfokus pada ${keywordFocus}.`;
      }
    }

    const correctIndex = i % 4;
    const optionsArr = [...distractors.slice(0, 3)];
    optionsArr.splice(correctIndex, 0, correctText);

    const chk = targetChecklistItems?.[i % (targetChecklistItems.length || 1)];

    questions.push({
      id: `q-local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      question: questionText,
      options: [optionsArr[0], optionsArr[1], optionsArr[2], optionsArr[3]],
      correctIndex,
      reasoningScratchpad: scratchpad,
      explanationBullets: [
        isEn
          ? `Directly anchored in ${primary.sourceLabel}: "${primary.sentence}"`
          : `Merujuk langsung pada ${primary.sourceLabel}: "${primary.sentence}"`,
        isEn
          ? 'Generated by deterministic local fallback because AI models/keys were temporarily unavailable or returned invalid JSON.'
          : 'Disusun oleh sistem cadangan lokal karena model/API key AI sementara tidak merespons JSON valid. Anda dapat menekan Buat Soal AI lagi kapan saja.',
      ],
      glossaryTerms: primary.keywords.slice(0, 2).map((kw) => ({
        term: kw,
        definition: primary.sentence.slice(0, 180),
      })),
      difficultyLikert: likertLevel,
      activeIndicators: safeIndicators,
      modelId: 'local-fallback',
      userAnswerIndex: null,
      userRating: null,
      coveredChecklistIds: chk ? [chk.id] : undefined,
      coveredChecklistLabels: chk ? [chk.topic] : undefined,
      isLocalFallback: true,
    });
  }

  return questions;
}

/**
 * Deterministic local Flashcards builder used if AI flashcard generation fails completely.
 */
export function buildLocalFlashcardsFallback(
  studySet: StudySet,
  count: number,
  likertLevel: LikertLevel
): FlashcardItem[] {
  const isEn = studySet.language === 'en';
  const extracted = collectFactsForQuestions(studySet);
  const topicFallback = studySet.promptTopic.trim() || studySet.title || 'Topik Belajar';

  const facts: ExtractedFact[] =
    extracted.length > 0
      ? extracted
      : [
          {
            title: topicFallback,
            sentence: isEn
              ? `Foundational principles, key mechanisms, and core definitions within ${topicFallback}.`
              : `Prinsip dasar, mekanisme utama, dan definisi inti dalam ${topicFallback}.`,
            keywords: extractKeywordsFromText(topicFallback, 3),
            sourceLabel: studySet.title || topicFallback,
          },
          {
            title: topicFallback,
            sentence: isEn
              ? `Boundary conditions and practical applications of ${topicFallback}.`
              : `Syarat batas serta penerapan praktis dari konsep ${topicFallback}.`,
            keywords: extractKeywordsFromText(topicFallback, 3),
            sourceLabel: studySet.title || topicFallback,
          },
          {
            title: topicFallback,
            sentence: isEn
              ? `Common misconceptions and analytical distinctions in ${topicFallback}.`
              : `Miskonsepsi umum dan pembedaan analitis pada topik ${topicFallback}.`,
            keywords: extractKeywordsFromText(topicFallback, 3),
            sourceLabel: studySet.title || topicFallback,
          },
        ];

  const items: FlashcardItem[] = [];

  for (let i = 0; i < Math.min(count, Math.max(3, facts.length)); i++) {
    const fact = facts[i % facts.length];
    const kw = fact.keywords[0] || fact.title;
    items.push({
      id: `fc-local-${Date.now()}-${i}`,
      front: isEn
        ? `Explain the key concept of "${kw}" in ${fact.sourceLabel}`
        : `Jelaskan konsep utama "${kw}" pada ${fact.sourceLabel}`,
      back: fact.sentence,
      hint: fact.keywords.slice(1, 3).join(', ') || fact.sourceLabel,
      difficultyLikert: likertLevel,
      mastery: 'new',
      reviewCount: 0,
      isLocalFallback: true,
    });
  }

  return items;
}

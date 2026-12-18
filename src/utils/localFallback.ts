import {
  ConceptMappingSource,
  FlashcardItem,
  KnowledgeNode,
  LikertLevel,
  QuestionItem,
  StudyGuideChecklistItem,
  StudyGuideData,
  StudyGuideSection,
  StudySet,
  VariabilityIndicatorId,
} from '../types';
import { computeMaterialFingerprint } from './storage';
import { bindStudyGuideSectionsToGraph, findPrerequisiteAncestors } from './knowledgeGraph';
import { shuffleStringArrayDeterministic } from './questionHelpers';
import { applyDeterministicEnglishSpec } from './englishEngine';
import {
  formatSourceLabelForPrompt,
  isAdministrativeMetadataLine,
  isLowSubstanceMetaPage,
  sanitizeMaterialForSubstance,
} from './substanceFilter';

interface ExtractedFact {
  title: string;
  sentence: string;
  keywords: string[];
  sourceLabel: string;
}

function stripMarkdownAndPromptNoise(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/`+/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(
      /^(?:soal|pertanyaan|latihan|nomor|no\.?)\s*\d*\s*(?:\([^)]*\))?\s*[:.)-]?\s*/i,
      ''
    )
    .replace(/^[-*•\d.)]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isImperativeWorksheetPrompt(s: string): boolean {
  const lower = s.toLowerCase();
  if (s.endsWith('?')) return true;
  return /\b(?:tentukan|hitunglah|jelaskan|sebutkan|pilihlah|tuliskan|carilah|manakah|berapakah|apakah|bagaimanakah|mengapakah|uraikan|analisis|bandingkan)\b/i.test(
    lower
  );
}

function isAdminHeaderNoise(s: string): boolean {
  if (isAdministrativeMetadataLine(s)) return true;
  const lower = s.toLowerCase();
  if (
    /^(?:sumber|catatan|note|petunjuk|keterangan|level kognitif|indikator|kompetensi dasar|tujuan pembelajaran)\s*:/i.test(
      lower
    )
  ) {
    return true;
  }
  if (
    /\b(?:semester\s+(?:ganjil|genap)|tahun\s+ajaran|kisi[- ]kisi|pada soal sebenarnya|semua angka pada contoh|soal asli tidak tersedia|sma\s+labschool|page\s+\d+\s+of\s+\d+|halaman\s+\d+\s+dari\s+\d+)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  if (
    /\bkelas\s+(?:x|xi|xii|\d{1,2})\b/i.test(lower) &&
    /\b(?:fase\s+[a-f]|semester|20\d{2}\/20\d{2}|sma|smk|smp)\b/i.test(lower)
  ) {
    return true;
  }
  return false;
}

function splitSentencesClean(text: string): string[] {
  const all = text
    .replace(/\r\n/g, '\n')
    .replace(/===\s*HALAMAN\s+\d+\s*===/gi, '\n')
    .replace(/\[(?:RINGKASAN AI|TRANSKRIP|CATATAN TULISAN TANGAN)\]/gi, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(stripMarkdownAndPromptNoise)
    .filter((s) => s.length >= 28 && s.length <= 360);

  const withoutHeaders = all.filter((s) => !isAdminHeaderNoise(s));
  const pool = withoutHeaders.length > 0 ? withoutHeaders : all;
  const declarative = pool.filter((s) => !isImperativeWorksheetPrompt(s));
  return declarative.length > 0 ? declarative : pool;
}

function extractKeywordsFromText(text: string, max = 5): string[] {
  const stopWords = new Set([
    // Indonesian conjunctions, prepositions, & generic verbs/prompt words
    'yang', 'dan', 'atau', 'untuk', 'dengan', 'pada', 'dari', 'dalam', 'adalah',
    'yaitu', 'sebagai', 'oleh', 'akan', 'dapat', 'karena', 'agar', 'juga', 'ini',
    'itu', 'tersebut', 'tidak', 'lebih', 'saat', 'ketika', 'antara', 'sehingga',
    'menggunakan', 'digunakan', 'terbentuk', 'membentuk', 'berdasarkan', 'menentukan',
    'tentukan', 'memiliki', 'mempunyai', 'merupakan', 'menunjukkan', 'menghasilkan',
    'terjadi', 'disebut', 'dikenal', 'berfungsi', 'berperan', 'berikut', 'melalui',
    'terhadap', 'secara', 'sangat', 'banyak', 'hanya', 'semua', 'setiap', 'bisa',
    'harus', 'perlu', 'pilihan', 'ganda', 'soal', 'nomor', 'halaman', 'bagian',
    'contoh', 'jelaskan', 'sebutkan', 'hitunglah', 'pilihlah', 'manakah', 'berapakah',
    'apakah', 'antara', 'kedua', 'pertama', 'salah', 'benar', 'tepat', 'sesuai',
    // English stopwords & generic verbs
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was',
    'were', 'which', 'when', 'where', 'have', 'has', 'had', 'their', 'about',
    'using', 'used', 'between', 'through', 'during', 'should', 'could', 'would',
    'question', 'choice', 'multiple', 'determine', 'calculate', 'explain', 'example',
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
    const cleanMatTitle = formatSourceLabelForPrompt(mat.title);
    if (Array.isArray(mat.pageNotes) && mat.pageNotes.length > 0) {
      const totalPages = mat.pageNotes.length;
      const substantiveNotes = mat.pageNotes.filter((pn) => {
        const rawBody = (pn.aiSummaryNote || pn.rawText || '').trim();
        return rawBody.length > 0 && !isLowSubstanceMetaPage(rawBody, pn.pageNumber, totalPages);
      });
      const chosenNotes = substantiveNotes.length > 0 ? substantiveNotes : mat.pageNotes;
      for (const pn of chosenNotes) {
        const body = sanitizeMaterialForSubstance((pn.aiSummaryNote || pn.rawText || '').trim());
        if (body.length > 30) {
          blocks.push({
            title: `${cleanMatTitle} (Hal. ${pn.pageNumber})`,
            text: body,
          });
        }
      }
    } else if (mat.content?.trim()) {
      const content = sanitizeMaterialForSubstance(mat.content.trim());
      const pageSplits = content.split(/(?====\s*HALAMAN\s+\d+)/i).filter((p) => p.trim().length > 30);
      if (pageSplits.length > 1) {
        pageSplits.slice(0, 8).forEach((chunk, idx) => {
          blocks.push({
            title: `${cleanMatTitle} · Bagian ${idx + 1}`,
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
              title: blocks.length === 0 ? cleanMatTitle : `${cleanMatTitle} · Bagian ${blocks.length + 1}`,
              text: slice,
            });
          }
        }
      }
    }
  }

  if (blocks.length === 0 && studySet.promptTopic.trim()) {
    blocks.push({
      title: formatSourceLabelForPrompt(studySet.title) || 'Topik Belajar',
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

      const deepExplanation =
        sentences.length > 3
          ? sentences.slice(0, 7).join(' ')
          : blk.text.slice(0, 900).trim();

      sections.push({
        title: sectionTitle,
        summary,
        deepExplanation,
        keyPoints,
        glossary,
      });

      keyPoints.slice(0, 3).forEach((kp) => {
        const cleanTopic = stripMarkdownAndPromptNoise(kp).slice(0, 105);
        checklist.push({
          id: `chk-local-${checklist.length + 1}`,
          sectionIndex: idx,
          sectionTitle,
          topic: cleanTopic || sectionTitle,
          keyConcepts: keywords.slice(0, 3),
          sourceKeywords: keywords,
          sourceSnippet: cleanTopic || kp,
        });
      });
    });
  }

  const activeKg = studySet.knowledgeGraph?.nodes?.length ? studySet.knowledgeGraph : null;
  const boundSections = activeKg
    ? bindStudyGuideSectionsToGraph(sections, activeKg)
    : sections.map((sec, idx) => ({ ...sec, sectionId: sec.sectionId || `sec-${idx + 1}` }));

  return {
    overview: isEn
      ? `Structured local fallback guide synthesized from ${blocks.length || 1} material section(s) of "${studySet.title}". You can regenerate with AI anytime once a model/key responds normally.`
      : `Panduan cadangan lokal terstruktur yang disusun otomatis dari ${blocks.length || 1} bagian materi "${studySet.title}". Anda dapat menekan "Perbarui dengan AI" kapan saja saat model/API key siap.`,
    sections: boundSections,
    checklist,
    materialFingerprint: fingerprint,
    graphId: activeKg?.id,
    graphVersion: activeKg?.version,
    auditSummary: {
      overallStatus: 'unverified',
      reconcilerDecision: 'unverified',
      reconcilerNote: isEn
        ? 'Generated by deterministic local fallback; not yet audited by the AI Study Guide council.'
        : 'Disusun oleh cadangan lokal deterministik; belum diaudit oleh dewan multi-agen AI.',
      auditedAt: Date.now(),
    },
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
        const cleanedKp = stripMarkdownAndPromptNoise(kp);
        if (cleanedKp.length >= 20 && !isAdminHeaderNoise(cleanedKp)) {
          facts.push({
            title: sec.title,
            sentence: cleanedKp,
            keywords: extractKeywordsFromText(cleanedKp, 4),
            sourceLabel: sec.title,
          });
        }
      }
      for (const g of sec.glossary || []) {
        if (g.term && g.definition && !isAdminHeaderNoise(g.definition)) {
          facts.push({
            title: g.term,
            sentence: `${g.term}: ${stripMarkdownAndPromptNoise(g.definition)}`,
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

function buildEnglishLocalFallback(params: {
  studySet: StudySet;
  count: number;
  likertLevel: LikertLevel;
  activeIndicators: VariabilityIndicatorId[];
  desiredOptionCount: 4 | 5;
}): QuestionItem[] {
  const { studySet, count, likertLevel, activeIndicators, desiredOptionCount } = params;
  const explId = (studySet.explanationLanguage || 'auto') !== 'en';
  const safeIndicators =
    activeIndicators.length > 0
      ? activeIndicators.slice(0, 4)
      : (['bloom_depth', 'plausible_distractors'] as VariabilityIndicatorId[]);

  const templates: QuestionItem[] = [
    applyDeterministicEnglishSpec(
      {
        id: `q-en-local-1-${Date.now()}`,
        questionType: 'single_choice',
        question: 'Several important improvements ______ to the national curriculum recently.',
        options:
          desiredOptionCount === 5
            ? ['have made', 'have been made', 'are making', 'were making', 'has been making']
            : ['have made', 'have been made', 'are making', 'has been making'],
        correctIndex: 1,
        englishSkill: 'passive_voice',
        cueWords: ['recently'],
        optionMisconceptions: {
          0: 'missing_be',
          2: 'active_wrong_tense',
          3: desiredOptionCount === 5 ? 'active_wrong_tense' : 'agreement_and_active',
          4: 'agreement_and_active',
        },
        solutionSteps: explId
          ? [
              'Langkah 1: Identifikasi cue word "recently" yang menandakan Present Perfect Tense.',
              'Langkah 2: Subjek "Several important improvements" berbentuk jamak -> gunakan auxiliary "have".',
              'Langkah 3: Karena subjek menerima tindakan (pasif), pola yang benar adalah "have been + V3 (made)".',
            ]
          : [
              'Step 1: Identify cue word "recently" signaling Present Perfect.',
              'Step 2: Plural subject "improvements" takes "have".',
              'Step 3: Passive voice pattern requires "have been + V3 (made)".',
            ],
        explanationBullets: explId
          ? ['Pola Present Perfect Passive jamak: have + been + V3 (have been made).']
          : ['Plural Present Perfect Passive follows: have + been + V3 (have been made).'],
        glossaryTerms: [
          {
            term: 'recently',
            definition: explId
              ? 'Penanda waktu Present Perfect (baru-baru ini hingga sekarang).'
              : 'Time cue for Present Perfect Tense.',
          },
        ],
        difficultyLikert: likertLevel,
        activeIndicators: safeIndicators,
        subjectFocus: 'english',
        modelId: 'local-fallback',
        isLocalFallback: true,
      },
      {
        skill: 'passive_voice',
        tenseId: 'present_perfect',
        subjectNumber: 'plural',
        baseVerbV1: 'make',
        cueWord: 'recently',
        includeProceduralBlocks: true,
      },
      likertLevel,
      desiredOptionCount
    ),
    {
      id: `q-en-local-2-${Date.now()}`,
      questionType: 'single_choice',
      question:
        'Based on Paragraph 3 of the discussion text, why do critics advise caution before replacing printed textbooks completely?',
      options:
        desiredOptionCount === 5
          ? [
              'Digital devices always eliminate all forms of reading comprehension.',
              'Screen fatigue and unequal internet access can widen learning gaps.',
              'Printed books are legally banned in modern universities.',
              'Students prefer only watching entertainment videos instead of studying.',
              'Teachers refuse to use any digital tools in classrooms.',
            ]
          : [
              'Digital devices always eliminate all forms of reading comprehension.',
              'Screen fatigue and unequal internet access can widen learning gaps.',
              'Printed books are legally banned in modern universities.',
              'Teachers refuse to use any digital tools in classrooms.',
            ],
      correctIndex: 1,
      readingSkillTag: 'argument_analysis',
      englishSkill: 'reading_comprehension',
      readingPassage: {
        title: 'Digital Tablets vs Printed Textbooks in Schools',
        paragraphs: [
          {
            id: 'p1',
            label: 'Paragraf 1',
            structureRole: 'issue',
            text: 'Recently, schools have debated whether digital tablets should completely replace printed textbooks in secondary classrooms.',
          },
          {
            id: 'p2',
            label: 'Paragraf 2',
            structureRole: 'arguments_for',
            text: 'Supporters argue that interactive tablets allow instant updates and lighter backpacks. Furthermore, multimedia simulations help students visualize complex scientific processes.',
          },
          {
            id: 'p3',
            label: 'Paragraf 3',
            structureRole: 'arguments_against',
            text: 'However, critics warn that prolonged screen fatigue and unequal internet access can widen learning gaps across rural households.',
          },
          {
            id: 'p4',
            label: 'Paragraf 4',
            structureRole: 'conclusion',
            text: 'Therefore, blending printed core texts with selective digital tools offers a balanced solution for modern schools.',
          },
        ],
        signalWords: ['recently', 'supporters argue', 'furthermore', 'however', 'therefore'],
      },
      readingEvidence: {
        paragraphIndex: 3,
        quote:
          'However, critics warn that prolonged screen fatigue and unequal internet access can widen learning gaps across rural households.',
        explanation: explId
          ? 'Paragraf 3 secara eksplisit menyebut kelelahan layar (screen fatigue) dan ketimpangan akses internet.'
          : 'Paragraph 3 explicitly cites screen fatigue and unequal internet access.',
      },
      optionMisconceptions: {
        0: 'too_extreme',
        2: 'out_of_scope',
        3: 'too_extreme',
        4: 'too_extreme',
      },
      solutionSteps: explId
        ? [
            'Langkah 1: Cek Paragraf 3 yang diawali kata sinyal kontras "However, critics warn...".',
            'Langkah 2: Temukan alasan spesifik: kelelahan layar & akses internet tidak merata.',
            'Langkah 3: Singkirkan opsi ekstrem ("always", "legally banned", "refuse to use any").',
          ]
        : [
            'Step 1: Inspect Paragraph 3 signaled by "However, critics warn...".',
            'Step 2: Match "screen fatigue and unequal internet access".',
            'Step 3: Eliminate extreme claims ("always", "banned", "refuse any").',
          ],
      explanationBullets: explId
        ? ['Opsi B berdasar langsung pada bukti di Paragraf 3; pengecoh lain memakai klaim ekstrem.']
        : ['Option B matches Paragraph 3 evidence while distractors use extreme generalizations.'],
      glossaryTerms: [
        {
          term: 'prolonged',
          definition: explId ? 'Berlangsung terlalu lama / berkepanjangan.' : 'Continuing for a long period of time.',
        },
      ],
      difficultyLikert: likertLevel,
      activeIndicators: safeIndicators,
      subjectFocus: 'english',
      modelId: 'local-fallback',
      isLocalFallback: true,
    },
    {
      id: `q-en-local-3-${Date.now()}`,
      questionType: 'active_passive_rewrite',
      question: 'Rewrite the active sentence below into Passive Voice while preserving its tense:',
      options: [],
      correctIndex: 0,
      englishSkill: 'active_passive_rewrite',
      cueWords: ['yesterday'],
      rewriteConfig: {
        direction: 'active_to_passive',
        sourceSentence: 'They built a new science laboratory yesterday.',
        targetTense: 'Simple Past',
        expectedAnswer: 'A new science laboratory was built by them yesterday.',
        acceptedVariants: ['A new science laboratory was built yesterday.'],
        allowOptionalByAgent: true,
      },
      solutionSteps: explId
        ? [
            'Langkah 1: Identifikasi tense dari kata kerja V2 "built" & cue "yesterday" -> Simple Past.',
            'Langkah 2: Jadikan objek "A new science laboratory" (tunggal) sebagai subjek -> pakai "was + V3 (built)".',
            'Langkah 3: Ubah pronomina pelaku "They" menjadi "by them" (opsional).',
          ]
        : [
            'Step 1: Identify Simple Past from V2 "built" and "yesterday".',
            'Step 2: Move singular object "A new science laboratory" to subject -> "was built".',
            'Step 3: Convert "They" to "by them" (optional).',
          ],
      explanationBullets: explId
        ? ['Bentuk Simple Past Passive tunggal memakai was + built, dan "they" berubah menjadi "by them".']
        : ['Singular Simple Past Passive uses was + built, and pronoun "they" becomes "by them".'],
      glossaryTerms: [
        {
          term: 'built',
          definition: explId ? 'Bentuk V2/V3 dari kata kerja tak beraturan "build" (membangun).' : 'Past participle (V3) of build.',
        },
      ],
      difficultyLikert: likertLevel,
      activeIndicators: safeIndicators,
      subjectFocus: 'english',
      modelId: 'local-fallback',
      isLocalFallback: true,
    },
    {
      id: `q-en-local-4-${Date.now()}`,
      questionType: 'categorical_matrix',
      question:
        'Classify each statement from the school uniform discussion into Fact or Opinion:',
      options: [],
      correctIndex: 0,
      englishSkill: 'fact_vs_opinion',
      readingSkillTag: 'fact_vs_opinion',
      matrixConfig: {
        columns: ['Fact', 'Opinion'],
        rows: [
          {
            id: 'r1',
            statement: 'A 2024 survey of 500 students recorded a 12% drop in morning tardiness.',
            correctColumnIndex: 0,
            explanation: 'Angka survei terukur merupakan fakta objektif.',
          },
          {
            id: 'r2',
            statement: 'Uniforms unfairly suppress teenagers’ personal creativity.',
            correctColumnIndex: 1,
            explanation: 'Kata evaluatif "unfairly" menandakan opini subjektif.',
          },
          {
            id: 'r3',
            statement: 'Three public high schools adopted the updated dress code in August.',
            correctColumnIndex: 0,
            explanation: 'Kejadian historis yang dapat diverifikasi adalah fakta.',
          },
        ],
      },
      solutionSteps: explId
        ? [
            'Langkah 1: Fakta memuat data survei/tanggal/jumlah yang bisa diverifikasi (Pernyataan 1 & 3).',
            'Langkah 2: Opini memuat penilaian nilai subjektif seperti "unfairly" (Pernyataan 2).',
          ]
        : [
            'Step 1: Facts contain verifiable survey numbers or dates (Statements 1 & 3).',
            'Step 2: Opinions carry value judgments like "unfairly" (Statement 2).',
          ],
      explanationBullets: explId
        ? ['Fakta dapat dibuktikan secara objektif; opini mengandung sudut pandang evaluatif.']
        : ['Facts are objectively verifiable; opinions reflect evaluative judgment.'],
      glossaryTerms: [],
      difficultyLikert: likertLevel,
      activeIndicators: safeIndicators,
      subjectFocus: 'english',
      modelId: 'local-fallback',
      isLocalFallback: true,
    },
  ];

  const out: QuestionItem[] = [];
  for (let i = 0; i < count; i++) {
    const base = templates[i % templates.length];
    out.push({
      ...base,
      id: `q-en-local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
    });
  }
  return out;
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
  targetConceptIds?: string[];
  mappingSourceHint?: ConceptMappingSource;
}): QuestionItem[] {
  const {
    studySet,
    count,
    likertLevel,
    activeIndicators,
    targetChecklistItems,
    targetConceptIds,
    mappingSourceHint,
  } = params;
  const desiredOptionCount: 4 | 5 = studySet.optionCount === 5 ? 5 : 4;
  const kg = studySet.knowledgeGraph;
  const sections = studySet.studyGuide?.sections || [];
  const cleanTargetIds = Array.from(
    new Set((targetConceptIds || []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  const targetNodes: KnowledgeNode[] =
    kg?.nodes && cleanTargetIds.length > 0
      ? cleanTargetIds
          .map((id) => kg.nodes.find((n) => n.id === id))
          .filter((n): n is KnowledgeNode => Boolean(n))
      : [];

  const stampedPrereqIds =
    kg && targetNodes.length > 0
      ? Array.from(
          new Set(
            targetNodes.flatMap((n) => [
              ...(n.prerequisiteConceptIds || []),
              ...findPrerequisiteAncestors(kg, n.id, 2).map((p) => p.id),
            ])
          )
        ).filter((pid) => !cleanTargetIds.includes(pid))
      : undefined;

  const stampedSectionIndices =
    targetNodes.length > 0 && sections.length > 0
      ? Array.from(
          new Set(
            targetNodes.flatMap((n) => {
              const idxs: number[] = [];
              if (
                typeof n.relatedStudyGuideSectionIndex === 'number' &&
                Number.isInteger(n.relatedStudyGuideSectionIndex) &&
                n.relatedStudyGuideSectionIndex >= 0 &&
                n.relatedStudyGuideSectionIndex < sections.length
              ) {
                idxs.push(n.relatedStudyGuideSectionIndex);
              }
              sections.forEach((sec, sIdx) => {
                if (sec.conceptIds?.includes(n.id)) idxs.push(sIdx);
              });
              return idxs;
            })
          )
        )
      : undefined;

  const stampTargetConcepts = (q: QuestionItem): QuestionItem => {
    if (cleanTargetIds.length === 0) return q;
    const idsToStamp =
      targetNodes.length > 0 ? targetNodes.slice(0, 3).map((n) => n.id) : cleanTargetIds.slice(0, 3);
    return {
      ...q,
      targetConceptIds: idsToStamp,
      conceptMappingStatus: 'explicit',
      conceptMappingConfidence: 1,
      conceptMappingSource: mappingSourceHint || 'canonical_id',
      prerequisiteConceptIds:
        stampedPrereqIds && stampedPrereqIds.length > 0 ? stampedPrereqIds : q.prerequisiteConceptIds,
      relatedSectionIndices:
        stampedSectionIndices && stampedSectionIndices.length > 0
          ? stampedSectionIndices
          : q.relatedSectionIndices,
      isLocalFallback: true,
    };
  };

  if (studySet.subjectFocus === 'english') {
    return buildEnglishLocalFallback({
      studySet,
      count,
      likertLevel,
      activeIndicators,
      desiredOptionCount,
    }).map(stampTargetConcepts);
  }
  const isEn = studySet.language === 'en';
  const targetedFacts: ExtractedFact[] = [];
  if (targetNodes.length > 0) {
    const evidenceById = new Map((kg?.evidence || []).map((e) => [e.id, e]));
    const pushTargetFact = (node: KnowledgeNode, rawSentence?: string) => {
      const cleaned = stripMarkdownAndPromptNoise(rawSentence || '');
      if (cleaned.length < 18) return;
      if (targetedFacts.some((f) => f.sentence.toLowerCase() === cleaned.toLowerCase())) return;
      const kws = Array.from(
        new Set([
          node.label,
          ...(node.keywords || []).slice(0, 3),
          ...extractKeywordsFromText(cleaned, 3),
        ])
      ).filter(Boolean);
      targetedFacts.push({
        title: node.label,
        sentence: cleaned.slice(0, 220),
        keywords: kws,
        sourceLabel: node.label,
      });
    };

    for (const node of targetNodes) {
      pushTargetFact(node, node.definition);
      pushTargetFact(node, node.summary);
      if (node.detailedDescription) {
        const parts = node.detailedDescription
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 24);
        parts.slice(0, 3).forEach((p) => pushTargetFact(node, p));
      }
      const secIdx =
        typeof node.relatedStudyGuideSectionIndex === 'number' &&
        node.relatedStudyGuideSectionIndex >= 0 &&
        node.relatedStudyGuideSectionIndex < sections.length
          ? node.relatedStudyGuideSectionIndex
          : sections.findIndex((sec) => sec.conceptIds?.includes(node.id));
      if (secIdx >= 0) {
        const sec = sections[secIdx];
        pushTargetFact(node, sec.summary);
        (sec.keyPoints || []).slice(0, 3).forEach((kp) => pushTargetFact(node, kp));
      }
      for (const eid of (node.evidenceIds || []).slice(0, 3)) {
        const ev = evidenceById.get(eid);
        if (ev && ev.verified && ev.verificationStatus === 'verified') {
          pushTargetFact(node, ev.quotedText || ev.sourceExcerpt || ev.content);
        }
      }
    }
  }
  const facts = [...targetedFacts, ...collectFactsForQuestions(studySet)];
  const safeIndicators =
    activeIndicators.length > 0
      ? activeIndicators.slice(0, 4)
      : (['bloom_depth'] as VariabilityIndicatorId[]);

  const cleanSetTitle = formatSourceLabelForPrompt(studySet.title);
  const topicFallback = studySet.promptTopic.trim() || cleanSetTitle || 'Topik Belajar';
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
          title: `${cleanSetTitle} #${idx + 1}`,
          sentence: s,
          keywords: extractKeywordsFromText(topicFallback, 3),
          sourceLabel: cleanSetTitle,
        }));

  const questions: QuestionItem[] = [];

  for (let i = 0; i < count; i++) {
    const primary = poolFacts[i % poolFacts.length];
    const secondFact = poolFacts[(i + 1) % poolFacts.length];
    const thirdFact = poolFacts[(i + 2) % poolFacts.length];
    const otherFacts = poolFacts.filter((_, idx) => idx !== i % poolFacts.length);
    const keywordFocus = primary.keywords[0] || primary.sourceLabel;
    const secondaryKw = primary.keywords[1] || cleanSetTitle;
    const chk = targetChecklistItems?.[i % (targetChecklistItems.length || 1)];
    const qId = `q-local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;

    // Keep Pilihan Ganda (single_choice) dominant (~60%): indices 0, 1, 3 mod 5
    const slotInCycle = i % 5;

    // 1) Multiple Choice Kompleks (slotInCycle === 2) when >= 2 facts exist
    if (slotInCycle === 2 && poolFacts.length >= 2) {
      const trueA = primary.sentence.slice(0, 115);
      const trueB = secondFact.sentence.slice(0, 115);
      const falseA = isEn
        ? `Assumes ${keywordFocus} operates independently without any ${secondaryKw} constraint`
        : `Mengasumsikan ${keywordFocus} bekerja terpisah tanpa syarat apa pun dari ${secondaryKw}`;
      const falseB = isEn
        ? `Reverses the core relationship stated in ${primary.sourceLabel}`
        : `Membalik arah hubungan utama yang dijelaskan pada ${primary.sourceLabel}`;

      const rawOptions = [
        { text: trueA, correct: true },
        { text: falseA, correct: false },
        { text: trueB, correct: true },
        { text: falseB, correct: false },
      ];
      if (trueA !== trueB) {
        const shift = i % 4;
        const rotated = [...rawOptions.slice(shift), ...rawOptions.slice(0, shift)];
        const correctIndices = rotated
          .map((item, idx) => (item.correct ? idx : -1))
          .filter((idx) => idx >= 0);

        questions.push({
          id: qId,
          questionType: 'multiple_choice',
          question: isEn
            ? `Select ALL statements that accurately reflect the principles in ${cleanSetTitle}:`
            : `Pilih SEMUA pernyataan yang tepat sesuai konsep inti pada ${cleanSetTitle}:`,
          options: rotated.map((r) => r.text),
          correctIndex: correctIndices[0] ?? 0,
          correctIndices,
          solutionSteps: isEn
            ? [
                `Step 1: Verify statement "${trueA.slice(0, 65)}..." directly against ${primary.sourceLabel} (Valid).`,
                `Step 2: Verify statement "${trueB.slice(0, 65)}..." against ${secondFact.sourceLabel} (Valid).`,
                `Step 3: Reject statements that reverse mechanisms or ignore ${secondaryKw} constraints.`,
              ]
            : [
                `Langkah 1: Cocokkan pernyataan "${trueA.slice(0, 65)}..." dengan sumber ${primary.sourceLabel} (Benar).`,
                `Langkah 2: Cocokkan pernyataan "${trueB.slice(0, 65)}..." dengan sumber ${secondFact.sourceLabel} (Benar).`,
                `Langkah 3: Eliminasi opsi yang membalik hubungan sebab-akibat atau mengabaikan batas ${secondaryKw}.`,
              ],
          explanationBullets: [
            isEn
              ? `Two statements are directly grounded in ${primary.sourceLabel} and ${secondFact.sourceLabel}.`
              : `Dua pernyataan benar berdasar langsung pada ${primary.sourceLabel} dan ${secondFact.sourceLabel}.`,
          ],
          glossaryTerms: primary.keywords.slice(0, 2).map((kw) => ({
            term: kw,
            definition: primary.sentence.slice(0, 180),
          })),
          difficultyLikert: likertLevel,
          activeIndicators: safeIndicators,
          modelId: 'local-fallback',
          userAnswerIndex: null,
          userSelectedIndices: null,
          userRating: null,
          coveredChecklistIds: chk ? [chk.id] : undefined,
          coveredChecklistLabels: chk ? [chk.topic] : undefined,
          isLocalFallback: true,
        });
        continue;
      }
    }

    // 2) Varied interactive type on slotInCycle === 4: rotate Matching / Drag&Drop / Short Answer
    if (slotInCycle === 4) {
      const variedMode = Math.floor(i / 5) % 3;

      if (variedMode === 0 && poolFacts.length >= 3) {
        const chosenFacts = [primary, secondFact, thirdFact];
        const pairs = chosenFacts.map((f, pIdx) => ({
          id: `mp-${pIdx + 1}`,
          left: f.keywords[0] || f.sourceLabel.slice(0, 42),
          right: f.sentence.slice(0, 95),
        }));
        const uniqueLefts = new Set(pairs.map((p) => p.left.toLowerCase()));
        const uniqueRights = new Set(pairs.map((p) => p.right.toLowerCase()));
        if (uniqueLefts.size === pairs.length && uniqueRights.size === pairs.length) {
          questions.push({
            id: qId,
            questionType: 'matching',
            question: isEn
              ? `Match each concept on the left with its accurate description on the right:`
              : `Jodohkan setiap konsep di kolom kiri dengan penjelasan yang paling tepat di kolom kanan:`,
            options: [],
            correctIndex: 0,
            matchingPairs: pairs,
            matchingRightOptions: shuffleStringArrayDeterministic(
              pairs.map((p) => p.right),
              qId
            ),
            solutionSteps: pairs.map((p, idx) =>
              isEn
                ? `Pair ${idx + 1}: "${p.left}" corresponds to "${p.right.slice(0, 75)}..."`
                : `Pasangan ${idx + 1}: "${p.left}" berpasangan dengan "${p.right.slice(0, 75)}..."`
            ),
            explanationBullets: [
              isEn
                ? 'Each pair links a core term directly to its verified explanation in the study material.'
                : 'Setiap pasangan menghubungkan istilah inti dengan definisi/peran langsung dari materi.',
            ],
            glossaryTerms: primary.keywords.slice(0, 2).map((kw) => ({
              term: kw,
              definition: primary.sentence.slice(0, 180),
            })),
            difficultyLikert: likertLevel,
            activeIndicators: safeIndicators,
            modelId: 'local-fallback',
            userAnswerIndex: null,
            userMatchingAnswers: null,
            userRating: null,
            coveredChecklistIds: chk ? [chk.id] : undefined,
            coveredChecklistLabels: chk ? [chk.topic] : undefined,
            isLocalFallback: true,
          });
          continue;
        }
      }

      if (
        variedMode === 1 &&
        keywordFocus.length >= 4 &&
        primary.sentence.toLowerCase().includes(keywordFocus.toLowerCase())
      ) {
        const regex = new RegExp(
          `\\b${keywordFocus.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
          'i'
        );
        const masked1 = primary.sentence.replace(regex, '[ ____ ]');
        const kw2 = secondFact.keywords[0] || '';
        const masked2 =
          kw2.length >= 4 &&
          kw2.toLowerCase() !== keywordFocus.toLowerCase() &&
          secondFact.sentence.toLowerCase().includes(kw2.toLowerCase())
            ? secondFact.sentence.replace(
                new RegExp(`\\b${kw2.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'),
                '[ ____ ]'
              )
            : null;

        if (masked1 !== primary.sentence && masked2 && masked2 !== secondFact.sentence) {
          const distractorKw =
            poolFacts
              .flatMap((f) => f.keywords)
              .find(
                (kw) =>
                  kw.length >= 4 &&
                  kw.toLowerCase() !== keywordFocus.toLowerCase() &&
                  kw.toLowerCase() !== kw2.toLowerCase()
              ) || (isEn ? 'Auxiliary factor' : 'Faktor sekunder');

          const tokens = [
            { id: 'tok-1', text: keywordFocus },
            { id: 'tok-2', text: kw2 },
            { id: 'tok-3', text: distractorKw },
          ];
          questions.push({
            id: qId,
            questionType: 'drag_drop',
            question: isEn
              ? `[Local Fallback] Drag or place the correct term into each blank slot:`
              : `[Cadangan Lokal] Seret atau pasangkan istilah yang tepat ke setiap kotak rumpang berikut:`,
            options: [],
            correctIndex: 0,
            dragDropConfig: {
              slots: [
                { id: 'slot-1', prompt: masked1.slice(0, 140), correctTokenId: 'tok-1' },
                { id: 'slot-2', prompt: masked2.slice(0, 140), correctTokenId: 'tok-2' },
              ],
              tokens: [tokens[1], tokens[2], tokens[0]],
            },
            solutionSteps: isEn
              ? [
                  `Slot 1 requires "${keywordFocus}" because it anchors the statement in ${primary.sourceLabel}.`,
                  `Slot 2 requires "${kw2}" to complete the principle from ${secondFact.sourceLabel}.`,
                ]
              : [
                  `Slot 1 diisi "${keywordFocus}" sesuai pernyataan pada ${primary.sourceLabel}.`,
                  `Slot 2 diisi "${kw2}" untuk melengkapi prinsip pada ${secondFact.sourceLabel}.`,
                ],
            explanationBullets: [
              isEn
                ? `"${distractorKw}" is a distractor that does not fit either context.`
                : `"${distractorKw}" merupakan pengecoh yang tidak sesuai konteks kedua pernyataan.`,
            ],
            glossaryTerms: primary.keywords.slice(0, 2).map((kw) => ({
              term: kw,
              definition: primary.sentence.slice(0, 180),
            })),
            difficultyLikert: likertLevel,
            activeIndicators: safeIndicators,
            modelId: 'local-fallback',
            userAnswerIndex: null,
            userDragDropAnswers: null,
            userRating: null,
            coveredChecklistIds: chk ? [chk.id] : undefined,
            coveredChecklistLabels: chk ? [chk.topic] : undefined,
            isLocalFallback: true,
          });
          continue;
        }
      }

      if (
        keywordFocus.length >= 4 &&
        primary.sentence.toLowerCase().includes(keywordFocus.toLowerCase())
      ) {
        const regex = new RegExp(
          `\\b${keywordFocus.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
          'i'
        );
        const maskedSentence = primary.sentence.replace(regex, '______');
        if (maskedSentence !== primary.sentence) {
          questions.push({
            id: qId,
            questionType: 'short_answer',
            question: isEn
              ? `Type the exact key term that completes this statement: "${maskedSentence}"`
              : `Ketik satu istilah kunci yang tepat untuk melengkapi pernyataan berikut: "${maskedSentence}"`,
            options: [],
            correctIndex: 0,
            shortAnswerConfig: {
              acceptedAnswers: [keywordFocus],
              placeholder: isEn ? 'Type key term...' : 'Ketik istilah kunci...',
            },
            solutionSteps: isEn
              ? [
                  `Step 1: Identify the subject context in "${primary.sourceLabel}".`,
                  `Step 2: Recall the exact keyword filling the blank: "${keywordFocus}".`,
                ]
              : [
                  `Langkah 1: Identifikasi konteks kalimat dari "${primary.sourceLabel}".`,
                  `Langkah 2: Tentukan istilah kunci yang melengkapi bagian rumpang: "${keywordFocus}".`,
                ],
            explanationBullets: [
              isEn
                ? `Full verified sentence: "${primary.sentence}"`
                : `Kalimat lengkap sesuai materi: "${primary.sentence}"`,
            ],
            glossaryTerms: primary.keywords.slice(0, 2).map((kw) => ({
              term: kw,
              definition: primary.sentence.slice(0, 180),
            })),
            difficultyLikert: likertLevel,
            activeIndicators: safeIndicators,
            modelId: 'local-fallback',
            userAnswerIndex: null,
            userShortAnswer: null,
            userRating: null,
            coveredChecklistIds: chk ? [chk.id] : undefined,
            coveredChecklistLabels: chk ? [chk.topic] : undefined,
            isLocalFallback: true,
          });
          continue;
        }
      }
    }

    // Default (dominant): Single Choice (Pilihan Ganda)
    const archetype = i % 4;
    let questionText = '';
    let correctText = primary.sentence.slice(0, 130);
    const distractors: string[] = [];
    let scratchpad = '';
    let steps: string[] = [];

    if (
      archetype === 1 &&
      keywordFocus.length >= 4 &&
      primary.sentence.toLowerCase().includes(keywordFocus.toLowerCase())
    ) {
      const regex = new RegExp(
        `\\b${keywordFocus.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
        'i'
      );
      const maskedSentence = primary.sentence.replace(regex, '______');
      if (maskedSentence !== primary.sentence) {
        questionText = isEn
          ? `Complete the concept statement below with the most accurate term: "${maskedSentence}"`
          : `Lengkapi pernyataan konsep berikut dengan istilah yang paling tepat: "${maskedSentence}"`;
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
        steps = isEn
          ? [
              `Step 1: Inspect the context of "${maskedSentence.slice(0, 80)}...".`,
              `Step 2: Match the grammatical and conceptual role to "${keywordFocus}".`,
            ]
          : [
              `Langkah 1: Cermati konteks kalimat "${maskedSentence.slice(0, 80)}...".`,
              `Langkah 2: Pilih istilah "${keywordFocus}" yang paling tepat secara konsep.`,
            ];
      }
    }

    if (!questionText) {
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
          ? `Which mechanism or relationship accurately explains ${keywordFocus}?`
          : `Mekanisme atau hubungan manakah yang paling tepat menjelaskan konsep ${keywordFocus}?`;
        scratchpad = isEn
          ? `Causal/mechanism verification anchored on "${primary.sentence.slice(0, 90)}..." against contrasting distractors.`
          : `Verifikasi mekanisme berdasar kalimat acuan "${primary.sentence.slice(0, 90)}..." dibandingkan pengecoh kontras.`;
      } else if (archetype === 3) {
        questionText = isEn
          ? `When evaluating ${keywordFocus}, which conclusion aligns accurately with the material?`
          : `Saat mengevaluasi konsep ${keywordFocus}, kesimpulan manakah yang paling sesuai dengan materi?`;
        scratchpad = isEn
          ? `Contrastive check isolating the verified principle of ${keywordFocus} from inverted or out-of-scope claims.`
          : `Evaluasi kontras memisahkan prinsip terverifikasi tentang ${keywordFocus} dari klaim yang terbalik/di luar cakupan.`;
      } else {
        questionText = isEn
          ? `Which statement accurately captures the core concept regarding ${keywordFocus}?`
          : `Pernyataan manakah yang paling tepat menjelaskan konsep inti terkait ${keywordFocus}?`;
        scratchpad = isEn
          ? `Direct concept anchor from "${primary.sourceLabel}" focused on ${keywordFocus}.`
          : `Penjangkaran konsep langsung dari "${primary.sourceLabel}" yang berfokus pada ${keywordFocus}.`;
      }

      steps = isEn
        ? [
            `Step 1: Locate the key principle of ${keywordFocus} in "${primary.sourceLabel}".`,
            `Step 2: Confirm "${correctText.slice(0, 70)}..." matches the source without reversing causality.`,
            `Step 3: Eliminate distractors that contradict ${secondaryKw} or fall outside scope.`,
          ]
        : [
            `Langkah 1: Identifikasi konsep inti ${keywordFocus} pada bagian "${primary.sourceLabel}".`,
            `Langkah 2: Pastikan opsi "${correctText.slice(0, 70)}..." sesuai fakta sumber.`,
            `Langkah 3: Eliminasi pengecoh yang membalik hubungan sebab-akibat atau di luar konteks.`,
          ];
    }

    const correctIndex = i % desiredOptionCount;
    const optionsArr = [...distractors.slice(0, 3)];
    if (desiredOptionCount === 5) {
      optionsArr.push(
        isEn
          ? `Applies an unrelated secondary condition outside ${primary.sourceLabel}`
          : `Menerapkan syarat sekunder yang tidak berkaitan di luar ${primary.sourceLabel}`
      );
    }
    optionsArr.splice(correctIndex, 0, correctText);

    questions.push({
      id: qId,
      questionType: 'single_choice',
      question: questionText,
      options: optionsArr.slice(0, desiredOptionCount),
      correctIndex,
      solutionSteps: steps,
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

  return questions.map(stampTargetConcepts);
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

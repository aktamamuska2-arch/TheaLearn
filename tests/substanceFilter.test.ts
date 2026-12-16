/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { QuestionItem, StudySet } from '../src/types';
import {
  detectNonSubstantiveMetaQuestion,
  formatSourceLabelForPrompt,
  getKnownMaterialFilenames,
  isAdministrativeMetadataLine,
  isLowSubstanceMetaPage,
  sanitizeMaterialForSubstance,
  stripRepeatedRunningHeadersFooters,
} from '../src/utils/substanceFilter';
import { sanitizeAndLintQuestion } from '../src/utils/questionLayoutLinter';
import {
  buildDocumentHierarchy,
  buildHierarchicalContextForPrompt,
} from '../src/utils/documentHierarchy';
import { buildLocalQuestionsFallback } from '../src/utils/localFallback';

function makeSlideDeckContent(): string {
  return [
    `=== HALAMAN 1 ===
[Logo Universitas Nusantara di kanan atas]
TERMODINAMIKA KIMIA
Dosen Pengampu: Prof. Dr. Budi Santoso, M.Si.
NIP. 197801012005011002
Fakultas Matematika dan Ilmu Pengetahuan Alam
Universitas Nusantara
Program Studi: Kimia
Kode MK: KIM204
Semester Ganjil 2025/2026
budi.santoso@nusantara.ac.id
© 2025 Universitas Nusantara · Fakultas MIPA`,
    `=== HALAMAN 2 ===
Hukum Pertama Termodinamika
Hukum pertama termodinamika menyatakan bahwa energi total alam semesta bersifat kekal dan hanya dapat berubah bentuk dari satu jenis ke jenis lainnya.
Perubahan energi dalam sistem tertutup dirumuskan sebagai ΔU = q + w, di mana q adalah kalor yang diserap sistem dan w adalah kerja yang dilakukan pada sistem.
© 2025 Universitas Nusantara · Fakultas MIPA`,
    `=== HALAMAN 3 ===
Entalpi dan Reaksi Eksoterm-Endoterm
Entalpi didefinisikan sebagai H = U + PV. Pada tekanan tetap, perubahan entalpi ΔH sama dengan kalor yang dilepas atau diserap reaksi kimia.
Reaksi eksoterm melepaskan kalor ke lingkungan sehingga ΔH bernilai negatif, sedangkan reaksi endoterm menyerap kalor sehingga ΔH bernilai positif.
© 2025 Universitas Nusantara · Fakultas MIPA`,
    `=== HALAMAN 4 ===
Hukum Hess dan Entropi
Menurut Hukum Hess, perubahan entalpi total suatu reaksi hanya bergantung pada keadaan awal dan keadaan akhir, bukan pada lintasan tahap reaksinya.
Entropi (S) mengukur derajat ketidakteraturan partikel dalam suatu sistem; proses spontan meningkatkan entropi total alam semesta.
© 2025 Universitas Nusantara · Fakultas MIPA`,
    `=== HALAMAN 5 ===
Terima Kasih
Ada Pertanyaan?
© 2025 Universitas Nusantara · Fakultas MIPA`,
  ].join('\n\n');
}

function makeStudySetFromDeck(content: string): StudySet {
  return {
    id: 'set-substance-test',
    title: 'Pertemuan_3_Termodinamika_c058734a.pdf',
    promptTopic: '',
    language: 'id',
    materials: [
      {
        id: 'mat-deck-substance-1',
        sourceType: 'upload',
        title: 'Pertemuan_3_Termodinamika_c058734a.pdf',
        content,
        charCount: content.length,
        createdAt: Date.now(),
      },
    ],
    questions: [],
    flashcards: [],
    studyGuide: null,
    mindMap: null,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 3,
    enabledIndicators: ['bloom_depth'],
    updatedAt: Date.now(),
  };
}

function makeQuestion(overrides: Partial<QuestionItem>): QuestionItem {
  return {
    id: 'q-meta-test',
    questionType: 'single_choice',
    question: 'Apa pernyataan Hukum Pertama Termodinamika?',
    options: ['Energi kekal', 'Energi hilang', 'Massa hilang', 'Suhu tetap'],
    correctIndex: 0,
    solutionSteps: ['Langkah 1: Cek hukum kekekalan energi.'],
    explanationBullets: ['Energi hanya berubah bentuk.'],
    glossaryTerms: [],
    difficultyLikert: 3,
    activeIndicators: ['bloom_depth'],
    ...overrides,
  };
}

describe('1. Administrative metadata line & running header/footer filtering', () => {
  it('flags administrative, lecturer, institution, logo, contact, and filler slide lines', () => {
    const adminLines = [
      'Dosen Pengampu: Prof. Dr. Budi Santoso, M.Si.',
      'Prof. Dr. Siti Rahmawati, M.T.',
      'Disusun oleh: Tim Pengajar Kimia',
      'Oleh: Ahmad Fauzi',
      'Prepared by: Dr. Jane Doe',
      'NIP. 197801012005011002',
      'NIDN: 0012038401',
      'NIM: 2105112040',
      'Universitas Indonesia',
      'Fakultas Teknik',
      'Program Studi: Informatika',
      'Kode MK: KIM204',
      'Semester Ganjil 2025/2026',
      'Pertemuan ke-3 · 12 Oktober 2025',
      'budi@univ.ac.id',
      'https://kampus.ac.id/kimia',
      '[Logo Universitas Nusantara di kanan atas]',
      '© 2025 Universitas Nusantara · All rights reserved',
      'KIMIA_-_ASAS_c058734a.pdf',
      'Terima Kasih',
      'Ada Pertanyaan?',
      'Thank You for Listening!',
      'Dokumen PDF asli "materi.pdf" (12 halaman) tersimpan utuh secara lokal di IndexedDB.',
    ];

    for (const line of adminLines) {
      assert.equal(isAdministrativeMetadataLine(line), true, `Expected admin line: "${line}"`);
    }
  });

  it('preserves real academic sentences mentioning scientists, historical figures, formulas, or institutions', () => {
    const academicLines = [
      'Sir Isaac Newton merumuskan tiga hukum gerak pada tahun 1687.',
      'Dr. R. Soetomo mendirikan Budi Utomo pada tanggal 20 Mei 1908.',
      'Prof. B.J. Habibie mengembangkan teori perambatan retak pada struktur pesawat.',
      'Mahkamah Konstitusi merupakan lembaga negara yang berwenang menguji undang-undang.',
      'Universitas Al-Azhar berperan besar dalam perkembangan keilmuan Islam di Mesir.',
      'By-product reaksi pembakaran sempurna hidrokarbon adalah gas CO2 dan H2O.',
      'ΔU = q + w menyatakan perubahan energi dalam sistem tertutup.',
      '=== HALAMAN 2 ===',
    ];

    for (const line of academicLines) {
      assert.equal(isAdministrativeMetadataLine(line), false, `False positive on: "${line}"`);
    }
  });

  it('strips repeated running headers/footers across >= 40% of pages while keeping unique content', () => {
    const pages = [1, 2, 3, 4, 5].map((n) => ({
      pageNumber: n,
      text: `=== HALAMAN ${n} ===\nMateri unik halaman ke-${n} tentang kinetika reaksi orde ${n}.\n© 2025 Kampus Merdeka | Hal. ${n}/5`,
    }));

    const cleaned = stripRepeatedRunningHeadersFooters(pages);
    for (const p of cleaned) {
      assert.equal(p.text.includes('© 2025 Kampus Merdeka'), false);
      assert.ok(p.text.includes(`Materi unik halaman ke-${p.pageNumber}`));
    }
  });

  it('detects cover/closing pages and cleans full slide deck without dropping substance', () => {
    const deck = makeSlideDeckContent();
    const cleaned = sanitizeMaterialForSubstance(deck);

    assert.equal(cleaned.includes('Budi Santoso'), false);
    assert.equal(cleaned.includes('197801012005011002'), false);
    assert.equal(cleaned.includes('Logo Universitas Nusantara'), false);
    assert.equal(cleaned.includes('KIM204'), false);
    assert.equal(cleaned.includes('budi.santoso@nusantara.ac.id'), false);
    assert.equal(cleaned.includes('Terima Kasih'), false);
    assert.equal(cleaned.includes('© 2025 Universitas Nusantara'), false);

    assert.ok(cleaned.includes('=== HALAMAN 2 ==='));
    assert.ok(cleaned.includes('=== HALAMAN 3 ==='));
    assert.ok(cleaned.includes('=== HALAMAN 4 ==='));
    assert.ok(cleaned.includes('Hukum Pertama Termodinamika'));
    assert.ok(cleaned.includes('Hukum Hess'));
    assert.equal(cleaned.includes('=== HALAMAN 1 ==='), false);
    assert.equal(cleaned.includes('=== HALAMAN 5 ==='), false);

    // Single-page short note safely falls back instead of returning empty
    const tiny = 'Catatan singkat mengenai entalpi reaksi kimia.';
    assert.equal(sanitizeMaterialForSubstance(tiny), tiny);

    // Page-level meta check
    assert.equal(isLowSubstanceMetaPage('TERMODINAMIKA\nDosen: Dr. Budi\nUniversitas X', 1, 5), true);
    assert.equal(isLowSubstanceMetaPage('Terima Kasih\nAda Pertanyaan?', 5, 5), true);
  });

  it('formats source labels without raw file extensions, hash suffixes, or underscores', () => {
    assert.equal(formatSourceLabelForPrompt('KIMIA_-_ASAS_c058734a.pdf'), 'KIMIA - ASAS');
    assert.equal(formatSourceLabelForPrompt('Pertemuan_3_Enzim.pptx'), 'Pertemuan 3 Enzim');
    assert.equal(formatSourceLabelForPrompt('Biologi Sel Bab 2'), 'Biologi Sel Bab 2');
    assert.deepEqual(
      getKnownMaterialFilenames([
        { title: 'KIMIA_-_ASAS_c058734a.pdf' },
        { title: 'Catatan Manual' },
      ]),
      ['KIMIA_-_ASAS_c058734a.pdf']
    );
  });
});

describe('2. Non-substantive meta-question detector (high precision, zero false positives)', () => {
  it('rejects Indonesian and English questions about lecturers, filenames, logos, institutions, layout, and admin info', () => {
    const badQuestions = [
      'Siapa nama dosen yang membuat materi ini?',
      'Siapakah dosen pengampu mata kuliah tersebut?',
      'Dosen yang menyusun slide presentasi adalah...',
      'Siapa yang membuat materi ini?',
      'Siapa penyusun dokumen presentasi ini?',
      'Materi ini disusun oleh siapa?',
      'Siapa nama yang tertera di tengah slide cover?',
      'Apa nama file yang diunggah?',
      'Apa nama filenya?',
      'Apa judul materi ini?',
      'Apa judul dokumen ini?',
      'Apa format file yang diunggah?',
      'Apa lembaga yang membuat materi ini?',
      'Universitas mana yang menerbitkan slide presentasi ini?',
      'Materi ini berasal dari universitas mana?',
      'Fakultas dan program studi apakah yang tertera pada cover modul ini?',
      'Apa nama lembaga yang tercantum di kanan atas?',
      'Logo universitas apa yang terdapat di pojok kanan atas slide?',
      'Di sudut kanan atas terdapat logo apa?',
      'Pada halaman berapa materi ini ditampilkan?',
      'Di slide ke berapa tabel tersebut muncul?',
      'Berapa jumlah halaman dokumen ini?',
      'Di pojok kanan atas terdapat gambar apa?',
      'Berapa kode mata kuliah dan semester pada dokumen ini?',
      'Berapa NIP dosen pada slide tersebut?',
      'Tahun ajaran berapa materi ini disusun?',
      'Apa warna latar slide presentasi ini?',
      'Who is the lecturer who created this presentation?',
      'What is the filename of this uploaded PDF?',
      'What is the title of this presentation?',
      'Which institution logo appears in the top right corner of the slide?',
      'Which university created this presentation?',
      'On what page number is this shown?',
      'How many slides are in this deck?',
      'What is the course code for this module?',
    ];

    for (const q of badQuestions) {
      const res = detectNonSubstantiveMetaQuestion(q);
      assert.equal(res.isMeta, true, `Expected rejection for meta-question: "${q}"`);
    }
  });

  it('rejects questions whose correct answer equals an uploaded raw filename or matching metadata rows', () => {
    const filenameQ = makeQuestion({
      question: 'Manakah jawaban yang paling tepat?',
      options: ['KIMIA_-_ASAS_c058734a.pdf', 'Reaksi eksoterm', 'Hukum Hess', 'Entropi'],
      correctIndex: 0,
    });
    assert.equal(
      detectNonSubstantiveMetaQuestion(filenameQ, {
        knownFilenames: ['KIMIA_-_ASAS_c058734a.pdf'],
      }).isMeta,
      true
    );

    const matchingMeta = makeQuestion({
      questionType: 'matching',
      question: 'Jodohkan item berikut:',
      options: [],
      matchingPairs: [
        { id: '1', left: 'Dosen Pengampu', right: 'Dr. Budi' },
        { id: '2', left: 'Nama File', right: 'kimia.pdf' },
      ],
    });
    assert.equal(detectNonSubstantiveMetaQuestion(matchingMeta).isMeta, true);
  });

  it('allows legitimate academic questions about scientists, literature authors, civics institutions, and passages', () => {
    const goodQuestions = [
      'Siapa ilmuwan yang merumuskan teori relativitas umum?',
      'Siapa penulis novel Laskar Pelangi?',
      'Siapa pencipta lagu kebangsaan Indonesia Raya?',
      'Siapa penulis naskah Proklamasi Kemerdekaan Indonesia?',
      'Lembaga negara manakah yang berwenang menguji undang-undang terhadap UUD 1945?',
      'Lembaga yang membuat undang-undang di Indonesia adalah...',
      'Apa nama lembaga internasional yang menangani kesehatan dunia?',
      'Apa perbedaan fungsi lembaga legislatif dan eksekutif dalam sistem presidensial?',
      'Siapa tokoh yang mendirikan organisasi Budi Utomo pada tahun 1908?',
      'Berdasarkan grafik di atas, pada suhu berapa laju reaksi mencapai maksimum?',
      'Apa nama senyawa kimia dengan rumus H2SO4?',
      'Berdasarkan teks, jenis materi ini termasuk zat murni atau campuran?',
      'Apa tujuan penulis pada teks di atas?',
      'Apa judul yang paling tepat untuk bacaan di atas?',
      'Apa fungsi logo dalam membangun identitas merek?',
      'Apa peran guru dalam pendidikan karakter menurut Ki Hajar Dewantara?',
      'Who discovered penicillin in 1928?',
      'Who wrote Romeo and Juliet?',
      'Which organ produces insulin in the human body?',
      'Which organization oversees global public health?',
      "What is the author's purpose in this passage?",
      'What is the best title for the passage?',
    ];

    for (const q of goodQuestions) {
      const res = detectNonSubstantiveMetaQuestion(q);
      assert.equal(res.isMeta, false, `False positive on academic question: "${q}" (${res.reason})`);
    }
  });
});

describe('3. Integration with linter, documentHierarchy, and localFallback', () => {
  it('sanitizeAndLintQuestion attaches a criticalDefect on meta-questions and 0 on valid ones', () => {
    const bad = makeQuestion({ question: 'Siapa nama dosen yang membuat materi ini?' });
    const badRes = sanitizeAndLintQuestion(bad);
    assert.ok(badRes.criticalDefects.length > 0);

    const good = makeQuestion({
      question: 'Mengapa reaksi eksoterm memiliki perubahan entalpi bernilai negatif?',
    });
    const goodRes = sanitizeAndLintQuestion(good);
    assert.equal(goodRes.criticalDefects.length, 0);
  });

  it('buildHierarchicalContextForPrompt skips cover/closing slides & repeated footers without mutating raw hierarchy', () => {
    const deck = makeSlideDeckContent();
    const studySet = makeStudySetFromDeck(deck);

    // Raw hierarchy remains non-destructive for SourceGroundingSplitDrawer
    const rawHierarchy = buildDocumentHierarchy(
      studySet.materials[0].id,
      studySet.materials[0].title,
      deck
    );
    assert.equal(rawHierarchy.parentBlocks.length, 5);
    assert.ok(rawHierarchy.parentBlocks[0].content.includes('Budi Santoso'));

    const promptCtx = buildHierarchicalContextForPrompt(studySet, {
      queryTerms: [],
      maxTotalChars: 24000,
      includeGlobalOutline: true,
    });

    assert.equal(promptCtx.includes('Budi Santoso'), false);
    assert.equal(promptCtx.includes('197801012005011002'), false);
    assert.equal(promptCtx.includes('Logo Universitas Nusantara'), false);
    assert.equal(promptCtx.includes('© 2025 Universitas Nusantara'), false);
    assert.equal(promptCtx.includes('Terima Kasih'), false);
    assert.equal(promptCtx.includes('c058734a.pdf'), false);
    assert.ok(promptCtx.includes('Pertemuan 3 Termodinamika'));
    assert.ok(promptCtx.includes('Hukum Pertama Termodinamika'));
    assert.ok(promptCtx.includes('Hukum Hess'));
  });

  it('buildLocalQuestionsFallback generates substantive questions free of cover-slide metadata and raw filenames', () => {
    const deck = makeSlideDeckContent();
    const studySet = makeStudySetFromDeck(deck);
    const questions = buildLocalQuestionsFallback({
      studySet,
      count: 6,
      likertLevel: 3,
      activeIndicators: ['bloom_depth'],
    });

    assert.equal(questions.length, 6);
    for (const q of questions) {
      const serialized = JSON.stringify({
        question: q.question,
        options: q.options,
        matchingPairs: q.matchingPairs,
      });
      assert.equal(serialized.includes('Budi Santoso'), false);
      assert.equal(serialized.includes('197801012005011002'), false);
      assert.equal(serialized.includes('c058734a.pdf'), false);
      assert.equal(serialized.includes('Logo Universitas Nusantara'), false);
      assert.equal(detectNonSubstantiveMetaQuestion(q).isMeta, false);
    }
  });
});

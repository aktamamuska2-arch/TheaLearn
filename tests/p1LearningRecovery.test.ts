/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type {
  ApiKeySlot,
  KnowledgeEdge,
  KnowledgeEvidence,
  KnowledgeGraphData,
  KnowledgeNode,
  MaterialItem,
  QuestionItem,
  QuestionLearningContextRequest,
  RecoveryReturnContext,
  StudyGuideData,
  StudyGuideSection,
  StudySet,
} from '../src/types';
import {
  buildContextualDrillRequestParams,
  isDrawerCloseKey,
  isRecoveryContextValidForSet,
  mergeDrillQuestionsSafely,
  resolveQuestionLearningContext,
  resolveReturnQuestionIndex,
  resolveStudyGuideFocus,
  shouldAcceptAsyncRecoveryResult,
} from '../src/utils/learningRecovery';
import { KG_SCHEMA_VERSION, resolveQuestionKnowledgeContext } from '../src/utils/knowledgeGraph';
import { buildLocalQuestionsFallback } from '../src/utils/localFallback';
import { generateAdaptiveQuestions } from '../src/services/coarenaService';
import { QuestionLearningContextDrawer } from '../src/components/QuestionLearningContextDrawer';
import { StudyGuideView } from '../src/components/StudyGuideView';

function makeMaterial(id: string, title: string, pages: string[]): MaterialItem {
  const formatted = pages.map((text, idx) => `=== HALAMAN ${idx + 1} ===\n${text}`).join('\n\n');
  return {
    id,
    title,
    sourceType: 'upload',
    content: formatted,
    charCount: formatted.length,
    nativePageCount: pages.length,
    pageNotes: pages.map((text, idx) => ({
      pageNumber: idx + 1,
      extractionMode: 'text',
      rawText: text,
      aiSummaryNote: '',
    })),
    createdAt: 1_700_000_000_000,
  };
}

function makeNode(overrides: Partial<KnowledgeNode> & Pick<KnowledgeNode, 'id' | 'label'>): KnowledgeNode {
  return {
    layer: 'conceptual',
    entityType: 'concept',
    summary: `Ringkasan konsep ${overrides.label}`,
    stage: 1,
    keywords: [overrides.label.toLowerCase()],
    evidenceIds: [],
    extractionMethod: 'direct',
    confidence: 0.95,
    ...overrides,
  };
}

function makeEdge(
  overrides: Partial<KnowledgeEdge> & Pick<KnowledgeEdge, 'id' | 'from' | 'to' | 'relationType'>
): KnowledgeEdge {
  return {
    layer: 'conceptual',
    extractionMethod: 'direct',
    confidence: 0.9,
    ...overrides,
  };
}

function makeEvidence(
  overrides: Partial<KnowledgeEvidence> & Pick<KnowledgeEvidence, 'id' | 'title' | 'content'>
): KnowledgeEvidence {
  return {
    kind: 'definition',
    extractionMethod: 'direct',
    confidence: 0.92,
    verified: true,
    ...overrides,
  };
}

function makeSection(overrides: Partial<StudyGuideSection> & Pick<StudyGuideSection, 'title'>): StudyGuideSection {
  return {
    summary: `Penjelasan inti mengenai ${overrides.title}.`,
    keyPoints: [`Poin utama 1 tentang ${overrides.title}.`, `Poin utama 2 tentang ${overrides.title}.`],
    glossary: [],
    ...overrides,
  };
}

function makeQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: overrides.id ?? 'q-p1-1',
    questionType: 'single_choice',
    question: overrides.question ?? 'Tentukan turunan fungsi komposisi f(g(x)) menggunakan aturan rantai.',
    options: overrides.options ?? [
      'RAHASIA_KUNCI_JAWABAN_f_aksen_g_kali_g_aksen',
      'f(g(x)) dibagi g(x)',
      'g(f(x)) ditambah konstanta',
      'Nol untuk semua x real',
    ],
    correctIndex: overrides.correctIndex ?? 0,
    solutionSteps: overrides.solutionSteps ?? [
      'RAHASIA_LANGKAH_SOLUSI_Kalikan turunan fungsi luar dengan turunan fungsi dalam.',
    ],
    explanationBullets: overrides.explanationBullets ?? [
      'Aturan rantai berlaku pada fungsi komposisi yang terdiferensialkan.',
    ],
    glossaryTerms: [],
    difficultyLikert: 4,
    activeIndicators: ['bloom_depth'],
    ...overrides,
  };
}

function buildCalculusFixture() {
  const quoteChain = 'Aturan rantai menyatakan bahwa turunan fungsi komposisi f(g(x)) adalah f\'(g(x)) * g\'(x).';
  const quoteDeriv = 'Turunan dasar mengukur laju perubahan sesaat suatu fungsi terhadap variabel bebasnya.';
  const quoteLimit = 'Limit fungsi menggambarkan nilai yang didekati f(x) saat x mendekati suatu titik c.';

  const mat = makeMaterial('mat_calc', 'Kalkulus Dasar Bab 3.pdf', [
    `Bab 3.1 Pendahuluan Limit. ${quoteLimit} Pemahaman limit menjadi dasar kalkulus diferensial.`,
    `Bab 3.2 Konsep Turunan. ${quoteDeriv} Notasi Leibniz menuliskannya sebagai dy/dx.`,
    `Bab 3.3 Aturan Rantai. ${quoteChain} Aturan ini sangat penting saat fungsi bersarang.`,
  ]);

  const evChain = makeEvidence({
    id: 'ev_chain',
    title: 'Teorema Aturan Rantai',
    content: quoteChain,
    quotedText: quoteChain,
    sourceMaterialId: mat.id,
    sourceMaterialTitle: mat.title,
    sourcePageNumber: 3,
    verified: true,
    verificationStatus: 'verified',
  });

  const evDeriv = makeEvidence({
    id: 'ev_deriv',
    title: 'Definisi Turunan',
    content: quoteDeriv,
    quotedText: quoteDeriv,
    sourceMaterialId: mat.id,
    sourceMaterialTitle: mat.title,
    sourcePageNumber: 2,
    verified: true,
    verificationStatus: 'verified',
  });

  const evSpoofed = makeEvidence({
    id: 'ev_spoofed',
    title: 'Klaim Diinferensi',
    content: 'Klaim spekulatif tentang integral parsial yang tidak ada di buku sama sekali.',
    quotedText: 'Teks fiktif yang tidak pernah muncul di halaman mana pun pada dokumen.',
    sourceMaterialId: mat.id,
    sourcePageNumber: 99,
    extractionMethod: 'inferred',
    verified: true, // Spoofed by LLM; deterministic verifier must reject
    verificationStatus: 'verified',
  });

  const nLimit = makeNode({
    id: 'kg_limit',
    label: 'Limit Fungsi',
    summary: quoteLimit,
    stage: 0,
    relatedStudyGuideSectionIndex: 0,
  });

  const nDeriv = makeNode({
    id: 'kg_deriv',
    label: 'Turunan Dasar',
    summary: quoteDeriv,
    definition: quoteDeriv,
    stage: 1,
    prerequisiteConceptIds: ['kg_limit'],
    evidenceIds: ['ev_deriv'],
    relatedStudyGuideSectionIndex: 1,
  });

  const nChain = makeNode({
    id: 'kg_chain',
    label: 'Aturan Rantai',
    summary: quoteChain,
    definition: quoteChain,
    stage: 2,
    prerequisiteConceptIds: ['kg_deriv'],
    evidenceIds: ['ev_chain'],
    relatedStudyGuideSectionIndex: 2,
    masteryScore: 62,
  });

  const nImplicit = makeNode({
    id: 'kg_implicit',
    label: 'Turunan Implisit',
    summary: 'Teknik menurunkan persamaan yang tidak dipisahkan secara eksplisit dalam y.',
    stage: 2,
    evidenceIds: ['ev_chain'],
  });

  const kg: KnowledgeGraphData = {
    id: 'kg_calc',
    title: 'Kalkulus Diferensial',
    rootNodeId: 'kg_limit',
    nodes: [nLimit, nDeriv, nChain, nImplicit],
    edges: [
      makeEdge({ id: 'e1', from: 'kg_limit', to: 'kg_deriv', relationType: 'PREREQUISITE_OF' }),
      makeEdge({ id: 'e2', from: 'kg_deriv', to: 'kg_chain', relationType: 'PREREQUISITE_OF', description: 'Harus menguasai turunan fungsi dasar terlebih dahulu.' }),
      makeEdge({ id: 'e3', from: 'kg_chain', to: 'kg_implicit', relationType: 'RELATED_TO', extractionMethod: 'inferred' }),
    ],
    evidence: [evChain, evDeriv, evSpoofed],
    schemaVersion: KG_SCHEMA_VERSION,
    version: 1,
    generatedAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };

  const studyGuide: StudyGuideData = {
    overview: 'Panduan lengkap limit, turunan dasar, dan aturan rantai.',
    sections: [
      makeSection({
        title: 'Limit Fungsi dan Kekontinuan',
        summary: quoteLimit,
        conceptIds: ['kg_limit'],
      }),
      makeSection({
        title: 'Turunan Dasar Fungsi Aljabar',
        summary: quoteDeriv,
        conceptIds: ['kg_deriv'],
        evidenceIds: ['ev_deriv'],
      }),
      makeSection({
        title: 'Aturan Rantai untuk Fungsi Komposisi',
        summary: quoteChain,
        deepExplanation: `Penjelasan mendalam.\n\n${quoteChain}\n\nGunakan substitusi u = g(x) agar lebih rapi.`,
        keyPoints: [
          'Identifikasi fungsi luar f(u) dan fungsi dalam u = g(x).',
          'Hitung f\'(u) lalu kalikan dengan g\'(x).',
        ],
        workedExamples: [
          {
            title: 'Turunan sin(3x)',
            problemOrCase: 'Hitung d/dx dari sin(3x).',
            stepByStepSolution: ['Misalkan u = 3x', 'Turunan = cos(3x) * 3'],
          },
        ],
        commonPitfalls: [
          {
            misconception: 'Lupa mengalikan dengan turunan fungsi dalam g\'(x).',
            correction: 'Selalu sertakan faktor g\'(x) di akhir perhitungan.',
          },
        ],
        conceptIds: ['kg_chain'],
        evidenceIds: ['ev_chain'],
      }),
    ],
    checklist: [
      { id: 'chk_0', sectionIndex: 0, sectionTitle: 'Limit Fungsi dan Kekontinuan', topic: 'Limit Dasar', keyConcepts: ['Limit'], sourceKeywords: ['limit'] },
      { id: 'chk_1', sectionIndex: 1, sectionTitle: 'Turunan Dasar Fungsi Aljabar', topic: 'Turunan Dasar', keyConcepts: ['Turunan'], sourceKeywords: ['turunan'] },
      { id: 'chk_2', sectionIndex: 2, sectionTitle: 'Aturan Rantai untuk Fungsi Komposisi', topic: 'Aturan Rantai', keyConcepts: ['Komposisi'], sourceKeywords: ['rantai'] },
    ],
    generatedAt: 1_700_000_000_000,
  };

  const studySet: StudySet = {
    id: 'set_calc',
    title: 'Kalkulus Diferensial',
    promptTopic: 'Turunan dan Aturan Rantai',
    language: 'id',
    explanationLanguage: 'id',
    subjectFocus: 'general',
    materials: [mat],
    questions: [],
    flashcards: [],
    studyGuide,
    mindMap: null,
    knowledgeGraph: kg,
    mistakes: [],
    weakSpotAnalysis: null,
    level: 1,
    xpPercent: 0,
    masteryStars: 0,
    barCompleted: 0,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 4,
    enabledIndicators: ['bloom_depth'],
    updatedAt: 1_700_000_000_000,
  };

  return { studySet, mat, kg, studyGuide, quoteChain, quoteDeriv, quoteLimit };
}

function makeEmptySlots(): ApiKeySlot[] {
  return [1, 2, 3, 4, 5, 6].map((slotIndex) => ({
    slotIndex,
    label: `Slot ${slotIndex}`,
    apiKey: '',
    status: 'empty',
    requestCount: 0,
  }));
}

describe('P1-A: Mapping & Study Guide Navigation', () => {
  it('maps explicit targetConceptIds to primary section, exposes verified passage, and sets actions', () => {
    const { studySet, quoteChain } = buildCalculusFixture();
    const q = makeQuestion({
      targetConceptIds: ['kg_chain'],
      conceptMappingStatus: 'explicit',
      conceptMappingSource: 'canonical_id',
      sourceExcerpt: quoteChain,
      sourceMaterialId: 'mat_calc',
      sourcePageNumber: 3,
    });

    const ctx = resolveQuestionLearningContext(studySet, q);
    assert.equal(ctx.condition, 'mapped_with_section');
    assert.equal(ctx.mappingStatus, 'explicit');
    assert.equal(ctx.primaryConcept?.node.id, 'kg_chain');
    assert.equal(ctx.primarySection?.sectionIndex, 2);
    assert.equal(ctx.primarySection?.matchReason, 'node_section_link');
    assert.equal(ctx.primarySection?.matchProvenance, 'explicit');
    assert.equal(ctx.primarySection?.isConceptualOnly, false);
    assert.ok(ctx.primarySection?.highlightedPassage?.includes('Aturan rantai'));
    assert.equal(ctx.actions.canOpenStudyGuide, true);
    assert.equal(ctx.actions.canOpenPrimaryPrerequisite, true);
    assert.equal(ctx.actions.primaryPrerequisiteToStudy?.node.id, 'kg_deriv');
    assert.equal(ctx.actions.canDrillPrimaryConcept, true);
    assert.equal(ctx.actions.canOpenSourceGrounding, true);
  });

  it('prioritizes primary section while exposing alternative sections for multi-concept questions', () => {
    const { studySet } = buildCalculusFixture();
    const q = makeQuestion({
      targetConceptIds: ['kg_chain', 'kg_deriv'],
      conceptMappingStatus: 'explicit',
      relatedSectionIndices: [0, 2],
    });

    const ctx = resolveQuestionLearningContext(studySet, q);
    assert.equal(ctx.primaryConcept?.node.id, 'kg_chain');
    assert.deepEqual(
      ctx.additionalConcepts.map((c) => c.node.id),
      ['kg_deriv']
    );
    assert.equal(ctx.primarySection?.sectionIndex, 2);
    const altIndices = ctx.alternativeSections.map((s) => s.sectionIndex);
    assert.ok(altIndices.includes(0));
    assert.ok(altIndices.includes(1));
  });

  it('rejects negative, NaN, and out-of-bounds relatedSectionIndices without crashing', () => {
    const { studySet } = buildCalculusFixture();
    const q = makeQuestion({
      targetConceptIds: [],
      relatedSectionIndices: [-1, 99, Number.NaN, 1.5, 1],
    });

    const ctx = resolveQuestionLearningContext(studySet, q);
    assert.equal(ctx.primarySection?.sectionIndex, 1);
    assert.equal(ctx.rejectedSectionIndices.length, 4);
    assert.ok(ctx.rejectedSectionIndices.includes(-1));
    assert.ok(ctx.rejectedSectionIndices.includes(99));
  });

  it('falls back to section.conceptIds and evidenceIds when node link and explicit indices are absent', () => {
    const { studySet } = buildCalculusFixture();
    // kg_implicit has no relatedStudyGuideSectionIndex, only evidenceIds: ['ev_chain']
    const qByEvidence = makeQuestion({
      targetConceptIds: ['kg_implicit'],
      conceptMappingStatus: 'explicit',
    });
    const ctxEv = resolveQuestionLearningContext(studySet, qByEvidence);
    assert.equal(ctxEv.primarySection?.sectionIndex, 2);
    assert.equal(ctxEv.primarySection?.matchReason, 'evidence_id_match');

    // Remove relatedStudyGuideSectionIndex from kg_limit so section.conceptIds handles it
    const clonedSet: StudySet = {
      ...studySet,
      knowledgeGraph: {
        ...studySet.knowledgeGraph!,
        nodes: studySet.knowledgeGraph!.nodes.map((n) =>
          n.id === 'kg_limit' ? { ...n, relatedStudyGuideSectionIndex: undefined } : n
        ),
      },
    };
    const qBySecConcept = makeQuestion({
      targetConceptIds: ['kg_limit'],
      conceptMappingStatus: 'explicit',
    });
    const ctxSec = resolveQuestionLearningContext(clonedSet, qBySecConcept);
    assert.equal(ctxSec.primarySection?.sectionIndex, 0);
    assert.equal(ctxSec.primarySection?.matchReason, 'concept_id_match');
  });

  it('never fabricates a section for unmapped questions', () => {
    const { studySet } = buildCalculusFixture();
    const q = makeQuestion({
      question: 'Apa warna seragam tradisional upacara kerajaan di abad ke-14?',
      options: ['Merah', 'Biru', 'Hijau', 'Kuning'],
      solutionSteps: ['Tinjau arsip busana istana abad keempat belas.'],
      explanationBullets: ['Catatan sejarah mencatat warna merah marun sebagai simbol seremonial.'],
      targetConceptIds: undefined,
      relatedSectionIndices: undefined,
    });

    const ctx = resolveQuestionLearningContext(studySet, q);
    assert.equal(ctx.mappingStatus, 'unmapped');
    assert.equal(ctx.primaryConcept, null);
    assert.equal(ctx.primarySection, null);
    assert.equal(ctx.actions.canOpenStudyGuide, false);
    assert.equal(ctx.actions.canDrillPrimaryConcept, false);
  });

  it('preserves explicit, resolved, and inferred provenance without falsely upgrading inferred', () => {
    const { studySet } = buildCalculusFixture();
    const qInferred = makeQuestion({
      targetConceptIds: ['kg_chain'],
      conceptMappingStatus: 'inferred',
      conceptMappingConfidence: 0.71,
      conceptMappingSource: 'lexical_heuristic',
    });
    const ctxInf = resolveQuestionLearningContext(studySet, qInferred);
    assert.equal(ctxInf.mappingStatus, 'inferred');
    assert.equal(ctxInf.mappingConfidence, 0.71);
    assert.equal(ctxInf.primarySection?.matchProvenance, 'inferred');

    const qResolved = makeQuestion({
      targetConceptIds: ['kg_chain'],
      conceptMappingStatus: 'resolved',
      conceptMappingConfidence: 0.89,
    });
    const ctxRes = resolveQuestionLearningContext(studySet, qResolved);
    assert.equal(ctxRes.mappingStatus, 'resolved');
    assert.equal(ctxRes.primarySection?.matchProvenance, 'resolved');
  });

  it('collects direct (depth 1) and deeper (depth 2) prerequisites safely even with cycles', () => {
    const { studySet } = buildCalculusFixture();
    const cyclicSet: StudySet = {
      ...studySet,
      knowledgeGraph: {
        ...studySet.knowledgeGraph!,
        edges: [
          ...studySet.knowledgeGraph!.edges,
          makeEdge({ id: 'e_cycle', from: 'kg_chain', to: 'kg_limit', relationType: 'PREREQUISITE_OF' }),
        ],
      },
    };
    const q = makeQuestion({
      targetConceptIds: ['kg_chain'],
      conceptMappingStatus: 'explicit',
    });

    const ctx = resolveQuestionLearningContext(cyclicSet, q);
    assert.deepEqual(
      ctx.directPrerequisites.map((p) => p.node.id),
      ['kg_deriv']
    );
    assert.equal(ctx.directPrerequisites[0].depth, 1);
    assert.equal(ctx.directPrerequisites[0].relatedSectionIndex, 1);
    assert.deepEqual(
      ctx.deeperPrerequisites.map((p) => p.node.id),
      ['kg_limit']
    );
    assert.equal(ctx.deeperPrerequisites[0].depth, 2);
  });

  it('reports mapped_no_guide, mapped_prereq_only, and mapped_no_section accurately', () => {
    const { studySet } = buildCalculusFixture();
    const qChain = makeQuestion({ targetConceptIds: ['kg_chain'], conceptMappingStatus: 'explicit' });

    const noGuideSet: StudySet = { ...studySet, studyGuide: null };
    const ctxNoGuide = resolveQuestionLearningContext(noGuideSet, qChain);
    assert.equal(ctxNoGuide.condition, 'mapped_no_guide');
    assert.equal(ctxNoGuide.hasStudyGuide, false);
    assert.equal(ctxNoGuide.actions.canGenerateStudyGuide, true);
    assert.equal(ctxNoGuide.actions.canOpenStudyGuide, false);

    // Strip section 2 (Aturan Rantai) so only prerequisite Turunan Dasar has a section
    const prereqOnlySet: StudySet = {
      ...studySet,
      studyGuide: {
        ...studySet.studyGuide!,
        sections: studySet.studyGuide!.sections.slice(0, 2),
      },
    };
    const ctxPrereqOnly = resolveQuestionLearningContext(prereqOnlySet, qChain);
    assert.equal(ctxPrereqOnly.condition, 'mapped_prereq_only');
    assert.equal(ctxPrereqOnly.primarySection, null);
    assert.equal(ctxPrereqOnly.actions.primaryPrerequisiteToStudy?.node.id, 'kg_deriv');

    // No matching sections at all (clear node section indices so prerequisites do not point to section 0)
    const noMatchSecSet: StudySet = {
      ...studySet,
      knowledgeGraph: {
        ...studySet.knowledgeGraph!,
        nodes: studySet.knowledgeGraph!.nodes.map((n) => ({
          ...n,
          relatedStudyGuideSectionIndex: undefined,
        })),
      },
      studyGuide: {
        ...studySet.studyGuide!,
        sections: [makeSection({ title: 'Bab Tidak Terkait' })],
      },
    };
    const ctxNoSec = resolveQuestionLearningContext(noMatchSecSet, qChain);
    assert.equal(ctxNoSec.condition, 'mapped_no_section');
  });

  it('preserves resolveQuestionKnowledgeContext backward compatibility when studyGuide is absent and validates bounds when present', () => {
    const { studySet } = buildCalculusFixture();
    const q = makeQuestion({ targetConceptIds: ['kg_chain'], conceptMappingStatus: 'explicit' });

    const withoutGuide: StudySet = { ...studySet, studyGuide: null };
    assert.equal(resolveQuestionKnowledgeContext(withoutGuide, q).relatedSectionIndex, 2);

    const shortGuide: StudySet = {
      ...studySet,
      studyGuide: { ...studySet.studyGuide!, sections: [makeSection({ title: 'Hanya 1 Bab' })] },
    };
    assert.equal(resolveQuestionKnowledgeContext(shortGuide, q).relatedSectionIndex, undefined);
  });
});

describe('P1-E: Source-Grounding Honesty & Evidence Verification', () => {
  it('returns explicit_page_verified when excerpt and page match material', () => {
    const { studySet, quoteChain } = buildCalculusFixture();
    const q = makeQuestion({
      targetConceptIds: ['kg_chain'],
      sourceMaterialId: 'mat_calc',
      sourcePageNumber: 3,
      sourceExcerpt: quoteChain,
    });
    const ctx = resolveQuestionLearningContext(studySet, q);
    assert.equal(ctx.sourceGrounding.groundingTier, 'explicit_page_verified');
    assert.equal(ctx.sourceGrounding.pageNumber, 3);
  });

  it('keeps explicit_page_unverified and excerpt_page_matched tiers honest', () => {
    const { studySet, quoteDeriv } = buildCalculusFixture();

    const qUnver = makeQuestion({
      question: 'Apa warna kubah observatorium kuno pada foto arsip?',
      solutionSteps: ['Amati warna kubah tembaga pada foto.'],
      explanationBullets: ['Kubah tembaga teroksidasi berwarna kehijauan.'],
      sourceMaterialId: 'mat_calc',
      sourcePageNumber: 2,
      sourceExcerpt: 'Observatorium kuno berkubah tembaga hijau berdiri di puncak bukit.',
    });
    const ctxUnver = resolveQuestionLearningContext(studySet, qUnver);
    assert.equal(ctxUnver.sourceGrounding.groundingTier, 'explicit_page_unverified');
    assert.equal(ctxUnver.sourceGrounding.pageNumber, 2);

    const qMatched = makeQuestion({
      question: 'Istilah apa yang mengukur laju perubahan sesaat?',
      solutionSteps: ['Cocokkan definisi laju perubahan sesaat.'],
      explanationBullets: ['Definisi tersebut sesuai materi.'],
      sourceMaterialId: 'mat_calc',
      sourceExcerpt: quoteDeriv,
    });
    const ctxMatched = resolveQuestionLearningContext(studySet, qMatched);
    assert.equal(ctxMatched.sourceGrounding.groundingTier, 'excerpt_page_matched');
    assert.equal(ctxMatched.sourceGrounding.pageNumber, 2);
  });

  it('keeps document_only free of fabricated page numbers and prevents inferred mapping from upgrading to explicit_page_verified', () => {
    const { studySet } = buildCalculusFixture();
    const q = makeQuestion({
      sourceMaterialId: 'mat_calc',
      sourcePageNumber: undefined,
      sourceExcerpt: undefined,
      question: 'Pertanyaan administratif tentang jadwal ujian akhir semester.',
      solutionSteps: ['Cek jadwal kalender akademik.'],
      explanationBullets: ['Jadwal diumumkan di awal bulan.'],
    });
    const ctx = resolveQuestionLearningContext(studySet, q);
    assert.equal(ctx.sourceGrounding.groundingTier, 'document_only');
    assert.equal(ctx.sourceGrounding.pageNumber, undefined);
    assert.equal(ctx.sourceGrounding.material?.id, 'mat_calc');

    // Inferred concept mapping without explicit question page must NOT upgrade to explicit_page_verified
    const qInferredNoPage = makeQuestion({
      targetConceptIds: ['kg_chain'],
      conceptMappingStatus: 'inferred',
      conceptMappingConfidence: 0.72,
      sourceMaterialId: 'mat_calc',
      sourcePageNumber: undefined,
      sourceExcerpt: undefined,
      question: 'Pertanyaan administratif tentang aturan seragam ujian.',
      solutionSteps: ['Tinjau tata tertib umum.'],
      explanationBullets: ['Aturan berlaku untuk semua peserta.'],
    });
    const ctxInf = resolveQuestionLearningContext(studySet, qInferredNoPage);
    assert.notEqual(ctxInf.sourceGrounding.groundingTier, 'explicit_page_verified');
  });

  it('rejects spoofed verified=true on inferred evidence and handles empty materials honestly', () => {
    const { studySet } = buildCalculusFixture();
    const q = makeQuestion({
      evidenceIds: ['ev_spoofed'],
      question: 'Pertanyaan yang tidak terkait dengan materi kalkulus.',
    });
    const ctx = resolveQuestionLearningContext(studySet, q);
    const spoofed = ctx.evidenceItems.find((e) => e.evidence.id === 'ev_spoofed');
    assert.ok(spoofed);
    assert.equal(spoofed.verified, false);
    assert.notEqual(spoofed.verificationStatus, 'verified');
    assert.equal(spoofed.verifiedAgainstPage, undefined);

    const topicOnlySet: StudySet = { ...studySet, materials: [] };
    const ctxTopic = resolveQuestionLearningContext(topicOnlySet, q);
    assert.equal(ctxTopic.sourceGrounding.groundingTier, 'unresolved');
    assert.equal(ctxTopic.actions.canOpenSourceGrounding, false);
  });
});

describe('P1-C: Contextual Concept Drill', () => {
  it('builds drill params strictly targeting the selected prerequisite instead of the main concept', () => {
    const { studySet } = buildCalculusFixture();
    const params = buildContextualDrillRequestParams(studySet, {
      conceptId: 'kg_deriv',
      conceptLabel: 'Turunan Dasar',
      isPrerequisite: true,
      parentConceptLabel: 'Aturan Rantai',
    });
    assert.ok(params);
    assert.deepEqual(params.targetConceptIds, ['kg_deriv']);
    assert.equal(params.isPrerequisite, true);
    assert.equal(params.relatedSectionIndex, 1);
    assert.deepEqual(
      params.matchingChecklistItems.map((c) => c.id),
      ['chk_1']
    );
    assert.equal(params.mappingSourceHint, 'contextual_drill');
  });

  it('prioritizes target concept facts and stamps canonical targetConceptIds in buildLocalQuestionsFallback', () => {
    const { studySet } = buildCalculusFixture();
    const generated = buildLocalQuestionsFallback({
      studySet,
      count: 2,
      likertLevel: 3,
      activeIndicators: ['bloom_depth'],
      targetConceptIds: ['kg_deriv'],
      mappingSourceHint: 'contextual_drill',
    });
    assert.equal(generated.length, 2);
    for (const q of generated) {
      assert.deepEqual(q.targetConceptIds, ['kg_deriv']);
      assert.equal(q.conceptMappingStatus, 'explicit');
      assert.equal(q.conceptMappingSource, 'contextual_drill');
      assert.equal(q.isLocalFallback, true);
      assert.ok(q.relatedSectionIndices?.includes(1));
    }
    const combinedText = `${generated[0].question} ${generated[0].options?.join(' ') || ''}`.toLowerCase();
    assert.ok(
      combinedText.includes('turunan') || combinedText.includes('laju perubahan'),
      `Expected fallback question to focus on Turunan Dasar, got: ${combinedText}`
    );

    const englishSet: StudySet = { ...studySet, subjectFocus: 'english', language: 'en' };
    const enGenerated = buildLocalQuestionsFallback({
      studySet: englishSet,
      count: 1,
      likertLevel: 3,
      activeIndicators: ['bloom_depth'],
      targetConceptIds: ['kg_deriv'],
      mappingSourceHint: 'contextual_drill',
    });
    assert.deepEqual(enGenerated[0].targetConceptIds, ['kg_deriv']);
    assert.equal(enGenerated[0].conceptMappingSource, 'contextual_drill');
  });

  it('merges drill questions safely without duplicating or mutating existing questions', () => {
    const q1 = makeQuestion({ id: 'orig-1', userAnswerIndex: 0 });
    const q2 = makeQuestion({ id: 'orig-2', userAnswerIndex: 1 });
    const dup = makeQuestion({ id: 'orig-1', question: 'Harus diabaikan' });
    const d1 = makeQuestion({ id: 'drill-1' });
    const d2 = makeQuestion({ id: 'drill-2' });

    const merged = mergeDrillQuestionsSafely([q1, q2], [dup, d1, d1, d2]);
    assert.equal(merged.firstInsertedIndex, 2);
    assert.deepEqual(merged.insertedIds, ['drill-1', 'drill-2']);
    assert.equal(merged.questions.length, 4);
    assert.equal(merged.questions[0], q1);
    assert.equal(merged.questions[0].userAnswerIndex, 0);
  });

  it('throws honestly when 0 API keys are configured without mutating studySet', async () => {
    const { studySet } = buildCalculusFixture();
    const originalQuestionCount = studySet.questions.length;
    await assert.rejects(
      () =>
        generateAdaptiveQuestions({
          studySet,
          count: 2,
          likertLevel: 3,
          activeIndicators: ['bloom_depth'],
          targetConceptIds: ['kg_deriv'],
          mappingSourceHint: 'contextual_drill',
          slots: makeEmptySlots(),
          activeSlotIndex: 1,
          model: 'gpt-6-luna',
          onSlotsChange: () => {},
          onActiveSlotChange: () => {},
        }),
      /API key|slot|key/i
    );
    assert.equal(studySet.questions.length, originalQuestionCount);
  });

  it('preserves conceptFocusBlock and strict prerequisite targetConceptIds in generateAdaptiveQuestions', async () => {
    const { studySet } = buildCalculusFixture();
    const originalFetch = globalThis.fetch;
    const capturedBodies: string[] = [];

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      capturedBodies.push(bodyStr);
      const isCritic = /findings|blindCorrectIndex|verdict/i.test(bodyStr);
      const content = isCritic
        ? JSON.stringify({
            findings: [
              { index: 0, verdict: 'pass', blindCorrectIndex: 0, bloomMatch: true, distractorQuality: 'strong', reason: 'Valid.' },
            ],
          })
        : JSON.stringify({
            questions: [
              {
                questionType: 'single_choice',
                question: 'Apa arti geometris turunan dasar f\'(x) pada kurva y = f(x)?',
                options: [
                  'Gradien garis singgung kurva di titik x',
                  'Luas total di bawah kurva dari minus tak hingga',
                  'Nilai maksimum global fungsi pada seluruh domain',
                  'Konstanta integrasi tak tentu',
                ],
                correctIndex: 0,
                solutionSteps: ['Turunan menyatakan laju perubahan sesaat yaitu gradien garis singgung.'],
                explanationBullets: ['Gradien garis singgung didefinisikan sebagai limit secant.'],
                // Intentionally return the WRONG (main) concept ID to confirm strict drill target enforcement
                targetConceptIds: ['kg_chain'],
              },
            ],
          });

      return new Response(
        JSON.stringify({
          id: 'mock-req-1',
          choices: [{ message: { content }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const slots: ApiKeySlot[] = makeEmptySlots().map((s, idx) =>
        idx === 0
          ? {
              ...s,
              apiKey: 'sk-mock-test-key-000001',
              provider: 'custom',
              customBaseUrl: 'https://mock-llm.example.test/v1',
              customApiFormat: 'openai',
              customModel: 'mock-model',
              status: 'ready',
            }
          : s
      );

      const res = await generateAdaptiveQuestions({
        studySet,
        count: 1,
        likertLevel: 3,
        activeIndicators: ['bloom_depth'],
        targetChecklistItems: [studySet.studyGuide!.checklist![1]],
        targetConceptIds: ['kg_deriv'],
        mappingSourceHint: 'contextual_drill',
        slots,
        activeSlotIndex: 1,
        model: 'mock-model',
        onSlotsChange: () => {},
        onActiveSlotChange: () => {},
      });

      assert.ok(res.questions.length >= 1);
      assert.deepEqual(res.questions[0].targetConceptIds, ['kg_deriv']);
      assert.equal(res.questions[0].conceptMappingSource, 'contextual_drill');
      assert.ok(
        capturedBodies.some((b) => b.includes('[TARGET KONSEP: Turunan Dasar (kg_deriv)]')),
        'Expected builder prompt payload to preserve conceptFocusBlock even when targetChecklistItems is supplied'
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('P1-D: Session Preservation & Safety Guards', () => {
  it('resolves return question index by stable ID after shuffling or insertion and clamps fallback', () => {
    const qs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    assert.equal(resolveReturnQuestionIndex(qs, { questionId: 'c', questionIndex: 0 }), 2);
    assert.equal(resolveReturnQuestionIndex(qs, { questionId: 'missing', questionIndex: 99 }), 3);
    assert.equal(resolveReturnQuestionIndex(qs, { questionId: 'missing', questionIndex: -5 }), 0);
    assert.equal(resolveReturnQuestionIndex([], { questionId: 'a', questionIndex: 2 }), 0);
  });

  it('rejects stale async recovery callbacks after abort, Study Set switch, or epoch reset', () => {
    const base = {
      isAborted: false,
      activeSetId: 'set_1',
      targetSetId: 'set_1',
      currentEpoch: 3,
      startEpoch: 3,
    };
    assert.equal(shouldAcceptAsyncRecoveryResult(base), true);
    assert.equal(shouldAcceptAsyncRecoveryResult({ ...base, isAborted: true }), false);
    assert.equal(shouldAcceptAsyncRecoveryResult({ ...base, activeSetId: 'set_2' }), false);
    assert.equal(shouldAcceptAsyncRecoveryResult({ ...base, currentEpoch: 4 }), false);
    assert.equal(shouldAcceptAsyncRecoveryResult({ ...base, targetSetId: '' }), false);
  });

  it('validates recovery context Study Set ownership and Study Guide section bounds', () => {
    assert.equal(isRecoveryContextValidForSet({ studySetId: 'set_1' }, 'set_1'), true);
    assert.equal(isRecoveryContextValidForSet({ studySetId: 'set_1' }, 'set_2'), false);
    assert.equal(isRecoveryContextValidForSet(null, 'set_1'), false);

    const sections = [makeSection({ title: 'S1' }), makeSection({ title: 'S2' })];
    assert.equal(resolveStudyGuideFocus(sections, 0), 0);
    assert.equal(resolveStudyGuideFocus(sections, 1), 1);
    assert.equal(resolveStudyGuideFocus(sections, -1), null);
    assert.equal(resolveStudyGuideFocus(sections, 2), null);
    assert.equal(resolveStudyGuideFocus(sections, 0.5), null);
    assert.equal(resolveStudyGuideFocus(sections, Number.NaN), null);
    assert.equal(resolveStudyGuideFocus([], 0), null);
    assert.equal(resolveStudyGuideFocus(undefined, 0), null);
  });

  it('does not mutate original question or StudySet when resolving learning context', () => {
    const { studySet } = buildCalculusFixture();
    const q = makeQuestion({
      targetConceptIds: ['kg_chain'],
      userAnswerIndex: 2,
      userRating: 'up',
    });
    const qSnapshot = JSON.stringify(q);
    const setSnapshot = JSON.stringify(studySet);
    resolveQuestionLearningContext(studySet, q);
    assert.equal(JSON.stringify(q), qSnapshot);
    assert.equal(JSON.stringify(studySet), setSnapshot);
  });
});

describe('P1-B & UI: QuestionLearningContextDrawer & StudyGuideView SSR checks', () => {
  const noop = () => {};

  function renderDrawer(studySet: StudySet, question: QuestionItem, overrides?: Partial<QuestionLearningContextRequest>) {
    const request: QuestionLearningContextRequest = {
      studySetId: studySet.id,
      question,
      questionIndex: 1,
      totalQuestions: 5,
      sourceMode: 'smart_study',
      ...overrides,
    };
    return renderToStaticMarkup(
      React.createElement(QuestionLearningContextDrawer, {
        studySet,
        request,
        uiLang: 'id',
        isGenerating: false,
        onClose: noop,
        onOpenStudyGuideSection: noop,
        onGenerateStudyGuide: noop,
        onDrillConcept: noop,
        onOpenSourceGrounding: noop,
      })
    );
  }

  it('renders all 5 sections, 4 valid actions, responsive classes, accessibility attributes, and never leaks answer key', () => {
    const { studySet, quoteChain } = buildCalculusFixture();
    const q = makeQuestion({
      targetConceptIds: ['kg_chain', 'kg_deriv'],
      conceptMappingStatus: 'explicit',
      sourceMaterialId: 'mat_calc',
      sourcePageNumber: 3,
      sourceExcerpt: quoteChain,
    });

    const html = renderDrawer(studySet, q, { sourceMode: 'test', examStatus: 'running' });
    assert.ok(html.includes('role="complementary"'));
    assert.ok(html.includes('aria-label="Panel Konteks Belajar"'));
    assert.ok(html.includes('aria-expanded="false"'));
    assert.ok(html.includes('w-full'));
    assert.ok(html.includes('sm:w-[460px]'));
    assert.ok(html.includes('lg:w-[42vw]'));

    assert.ok(html.includes('A. Konsep yang Diuji'));
    assert.ok(html.includes('B. Catatan Terkait'));
    assert.ok(html.includes('C. Prasyarat Konsep'));
    assert.ok(html.includes('D. Sumber Materi Asli'));
    assert.ok(html.includes('E. Tindakan Belajar'));

    assert.ok(html.includes('Buka Penjelasan Lengkap'));
    assert.ok(html.includes('Pelajari Konsep Prasyarat'));
    assert.ok(html.includes('Latihan Konsep Ini'));
    assert.ok(html.includes('Buka Sumber Asli'));
    assert.ok(html.includes('Ujian Berlangsung'));

    // Multi-concept alternative section switcher
    assert.ok(html.includes('(Utama)'));
    assert.ok(html.includes('Turunan Dasar'));

    // Must never leak answer key or solution steps
    assert.ok(!html.includes('RAHASIA_KUNCI_JAWABAN'));
    assert.ok(!html.includes('RAHASIA_LANGKAH_SOLUSI'));
  });

  it('handles unmapped, no-guide, prereq-only, no-materials, document_only, inferred, and unresolved states honestly', () => {
    const { studySet } = buildCalculusFixture();

    // Unmapped + unresolved (must not claim firstMat is the source)
    const qUnmapped = makeQuestion({
      question: 'Siapakah penulis novel klasik abad ke-19?',
      options: ['A', 'B', 'C', 'D'],
      solutionSteps: ['Tinjau katalog sastra klasik.'],
      explanationBullets: ['Karya tersebut diterbitkan pada tahun 1847.'],
    });
    const unmappedHtml = renderDrawer(studySet, qUnmapped);
    assert.ok(unmappedHtml.includes('Belum Terpetakan'));
    assert.ok(!unmappedHtml.includes('Buka Penjelasan Lengkap'));
    assert.ok(!unmappedHtml.includes('Latihan Konsep Ini'));
    assert.ok(!unmappedHtml.includes('Kalkulus Dasar Bab 3.pdf'));

    // No Study Guide -> shows Buat Study Guide
    const qChain = makeQuestion({ targetConceptIds: ['kg_chain'], conceptMappingStatus: 'explicit' });
    const noGuideHtml = renderDrawer({ ...studySet, studyGuide: null }, qChain);
    assert.ok(noGuideHtml.includes('Buat Study Guide'));
    assert.ok(!noGuideHtml.includes('Buka Penjelasan Lengkap'));

    // No materials -> hides Buka Sumber Asli
    const noMatHtml = renderDrawer({ ...studySet, materials: [] }, qChain);
    assert.ok(!noMatHtml.includes('Buka Sumber Asli'));

    // Prereq-only -> shows prerequisite section preview honestly
    const prereqOnlySet: StudySet = {
      ...studySet,
      studyGuide: { ...studySet.studyGuide!, sections: studySet.studyGuide!.sections.slice(0, 2) },
    };
    const prereqHtml = renderDrawer(prereqOnlySet, qChain);
    assert.ok(prereqHtml.includes('Buka Catatan Prasyarat'));
    assert.ok(!prereqHtml.includes('Buka Penjelasan Lengkap'));

    // document_only -> renders title without fabricated Hal. 1
    const qDocOnly = makeQuestion({
      sourceMaterialId: 'mat_calc',
      question: 'Pertanyaan administratif tanpa nomor halaman atau kutipan.',
      solutionSteps: ['Periksa tata tertib umum.'],
      explanationBullets: ['Catatan singkat tentang jadwal.'],
    });
    const docOnlyHtml = renderDrawer(studySet, qDocOnly);
    assert.ok(docOnlyHtml.includes('Kalkulus Dasar Bab 3.pdf'));
    assert.ok(!docOnlyHtml.includes('Hal. 1'));

    // Inferred label stays inferred
    const qInferred = makeQuestion({
      targetConceptIds: ['kg_chain'],
      conceptMappingStatus: 'inferred',
      conceptMappingConfidence: 0.72,
    });
    const infHtml = renderDrawer(studySet, qInferred);
    assert.ok(infHtml.includes('Diinferensi'));
    assert.ok(infHtml.includes('72%'));
  });

  it('checks Escape drawer close key helper', () => {
    assert.equal(isDrawerCloseKey('Escape'), true);
    assert.equal(isDrawerCloseKey('Enter'), false);
    assert.equal(isDrawerCloseKey(' '), false);
  });

  it('renders StudyGuideView return banner with paused exam timer note and highlighted section concept', () => {
    const { studySet } = buildCalculusFixture();
    const returnContext: RecoveryReturnContext = {
      studySetId: studySet.id,
      sourceMode: 'test',
      questionId: 'q-exam-2',
      questionIndex: 1,
      questionLabel: 'Soal #2 · Ujian',
      conceptLabel: 'Aturan Rantai',
      examSessionId: 'exam-1',
      examStatus: 'running',
      reason: 'study_guide',
    };
    const html = renderToStaticMarkup(
      React.createElement(StudyGuideView, {
        studySet,
        uiLang: 'id',
        isGenerating: false,
        isGeneratingMindMap: false,
        slots: makeEmptySlots(),
        activeSlotIndex: 1,
        selectedModel: 'gpt-6-luna',
        onSlotsChange: noop,
        onActiveSlotChange: noop,
        onRotationNotice: noop,
        onGenerateStudyGuide: async () => {},
        onGenerateMindMap: async () => {},
        onDrillMindMapNode: noop,
        returnContext,
        onReturnToAssessment: noop,
        sectionFocus: {
          studySetId: studySet.id,
          sectionIndex: 2,
          conceptId: 'kg_chain',
          conceptLabel: 'Aturan Rantai',
          mappingStatus: 'explicit',
          isConceptualOnly: false,
          sourceQuestionLabel: 'Soal #2 · Ujian',
          nonce: 1,
        },
      })
    );
    assert.ok(html.includes('Kembali ke Ujian'));
    assert.ok(html.includes('Timer ujian dijeda'));
    assert.ok(html.includes('Dibuka dari Soal #2 · Ujian'));
    assert.ok(html.includes('Aturan Rantai'));
  });
});

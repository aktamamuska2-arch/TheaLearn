/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { StudySet } from '../src/types';
import { compressGzip, computeSha256, decompressGzip } from '../src/utils/compression';
import {
  buildDocumentHierarchy,
  buildEvidenceBoundAuditContext,
  buildHierarchicalContextForPrompt,
} from '../src/utils/documentHierarchy';

function makeMassiveBookText(totalPages = 220): string {
  const pages: string[] = [];
  for (let p = 1; p <= totalPages; p++) {
    let body = `Materi umum halaman ${p}. `.repeat(120); // ~3,100 chars per page -> ~682,000 chars total
    if (p === 1) {
      body = `BAB 1: Pengantar Termodinamika\nHukum ke-0 termodinamika membahas kesetimbangan termal.\n${body}`;
    } else if (p === 100) {
      body = `BAB 2: Kinetika Reaksi\nPersamaan laju reaksi dan energi aktivasi Arrhenius.\n${body}`;
    } else if (p === 204) {
      body = `Pengantar sebelum bukti entropi statistik pada halaman berikutnya.\n${body}`;
    } else if (p === 205) {
      body = `BAB 3: Entropi Boltzmann dan Mekanika Statistik\nRumus fundamental S = kB * ln(W) menyatakan jumlah keadaan mikro W.\nBukti khusus halaman 205 untuk eksperimen Xylon-9.\n${body}`;
    } else if (p === 206) {
      body = `Lanjutan derivasi mikrokanonik untuk eksperimen Xylon-9 dari halaman sebelumnya.\n${body}`;
    }
    pages.push(`=== HALAMAN ${p} ===\n${body}`);
  }
  return pages.join('\n\n');
}

function makeTestStudySet(content: string): StudySet {
  return {
    id: 'set-test-hierarchy',
    title: 'Fisika Statistik Lanjut',
    promptTopic: 'Termodinamika & Entropi',
    language: 'id',
    materials: [
      {
        id: 'mat-heavy-book',
        sourceType: 'upload',
        title: 'Buku Fisika 220 Halaman.pdf',
        content,
        charCount: content.length,
        hasNativeBinary: true,
        nativePageCount: 220,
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
    likertLevel: 4,
    enabledIndicators: ['bloom_depth'],
    updatedAt: Date.now(),
  };
}

describe('compression utilities (SHA-256 & Gzip round-trip)', () => {
  it('computes deterministic SHA-256 hashes and distinguishes different inputs', async () => {
    const hashA1 = await computeSha256('Materi Kimia Organik Bab 1');
    const hashA2 = await computeSha256('Materi Kimia Organik Bab 1');
    const hashB = await computeSha256('Materi Kimia Organik Bab 2');

    assert.equal(hashA1, hashA2);
    assert.notEqual(hashA1, hashB);
    assert.ok(hashA1.length >= 16);
  });

  it('compresses and decompresses StudySet JSON payloads without data loss', async () => {
    const payload = {
      id: 'set-1',
      title: 'Kinetika & Termodinamika — Uji UTF-8 ΔH°',
      nested: Array.from({ length: 40 }, (_, i) => ({
        idx: i,
        formula: 'ΔG = ΔH - TΔS',
      })),
    };

    const compressed = await compressGzip(payload);
    assert.ok(compressed instanceof Uint8Array);
    assert.ok(compressed.byteLength > 0);

    const restored = await decompressGzip<typeof payload>(compressed);
    assert.deepEqual(restored, payload);
  });
});

describe('documentHierarchy & 6-agent deep-page retrieval', () => {
  const massiveBook = makeMassiveBookText(220);
  const studySet = makeTestStudySet(massiveBook);

  it('builds chapter outlines and parent/child blocks across 220 pages (>600k chars)', () => {
    assert.ok(massiveBook.length > 600_000);
    const hierarchy = buildDocumentHierarchy(
      'mat-heavy-book',
      'Buku Fisika 220 Halaman.pdf',
      massiveBook
    );

    assert.equal(hierarchy.docMap.totalPages, 220);
    assert.equal(hierarchy.parentBlocks.length, 220);
    assert.ok(hierarchy.docMap.outlines.length >= 3);
    assert.ok(
      hierarchy.docMap.outlines.some((ch) => ch.title.includes('Entropi Boltzmann')),
      'Harus mendeteksi Bab 3 di halaman 205'
    );
  });

  it('retrieves deep page 205 (+ neighbor page 204/206) and avoids middle truncation', () => {
    const context = buildHierarchicalContextForPrompt(studySet, {
      queryTerms: ['Rumus S = kB * ln(W)', 'eksperimen Xylon-9'],
      maxTotalChars: 24000,
      includeGlobalOutline: true,
    });

    assert.ok(context.includes('=== PETA BAB & STRUKTUR DOKUMEN GLOBAL ==='));
    assert.ok(context.includes('Hal. 205'), 'Harus mengambil halaman relevan ke-205');
    assert.ok(context.includes('eksperimen Xylon-9'));
    assert.ok(
      context.includes('Hal. 204') || context.includes('Hal. 206'),
      'Harus menyertakan halaman tetangga (page ± 1)'
    );
  });

  it('samples uniformly across the entire document when no query terms are given', () => {
    const emptyQuerySet = makeTestStudySet(massiveBook);
    emptyQuerySet.promptTopic = '';
    const context = buildHierarchicalContextForPrompt(emptyQuerySet, {
      queryTerms: [],
      maxTotalChars: 28000,
      includeGlobalOutline: true,
    });

    assert.ok(context.includes('Hal. 1'));
    assert.ok(context.includes('Hal. 220'), 'Sampel merata harus mencapai akhir buku');
  });

  it('provides evidence-bound context for Critic/Arbitrator without exposing answer keys', () => {
    const auditContext = buildEvidenceBoundAuditContext(
      studySet,
      [
        {
          question: 'Bagaimana interpretasi eksperimen Xylon-9 dalam entropi Boltzmann?',
          sourcePageNumber: 205,
          sourceExcerpt: 'Rumus fundamental S = kB * ln(W)',
          coveredChecklistLabels: ['Entropi Boltzmann'],
        },
      ],
      massiveBook,
      20000
    );

    assert.ok(auditContext.includes('Hal. 205'));
    assert.ok(auditContext.includes('eksperimen Xylon-9'));
    assert.equal(auditContext.includes('correctIndex'), false);
    assert.equal(auditContext.includes('solutionSteps'), false);
  });
});

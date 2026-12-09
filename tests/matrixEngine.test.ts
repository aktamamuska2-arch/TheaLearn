/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { QuestionItem, StudySet } from '../src/types';
import {
  addMatrices,
  applyDeterministicMatrixSpec,
  applyMatrixToPoint2D,
  composeTransforms,
  determinant,
  inverseMatrix,
  multiplyMatrices,
  scalarMultiplyMatrix,
  solveCramer,
  subtractMatrices,
  transposeMatrix,
} from '../src/utils/matrixEngine';
import {
  parseRichStudyContent,
  repairMangledLatexControlChars,
  unicodeMathToLatex,
} from '../src/utils/mathFormat';
import {
  clearTopicSearchCache,
  fetchAutonomousTopicGrounding,
} from '../src/utils/topicSearchGrounding';

function makeBaseQuestion(overrides: Partial<QuestionItem> = {}): QuestionItem {
  return {
    id: 'q-mat-test',
    questionType: 'single_choice',
    question: overrides.question ?? 'Tentukan hasil operasi matriks berikut.',
    options: overrides.options ?? ['A', 'B', 'C', 'D'],
    correctIndex: overrides.correctIndex ?? 0,
    explanationBullets: ['Penjelasan dasar'],
    glossaryTerms: [],
    difficultyLikert: 3,
    activeIndicators: ['bloom_depth'],
    ...overrides,
  };
}

function makeDummyStudySet(overrides: Partial<StudySet> = {}): StudySet {
  return {
    id: 'ss-matrix-1',
    title: 'Matriks Kelas 11 SMA',
    promptTopic: 'Operasi matriks, determinan, invers, dan transformasi linear 2D',
    language: 'id',
    subjectFocus: 'mathematics',
    materials: [],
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
    ...overrides,
  };
}

describe('Matrix Deterministic Engine (Class 11 SMA)', () => {
  it('computes addition, subtraction, scalar multiplication, transpose, and non-commutative multiplication', () => {
    const A = [
      [2, 1],
      [0, 3],
    ];
    const B = [
      [1, 4],
      [-1, 2],
    ];

    assert.deepEqual(addMatrices(A, B), [
      [3, 5],
      [-1, 5],
    ]);
    assert.deepEqual(subtractMatrices(A, B), [
      [1, -3],
      [1, 1],
    ]);
    assert.deepEqual(scalarMultiplyMatrix(3, A), [
      [6, 3],
      [0, 9],
    ]);
    assert.deepEqual(transposeMatrix([[1, 2, 3], [4, 5, 6]]), [
      [1, 4],
      [2, 5],
      [3, 6],
    ]);

    const AB = multiplyMatrices(A, B);
    const BA = multiplyMatrices(B, A);
    assert.deepEqual(AB, [
      [1, 10],
      [-3, 6],
    ]);
    assert.deepEqual(BA, [
      [2, 13],
      [-2, 5],
    ]);
    assert.notDeepEqual(AB, BA);

    assert.throws(() => multiplyMatrices([[1, 2]], [[1, 2]]), /Ordo tidak kompatibel/);
  });

  it('computes 2x2 and 3x3 Sarrus determinants and detects singular matrices', () => {
    assert.equal(determinant([[4, 7], [2, 6]]), 10);
    assert.equal(determinant([[2, 4], [1, 2]]), 0);

    const M3 = [
      [2, 1, 3],
      [0, -1, 2],
      [1, 4, 1],
    ];
    // 2(-1-8) - 1(0-2) + 3(0+1) = -18 + 2 + 3 = -13
    assert.equal(determinant(M3), -13);
  });

  it('computes exact inverses for 2x2 and 3x3 matrices satisfying A * A^-1 = I', () => {
    const A = [
      [4, 7],
      [2, 6],
    ];
    const inv = inverseMatrix(A);
    assert.equal(inv.isSingular, false);
    assert.equal(inv.determinant, 10);
    assert.ok(inv.inverse);
    assert.ok(inv.inverseLatex);
    assert.equal(inv.inverseLatex[0][0], '\\frac{3}{5}');
    assert.equal(inv.inverseLatex[0][1], '-\\frac{7}{10}');

    const prod = multiplyMatrices(A, inv.inverse);
    assert.ok(Math.abs(prod[0][0] - 1) < 1e-9);
    assert.ok(Math.abs(prod[0][1]) < 1e-9);
    assert.ok(Math.abs(prod[1][0]) < 1e-9);
    assert.ok(Math.abs(prod[1][1] - 1) < 1e-9);

    const singularInv = inverseMatrix([[2, 4], [1, 2]]);
    assert.equal(singularInv.isSingular, true);
    assert.equal(singularInv.inverse, undefined);
  });

  it('solves 2x2 and 3x3 systems using Cramer rule', () => {
    // 2x + 3y = 8; x - 2y = -3 => x = 1, y = 2
    const c2 = solveCramer([[2, 3], [1, -2]], [8, -3]);
    assert.equal(c2.isSingular, false);
    assert.equal(c2.detMain, -7);
    assert.equal(c2.vars[0].value, 1);
    assert.equal(c2.vars[1].value, 2);

    // x + y + z = 6; 2y + 5z = -4; 2x + 5y - z = 27 => x=5, y=3, z=-2
    const c3 = solveCramer(
      [
        [1, 1, 1],
        [0, 2, 5],
        [2, 5, -1],
      ],
      [6, -4, 27]
    );
    assert.equal(c3.isSingular, false);
    assert.equal(Math.round(c3.vars[0].value), 5);
    assert.equal(Math.round(c3.vars[1].value), 3);
    assert.equal(Math.round(c3.vars[2].value), -2);
  });

  it('computes 2D geometric transformations and composition order M2 * M1', () => {
    // Rotation 90 deg CCW followed by reflection across y = x
    // R90 = [[0, -1], [1, 0]], Ref(y=x) = [[0, 1], [1, 0]]
    // M = Ref * R90 = [[1, 0], [0, -1]] (reflection across x-axis)
    const M = composeTransforms([
      { type: 'rotation', angleDeg: 90 },
      { type: 'reflection', axis: 'y_eq_x' },
    ]);
    assert.deepEqual(M, [
      [1, 0],
      [0, -1],
    ]);

    const pt = applyMatrixToPoint2D(M, [3, -2], [1, 4]);
    assert.deepEqual(pt, [4, 6]);
  });

  it('applyDeterministicMatrixSpec repairs wrong AI answer keys and attaches MatrixVisualSpec', () => {
    const brokenAiQ = makeBaseQuestion({
      question: 'Diketahui $A = \\begin{pmatrix} 2 & 1 \\\\ 0 & 3 \\end{pmatrix}$ dan $B = \\begin{pmatrix} 1 & 4 \\\\ -1 & 2 \\end{pmatrix}$. Tentukan $A \\times B$.',
      options: ['Salah 1', 'Salah 2', 'Salah 3', 'Salah 4'],
      correctIndex: 0,
    });

    const repaired = applyDeterministicMatrixSpec(
      brokenAiQ,
      {
        topic: 'operation',
        operation: 'multiply',
        matrixA: [[2, 1], [0, 3]],
        matrixB: [[1, 4], [-1, 2]],
        askMetric: 'result_matrix',
      },
      3,
      4
    );

    assert.ok(repaired.matrixVisual);
    assert.equal(repaired.matrixVisual.kind, 'matrix_operation');
    assert.ok(repaired.options[repaired.correctIndex].includes('1 & 10'));
    assert.ok(repaired.options[repaired.correctIndex].includes('-3 & 6'));
    assert.equal(new Set(repaired.options).size, 4);
    assert.ok((repaired.solutionSteps?.length || 0) >= 2);

    const transformQ = applyDeterministicMatrixSpec(
      makeBaseQuestion({ question: 'Tentukan luas bayangan segitiga setelah dilatasi 2x dan shear.' }),
      {
        topic: 'transform_2d',
        transforms: [
          { type: 'dilation', kx: 2, ky: 2 },
          { type: 'shear', axis: 'x', factor: 3 },
        ],
        originalArea: 5,
        askMetric: 'transformed_area',
      },
      4,
      4
    );
    assert.equal(transformQ.matrixVisual?.kind, 'matrix_transform');
    // det(dilation 2x2) = 4, det(shear) = 1 => |det| = 4 => 4 * 5 = 20
    assert.ok(transformQ.options[transformQ.correctIndex].includes('20'));
  });
});

describe('KaTeX Matrix Format Safety', () => {
  it('preserves \\begin{pmatrix} rows and recovers mangled \\vmatrix control chars', () => {
    const mangled = 'Hitung determinan $\x0bmatrix a & b \\\\ c & d \\end{vmatrix}$.';
    const repaired = repairMangledLatexControlChars(mangled);
    assert.ok(repaired.includes('\\vmatrix'));

    const singleSlashRows = 'Matriks $A = \\begin{pmatrix} 1 & 2 \\ 3 & 4 \\end{pmatrix}$.';
    assert.match(repairMangledLatexControlChars(singleSlashRows), /1 & 2\s*\\\\\s*3 & 4/);

    const raw = 'Diketahui matriks transformasi:\n$$A = \\begin{pmatrix} 1 & -2 \\\\ 3 & 4 \\end{pmatrix}$$\n';
    const blocks = parseRichStudyContent(raw);
    const mathBlock = blocks.find((b) => b.type === 'math-group');
    assert.ok(mathBlock && mathBlock.type === 'math-group');
    assert.ok(mathBlock.equations[0].includes('\\begin{pmatrix} 1 & -2 \\\\ 3 & 4 \\end{pmatrix}'));

    const trigMat = unicodeMathToLatex('\\begin{pmatrix} cos θ & -sin θ \\\\ sin θ & cos θ \\end{pmatrix}');
    assert.ok(trigMat.includes('\\cos'));
    assert.ok(trigMat.includes('\\sin'));
    assert.ok(trigMat.includes('\\\\'));
  });

  it('upgrades 2D bracket array & semicolon matrix notation to \\begin{pmatrix} without touching citations or intervals', () => {
    const blocks = parseRichStudyContent(
      'Diberikan P = [[2, 0, 1], [4, -1, 3]] dan Q = [[2, 0, 1], [4, -1, 2]]'
    );
    const mathBlocks = blocks.filter((b) => b.type === 'math-group');
    assert.ok(mathBlocks.length >= 1);
    const allEqs = mathBlocks.flatMap((b) => b.equations).join('\n');
    assert.ok(allEqs.includes('P = \\begin{pmatrix} 2 & 0 & 1 \\\\ 4 & -1 & 3 \\end{pmatrix}'));
    assert.ok(allEqs.includes('Q = \\begin{pmatrix} 2 & 0 & 1 \\\\ 4 & -1 & 2 \\end{pmatrix}'));

    // Standalone 2D matrix & semicolon syntax
    assert.equal(
      unicodeMathToLatex('[[a_{11}, a_{12}], [a_{21}, a_{22}]]'),
      '\\begin{pmatrix} a_{11} & a_{12} \\\\ a_{21} & a_{22} \\end{pmatrix}'
    );
    assert.equal(
      unicodeMathToLatex('[1, 2; 3, 4]'),
      '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}'
    );

    // Must NOT convert intervals, citations, or blank placeholders
    assert.equal(unicodeMathToLatex('[0, 1]'), '[0, 1]');
    assert.equal(unicodeMathToLatex('[C1]'), '[C1]');
    assert.equal(unicodeMathToLatex('[ ____ ]'), '[ ____ ]');
  });

  it('wraps bare prose connectors inside math mode in \\text{...} so KaTeX does not glue words like dengan1/mdan1', () => {
    const raw = '$$A = (a_{ij}), dengan 1 \\le i \\le m dan 1 \\le j \\le n$$';
    const blocks = parseRichStudyContent(raw);
    const mathBlock = blocks.find((b) => b.type === 'math-group');
    assert.ok(mathBlock && mathBlock.type === 'math-group');
    const eq = mathBlock.equations[0];
    assert.ok(eq.includes('\\text{ dengan }'), `Expected \\text{ dengan } in: ${eq}`);
    assert.ok(eq.includes('\\text{ dan }'), `Expected \\text{ dan } in: ${eq}`);
    assert.ok(!/dengan1|mdan1/.test(eq));
  });

  it('formats matrix dimension notation and matrix variables cleanly without false-positive on English "A matrix"', () => {
    const indoBlocks = parseRichStudyContent('P memiliki 2 baris dan 3 kolom, sehingga ordonya 2 × 3.');
    const tokens = indoBlocks
      .filter((b): b is Extract<(typeof indoBlocks)[number], { type: 'paragraph' }> => b.type === 'paragraph')
      .flatMap((b) => b.tokens);
    const mathLatexes = tokens
      .filter((t): t is Extract<(typeof tokens)[number], { type: 'inline-math' }> => t.type === 'inline-math')
      .map((t) => t.latex);
    assert.ok(mathLatexes.includes('P'));
    assert.ok(mathLatexes.includes('2 \\times 3'));

    // English indefinite article "A matrix" must NOT treat "A" as a math variable
    const engBlocks = parseRichStudyContent('A matrix has 2 rows.');
    const engTokens = engBlocks
      .filter((b): b is Extract<(typeof engBlocks)[number], { type: 'paragraph' }> => b.type === 'paragraph')
      .flatMap((b) => b.tokens);
    const engMaths = engTokens.filter((t) => t.type === 'inline-math');
    assert.equal(engMaths.length, 0);
  });
});

describe('Autonomous Topic Search Grounding (Zero-Source Mode)', () => {
  it('skips search when materials already exist, caches when topic-only, and fails safely offline', async () => {
    clearTopicSearchCache();

    // 1. Skips search when materials are uploaded
    let callCount = 0;
    const mockFetch: typeof fetch = async () => {
      callCount++;
      return new Response(
        JSON.stringify({
          sources: [
            {
              sourceType: 'wikipedia',
              title: 'Matriks (matematika)',
              url: 'https://id.wikipedia.org/wiki/Matriks_(matematika)',
              excerpt: 'Dalam matematika, matriks adalah susunan bilangan berbentuk persegi panjang...',
              fullText: 'Dalam matematika, matriks adalah susunan bilangan, simbol, atau ekspresi yang disusun dalam baris dan kolom sehingga membentuk bangun persegi panjang.',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const withMaterials = makeDummyStudySet({
      materials: [
        {
          id: 'm1',
          sourceType: 'paste',
          title: 'Catatan Matriks',
          content: 'Determinan matriks 2x2 adalah ad - bc.',
          charCount: 40,
          createdAt: Date.now(),
        },
      ],
    });
    const skippedRes = await fetchAutonomousTopicGrounding(withMaterials, { fetchImpl: mockFetch });
    assert.equal(skippedRes, null);
    assert.equal(callCount, 0);

    // 2. Fetches once & serves cached result on subsequent calls when zero-source
    const topicOnly = makeDummyStudySet();
    const first = await fetchAutonomousTopicGrounding(topicOnly, { fetchImpl: mockFetch });
    assert.ok(first);
    assert.equal(first.fromCache, false);
    assert.equal(first.sources.length, 1);
    assert.ok(first.contextBlock.includes('REFERENSI SEARCH OTOMATIS'));
    assert.equal(callCount, 1);

    const second = await fetchAutonomousTopicGrounding(topicOnly, { fetchImpl: mockFetch });
    assert.ok(second);
    assert.equal(second.fromCache, true);
    assert.equal(callCount, 1);

    // 3. Fails gracefully offline without throwing
    clearTopicSearchCache();
    const failingFetch: typeof fetch = async () => {
      throw new Error('Network unreachable');
    };
    const offlineRes = await fetchAutonomousTopicGrounding(topicOnly, { fetchImpl: failingFetch });
    assert.equal(offlineRes, null);
  });
});

import {
  LikertLevel,
  MatrixOperationKind,
  MatrixVisualSpec,
  QuestionItem,
} from '../types';

export type Matrix2D = number[][];

export interface FractionValue {
  num: number;
  den: number;
}

export interface MatrixTransformStepInput {
  type: 'rotation' | 'reflection' | 'dilation' | 'shear' | 'custom';
  angleDeg?: number;
  axis?: 'x' | 'y' | 'y_eq_x' | 'y_eq_neg_x' | 'origin';
  kx?: number;
  ky?: number;
  factor?: number;
  matrix?: [[number, number], [number, number]];
}

export interface MatrixScenarioSpec {
  topic:
    | 'operation'
    | 'determinant'
    | 'inverse'
    | 'matrix_equation'
    | 'cramer'
    | 'transform_2d';
  operation?: MatrixOperationKind;
  scalar?: number;
  matrixA?: number[][];
  matrixB?: number[][];
  vectorB?: number[];
  equationForm?: 'AX=B' | 'XA=B';
  askMetric?:
    | 'result_matrix'
    | 'cell_value'
    | 'determinant'
    | 'inverse_matrix'
    | 'cramer_solution'
    | 'transformed_point'
    | 'transformed_area'
    | 'transformation_matrix';
  targetCell?: [number, number]; // 1-indexed [row, col]
  point?: [number, number];
  originalArea?: number;
  translation?: [number, number];
  transforms?: MatrixTransformStepInput[];
  polygon?: Array<{ label: string; x: number; y: number }>;
  title?: string;
}

export function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0 ? 1 : x;
}

export function simplifyFraction(num: number, den: number): FractionValue {
  if (den === 0) return { num: 0, den: 1 };
  let n = Math.round(num * 10000);
  let d = Math.round(den * 10000);
  if (d < 0) {
    n = -n;
    d = -d;
  }
  if (n === 0) return { num: 0, den: 1 };
  const g = gcdInt(n, d);
  return { num: n / g, den: d / g };
}

export function formatFractionLatex(frac: FractionValue): string {
  if (frac.num === 0) return '0';
  if (frac.den === 1) return `${frac.num}`;
  const sign = frac.num < 0 ? '-' : '';
  return `${sign}\\frac{${Math.abs(frac.num)}}{${frac.den}}`;
}

export function formatNumberClean(val: number, precision = 4): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.round(val * 10 ** precision) / 10 ** precision;
  if (Object.is(rounded, -0) || Math.abs(rounded) < 1e-9) return '0';
  if (Number.isInteger(rounded)) return `${rounded}`;
  return `${Number(rounded.toFixed(3))}`;
}

export function toExactFractionIfPossible(val: number): FractionValue | null {
  if (!Number.isFinite(val)) return null;
  if (Math.abs(val) < 1e-9) return { num: 0, den: 1 };
  if (Math.abs(val - Math.round(val)) < 1e-7) {
    return { num: Math.round(val), den: 1 };
  }
  for (let den = 2; den <= 60; den++) {
    const candidate = val * den;
    if (Math.abs(candidate - Math.round(candidate)) < 1e-6) {
      return simplifyFraction(Math.round(candidate), den);
    }
  }
  return null;
}

export function formatValueLatex(val: number): string {
  const frac = toExactFractionIfPossible(val);
  if (frac) return formatFractionLatex(frac);
  return formatNumberClean(val);
}

export function formatMatrixLatex(
  matrix: number[][],
  cellLatex?: string[][],
  env: 'pmatrix' | 'bmatrix' | 'vmatrix' = 'pmatrix'
): string {
  const rows = matrix.map((row, r) =>
    row
      .map((val, c) => (cellLatex?.[r]?.[c] ? cellLatex[r][c] : formatValueLatex(val)))
      .join(' & ')
  );
  return `\\begin{${env}} ${rows.join(' \\\\ ')} \\end{${env}}`;
}

export function formatMatrixInline(matrix: number[][], cellLatex?: string[][]): string {
  return `$${formatMatrixLatex(matrix, cellLatex, 'pmatrix')}$`;
}

export function sanitizeNumericMatrix(raw: unknown, fallbackRows = 2, fallbackCols = 2): number[][] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return Array.from({ length: fallbackRows }, (_, r) =>
      Array.from({ length: fallbackCols }, (_, c) => (r === c ? 1 : 0))
    );
  }
  const rows: number[][] = [];
  let maxCols = 0;
  for (const r of raw) {
    if (!Array.isArray(r) || r.length === 0) continue;
    const parsedRow = r.map((v) => {
      const num = Number(v);
      return Number.isFinite(num) ? num : 0;
    });
    maxCols = Math.max(maxCols, parsedRow.length);
    rows.push(parsedRow);
  }
  if (rows.length === 0 || maxCols === 0) {
    return Array.from({ length: fallbackRows }, (_, r) =>
      Array.from({ length: fallbackCols }, (_, c) => (r === c ? 1 : 0))
    );
  }
  return rows.map((r) => {
    const padded = [...r];
    while (padded.length < maxCols) padded.push(0);
    return padded.slice(0, maxCols);
  });
}

export function addMatrices(A: number[][], B: number[][]): number[][] {
  if (A.length !== B.length || A[0]?.length !== B[0]?.length) {
    throw new Error('Ordo matriks tidak sama untuk penjumlahan.');
  }
  return A.map((row, r) => row.map((v, c) => v + B[r][c]));
}

export function subtractMatrices(A: number[][], B: number[][]): number[][] {
  if (A.length !== B.length || A[0]?.length !== B[0]?.length) {
    throw new Error('Ordo matriks tidak sama untuk pengurangan.');
  }
  return A.map((row, r) => row.map((v, c) => v - B[r][c]));
}

export function scalarMultiplyMatrix(k: number, A: number[][]): number[][] {
  return A.map((row) => row.map((v) => k * v));
}

export function transposeMatrix(A: number[][]): number[][] {
  const rows = A.length;
  const cols = A[0]?.length || 0;
  if (rows === 0 || cols === 0) return [];
  return Array.from({ length: cols }, (_, c) =>
    Array.from({ length: rows }, (_, r) => A[r][c])
  );
}

export function multiplyMatrices(A: number[][], B: number[][]): number[][] {
  const rowsA = A.length;
  const colsA = A[0]?.length || 0;
  const rowsB = B.length;
  const colsB = B[0]?.length || 0;
  if (colsA !== rowsB || rowsA === 0 || colsB === 0) {
    throw new Error(`Ordo tidak kompatibel untuk perkalian (${rowsA}x${colsA} * ${rowsB}x${colsB}).`);
  }
  return Array.from({ length: rowsA }, (_, r) =>
    Array.from({ length: colsB }, (_, c) => {
      let sum = 0;
      for (let k = 0; k < colsA; k++) {
        sum += A[r][k] * B[k][c];
      }
      return Math.abs(sum) < 1e-10 ? 0 : sum;
    })
  );
}

export function determinant(A: number[][]): number {
  const n = A.length;
  if (n === 0 || A[0]?.length !== n) {
    throw new Error('Determinan hanya terdefinisi untuk matriks persegi.');
  }
  if (n === 1) return A[0][0];
  if (n === 2) {
    return A[0][0] * A[1][1] - A[0][1] * A[1][0];
  }
  if (n === 3) {
    // Sarrus rule
    const pos =
      A[0][0] * A[1][1] * A[2][2] +
      A[0][1] * A[1][2] * A[2][0] +
      A[0][2] * A[1][0] * A[2][1];
    const neg =
      A[0][2] * A[1][1] * A[2][0] +
      A[0][0] * A[1][2] * A[2][1] +
      A[0][1] * A[1][0] * A[2][2];
    return pos - neg;
  }
  let det = 0;
  for (let c = 0; c < n; c++) {
    const minor = A.slice(1).map((row) => row.filter((_, colIdx) => colIdx !== c));
    det += (c % 2 === 0 ? 1 : -1) * A[0][c] * determinant(minor);
  }
  return det;
}

export function adjugateMatrix(A: number[][]): number[][] {
  const n = A.length;
  if (n === 0 || A[0]?.length !== n) {
    throw new Error('Adjoin hanya terdefinisi untuk matriks persegi.');
  }
  if (n === 2) {
    return [
      [A[1][1], -A[0][1]],
      [-A[1][0], A[0][0]],
    ];
  }
  const cofactors = Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) => {
      const minor = A.filter((_, ri) => ri !== r).map((row) =>
        row.filter((_, ci) => ci !== c)
      );
      const sign = (r + c) % 2 === 0 ? 1 : -1;
      return sign * determinant(minor);
    })
  );
  return transposeMatrix(cofactors);
}

export function inverseMatrix(A: number[][]): {
  determinant: number;
  isSingular: boolean;
  adjugate: number[][];
  inverse?: number[][];
  inverseLatex?: string[][];
} {
  const det = determinant(A);
  const adj = adjugateMatrix(A);
  if (Math.abs(det) < 1e-9) {
    return {
      determinant: 0,
      isSingular: true,
      adjugate: adj,
    };
  }
  const inv = adj.map((row) => row.map((v) => v / det));
  const allIntegers =
    Number.isInteger(Math.round(det * 1000) / 1000) &&
    adj.every((row) => row.every((v) => Math.abs(v - Math.round(v)) < 1e-7));

  const invLatex = adj.map((row) =>
    row.map((v) => {
      if (allIntegers) {
        return formatFractionLatex(simplifyFraction(v, det));
      }
      return formatValueLatex(v / det);
    })
  );

  return {
    determinant: det,
    isSingular: false,
    adjugate: adj,
    inverse: inv,
    inverseLatex: invLatex,
  };
}

export function solveCramer(
  A: number[][],
  b: number[]
): {
  detMain: number;
  isSingular: boolean;
  vars: Array<{ variable: string; detNum: number; detMain: number; value: number; valueLatex: string }>;
} {
  const n = A.length;
  const detMain = determinant(A);
  const names = n === 2 ? ['x', 'y'] : ['x', 'y', 'z'];
  if (Math.abs(detMain) < 1e-9) {
    return {
      detMain: 0,
      isSingular: true,
      vars: [],
    };
  }
  const vars = Array.from({ length: n }, (_, col) => {
    const replaced = A.map((row, r) => row.map((val, c) => (c === col ? b[r] ?? 0 : val)));
    const detNum = determinant(replaced);
    const val = detNum / detMain;
    const isIntBoth =
      Math.abs(detMain - Math.round(detMain)) < 1e-7 &&
      Math.abs(detNum - Math.round(detNum)) < 1e-7;
    const valueLatex = isIntBoth
      ? formatFractionLatex(simplifyFraction(detNum, detMain))
      : formatValueLatex(val);
    return {
      variable: names[col] || `x_${col + 1}`,
      detNum,
      detMain,
      value: val,
      valueLatex,
    };
  });
  return { detMain, isSingular: false, vars };
}

export function buildTransformMatrixFromStep(step: MatrixTransformStepInput): [[number, number], [number, number]] {
  if (step.type === 'custom' && Array.isArray(step.matrix) && step.matrix.length === 2) {
    const m = sanitizeNumericMatrix(step.matrix, 2, 2);
    return [
      [m[0][0], m[0][1]],
      [m[1][0], m[1][1]],
    ];
  }
  if (step.type === 'rotation') {
    const deg = Number(step.angleDeg ?? 90);
    const rad = (deg * Math.PI) / 180;
    const snap = (v: number) => (Math.abs(v) < 1e-9 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-9 ? Math.sign(v) : Number(v.toFixed(4)));
    const c = snap(Math.cos(rad));
    const s = snap(Math.sin(rad));
    return [
      [c, -s === 0 ? 0 : -s],
      [s, c],
    ];
  }
  if (step.type === 'reflection') {
    switch (step.axis) {
      case 'x':
        return [
          [1, 0],
          [0, -1],
        ];
      case 'y':
        return [
          [-1, 0],
          [0, 1],
        ];
      case 'y_eq_x':
        return [
          [0, 1],
          [1, 0],
        ];
      case 'y_eq_neg_x':
        return [
          [0, -1],
          [-1, 0],
        ];
      case 'origin':
      default:
        return [
          [-1, 0],
          [0, -1],
        ];
    }
  }
  if (step.type === 'dilation') {
    const kx = Number(step.kx ?? step.factor ?? 2);
    const ky = Number(step.ky ?? kx);
    return [
      [kx, 0],
      [0, ky],
    ];
  }
  if (step.type === 'shear') {
    const k = Number(step.factor ?? 1);
    if (step.axis === 'y') {
      return [
        [1, 0],
        [k, 1],
      ];
    }
    return [
      [1, k],
      [0, 1],
    ];
  }
  return [
    [1, 0],
    [0, 1],
  ];
}

export function composeTransforms(steps: MatrixTransformStepInput[]): [[number, number], [number, number]] {
  let acc: number[][] = [
    [1, 0],
    [0, 1],
  ];
  for (const step of steps) {
    const m = buildTransformMatrixFromStep(step);
    // Applying step after acc means left-multiplying: m * acc
    acc = multiplyMatrices(m, acc);
  }
  return [
    [acc[0][0], acc[0][1]],
    [acc[1][0], acc[1][1]],
  ];
}

export function applyMatrixToPoint2D(
  M: [[number, number], [number, number]],
  point: [number, number],
  translation?: [number, number]
): [number, number] {
  const [x, y] = point;
  const [hx, hy] = translation || [0, 0];
  const nx = M[0][0] * x + M[0][1] * y + hx;
  const ny = M[1][0] * x + M[1][1] * y + hy;
  return [
    Math.abs(nx) < 1e-9 ? 0 : Number(nx.toFixed(4)),
    Math.abs(ny) < 1e-9 ? 0 : Number(ny.toFixed(4)),
  ];
}

function buildUniqueOptionsWithCorrect(
  correctOption: string,
  candidateDistractors: string[],
  desiredCount: 4 | 5
): { options: string[]; correctIndex: number } {
  const seen = new Set<string>([correctOption.trim().toLowerCase()]);
  const distractors: string[] = [];
  for (const d of candidateDistractors) {
    const clean = d.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    distractors.push(clean);
    if (distractors.length >= desiredCount - 1) break;
  }

  // Deterministic rotation of correctIndex based on string hash
  let hash = 0;
  for (let i = 0; i < correctOption.length; i++) {
    hash = (hash * 31 + correctOption.charCodeAt(i)) >>> 0;
  }
  const targetIdx = hash % desiredCount;
  const options = [...distractors.slice(0, desiredCount - 1)];
  while (options.length < desiredCount - 1) {
    options.push(`$${formatValueLatex(options.length + 7)}$`);
  }
  options.splice(targetIdx, 0, correctOption);
  return { options: options.slice(0, desiredCount), correctIndex: targetIdx };
}

function tweakMatrix(M: number[][], r: number, c: number, delta: number): number[][] {
  return M.map((row, ri) =>
    row.map((val, ci) => (ri === r && ci === c ? val + delta : val))
  );
}

/**
 * Deterministically computes & verifies matrix calculations, answer keys,
 * step-by-step LaTeX solutions, and structured MatrixVisualSpec from AI scenario parameters.
 */
export function applyDeterministicMatrixSpec(
  baseQuestion: QuestionItem,
  spec: MatrixScenarioSpec,
  _likertLevel: LikertLevel,
  desiredOptionCount: 4 | 5 = 4
): QuestionItem {
  if (!spec || !spec.topic) return baseQuestion;

  const isSingleChoice = !baseQuestion.questionType || baseQuestion.questionType === 'single_choice';
  const isShortAnswer = baseQuestion.questionType === 'short_answer';

  let verifiedCorrectText = '';
  let distractorPool: string[] = [];
  let steps: string[] = [];
  let matrixVisual: MatrixVisualSpec | undefined;
  let acceptedShortAnswers: string[] = [];

  if (spec.topic === 'operation') {
    const op = spec.operation || 'multiply';
    const A = sanitizeNumericMatrix(spec.matrixA, 2, 2);
    const B = spec.matrixB ? sanitizeNumericMatrix(spec.matrixB, A.length, A[0].length) : undefined;
    const k = Number.isFinite(Number(spec.scalar)) ? Number(spec.scalar) : 2;

    let resMat: number[][] = A;
    if (op === 'add' && B) {
      resMat = addMatrices(A, B);
      steps = [
        `Langkah 1: Pastikan kedua matriks berordo sama ($${A.length} \\times ${A[0].length}$).`,
        `Langkah 2: Jumlahkan setiap elemen seletak $C_{ij} = A_{ij} + B_{ij}$.`,
        `Langkah 3: Hasil penjumlahan matriks adalah $${formatMatrixLatex(resMat)}$.`,
      ];
      distractorPool = [
        formatMatrixInline(subtractMatrices(A, B)),
        formatMatrixInline(tweakMatrix(resMat, 0, 1, 2)),
        formatMatrixInline(tweakMatrix(resMat, 1, 0, -2)),
        formatMatrixInline(transposeMatrix(resMat)),
      ];
    } else if (op === 'subtract' && B) {
      resMat = subtractMatrices(A, B);
      steps = [
        `Langkah 1: Kurangkan setiap elemen seletak $C_{ij} = A_{ij} - B_{ij}$ (perhatikan tanda negatif).`,
        `Langkah 2: Diperoleh matriks hasil $${formatMatrixLatex(resMat)}$.`,
      ];
      distractorPool = [
        formatMatrixInline(addMatrices(A, B)),
        formatMatrixInline(subtractMatrices(B, A)),
        formatMatrixInline(tweakMatrix(resMat, 0, 0, 2)),
        formatMatrixInline(tweakMatrix(resMat, 1, 1, -2)),
      ];
    } else if (op === 'scalar_multiply') {
      resMat = scalarMultiplyMatrix(k, A);
      steps = [
        `Langkah 1: Kalikan skalar $k = ${formatValueLatex(k)}$ ke SEMUA elemen matriks $A$.`,
        `Langkah 2: Diperoleh $${formatValueLatex(k)}A = ${formatMatrixLatex(resMat)}$.`,
      ];
      const halfWrong = A.map((r, ri) => r.map((v) => (ri === 0 ? k * v : v)));
      distractorPool = [
        formatMatrixInline(halfWrong),
        formatMatrixInline(tweakMatrix(resMat, 1, 1, k)),
        formatMatrixInline(scalarMultiplyMatrix(-k, A)),
        formatMatrixInline(transposeMatrix(resMat)),
      ];
    } else if (op === 'transpose') {
      resMat = transposeMatrix(A);
      steps = [
        `Langkah 1: Tukar posisi baris ke-$i$ menjadi kolom ke-$i$ ($(A^T)_{ij} = A_{ji}$).`,
        `Langkah 2: Diperoleh $A^T = ${formatMatrixLatex(resMat)}$.`,
      ];
      distractorPool = [
        formatMatrixInline(A),
        formatMatrixInline(scalarMultiplyMatrix(-1, resMat)),
        formatMatrixInline(tweakMatrix(resMat, 0, 0, 1)),
        formatMatrixInline(tweakMatrix(resMat, 0, 1, -2)),
      ];
    } else {
      // Matrix multiplication A * B
      const matB = B || sanitizeNumericMatrix([[1, 0], [0, 1]], A[0].length, 2);
      resMat = multiplyMatrices(A, matB);
      const c11Terms = A[0].map((v, idx) => `(${formatValueLatex(v)})(${formatValueLatex(matB[idx][0])})`).join(' + ');
      steps = [
        `Langkah 1: Cek kecocokan ordo: $A$ ($${A.length}\\times${A[0].length}$) $\\times$ $B$ ($${matB.length}\\times${matB[0].length}$) menghasilkan matriks $${resMat.length}\\times${resMat[0].length}$.`,
        `Langkah 2: Kalikan baris matriks $A$ dengan kolom matriks $B$, misalnya entri $(1,1) = ${c11Terms} = ${formatValueLatex(resMat[0][0])}$.`,
        `Langkah 3: Hasil perkalian lengkap adalah $${formatMatrixLatex(resMat)}$.`,
      ];
      const canReverse = matB[0]?.length === A.length;
      const revWrong = canReverse ? multiplyMatrices(matB, A) : transposeMatrix(resMat);
      distractorPool = [
        formatMatrixInline(revWrong),
        formatMatrixInline(tweakMatrix(resMat, 0, 1, 2)),
        formatMatrixInline(tweakMatrix(resMat, 1, 0, -2)),
        formatMatrixInline(scalarMultiplyMatrix(-1, resMat)),
      ];
    }

    if (spec.askMetric === 'cell_value' && Array.isArray(spec.targetCell)) {
      const tr = Math.max(0, Math.min(resMat.length - 1, Math.round(spec.targetCell[0]) - 1));
      const tc = Math.max(0, Math.min((resMat[0]?.length || 1) - 1, Math.round(spec.targetCell[1]) - 1));
      const val = resMat[tr][tc];
      verifiedCorrectText = `$${formatValueLatex(val)}$`;
      acceptedShortAnswers = [formatNumberClean(val), formatValueLatex(val)];
      distractorPool = [
        `$${formatValueLatex(-val)}$`,
        `$${formatValueLatex(val + 2)}$`,
        `$${formatValueLatex(val - 3)}$`,
        `$${formatValueLatex(val + 4)}$`,
      ];
    } else {
      verifiedCorrectText = formatMatrixInline(resMat);
    }

    matrixVisual = {
      kind: 'matrix_operation',
      operation: op,
      title: spec.title || baseQuestion.question.slice(0, 68),
      scalar: op === 'scalar_multiply' ? k : undefined,
      matrixA: A,
      matrixB: op === 'transpose' || op === 'scalar_multiply' ? undefined : B,
      labelA: 'A',
      labelB: 'B',
      resultMatrix: resMat,
      note:
        op === 'multiply'
          ? 'Klik atau arahkan kursor ke sel hasil untuk melacak baris A × kolom B.'
          : undefined,
    };
  } else if (spec.topic === 'determinant') {
    const A = sanitizeNumericMatrix(spec.matrixA, 2, 2);
    const det = determinant(A);
    verifiedCorrectText = `$${formatValueLatex(det)}$`;
    acceptedShortAnswers = [formatNumberClean(det), formatValueLatex(det)];

    if (A.length === 2) {
      const mainDiag = A[0][0] * A[1][1];
      const offDiag = A[0][1] * A[1][0];
      steps = [
        `Langkah 1: Gunakan rumus determinan $2\\times 2$: $\\det(A) = ad - bc$.`,
        `Langkah 2: Hitung diagonal utama $ad = (${formatValueLatex(A[0][0])})(${formatValueLatex(A[1][1])}) = ${formatValueLatex(mainDiag)}$ dan diagonal sekunder $bc = (${formatValueLatex(A[0][1])})(${formatValueLatex(A[1][0])}) = ${formatValueLatex(offDiag)}$.`,
        `Langkah 3: $\\det(A) = ${formatValueLatex(mainDiag)} - (${formatValueLatex(offDiag)}) = ${formatValueLatex(det)}$.`,
      ];
      distractorPool = [
        `$${formatValueLatex(mainDiag + offDiag)}$`, // classic sign error ad + bc
        `$${formatValueLatex(offDiag - mainDiag)}$`, // reversed bc - ad
        `$${formatValueLatex(det + 2)}$`,
        `$${formatValueLatex(-det)}$`,
      ];
    } else {
      steps = [
        `Langkah 1: Terapkan aturan Sarrus atau ekspansi kofaktor untuk matriks $3\\times 3$.`,
        `Langkah 2: Jumlahkan hasil kali 3 diagonal utama dikurangi 3 diagonal sekunder.`,
        `Langkah 3: Diperoleh $\\det(A) = ${formatValueLatex(det)}$.`,
      ];
      distractorPool = [
        `$${formatValueLatex(-det)}$`,
        `$${formatValueLatex(det + 4)}$`,
        `$${formatValueLatex(det - 4)}$`,
        `$${formatValueLatex(det + 6)}$`,
      ];
    }

    matrixVisual = {
      kind: 'matrix_operation',
      operation: 'determinant',
      title: spec.title || 'Determinan Matriks',
      matrixA: A,
      labelA: 'A',
      scalarResult: det,
      scalarResultLatex: formatValueLatex(det),
      isSingular: Math.abs(det) < 1e-9,
    };
  } else if (spec.topic === 'inverse') {
    const A = sanitizeNumericMatrix(spec.matrixA, 2, 2);
    const invRes = inverseMatrix(A);
    if (invRes.isSingular || !invRes.inverse || !invRes.inverseLatex) {
      verifiedCorrectText = 'Matriks singular (tidak memiliki invers karena $\\det(A) = 0$)';
      steps = [
        `Langkah 1: Hitung determinan $\\det(A) = 0$.`,
        `Langkah 2: Karena $\\det(A) = 0$, matriks $A$ adalah ==matriks singular== sehingga $A^{-1}$ tidak terdefinisi.`,
      ];
    } else {
      verifiedCorrectText = formatMatrixInline(invRes.inverse, invRes.inverseLatex);
      steps = [
        `Langkah 1: Hitung determinan: $\\det(A) = ${formatValueLatex(invRes.determinant)} \\neq 0$ (matriks non-singular).`,
        `Langkah 2: Susun matriks adjoin: $\\text{adj}(A) = ${formatMatrixLatex(invRes.adjugate)}$.`,
        `Langkah 3: Hitung $A^{-1} = \\frac{1}{\\det(A)} \\text{adj}(A) = ${formatMatrixLatex(invRes.inverse, invRes.inverseLatex)}$.`,
      ];

      // Misconceptions: forgot 1/det, forgot sign negation on off-diagonal, or wrong 1/-det
      const forgotDet = invRes.adjugate;
      const wrongAdjointNoNeg =
        A.length === 2
          ? [
              [A[1][1] / invRes.determinant, A[0][1] / invRes.determinant],
              [A[1][0] / invRes.determinant, A[0][0] / invRes.determinant],
            ]
          : scalarMultiplyMatrix(-1, invRes.inverse);
      const wrongAdjointNoSwap =
        A.length === 2
          ? [
              [A[0][0] / invRes.determinant, -A[0][1] / invRes.determinant],
              [-A[1][0] / invRes.determinant, A[1][1] / invRes.determinant],
            ]
          : tweakMatrix(invRes.inverse, 0, 0, 1);

      distractorPool = [
        formatMatrixInline(forgotDet),
        formatMatrixInline(wrongAdjointNoNeg),
        formatMatrixInline(wrongAdjointNoSwap),
        formatMatrixInline(scalarMultiplyMatrix(-1, invRes.inverse)),
      ];
    }

    matrixVisual = {
      kind: 'matrix_operation',
      operation: 'inverse',
      title: spec.title || 'Invers Matriks',
      matrixA: A,
      labelA: 'A',
      labelResult: 'A⁻¹',
      resultMatrix: invRes.inverse,
      resultMatrixLatex: invRes.inverseLatex,
      scalarResult: invRes.determinant,
      scalarResultLatex: formatValueLatex(invRes.determinant),
      isSingular: invRes.isSingular,
    };
  } else if (spec.topic === 'matrix_equation') {
    const A = sanitizeNumericMatrix(spec.matrixA, 2, 2);
    const B = sanitizeNumericMatrix(spec.matrixB, A.length, A.length);
    const form = spec.equationForm || 'AX=B';
    const invRes = inverseMatrix(A);
    if (!invRes.isSingular && invRes.inverse) {
      const X = form === 'AX=B' ? multiplyMatrices(invRes.inverse, B) : multiplyMatrices(B, invRes.inverse);
      const xLatex = X.map((r) => r.map((v) => formatValueLatex(v)));
      verifiedCorrectText = formatMatrixInline(X, xLatex);
      steps = [
        `Langkah 1: Dari persamaan $${form}$, posisi matriks $A$ berada di ${
          form === 'AX=B' ? 'sebelah kiri $X$, sehingga $X = A^{-1}B$' : 'sebelah kanan $X$, sehingga $X = BA^{-1}$'
        }.`,
        `Langkah 2: Hitung $\\det(A) = ${formatValueLatex(invRes.determinant)}$ dan $A^{-1} = ${formatMatrixLatex(invRes.inverse, invRes.inverseLatex)}$.`,
        `Langkah 3: Kalikan sesuai urutan: $X = ${formatMatrixLatex(X, xLatex)}$.`,
      ];
      // Classic trap: multiplying in reversed order!
      const reversedX = form === 'AX=B' ? multiplyMatrices(B, invRes.inverse) : multiplyMatrices(invRes.inverse, B);
      const directAB = multiplyMatrices(A, B);
      distractorPool = [
        formatMatrixInline(reversedX),
        formatMatrixInline(directAB),
        formatMatrixInline(tweakMatrix(X, 0, 1, 2)),
        formatMatrixInline(scalarMultiplyMatrix(-1, X)),
      ];
      matrixVisual = {
        kind: 'matrix_operation',
        operation: 'multiply',
        title: spec.title || `Persamaan Matriks ${form}`,
        matrixA: form === 'AX=B' ? invRes.inverse : B,
        matrixB: form === 'AX=B' ? B : invRes.inverse,
        labelA: form === 'AX=B' ? 'A⁻¹' : 'B',
        labelB: form === 'AX=B' ? 'B' : 'A⁻¹',
        labelResult: 'X',
        resultMatrix: X,
        resultMatrixLatex: xLatex,
      };
    }
  } else if (spec.topic === 'cramer') {
    const A = sanitizeNumericMatrix(spec.matrixA, 2, 2);
    const b = Array.isArray(spec.vectorB)
      ? spec.vectorB.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0))
      : A.map((_, idx) => idx + 1);
    const cramer = solveCramer(A, b);
    if (!cramer.isSingular && cramer.vars.length > 0) {
      verifiedCorrectText = cramer.vars.map((v) => `$${v.variable} = ${v.valueLatex}$`).join(', ');
      acceptedShortAnswers = cramer.vars.map((v) => v.valueLatex);
      steps = [
        `Langkah 1: Bentuk matriks koefisien $A = ${formatMatrixLatex(A)}$ dengan $D = \\det(A) = ${formatValueLatex(cramer.detMain)}$.`,
        ...cramer.vars.map(
          (v, idx) =>
            `Langkah ${idx + 2}: Ganti kolom ke-${idx + 1} dengan vektor konstanta $B$ sehingga $D_${v.variable} = ${formatValueLatex(v.detNum)}$ dan $${v.variable} = \\frac{${formatValueLatex(v.detNum)}}{${formatValueLatex(cramer.detMain)}} = ${v.valueLatex}$.`
        ),
      ];
      const v0 = cramer.vars[0];
      const v1 = cramer.vars[1];
      distractorPool = [
        v1
          ? `$x = ${v1.valueLatex}$, $y = ${v0.valueLatex}$`
          : `$${v0.variable} = ${formatValueLatex(-v0.value)}$`,
        cramer.vars.map((v) => `$${v.variable} = ${formatValueLatex(-v.value)}$`).join(', '),
        cramer.vars.map((v) => `$${v.variable} = ${formatValueLatex(v.value + 1)}$`).join(', '),
        cramer.vars.map((v) => `$${v.variable} = ${formatValueLatex(v.value - 2)}$`).join(', '),
      ];
      matrixVisual = {
        kind: 'matrix_operation',
        operation: A.length >= 3 ? 'cramer_3x3' : 'cramer_2x2',
        title: spec.title || 'Sistem Persamaan Linear (Aturan Cramer)',
        matrixA: A,
        labelA: 'A',
        vectorB: b,
        scalarResult: cramer.detMain,
        scalarResultLatex: formatValueLatex(cramer.detMain),
        cramerValues: cramer.vars.map((v) => ({
          variable: v.variable,
          detNum: v.detNum,
          detMain: v.detMain,
          valueLatex: v.valueLatex,
        })),
      };
    }
  } else if (spec.topic === 'transform_2d') {
    const transformSteps =
      Array.isArray(spec.transforms) && spec.transforms.length > 0
        ? spec.transforms
        : [{ type: 'custom' as const, matrix: (sanitizeNumericMatrix(spec.matrixA, 2, 2) as [[number, number], [number, number]]) }];
    const M = composeTransforms(transformSteps);
    const det = determinant(M);
    const translation = spec.translation;

    if (spec.askMetric === 'transformed_area') {
      const origArea = Number.isFinite(Number(spec.originalArea)) ? Math.abs(Number(spec.originalArea)) : 1;
      const newArea = Math.abs(det) * origArea;
      verifiedCorrectText = `$${formatValueLatex(newArea)}$ satuan luas`;
      acceptedShortAnswers = [formatNumberClean(newArea), formatValueLatex(newArea)];
      steps = [
        `Langkah 1: Hitung matriks transformasi total $M = ${formatMatrixLatex(M)}$.`,
        `Langkah 2: Hitung determinan $\\det(M) = ${formatValueLatex(det)}$, sehingga faktor skala luas $= |\\det(M)| = ${formatValueLatex(Math.abs(det))}$.`,
        `Langkah 3: Luas bayangan $= |\\det(M)| \\times \\text{Luas awal} = ${formatValueLatex(Math.abs(det))} \\times ${formatValueLatex(origArea)} = ${formatValueLatex(newArea)}$.`,
      ];
      distractorPool = [
        `$${formatValueLatex(origArea + Math.abs(det))}$ satuan luas`,
        `$${formatValueLatex(origArea * Math.max(1, Math.abs(M[0][0] + M[1][1])))}$ satuan luas`,
        `$${formatValueLatex(newArea + 2)}$ satuan luas`,
        `$${formatValueLatex(Math.abs(newArea / 2))}$ satuan luas`,
      ];
    } else if (spec.askMetric === 'transformation_matrix') {
      verifiedCorrectText = formatMatrixInline(M);
      steps = [
        `Langkah 1: Tentukan matriks transformasi masing-masing tahapan.`,
        transformSteps.length > 1
          ? `Langkah 2: Karena komposisi $T_2 \\circ T_1$ bekerja dari kanan ke kiri, kalikan $M = M_2 \\cdot M_1 = ${formatMatrixLatex(M)}$.`
          : `Langkah 2: Matriks transformasi standar adalah $M = ${formatMatrixLatex(M)}$.`,
      ];
      const reversedWrong =
        transformSteps.length >= 2
          ? composeTransforms([...transformSteps].reverse())
          : transposeMatrix(M);
      distractorPool = [
        formatMatrixInline(reversedWrong),
        formatMatrixInline(scalarMultiplyMatrix(-1, M)),
        formatMatrixInline(tweakMatrix(M, 0, 1, 1)),
        formatMatrixInline(tweakMatrix(M, 1, 0, -1)),
      ];
    } else {
      // transformed_point (default)
      const pt: [number, number] = Array.isArray(spec.point)
        ? [Number(spec.point[0]) || 0, Number(spec.point[1]) || 0]
        : [2, 1];
      const resPt = applyMatrixToPoint2D(M, pt, translation);
      verifiedCorrectText = `$(${formatValueLatex(resPt[0])},\\ ${formatValueLatex(resPt[1])})$`;
      acceptedShortAnswers = [`(${formatNumberClean(resPt[0])}, ${formatNumberClean(resPt[1])})`, `${formatNumberClean(resPt[0])},${formatNumberClean(resPt[1])}`];
      steps = [
        `Langkah 1: Bentuk matriks transformasi $M = ${formatMatrixLatex(M)}$${
          transformSteps.length > 1 ? ' (urutan komposisi $M_2 \\cdot M_1$ dari kanan ke kiri)' : ''
        }.`,
        `Langkah 2: Kalikan dengan vektor kolom titik $(${formatValueLatex(pt[0])}, ${formatValueLatex(pt[1])})^T$${
          translation ? ` lalu tambahkan translasi $(${formatValueLatex(translation[0])}, ${formatValueLatex(translation[1])})^T$` : ''
        }.`,
        `Langkah 3: Diperoleh koordinat bayangan $(x', y') = (${formatValueLatex(resPt[0])}, ${formatValueLatex(resPt[1])})$.`,
      ];

      const swappedPt = `$(${formatValueLatex(resPt[1])},\\ ${formatValueLatex(resPt[0])})$`;
      const negXPt = `$(${formatValueLatex(-resPt[0])},\\ ${formatValueLatex(resPt[1])})$`;
      const negYPt = `$(${formatValueLatex(resPt[0])},\\ ${formatValueLatex(-resPt[1])})$`;
      const wrongOrderPt =
        transformSteps.length >= 2
          ? applyMatrixToPoint2D(composeTransforms([...transformSteps].reverse()), pt, translation)
          : [resPt[0] + 1, resPt[1] - 1];
      distractorPool = [
        swappedPt,
        `$(${formatValueLatex(wrongOrderPt[0])},\\ ${formatValueLatex(wrongOrderPt[1])})$`,
        negXPt,
        negYPt,
      ];
    }

    matrixVisual = {
      kind: 'matrix_transform',
      title: spec.title || 'Transformasi Geometri 2D',
      matrix: M,
      translation,
      polygon:
        spec.polygon && spec.polygon.length >= 2
          ? spec.polygon
          : spec.point
          ? [
              { label: 'O', x: 0, y: 0 },
              { label: 'P', x: spec.point[0], y: spec.point[1] },
            ]
          : undefined,
      determinant: det,
      hideAnswerReadout: true,
    };
  }

  let updatedOptions = baseQuestion.options;
  let updatedCorrectIndex = baseQuestion.correctIndex;
  let updatedShortAnswer = baseQuestion.shortAnswerConfig;

  if (verifiedCorrectText) {
    if (isSingleChoice) {
      const rebuilt = buildUniqueOptionsWithCorrect(
        verifiedCorrectText,
        distractorPool,
        desiredOptionCount
      );
      updatedOptions = rebuilt.options;
      updatedCorrectIndex = rebuilt.correctIndex;
    } else if (isShortAnswer && acceptedShortAnswers.length > 0 && updatedShortAnswer) {
      updatedShortAnswer = {
        ...updatedShortAnswer,
        acceptedAnswers: Array.from(
          new Set([...acceptedShortAnswers, ...updatedShortAnswer.acceptedAnswers])
        ),
      };
    }
  }

  return {
    ...baseQuestion,
    options: updatedOptions,
    correctIndex: updatedCorrectIndex,
    shortAnswerConfig: updatedShortAnswer,
    solutionSteps: steps.length > 0 ? steps : baseQuestion.solutionSteps,
    matrixVisual: matrixVisual || baseQuestion.matrixVisual,
    verificationDerivation: verifiedCorrectText
      ? `[Matrix Engine Verified] Kunci tepat: ${verifiedCorrectText}`
      : baseQuestion.verificationDerivation,
  };
}

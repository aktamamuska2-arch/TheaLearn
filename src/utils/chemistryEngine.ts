import {
  ChemistryTopicKind,
  ChemistryVisualSpec,
  LikertLevel,
  ProceduralStepItem,
  QuestionItem,
  ScientificGraphSpec,
} from '../types';

export interface ElementInfo {
  z: number;
  symbol: string;
  nameId: string;
  valence: number;
  config: string;
  electronegativity: number;
  defaultAr: number;
}

export const PERIODIC_ELEMENTS: Record<number, ElementInfo> = {
  1: { z: 1, symbol: 'H', nameId: 'Hidrogen', valence: 1, config: '1s¹', electronegativity: 2.2, defaultAr: 1 },
  2: { z: 2, symbol: 'He', nameId: 'Helium', valence: 2, config: '1s²', electronegativity: 0, defaultAr: 4 },
  3: { z: 3, symbol: 'Li', nameId: 'Litium', valence: 1, config: '[He] 2s¹', electronegativity: 0.98, defaultAr: 7 },
  4: { z: 4, symbol: 'Be', nameId: 'Berilium', valence: 2, config: '[He] 2s²', electronegativity: 1.57, defaultAr: 9 },
  5: { z: 5, symbol: 'B', nameId: 'Boron', valence: 3, config: '[He] 2s² 2p¹', electronegativity: 2.04, defaultAr: 11 },
  6: { z: 6, symbol: 'C', nameId: 'Karbon', valence: 4, config: '[He] 2s² 2p²', electronegativity: 2.55, defaultAr: 12 },
  7: { z: 7, symbol: 'N', nameId: 'Nitrogen', valence: 5, config: '[He] 2s² 2p³', electronegativity: 3.04, defaultAr: 14 },
  8: { z: 8, symbol: 'O', nameId: 'Oksigen', valence: 6, config: '[He] 2s² 2p⁴', electronegativity: 3.44, defaultAr: 16 },
  9: { z: 9, symbol: 'F', nameId: 'Fluorin', valence: 7, config: '[He] 2s² 2p⁵', electronegativity: 3.98, defaultAr: 19 },
  10: { z: 10, symbol: 'Ne', nameId: 'Neon', valence: 8, config: '[He] 2s² 2p⁶', electronegativity: 0, defaultAr: 20 },
  11: { z: 11, symbol: 'Na', nameId: 'Natrium', valence: 1, config: '[Ne] 3s¹', electronegativity: 0.93, defaultAr: 23 },
  12: { z: 12, symbol: 'Mg', nameId: 'Magnesium', valence: 2, config: '[Ne] 3s²', electronegativity: 1.31, defaultAr: 24 },
  13: { z: 13, symbol: 'Al', nameId: 'Aluminium', valence: 3, config: '[Ne] 3s² 3p¹', electronegativity: 1.61, defaultAr: 27 },
  14: { z: 14, symbol: 'Si', nameId: 'Silikon', valence: 4, config: '[Ne] 3s² 3p²', electronegativity: 1.9, defaultAr: 28 },
  15: { z: 15, symbol: 'P', nameId: 'Fosfor', valence: 5, config: '[Ne] 3s² 3p³', electronegativity: 2.19, defaultAr: 31 },
  16: { z: 16, symbol: 'S', nameId: 'Belerang', valence: 6, config: '[Ne] 3s² 3p⁴', electronegativity: 2.58, defaultAr: 32 },
  17: { z: 17, symbol: 'Cl', nameId: 'Klorin', valence: 7, config: '[Ne] 3s² 3p⁵', electronegativity: 3.16, defaultAr: 35.5 },
  18: { z: 18, symbol: 'Ar', nameId: 'Argon', valence: 8, config: '[Ne] 3s² 3p⁶', electronegativity: 0, defaultAr: 40 },
  19: { z: 19, symbol: 'K', nameId: 'Kalium', valence: 1, config: '[Ar] 4s¹', electronegativity: 0.82, defaultAr: 39 },
  20: { z: 20, symbol: 'Ca', nameId: 'Kalsium', valence: 2, config: '[Ar] 4s²', electronegativity: 1.0, defaultAr: 40 },
  26: { z: 26, symbol: 'Fe', nameId: 'Besi', valence: 2, config: '[Ar] 3d⁶ 4s²', electronegativity: 1.83, defaultAr: 56 },
  29: { z: 29, symbol: 'Cu', nameId: 'Tembaga', valence: 1, config: '[Ar] 3d¹⁰ 4s¹', electronegativity: 1.9, defaultAr: 63.5 },
  30: { z: 30, symbol: 'Zn', nameId: 'Seng', valence: 2, config: '[Ar] 3d¹⁰ 4s²', electronegativity: 1.65, defaultAr: 65 },
  31: { z: 31, symbol: 'Ga', nameId: 'Galium', valence: 3, config: '[Ar] 3d¹⁰ 4s² 4p¹', electronegativity: 1.81, defaultAr: 70 },
  32: { z: 32, symbol: 'Ge', nameId: 'Germanium', valence: 4, config: '[Ar] 3d¹⁰ 4s² 4p²', electronegativity: 2.01, defaultAr: 73 },
  33: { z: 33, symbol: 'As', nameId: 'Arsen', valence: 5, config: '[Ar] 3d¹⁰ 4s² 4p³', electronegativity: 2.18, defaultAr: 75 },
  34: { z: 34, symbol: 'Se', nameId: 'Selenium', valence: 6, config: '[Ar] 3d¹⁰ 4s² 4p⁴', electronegativity: 2.55, defaultAr: 79 },
  35: { z: 35, symbol: 'Br', nameId: 'Bromin', valence: 7, config: '[Ar] 3d¹⁰ 4s² 4p⁵', electronegativity: 2.96, defaultAr: 80 },
  36: { z: 36, symbol: 'Kr', nameId: 'Kripton', valence: 8, config: '[Ar] 3d¹⁰ 4s² 4p⁶', electronegativity: 3.0, defaultAr: 84 },
  47: { z: 47, symbol: 'Ag', nameId: 'Perak', valence: 1, config: '[Kr] 4d¹⁰ 5s¹', electronegativity: 1.93, defaultAr: 108 },
  50: { z: 50, symbol: 'Sn', nameId: 'Timah', valence: 4, config: '[Kr] 4d¹⁰ 5s² 5p²', electronegativity: 1.96, defaultAr: 119 },
  51: { z: 51, symbol: 'Sb', nameId: 'Antimon', valence: 5, config: '[Kr] 4d¹⁰ 5s² 5p³', electronegativity: 2.05, defaultAr: 122 },
  52: { z: 52, symbol: 'Te', nameId: 'Telurium', valence: 6, config: '[Kr] 4d¹⁰ 5s² 5p⁴', electronegativity: 2.1, defaultAr: 128 },
  53: { z: 53, symbol: 'I', nameId: 'Iodin', valence: 7, config: '[Kr] 4d¹⁰ 5s² 5p⁵', electronegativity: 2.66, defaultAr: 127 },
  54: { z: 54, symbol: 'Xe', nameId: 'Xenon', valence: 8, config: '[Kr] 4d¹⁰ 5s² 5p⁶', electronegativity: 2.6, defaultAr: 131 },
};

const ELEMENT_BY_SYMBOL: Record<string, ElementInfo> = Object.fromEntries(
  Object.values(PERIODIC_ELEMENTS).map((el) => [el.symbol, el])
);

export function getElementBySymbolOrZ(symbolOrZ: string | number): ElementInfo | undefined {
  if (typeof symbolOrZ === 'number') return PERIODIC_ELEMENTS[symbolOrZ];
  const trimmed = String(symbolOrZ).trim();
  if (/^\d+$/.test(trimmed)) return PERIODIC_ELEMENTS[Number(trimmed)];
  return ELEMENT_BY_SYMBOL[trimmed];
}

// =========================================================================
// BAB 1: VSEPR, HIBRIDISASI, KEPOLARAN, GAYA ANTARMOLEKUL
// =========================================================================

export interface VseprRuleEntry {
  axe: string;
  bondPairs: number;
  lonePairs: number;
  geometryName: string;
  geometryNameEn: string;
  hybridization: string;
  bondAngle: string;
  symmetricNonpolar: boolean;
}

export const VSEPR_LOOKUP: Record<string, VseprRuleEntry> = {
  AX2: {
    axe: 'AX₂',
    bondPairs: 2,
    lonePairs: 0,
    geometryName: 'Linear',
    geometryNameEn: 'Linear',
    hybridization: 'sp',
    bondAngle: '180°',
    symmetricNonpolar: true,
  },
  AX3: {
    axe: 'AX₃',
    bondPairs: 3,
    lonePairs: 0,
    geometryName: 'Trigonal Planar (Segitiga Datar)',
    geometryNameEn: 'Trigonal Planar',
    hybridization: 'sp²',
    bondAngle: '120°',
    symmetricNonpolar: true,
  },
  AX2E: {
    axe: 'AX₂E',
    bondPairs: 2,
    lonePairs: 1,
    geometryName: 'Bengkok (Huruf V)',
    geometryNameEn: 'Bent',
    hybridization: 'sp²',
    bondAngle: '<120° (~117°)',
    symmetricNonpolar: false,
  },
  AX4: {
    axe: 'AX₄',
    bondPairs: 4,
    lonePairs: 0,
    geometryName: 'Tetrahedral',
    geometryNameEn: 'Tetrahedral',
    hybridization: 'sp³',
    bondAngle: '109.5°',
    symmetricNonpolar: true,
  },
  AX3E: {
    axe: 'AX₃E',
    bondPairs: 3,
    lonePairs: 1,
    geometryName: 'Piramida Trigonal',
    geometryNameEn: 'Trigonal Pyramidal',
    hybridization: 'sp³',
    bondAngle: '~107°',
    symmetricNonpolar: false,
  },
  AX2E2: {
    axe: 'AX₂E₂',
    bondPairs: 2,
    lonePairs: 2,
    geometryName: 'Bengkok (Huruf V / Planar V)',
    geometryNameEn: 'Bent',
    hybridization: 'sp³',
    bondAngle: '~104.5°',
    symmetricNonpolar: false,
  },
  AX5: {
    axe: 'AX₅',
    bondPairs: 5,
    lonePairs: 0,
    geometryName: 'Bipiramida Trigonal',
    geometryNameEn: 'Trigonal Bipyramidal',
    hybridization: 'sp³d',
    bondAngle: '90° & 120°',
    symmetricNonpolar: true,
  },
  AX4E: {
    axe: 'AX₄E',
    bondPairs: 4,
    lonePairs: 1,
    geometryName: 'Jungkat-jungkit (Tetrahedral Terdistorsi)',
    geometryNameEn: 'Seesaw',
    hybridization: 'sp³d',
    bondAngle: '<90° & <120°',
    symmetricNonpolar: false,
  },
  AX3E2: {
    axe: 'AX₃E₂',
    bondPairs: 3,
    lonePairs: 2,
    geometryName: 'Bentuk T (T-Shaped)',
    geometryNameEn: 'T-Shaped',
    hybridization: 'sp³d',
    bondAngle: '<90°',
    symmetricNonpolar: false,
  },
  AX2E3: {
    axe: 'AX₂E₃',
    bondPairs: 2,
    lonePairs: 3,
    geometryName: 'Linear',
    geometryNameEn: 'Linear',
    hybridization: 'sp³d',
    bondAngle: '180°',
    symmetricNonpolar: true,
  },
  AX6: {
    axe: 'AX₆',
    bondPairs: 6,
    lonePairs: 0,
    geometryName: 'Oktahedral',
    geometryNameEn: 'Octahedral',
    hybridization: 'sp³d²',
    bondAngle: '90°',
    symmetricNonpolar: true,
  },
  AX5E: {
    axe: 'AX₅E',
    bondPairs: 5,
    lonePairs: 1,
    geometryName: 'Piramida Segiempat',
    geometryNameEn: 'Square Pyramidal',
    hybridization: 'sp³d²',
    bondAngle: '<90°',
    symmetricNonpolar: false,
  },
  AX4E2: {
    axe: 'AX₄E₂',
    bondPairs: 4,
    lonePairs: 2,
    geometryName: 'Segiempat Planar',
    geometryNameEn: 'Square Planar',
    hybridization: 'sp³d²',
    bondAngle: '90°',
    symmetricNonpolar: true,
  },
};

export interface VseprSolution {
  formula: string;
  central: ElementInfo;
  outer: ElementInfo;
  bondPairs: number;
  lonePairs: number;
  axeKey: string;
  rule: VseprRuleEntry;
  polarity: 'Polar' | 'Nonpolar';
  dominantImf: 'Ikatan Hidrogen' | 'Gaya Dipol-Dipol' | 'Gaya Dispersi London';
  visualSpec: Extract<ChemistryVisualSpec, { kind: 'vsepr' }>;
  stepsId: string[];
}

export function determineIntermolecularForce(params: {
  centralSymbol: string;
  outerSymbol: string;
  polarity: 'Polar' | 'Nonpolar';
  hasDirectHOnNOF?: boolean;
}): 'Ikatan Hidrogen' | 'Gaya Dipol-Dipol' | 'Gaya Dispersi London' {
  const { centralSymbol, outerSymbol, polarity, hasDirectHOnNOF } = params;
  const hOnNOF =
    Boolean(hasDirectHOnNOF) ||
    ((centralSymbol === 'N' || centralSymbol === 'O' || centralSymbol === 'F') &&
      outerSymbol === 'H') ||
    ((outerSymbol === 'N' || outerSymbol === 'O' || outerSymbol === 'F') &&
      centralSymbol === 'H');

  if (hOnNOF) return 'Ikatan Hidrogen';
  if (polarity === 'Polar') return 'Gaya Dipol-Dipol';
  return 'Gaya Dispersi London';
}

export function solveVseprRuleEngine(params: {
  centralZOrSymbol: number | string;
  outerZOrSymbol: number | string;
  outerCount: number;
  bondOrderPerOuter?: number; // 1 for single (H, F, Cl), 2 for O/S
  charge?: number; // e.g. +1 for NH4+, -1 for NO3-
  formula?: string;
  asymmetricOuterAtoms?: boolean;
  hasDirectHOnNOF?: boolean;
}): VseprSolution {
  const central = getElementBySymbolOrZ(params.centralZOrSymbol) || PERIODIC_ELEMENTS[6];
  const outer = getElementBySymbolOrZ(params.outerZOrSymbol) || PERIODIC_ELEMENTS[1];
  const outerCount = Math.max(1, Math.round(params.outerCount));

  // Determine typical bond order used by each outer ligand (O=2, N=3 when single-central binary, halogens/H=1)
  const inferredBondOrder =
    params.bondOrderPerOuter ??
    (outer.symbol === 'O' || outer.symbol === 'S' ? 2 : 1);

  const charge = params.charge ?? 0;
  const effectiveValence = central.valence - charge;
  const electronsUsedInBonds = outerCount * inferredBondOrder;
  const remainingElectrons = Math.max(0, effectiveValence - electronsUsedInBonds);
  const lonePairs = Math.floor(remainingElectrons / 2);
  const bondPairs = outerCount;

  const axeKey = lonePairs > 0 ? `AX${bondPairs}E${lonePairs > 1 ? lonePairs : ''}` : `AX${bondPairs}`;
  const rule = VSEPR_LOOKUP[axeKey] || VSEPR_LOOKUP.AX4;

  const isDiAtomicSame = outerCount === 1 && central.symbol === outer.symbol;
  const polarity: 'Polar' | 'Nonpolar' =
    isDiAtomicSame
      ? 'Nonpolar'
      : outerCount === 1
      ? Math.abs(central.electronegativity - outer.electronegativity) >= 0.35
        ? 'Polar'
        : 'Nonpolar'
      : params.asymmetricOuterAtoms || !rule.symmetricNonpolar
      ? 'Polar'
      : 'Nonpolar';

  const dominantImf = determineIntermolecularForce({
    centralSymbol: central.symbol,
    outerSymbol: outer.symbol,
    polarity,
    hasDirectHOnNOF: params.hasDirectHOnNOF,
  });

  const formula =
    params.formula ||
    `${central.symbol}${outer.symbol}${outerCount > 1 ? outerCount : ''}`;

  const stepsId = [
    `Langkah 1: Konfigurasi atom pusat ${central.symbol} (Z=${central.z}) adalah ${central.config} → elektron valensi = ${central.valence}${charge !== 0 ? ` (disesuaikan muatan ${charge > 0 ? `+${charge}` : charge} menjadi ${effectiveValence})` : ''}.`,
    `Langkah 2: Atom ${central.symbol} berikatan dengan ${outerCount} atom ${outer.symbol} (PEI = ${bondPairs}), sehingga sisa elektron bebas = (${effectiveValence} − ${electronsUsedInBonds}) / 2 = ${lonePairs} PEB.`,
    `Langkah 3: Notasi VSEPR = ${rule.axe} (total domain = ${bondPairs + lonePairs}) → bentuk molekul **${rule.geometryName}**, hibridisasi **${rule.hybridization}**, sudut ikatan ${rule.bondAngle}.`,
    `Langkah 4: Kepolaran = **${polarity}** (${
      polarity === 'Nonpolar'
        ? 'momen dipol saling meniadakan secara simetris'
        : 'terdapat resultan momen dipol bersih ≠ 0'
    }); gaya antarmolekul dominan = **${dominantImf}**.`,
  ];

  return {
    formula,
    central,
    outer,
    bondPairs,
    lonePairs,
    axeKey,
    rule,
    polarity,
    dominantImf,
    visualSpec: {
      kind: 'vsepr',
      formula,
      centralAtom: central.symbol,
      outerAtom: outer.symbol,
      bondPairs,
      lonePairs,
      axeNotation: rule.axe,
      geometryName: rule.geometryName,
      hybridization: rule.hybridization,
      bondAngle: rule.bondAngle,
      polarity,
      imf: dominantImf,
    },
    stepsId,
  };
}

// =========================================================================
// BAB 2: STOIKIOMETRI (PENYETARAAN, AR KUSTOM, TABEL MBS)
// =========================================================================

export function parseChemicalFormula(formula: string): Record<string, number> {
  const cleaned = formula
    .replace(/\\ce\{([^}]+)\}/g, '$1')
    .replace(/\((?:s|l|g|aq)\)/gi, '')
    .replace(/\s+/g, '')
    .trim();

  const stack: Array<Record<string, number>> = [{}];
  let i = 0;

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (ch === '(' || ch === '[') {
      stack.push({});
      i++;
    } else if (ch === ')' || ch === ']') {
      i++;
      let numStr = '';
      while (i < cleaned.length && /\d/.test(cleaned[i])) {
        numStr += cleaned[i++];
      }
      const mult = numStr ? Number(numStr) : 1;
      const group = stack.pop() || {};
      const top = stack[stack.length - 1];
      for (const [el, cnt] of Object.entries(group)) {
        top[el] = (top[el] || 0) + cnt * mult;
      }
    } else if (/[A-Z]/.test(ch)) {
      let sym = ch;
      i++;
      while (i < cleaned.length && /[a-z]/.test(cleaned[i])) {
        sym += cleaned[i++];
      }
      let numStr = '';
      while (i < cleaned.length && /\d/.test(cleaned[i])) {
        numStr += cleaned[i++];
      }
      const cnt = numStr ? Number(numStr) : 1;
      const top = stack[stack.length - 1];
      top[sym] = (top[sym] || 0) + cnt;
    } else {
      i++;
    }
  }

  return stack[0];
}

export function computeMrFromFormula(
  formula: string,
  customAr?: Record<string, number>
): number {
  const atoms = parseChemicalFormula(formula);
  let total = 0;
  for (const [sym, count] of Object.entries(atoms)) {
    const ar = customAr?.[sym] ?? ELEMENT_BY_SYMBOL[sym]?.defaultAr ?? 0;
    total += ar * count;
  }
  return Math.round(total * 1000) / 1000;
}

export interface BalanceCheckResult {
  isBalanced: boolean;
  leftAtoms: Record<string, number>;
  rightAtoms: Record<string, number>;
  mismatches: Array<{ element: string; left: number; right: number }>;
}

function parseEquationSide(sideStr: string): Array<{ coef: number; formula: string }> {
  return sideStr
    .split(/\s+\+\s+/)
    .map((term) => term.trim())
    .filter(Boolean)
    .map((term) => {
      const m = term.match(/^(\d+)\s*(.+)$/);
      if (m) return { coef: Number(m[1]), formula: m[2].trim() };
      return { coef: 1, formula: term };
    });
}

export function checkEquationBalance(equation: string): BalanceCheckResult {
  const clean = equation
    .replace(/\\ce\{([^}]+)\}/g, '$1')
    .replace(/->|→|⇌|=/g, '->');
  const [lhsStr = '', rhsStr = ''] = clean.split('->');
  const lhsTerms = parseEquationSide(lhsStr);
  const rhsTerms = parseEquationSide(rhsStr);

  const countSide = (terms: Array<{ coef: number; formula: string }>) => {
    const counts: Record<string, number> = {};
    for (const t of terms) {
      const parsed = parseChemicalFormula(t.formula);
      for (const [el, n] of Object.entries(parsed)) {
        counts[el] = (counts[el] || 0) + t.coef * n;
      }
    }
    return counts;
  };

  const leftAtoms = countSide(lhsTerms);
  const rightAtoms = countSide(rhsTerms);
  const allEls = new Set([...Object.keys(leftAtoms), ...Object.keys(rightAtoms)]);
  const mismatches: Array<{ element: string; left: number; right: number }> = [];

  for (const el of allEls) {
    const l = leftAtoms[el] || 0;
    const r = rightAtoms[el] || 0;
    if (l !== r) mismatches.push({ element: el, left: l, right: r });
  }

  return {
    isBalanced: mismatches.length === 0 && Object.keys(leftAtoms).length > 0,
    leftAtoms,
    rightAtoms,
    mismatches,
  };
}

export interface MbsSpeciesInput {
  formula: string;
  coefficient: number;
  role: 'reactant' | 'product';
  initialMoles?: number;
  initialMassG?: number;
}

export interface MbsSolution {
  equation: string;
  isBalanced: boolean;
  balanceNote: string;
  limitingSpecies: string;
  excessSpecies: string[];
  speciesRows: Array<{
    formula: string;
    role: 'reactant' | 'product';
    coefficient: number;
    mr: number;
    initialMoles: number;
    reactedMoles: number;
    remainingMoles: number;
    remainingMassG: number;
  }>;
  visualSpec: Extract<ChemistryVisualSpec, { kind: 'mbs_table' }>;
  stepsId: string[];
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

export function solveMbsStoichiometry(params: {
  equation: string;
  species: MbsSpeciesInput[];
  customAr?: Record<string, number>;
}): MbsSolution {
  const bal = checkEquationBalance(params.equation);
  const balanceNote = bal.isBalanced
    ? 'Persamaan reaksi sudah setara.'
    : `Peringatan: koefisien belum setara (${bal.mismatches
        .map((m) => `${m.element}: kiri ${m.left} vs kanan ${m.right}`)
        .join(', ')}).`;

  const withInitial = params.species.map((sp) => {
    const mr = computeMrFromFormula(sp.formula, params.customAr);
    const n0 =
      typeof sp.initialMoles === 'number'
        ? sp.initialMoles
        : typeof sp.initialMassG === 'number' && mr > 0
        ? sp.initialMassG / mr
        : 0;
    return { ...sp, mr, initialMoles: round4(n0) };
  });

  const reactants = withInitial.filter((s) => s.role === 'reactant');
  let limiting = reactants[0];
  let minExtent = Infinity;

  for (const r of reactants) {
    const extent = r.initialMoles / Math.max(1, r.coefficient);
    if (extent < minExtent) {
      minExtent = extent;
      limiting = r;
    }
  }
  if (!Number.isFinite(minExtent)) minExtent = 0;

  const speciesRows = withInitial.map((sp) => {
    const delta = round4(sp.coefficient * minExtent);
    const remaining =
      sp.role === 'reactant'
        ? round4(Math.max(0, sp.initialMoles - delta))
        : round4(sp.initialMoles + delta);
    return {
      formula: sp.formula,
      role: sp.role,
      coefficient: sp.coefficient,
      mr: sp.mr,
      initialMoles: sp.initialMoles,
      reactedMoles: delta,
      remainingMoles: remaining,
      remainingMassG: round4(remaining * sp.mr),
    };
  });

  const excessSpecies = speciesRows
    .filter((s) => s.role === 'reactant' && s.formula !== limiting?.formula && s.remainingMoles > 1e-6)
    .map((s) => s.formula);

  const stepsId = [
    `Langkah 1 (Cek Penyetaraan): ${balanceNote}`,
    `Langkah 2 (Mol Mula-mula): ${reactants
      .map((r) => `${r.formula}: n₀ = ${r.initialMoles} mol (Mr = ${r.mr})`)
      .join('; ')}.`,
    `Langkah 3 (Pereaksi Pembatas): Bagi n₀ dengan koefisien → ${reactants
      .map((r) => `${r.formula}: ${round4(r.initialMoles / r.coefficient)}`)
      .join(' vs ')}. Terkecil adalah **${limiting?.formula || '-'}** (x = ${round4(minExtent)} mol).`,
    `Langkah 4 (Tabel MBS): Kalikan koefisien tiap zat dengan x = ${round4(minExtent)} mol untuk mengisi baris Bereaksi (B), lalu hitung Sisa (S).`,
  ];

  return {
    equation: params.equation,
    isBalanced: bal.isBalanced,
    balanceNote,
    limitingSpecies: limiting?.formula || '',
    excessSpecies,
    speciesRows,
    visualSpec: {
      kind: 'mbs_table',
      equation: params.equation,
      isBalanced: bal.isBalanced,
      balanceNote,
      species: speciesRows.map((r) => r.formula),
      coefficients: speciesRows.map((r) => r.coefficient),
      initialMoles: speciesRows.map((r) => r.initialMoles),
      reactedMoles: speciesRows.map((r) => r.reactedMoles),
      remainingMoles: speciesRows.map((r) => r.remainingMoles),
      limitingSpecies: limiting?.formula || '',
      unitLabel: 'mol',
    },
    stepsId,
  };
}

// =========================================================================
// BAB 3: TERMOKIMIA (DIAGRAM ENERGI, HESS, ΔHf, ENERGI IKATAN, KALORIMETER)
// =========================================================================

export function buildThermoEnergyDiagram(params: {
  reactionLabel: string;
  eReactant: number;
  eProduct: number;
  eaPeak: number;
}): {
  deltaH: number;
  isExothermic: boolean;
  eaForward: number;
  eaReverse: number;
  visualSpec: Extract<ChemistryVisualSpec, { kind: 'thermo_diagram' }>;
  stepsId: string[];
} {
  const deltaH = round4(params.eProduct - params.eReactant);
  const isExothermic = deltaH < 0;
  const eaForward = round4(params.eaPeak - params.eReactant);
  const eaReverse = round4(params.eaPeak - params.eProduct);

  return {
    deltaH,
    isExothermic,
    eaForward,
    eaReverse,
    visualSpec: {
      kind: 'thermo_diagram',
      reactionLabel: params.reactionLabel,
      eReactant: params.eReactant,
      eProduct: params.eProduct,
      eaPeak: params.eaPeak,
      deltaH,
      isExothermic,
    },
    stepsId: [
      `Langkah 1: Hitung $\\Delta H = E_{\\text{produk}} - E_{\\text{reaktan}} = ${params.eProduct} - ${params.eReactant} = ${deltaH}\\text{ kJ}$.`,
      `Langkah 2: Karena $\\Delta H ${isExothermic ? '< 0' : '> 0'}$, reaksi bersifat **${
        isExothermic ? 'Eksoterm (melepas kalor)' : 'Endoterm (menyerap kalor)'
      }**.`,
      `Langkah 3: Energi aktivasi reaksi maju $E_a = E_{\\text{puncak}} - E_{\\text{reaktan}} = ${params.eaPeak} - ${params.eReactant} = ${eaForward}\\text{ kJ}$.`,
    ],
  };
}

export interface HessStepInput {
  equation: string;
  originalDeltaH: number;
  operation: 'keep' | 'reverse' | 'multiply' | 'reverse_multiply';
  factor?: number;
}

export function solveHessSteps(params: {
  targetEquation: string;
  steps: HessStepInput[];
  showCycle?: boolean;
}) {
  const computedSteps = params.steps.map((st) => {
    const factor = st.factor && st.factor > 0 ? st.factor : 1;
    let adjusted = st.originalDeltaH;
    if (st.operation === 'reverse') adjusted = -st.originalDeltaH;
    else if (st.operation === 'multiply') adjusted = st.originalDeltaH * factor;
    else if (st.operation === 'reverse_multiply') adjusted = -st.originalDeltaH * factor;
    return {
      equation: st.equation,
      originalDeltaH: st.originalDeltaH,
      operation: st.operation,
      factor,
      adjustedDeltaH: round4(adjusted),
    };
  });

  const totalDeltaH = round4(
    computedSteps.reduce((sum, s) => sum + s.adjustedDeltaH, 0)
  );

  const stepsId = [
    ...computedSteps.map((s, idx) => {
      const opDesc =
        s.operation === 'keep'
          ? 'tetap'
          : s.operation === 'reverse'
          ? 'dibalik (tanda ΔH berubah)'
          : s.operation === 'multiply'
          ? `dikali ${s.factor}`
          : `dibalik & dikali ${s.factor}`;
      return `Langkah ${idx + 1}: Persamaan (${idx + 1}) ${opDesc} → $\\Delta H_${idx + 1}' = ${s.adjustedDeltaH}\\text{ kJ}$.`;
    }),
    `Langkah ${computedSteps.length + 1}: Jumlahkan seluruh persamaan → $\\Delta H_{\\text{total}} = ${computedSteps
      .map((s) => `(${s.adjustedDeltaH})`)
      .join(' + ')} = ${totalDeltaH}\\text{ kJ}$.`,
  ];

  return {
    totalDeltaH,
    computedSteps,
    visualSpec: {
      kind: 'hess_steps' as const,
      targetEquation: params.targetEquation,
      steps: computedSteps,
      totalDeltaH,
      showCycle: params.showCycle,
    },
    stepsId,
  };
}

export function solveEnthalpyFormation(params: {
  reactants: Array<{ formula: string; coef: number; isFreeElement?: boolean }>;
  products: Array<{ formula: string; coef: number; isFreeElement?: boolean }>;
  dhfMap: Record<string, number>;
}) {
  const FREE_ELEMENTS = new Set(['O2', 'H2', 'N2', 'Cl2', 'Br2', 'I2', 'F2', 'C', 'S', 'Fe', 'Cu', 'Zn', 'Mg', 'Na', 'Al']);
  const isFree = (f: string, explicit?: boolean) =>
    explicit ?? FREE_ELEMENTS.has(f.replace(/\((?:s|l|g|aq)\)/gi, '').trim());

  let sumProd = 0;
  let sumReact = 0;
  const prodTerms: string[] = [];
  const reactTerms: string[] = [];

  for (const p of params.products) {
    const val = isFree(p.formula, p.isFreeElement) ? 0 : (params.dhfMap[p.formula] ?? 0);
    sumProd += p.coef * val;
    prodTerms.push(`${p.coef}(${val})`);
  }
  for (const r of params.reactants) {
    const val = isFree(r.formula, r.isFreeElement) ? 0 : (params.dhfMap[r.formula] ?? 0);
    sumReact += r.coef * val;
    reactTerms.push(`${r.coef}(${val})`);
  }

  const deltaH = round4(sumProd - sumReact);
  const wrongSignDeltaH = round4(sumReact - sumProd);

  return {
    deltaH,
    wrongSignDeltaH,
    sumProd: round4(sumProd),
    sumReact: round4(sumReact),
    stepsId: [
      `Langkah 1: Ingat bahwa $\\Delta H_f^\\circ$ unsur bebas ($O_2, H_2, N_2, C_{(s)}$, dll.) bernilai $0\\text{ kJ/mol}$.`,
      `Langkah 2: Hitung $\\Sigma \\Delta H_f^\\circ(\\text{produk}) = ${prodTerms.join(' + ')} = ${round4(sumProd)}\\text{ kJ}$.`,
      `Langkah 3: Hitung $\\Sigma \\Delta H_f^\\circ(\\text{pereaksi}) = ${reactTerms.join(' + ')} = ${round4(sumReact)}\\text{ kJ}$.`,
      `Langkah 4: $\\Delta H = \\Sigma \\Delta H_f^\\circ(\\text{produk}) - \\Sigma \\Delta H_f^\\circ(\\text{pereaksi}) = ${round4(sumProd)} - (${round4(sumReact)}) = ${deltaH}\\text{ kJ}$.`,
    ],
  };
}

// Built-in Lewis bond-inventory lookup for common molecules in Indonesian Grade XI Chemistry
export const LEWIS_BOND_INVENTORY: Record<string, Record<string, number>> = {
  H2: { 'H-H': 1 },
  O2: { 'O=O': 1 },
  N2: { 'N≡N': 1 },
  F2: { 'F-F': 1 },
  Cl2: { 'Cl-Cl': 1 },
  Br2: { 'Br-Br': 1 },
  HCl: { 'H-Cl': 1 },
  HBr: { 'H-Br': 1 },
  HF: { 'H-F': 1 },
  H2O: { 'O-H': 2 },
  NH3: { 'N-H': 3 },
  CH4: { 'C-H': 4 },
  CO2: { 'C=O': 2 },
  CO: { 'C≡O': 1 },
  C2H6: { 'C-C': 1, 'C-H': 6 },
  C2H4: { 'C=C': 1, 'C-H': 4 },
  C2H2: { 'C≡C': 1, 'C-H': 2 },
  C3H8: { 'C-C': 2, 'C-H': 8 },
  C3H6: { 'C=C': 1, 'C-C': 1, 'C-H': 6 },
  CH3Cl: { 'C-H': 3, 'C-Cl': 1 },
  CH2Cl2: { 'C-H': 2, 'C-Cl': 2 },
  CH3OH: { 'C-H': 3, 'C-O': 1, 'O-H': 1 },
  C2H5OH: { 'C-C': 1, 'C-H': 5, 'C-O': 1, 'O-H': 1 },
  H2O2: { 'O-O': 1, 'O-H': 2 },
};

export function solveBondEnergy(params: {
  reactants: Array<{ formula: string; coef: number; bonds?: Record<string, number> }>;
  products: Array<{ formula: string; coef: number; bonds?: Record<string, number> }>;
  bondEnergies: Record<string, number>;
}) {
  const getBonds = (formula: string, custom?: Record<string, number>) => {
    if (custom && Object.keys(custom).length > 0) return custom;
    const clean = formula.replace(/\((?:s|l|g|aq)\)/gi, '').trim();
    return LEWIS_BOND_INVENTORY[clean] || {};
  };

  let sumBroken = 0;
  let sumFormed = 0;
  const brokenParts: string[] = [];
  const formedParts: string[] = [];

  for (const r of params.reactants) {
    const bonds = getBonds(r.formula, r.bonds);
    for (const [bond, cnt] of Object.entries(bonds)) {
      const e = params.bondEnergies[bond] ?? 0;
      const totalCnt = r.coef * cnt;
      sumBroken += totalCnt * e;
      brokenParts.push(`${totalCnt}\\times E(${bond})`);
    }
  }

  for (const p of params.products) {
    const bonds = getBonds(p.formula, p.bonds);
    for (const [bond, cnt] of Object.entries(bonds)) {
      const e = params.bondEnergies[bond] ?? 0;
      const totalCnt = p.coef * cnt;
      sumFormed += totalCnt * e;
      formedParts.push(`${totalCnt}\\times E(${bond})`);
    }
  }

  const deltaH = round4(sumBroken - sumFormed);
  const flippedDeltaH = round4(sumFormed - sumBroken);

  return {
    sumBroken: round4(sumBroken),
    sumFormed: round4(sumFormed),
    deltaH,
    flippedDeltaH,
    stepsId: [
      `Langkah 1 (Ikatan Putus di Reaktan): $\\Sigma E_{\\text{putus}} = ${brokenParts.join(' + ') || '0'} = ${round4(sumBroken)}\\text{ kJ}$.`,
      `Langkah 2 (Ikatan Terbentuk di Produk): $\\Sigma E_{\\text{terbentuk}} = ${formedParts.join(' + ') || '0'} = ${round4(sumFormed)}\\text{ kJ}$.`,
      `Langkah 3: $\\Delta H = \\Sigma E_{\\text{putus}} - \\Sigma E_{\\text{terbentuk}} = ${round4(sumBroken)} - ${round4(sumFormed)} = ${deltaH}\\text{ kJ}$.`,
    ],
  };
}

export function solveCalorimetry(params: {
  massSolutionG: number;
  cSpecificJPerGK: number;
  deltaT: number; // T_akhir - T_awal
  calorimeterCapacityJPerK?: number;
  molesReacted: number;
}) {
  const cKal = params.calorimeterCapacityJPerK ?? 0;
  const qSolutionJ = params.massSolutionG * params.cSpecificJPerGK * params.deltaT;
  const qCalJ = cKal * params.deltaT;
  const qTotalJ = round4(qSolutionJ + qCalJ);
  const qTotalKj = round4(qTotalJ / 1000);
  const n = Math.max(1e-9, params.molesReacted);
  const deltaHKjPerMol = round4(-qTotalKj / n);

  return {
    qTotalJ,
    qTotalKj,
    deltaHKjPerMol,
    forgotUnitConvertDeltaH: round4(-qTotalJ / n),
    flippedSignDeltaH: round4(qTotalKj / n),
    stepsId: [
      `Langkah 1: Hitung kalor larutan ${cKal > 0 ? 'dan kalorimeter' : ''}: $q = m \\cdot c \\cdot \\Delta T${
        cKal > 0 ? ' + C_{\\text{kal}} \\cdot \\Delta T' : ''
      } = ${params.massSolutionG} \\times ${params.cSpecificJPerGK} \\times ${params.deltaT}${
        cKal > 0 ? ` + ${cKal} \\times ${params.deltaT}` : ''
      } = ${qTotalJ}\\text{ J} = ${qTotalKj}\\text{ kJ}$.`,
      `Langkah 2: Konversi ke perubahan entalpi molar reaksi: $\\Delta H = -\\frac{q}{n} = -\\frac{${qTotalKj}}{${n}} = ${deltaHKjPerMol}\\text{ kJ/mol}$.`,
    ],
  };
}

// =========================================================================
// BAB 4: LAJU REAKSI (ORDE OTOMATIS, GRAFIK 0/1/2, MAXWELL-BOLTZMANN, LAB SVG)
// =========================================================================

export function getRateConstantUnit(totalOrder: number): string {
  const ord = Math.round(totalOrder);
  if (ord === 0) return 'M·s⁻¹';
  if (ord === 1) return 's⁻¹';
  if (ord === 2) return 'M⁻¹·s⁻¹';
  if (ord === 3) return 'M⁻²·s⁻¹';
  return `M^(${1 - ord})·s⁻¹`;
}

export function solveKineticsExperiments(params: {
  equation: string;
  labelA: string;
  labelB?: string;
  experiments: Array<{ run: number; concA: number; concB?: number; rate: number }>;
  targetConcA?: number;
  targetConcB?: number;
}) {
  const exps = params.experiments;
  const hasB = Boolean(params.labelB) && exps.some((e) => typeof e.concB === 'number');

  // Find pair where concB is equal (or single reactant) and concA differs -> orderA
  let orderA = 1;
  let pairAString = '';
  for (let i = 0; i < exps.length; i++) {
    for (let j = i + 1; j < exps.length; j++) {
      const aDiff = Math.abs(exps[i].concA - exps[j].concA) > 1e-9;
      const bSame = !hasB || Math.abs((exps[i].concB ?? 0) - (exps[j].concB ?? 0)) < 1e-9;
      if (aDiff && bSame) {
        const ratioConc = exps[j].concA / exps[i].concA;
        const ratioRate = exps[j].rate / exps[i].rate;
        orderA = Math.round(Math.log(ratioRate) / Math.log(ratioConc));
        pairAString = `Percobaan ${exps[i].run} & ${exps[j].run}`;
        break;
      }
    }
    if (pairAString) break;
  }

  let orderB = 0;
  let pairBString = '';
  if (hasB) {
    for (let i = 0; i < exps.length; i++) {
      for (let j = i + 1; j < exps.length; j++) {
        const aSame = Math.abs(exps[i].concA - exps[j].concA) < 1e-9;
        const bDiff = Math.abs((exps[i].concB ?? 0) - (exps[j].concB ?? 0)) > 1e-9;
        if (aSame && bDiff) {
          const ratioConc = (exps[j].concB ?? 1) / (exps[i].concB ?? 1);
          const ratioRate = exps[j].rate / exps[i].rate;
          orderB = Math.round(Math.log(ratioRate) / Math.log(ratioConc));
          pairBString = `Percobaan ${exps[i].run} & ${exps[j].run}`;
          break;
        }
      }
      if (pairBString) break;
    }
  }

  const ref = exps[0];
  const denom =
    Math.pow(ref.concA, orderA) * (hasB ? Math.pow(ref.concB ?? 1, orderB) : 1);
  const kValue = round4(ref.rate / Math.max(1e-12, denom));
  const totalOrder = orderA + (hasB ? orderB : 0);
  const kUnit = getRateConstantUnit(totalOrder);

  const predictedRate =
    typeof params.targetConcA === 'number'
      ? round4(
          kValue *
            Math.pow(params.targetConcA, orderA) *
            (hasB ? Math.pow(params.targetConcB ?? 1, orderB) : 1)
        )
      : undefined;

  const rateLawFormula = hasB
    ? `v = k[${params.labelA}]^{${orderA}}[${params.labelB}]^{${orderB}}`
    : `v = k[${params.labelA}]^{${orderA}}`;

  const stepsId = [
    `Langkah 1 (Orde ${params.labelA}): Bandingkan ${pairAString || 'dua data saat [B] tetap'} → diperoleh orde terhadap ${params.labelA} = **${orderA}**.`,
    ...(hasB
      ? [
          `Langkah 2 (Orde ${params.labelB}): Bandingkan ${pairBString || 'dua data saat [A] tetap'} → diperoleh orde terhadap ${params.labelB} = **${orderB}**.`,
        ]
      : []),
    `Langkah ${hasB ? 3 : 2} (Persamaan & Konstanta k): $${rateLawFormula}$ (orde total = ${totalOrder}). Substitusi data Percobaan ${ref.run} menghasilkan $k = ${kValue}\\text{ ${kUnit}}$.`,
    ...(predictedRate !== undefined
      ? [
          `Langkah ${hasB ? 4 : 3} (Laju pada Konsentrasi Baru): $v = ${kValue} \\times (${params.targetConcA})^{${orderA}}${
            hasB ? ` \\times (${params.targetConcB ?? 1})^{${orderB}}` : ''
          } = ${predictedRate}\\text{ M/s}$.`,
        ]
      : []),
  ];

  return {
    orderA,
    orderB: hasB ? orderB : undefined,
    totalOrder,
    kValue,
    kUnit,
    rateLawFormula,
    predictedRate,
    visualSpec: {
      kind: 'kinetics_table' as const,
      equation: params.equation,
      labelA: params.labelA,
      labelB: params.labelB,
      experiments: exps,
      orderA,
      orderB: hasB ? orderB : undefined,
      kValue,
      kUnit,
    },
    stepsId,
  };
}

export function buildKineticsOrderGraph(params: {
  mode: 'conc_vs_time' | 'rate_vs_conc';
  order: 0 | 1 | 2;
  a0?: number;
  k?: number;
}): ScientificGraphSpec {
  const a0 = params.a0 ?? 1.0;
  const k = params.k ?? 0.35;

  if (params.mode === 'conc_vs_time') {
    const expr =
      params.order === 0
        ? `max(0, ${a0} - ${k}*x)`
        : params.order === 1
        ? `${a0}*exp(-${k}*x)`
        : `${a0}/(1 + ${a0}*${k}*x)`;
    return {
      chartType: 'function_plot',
      title: `Grafik Penurunan Konsentrasi [A] vs Waktu (Orde ${params.order})`,
      caption:
        params.order === 0
          ? 'Orde 0: [A] turun linear terhadap t.'
          : params.order === 1
          ? 'Orde 1: [A] meluruh eksponensial dengan waktu paruh tetap.'
          : 'Orde 2: [A] meluruh hiperbolik; 1/[A] naik linear.',
      xLabel: 'Waktu t (s)',
      yLabel: '[A] (M)',
      xMin: 0,
      xMax: 5,
      yMin: 0,
      yMax: a0 * 1.1,
      functions: [{ expr, label: `Orde ${params.order}`, color: '#E8A838' }],
    };
  }

  const expr =
    params.order === 0
      ? `${k}`
      : params.order === 1
      ? `${k}*x`
      : `${k}*x^2`;

  return {
    chartType: 'function_plot',
    title: `Grafik Laju Reaksi (v) vs Konsentrasi [A] (Orde ${params.order})`,
    caption:
      params.order === 0
        ? 'Orde 0: Laju konstan (garis horizontal), tidak bergantung [A].'
        : params.order === 1
        ? 'Orde 1: Laju berbanding lurus linear dengan [A].'
        : 'Orde 2: Laju meningkat kuadratik (parabola) terhadap [A].',
    xLabel: '[A] (M)',
    yLabel: 'Laju v (M/s)',
    xMin: 0,
    xMax: 2,
    yMin: 0,
    yMax: Math.max(0.8, k * 4.2),
    functions: [{ expr, label: `v = k[A]^${params.order}`, color: '#34D399' }],
  };
}

// =========================================================================
// UNIFIED DETERMINISTIC ENRICHMENT FOR AI-GENERATED CHEMISTRY SPECS
// =========================================================================

export interface ChemistryScenarioSpec {
  topic: ChemistryTopicKind;
  vsepr?: {
    centralZOrSymbol: number | string;
    outerZOrSymbol: number | string;
    outerCount: number;
    bondOrderPerOuter?: number;
    charge?: number;
    formula?: string;
    asymmetricOuterAtoms?: boolean;
    hasDirectHOnNOF?: boolean;
    askTarget?: 'geometry' | 'hybridization' | 'axe' | 'polarity' | 'imf';
  };
  stoichiometry?: {
    equation: string;
    species: MbsSpeciesInput[];
    customAr?: Record<string, number>;
    askTargetSpecies?: string;
    askMetric?: 'remainingMoles' | 'reactedMoles' | 'remainingMassG' | 'limitingSpecies';
  };
  thermoDiagram?: {
    reactionLabel: string;
    eReactant: number;
    eProduct: number;
    eaPeak: number;
    askMetric?: 'deltaH' | 'eaForward' | 'eaReverse';
  };
  hess?: {
    targetEquation: string;
    steps: HessStepInput[];
    showCycle?: boolean;
  };
  enthalpyHf?: {
    reactants: Array<{ formula: string; coef: number; isFreeElement?: boolean }>;
    products: Array<{ formula: string; coef: number; isFreeElement?: boolean }>;
    dhfMap: Record<string, number>;
  };
  bondEnergy?: {
    reactants: Array<{ formula: string; coef: number; bonds?: Record<string, number> }>;
    products: Array<{ formula: string; coef: number; bonds?: Record<string, number> }>;
    bondEnergies: Record<string, number>;
  };
  calorimetry?: {
    massSolutionG: number;
    cSpecificJPerGK: number;
    deltaT: number;
    calorimeterCapacityJPerK?: number;
    molesReacted: number;
  };
  kineticsOrder?: {
    equation: string;
    labelA: string;
    labelB?: string;
    experiments: Array<{ run: number; concA: number; concB?: number; rate: number }>;
    targetConcA?: number;
    targetConcB?: number;
    askMetric?: 'totalOrder' | 'kValue' | 'predictedRate' | 'rateLaw';
  };
  kineticsGraph?: {
    mode: 'conc_vs_time' | 'rate_vs_conc';
    order: 0 | 1 | 2;
  };
  maxwellBoltzmann?: {
    title: string;
    temperatureK: number;
    eaKj: number;
    catalystEaKj?: number;
  };
  labBeakers?: {
    title: string;
    trials: Array<{
      label: string;
      reactantFormula: string;
      molarity: number;
      particleForm: 'serbuk' | 'keping' | 'pita' | 'larutan';
      temperatureC: number;
      hasCatalyst?: boolean;
      durationSec?: number;
      highlightFactor?: string;
    }>;
  };
}

function buildNumericSingleChoiceOptions(params: {
  correctVal: number;
  unit: string;
  distractors: Array<{ val: number; misconceptionId: string }>;
  seedStr: string;
}): {
  options: string[];
  correctIndex: number;
  optionMisconceptions: Record<number, string>;
} {
  const fmt = (n: number) => {
    const rounded = Math.round(n * 1000) / 1000;
    const str = Number.isInteger(rounded) ? String(rounded) : String(rounded);
    return params.unit ? `${str} ${params.unit}` : str;
  };

  const correctStr = fmt(params.correctVal);
  const seen = new Set<string>([correctStr]);
  const entries: Array<{ text: string; isCorrect: boolean; tag?: string }> = [
    { text: correctStr, isCorrect: true },
  ];

  for (const d of params.distractors) {
    if (!Number.isFinite(d.val)) continue;
    const s = fmt(d.val);
    if (!seen.has(s)) {
      seen.add(s);
      entries.push({ text: s, isCorrect: false, tag: d.misconceptionId });
    }
  }

  // Pad to 4 distinct plausible options if duplicates collapsed
  const offsets = [0.5, 2, -0.5, 10, -10];
  let idx = 0;
  while (entries.length < 4 && idx < offsets.length) {
    const candidate =
      Math.abs(params.correctVal) >= 10
        ? params.correctVal + offsets[idx] * 5
        : params.correctVal + offsets[idx];
    const s = fmt(candidate);
    if (!seen.has(s)) {
      seen.add(s);
      entries.push({ text: s, isCorrect: false });
    }
    idx++;
  }

  // Deterministic rotation based on seed so correctIndex varies 0..3
  let hash = 0;
  for (let i = 0; i < params.seedStr.length; i++) {
    hash = (hash * 31 + params.seedStr.charCodeAt(i)) >>> 0;
  }
  const shift = hash % entries.length;
  const rotated = entries.map((_, i) => entries[(i + shift) % entries.length]);

  const correctIndex = rotated.findIndex((e) => e.isCorrect);
  const optionMisconceptions: Record<number, string> = {};
  rotated.forEach((e, i) => {
    if (!e.isCorrect && e.tag) {
      optionMisconceptions[i] = e.tag;
    }
  });

  return {
    options: rotated.map((e) => e.text),
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    optionMisconceptions,
  };
}

function buildProceduralStepsForChemistry(
  spec: ChemistryScenarioSpec,
  computed: {
    vsepr?: ReturnType<typeof solveVseprRuleEngine>;
    mbs?: ReturnType<typeof solveMbsStoichiometry>;
    thermo?: ReturnType<typeof buildThermoEnergyDiagram>;
    hess?: ReturnType<typeof solveHessSteps>;
    hf?: ReturnType<typeof solveEnthalpyFormation>;
    bond?: ReturnType<typeof solveBondEnergy>;
    cal?: ReturnType<typeof solveCalorimetry>;
    kin?: ReturnType<typeof solveKineticsExperiments>;
  }
): ProceduralStepItem[] | undefined {
  if (spec.topic === 'kinetics_order' && computed.kin && spec.kineticsOrder) {
    const k = computed.kin;
    const steps: ProceduralStepItem[] = [
      {
        id: 'proc-1',
        prompt: `Tentukan orde reaksi terhadap [${spec.kineticsOrder.labelA}] dengan memilih pasangan percobaan di mana konsentrasi zat lain tetap:`,
        hint: 'Cari dua baris percobaan yang hanya mengubah konsentrasi zat ini.',
        acceptedAnswers: [String(k.orderA)],
        explanation: `Orde terhadap ${spec.kineticsOrder.labelA} adalah ${k.orderA}.`,
      },
    ];
    if (spec.kineticsOrder.labelB && typeof k.orderB === 'number') {
      steps.push({
        id: 'proc-2',
        prompt: `Sekarang tentukan orde reaksi terhadap [${spec.kineticsOrder.labelB}]:`,
        hint: `Pilih dua percobaan di mana [${spec.kineticsOrder.labelA}] konstan.`,
        acceptedAnswers: [String(k.orderB)],
        explanation: `Orde terhadap ${spec.kineticsOrder.labelB} adalah ${k.orderB}.`,
      });
    }
    steps.push({
      id: 'proc-3',
      prompt: `Hitung nilai tetapan laju $k$ (dalam ${k.kUnit}):`,
      hint: `Substitusikan data Percobaan 1 ke persamaan laju $${k.rateLawFormula}$.`,
      acceptedAnswers: [String(k.kValue)],
      unit: k.kUnit,
      explanation: `Dengan memasukkan data Percobaan 1, diperoleh $k = ${k.kValue}\\text{ ${k.kUnit}}$.`,
    });
    return steps;
  }

  if (spec.topic === 'stoichiometry' && computed.mbs) {
    const mbs = computed.mbs;
    return [
      {
        id: 'proc-1',
        prompt: 'Periksa penyetaraan reaksi terlebih dahulu. Zat manakah yang berperan sebagai pereaksi pembatas?',
        hint: 'Bagi mol mula-mula tiap reaktan dengan koefisiennya; ambil yang terkecil.',
        options: mbs.speciesRows.filter((r) => r.role === 'reactant').map((r) => r.formula),
        correctIndex: Math.max(
          0,
          mbs.speciesRows
            .filter((r) => r.role === 'reactant')
            .findIndex((r) => r.formula === mbs.limitingSpecies)
        ),
        explanation: `Pereaksi pembatas adalah ${mbs.limitingSpecies} karena rasio mol/koefisiennya paling kecil.`,
      },
      {
        id: 'proc-2',
        prompt: `Berapa mol ${mbs.limitingSpecies} yang habis bereaksi?`,
        hint: 'Pereaksi pembatas habis bereaksi seluruhnya pada baris B tabel MBS.',
        acceptedAnswers: [
          String(
            mbs.speciesRows.find((r) => r.formula === mbs.limitingSpecies)?.reactedMoles ?? 0
          ),
        ],
        unit: 'mol',
        explanation: `${mbs.limitingSpecies} bereaksi habis sebagai acuan perbandingan koefisien.`,
      },
    ];
  }

  if (spec.topic === 'calorimetry' && computed.cal) {
    const cal = computed.cal;
    return [
      {
        id: 'proc-1',
        prompt: 'Langkah 1: Hitung besar kalor $q$ dalam satuan **kJ** ($q = m \\cdot c \\cdot \\Delta T \\div 1000$):',
        hint: 'Jangan lupa mengonversi Joule ke kJ dengan membagi 1000.',
        acceptedAnswers: [String(cal.qTotalKj)],
        unit: 'kJ',
        explanation: `$q = ${cal.qTotalJ}\\text{ J} = ${cal.qTotalKj}\\text{ kJ}$.`,
      },
      {
        id: 'proc-2',
        prompt: 'Langkah 2: Hitung $\\Delta H$ reaksi dalam kJ/mol ($\\Delta H = -q/n$):',
        hint: 'Perhatikan tanda negatif: jika suhu naik ($\\Delta T > 0$), reaksi eksoterm ($\\Delta H < 0$).',
        acceptedAnswers: [String(cal.deltaHKjPerMol)],
        unit: 'kJ/mol',
        explanation: `$\\Delta H = -${cal.qTotalKj} / n = ${cal.deltaHKjPerMol}\\text{ kJ/mol}$.`,
      },
    ];
  }

  if (spec.topic === 'vsepr_imf' && computed.vsepr) {
    const v = computed.vsepr;
    return [
      {
        id: 'proc-1',
        prompt: `Langkah 1: Tentukan jumlah elektron valensi atom pusat ${v.central.symbol} (Z=${v.central.z}):`,
        hint: `Konfigurasi elektron ${v.central.symbol}: ${v.central.config}.`,
        acceptedAnswers: [String(v.central.valence)],
        explanation: `Atom ${v.central.symbol} berada pada konfigurasi ${v.central.config} dengan ${v.central.valence} elektron valensi.`,
      },
      {
        id: 'proc-2',
        prompt: `Langkah 2: Berapa jumlah Pasangan Elektron Bebas (PEB) pada atom pusat ${v.central.symbol} dalam ${v.formula}?`,
        hint: 'PEB = (elektron valensi − elektron terikat) / 2.',
        acceptedAnswers: [String(v.lonePairs)],
        explanation: `Atom pusat memiliki ${v.bondPairs} PEI dan ${v.lonePairs} PEB (notasi ${v.rule.axe}).`,
      },
    ];
  }

  return undefined;
}

export function applyDeterministicChemistrySpec(
  question: QuestionItem,
  spec: ChemistryScenarioSpec | null | undefined,
  likertLevel: LikertLevel
): QuestionItem {
  if (!spec || !spec.topic) return question;

  const isSingleChoice = !question.questionType || question.questionType === 'single_choice';
  const isShortAnswer = question.questionType === 'short_answer';
  let patched: QuestionItem = {
    ...question,
    subjectFocus: 'chemistry',
    chemistryTopic: spec.topic,
  };

  if (spec.topic === 'vsepr_imf' && spec.vsepr) {
    const sol = solveVseprRuleEngine(spec.vsepr);
    patched.chemistryVisual = sol.visualSpec;
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['salah_peb_vsepr', 'salah_gaya_antarmolekul'];

    if (isSingleChoice && spec.vsepr.askTarget === 'geometry') {
      const altKeys = Object.keys(VSEPR_LOOKUP).filter((k) => k !== sol.axeKey);
      const wrongGeoms = altKeys
        .map((k) => VSEPR_LOOKUP[k].geometryName)
        .filter((g) => g !== sol.rule.geometryName)
        .slice(0, 3);
      const combined = [sol.rule.geometryName, ...wrongGeoms];
      const shift = question.id.length % 4;
      const rotated = combined.map((_, i) => combined[(i + shift) % combined.length]);
      patched.options = rotated;
      patched.correctIndex = rotated.indexOf(sol.rule.geometryName);
      patched.optionMisconceptions = Object.fromEntries(
        rotated.map((opt, i) => [i, opt === sol.rule.geometryName ? '' : 'salah_peb_vsepr']).filter(([, v]) => Boolean(v))
      );
    } else if (isSingleChoice && spec.vsepr.askTarget === 'imf') {
      const allImfs = [
        'Ikatan Hidrogen',
        'Gaya Dipol-Dipol',
        'Gaya Dispersi London',
        'Gaya Ion-Dipol Terinduksi',
      ];
      patched.options = allImfs;
      patched.correctIndex = allImfs.indexOf(sol.dominantImf);
      patched.optionMisconceptions = Object.fromEntries(
        allImfs
          .map((opt, i) => [i, opt === sol.dominantImf ? '' : 'salah_gaya_antarmolekul'])
          .filter(([, v]) => Boolean(v))
      );
    }

    if (likertLevel >= 4) {
      patched.proceduralSteps = buildProceduralStepsForChemistry(spec, { vsepr: sol });
    }
  } else if (spec.topic === 'stoichiometry' && spec.stoichiometry) {
    const sol = solveMbsStoichiometry(spec.stoichiometry);
    patched.chemistryVisual = sol.visualSpec;
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['lupa_koefisien', 'salah_pereaksi_pembatas', 'salah_mr'];

    const targetName =
      spec.stoichiometry.askTargetSpecies ||
      sol.speciesRows.find((r) => r.role === 'product')?.formula ||
      sol.limitingSpecies;
    const targetRow =
      sol.speciesRows.find((r) => r.formula === targetName) || sol.speciesRows[sol.speciesRows.length - 1];

    if (targetRow && spec.stoichiometry.askMetric !== 'limitingSpecies') {
      const metric = spec.stoichiometry.askMetric || 'remainingMoles';
      const val =
        metric === 'remainingMassG'
          ? targetRow.remainingMassG
          : metric === 'reactedMoles'
          ? targetRow.reactedMoles
          : targetRow.remainingMoles;
      const unit = metric === 'remainingMassG' ? 'gram' : 'mol';

      if (isSingleChoice) {
        const built = buildNumericSingleChoiceOptions({
          correctVal: val,
          unit,
          distractors: [
            { val: val * Math.max(1, targetRow.coefficient), misconceptionId: 'lupa_koefisien' },
            { val: val / Math.max(1, targetRow.coefficient), misconceptionId: 'lupa_koefisien' },
            { val: val * 1.5, misconceptionId: 'salah_pereaksi_pembatas' },
          ],
          seedStr: question.id,
        });
        patched.options = built.options;
        patched.correctIndex = built.correctIndex;
        patched.optionMisconceptions = built.optionMisconceptions;
      } else if (isShortAnswer) {
        patched.shortAnswerConfig = {
          acceptedAnswers: [String(val)],
          unit,
          numericTolerancePercent: 1,
          requireUnit: true,
          placeholder: `Masukkan angka (${unit})...`,
        };
      }
    }

    if (likertLevel >= 4) {
      patched.proceduralSteps = buildProceduralStepsForChemistry(spec, { mbs: sol });
    }
  } else if (spec.topic === 'thermo_diagram' && spec.thermoDiagram) {
    const sol = buildThermoEnergyDiagram(spec.thermoDiagram);
    patched.chemistryVisual = sol.visualSpec;
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['tanda_delta_h_terbalik'];

    const metric = spec.thermoDiagram.askMetric || 'deltaH';
    const val =
      metric === 'eaForward'
        ? sol.eaForward
        : metric === 'eaReverse'
        ? sol.eaReverse
        : sol.deltaH;

    if (isSingleChoice) {
      const built = buildNumericSingleChoiceOptions({
        correctVal: val,
        unit: 'kJ',
        distractors: [
          { val: -val, misconceptionId: 'tanda_delta_h_terbalik' },
          { val: sol.eaForward, misconceptionId: 'tanda_delta_h_terbalik' },
          { val: sol.eaReverse, misconceptionId: 'tanda_delta_h_terbalik' },
        ],
        seedStr: question.id,
      });
      patched.options = built.options;
      patched.correctIndex = built.correctIndex;
      patched.optionMisconceptions = built.optionMisconceptions;
    } else if (isShortAnswer) {
      patched.shortAnswerConfig = {
        acceptedAnswers: [String(val)],
        unit: 'kJ',
        numericTolerancePercent: 1,
        requireUnit: false,
      };
    }
  } else if (spec.topic === 'hess' && spec.hess) {
    const sol = solveHessSteps(spec.hess);
    patched.chemistryVisual = sol.visualSpec;
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['tanda_delta_h_terbalik', 'lupa_koefisien'];

    if (isSingleChoice) {
      const built = buildNumericSingleChoiceOptions({
        correctVal: sol.totalDeltaH,
        unit: 'kJ',
        distractors: [
          { val: -sol.totalDeltaH, misconceptionId: 'tanda_delta_h_terbalik' },
          {
            val: spec.hess.steps.reduce((s, st) => s + st.originalDeltaH, 0),
            misconceptionId: 'lupa_koefisien',
          },
          { val: sol.totalDeltaH / 2, misconceptionId: 'lupa_koefisien' },
        ],
        seedStr: question.id,
      });
      patched.options = built.options;
      patched.correctIndex = built.correctIndex;
      patched.optionMisconceptions = built.optionMisconceptions;
    } else if (isShortAnswer) {
      patched.shortAnswerConfig = {
        acceptedAnswers: [String(sol.totalDeltaH)],
        unit: 'kJ',
        numericTolerancePercent: 1,
      };
    }
  } else if (spec.topic === 'enthalpy_hf' && spec.enthalpyHf) {
    const sol = solveEnthalpyFormation(spec.enthalpyHf);
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['tanda_delta_h_terbalik', 'unsur_bebas_hf_nol', 'lupa_koefisien'];

    if (isSingleChoice) {
      const built = buildNumericSingleChoiceOptions({
        correctVal: sol.deltaH,
        unit: 'kJ',
        distractors: [
          { val: sol.wrongSignDeltaH, misconceptionId: 'tanda_delta_h_terbalik' },
          { val: sol.sumProd, misconceptionId: 'lupa_koefisien' },
          { val: sol.sumProd + sol.sumReact, misconceptionId: 'tanda_delta_h_terbalik' },
        ],
        seedStr: question.id,
      });
      patched.options = built.options;
      patched.correctIndex = built.correctIndex;
      patched.optionMisconceptions = built.optionMisconceptions;
    } else if (isShortAnswer) {
      patched.shortAnswerConfig = {
        acceptedAnswers: [String(sol.deltaH)],
        unit: 'kJ',
        numericTolerancePercent: 1,
      };
    }
  } else if (spec.topic === 'bond_energy' && spec.bondEnergy) {
    const sol = solveBondEnergy(spec.bondEnergy);
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['ikatan_putus_terbentuk_terbalik', 'lupa_koefisien'];

    if (isSingleChoice) {
      const built = buildNumericSingleChoiceOptions({
        correctVal: sol.deltaH,
        unit: 'kJ',
        distractors: [
          { val: sol.flippedDeltaH, misconceptionId: 'ikatan_putus_terbentuk_terbalik' },
          { val: sol.sumBroken - sol.sumFormed / 2, misconceptionId: 'lupa_koefisien' },
          { val: sol.sumBroken + sol.sumFormed, misconceptionId: 'ikatan_putus_terbentuk_terbalik' },
        ],
        seedStr: question.id,
      });
      patched.options = built.options;
      patched.correctIndex = built.correctIndex;
      patched.optionMisconceptions = built.optionMisconceptions;
    } else if (isShortAnswer) {
      patched.shortAnswerConfig = {
        acceptedAnswers: [String(sol.deltaH)],
        unit: 'kJ',
        numericTolerancePercent: 1,
      };
    }
  } else if (spec.topic === 'calorimetry' && spec.calorimetry) {
    const sol = solveCalorimetry(spec.calorimetry);
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['konversi_j_kj', 'tanda_delta_h_terbalik'];

    if (isSingleChoice) {
      const built = buildNumericSingleChoiceOptions({
        correctVal: sol.deltaHKjPerMol,
        unit: 'kJ/mol',
        distractors: [
          { val: sol.flippedSignDeltaH, misconceptionId: 'tanda_delta_h_terbalik' },
          { val: sol.forgotUnitConvertDeltaH, misconceptionId: 'konversi_j_kj' },
          { val: -sol.qTotalKj, misconceptionId: 'lupa_koefisien' },
        ],
        seedStr: question.id,
      });
      patched.options = built.options;
      patched.correctIndex = built.correctIndex;
      patched.optionMisconceptions = built.optionMisconceptions;
    } else if (isShortAnswer) {
      patched.shortAnswerConfig = {
        acceptedAnswers: [String(sol.deltaHKjPerMol)],
        unit: 'kJ/mol',
        numericTolerancePercent: 1,
      };
    }

    if (likertLevel >= 4) {
      patched.proceduralSteps = buildProceduralStepsForChemistry(spec, { cal: sol });
    }
  } else if (spec.topic === 'kinetics_order' && spec.kineticsOrder) {
    const sol = solveKineticsExperiments(spec.kineticsOrder);
    patched.chemistryVisual = sol.visualSpec;
    patched.solutionSteps = sol.stepsId;
    patched.misconceptionTags = ['orde_laju_keliru', 'satuan_k_salah'];

    const metric = spec.kineticsOrder.askMetric || (sol.predictedRate !== undefined ? 'predictedRate' : 'totalOrder');
    if (isSingleChoice && metric !== 'rateLaw') {
      const val =
        metric === 'predictedRate' && sol.predictedRate !== undefined
          ? sol.predictedRate
          : metric === 'kValue'
          ? sol.kValue
          : sol.totalOrder;
      const unit =
        metric === 'predictedRate'
          ? 'M/s'
          : metric === 'kValue'
          ? sol.kUnit
          : '';
      const built = buildNumericSingleChoiceOptions({
        correctVal: val,
        unit,
        distractors: [
          { val: val * 2, misconceptionId: 'orde_laju_keliru' },
          { val: val / 2, misconceptionId: 'orde_laju_keliru' },
          { val: val + 1, misconceptionId: 'orde_laju_keliru' },
        ],
        seedStr: question.id,
      });
      patched.options = built.options;
      patched.correctIndex = built.correctIndex;
      patched.optionMisconceptions = built.optionMisconceptions;
    } else if (isShortAnswer && metric !== 'rateLaw') {
      const val =
        metric === 'predictedRate' && sol.predictedRate !== undefined
          ? sol.predictedRate
          : metric === 'kValue'
          ? sol.kValue
          : sol.totalOrder;
      patched.shortAnswerConfig = {
        acceptedAnswers: [String(val)],
        unit: metric === 'predictedRate' ? 'M/s' : metric === 'kValue' ? sol.kUnit : undefined,
        numericTolerancePercent: 1,
      };
    }

    if (likertLevel >= 4) {
      patched.proceduralSteps = buildProceduralStepsForChemistry(spec, { kin: sol });
    }
  } else if (spec.topic === 'kinetics_graph' && spec.kineticsGraph) {
    patched.visualGraph = buildKineticsOrderGraph(spec.kineticsGraph);
    patched.misconceptionTags = ['orde_laju_keliru'];
  } else if (spec.topic === 'collision_mb' && spec.maxwellBoltzmann) {
    patched.chemistryVisual = {
      kind: 'maxwell_boltzmann',
      ...spec.maxwellBoltzmann,
    };
    patched.misconceptionTags = ['tumbukan_ea_terbalik'];
  } else if (spec.topic === 'kinetics_lab' && spec.labBeakers) {
    patched.chemistryVisual = {
      kind: 'lab_beakers',
      ...spec.labBeakers,
    };
    patched.misconceptionTags = ['orde_laju_keliru', 'tumbukan_ea_terbalik'];
  }

  // Upgrade tolerance defaults for all Chemistry short_answer items
  if (patched.questionType === 'short_answer' && patched.shortAnswerConfig) {
    patched.shortAnswerConfig = {
      ...patched.shortAnswerConfig,
      numericTolerancePercent: patched.shortAnswerConfig.numericTolerancePercent ?? 1,
    };
  }

  return patched;
}

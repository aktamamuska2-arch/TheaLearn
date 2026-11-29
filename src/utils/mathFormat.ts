/**
 * Math typesetting & editorial prose formatting engine.
 * - Converts Unicode/ASCII formulas (limits, derivatives, fractions, roots, exponents, logs, sequences) into KaTeX LaTeX.
 * - Uses bidirectional anchor-expansion so multi-term LHS equations (x² - y², logₐ b + logₐ c, √a, n/2[...]) are NEVER severed from = RHS.
 * - Separates introduced/substantive formulas onto dedicated Desmos-style display lines (with smart inline exceptions).
 * - Parses ==yellow stabilo highlights==, **bold**, *italic*, `code`, headings, lists, and stacked equation rows.
 */

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'highlight'; children: InlineToken[] }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'code'; value: string }
  | { type: 'inline-math'; latex: string };

export type RichBlock =
  | { type: 'heading'; level: number; tokens: InlineToken[] }
  | { type: 'paragraph'; tokens: InlineToken[] }
  | { type: 'math-group'; equations: string[] }
  | {
      type: 'table';
      headers: InlineToken[][];
      alignments: Array<'left' | 'center' | 'right'>;
      rows: InlineToken[][][];
    }
  | { type: 'quote'; blocks: RichBlock[] }
  | { type: 'ul'; items: RichBlock[][] }
  | { type: 'ol'; items: RichBlock[][] };

const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  '⁼': '=',
  '⁽': '(',
  '⁾': ')',
  'ᵃ': 'a',
  'ᵇ': 'b',
  'ᶜ': 'c',
  'ᵈ': 'd',
  'ᵉ': 'e',
  'ᶠ': 'f',
  'ᵍ': 'g',
  'ʰ': 'h',
  'ⁱ': 'i',
  'ʲ': 'j',
  'ᵏ': 'k',
  'ˡ': 'l',
  'ᵐ': 'm',
  'ⁿ': 'n',
  'ᵒ': 'o',
  'ᵖ': 'p',
  'ʳ': 'r',
  'ˢ': 's',
  'ᵗ': 't',
  'ᵘ': 'u',
  'ᵛ': 'v',
  'ʷ': 'w',
  'ˣ': 'x',
  'ʸ': 'y',
  'ᶻ': 'z',
  'ᴬ': 'A',
  'ᴮ': 'B',
  'ᴰ': 'D',
  'ᴱ': 'E',
  'ᴳ': 'G',
  'ᴴ': 'H',
  'ᴵ': 'I',
  'ᴶ': 'J',
  'ᴷ': 'K',
  'ᴸ': 'L',
  'ᴹ': 'M',
  'ᴺ': 'N',
  'ᴼ': 'O',
  'ᴾ': 'P',
  'ᴿ': 'R',
  'ᵀ': 'T',
  'ᵁ': 'U',
  'ⱽ': 'V',
  'ᵂ': 'W',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '-',
  '₌': '=',
  '₍': '(',
  '₎': ')',
  'ₐ': 'a',
  'ₑ': 'e',
  'ₕ': 'h',
  'ᵢ': 'i',
  'ⱼ': 'j',
  'ₖ': 'k',
  'ₗ': 'l',
  'ₘ': 'm',
  'ₙ': 'n',
  'ₒ': 'o',
  'ₚ': 'p',
  'ᵣ': 'r',
  'ₛ': 's',
  'ₜ': 't',
  'ᵤ': 'u',
  'ᵥ': 'v',
  'ₓ': 'x',
};

const SUP_CHAR_CLASS =
  '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ';
const SUB_CHAR_CLASS = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ';

/**
 * Recovers LaTeX commands accidentally converted to ASCII control characters by naive JSON.parse.
 */
export function repairMangledLatexControlChars(raw: string): string {
  return String(raw || '')
    .replace(/\x0c(rac|orall|box)/g, '\\f$1')
    .replace(/\x08(eta|egin|ar|inom|ig|matrix|mod|ot)/g, '\\b$1')
    .replace(/\x09(o\b|imes\b|heta\b|an\b|anh\b|au\b|ext|ilde|op)/g, '\\t$1')
    .replace(/\x0d(ight|ho|angle|ceil|floor)/g, '\\r$1');
}

function replaceBalancedPrefix(
  input: string,
  prefixRegex: RegExp,
  replacer: (inner: string, fullMatch: string) => string
): string {
  let result = input;
  let safety = 0;
  while (safety < 24) {
    safety++;
    const match = prefixRegex.exec(result);
    if (!match || match.index === undefined) break;
    const openIdx = match.index + match[0].length - 1;
    let depth = 0;
    let closeIdx = -1;
    for (let i = openIdx; i < result.length; i++) {
      if (result[i] === '(') depth++;
      else if (result[i] === ')') {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx === -1) break;
    const inner = result.slice(openIdx + 1, closeIdx);
    const full = result.slice(match.index, closeIdx + 1);
    const replaced = replacer(inner, full);
    result = result.slice(0, match.index) + replaced + result.slice(closeIdx + 1);
  }
  return result;
}

function convertSupRun(run: string): string {
  return [...run].map((ch) => SUPERSCRIPT_MAP[ch] ?? ch).join('');
}

function convertSubRun(run: string): string {
  return [...run].map((ch) => SUBSCRIPT_MAP[ch] ?? ch).join('');
}

function extractBalancedChemMacros(input: string): {
  masked: string;
  macros: string[];
} {
  const macros: string[] = [];
  let out = '';
  let i = 0;

  while (i < input.length) {
    if (
      input[i] === '\\' &&
      (input.startsWith('\\ce{', i) ||
        input.startsWith('\\pu{', i) ||
        /^\\(?:ce|pu)\s+\{/.test(input.slice(i, i + 10)))
    ) {
      const braceStart = input.indexOf('{', i);
      if (braceStart !== -1) {
        let depth = 0;
        let endIdx = -1;
        for (let j = braceStart; j < input.length; j++) {
          if (input[j] === '{') depth++;
          else if (input[j] === '}') {
            depth--;
            if (depth === 0) {
              endIdx = j;
              break;
            }
          }
        }
        if (endIdx !== -1) {
          const macroBody = input.slice(i, endIdx + 1);
          const token = `__MHCHEM_${macros.length}__`;
          macros.push(macroBody);
          out += token;
          i = endIdx + 1;
          continue;
        }
      }
    }
    out += input[i];
    i++;
  }

  return { masked: out, macros };
}

/**
 * Normalizes mixed Unicode/ASCII math notation into crisp KaTeX LaTeX.
 */
export function unicodeMathToLatex(rawExpr: string): string {
  let s = repairMangledLatexControlChars(rawExpr).trim();
  if (!s) return s;

  // Protect \ce{...} and \pu{...} mhchem expressions from algebraic transforms (->, /, etc.)
  const { masked, macros } = extractBalancedChemMacros(s);
  s = masked;

  // Handle nth roots with Unicode superscript index before general superscripts: ⁿ√(aᵐ) or ⁿ√aᵐ or ³√8
  const supRunRe = new RegExp(`([${SUP_CHAR_CLASS}]+)√\\s*\\(([^)]+)\\)`, 'g');
  s = s.replace(supRunRe, (_m, idxSup, inner) => `\\sqrt[${convertSupRun(idxSup)}]{${inner}}`);
  const supRootSimpleRe = new RegExp(
    `([${SUP_CHAR_CLASS}]+)√\\s*([a-zA-Z0-9][${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}]*)`,
    'g'
  );
  s = s.replace(supRootSimpleRe, (_m, idxSup, body) => `\\sqrt[${convertSupRun(idxSup)}]{${body}}`);

  // Handle fractional superscripts like aᵐ/ⁿ or a¹/² -> a^{m/n}, a^{1/2}
  const fracSupRe = new RegExp(
    `([${SUP_CHAR_CLASS}]+)\\s*\\/\\s*([${SUP_CHAR_CLASS}]+)`,
    'g'
  );
  s = s.replace(fracSupRe, (_m, numSup, denSup) => `^{${convertSupRun(numSup)}/${convertSupRun(denSup)}}`);

  // Replace remaining Unicode superscripts & subscripts
  s = s.replace(new RegExp(`[${SUP_CHAR_CLASS}]+`, 'g'), (run) => `^{${convertSupRun(run)}}`);
  s = s.replace(new RegExp(`[${SUB_CHAR_CLASS}]+`, 'g'), (run) => `_{${convertSubRun(run)}}`);

  // Replace common Unicode math symbols
  s = s
    .replace(/→|->/g, ' \\to ')
    .replace(/≤/g, ' \\le ')
    .replace(/≥/g, ' \\ge ')
    .replace(/≠/g, ' \\neq ')
    .replace(/≈/g, ' \\approx ')
    .replace(/×/g, ' \\times ')
    .replace(/÷/g, ' \\div ')
    .replace(/±/g, ' \\pm ')
    .replace(/·/g, ' \\cdot ')
    .replace(/∞/g, '\\infty')
    .replace(/∫/g, '\\int ')
    .replace(/∑/g, '\\sum ')
    .replace(/∏/g, '\\prod ')
    .replace(/π/g, '\\pi ')
    .replace(/θ/g, '\\theta ')
    .replace(/α/g, '\\alpha ')
    .replace(/β/g, '\\beta ')
    .replace(/γ/g, '\\gamma ')
    .replace(/Δ/g, '\\Delta ')
    .replace(/λ/g, '\\lambda ')
    .replace(/μ/g, '\\mu ')
    .replace(/σ/g, '\\sigma ')
    .replace(/ω/g, '\\omega ');

  // Convert sqrt(...) and √(...) and √term
  s = replaceBalancedPrefix(s, /(?:√|\\?sqrt)\s*\(/, (inner) => `\\sqrt{${inner}}`);
  s = s.replace(/√\s*([a-zA-Z0-9]+(?:\^\{[^}]+\}|_\{[^}]+\})?)/g, '\\sqrt{$1}');

  // Convert ^(expr) to ^{expr} and _(expr) to _{expr}
  s = replaceBalancedPrefix(s, /\^\s*\(/, (inner) => `^{${inner}}`);
  s = replaceBalancedPrefix(s, /_\s*\(/, (inner) => `_{${inner}}`);

  // Convert limit notation: lim_{x} \to c^{-} or lim x \to c
  s = s.replace(
    /(?:\\lim|\blim)\s*(?:_\{([^}]+)\}|_([a-zA-Z]))?\s*(?:\\to)\s*([^\s,.;()]+(?:\^\{[^}]+\}|[+-])?)/g,
    (_m, vBraced, vSingle, target) => {
      const v = (vBraced || vSingle || 'x').trim();
      let cleanTarget = target.trim();
      if (/[a-zA-Z0-9][+-]$/.test(cleanTarget)) {
        cleanTarget = cleanTarget.slice(0, -1) + `^{${cleanTarget.slice(-1)}}`;
      }
      return `\\lim_{${v} \\to ${cleanTarget}}`;
    }
  );
  s = s.replace(/(?<!\\)\blim_\{/g, '\\lim_{');

  // Convert d(expr)/dx style derivatives into vertical fractions \frac{d(expr)}{dx}
  s = replaceBalancedPrefix(s, /\bd\s*\(/, (inner) => `__DERIV_OPEN__${inner}__DERIV_CLOSE__`);
  s = s.replace(/__DERIV_OPEN__(.+?)__DERIV_CLOSE__\s*\/\s*(d[a-zA-Z])\b/g, '\\frac{d($1)}{$2}');
  s = s.replace(/__DERIV_OPEN__(.+?)__DERIV_CLOSE__/g, 'd($1)');

  // Simple differential ratios dy/dx, du/dx, df/dt, d/dx
  s = s.replace(/\bd([a-zA-Z]?)\s*\/\s*d([a-zA-Z])\b/g, '\\frac{d$1}{d$2}');

  // Parenthesized fraction followed by prime: (f/g)' -> \left(\frac{f}{g}\right)'
  s = s.replace(
    /\(\s*([a-zA-Z0-9']+)\s*\/\s*([a-zA-Z0-9']+)\s*\)'/g,
    "\\left(\\frac{$1}{$2}\\right)'"
  );

  // log_a(b/c) -> \log_{a}\left(\frac{b}{c}\right)
  s = s.replace(
    /(?<!\\)\blog(_\{[^}]+\}|_[a-zA-Z0-9]+)?\s*\(\s*([a-zA-Z0-9'^{}_+\-* ]+?)\s*\/\s*([a-zA-Z0-9'^{}_+\-* ]+?)\s*\)/g,
    (_m, base, num, den) => `\\log${base || ''}\\left(\\frac{${num.trim()}}{${den.trim()}}\\right)`
  );

  // Coefficient * parenthesized numerator / parenthesized denominator: a(r^{n} - 1)/(r - 1) -> \frac{a(r^{n} - 1)}{r - 1}
  s = s.replace(
    /([a-zA-Z0-9]+(?:\^\{[^}]+\}|_\{[^}]+\})?)\(([^()]{1,45})\)\s*\/\s*\(([^()]{1,45})\)/g,
    '\\frac{$1($2)}{$3}'
  );

  // Parenthesized numerator / denominator: (num)/(den) or (num)/den
  s = s.replace(/\(([^()]{1,45})\)\s*\/\s*\(([^()]{1,45})\)/g, '\\frac{$1}{$2}');
  s = s.replace(
    /\(([^()]{1,45})\)\s*\/\s*([a-zA-Z0-9'^{}_]+)(?!\s*\))/g,
    '\\frac{$1}{$2}'
  );

  // Simple single-token algebraic/numeric fractions inside math: n/2, 1/a^{m}, a^{b}/a^{c}, 1/x
  // Avoid touching fractional exponents inside ^{m/n} or standard measurement units like M/s, g/mol, kJ/mol
  s = s.replace(
    /(?<!\^\{)(?<![\\{a-zA-Z0-9])([a-zA-Z0-9']+(?:\^\{[^}]+\}|_\{[^}]+\}|\^[a-zA-Z0-9])?)\s*\/\s*([a-zA-Z0-9']+(?:\^\{[^}]+\}|_\{[^}]+\}|\^[a-zA-Z0-9])?)(?![a-zA-Z0-9_}\]])/g,
    (full, num: string, den: string) => {
      const unitPair = `${num}/${den}`;
      if (
        /^(?:M\/s|m\/s|km\/h|km\/jam|cm\/s|g\/mol|kg\/mol|kJ\/mol|J\/mol|mol\/L|mol\/kg|g\/mL|g\/cm|kg\/m|L\/mol|N\/m|J\/K|W\/m)$/i.test(
          unitPair
        )
      ) {
        return `\\text{${unitPair}}`;
      }
      return `\\frac{${num}}{${den}}`;
    }
  );

  // Upright standard trig/log function names (not preceded by \), including log_{a} / sin^2
  s = s.replace(
    /(?<!\\)\b(sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|ln|log)(?![a-zA-Z])/g,
    '\\$1'
  );

  s = s.replace(/\s{2,}/g, ' ').trim();

  // Restore protected mhchem macros verbatim
  if (macros.length > 0) {
    s = s.replace(/__MHCHEM_(\d+)__/g, (_m, idxStr) => macros[Number(idxStr)] ?? '');
  }
  return s;
}

const INTRO_PHRASE_REGEX =
  /(?:ditulis|dirumuskan|dinyatakan|diberikan|rumus|persamaan|aturan|teorema|definisi|sifat|hukum|identitas|berlaku|memenuhi|diperoleh|menghasilkan|menjadi|meliputi|adalah|yaitu|yakni|sebagai berikut|misalkan|contoh|penerapan|sehingga|written as|given by|formula|equation|rule|theorem|yields|becomes|namely|is)\s*:?\s*,?\s*$/i;

/**
 * Decides whether a mathematical formula belongs on its own dedicated display line ($$...$$)
 * or is a concise inline symbol/reference exception ($...$).
 */
export function shouldPromoteToDisplayMath(
  rawLatex: string,
  textBefore = '',
  textAfter = '',
  explicitDisplay = false
): boolean {
  if (explicitDisplay) return true;
  const latex = rawLatex.trim();
  if (!latex) return false;

  // Inline relational inequalities/checks (e.g., r != 1, a != 0, a >= 0, n > 1) ALWAYS stay inline
  if (/\\(?:neq|le|ge|approx)\b/.test(latex) || /[<>]/.test(latex.replace(/\\[a-z]+/g, ''))) {
    return false;
  }

  // Atomic symbols / powers / functions without '=' stay inline
  if (!latex.includes('=')) {
    // Exception: one-sided limit or inline expression embedded in directional contrast prose
    const trimmedBefore = textBefore.trimEnd();
    const trimmedAfter = textAfter.trimStart();
    if (
      (trimmedBefore.length > 0 &&
        trimmedAfter.length > 0 &&
        /,\s*$/.test(trimmedBefore) &&
        /^,\s*(?:dan|atau|serta|sedangkan|and|or|while)\b/i.test(trimmedAfter)) ||
      /(?:dari\s+(?:kiri|kanan)|from\s+the\s+(?:left|right)),\s*$/i.test(trimmedBefore)
    ) {
      return false;
    }

    // Substantive standalone expression introduced explicitly
    const hasHeavy = /\\(?:frac|lim|int|sum|prod|sqrt)/.test(latex);
    if (hasHeavy && INTRO_PHRASE_REGEX.test(trimmedBefore)) {
      return true;
    }
    return false;
  }

  // Now latex CONTAINS '=':
  const hasHeavyStructure = /\\(?:frac|lim|int|sum|prod|sqrt|begin)/.test(latex);
  const parts = latex.split('=');
  const rhs = parts[parts.length - 1]?.trim() || '';
  const lhs = parts[0]?.trim() || '';

  // Exception 1: tiny point/constant assignments (x = c, x = 2, r = 1, pH = 7, f'(x) = 0)
  if (
    parts.length === 2 &&
    !hasHeavyStructure &&
    latex.length <= 13 &&
    !/[+\-*/^]/.test(rhs) &&
    !/[+\-*/]/.test(lhs)
  ) {
    return false;
  }

  // Exception 2: "a^b = c jika dan hanya jika \log_a c = b" compact equivalence pair inside "jika dan hanya jika" / "iff"
  const trimmedBefore = textBefore.trimEnd();
  const trimmedAfter = textAfter.trimStart();
  if (
    parts.length === 2 &&
    !hasHeavyStructure &&
    latex.length <= 18 &&
    (/^(?:jika dan hanya jika|iff|if and only if)\b/i.test(trimmedAfter) ||
      /(?:jika dan hanya jika|iff|if and only if)\s*$/i.test(trimmedBefore))
  ) {
    return false;
  }

  // Any real equation or rule with '=' gets its own dedicated Desmos line
  return true;
}

interface RawSegment {
  type: 'text' | 'inline-math' | 'display-math';
  value: string;
}

/**
 * Natural language stop words that can NEVER be part of an algebraic equation LHS/RHS.
 */
const PROSE_STOP_WORDS = new Set([
  // Indonesian
  'dan', 'atau', 'serta', 'sedangkan', 'sehingga', 'karena', 'sebab', 'dengan',
  'untuk', 'pada', 'dari', 'ke', 'di', 'yang', 'adalah', 'merupakan', 'yaitu',
  'yakni', 'jika', 'bila', 'apabila', 'maka', 'ketika', 'saat', 'dalam',
  'oleh', 'agar', 'supaya', 'tidak', 'bukan', 'harus', 'wajib', 'dapat',
  'bisa', 'akan', 'telah', 'sudah', 'masih', 'hanya', 'tepat', 'sama',
  'berbeda', 'sebesar', 'bernilai', 'berjumlah', 'jumlah', 'banyak', 'nilai',
  'basis', 'suku', 'barisan', 'deret', 'beda', 'rasio', 'rumus', 'persamaan',
  'aturan', 'sifat', 'contoh', 'misalnya', 'ditulis', 'memenuhi', 'mencakup',
  'meliputi', 'mengandung', 'membagi', 'antara', 'sekitar', 'konstan', 'tetap',
  'asli', 'ganjil', 'genap', 'positif', 'negatif', 'sebagai', 'berikut',
  'didefinisikan', 'sesuai', 'domainnya', 'argumen', 'perkalian', 'pembagian',
  'pemangkatan', 'pangkat', 'akar', 'pecahan', 'turunan', 'limit', 'fungsi',
  'konstanta', 'variabel', 'penjumlahan', 'pengurangan', 'hasil', 'kali', 'bagi',
  'kiri', 'kanan', 'kedua', 'keduanya', 'masing', 'tiap', 'setiap', 'semua',
  'suatu', 'satu', 'dua', 'tiga', 'bilangan', 'panjang', 'lebar', 'tinggi',
  'luas', 'volume', 'titik', 'garis', 'kurva', 'grafik', 'selisih', 'perbandingan',
  // English
  'and', 'or', 'while', 'where', 'when', 'if', 'then', 'with', 'for', 'from',
  'to', 'in', 'on', 'at', 'by', 'of', 'the', 'an', 'is', 'are', 'was', 'were',
  'that', 'which', 'such', 'as', 'not', 'only', 'equal', 'equals', 'value',
  'number', 'real', 'integer', 'odd', 'even', 'positive', 'negative', 'constant',
  'since', 'because', 'thus', 'hence', 'therefore', 'given', 'written', 'defined',
  'unless', 'until', 'into', 'between', 'around', 'approaches', 'yields',
  // Short prose function words (2-3 letters) that must NOT be mistaken for algebraic products like na, ar, xy
  'ya', 'yg', 'no', 'ok', 'so', 'we', 'he', 'me', 'us', 'it', 'up', 'go', 'do', 'my',
  'itu', 'ini', 'ada', 'apa', 'tak', 'pun', 'dia', 'nya', 'hal', 'bab', 'sub',
  'can', 'all', 'one', 'two', 'has', 'had', 'but', 'use', 'per', 'via', 'how', 'why',
]);

function isMathFunctionHead(word: string): boolean {
  const clean = word.replace(new RegExp(`[${SUB_CHAR_CLASS}${SUP_CHAR_CLASS}_^{}]+$`), '');
  return /^(?:log|ln|exp|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|lim)$/i.test(clean);
}

function isPureMathToken(tok: string): boolean {
  if (!tok) return false;
  if (PROSE_STOP_WORDS.has(tok.toLowerCase())) return false;
  if (/^[+\-*/=≠≤≥<>·×÷^_(){}[\]√∫∑∏]+$/.test(tok)) return true;
  if (isMathFunctionHead(tok)) return true;
  if (new RegExp(`[${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}√^_'/\\\\]`).test(tok)) {
    if (/^https?:|^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(tok)) return false;
    return true;
  }
  if (/^-?\d+(?:[.,]\d+)?$/.test(tok)) return true;
  if (/^[a-zA-Z](?:['′])?$/.test(tok)) return true;
  // 2-letter algebraic products like xy, ab, na, ar, bc (non-stopword)
  if (/^[a-zA-Z]{2}$/.test(tok)) return true;
  // Parenthesized/bracketed algebraic groups with optional leading/trailing factors e.g. (n - 1)b, a(x + y), [2a + (n - 1)b]
  if (
    /^[a-zA-Z0-9]*[([{].*[)\]}][a-zA-Z0-9'"]*$/.test(tok) &&
    /[+\-*/=^0-9]|[a-zA-Z]{1,2}/.test(tok)
  ) {
    return true;
  }
  if (/^(?:pH|pKa|Ksp|Kc|Kp|Ka|Kb|dx|dy|dt|du)$/i.test(tok)) return true;
  return false;
}

/**
 * Checks whether a space-delimited word chunk (inside a candidate equation) can legally belong
 * to a formula, keeping balanced brackets intact.
 */
interface TokenSpan {
  text: string;
  start: number;
  end: number;
  isSpace: boolean;
}

function tokenizePreservingBrackets(input: string): TokenSpan[] {
  const tokens: TokenSpan[] = [];
  let i = 0;
  while (i < input.length) {
    if (/\s/.test(input[i])) {
      const start = i;
      while (i < input.length && /\s/.test(input[i])) i++;
      tokens.push({ text: input.slice(start, i), start, end: i, isSpace: true });
      continue;
    }

    const start = i;
    let parenDepth = 0;
    let bracketDepth = 0;
    let braceDepth = 0;

    while (i < input.length) {
      const ch = input[i];
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']' && bracketDepth > 0) bracketDepth--;
      else if (ch === '{') braceDepth++;
      else if (ch === '}' && braceDepth > 0) braceDepth--;

      const atTop = parenDepth === 0 && bracketDepth === 0 && braceDepth === 0;
      if (atTop && /\s/.test(ch)) break;
      // Treat inline markdown/stabilo delimiters (`==`, `**`, `` ` ``) as token boundaries
      if (atTop && (ch === '`' || (ch === '=' && input[i + 1] === '=') || (ch === '*' && input[i + 1] === '*'))) {
        if (i === start) {
          i += ch === '`' ? 1 : 2;
        }
        break;
      }
      if (atTop && (ch === ',' || ch === ';' || ch === ':' || ch === '.')) {
        // Stop right before trailing punctuation unless '.' is decimal inside digits e.g. 3.14
        if (ch === '.' && i > start && /\d/.test(input[i - 1]) && /\d/.test(input[i + 1] || '')) {
          i++;
          continue;
        }
        if (i === start) {
          i++;
        }
        break;
      }
      i++;
    }

    tokens.push({ text: input.slice(start, i), start, end: i, isSpace: false });
  }
  return tokens;
}

function isRelationAnchor(tok: string): boolean {
  if (tok.includes('==') || tok.includes('->') || tok.includes('=>')) return false;
  return /^(?:=|≠|≤|≥)$/.test(tok) || (tok.length > 1 && /[=≠≤≥]/.test(tok));
}

function isContinuationOperator(tok: string): boolean {
  return /^[+\-*/·×÷=≠≤≥<>→]$/.test(tok);
}

function isInsideRanges(
  start: number,
  end: number,
  ranges: Array<{ start: number; end: number }>
): boolean {
  return ranges.some((r) => start >= r.start && end <= r.end);
}

/**
 * Bidirectional anchor-expansion scanner for plain prose:
 * 1. Anchors on =, ≠, ≤, ≥, → (with `lim`) and expands LEFT + RIGHT across complete algebraic LHS/RHS.
 * 2. Remaining standalone expressions (derivatives, limits, roots, powers, fractions, a - b, f(x), math variables)
 *    are converted consistently to inline or display KaTeX.
 */
function scanPlainTextForMath(
  plain: string,
  suppressDisplayRanges: Array<{ start: number; end: number }> = []
): RawSegment[] {
  if (!plain) return [];

  // Ranges that must never be altered (code `...`, URLs, and == stabilo markers)
  const protectedRanges: Array<{ start: number; end: number }> = [];
  for (const m of plain.matchAll(/`[^`]+`|https?:\/\/\S+/g)) {
    if (m.index !== undefined) {
      protectedRanges.push({ start: m.index, end: m.index + m[0].length });
    }
  }
  for (const m of plain.matchAll(/==/g)) {
    if (m.index !== undefined) {
      protectedRanges.push({ start: m.index, end: m.index + 2 });
    }
  }
  const overlapsProtected = (start: number, end: number) =>
    protectedRanges.some((r) => start < r.end && end > r.start);

  const tokens = tokenizePreservingBrackets(plain);
  const capturedRanges: Array<{ start: number; end: number; isEquation: boolean }> = [];

  const overlapsCaptured = (start: number, end: number) =>
    capturedRanges.some((r) => start < r.end && end > r.start);

  // PASS 0: Capture explicit naked \ce{...} or \pu{...} chemical macros in plain prose
  for (let i = 0; i < plain.length; i++) {
    if (
      plain[i] === '\\' &&
      (plain.startsWith('\\ce{', i) ||
        plain.startsWith('\\pu{', i) ||
        /^\\(?:ce|pu)\s+\{/.test(plain.slice(i, i + 10)))
    ) {
      const braceStart = plain.indexOf('{', i);
      if (braceStart !== -1) {
        let depth = 0;
        let endIdx = -1;
        for (let j = braceStart; j < plain.length; j++) {
          if (plain[j] === '{') depth++;
          else if (plain[j] === '}') {
            depth--;
            if (depth === 0) {
              endIdx = j;
              break;
            }
          }
        }
        if (endIdx !== -1 && !overlapsProtected(i, endIdx + 1)) {
          capturedRanges.push({ start: i, end: endIdx + 1, isEquation: false });
          i = endIdx;
        }
      }
    }
  }

  // PASS 1: Bidirectional expansion from equation/relation anchors (=, ≠, ≤, ≥)
  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    if (tok.isSpace) continue;
    if (!isRelationAnchor(tok.text)) continue;
    if (overlapsProtected(tok.start, tok.end) || overlapsCaptured(tok.start, tok.end)) continue;

    // Expand LEFT across math tokens
    let leftIdx = idx;
    let cursor = idx - 1;
    let expectOperand = tok.text === '=' || isContinuationOperator(tok.text);

    // If the anchor token itself has attached LHS (e.g. "x=c" with no spaces)
    const anchorStartsWithEq = /^[=≠≤≥]/.test(tok.text);
    if (!anchorStartsWithEq) {
      // Check if attached LHS inside tok is valid
      expectOperand = false;
    }

    while (cursor >= 0) {
      const t = tokens[cursor];
      if (t.isSpace) {
        cursor--;
        continue;
      }
      if (overlapsProtected(t.start, t.end) || overlapsCaptured(t.start, t.end)) break;
      if (/^[.,;:!?]+$/.test(t.text)) break;
      if (PROSE_STOP_WORDS.has(t.text.toLowerCase())) break;

      if (isContinuationOperator(t.text)) {
        // An operator on the left means there MUST be an operand further left
        let peek = cursor - 1;
        while (peek >= 0 && tokens[peek].isSpace) peek--;
        if (peek < 0 || !isPureMathToken(tokens[peek].text) || PROSE_STOP_WORDS.has(tokens[peek].text.toLowerCase())) {
          break;
        }
        leftIdx = cursor;
        expectOperand = true;
        cursor--;
        continue;
      }

      if (isPureMathToken(t.text)) {
        if (expectOperand || isMathFunctionHead(t.text)) {
          leftIdx = cursor;
          expectOperand = false;
          cursor--;
          continue;
        }
        break;
      }

      break;
    }

    // Expand RIGHT across math tokens & chained '='
    let rightIdx = idx;
    cursor = idx + 1;
    let afterAnchorNeedOperand = /[=≠≤≥+\-*/·×÷]$/.test(tok.text);
    let lastWasFuncHead = isMathFunctionHead(tok.text);

    while (cursor < tokens.length) {
      const t = tokens[cursor];
      if (t.isSpace) {
        cursor++;
        continue;
      }
      if (overlapsProtected(t.start, t.end)) break;
      if (/^[.,;:!?]+$/.test(t.text)) break;
      if (PROSE_STOP_WORDS.has(t.text.toLowerCase())) break;

      if (isContinuationOperator(t.text)) {
        let peek = cursor + 1;
        while (peek < tokens.length && tokens[peek].isSpace) peek++;
        if (peek >= tokens.length || !isPureMathToken(tokens[peek].text)) {
          break;
        }
        rightIdx = cursor;
        afterAnchorNeedOperand = true;
        lastWasFuncHead = false;
        cursor++;
        continue;
      }

      if (isPureMathToken(t.text)) {
        if (afterAnchorNeedOperand || lastWasFuncHead) {
          rightIdx = cursor;
          afterAnchorNeedOperand = /[=≠≤≥+\-*/·×÷]$/.test(t.text);
          lastWasFuncHead = isMathFunctionHead(t.text);
          cursor++;
          continue;
        }
        if (/^[(\[{]/.test(t.text) || new RegExp(`^[a-zA-Z](?:[${SUP_CHAR_CLASS}^]|$)`).test(t.text)) {
          let peek = cursor + 1;
          while (peek < tokens.length && tokens[peek].isSpace) peek++;
          const nextNonSpace = peek < tokens.length ? tokens[peek].text : '';
          if (
            /^[(\[{]/.test(t.text) ||
            new RegExp(`[${SUP_CHAR_CLASS}^_]`).test(t.text) ||
            isContinuationOperator(nextNonSpace) ||
            isMathFunctionHead(t.text)
          ) {
            rightIdx = cursor;
            afterAnchorNeedOperand = false;
            lastWasFuncHead = isMathFunctionHead(t.text);
            cursor++;
            continue;
          }
        }
        break;
      }

      break;
    }

    const startOffset = tokens[leftIdx].start;
    const endOffset = tokens[rightIdx].end;
    const snippet = plain.slice(startOffset, endOffset).trim();

    if (!snippet || snippet.length < 3) continue;
    capturedRanges.push({ start: startOffset, end: endOffset, isEquation: true });
  }

  // PASS 2: Scan remaining non-equation spans for limits, derivatives, binary math expressions (a - b, aⁿ - bⁿ), roots, powers, functions, and contextual math variables
  const secondaryRegex = new RegExp(
    [
      // Limits without '=' e.g. limₓ→c⁻ f(x)
      String.raw`(?:\\?lim(?:_\{[^}]+\}|_[a-zA-Z0-9]+|[${SUB_CHAR_CLASS}]+)?\s*(?:→|->|\\to)\s*[^\s,;.)]+(?:\s+[a-zA-Z](?:['′])?(?:\([^)]+\))?)?)`,
      // Derivatives without '=' e.g. d(sin x)/dx, dy/dx
      String.raw`(?:d\([^)\n]+(?:\([^)\n]*\)[^)\n]*)?\)\s*\/\s*d[a-zA-Z]|\bdy\s*\/\s*dx\b)`,
      // Binary/chained math expressions with +, -, ·, ×, / between valid math operands (e.g. a - b, aⁿ - bⁿ, a + b, n/2, (aᵇ)ᶜ, 1/aᵐ)
      String.raw`(?:(?:\([a-zA-Z0-9${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}+\-*/^· ]+\)(?:[${SUP_CHAR_CLASS}^']+[a-zA-Z0-9${SUP_CHAR_CLASS}{}]*)|\((?=[^()\n]*(?:\s[+\-*/·]\s|[${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}^_]))[a-zA-Z0-9${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}+\-*/^· ]+\)|\blog(?:_[a-zA-Z0-9]+|[${SUB_CHAR_CLASS}]+)\s+[a-zA-Z0-9]+|(?:[${SUP_CHAR_CLASS}]+)?√(?:\([^)\n]+\)|[a-zA-Z0-9${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}]+)|[a-zA-Z][${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}]+(?:\s*\/\s*[a-zA-Z0-9${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}]+)?|[a-zA-Z]\^(?:\{[^}]+\}|\([^)]+\)|[0-9a-zA-Z]+)|\b[a-zA-Z0-9]+\/[a-zA-Z0-9${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}]+|\b[a-zA-Z]\b(?=\s+[+\-·×÷]\s+[a-zA-Z](?![a-zA-Z])))(?:\s+[+\-·×÷]\s+(?:(?:\d+(?:\.\d+)?(?![a-zA-Z])|\d*[a-zA-Z](?![a-zA-Z]))[${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}^_{}()]*|\([^)\n]+\)))*)`,
      // Standalone function calls f(x), g(x), f'(x)
      String.raw`(?:\b[fghpquvy](?:['′])?\([a-zA-Z0-9+\-*/^'()\s]{1,18}\))`,
      // Standalone math variables surrounded by spaces/punctuation in clear math prose
      String.raw`(?<=[\s(,])(?:x|y|z|c|b|r|n|L|K)(?=[,\s.);:])`,
    ].join('|'),
    'g'
  );

  for (const m of plain.matchAll(secondaryRegex)) {
    const start = m.index ?? 0;
    const raw = m[0];
    const end = start + raw.length;
    if (!raw || overlapsProtected(start, end) || overlapsCaptured(start, end)) continue;

    // Guard against dates/ratios/text slashes and common science units (M/s, g/mol, mol/L, kJ/mol, m/s)
    if (
      /^[a-zA-Z]+\/[a-zA-Z]+$/.test(raw) &&
      (raw.split('/').some((p) => p.length > 2) ||
        /^(?:M\/s|m\/s|g\/L|L\/s|A\/m|V\/m|N\/m|J\/K|J\/g|C\/s|Pa\/s)$/i.test(raw))
    ) {
      continue;
    }
    // Guard against prose hyphenation or plain multi-letter words inside parens
    if (/^\([^()]+\)$/.test(raw) && !/[+\-*/^_√]/.test(raw) && !new RegExp(`[${SUP_CHAR_CLASS}${SUB_CHAR_CLASS}]`).test(raw)) {
      continue;
    }
    if (/^\d+\/\d+$/.test(raw)) {
      const before = plain.slice(Math.max(0, start - 28), start);
      const [numStr, denStr] = raw.split('/');
      const numVal = Number(numStr);
      const denVal = Number(denStr);
      if (
        numStr.length === 4 &&
        denStr.length === 4 &&
        numVal >= 1900 &&
        numVal <= 2100 &&
        denVal === numVal + 1
      ) {
        continue;
      }
      if (/\b(?:Likert|Bab|Hal|Page|Skor|Slot|Semester|Ganjil|Genap|Tahun|TA|Ajaran|Kelas|Soal)\s+$/i.test(before)) {
        continue;
      }
    }

    // Guard for bare single-letter variable match
    if (/^[xyzcbrnLK]$/.test(raw)) {
      const before = plain.slice(Math.max(0, start - 24), start);
      const after = plain.slice(end, end + 24);
      if (/\b(?:bab|bagian|poin|opsi|pilihan|huruf|vitamin|kelas|part|option|step)\s+$/i.test(before)) {
        continue;
      }
      if (
        !/(=|≠|≤|≥|→|lim|fungsi|variabel|bilangan|titik|mendekati|turunan|integral|sumbu|nilai|sekitar|konstanta|pangkat|kurva|grafik|beda|rasio|suku|asli|ganjil|genap|basis|value|variable|approaches|function|point|derivative)/i.test(
          before + ' ' + after
        )
      ) {
        continue;
      }
    }

    capturedRanges.push({ start, end, isEquation: false });
  }

  // Sort non-overlapping captured ranges chronologically
  capturedRanges.sort((a, b) => a.start - b.start);

  const out: RawSegment[] = [];
  let cursor = 0;

  for (const r of capturedRanges) {
    if (r.start < cursor) continue;
    if (r.start > cursor) {
      out.push({ type: 'text', value: plain.slice(cursor, r.start) });
    }
    const raw = plain.slice(r.start, r.end);
    const latex = unicodeMathToLatex(raw);
    const beforeCtx = plain.slice(Math.max(0, r.start - 65), r.start);
    const afterCtx = plain.slice(r.end, r.end + 65);
    const insideHighlight = isInsideRanges(r.start, r.end, suppressDisplayRanges);
    const promote = insideHighlight ? false : shouldPromoteToDisplayMath(latex, beforeCtx, afterCtx, false);

    out.push({
      type: promote ? 'display-math' : 'inline-math',
      value: latex,
    });
    cursor = r.end;
  }

  if (cursor < plain.length) {
    out.push({ type: 'text', value: plain.slice(cursor) });
  }

  return out;
}

/**
 * Splits a block string into ordered text / inline-math / display-math segments,
 * respecting explicit $$...$$, \[...\], $...$, \(...\), and upgrading plain-text formulas.
 */
export function segmentProseAndMath(rawInput: string): RawSegment[] {
  let text = repairMangledLatexControlChars(rawInput);

  // Normalize \[ ... \] and \( ... \) into $$ ... $$ and $ ... $
  text = text
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `\n$$${inner.trim()}$$\n`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner.trim()}$`);

  // Track ==...== stabilo highlight spans so inline formulas inside highlights stay inline
  const highlightRanges: Array<{ start: number; end: number }> = [];
  for (const hm of text.matchAll(/(?<!=)==(?!=)([^\n]+?)(?<!=)==(?!=)/g)) {
    if (hm.index !== undefined) {
      highlightRanges.push({ start: hm.index, end: hm.index + hm[0].length });
    }
  }

  const sliceHighlights = (sliceStart: number, sliceEnd: number) =>
    highlightRanges
      .filter((r) => r.end > sliceStart && r.start < sliceEnd)
      .map((r) => ({
        start: Math.max(0, r.start - sliceStart),
        end: Math.min(sliceEnd - sliceStart, r.end - sliceStart),
      }));

  // Split by explicit $$...$$ and $...$ (avoid matching currency like $50 or $12.99)
  const explicitMathRegex = /\$\$([\s\S]+?)\$\$|\$([^\n$]{1,240}?)\$/g;
  const preliminary: RawSegment[] = [];
  let cursor = 0;

  for (const m of text.matchAll(explicitMathRegex)) {
    const start = m.index ?? 0;
    const isDisplay = typeof m[1] === 'string';
    const rawBody = (isDisplay ? m[1] : m[2]) ?? '';

    if (!isDisplay && /^\d[\d.,]*(?:\s|$)/.test(rawBody.trim())) {
      continue;
    }

    if (start > cursor) {
      preliminary.push(
        ...scanPlainTextForMath(text.slice(cursor, start), sliceHighlights(cursor, start))
      );
    }

    const latex = unicodeMathToLatex(rawBody);
    const beforeCtx = text.slice(Math.max(0, start - 65), start);
    const afterCtx = text.slice(start + m[0].length, start + m[0].length + 65);
    const insideHighlight = !isDisplay && isInsideRanges(start, start + m[0].length, highlightRanges);
    const promote = insideHighlight
      ? false
      : shouldPromoteToDisplayMath(latex, beforeCtx, afterCtx, isDisplay);

    preliminary.push({
      type: promote ? 'display-math' : 'inline-math',
      value: latex,
    });
    cursor = start + m[0].length;
  }

  if (cursor < text.length) {
    preliminary.push(...scanPlainTextForMath(text.slice(cursor), sliceHighlights(cursor, text.length)));
  }

  return preliminary;
}

/**
 * Parses single-segment inline `code` and single-*italic* decorations, leaving `==` and `**`
 * to be folded globally across inline-math tokens by `finalizeInlineTokens`.
 */
function parseInlineDecorations(text: string): InlineToken[] {
  if (!text) return [];
  const tokenRegex = /(`[^`\n]+`|(?<!\*)\*(?!\*)[^*\n]+(?<!\*)\*(?!\*))/g;
  const parts = text.split(tokenRegex);
  const tokens: InlineToken[] = [];

  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      tokens.push({
        type: 'code',
        value: part.slice(1, -1),
      });
    } else if (
      part.startsWith('*') &&
      part.endsWith('*') &&
      !part.startsWith('**') &&
      !part.endsWith('**') &&
      part.length > 2
    ) {
      tokens.push({
        type: 'italic',
        children: parseInlineDecorations(part.slice(1, -1)),
      });
    } else {
      tokens.push({ type: 'text', value: part });
    }
  }

  return tokens;
}

/**
 * Folds delimiter pairs (`==` or `**`) that span across interleaved `inline-math` / `code` / inline tokens
 * (for example `==guaranteed $O(n \log n)$ time, $O(n)$ auxiliary space==`).
 */
function foldCrossTokenDelimiter(
  tokens: InlineToken[],
  marker: '==' | '**',
  wrapType: 'highlight' | 'bold'
): InlineToken[] {
  // Recurse into child-bearing tokens first
  const normalized = tokens.map((tok): InlineToken => {
    if (tok.type === 'highlight' || tok.type === 'bold' || tok.type === 'italic') {
      return { ...tok, children: foldCrossTokenDelimiter(tok.children, marker, wrapType) };
    }
    return tok;
  });

  type Piece = { kind: 'marker' } | { kind: 'token'; token: InlineToken };
  const pieces: Piece[] = [];

  for (const tok of normalized) {
    if (tok.type !== 'text' || !tok.value.includes(marker)) {
      pieces.push({ kind: 'token', token: tok });
      continue;
    }

    const val = tok.value;
    let pos = 0;
    while (pos < val.length) {
      const idx = val.indexOf(marker, pos);
      if (idx === -1) {
        if (pos < val.length) {
          pieces.push({ kind: 'token', token: { type: 'text', value: val.slice(pos) } });
        }
        break;
      }
      // Avoid splitting triple markers like '===' or '***'
      const markerChar = marker[0];
      if (val[idx + 2] === markerChar || (idx > 0 && val[idx - 1] === markerChar)) {
        const endRun = idx + 3;
        pieces.push({ kind: 'token', token: { type: 'text', value: val.slice(pos, endRun) } });
        pos = endRun;
        continue;
      }
      if (idx > pos) {
        pieces.push({ kind: 'token', token: { type: 'text', value: val.slice(pos, idx) } });
      }
      pieces.push({ kind: 'marker' });
      pos = idx + marker.length;
    }
  }

  const out: InlineToken[] = [];
  let i = 0;
  while (i < pieces.length) {
    const cur = pieces[i];
    if (cur.kind === 'token') {
      out.push(cur.token);
      i++;
      continue;
    }

    // Opening marker: look for matching closing marker in remaining pieces
    let closeIdx = -1;
    for (let j = i + 1; j < pieces.length; j++) {
      if (pieces[j].kind === 'marker') {
        closeIdx = j;
        break;
      }
    }

    if (closeIdx !== -1 && closeIdx > i + 1) {
      const inner = pieces
        .slice(i + 1, closeIdx)
        .filter((p): p is { kind: 'token'; token: InlineToken } => p.kind === 'token')
        .map((p) => p.token);
      out.push({
        type: wrapType,
        children: foldCrossTokenDelimiter(inner, marker, wrapType),
      });
      i = closeIdx + 1;
    } else {
      // Unpaired marker -> emit as literal text
      out.push({ type: 'text', value: marker });
      i++;
    }
  }

  return out;
}

function finalizeInlineTokens(tokens: InlineToken[]): InlineToken[] {
  const afterHighlight = foldCrossTokenDelimiter(tokens, '==', 'highlight');
  return foldCrossTokenDelimiter(afterHighlight, '**', 'bold');
}

/**
 * Converts a paragraph/line into a clean sequence of paragraph + dedicated math-group blocks,
 * guaranteeing that promoted/display formulas ALWAYS sit on their own separate rows and
 * eliminating awkward orphan punctuation or dangling connectors.
 */
function buildBlocksFromProseUnit(rawText: string, inlineOnly = false): RichBlock[] {
  const segments = segmentProseAndMath(rawText);

  if (inlineOnly) {
    const tokens: InlineToken[] = [];
    for (const seg of segments) {
      if (seg.type === 'text') {
        tokens.push(...parseInlineDecorations(seg.value));
      } else {
        tokens.push({ type: 'inline-math', latex: seg.value });
      }
    }
    const finalized = finalizeInlineTokens(tokens);
    return finalized.length > 0 ? [{ type: 'paragraph', tokens: finalized }] : [];
  }

  const cleaned: RawSegment[] = segments.map((s) => ({ ...s }));
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i].type !== 'display-math') continue;

    const next = cleaned[i + 1];
    if (next && next.type === 'text') {
      const nextAfter = cleaned[i + 2];
      const trimmed = next.value.trim();

      if (
        nextAfter &&
        nextAfter.type === 'display-math' &&
        /^(?:[,;]?\s*(?:dan|serta|atau|and|or)?\s*[,;]?)$/i.test(trimmed)
      ) {
        next.value = '';
      } else {
        next.value = next.value.replace(/^\s*[.,;:]+\s*/, '').trimStart();
      }
    }

    const prev = cleaned[i - 1];
    if (prev && prev.type === 'text') {
      if (/\s*,\s*$/.test(prev.value)) {
        prev.value = prev.value.replace(/\s*,\s*$/, ':');
      } else {
        prev.value = prev.value.replace(/\s+$/, '');
      }
    }
  }

  const blocks: RichBlock[] = [];
  let currentInline: InlineToken[] = [];
  let pendingEqs: string[] = [];

  const flushInline = () => {
    if (currentInline.length === 0) return;
    const finalized = finalizeInlineTokens(currentInline);
    const hasContent = finalized.some((t) =>
      t.type === 'text' ? t.value.trim().length > 0 : true
    );
    if (hasContent) {
      blocks.push({ type: 'paragraph', tokens: finalized });
    }
    currentInline = [];
  };

  const flushEqs = () => {
    if (pendingEqs.length === 0) return;
    blocks.push({ type: 'math-group', equations: pendingEqs });
    pendingEqs = [];
  };

  for (const seg of cleaned) {
    if (seg.type === 'display-math') {
      flushInline();
      pendingEqs.push(seg.value);
    } else if (seg.type === 'inline-math') {
      flushEqs();
      currentInline.push({ type: 'inline-math', latex: seg.value });
    } else {
      if (!seg.value.trim()) continue;
      flushEqs();
      currentInline.push(...parseInlineDecorations(seg.value));
    }
  }

  flushInline();
  flushEqs();
  return blocks;
}

/**
 * Expands squished single-line Markdown tables such as:
 *   "| Col A | Col B | |---|---:| | 1 | 2 |" or "...: | Col A | ... ||---|"
 * into clean line-separated Markdown table blocks so both renderer & linter handle them reliably.
 */
export function expandCollapsedMarkdownTables(rawText: string): string {
  if (!rawText || !rawText.includes('|')) return rawText;

  return rawText
    .split('\n')
    .map((line) => {
      if (!/\|(?:\s*:?-{2,}:?\s*\|){2,}/.test(line)) {
        return line;
      }
      let out = line;
      // Break intro prose before the first pipe if preceded by text (e.g. "berikut: | Col 1 | ...")
      out = out.replace(/^([^\n|]+?)\s+(\|[^|]+\|)/, '$1\n\n$2');
      // Break double-pipe row boundaries ("| |---", "||---", "| | 1 |", "---| | 1")
      out = out.replace(/\|\s*\|/g, '|\n|');
      // Break trailing prose after the final closing pipe
      out = out.replace(/(\|[^\n]*\|)\s+([^|\n]+)$/, '$1\n\n$2');
      return out;
    })
    .join('\n');
}

function isMarkdownTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitMarkdownTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function parseTableAlignments(sepLine: string): Array<'left' | 'center' | 'right'> {
  return splitMarkdownTableRow(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function inlineTokensForCell(cellText: string): InlineToken[] {
  const blocks = buildBlocksFromProseUnit(cellText, true);
  if (blocks[0]?.type === 'paragraph') {
    return blocks[0].tokens;
  }
  return cellText ? [{ type: 'text', value: cellText }] : [];
}

/**
 * Full block-level parser for Study Guides, Materials, Explanations, Flashcards, and Tutor replies.
 */
export function parseRichStudyContent(
  rawText: string,
  options?: { inlineOnly?: boolean }
): RichBlock[] {
  const inlineOnly = Boolean(options?.inlineOnly);
  const preExpanded = expandCollapsedMarkdownTables(
    repairMangledLatexControlChars(String(rawText || '')).replace(/\r\n/g, '\n')
  );
  const normalized = preExpanded;

  if (!normalized.trim()) return [];

  if (inlineOnly) {
    return buildBlocksFromProseUnit(normalized.replace(/\n+/g, ' '), true);
  }

  const lines = normalized.split('\n');
  const blocks: RichBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Multi-line $$ ... $$ display block
    if (trimmed.startsWith('$$')) {
      let mathAcc = trimmed.slice(2);
      if (mathAcc.includes('$$')) {
        const inner = mathAcc.slice(0, mathAcc.indexOf('$$')).trim();
        const rest = mathAcc.slice(mathAcc.indexOf('$$') + 2).trim();
        if (inner) blocks.push({ type: 'math-group', equations: [unicodeMathToLatex(inner)] });
        if (rest) blocks.push(...buildBlocksFromProseUnit(rest, false));
        i++;
        continue;
      }
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        const endIdx = nextLine.indexOf('$$');
        if (endIdx !== -1) {
          mathAcc += '\n' + nextLine.slice(0, endIdx);
          i++;
          break;
        }
        mathAcc += '\n' + nextLine;
        i++;
      }
      if (mathAcc.trim()) {
        blocks.push({
          type: 'math-group',
          equations: [unicodeMathToLatex(mathAcc.trim())],
        });
      }
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const hBlocks = buildBlocksFromProseUnit(headingMatch[2].trim(), true);
      const tokens = hBlocks[0]?.type === 'paragraph' ? hBlocks[0].tokens : [];
      blocks.push({ type: 'heading', level: headingMatch[1].length, tokens });
      i++;
      continue;
    }

    // Blockquotes
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({
        type: 'quote',
        blocks: buildBlocksFromProseUnit(quoteLines.join(' '), false),
      });
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: RichBlock[][] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*•]\s+/, '');
        items.push(buildBlocksFromProseUnit(itemText, false));
        i++;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: RichBlock[][] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+[.)]\s+/, '');
        items.push(buildBlocksFromProseUnit(itemText, false));
        i++;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Markdown table: header line with pipes followed by |---|---| separator line
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isMarkdownTableSeparatorLine(lines[i + 1])
    ) {
      const headerCells = splitMarkdownTableRow(trimmed);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;
      const bodyRows: InlineToken[][][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes('|')) break;
        const rowCells = splitMarkdownTableRow(rowLine);
        const padded = headerCells.map((_, cIdx) =>
          inlineTokensForCell(rowCells[cIdx] ?? '')
        );
        bodyRows.push(padded);
        i++;
      }
      blocks.push({
        type: 'table',
        headers: headerCells.map((h) => inlineTokensForCell(h)),
        alignments,
        rows: bodyRows,
      });
      continue;
    }

    // Standard paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith('$$') ||
        /^#{1,4}\s+/.test(cur) ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+[.)]\s+/.test(cur) ||
        cur.startsWith('>') ||
        (cur.includes('|') &&
          i + 1 < lines.length &&
          isMarkdownTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }

    if (paraLines.length > 0) {
      const unitBlocks = buildBlocksFromProseUnit(paraLines.join(' '), false);
      for (const b of unitBlocks) {
        const last = blocks[blocks.length - 1];
        if (b.type === 'math-group' && last?.type === 'math-group') {
          last.equations.push(...b.equations);
        } else {
          blocks.push(b);
        }
      }
    }
  }

  return blocks;
}

/**
 * Strips all ==...== yellow highlight markers from material text.
 */
export function stripStabiloHighlights(rawText: string): string {
  return rawText.replace(/==([^=\n]+)==/g, '$1');
}

/**
 * Deterministically wraps high-signal core concepts, rules, definitions, and critical conditions
 * in ==...== yellow stabilo markers for raw uploaded study materials.
 */
export function autoHighlightMaterialText(rawText: string): string {
  if (!rawText.trim()) return rawText;

  const clean = stripStabiloHighlights(rawText);
  const cueRegex =
    /\b(menyatakan|adalah|merupakan|berarti|disebut|berfungsi|berperan|harus|wajib|syarat|penting|utama|kunci|teorema|hukum|aturan|prinsip|berbanding|sebanding|optimal|terdenaturasi|tidak ada|jika dan hanya jika|means|defined as|states that|must|key|critical|guaranteed|optimal|if and only if)\b/i;

  return clean
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('$$') || trimmed.startsWith('#')) return line;

      const sentences = line.split(/(?<=[.;])\s+/);
      let highlightedInLine = 0;

      return sentences
        .map((sentence) => {
          if (highlightedInLine >= 1) return sentence;
          if (!cueRegex.test(sentence)) return sentence;
          if ((sentence.match(/[$=]/g) || []).length >= 3) return sentence;

          const match = cueRegex.exec(sentence);
          if (!match || match.index === undefined) return sentence;

          const startIdx = Math.max(0, sentence.lastIndexOf(',', match.index) + 1);
          let endIdx = sentence.indexOf(',', match.index + match[0].length);
          if (endIdx === -1) {
            endIdx = sentence.search(/[.;:]\s*$/);
            if (endIdx === -1) endIdx = sentence.length;
          }

          let slice = sentence.slice(startIdx, endIdx).trim();
          if (slice.length < 16) return sentence;
          if (slice.length > 88) {
            const cuePart = sentence.slice(match.index).trim();
            const words = cuePart.split(/\s+/).slice(0, 9).join(' ').replace(/[.,;:]+$/, '');
            if (words.length < 16) return sentence;
            slice = words;
          }

          if ((slice.match(/\$/g) || []).length % 2 !== 0) return sentence;

          const idxInSentence = sentence.indexOf(slice);
          if (idxInSentence === -1) return sentence;

          highlightedInLine++;
          return (
            sentence.slice(0, idxInSentence) +
            `==${slice}==` +
            sentence.slice(idxInSentence + slice.length)
          );
        })
        .join(' ');
    })
    .join('\n');
}

/**
 * Safe recursive-descent mathematical expression evaluator.
 * Supports multivariable calculus (x, y, z, t, theta, r, u, v, and slider params),
 * constants (pi, e, tau), operators (+, -, *, /, ^), commas for multi-arg functions,
 * and functions: sin, cos, tan, asin, acos, atan, atan2, sinh, cosh, tanh,
 * sec, csc, cot, sqrt, cbrt, abs, log, log10, log2, ln, exp, floor, ceil, round,
 * sign, min, max.
 * Zero eval() or Function() usage.
 */

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

const BUILTIN_FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'sec',
  'csc',
  'cot',
  'sqrt',
  'cbrt',
  'abs',
  'log',
  'log10',
  'log2',
  'ln',
  'exp',
  'floor',
  'ceil',
  'round',
  'sign',
  'min',
  'max',
]);

function normalizeMathPrefix(expr: string): string {
  return expr
    .replace(/\u2212/g, '-') // Unicode minus
    .replace(/θ/g, 'theta')
    .replace(/π/g, 'pi')
    .replace(/\*\*/g, '^')
    .replace(/^(?:y|z|r|dy\/dx|f\s*\([^)]*\)|g\s*\([^)]*\)|h\s*\([^)]*\))\s*=\s*/i, '')
    .trim();
}

function tokenize(input: string, varNames: Set<string>): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const cleaned = normalizeMathPrefix(input);

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) {
        if (cleaned[i] === '.') dotCount++;
        numStr += cleaned[i++];
      }
      if (dotCount > 1) return [];
      const parsed = Number(numStr);
      if (Number.isNaN(parsed)) return [];
      tokens.push({ type: 'num', value: parsed });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < cleaned.length && /[a-zA-Z0-9_]/.test(cleaned[i])) {
        ident += cleaned[i++];
      }
      const lower = ident.toLowerCase();
      tokens.push({ type: 'ident', value: lower });
      continue;
    }

    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }

    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    return [];
  }

  // Insert implicit multiplication for cases like `2 x`, `2 (`, `) (`, `x (`, `x y`, `2 sin(x)`
  const expanded: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const cur = tokens[idx];
    const prev = expanded[expanded.length - 1];
    if (prev) {
      const prevIsValue =
        prev.type === 'num' ||
        (prev.type === 'paren' && prev.value === ')') ||
        (prev.type === 'ident' &&
          !BUILTIN_FUNCTIONS.has(prev.value) &&
          (varNames.has(prev.value) || prev.value === 'pi' || prev.value === 'e' || prev.value === 'tau'));
      const curStartsValue =
        cur.type === 'num' ||
        cur.type === 'ident' ||
        (cur.type === 'paren' && cur.value === '(');
      if (prevIsValue && curStartsValue) {
        expanded.push({ type: 'op', value: '*' });
      }
    }
    expanded.push(cur);
  }

  return expanded;
}

const DEFAULT_VARS = new Set(['x', 'y', 'z', 't', 'theta', 'r', 'u', 'v', 'a', 'b', 'c', 'k', 'n']);

export function evaluateMultivariableExpression(
  expr: string,
  vars: Record<string, number>
): number | null {
  if (!expr || typeof expr !== 'string' || expr.length > 320) return null;

  const lowerVars: Record<string, number> = {};
  const varSet = new Set(DEFAULT_VARS);
  for (const [k, v] of Object.entries(vars)) {
    const lk = k.toLowerCase();
    lowerVars[lk] = v;
    varSet.add(lk);
  }

  const tokens = tokenize(expr, varSet);
  if (tokens.length === 0) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '+' || (peek() as { value: string }).value === '-')
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    while (
      peek()?.type === 'op' &&
      ((peek() as { value: string }).value === '*' || (peek() as { value: string }).value === '/')
    ) {
      const op = (consume() as { value: string }).value;
      const right = parseUnary();
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op') {
      const op = (peek() as { value: string }).value;
      if (op === '+' || op === '-') {
        consume();
        const val = parseUnary();
        return op === '-' ? -val : val;
      }
    }
    return parsePower();
  }

  function parsePower(): number {
    const base = parsePrimary();
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      consume();
      const exp = parseUnary();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) return NaN;

    if (tok.type === 'num') {
      consume();
      return tok.value;
    }

    if (tok.type === 'paren' && tok.value === '(') {
      consume();
      const inner = parseExpression();
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === ')') {
        consume();
      } else {
        return NaN;
      }
      return inner;
    }

    if (tok.type === 'ident') {
      consume();
      const name = tok.value;

      // Function call if followed by '('
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === '(') {
        consume();
        const args: number[] = [];
        if (!(peek()?.type === 'paren' && (peek() as { value: string }).value === ')')) {
          args.push(parseExpression());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseExpression());
          }
        }
        if (peek()?.type === 'paren' && (peek() as { value: string }).value === ')') {
          consume();
        } else {
          return NaN;
        }

        const a0 = args[0] ?? NaN;
        const a1 = args[1] ?? NaN;

        switch (name) {
          case 'sin':
            return Math.sin(a0);
          case 'cos':
            return Math.cos(a0);
          case 'tan':
            return Math.tan(a0);
          case 'asin':
            return Math.asin(a0);
          case 'acos':
            return Math.acos(a0);
          case 'atan':
            return Math.atan(a0);
          case 'atan2':
            return args.length >= 2 ? Math.atan2(a0, a1) : NaN;
          case 'sinh':
            return Math.sinh(a0);
          case 'cosh':
            return Math.cosh(a0);
          case 'tanh':
            return Math.tanh(a0);
          case 'sec':
            return 1 / Math.cos(a0);
          case 'csc':
            return 1 / Math.sin(a0);
          case 'cot':
            return 1 / Math.tan(a0);
          case 'sqrt':
            return Math.sqrt(a0);
          case 'cbrt':
            return Math.cbrt(a0);
          case 'abs':
            return Math.abs(a0);
          case 'log':
          case 'log10':
            return Math.log10(a0);
          case 'log2':
            return Math.log2(a0);
          case 'ln':
            return Math.log(a0);
          case 'exp':
            return Math.exp(a0);
          case 'floor':
            return Math.floor(a0);
          case 'ceil':
            return Math.ceil(a0);
          case 'round':
            return Math.round(a0);
          case 'sign':
            return Math.sign(a0);
          case 'min':
            return args.length > 0 ? Math.min(...args) : NaN;
          case 'max':
            return args.length > 0 ? Math.max(...args) : NaN;
          default:
            return NaN;
        }
      }

      if (Object.prototype.hasOwnProperty.call(lowerVars, name)) {
        return lowerVars[name];
      }
      if (name === 'pi') return Math.PI;
      if (name === 'tau') return Math.PI * 2;
      if (name === 'e') return Math.E;

      return NaN;
    }

    return NaN;
  }

  try {
    const result = parseExpression();
    if (pos < tokens.length || !Number.isFinite(result)) {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}

export function evaluateMathExpression(
  expr: string,
  xOrVars: number | Record<string, number>
): number | null {
  if (typeof xOrVars === 'number') {
    return evaluateMultivariableExpression(expr, { x: xOrVars });
  }
  return evaluateMultivariableExpression(expr, xOrVars);
}

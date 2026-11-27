/**
 * Safe recursive-descent mathematical expression evaluator.
 * Supports: +, -, *, /, ^, parentheses, variable `x`, constants `pi` / `e`,
 * and functions: sin, cos, tan, asin, acos, atan, sqrt, abs, log (base 10), ln, exp, floor, ceil, round.
 * Zero eval() or Function() usage.
 */

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const cleaned = input.replace(/\*\*/g, '^').trim();

  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) {
        numStr += cleaned[i++];
      }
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
      // Support implicit multiplication like 2x -> handled at parser or split leading digits earlier
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }

    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }

    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    // Unknown char
    return [];
  }

  // Insert implicit multiplication for cases like `2 x`, `2 (`, `) (`, `x (`
  const expanded: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const cur = tokens[idx];
    const prev = expanded[expanded.length - 1];
    if (prev) {
      const prevIsValue =
        prev.type === 'num' ||
        (prev.type === 'paren' && prev.value === ')') ||
        (prev.type === 'ident' && ['x', 'pi', 'e'].includes(prev.value));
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

export function evaluateMathExpression(expr: string, xVal: number): number | null {
  if (!expr || typeof expr !== 'string' || expr.length > 220) return null;
  const normalized = expr.replace(/^y\s*=\s*/i, '').replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, '');
  const tokens = tokenize(normalized);
  if (tokens.length === 0) return null;

  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as { value: string }).value === '+' || peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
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
      }
      return inner;
    }

    if (tok.type === 'ident') {
      consume();
      if (tok.value === 'x') return xVal;
      if (tok.value === 'pi') return Math.PI;
      if (tok.value === 'e') return Math.E;

      // Function call
      if (peek()?.type === 'paren' && (peek() as { value: string }).value === '(') {
        consume();
        const arg = parseExpression();
        if (peek()?.type === 'paren' && (peek() as { value: string }).value === ')') {
          consume();
        }
        switch (tok.value) {
          case 'sin':
            return Math.sin(arg);
          case 'cos':
            return Math.cos(arg);
          case 'tan':
            return Math.tan(arg);
          case 'asin':
            return Math.asin(arg);
          case 'acos':
            return Math.acos(arg);
          case 'atan':
            return Math.atan(arg);
          case 'sqrt':
            return Math.sqrt(arg);
          case 'abs':
            return Math.abs(arg);
          case 'log':
            return Math.log10(arg);
          case 'ln':
            return Math.log(arg);
          case 'exp':
            return Math.exp(arg);
          case 'floor':
            return Math.floor(arg);
          case 'ceil':
            return Math.ceil(arg);
          case 'round':
            return Math.round(arg);
          default:
            return NaN;
        }
      }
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

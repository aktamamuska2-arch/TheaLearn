/**
 * Resilient JSON extraction, sanitization, truncation-repair, and partial array salvage
 * for LLM responses (handles reasoning tags, markdown fences, LaTeX backslashes,
 * unescaped newlines inside strings, trailing commas, and truncated outputs).
 */

/**
 * Extracts chain-of-thought reasoning from <think> / <reasoning> / <analysis> tags
 * (including unclosed trailing thinking blocks) and merges with any API-level reasoning field.
 */
export function extractThinkingFromRaw(rawText: string, extraReasoning?: string): string {
  const chunks: string[] = [];
  if (extraReasoning && extraReasoning.trim()) {
    chunks.push(extraReasoning.trim());
  }

  const text = String(rawText || '');
  const tagRegex = /<(?:think|thinking|reasoning|analysis)>([\s\S]*?)<\/(?:think|thinking|reasoning|analysis)>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(text)) !== null) {
    const inner = match[1]?.trim();
    if (inner) chunks.push(inner);
  }

  // Handle unclosed <think> if model truncated before closing tag or switched directly into JSON
  if (chunks.length === 0) {
    const openMatch = /<(?:think|thinking|reasoning)>([\s\S]*)$/i.exec(text);
    if (openMatch && openMatch[1]) {
      let tail = openMatch[1];
      const jsonIdx = tail.search(/\n\s*[{\[]/);
      if (jsonIdx !== -1) {
        tail = tail.slice(0, jsonIdx);
      }
      if (tail.trim()) chunks.push(tail.trim());
    }
  }

  return Array.from(new Set(chunks)).join('\n\n').trim();
}

export function stripReasoningAndFences(rawText: string): string {
  let text = String(rawText || '').trim();

  // Remove <think>...</think>, <reasoning>...</reasoning>, <analysis>...</analysis>
  text = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '')
    .replace(/<analysis>[\s\S]*?<\/analysis>/gi, '');

  // Handle unclosed <think> if model ran out of tokens or emitted JSON after stray tag
  if (/<(?:think|thinking)>/i.test(text) && !/<\/(?:think|thinking)>/i.test(text)) {
    const firstBrace = text.search(/[{[]/);
    if (firstBrace !== -1) {
      text = text.slice(firstBrace);
    }
  }

  return text.trim();
}

export function tryCloseTruncatedJson(fragment: string): string {
  let text = fragment.trim().replace(/,\s*$/, '');
  const stack: string[] = [];
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\') {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
      }
    }
  }

  // If truncated mid-escape at end of string
  if (escape) {
    text = text.slice(0, -1);
  }
  if (inString) {
    text += '"';
  }
  text = text.replace(/,\s*$/, '');

  // If truncated right after a colon (e.g. `"key":` or `"key": `), supply null
  if (/:\s*$/.test(text)) {
    text += 'null';
  }

  // If truncated right after an object key without colon (e.g. `{"a": 1, "b"`), drop dangling incomplete key
  text = text.replace(/,\s*"[^"]*"\s*$/, '');

  while (stack.length > 0) {
    text = text.replace(/,\s*$/, '');
    text += stack.pop();
  }
  return text;
}

/**
 * Sanitizes common LLM JSON syntax errors inside string literals:
 * - Unescaped literal newlines/tabs/control chars inside quotes
 * - Invalid backslash escapes (e.g. LaTeX \frac, \sqrt, \alpha, \theta, \sum)
 * - Trailing commas before } or ]
 */
export function sanitizeJsonCandidate(input: string): string {
  let out = '';
  let inString = false;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
      i++;
      continue;
    }

    // Inside string literal
    if (ch === '\\') {
      const next = input[i + 1];
      if (next === undefined) {
        // Trailing lone backslash
        out += '\\\\';
        i++;
        continue;
      }

      // Check valid JSON escapes: ", \, /, b, f, n, r, t, uXXXX
      if (next === '"' || next === '\\' || next === '/') {
        out += ch + next;
        i += 2;
        continue;
      }

      if (next === 'u') {
        const hex = input.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += '\\u' + hex;
          i += 6;
        } else {
          out += '\\\\u';
          i += 2;
        }
        continue;
      }

      if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
        // Detect LaTeX keywords accidentally parsed as control escapes (e.g. \frac, \theta, \rho, \beta, \neq, \times, \tau, \right, \to, \tan, \begin)
        const ahead = input.slice(i + 1, i + 14);
        if (
          /^(frac|forall|fbox|footnotesize|theta|times|tau|text|textbf|textit|textrm|tfrac|triangle|tan|tanh|to|tilde|top|beta|begin|bar|binom|big|bigl|bigr|boldsymbol|bmatrix|bmod|bot|bottomrule|rho|right|rightarrow|Rightarrow|rangle|rceil|rfloor|neq|nabla|nu|not|nexists|nleq|ngeq|natural)\b/.test(
            ahead
          )
        ) {
          out += '\\\\' + next;
          i += 2;
        } else {
          out += ch + next;
          i += 2;
        }
        continue;
      }

      // Any other invalid escape (like \s in \sqrt, \a in \alpha, \c in \cdot, \p in \pi, \%)
      out += '\\\\' + next;
      i += 2;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      i++;
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      i++;
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      i++;
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      i++;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code < 0x20) {
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  // Strip trailing commas before closing } or ] outside strings (simple safe pass)
  return out.replace(/,\s*([}\]])/g, '$1');
}

function collectCandidateJsonStrings(cleaned: string): string[] {
  const candidates: string[] = [];

  // 1. Fenced code blocks (prefer ```json blocks first, then any ``` block)
  const fenceMatches = [...cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const m of fenceMatches) {
    if (m[1]?.trim()) {
      candidates.push(m[1].trim());
    }
  }

  // Also strip outer leading/trailing fence if unclosed at end due to truncation
  const fenceStripped = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (fenceStripped) {
    candidates.push(fenceStripped);
  }

  // 2. Slice from first { or [
  const firstBrace = fenceStripped.indexOf('{');
  const lastBrace = fenceStripped.lastIndexOf('}');
  if (firstBrace !== -1) {
    if (lastBrace > firstBrace) {
      candidates.push(fenceStripped.slice(firstBrace, lastBrace + 1));
    }
    candidates.push(tryCloseTruncatedJson(fenceStripped.slice(firstBrace)));
  }

  const firstBracket = fenceStripped.indexOf('[');
  const lastBracket = fenceStripped.lastIndexOf(']');
  if (firstBracket !== -1) {
    if (lastBracket > firstBracket) {
      candidates.push(fenceStripped.slice(firstBracket, lastBracket + 1));
    }
    candidates.push(tryCloseTruncatedJson(fenceStripped.slice(firstBracket)));
  }

  return Array.from(new Set(candidates.filter(Boolean)));
}

export function parseJsonResilient<T>(rawText: string): T {
  const cleaned = stripReasoningAndFences(rawText);
  const candidates = collectCandidateJsonStrings(cleaned);

  for (const cand of candidates) {
    const hasUnescapedLatex =
      /(^|[^\\])\\(?:frac|forall|theta|times|tau|text|tan|to|beta|begin|binom|rho|right|neq|nabla|nu)\b/.test(
        cand
      );
    const sanitized = sanitizeJsonCandidate(cand);
    const variants = hasUnescapedLatex
      ? [
          sanitized,
          tryCloseTruncatedJson(sanitized),
          cand,
          cand.replace(/,\s*([}\]])/g, '$1'),
        ]
      : [
          cand,
          cand.replace(/,\s*([}\]])/g, '$1'),
          sanitized,
          tryCloseTruncatedJson(sanitized),
        ];

    for (const v of variants) {
      if (!v) continue;
      try {
        return JSON.parse(v) as T;
      } catch {
        // continue trying
      }
    }
  }

  throw new Error(
    'Respons AI tidak berformat JSON yang valid atau terpotong sebelum selesai.'
  );
}

/**
 * Salvages complete JSON objects from an array field (e.g. "questions": [ {...}, {...}, {truncated... )
 * even when the overall JSON envelope was truncated mid-stream or had a corrupted tail item.
 */
export function salvageArrayItems<TItem = Record<string, unknown>>(
  rawText: string,
  arrayKey: string
): TItem[] {
  const cleaned = stripReasoningAndFences(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const keyRegex = new RegExp(`"${arrayKey}"\\s*:\\s*\\[`, 'i');
  const match = keyRegex.exec(cleaned);
  const startIdx = match ? match.index + match[0].length : cleaned.indexOf('[');
  if (startIdx === -1) return [];

  const items: TItem[] = [];
  let i = startIdx;

  while (i < cleaned.length) {
    // Advance to next '{'
    while (i < cleaned.length && cleaned[i] !== '{' && cleaned[i] !== ']') {
      i++;
    }
    if (i >= cleaned.length || cleaned[i] === ']') break;

    const objStart = i;
    let depth = 0;
    let inString = false;
    let escape = false;
    let objEnd = -1;

    for (let j = objStart; j < cleaned.length; j++) {
      const ch = cleaned[j];
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          objEnd = j;
          break;
        }
      }
    }

    if (objEnd === -1) {
      // Truncated object at tail; stop here so only complete valid items are salvaged
      break;
    }

    const slice = cleaned.slice(objStart, objEnd + 1);
    for (const attempt of [slice, sanitizeJsonCandidate(slice)]) {
      try {
        const parsed = JSON.parse(attempt) as TItem;
        if (parsed && typeof parsed === 'object') {
          items.push(parsed);
        }
        break;
      } catch {
        // try sanitized variant
      }
    }

    i = objEnd + 1;
  }

  return items;
}

import { QuestionItem } from '../types';
import {
  expandCollapsedMarkdownTables,
  normalizeBracketMatricesInText,
  parseRichStudyContent,
  repairMangledLatexControlChars,
  validateAndRepairKatexInText,
} from './mathFormat';
import { normalizeAuditSummary } from './questionAudit';
import {
  detectNonSubstantiveMetaQuestion,
  type MetaQuestionCheckOptions,
} from './substanceFilter';

export interface QuestionLintResult {
  question: QuestionItem;
  autoFixes: string[];
  layoutWarnings: string[];
  criticalDefects: string[];
  needsEditorialPolish: boolean;
}

function cleanEscapeNoise(raw: string): string {
  let s = repairMangledLatexControlChars(String(raw || ''));
  // Recover literal "\n" sequences leaked inside JSON strings
  s = s.replace(/\\n(?![a-zA-Z])/g, '\n');
  s = normalizeBracketMatricesInText(s);
  // Trim trailing whitespace per line and collapse excessive blank lines
  s = s
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s;
}

function balanceDollarDelimiters(raw: string): { text: string; fixed: boolean } {
  // Count unescaped single $ outside $$...$$
  const withoutDisplay = raw.replace(/\$\$[\s\S]*?\$\$/g, '');
  const singleMatches = withoutDisplay.match(/(?<!\\)\$/g) || [];
  if (singleMatches.length % 2 === 1) {
    // Strip the last stray unmatched '$' so KaTeX parser doesn't swallow the rest of the sentence
    const lastIdx = raw.lastIndexOf('$');
    if (lastIdx !== -1) {
      return {
        text: raw.slice(0, lastIdx) + raw.slice(lastIdx + 1),
        fixed: true,
      };
    }
  }
  return { text: raw, fixed: false };
}

function polishChemicalArrows(raw: string): { text: string; fixed: boolean } {
  // Replace raw "X + Y -> P" outside LaTeX \ce{...} / $...$ / code `...`
  const segments = raw.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|`[^`\n]+`)/g);
  let changed = false;
  const next = segments
    .map((seg) => {
      if (
        (seg.startsWith('$') && seg.endsWith('$')) ||
        (seg.startsWith('`') && seg.endsWith('`'))
      ) {
        return seg;
      }
      if (/\s->\s/.test(seg)) {
        changed = true;
        return seg.replace(/\s->\s/g, ' → ');
      }
      return seg;
    })
    .join('');
  return { text: next, fixed: changed };
}

function separateCommandLine(raw: string): { text: string; fixed: boolean } {
  if (raw.length < 110) return { text: raw, fixed: false };
  // Add a clean paragraph break before trailing directive phrases if jammed on the same paragraph
  const directiveRe =
    /([.:?!])\s+((?:Pilih SEMUA|Pilihlah|Tentukan|Manakah|Berdasarkan data|Dari tabel|Dari grafik|Select ALL|Choose the|Which of the following|Determine)\b)/g;
  if (!directiveRe.test(raw)) return { text: raw, fixed: false };
  const next = raw.replace(
    /([.:?!])\s+((?:Pilih SEMUA|Pilihlah|Tentukan|Manakah|Berdasarkan data|Dari tabel|Dari grafik|Select ALL|Choose the|Which of the following|Determine)\b)/g,
    '$1\n\n$2'
  );
  return { text: next, fixed: next !== raw };
}

/**
 * Strips any Markdown table blocks from text when a structured visual panel
 * (e.g. ChemistryVisualPanel kinetics/MBS/Hess table) already renders that exact data.
 */
function stripRedundantMarkdownTables(raw: string): { text: string; stripped: boolean } {
  const expanded = expandCollapsedMarkdownTables(raw);
  const lines = expanded.split('\n');
  const keptLines: string[] = [];
  let stripped = false;
  let i = 0;

  while (i < lines.length) {
    const cur = lines[i].trim();
    const next = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const isSep =
      next.includes('|') &&
      next
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .every((c) => /^:?-{2,}:?$/.test(c.trim()));

    if (cur.includes('|') && isSep) {
      stripped = true;
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|')) {
        i++;
      }
      continue;
    }
    keptLines.push(lines[i]);
    i++;
  }

  if (!stripped) return { text: raw, stripped: false };

  let cleaned = keptLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Soften dangling "berikut:" if it used to point directly at the removed table
  cleaned = cleaned.replace(
    /\b(data|tabel|percobaan|hasil)\s+berikut\s*:\s*(?=\n|$)/gi,
    '$1 di bawah ini:'
  );
  return { text: cleaned, stripped: true };
}

export function sanitizeAndLintQuestion(
  q: QuestionItem,
  options?: MetaQuestionCheckOptions
): QuestionLintResult {
  const autoFixes: string[] = [];
  const layoutWarnings: string[] = [];
  const criticalDefects: string[] = [];
  let katexAutoRepaired = false;

  const runKatexGate = (
    raw: string,
    fieldLabel: string,
    inlineOnly: boolean
  ): string => {
    const res = validateAndRepairKatexInText(raw, { inlineOnly });
    if (res.autoRepaired) {
      katexAutoRepaired = true;
    }
    for (const err of res.errors) {
      layoutWarnings.push(
        `Kesalahan kompilasi KaTeX pada ${fieldLabel} ("${err.expression.slice(0, 48)}"): ${err.message}`
      );
    }
    return res.text;
  };

  let stem = cleanEscapeNoise(q.question || '');

  // 1. Expand collapsed pipe tables (e.g. "| Col | ... | |---|---| | 1 | ...")
  const expanded = expandCollapsedMarkdownTables(stem);
  if (expanded !== stem) {
    stem = expanded;
    autoFixes.push('Merapikan tabel Markdown yang terlipat dalam 1 baris');
  }

  // 2. Remove redundant Markdown table when chemistryVisual already displays structured table data
  const hasVisualTable =
    q.chemistryVisual?.kind === 'kinetics_table' ||
    q.chemistryVisual?.kind === 'mbs_table' ||
    q.chemistryVisual?.kind === 'hess_steps';

  if (hasVisualTable) {
    const stripRes = stripRedundantMarkdownTables(stem);
    if (stripRes.stripped) {
      stem = stripRes.text;
      autoFixes.push('Menghapus tabel teks duplikat karena panel tabel visual sudah aktif');
    }
  }

  // 3. Clean stray chemical arrows & unbalanced $
  const arrowRes = polishChemicalArrows(stem);
  if (arrowRes.fixed) {
    stem = arrowRes.text;
    autoFixes.push('Mengubah panah mentah "->" menjadi "→"');
  }

  const dollarRes = balanceDollarDelimiters(stem);
  if (dollarRes.fixed) {
    stem = dollarRes.text;
    autoFixes.push('Menghapus delimiter "$" ganjil agar rendering KaTeX aman');
  }

  // 4. Separate dense directive clauses onto their own readable paragraph
  const sepRes = separateCommandLine(stem);
  if (sepRes.fixed) {
    stem = sepRes.text;
    autoFixes.push('Memisahkan kalimat perintah ke paragraf baru agar nyaman dibaca');
  }

  // 4b. Real KaTeX Compiler Gate on stem
  stem = runKatexGate(stem, 'teks soal', false);

  // 5. Clean options & detect structural defects + KaTeX compiler gate on options
  const cleanedOptions = (q.options || []).map((opt, idx) => {
    let o = cleanEscapeNoise(opt);
    o = polishChemicalArrows(o).text;
    o = balanceDollarDelimiters(o).text;
    o = runKatexGate(o, `opsi ${String.fromCharCode(65 + idx)}`, true);
    return o;
  });

  if (stem.length < 8) {
    criticalDefects.push('Teks pertanyaan terlalu pendek/kosong');
  }

  if (!q.questionType || q.questionType === 'single_choice' || q.questionType === 'multiple_choice') {
    const hasPlaceholder = cleanedOptions.some((o) => /^Pilihan\s+\d+$/i.test(o.trim()));
    if (hasPlaceholder) {
      criticalDefects.push('Terdapat opsi tambalan placeholder ("Pilihan N")');
    }
    const normalizedSet = new Set(cleanedOptions.map((o) => o.trim().toLowerCase()));
    if (cleanedOptions.length >= 2 && normalizedSet.size < cleanedOptions.length) {
      criticalDefects.push('Terdapat dua atau lebih opsi jawaban yang identik');
    }
  }

  const metaCheck = detectNonSubstantiveMetaQuestion(
    {
      question: stem,
      options: cleanedOptions,
      correctIndex: q.correctIndex,
      correctIndices: q.correctIndices,
      matchingPairs: q.matchingPairs,
      dragDropConfig: q.dragDropConfig,
      shortAnswerConfig: q.shortAnswerConfig,
      matrixConfig: q.matrixConfig,
    },
    options
  );
  if (metaCheck.isMeta && metaCheck.reason) {
    criticalDefects.push(metaCheck.reason);
  }

  // 6. Clean explanationBullets & solutionSteps (+ KaTeX compiler gate)
  const cleanedSteps = q.solutionSteps?.map((s, idx) => {
    const cleaned = balanceDollarDelimiters(polishChemicalArrows(cleanEscapeNoise(s)).text).text;
    return runKatexGate(cleaned, `langkah penyelesaian #${idx + 1}`, false);
  });
  const cleanedBullets = (q.explanationBullets || []).map((b, idx) => {
    const cleaned = balanceDollarDelimiters(
      polishChemicalArrows(expandCollapsedMarkdownTables(cleanEscapeNoise(b))).text
    ).text;
    return runKatexGate(cleaned, `poin penjelasan #${idx + 1}`, false);
  });

  if (katexAutoRepaired) {
    autoFixes.push('Memperbaiki sintaks KaTeX otomatis agar seluruh rumus terkompilasi bersih');
  }

  // 7. Prune orphan glossaryTerms that do not appear anywhere in the question
  const fullSearchable = [
    stem,
    ...cleanedOptions,
    ...(cleanedSteps || []),
    ...cleanedBullets,
    ...(q.readingPassage?.paragraphs.map((p) => p.text) || []),
  ]
    .join(' ')
    .toLowerCase();

  const keptGlossary = (q.glossaryTerms || []).filter((g) => {
    const t = (g.term || '').trim().toLowerCase();
    return t.length > 1 && fullSearchable.includes(t);
  });
  if (keptGlossary.length < (q.glossaryTerms || []).length) {
    autoFixes.push(
      `Membuang ${(q.glossaryTerms || []).length - keptGlossary.length} istilah glosarium yatim`
    );
  }

  // 8. Post-parse check (simulate human view via parseRichStudyContent)
  const parsedBlocks = parseRichStudyContent(stem, { inlineOnly: false });
  const hasRawPipeLeftover = parsedBlocks.some(
    (b) =>
      b.type === 'paragraph' &&
      b.tokens.some(
        (t) => t.type === 'text' && (/\|-{2,}\|/.test(t.value) || (t.value.match(/\|/g) || []).length >= 3)
      )
  );
  if (hasRawPipeLeftover) {
    layoutWarnings.push('Masih terdapat karakter tabel "|" mentah di dalam paragraf teks');
  }

  const hasLongDensePara = parsedBlocks.some((b) => {
    if (b.type !== 'paragraph') return false;
    const len = b.tokens
      .map((t) => (t.type === 'text' ? t.value : ''))
      .join(' ')
      .trim().length;
    return len > 320;
  });
  if (hasLongDensePara) {
    layoutWarnings.push('Paragraf soal terlalu padat (>320 karakter tanpa jeda)');
  }

  // Check if any leftover text token (already missed by scanPlainTextForMath) still carries naked LaTeX commands
  const hasNakedLatexCommand = parsedBlocks.some((b) => {
    if (b.type !== 'paragraph') return false;
    return b.tokens.some(
      (t) =>
        t.type === 'text' &&
        /\\(?:frac|times|cdot|sqrt|begin|end|sum|int|lim|le|ge|neq|approx|alpha|beta|gamma|Delta|theta|lambda|sigma|omega|det|ce|pu)\b/.test(
          t.value
        )
    );
  });
  if (hasNakedLatexCommand) {
    layoutWarnings.push('Masih terdapat sintaks LaTeX mentah yang tidak terbungkus delimiter $');
  }

  // Length skew check on single_choice options (test-wiseness cue leakage)
  if ((!q.questionType || q.questionType === 'single_choice') && cleanedOptions.length >= 3) {
    const correctLen = (cleanedOptions[q.correctIndex] || '').length;
    const distractorLens = cleanedOptions
      .filter((_, idx) => idx !== q.correctIndex)
      .map((o) => o.length);
    const avgDist =
      distractorLens.reduce((acc, v) => acc + v, 0) / Math.max(1, distractorLens.length);
    if (avgDist > 6 && correctLen > avgDist * 2.5 && correctLen > 75) {
      layoutWarnings.push(
        'Opsi kunci jauh lebih panjang dibanding pengecoh (berisiko mudah ditebak tanpa paham konsep)'
      );
    }
  }

  const mergedLayoutFixes =
    autoFixes.length > 0
      ? Array.from(new Set([...(q.auditSummary?.layoutAutoFixes || []), ...autoFixes]))
      : q.auditSummary?.layoutAutoFixes;

  const nextAuditSummary =
    q.auditSummary || (mergedLayoutFixes && mergedLayoutFixes.length > 0)
      ? normalizeAuditSummary({
          ...(q.auditSummary || {}),
          layoutAutoFixes: mergedLayoutFixes,
        })
      : undefined;

  const nextQuestion: QuestionItem = {
    ...q,
    question: stem,
    options: cleanedOptions,
    solutionSteps: cleanedSteps,
    explanationBullets: cleanedBullets,
    glossaryTerms: keptGlossary,
    auditSummary: nextAuditSummary,
  };

  return {
    question: nextQuestion,
    autoFixes,
    layoutWarnings,
    criticalDefects,
    needsEditorialPolish: layoutWarnings.length > 0 || stem.length > 260,
  };
}

/**
 * Formats a human-readable preview of how a question appears on screen
 * for the Editorial & Layout Critic agent (instead of raw JSON schema).
 */
export function buildHumanScreenPreview(q: QuestionItem): string {
  const parts: string[] = [];
  parts.push(`[TIPE: ${q.questionType || 'single_choice'} | LIKERT: ${q.difficultyLikert}/6]`);
  parts.push(`TEKS SOAL:\n${q.question}`);
  if (q.chemistryVisual) {
    parts.push(`[PANEL VISUAL KIMIA AKTIF: ${q.chemistryVisual.kind}]`);
  }
  if (q.matrixVisual) {
    parts.push(`[PANEL VISUAL MATRIKS AKTIF: ${q.matrixVisual.kind}]`);
  }
  if (q.visualGraph) {
    parts.push(`[GRAFIK ILMIAH 2D AKTIF: ${q.visualGraph.title}]`);
  }
  if (q.calculus3D) {
    parts.push(`[VISUALISASI KALKULUS 3D WEBGL AKTIF: ${q.calculus3D.kind} — ${q.calculus3D.title}]`);
  }
  if (q.options && q.options.length > 0) {
    parts.push(
      `OPSI JAWABAN:\n${q.options
        .map((o, i) => `  ${String.fromCharCode(65 + i)}. ${o}`)
        .join('\n')}`
    );
  }
  if (q.solutionSteps && q.solutionSteps.length > 0) {
    parts.push(`LANGKAH PENYELESAIAN:\n${q.solutionSteps.map((s) => `  - ${s}`).join('\n')}`);
  }
  return parts.join('\n\n');
}

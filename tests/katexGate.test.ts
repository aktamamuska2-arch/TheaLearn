import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileCheckKatexExpression,
  isLikelyCurrencySpan,
  parseRichStudyContent,
  segmentProseAndMath,
  validateAndRepairKatexInText,
} from '../src/utils/mathFormat';
import { sanitizeAndLintQuestion } from '../src/utils/questionLayoutLinter';
import { sanitizeStudyGuideSection, collectStudyGuideSectionKatexErrors } from '../src/utils/studyGuideAudit';
import { QuestionItem, StudyGuideSection } from '../src/types';

test('segmentProseAndMath parses matrix dimensions starting with digits ($2 \\times 3$, $3 \\times 2$, $2 \\times 2$)', () => {
  const stem =
    'Matriks $P$ dan $Q$ masing-masing berordo $2 \\times 3$, sedangkan matriks $R$ berordo $3 \\times 2$. Hasil $PR$ berordo $2 \\times 2$.';
  const segments = segmentProseAndMath(stem);
  const mathValues = segments
    .filter((s) => s.type !== 'text')
    .map((s) => s.value.replace(/\s+/g, ' ').trim());

  assert.ok(mathValues.includes('P'));
  assert.ok(mathValues.includes('Q'));
  assert.ok(mathValues.includes('2 \\times 3'), `Expected "2 \\times 3" in ${JSON.stringify(mathValues)}`);
  assert.ok(mathValues.includes('R'));
  assert.ok(mathValues.includes('3 \\times 2'), `Expected "3 \\times 2" in ${JSON.stringify(mathValues)}`);
  assert.ok(mathValues.includes('PR'));
  assert.ok(mathValues.includes('2 \\times 2'), `Expected "2 \\times 2" in ${JSON.stringify(mathValues)}`);

  const plainTextCombined = segments
    .filter((s) => s.type === 'text')
    .map((s) => s.value)
    .join(' ');
  assert.equal(plainTextCombined.includes('$'), false, `Raw '$' leaked into text: ${plainTextCombined}`);

  // Also collapse over-escaped double-backslash commands from LLM JSON output without breaking matrix row breaks
  const overEscaped = segmentProseAndMath('Ordo $2 \\\\times 3$ dan matriks $$\\\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\\\end{pmatrix}$$.');
  const overMath = overEscaped.filter((s) => s.type !== 'text').map((s) => s.value);
  assert.ok(overMath.includes('2 \\times 3'), `Expected collapsed 2 \\times 3 in ${JSON.stringify(overMath)}`);
  assert.ok(overMath.includes('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}'));
});

test('isLikelyCurrencySpan keeps literal currency untouched without dropping subsequent $x = 2$ formulas', () => {
  assert.equal(isLikelyCurrencySpan('50'), true);
  assert.equal(isLikelyCurrencySpan('12.99 USD'), true);
  assert.equal(isLikelyCurrencySpan('50 and saves '), true);
  assert.equal(isLikelyCurrencySpan('2 \\times 3'), false);
  assert.equal(isLikelyCurrencySpan('3 + 4 = 7'), false);
  assert.equal(isLikelyCurrencySpan('10^{-4}'), false);
  assert.equal(isLikelyCurrencySpan('2 x 3'), false);

  const mixed = 'Harga alat $50 dan rumus biaya $x = 2$ berlaku di laboratorium.';
  const segments = segmentProseAndMath(mixed);
  const mathValues = segments.filter((s) => s.type !== 'text').map((s) => s.value);
  assert.ok(mathValues.includes('x = 2'), `Expected $x = 2$ to still parse after $50: ${JSON.stringify(mathValues)}`);
  const textCombined = segments.filter((s) => s.type === 'text').map((s) => s.value).join('');
  assert.ok(textCombined.includes('$50'), `Expected $50 currency text preserved: ${textCombined}`);
});

test('compileCheckKatexExpression and validateAndRepairKatexInText catch & deterministically repair broken LaTeX', () => {
  assert.equal(compileCheckKatexExpression('2 \\times 3').valid, true);
  assert.equal(compileCheckKatexExpression('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}', true).valid, true);
  assert.equal(compileCheckKatexExpression('\\frac{1}{2').valid, false);

  // Recover missing closing brace + ASCII tab-mangled \times (\x09imes)
  const broken = 'Nilai $\\frac{1}{2$ dan ordo $2 \x09imes 3$ serta matriks $A = [[1, 2], [3, 4]]$.';
  const validation = validateAndRepairKatexInText(broken);
  assert.equal(validation.autoRepaired, true);
  assert.equal(validation.errors.length, 0, `Unexpected residual errors: ${JSON.stringify(validation.errors)}`);
  assert.ok(validation.text.includes('$\\frac{1}{2}$'));
  assert.ok(validation.text.includes('\\times 3$'));
  assert.ok(validation.text.includes('\\begin{pmatrix}'));

  // Unfixable syntax triggers explicit compiler error for AI/linter escalation
  const unfixable = 'Hitung $\\invalidunknowncmdfoo{1}{2}$ pada persamaan.';
  const failedValidation = validateAndRepairKatexInText(unfixable);
  assert.equal(failedValidation.errors.length, 1);
  assert.ok(failedValidation.errors[0].message.length > 0);
});

test('sanitizeAndLintQuestion and Study Guide KaTeX gate surface compiler errors and repair bracket matrices', () => {
  const q: QuestionItem = {
    id: 'q-katex-gate',
    question: 'Diketahui matriks $P$ berordo $2 \\times 3$ dan $Q = [[1, 2], [3, 4]]$. Nilai $\\badcmdkatex{x}$ adalah ...',
    options: [
      '$P + Q$ berordo $2 \\times 3$',
      '$PR$ berordo $2 \\times 2$',
      '$3 \\times 2$',
      '$3 \\times 3$',
    ],
    correctIndex: 0,
    explanationBullets: ['Ordo hasil adalah $2 \\times 3$.'],
    difficultyLikert: 3,
    activeIndicators: [],
    glossaryTerms: [],
  };

  const linted = sanitizeAndLintQuestion(q);
  assert.ok(linted.question.question.includes('\\begin{pmatrix}'));
  assert.ok(
    linted.layoutWarnings.some((w) => w.includes('Kesalahan kompilasi KaTeX')),
    `Expected KaTeX compiler warning in ${JSON.stringify(linted.layoutWarnings)}`
  );

  // Verify options $2 \times 3$ parse cleanly into inline-math tokens
  const optBlocks = parseRichStudyContent(linted.question.options[0], { inlineOnly: true });
  const optTokens = optBlocks[0]?.type === 'paragraph' ? optBlocks[0].tokens : [];
  assert.ok(
    optTokens.some((t) => t.type === 'inline-math' && t.latex === '2 \\times 3'),
    `Expected inline-math 2 \\times 3 in option tokens: ${JSON.stringify(optTokens)}`
  );

  const sec: StudyGuideSection = {
    title: 'Ordo Matriks',
    summary: 'Matriks berordo $2 \\times 3$ memiliki $\\badmacroxyz{1}$ baris.',
    keyPoints: ['Ordo ditulis $m \\times n$.'],
    glossary: [],
  };
  const sanitizedSec = sanitizeStudyGuideSection(sec);
  const secErrors = collectStudyGuideSectionKatexErrors(sanitizedSec);
  assert.equal(secErrors.length, 1);
});

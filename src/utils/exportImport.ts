import { FlashcardItem, LikertLevel, MistakeRecord, QuestionItem, StudySet } from '../types';
import { getDefaultIndicatorsForLikert } from '../constants/variability';
import { normalizeAuditSummary } from './questionAudit';

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function sanitizeSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'study-set'
  );
}

export function exportStudySetJson(studySet: StudySet): void {
  const payload = {
    schema: 'thealearn-studyset-v1',
    exportedAt: new Date().toISOString(),
    studySet,
  };
  downloadTextFile(
    `${sanitizeSlug(studySet.title)}.thealearn.json`,
    JSON.stringify(payload, null, 2),
    'application/json'
  );
}

export function parseImportedStudySetJson(rawJson: string): StudySet {
  const parsed = JSON.parse(rawJson);
  const candidate = parsed?.studySet ?? parsed;
  if (!candidate || typeof candidate !== 'object' || typeof candidate.title !== 'string') {
    throw new Error('Format JSON Study Set tidak valid.');
  }
  const likert: LikertLevel =
    candidate.likertLevel >= 1 && candidate.likertLevel <= 6 ? candidate.likertLevel : 3;

  return {
    id: `set-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: candidate.title,
    promptTopic: typeof candidate.promptTopic === 'string' ? candidate.promptTopic : '',
    language:
      candidate.language === 'id' || candidate.language === 'en' ? candidate.language : 'auto',
    materials: Array.isArray(candidate.materials) ? candidate.materials : [],
    questions: Array.isArray(candidate.questions)
      ? (candidate.questions as QuestionItem[]).map((q) =>
          q?.auditSummary ? { ...q, auditSummary: normalizeAuditSummary(q.auditSummary) } : q
        )
      : [],
    flashcards: Array.isArray(candidate.flashcards) ? candidate.flashcards : [],
    studyGuide: candidate.studyGuide ?? null,
    mindMap: candidate.mindMap ?? null,
    mistakes: Array.isArray(candidate.mistakes)
      ? (candidate.mistakes as MistakeRecord[]).map((m) =>
          m?.question?.auditSummary
            ? {
                ...m,
                question: {
                  ...m.question,
                  auditSummary: normalizeAuditSummary(m.question.auditSummary),
                },
              }
            : m
        )
      : [],
    weakSpotAnalysis: candidate.weakSpotAnalysis ?? null,
    level: typeof candidate.level === 'number' ? candidate.level : 1,
    xpPercent: typeof candidate.xpPercent === 'number' ? candidate.xpPercent : 0,
    masteryStars: typeof candidate.masteryStars === 'number' ? candidate.masteryStars : 0,
    barCompleted: typeof candidate.barCompleted === 'number' ? candidate.barCompleted : 0,
    barBaseTarget: typeof candidate.barBaseTarget === 'number' && candidate.barBaseTarget > 0 ? candidate.barBaseTarget : 20,
    barRemedialAdded: typeof candidate.barRemedialAdded === 'number' ? candidate.barRemedialAdded : 0,
    likertLevel: likert,
    enabledIndicators: Array.isArray(candidate.enabledIndicators)
      ? candidate.enabledIndicators
      : getDefaultIndicatorsForLikert(likert),
    updatedAt: Date.now(),
  };
}

export function exportFlashcardsAnkiTxt(studySet: StudySet): void {
  const lines = [
    '#separator:tab',
    '#html:false',
    `#deck:${studySet.title.replace(/\t|\n/g, ' ')}`,
    ...studySet.flashcards.map((card) => {
      const front = card.front.replace(/\t|\r?\n/g, ' ').trim();
      const back = card.back.replace(/\t|\r?\n/g, ' ').trim();
      const tag = `likert_${card.difficultyLikert}`;
      return `${front}\t${back}\t${tag}`;
    }),
  ];
  downloadTextFile(
    `${sanitizeSlug(studySet.title)}-anki.txt`,
    lines.join('\n'),
    'text/plain;charset=utf-8'
  );
}

export function exportFlashcardsCsv(studySet: StudySet): void {
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const rows = [
    'Front,Back,Hint,LikertDifficulty',
    ...studySet.flashcards.map((c) =>
      [
        escapeCsv(c.front),
        escapeCsv(c.back),
        escapeCsv(c.hint ?? ''),
        String(c.difficultyLikert),
      ].join(',')
    ),
  ];
  downloadTextFile(
    `${sanitizeSlug(studySet.title)}-flashcards.csv`,
    rows.join('\n'),
    'text/csv;charset=utf-8'
  );
}

export function parseAnkiOrCsvFlashcards(rawText: string): FlashcardItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  const cards: FlashcardItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /^front\s*[,;\t]\s*back/i.test(line)) continue;

    let front = '';
    let back = '';
    let hint = '';

    if (line.includes('\t')) {
      const parts = line.split('\t');
      front = parts[0]?.trim() ?? '';
      back = parts[1]?.trim() ?? '';
      hint = parts[2]?.trim() ?? '';
    } else if (line.includes(';')) {
      const parts = line.split(';');
      front = parts[0]?.trim() ?? '';
      back = parts[1]?.trim() ?? '';
    } else if (line.includes(',')) {
      const match = line.match(/^"((?:[^"]|"")*)"\s*,\s*"((?:[^"]|"")*)"(?:,\s*"((?:[^"]|"")*)")?/);
      if (match) {
        front = match[1].replace(/""/g, '"').trim();
        back = match[2].replace(/""/g, '"').trim();
        hint = match[3] ? match[3].replace(/""/g, '"').trim() : '';
      } else {
        const parts = line.split(',');
        front = parts[0]?.trim() ?? '';
        back = parts[1]?.trim() ?? '';
      }
    }

    if (front && back) {
      cards.push({
        id: `fc-imp-${Date.now()}-${i}`,
        front,
        back,
        hint: hint && !hint.startsWith('likert_') ? hint : undefined,
        difficultyLikert: 3,
        mastery: 'new',
        reviewCount: 0,
      });
    }
  }

  if (cards.length === 0) {
    throw new Error('Tidak ditemukan pasangan kartu Front/Back yang valid pada berkas.');
  }

  return cards;
}

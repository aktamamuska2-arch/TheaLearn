import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { QuestionItem, UiLanguage } from '../types';
import {
  buildQuizNavBarSlots,
  computeQuizNavStats,
  countFlaggedQuestions,
  findNextPendingQuestionIndex,
  QuestionNavStatus,
} from '../utils/questionHelpers';
import { getQuestionFlagLabel } from '../constants/questionFlags';
import {
  CheckCircle2,
  Circle,
  CircleDashed,
  Clock,
  Compass,
  Flag,
  Plus,
  SkipForward,
  Star,
  X,
  XCircle,
} from 'lucide-react';

interface QuizNavigationPanelProps {
  questions: QuestionItem[];
  currentIndex: number;
  level: number;
  masteryStars: number;
  xpPercent: number;
  completedInBar: number;
  totalInBar: number;
  barRemedial: number;
  uiLang: UiLanguage;
  isGenerating: boolean;
  canGenerateQuestions?: boolean;
  onSelectIndex: (idx: number) => void;
  onGenerateMoreQuestions: (count?: number) => Promise<void>;
  onClose?: () => void;
}

type NavFilter = 'all' | 'pending' | 'wrong' | 'flagged';

export const QuizNavigationPanel: React.FC<QuizNavigationPanelProps> = ({
  questions,
  currentIndex,
  level,
  masteryStars,
  xpPercent,
  completedInBar,
  totalInBar,
  barRemedial,
  uiLang,
  isGenerating,
  canGenerateQuestions = true,
  onSelectIndex,
  onGenerateMoreQuestions,
  onClose,
}) => {
  const [filter, setFilter] = useState<NavFilter>('all');
  const isId = uiLang === 'id';

  const stats = useMemo(() => computeQuizNavStats(questions), [questions]);
  const flaggedCount = useMemo(() => countFlaggedQuestions(questions), [questions]);
  const barProjection = useMemo(
    () => buildQuizNavBarSlots(questions, totalInBar),
    [questions, totalInBar]
  );
  const nextPendingIdx = useMemo(
    () => findNextPendingQuestionIndex(questions, currentIndex),
    [questions, currentIndex]
  );

  const nextStarNumber = Math.min(3, masteryStars + 1);
  const remainingForStar = Math.max(0, totalInBar - completedInBar);

  const visibleEntries = useMemo(() => {
    return barProjection.slots.filter((entry) => {
      if (filter === 'pending') {
        return entry.kind === 'generated' && (entry.status === 'skipped' || entry.status === 'unanswered');
      }
      if (filter === 'wrong') {
        return entry.kind === 'generated' && entry.status === 'wrong';
      }
      if (filter === 'flagged') {
        return entry.kind === 'generated' && Boolean(entry.question.userFlag);
      }
      return true;
    });
  }, [barProjection.slots, filter]);

  const statusStyles: Record<
    QuestionNavStatus,
    { tile: string; labelId: string; labelEn: string }
  > = {
    correct: {
      tile: 'bg-[#0F211B] border-[#34D399]/60 text-[#34D399] hover:bg-[#132A22]',
      labelId: 'Benar',
      labelEn: 'Correct',
    },
    wrong: {
      tile: 'bg-[#261214] border-[#F87171]/60 text-[#F87171] hover:bg-[#31171A]',
      labelId: 'Salah',
      labelEn: 'Wrong',
    },
    skipped: {
      tile: 'bg-[#241D0F] border-dashed border-[#E8A838]/75 text-[#E8A838] hover:bg-[#2E2514]',
      labelId: 'Dilewati',
      labelEn: 'Skipped',
    },
    unanswered: {
      tile: 'bg-[#111214] border-[#272A30] text-[#94969C] hover:border-[#343840] hover:text-[#F4F3EF]',
      labelId: 'Belum dijawab',
      labelEn: 'Unanswered',
    },
  };

  return (
    <aside
      aria-label={isId ? 'Navigasi Quiz' : 'Quiz Navigation'}
      className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-4"
    >
      {/* Panel Header + Mastery Star Progress Context */}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#E8A838] shrink-0" />
            <h3 className="text-sm font-display font-semibold text-[#F4F3EF] truncate">
              {isId ? 'Navigasi Quiz' : 'Quiz Navigation'}
            </h3>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#94969C]">
            <span className="text-[#F4F3EF] font-semibold">Lv.{level}</span>
            <span aria-hidden="true" className="text-[#686B73]">·</span>
            <span className="inline-flex items-center gap-0.5" title={isId ? `Menuju Bintang ${nextStarNumber}/3` : `Toward Star ${nextStarNumber}/3`}>
              {[1, 2, 3].map((s) => (
                <Star
                  key={s}
                  className={`w-3 h-3 ${
                    masteryStars >= s
                      ? 'text-[#E8A838] fill-[#E8A838]'
                      : s === nextStarNumber
                      ? 'text-[#E8A838]/60'
                      : 'text-[#343840]'
                  }`}
                />
              ))}
            </span>
            <span aria-hidden="true" className="text-[#686B73]">·</span>
            <span>{xpPercent}%</span>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors shrink-0"
            aria-label={isId ? 'Tutup Navigasi Quiz' : 'Close Quiz Navigation'}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Active Star Cycle Meter */}
      <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3 py-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
          <span className="text-[#D4D3CE] font-medium">
            {isId ? `Target Bintang ★${nextStarNumber}` : `Star ★${nextStarNumber} Goal`}
          </span>
          <span className="text-[#E8A838] font-semibold">
            {completedInBar}/{totalInBar}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[#1E2025] overflow-hidden">
          <motion.div
            className="h-full w-full origin-left rounded-full bg-[#E8A838]"
            initial={false}
            animate={{ scaleX: Math.max(0.04, Math.min(1, xpPercent / 100)) }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-[#94969C]">
          <span>
            {remainingForStar > 0
              ? isId
                ? `${remainingForStar} soal lagi untuk ★${nextStarNumber}`
                : `${remainingForStar} left for ★${nextStarNumber}`
              : isId
              ? `Bintang ★${nextStarNumber} siap menyala`
              : `Star ★${nextStarNumber} ready`}
          </span>
          {barRemedial > 0 && (
            <span className="font-mono text-[#FBBF24]">+{barRemedial}R</span>
          )}
        </div>
      </div>

      {/* Inline Status Summary Counts (Zero-Pill Typography) */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums px-0.5">
        <div className="flex items-center justify-between text-[#34D399]">
          <span>{isId ? 'Benar' : 'Correct'}</span>
          <span className="font-semibold">{stats.correct}</span>
        </div>
        <div className="flex items-center justify-between text-[#F87171]">
          <span>{isId ? 'Salah' : 'Wrong'}</span>
          <span className="font-semibold">{stats.wrong}</span>
        </div>
        <div className="flex items-center justify-between text-[#E8A838]">
          <span>{isId ? 'Dilewati' : 'Skipped'}</span>
          <span className="font-semibold">{stats.skipped}</span>
        </div>
        <div className="flex items-center justify-between text-[#94969C]">
          <span>{isId ? 'Belum' : 'Unanswered'}</span>
          <span className="font-semibold">{stats.unanswered}</span>
        </div>
        {flaggedCount > 0 && (
          <div className="col-span-2 flex items-center justify-between text-[#F87171] pt-0.5 border-t border-[#272A30]/70">
            <span className="inline-flex items-center gap-1">
              <Flag className="w-3 h-3" />
              {isId ? 'Diflag Pengguna' : 'User Flagged'}
            </span>
            <span className="font-semibold">{flaggedCount}</span>
          </div>
        )}
      </div>

      {/* Interactive Filter Segmented Control */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0E0F11] border border-[#272A30]">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`flex-1 py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors ${
            filter === 'all'
              ? 'bg-[#1E2025] text-[#F4F3EF]'
              : 'text-[#94969C] hover:text-[#D4D3CE]'
          }`}
        >
          {isId ? `Semua (${barProjection.displayTotal})` : `All (${barProjection.displayTotal})`}
        </button>
        <button
          type="button"
          onClick={() => setFilter('pending')}
          className={`flex-1 py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors ${
            filter === 'pending'
              ? 'bg-[#1E2025] text-[#E8A838]'
              : 'text-[#94969C] hover:text-[#D4D3CE]'
          }`}
        >
          {isId
            ? `Sisa (${stats.skipped + stats.unanswered})`
            : `Todo (${stats.skipped + stats.unanswered})`}
        </button>
        <button
          type="button"
          onClick={() => setFilter('wrong')}
          className={`flex-1 py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors ${
            filter === 'wrong'
              ? 'bg-[#1E2025] text-[#F87171]'
              : 'text-[#94969C] hover:text-[#D4D3CE]'
          }`}
        >
          {isId ? `Salah (${stats.wrong})` : `Wrong (${stats.wrong})`}
        </button>
        {flaggedCount > 0 && (
          <button
            type="button"
            onClick={() => setFilter('flagged')}
            className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors inline-flex items-center gap-1 ${
              filter === 'flagged'
                ? 'bg-[#261214] text-[#F87171]'
                : 'text-[#94969C] hover:text-[#F87171]'
            }`}
            title={isId ? 'Filter soal yang diflag' : 'Filter flagged questions'}
          >
            <Flag className="w-3 h-3" />
            <span>{flaggedCount}</span>
          </button>
        )}
      </div>

      {/* Full Star-Bar Numbered Question Tile Grid (p-1.5 clears outer 3px ring offset on col 1 & col 5) */}
      {visibleEntries.length > 0 ? (
        <div className="space-y-2">
          <div className="grid grid-cols-5 gap-1.5 max-h-[320px] overflow-y-auto p-1.5">
            {visibleEntries.map((entry) => {
              if (entry.kind === 'queued') {
                const slotNum = entry.index + 1;
                return (
                  <button
                    key={`queued-${entry.index}`}
                    type="button"
                    disabled
                    aria-label={
                      isId
                        ? `Soal ${slotNum}: Slot bar belum diisi`
                        : `Question ${slotNum}: Open bar slot`
                    }
                    title={
                      isId
                        ? `#${slotNum} · Slot bar tersisa (klik "Soal AI Baru" saat ingin membuat soal)`
                        : `#${slotNum} · Remaining bar slot (click "New AI Questions" on demand)`
                    }
                    className="h-11 rounded-lg border border-dashed border-[#24272E] bg-[#0F1114]/70 text-[#5D616B] flex flex-col items-center justify-center gap-0.5 cursor-default select-none opacity-75"
                  >
                    <span className="text-xs font-mono font-medium tabular-nums leading-none">
                      {slotNum}
                    </span>
                    <Clock className="w-3 h-3 opacity-60 shrink-0" />
                  </button>
                );
              }

              const { question: q, index: idx, status } = entry;
              const isCurrent = idx === currentIndex;
              const style = statusStyles[status];
              const statusText = isId ? style.labelId : style.labelEn;

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelectIndex(idx)}
                  aria-label={`${isId ? 'Soal' : 'Question'} ${idx + 1}: ${statusText}${
                    q.userFlag ? ` (${getQuestionFlagLabel(q.userFlag.reason, uiLang)})` : ''
                  }${isCurrent ? (isId ? ' (Sedang dibuka)' : ' (Current)') : ''}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  title={`#${idx + 1} · ${statusText}${q.isRemedial ? ' · Remedial' : ''}${
                    q.userFlag ? ` · Flag: ${getQuestionFlagLabel(q.userFlag.reason, uiLang)}` : ''
                  }`}
                  className={`relative h-11 rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer select-none ${
                    style.tile
                  } ${
                    isCurrent
                      ? 'ring-2 ring-[#E8A838] ring-offset-1 ring-offset-[#17191C]'
                      : ''
                  }`}
                >
                  {q.userFlag && (
                    <Flag
                      className="absolute top-0.5 left-1 w-2.5 h-2.5 text-[#F87171] fill-[#F87171]"
                      aria-hidden="true"
                    />
                  )}
                  {q.isRemedial && (
                    <span
                      className="absolute top-0.5 right-1 text-[9px] font-mono font-bold text-[#FBBF24]"
                      aria-hidden="true"
                    >
                      R
                    </span>
                  )}
                  <span className="text-xs font-mono font-semibold tabular-nums leading-none">
                    {idx + 1}
                  </span>
                  {status === 'correct' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : status === 'wrong' ? (
                    <XCircle className="w-3.5 h-3.5 shrink-0" />
                  ) : status === 'skipped' ? (
                    <CircleDashed className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Circle className="w-3 h-3 opacity-45 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
          {filter === 'all' && barProjection.queuedCount > 0 && (
            <p className="text-[11px] font-mono tabular-nums text-[#7D828C] px-0.5">
              {isId
                ? `${questions.length} siap · ${barProjection.queuedCount} slot bar tersisa (on-demand)`
                : `${questions.length} ready · ${barProjection.queuedCount} bar slots left (on-demand)`}
            </p>
          )}
        </div>
      ) : (
        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3 py-4 text-center text-xs text-[#94969C]">
          {filter === 'wrong'
            ? isId
              ? 'Belum ada soal yang salah.'
              : 'No incorrect questions yet.'
            : isId
            ? 'Semua soal pada filter ini sudah terjawab.'
            : 'All questions in this filter are answered.'}
        </div>
      )}

      {/* Quick Action Footer */}
      <div className="pt-1 border-t border-[#272A30] flex flex-col gap-2">
        {nextPendingIdx !== -1 ? (
          <button
            type="button"
            onClick={() => onSelectIndex(nextPendingIdx)}
            className="w-full py-2 px-3 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#343840] text-xs font-medium text-[#F4F3EF] transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <SkipForward className="w-3.5 h-3.5 text-[#E8A838]" />
            <span>
              {isId
                ? `Lompat ke Soal #${nextPendingIdx + 1}`
                : `Jump to Question #${nextPendingIdx + 1}`}
            </span>
          </button>
        ) : (
          <button
            type="button"
            disabled={isGenerating || !canGenerateQuestions}
            onClick={() => onGenerateMoreQuestions(4)}
            className="w-full py-2 px-3 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {isId ? 'Semua Terjawab · Buat 4 Soal' : 'All Done · Generate 4 More'}
            </span>
          </button>
        )}
      </div>
    </aside>
  );
};

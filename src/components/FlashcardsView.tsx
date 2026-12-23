import React, { useMemo, useRef, useState } from 'react';
import { FlashcardItem, StudySet, UiLanguage } from '../types';
import { RichStudyText } from './RichStudyText';
import {
  exportFlashcardsAnkiTxt,
  exportFlashcardsCsv,
  parseAnkiOrCsvFlashcards,
} from '../utils/exportImport';
import { buildReviewQueue, selectInterleavedConcepts } from '../utils/knowledgeRetention';
import {
  evaluateStudyFoundation,
  getFoundationBlockingMessage,
} from '../utils/studyFoundationGate';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Download,
  Layers,
  Lightbulb,
  Loader2,
  Lock,
  Plus,
  RotateCw,
  Shuffle,
  Target,
  Upload,
} from 'lucide-react';

interface FlashcardsViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  isGenerating: boolean;
  onGenerateFlashcards: () => Promise<void>;
  onBuildFoundation?: () => void;
  onUpdateFlashcards: (cards: FlashcardItem[]) => void;
  onFlashcardReviewed?: (card: FlashcardItem, outcome: 'learning' | 'known') => void;
  onLaunchConceptReviewDrill?: (conceptIds: string[], label: string) => void;
  onLaunchConceptExplainBack?: (conceptId: string) => void;
  onLaunchInterleavedReview?: (conceptIds: string[]) => void;
}

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  studySet,
  uiLang,
  isGenerating,
  onGenerateFlashcards,
  onBuildFoundation,
  onUpdateFlashcards,
  onFlashcardReviewed,
  onLaunchConceptReviewDrill,
  onLaunchConceptExplainBack,
  onLaunchInterleavedReview,
}) => {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newHint, setNewHint] = useState('');
  const [newConceptId, setNewConceptId] = useState('');
  const [showReviewQueue, setShowReviewQueue] = useState(true);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const isId = uiLang === 'id';
  const cards = studySet.flashcards;
  const safeIndex = cards.length > 0 ? Math.min(index, cards.length - 1) : 0;
  const currentCard = cards[safeIndex];

  const handleFlip = () => {
    setFlipped((prev) => !prev);
  };

  const handleGo = (nextIdx: number) => {
    setFlipped(false);
    setShowHint(false);
    setIndex(nextIdx);
  };

  const handleShuffle = () => {
    const shuffled = [...cards].sort(() => Math.random() - 0.5);
    onUpdateFlashcards(shuffled);
    handleGo(0);
  };

  const handleSetMastery = (mastery: 'learning' | 'known') => {
    if (!currentCard) return;
    const updated = cards.map((c) =>
      c.id === currentCard.id
        ? { ...c, mastery, reviewCount: c.reviewCount + 1 }
        : c
    );
    onUpdateFlashcards(updated);
    onFlashcardReviewed?.(currentCard, mastery);
    if (safeIndex < cards.length - 1) {
      handleGo(safeIndex + 1);
    } else {
      setFlipped(false);
    }
  };

  const handleAddCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    const item: FlashcardItem = {
      id: `fc-man-${Date.now()}`,
      front: newFront.trim(),
      back: newBack.trim(),
      hint: newHint.trim() || undefined,
      difficultyLikert: studySet.likertLevel,
      mastery: 'new',
      reviewCount: 0,
      conceptIds: newConceptId ? [newConceptId] : undefined,
    };
    onUpdateFlashcards([...cards, item]);
    setNewFront('');
    setNewBack('');
    setNewHint('');
    setNewConceptId('');
    setShowAddForm(false);
    handleGo(cards.length);
  };

  const handleImportAnkiOrCsv = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setImportFeedback(null);
    try {
      const text = await file.text();
      const imported = parseAnkiOrCsvFlashcards(text);
      onUpdateFlashcards([...cards, ...imported]);
      setImportFeedback(
        isId
          ? `Berhasil mengimpor ${imported.length} flashcard dari "${file.name}".`
          : `Imported ${imported.length} flashcards from "${file.name}".`
      );
    } catch (err) {
      setImportFeedback(err instanceof Error ? err.message : 'Gagal mengimpor flashcard.');
    }
  };

  const knownCount = cards.filter((c) => c.mastery === 'known').length;
  const foundation = useMemo(() => evaluateStudyFoundation(studySet), [studySet]);
  const reviewQueue = useMemo(() => buildReviewQueue(studySet), [studySet]);
  const dueCount = useMemo(() => reviewQueue.filter((r) => r.isDue).length, [reviewQueue]);
  const kgNodes = studySet.knowledgeGraph?.nodes || [];

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-8">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#272A30] pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-[#F4F3EF]">
            Flashcards
          </h1>
          <p className="text-xs text-[#94969C] font-mono tabular-nums mt-1">
            {cards.length} {isId ? 'kartu' : 'cards'} · {knownCount}{' '}
            {isId ? 'dikuasai' : 'mastered'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept=".txt,.csv,.tsv"
            className="hidden"
            onChange={(e) => handleImportAnkiOrCsv(e.target.files)}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {isId ? 'Impor Anki/CSV' : 'Import Anki/CSV'}
          </button>
          {cards.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => exportFlashcardsAnkiTxt(studySet)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Anki (.txt)
              </button>
              <button
                type="button"
                onClick={() => exportFlashcardsCsv(studySet)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#E8A838]" />
            {isId ? 'Tambah Manual' : 'Add Card'}
          </button>
          <button
            type="button"
            disabled={isGenerating || !foundation.canGenerateQuestions}
            onClick={onGenerateFlashcards}
            title={
              foundation.canGenerateQuestions
                ? undefined
                : getFoundationBlockingMessage(foundation, uiLang)
            }
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : foundation.canGenerateQuestions ? (
              <Layers className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            {isId ? 'Buat Flashcard AI' : 'Generate AI Cards'}
          </button>
        </div>
      </div>

      {!foundation.canGenerateQuestions && (
        <div className="rounded-xl bg-[#17191C] border border-[#E8A838]/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <p className="text-[#94969C]">
            {getFoundationBlockingMessage(foundation, uiLang)}
          </p>
          {onBuildFoundation && foundation.hasSource && (
            <button
              type="button"
              onClick={onBuildFoundation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold shrink-0 whitespace-nowrap"
            >
              {isId ? 'Susun KG & Study Guide' : 'Build KG & Study Guide'}
            </button>
          )}
        </div>
      )}

      {importFeedback && (
        <div className="rounded-xl bg-[#17191C] border border-[#E8A838]/45 px-4 py-2.5 text-xs text-[#F4F3EF]">
          {importFeedback}
        </div>
      )}

      {/* Manual Add Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddCard}
          className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newFront}
              onChange={(e) => setNewFront(e.target.value)}
              placeholder={isId ? 'Sisi Depan (Pertanyaan / Istilah)...' : 'Front (Prompt / Term)...'}
              className="rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
            />
            <input
              type="text"
              required
              value={newBack}
              onChange={(e) => setNewBack(e.target.value)}
              placeholder={isId ? 'Sisi Belakang (Jawaban)...' : 'Back (Answer)...'}
              className="rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={newHint}
              onChange={(e) => setNewHint(e.target.value)}
              placeholder={isId ? 'Petunjuk singkat (opsional)...' : 'Optional hint...'}
              className="flex-1 min-w-[180px] rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
            />
            {kgNodes.length > 0 && (
              <select
                value={newConceptId}
                onChange={(e) => setNewConceptId(e.target.value)}
                className="rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none max-w-[220px]"
              >
                <option value="">{isId ? 'Tautkan konsep (opsional)' : 'Link concept (optional)'}</option>
                {kgNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            )}
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {isId ? 'Simpan Kartu' : 'Save Card'}
            </button>
          </div>
        </form>
      )}

      {/* P6: Compact SM-2 Concept Review Schedule */}
      {reviewQueue.length > 0 && (
        <section className="rounded-xl bg-[#17191C] border border-[#272A30] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowReviewQueue((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E2025]/60 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CalendarClock className="w-4 h-4 text-[#E8A838] shrink-0" />
              <div>
                <h2 className="text-sm font-display font-semibold text-[#F4F3EF]">
                  {isId ? 'Jadwal Review Konsep (SM-2)' : 'Concept Review Schedule (SM-2)'}
                </h2>
                <p className="text-[11px] text-[#94969C]">
                  {isId
                    ? `${dueCount} jatuh tempo dari ${reviewQueue.length} konsep terjadwal · Jadwal review ≠ skor penguasaan (mastery).`
                    : `${dueCount} due out of ${reviewQueue.length} scheduled · Review schedule ≠ mastery score.`}
                </p>
              </div>
            </div>
            {showReviewQueue ? (
              <ChevronUp className="w-4 h-4 text-[#94969C] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#94969C] shrink-0" />
            )}
          </button>

          {showReviewQueue && (
            <div className="border-t border-[#272A30] divide-y divide-[#272A30]">
              {reviewQueue.slice(0, 6).map((item) => (
                <div
                  key={item.conceptId}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#F4F3EF] truncate">
                        {item.conceptLabel}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          item.isDue
                            ? 'bg-[#2A1F10] border border-[#E8A838]/50 text-[#FDE68A]'
                            : 'bg-[#0E0F11] border border-[#272A30] text-[#94969C]'
                        }`}
                      >
                        {item.isDue
                          ? isId
                            ? 'Jatuh Tempo'
                            : 'Due'
                          : isId
                          ? `${Math.ceil(item.daysUntilDue)}h lagi`
                          : `in ${Math.ceil(item.daysUntilDue)}d`}
                      </span>
                      <span className="font-mono text-[10px] text-[#94969C] tabular-nums">
                        {isId ? 'Risiko lupa' : 'Risk'} ~{Math.round(item.forgettingRisk * 100)}%
                      </span>
                    </div>
                    <p className="text-[11px] text-[#94969C]">{item.reasons.slice(0, 2).join(' ')}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onLaunchConceptReviewDrill && (
                      <button
                        type="button"
                        onClick={() => onLaunchConceptReviewDrill([item.conceptId], item.conceptLabel)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#E8A838] text-[#F4F3EF] text-[11px] font-medium transition-colors"
                      >
                        <Target className="w-3 h-3 text-[#E8A838]" />
                        {isId ? 'Latih Soal' : 'Drill'}
                      </button>
                    )}
                    {onLaunchConceptExplainBack && (
                      <button
                        type="button"
                        onClick={() => onLaunchConceptExplainBack(item.conceptId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#34D399] text-[#F4F3EF] text-[11px] font-medium transition-colors"
                      >
                        <Brain className="w-3 h-3 text-[#34D399]" />
                        Explain Back
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {onLaunchInterleavedReview && dueCount >= 1 && (
                <div className="px-5 py-2.5 bg-[#0E0F11]/60 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-[#94969C]">
                    {isId
                      ? 'Campur konsep yang saling terhubung pada Knowledge Graph.'
                      : 'Mix concepts connected in the Knowledge Graph.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const seeds = reviewQueue.slice(0, 2).map((r) => r.conceptId);
                      const mixed = selectInterleavedConcepts(studySet, seeds, 4);
                      onLaunchInterleavedReview(mixed);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-[11px] font-semibold transition-colors whitespace-nowrap"
                  >
                    <Shuffle className="w-3 h-3" />
                    {isId ? 'Latihan Interleaved' : 'Interleaved Review'}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Card Stage */}
      {!currentCard ? (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-12 text-center space-y-3">
          <p className="text-sm text-[#94969C] prose-measure mx-auto">
            {isId
              ? 'Belum ada flashcard. Klik "Buat Flashcard AI" atau "Impor Anki/CSV" untuk memulai.'
              : 'No flashcards yet. Click "Generate AI Cards" or "Import Anki/CSV" to begin.'}
          </p>
        </div>
      ) : (
        <div className="max-w-2xl mx-auto space-y-5">
          {/* 3D Flip Card */}
          <div className="perspective-1000">
            <div
              role="button"
              tabIndex={0}
              onClick={handleFlip}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleFlip();
                }
              }}
              className={`relative w-full min-h-[300px] text-left transition-transform duration-500 transform-style-3d cursor-pointer ${
                flipped ? 'rotate-y-180' : ''
              }`}
              aria-label="Flip flashcard"
            >
              {/* Front */}
              <div className="absolute inset-0 backface-hidden rounded-xl bg-[#17191C] border border-[#343840] p-8 flex flex-col justify-between overflow-y-auto">
                <div className="flex items-center justify-between text-xs text-[#94969C] font-mono tabular-nums">
                  <span>
                    {safeIndex + 1} / {cards.length} · Front
                  </span>
                  <span className="text-[#E8A838]">
                    {currentCard.mastery === 'known'
                      ? isId
                        ? 'Dikuasai'
                        : 'Known'
                      : currentCard.mastery === 'learning'
                      ? isId
                        ? 'Perlu Ulang'
                        : 'Learning'
                      : isId
                      ? 'Baru'
                      : 'New'}
                  </span>
                </div>

                <div className="my-auto py-4 text-center">
                  <RichStudyText
                    text={currentCard.front}
                    className="text-xl sm:text-2xl font-display font-semibold text-[#F4F3EF] leading-snug prose-measure mx-auto"
                  />
                </div>

                <div className="flex items-center justify-between text-xs text-[#94969C]">
                  <span>{isId ? 'Klik kartu untuk membalik' : 'Click card to flip'}</span>
                  <RotateCw className="w-4 h-4 text-[#E8A838]" />
                </div>
              </div>

              {/* Back */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-xl bg-[#0F211B] border border-[#34D399]/50 p-8 flex flex-col justify-between overflow-y-auto">
                <div className="flex items-center justify-between text-xs text-[#34D399] font-mono tabular-nums">
                  <span>
                    {safeIndex + 1} / {cards.length} · Answer
                  </span>
                  <span>Likert {currentCard.difficultyLikert}/6</span>
                </div>

                <div className="my-auto py-4 text-center">
                  <RichStudyText
                    text={currentCard.back}
                    className="text-lg sm:text-xl font-medium text-[#F4F3EF] leading-relaxed prose-measure mx-auto"
                  />
                </div>

                <div className="flex items-center justify-between text-xs text-[#D4D3CE]">
                  <span>{isId ? 'Klik untuk kembali ke depan' : 'Click to flip back'}</span>
                  <RotateCw className="w-4 h-4 text-[#34D399]" />
                </div>
              </div>
            </div>
          </div>

          {/* Hint & Controls */}
          {currentCard.hint && (
            <div className="flex justify-center">
              {showHint ? (
                <div className="text-xs text-[#F4F3EF] bg-[#17191C] border border-[#272A30] rounded-lg px-4 py-2 prose-measure">
                  <RichStudyText text={currentCard.hint} inlineOnly />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#E8A838] hover:underline"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {isId ? 'Tampilkan Petunjuk' : 'Show Hint'}
                </button>
              )}
            </div>
          )}

          {/* Mastery & Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => handleGo(safeIndex - 1)}
                className="p-2.5 rounded-lg bg-[#17191C] border border-[#272A30] text-[#F4F3EF] hover:border-[#E8A838]/70 disabled:opacity-40 transition-colors"
                aria-label="Previous card"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleShuffle}
                className="p-2.5 rounded-lg bg-[#17191C] border border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF] hover:border-[#E8A838]/70 transition-colors"
                title="Shuffle"
                aria-label="Shuffle cards"
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safeIndex >= cards.length - 1}
                onClick={() => handleGo(safeIndex + 1)}
                className="p-2.5 rounded-lg bg-[#17191C] border border-[#272A30] text-[#F4F3EF] hover:border-[#E8A838]/70 disabled:opacity-40 transition-colors"
                aria-label="Next card"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleSetMastery('learning')}
                className="px-4 py-2 rounded-lg bg-[#261214] border border-[#F87171]/60 hover:bg-[#31171A] text-xs font-semibold text-[#FCA5A5] transition-colors whitespace-nowrap shrink-0"
              >
                {isId ? 'Perlu Diulang' : 'Still Learning'}
              </button>
              <button
                type="button"
                onClick={() => handleSetMastery('known')}
                className="px-4 py-2 rounded-lg bg-[#0F211B] border border-[#34D399]/70 hover:bg-[#152D25] text-xs font-semibold text-[#34D399] transition-colors whitespace-nowrap shrink-0"
              >
                {isId ? 'Sudah Hafal' : 'Got It'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

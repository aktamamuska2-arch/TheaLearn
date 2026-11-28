import React, { useRef, useState } from 'react';
import { FlashcardItem, StudySet, UiLanguage } from '../types';
import { RichStudyText } from './RichStudyText';
import {
  exportFlashcardsAnkiTxt,
  exportFlashcardsCsv,
  parseAnkiOrCsvFlashcards,
} from '../utils/exportImport';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Layers,
  Lightbulb,
  Loader2,
  Plus,
  RotateCw,
  Shuffle,
  Upload,
} from 'lucide-react';

interface FlashcardsViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  isGenerating: boolean;
  onGenerateFlashcards: () => Promise<void>;
  onUpdateFlashcards: (cards: FlashcardItem[]) => void;
}

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  studySet,
  uiLang,
  isGenerating,
  onGenerateFlashcards,
  onUpdateFlashcards,
}) => {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newHint, setNewHint] = useState('');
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
    };
    onUpdateFlashcards([...cards, item]);
    setNewFront('');
    setNewBack('');
    setNewHint('');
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
            disabled={isGenerating}
            onClick={onGenerateFlashcards}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Layers className="w-3.5 h-3.5" />
            )}
            {isId ? 'Buat Flashcard AI' : 'Generate AI Cards'}
          </button>
        </div>
      </div>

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
          <div className="flex items-center gap-3">
            <input
              type="text"
              value={newHint}
              onChange={(e) => setNewHint(e.target.value)}
              placeholder={isId ? 'Petunjuk singkat (opsional)...' : 'Optional hint...'}
              className="flex-1 rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3.5 py-2 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              {isId ? 'Simpan Kartu' : 'Save Card'}
            </button>
          </div>
        </form>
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

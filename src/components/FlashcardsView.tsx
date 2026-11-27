import React, { useRef, useState } from 'react';
import { FlashcardItem, StudySet, UiLanguage } from '../types';
import {
  exportFlashcardsAnkiTxt,
  exportFlashcardsCsv,
  parseAnkiOrCsvFlashcards,
} from '../utils/exportImport';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Lightbulb,
  Loader2,
  Plus,
  RotateCw,
  Shuffle,
  Sparkles,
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
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2E2252] pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">Flashcards</h1>
          <p className="text-xs text-slate-400 font-mono tabular-nums mt-1">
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#2E2252] text-xs font-medium text-slate-200 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            {isId ? 'Impor Anki/CSV' : 'Import Anki/CSV'}
          </button>
          {cards.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => exportFlashcardsAnkiTxt(studySet)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#2E2252] text-xs font-medium text-slate-200 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Anki (.txt)
              </button>
              <button
                type="button"
                onClick={() => exportFlashcardsCsv(studySet)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#2E2252] text-xs font-medium text-slate-200 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#2E2252] text-xs font-medium text-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            {isId ? 'Tambah Manual' : 'Add Card'}
          </button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={onGenerateFlashcards}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors disabled:opacity-60"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {isId ? 'Buat Flashcard AI' : 'Generate AI Cards'}
          </button>
        </div>
      </div>

      {importFeedback && (
        <div className="rounded-xl bg-[#1D133E] border border-[#C4A5E8]/40 px-4 py-2.5 text-xs text-[#E9D8FD]">
          {importFeedback}
        </div>
      )}

      {/* Manual Add Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddCard}
          className="rounded-2xl bg-[#181032] border border-[#2E2252] p-5 space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newFront}
              onChange={(e) => setNewFront(e.target.value)}
              placeholder={isId ? 'Sisi Depan (Pertanyaan / Istilah)...' : 'Front (Prompt / Term)...'}
              className="rounded-xl bg-[#0D061F] border border-[#2E2252] focus:border-[#C4A5E8] px-3.5 py-2.5 text-sm text-white focus:outline-none"
            />
            <input
              type="text"
              required
              value={newBack}
              onChange={(e) => setNewBack(e.target.value)}
              placeholder={isId ? 'Sisi Belakang (Jawaban)...' : 'Back (Answer)...'}
              className="rounded-xl bg-[#0D061F] border border-[#2E2252] focus:border-[#C4A5E8] px-3.5 py-2.5 text-sm text-white focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-3">
            <input
              type="text"
              value={newHint}
              onChange={(e) => setNewHint(e.target.value)}
              placeholder={isId ? 'Petunjuk singkat (opsional)...' : 'Optional hint...'}
              className="flex-1 rounded-xl bg-[#0D061F] border border-[#2E2252] focus:border-[#C4A5E8] px-3.5 py-2 text-xs text-white focus:outline-none"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#C4A5E8] text-[#0D061F] text-xs font-semibold"
            >
              {isId ? 'Simpan Kartu' : 'Save Card'}
            </button>
          </div>
        </form>
      )}

      {/* Card Stage */}
      {!currentCard ? (
        <div className="rounded-2xl bg-[#181032] border border-[#2E2252] p-12 text-center space-y-3">
          <p className="text-sm text-slate-300">
            {isId
              ? 'Belum ada flashcard. Klik "Buat Flashcard AI" atau "Impor Anki/CSV" untuk memulai.'
              : 'No flashcards yet. Click "Generate AI Cards" or "Import Anki/CSV" to begin.'}
          </p>
        </div>
      ) : (
        <div className="max-w-2xl mx-auto space-y-5">
          {/* 3D Flip Card */}
          <div className="perspective-1000">
            <button
              type="button"
              onClick={handleFlip}
              className={`relative w-full min-h-[300px] text-left transition-transform duration-500 transform-style-3d cursor-pointer ${
                flipped ? 'rotate-y-180' : ''
              }`}
              aria-label="Flip flashcard"
            >
              {/* Front */}
              <div className="absolute inset-0 backface-hidden rounded-2xl bg-[#1B1238] border border-[#38296B] p-8 flex flex-col justify-between shadow-xl">
                <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
                  <span>
                    {safeIndex + 1} / {cards.length} · Front
                  </span>
                  <span className="text-[#C4A5E8]">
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
                  <p className="text-xl sm:text-2xl font-display font-semibold text-white leading-snug text-balance">
                    {currentCard.front}
                  </p>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{isId ? 'Klik kartu untuk membalik' : 'Click card to flip'}</span>
                  <RotateCw className="w-4 h-4 text-[#C4A5E8]" />
                </div>
              </div>

              {/* Back */}
              <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl bg-[#16272B] border border-[#4ADE80]/50 p-8 flex flex-col justify-between shadow-xl">
                <div className="flex items-center justify-between text-xs text-[#4ADE80] font-mono tabular-nums">
                  <span>
                    {safeIndex + 1} / {cards.length} · Answer
                  </span>
                  <span>Likert {currentCard.difficultyLikert}/6</span>
                </div>

                <div className="my-auto py-4 text-center">
                  <p className="text-lg sm:text-xl font-medium text-white leading-relaxed">
                    {currentCard.back}
                  </p>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>{isId ? 'Klik untuk kembali ke depan' : 'Click to flip back'}</span>
                  <RotateCw className="w-4 h-4 text-[#4ADE80]" />
                </div>
              </div>
            </button>
          </div>

          {/* Hint & Controls */}
          {currentCard.hint && (
            <div className="flex justify-center">
              {showHint ? (
                <p className="text-xs text-[#E9D8FD] bg-[#1E1442] border border-[#3B2B6E] rounded-xl px-4 py-2">
                  {currentCard.hint}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#C4A5E8] hover:underline"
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
                className="p-2.5 rounded-full bg-[#1B1238] border border-[#2E2252] text-white hover:border-[#C4A5E8] disabled:opacity-40 transition-colors"
                aria-label="Previous card"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleShuffle}
                className="p-2.5 rounded-full bg-[#1B1238] border border-[#2E2252] text-slate-200 hover:text-white hover:border-[#C4A5E8] transition-colors"
                title="Shuffle"
                aria-label="Shuffle cards"
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safeIndex >= cards.length - 1}
                onClick={() => handleGo(safeIndex + 1)}
                className="p-2.5 rounded-full bg-[#1B1238] border border-[#2E2252] text-white hover:border-[#C4A5E8] disabled:opacity-40 transition-colors"
                aria-label="Next card"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleSetMastery('learning')}
                className="px-4 py-2 rounded-full bg-[#2D1528] border border-[#F87171]/60 hover:bg-[#3B1B34] text-xs font-semibold text-[#FCA5A5] transition-colors"
              >
                {isId ? 'Perlu Diulang' : 'Still Learning'}
              </button>
              <button
                type="button"
                onClick={() => handleSetMastery('known')}
                className="px-4 py-2 rounded-full bg-[#152B2B] border border-[#4ADE80]/70 hover:bg-[#1D3C3C] text-xs font-semibold text-[#4ADE80] transition-colors"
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

import React, { useEffect, useState } from 'react';
import {
  QuestionFlagReason,
  QuestionItem,
  QuestionUserFlag,
  UiLanguage,
} from '../types';
import { QUESTION_FLAG_OPTIONS } from '../constants/questionFlags';
import { ArrowRight, Check, Flag, Trash2, X } from 'lucide-react';

interface QuestionFlagModalProps {
  isOpen: boolean;
  question: QuestionItem | null;
  questionNumber: number;
  uiLang: UiLanguage;
  mode: 'smart_study' | 'test';
  onClose: () => void;
  onSubmitFlag: (flag: QuestionUserFlag) => void;
  onClearFlag?: () => void;
}

export const QuestionFlagModal: React.FC<QuestionFlagModalProps> = ({
  isOpen,
  question,
  questionNumber,
  uiLang,
  mode,
  onClose,
  onSubmitFlag,
  onClearFlag,
}) => {
  const isId = uiLang === 'id';
  const [selectedReason, setSelectedReason] = useState<QuestionFlagReason>('katex_unreadable');
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !question) return;
    setSelectedReason(question.userFlag?.reason || 'katex_unreadable');
    setNote(question.userFlag?.note || '');
    setErrorMsg(null);
  }, [isOpen, question?.id]);

  if (!isOpen || !question) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = note.trim();
    if (selectedReason === 'other' && trimmed.length < 3) {
      setErrorMsg(
        isId
          ? 'Mohon tulis catatan singkat untuk alasan "Masalah Lainnya".'
          : 'Please enter a short note describing the issue.'
      );
      return;
    }
    onSubmitFlag({
      reason: selectedReason,
      note: trimmed || undefined,
      flaggedAt: Date.now(),
      flaggedInMode: mode,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="flag-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#272A30] bg-[#111214]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#261214] border border-[#F87171]/40 flex items-center justify-center text-[#F87171] shrink-0">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="flag-modal-title"
                className="text-sm font-display font-semibold text-[#F4F3EF] truncate"
              >
                {isId ? `Tandai Masalah Soal #${questionNumber}` : `Flag Issue on Question #${questionNumber}`}
              </h3>
              <p className="text-[11px] text-[#94969C] truncate">
                {isId
                  ? 'Laporan langsung diteruskan ke profil AI dan lanjut ke soal berikutnya.'
                  : 'Your flag guides AI quality and advances to the next question.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors shrink-0"
            aria-label={isId ? 'Tutup' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
          <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 text-xs text-[#94969C] line-clamp-2">
            {question.question}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#D4D3CE]">
              {isId ? 'Pilih Jenis Masalah Soal' : 'Select Question Issue'}
            </label>
            <div className="space-y-1.5">
              {QUESTION_FLAG_OPTIONS.map((opt) => {
                const isSelected = selectedReason === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSelectedReason(opt.id);
                      setErrorMsg(null);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors flex items-start gap-3 ${
                      isSelected
                        ? 'bg-[#261214]/70 border-[#F87171]/70 text-[#F4F3EF]'
                        : 'bg-[#111214] border-[#272A30] hover:border-[#3E424B] text-[#D4D3CE]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[#F87171] border-[#F87171] text-[#1F0911]'
                          : 'border-[#4B505B]'
                      }`}
                    >
                      {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-[#F4F3EF]">
                        {isId ? opt.labelId : opt.labelEn}
                      </span>
                      <span className="block text-[11px] text-[#94969C] mt-0.5 leading-snug">
                        {isId ? opt.descriptionId : opt.descriptionEn}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="flag-note-input" className="block text-xs font-medium text-[#D4D3CE]">
              {isId ? 'Catatan Tambahan (Opsional)' : 'Additional Note (Optional)'}
            </label>
            <textarea
              id="flag-note-input"
              rows={2}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={
                isId
                  ? 'Contoh: Simbol $ tidak tertutup, opsi B & C sama, atau soal membahas bab lain...'
                  : 'Example: Unclosed $ math tag, duplicate options B & C, or wrong topic...'
              }
              className="w-full rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none resize-none"
            />
          </div>

          {errorMsg && (
            <p className="text-xs text-[#FCA5A5] font-medium">{errorMsg}</p>
          )}

          {/* Footer CTA */}
          <div className="pt-2 border-t border-[#272A30] flex flex-wrap items-center justify-between gap-2">
            <div>
              {question.userFlag && onClearFlag && (
                <button
                  type="button"
                  onClick={onClearFlag}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#111214] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#94969C] hover:text-[#F4F3EF] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isId ? 'Hapus Flag' : 'Remove Flag'}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg bg-[#111214] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] transition-colors"
              >
                {isId ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors"
              >
                <span>
                  {isId ? 'Simpan Flag & Soal Berikutnya' : 'Save Flag & Next Question'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

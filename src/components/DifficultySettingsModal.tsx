import React from 'react';
import { LikertLevel, UiLanguage, VariabilityIndicatorId } from '../types';
import {
  getDefaultIndicatorsForLikert,
  LIKERT_LEVELS,
  VARIABILITY_INDICATORS,
} from '../constants/variability';
import { Check, Layers, SlidersHorizontal, X } from 'lucide-react';

interface DifficultySettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  likertLevel: LikertLevel;
  enabledIndicators: VariabilityIndicatorId[];
  uiLang: UiLanguage;
  onChangeLikert: (level: LikertLevel, syncRecommendedIndicators: boolean) => void;
  onToggleIndicator: (id: VariabilityIndicatorId) => void;
}

export const DifficultySettingsModal: React.FC<DifficultySettingsModalProps> = ({
  isOpen,
  onClose,
  likertLevel,
  enabledIndicators,
  uiLang,
  onChangeLikert,
  onToggleIndicator,
}) => {
  if (!isOpen) return null;

  const isId = uiLang === 'id';
  const currentMeta = LIKERT_LEVELS.find((l) => l.level === likertLevel) ?? LIKERT_LEVELS[2];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30] bg-[#0B0C0E]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#17191C] border border-[#272A30] flex items-center justify-center text-[#E8A838]">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-[#F4F3EF]">
                {isId
                  ? 'Pengaturan Kesulitan Likert 1–6 & 10 Indikator Kebervariasian'
                  : 'Likert 1–6 Difficulty & 10 Variability Indicators'}
              </h2>
              <p className="text-xs text-[#94969C]">
                {isId
                  ? 'Semakin tinggi skala Likert, semakin banyak indikator kebervariasian aktif untuk soal HOTS yang tidak monoton.'
                  : 'Higher Likert tiers activate more variability indicators so difficult questions remain richly diverse.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-6">
          {/* Likert 1-6 Scale Selector */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-display font-semibold text-[#F4F3EF]">
                {isId ? 'Skala Kesulitan Soal (Likert 1–6)' : 'Question Difficulty Scale (Likert 1–6)'}
              </span>
              <span className="text-xs font-mono tabular-nums text-[#E8A838]">
                {enabledIndicators.length}/10 {isId ? 'indikator aktif' : 'indicators active'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {LIKERT_LEVELS.map((item) => {
                const selected = item.level === likertLevel;
                return (
                  <button
                    key={item.level}
                    type="button"
                    onClick={() => onChangeLikert(item.level, true)}
                    className={`rounded-lg p-3 text-left border transition-colors ${
                      selected
                        ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                        : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#343840]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-base font-mono font-bold tabular-nums text-[#E8A838]">
                        {item.level}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#94969C]">
                        {item.recommendedIndicatorCount}/10
                      </span>
                    </div>
                    <p className="text-xs font-medium leading-snug">
                      {(isId ? item.labelId : item.labelEn).replace(/^\d+\s*·\s*/, '')}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-4 py-3 flex items-center justify-between gap-3">
              <p className="text-xs text-[#D4D3CE] prose-measure">
                <strong className="text-[#E8A838]">
                  {isId ? currentMeta.labelId : currentMeta.labelEn}:
                </strong>{' '}
                {isId ? currentMeta.shortDescId : currentMeta.shortDescEn}
              </p>
              <button
                type="button"
                onClick={() => onChangeLikert(likertLevel, true)}
                className="text-xs font-medium text-[#E8A838] hover:underline whitespace-nowrap shrink-0"
              >
                {isId ? 'Pakai Preset Level' : 'Apply Preset'}
              </button>
            </div>
          </div>

          {/* 10 Variability Indicators Matrix */}
          <div className="pt-5 border-t border-[#272A30] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-[#F4F3EF] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#E8A838]" />
                {isId
                  ? '10 Indikator Kebervariasian Soal'
                  : '10 Question Variability Indicators'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  const all = getDefaultIndicatorsForLikert(6);
                  all.forEach((id) => {
                    if (!enabledIndicators.includes(id)) onToggleIndicator(id);
                  });
                }}
                className="text-xs text-[#E8A838] hover:underline"
              >
                {isId ? 'Aktifkan Semua (10/10)' : 'Enable All (10/10)'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {VARIABILITY_INDICATORS.map((ind) => {
                const isActive = enabledIndicators.includes(ind.id);
                return (
                  <button
                    key={ind.id}
                    type="button"
                    onClick={() => onToggleIndicator(ind.id)}
                    className={`rounded-lg p-3.5 text-left border transition-colors flex items-start gap-3 ${
                      isActive
                        ? 'bg-[#1E2025] border-[#E8A838]/70 text-[#F4F3EF]'
                        : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:border-[#343840]'
                    }`}
                  >
                    <div
                      className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                        isActive
                          ? 'bg-[#E8A838] border-[#E8A838] text-[#111214]'
                          : 'bg-transparent border-[#343840]'
                      }`}
                    >
                      {isActive && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F4F3EF]">
                          {isId ? ind.titleId : ind.titleEn}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-[#94969C] shrink-0">
                          ≥ L{ind.minRecommendedLikert}
                        </span>
                      </div>
                      <p className="text-xs text-[#D4D3CE] mt-1 leading-relaxed">
                        {isId ? ind.descriptionId : ind.descriptionEn}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#272A30] bg-[#0B0C0E]">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#E8A838] text-[#111214] hover:bg-[#F0B954] text-xs font-semibold transition-colors"
          >
            {isId ? 'Simpan Pengaturan' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { LikertLevel, UiLanguage, VariabilityIndicatorId } from '../types';
import {
  getDefaultIndicatorsForLikert,
  LIKERT_LEVELS,
  VARIABILITY_INDICATORS,
} from '../constants/variability';
import { Check, SlidersHorizontal, Sparkles, X } from 'lucide-react';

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl bg-[#130A2B] border border-[#2E2252] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2E2252]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#24164A] border border-[#3B2B6E] flex items-center justify-center text-[#C4A5E8]">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-white">
                {isId
                  ? 'Pengaturan Kesulitan Likert 1–6 & 10 Indikator Kebervariasian'
                  : 'Likert 1–6 Difficulty & 10 Variability Indicators'}
              </h2>
              <p className="text-xs text-slate-400">
                {isId
                  ? 'Semakin tinggi skala Likert, semakin banyak indikator kebervariasian aktif untuk soal HOTS yang tidak monoton.'
                  : 'Higher Likert tiers activate more variability indicators so difficult questions remain richly diverse.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#1F1542] transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-6">
          {/* Likert 1-6 Scale Selector */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-display font-semibold text-white">
                {isId ? 'Skala Kesulitan Soal (Likert 1–6)' : 'Question Difficulty Scale (Likert 1–6)'}
              </span>
              <span className="text-xs font-mono tabular-nums text-[#C4A5E8]">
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
                    className={`rounded-xl p-3 text-left border transition-all ${
                      selected
                        ? 'bg-[#2C1E57] border-[#C4A5E8] text-white'
                        : 'bg-[#181032] border-[#2E2252] text-slate-300 hover:border-[#493780]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-base font-mono font-bold tabular-nums text-[#C4A5E8]">
                        {item.level}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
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

            <div className="rounded-xl bg-[#1B1238] border border-[#2E2252] px-4 py-3 flex items-center justify-between gap-3">
              <p className="text-xs text-slate-200">
                <strong className="text-[#C4A5E8]">
                  {isId ? currentMeta.labelId : currentMeta.labelEn}:
                </strong>{' '}
                {isId ? currentMeta.shortDescId : currentMeta.shortDescEn}
              </p>
              <button
                type="button"
                onClick={() => onChangeLikert(likertLevel, true)}
                className="text-xs font-medium text-[#C4A5E8] hover:underline whitespace-nowrap shrink-0"
              >
                {isId ? 'Pakai Preset Level' : 'Apply Preset'}
              </button>
            </div>
          </div>

          {/* 10 Variability Indicators Matrix */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C4A5E8]" />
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
                className="text-xs text-[#C4A5E8] hover:underline"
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
                    className={`rounded-xl p-3.5 text-left border transition-colors flex items-start gap-3 ${
                      isActive
                        ? 'bg-[#1E1442] border-[#C4A5E8]/60 text-white'
                        : 'bg-[#150D2D] border-[#2E2252] text-slate-400 hover:border-[#433275]'
                    }`}
                  >
                    <div
                      className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                        isActive
                          ? 'bg-[#C4A5E8] border-[#C4A5E8] text-[#0D061F]'
                          : 'bg-transparent border-[#433275]'
                      }`}
                    >
                      {isActive && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">
                          {isId ? ind.titleId : ind.titleEn}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          ≥ L{ind.minRecommendedLikert}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300/90 mt-1 leading-relaxed">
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
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#2E2252] bg-[#0F0724]">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-white text-[#0D061F] hover:bg-slate-100 text-xs font-semibold transition-colors"
          >
            {isId ? 'Simpan Pengaturan' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};

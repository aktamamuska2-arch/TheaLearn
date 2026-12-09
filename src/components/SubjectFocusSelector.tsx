import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SubjectFocus, UiLanguage } from '../types';
import { Check, ChevronDown, Search, Sparkles } from 'lucide-react';

export interface SubjectCatalogItem {
  id: SubjectFocus;
  labelId: string;
  labelEn: string;
  summaryId: string;
  summaryEn: string;
  accentClass: string;
  keywords: string[];
}

export const SUBJECT_CATALOG: SubjectCatalogItem[] = [
  {
    id: 'general',
    labelId: 'Umum / Lintas Mapel',
    labelEn: 'General / Multi-Subject',
    summaryId: 'Mode adaptif fleksibel untuk materi umum & catatan kuliah',
    summaryEn: 'Flexible adaptive mode for general materials & lecture notes',
    accentClass: 'text-[#D4D3CE]',
    keywords: ['umum', 'general', 'campuran', 'all'],
  },
  {
    id: 'chemistry',
    labelId: 'Kimia',
    labelEn: 'Chemistry',
    summaryId: 'VSEPR 3D · Tabel MBS · Termokimia · Laju Reaksi & Lab Beaker',
    summaryEn: '3D VSEPR · MBS Table · Thermochemistry · Kinetics & Lab Beaker',
    accentClass: 'text-[#34D399]',
    keywords: ['kimia', 'chemistry', 'vsepr', 'stoikiometri', 'termokimia', 'laju', 'mol'],
  },
  {
    id: 'english',
    labelId: 'Bahasa Inggris',
    labelEn: 'English',
    summaryId: 'Passive Voice · Discussion Text · Matriks · Rewrite · Bukti Dulu',
    summaryEn: 'Passive Voice · Discussion Text · Matrix · Rewrite · Evidence-First',
    accentClass: 'text-[#E8A838]',
    keywords: ['inggris', 'english', 'passive', 'voice', 'grammar', 'reading', 'discussion', 'text'],
  },
  {
    id: 'mathematics',
    labelId: 'Matematika',
    labelEn: 'Mathematics',
    summaryId: 'Matriks & Transformasi 2D · Kalkulus · Aljabar & Grafik Fungsi',
    summaryEn: 'Matrices & 2D Transforms · Calculus · Algebra & Function Plots',
    accentClass: 'text-[#60A5FA]',
    keywords: ['matematika', 'math', 'matriks', 'matrix', 'determinan', 'invers', 'transformasi', 'kalkulus', 'aljabar', 'trigonometri', 'geometri'],
  },
  {
    id: 'physics',
    labelId: 'Fisika',
    labelEn: 'Physics',
    summaryId: 'Mekanika, termodinamika, vektor, satuan SI & kurva kinematika',
    summaryEn: 'Mechanics, thermodynamics, SI units & kinematics curves',
    accentClass: 'text-[#A78BFA]',
    keywords: ['fisika', 'physics', 'mekanika', 'listrik', 'optik', 'gaya'],
  },
  {
    id: 'biology',
    labelId: 'Biologi',
    labelEn: 'Biology',
    summaryId: 'Fisiologi, genetika, metabolisme sel & penalaran kasus klinis',
    summaryEn: 'Physiology, genetics, cellular metabolism & clinical reasoning',
    accentClass: 'text-[#34D399]',
    keywords: ['biologi', 'biology', 'sel', 'genetika', 'enzim', 'ekosistem'],
  },
  {
    id: 'indonesian',
    labelId: 'Bahasa Indonesia',
    labelEn: 'Indonesian Language',
    summaryId: 'Pemahaman bacaan PUEBI, struktur paragraf, ide pokok & opini',
    summaryEn: 'Reading comprehension, paragraph structure, main idea & opinion',
    accentClass: 'text-[#FBBF24]',
    keywords: ['indonesia', 'bahasa indonesia', 'eyd', 'puebi', 'paragraf', 'sastra'],
  },
  {
    id: 'history',
    labelId: 'Sejarah',
    labelEn: 'History',
    summaryId: 'Kronologi peristiwa, analisis sebab-akibat & interpretasi sumber',
    summaryEn: 'Chronology, cause-effect analysis & primary source evaluation',
    accentClass: 'text-[#F59E0B]',
    keywords: ['sejarah', 'history', 'kronologi', 'peristiwa', 'peradaban'],
  },
  {
    id: 'economics',
    labelId: 'Ekonomi & Akuntansi',
    labelEn: 'Economics & Accounting',
    summaryId: 'Kurva penawaran-permintaan, akuntansi dasar & kebijakan fiskal',
    summaryEn: 'Supply-demand curves, accounting & macroeconomic policy',
    accentClass: 'text-[#2DD4BF]',
    keywords: ['ekonomi', 'economics', 'akuntansi', 'pasar', 'inflasi'],
  },
  {
    id: 'upcoming',
    labelId: 'Upcoming / Spesial Lainnya',
    labelEn: 'Upcoming / Other Track',
    summaryId: 'Slot mata pelajaran khusus mendatang & mode eksperimental',
    summaryEn: 'Upcoming specialist track & experimental subjects',
    accentClass: 'text-[#60A5FA]',
    keywords: ['upcoming', 'lainnya', 'other', 'baru'],
  },
];

export function getSubjectCatalogMeta(subjectFocus?: SubjectFocus): SubjectCatalogItem {
  return (
    SUBJECT_CATALOG.find((item) => item.id === subjectFocus) || SUBJECT_CATALOG[0]
  );
}

interface SubjectFocusSelectorProps {
  value: SubjectFocus;
  uiLang: UiLanguage;
  onChange: (next: SubjectFocus) => void;
  compact?: boolean;
}

export const SubjectFocusSelector: React.FC<SubjectFocusSelectorProps> = ({
  value,
  uiLang,
  onChange,
  compact = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isId = uiLang === 'id';

  const currentMeta = getSubjectCatalogMeta(value);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SUBJECT_CATALOG;
    return SUBJECT_CATALOG.filter(
      (item) =>
        item.labelId.toLowerCase().includes(q) ||
        item.labelEn.toLowerCase().includes(q) ||
        item.summaryId.toLowerCase().includes(q) ||
        item.summaryEn.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.includes(q))
    );
  }, [searchQuery]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        className={`inline-flex items-center justify-between gap-2 rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs'
        } ${
          isOpen
            ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
            : 'bg-[#0E0F11] hover:bg-[#1E2025] border-[#272A30] text-[#F4F3EF]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className={`w-3.5 h-3.5 ${currentMeta.accentClass}`} />
          <span className="font-medium">
            {isId ? currentMeta.labelId : currentMeta.labelEn}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#94969C] transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#E8A838]' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label={isId ? 'Pilih Fokus Mata Pelajaran' : 'Select Subject Focus'}
          className="absolute right-0 mt-1.5 w-[310px] sm:w-[340px] rounded-xl bg-[#141619] border border-[#2E323A] shadow-2xl z-40 overflow-hidden"
        >
          <div className="p-2.5 border-b border-[#272A30] bg-[#0E0F11]">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-[#94969C] absolute left-2.5 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isId ? 'Cari mata pelajaran...' : 'Search subject...'}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#17191C] border border-[#272A30] focus:border-[#E8A838] text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-[#202328]">
            {filtered.length === 0 ? (
              <div className="px-4 py-5 text-center text-xs text-[#94969C]">
                {isId ? 'Mata pelajaran tidak ditemukan.' : 'No matching subject found.'}
              </div>
            ) : (
              filtered.map((item) => {
                const isSelected = item.id === value;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(item.id);
                      setIsOpen(false);
                      setSearchQuery('');
                    }}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-start justify-between gap-2.5 ${
                      isSelected
                        ? 'bg-[#1E2025] text-[#F4F3EF]'
                        : 'hover:bg-[#1A1C21] text-[#D4D3CE]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-semibold ${item.accentClass}`}>
                          {isId ? item.labelId : item.labelEn}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#94969C] leading-snug mt-0.5">
                        {isId ? item.summaryId : item.summaryEn}
                      </p>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-[#E8A838] shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

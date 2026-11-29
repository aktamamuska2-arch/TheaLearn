import React, { useMemo, useState } from 'react';
import { UiLanguage } from '../types';
import {
  IRREGULAR_VERBS_LEXICON,
  PASSIVE_FORMULA_TABLE,
  PassiveTenseId,
} from '../utils/englishEngine';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  Languages,
  Layers,
  PenLine,
  RotateCcw,
  Search,
  X,
  XCircle,
} from 'lucide-react';

interface EnglishMiniLabModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLang: UiLanguage;
}

type LabTabId = 'verbs' | 'builder' | 'error_correction' | 'discussion';

const ERROR_DRILLS = [
  {
    id: 'err-1',
    promptId: 'Klik bagian kalimat yang salah lalu pilih perbaikannya:',
    promptEn: 'Click the erroneous segment and pick its fix:',
    segments: [
      { id: 's1', text: 'The new highway', isError: false },
      { id: 's2', text: 'is build', isError: true, fix: 'was built' },
      { id: 's3', text: 'by the regional government', isError: false },
      { id: 's4', text: 'last year.', isError: false },
    ],
    options: ['was built', 'is building', 'has built', 'were built'],
    reasonId: 'Cue "last year" menandakan Simple Past Passive tunggal -> was + V3 (built).',
    reasonEn: '"last year" requires singular Simple Past Passive -> was + V3 (built).',
  },
  {
    id: 'err-2',
    promptId: 'Perhatikan kecocokan subjek jamak + present perfect passive:',
    promptEn: 'Check plural agreement + present perfect passive:',
    segments: [
      { id: 's1', text: 'Several important improvements', isError: false },
      { id: 's2', text: 'has been making', isError: true, fix: 'have been made' },
      { id: 's3', text: 'to the education system', isError: false },
      { id: 's4', text: 'recently.', isError: false },
    ],
    options: ['have been made', 'has been made', 'are making', 'have made'],
    reasonId: '"improvements" jamak -> "have", bukan "has"; pasif memakai "been + V3 (made)".',
    reasonEn: 'Plural subject "improvements" needs "have been made" (V3), not "has been making".',
  },
  {
    id: 'err-3',
    promptId: 'Jebakan Kalimat Aktif! Perhatikan siapa pelakunya:',
    promptEn: 'Active Voice Trap! Notice who performs the action:',
    segments: [
      { id: 's1', text: 'Students', isError: false },
      { id: 's2', text: 'are explored', isError: true, fix: 'are exploring' },
      { id: 's3', text: 'renewable energy sources', isError: false },
      { id: 's4', text: 'in the science lab right now.', isError: false },
    ],
    options: ['are exploring', 'are being explored', 'explore by', 'were explored'],
    reasonId: '"Students" adalah pelaku yang mengeksplorasi objek "renewable energy sources", jadi kalimat ini AKTIF Continuous (are exploring)!',
    reasonEn: '"Students" perform the action on the object, so this sentence is ACTIVE Continuous (are exploring)!',
  },
];

const BUILDER_PROMPTS: Array<{
  id: string;
  sentencePrefix: string;
  sentenceSuffix: string;
  tenseId: PassiveTenseId;
  expected: string[];
  bank: string[];
  noteId: string;
}> = [
  {
    id: 'b-1',
    sentencePrefix: 'The solar bridge',
    sentenceSuffix: 'by engineers at the moment.',
    tenseId: 'present_continuous',
    expected: ['is', 'being', 'repaired'],
    bank: ['is', 'are', 'being', 'been', 'repaired', 'repair'],
    noteId: 'Subjek tunggal + cue "at the moment" -> is + being + V3.',
  },
  {
    id: 'b-2',
    sentencePrefix: 'Important policy changes',
    sentenceSuffix: 'recently.',
    tenseId: 'present_perfect',
    expected: ['have', 'been', 'introduced'],
    bank: ['has', 'have', 'been', 'being', 'introduced', 'introduce'],
    noteId: 'Subjek jamak + cue "recently" -> have + been + V3.',
  },
  {
    id: 'b-3',
    sentencePrefix: 'The laboratory safety rules',
    sentenceSuffix: 'before entering the room.',
    tenseId: 'modal',
    expected: ['must', 'be', 'followed'],
    bank: ['must', 'be', 'been', 'being', 'followed', 'follow'],
    noteId: 'Setelah modal "must" selalu gunakan bentuk dasar "be" + V3.',
  },
];

export const EnglishMiniLabModal: React.FC<EnglishMiniLabModalProps> = ({
  isOpen,
  onClose,
  uiLang,
}) => {
  const isId = uiLang === 'id';
  const [activeTab, setActiveTab] = useState<LabTabId>('verbs');
  const [verbQuery, setVerbQuery] = useState('');
  const [quizHideForms, setQuizHideForms] = useState(false);
  const [revealedVerbs, setRevealedVerbs] = useState<Record<string, boolean>>({});

  // Passive Builder state
  const [builderIdx, setBuilderIdx] = useState(0);
  const [placedBlocks, setPlacedBlocks] = useState<string[]>([]);
  const [builderChecked, setBuilderChecked] = useState(false);

  // Error Correction state
  const [errIdx, setErrIdx] = useState(0);
  const [pickedErrSegId, setPickedErrSegId] = useState<string | null>(null);
  const [pickedErrFix, setPickedErrFix] = useState<string>('');
  const [errChecked, setErrChecked] = useState(false);

  const filteredVerbs = useMemo(() => {
    const q = verbQuery.trim().toLowerCase();
    if (!q) return IRREGULAR_VERBS_LEXICON;
    return IRREGULAR_VERBS_LEXICON.filter(
      (v) =>
        v.v1.includes(q) ||
        v.v2.includes(q) ||
        v.v3.includes(q) ||
        v.meaningId.toLowerCase().includes(q)
    );
  }, [verbQuery]);

  if (!isOpen) return null;

  const activeBuilder = BUILDER_PROMPTS[builderIdx];
  const isBuilderCorrect =
    placedBlocks.join(' ') === activeBuilder.expected.join(' ');

  const activeErrDrill = ERROR_DRILLS[errIdx];
  const errTargetSeg = activeErrDrill.segments.find((s) => s.isError);
  const isErrCorrect =
    pickedErrSegId === errTargetSeg?.id && pickedErrFix === errTargetSeg?.fix;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30] bg-[#0B0C0E]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#17191C] border border-[#272A30] flex items-center justify-center text-[#E8A838]">
              <Languages className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-display font-semibold text-[#F4F3EF]">
                {isId
                  ? 'Studio Bahasa Inggris — Passive Voice & Discussion Text'
                  : 'English Lab — Passive Voice & Discussion Text'}
              </h2>
              <p className="text-xs text-[#94969C]">
                {isId
                  ? 'Kartu V1/V2/V3, Tabel Rumus Pasif, Error Correction, dan Struktur Discussion Text'
                  : 'V1/V2/V3 Cards, Passive Formula Builder, Error Correction, and Discussion Structure'}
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

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-[#272A30] bg-[#111214] flex flex-wrap gap-2">
          {(
            [
              ['verbs', isId ? 'Kartu V1 / V2 / V3' : 'V1 / V2 / V3 Cards', BookOpen],
              ['builder', isId ? 'Rumus & Builder Pasif' : 'Passive Formula & Builder', Layers],
              ['error_correction', 'Error Correction', PenLine],
              ['discussion', 'Discussion Text', Languages],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#E8A838] text-[#E8A838]'
                    : 'border-transparent text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="overflow-y-auto p-6 space-y-5 flex-1">
          {activeTab === 'verbs' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-[#94969C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={verbQuery}
                    onChange={(e) => setVerbQuery(e.target.value)}
                    placeholder={
                      isId
                        ? 'Cari kata kerja (misal: build, made, written, membangun)...'
                        : 'Search verb (e.g., build, made, written)...'
                    }
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] text-xs text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuizHideForms((prev) => !prev);
                    setRevealedVerbs({});
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    quizHideForms
                      ? 'bg-[#E8A838] border-[#E8A838] text-[#111214] font-semibold'
                      : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:text-[#F4F3EF]'
                  }`}
                >
                  {quizHideForms ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  {quizHideForms
                    ? isId
                      ? 'Mode Uji V2/V3 Aktif (Klik baris untuk buka)'
                      : 'V2/V3 Quiz Active (Click row to reveal)'
                    : isId
                      ? 'Sembunyikan V2 & V3 (Latihan Hafalan)'
                      : 'Hide V2 & V3 (Self-Test)'}
                </button>
              </div>

              <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] overflow-hidden">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#141619] border-b border-[#272A30] text-[#94969C] font-mono text-left">
                      <th className="px-4 py-2.5">V1 (Base)</th>
                      <th className="px-4 py-2.5">V2 (Past)</th>
                      <th className="px-4 py-2.5">V3 (Past Participle)</th>
                      <th className="px-4 py-2.5">{isId ? 'Arti' : 'Meaning'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#202328]">
                    {filteredVerbs.slice(0, 60).map((verb) => {
                      const isRevealed = !quizHideForms || Boolean(revealedVerbs[verb.v1]);
                      return (
                        <tr
                          key={verb.v1}
                          onClick={() => {
                            if (quizHideForms) {
                              setRevealedVerbs((prev) => ({
                                ...prev,
                                [verb.v1]: !prev[verb.v1],
                              }));
                            }
                          }}
                          className={`transition-colors ${
                            quizHideForms ? 'cursor-pointer hover:bg-[#17191C]' : ''
                          }`}
                        >
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#F4F3EF]">
                            {verb.v1}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[#D4D3CE]">
                            {isRevealed ? verb.v2 : '••••'}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#34D399]">
                            {isRevealed ? verb.v3 : '••••'}
                          </td>
                          <td className="px-4 py-2.5 text-[#94969C]">{verb.meaningId}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'builder' && (
            <div className="space-y-5">
              {/* Interactive Block Builder */}
              <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-display font-semibold text-[#F4F3EF]">
                    {isId
                      ? `Builder Blok Pasif (${builderIdx + 1}/${BUILDER_PROMPTS.length})`
                      : `Passive Block Builder (${builderIdx + 1}/${BUILDER_PROMPTS.length})`}
                  </h3>
                  <div className="flex items-center gap-1.5">
                    {BUILDER_PROMPTS.map((bp, i) => (
                      <button
                        key={bp.id}
                        type="button"
                        onClick={() => {
                          setBuilderIdx(i);
                          setPlacedBlocks([]);
                          setBuilderChecked(false);
                        }}
                        className={`px-2 py-1 rounded text-[11px] font-mono tabular-nums border ${
                          i === builderIdx
                            ? 'bg-[#E8A838] border-[#E8A838] text-[#111214] font-semibold'
                            : 'bg-[#17191C] border-[#272A30] text-[#94969C]'
                        }`}
                      >
                        #{i + 1}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-sm text-[#F4F3EF] leading-relaxed">
                  {activeBuilder.sentencePrefix}{' '}
                  <span className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#17191C] border border-[#E8A838]/50 font-mono text-xs text-[#E8A838] min-w-[140px]">
                    {placedBlocks.length > 0 ? placedBlocks.join(' ') : '______'}
                  </span>{' '}
                  {activeBuilder.sentenceSuffix}
                </p>

                <div className="flex flex-wrap gap-2">
                  {activeBuilder.bank.map((blk) => (
                    <button
                      key={blk}
                      type="button"
                      onClick={() => {
                        setBuilderChecked(false);
                        setPlacedBlocks((prev) => [...prev, blk]);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-mono text-[#F4F3EF] transition-colors"
                    >
                      + {blk}
                    </button>
                  ))}
                  {placedBlocks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlacedBlocks([]);
                        setBuilderChecked(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#141619] border border-[#272A30] text-xs text-[#94969C] hover:text-[#F4F3EF]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={placedBlocks.length === 0}
                    onClick={() => setBuilderChecked(true)}
                    className="px-4 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold disabled:opacity-40"
                  >
                    {isId ? 'Periksa Susunan' : 'Check Assembly'}
                  </button>
                  {builderChecked && (
                    <span
                      className={`text-xs font-medium inline-flex items-center gap-1.5 ${
                        isBuilderCorrect ? 'text-[#34D399]' : 'text-[#FCA5A5]'
                      }`}
                    >
                      {isBuilderCorrect ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                      {isBuilderCorrect
                        ? activeBuilder.noteId
                        : `Kunci: ${activeBuilder.expected.join(' ')} — ${activeBuilder.noteId}`}
                    </span>
                  )}
                </div>
              </div>

              {/* Complete Tense Formula Reference */}
              <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] overflow-hidden">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#141619] border-b border-[#272A30] text-[#94969C] font-mono text-left">
                      <th className="px-4 py-2.5">Tense</th>
                      <th className="px-4 py-2.5">Passive Formula</th>
                      <th className="px-4 py-2.5">Cue Words</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#202328]">
                    {Object.values(PASSIVE_FORMULA_TABLE).map((entry) => (
                      <tr key={entry.id}>
                        <td className="px-4 py-2.5 font-medium text-[#F4F3EF]">
                          {entry.labelEn}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#E8A838]">
                          {entry.passiveFormula}
                        </td>
                        <td className="px-4 py-2.5 text-[#94969C]">
                          {entry.cueHints.slice(0, 4).join(', ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'error_correction' && (
            <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-display font-semibold text-[#F4F3EF]">
                  {isId ? activeErrDrill.promptId : activeErrDrill.promptEn}
                </span>
                <div className="flex items-center gap-1.5">
                  {ERROR_DRILLS.map((d, i) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setErrIdx(i);
                        setPickedErrSegId(null);
                        setPickedErrFix('');
                        setErrChecked(false);
                      }}
                      className={`px-2 py-1 rounded text-[11px] font-mono tabular-nums border ${
                        i === errIdx
                          ? 'bg-[#E8A838] border-[#E8A838] text-[#111214] font-semibold'
                          : 'bg-[#17191C] border-[#272A30] text-[#94969C]'
                      }`}
                    >
                      #{i + 1}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeErrDrill.segments.map((seg) => {
                  const chosen = pickedErrSegId === seg.id;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => {
                        setPickedErrSegId(seg.id);
                        setErrChecked(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-sm transition-colors ${
                        chosen
                          ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                          : 'bg-[#17191C] border-[#272A30] text-[#D4D3CE] hover:border-[#3E424B]'
                      }`}
                    >
                      {seg.text}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <p className="text-xs text-[#94969C]">
                  {isId ? 'Pilih bentuk perbaikan yang tepat:' : 'Select the correct replacement:'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeErrDrill.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setPickedErrFix(opt);
                        setErrChecked(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors ${
                        pickedErrFix === opt
                          ? 'bg-[#E8A838] border-[#E8A838] text-[#111214] font-semibold'
                          : 'bg-[#17191C] border-[#272A30] text-[#D4D3CE]'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={!pickedErrSegId || !pickedErrFix}
                onClick={() => setErrChecked(true)}
                className="px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold disabled:opacity-40"
              >
                {isId ? 'Periksa Koreksi' : 'Check Correction'}
              </button>

              {errChecked && (
                <div
                  className={`rounded-lg p-3 border text-xs space-y-1 ${
                    isErrCorrect
                      ? 'bg-[#0F241C] border-[#34D399]/50 text-[#6EE7B7]'
                      : 'bg-[#261214] border-[#F87171]/50 text-[#FCA5A5]'
                  }`}
                >
                  <p className="font-semibold">
                    {isErrCorrect
                      ? isId
                        ? 'Tepat! Kesalahan teridentifikasi dan diperbaiki dengan benar.'
                        : 'Correct! Error identified and fixed properly.'
                      : isId
                        ? `Belum tepat. Segmen salah: "${errTargetSeg?.text}" -> "${errTargetSeg?.fix}".`
                        : `Not quite. Wrong segment: "${errTargetSeg?.text}" -> "${errTargetSeg?.fix}".`}
                  </p>
                  <p className="text-[#D4D3CE]">
                    {isId ? activeErrDrill.reasonId : activeErrDrill.reasonEn}
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'discussion' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    step: '1. Issue (Isu Utama)',
                    descId: 'Memperkenalkan topik/masalah yang memiliki dua sudut pandang berbeda di masyarakat.',
                    clue: 'Recently, there has been heated debate about...',
                  },
                  {
                    step: '2. Arguments For (Pendukung)',
                    descId: 'Menyajikan alasan, bukti, atau manfaat dari pihak yang setuju.',
                    clue: 'Supporters argue · Furthermore · Moreover · In addition',
                  },
                  {
                    step: '3. Arguments Against (Penolak)',
                    descId: 'Menyajikan kekhawatiran, risiko, atau keberatan dari pihak yang kontra.',
                    clue: 'However · On the other hand · Critics warn · Conversely',
                  },
                  {
                    step: '4. Conclusion / Recommendation',
                    descId: 'Menimbang kedua sisi secara seimbang lalu memberi simpulan atau rekomendasi penulis.',
                    clue: 'In conclusion · Therefore · Overall · To strike a balance',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-1.5"
                  >
                    <p className="text-xs font-display font-semibold text-[#E8A838]">
                      {item.step}
                    </p>
                    <p className="text-xs text-[#D4D3CE] leading-relaxed">{item.descId}</p>
                    <p className="text-[11px] font-mono text-[#94969C] pt-1">{item.clue}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  EnglishVisualSpec,
  QuestionItem,
  ReadingPassageParagraph,
  UiLanguage,
} from '../types';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Eye,
  HelpCircle,
  Layers,
  PenLine,
  SearchCheck,
  Sparkles,
} from 'lucide-react';

interface EnglishVisualPanelProps {
  question: QuestionItem;
  isAnswered: boolean;
  isExamMode?: boolean;
  uiLang: UiLanguage;
  evidenceVerified?: boolean;
  onEvidenceVerified?: () => void;
}

const STRUCTURE_ROLES: Array<{
  id: NonNullable<ReadingPassageParagraph['structureRole']>;
  labelId: string;
  labelEn: string;
}> = [
  { id: 'issue', labelId: 'Issue (Isu Utama)', labelEn: 'Issue' },
  { id: 'arguments_for', labelId: 'Arguments For (Pro)', labelEn: 'Arguments For' },
  { id: 'arguments_against', labelId: 'Arguments Against (Kontra)', labelEn: 'Arguments Against' },
  { id: 'conclusion', labelId: 'Conclusion / Recommendation', labelEn: 'Conclusion' },
];

function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g);
  if (!parts) return [text];
  return parts.map((s) => s.trim()).filter(Boolean);
}

function normalizeSentenceMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function doesSentenceMatchEvidence(sentence: string, evidenceQuote: string): boolean {
  const sNorm = normalizeSentenceMatch(sentence);
  const qNorm = normalizeSentenceMatch(evidenceQuote);
  if (!sNorm || !qNorm) return false;
  if (sNorm.includes(qNorm) || qNorm.includes(sNorm)) return true;

  const qTokens = qNorm.split(' ').filter((w) => w.length >= 4);
  if (qTokens.length === 0) return false;
  const hit = qTokens.filter((t) => sNorm.includes(t)).length;
  return hit / qTokens.length >= 0.6;
}

function renderWithSignalHighlights(
  text: string,
  signalWords: string[] | undefined,
  evidenceQuote?: string,
  highlightEvidence?: boolean
): React.ReactNode {
  const tokens = Array.from(
    new Set((signalWords || []).map((w) => w.trim()).filter((w) => w.length >= 3))
  );

  // If evidence quote matches inside this chunk and highlightEvidence is true, mark it first
  if (highlightEvidence && evidenceQuote) {
    const idx = text.toLowerCase().indexOf(evidenceQuote.trim().toLowerCase());
    if (idx !== -1) {
      const before = text.slice(0, idx);
      const match = text.slice(idx, idx + evidenceQuote.trim().length);
      const after = text.slice(idx + evidenceQuote.trim().length);
      return (
        <>
          {renderSignalOnly(before, tokens)}
          <mark className="bg-[#34D399]/20 text-[#ECFDF5] border-b border-[#34D399] px-0.5 rounded-sm">
            {match}
          </mark>
          {renderSignalOnly(after, tokens)}
        </>
      );
    }
  }

  return renderSignalOnly(text, tokens);
}

function renderSignalOnly(text: string, signalWords: string[]): React.ReactNode {
  if (!signalWords || signalWords.length === 0) return text;
  const sorted = [...signalWords].sort((a, b) => b.length - a.length);
  const escaped = sorted.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(\\b(?:${escaped.join('|')})\\b)`, 'gi');
  const parts = text.split(regex);
  if (parts.length === 1) return text;

  return parts.map((part, i) => {
    const isSignal = sorted.some((s) => s.toLowerCase() === part.toLowerCase());
    if (isSignal) {
      return (
        <span
          key={i}
          className="text-[#FBBF24] underline decoration-[#E8A838]/70 decoration-dotted underline-offset-4 font-medium"
          title="Signal Word"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const EnglishVisualPanel: React.FC<EnglishVisualPanelProps> = ({
  question,
  isAnswered,
  isExamMode = false,
  uiLang,
  evidenceVerified = false,
  onEvidenceVerified,
}) => {
  const isId = uiLang === 'id';
  const [wrongSentenceFeedback, setWrongSentenceFeedback] = useState<string | null>(null);
  const [showCuePreview, setShowCuePreview] = useState(false);

  // Discussion Structure Drill state
  const [showStructureDrill, setShowStructureDrill] = useState(
    question.englishSkill === 'discussion_structure'
  );
  const [roleAssignments, setRoleAssignments] = useState<
    Record<string, NonNullable<ReadingPassageParagraph['structureRole']> | ''>
  >({});
  const [structureChecked, setStructureChecked] = useState(false);

  // Interactive Error Correction exploration state (pre-answer preview)
  const [selectedErrSegId, setSelectedErrSegId] = useState<string | null>(null);

  const passage = question.readingPassage;
  const evidence = question.readingEvidence;
  const isEvidenceGateActive =
    !isExamMode &&
    !isAnswered &&
    Boolean(passage && evidence?.quote && !evidenceVerified);

  const hasStructureRoles = useMemo(
    () => Boolean(passage?.paragraphs?.some((p) => Boolean(p.structureRole))),
    [passage]
  );

  const errorSegments = useMemo(() => {
    if (question.errorCorrectionConfig?.sentenceSegments?.length) {
      return question.errorCorrectionConfig.sentenceSegments;
    }
    if (question.englishVisual?.kind === 'error_correction_card') {
      return question.englishVisual.segments;
    }
    return null;
  }, [question.errorCorrectionConfig, question.englishVisual]);

  const passiveCueSpec: Extract<EnglishVisualSpec, { kind: 'passive_formula_cue' }> | null =
    question.englishVisual?.kind === 'passive_formula_cue'
      ? question.englishVisual
      : null;

  if (!passage && !errorSegments && !passiveCueSpec && !(question.cueWords?.length)) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* 1. Reading Discussion Text Passage + Mode Bukti Dulu + Signal Words + Structure Labeling */}
      {passage && (
        <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#272A30] bg-[#141619] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-4 h-4 text-[#E8A838] shrink-0" />
              <span className="text-xs font-display font-semibold text-[#F4F3EF] truncate">
                {passage.title || (isId ? 'Teks Bacaan (Discussion Text)' : 'Reading Passage')}
              </span>
              {passage.signalWords && passage.signalWords.length > 0 && (
                <span className="text-[11px] font-mono text-[#94969C] hidden sm:inline">
                  · {passage.signalWords.length} signal words
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasStructureRoles && !isExamMode && (
                <button
                  type="button"
                  onClick={() => setShowStructureDrill((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    showStructureDrill
                      ? 'bg-[#E8A838]/15 border-[#E8A838]/60 text-[#E8A838]'
                      : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  {isId ? 'Struktur Teks' : 'Text Structure'}
                </button>
              )}

              {isEvidenceGateActive && onEvidenceVerified && (
                <button
                  type="button"
                  onClick={() => {
                    setWrongSentenceFeedback(null);
                    onEvidenceVerified();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#94969C] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                >
                  {isId ? 'Lewati Mode Bukti' : 'Skip Evidence'}
                </button>
              )}
            </div>
          </div>

          {/* Mode Bukti Dulu Status Strip */}
          {isEvidenceGateActive && (
            <div className="px-4 py-2.5 bg-[#1B160D] border-b border-[#E8A838]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#FBBF24]">
                <SearchCheck className="w-4 h-4 shrink-0" />
                <span>
                  {isId
                    ? 'Mode Bukti Dulu: Klik kalimat di teks di bawah yang menjadi bukti langsung untuk pertanyaan ini.'
                    : 'Evidence-First Mode: Click the sentence below that provides direct evidence for this question.'}
                </span>
              </div>
              {wrongSentenceFeedback && (
                <span className="text-[11px] text-[#FCA5A5]">{wrongSentenceFeedback}</span>
              )}
            </div>
          )}

          {!isExamMode && evidenceVerified && !isAnswered && evidence?.quote && (
            <div className="px-4 py-2 bg-[#0F241C] border-b border-[#34D399]/30 flex items-center gap-2 text-xs text-[#6EE7B7]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {isId
                  ? 'Bukti ditemukan! Pilihan jawaban sekarang terbuka di bawah.'
                  : 'Evidence verified! Answer choices are now unlocked below.'}
              </span>
            </div>
          )}

          {/* Paragraphs */}
          <div className="p-4 sm:p-5 space-y-4">
            {passage.paragraphs.map((para, pIdx) => {
              const pNum = pIdx + 1;
              const isEvidencePara =
                (isAnswered || evidenceVerified) &&
                evidence?.paragraphIndex === pNum;
              const sentences = splitSentences(para.text);
              const assignedRole = roleAssignments[para.id] || '';
              const roleCorrect =
                structureChecked && para.structureRole && assignedRole === para.structureRole;
              const roleWrong =
                structureChecked &&
                para.structureRole &&
                assignedRole !== '' &&
                assignedRole !== para.structureRole;

              return (
                <div
                  key={para.id || pIdx}
                  onDragOver={(e) => {
                    if (showStructureDrill) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    if (!showStructureDrill) return;
                    e.preventDefault();
                    const roleId = e.dataTransfer.getData('text/plain') as NonNullable<
                      ReadingPassageParagraph['structureRole']
                    >;
                    if (roleId) {
                      setRoleAssignments((prev) => ({ ...prev, [para.id]: roleId }));
                      setStructureChecked(false);
                    }
                  }}
                  className={`rounded-lg p-3.5 border transition-colors space-y-2 ${
                    isEvidencePara
                      ? 'bg-[#0F241C]/40 border-[#34D399]/40'
                      : 'bg-[#141619] border-[#272A30]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono tabular-nums font-semibold text-[#E8A838]">
                      {para.label || `Paragraf ${pNum}`}
                    </span>

                    {showStructureDrill && para.structureRole && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={assignedRole}
                          onChange={(e) => {
                            setRoleAssignments((prev) => ({
                              ...prev,
                              [para.id]: e.target.value as NonNullable<
                                ReadingPassageParagraph['structureRole']
                              >,
                            }));
                            setStructureChecked(false);
                          }}
                          className={`rounded-md bg-[#0E0F11] border px-2 py-1 text-[11px] focus:outline-none ${
                            roleCorrect
                              ? 'border-[#34D399] text-[#6EE7B7]'
                              : roleWrong
                                ? 'border-[#F87171] text-[#FCA5A5]'
                                : 'border-[#272A30] text-[#D4D3CE]'
                          }`}
                        >
                          <option value="">
                            {isId ? '-- Pilih Peran Paragraf --' : '-- Label Role --'}
                          </option>
                          {STRUCTURE_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {isId ? r.labelId : r.labelEn}
                            </option>
                          ))}
                        </select>
                        {structureChecked && para.structureRole && (
                          <span
                            className={`text-[11px] font-mono ${
                              roleCorrect ? 'text-[#34D399]' : 'text-[#FCA5A5]'
                            }`}
                          >
                            {roleCorrect
                              ? 'Tepat'
                              : `Kunci: ${
                                  STRUCTURE_ROLES.find((r) => r.id === para.structureRole)
                                    ?.labelEn || para.structureRole
                                }`}
                          </span>
                        )}
                      </div>
                    )}

                    {isAnswered && para.structureRole && !showStructureDrill && (
                      <span className="text-[11px] font-mono text-[#94969C]">
                        {STRUCTURE_ROLES.find((r) => r.id === para.structureRole)?.labelEn ||
                          para.structureRole}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-[#D4D3CE] leading-relaxed">
                    {isEvidenceGateActive ? (
                      sentences.map((sent, sIdx) => (
                        <button
                          key={sIdx}
                          type="button"
                          onClick={() => {
                            if (
                              evidence &&
                              doesSentenceMatchEvidence(sent, evidence.quote)
                            ) {
                              setWrongSentenceFeedback(null);
                              onEvidenceVerified?.();
                            } else {
                              setWrongSentenceFeedback(
                                isId
                                  ? `Belum tepat — periksa Paragraf ${evidence?.paragraphIndex || 1}.`
                                  : `Not direct evidence — check Paragraph ${evidence?.paragraphIndex || 1}.`
                              );
                            }
                          }}
                          className="inline text-left rounded px-0.5 py-0.5 mr-1 hover:bg-[#E8A838]/15 hover:text-[#F4F3EF] transition-colors cursor-pointer"
                        >
                          {renderWithSignalHighlights(sent, passage.signalWords)}{' '}
                        </button>
                      ))
                    ) : (
                      renderWithSignalHighlights(
                        para.text,
                        passage.signalWords,
                        evidence?.quote,
                        isAnswered || evidenceVerified
                      )
                    )}
                  </p>
                </div>
              );
            })}

            {/* Draggable role chips + Check Structure button when drill active */}
            {showStructureDrill && hasStructureRoles && !isExamMode && (
              <div className="pt-2 border-t border-[#272A30] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#94969C] mr-1">
                    {isId ? 'Seret tag ke paragraf:' : 'Drag tag onto paragraph:'}
                  </span>
                  {STRUCTURE_ROLES.map((role) => (
                    <span
                      key={role.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', role.id)}
                      className="px-2 py-1 rounded bg-[#17191C] border border-[#272A30] text-[11px] font-mono text-[#D4D3CE] cursor-grab active:cursor-grabbing select-none"
                    >
                      {role.labelEn}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setStructureChecked(true)}
                  className="px-3 py-1 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {isId ? 'Cek Struktur' : 'Check Structure'}
                </button>
              </div>
            )}

            {/* Post-answer Evidence Anchor Summary */}
            {isAnswered && evidence?.quote && (
              <div className="rounded-lg bg-[#0F241C]/50 border border-[#34D399]/35 px-3.5 py-2.5 text-xs space-y-1">
                <p className="font-mono font-semibold text-[#34D399]">
                  {isId
                    ? `Bukti Teks (Paragraf ${evidence.paragraphIndex})`
                    : `Text Evidence (Paragraph ${evidence.paragraphIndex})`}
                </p>
                <p className="text-[#ECFDF5] italic">"{evidence.quote}"</p>
                {evidence.explanation && (
                  <p className="text-[#D4D3CE]">{evidence.explanation}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Error Correction Interactive Sentence Breakdown */}
      {errorSegments && errorSegments.length > 0 && (
        <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-display font-semibold text-[#F4F3EF]">
              <PenLine className="w-4 h-4 text-[#E8A838]" />
              <span>
                {isId
                  ? 'Analisis Koreksi Kalimat (Klik segmen untuk inspeksi)'
                  : 'Error Correction Breakdown (Click segment to inspect)'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 leading-relaxed">
            {errorSegments.map((seg) => {
              const isSelected = selectedErrSegId === seg.id;
              const revealError = isAnswered && seg.isError;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => setSelectedErrSegId(isSelected ? null : seg.id)}
                  className={`px-2 py-1 rounded-md border text-sm transition-colors ${
                    revealError
                      ? 'bg-[#261214] border-[#F87171]/60 text-[#FCA5A5] line-through'
                      : isSelected
                        ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                        : 'bg-[#17191C] border-[#272A30] text-[#D4D3CE] hover:border-[#3E424B]'
                  }`}
                >
                  {seg.text}
                </button>
              );
            })}
          </div>

          {isAnswered && (
            <div className="text-xs space-y-1 pt-1">
              {errorSegments
                .filter((s) => s.isError)
                .map((s) => (
                  <p key={s.id} className="text-[#6EE7B7]">
                    {isId ? 'Perbaikan tepat:' : 'Correction:'}{' '}
                    <span className="font-mono text-[#FCA5A5] line-through mr-1.5">
                      {s.text}
                    </span>
                    <span className="font-mono font-semibold text-[#34D399]">
                      → {s.correction}
                    </span>
                  </p>
                ))}
            </div>
          )}

          {!isAnswered && selectedErrSegId && (
            <p className="text-xs text-[#94969C]">
              {isId
                ? 'Periksa apakah kata kerja pada segmen ini sudah selaras dengan tense dan aturan Passive Voice (to be + V3).'
                : 'Check whether the verb in this segment matches the tense cue and Passive Voice rule (be + V3).'}
            </p>
          )}
        </div>
      )}

      {/* 3. Grammar Cue & Formula Diagnostics (Pre-answer Hint Toggle / Post-answer Rule Breakdown) */}
      {(passiveCueSpec || (question.cueWords && question.cueWords.length > 0)) && !isExamMode && (
        <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] px-4 py-3 space-y-2">
          {!isAnswered ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#94969C]">
                <HelpCircle className="w-3.5 h-3.5 text-[#E8A838]" />
                <span>
                  {isId
                    ? 'Tips Grammar: Identifikasi cue word waktu & subjek tunggal/jamak sebelum memilih auxiliary.'
                    : 'Grammar Tip: Identify time cue words and singular/plural subject before choosing auxiliary.'}
                </span>
              </div>
              {question.cueWords && question.cueWords.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCuePreview((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#E8A838] whitespace-nowrap shrink-0"
                >
                  <Eye className="w-3 h-3" />
                  {showCuePreview
                    ? isId
                      ? 'Sembunyikan Cue'
                      : 'Hide Cue'
                    : isId
                      ? 'Sorot Cue Word'
                      : 'Highlight Cue'}
                </button>
              )}
            </div>
          ) : null}

          {!isAnswered && showCuePreview && question.cueWords && question.cueWords.length > 0 && (
            <p className="text-xs text-[#FBBF24] font-mono">
              Cue Word: {question.cueWords.join(' · ')}
            </p>
          )}

          {isAnswered && (
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#E8A838] font-mono">
                <Sparkles className="w-3.5 h-3.5" />
                {passiveCueSpec ? (
                  <>
                    <span>{passiveCueSpec.tenseLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#F4F3EF] font-semibold">
                      {passiveCueSpec.formula}
                    </span>
                  </>
                ) : (
                  <span>Cue: {question.cueWords?.join(', ')}</span>
                )}
                {question.isTrapQuestion && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#F87171] inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      {isId ? 'Soal Jebakan (Kalimat Aktif)' : 'Trap Question (Active Voice)'}
                    </span>
                  </>
                )}
              </div>

              {passiveCueSpec?.baseVerbV1 && (
                <p className="text-[#D4D3CE] font-mono tabular-nums">
                  Verb Forms: <span className="text-[#F4F3EF]">V1: {passiveCueSpec.baseVerbV1}</span> ·{' '}
                  <span className="text-[#F4F3EF]">V2: {passiveCueSpec.v2}</span> ·{' '}
                  <span className="text-[#34D399] font-semibold">V3: {passiveCueSpec.v3}</span>
                </p>
              )}

              {passiveCueSpec?.explanationId && (
                <p className="text-[#94969C]">{passiveCueSpec.explanationId}</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

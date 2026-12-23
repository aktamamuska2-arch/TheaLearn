import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  FileSearch,
  GitBranch,
  Info,
  Layers,
  Loader2,
  Network,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import {
  AdaptiveInterventionRecommendation,
  ConceptMappingConfidence,
  EvidenceVerificationStatus,
  GroundingRequest,
  LearningDiagnosisRecord,
  QuestionLearningContextRequest,
  StudyGuideSectionMatchReason,
  StudySet,
  UiLanguage,
} from '../types';
import {
  ERROR_TAXONOMY_REGISTRY,
  getEffectiveDiagnosisCategory,
} from '../utils/learningDiagnosis';
import {
  ContextualDrillTarget,
  isDrawerCloseKey,
  MappedStudyGuideSection,
  resolveQuestionLearningContext,
  SectionMatchProvenance,
} from '../utils/learningRecovery';
import { RichStudyText } from './RichStudyText';

export interface OpenStudyGuideSectionPayload {
  sectionIndex: number;
  conceptId?: string;
  conceptLabel?: string;
  mappingStatus?: ConceptMappingConfidence;
  matchReason?: StudyGuideSectionMatchReason;
  isConceptualOnly?: boolean;
  highlightedPassage?: string;
  isPrerequisite?: boolean;
}

interface QuestionLearningContextDrawerProps {
  studySet: StudySet;
  request: QuestionLearningContextRequest;
  uiLang: UiLanguage;
  isGenerating: boolean;
  isGeneratingGuide?: boolean;
  drillingConceptId?: string | null;
  drillError?: string | null;
  onClose: () => void;
  onOpenStudyGuideSection: (payload: OpenStudyGuideSectionPayload) => void;
  onGenerateStudyGuide?: () => Promise<void> | void;
  onDrillConcept: (target: ContextualDrillTarget) => void;
  onOpenSourceGrounding: (req: GroundingRequest) => void;
  diagnosis?: LearningDiagnosisRecord | null;
  recommendation?: AdaptiveInterventionRecommendation | null;
  onAcceptIntervention?: (rec: AdaptiveInterventionRecommendation) => void;
  onInterventionFeedback?: (
    rec: AdaptiveInterventionRecommendation,
    action: 'skipped' | 'dismissed' | 'alternative_requested'
  ) => void;
}

function getMappingStatusMeta(
  status: ConceptMappingConfidence | SectionMatchProvenance,
  isId: boolean
): { label: string; className: string } {
  switch (status) {
    case 'explicit':
      return {
        label: isId ? 'Eksplisit' : 'Explicit',
        className: 'text-[#34D399] border-[#34D399]/40 bg-[#0F211B]/70',
      };
    case 'resolved':
      return {
        label: isId ? 'Terrekonsiliasi' : 'Resolved',
        className: 'text-[#60A5FA] border-[#60A5FA]/40 bg-[#0E1926]/70',
      };
    case 'inferred':
      return {
        label: isId ? 'Diinferensi' : 'Inferred',
        className: 'text-[#FBBF24] border-[#FBBF24]/40 bg-[#231B0E]/70',
      };
    case 'unmapped':
    default:
      return {
        label: isId ? 'Belum Terpetakan' : 'Unmapped',
        className: 'text-[#94969C] border-[#343840] bg-[#17191C]',
      };
  }
}

function getMatchReasonLabel(reason: StudyGuideSectionMatchReason, isId: boolean): string {
  switch (reason) {
    case 'node_section_link':
      return isId ? 'Tautan konsep utama' : 'Direct concept link';
    case 'concept_id_match':
      return isId ? 'ID konsep cocok' : 'Concept ID match';
    case 'explicit_section_index':
      return isId ? 'Indeks bagian eksplisit' : 'Explicit section index';
    case 'evidence_id_match':
      return isId ? 'Relasi bukti bersama' : 'Shared evidence link';
    default:
      return isId ? 'Terkait' : 'Related';
  }
}

function getEvidenceStatusMeta(
  status: EvidenceVerificationStatus,
  isId: boolean
): { label: string; className: string } {
  switch (status) {
    case 'verified':
      return {
        label: isId ? 'Terverifikasi' : 'Verified',
        className: 'text-[#34D399]',
      };
    case 'unverified':
      return {
        label: isId ? 'Belum Terverifikasi' : 'Unverified',
        className: 'text-[#FBBF24]',
      };
    case 'inferred':
      return {
        label: isId ? 'Diinferensi' : 'Inferred',
        className: 'text-[#FBBF24]',
      };
    case 'generated':
      return {
        label: isId ? 'Dihasilkan' : 'Generated',
        className: 'text-[#94969C]',
      };
    case 'unresolved':
    default:
      return {
        label: isId ? 'Tidak Ditemukan' : 'Unresolved',
        className: 'text-[#94969C]',
      };
  }
}

export const QuestionLearningContextDrawer: React.FC<QuestionLearningContextDrawerProps> = ({
  studySet,
  request,
  uiLang,
  isGenerating,
  isGeneratingGuide = false,
  drillingConceptId = null,
  drillError = null,
  onClose,
  onOpenStudyGuideSection,
  onGenerateStudyGuide,
  onDrillConcept,
  onOpenSourceGrounding,
  diagnosis,
  recommendation,
  onAcceptIntervention,
  onInterventionFeedback,
}) => {
  const isId = uiLang === 'id';
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const context = useMemo(
    () => resolveQuestionLearningContext(studySet, request.question),
    [studySet, request.question]
  );

  const [selectedSectionIdx, setSelectedSectionIdx] = useState<number | null>(
    context.primarySection?.sectionIndex ?? null
  );
  const [isNoteExpanded, setIsNoteExpanded] = useState(false);
  const [showDeeperPrereqs, setShowDeeperPrereqs] = useState(false);
  const [showAllEvidence, setShowAllEvidence] = useState(false);

  // Reset local interactive state when switching question or Study Set
  useEffect(() => {
    setSelectedSectionIdx(context.primarySection?.sectionIndex ?? null);
    setIsNoteExpanded(false);
    setShowDeeperPrereqs(false);
    setShowAllEvidence(false);
  }, [request.question.id, studySet.id, context.primarySection?.sectionIndex]);

  // Move focus to close button on open and wire Escape key dismissal
  useEffect(() => {
    if (typeof document !== 'undefined') {
      closeBtnRef.current?.focus({ preventScroll: true });
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isDrawerCloseKey(e.key)) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const allMappedSections: MappedStudyGuideSection[] = useMemo(() => {
    if (!context.primarySection) return [];
    return [context.primarySection, ...context.alternativeSections];
  }, [context.primarySection, context.alternativeSections]);

  const activeSection: MappedStudyGuideSection | null = useMemo(() => {
    if (allMappedSections.length === 0) return null;
    if (selectedSectionIdx !== null) {
      const found = allMappedSections.find((s) => s.sectionIndex === selectedSectionIdx);
      if (found) return found;
    }
    return context.primarySection;
  }, [allMappedSections, selectedSectionIdx, context.primarySection]);

  const modeLabel =
    request.sourceMode === 'test'
      ? request.examStatus === 'completed'
        ? isId
          ? 'Review Ujian'
          : 'Exam Review'
        : isId
        ? 'Ujian Berlangsung'
        : 'Active Exam'
      : 'Smart Study';

  const questionCounter = request.totalQuestions
    ? `${request.questionIndex + 1}/${request.totalQuestions}`
    : `${request.questionIndex + 1}`;

  const previewQuestionText = (request.question.question || '')
    .replace(/\$\$([^$]+)\$\$/g, (_, expr) => `$${String(expr).trim()}$`)
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const statusMeta = getMappingStatusMeta(context.mappingStatus, isId);
  const showConfidencePct =
    (context.mappingStatus === 'inferred' || context.mappingStatus === 'resolved') &&
    context.mappingConfidence > 0;

  const prereqOnlySection =
    !activeSection &&
    context.condition === 'mapped_prereq_only' &&
    context.actions.primaryPrerequisiteToStudy &&
    typeof context.actions.primaryPrerequisiteToStudy.relatedSectionIndex === 'number'
      ? {
          prereq: context.actions.primaryPrerequisiteToStudy,
          section:
            studySet.studyGuide?.sections?.[
              context.actions.primaryPrerequisiteToStudy.relatedSectionIndex
            ] || null,
        }
      : null;

  const visibleEvidence = showAllEvidence
    ? context.evidenceItems
    : context.evidenceItems.slice(0, 2);

  const grounding = context.sourceGrounding;
  const groundingTierLabel = (() => {
    switch (grounding.groundingTier) {
      case 'explicit_page_verified':
        return isId ? 'Halaman terverifikasi' : 'Verified page';
      case 'explicit_page_unverified':
        return isId ? 'Halaman tercatat · kutipan belum terverifikasi' : 'Recorded page · unverified quote';
      case 'excerpt_page_matched':
        return isId ? 'Cocok via kutipan' : 'Matched via excerpt';
      case 'document_only':
        return isId ? 'Level dokumen · halaman tidak spesifik' : 'Document only · page not specified';
      case 'unresolved':
      default:
        return isId ? 'Belum terverifikasi ke halaman spesifik' : 'No specific source page verified';
    }
  })();

  const groundingHasPage =
    (grounding.groundingTier === 'explicit_page_verified' ||
      grounding.groundingTier === 'explicit_page_unverified' ||
      grounding.groundingTier === 'excerpt_page_matched') &&
    typeof grounding.pageNumber === 'number';

  const groundingCanNameDocument =
    grounding.groundingTier !== 'unresolved' && grounding.material !== null;

  const handleOpenActiveSection = (mapped: MappedStudyGuideSection) => {
    const connectingConceptId =
      mapped.matchedConceptIds[0] || context.primaryConcept?.node.id;
    const connectingConceptLabel =
      mapped.matchedConceptLabels[0] || context.primaryConcept?.node.label;
    onOpenStudyGuideSection({
      sectionIndex: mapped.sectionIndex,
      conceptId: connectingConceptId,
      conceptLabel: connectingConceptLabel,
      mappingStatus:
        mapped.matchProvenance === 'explicit'
          ? 'explicit'
          : mapped.matchProvenance === 'resolved'
          ? 'resolved'
          : 'inferred',
      matchReason: mapped.matchReason,
      isConceptualOnly: mapped.isConceptualOnly,
      highlightedPassage: mapped.highlightedPassage,
      isPrerequisite: false,
    });
  };

  const handleOpenPrerequisiteSection = (
    prereq: NonNullable<typeof context.actions.primaryPrerequisiteToStudy>
  ) => {
    if (typeof prereq.relatedSectionIndex !== 'number') return;
    onOpenStudyGuideSection({
      sectionIndex: prereq.relatedSectionIndex,
      conceptId: prereq.node.id,
      conceptLabel: prereq.node.label,
      mappingStatus: prereq.extractionMethod === 'direct' ? 'explicit' : 'inferred',
      matchReason: 'node_section_link',
      isConceptualOnly: true,
      isPrerequisite: true,
    });
  };

  const handleTriggerDrill = (target: ContextualDrillTarget) => {
    if (isGenerating || drillingConceptId !== null) return;
    onDrillConcept(target);
  };

  const hasAnyAction =
    (context.actions.canOpenStudyGuide && Boolean(activeSection)) ||
    (context.actions.canOpenPrimaryPrerequisite &&
      Boolean(context.actions.primaryPrerequisiteToStudy)) ||
    (context.actions.canDrillPrimaryConcept && Boolean(context.primaryConcept)) ||
    context.actions.canOpenSourceGrounding;

  return (
    <motion.aside
      initial={{ x: 40, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 40, opacity: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      role="complementary"
      aria-label={isId ? 'Panel Konteks Belajar' : 'Learning Context Panel'}
      className="fixed inset-y-0 right-0 top-14 w-full sm:w-[460px] lg:static lg:inset-auto lg:w-[42vw] xl:w-[40vw] max-w-[600px] shrink-0 border-l border-[#272A30] bg-[#0E0F11] flex flex-col h-[calc(100vh-3.5rem)] lg:sticky lg:top-14 z-30 shadow-2xl"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#272A30] bg-[#0B0C0E] shrink-0 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#E8A838] shrink-0" />
              <h2 className="text-sm font-display font-semibold text-[#F4F3EF] truncate">
                {isId ? 'Konteks Belajar' : 'Learning Context'}
              </h2>
            </div>
            <p className="text-[11px] font-mono text-[#94969C] mt-0.5 tabular-nums truncate">
              {isId ? `Soal #${questionCounter}` : `Question #${questionCounter}`} · {modeLabel}
            </p>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            title={isId ? 'Tutup panel konteks (Esc)' : 'Close context panel (Esc)'}
            aria-label={isId ? 'Tutup panel konteks' : 'Close context panel'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2025] hover:bg-[#261214] border border-[#343840] hover:border-[#F87171]/60 text-xs font-semibold text-[#F4F3EF] hover:text-[#FCA5A5] transition-colors shrink-0 whitespace-nowrap"
          >
            <span>{isId ? 'Tutup' : 'Close'}</span>
            <X className="w-4 h-4" />
          </button>
        </div>

        {previewQuestionText && (
          <div className="border-l-2 border-[#272A30] pl-2.5 line-clamp-2 text-xs text-[#94969C] leading-relaxed">
            <RichStudyText
              text={previewQuestionText}
              inlineOnly
              className="text-xs text-[#94969C] leading-relaxed"
            />
          </div>
        )}
      </div>

      {/* Scrollable 5-Section Body */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#272A30]">
        {(diagnosis || recommendation) && (
          <section className="px-4 py-3.5 bg-[#15171A] space-y-2.5 text-xs">
            {diagnosis && (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#FBBF24]">
                    {isId ? 'Diagnosis Kesulitan' : 'Difficulty Diagnosis'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#0E0F11] border border-[#E8A838]/40 text-[#F4F3EF] text-[11px] font-medium">
                    {isId
                      ? ERROR_TAXONOMY_REGISTRY[getEffectiveDiagnosisCategory(diagnosis)].labelId
                      : ERROR_TAXONOMY_REGISTRY[getEffectiveDiagnosisCategory(diagnosis)].labelEn}
                  </span>
                  <span className="font-mono text-[10px] text-[#94969C]">
                    {diagnosis.status} · {Math.round(diagnosis.confidence * 100)}%
                  </span>
                </div>
                <p className="text-[11px] text-[#94969C] leading-relaxed">{diagnosis.reasoning}</p>
              </div>
            )}
            {recommendation && (
              <div className="rounded-lg bg-[#0E0F11] border border-[#E8A838]/40 p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#E8A838]">
                      {isId ? 'Langkah Berikutnya (Disarankan)' : 'Recommended Next Step'}
                    </div>
                    <div className="font-semibold text-[#F4F3EF] text-xs mt-0.5">
                      {isId ? recommendation.titleId : recommendation.titleEn}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-[#94969C]">
                  {isId ? recommendation.reasonId : recommendation.reasonEn}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {onAcceptIntervention && (
                    <button
                      type="button"
                      onClick={() => onAcceptIntervention(recommendation)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-[11px] font-semibold"
                    >
                      {isId ? recommendation.action.labelId : recommendation.action.labelEn}
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                  {onInterventionFeedback && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onInterventionFeedback(recommendation, 'alternative_requested')
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#17191C] border border-[#272A30] text-[11px] text-[#D4D3CE] hover:text-[#F4F3EF]"
                      >
                        {isId ? 'Alternatif lain' : 'Alternative'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onInterventionFeedback(recommendation, 'dismissed')}
                        className="px-2 py-1.5 rounded-lg text-[11px] text-[#94969C] hover:text-[#F4F3EF]"
                      >
                        {isId ? 'Tutup' : 'Dismiss'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        )}
        {/* Section A: Konsep yang Diuji */}
        <section className="px-4 py-4 space-y-3" aria-labelledby="ctx-sec-a-heading">
          <div className="flex items-center justify-between gap-2">
            <h3
              id="ctx-sec-a-heading"
              className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#E8A838]"
            >
              <Network className="w-3.5 h-3.5 shrink-0" />
              <span>{isId ? 'A. Konsep yang Diuji' : 'A. Concepts Tested'}</span>
            </h3>
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase tracking-wide ${statusMeta.className}`}
            >
              {statusMeta.label}
              {showConfidencePct ? ` · ${Math.round(context.mappingConfidence * 100)}%` : ''}
            </span>
          </div>

          {context.primaryConcept ? (
            <div className="space-y-3">
              <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-display font-semibold text-[#F4F3EF]">
                    {context.primaryConcept.node.label}
                  </p>
                  {typeof context.primaryConcept.masteryScore === 'number' && (
                    <span className="text-[10px] font-mono tabular-nums text-[#94969C]">
                      {isId ? 'Penguasaan' : 'Mastery'} {Math.round(context.primaryConcept.masteryScore)}%
                    </span>
                  )}
                </div>
                {(context.primaryConcept.node.summary || context.primaryConcept.node.definition) && (
                  <p className="text-xs text-[#D4D3CE] leading-relaxed">
                    {context.primaryConcept.node.summary || context.primaryConcept.node.definition}
                  </p>
                )}
                {context.mappingStatus === 'inferred' && (
                  <p className="text-[11px] text-[#FBBF24] flex items-start gap-1.5 pt-1">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      {isId
                        ? 'Pemetaan ini disimpulkan otomatis dari kecocokan teks/graf, bukan penandaan eksplisit.'
                        : 'This mapping is automatically inferred from graph/text cues, not an explicit tag.'}
                    </span>
                  </p>
                )}
              </div>

              {context.additionalConcepts.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-mono text-[#94969C]">
                    {isId ? 'Konsep tambahan terkait:' : 'Additional related concepts:'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {context.additionalConcepts.map((c) => (
                      <span
                        key={c.node.id}
                        className="px-2 py-0.5 rounded bg-[#17191C] border border-[#272A30] text-xs text-[#D4D3CE]"
                        title={c.node.summary}
                      >
                        {c.node.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {context.relationships.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-mono text-[#94969C]">
                    {isId ? 'Relasi langsung di Knowledge Graph:' : 'Direct KG relationships:'}
                  </p>
                  <ul className="space-y-1">
                    {context.relationships.map((rel) => (
                      <li
                        key={rel.edgeId}
                        className="text-xs text-[#D4D3CE] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug"
                      >
                        <span className="font-medium text-[#F4F3EF]">{rel.fromLabel}</span>
                        <span className="font-mono text-[10px] text-[#94969C]">
                          {rel.symbol} {isId ? rel.relationLabelId : rel.relationLabelEn}
                        </span>
                        <span className="font-medium text-[#F4F3EF]">{rel.toLabel}</span>
                        {rel.extractionMethod === 'inferred' && (
                          <span className="font-mono text-[10px] text-[#FBBF24]">
                            ({isId ? 'diinferensi' : 'inferred'})
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 space-y-2 text-xs text-[#94969C]">
              <p className="leading-relaxed">
                {isId
                  ? 'Soal ini belum memiliki pemetaan konsep kanonik yang pasti di Knowledge Graph. Sistem tidak mengarang tautan konsep.'
                  : 'This question does not yet have a confirmed canonical concept mapping in the Knowledge Graph. No concept link has been fabricated.'}
              </p>
              {context.candidateConcepts.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-[#272A30]">
                  <p className="text-[11px] font-mono text-[#FBBF24]">
                    {isId
                      ? 'Kandidat belum pasti (tidak otomatis ditautkan):'
                      : 'Uncertain candidates (not automatically linked):'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {context.candidateConcepts.slice(0, 3).map((cand) => (
                      <span
                        key={cand.id}
                        className="px-2 py-0.5 rounded bg-[#0E0F11] border border-[#343840] text-[11px] text-[#D4D3CE]"
                      >
                        {cand.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section B: Catatan Terkait */}
        <section className="px-4 py-4 space-y-3" aria-labelledby="ctx-sec-b-heading">
          <div className="flex items-center justify-between gap-2">
            <h3
              id="ctx-sec-b-heading"
              className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#E8A838]"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{isId ? 'B. Catatan Terkait' : 'B. Related Study Notes'}</span>
            </h3>
            {activeSection && (
              <span className="text-[10px] font-mono text-[#94969C]">
                {getMatchReasonLabel(activeSection.matchReason, isId)}
              </span>
            )}
          </div>

          {activeSection ? (
            <div className="space-y-3">
              {/* Switcher for multiple relevant sections */}
              {allMappedSections.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {allMappedSections.map((sec, i) => {
                    const isSelected = sec.sectionIndex === activeSection.sectionIndex;
                    return (
                      <button
                        key={sec.sectionIndex}
                        type="button"
                        onClick={() => {
                          setSelectedSectionIdx(sec.sectionIndex);
                          setIsNoteExpanded(false);
                        }}
                        className={`px-2 py-1 rounded text-[11px] font-mono transition-colors border truncate max-w-full ${
                          isSelected
                            ? 'bg-[#1E2025] border-[#E8A838]/60 text-[#F4F3EF]'
                            : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
                        }`}
                        title={sec.section.title}
                      >
                        #{sec.sectionIndex + 1}
                        {i === 0 ? (isId ? ' (Utama)' : ' (Primary)') : ''} ·{' '}
                        {sec.section.title.slice(0, 26)}
                        {sec.section.title.length > 26 ? '…' : ''}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-display font-semibold text-[#F4F3EF] leading-snug">
                    <span className="font-mono tabular-nums text-[#E8A838] mr-1.5">
                      {String(activeSection.sectionIndex + 1).padStart(2, '0')}.
                    </span>
                    {activeSection.section.title}
                  </p>
                </div>

                {activeSection.isConceptualOnly && (
                  <p className="text-[11px] text-[#94969C] flex items-start gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#686B73]" />
                    <span>
                      {isId
                        ? 'Hubungan konseptual — bukan klaim asal literal seluruh bagian.'
                        : 'Conceptual link — not claiming the entire section is the literal source of the question.'}
                    </span>
                  </p>
                )}

                {activeSection.highlightedPassage && (
                  <div className="rounded-md bg-[#0E0F11] border-l-2 border-[#E8A838] px-3 py-2 text-xs text-[#D4D3CE] leading-relaxed">
                    <span className="block font-mono text-[10px] uppercase tracking-wider text-[#E8A838] mb-1">
                      {isId ? 'Bagian paling relevan' : 'Most relevant passage'}
                    </span>
                    <RichStudyText
                      text={activeSection.highlightedPassage}
                      inlineOnly
                      className="text-xs text-[#D4D3CE]"
                    />
                  </div>
                )}

                {activeSection.section.summary && (
                  <div className="text-xs text-[#D4D3CE] leading-relaxed">
                    <RichStudyText
                      text={activeSection.section.summary}
                      terms={activeSection.section.glossary}
                      className="text-xs text-[#D4D3CE]"
                    />
                  </div>
                )}

                {activeSection.section.keyPoints && activeSection.section.keyPoints.length > 0 && (
                  <ul className="space-y-1.5 list-disc pl-4 text-xs text-[#D4D3CE] leading-relaxed">
                    {activeSection.section.keyPoints.slice(0, 3).map((kp, idx) => (
                      <li key={idx}>
                        <RichStudyText text={kp} inlineOnly className="text-xs text-[#D4D3CE]" />
                      </li>
                    ))}
                  </ul>
                )}

                {(activeSection.section.deepExplanation ||
                  activeSection.section.workedExamples?.[0] ||
                  activeSection.section.commonPitfalls?.[0]) && (
                  <div className="pt-1.5 border-t border-[#272A30]">
                    <button
                      type="button"
                      aria-expanded={isNoteExpanded}
                      onClick={() => setIsNoteExpanded((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#E8A838] hover:text-[#F0B954] transition-colors"
                    >
                      {isNoteExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" />
                          <span>{isId ? 'Sembunyikan ringkasan lanjutan' : 'Hide extended preview'}</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" />
                          <span>{isId ? 'Lihat penjelasan lanjutan & contoh' : 'Expand explanation & example'}</span>
                        </>
                      )}
                    </button>

                    {isNoteExpanded && (
                      <div className="mt-2.5 space-y-2.5 text-xs text-[#D4D3CE] leading-relaxed">
                        {activeSection.section.deepExplanation && (
                          <div className="max-h-48 overflow-y-auto pr-1">
                            <RichStudyText
                              text={activeSection.section.deepExplanation}
                              terms={activeSection.section.glossary}
                              className="text-xs text-[#D4D3CE]"
                            />
                          </div>
                        )}
                        {activeSection.section.workedExamples?.[0] && (
                          <div className="rounded bg-[#0E0F11] border border-[#272A30] p-2.5 space-y-1">
                            <p className="font-mono text-[10px] uppercase text-[#34D399]">
                              {isId ? 'Contoh Kasus' : 'Worked Example'}:{' '}
                              {activeSection.section.workedExamples[0].title}
                            </p>
                            <p className="text-xs text-[#D4D3CE]">
                              {activeSection.section.workedExamples[0].problemOrCase}
                            </p>
                          </div>
                        )}
                        {activeSection.section.commonPitfalls?.[0] && (
                          <div className="rounded bg-[#261214]/50 border border-[#F87171]/30 p-2.5 space-y-1">
                            <p className="font-mono text-[10px] uppercase text-[#F87171] flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              <span>{isId ? 'Jebakan Umum' : 'Common Pitfall'}</span>
                            </p>
                            <p className="text-xs text-[#D4D3CE]">
                              {activeSection.section.commonPitfalls[0].misconception}
                            </p>
                            <p className="text-xs text-[#34D399]">
                              {activeSection.section.commonPitfalls[0].correction}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : !context.hasStudyGuide ? (
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3.5 space-y-2.5 text-xs text-[#94969C]">
              <p className="leading-relaxed">
                {isId
                  ? 'Study Guide belum dibuat untuk Study Set ini, sehingga catatan terstruktur belum tersedia.'
                  : 'No Study Guide has been generated for this Study Set yet, so structured study notes are unavailable.'}
              </p>
              {context.actions.canGenerateStudyGuide && onGenerateStudyGuide && (
                <button
                  type="button"
                  disabled={isGeneratingGuide}
                  onClick={() => void onGenerateStudyGuide()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-60 text-[#0B0C0E] text-xs font-semibold transition-colors"
                >
                  {isGeneratingGuide ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{isId ? 'Buat Study Guide' : 'Generate Study Guide'}</span>
                </button>
              )}
            </div>
          ) : prereqOnlySection?.section ? (
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3.5 space-y-2.5 text-xs">
              <p className="text-[#94969C] leading-relaxed">
                {isId
                  ? 'Bagian Study Guide langsung untuk konsep utama belum ditemukan, namun catatan konsep prasyarat berikut tersedia:'
                  : 'No direct Study Guide section was matched for the main concept, but the following prerequisite note is available:'}
              </p>
              <div className="rounded bg-[#0E0F11] border border-[#34D399]/30 p-3 space-y-1.5">
                <p className="font-mono text-[10px] uppercase text-[#34D399]">
                  {isId ? 'Prasyarat' : 'Prerequisite'} · #{prereqOnlySection.prereq.relatedSectionIndex! + 1}
                </p>
                <p className="text-xs font-semibold text-[#F4F3EF]">
                  {prereqOnlySection.section.title}
                </p>
                <p className="text-xs text-[#D4D3CE] line-clamp-3">
                  {prereqOnlySection.section.summary}
                </p>
                <button
                  type="button"
                  onClick={() => handleOpenPrerequisiteSection(prereqOnlySection.prereq)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#34D399] hover:underline pt-1"
                >
                  <span>{isId ? 'Buka Catatan Prasyarat' : 'Open Prerequisite Note'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 text-xs text-[#94969C] leading-relaxed space-y-1">
              <p>
                {isId
                  ? 'Tidak ada bagian Study Guide yang terhubung secara valid ke soal ini.'
                  : 'No valid Study Guide section is currently linked to this question.'}
              </p>
              {context.rejectedSectionIndices.length > 0 && (
                <p className="text-[11px] font-mono text-[#686B73]">
                  {isId
                    ? `${context.rejectedSectionIndices.length} referensi indeks bagian tidak valid diabaikan.`
                    : `${context.rejectedSectionIndices.length} out-of-range section reference(s) ignored.`}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Section C: Prasyarat Konsep */}
        <section className="px-4 py-4 space-y-3" aria-labelledby="ctx-sec-c-heading">
          <h3
            id="ctx-sec-c-heading"
            className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#E8A838]"
          >
            <GitBranch className="w-3.5 h-3.5 shrink-0" />
            <span>{isId ? 'C. Prasyarat Konsep' : 'C. Prerequisite Concepts'}</span>
          </h3>

          {context.directPrerequisites.length > 0 ? (
            <div className="space-y-2">
              {context.directPrerequisites.map((prereq) => {
                const isThisDrilling = drillingConceptId === prereq.node.id;
                return (
                  <div
                    key={prereq.node.id}
                    className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <p className="text-xs font-semibold text-[#F4F3EF]">{prereq.node.label}</p>
                      {prereq.extractionMethod === 'inferred' && (
                        <span className="font-mono text-[10px] text-[#FBBF24]">
                          {isId ? 'diinferensi' : 'inferred'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#94969C] leading-snug">
                      {isId ? prereq.reasonId : prereq.reasonEn}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {typeof prereq.relatedSectionIndex === 'number' && (
                        <button
                          type="button"
                          onClick={() => handleOpenPrerequisiteSection(prereq)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#34D399]/50 text-[11px] font-medium text-[#34D399] transition-colors"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>{isId ? 'Buka Catatan' : 'Open Note'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isGenerating || drillingConceptId !== null}
                        onClick={() =>
                          handleTriggerDrill({
                            conceptId: prereq.node.id,
                            conceptLabel: prereq.node.label,
                            isPrerequisite: true,
                            parentConceptLabel: context.primaryConcept?.node.label,
                            relatedSectionIndex: prereq.relatedSectionIndex,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0E0F11] hover:bg-[#1E2025] disabled:opacity-50 border border-[#272A30] hover:border-[#E8A838]/50 text-[11px] font-medium text-[#E8A838] transition-colors"
                      >
                        {isThisDrilling ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Target className="w-3 h-3" />
                        )}
                        <span>{isId ? 'Latih Prasyarat' : 'Practice Prerequisite'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {context.deeperPrerequisites.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    aria-expanded={showDeeperPrereqs}
                    onClick={() => setShowDeeperPrereqs((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-[#94969C] hover:text-[#F4F3EF] transition-colors"
                  >
                    {showDeeperPrereqs ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isId
                        ? `Prasyarat fondasi lanjutan (${context.deeperPrerequisites.length})`
                        : `Deeper foundation prerequisites (${context.deeperPrerequisites.length})`}
                    </span>
                  </button>

                  {showDeeperPrereqs && (
                    <div className="mt-2 space-y-2 pl-2.5 border-l border-[#272A30]">
                      {context.deeperPrerequisites.map((prereq) => (
                        <div
                          key={prereq.node.id}
                          className="rounded-lg bg-[#14161A] border border-[#272A30] p-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-[#D4D3CE]">{prereq.node.label}</p>
                            {prereq.extractionMethod === 'inferred' && (
                              <span className="font-mono text-[10px] text-[#FBBF24]">
                                {isId ? 'diinferensi' : 'inferred'}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#94969C]">
                            {isId ? prereq.reasonId : prereq.reasonEn}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            {typeof prereq.relatedSectionIndex === 'number' && (
                              <button
                                type="button"
                                onClick={() => handleOpenPrerequisiteSection(prereq)}
                                className="inline-flex items-center gap-1 text-[11px] text-[#34D399] hover:underline"
                              >
                                <BookOpen className="w-3 h-3" />
                                <span>{isId ? 'Buka Catatan' : 'Open Note'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isGenerating || drillingConceptId !== null}
                              onClick={() =>
                                handleTriggerDrill({
                                  conceptId: prereq.node.id,
                                  conceptLabel: prereq.node.label,
                                  isPrerequisite: true,
                                  parentConceptLabel: context.primaryConcept?.node.label,
                                  relatedSectionIndex: prereq.relatedSectionIndex,
                                })
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-[#E8A838] hover:underline disabled:opacity-50"
                            >
                              <Target className="w-3 h-3" />
                              <span>{isId ? 'Latih Prasyarat' : 'Practice Prerequisite'}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#94969C] leading-relaxed">
              {isId
                ? 'Tidak ada prasyarat konsep tercatat untuk soal ini.'
                : 'No prerequisite concepts are recorded for this question.'}
            </p>
          )}
        </section>

        {/* Section D: Sumber Materi Asli */}
        <section className="px-4 py-4 space-y-3" aria-labelledby="ctx-sec-d-heading">
          <div className="flex items-center justify-between gap-2">
            <h3
              id="ctx-sec-d-heading"
              className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#E8A838]"
            >
              <FileSearch className="w-3.5 h-3.5 shrink-0" />
              <span>{isId ? 'D. Sumber Materi Asli' : 'D. Original Source Material'}</span>
            </h3>
            {studySet.materials.length > 0 && (
              <span className="text-[10px] font-mono text-[#94969C] text-right">
                {groundingTierLabel}
              </span>
            )}
          </div>

          {studySet.materials.length === 0 ? (
            <p className="text-xs text-[#94969C] leading-relaxed">
              {isId
                ? 'Tidak ada dokumen materi yang diunggah pada Study Set ini (mode berbasis topik).'
                : 'No source material files are uploaded in this Study Set (topic-based mode).'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {groundingCanNameDocument && grounding.material ? (
                <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#F4F3EF] break-words">
                      {grounding.material.title}
                    </p>
                    {groundingHasPage && (
                      <span className="font-mono text-[11px] tabular-nums text-[#E8A838]">
                        {isId ? `Hal. ${grounding.pageNumber}` : `Page ${grounding.pageNumber}`}
                      </span>
                    )}
                  </div>
                  {grounding.groundingTier === 'document_only' && (
                    <p className="text-[11px] text-[#94969C]">
                      {isId
                        ? 'Cocok di level dokumen; nomor halaman spesifik tidak tersedia.'
                        : 'Matched at document level; no specific page number is available.'}
                    </p>
                  )}
                  {grounding.excerpt && (
                    <blockquote className="text-xs text-[#D4D3CE] leading-relaxed border-l-2 border-[#343840] pl-2.5 italic">
                      “{grounding.excerpt.slice(0, 260)}
                      {grounding.excerpt.length > 260 ? '…' : ''}”
                    </blockquote>
                  )}
                </div>
              ) : (
                <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 text-xs text-[#94969C] leading-relaxed">
                  {isId
                    ? 'Halaman atau kutipan sumber spesifik untuk soal ini belum dapat diverifikasi pada materi yang diunggah.'
                    : 'No specific source page or excerpt could be verified for this question in the uploaded materials.'}
                </div>
              )}

              {context.evidenceItems.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-mono text-[#94969C]">
                    {isId ? 'Bukti terhubung (verifikasi deterministik):' : 'Linked evidence (deterministic check):'}
                  </p>
                  {visibleEvidence.map((item) => {
                    const evMeta = getEvidenceStatusMeta(item.verificationStatus, isId);
                    const quoteText =
                      item.evidence.quotedText ||
                      item.evidence.sourceExcerpt ||
                      item.evidence.content;
                    return (
                      <div
                        key={item.evidence.id}
                        className="rounded-lg bg-[#14161A] border border-[#272A30] px-3 py-2 space-y-1 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-semibold text-[#F4F3EF]">
                            {item.evidence.title}
                          </span>
                          <span className={`font-mono text-[10px] ${evMeta.className}`}>
                            {evMeta.label}
                            {typeof item.verifiedAgainstPage === 'number'
                              ? ` · ${isId ? `Hal. ${item.verifiedAgainstPage}` : `Page ${item.verifiedAgainstPage}`}`
                              : ''}
                          </span>
                        </div>
                        {quoteText && (
                          <p className="text-[11px] text-[#D4D3CE] leading-relaxed line-clamp-3">
                            {quoteText}
                          </p>
                        )}
                      </div>
                    );
                  })}

                  {context.evidenceItems.length > 2 && (
                    <button
                      type="button"
                      aria-expanded={showAllEvidence}
                      onClick={() => setShowAllEvidence((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-[#94969C] hover:text-[#F4F3EF] transition-colors"
                    >
                      {showAllEvidence ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {showAllEvidence
                          ? isId
                            ? 'Tampilkan lebih sedikit'
                            : 'Show fewer'
                          : isId
                          ? `Lihat ${context.evidenceItems.length - 2} bukti lainnya`
                          : `Show ${context.evidenceItems.length - 2} more evidence items`}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section E: Tindakan Belajar */}
        <section className="px-4 py-4 space-y-3" aria-labelledby="ctx-sec-e-heading">
          <h3
            id="ctx-sec-e-heading"
            className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#E8A838]"
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>{isId ? 'E. Tindakan Belajar' : 'E. Learning Actions'}</span>
          </h3>

          {drillError && (
            <div
              role="alert"
              className="rounded-lg bg-[#261214] border border-[#F87171]/50 px-3 py-2 text-xs text-[#FCA5A5] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" />
              <span>{drillError}</span>
            </div>
          )}

          {hasAnyAction ? (
            <div className="grid grid-cols-1 gap-2">
              {context.actions.canOpenStudyGuide && activeSection && (
                <button
                  type="button"
                  onClick={() => handleOpenActiveSection(activeSection)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#34D399]/60 text-xs font-semibold text-[#F4F3EF] transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#34D399] shrink-0" />
                    <span>{isId ? 'Buka Penjelasan Lengkap' : 'Open Full Explanation'}</span>
                  </span>
                  <span className="font-mono text-[10px] text-[#94969C] shrink-0">
                    #{activeSection.sectionIndex + 1}
                  </span>
                </button>
              )}

              {context.actions.canOpenPrimaryPrerequisite &&
                context.actions.primaryPrerequisiteToStudy && (
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenPrerequisiteSection(context.actions.primaryPrerequisiteToStudy!)
                    }
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#60A5FA]/60 text-xs font-semibold text-[#F4F3EF] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <GitBranch className="w-4 h-4 text-[#60A5FA] shrink-0" />
                      <span className="truncate">
                        {isId ? 'Pelajari Konsep Prasyarat' : 'Study Prerequisite Concept'}
                      </span>
                    </span>
                    <span className="text-[11px] font-normal text-[#94969C] truncate max-w-[140px]">
                      {context.actions.primaryPrerequisiteToStudy.node.label}
                    </span>
                  </button>
                )}

              {context.actions.canDrillPrimaryConcept && context.primaryConcept && (
                <button
                  type="button"
                  disabled={isGenerating || drillingConceptId !== null}
                  onClick={() =>
                    handleTriggerDrill({
                      conceptId: context.primaryConcept!.node.id,
                      conceptLabel: context.primaryConcept!.node.label,
                      isPrerequisite: false,
                      relatedSectionIndex:
                        activeSection?.sectionIndex ??
                        context.primaryConcept!.node.relatedStudyGuideSectionIndex,
                    })
                  }
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] disabled:opacity-60 text-[#0B0C0E] text-xs font-semibold transition-colors"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    {drillingConceptId === context.primaryConcept.node.id ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Target className="w-4 h-4 shrink-0" />
                    )}
                    <span className="truncate">
                      {isId ? 'Latihan Konsep Ini' : 'Practice This Concept'}
                    </span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}

              {context.actions.canOpenSourceGrounding && (
                <button
                  type="button"
                  onClick={() => onOpenSourceGrounding(context.groundingRequest)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-xs font-semibold text-[#E8A838] transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <FileSearch className="w-4 h-4 shrink-0" />
                    <span>{isId ? 'Buka Sumber Asli' : 'Open Original Source'}</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#94969C] leading-relaxed">
              {isId
                ? 'Belum ada tindakan navigasi atau latihan terarah yang valid untuk soal ini.'
                : 'No valid navigation or targeted practice actions are available for this question yet.'}
            </p>
          )}
        </section>
      </div>
    </motion.aside>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  ApiKeySlot,
  Calculus3DSpec,
  CriticVerdict,
  FeynmanSession,
  GroundingRequest,
  MindMapNode,
  RecoveryReturnContext,
  ScientificGraphSpec,
  SlotModelOverrides,
  StudyGuideSectionFocus,
  StudySet,
  UiLanguage,
} from '../types';
import { GlossaryText } from './GlossaryText';
import { RichStudyText } from './RichStudyText';
import { MindMapView } from './MindMapView';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { Calculus3DVisualPanel } from './Calculus3DVisualPanel';
import { MatrixVisualPanel } from './MatrixVisualPanel';
import { FeynmanCoachPanel } from './FeynmanCoachPanel';
import { generateCalculus3DFromPrompt, generateGraphFromPrompt } from '../services/coarenaService';
import { isAbortError } from '../utils/abort';
import { determinant } from '../utils/matrixEngine';
import { isRecoveryContextValidForSet, resolveStudyGuideFocus } from '../utils/learningRecovery';
import {
  computeKnowledgeCoverageReport,
  resolveSectionIndexByIdOrFallback,
} from '../utils/knowledgeArchitecture';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  BookOpenCheck,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileSearch,
  GraduationCap,
  LineChart,
  Loader2,
  Network,
  ShieldCheck,
  X,
} from 'lucide-react';

interface StudyGuideViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  isGenerating: boolean;
  generationProgress?: string;
  isGeneratingMindMap: boolean;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  slotModelOverrides?: SlotModelOverrides;
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice: (msg: string) => void;
  onGenerateStudyGuide: () => Promise<void>;
  onGenerateMindMap: () => Promise<void>;
  onDrillMindMapNode: (node: MindMapNode) => void;
  onSaveFeynmanSession?: (sessionKey: string, session: FeynmanSession) => void;
  onOpenGrounding?: (req: GroundingRequest) => void;
  sectionFocus?: StudyGuideSectionFocus | null;
  returnContext?: RecoveryReturnContext | null;
  onReturnToAssessment?: () => void;
  onDismissSectionFocus?: () => void;
}

const PRESET_GRAPHS: Array<{ labelId: string; labelEn: string; spec: ScientificGraphSpec }> = [
  {
    labelId: 'Diagram Kartesius: 4 Kuadran & Titik Potong',
    labelEn: 'Cartesian Plane: 4 Quadrants & Intersection',
    spec: {
      chartType: 'cartesian',
      title: 'Diagram Kartesius: Garis y = 2x - 1, y = -0.5x + 4, dan Titik Kuadran',
      caption: 'Kedua garis berpotongan di Kuadran I pada titik P(2, 3).',
      xLabel: 'Sumbu X',
      yLabel: 'Sumbu Y',
      xMin: -8,
      xMax: 8,
      yMin: -8,
      yMax: 8,
      functions: [
        { expr: '2*x - 1', label: 'y = 2x - 1', color: '#E8A838' },
        { expr: '-0.5*x + 4', label: 'y = -0.5x + 4', color: '#60A5FA', dashed: true },
      ],
      series: [
        {
          label: 'Titik Koordinat',
          color: '#34D399',
          points: [
            { x: 4, y: 6, label: 'A(4, 6)' },
            { x: -5, y: 4, label: 'B(-5, 4)' },
            { x: -4, y: -5, label: 'C(-4, -5)' },
            { x: 5, y: -3, label: 'D(5, -3)' },
          ],
        },
      ],
      markers: [{ x: 2, y: 3, label: 'Titik Potong P(2, 3)' }],
    },
  },
  {
    labelId: 'Matematika: Fungsi Kuadrat & Turunan',
    labelEn: 'Math: Quadratic & Derivative',
    spec: {
      chartType: 'function_plot',
      title: "Grafik Fungsi f(x) = x^2 - 4x + 3 dan Turunannya f'(x) = 2x - 4",
      caption: "Titik balik minimum berada pada x = 2 di mana f'(x) = 0.",
      xLabel: 'x',
      yLabel: 'y',
      xMin: -1,
      xMax: 5,
      yMin: -5,
      yMax: 8,
      functions: [
        { expr: 'x^2 - 4*x + 3', label: 'f(x) = x² - 4x + 3', color: '#E8A838' },
        { expr: '2*x - 4', label: "f'(x) = 2x - 4", color: '#34D399', dashed: true },
      ],
      markers: [
        { x: 2, y: -1, label: 'Minimum (2, -1)' },
        { x: 1, y: 0, label: 'Akar (1, 0)' },
        { x: 3, y: 0, label: 'Akar (3, 0)' },
      ],
    },
  },
  {
    labelId: 'Fisika: Gerak Parabola (GLB + GLBB)',
    labelEn: 'Physics: Projectile Trajectory',
    spec: {
      chartType: 'function_plot',
      title: 'Lintasan Gerak Peluru y(x) pada Sudut 45° (v₀ = 20 m/s)',
      caption: 'Ketinggian maksimum 10.2 m tercapai pada jarak horizontal x = 20.4 m.',
      xLabel: 'Jarak Horizontal x (m)',
      yLabel: 'Ketinggian y (m)',
      xMin: 0,
      xMax: 42,
      yMin: 0,
      yMax: 13,
      functions: [
        { expr: 'x - (9.8 / 400) * x^2', label: 'Lintasan y(x)', color: '#60A5FA' },
      ],
      markers: [
        { x: 20.4, y: 10.2, label: 'Puncak (20.4m, 10.2m)' },
        { x: 40.8, y: 0, label: 'Jangkauan (40.8m)' },
      ],
    },
  },
  {
    labelId: 'Kimia: Kurva Titrasi Asam Lemah - Basa Kuat',
    labelEn: 'Chemistry: Weak Acid-Strong Base Titration',
    spec: {
      chartType: 'line_chart',
      title: 'Kurva Titrasi 25 mL CH₃COOH 0.1M oleh NaOH 0.1M',
      caption: 'Titik ekuivalen tercapai pada volume NaOH 25 mL dengan pH basa (~8.7).',
      xLabel: 'Volume NaOH Ditambahkan (mL)',
      yLabel: 'pH Larutan',
      xMin: 0,
      xMax: 50,
      yMin: 1,
      yMax: 14,
      series: [
        {
          label: 'Kurva pH',
          color: '#E8A838',
          points: [
            { x: 0, y: 2.87 },
            { x: 5, y: 4.14 },
            { x: 12.5, y: 4.74 },
            { x: 20, y: 5.35 },
            { x: 24, y: 6.12 },
            { x: 25, y: 8.72 },
            { x: 26, y: 11.29 },
            { x: 35, y: 12.22 },
            { x: 50, y: 12.52 },
          ],
        },
      ],
      markers: [
        { x: 12.5, y: 4.74, label: 'Setengah Ekuivalen (pH = pKa)' },
        { x: 25, y: 8.72, label: 'Titik Ekuivalen (pH 8.72)' },
      ],
    },
  },
  {
    labelId: 'Kalkulus: Medan Vektor 2D & Teorema Green',
    labelEn: 'Calculus III: 2D Vector Field & Green’s Loop',
    spec: {
      chartType: 'vector_field_2d',
      title: 'Medan Vektor Rotasi F(x, y) = ⟨-y, x⟩ + Kurva Tertutup C',
      caption: 'Arahkan kursor untuk mengecek div(F) dan curl_z(F); klik Aliran untuk animasi.',
      xLabel: 'x',
      yLabel: 'y',
      xMin: -4,
      xMax: 4,
      yMin: -4,
      yMax: 4,
      vectorField2D: {
        pExpr: '-y',
        qExpr: 'x',
        gridDensity: 13,
        colorMode: 'curl',
        showParticles: true,
        highlightClosedCurve: { shape: 'circle', center: [0, 0], radius: 2.2, orientation: 'ccw' },
      },
    },
  },
  {
    labelId: 'Kalkulus: Integral Luas & Jumlah Riemann',
    labelEn: 'Calculus I: Signed Area & Riemann Sums',
    spec: {
      chartType: 'cartesian',
      title: 'Riemann Midpoint & Luas Antara y = 4 - x² dan y = x + 2',
      caption: 'Geser slider n untuk melihat konvergensi partisi Riemann.',
      xLabel: 'x',
      yLabel: 'y',
      xMin: -3,
      xMax: 3,
      yMin: -2,
      yMax: 5,
      functions: [
        { expr: '4 - x^2', label: 'y = 4 - x²', color: '#34D399' },
        { expr: 'x + 2', label: 'y = x + 2', color: '#60A5FA' },
      ],
      shadedRegions: [
        {
          upperExpr: '4 - x^2',
          lowerExpr: 'x + 2',
          xMin: -2,
          xMax: 1,
          color: '#34D399',
          negColor: '#F87171',
          opacity: 0.25,
          label: '[-2, 1]',
        },
      ],
      riemannSums: {
        expr: '4 - x^2',
        xMin: -2,
        xMax: 2,
        n: 6,
        rule: 'midpoint',
        color: '#E8A838',
        interactive: true,
      },
    },
  },
];

const PRESET_3D_LAB: Array<{ labelId: string; labelEn: string; spec: Calculus3DSpec }> = [
  {
    labelId: 'Permukaan Pelana + Bidang Singgung & ∇f',
    labelEn: 'Saddle Surface + Tangent Plane & ∇f',
    spec: {
      kind: 'surface_3d',
      title: 'z = 0.25(x² - y²) · Bidang Singgung & Gradien ∇f',
      caption: 'Klik & seret untuk memutar objek 3D; kurva kontur diproyeksikan di bidang XY.',
      domain: { xMin: -2.8, xMax: 2.8, yMin: -2.8, yMax: 2.8 },
      surface3D: {
        zExpr: '0.25*(x^2 - y^2)',
        showLevelCurves: true,
        tangentPoint: [1.2, 0.8],
        showGradientVector: true,
      },
    },
  },
  {
    labelId: 'Benda Putar 3D (Washer)',
    labelEn: 'Solid of Revolution (Washer)',
    spec: {
      kind: 'solid_of_revolution',
      title: 'Benda Putar antara y = √x dan y = 0.5x (Sumbu-X)',
      caption: 'Geser sudut θ untuk melihat penampang cincin dalam & luar.',
      domain: { xMin: -0.5, xMax: 4.5, yMin: -2.5, yMax: 2.5 },
      solidOfRevolution: {
        expr: 'sqrt(x)',
        innerExpr: '0.5*x',
        xMin: 0,
        xMax: 4,
        axis: 'x',
        method: 'washer',
        defaultSweepDeg: 270,
      },
    },
  },
  {
    labelId: 'Medan Vektor 3D (Divergensi & Curl)',
    labelEn: '3D Vector Field (Divergence & Curl)',
    spec: {
      kind: 'vector_field_3d',
      title: 'F(x,y,z) = ⟨-y, x, 0.35z⟩ dengan Permukaan Fluks',
      caption: 'Klik Aliran 3D untuk melacak lintasan curl & divergensi.',
      domain: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5, zMin: -2.5, zMax: 2.5 },
      vectorField3D: {
        pExpr: '-y',
        qExpr: 'x',
        rExpr: '0.35*z',
        showFluxSurface: 'sphere',
        showCurlProbe: true,
        colorBy: 'curl',
      },
    },
  },
];

function formatVerdictText(
  verdict: CriticVerdict | undefined,
  isId: boolean
): { label: string; colorClass: string } {
  switch (verdict) {
    case 'pass':
      return {
        label: isId ? 'LULUS' : 'PASS',
        colorClass: 'text-[#34D399]',
      };
    case 'revise':
      return {
        label: isId ? 'PERLU PENDALAMAN' : 'NEEDS DEPTH',
        colorClass: 'text-[#E8A838]',
      };
    case 'reject':
      return {
        label: isId ? 'TOLAK / REVISI BESAR' : 'MAJOR REVISION',
        colorClass: 'text-[#F87171]',
      };
    case 'unverified':
    default:
      return {
        label: isId ? 'BELUM TERVERIFIKASI' : 'UNVERIFIED',
        colorClass: 'text-[#94969C]',
      };
  }
}

export const StudyGuideView: React.FC<StudyGuideViewProps> = ({
  studySet,
  uiLang,
  isGenerating,
  generationProgress,
  isGeneratingMindMap,
  slots,
  activeSlotIndex,
  selectedModel,
  slotModelOverrides,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onGenerateStudyGuide,
  onGenerateMindMap,
  onDrillMindMapNode,
  onSaveFeynmanSession,
  onOpenGrounding,
  sectionFocus,
  returnContext,
  onReturnToAssessment,
  onDismissSectionFocus,
}) => {
  const [subTab, setSubTab] = useState<'guide' | 'mindmap' | 'graph_lab'>('guide');
  const [copied, setCopied] = useState(false);
  const [isAuditOpen, setIsAuditOpen] = useState(false);
  const [collapsedExamples, setCollapsedExamples] = useState<Record<string, boolean>>({});
  const [openFeynmanBySection, setOpenFeynmanBySection] = useState<Record<number, boolean>>({});

  const handleNavigateToSection = (sectionIndex: number) => {
    setSubTab('guide');
    setTimeout(() => {
      const el = document.getElementById(`guide-section-${sectionIndex}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
  };

  // AI Graph Lab state
  const [labMode, setLabMode] = useState<'scientific_graph' | 'calculus_3d' | 'matrix_sandbox'>('scientific_graph');
  const [graphPrompt, setGraphPrompt] = useState('');
  const [isGraphLoading, setIsGraphLoading] = useState(false);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [labGraph, setLabGraph] = useState<ScientificGraphSpec>(PRESET_GRAPHS[0].spec);
  const [calc3DPrompt, setCalc3DPrompt] = useState('');
  const [isCalc3DLoading, setIsCalc3DLoading] = useState(false);
  const [calc3DError, setCalc3DError] = useState<string | null>(null);
  const [lab3D, setLab3D] = useState<Calculus3DSpec>(PRESET_3D_LAB[0].spec);
  const [sandboxMatrix, setSandboxMatrix] = useState<[[number, number], [number, number]]>([
    [1, 1],
    [0, 1],
  ]);
  const visualLabAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      visualLabAbortRef.current?.abort();
      visualLabAbortRef.current = null;
    };
  }, [studySet.id]);

  // Deterministic contextual jump to Study Guide section (ensures guide sub-tab & avoids animation race)
  useEffect(() => {
    if (!sectionFocus || sectionFocus.studySetId !== studySet.id) return;
    const validIdx = resolveStudyGuideFocus(
      studySet.studyGuide?.sections,
      sectionFocus.sectionIndex
    );
    if (validIdx === null) return;
    setSubTab('guide');
    const performScroll = () => {
      const el = document.getElementById(`guide-section-${validIdx}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    let rafId = 0;
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(performScroll);
    }
    const timerId = window.setTimeout(performScroll, 240);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [sectionFocus?.nonce, sectionFocus?.studySetId, sectionFocus?.sectionIndex, studySet.id, studySet.studyGuide?.sections?.length]);

  const isId = uiLang === 'id';
  const guide = studySet.studyGuide;
  const audit = guide?.auditSummary;
  const revisedSet = new Set(audit?.revisedSectionIndices || []);

  const toggleExample = (key: string) => {
    setCollapsedExamples((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const scrollToSection = (sIdx: number) => {
    const el = document.getElementById(`guide-section-${sIdx}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCopyMarkdown = async () => {
    if (!guide) return;
    const lines: string[] = [`# ${studySet.title}`, '', guide.overview, ''];

    if (guide.conceptConnections && guide.conceptConnections.length > 0) {
      lines.push(isId ? '## Jembatan Konsep Lintas Bagian' : '## Cross-Concept Bridges');
      for (const conn of guide.conceptConnections) {
        lines.push(`- ${conn}`);
      }
      lines.push('');
    }

    guide.sections.forEach((sec, idx) => {
      lines.push(`## ${String(idx + 1).padStart(2, '0')}. ${sec.title}`, '');
      lines.push(sec.summary, '');

      if (sec.deepExplanation) {
        lines.push(`### ${isId ? 'Penjelasan Mendalam' : 'Deep Explanation'}`, sec.deepExplanation, '');
      }

      if (sec.mechanismOrDerivation && sec.mechanismOrDerivation.length > 0) {
        lines.push(`### ${isId ? 'Mekanisme / Derivasi Bertahap' : 'Step-by-Step Mechanism'}`);
        sec.mechanismOrDerivation.forEach((step, sIdx) => {
          lines.push(`${sIdx + 1}. ${step}`);
        });
        lines.push('');
      }

      if (sec.workedExamples && sec.workedExamples.length > 0) {
        lines.push(`### ${isId ? 'Contoh Kasus & Pembahasan' : 'Worked Examples'}`);
        sec.workedExamples.forEach((ex) => {
          lines.push(`**${ex.title}**`);
          lines.push(ex.problemOrCase);
          ex.stepByStepSolution.forEach((st, stIdx) => {
            lines.push(`${stIdx + 1}. ${st}`);
          });
          if (ex.takeaway) {
            lines.push(`_${isId ? 'Intisari' : 'Takeaway'}: ${ex.takeaway}_`);
          }
          lines.push('');
        });
      }

      if (sec.commonPitfalls && sec.commonPitfalls.length > 0) {
        lines.push(`### ${isId ? 'Jebakan Umum & Miskonsepsi' : 'Common Pitfalls'}`);
        sec.commonPitfalls.forEach((pf) => {
          lines.push(`- **${isId ? 'Miskonsepsi' : 'Misconception'}:** ${pf.misconception}`);
          lines.push(`  **${isId ? 'Koreksi' : 'Correction'}:** ${pf.correction}`);
        });
        lines.push('');
      }

      if (sec.keyPoints.length > 0) {
        lines.push(`### ${isId ? 'Poin Kunci' : 'Key Takeaways'}`);
        sec.keyPoints.forEach((p) => lines.push(`- ${p}`));
        lines.push('');
      }

      if (sec.synthesisNote) {
        lines.push(`_${isId ? 'Catatan Sintesis' : 'Synthesis'}: ${sec.synthesisNote}_`, '');
      }

      if (sec.glossary.length > 0) {
        lines.push(`### ${isId ? 'Glosarium Bab' : 'Chapter Glossary'}`);
        sec.glossary.forEach((g) => lines.push(`- **${g.term}:** ${g.definition}`));
        lines.push('');
      }
    });

    await navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleGenerateGraph = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!graphPrompt.trim() || isGraphLoading) return;
    visualLabAbortRef.current?.abort();
    const controller = new AbortController();
    visualLabAbortRef.current = controller;

    setGraphError(null);
    setIsGraphLoading(true);
    try {
      const spec = await generateGraphFromPrompt({
        topicPrompt: graphPrompt.trim(),
        studySet,
        slots,
        activeSlotIndex,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });
      if (controller.signal.aborted) return;
      setLabGraph(spec);
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      setGraphError(err instanceof Error ? err.message : 'Gagal membuat grafik.');
    } finally {
      if (visualLabAbortRef.current === controller) {
        visualLabAbortRef.current = null;
        setIsGraphLoading(false);
      }
    }
  };

  const handleGenerateCalc3D = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calc3DPrompt.trim() || isCalc3DLoading) return;
    visualLabAbortRef.current?.abort();
    const controller = new AbortController();
    visualLabAbortRef.current = controller;

    setCalc3DError(null);
    setIsCalc3DLoading(true);
    try {
      const spec = await generateCalculus3DFromPrompt({
        topicPrompt: calc3DPrompt.trim(),
        studySet,
        slots,
        activeSlotIndex,
        model: selectedModel,
        slotModelOverrides,
        signal: controller.signal,
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });
      if (controller.signal.aborted) return;
      setLab3D(spec);
    } catch (err) {
      if (isAbortError(err, controller.signal)) return;
      setCalc3DError(err instanceof Error ? err.message : 'Gagal membuat visualisasi 3D.');
    } finally {
      if (visualLabAbortRef.current === controller) {
        visualLabAbortRef.current = null;
        setIsCalc3DLoading(false);
      }
    }
  };

  const auditBadgeText = (() => {
    if (!guide) return null;
    if (guide.isLocalFallback) {
      return {
        label: isId ? 'Cadangan Lokal (Belum Diaudit AI)' : 'Local Fallback (Unaudited)',
        colorClass: 'text-[#FBBF24]',
      };
    }
    if (!audit) {
      return {
        label: isId ? 'Study Guide Klasik (Belum Diaudit 4 Agen)' : 'Legacy Guide (Pre-Council)',
        colorClass: 'text-[#94969C]',
      };
    }
    if (audit.overallStatus === 'reconciled') {
      return {
        label: isId ? 'Diperdalam Dewan 4 Agen' : '4-Agent Reconciled',
        colorClass: 'text-[#34D399]',
      };
    }
    if (audit.overallStatus === 'pass') {
      return {
        label: isId ? 'Terverifikasi 3 Agen' : '3-Agent Verified',
        colorClass: 'text-[#34D399]',
      };
    }
    return {
      label: isId ? 'Audit Parsial / Belum Terverifikasi' : 'Partial / Unverified Audit',
      colorClass: 'text-[#FBBF24]',
    };
  })();

  const hasValidReturn =
    isRecoveryContextValidForSet(returnContext, studySet.id) && Boolean(onReturnToAssessment);

  return (
    <div className="max-w-5xl mx-auto px-6 py-10 space-y-8">
      {hasValidReturn && returnContext && onReturnToAssessment && (
        <div className="sticky top-3 z-20 rounded-xl bg-[#17191C]/95 backdrop-blur border border-[#E8A838]/55 px-4 py-2.5 shadow-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#E8A838] shrink-0">
              {isId ? 'Pemulihan Belajar' : 'Learning Recovery'}
            </span>
            <span aria-hidden="true" className="text-[#686B73]">·</span>
            <span className="text-[#F4F3EF] font-medium truncate">
              {returnContext.questionLabel}
            </span>
            {returnContext.conceptLabel && (
              <span className="text-[#94969C] truncate">
                ({returnContext.conceptLabel})
              </span>
            )}
            {returnContext.sourceMode === 'test' && returnContext.examStatus === 'running' && (
              <span className="font-mono text-[10px] text-[#34D399]">
                {isId ? '· Timer ujian dijeda' : '· Exam timer paused'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onReturnToAssessment}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#0B0C0E] text-xs font-semibold transition-colors shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>
              {returnContext.sourceMode === 'test'
                ? returnContext.examStatus === 'running'
                  ? isId
                    ? 'Kembali ke Ujian'
                    : 'Return to Exam'
                  : isId
                  ? 'Kembali ke Review Ujian'
                  : 'Return to Exam Review'
                : isId
                ? 'Kembali ke Soal'
                : 'Return to Question'}
            </span>
          </button>
        </div>
      )}

      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#272A30] pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-[#F4F3EF]">
            {studySet.title}
          </h1>
          <p className="text-xs text-[#94969C] mt-1">
            {isId
              ? 'Study Guide Mendalam, Peta Konsep Interaktif & Lab Grafik Sains AI'
              : 'Deep Textbook Study Guide, Interactive Mind Map & AI Scientific Graph Lab'}
          </p>
        </div>

        {/* Segmented Control */}
        <div className="flex items-center p-1 rounded-lg bg-[#0E0F11] border border-[#272A30]">
          <button
            type="button"
            onClick={() => setSubTab('guide')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'guide'
                ? 'bg-[#17191C] text-[#F4F3EF] border border-[#343840]'
                : 'text-[#94969C] hover:text-[#F4F3EF]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#E8A838]" />
            {isId ? 'Materi & Ringkasan' : 'Study Guide'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mindmap')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'mindmap'
                ? 'bg-[#17191C] text-[#F4F3EF] border border-[#343840]'
                : 'text-[#94969C] hover:text-[#F4F3EF]'
            }`}
          >
            <Network className="w-3.5 h-3.5 text-[#E8A838]" />
            {isId ? 'Peta Konsep' : 'Mind Map'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('graph_lab')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'graph_lab'
                ? 'bg-[#17191C] text-[#F4F3EF] border border-[#343840]'
                : 'text-[#94969C] hover:text-[#F4F3EF]'
            }`}
          >
            <LineChart className="w-3.5 h-3.5 text-[#E8A838]" />
            {isId ? 'Lab Grafik AI' : 'AI Graph Lab'}
          </button>
        </div>
      </div>

      {/* TAB 1: STUDY GUIDE MENDALAM */}
      {subTab === 'guide' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {isGenerating && generationProgress ? (
              <div className="inline-flex items-center gap-2 text-xs text-[#E8A838]">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{generationProgress}</span>
              </div>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2.5 ml-auto">
              {guide && (
                <button
                  type="button"
                  onClick={handleCopyMarkdown}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[#34D399]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied ? (isId ? 'Tersalin' : 'Copied') : 'Copy Markdown'}
                </button>
              )}
              <button
                type="button"
                disabled={isGenerating}
                onClick={onGenerateStudyGuide}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isGenerating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BookOpenCheck className="w-3.5 h-3.5" />
                )}
                {guide
                  ? isId
                    ? 'Perbarui dengan Dewan Agen'
                    : 'Regenerate with Agent Council'
                  : studySet.knowledgeGraph && studySet.knowledgeGraph.nodes.length > 0
                  ? isId
                    ? 'Buat Study Guide Mendalam'
                    : 'Generate Deep Study Guide'
                  : isId
                  ? 'Bangun KG & Study Guide'
                  : 'Build KG & Study Guide'}
              </button>
            </div>
          </div>

          {!guide ? (
            <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center space-y-4">
              <div className="w-11 h-11 rounded-lg bg-[#0E0F11] border border-[#272A30] flex items-center justify-center text-[#E8A838] mx-auto">
                <BookOpen className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-display font-semibold text-[#F4F3EF]">
                {isId ? 'Study Guide Belum Dibuat' : 'No Study Guide Yet'}
              </h3>
              <p className="text-sm text-[#94969C] prose-measure mx-auto leading-relaxed">
                {isId
                  ? 'Tahap 1 mengeksplorasi seluruh materi menjadi Knowledge Graph + Verifikasi 2 Agen Independen terlebih dahulu, lalu Tahap 2 menugaskan Dewan 4 Agen menyusun Study Guide mendalam.'
                  : 'Stage 1 maps all materials into a Multi-Agent Verified Knowledge Graph first, then Stage 2 tasks the 4-Agent Council to craft your deep Study Guide.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {(guide.isPartialCoverage || guide.processingManifest?.isPartial) && (
                <div className="rounded-xl bg-[#241D0F] border border-[#E8A838]/40 px-4 py-3 flex items-start gap-2.5 text-xs text-[#FDE68A]">
                  <AlertTriangle className="w-4 h-4 text-[#E8A838] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#F4F3EF]">
                      {isId
                        ? 'Cakupan Study Guide Parsial'
                        : 'Partial Study Guide Coverage'}
                    </p>
                    <p>
                      {guide.processingManifest
                        ? isId
                          ? `${guide.processingManifest.succeededSegments}/${guide.processingManifest.totalSegments} segmen sumber berhasil dirangkum.`
                          : `${guide.processingManifest.succeededSegments}/${guide.processingManifest.totalSegments} source segments summarized.`
                        : ''}
                      {guide.missingCoverageNotes ? ` ${guide.missingCoverageNotes}` : ''}
                    </p>
                  </div>
                </div>
              )}
              {(() => {
                const coverage =
                  studySet.knowledgeGraph && studySet.knowledgeGraph.nodes.length > 0
                    ? computeKnowledgeCoverageReport(studySet)
                    : null;
                if (!coverage) return null;
                const isPartial = coverage.status !== 'ready';
                return (
                  <div
                    className={`rounded-xl border px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-xs ${
                      isPartial
                        ? 'bg-[#17191C] border-[#E8A838]/40 text-[#D4D3CE]'
                        : 'bg-[#17191C] border-[#34D399]/35 text-[#D4D3CE]'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 font-semibold text-[#F4F3EF]">
                        {isPartial ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-[#E8A838] shrink-0" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                        )}
                        <span>
                          {isPartial
                            ? isId
                              ? 'Status Cakupan Pengetahuan: Parsial'
                              : 'Knowledge Coverage: Partial'
                            : isId
                            ? 'Status Cakupan Pengetahuan: Siap'
                            : 'Knowledge Coverage: Ready'}
                        </span>
                      </div>
                      {coverage.reasons.length > 0 && (
                        <p className="text-[11px] text-[#94969C]">{coverage.reasons.slice(0, 2).join(' ')}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-[#94969C] shrink-0">
                      <span>
                        {isId ? 'Konsep' : 'Concepts'}: {coverage.concept.covered}/{coverage.concept.total}
                      </span>
                      <span>
                        {isId ? 'Tautan Guide' : 'Guide Links'}: {coverage.studyGuide.covered}/{coverage.studyGuide.total}
                      </span>
                      <span>
                        {isId ? 'Bukti' : 'Evidence'}: {coverage.evidence.covered}/{coverage.evidence.total}
                      </span>
                      {coverage.staleSectionIds.length > 0 && (
                        <span className="text-[#FDE68A]">
                          {coverage.staleSectionIds.length} {isId ? 'perlu disegarkan' : 'stale'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Executive Overview + Cross-Concept Bridges + Multi-Agent Check & Balance */}
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-display font-semibold text-[#E8A838]">
                    {isId ? 'Gambaran Menyeluruh & Sintesis Materi' : 'Executive Synthesis'}
                  </h2>

                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-[#94969C]">
                    {auditBadgeText && (
                      <span className={auditBadgeText.colorClass}>{auditBadgeText.label}</span>
                    )}
                    {guide.sections.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {guide.sections.length} {isId ? 'Bagian' : 'Sections'}
                        </span>
                      </>
                    )}
                    {guide.checklist && guide.checklist.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {guide.checklist.length}{' '}
                          {isId ? 'Topik Checklist' : 'Checklist Topics'}
                        </span>
                      </>
                    )}
                    {audit && (
                      <>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setIsAuditOpen((prev) => !prev)}
                          className="inline-flex items-center gap-1 text-[#D4D3CE] hover:text-[#E8A838] transition-colors font-sans font-medium whitespace-nowrap"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-[#E8A838]" />
                          {isId ? 'Detail Dewan Agen' : 'Agent Council Details'}
                          {isAuditOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <RichStudyText
                  text={guide.overview}
                  className="text-[15px] text-[#D4D3CE] prose-measure"
                />

                {guide.conceptConnections && guide.conceptConnections.length > 0 && (
                  <div className="pt-3 border-t border-[#272A30] space-y-2">
                    <div className="text-xs font-display font-semibold text-[#F4F3EF]">
                      {isId ? 'Jembatan Konsep Lintas Bagian' : 'Cross-Concept Bridges'}
                    </div>
                    <ul className="space-y-1.5 list-disc pl-5 text-[13px] text-[#D4D3CE] prose-measure leading-relaxed">
                      {guide.conceptConnections.map((conn, cIdx) => (
                        <li key={cIdx}>
                          <RichStudyText text={conn} inlineOnly />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {isAuditOpen && audit && (
                  <div className="pt-4 border-t border-[#272A30] space-y-3">
                    <div className="text-xs font-display font-semibold text-[#F4F3EF]">
                      {isId
                        ? 'Log Check & Balance Dewan Study Guide'
                        : 'Study Guide Multi-Agent Check & Balance'}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F3EF]">
                            {isId ? 'Agen 1 · Penulis Buku Ajar' : 'Agent 1 · Textbook Author'}
                          </span>
                          <span className="font-mono tabular-nums text-[#94969C]">
                            {audit.authorSlot ? `Slot ${audit.authorSlot}` : 'Lokal'}
                          </span>
                        </div>
                        {audit.authorModel && (
                          <div className="text-[11px] font-mono text-[#94969C] truncate">
                            {audit.authorModel}
                          </div>
                        )}
                        <p className="text-xs text-[#D4D3CE] leading-relaxed">
                          {isId
                            ? 'Menyusun eksposisi mendalam, mekanisme bertahap, contoh kasus, dan jebakan umum dari materi sumber.'
                            : 'Drafted deep exposition, step-by-step mechanisms, worked examples, and pitfalls.'}
                        </p>
                      </div>

                      <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F3EF]">
                            {isId ? 'Agen 2 · Kritikus Kedalaman' : 'Agent 2 · Depth Critic'}
                          </span>
                          <span
                            className={`font-mono tabular-nums ${
                              formatVerdictText(audit.depthVerdict, isId).colorClass
                            }`}
                          >
                            {audit.depthCriticSlot ? `Slot ${audit.depthCriticSlot} · ` : ''}
                            {formatVerdictText(audit.depthVerdict, isId).label}
                          </span>
                        </div>
                        {audit.depthCriticModel && (
                          <div className="text-[11px] font-mono text-[#94969C] truncate">
                            {audit.depthCriticModel}
                          </div>
                        )}
                        <p className="text-xs text-[#D4D3CE] leading-relaxed">
                          {audit.depthNote ||
                            (isId
                              ? 'Memeriksa ketepatan konsep terhadap materi asli serta mencegah penyederhanaan berlebih.'
                              : 'Audited technical rigor and source fidelity to prevent oversimplification.')}
                        </p>
                      </div>

                      <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F3EF]">
                            {isId ? 'Agen 3 · Kritikus Pedagogi' : 'Agent 3 · Pedagogy Critic'}
                          </span>
                          <span
                            className={`font-mono tabular-nums ${
                              formatVerdictText(audit.pedagogyVerdict, isId).colorClass
                            }`}
                          >
                            {audit.pedagogyCriticSlot ? `Slot ${audit.pedagogyCriticSlot} · ` : ''}
                            {formatVerdictText(audit.pedagogyVerdict, isId).label}
                          </span>
                        </div>
                        {audit.pedagogyCriticModel && (
                          <div className="text-[11px] font-mono text-[#94969C] truncate">
                            {audit.pedagogyCriticModel}
                          </div>
                        )}
                        <p className="text-xs text-[#D4D3CE] leading-relaxed">
                          {audit.pedagogyNote ||
                            (isId
                              ? 'Memastikan contoh kasus jelas, miskonsepsi dibahas tajam, dan rumus/tabel mudah dipelajari.'
                              : 'Verified clarity of worked examples, misconception warnings, and glossary quality.')}
                        </p>
                      </div>

                      <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4F3EF]">
                            {isId ? 'Agen 4 · Editor Utama' : 'Agent 4 · Chief Editor'}
                          </span>
                          <span
                            className={`font-mono tabular-nums ${
                              audit.reconcilerDecision === 'reconciled' ||
                              audit.reconcilerDecision === 'not_required'
                                ? 'text-[#34D399]'
                                : 'text-[#FBBF24]'
                            }`}
                          >
                            {audit.reconcilerSlot ? `Slot ${audit.reconcilerSlot} · ` : ''}
                            {audit.reconcilerDecision === 'reconciled'
                              ? isId
                                ? 'DIPERDALAM'
                                : 'RECONCILED'
                              : audit.reconcilerDecision === 'not_required'
                              ? isId
                                ? 'SEPAKAT LANGSUNG'
                                : 'NOT NEEDED'
                              : isId
                              ? 'TERTUNDA'
                              : 'UNVERIFIED'}
                          </span>
                        </div>
                        {audit.reconcilerModel && (
                          <div className="text-[11px] font-mono text-[#94969C] truncate">
                            {audit.reconcilerModel}
                          </div>
                        )}
                        <p className="text-xs text-[#D4D3CE] leading-relaxed">
                          {audit.reconcilerNote}
                          {audit.revisedSectionIndices && audit.revisedSectionIndices.length > 0
                            ? ` (${isId ? 'Bagian diperdalam:' : 'Deepened sections:'} ${audit.revisedSectionIndices
                                .map((idx) => String(idx + 1).padStart(2, '0'))
                                .join(', ')})`
                            : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Section Jump Index (Table of Contents) */}
              {guide.sections.length > 1 && (
                <nav
                  aria-label={isId ? 'Daftar Isi Study Guide' : 'Study Guide Contents'}
                  className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 space-y-3"
                >
                  <div className="text-xs font-display font-semibold text-[#94969C]">
                    {isId ? 'Daftar Bagian Materi (Klik untuk Lompat)' : 'Chapter Index (Jump to Section)'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {guide.sections.map((sec, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => scrollToSection(idx)}
                        className="flex items-baseline gap-2 text-left px-3 py-2 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/50 transition-colors"
                      >
                        <span className="font-mono tabular-nums text-xs text-[#E8A838] shrink-0">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <span className="text-xs text-[#D4D3CE] truncate">{sec.title}</span>
                      </button>
                    ))}
                  </div>
                </nav>
              )}

              {/* Hairline-divided Deep Guide Sections */}
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] divide-y divide-[#272A30]">
                {guide.sections.map((section, sIdx) => {
                  const feynmanOpen = Boolean(openFeynmanBySection[sIdx]);
                  const sectionKey = `guide-sec-${sIdx}-${section.title.slice(0, 32)}`;
                  const wasReconciled = revisedSet.has(sIdx);
                  const feynmanContext = [
                    section.summary,
                    section.deepExplanation || '',
                    section.keyPoints.join('\n'),
                  ]
                    .filter(Boolean)
                    .join('\n\n');

                  const isFocusedSection = Boolean(
                    sectionFocus &&
                      sectionFocus.studySetId === studySet.id &&
                      sectionFocus.sectionIndex === sIdx
                  );

                  return (
                    <section
                      id={`guide-section-${sIdx}`}
                      key={sIdx}
                      className={`p-6 sm:p-7 space-y-5 scroll-mt-20 transition-colors ${
                        isFocusedSection
                          ? 'bg-[#1B1D22] ring-1 ring-inset ring-[#E8A838]/60'
                          : ''
                      }`}
                    >
                      {section.stale && (
                        <div className="inline-flex items-center gap-1.5 rounded-md bg-[#241D0F] border border-[#E8A838]/45 px-2.5 py-1 text-[11px] text-[#FDE68A]">
                          <AlertTriangle className="w-3 h-3 text-[#E8A838]" />
                          <span>
                            {isId ? 'Perlu disegarkan' : 'Needs refresh'}
                            {section.staleReason ? ` — ${section.staleReason}` : ''}
                          </span>
                        </div>
                      )}
                      {isFocusedSection && sectionFocus && (
                        <div className="rounded-lg bg-[#0E0F11] border border-[#E8A838]/45 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                            <Network className="w-3.5 h-3.5 text-[#E8A838] shrink-0" />
                            <span className="text-[#94969C]">
                              {sectionFocus.sourceQuestionLabel
                                ? isId
                                  ? `Dibuka dari ${sectionFocus.sourceQuestionLabel}`
                                  : `Opened from ${sectionFocus.sourceQuestionLabel}`
                                : isId
                                ? 'Bagian terkait soal'
                                : 'Question-linked section'}
                            </span>
                            {sectionFocus.conceptLabel && (
                              <span className="px-2 py-0.5 rounded bg-[#17191C] border border-[#E8A838]/50 text-[#F4F3EF] font-medium">
                                {sectionFocus.conceptLabel}
                              </span>
                            )}
                            {sectionFocus.mappingStatus === 'inferred' && (
                              <span className="font-mono text-[10px] text-[#FBBF24]">
                                ({isId ? 'diinferensi' : 'inferred'})
                              </span>
                            )}
                            {sectionFocus.isConceptualOnly && (
                              <span className="font-mono text-[10px] text-[#94969C]">
                                · {isId ? 'Tautan konseptual' : 'Conceptual link'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {hasValidReturn && onReturnToAssessment && (
                              <button
                                type="button"
                                onClick={onReturnToAssessment}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#E8A838] hover:underline"
                              >
                                <ArrowLeft className="w-3 h-3" />
                                <span>{isId ? 'Kembali ke Soal' : 'Return'}</span>
                              </button>
                            )}
                            {onDismissSectionFocus && (
                              <button
                                type="button"
                                onClick={onDismissSectionFocus}
                                aria-label={isId ? 'Hapus sorotan bagian' : 'Dismiss section highlight'}
                                className="p-1 rounded text-[#94969C] hover:text-[#F4F3EF]"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Section Header */}
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <h3 className="text-lg font-display font-semibold text-[#F4F3EF]">
                            <span className="font-mono tabular-nums text-[#E8A838] mr-2">
                              {String(sIdx + 1).padStart(2, '0')}.
                            </span>
                            <RichStudyText text={section.title} inlineOnly />
                          </h3>
                          {(wasReconciled || section.sourcePageNumber) && (
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-[#94969C]">
                              {wasReconciled && (
                                <span className="text-[#34D399]">
                                  {isId
                                    ? 'Diperdalam oleh Editor Utama (Agen 4)'
                                    : 'Deepened by Chief Editor (Agent 4)'}
                                </span>
                              )}
                              {wasReconciled && section.sourcePageNumber && (
                                <span aria-hidden="true">·</span>
                              )}
                              {section.sourcePageNumber && (
                                <span>
                                  {isId
                                    ? `Acuan Hal. ${section.sourcePageNumber}`
                                    : `Source Page ${section.sourcePageNumber}`}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Knowledge Graph Concept Grounding */}
                          {section.conceptIds && section.conceptIds.length > 0 && studySet.knowledgeGraph && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <span className="text-[11px] font-mono text-[#E8A838] flex items-center gap-1">
                                <Network className="w-3 h-3" />
                                {isId ? 'Konsep KG:' : 'KG Concepts:'}
                              </span>
                              {section.conceptIds.map((cId) => {
                                const kn = studySet.knowledgeGraph?.nodes.find((n) => n.id === cId);
                                if (!kn) return null;
                                const isConnectingConcept =
                                  isFocusedSection && sectionFocus?.conceptId === cId;
                                return (
                                  <span
                                    key={cId}
                                    className={`px-2 py-0.5 rounded bg-[#0E0F11] border text-[11px] font-mono ${
                                      isConnectingConcept
                                        ? 'border-[#E8A838] text-[#E8A838] font-semibold'
                                        : 'border-[#272A30] text-[#D4D3CE]'
                                    }`}
                                    title={kn.summary}
                                  >
                                    {kn.label}
                                  </span>
                                );
                              })}
                              {section.prerequisiteIds && section.prerequisiteIds.length > 0 && (
                                <span className="text-[10px] font-mono text-[#34D399]">
                                  (↳ {isId ? 'Prasyarat' : 'Prereq'}:{' '}
                                  {section.prerequisiteIds
                                    .map((pId) => studySet.knowledgeGraph?.nodes.find((n) => n.id === pId)?.label)
                                    .filter(Boolean)
                                    .slice(0, 2)
                                    .join(', ')}
                                  )
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {studySet.materials.length > 0 && onOpenGrounding && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenGrounding({
                                  title: section.title,
                                  queryText: `${section.title} ${section.summary}`,
                                  sourceMaterialId: section.sourceMaterialId,
                                  sourcePageNumber: section.sourcePageNumber,
                                  sourceExcerpt: section.sourceExcerpt,
                                  conceptId: section.conceptIds?.[0],
                                  conceptLabel: section.title,
                                  relatedSectionIndex: sIdx,
                                  prerequisiteLabels: section.prerequisiteIds
                                    ?.map((pId) => studySet.knowledgeGraph?.nodes.find((n) => n.id === pId)?.label)
                                    .filter((lbl): lbl is string => Boolean(lbl)),
                                  keywords: [section.title, ...section.keyPoints.slice(0, 2)],
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[11px] font-medium text-[#E8A838] transition-colors whitespace-nowrap"
                            >
                              <FileSearch className="w-3.5 h-3.5" />
                              {isId ? 'Cek Halaman Materi' : 'Check Source Page'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setOpenFeynmanBySection((prev) => ({
                                ...prev,
                                [sIdx]: !prev[sIdx],
                              }))
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              feynmanOpen
                                ? 'bg-[#34D399]/15 border-[#34D399]/60 text-[#34D399]'
                                : 'bg-[#0E0F11] hover:bg-[#1E2025] border-[#272A30] text-[#D4D3CE] hover:text-[#34D399]'
                            }`}
                          >
                            <GraduationCap className="w-3.5 h-3.5" />
                            {isId ? 'Ajari AI (Feynman)' : 'Teach AI (Feynman)'}
                          </button>
                        </div>
                      </div>

                      {/* Orientation Summary */}
                      <div className="text-[15px] text-[#F4F3EF]/90 prose-measure leading-relaxed">
                        <GlossaryText text={section.summary} terms={section.glossary} />
                      </div>

                      {/* Deep Textbook Exposition */}
                      {section.deepExplanation && (
                        <div className="space-y-2 pt-1">
                          <div className="text-xs font-display font-semibold text-[#E8A838]">
                            {isId ? 'Penjelasan Mendalam & Mekanisme Inti' : 'In-Depth Explanation'}
                          </div>
                          <div className="text-sm text-[#D4D3CE] prose-measure">
                            <GlossaryText text={section.deepExplanation} terms={section.glossary} />
                          </div>
                        </div>
                      )}

                      {/* Ordered Mechanism or Derivation Steps */}
                      {section.mechanismOrDerivation && section.mechanismOrDerivation.length > 0 && (
                        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-4 space-y-2.5">
                          <div className="text-xs font-display font-semibold text-[#F4F3EF]">
                            {isId
                              ? 'Alur Mekanisme / Penurunan Bertahap'
                              : 'Step-by-Step Mechanism & Derivation'}
                          </div>
                          <ol className="space-y-2">
                            {section.mechanismOrDerivation.map((step, stIdx) => (
                              <li
                                key={stIdx}
                                className="flex items-start gap-3 text-sm text-[#D4D3CE] leading-relaxed"
                              >
                                <span className="font-mono tabular-nums text-xs text-[#E8A838] pt-0.5 shrink-0">
                                  {String(stIdx + 1).padStart(2, '0')}
                                </span>
                                <div className="min-w-0 flex-1 prose-measure">
                                  <GlossaryText text={step} terms={section.glossary} />
                                </div>
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}

                      {/* Worked Examples / Case Walkthroughs */}
                      {section.workedExamples && section.workedExamples.length > 0 && (
                        <div className="space-y-3">
                          <div className="text-xs font-display font-semibold text-[#F4F3EF]">
                            {isId
                              ? 'Contoh Penerapan & Pembahasan Langkah demi Langkah'
                              : 'Worked Examples & Step-by-Step Walkthroughs'}
                          </div>
                          <div className="space-y-3">
                            {section.workedExamples.map((ex, exIdx) => {
                              const exKey = `${sIdx}-${exIdx}`;
                              const isCollapsed = Boolean(collapsedExamples[exKey]);
                              return (
                                <div
                                  key={exIdx}
                                  className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-4 space-y-3"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-sm font-display font-semibold text-[#E8A838]">
                                      <RichStudyText text={ex.title} inlineOnly />
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => toggleExample(exKey)}
                                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#94969C] hover:text-[#F4F3EF] transition-colors whitespace-nowrap"
                                    >
                                      {isCollapsed
                                        ? isId
                                          ? 'Buka Pembahasan'
                                          : 'Show Walkthrough'
                                        : isId
                                        ? 'Tutup Pembahasan'
                                        : 'Hide Walkthrough'}
                                      {isCollapsed ? (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>

                                  <div className="text-sm text-[#F4F3EF] prose-measure">
                                    <GlossaryText text={ex.problemOrCase} terms={section.glossary} />
                                  </div>

                                  {!isCollapsed && (
                                    <div className="pt-2 border-t border-[#272A30] space-y-2.5">
                                      {ex.stepByStepSolution.length > 0 && (
                                        <ol className="space-y-2">
                                          {ex.stepByStepSolution.map((step, stIdx) => (
                                            <li
                                              key={stIdx}
                                              className="flex items-start gap-2.5 text-sm text-[#D4D3CE] leading-relaxed"
                                            >
                                              <span className="font-mono tabular-nums text-xs text-[#34D399] pt-0.5 shrink-0">
                                                {stIdx + 1}.
                                              </span>
                                              <div className="min-w-0 flex-1 prose-measure">
                                                <GlossaryText text={step} terms={section.glossary} />
                                              </div>
                                            </li>
                                          ))}
                                        </ol>
                                      )}
                                      {ex.takeaway && (
                                        <div className="text-xs text-[#34D399] prose-measure pt-1">
                                          <strong className="font-semibold">
                                            {isId ? 'Intisari Kasus: ' : 'Key Takeaway: '}
                                          </strong>
                                          <GlossaryText
                                            text={ex.takeaway}
                                            terms={section.glossary}
                                            inlineOnly
                                          />
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Common Pitfalls & Boundary Conditions */}
                      {section.commonPitfalls && section.commonPitfalls.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="inline-flex items-center gap-1.5 text-xs font-display font-semibold text-[#FBBF24]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {isId
                              ? 'Jebakan Umum, Batasan & Miskonsepsi'
                              : 'Common Pitfalls & Boundary Conditions'}
                          </div>
                          <div className="space-y-2.5">
                            {section.commonPitfalls.map((pf, pfIdx) => (
                              <div
                                key={pfIdx}
                                className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg bg-[#0E0F11] border border-[#272A30] p-4"
                              >
                                <div className="space-y-1">
                                  <div className="text-[11px] font-semibold text-[#F87171]">
                                    {isId ? 'Miskonsepsi yang Sering Terjadi' : 'Common Misconception'}
                                  </div>
                                  <div className="text-xs text-[#D4D3CE] leading-relaxed">
                                    <GlossaryText text={pf.misconception} terms={section.glossary} />
                                  </div>
                                </div>
                                <div className="space-y-1 md:border-l md:border-[#272A30] md:pl-3">
                                  <div className="text-[11px] font-semibold text-[#34D399]">
                                    {isId ? 'Pemahaman & Syarat Tepat' : 'Exact Rule & Correction'}
                                  </div>
                                  <div className="text-xs text-[#D4D3CE] leading-relaxed">
                                    <GlossaryText text={pf.correction} terms={section.glossary} />
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Key Takeaways */}
                      {section.keyPoints.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-xs font-display font-semibold text-[#94969C]">
                            {isId ? 'Poin Kunci Penguasaan' : 'Core Takeaways'}
                          </div>
                          <ul className="space-y-2 list-disc pl-5 text-sm text-[#D4D3CE] leading-relaxed prose-measure">
                            {section.keyPoints.map((pt, pIdx) => (
                              <li key={pIdx}>
                                <GlossaryText text={pt} terms={section.glossary} />
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Synthesis Note */}
                      {section.synthesisNote && (
                        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-4 py-3 text-xs text-[#D4D3CE] leading-relaxed prose-measure">
                          <strong className="text-[#E8A838] font-semibold">
                            {isId ? 'Sintesis & Keterkaitan Materi: ' : 'Synthesis Note: '}
                          </strong>
                          <GlossaryText
                            text={section.synthesisNote}
                            terms={section.glossary}
                            inlineOnly
                          />
                        </div>
                      )}

                      {/* Chapter Glossary */}
                      {section.glossary && section.glossary.length > 0 && (
                        <div className="pt-2 space-y-2">
                          <div className="text-xs font-display font-semibold text-[#94969C]">
                            {isId ? 'Glosarium Istilah Bab Ini' : 'Chapter Glossary'}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {section.glossary.map((termItem, gIdx) => (
                              <div
                                key={gIdx}
                                className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 space-y-0.5"
                              >
                                <div className="text-xs font-semibold text-[#E8A838]">
                                  {termItem.term}
                                </div>
                                <div className="text-xs text-[#D4D3CE] leading-relaxed">
                                  <RichStudyText text={termItem.definition} inlineOnly />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {section.visualGraph && (
                        <div className="pt-2">
                          <ScientificGraphRenderer spec={section.visualGraph} uiLang={uiLang} />
                        </div>
                      )}

                      {section.calculus3D && (
                        <div className="pt-2">
                          <Calculus3DVisualPanel spec={section.calculus3D} uiLang={uiLang} />
                        </div>
                      )}

                      {section.matrixVisual && (
                        <div className="pt-2">
                          <MatrixVisualPanel
                            spec={section.matrixVisual}
                            isAnswered={true}
                            uiLang={uiLang}
                          />
                        </div>
                      )}

                      {feynmanOpen && onSaveFeynmanSession && (
                        <div className="pt-3">
                          <FeynmanCoachPanel
                            studySet={studySet}
                            sessionKey={sectionKey}
                            topicTitle={section.title}
                            conceptContext={feynmanContext}
                            sourceMaterialId={section.sourceMaterialId}
                            sourcePageNumber={section.sourcePageNumber}
                            sourceExcerpt={section.sourceExcerpt}
                            uiLang={uiLang}
                            slots={slots}
                            activeSlotIndex={activeSlotIndex}
                            selectedModel={selectedModel}
                            slotModelOverrides={slotModelOverrides}
                            onSlotsChange={onSlotsChange}
                            onActiveSlotChange={onActiveSlotChange}
                            onRotationNotice={onRotationNotice}
                            onSaveSession={onSaveFeynmanSession}
                            onOpenGrounding={
                              onOpenGrounding
                                ? () =>
                                    onOpenGrounding({
                                      title: section.title,
                                      queryText: `${section.title} ${section.summary}`,
                                      sourceMaterialId: section.sourceMaterialId,
                                      sourcePageNumber: section.sourcePageNumber,
                                      sourceExcerpt: section.sourceExcerpt,
                                      keywords: [section.title, ...section.keyPoints.slice(0, 2)],
                                    })
                                : undefined
                            }
                          />
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PETA KONSEP INTERAKTIF */}
      {subTab === 'mindmap' && (
        <MindMapView
          mindMap={studySet.mindMap}
          knowledgeGraph={studySet.knowledgeGraph}
          uiLang={uiLang}
          isGenerating={isGeneratingMindMap}
          onGenerateMindMap={onGenerateMindMap}
          onDrillConcept={onDrillMindMapNode}
          onNavigateToStudyGuideSection={handleNavigateToSection}
          onNavigateToStudyGuideSectionId={(sectionId, fallbackIndex) => {
            const resolved = resolveSectionIndexByIdOrFallback(
              studySet.studyGuide,
              sectionId,
              fallbackIndex
            );
            if (resolved >= 0) handleNavigateToSection(resolved);
          }}
          onOpenGrounding={onOpenGrounding}
        />
      )}

      {/* TAB 3: LAB GRAFIK SAINS & SANDBOX MATRIKS */}
      {subTab === 'graph_lab' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLabMode('scientific_graph')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                labMode === 'scientific_graph'
                  ? 'bg-[#17191C] border-[#E8A838] text-[#F4F3EF]'
                  : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
              }`}
            >
              {isId ? 'Plotter Grafik 2D (Kalkulus I–II)' : '2D Calculus & Science Plotter'}
            </button>
            <button
              type="button"
              onClick={() => setLabMode('calculus_3d')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                labMode === 'calculus_3d'
                  ? 'bg-[#17191C] border-[#60A5FA] text-[#F4F3EF]'
                  : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
              }`}
            >
              {isId ? 'Plotter 3D WebGL (Kalkulus III)' : '3D WebGL Plotter (Calc III)'}
            </button>
            <button
              type="button"
              onClick={() => setLabMode('matrix_sandbox')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                labMode === 'matrix_sandbox'
                  ? 'bg-[#17191C] border-[#E8A838] text-[#F4F3EF]'
                  : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF]'
              }`}
            >
              {isId ? 'Sandbox Transformasi Matriks 2×2' : '2×2 Matrix Transform Sandbox'}
            </button>
          </div>

          {labMode === 'matrix_sandbox' ? (
            <MatrixVisualPanel
              spec={{
                kind: 'matrix_transform',
                title: isId
                  ? 'Eksplorasi Interaktif Transformasi Linear & Determinan 2×2'
                  : 'Interactive 2×2 Linear Transformation & Determinant Explorer',
                matrix: sandboxMatrix,
                determinant: determinant(sandboxMatrix),
              }}
              isAnswered={true}
              uiLang={uiLang}
              interactiveSandbox={true}
              onChangeSandboxMatrix={setSandboxMatrix}
            />
          ) : labMode === 'calculus_3d' ? (
            <>
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-4">
                <div className="prose-measure">
                  <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
                    {isId
                      ? 'Generator Kalkulus 3D WebGL (Permukaan, Benda Putar, Divergensi & Curl)'
                      : 'AI 3D WebGL Calculus Plotter (Surfaces, Solids, Divergence & Curl)'}
                  </h2>
                  <p className="text-xs text-[#94969C] mt-1 leading-relaxed">
                    {isId
                      ? 'Deskripsikan permukaan z=f(x,y), benda putar, kurva ruang r(t), atau medan vektor 3D F(x,y,z) — AI menyusun visualisasi 3D WebGL yang dapat diputar dan diedit langsung.'
                      : 'Describe any 3D surface, solid of revolution, space curve, or 3D vector field — AI builds an interactive WebGL scene you can orbit and inspect.'}
                  </p>
                </div>

                <form onSubmit={handleGenerateCalc3D} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={calc3DPrompt}
                    onChange={(e) => setCalc3DPrompt(e.target.value)}
                    placeholder={
                      isId
                        ? 'Contoh: Permukaan z = sin(x)*cos(y) dengan bidang singgung, atau medan vektor curl F = <-y, x, z>...'
                        : 'e.g., Surface z = sin(x)*cos(y) with tangent plane, or 3D curl field F = <-y, x, z>...'
                    }
                    className="flex-1 rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#60A5FA] px-4 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isCalc3DLoading || !calc3DPrompt.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0E0F11] text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isCalc3DLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Box className="w-4 h-4" />
                    )}
                    {isId ? 'Buat 3D AI' : 'Render 3D AI'}
                  </button>
                </form>

                {calc3DError && <p className="text-xs text-[#F87171]">{calc3DError}</p>}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-[#94969C]">
                    {isId ? 'Contoh 3D:' : '3D presets:'}
                  </span>
                  {PRESET_3D_LAB.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setLab3D(preset.spec)}
                      className="px-3 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors"
                    >
                      {isId ? preset.labelId : preset.labelEn}
                    </button>
                  ))}
                </div>
              </div>

              <Calculus3DVisualPanel
                spec={lab3D}
                uiLang={uiLang}
                isAnswered={true}
                editable
                onSpecChange={setLab3D}
              />
            </>
          ) : (
            <>
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-4">
                <div className="prose-measure">
                  <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
                    {isId
                      ? 'Generator Grafik Matematika, Kalkulus & Sains 2D'
                      : 'AI 2D Calculus & Scientific Graph Plotter'}
                  </h2>
                  <p className="text-xs text-[#94969C] mt-1 leading-relaxed">
                    {isId
                      ? 'Ketik fungsi, luas integral, jumlah Riemann, bidang arah (slope field), medan vektor 2D, kontur gradien, atau kurva polar — AI menyusun kode grafik interaktif yang dapat Anda edit & unduh SVG.'
                      : 'Describe any function, shaded integral, Riemann sum, slope field, 2D vector field, contour plot, or polar curve — AI writes live editable plotting code.'}
                  </p>
                </div>

                <form onSubmit={handleGenerateGraph} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={graphPrompt}
                    onChange={(e) => setGraphPrompt(e.target.value)}
                    placeholder={
                      isId
                        ? 'Contoh: Slope field dy/dx = x - y dengan titik awal (0,1), atau luas antara y=x^2 dan y=2x...'
                        : 'e.g., Slope field dy/dx = x - y with initial point (0,1), or area between y=x^2 and y=2x...'
                    }
                    className="flex-1 rounded-lg bg-[#0E0F11] border border-[#272A30] focus:border-[#E8A838] px-4 py-2.5 text-sm text-[#F4F3EF] placeholder:text-[#686B73] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isGraphLoading || !graphPrompt.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isGraphLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LineChart className="w-4 h-4" />
                    )}
                    {isId ? 'Buat Grafik AI' : 'Plot with AI'}
                  </button>
                </form>

                {graphError && <p className="text-xs text-[#F87171]">{graphError}</p>}

                {/* Quick Presets */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] text-[#94969C]">
                    {isId ? 'Contoh cepat:' : 'Quick presets:'}
                  </span>
                  {PRESET_GRAPHS.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setLabGraph(preset.spec)}
                      className="px-3 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors"
                    >
                      {isId ? preset.labelId : preset.labelEn}
                    </button>
                  ))}
                </div>
              </div>

              <ScientificGraphRenderer
                key={labGraph.title}
                spec={labGraph}
                uiLang={uiLang}
                editable
                onSpecChange={setLabGraph}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
};

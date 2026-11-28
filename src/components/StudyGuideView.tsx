import React, { useState } from 'react';
import {
  ApiKeySlot,
  MindMapNode,
  ScientificGraphSpec,
  SlotModelOverrides,
  StudySet,
  UiLanguage,
} from '../types';
import { GlossaryText } from './GlossaryText';
import { MindMapView } from './MindMapView';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { generateGraphFromPrompt } from '../services/coarenaService';
import {
  BookOpen,
  Check,
  Copy,
  LineChart,
  Loader2,
  Network,
  Sparkles,
} from 'lucide-react';

interface StudyGuideViewProps {
  studySet: StudySet;
  uiLang: UiLanguage;
  isGenerating: boolean;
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
        { expr: '2*x - 1', label: 'y = 2x - 1', color: '#C4A5E8' },
        { expr: '-0.5*x + 4', label: 'y = -0.5x + 4', color: '#38BDF8', dashed: true },
      ],
      series: [
        {
          label: 'Titik Koordinat',
          color: '#4ADE80',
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
      title: 'Grafik Fungsi f(x) = x^2 - 4x + 3 dan Turunannya f\'(x) = 2x - 4',
      caption: 'Titik balik minimum berada pada x = 2 di mana f\'(x) = 0.',
      xLabel: 'x',
      yLabel: 'y',
      xMin: -1,
      xMax: 5,
      yMin: -5,
      yMax: 8,
      functions: [
        { expr: 'x^2 - 4*x + 3', label: 'f(x) = x² - 4x + 3', color: '#C4A5E8' },
        { expr: '2*x - 4', label: "f'(x) = 2x - 4", color: '#4ADE80', dashed: true },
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
        { expr: 'x - (9.8 / 400) * x^2', label: 'Lintasan y(x)', color: '#38BDF8' },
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
          color: '#FBBF24',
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
];

export const StudyGuideView: React.FC<StudyGuideViewProps> = ({
  studySet,
  uiLang,
  isGenerating,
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
}) => {
  const [subTab, setSubTab] = useState<'guide' | 'mindmap' | 'graph_lab'>('guide');
  const [copied, setCopied] = useState(false);

  // AI Graph Lab state
  const [graphPrompt, setGraphPrompt] = useState('');
  const [isGraphLoading, setIsGraphLoading] = useState(false);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [labGraph, setLabGraph] = useState<ScientificGraphSpec>(PRESET_GRAPHS[0].spec);

  const isId = uiLang === 'id';
  const guide = studySet.studyGuide;

  const handleCopyMarkdown = async () => {
    if (!guide) return;
    const md = [
      `# ${studySet.title}`,
      '',
      guide.overview,
      '',
      ...guide.sections.flatMap((sec) => [
        `## ${sec.title}`,
        sec.summary,
        '',
        ...sec.keyPoints.map((p) => `- ${p}`),
        '',
      ]),
    ].join('\n');

    await navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleGenerateGraph = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!graphPrompt.trim() || isGraphLoading) return;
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
        onSlotsChange,
        onActiveSlotChange,
        onRotationNotice,
      });
      setLabGraph(spec);
    } catch (err) {
      setGraphError(err instanceof Error ? err.message : 'Gagal membuat grafik.');
    } finally {
      setIsGraphLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2E2252] pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">{studySet.title}</h1>
          <p className="text-xs text-slate-400 mt-1">
            {isId
              ? 'Panduan Belajar, Peta Konsep Interaktif & Lab Grafik Sains AI'
              : 'Study Guide, Interactive Mind Map & AI Scientific Graph Lab'}
          </p>
        </div>

        {/* Segmented Control */}
        <div className="flex items-center p-1 rounded-xl bg-[#140B2D] border border-[#2E2252]">
          <button
            type="button"
            onClick={() => setSubTab('guide')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'guide' ? 'bg-[#2C1E57] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            {isId ? 'Ringkasan' : 'Guide'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mindmap')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'mindmap' ? 'bg-[#2C1E57] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            {isId ? 'Peta Konsep' : 'Mind Map'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('graph_lab')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'graph_lab' ? 'bg-[#2C1E57] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <LineChart className="w-3.5 h-3.5" />
            {isId ? 'Lab Grafik AI' : 'AI Graph Lab'}
          </button>
        </div>
      </div>

      {/* TAB 1: RINGKASAN STUDY GUIDE */}
      {subTab === 'guide' && (
        <div className="space-y-6">
          <div className="flex items-center justify-end gap-2.5">
            {guide && (
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1B1238] hover:bg-[#271B4D] border border-[#2E2252] text-xs font-medium text-slate-100 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? (isId ? 'Tersalin' : 'Copied') : 'Copy Markdown'}
              </button>
            )}
            <button
              type="button"
              disabled={isGenerating}
              onClick={onGenerateStudyGuide}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {isGenerating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {guide
                ? isId
                  ? 'Perbarui dengan AI'
                  : 'Regenerate with AI'
                : isId
                ? 'Buat Study Guide AI'
                : 'Generate AI Study Guide'}
            </button>
          </div>

          {!guide ? (
            <div className="rounded-2xl bg-[#181032] border border-[#2E2252] p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#24164A] border border-[#3B2B6E] flex items-center justify-center text-[#C4A5E8] mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-display font-semibold text-white">
                {isId ? 'Study Guide Belum Dibuat' : 'No Study Guide Yet'}
              </h3>
              <p className="text-sm text-slate-300 max-w-lg mx-auto">
                {isId
                  ? 'Ringkas seluruh materi atau topik Anda menjadi catatan terstruktur, poin kunci, dan glosarium istilah secara otomatis menggunakan Coarena AI.'
                  : 'Summarize your materials or topic prompt into structured sections, bullet points, and interactive glossary definitions using Coarena AI.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="rounded-2xl bg-[#181032] border border-[#2E2252] p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-display font-semibold text-[#C4A5E8]">
                    {isId ? 'Ringkasan Eksekutif' : 'Executive Overview'}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    {guide.isLocalFallback && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40">
                        {isId ? 'Mode Cadangan Lokal' : 'Local Fallback'}
                      </span>
                    )}
                    {guide.architectSlot && (
                      <span className="px-2 py-0.5 rounded bg-[#231747] text-[#D8C5F3] border border-[#3B2B6E]">
                        {isId
                          ? `Agen Arsitek: Slot ${guide.architectSlot}`
                          : `Architect: Slot ${guide.architectSlot}`}
                      </span>
                    )}
                    {guide.checklist && guide.checklist.length > 0 && (
                      <span className="px-2 py-0.5 rounded bg-[#152B2B] text-[#4ADE80] border border-[#4ADE80]/35">
                        {guide.checklist.length}{' '}
                        {isId ? 'Topik Checklist Acuan Smart Study' : 'Checklist Topics'}
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-[15px] text-slate-100 leading-relaxed">{guide.overview}</p>
              </div>

              <div className="space-y-4">
                {guide.sections.map((section, sIdx) => (
                  <section
                    key={sIdx}
                    className="rounded-2xl bg-[#150D2D] border border-[#2E2252] p-6 space-y-3"
                  >
                    <h3 className="text-lg font-display font-semibold text-white">
                      {String(sIdx + 1).padStart(2, '0')}. {section.title}
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      <GlossaryText text={section.summary} terms={section.glossary} />
                    </p>
                    <ul className="space-y-2 pt-1 list-disc pl-5 text-sm text-slate-200 leading-relaxed">
                      {section.keyPoints.map((pt, pIdx) => (
                        <li key={pIdx}>
                          <GlossaryText text={pt} terms={section.glossary} />
                        </li>
                      ))}
                    </ul>
                    {section.visualGraph && (
                      <div className="pt-2">
                        <ScientificGraphRenderer spec={section.visualGraph} uiLang={uiLang} />
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PETA KONSEP INTERAKTIF */}
      {subTab === 'mindmap' && (
        <MindMapView
          mindMap={studySet.mindMap}
          uiLang={uiLang}
          isGenerating={isGeneratingMindMap}
          onGenerateMindMap={onGenerateMindMap}
          onDrillConcept={onDrillMindMapNode}
        />
      )}

      {/* TAB 3: LAB GRAFIK SAINS AI */}
      {subTab === 'graph_lab' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#181032] border border-[#2E2252] p-5 space-y-4">
            <div>
              <h2 className="text-base font-display font-semibold text-white">
                {isId
                  ? 'Generator Grafik Matematika, Fisika, Kimia & Biologi'
                  : 'AI Scientific Graph & Function Plotter'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {isId
                  ? 'Ketik persamaan atau fenomena sains yang ingin divisualisasikan — AI menyusun kode grafik interaktif yang dapat Anda inspeksi, edit langsung, dan unduh sebagai SVG.'
                  : 'Describe any math function or scientific curve — AI writes live editable plotting code rendered cleanly as interactive SVG.'}
              </p>
            </div>

            <form onSubmit={handleGenerateGraph} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={graphPrompt}
                onChange={(e) => setGraphPrompt(e.target.value)}
                placeholder={
                  isId
                    ? 'Contoh: Diagram Kartesius garis y = 2x - 3 dan titik A(-4,5), atau gelombang teredam y = exp(-0.2*x)*sin(3*x)...'
                    : 'e.g., Cartesian plane for y = 2x - 3 with point A(-4,5), or damped wave y = exp(-0.2*x)*sin(3*x)...'
                }
                className="flex-1 rounded-xl bg-[#0D061F] border border-[#2E2252] focus:border-[#C4A5E8] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isGraphLoading || !graphPrompt.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isGraphLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {isId ? 'Buat Grafik AI' : 'Plot with AI'}
              </button>
            </form>

            {graphError && (
              <p className="text-xs text-[#FCA5A5]">{graphError}</p>
            )}

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] text-slate-400">
                {isId ? 'Contoh cepat:' : 'Quick presets:'}
              </span>
              {PRESET_GRAPHS.map((preset, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setLabGraph(preset.spec)}
                  className="px-3 py-1 rounded-lg bg-[#231847] hover:bg-[#2F215E] border border-[#38296B] text-[11px] text-slate-200 transition-colors"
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
        </div>
      )}
    </div>
  );
};

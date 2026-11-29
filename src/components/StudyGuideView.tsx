import React, { useState } from 'react';
import {
  ApiKeySlot,
  FeynmanSession,
  GroundingRequest,
  MindMapNode,
  ScientificGraphSpec,
  SlotModelOverrides,
  StudySet,
  UiLanguage,
} from '../types';
import { GlossaryText } from './GlossaryText';
import { RichStudyText } from './RichStudyText';
import { MindMapView } from './MindMapView';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { FeynmanCoachPanel } from './FeynmanCoachPanel';
import { generateGraphFromPrompt } from '../services/coarenaService';
import {
  BookOpen,
  BookOpenCheck,
  Check,
  Copy,
  FileSearch,
  GraduationCap,
  LineChart,
  Loader2,
  Network,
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
  onSaveFeynmanSession?: (sessionKey: string, session: FeynmanSession) => void;
  onOpenGrounding?: (req: GroundingRequest) => void;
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
      title: 'Grafik Fungsi f(x) = x^2 - 4x + 3 dan Turunannya f\'(x) = 2x - 4',
      caption: 'Titik balik minimum berada pada x = 2 di mana f\'(x) = 0.',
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
  onSaveFeynmanSession,
  onOpenGrounding,
}) => {
  const [subTab, setSubTab] = useState<'guide' | 'mindmap' | 'graph_lab'>('guide');
  const [copied, setCopied] = useState(false);
  const [openFeynmanBySection, setOpenFeynmanBySection] = useState<Record<number, boolean>>({});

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
    <div className="max-w-5xl mx-auto px-6 py-10 space-y-8">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#272A30] pb-5">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-[#F4F3EF]">
            {studySet.title}
          </h1>
          <p className="text-xs text-[#94969C] mt-1">
            {isId
              ? 'Panduan Belajar, Peta Konsep Interaktif & Lab Grafik Sains AI'
              : 'Study Guide, Interactive Mind Map & AI Scientific Graph Lab'}
          </p>
        </div>

        {/* Segmented Control */}
        <div className="flex items-center p-1 rounded-lg bg-[#0E0F11] border border-[#272A30]">
          <button
            type="button"
            onClick={() => setSubTab('guide')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'guide'
                ? 'bg-[#17191C] text-[#F4F3EF] border border-[#343840]'
                : 'text-[#94969C] hover:text-[#F4F3EF]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#E8A838]" />
            {isId ? 'Ringkasan' : 'Guide'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mindmap')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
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
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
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

      {/* TAB 1: RINGKASAN STUDY GUIDE */}
      {subTab === 'guide' && (
        <div className="space-y-6">
          <div className="flex items-center justify-end gap-2.5">
            {guide && (
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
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
                  ? 'Perbarui dengan AI'
                  : 'Regenerate with AI'
                : isId
                ? 'Buat Study Guide AI'
                : 'Generate AI Study Guide'}
            </button>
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
                  ? 'Ringkas seluruh materi atau topik Anda menjadi catatan terstruktur, poin kunci, dan glosarium istilah secara otomatis menggunakan Coarena AI.'
                  : 'Summarize your materials or topic prompt into structured sections, bullet points, and interactive glossary definitions using Coarena AI.'}
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Executive Overview */}
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-display font-semibold text-[#E8A838]">
                    {isId ? 'Ringkasan Eksekutif' : 'Executive Overview'}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-[#94969C]">
                    {guide.isLocalFallback && (
                      <span className="text-[#FBBF24]">
                        {isId ? 'Cadangan Lokal' : 'Local Fallback'}
                      </span>
                    )}
                    {guide.architectSlot && (
                      <>
                        {guide.isLocalFallback && <span aria-hidden="true">·</span>}
                        <span>
                          {isId
                            ? `Arsitek: Slot ${guide.architectSlot}`
                            : `Architect: Slot ${guide.architectSlot}`}
                        </span>
                      </>
                    )}
                    {guide.checklist && guide.checklist.length > 0 && (
                      <>
                        {(guide.isLocalFallback || guide.architectSlot) && (
                          <span aria-hidden="true">·</span>
                        )}
                        <span className="text-[#34D399]">
                          {guide.checklist.length}{' '}
                          {isId ? 'Topik Checklist' : 'Checklist Topics'}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <RichStudyText
                  text={guide.overview}
                  className="text-[15px] text-[#D4D3CE] prose-measure"
                />
              </div>

              {/* Hairline-divided Guide Sections */}
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] divide-y divide-[#272A30]">
                {guide.sections.map((section, sIdx) => {
                  const feynmanOpen = Boolean(openFeynmanBySection[sIdx]);
                  const sectionKey = `guide-sec-${sIdx}-${section.title.slice(0, 32)}`;
                  return (
                    <section key={sIdx} className="p-6 space-y-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <h3 className="text-lg font-display font-semibold text-[#F4F3EF]">
                          <span className="font-mono text-[#E8A838] mr-2">
                            {String(sIdx + 1).padStart(2, '0')}.
                          </span>
                          <RichStudyText text={section.title} inlineOnly />
                        </h3>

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
                                  keywords: [section.title, ...section.keyPoints.slice(0, 2)],
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] hover:border-[#E8A838]/60 text-[11px] font-medium text-[#E8A838] transition-colors"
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
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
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

                      <div className="text-sm text-[#D4D3CE] prose-measure">
                        <GlossaryText text={section.summary} terms={section.glossary} />
                      </div>
                      <ul className="space-y-2.5 pt-1 list-disc pl-5 text-sm text-[#D4D3CE] leading-relaxed prose-measure">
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

                      {feynmanOpen && onSaveFeynmanSession && (
                        <div className="pt-3">
                          <FeynmanCoachPanel
                            studySet={studySet}
                            sessionKey={sectionKey}
                            topicTitle={section.title}
                            conceptContext={`${section.summary}\n${section.keyPoints.join('\n')}`}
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
          uiLang={uiLang}
          isGenerating={isGeneratingMindMap}
          onGenerateMindMap={onGenerateMindMap}
          onDrillConcept={onDrillMindMapNode}
        />
      )}

      {/* TAB 3: LAB GRAFIK SAINS AI */}
      {subTab === 'graph_lab' && (
        <div className="space-y-6">
          <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-4">
            <div className="prose-measure">
              <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
                {isId
                  ? 'Generator Grafik Matematika, Fisika, Kimia & Biologi'
                  : 'AI Scientific Graph & Function Plotter'}
              </h2>
              <p className="text-xs text-[#94969C] mt-1 leading-relaxed">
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

            {graphError && (
              <p className="text-xs text-[#F87171]">{graphError}</p>
            )}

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
        </div>
      )}
    </div>
  );
};

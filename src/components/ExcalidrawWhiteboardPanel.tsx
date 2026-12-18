import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Excalidraw, convertToExcalidrawElements } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import {
  ResearchDiagramEdge,
  ResearchDiagramNode,
  ResearchSource,
  UiLanguage,
} from '../types';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { Calculus3DVisualPanel } from './Calculus3DVisualPanel';
import { ResearchProseRenderer } from './ResearchProseRenderer';
import { toSafeHttpUrl } from '../utils/safeUrl';
import {
  BookOpen,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Maximize2,
  RotateCcw,
  Video,
} from 'lucide-react';

interface ExcalidrawWhiteboardPanelProps {
  projectTitle: string;
  nodes: ResearchDiagramNode[];
  edges: ResearchDiagramEdge[];
  sources: ResearchSource[];
  savedElementsJson?: string;
  uiLang: UiLanguage;
  onPersistElements?: (elementsJson: string) => void;
  onInspectSource?: (sourceId: string) => void;
}

const CATEGORY_STYLE: Record<
  ResearchDiagramNode['category'],
  { bg: string; stroke: string; labelId: string; labelEn: string }
> = {
  thesis: {
    bg: '#1E2025',
    stroke: '#E8A838',
    labelId: 'Tesis / Fokus',
    labelEn: 'Thesis / Core',
  },
  evidence: {
    bg: '#17191C',
    stroke: '#D4D3CE',
    labelId: 'Bukti Empiris',
    labelEn: 'Evidence',
  },
  mechanism: {
    bg: '#101D2C',
    stroke: '#60A5FA',
    labelId: 'Mekanisme',
    labelEn: 'Mechanism',
  },
  comparison: {
    bg: '#241D0F',
    stroke: '#FBBF24',
    labelId: 'Komparasi',
    labelEn: 'Comparison',
  },
  data: {
    bg: '#0F211B',
    stroke: '#34D399',
    labelId: 'Data Kuantitatif',
    labelEn: 'Quantitative Data',
  },
  conclusion: {
    bg: '#1E2025',
    stroke: '#F0B954',
    labelId: 'Sintesis Akhir',
    labelEn: 'Synthesis',
  },
  open_question: {
    bg: '#261214',
    stroke: '#F87171',
    labelId: 'Pertanyaan Terbuka',
    labelEn: 'Open Question',
  },
};

function wrapLabelText(text: string, maxCharsPerLine = 28): string {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.join('\n');
}

function buildExcalidrawSceneFromNodes(
  nodes: ResearchDiagramNode[],
  edges: ResearchDiagramEdge[]
): OrderedExcalidrawElement[] {
  if (nodes.length === 0) return [];

  const stages = new Map<number, ResearchDiagramNode[]>();
  for (const n of nodes) {
    const st = typeof n.stage === 'number' ? Math.max(0, Math.min(3, n.stage)) : 0;
    const list = stages.get(st) || [];
    list.push(n);
    stages.set(st, list);
  }

  const sortedStageKeys = [...stages.keys()].sort((a, b) => a - b);
  const coords = new Map<string, { x: number; y: number; w: number; h: number }>();

  const cardW = 248;
  const cardH = 136;
  const colGap = 110;
  const rowGap = 46;

  sortedStageKeys.forEach((stageKey, colIdx) => {
    const list = stages.get(stageKey) || [];
    const totalColHeight = list.length * cardH + Math.max(0, list.length - 1) * rowGap;
    const startY = Math.max(60, 260 - totalColHeight / 2);
    list.forEach((node, rowIdx) => {
      coords.set(node.id, {
        x: 60 + colIdx * (cardW + colGap),
        y: startY + rowIdx * (cardH + rowGap),
        w: cardW,
        h: cardH,
      });
    });
  });

  const skeletons: ExcalidrawElementSkeleton[] = [];

  for (const node of nodes) {
    const box = coords.get(node.id) || { x: 60, y: 60, w: cardW, h: cardH };
    const style = CATEGORY_STYLE[node.category] || CATEGORY_STYLE.evidence;
    const citeTag = node.citationIds.length > 0 ? `[${node.citationIds.join(', ')}]` : '';
    const titleLines = wrapLabelText(node.title, 26);
    const summaryLines = node.summary ? wrapLabelText(node.summary.slice(0, 88), 30) : '';
    const labelText = [titleLines, summaryLines, citeTag].filter(Boolean).join('\n');

    skeletons.push({
      type: 'rectangle',
      id: `node_${node.id}`,
      x: box.x,
      y: box.y,
      width: box.w,
      height: box.h,
      backgroundColor: style.bg,
      strokeColor: style.stroke,
      fillStyle: 'solid',
      strokeWidth: 2,
      roughness: 1,
      roundness: { type: 3 },
      label: {
        text: labelText,
        fontSize: 13,
        strokeColor: '#F8FAFC',
        textAlign: 'center',
        verticalAlign: 'middle',
      },
    });
  }

  edges.forEach((edge, idx) => {
    const fromBox = coords.get(edge.from);
    const toBox = coords.get(edge.to);
    if (!fromBox || !toBox) return;

    const startX = fromBox.x + fromBox.w;
    const startY = fromBox.y + fromBox.h / 2;
    const dx = toBox.x - startX;
    const dy = toBox.y + toBox.h / 2 - startY;

    skeletons.push({
      type: 'arrow',
      id: `edge_${idx}_${edge.from}_${edge.to}`,
      x: startX,
      y: startY,
      width: Math.abs(dx) || 80,
      height: Math.abs(dy) || 10,
      strokeColor: '#686B73',
      strokeWidth: 1.5,
      roughness: 1,
      start: { id: `node_${edge.from}`, type: 'rectangle' },
      end: { id: `node_${edge.to}`, type: 'rectangle' },
      ...(edge.label
        ? {
            label: {
              text: edge.label,
              fontSize: 11,
              strokeColor: '#D4D3CE',
            },
          }
        : {}),
    });
  });

  return convertToExcalidrawElements(skeletons, { regenerateIds: false });
}

function sourceIcon(type: ResearchSource['sourceType']) {
  switch (type) {
    case 'youtube':
      return <Video className="w-3.5 h-3.5 text-[#F87171] shrink-0" />;
    case 'arxiv':
    case 'pdf':
      return <FileText className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />;
    case 'wikipedia':
      return <BookOpen className="w-3.5 h-3.5 text-[#34D399] shrink-0" />;
    default:
      return <Globe className="w-3.5 h-3.5 text-[#E8A838] shrink-0" />;
  }
}

const EXCALIDRAW_UI_OPTIONS = {
  canvasActions: {
    changeViewBackgroundColor: true,
    clearCanvas: false,
    loadScene: true,
    export: { saveFileToDisk: true },
    saveAsImage: true,
    toggleTheme: true,
  },
};

export const ExcalidrawWhiteboardPanel: React.FC<ExcalidrawWhiteboardPanelProps> = ({
  projectTitle,
  nodes,
  edges,
  sources,
  savedElementsJson,
  uiLang,
  onPersistElements,
  onInspectSource,
}) => {
  const isId = uiLang === 'id';
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const hasCenteredRef = useRef(false);
  const persistTimerRef = useRef<number | null>(null);
  const lastPersistedJsonRef = useRef<string>(savedElementsJson || '');
  const onPersistRef = useRef(onPersistElements);
  onPersistRef.current = onPersistElements;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    nodes[0]?.id ?? null
  );
  const selectedNodeIdRef = useRef(selectedNodeId);
  selectedNodeIdRef.current = selectedNodeId;
  const [highlightedSourceIds, setHighlightedSourceIds] = useState<string[]>([]);

  const sourcesMap = useMemo(() => {
    const map = new Map<string, ResearchSource>();
    sources.forEach((s) => map.set(s.id.toUpperCase(), s));
    return map;
  }, [sources]);

  // Freeze initialData once per mounted Excalidraw instance to avoid re-initialization loops
  const initialData = useMemo(() => {
    let elements: OrderedExcalidrawElement[] | null = null;
    if (savedElementsJson) {
      try {
        const parsed = JSON.parse(savedElementsJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          elements = parsed as OrderedExcalidrawElement[];
        }
      } catch {
        // Fallback to generated scene
      }
    }
    if (!elements) {
      elements = buildExcalidrawSceneFromNodes(nodes, edges);
    }
    return {
      elements,
      appState: {
        viewBackgroundColor: '#0E0F11',
        theme: 'dark' as const,
        gridSize: undefined,
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep selectedNodeId aligned when nodes array updates
  useEffect(() => {
    if (nodes.length > 0 && (!selectedNodeId || !nodes.some((n) => n.id === selectedNodeId))) {
      setSelectedNodeId(nodes[0].id);
    }
  }, [nodes, selectedNodeId]);

  const handleExcalidrawAPI = useCallback((api: ExcalidrawImperativeAPI) => {
    if (apiRef.current === api) return;
    apiRef.current = api;
    if (!hasCenteredRef.current) {
      hasCenteredRef.current = true;
      window.setTimeout(() => {
        if (!apiRef.current) return;
        const els = apiRef.current.getSceneElements();
        if (els.length > 0) {
          apiRef.current.scrollToContent(els, { fitToContent: true });
        }
      }, 150);
    }
  }, []);

  const handleSceneChange = useCallback(
    (elements: readonly OrderedExcalidrawElement[], appState: AppState) => {
      const selectedMap = appState.selectedElementIds || {};
      const selectedKeys = Object.keys(selectedMap).filter((k) => selectedMap[k]);

      if (selectedKeys.length > 0) {
        const firstId = selectedKeys[0];
        const el = elements.find((item) => item.id === firstId);
        const resolvedId =
          el && 'containerId' in el && typeof el.containerId === 'string' && el.containerId
            ? el.containerId
            : firstId;

        if (resolvedId.startsWith('node_')) {
          const nodeId = resolvedId.slice(5);
          if (
            nodeId !== selectedNodeIdRef.current &&
            nodesRef.current.some((n) => n.id === nodeId)
          ) {
            setSelectedNodeId(nodeId);
            setHighlightedSourceIds((prev) => (prev.length > 0 ? [] : prev));
          }
        }
      }

      if (onPersistRef.current) {
        if (persistTimerRef.current) {
          window.clearTimeout(persistTimerRef.current);
        }
        persistTimerRef.current = window.setTimeout(() => {
          try {
            const serialized = JSON.stringify(elements);
            if (serialized !== lastPersistedJsonRef.current) {
              lastPersistedJsonRef.current = serialized;
              onPersistRef.current?.(serialized);
            }
          } catch {
            // ignore serialization failure
          }
        }, 800);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (persistTimerRef.current) {
        window.clearTimeout(persistTimerRef.current);
      }
    };
  }, []);

  const handleResetLayout = () => {
    const fresh = buildExcalidrawSceneFromNodes(nodes, edges);
    if (apiRef.current) {
      apiRef.current.updateScene({ elements: fresh });
      apiRef.current.scrollToContent(fresh, { fitToContent: true, animate: true });
    }
    if (onPersistElements) {
      onPersistElements(JSON.stringify(fresh));
    }
  };

  const handleFitCanvas = () => {
    if (!apiRef.current) return;
    const els = apiRef.current.getSceneElements();
    if (els.length > 0) {
      apiRef.current.scrollToContent(els, { fitToContent: true, animate: true });
    }
  };

  const handleFocusNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setHighlightedSourceIds([]);
    if (!apiRef.current) return;
    const els = apiRef.current.getSceneElements();
    const target = els.find((e) => e.id === `node_${nodeId}`);
    if (target) {
      apiRef.current.updateScene({
        appState: {
          selectedElementIds: { [target.id]: true },
        },
      });
      apiRef.current.scrollToContent([target], { fitToContent: false, animate: true });
    }
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || nodes[0] || null;
  const selectedNodeSources = useMemo(() => {
    if (!selectedNode) return [];
    return selectedNode.citationIds
      .map((cid) => sourcesMap.get(cid.toUpperCase()))
      .filter((s): s is ResearchSource => Boolean(s));
  }, [selectedNode, sourcesMap]);

  return (
    <div className="space-y-4">
      {/* Whiteboard Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#17191C] border border-[#272A30] px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Layers className="w-4 h-4 text-[#E8A838] shrink-0" />
          <span className="text-xs font-medium text-[#F4F3EF] truncate">
            {isId
              ? 'Papan Diagram Excalidraw Interaktif — Klik kotak temuan untuk membuka pembahasan & rujukan'
              : 'Interactive Excalidraw Whiteboard — Click any node to open detailed discussion & citations'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleFitCanvas}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#D4D3CE] transition-colors whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            {isId ? 'Pusatkan' : 'Fit View'}
          </button>
          <button
            type="button"
            onClick={handleResetLayout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-xs font-medium text-[#E8A838] transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isId ? 'Reset Tata Letak' : 'Reset Layout'}
          </button>
        </div>
      </div>

      {/* Quick Node Navigation Rail */}
      {nodes.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {nodes.map((node, idx) => {
            const active = selectedNode?.id === node.id;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => handleFocusNode(node.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                    : 'bg-[#17191C] border-[#272A30] text-[#94969C] hover:text-[#F4F3EF] hover:border-[#343840]'
                }`}
              >
                <span className="font-mono text-[#E8A838] mr-1.5">#{idx + 1}</span>
                {node.title}
              </button>
            );
          })}
        </div>
      )}

      {/* Split Canvas + Clickable Node Discussion & Citation Drawer */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left: Real Excalidraw Canvas */}
        <div className="xl:col-span-8 h-[600px] rounded-xl overflow-hidden border border-[#272A30] bg-[#0E0F11] relative">
          <Excalidraw
            excalidrawAPI={handleExcalidrawAPI}
            initialData={initialData}
            onChange={handleSceneChange}
            theme="dark"
            name={projectTitle}
            UIOptions={EXCALIDRAW_UI_OPTIONS}
          />
        </div>

        {/* Right: Descriptive Node Discussion + Clickable Citation Inspector */}
        <div className="xl:col-span-4 rounded-xl bg-[#17191C] border border-[#272A30] flex flex-col max-h-[600px] overflow-hidden">
          {selectedNode ? (
            <>
              <div className="px-5 py-4 border-b border-[#272A30] bg-[#0B0C0E]">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#E8A838] mb-1">
                  <span>
                    Stage {selectedNode.stage + 1} ·{' '}
                    {isId
                      ? CATEGORY_STYLE[selectedNode.category]?.labelId
                      : CATEGORY_STYLE[selectedNode.category]?.labelEn}
                  </span>
                  <span className="tabular-nums text-[#94969C]">
                    {selectedNode.citationIds.length} {isId ? 'rujukan' : 'citations'}
                  </span>
                </div>
                <h3 className="text-base font-display font-bold text-[#F4F3EF] leading-snug">
                  {selectedNode.title}
                </h3>
                {selectedNode.summary && (
                  <p className="text-xs text-[#94969C] mt-1.5 leading-relaxed">
                    {selectedNode.summary}
                  </p>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Full Descriptive Discussion */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E8A838]">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{isId ? 'Pembahasan Deskriptif' : 'Descriptive Analysis'}</span>
                  </div>
                  <ResearchProseRenderer
                    text={selectedNode.detailedAnalysis}
                    sourcesMap={sourcesMap}
                    activeCitationIds={highlightedSourceIds}
                    onSelectCitations={(ids) => {
                      setHighlightedSourceIds(ids);
                      if (ids[0]) onInspectSource?.(ids[0]);
                    }}
                  />
                </div>

                {/* Optional Scientific Graph attached to this node */}
                {selectedNode.visualGraph && (
                  <div>
                    <ScientificGraphRenderer
                      spec={selectedNode.visualGraph}
                      uiLang={uiLang}
                    />
                  </div>
                )}

                {selectedNode.calculus3D && (
                  <div>
                    <Calculus3DVisualPanel
                      spec={selectedNode.calculus3D}
                      uiLang={uiLang}
                    />
                  </div>
                )}

                {/* Verifiable Cited Sources for this node */}
                <div className="space-y-2.5 pt-3 border-t border-[#272A30]">
                  <h4 className="text-xs font-semibold text-[#94969C]">
                    {isId ? 'Rujukan Terverifikasi' : 'Verified Citations'}
                  </h4>
                  {selectedNodeSources.length === 0 ? (
                    <p className="text-xs text-[#94969C]">
                      {isId
                        ? 'Tidak ada ID rujukan khusus pada node ini. Lihat tab Sumber untuk daftar lengkap.'
                        : 'No specific citation IDs attached to this node.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[#272A30]">
                      {selectedNodeSources.map((src) => {
                        const isFocused = highlightedSourceIds.includes(src.id);
                        return (
                          <div
                            key={src.id}
                            className={`py-3 first:pt-1 last:pb-1 transition-colors ${
                              isFocused
                                ? 'bg-[#E8A838]/10 px-2.5 rounded-lg border border-[#E8A838]/40'
                                : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {sourceIcon(src.sourceType)}
                                <span className="font-mono text-[11px] font-bold text-[#E8A838] shrink-0">
                                  [{src.id}]
                                </span>
                                <span className="text-xs font-semibold text-[#F4F3EF] truncate">
                                  {src.title}
                                </span>
                              </div>
                              {(() => {
                                const safeUrl = toSafeHttpUrl(src.url);
                                return safeUrl ? (
                                  <a
                                    href={safeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] text-[#E8A838] hover:text-[#F0B954] shrink-0"
                                    title={safeUrl}
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                ) : null;
                              })()}
                            </div>
                            <p className="text-[11px] text-[#94969C] mt-1">
                              {src.authorOrChannel || src.sourceType}
                              {src.publishedAt ? ` · ${src.publishedAt}` : ''}
                            </p>
                            <p className="text-xs text-[#D4D3CE] mt-1.5 line-clamp-4 leading-relaxed">
                              {src.excerpt}
                            </p>
                            {(() => {
                              const safeUrl = toSafeHttpUrl(src.url);
                              return safeUrl ? (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-mono text-[#E8A838] hover:underline truncate max-w-full"
                                >
                                  {safeUrl}
                                </a>
                              ) : null;
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="p-6 text-center text-xs text-[#94969C] my-auto">
              {isId
                ? 'Pilih salah satu kotak temuan pada papan Excalidraw untuk melihat pembahasan mendalam dan rujukan sumbernya.'
                : 'Select a node on the Excalidraw board to inspect its detailed discussion and citations.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { MindMapData, MindMapNode, UiLanguage } from '../types';
import { ArrowRight, Loader2, Network, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

interface MindMapViewProps {
  mindMap: MindMapData | null;
  uiLang: UiLanguage;
  isGenerating: boolean;
  onGenerateMindMap: () => Promise<void>;
  onDrillConcept: (node: MindMapNode) => void;
}

export const MindMapView: React.FC<MindMapViewProps> = ({
  mindMap,
  uiLang,
  isGenerating,
  onGenerateMindMap,
  onDrillConcept,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const isId = uiLang === 'id';

  const layout = useMemo(() => {
    if (!mindMap || mindMap.nodes.length === 0) return null;

    const stageMap = new Map<string, number>();
    const hasExplicitStages = mindMap.nodes.every((n) => typeof n.stage === 'number');

    if (hasExplicitStages) {
      mindMap.nodes.forEach((n) => stageMap.set(n.id, n.stage ?? 0));
    } else {
      const queue: Array<{ id: string; depth: number }> = [
        { id: mindMap.rootId || mindMap.nodes[0].id, depth: 0 },
      ];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (stageMap.has(cur.id)) continue;
        stageMap.set(cur.id, cur.depth);
        mindMap.edges
          .filter((e) => e.from === cur.id)
          .forEach((e) => queue.push({ id: e.to, depth: cur.depth + 1 }));
      }
      mindMap.nodes.forEach((n) => {
        if (!stageMap.has(n.id)) stageMap.set(n.id, 1);
      });
    }

    const columns = new Map<number, MindMapNode[]>();
    mindMap.nodes.forEach((n) => {
      const st = stageMap.get(n.id) ?? 0;
      const list = columns.get(st) ?? [];
      list.push(n);
      columns.set(st, list);
    });

    const sortedStages = Array.from(columns.keys()).sort((a, b) => a - b);
    const nodeW = 205;
    const nodeH = 74;
    const colGap = 95;
    const rowGap = 36;
    const padX = 36;
    const padY = 36;

    const maxRows = Math.max(...Array.from(columns.values()).map((l) => l.length), 1);
    const canvasH = Math.max(320, padY * 2 + maxRows * nodeH + (maxRows - 1) * rowGap);
    const canvasW = Math.max(
      720,
      padX * 2 + sortedStages.length * nodeW + Math.max(0, sortedStages.length - 1) * colGap
    );

    const positions = new Map<string, { x: number; y: number; w: number; h: number }>();

    sortedStages.forEach((stageNum, colIdx) => {
      const list = columns.get(stageNum) ?? [];
      const colTotalH = list.length * nodeH + (list.length - 1) * rowGap;
      const startY = (canvasH - colTotalH) / 2;
      const x = padX + colIdx * (nodeW + colGap);

      list.forEach((node, rowIdx) => {
        const y = startY + rowIdx * (nodeH + rowGap);
        positions.set(node.id, { x, y, w: nodeW, h: nodeH });
      });
    });

    return { canvasW, canvasH, positions };
  }, [mindMap]);

  const selectedNode =
    mindMap?.nodes.find((n) => n.id === selectedNodeId) ?? mindMap?.nodes[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
            {mindMap?.title || (isId ? 'Peta Konsep & Diagram Alur Interaktif' : 'Interactive Concept Mind Map')}
          </h2>
          <p className="text-xs text-[#94969C]">
            {isId
              ? 'Klik simpul konsep untuk melihat penjelasan dan membuat soal latihan terarah.'
              : 'Click any concept node to inspect details and launch targeted questions.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {mindMap && (
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#17191C] border border-[#272A30] px-2 py-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                className="p-1 text-[#94969C] hover:text-[#F4F3EF]"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono tabular-nums text-[#D4D3CE] px-1">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
                className="p-1 text-[#94969C] hover:text-[#F4F3EF]"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="p-1 text-[#94969C] hover:text-[#F4F3EF]"
                aria-label="Reset zoom"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={isGenerating}
            onClick={onGenerateMindMap}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Network className="w-3.5 h-3.5" />
            )}
            {mindMap
              ? isId
                ? 'Perbarui Peta Konsep'
                : 'Regenerate Map'
              : isId
              ? 'Buat Peta Konsep AI'
              : 'Generate AI Mind Map'}
          </button>
        </div>
      </div>

      {!mindMap || !layout ? (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-[#0E0F11] border border-[#272A30] flex items-center justify-center text-[#E8A838] mx-auto">
            <Network className="w-5 h-5" />
          </div>
          <h3 className="text-lg font-display font-semibold text-[#F4F3EF]">
            {isId ? 'Peta Konsep Belum Dibuat' : 'No Concept Map Yet'}
          </h3>
          <p className="text-sm text-[#94969C] prose-measure mx-auto leading-relaxed">
            {isId
              ? 'Ubah materi atau catatan PDF panjang menjadi diagram alur visual antar-konsep agar alur materi langsung terlihat jelas.'
              : 'Transform long notes or PDFs into an interactive concept flow diagram.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Scrollable Interactive Flowchart Stage */}
          <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] overflow-auto p-3 max-h-[460px]">
            <div
              style={{
                width: layout.canvasW * zoom,
                height: layout.canvasH * zoom,
              }}
              className="relative"
            >
              <div
                style={{
                  width: layout.canvasW,
                  height: layout.canvasH,
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top left',
                }}
                className="relative"
              >
                {/* SVG Edges Layer */}
                <svg
                  width={layout.canvasW}
                  height={layout.canvasH}
                  className="absolute inset-0 pointer-events-none"
                >
                  <defs>
                    <marker
                      id="mm-arrow"
                      markerWidth="8"
                      markerHeight="8"
                      refX="6"
                      refY="3.5"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3.5, 0 7" fill="#E8A838" />
                    </marker>
                  </defs>

                  {mindMap.edges.map((edge, idx) => {
                    const fromPos = layout.positions.get(edge.from);
                    const toPos = layout.positions.get(edge.to);
                    if (!fromPos || !toPos) return null;

                    const x1 = fromPos.x + fromPos.w;
                    const y1 = fromPos.y + fromPos.h / 2;
                    const x2 = toPos.x - 4;
                    const y2 = toPos.y + toPos.h / 2;
                    const cx1 = x1 + (x2 - x1) * 0.48;
                    const cx2 = x2 - (x2 - x1) * 0.48;

                    const midX = (x1 + x2) / 2;
                    const midY = (y1 + y2) / 2;

                    return (
                      <g key={`edge-${idx}`}>
                        <path
                          d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                          fill="none"
                          stroke="#3E424B"
                          strokeWidth="2"
                          markerEnd="url(#mm-arrow)"
                        />
                        {edge.label && (
                          <text
                            x={midX}
                            y={midY - 6}
                            textAnchor="middle"
                            fill="#94969C"
                            fontSize="10"
                            fontWeight="500"
                          >
                            {edge.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Interactive Concept Nodes */}
                {mindMap.nodes.map((node) => {
                  const pos = layout.positions.get(node.id);
                  if (!pos) return null;
                  const active = selectedNode?.id === node.id;

                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedNodeId(node.id)}
                      style={{
                        left: pos.x,
                        top: pos.y,
                        width: pos.w,
                        height: pos.h,
                      }}
                      className={`absolute rounded-xl border px-3.5 py-2.5 text-left transition-colors flex flex-col justify-center ${
                        active
                          ? 'bg-[#1E2025] border-[#E8A838]'
                          : 'bg-[#17191C] border-[#272A30] hover:border-[#3E424B]'
                      }`}
                    >
                      {node.category && (
                        <span className="text-[10px] font-mono text-[#E8A838] truncate">
                          {node.category}
                        </span>
                      )}
                      <span className="text-xs font-display font-semibold text-[#F4F3EF] line-clamp-2 leading-snug">
                        {node.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Selected Node Detail Inspector */}
          {selectedNode && (
            <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 prose-measure">
                <div className="flex items-center gap-2 text-xs font-mono text-[#E8A838]">
                  <span>{selectedNode.category || (isId ? 'Konsep' : 'Concept')}</span>
                </div>
                <h3 className="text-base font-display font-semibold text-[#F4F3EF]">
                  {selectedNode.label}
                </h3>
                <p className="text-sm text-[#D4D3CE] leading-relaxed">{selectedNode.summary}</p>
              </div>
              <button
                type="button"
                onClick={() => onDrillConcept(selectedNode)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <span>{isId ? 'Latih Soal Konsep Ini' : 'Drill This Concept'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

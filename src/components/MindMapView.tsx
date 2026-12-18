import React, { useMemo, useState } from 'react';
import {
  GroundingRequest,
  KnowledgeGraphData,
  KnowledgeRelationshipType,
  MindMapData,
  MindMapNode,
  UiLanguage,
} from '../types';
import { RELATIONSHIP_LABELS } from '../utils/knowledgeGraph';
import {
  classifyRelationshipSemantics,
  isLearningDependencyEdge,
  RELATIONSHIP_CATEGORY_LABELS,
} from '../utils/knowledgeArchitecture';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  FileSearch,
  Filter,
  Layers,
  Link2,
  Loader2,
  Network,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface MindMapViewProps {
  mindMap: MindMapData | null;
  knowledgeGraph?: KnowledgeGraphData | null;
  uiLang: UiLanguage;
  isGenerating: boolean;
  onGenerateMindMap: () => Promise<void>;
  onDrillConcept: (node: MindMapNode) => void;
  onNavigateToStudyGuideSection?: (sectionIndex: number) => void;
  onNavigateToStudyGuideSectionId?: (sectionId: string, fallbackIndex?: number) => void;
  onOpenGrounding?: (req: GroundingRequest) => void;
}

type LayerFilter = 'all' | 'prerequisites' | 'hierarchy' | 'causal' | 'association';

export const MindMapView: React.FC<MindMapViewProps> = ({
  mindMap,
  knowledgeGraph,
  uiLang,
  isGenerating,
  onGenerateMindMap,
  onDrillConcept,
  onNavigateToStudyGuideSection,
  onNavigateToStudyGuideSectionId,
  onOpenGrounding,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [layerFilter, setLayerFilter] = useState<LayerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const isId = uiLang === 'id';

  // Filter edges based on active layer filter
  const filteredEdges = useMemo(() => {
    if (!mindMap) return [];
    if (layerFilter === 'all') return mindMap.edges;

    return mindMap.edges.filter((e) => {
      const rel = e.relationType;
      if (layerFilter === 'prerequisites') {
        return isLearningDependencyEdge(e);
      }
      if (layerFilter === 'hierarchy') {
        return rel ? classifyRelationshipSemantics(rel) === 'hierarchical' : e.layer === 'hierarchy';
      }
      if (layerFilter === 'causal') {
        return rel ? classifyRelationshipSemantics(rel) === 'causal' : false;
      }
      if (layerFilter === 'association') {
        return rel ? classifyRelationshipSemantics(rel) === 'semantic_association' : false;
      }
      return true;
    });
  }, [mindMap, layerFilter]);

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
    const nodeW = 220;
    const nodeH = 82;
    const colGap = 105;
    const rowGap = 36;
    const padX = 40;
    const padY = 40;

    const maxRows = Math.max(...Array.from(columns.values()).map((l) => l.length), 1);
    const canvasH = Math.max(340, padY * 2 + maxRows * nodeH + (maxRows - 1) * rowGap);
    const canvasW = Math.max(
      740,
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

    return { canvasW, canvasH, positions, sortedStages };
  }, [mindMap]);

  const selectedNode =
    mindMap?.nodes.find((n) => n.id === selectedNodeId) ?? mindMap?.nodes[0] ?? null;

  // Find linked Knowledge Graph entity details
  const kgNode = useMemo(() => {
    if (!knowledgeGraph || !selectedNode) return null;
    return (
      knowledgeGraph.nodes.find((n) => n.id === selectedNode.id || n.id === selectedNode.kgNodeId) ??
      knowledgeGraph.nodes.find(
        (n) => n.label.toLowerCase().trim() === selectedNode.label.toLowerCase().trim()
      ) ??
      null
    );
  }, [knowledgeGraph, selectedNode]);

  // Find prerequisites (incoming PREREQUISITE_OF / outgoing DEPENDS_ON or DERIVED_FROM).
  // Untyped edges are only treated as legacy prerequisites when no canonical KnowledgeGraph exists.
  const directPrerequisites = useMemo(() => {
    if (!mindMap || !selectedNode) return [];
    const prereqIds = new Set<string>();
    const hasCanonicalKg = Boolean(knowledgeGraph && knowledgeGraph.nodes.length > 0);

    mindMap.edges.forEach((e) => {
      if (
        e.to === selectedNode.id &&
        (e.relationType === 'PREREQUISITE_OF' || (!hasCanonicalKg && !e.relationType))
      ) {
        prereqIds.add(e.from);
      } else if (
        e.from === selectedNode.id &&
        (e.relationType === 'DEPENDS_ON' || e.relationType === 'DERIVED_FROM')
      ) {
        prereqIds.add(e.to);
      }
    });

    return mindMap.nodes.filter((n) => prereqIds.has(n.id));
  }, [mindMap, selectedNode, knowledgeGraph]);

  // Find dependent concepts unlocked by this node
  const dependentDescendants = useMemo(() => {
    if (!mindMap || !selectedNode) return [];
    const depIds = new Set<string>();

    mindMap.edges.forEach((e) => {
      if (e.from === selectedNode.id && e.relationType === 'PREREQUISITE_OF') {
        depIds.add(e.to);
      } else if (
        e.to === selectedNode.id &&
        (e.relationType === 'DEPENDS_ON' || e.relationType === 'DERIVED_FROM')
      ) {
        depIds.add(e.from);
      }
    });

    return mindMap.nodes.filter((n) => depIds.has(n.id));
  }, [mindMap, selectedNode]);

  // Find linked evidence from Knowledge Graph
  const linkedEvidence = useMemo(() => {
    if (!knowledgeGraph || !kgNode || !kgNode.evidenceIds || kgNode.evidenceIds.length === 0) {
      return [];
    }
    const evIdSet = new Set(kgNode.evidenceIds);
    return (knowledgeGraph.evidence || []).filter((ev) => evIdSet.has(ev.id));
  }, [knowledgeGraph, kgNode]);

  // Edge stroke and styling resolver based on relationship type
  const getEdgeStyle = (relationType?: KnowledgeRelationshipType) => {
    switch (relationType) {
      case 'PREREQUISITE_OF':
      case 'DEPENDS_ON':
        return { stroke: '#34D399', markerId: 'arrow-emerald', strokeDasharray: undefined };
      case 'CAUSES':
      case 'APPLIED_IN':
      case 'DERIVED_FROM':
        return { stroke: '#60A5FA', markerId: 'arrow-blue', strokeDasharray: undefined };
      case 'PART_OF':
      case 'IS_A':
        return { stroke: '#E8A838', markerId: 'arrow-amber', strokeDasharray: undefined };
      case 'CONTRASTS_WITH':
        return { stroke: '#F87171', markerId: 'arrow-coral', strokeDasharray: '4 4' };
      default:
        return { stroke: '#4B5563', markerId: 'arrow-gray', strokeDasharray: undefined };
    }
  };

  const coverageAudit = knowledgeGraph?.coverageAudit;

  return (
    <div className="space-y-6">
      {/* Top Header & Graph Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
              {mindMap?.title ||
                (isId ? 'Peta Konsep & Knowledge Graph Kanonikal' : 'Canonical Knowledge Graph & Mind Map')}
            </h2>
            {coverageAudit && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium border ${
                  coverageAudit.overallStatus === 'pass'
                    ? 'bg-[#34D399]/15 text-[#34D399] border-[#34D399]/30'
                    : 'bg-[#E8A838]/15 text-[#E8A838] border-[#E8A838]/30'
                }`}
                title={coverageAudit.notes}
              >
                <ShieldCheck className="w-3 h-3" />
                Audit: {coverageAudit.coverageScorePercent}% ({coverageAudit.overallStatus.toUpperCase()})
              </span>
            )}
            {knowledgeGraph?.readiness && knowledgeGraph.readiness.readinessStatus !== 'ready' && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium border bg-[#241D0F] text-[#FDE68A] border-[#E8A838]/40"
                title={knowledgeGraph.readiness.reasons.join(' ')}
              >
                {knowledgeGraph.readiness.readinessStatus === 'usable_partial' &&
                knowledgeGraph.processingManifest
                  ? isId
                    ? `Parsial ${knowledgeGraph.processingManifest.succeededSegments}/${knowledgeGraph.processingManifest.totalSegments} segmen`
                    : `Partial ${knowledgeGraph.processingManifest.succeededSegments}/${knowledgeGraph.processingManifest.totalSegments} segments`
                  : knowledgeGraph.readiness.readinessStatus === 'fallback_only'
                  ? isId
                    ? 'Cadangan Lokal'
                    : 'Local Fallback'
                  : knowledgeGraph.readiness.readinessStatus === 'stale'
                  ? isId
                    ? 'Materi Berubah · Perlu Pembaruan'
                    : 'Stale · Needs Refresh'
                  : knowledgeGraph.readiness.readinessStatus.toUpperCase()}
              </span>
            )}
          </div>
          <p className="text-xs text-[#94969C]">
            {isId
              ? 'Pohon pengetahuan 4-layer: telusuri hierarki, relasi semantik, prasyarat belajar, dan bukti primer dokumen.'
              : '4-Layer Knowledge Structure: explore hierarchy, semantic relations, learning prerequisites, and source evidence.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Zoom controls */}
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

          {/* Regenerate Knowledge Graph Button */}
          <button
            type="button"
            disabled={isGenerating}
            onClick={onGenerateMindMap}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 shadow-sm"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Network className="w-3.5 h-3.5" />
            )}
            {mindMap
              ? isId
                ? 'Perbarui Knowledge Graph'
                : 'Regenerate Graph'
              : isId
              ? 'Bangun Knowledge Graph AI'
              : 'Build Knowledge Graph'}
          </button>
        </div>
      </div>

      {/* Layer Filter Bar & Fast Search */}
      {mindMap && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-[#17191C] border border-[#272A30] rounded-xl p-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs pb-1 sm:pb-0">
            <span className="text-[#94969C] flex items-center gap-1 text-[11px] px-2 font-mono uppercase tracking-wider shrink-0">
              <Filter className="w-3 h-3 text-[#E8A838]" /> {isId ? 'Lapisan:' : 'Layer:'}
            </span>
            <button
              type="button"
              onClick={() => setLayerFilter('all')}
              className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap ${
                layerFilter === 'all'
                  ? 'bg-[#E8A838] text-[#111214] font-semibold'
                  : 'text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]'
              }`}
            >
              {isId ? 'Semua Relasi' : 'All Relations'}
            </button>
            <button
              type="button"
              onClick={() => setLayerFilter('prerequisites')}
              className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                layerFilter === 'prerequisites'
                  ? 'bg-[#34D399] text-[#111214] font-semibold'
                  : 'text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#34D399]" />
              {isId ? 'Prasyarat Belajar' : 'Prerequisites'}
            </button>
            <button
              type="button"
              onClick={() => setLayerFilter('hierarchy')}
              className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                layerFilter === 'hierarchy'
                  ? 'bg-[#E8A838] text-[#111214] font-semibold'
                  : 'text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#E8A838]" />
              {isId ? 'Hierarki Bab' : 'Hierarchy'}
            </button>
            <button
              type="button"
              onClick={() => setLayerFilter('causal')}
              className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                layerFilter === 'causal'
                  ? 'bg-[#60A5FA] text-[#111214] font-semibold'
                  : 'text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#60A5FA]" />
              {isId ? 'Kausalitas' : 'Causal'}
            </button>
            <button
              type="button"
              onClick={() => setLayerFilter('association')}
              className={`px-2.5 py-1 rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
                layerFilter === 'association'
                  ? 'bg-[#A78BFA] text-[#111214] font-semibold'
                  : 'text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#A78BFA]" />
              {isId ? 'Asosiasi Semantik' : 'Associations'}
            </button>
          </div>

          <div className="relative min-w-[200px] shrink-0">
            <Search className="w-3.5 h-3.5 text-[#94969C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isId ? 'Cari simpul konsep...' : 'Find concept node...'}
              className="w-full bg-[#0E0F11] border border-[#272A30] rounded-lg pl-8 pr-3 py-1 text-xs text-[#F4F3EF] placeholder-[#666973] focus:border-[#E8A838] focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Empty State */}
      {!mindMap || !layout ? (
        <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#0E0F11] border border-[#272A30] flex items-center justify-center text-[#E8A838] mx-auto shadow-inner">
            <Network className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-display font-semibold text-[#F4F3EF]">
            {isId ? 'Knowledge Graph Belum Dibuat' : 'No Knowledge Graph Yet'}
          </h3>
          <p className="text-sm text-[#94969C] prose-measure mx-auto leading-relaxed">
            {isId
              ? 'Bangun struktur pengetahuan 4-layer (Hierarki, Relasi Semantik, Prasyarat Belajar, dan Bukti Pembuktian) dari materi pembelajaran Anda.'
              : 'Construct a 4-Layer Knowledge Graph from your learning materials to unlock structured concept exploration and prerequisite mastery.'}
          </p>
          <button
            type="button"
            disabled={isGenerating}
            onClick={onGenerateMindMap}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors disabled:opacity-60 shadow-sm"
          >
            {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {isId ? 'Bangun Knowledge Graph Sekarang' : 'Build Knowledge Graph Now'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Scrollable Interactive Flowchart Stage */}
          <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] overflow-auto p-4 max-h-[500px]">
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
                    <marker id="arrow-emerald" markerWidth="8" markerHeight="8" refX="6" refY="3.5" orient="auto">
                      <polygon points="0 0, 8 3.5, 0 7" fill="#34D399" />
                    </marker>
                    <marker id="arrow-blue" markerWidth="8" markerHeight="8" refX="6" refY="3.5" orient="auto">
                      <polygon points="0 0, 8 3.5, 0 7" fill="#60A5FA" />
                    </marker>
                    <marker id="arrow-amber" markerWidth="8" markerHeight="8" refX="6" refY="3.5" orient="auto">
                      <polygon points="0 0, 8 3.5, 0 7" fill="#E8A838" />
                    </marker>
                    <marker id="arrow-coral" markerWidth="8" markerHeight="8" refX="6" refY="3.5" orient="auto">
                      <polygon points="0 0, 8 3.5, 0 7" fill="#F87171" />
                    </marker>
                    <marker id="arrow-gray" markerWidth="8" markerHeight="8" refX="6" refY="3.5" orient="auto">
                      <polygon points="0 0, 8 3.5, 0 7" fill="#6B7280" />
                    </marker>
                  </defs>

                  {filteredEdges.map((edge, idx) => {
                    const fromPos = layout.positions.get(edge.from);
                    const toPos = layout.positions.get(edge.to);
                    if (!fromPos || !toPos) return null;

                    const isHighlight =
                      selectedNode?.id === edge.from || selectedNode?.id === edge.to;
                    const style = getEdgeStyle(edge.relationType);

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
                          stroke={isHighlight ? '#F0B954' : style.stroke}
                          strokeWidth={isHighlight ? '2.5' : '1.75'}
                          strokeDasharray={style.strokeDasharray}
                          markerEnd={`url(#${isHighlight ? 'arrow-amber' : style.markerId})`}
                          opacity={isHighlight ? 1 : 0.75}
                        />
                        {edge.label && (
                          <g transform={`translate(${midX}, ${midY - 6})`}>
                            <rect
                              x="-42"
                              y="-10"
                              width="84"
                              height="14"
                              rx="3"
                              fill="#0E0F11"
                              opacity="0.85"
                            />
                            <text
                              textAnchor="middle"
                              fill={isHighlight ? '#FEF08A' : '#94969C'}
                              fontSize="9.5"
                              fontWeight="500"
                              className="font-mono select-none"
                            >
                              {edge.label.slice(0, 20)}
                            </text>
                          </g>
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
                  const matchesSearch =
                    searchQuery.trim().length > 0 &&
                    node.label.toLowerCase().includes(searchQuery.toLowerCase());
                  const isPrereqOfActive = directPrerequisites.some((p) => p.id === node.id);
                  const isDependentOfActive = dependentDescendants.some((d) => d.id === node.id);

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
                      className={`absolute rounded-xl border px-3.5 py-2.5 text-left transition-all flex flex-col justify-between ${
                        active
                          ? 'bg-[#1E2025] border-[#E8A838] ring-2 ring-[#E8A838]/40 shadow-lg'
                          : isPrereqOfActive
                          ? 'bg-[#17191C] border-[#34D399] shadow-sm'
                          : isDependentOfActive
                          ? 'bg-[#17191C] border-[#60A5FA] shadow-sm'
                          : matchesSearch
                          ? 'bg-[#1E2025] border-[#F0B954] ring-1 ring-[#F0B954]'
                          : 'bg-[#17191C] border-[#272A30] hover:border-[#3E424B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span className="text-[10px] font-mono text-[#E8A838] truncate uppercase tracking-wider">
                          {node.category || (isId ? 'Konsep' : 'Concept')}
                        </span>
                        {node.evidenceCount && node.evidenceCount > 0 ? (
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-[#0E0F11] border border-[#272A30] text-[#34D399]">
                            {node.evidenceCount} {isId ? 'bukti' : 'ev'}
                          </span>
                        ) : null}
                      </div>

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
            <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-6 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-2 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className="px-2 py-0.5 rounded bg-[#0E0F11] border border-[#272A30] text-[#E8A838]">
                      {selectedNode.category || (isId ? 'Konsep' : 'Concept')}
                    </span>
                    {selectedNode.layer && (
                      <span className="px-2 py-0.5 rounded bg-[#0E0F11] border border-[#272A30] text-[#94969C]">
                        Layer: {selectedNode.layer}
                      </span>
                    )}
                    {kgNode?.entityType && (
                      <span className="px-2 py-0.5 rounded bg-[#0E0F11] border border-[#272A30] text-[#94969C]">
                        Type: {kgNode.entityType}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-display font-semibold text-[#F4F3EF]">
                      {selectedNode.label}
                    </h3>
                    {kgNode?.stale && (
                      <span className="px-2 py-0.5 rounded bg-[#241D0F] border border-[#E8A838]/50 text-[10px] font-mono text-[#FDE68A]">
                        {isId ? 'Perlu disegarkan' : 'Needs refresh'}
                      </span>
                    )}
                    {knowledgeGraph && selectedNode.layer && (
                      <span className="px-2 py-0.5 rounded bg-[#0E0F11] border border-[#272A30] text-[10px] font-mono text-[#94969C]">
                        {
                          RELATIONSHIP_CATEGORY_LABELS[
                            selectedNode.layer === 'hierarchy'
                              ? 'hierarchical'
                              : selectedNode.layer === 'learning_dependency'
                              ? 'learning_dependency'
                              : 'semantic_association'
                          ][isId ? 'id' : 'en']
                        }
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#D4D3CE] leading-relaxed">
                    {kgNode?.detailedDescription || selectedNode.summary}
                  </p>
                </div>

                <div className="flex flex-wrap lg:flex-col gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onDrillConcept(selectedNode)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <span>{isId ? 'Latih Soal Konsep Ini' : 'Drill This Concept'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  {(selectedNode.studyGuideSectionId || selectedNode.studyGuideSectionIndex !== undefined) &&
                    (onNavigateToStudyGuideSectionId || onNavigateToStudyGuideSection) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedNode.studyGuideSectionId && onNavigateToStudyGuideSectionId) {
                            onNavigateToStudyGuideSectionId(
                              selectedNode.studyGuideSectionId,
                              selectedNode.studyGuideSectionIndex
                            );
                          } else if (
                            selectedNode.studyGuideSectionIndex !== undefined &&
                            onNavigateToStudyGuideSection
                          ) {
                            onNavigateToStudyGuideSection(selectedNode.studyGuideSectionIndex);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#E8A838] text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-[#E8A838]" />
                        <span>{isId ? 'Buka di Study Guide' : 'Open in Study Guide'}</span>
                      </button>
                    )}

                  {onOpenGrounding && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenGrounding({
                          title: selectedNode.label,
                          queryText: `${selectedNode.label} ${selectedNode.summary}`,
                          conceptId: selectedNode.id,
                          conceptLabel: selectedNode.label,
                          relatedSectionIndex: selectedNode.studyGuideSectionIndex,
                          evidenceIds: kgNode?.evidenceIds,
                          prerequisiteLabels: directPrerequisites.map((p) => p.label),
                          sourcePageNumber: kgNode?.sourcePageNumber,
                          sourceExcerpt: kgNode?.sourceExcerpt,
                          sourceMaterialId: kgNode?.sourceMaterialId,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E0F11] border border-[#272A30] hover:border-[#34D399] text-[#F4F3EF] text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      <FileSearch className="w-3.5 h-3.5 text-[#34D399]" />
                      <span>{isId ? 'Buka Bukti Dokumen Asli' : 'Inspect Source Evidence'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Learning Prerequisites & Dependent Concepts Trace */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#272A30]/60">
                {/* Prerequisites */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#34D399]">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{isId ? 'Prasyarat Konsep (Harus Dikuasai Dahulu):' : 'Prerequisite Concepts:'}</span>
                  </div>
                  {directPrerequisites.length === 0 ? (
                    <p className="text-xs text-[#94969C] italic">
                      {isId
                        ? 'Konsep fondasi dasar — tidak membutuhkan prasyarat sebelumnya.'
                        : 'Foundational concept — no prior prerequisites required.'}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {directPrerequisites.map((prereq) => (
                        <button
                          key={prereq.id}
                          type="button"
                          onClick={() => setSelectedNodeId(prereq.id)}
                          className="px-2.5 py-1 rounded-md bg-[#0E0F11] border border-[#34D399]/40 hover:border-[#34D399] text-xs text-[#F4F3EF] transition-colors"
                        >
                          {prereq.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Dependents */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#60A5FA]">
                    <ChevronRight className="w-3.5 h-3.5" />
                    <span>{isId ? 'Membuka Konsep Lanjutan:' : 'Unlocks Next Concepts:'}</span>
                  </div>
                  {dependentDescendants.length === 0 ? (
                    <p className="text-xs text-[#94969C] italic">
                      {isId
                        ? 'Konsep penerapan tingkat akhir pada materi ini.'
                        : 'Terminal application concept in this curriculum.'}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {dependentDescendants.map((dep) => (
                        <button
                          key={dep.id}
                          type="button"
                          onClick={() => setSelectedNodeId(dep.id)}
                          className="px-2.5 py-1 rounded-md bg-[#0E0F11] border border-[#60A5FA]/40 hover:border-[#60A5FA] text-xs text-[#F4F3EF] transition-colors"
                        >
                          {dep.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Supporting Document Evidence items */}
              {linkedEvidence.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#272A30]/60">
                  <span className="text-xs font-semibold text-[#E8A838] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isId ? 'Bukti & Definisi Pendukung dari Sumber Dokumen:' : 'Supporting Source Evidence:'}
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {linkedEvidence.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between text-[#94969C] font-mono text-[10px]">
                          <span className="uppercase text-[#E8A838]">{ev.kind}</span>
                          {ev.sourcePageNumber && <span>Hal. {ev.sourcePageNumber}</span>}
                        </div>
                        <div className="font-semibold text-[#F4F3EF]">{ev.title}</div>
                        <p className="text-[#D4D3CE] line-clamp-3 leading-relaxed">{ev.content}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

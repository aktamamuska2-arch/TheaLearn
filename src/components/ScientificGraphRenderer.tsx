import React, { useMemo, useRef, useState } from 'react';
import { ScientificGraphSpec, UiLanguage } from '../types';
import { evaluateMathExpression } from '../utils/safeMathParser';
import { Code2, Download, LineChart } from 'lucide-react';

interface ScientificGraphRendererProps {
  spec: ScientificGraphSpec;
  uiLang?: UiLanguage;
  editable?: boolean;
  onSpecChange?: (updated: ScientificGraphSpec) => void;
}

const DEFAULT_COLORS = ['#E8A838', '#34D399', '#60A5FA', '#FBBF24', '#F87171'];

export const ScientificGraphRenderer: React.FC<ScientificGraphRendererProps> = ({
  spec,
  uiLang = 'id',
  editable = false,
  onSpecChange,
}) => {
  const [showCode, setShowCode] = useState(false);
  const [codeDraft, setCodeDraft] = useState(() => JSON.stringify(spec, null, 2));
  const [codeError, setCodeError] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    svgX: number;
    svgY: number;
    xLabel: string;
    yValues: Array<{ label: string; value: number; color: string }>;
  } | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const isId = uiLang === 'id';

  const width = 680;
  const height = 320;
  const pad = { top: 24, right: 24, bottom: 48, left: 58 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const computed = useMemo(() => {
    const isCategoricalBar =
      spec.chartType === 'bar_chart' &&
      spec.series &&
      spec.series.some((s) => s.points.some((p) => typeof p.x === 'string'));

    if (isCategoricalBar && spec.series && spec.series.length > 0) {
      const categories = spec.series[0].points.map((p) => String(p.x));
      const allY = spec.series.flatMap((s) => s.points.map((p) => Number(p.y) || 0));
      const yMin = spec.yMin ?? Math.min(0, ...allY);
      const yMaxRaw = spec.yMax ?? Math.max(10, ...allY);
      const yMax = yMaxRaw === yMin ? yMin + 10 : yMaxRaw;

      return {
        mode: 'categorical_bar' as const,
        categories,
        xMin: 0,
        xMax: categories.length,
        yMin,
        yMax,
        sampledFunctions: [] as Array<{
          label: string;
          color: string;
          dashed?: boolean;
          points: Array<{ x: number; y: number }>;
        }>,
      };
    }

    // Numeric domain
    const numericPointsX: number[] = [];
    const numericPointsY: number[] = [];

    if (spec.series) {
      for (const s of spec.series) {
        for (const p of s.points) {
          const nx = Number(p.x);
          const ny = Number(p.y);
          if (Number.isFinite(nx)) numericPointsX.push(nx);
          if (Number.isFinite(ny)) numericPointsY.push(ny);
        }
      }
    }

    if (spec.markers) {
      for (const m of spec.markers) {
        if (Number.isFinite(m.x)) numericPointsX.push(m.x);
        if (Number.isFinite(m.y)) numericPointsY.push(m.y);
      }
    }

    const xMin =
      spec.xMin ??
      (numericPointsX.length > 0 ? Math.min(...numericPointsX) : -5);
    const xMaxRaw =
      spec.xMax ??
      (numericPointsX.length > 0 ? Math.max(...numericPointsX) : 5);
    const xMax = xMaxRaw <= xMin ? xMin + 10 : xMaxRaw;

    const sampledFunctions: Array<{
      label: string;
      color: string;
      dashed?: boolean;
      points: Array<{ x: number; y: number }>;
    }> = [];

    if (spec.functions && spec.functions.length > 0) {
      const steps = 140;
      spec.functions.forEach((fn, idx) => {
        const pts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i <= steps; i++) {
          const x = xMin + (i / steps) * (xMax - xMin);
          const y = evaluateMathExpression(fn.expr, x);
          if (y !== null && Number.isFinite(y) && Math.abs(y) < 1e6) {
            pts.push({ x, y });
            numericPointsY.push(y);
          }
        }
        sampledFunctions.push({
          label: fn.label || fn.expr,
          color: fn.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length],
          dashed: fn.dashed,
          points: pts,
        });
      });
    }

    const yMinRaw =
      spec.yMin ??
      (numericPointsY.length > 0 ? Math.min(...numericPointsY) : -5);
    const yMaxRaw =
      spec.yMax ??
      (numericPointsY.length > 0 ? Math.max(...numericPointsY) : 5);
    const yPad = (yMaxRaw - yMinRaw) * 0.08 || 1;
    const yMin = spec.yMin ?? yMinRaw - (yMinRaw >= 0 && yMinRaw < 1 ? yMinRaw : yPad * 0.4);
    const yMax = spec.yMax ?? yMaxRaw + yPad * 0.6;

    return {
      mode: 'numeric' as const,
      categories: [] as string[],
      xMin,
      xMax,
      yMin,
      yMax: yMax <= yMin ? yMin + 10 : yMax,
      sampledFunctions,
    };
  }, [spec]);

  const toSvgX = (x: number) =>
    pad.left + ((x - computed.xMin) / (computed.xMax - computed.xMin)) * plotW;

  const toSvgY = (y: number) =>
    pad.top + plotH - ((y - computed.yMin) / (computed.yMax - computed.yMin)) * plotH;

  const yTicks = Array.from({ length: 5 }, (_, i) => {
    const val = computed.yMin + (i / 4) * (computed.yMax - computed.yMin);
    return { val, y: toSvgY(val) };
  });

  const xTicks =
    computed.mode === 'numeric'
      ? Array.from({ length: 6 }, (_, i) => {
          const val = computed.xMin + (i / 5) * (computed.xMax - computed.xMin);
          return { val, x: toSvgX(val) };
        })
      : [];

  const isCartesian =
    computed.mode === 'numeric' &&
    (spec.chartType === 'cartesian' ||
      (computed.xMin < 0 && computed.xMax > 0 && computed.yMin < 0 && computed.yMax > 0));

  const zeroX = toSvgX(0);
  const zeroY = toSvgY(0);
  const hasZeroX = computed.mode === 'numeric' && computed.xMin < 0 && computed.xMax > 0;
  const hasZeroY = computed.yMin < 0 && computed.yMax > 0;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || computed.mode !== 'numeric') return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = width / rect.width;
    const rawX = (e.clientX - rect.left) * scaleX;
    if (rawX < pad.left || rawX > pad.left + plotW) {
      setHoverInfo(null);
      return;
    }

    const dataX =
      computed.xMin + ((rawX - pad.left) / plotW) * (computed.xMax - computed.xMin);

    const yValues: Array<{ label: string; value: number; color: string }> = [];

    if (spec.functions) {
      spec.functions.forEach((fn, idx) => {
        const y = evaluateMathExpression(fn.expr, dataX);
        if (y !== null && Number.isFinite(y)) {
          yValues.push({
            label: fn.label || fn.expr,
            value: y,
            color: fn.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length],
          });
        }
      });
    }

    if (spec.series && spec.series.length > 0) {
      spec.series.forEach((s, idx) => {
        const numericPts = s.points
          .map((p) => ({ x: Number(p.x), y: Number(p.y) }))
          .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
        if (numericPts.length > 0) {
          let nearest = numericPts[0];
          let minDist = Math.abs(nearest.x - dataX);
          for (const pt of numericPts) {
            const d = Math.abs(pt.x - dataX);
            if (d < minDist) {
              minDist = d;
              nearest = pt;
            }
          }
          yValues.push({
            label: s.label,
            value: nearest.y,
            color: s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length],
          });
        }
      });
    }

    if (yValues.length > 0) {
      setHoverInfo({
        svgX: rawX,
        svgY: toSvgY(yValues[0].value),
        xLabel: dataX.toFixed(2),
        yValues,
      });
    }
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(spec.title || 'graph').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleApplyCode = () => {
    try {
      const parsed = JSON.parse(codeDraft) as ScientificGraphSpec;
      if (!parsed || typeof parsed !== 'object' || !parsed.title) {
        throw new Error('JSON grafik tidak valid.');
      }
      setCodeError(null);
      onSpecChange?.(parsed);
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Format JSON salah.');
    }
  };

  return (
    <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-4 space-y-3">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <LineChart className="w-4 h-4 text-[#E8A838] shrink-0" />
          <h4 className="text-xs sm:text-sm font-display font-semibold text-[#F4F3EF] truncate">
            {spec.title}
          </h4>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setCodeDraft(JSON.stringify(spec, null, 2));
              setShowCode((v) => !v);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-mono text-[#E8A838] transition-colors"
          >
            <Code2 className="w-3 h-3" />
            {showCode ? (isId ? 'Tutup Kode' : 'Hide Code') : isId ? 'Kode Grafik' : 'Graph Code'}
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#D4D3CE] transition-colors"
            title="Download SVG"
          >
            <Download className="w-3 h-3" />
            SVG
          </button>
        </div>
      </div>

      {/* SVG Plot */}
      <div className="w-full overflow-x-auto">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto max-h-[340px] select-none rounded-lg bg-[#0E0F11]"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
        >
          <defs>
            <marker
              id="kartesius-arrow-end"
              markerWidth="8"
              markerHeight="8"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 8 3.5, 0 7" fill="#E8A838" />
            </marker>
            <marker
              id="kartesius-arrow-start"
              markerWidth="8"
              markerHeight="8"
              refX="2"
              refY="3.5"
              orient="auto"
            >
              <polygon points="8 0, 0 3.5, 8 7" fill="#E8A838" />
            </marker>
          </defs>

          {/* Subtle Quadrant Watermarks for Diagram Kartesius */}
          {isCartesian && hasZeroX && hasZeroY && (
            <g opacity="0.28" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="#94969C">
              <text x={pad.left + plotW - 10} y={pad.top + 16} textAnchor="end">
                {isId ? 'Kuadran I (+,+)' : 'Quadrant I (+,+)'}
              </text>
              <text x={pad.left + 10} y={pad.top + 16} textAnchor="start">
                {isId ? 'Kuadran II (-,+)' : 'Quadrant II (-,+)'}
              </text>
              <text x={pad.left + 10} y={pad.top + plotH - 8} textAnchor="start">
                {isId ? 'Kuadran III (-,-)' : 'Quadrant III (-,-)'}
              </text>
              <text x={pad.left + plotW - 10} y={pad.top + plotH - 8} textAnchor="end">
                {isId ? 'Kuadran IV (+,-)' : 'Quadrant IV (+,-)'}
              </text>
            </g>
          )}

          {/* Horizontal grid lines */}
          {yTicks.map((tick, idx) => (
            <g key={`y-${idx}`}>
              <line
                x1={pad.left}
                y1={tick.y}
                x2={pad.left + plotW}
                y2={tick.y}
                stroke="#22252B"
                strokeWidth="1"
              />
              <text
                x={isCartesian && hasZeroX ? Math.max(pad.left + 28, Math.min(pad.left + plotW - 12, zeroX - 8)) : pad.left - 8}
                y={tick.y + 4}
                textAnchor="end"
                fill="#94969C"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {Math.abs(tick.val) < 1e-6 && isCartesian
                  ? ''
                  : Math.abs(tick.val) >= 100 || tick.val === 0
                  ? tick.val.toFixed(0)
                  : tick.val.toFixed(1)}
              </text>
            </g>
          ))}

          {/* Vertical grid lines */}
          {xTicks.map((tick, idx) => (
            <g key={`x-${idx}`}>
              <line
                x1={tick.x}
                y1={pad.top}
                x2={tick.x}
                y2={pad.top + plotH}
                stroke="#22252B"
                strokeWidth="1"
              />
              <text
                x={tick.x}
                y={isCartesian && hasZeroY ? Math.min(pad.top + plotH - 6, Math.max(pad.top + 14, zeroY + 14)) : pad.top + plotH + 16}
                textAnchor="middle"
                fill="#94969C"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {Math.abs(tick.val) < 1e-6 && isCartesian
                  ? ''
                  : Math.abs(tick.val) >= 10 || tick.val === 0
                  ? tick.val.toFixed(0)
                  : tick.val.toFixed(1)}
              </text>
            </g>
          ))}

          {/* Zero axes (Cartesian X & Y axes with arrows & origin O) */}
          {hasZeroX && (
            <g>
              <line
                x1={zeroX}
                y1={pad.top + 2}
                x2={zeroX}
                y2={pad.top + plotH - 2}
                stroke={isCartesian ? '#E8A838' : '#4B505B'}
                strokeWidth={isCartesian ? '1.8' : '1.5'}
                markerStart={isCartesian ? 'url(#kartesius-arrow-start)' : undefined}
                markerEnd={isCartesian ? 'url(#kartesius-arrow-end)' : undefined}
              />
              {isCartesian && (
                <>
                  <text x={zeroX + 9} y={pad.top + 12} fill="#F4F3EF" fontSize="10" fontWeight="700">
                    +Y
                  </text>
                  <text x={zeroX + 9} y={pad.top + plotH - 6} fill="#94969C" fontSize="10" fontWeight="600">
                    -Y
                  </text>
                </>
              )}
            </g>
          )}
          {hasZeroY && (
            <g>
              <line
                x1={pad.left + 2}
                y1={zeroY}
                x2={pad.left + plotW - 2}
                y2={zeroY}
                stroke={isCartesian ? '#E8A838' : '#4B505B'}
                strokeWidth={isCartesian ? '1.8' : '1.5'}
                markerStart={isCartesian ? 'url(#kartesius-arrow-start)' : undefined}
                markerEnd={isCartesian ? 'url(#kartesius-arrow-end)' : undefined}
              />
              {isCartesian && (
                <>
                  <text x={pad.left + plotW - 6} y={zeroY - 7} textAnchor="end" fill="#F4F3EF" fontSize="10" fontWeight="700">
                    +X
                  </text>
                  <text x={pad.left + 6} y={zeroY - 7} textAnchor="start" fill="#94969C" fontSize="10" fontWeight="600">
                    -X
                  </text>
                </>
              )}
            </g>
          )}
          {isCartesian && hasZeroX && hasZeroY && (
            <text
              x={zeroX - 7}
              y={zeroY + 13}
              textAnchor="end"
              fill="#F4F3EF"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
            >
              O(0,0)
            </text>
          )}

          {/* Plot frame */}
          <rect
            x={pad.left}
            y={pad.top}
            width={plotW}
            height={plotH}
            fill="none"
            stroke="#272A30"
            strokeWidth="1"
          />

          {/* Function Curves */}
          {computed.sampledFunctions.map((fn, fIdx) => {
            if (fn.points.length < 2) return null;
            const pathD = fn.points
              .map((p, idx) => {
                const sx = toSvgX(p.x).toFixed(2);
                const sy = Math.max(pad.top - 10, Math.min(pad.top + plotH + 10, toSvgY(p.y))).toFixed(2);
                return `${idx === 0 ? 'M' : 'L'} ${sx} ${sy}`;
              })
              .join(' ');
            return (
              <path
                key={`fn-${fIdx}`}
                d={pathD}
                fill="none"
                stroke={fn.color}
                strokeWidth="2.5"
                strokeDasharray={fn.dashed ? '6 4' : undefined}
                strokeLinecap="round"
              />
            );
          })}

          {/* Categorical Bar Chart */}
          {computed.mode === 'categorical_bar' &&
            spec.series &&
            spec.series.map((s, sIdx) => {
              const color = s.color || DEFAULT_COLORS[sIdx % DEFAULT_COLORS.length];
              const groupW = plotW / Math.max(1, computed.categories.length);
              const barW = Math.min(38, (groupW * 0.72) / spec.series!.length);

              return s.points.map((pt, pIdx) => {
                const yVal = Number(pt.y) || 0;
                const yZero = toSvgY(Math.max(computed.yMin, 0));
                const yTop = toSvgY(yVal);
                const barH = Math.max(2, Math.abs(yZero - yTop));
                const barX =
                  pad.left +
                  pIdx * groupW +
                  (groupW - barW * spec.series!.length) / 2 +
                  sIdx * barW;

                return (
                  <g key={`bar-${sIdx}-${pIdx}`}>
                    <rect
                      x={barX}
                      y={Math.min(yTop, yZero)}
                      width={barW - 2}
                      height={barH}
                      rx={4}
                      fill={color}
                      opacity={0.9}
                    />
                    {sIdx === 0 && (
                      <text
                        x={pad.left + pIdx * groupW + groupW / 2}
                        y={pad.top + plotH + 16}
                        textAnchor="middle"
                        fill="#CBD5E1"
                        fontSize="10"
                      >
                        {String(pt.x).slice(0, 12)}
                      </text>
                    )}
                  </g>
                );
              });
            })}

          {/* Numeric Series (Line / Scatter) */}
          {computed.mode === 'numeric' &&
            spec.series &&
            spec.series.map((s, sIdx) => {
              const color = s.color || DEFAULT_COLORS[sIdx % DEFAULT_COLORS.length];
              const pts = s.points
                .map((p) => ({ x: Number(p.x), y: Number(p.y), label: p.label }))
                .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

              if (pts.length === 0) return null;

              const pathD =
                spec.chartType !== 'scatter_chart' &&
                spec.chartType !== 'cartesian' &&
                pts.length > 1
                  ? pts
                      .map(
                        (p, i) =>
                          `${i === 0 ? 'M' : 'L'} ${toSvgX(p.x).toFixed(2)} ${toSvgY(p.y).toFixed(2)}`
                      )
                      .join(' ')
                  : '';

              return (
                <g key={`series-${sIdx}`}>
                  {pathD && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={color}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  )}
                  {pts.map((p, pIdx) => {
                    const px = toSvgX(p.x);
                    const py = toSvgY(p.y);
                    const showCoord =
                      spec.chartType === 'cartesian' || Boolean(p.label);
                    return (
                      <g key={`pt-${pIdx}`}>
                        {spec.chartType === 'cartesian' && hasZeroX && hasZeroY && pts.length <= 10 && (
                          <>
                            <line
                              x1={px}
                              y1={py}
                              x2={px}
                              y2={zeroY}
                              stroke={color}
                              strokeOpacity="0.32"
                              strokeDasharray="3 3"
                            />
                            <line
                              x1={px}
                              y1={py}
                              x2={zeroX}
                              y2={py}
                              stroke={color}
                              strokeOpacity="0.32"
                              strokeDasharray="3 3"
                            />
                          </>
                        )}
                        <circle
                          cx={px}
                          cy={py}
                          r={spec.chartType === 'scatter_chart' || spec.chartType === 'cartesian' ? 4.8 : 3.5}
                          fill={color}
                          stroke="#0E0F11"
                          strokeWidth="1.5"
                        />
                        {showCoord && (
                          <text
                            x={px}
                            y={Math.max(pad.top + 12, py - 9)}
                            textAnchor="middle"
                            fill="#F4F3EF"
                            fontSize="10"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {p.label || `(${p.x}, ${p.y})`}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}

          {/* Markers / Critical Points */}
          {computed.mode === 'numeric' &&
            spec.markers &&
            spec.markers.map((m, idx) => {
              const mx = toSvgX(m.x);
              const my = toSvgY(m.y);
              if (mx < pad.left || mx > pad.left + plotW) return null;
              return (
                <g key={`marker-${idx}`}>
                  <circle
                    cx={mx}
                    cy={my}
                    r={5}
                    fill="#E8A838"
                    stroke="#0E0F11"
                    strokeWidth="2"
                  />
                  <text
                    x={mx}
                    y={Math.max(pad.top + 12, my - 9)}
                    textAnchor="middle"
                    fill="#FDE68A"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {m.label}
                  </text>
                </g>
              );
            })}

          {/* Hover Crosshair */}
          {hoverInfo && (
            <g>
              <line
                x1={hoverInfo.svgX}
                y1={pad.top}
                x2={hoverInfo.svgX}
                y2={pad.top + plotH}
                stroke="#E8A838"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {hoverInfo.yValues.slice(0, 1).map((yv, idx) => (
                <circle
                  key={idx}
                  cx={hoverInfo.svgX}
                  cy={Math.max(pad.top, Math.min(pad.top + plotH, toSvgY(yv.value)))}
                  r={4.5}
                  fill={yv.color}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              ))}
            </g>
          )}

          {/* Axis Labels */}
          <text
            x={pad.left + plotW / 2}
            y={height - 10}
            textAnchor="middle"
            fill="#D4D3CE"
            fontSize="11"
            fontWeight="500"
          >
            {spec.xLabel}
          </text>
          <text
            x={16}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            fill="#D4D3CE"
            fontSize="11"
            fontWeight="500"
            transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
          >
            {spec.yLabel}
          </text>
        </svg>
      </div>

      {/* Legend + Live Hover Coordinate Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {computed.sampledFunctions.map((fn, idx) => (
            <span key={`leg-fn-${idx}`} className="inline-flex items-center gap-1.5 text-[#D4D3CE]">
              <span
                className="w-3 h-0.5 inline-block rounded-full"
                style={{ backgroundColor: fn.color }}
              />
              <span>{fn.label}</span>
            </span>
          ))}
          {spec.series?.map((s, idx) => (
            <span key={`leg-s-${idx}`} className="inline-flex items-center gap-1.5 text-[#D4D3CE]">
              <span
                className="w-2.5 h-2.5 inline-block rounded-sm"
                style={{ backgroundColor: s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length] }}
              />
              <span>{s.label}</span>
            </span>
          ))}
        </div>

        {hoverInfo ? (
          <span className="font-mono text-[11px] tabular-nums text-[#E8A838]">
            x={hoverInfo.xLabel} ·{' '}
            {hoverInfo.yValues.map((y) => `${y.label}: ${y.value.toFixed(2)}`).join(' · ')}
          </span>
        ) : (
          spec.caption && <span className="text-[11px] text-[#94969C]">{spec.caption}</span>
        )}
      </div>

      {/* Inspect / Edit Graph Code Panel */}
      {showCode && (
        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] p-3 space-y-2">
          <textarea
            rows={7}
            readOnly={!editable}
            value={codeDraft}
            onChange={(e) => setCodeDraft(e.target.value)}
            className="w-full bg-transparent font-mono text-[11px] text-[#D4D3CE] focus:outline-none resize-y"
          />
          {codeError && <p className="text-[11px] text-[#F87171]">{codeError}</p>}
          {editable && onSpecChange && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleApplyCode}
                className="px-3 py-1 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] text-[11px] font-semibold"
              >
                {isId ? 'Terapkan Kode Grafik' : 'Apply Graph Code'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

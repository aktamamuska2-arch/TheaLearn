import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScientificGraphSpec, UiLanguage } from '../types';
import { evaluateMultivariableExpression } from '../utils/safeMathParser';
import {
  analyzeVectorField2D,
  computeGradient2D,
  computeRiemannSum,
  computeSlopeFieldIntegralCurve,
  evaluateDerivativeOrder1D,
  numericalDefiniteIntegral,
  numericalDerivative1D,
} from '../utils/calculusEngine';
import { Code2, Download, LineChart, Play, Pause, SlidersHorizontal } from 'lucide-react';

interface ScientificGraphRendererProps {
  spec: ScientificGraphSpec;
  uiLang?: UiLanguage;
  editable?: boolean;
  isAnswered?: boolean;
  onSpecChange?: (updated: ScientificGraphSpec) => void;
}

const DEFAULT_COLORS = ['#E8A838', '#34D399', '#60A5FA', '#FBBF24', '#F87171', '#A78BFA'];

function lerpColorHex(t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.5) {
    // Blue (#3B82F6) -> Emerald (#34D399)
    const u = clamped * 2;
    const r = Math.round(59 + (52 - 59) * u);
    const g = Math.round(130 + (211 - 130) * u);
    const b = Math.round(246 + (153 - 246) * u);
    return `rgb(${r},${g},${b})`;
  }
  // Emerald (#34D399) -> Amber (#E8A838)
  const u = (clamped - 0.5) * 2;
  const r = Math.round(52 + (232 - 52) * u);
  const g = Math.round(211 + (168 - 211) * u);
  const b = Math.round(153 + (56 - 153) * u);
  return `rgb(${r},${g},${b})`;
}

/**
 * Extracts crisp marching-squares line segments for f(x, y) = level.
 */
function extractContourSegments(
  grid: (number | null)[][],
  xs: number[],
  ys: number[],
  level: number
): Array<[number, number, number, number]> {
  const segments: Array<[number, number, number, number]> = [];
  const ny = ys.length;
  const nx = xs.length;

  const interp = (p1: number, p2: number, v1: number, v2: number) => {
    const dv = v2 - v1;
    if (Math.abs(dv) < 1e-12) return (p1 + p2) * 0.5;
    const t = Math.max(0, Math.min(1, (level - v1) / dv));
    return p1 + t * (p2 - p1);
  };

  for (let iy = 0; iy < ny - 1; iy++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const v00 = grid[iy][ix];
      const v10 = grid[iy][ix + 1];
      const v11 = grid[iy + 1][ix + 1];
      const v01 = grid[iy + 1][ix];
      if (v00 === null || v10 === null || v11 === null || v01 === null) continue;

      const x0 = xs[ix];
      const x1 = xs[ix + 1];
      const y0 = ys[iy];
      const y1 = ys[iy + 1];

      const crossings: Array<[number, number]> = [];
      if ((v00 < level) !== (v10 < level)) crossings.push([interp(x0, x1, v00, v10), y0]);
      if ((v10 < level) !== (v11 < level)) crossings.push([x1, interp(y0, y1, v10, v11)]);
      if ((v11 < level) !== (v01 < level)) crossings.push([interp(x1, x0, v11, v01), y1]);
      if ((v01 < level) !== (v00 < level)) crossings.push([x0, interp(y1, y0, v01, v00)]);

      if (crossings.length >= 2) {
        segments.push([crossings[0][0], crossings[0][1], crossings[1][0], crossings[1][1]]);
        if (crossings.length === 4) {
          segments.push([crossings[2][0], crossings[2][1], crossings[3][0], crossings[3][1]]);
        }
      }
    }
  }
  return segments;
}

export const ScientificGraphRenderer: React.FC<ScientificGraphRendererProps> = ({
  spec,
  uiLang = 'id',
  editable = false,
  isAnswered = true,
  onSpecChange,
}) => {
  const [showCode, setShowCode] = useState(false);
  const [codeDraft, setCodeDraft] = useState(() => JSON.stringify(spec, null, 2));
  const [codeError, setCodeError] = useState<string | null>(null);

  // Interactive sliders state
  const [sliderValues, setSliderValues] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    spec.interactiveSliders?.forEach((s) => {
      init[s.name] = s.defaultValue;
    });
    return init;
  });

  // Sync sliders when spec changes
  useEffect(() => {
    const next: Record<string, number> = {};
    spec.interactiveSliders?.forEach((s) => {
      next[s.name] = s.defaultValue;
    });
    setSliderValues(next);
  }, [spec]);

  // Interactive Riemann partition count override
  const [riemannNOverride, setRiemannNOverride] = useState<number | null>(null);
  useEffect(() => {
    setRiemannNOverride(null);
  }, [spec]);

  // Interactive slope field seed override (click plot to trace integral curve)
  const [customSlopeSeed, setCustomSlopeSeed] = useState<{ x0: number; y0: number } | null>(null);
  useEffect(() => {
    setCustomSlopeSeed(null);
  }, [spec]);

  // Animated 2D vector field particles
  const [particlesPlaying, setParticlesPlaying] = useState<boolean>(
    Boolean(spec.vectorField2D?.showParticles)
  );
  const [particlePhase, setParticlePhase] = useState(0);

  useEffect(() => {
    setParticlesPlaying(Boolean(spec.vectorField2D?.showParticles));
  }, [spec.vectorField2D?.showParticles]);

  const [hoverInfo, setHoverInfo] = useState<{
    svgX: number;
    svgY: number;
    xLabel: string;
    yLabel?: string;
    readoutText: string;
    snapY?: number;
    snapColor?: string;
  } | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const isId = uiLang === 'id';
  const hideNumericAnswers = Boolean(spec.hideAnswerReadout) && !isAnswered;

  const width = 680;
  const height = 340;
  const pad = { top: 26, right: 24, bottom: 48, left: 58 };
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
          segments: Array<Array<{ x: number; y: number }>>;
          leftMarker?: { x: number; y: number; open: boolean } | null;
          rightMarker?: { x: number; y: number; open: boolean } | null;
          arrowPoint?: { x: number; y: number; dx: number; dy: number } | null;
        }>,
      };
    }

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

    if (spec.shadedRegions) {
      for (const r of spec.shadedRegions) {
        numericPointsX.push(r.xMin, r.xMax);
      }
    }

    if (spec.riemannSums) {
      numericPointsX.push(spec.riemannSums.xMin, spec.riemannSums.xMax);
    }

    const defaultHalf =
      spec.chartType === 'slope_field' ||
      spec.chartType === 'vector_field_2d' ||
      spec.chartType === 'contour_plot' ||
      spec.chartType === 'polar'
        ? 4
        : 5;

    const xMin =
      spec.xMin ??
      (numericPointsX.length > 0 ? Math.min(...numericPointsX) : -defaultHalf);
    const xMaxRaw =
      spec.xMax ??
      (numericPointsX.length > 0 ? Math.max(...numericPointsX) : defaultHalf);
    const xMax = xMaxRaw <= xMin ? xMin + 10 : xMaxRaw;

    // Pre-estimate y bounds from functions if yMin/yMax not explicitly pinned
    const roughY: number[] = [...numericPointsY];
    const sampledFunctions: Array<{
      label: string;
      color: string;
      dashed?: boolean;
      segments: Array<Array<{ x: number; y: number }>>;
      leftMarker?: { x: number; y: number; open: boolean } | null;
      rightMarker?: { x: number; y: number; open: boolean } | null;
      arrowPoint?: { x: number; y: number; dx: number; dy: number } | null;
    }> = [];

    const rawFunctionPts: Array<{
      fnIdx: number;
      label: string;
      color: string;
      dashed?: boolean;
      rawPts: Array<{ x: number; y: number } | null>;
      leftMarker?: { x: number; y: number; open: boolean } | null;
      rightMarker?: { x: number; y: number; open: boolean } | null;
      isParametricOrPolar: boolean;
    }> = [];

    if (spec.functions && spec.functions.length > 0) {
      const steps = 200;
      spec.functions.forEach((fn, idx) => {
        const color = fn.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
        const exprKind =
          fn.exprType ||
          (spec.chartType === 'polar'
            ? 'polar'
            : spec.chartType === 'parametric'
            ? 'parametric'
            : 'cartesian');

        if (exprKind === 'polar') {
          const t0 = fn.tMin ?? 0;
          const t1 = fn.tMax ?? Math.PI * 2;
          const pts: Array<{ x: number; y: number } | null> = [];
          for (let i = 0; i <= steps; i++) {
            const theta = t0 + (i / steps) * (t1 - t0);
            const r = evaluateMultivariableExpression(fn.expr, {
              ...sliderValues,
              theta,
              t: theta,
              x: theta,
            });
            if (r !== null && Number.isFinite(r) && Math.abs(r) < 1e4) {
              const px = r * Math.cos(theta);
              const py = r * Math.sin(theta);
              pts.push({ x: px, y: py });
              roughY.push(py);
            } else {
              pts.push(null);
            }
          }
          rawFunctionPts.push({
            fnIdx: idx,
            label: fn.label || `r = ${fn.expr}`,
            color,
            dashed: fn.dashed,
            rawPts: pts,
            isParametricOrPolar: true,
          });
          return;
        }

        if (exprKind === 'parametric' && fn.yExpr) {
          const t0 = fn.tMin ?? 0;
          const t1 = fn.tMax ?? Math.PI * 2;
          const pts: Array<{ x: number; y: number } | null> = [];
          for (let i = 0; i <= steps; i++) {
            const t = t0 + (i / steps) * (t1 - t0);
            const px = evaluateMultivariableExpression(fn.expr, { ...sliderValues, t, x: t });
            const py = evaluateMultivariableExpression(fn.yExpr, { ...sliderValues, t, x: t });
            if (
              px !== null &&
              py !== null &&
              Number.isFinite(px) &&
              Number.isFinite(py) &&
              Math.abs(px) < 1e4 &&
              Math.abs(py) < 1e4
            ) {
              pts.push({ x: px, y: py });
              roughY.push(py);
            } else {
              pts.push(null);
            }
          }
          rawFunctionPts.push({
            fnIdx: idx,
            label: fn.label || `(${fn.expr}, ${fn.yExpr})`,
            color,
            dashed: fn.dashed,
            rawPts: pts,
            isParametricOrPolar: true,
          });
          return;
        }

        // Standard / piecewise Cartesian y = f(x) (or derivativeOrder 1 or 2)
        const dMin = fn.xMin !== undefined ? Math.max(xMin, fn.xMin) : xMin;
        const dMax = fn.xMax !== undefined ? Math.min(xMax, fn.xMax) : xMax;
        const pts: Array<{ x: number; y: number } | null> = [];
        const order = fn.derivativeOrder ?? 0;

        if (dMax > dMin) {
          for (let i = 0; i <= steps; i++) {
            const x = dMin + (i / steps) * (dMax - dMin);
            const y = evaluateDerivativeOrder1D(fn.expr, x, order, sliderValues);
            if (y !== null && Number.isFinite(y) && Math.abs(y) < 1e4) {
              pts.push({ x, y });
              roughY.push(y);
            } else {
              pts.push(null);
            }
          }
        }

        let leftMarker: { x: number; y: number; open: boolean } | null = null;
        if (fn.xMin !== undefined && fn.leftEndpoint && fn.leftEndpoint !== 'none') {
          const ly = evaluateDerivativeOrder1D(fn.expr, fn.xMin, order, sliderValues);
          if (ly !== null && Number.isFinite(ly)) {
            leftMarker = { x: fn.xMin, y: ly, open: fn.leftEndpoint === 'open' };
          }
        }
        let rightMarker: { x: number; y: number; open: boolean } | null = null;
        if (fn.xMax !== undefined && fn.rightEndpoint && fn.rightEndpoint !== 'none') {
          const ry = evaluateDerivativeOrder1D(fn.expr, fn.xMax, order, sliderValues);
          if (ry !== null && Number.isFinite(ry)) {
            rightMarker = { x: fn.xMax, y: ry, open: fn.rightEndpoint === 'open' };
          }
        }

        rawFunctionPts.push({
          fnIdx: idx,
          label: fn.label || fn.expr,
          color,
          dashed: fn.dashed,
          rawPts: pts,
          leftMarker,
          rightMarker,
          isParametricOrPolar: false,
        });
      });
    }

    // Clamp extreme outlier poles when auto-scaling yMin/yMax
    const finiteSortedY = roughY.filter((v) => Number.isFinite(v) && Math.abs(v) < 500).sort((a, b) => a - b);
    const yMinRaw =
      spec.yMin ??
      (finiteSortedY.length > 0
        ? finiteSortedY[Math.floor(finiteSortedY.length * 0.02)]
        : -defaultHalf);
    const yMaxRaw =
      spec.yMax ??
      (finiteSortedY.length > 0
        ? finiteSortedY[Math.min(finiteSortedY.length - 1, Math.ceil(finiteSortedY.length * 0.98))]
        : defaultHalf);
    const ySpan = Math.max(2, yMaxRaw - yMinRaw);
    const yPad = ySpan * 0.08;
    const yMin = spec.yMin ?? yMinRaw - (yMinRaw >= 0 && yMinRaw < 1 ? yMinRaw : yPad * 0.4);
    const yMax = spec.yMax ?? yMaxRaw + yPad * 0.6;
    const finalYMax = yMax <= yMin ? yMin + 10 : yMax;
    const finalYSpan = finalYMax - yMin;

    // Split function points into continuous segments (avoiding vertical asymptote lines!)
    for (const item of rawFunctionPts) {
      const segments: Array<Array<{ x: number; y: number }>> = [];
      let current: Array<{ x: number; y: number }> = [];
      const jumpThreshold = Math.max(finalYSpan * 1.45, 12);

      for (const pt of item.rawPts) {
        if (!pt || Math.abs(pt.y) > finalYSpan * 25 + Math.abs(yMin) + Math.abs(finalYMax)) {
          if (current.length >= 2) segments.push(current);
          current = [];
          continue;
        }
        if (current.length > 0) {
          const prev = current[current.length - 1];
          const dy = Math.abs(pt.y - prev.y);
          const dx = Math.abs(pt.x - prev.x);
          const signFlip = (prev.y > 0 && pt.y < 0) || (prev.y < 0 && pt.y > 0);
          if (!item.isParametricOrPolar && (dy > jumpThreshold || (signFlip && dy > finalYSpan * 0.8 && dx < (xMax - xMin) * 0.05))) {
            if (current.length >= 2) segments.push(current);
            current = [pt];
            continue;
          }
        }
        current.push(pt);
      }
      if (current.length >= 2) segments.push(current);

      let arrowPoint: { x: number; y: number; dx: number; dy: number } | null = null;
      if (item.isParametricOrPolar && segments.length > 0 && segments[0].length > 12) {
        const seg = segments[0];
        const mid = Math.floor(seg.length * 0.55);
        arrowPoint = {
          x: seg[mid].x,
          y: seg[mid].y,
          dx: seg[mid + 1].x - seg[mid - 1].x,
          dy: seg[mid + 1].y - seg[mid - 1].y,
        };
      }

      sampledFunctions.push({
        label: item.label,
        color: item.color,
        dashed: item.dashed,
        segments,
        leftMarker: item.leftMarker,
        rightMarker: item.rightMarker,
        arrowPoint,
      });
    }

    return {
      mode: 'numeric' as const,
      categories: [] as string[],
      xMin,
      xMax,
      yMin,
      yMax: finalYMax,
      sampledFunctions,
    };
  }, [spec, sliderValues]);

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
      spec.chartType === 'polar' ||
      spec.chartType === 'parametric' ||
      spec.chartType === 'slope_field' ||
      spec.chartType === 'vector_field_2d' ||
      spec.chartType === 'contour_plot' ||
      (computed.xMin < 0 && computed.xMax > 0 && computed.yMin < 0 && computed.yMax > 0));

  const zeroX = toSvgX(0);
  const zeroY = toSvgY(0);
  const hasZeroX = computed.mode === 'numeric' && computed.xMin < 0 && computed.xMax > 0;
  const hasZeroY = computed.yMin < 0 && computed.yMax > 0;

  // Shaded Regions (Area under curve / between two curves, split positive vs negative)
  const shadedPolygons = useMemo(() => {
    if (computed.mode !== 'numeric' || !spec.shadedRegions?.length) return [];
    const out: Array<{
      label?: string;
      integralValue: number | null;
      hideValue: boolean;
      posColor: string;
      negColor: string;
      opacity: number;
      strips: Array<{ d: string; positive: boolean }>;
    }> = [];

    for (let rIdx = 0; rIdx < spec.shadedRegions.length; rIdx++) {
      const reg = spec.shadedRegions[rIdx];
      const a = Math.max(computed.xMin, reg.xMin);
      const b = Math.min(computed.xMax, reg.xMax);
      if (b <= a) continue;

      const steps = 110;
      const dx = (b - a) / steps;
      const samples: Array<{ x: number; u: number; l: number }> = [];
      for (let i = 0; i <= steps; i++) {
        const x = a + i * dx;
        const u = evaluateMultivariableExpression(reg.upperExpr, { ...sliderValues, x });
        const l = reg.lowerExpr
          ? evaluateMultivariableExpression(reg.lowerExpr, { ...sliderValues, x })
          : 0;
        if (u !== null && l !== null && Number.isFinite(u) && Number.isFinite(l)) {
          samples.push({ x, u, l });
        }
      }
      if (samples.length < 2) continue;

      const strips: Array<{ d: string; positive: boolean }> = [];
      let curPositive = samples[0].u >= samples[0].l;
      let chunk: Array<{ x: number; u: number; l: number }> = [samples[0]];

      const flushChunk = (pts: Array<{ x: number; u: number; l: number }>, pos: boolean) => {
        if (pts.length < 2) return;
        const top = pts
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(p.x).toFixed(1)} ${toSvgY(p.u).toFixed(1)}`)
          .join(' ');
        const bottom = [...pts]
          .reverse()
          .map((p) => `L ${toSvgX(p.x).toFixed(1)} ${toSvgY(p.l).toFixed(1)}`)
          .join(' ');
        strips.push({ d: `${top} ${bottom} Z`, positive: pos });
      };

      for (let i = 1; i < samples.length; i++) {
        const s = samples[i];
        const pos = s.u >= s.l;
        if (pos !== curPositive) {
          // Interpolate crossing point for clean split
          const prev = samples[i - 1];
          const d0 = prev.u - prev.l;
          const d1 = s.u - s.l;
          const denom = d0 - d1;
          if (Math.abs(denom) > 1e-9) {
            const t = Math.max(0, Math.min(1, d0 / denom));
            const xc = prev.x + t * (s.x - prev.x);
            const yc = prev.u + t * (s.u - prev.u);
            chunk.push({ x: xc, u: yc, l: yc });
            flushChunk(chunk, curPositive);
            chunk = [{ x: xc, u: yc, l: yc }, s];
          } else {
            flushChunk(chunk, curPositive);
            chunk = [s];
          }
          curPositive = pos;
        } else {
          chunk.push(s);
        }
      }
      flushChunk(chunk, curPositive);

      const integralValue = numericalDefiniteIntegral(
        reg.upperExpr,
        reg.lowerExpr,
        reg.xMin,
        reg.xMax,
        sliderValues
      );

      out.push({
        label: reg.label,
        integralValue,
        hideValue: Boolean(reg.hideValue || hideNumericAnswers),
        posColor: reg.color || DEFAULT_COLORS[rIdx % DEFAULT_COLORS.length],
        negColor: reg.negColor || '#F87171',
        opacity: reg.opacity ?? 0.28,
        strips,
      });
    }
    return out;
  }, [spec.shadedRegions, computed, sliderValues, hideNumericAnswers]);

  // Riemann Sums
  const riemannData = useMemo(() => {
    if (computed.mode !== 'numeric' || !spec.riemannSums) return null;
    const r = spec.riemannSums;
    const n = riemannNOverride ?? r.n;
    return {
      ...computeRiemannSum(r.expr, r.xMin, r.xMax, n, r.rule, sliderValues),
      rule: r.rule,
      n,
      color: r.color || '#E8A838',
    };
  }, [spec.riemannSums, computed.mode, riemannNOverride, sliderValues]);

  // Tangent / Secant lines
  const tangentData = useMemo(() => {
    if (computed.mode !== 'numeric' || !spec.tangentLines?.length) return [];
    return spec.tangentLines
      .map((tl, idx) => {
        const y0 = evaluateMultivariableExpression(tl.expr, { ...sliderValues, x: tl.atX });
        if (y0 === null) return null;

        let slope: number | null = null;
        let p2: { x: number; y: number } | null = null;

        if (tl.secantToX !== undefined && Math.abs(tl.secantToX - tl.atX) > 1e-6) {
          const y1 = evaluateMultivariableExpression(tl.expr, {
            ...sliderValues,
            x: tl.secantToX,
          });
          if (y1 === null) return null;
          slope = (y1 - y0) / (tl.secantToX - tl.atX);
          p2 = { x: tl.secantToX, y: y1 };
        } else {
          slope = numericalDerivative1D(tl.expr, tl.atX, sliderValues);
        }

        if (slope === null || !Number.isFinite(slope)) return null;
        const xLeft = computed.xMin;
        const xRight = computed.xMax;
        return {
          xLeft,
          yLeft: y0 + slope * (xLeft - tl.atX),
          xRight,
          yRight: y0 + slope * (xRight - tl.atX),
          atX: tl.atX,
          atY: y0,
          p2,
          slope,
          color: tl.color || '#34D399',
          label: tl.label || (p2 ? 'Secant' : `f'(${tl.atX.toFixed(1)}) = ${slope.toFixed(2)}`),
          idx,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [spec.tangentLines, computed, sliderValues]);

  // 2D Slope Field + RK4 Integral Curve
  const slopeFieldData = useMemo(() => {
    if (computed.mode !== 'numeric' || !spec.slopeField) return null;
    const sf = spec.slopeField;
    const cols = Math.min(24, Math.max(10, sf.gridDensity ?? 16));
    const rows = Math.round(cols * (plotH / plotW));
    const ticks: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const tickPx = Math.min(plotW / cols, plotH / rows) * 0.36;

    for (let ix = 0; ix < cols; ix++) {
      const x = computed.xMin + ((ix + 0.5) / cols) * (computed.xMax - computed.xMin);
      for (let iy = 0; iy < rows; iy++) {
        const y = computed.yMin + ((iy + 0.5) / rows) * (computed.yMax - computed.yMin);
        const slope = evaluateMultivariableExpression(sf.dydxExpr, { ...sliderValues, x, y });
        if (slope === null || !Number.isFinite(slope)) continue;
        // Convert slope dy/dx into SVG pixel angle
        const pxSlope = -slope * ((plotH / (computed.yMax - computed.yMin)) / (plotW / (computed.xMax - computed.xMin)));
        const angle = Math.atan(pxSlope);
        const cx = toSvgX(x);
        const cy = toSvgY(y);
        const dx = Math.cos(angle) * tickPx;
        const dy = Math.sin(angle) * tickPx;
        ticks.push({ x1: cx - dx, y1: cy - dy, x2: cx + dx, y2: cy + dy });
      }
    }

    const activeSeed = customSlopeSeed || sf.solutionCurve;
    const curvePts = activeSeed
      ? computeSlopeFieldIntegralCurve(
          sf.dydxExpr,
          activeSeed.x0,
          activeSeed.y0,
          computed.xMin,
          computed.xMax,
          computed.yMin,
          computed.yMax,
          sliderValues
        )
      : [];

    return {
      ticks,
      curvePts,
      seed: activeSeed,
      color: sf.color || '#60A5FA',
    };
  }, [spec.slopeField, computed, sliderValues, customSlopeSeed]);

  // 2D Vector Field
  const vectorFieldData = useMemo(() => {
    if (computed.mode !== 'numeric' || !spec.vectorField2D) return null;
    const vf = spec.vectorField2D;
    const cols = Math.min(18, Math.max(8, vf.gridDensity ?? 13));
    const rows = Math.max(6, Math.round(cols * (plotH / plotW)));
    const arrows: Array<{
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
    }> = [];

    const samples: Array<{
      x: number;
      y: number;
      p: number;
      q: number;
      mag: number;
      div: number;
      curlZ: number;
    }> = [];

    let maxMag = 1e-6;
    let maxAbsDiv = 1e-6;
    let maxAbsCurl = 1e-6;

    for (let ix = 0; ix < cols; ix++) {
      const x = computed.xMin + ((ix + 0.5) / cols) * (computed.xMax - computed.xMin);
      for (let iy = 0; iy < rows; iy++) {
        const y = computed.yMin + ((iy + 0.5) / rows) * (computed.yMax - computed.yMin);
        const res = analyzeVectorField2D(vf.pExpr, vf.qExpr, x, y, sliderValues);
        if (!res) continue;
        samples.push({ x, y, ...res });
        if (res.mag > maxMag) maxMag = res.mag;
        if (Math.abs(res.div) > maxAbsDiv) maxAbsDiv = Math.abs(res.div);
        if (Math.abs(res.curlZ) > maxAbsCurl) maxAbsCurl = Math.abs(res.curlZ);
      }
    }

    const maxLenPx = Math.min(plotW / cols, plotH / rows) * 0.72;
    const colorMode = vf.colorMode || 'magnitude';

    for (const s of samples) {
      if (s.mag < 1e-7) continue;
      const sx = s.p * (plotW / (computed.xMax - computed.xMin));
      const sy = -s.q * (plotH / (computed.yMax - computed.yMin));
      const pxMag = Math.hypot(sx, sy) || 1;
      const scaleLen = maxLenPx * (0.28 + 0.72 * Math.min(1, s.mag / maxMag));
      const cx = toSvgX(s.x);
      const cy = toSvgY(s.y);
      const x2 = cx + (sx / pxMag) * scaleLen;
      const y2 = cy + (sy / pxMag) * scaleLen;

      let t = s.mag / maxMag;
      if (colorMode === 'divergence') t = 0.5 + 0.5 * (s.div / maxAbsDiv);
      if (colorMode === 'curl') t = 0.5 + 0.5 * (s.curlZ / maxAbsCurl);

      arrows.push({ x1: cx, y1: cy, x2, y2, color: lerpColorHex(t) });
    }

    return { arrows, maxMag };
  }, [spec.vectorField2D, computed, sliderValues]);

  // Animated 2D Vector Field Particles
  useEffect(() => {
    if (!particlesPlaying || !spec.vectorField2D) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setParticlePhase((p) => (p + dt) % 1000);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [particlesPlaying, spec.vectorField2D]);

  const flowParticles = useMemo(() => {
    if (!particlesPlaying || computed.mode !== 'numeric' || !spec.vectorField2D) return [];
    const vf = spec.vectorField2D;
    const dots: Array<{ cx: number; cy: number; opacity: number }> = [];
    const cols = 7;
    const rows = 4;
    const cycle = particlePhase % 2.4;

    for (let ix = 0; ix < cols; ix++) {
      for (let iy = 0; iy < rows; iy++) {
        let px = computed.xMin + ((ix + 0.5) / cols) * (computed.xMax - computed.xMin);
        let py = computed.yMin + ((iy + 0.5) / rows) * (computed.yMax - computed.yMin);
        const dt = cycle * 0.22;
        const v = analyzeVectorField2D(vf.pExpr, vf.qExpr, px, py, sliderValues);
        if (!v || v.mag < 1e-6) continue;
        const norm = Math.max(1, v.mag);
        px += (v.p / norm) * dt * 1.4;
        py += (v.q / norm) * dt * 1.4;
        if (px < computed.xMin || px > computed.xMax || py < computed.yMin || py > computed.yMax) {
          continue;
        }
        const fade = Math.sin((cycle / 2.4) * Math.PI);
        dots.push({ cx: toSvgX(px), cy: toSvgY(py), opacity: Math.max(0.15, fade) });
      }
    }
    return dots;
  }, [particlesPlaying, particlePhase, spec.vectorField2D, computed, sliderValues]);

  // 2D Contour Plot (Level Curves + Lagrange constraint + Gradient vector)
  const contourData = useMemo(() => {
    if (computed.mode !== 'numeric' || !spec.contourPlot) return null;
    const cp = spec.contourPlot;
    const nx = 36;
    const ny = 24;
    const xs = Array.from({ length: nx }, (_, i) => computed.xMin + (i / (nx - 1)) * (computed.xMax - computed.xMin));
    const ys = Array.from({ length: ny }, (_, j) => computed.yMin + (j / (ny - 1)) * (computed.yMax - computed.yMin));

    const grid: (number | null)[][] = [];
    const vals: number[] = [];
    for (let j = 0; j < ny; j++) {
      const row: (number | null)[] = [];
      for (let i = 0; i < nx; i++) {
        const z = evaluateMultivariableExpression(cp.zExpr, { ...sliderValues, x: xs[i], y: ys[j] });
        row.push(z);
        if (z !== null && Number.isFinite(z)) vals.push(z);
      }
      grid.push(row);
    }
    if (vals.length === 0) return null;
    const zMin = Math.min(...vals);
    const zMax = Math.max(...vals);
    const numLevels = Math.min(16, Math.max(4, cp.levels ?? 9));

    const contours: Array<{ level: number; color: string; d: string }> = [];
    for (let k = 1; k <= numLevels; k++) {
      const t = k / (numLevels + 1);
      const level = zMin + t * (zMax - zMin);
      const segs = extractContourSegments(grid, xs, ys, level);
      if (segs.length === 0) continue;
      const d = segs
        .map(
          ([x1, y1, x2, y2]) =>
            `M ${toSvgX(x1).toFixed(1)} ${toSvgY(y1).toFixed(1)} L ${toSvgX(x2).toFixed(1)} ${toSvgY(y2).toFixed(1)}`
        )
        .join(' ');
      contours.push({ level, color: cp.color || lerpColorHex(t), d });
    }

    let constraintPath = '';
    if (cp.constraintExpr) {
      const cGrid: (number | null)[][] = ys.map((y) =>
        xs.map((x) => evaluateMultivariableExpression(cp.constraintExpr!, { ...sliderValues, x, y }))
      );
      const segs = extractContourSegments(cGrid, xs, ys, 0);
      constraintPath = segs
        .map(
          ([x1, y1, x2, y2]) =>
            `M ${toSvgX(x1).toFixed(1)} ${toSvgY(y1).toFixed(1)} L ${toSvgX(x2).toFixed(1)} ${toSvgY(y2).toFixed(1)}`
        )
        .join(' ');
    }

    let gradientArrow: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      fx: number;
      fy: number;
      z: number;
    } | null = null;
    if (cp.showGradientAt) {
      const [gx, gy] = cp.showGradientAt;
      const g = computeGradient2D(cp.zExpr, gx, gy, sliderValues);
      if (g) {
        const sx = g.fx * (plotW / (computed.xMax - computed.xMin));
        const sy = -g.fy * (plotH / (computed.yMax - computed.yMin));
        const pxMag = Math.hypot(sx, sy) || 1;
        const len = Math.min(58, Math.max(24, pxMag * 0.25));
        const x1 = toSvgX(gx);
        const y1 = toSvgY(gy);
        gradientArrow = {
          x1,
          y1,
          x2: x1 + (sx / pxMag) * len,
          y2: y1 + (sy / pxMag) * len,
          fx: g.fx,
          fy: g.fy,
          z: g.z,
        };
      }
    }

    return { contours, constraintPath, gradientArrow };
  }, [spec.contourPlot, computed, sliderValues]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || computed.mode !== 'numeric' || !spec.slopeField) return;
    const rect = svgRef.current.getBoundingClientRect();
    const rawX = (e.clientX - rect.left) * (width / rect.width);
    const rawY = (e.clientY - rect.top) * (height / rect.height);
    if (rawX < pad.left || rawX > pad.left + plotW || rawY < pad.top || rawY > pad.top + plotH) return;
    const x0 = computed.xMin + ((rawX - pad.left) / plotW) * (computed.xMax - computed.xMin);
    const y0 = computed.yMax - ((rawY - pad.top) / plotH) * (computed.yMax - computed.yMin);
    setCustomSlopeSeed({ x0, y0 });
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current || computed.mode !== 'numeric') return;
    const rect = svgRef.current.getBoundingClientRect();
    const rawX = (e.clientX - rect.left) * (width / rect.width);
    const rawY = (e.clientY - rect.top) * (height / rect.height);
    if (rawX < pad.left || rawX > pad.left + plotW || rawY < pad.top || rawY > pad.top + plotH) {
      setHoverInfo(null);
      return;
    }

    const dataX = computed.xMin + ((rawX - pad.left) / plotW) * (computed.xMax - computed.xMin);
    const dataY = computed.yMax - ((rawY - pad.top) / plotH) * (computed.yMax - computed.yMin);

    if (spec.vectorField2D) {
      const vf = analyzeVectorField2D(
        spec.vectorField2D.pExpr,
        spec.vectorField2D.qExpr,
        dataX,
        dataY,
        sliderValues
      );
      if (vf) {
        const extra = hideNumericAnswers
          ? ''
          : ` · div=${vf.div.toFixed(2)} · curl=${vf.curlZ.toFixed(2)}`;
        setHoverInfo({
          svgX: rawX,
          svgY: rawY,
          xLabel: dataX.toFixed(2),
          yLabel: dataY.toFixed(2),
          readoutText: `(${dataX.toFixed(2)}, ${dataY.toFixed(2)}) · F=⟨${vf.p.toFixed(2)}, ${vf.q.toFixed(2)}⟩${extra}`,
        });
      }
      return;
    }

    if (spec.contourPlot) {
      const g = computeGradient2D(spec.contourPlot.zExpr, dataX, dataY, sliderValues);
      if (g) {
        setHoverInfo({
          svgX: rawX,
          svgY: rawY,
          xLabel: dataX.toFixed(2),
          yLabel: dataY.toFixed(2),
          readoutText: hideNumericAnswers
            ? `(${dataX.toFixed(2)}, ${dataY.toFixed(2)}) · f=${g.z.toFixed(2)}`
            : `(${dataX.toFixed(2)}, ${dataY.toFixed(2)}) · f=${g.z.toFixed(2)} · ∇f=⟨${g.fx.toFixed(2)}, ${g.fy.toFixed(2)}⟩`,
        });
      }
      return;
    }

    if (spec.slopeField) {
      const slope = evaluateMultivariableExpression(spec.slopeField.dydxExpr, {
        ...sliderValues,
        x: dataX,
        y: dataY,
      });
      if (slope !== null) {
        setHoverInfo({
          svgX: rawX,
          svgY: rawY,
          xLabel: dataX.toFixed(2),
          yLabel: dataY.toFixed(2),
          readoutText: `(${dataX.toFixed(2)}, ${dataY.toFixed(2)}) · dy/dx = ${slope.toFixed(2)}`,
        });
      }
      return;
    }

    const parts: string[] = [];
    let snapY: number | undefined;
    let snapColor: string | undefined;

    if (spec.functions) {
      spec.functions.forEach((fn, idx) => {
        if ((fn.exprType || spec.chartType) === 'polar' || (fn.exprType || spec.chartType) === 'parametric') {
          return;
        }
        if (fn.xMin !== undefined && dataX < fn.xMin) return;
        if (fn.xMax !== undefined && dataX > fn.xMax) return;
        const y = evaluateDerivativeOrder1D(fn.expr, dataX, fn.derivativeOrder ?? 0, sliderValues);
        if (y !== null && Number.isFinite(y)) {
          const col = fn.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
          parts.push(`${fn.label || fn.expr}: ${y.toFixed(2)}`);
          if (snapY === undefined) {
            snapY = y;
            snapColor = col;
          }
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
          const col = s.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length];
          parts.push(`${s.label}: ${nearest.y.toFixed(2)}`);
          if (snapY === undefined) {
            snapY = nearest.y;
            snapColor = col;
          }
        }
      });
    }

    if (parts.length > 0) {
      setHoverInfo({
        svgX: rawX,
        svgY: snapY !== undefined ? toSvgY(snapY) : rawY,
        xLabel: dataX.toFixed(2),
        readoutText: `x=${dataX.toFixed(2)} · ${parts.join(' · ')}`,
        snapY,
        snapColor,
      });
    } else {
      setHoverInfo(null);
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

  const clipId = useMemo(
    () => `plot-clip-${Math.random().toString(36).slice(2, 9)}`,
    []
  );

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
          {spec.vectorField2D && (
            <button
              type="button"
              onClick={() => setParticlesPlaying((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#34D399] transition-colors"
            >
              {particlesPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {particlesPlaying ? (isId ? 'Jeda Aliran' : 'Pause Flow') : isId ? 'Aliran' : 'Flow'}
            </button>
          )}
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
          className={`w-full h-auto max-h-[360px] select-none rounded-lg bg-[#0E0F11] ${
            spec.slopeField ? 'cursor-crosshair' : ''
          }`}
          onClick={handleSvgClick}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={pad.left} y={pad.top} width={plotW} height={plotH} />
            </clipPath>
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
            <marker
              id="vec-head-emerald"
              markerWidth="6"
              markerHeight="6"
              refX="5"
              refY="3"
              orient="auto"
            >
              <polygon points="0 0, 6 3, 0 6" fill="#34D399" />
            </marker>
            <marker
              id="vec-head-amber"
              markerWidth="7"
              markerHeight="7"
              refX="5"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 7 3.5, 0 7" fill="#FBBF24" />
            </marker>
          </defs>

          {/* Subtle Quadrant Watermarks */}
          {isCartesian && hasZeroX && hasZeroY && !spec.contourPlot && !spec.vectorField2D && (
            <g opacity="0.22" fontSize="10" fontFamily="JetBrains Mono, monospace" fill="#94969C">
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

          {/* Polar concentric guide circles */}
          {spec.chartType === 'polar' && computed.mode === 'numeric' && hasZeroX && hasZeroY && (
            <g opacity="0.25" stroke="#4B505B" strokeDasharray="3 3" fill="none">
              {[1, 2, 3].map((ring) => {
                const rx =
                  (ring / 3) *
                  Math.min(
                    Math.abs(toSvgX(computed.xMax) - zeroX),
                    Math.abs(toSvgY(computed.yMin) - zeroY)
                  );
                return <ellipse key={ring} cx={zeroX} cy={zeroY} rx={rx} ry={rx * (plotH / plotW)} />;
              })}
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
                x={
                  isCartesian && hasZeroX
                    ? Math.max(pad.left + 28, Math.min(pad.left + plotW - 12, zeroX - 8))
                    : pad.left - 8
                }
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
                y={
                  isCartesian && hasZeroY
                    ? Math.min(pad.top + plotH - 6, Math.max(pad.top + 14, zeroY + 14))
                    : pad.top + plotH + 16
                }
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

          {/* Zero axes */}
          {hasZeroX && (
            <g>
              <line
                x1={zeroX}
                y1={pad.top + 2}
                x2={zeroX}
                y2={pad.top + plotH - 2}
                stroke={isCartesian ? '#E8A838' : '#4B505B'}
                strokeWidth={isCartesian ? '1.6' : '1.4'}
                strokeOpacity={spec.contourPlot || spec.vectorField2D ? 0.55 : 0.9}
                markerStart={isCartesian ? 'url(#kartesius-arrow-start)' : undefined}
                markerEnd={isCartesian ? 'url(#kartesius-arrow-end)' : undefined}
              />
              {isCartesian && (
                <text x={zeroX + 9} y={pad.top + 12} fill="#F4F3EF" fontSize="10" fontWeight="700">
                  +Y
                </text>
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
                strokeWidth={isCartesian ? '1.6' : '1.4'}
                strokeOpacity={spec.contourPlot || spec.vectorField2D ? 0.55 : 0.9}
                markerStart={isCartesian ? 'url(#kartesius-arrow-start)' : undefined}
                markerEnd={isCartesian ? 'url(#kartesius-arrow-end)' : undefined}
              />
              {isCartesian && (
                <text
                  x={pad.left + plotW - 6}
                  y={zeroY - 7}
                  textAnchor="end"
                  fill="#F4F3EF"
                  fontSize="10"
                  fontWeight="700"
                >
                  +X
                </text>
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
              O
            </text>
          )}

          {/* Clipped Plot Area */}
          <g clipPath={`url(#${clipId})`}>
            {/* 2D Contour Level Curves */}
            {contourData && (
              <g>
                {contourData.contours.map((c, idx) => (
                  <path
                    key={`cnt-${idx}`}
                    d={c.d}
                    fill="none"
                    stroke={c.color}
                    strokeWidth="1.6"
                    strokeOpacity="0.85"
                  />
                ))}
                {contourData.constraintPath && (
                  <path
                    d={contourData.constraintPath}
                    fill="none"
                    stroke="#F87171"
                    strokeWidth="2.4"
                    strokeDasharray="6 3"
                  />
                )}
                {contourData.gradientArrow && (
                  <g>
                    <line
                      x1={contourData.gradientArrow.x1}
                      y1={contourData.gradientArrow.y1}
                      x2={contourData.gradientArrow.x2}
                      y2={contourData.gradientArrow.y2}
                      stroke="#FBBF24"
                      strokeWidth="2.4"
                      markerEnd="url(#vec-head-amber)"
                    />
                    <circle
                      cx={contourData.gradientArrow.x1}
                      cy={contourData.gradientArrow.y1}
                      r={4}
                      fill="#FBBF24"
                    />
                    {!hideNumericAnswers && (
                      <text
                        x={contourData.gradientArrow.x2 + 6}
                        y={contourData.gradientArrow.y2 - 4}
                        fill="#FDE68A"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ∇f
                      </text>
                    )}
                  </g>
                )}
              </g>
            )}

            {/* Shaded Integral Regions */}
            {shadedPolygons.map((reg, rIdx) => (
              <g key={`shade-${rIdx}`}>
                {reg.strips.map((st, sIdx) => (
                  <path
                    key={sIdx}
                    d={st.d}
                    fill={st.positive ? reg.posColor : reg.negColor}
                    fillOpacity={reg.opacity}
                  />
                ))}
              </g>
            ))}

            {/* Riemann Sums */}
            {riemannData &&
              riemannData.partitions.map((rect, pIdx) => {
                const xL = toSvgX(rect.x0);
                const xR = toSvgX(rect.x1);
                const y0 = toSvgY(0);
                const yL = toSvgY(rect.heightLeft);
                const yR = toSvgY(rect.heightRight);
                const pos = rect.areaContribution >= 0;
                const fillCol = pos ? riemannData.color : '#F87171';

                if (riemannData.rule === 'trapezoid') {
                  const pts = `${xL.toFixed(1)},${y0.toFixed(1)} ${xL.toFixed(1)},${yL.toFixed(1)} ${xR.toFixed(1)},${yR.toFixed(1)} ${xR.toFixed(1)},${y0.toFixed(1)}`;
                  return (
                    <polygon
                      key={`rie-${pIdx}`}
                      points={pts}
                      fill={fillCol}
                      fillOpacity={0.28}
                      stroke={fillCol}
                      strokeWidth="1.2"
                    />
                  );
                }
                const topY = Math.min(y0, yL);
                const h = Math.max(1, Math.abs(y0 - yL));
                return (
                  <rect
                    key={`rie-${pIdx}`}
                    x={xL}
                    y={topY}
                    width={Math.max(1, xR - xL)}
                    height={h}
                    fill={fillCol}
                    fillOpacity={0.28}
                    stroke={fillCol}
                    strokeWidth="1.2"
                  />
                );
              })}

            {/* Slope Field Ticks + RK4 Solution Curve */}
            {slopeFieldData && (
              <g>
                {slopeFieldData.ticks.map((t, idx) => (
                  <line
                    key={`sf-${idx}`}
                    x1={t.x1}
                    y1={t.y1}
                    x2={t.x2}
                    y2={t.y2}
                    stroke="#64748B"
                    strokeWidth="1.35"
                    strokeLinecap="round"
                  />
                ))}
                {slopeFieldData.curvePts.length > 1 && (
                  <path
                    d={slopeFieldData.curvePts
                      .map(
                        (p, idx) =>
                          `${idx === 0 ? 'M' : 'L'} ${toSvgX(p.x).toFixed(1)} ${toSvgY(p.y).toFixed(1)}`
                      )
                      .join(' ')}
                    fill="none"
                    stroke={slopeFieldData.color}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                )}
                {slopeFieldData.seed && (
                  <circle
                    cx={toSvgX(slopeFieldData.seed.x0)}
                    cy={toSvgY(slopeFieldData.seed.y0)}
                    r={4.5}
                    fill="#E8A838"
                    stroke="#0E0F11"
                    strokeWidth="1.5"
                  />
                )}
              </g>
            )}

            {/* 2D Vector Field Arrows + Green's Theorem Loop + Flow Dots */}
            {vectorFieldData && (
              <g>
                {vectorFieldData.arrows.map((a, idx) => {
                  const angle = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
                  const headLen = 5.5;
                  const hx1 = a.x2 - headLen * Math.cos(angle - Math.PI / 6);
                  const hy1 = a.y2 - headLen * Math.sin(angle - Math.PI / 6);
                  const hx2 = a.x2 - headLen * Math.cos(angle + Math.PI / 6);
                  const hy2 = a.y2 - headLen * Math.sin(angle + Math.PI / 6);
                  return (
                    <g key={`vf-${idx}`}>
                      <line
                        x1={a.x1}
                        y1={a.y1}
                        x2={a.x2}
                        y2={a.y2}
                        stroke={a.color}
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                      <polygon
                        points={`${a.x2.toFixed(1)},${a.y2.toFixed(1)} ${hx1.toFixed(1)},${hy1.toFixed(1)} ${hx2.toFixed(1)},${hy2.toFixed(1)}`}
                        fill={a.color}
                      />
                    </g>
                  );
                })}

                {spec.vectorField2D?.highlightClosedCurve && (() => {
                  const hc = spec.vectorField2D.highlightClosedCurve;
                  const [cx, cy] = hc.center || [0, 0];
                  if (hc.shape === 'rect') {
                    const w = hc.width ?? 2;
                    const h = hc.height ?? 2;
                    const xL = toSvgX(cx - w / 2);
                    const yT = toSvgY(cy + h / 2);
                    const xR = toSvgX(cx + w / 2);
                    const yB = toSvgY(cy - h / 2);
                    return (
                      <rect
                        x={xL}
                        y={yT}
                        width={Math.abs(xR - xL)}
                        height={Math.abs(yB - yT)}
                        fill="#E8A838"
                        fillOpacity="0.08"
                        stroke="#E8A838"
                        strokeWidth="2.2"
                        strokeDasharray="6 3"
                      />
                    );
                  }
                  const rad = hc.radius ?? 2;
                  const rx = Math.abs(toSvgX(cx + rad) - toSvgX(cx));
                  const ry = Math.abs(toSvgY(cy + rad) - toSvgY(cy));
                  return (
                    <ellipse
                      cx={toSvgX(cx)}
                      cy={toSvgY(cy)}
                      rx={rx}
                      ry={ry}
                      fill="#E8A838"
                      fillOpacity="0.08"
                      stroke="#E8A838"
                      strokeWidth="2.2"
                      strokeDasharray="6 3"
                    />
                  );
                })()}

                {flowParticles.map((pt, idx) => (
                  <circle
                    key={`fp-${idx}`}
                    cx={pt.cx}
                    cy={pt.cy}
                    r={2.4}
                    fill="#FDE68A"
                    fillOpacity={pt.opacity}
                  />
                ))}
              </g>
            )}

            {/* Asymptotes */}
            {computed.mode === 'numeric' &&
              spec.asymptotes?.map((asy, idx) => {
                const col = asy.color || '#F87171';
                if (asy.axis === 'x') {
                  const ax = toSvgX(asy.value);
                  return (
                    <g key={`asy-${idx}`}>
                      <line
                        x1={ax}
                        y1={pad.top}
                        x2={ax}
                        y2={pad.top + plotH}
                        stroke={col}
                        strokeWidth="1.5"
                        strokeDasharray="5 4"
                        strokeOpacity="0.8"
                      />
                      {asy.label && (
                        <text x={ax + 5} y={pad.top + 16} fill={col} fontSize="10" fontFamily="JetBrains Mono, monospace">
                          {asy.label}
                        </text>
                      )}
                    </g>
                  );
                }
                const ay = toSvgY(asy.value);
                return (
                  <g key={`asy-${idx}`}>
                    <line
                      x1={pad.left}
                      y1={ay}
                      x2={pad.left + plotW}
                      y2={ay}
                      stroke={col}
                      strokeWidth="1.5"
                      strokeDasharray="5 4"
                      strokeOpacity="0.8"
                    />
                    {asy.label && (
                      <text x={pad.left + 8} y={ay - 5} fill={col} fontSize="10" fontFamily="JetBrains Mono, monospace">
                        {asy.label}
                      </text>
                    )}
                  </g>
                );
              })}

            {/* Tangent / Secant Lines */}
            {tangentData.map((tl) => (
              <g key={`tl-${tl.idx}`}>
                <line
                  x1={toSvgX(tl.xLeft)}
                  y1={toSvgY(tl.yLeft)}
                  x2={toSvgX(tl.xRight)}
                  y2={toSvgY(tl.yRight)}
                  stroke={tl.color}
                  strokeWidth="1.8"
                  strokeDasharray="5 3"
                />
                <circle
                  cx={toSvgX(tl.atX)}
                  cy={toSvgY(tl.atY)}
                  r={4.2}
                  fill={tl.color}
                  stroke="#0E0F11"
                  strokeWidth="1.5"
                />
                {tl.p2 && (
                  <circle
                    cx={toSvgX(tl.p2.x)}
                    cy={toSvgY(tl.p2.y)}
                    r={4.2}
                    fill={tl.color}
                    stroke="#0E0F11"
                    strokeWidth="1.5"
                  />
                )}
              </g>
            ))}

            {/* Function Curves (with discontinuity segment splitting + piecewise endpoints) */}
            {computed.sampledFunctions.map((fn, fIdx) => (
              <g key={`fn-${fIdx}`}>
                {fn.segments.map((seg, sIdx) => {
                  const pathD = seg
                    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(p.x).toFixed(2)} ${toSvgY(p.y).toFixed(2)}`)
                    .join(' ');
                  return (
                    <path
                      key={`seg-${sIdx}`}
                      d={pathD}
                      fill="none"
                      stroke={fn.color}
                      strokeWidth="2.4"
                      strokeDasharray={fn.dashed ? '6 4' : undefined}
                      strokeLinecap="round"
                    />
                  );
                })}

                {fn.arrowPoint && (() => {
                  const sx = toSvgX(fn.arrowPoint.x);
                  const sy = toSvgY(fn.arrowPoint.y);
                  const ang = (Math.atan2(-fn.arrowPoint.dy, fn.arrowPoint.dx) * 180) / Math.PI;
                  return (
                    <polygon
                      points="-5,-4 6,0 -5,4"
                      fill={fn.color}
                      transform={`translate(${sx.toFixed(1)}, ${sy.toFixed(1)}) rotate(${ang.toFixed(1)})`}
                    />
                  );
                })()}

                {fn.leftMarker && (
                  <circle
                    cx={toSvgX(fn.leftMarker.x)}
                    cy={toSvgY(fn.leftMarker.y)}
                    r={4.5}
                    fill={fn.leftMarker.open ? '#0E0F11' : fn.color}
                    stroke={fn.color}
                    strokeWidth="2"
                  />
                )}
                {fn.rightMarker && (
                  <circle
                    cx={toSvgX(fn.rightMarker.x)}
                    cy={toSvgY(fn.rightMarker.y)}
                    r={4.5}
                    fill={fn.rightMarker.open ? '#0E0F11' : fn.color}
                    stroke={fn.color}
                    strokeWidth="2"
                  />
                )}
              </g>
            ))}
          </g>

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
                    const showCoord = spec.chartType === 'cartesian' || Boolean(p.label);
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

          {/* Markers (supporting solid & hollow limit discontinuity dots!) */}
          {computed.mode === 'numeric' &&
            spec.markers &&
            spec.markers.map((m, idx) => {
              const mx = toSvgX(m.x);
              const my = toSvgY(m.y);
              if (mx < pad.left || mx > pad.left + plotW || my < pad.top - 6 || my > pad.top + plotH + 6) {
                return null;
              }
              const col = m.color || '#E8A838';
              const isHollow = m.style === 'hollow';
              return (
                <g key={`marker-${idx}`}>
                  <circle
                    cx={mx}
                    cy={my}
                    r={5.2}
                    fill={isHollow ? '#0E0F11' : col}
                    stroke={isHollow ? col : '#0E0F11'}
                    strokeWidth={isHollow ? '2.2' : '2'}
                  />
                  <text
                    x={mx}
                    y={Math.max(pad.top + 12, my - 10)}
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
              {hoverInfo.yLabel !== undefined && (
                <line
                  x1={pad.left}
                  y1={hoverInfo.svgY}
                  x2={pad.left + plotW}
                  y2={hoverInfo.svgY}
                  stroke="#E8A838"
                  strokeWidth="1"
                  strokeOpacity="0.4"
                  strokeDasharray="3 3"
                />
              )}
              {hoverInfo.snapY !== undefined && hoverInfo.snapColor && (
                <circle
                  cx={hoverInfo.svgX}
                  cy={Math.max(pad.top, Math.min(pad.top + plotH, toSvgY(hoverInfo.snapY)))}
                  r={4.5}
                  fill={hoverInfo.snapColor}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              )}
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

      {/* Interactive Calculus Controls (Riemann n slider & custom parameter sliders) */}
      {(spec.riemannSums?.interactive || (spec.interactiveSliders && spec.interactiveSliders.length > 0)) && (
        <div className="rounded-lg bg-[#0E0F11] border border-[#272A30] px-3.5 py-2.5 flex flex-wrap items-center gap-4">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#E8A838]">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{isId ? 'Kontrol Parameter' : 'Parameters'}</span>
          </div>

          {spec.riemannSums?.interactive && (
            <label className="flex items-center gap-2 text-xs text-[#D4D3CE]">
              <span className="font-mono text-[#94969C]">n =</span>
              <input
                type="range"
                min={2}
                max={48}
                step={1}
                value={riemannNOverride ?? spec.riemannSums.n}
                onChange={(e) => setRiemannNOverride(Number(e.target.value))}
                className="w-28 accent-[#E8A838]"
              />
              <span className="font-mono tabular-nums text-[#F4F3EF] w-6">
                {riemannNOverride ?? spec.riemannSums.n}
              </span>
            </label>
          )}

          {spec.interactiveSliders?.map((s) => (
            <label key={s.name} className="flex items-center gap-2 text-xs text-[#D4D3CE]">
              <span className="font-mono text-[#94969C]">{s.label || s.name} =</span>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={sliderValues[s.name] ?? s.defaultValue}
                onChange={(e) =>
                  setSliderValues((prev) => ({ ...prev, [s.name]: Number(e.target.value) }))
                }
                className="w-28 accent-[#E8A838]"
              />
              <span className="font-mono tabular-nums text-[#F4F3EF]">
                {(sliderValues[s.name] ?? s.defaultValue).toFixed(
                  s.step < 1 ? 2 : 0
                )}
              </span>
            </label>
          ))}
        </div>
      )}

      {/* Analytical Calculus Readouts (Respects hideAnswerReadout!) */}
      {(shadedPolygons.some((p) => !p.hideValue && p.integralValue !== null) ||
        (riemannData && !hideNumericAnswers) ||
        tangentData.length > 0 ||
        spec.slopeField) && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
          {shadedPolygons.map(
            (reg, idx) =>
              !reg.hideValue &&
              reg.integralValue !== null && (
                <span
                  key={`int-${idx}`}
                  className="px-2.5 py-1 rounded bg-[#0E0F11] border border-[#272A30] text-[#34D399]"
                >
                  ∫ {reg.label || 'Region'} ≈ {reg.integralValue.toFixed(3)}
                </span>
              )
          )}
          {riemannData && !hideNumericAnswers && (
            <span className="px-2.5 py-1 rounded bg-[#0E0F11] border border-[#272A30] text-[#E8A838]">
              Riemann ({riemannData.rule}, n={riemannData.n}) ≈ {riemannData.total.toFixed(3)}
            </span>
          )}
          {!hideNumericAnswers &&
            tangentData.map((tl) => (
              <span
                key={`tl-badge-${tl.idx}`}
                className="px-2.5 py-1 rounded bg-[#0E0F11] border border-[#272A30] text-[#60A5FA]"
              >
                {tl.label}
              </span>
            ))}
          {spec.slopeField && (
            <span className="text-[#94969C]">
              {isId
                ? 'Klik bidang arah untuk menggambar kurva solusi RK4'
                : 'Click slope field to trace an RK4 solution curve'}
              {slopeFieldData?.seed && !hideNumericAnswers
                ? ` · y(${slopeFieldData.seed.x0.toFixed(1)})=${slopeFieldData.seed.y0.toFixed(1)}`
                : ''}
            </span>
          )}
        </div>
      )}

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
            {hoverInfo.readoutText}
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

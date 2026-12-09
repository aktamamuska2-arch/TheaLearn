import React, { useMemo, useState } from 'react';
import { MatrixVisualSpec, UiLanguage } from '../types';
import {
  applyMatrixToPoint2D,
  determinant,
  formatNumberClean,
  formatValueLatex,
} from '../utils/matrixEngine';
import { Grid, RotateCcw } from 'lucide-react';
import { KaTeXMath } from './RichStudyText';

interface MatrixVisualPanelProps {
  spec: MatrixVisualSpec;
  isAnswered?: boolean;
  uiLang: UiLanguage;
  interactiveSandbox?: boolean;
  onChangeSandboxMatrix?: (nextMatrix: [[number, number], [number, number]]) => void;
}

const SANDBOX_PRESETS: Array<{
  labelId: string;
  labelEn: string;
  matrix: [[number, number], [number, number]];
}> = [
  { labelId: 'Identitas', labelEn: 'Identity', matrix: [[1, 0], [0, 1]] },
  { labelId: 'Rotasi 90°', labelEn: 'Rotate 90°', matrix: [[0, -1], [1, 0]] },
  { labelId: 'Refleksi y=x', labelEn: 'Reflect y=x', matrix: [[0, 1], [1, 0]] },
  { labelId: 'Refleksi Sumbu Y', labelEn: 'Reflect Y-Axis', matrix: [[-1, 0], [0, 1]] },
  { labelId: 'Dilatasi 2×', labelEn: 'Scale 2×', matrix: [[2, 0], [0, 2]] },
  { labelId: 'Shear X', labelEn: 'Shear X', matrix: [[1, 1.5], [0, 1]] },
  { labelId: 'Singular (det=0)', labelEn: 'Singular (det=0)', matrix: [[2, 1], [2, 1]] },
];

const MatrixBracketBox: React.FC<{
  matrix: number[][];
  latexCells?: string[][];
  label?: string;
  highlightRow?: number | null;
  highlightCol?: number | null;
  activeCell?: [number, number] | null;
  onCellHover?: (r: number, c: number) => void;
  masked?: boolean;
  isDeterminantBars?: boolean;
}> = ({
  matrix,
  latexCells,
  label,
  highlightRow,
  highlightCol,
  activeCell,
  onCellHover,
  masked = false,
  isDeterminantBars = false,
}) => {
  const cols = matrix[0]?.length || 1;
  return (
    <div className="inline-flex flex-col items-center gap-1.5">
      {label && (
        <span className="text-[11px] font-mono font-semibold text-[#94969C]">{label}</span>
      )}
      <div className="relative inline-flex items-stretch px-2.5 py-1.5 bg-[#14161A] rounded-lg border border-[#272A30]">
        {/* Left bracket or vertical determinant bar */}
        <div
          className={`w-1.5 border-l-2 border-[#94969C] shrink-0 ${
            isDeterminantBars ? '' : 'border-t-2 border-b-2 rounded-l-sm'
          }`}
          aria-hidden="true"
        />

        <div
          className="grid gap-1 px-2 py-0.5 font-mono text-xs sm:text-sm tabular-nums"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(2.1rem, auto))` }}
        >
          {matrix.map((row, rIdx) =>
            row.map((val, cIdx) => {
              const isRowLit = highlightRow === rIdx;
              const isColLit = highlightCol === cIdx;
              const isActive =
                activeCell && activeCell[0] === rIdx && activeCell[1] === cIdx;
              const latexCell = latexCells?.[rIdx]?.[cIdx];

              return (
                <button
                  key={`${rIdx}-${cIdx}`}
                  type="button"
                  disabled={!onCellHover || masked}
                  onMouseEnter={() => onCellHover?.(rIdx, cIdx)}
                  onClick={() => onCellHover?.(rIdx, cIdx)}
                  className={`min-w-[2.1rem] min-h-[1.8rem] px-1.5 py-0.5 rounded text-center transition-colors flex items-center justify-center ${
                    isActive
                      ? 'bg-[#E8A838]/25 text-[#E8A838] ring-1 ring-[#E8A838]'
                      : isRowLit
                      ? 'bg-[#E8A838]/15 text-[#F4F3EF]'
                      : isColLit
                      ? 'bg-[#60A5FA]/20 text-[#93C5FD]'
                      : onCellHover && !masked
                      ? 'hover:bg-[#1E2025] text-[#F4F3EF] cursor-pointer'
                      : 'text-[#F4F3EF] cursor-default'
                  }`}
                >
                  {masked ? (
                    <span className="text-[#686B73]">?</span>
                  ) : latexCell && latexCell.includes('\\frac') ? (
                    <KaTeXMath latex={latexCell} />
                  ) : (
                    <span>{formatNumberClean(val)}</span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Right bracket or vertical determinant bar */}
        <div
          className={`w-1.5 border-r-2 border-[#94969C] shrink-0 ${
            isDeterminantBars ? '' : 'border-t-2 border-b-2 rounded-r-sm'
          }`}
          aria-hidden="true"
        />
      </div>
    </div>
  );
};

export const MatrixVisualPanel: React.FC<MatrixVisualPanelProps> = ({
  spec,
  isAnswered = true,
  uiLang,
  interactiveSandbox = false,
  onChangeSandboxMatrix,
}) => {
  const isId = uiLang === 'id';
  const [selectedCell, setSelectedCell] = useState<[number, number]>([0, 0]);
  const [showOriginalGrid, setShowOriginalGrid] = useState(true);

  const activeTransformMatrix: [[number, number], [number, number]] =
    spec.kind === 'matrix_transform' ? spec.matrix : [[1, 0], [0, 1]];

  const detVal = useMemo(() => {
    if (spec.kind !== 'matrix_transform') return 1;
    try {
      return determinant(activeTransformMatrix);
    } catch {
      return spec.determinant;
    }
  }, [spec, activeTransformMatrix]);

  if (spec.kind === 'matrix_transform') {
    const hideTransformed = Boolean(spec.hideAnswerReadout && !isAnswered && !interactiveSandbox);
    const a = activeTransformMatrix[0][0];
    const b = activeTransformMatrix[0][1];
    const c = activeTransformMatrix[1][0];
    const d = activeTransformMatrix[1][1];
    const translation = spec.translation;

    const basePolygon =
      spec.polygon && spec.polygon.length >= 2
        ? spec.polygon
        : [
            { label: 'O', x: 0, y: 0 },
            { label: 'î', x: 1, y: 0 },
            { label: 'P', x: 1, y: 1 },
            { label: 'ĵ', x: 0, y: 1 },
          ];

    const transformedPolygon = basePolygon.map((pt) => {
      const [nx, ny] = applyMatrixToPoint2D(activeTransformMatrix, [pt.x, pt.y], translation);
      return { label: `${pt.label}'`, x: nx, y: ny };
    });

    const iPrime = applyMatrixToPoint2D(activeTransformMatrix, [1, 0], translation);
    const jPrime = applyMatrixToPoint2D(activeTransformMatrix, [0, 1], translation);
    const originShift = translation || [0, 0];

    // Dynamic viewport bounds around all visible points
    const allPts = [
      ...basePolygon,
      ...(hideTransformed ? [] : transformedPolygon),
      ...(hideTransformed ? [] : [{ x: iPrime[0], y: iPrime[1] }, { x: jPrime[0], y: jPrime[1] }]),
      { x: 0, y: 0 },
    ];
    const maxCoord = Math.max(
      3.5,
      ...allPts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)) + 1.1)
    );
    const bound = Math.min(12, Math.ceil(maxCoord));
    const width = 420;
    const height = 290;
    const pad = 28;
    const plotSize = Math.min(width - pad * 2, height - pad * 2);
    const cx = width / 2;
    const cy = height / 2;
    const scale = plotSize / (bound * 2);
    const toSvgX = (x: number) => cx + x * scale;
    const toSvgY = (y: number) => cy - y * scale;

    const gridStep = bound <= 5 ? 1 : 2;
    const gridTicks: number[] = [];
    for (let t = -bound; t <= bound; t += gridStep) {
      gridTicks.push(t);
    }

    const origPolyStr = basePolygon.map((p) => `${toSvgX(p.x)},${toSvgY(p.y)}`).join(' ');
    const transPolyStr = transformedPolygon
      .map((p) => `${toSvgX(p.x)},${toSvgY(p.y)}`)
      .join(' ');

    const isZeroDet = Math.abs(detVal) < 1e-8;
    const isFlipped = detVal < -1e-8;
    const polyFill = isZeroDet
      ? 'rgba(251, 191, 36, 0.2)'
      : isFlipped
      ? 'rgba(248, 113, 113, 0.16)'
      : 'rgba(52, 211, 153, 0.18)';
    const polyStroke = isZeroDet ? '#FBBF24' : isFlipped ? '#F87171' : '#34D399';

    const updateMatrixCell = (r: 0 | 1, col: 0 | 1, rawVal: string) => {
      if (!onChangeSandboxMatrix) return;
      const parsed = rawVal === '' || rawVal === '-' ? 0 : Number(rawVal);
      if (!Number.isFinite(parsed)) return;
      const next: [[number, number], [number, number]] = [
        [a, b],
        [c, d],
      ];
      next[r][col] = Math.max(-6, Math.min(6, parsed));
      onChangeSandboxMatrix(next);
    };

    return (
      <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Grid className="w-4 h-4 text-[#E8A838]" />
            <h4 className="text-xs font-display font-semibold text-[#F4F3EF]">
              {spec.title ||
                (isId ? 'Visualisasi Transformasi Matriks 2×2' : '2×2 Matrix Linear Transformation')}
            </h4>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOriginalGrid((v) => !v)}
              className="px-2.5 py-1 rounded-md bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] font-medium text-[#D4D3CE] transition-colors"
            >
              {showOriginalGrid
                ? isId
                  ? 'Sembunyikan Bentuk Asal'
                  : 'Hide Original Shape'
                : isId
                ? 'Tampilkan Bentuk Asal'
                : 'Show Original Shape'}
            </button>
            {interactiveSandbox && onChangeSandboxMatrix && (
              <button
                type="button"
                onClick={() => onChangeSandboxMatrix([[1, 0], [0, 1]])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#17191C] hover:bg-[#1E2025] border border-[#272A30] text-[11px] text-[#94969C] hover:text-[#F4F3EF] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Left: Matrix Definition + Determinant & Basis Readout */}
          <div className="lg:col-span-5 space-y-3">
            {interactiveSandbox && onChangeSandboxMatrix ? (
              <div className="rounded-lg bg-[#14161A] border border-[#272A30] p-3.5 space-y-3">
                <div className="text-[11px] font-medium text-[#94969C]">
                  {isId ? 'Ubah Entri Matriks M (2×2):' : 'Edit 2×2 Matrix Entries:'}
                </div>
                <div className="flex items-center justify-center gap-3">
                  <span className="font-mono text-sm font-bold text-[#E8A838]">M =</span>
                  <div className="inline-flex items-stretch px-2 py-1.5 bg-[#0E0F11] rounded-lg border border-[#272A30]">
                    <div className="w-1.5 border-l-2 border-t-2 border-b-2 border-[#94969C] rounded-l-sm" />
                    <div className="grid grid-cols-2 gap-2 px-2">
                      {[
                        [0, 0, a, 'a (î_x)'],
                        [0, 1, b, 'b (ĵ_x)'],
                        [1, 0, c, 'c (î_y)'],
                        [1, 1, d, 'd (ĵ_y)'],
                      ].map(([r, col, val, aria]) => (
                        <input
                          key={`${r}-${col}`}
                          type="number"
                          step="0.5"
                          min="-6"
                          max="6"
                          aria-label={String(aria)}
                          value={val}
                          onChange={(e) =>
                            updateMatrixCell(r as 0 | 1, col as 0 | 1, e.target.value)
                          }
                          className={`w-16 px-2 py-1 rounded bg-[#17191C] border border-[#272A30] focus:border-[#E8A838] text-center font-mono text-xs tabular-nums focus:outline-none ${
                            col === 0 ? 'text-[#E8A838]' : 'text-[#60A5FA]'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="w-1.5 border-r-2 border-t-2 border-b-2 border-[#94969C] rounded-r-sm" />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {SANDBOX_PRESETS.map((p, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onChangeSandboxMatrix(p.matrix)}
                      className="px-2 py-1 rounded bg-[#0E0F11] hover:bg-[#1E2025] border border-[#272A30] text-[10px] font-medium text-[#D4D3CE] transition-colors"
                    >
                      {isId ? p.labelId : p.labelEn}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-lg bg-[#14161A] border border-[#272A30] py-3 px-4">
                <KaTeXMath
                  latex={`M = \\begin{pmatrix} ${formatValueLatex(a)} & ${formatValueLatex(b)} \\\\ ${formatValueLatex(c)} & ${formatValueLatex(d)} \\end{pmatrix}${
                    translation
                      ? ` + \\begin{pmatrix} ${formatValueLatex(translation[0])} \\\\ ${formatValueLatex(translation[1])} \\end{pmatrix}`
                      : ''
                  }`}
                  displayMode
                />
              </div>
            )}

            <div className="rounded-lg bg-[#14161A] border border-[#272A30] p-3 space-y-2 text-xs">
              {hideTransformed ? (
                <p className="text-[#94969C] leading-relaxed">
                  {isId
                    ? 'Kerjakan soal terlebih dahulu untuk membuka visualisasi bayangan hasil transformasi dan faktor luas determinan.'
                    : 'Submit your answer to reveal the transformed polygon and determinant area factor.'}
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between font-mono tabular-nums">
                    <span className="text-[#94969C]">det(M) = ad - bc</span>
                    <span
                      className={`font-bold ${
                        isZeroDet
                          ? 'text-[#FBBF24]'
                          : isFlipped
                          ? 'text-[#F87171]'
                          : 'text-[#34D399]'
                      }`}
                    >
                      {formatNumberClean(detVal)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono tabular-nums text-[11px]">
                    <span className="text-[#E8A838]">î&apos; = ({formatNumberClean(iPrime[0])}, {formatNumberClean(iPrime[1])})</span>
                    <span className="text-[#60A5FA]">ĵ&apos; = ({formatNumberClean(jPrime[0])}, {formatNumberClean(jPrime[1])})</span>
                  </div>
                  <p className="text-[11px] text-[#94969C] leading-relaxed pt-1 border-t border-[#272A30]">
                    {isZeroDet
                      ? isId
                        ? 'Matriks singular (det = 0): bidang 2D kolaps menjadi garis/titik dan tidak memiliki invers.'
                        : 'Singular matrix (det = 0): 2D space collapses to a line/point and has no inverse.'
                      : isFlipped
                      ? isId
                        ? `Orientasi terbalik (refleksi) dengan faktor skala luas ${formatNumberClean(Math.abs(detVal))}×.`
                        : `Orientation reversed with ${formatNumberClean(Math.abs(detVal))}× area scaling.`
                      : isId
                      ? `Orientasi terjaga dengan faktor skala luas ${formatNumberClean(Math.abs(detVal))}×.`
                      : `Orientation preserved with ${formatNumberClean(Math.abs(detVal))}× area scaling.`}
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Right: 2D Cartesian SVG Stage */}
          <div className="lg:col-span-7 flex justify-center">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full max-w-[440px] h-auto rounded-lg bg-[#090A0C] border border-[#272A30]"
              role="img"
              aria-label={spec.title || '2D Matrix Transformation Grid'}
            >
              {/* Grid lines */}
              {gridTicks.map((t) => (
                <React.Fragment key={t}>
                  <line
                    x1={toSvgX(t)}
                    y1={pad - 10}
                    x2={toSvgX(t)}
                    y2={height - pad + 10}
                    stroke={t === 0 ? '#4B505B' : '#1B1E24'}
                    strokeWidth={t === 0 ? 1.4 : 1}
                  />
                  <line
                    x1={pad - 10}
                    y1={toSvgY(t)}
                    x2={width - pad + 10}
                    y2={toSvgY(t)}
                    stroke={t === 0 ? '#4B505B' : '#1B1E24'}
                    strokeWidth={t === 0 ? 1.4 : 1}
                  />
                  {t !== 0 && (
                    <>
                      <text
                        x={toSvgX(t)}
                        y={toSvgY(0) + 12}
                        textAnchor="middle"
                        fill="#686B73"
                        fontSize="9"
                        fontFamily="monospace"
                      >
                        {t}
                      </text>
                      <text
                        x={toSvgX(0) - 8}
                        y={toSvgY(t) + 3}
                        textAnchor="end"
                        fill="#686B73"
                        fontSize="9"
                        fontFamily="monospace"
                      >
                        {t}
                      </text>
                    </>
                  )}
                </React.Fragment>
              ))}

              {/* Original shape */}
              {showOriginalGrid && (
                basePolygon.length >= 3 ? (
                  <polygon
                    points={origPolyStr}
                    fill="rgba(148, 150, 156, 0.08)"
                    stroke="#686B73"
                    strokeWidth={1.3}
                    strokeDasharray="4 3"
                  />
                ) : (
                  basePolygon.length === 2 && (
                    <line
                      x1={toSvgX(basePolygon[0].x)}
                      y1={toSvgY(basePolygon[0].y)}
                      x2={toSvgX(basePolygon[1].x)}
                      y2={toSvgY(basePolygon[1].y)}
                      stroke="#686B73"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                  )
                )
              )}

              {/* Transformed shape & basis vectors */}
              {!hideTransformed && (
                <>
                  {transformedPolygon.length >= 3 ? (
                    <polygon
                      points={transPolyStr}
                      fill={polyFill}
                      stroke={polyStroke}
                      strokeWidth={1.8}
                    />
                  ) : (
                    transformedPolygon.length === 2 && (
                      <line
                        x1={toSvgX(transformedPolygon[0].x)}
                        y1={toSvgY(transformedPolygon[0].y)}
                        x2={toSvgX(transformedPolygon[1].x)}
                        y2={toSvgY(transformedPolygon[1].y)}
                        stroke={polyStroke}
                        strokeWidth={2}
                      />
                    )
                  )}

                  {/* Basis vector i' */}
                  <line
                    x1={toSvgX(originShift[0])}
                    y1={toSvgY(originShift[1])}
                    x2={toSvgX(iPrime[0])}
                    y2={toSvgY(iPrime[1])}
                    stroke="#E8A838"
                    strokeWidth={2.2}
                  />
                  <circle cx={toSvgX(iPrime[0])} cy={toSvgY(iPrime[1])} r={3.5} fill="#E8A838" />

                  {/* Basis vector j' */}
                  <line
                    x1={toSvgX(originShift[0])}
                    y1={toSvgY(originShift[1])}
                    x2={toSvgX(jPrime[0])}
                    y2={toSvgY(jPrime[1])}
                    stroke="#60A5FA"
                    strokeWidth={2.2}
                  />
                  <circle cx={toSvgX(jPrime[0])} cy={toSvgY(jPrime[1])} r={3.5} fill="#60A5FA" />

                  {/* Vertices labels */}
                  {transformedPolygon.map((pt, idx) => (
                    <g key={idx}>
                      <circle cx={toSvgX(pt.x)} cy={toSvgY(pt.y)} r={3} fill={polyStroke} />
                      <text
                        x={toSvgX(pt.x) + 6}
                        y={toSvgY(pt.y) - 6}
                        fill="#F4F3EF"
                        fontSize="10"
                        fontFamily="monospace"
                      >
                        {pt.label}({formatNumberClean(pt.x)},{formatNumberClean(pt.y)})
                      </text>
                    </g>
                  ))}
                </>
              )}
            </svg>
          </div>
        </div>
      </div>
    );
  }

  // kind === 'matrix_operation'
  const opSymbol =
    spec.operation === 'add'
      ? '+'
      : spec.operation === 'subtract'
      ? '−'
      : spec.operation === 'multiply'
      ? '×'
      : spec.operation === 'scalar_multiply'
      ? '·'
      : spec.operation === 'transpose'
      ? 'ᵀ'
      : spec.operation === 'inverse'
      ? '⁻¹'
      : '';

  const isMultiply = spec.operation === 'multiply' && spec.matrixB && spec.resultMatrix;
  const rSel = Math.max(0, Math.min((spec.resultMatrix?.length || 1) - 1, selectedCell[0]));
  const cSel = Math.max(0, Math.min((spec.resultMatrix?.[0]?.length || 1) - 1, selectedCell[1]));

  const dotProductFormula =
    isMultiply && isAnswered && spec.matrixB && spec.resultMatrix
      ? spec.matrixA[rSel]
          .map(
            (aVal, k) =>
              `(${formatNumberClean(aVal)})(${formatNumberClean(spec.matrixB![k][cSel])})`
          )
          .join(' + ') + ` = ${formatNumberClean(spec.resultMatrix[rSel][cSel])}`
      : null;

  return (
    <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Grid className="w-4 h-4 text-[#E8A838]" />
          <h4 className="text-xs font-display font-semibold text-[#F4F3EF]">
            {spec.title || (isId ? 'Struktur Operasi Matriks' : 'Matrix Operation Breakdown')}
          </h4>
        </div>
        <span className="text-[11px] font-mono text-[#94969C]">
          {spec.matrixA.length}×{spec.matrixA[0]?.length || 0}
          {spec.matrixB ? ` → ${spec.matrixB.length}×${spec.matrixB[0]?.length || 0}` : ''}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 py-2 overflow-x-auto">
        {spec.operation === 'scalar_multiply' && typeof spec.scalar === 'number' && (
          <span className="font-mono text-base font-bold text-[#E8A838]">
            {formatNumberClean(spec.scalar)} ×
          </span>
        )}

        <MatrixBracketBox
          matrix={spec.matrixA}
          label={spec.labelA || 'A'}
          highlightRow={isMultiply && isAnswered ? rSel : null}
          isDeterminantBars={spec.operation === 'determinant'}
        />

        {spec.matrixB && (
          <>
            <span className="font-mono text-base font-bold text-[#E8A838] px-1">
              {opSymbol}
            </span>
            <MatrixBracketBox
              matrix={spec.matrixB}
              label={spec.labelB || 'B'}
              highlightCol={isMultiply && isAnswered ? cSel : null}
            />
          </>
        )}

        {(spec.operation === 'transpose' || spec.operation === 'inverse') && (
          <span className="font-mono text-sm font-bold text-[#E8A838] -ml-1.5 self-start mt-5">
            {opSymbol}
          </span>
        )}

        <span className="font-mono text-base font-bold text-[#94969C] px-1">=</span>

        {spec.operation === 'determinant' && (
          <div className="px-4 py-2 rounded-lg bg-[#14161A] border border-[#272A30] font-mono text-sm font-bold text-[#34D399] tabular-nums">
            {isAnswered ? spec.scalarResultLatex || formatNumberClean(spec.scalarResult || 0) : '?'}
          </div>
        )}

        {spec.resultMatrix && (
          <MatrixBracketBox
            matrix={spec.resultMatrix}
            latexCells={spec.resultMatrixLatex}
            label={spec.labelResult || 'Hasil'}
            activeCell={isMultiply && isAnswered ? [rSel, cSel] : null}
            onCellHover={isMultiply ? (r, c) => setSelectedCell([r, c]) : undefined}
            masked={!isAnswered}
          />
        )}

        {spec.isSingular && isAnswered && (
          <span className="text-xs font-mono text-[#FBBF24]">
            {isId ? 'Singular (det = 0)' : 'Singular (det = 0)'}
          </span>
        )}

        {spec.cramerValues && spec.cramerValues.length > 0 && (
          <div className="px-3.5 py-2 rounded-lg bg-[#14161A] border border-[#272A30] font-mono text-xs text-[#34D399] space-y-1">
            {isAnswered ? (
              spec.cramerValues.map((cv) => (
                <div key={cv.variable}>
                  {cv.variable} = {cv.detNum}/{cv.detMain}
                </div>
              ))
            ) : (
              <span className="text-[#686B73]">x, y = ?</span>
            )}
          </div>
        )}
      </div>

      {dotProductFormula && (
        <div className="rounded-lg bg-[#14161A] border border-[#272A30] px-3.5 py-2 text-xs font-mono text-[#D4D3CE] text-center tabular-nums">
          <span className="text-[#E8A838]">
            Entri ({rSel + 1},{cSel + 1})
          </span>{' '}
          = {dotProductFormula}
        </div>
      )}

      {spec.note && (
        <p className="text-[11px] text-[#94969C] text-center">{spec.note}</p>
      )}
    </div>
  );
};

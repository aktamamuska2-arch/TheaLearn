import React, { useMemo, useState } from 'react';
import { Calculus3DSpec, ScientificGraphSpec, UiLanguage } from '../types';
import { ScientificGraphRenderer } from './ScientificGraphRenderer';
import { Calculus3DVisualPanel } from './Calculus3DVisualPanel';
import { Compass, X } from 'lucide-react';

interface CalculusMiniLabModalProps {
  isOpen: boolean;
  uiLang: UiLanguage;
  onClose: () => void;
}

type LabDimension = '2d' | '3d';

interface CalculusPreset2D {
  id: string;
  unitTag: string;
  labelId: string;
  labelEn: string;
  spec: ScientificGraphSpec;
}

interface CalculusPreset3D {
  id: string;
  unitTag: string;
  labelId: string;
  labelEn: string;
  spec: Calculus3DSpec;
}

const PRESETS_2D: CalculusPreset2D[] = [
  {
    id: 'piecewise_limits',
    unitTag: '18.01 Unit 1',
    labelId: 'Limit & Diskontinuitas (Asimtot + Hole)',
    labelEn: 'Limits & Discontinuities (Asymptote + Hole)',
    spec: {
      chartType: 'cartesian',
      title: 'f(x) = 1/(x - 1) & Piecewise Step Limit',
      caption: 'Hollow dot = removable/open endpoint · Solid dot = defined value · Dashed = vertical asymptote',
      xLabel: 'x',
      yLabel: 'f(x)',
      xMin: -3,
      xMax: 5,
      yMin: -6,
      yMax: 6,
      functions: [
        { expr: '1/(x - 1)', label: '1/(x-1)', color: '#E8A838', xMin: -3, xMax: 2.5 },
        {
          expr: '0.5*x + 1.5',
          label: '0.5x + 1.5 (x > 2.5)',
          color: '#34D399',
          xMin: 2.5,
          xMax: 5,
          leftEndpoint: 'open',
        },
      ],
      asymptotes: [{ axis: 'x', value: 1, label: 'x = 1', color: '#F87171' }],
      markers: [{ x: 2.5, y: 1.2, label: 'f(2.5) = 1.2', style: 'solid', color: '#34D399' }],
    },
  },
  {
    id: 'riemann_area',
    unitTag: '18.01 Unit 3',
    labelId: 'Jumlah Riemann & Luas Bertanda',
    labelEn: 'Riemann Sums & Signed Area',
    spec: {
      chartType: 'function_plot',
      title: 'Riemann Midpoint vs Definite Integral of sin(x) + 0.35x',
      caption: 'Ubah slider n untuk melihat konvergensi persegi panjang Riemann ke luas kurva.',
      xLabel: 'x',
      yLabel: 'y',
      xMin: -0.5,
      xMax: 6.5,
      yMin: -1.5,
      yMax: 3.2,
      functions: [{ expr: 'sin(x) + 0.35*x', label: 'f(x) = sin(x) + 0.35x', color: '#E8A838' }],
      shadedRegions: [
        {
          upperExpr: 'sin(x) + 0.35*x',
          xMin: 0,
          xMax: 6,
          color: '#34D399',
          negColor: '#F87171',
          opacity: 0.2,
          label: '[0, 6]',
        },
      ],
      riemannSums: {
        expr: 'sin(x) + 0.35*x',
        xMin: 0,
        xMax: 6,
        n: 8,
        rule: 'midpoint',
        color: '#60A5FA',
        interactive: true,
      },
    },
  },
  {
    id: 'area_between',
    unitTag: '18.01 Unit 3',
    labelId: 'Luas Antara Dua Kurva + Garis Singgung',
    labelEn: 'Area Between Curves + Tangent Line',
    spec: {
      chartType: 'cartesian',
      title: 'Luas Antara y = 4 - x² dan y = x + 2',
      caption: 'Arsiran hijau = upper ≥ lower; merah = bertanda negatif bila terbalik.',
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
          opacity: 0.32,
          label: '[-2, 1]',
        },
      ],
      tangentLines: [{ expr: '4 - x^2', atX: -0.5, color: '#E8A838' }],
    },
  },
  {
    id: 'slope_field_ode',
    unitTag: '18.01/18.03',
    labelId: 'Bidang Arah (Slope Field) + Kurva RK4',
    labelEn: 'Slope Field dy/dx + RK4 Integral Curve',
    spec: {
      chartType: 'slope_field',
      title: 'Slope Field: dy/dx = x - y (Klik titik mana saja)',
      caption: 'Klik di dalam grafik untuk mengubah kondisi awal (x₀, y₀) secara interaktif.',
      xLabel: 'x',
      yLabel: 'y',
      xMin: -4,
      xMax: 4,
      yMin: -4,
      yMax: 4,
      slopeField: {
        dydxExpr: 'x - y',
        solutionCurve: { x0: -2, y0: 1 },
        gridDensity: 16,
        color: '#60A5FA',
      },
    },
  },
  {
    id: 'vector_field_greens',
    unitTag: '18.02 Unit 3',
    labelId: 'Medan Vektor 2D & Teorema Green (Curl)',
    labelEn: '2D Vector Field & Green’s Theorem (Curl)',
    spec: {
      chartType: 'vector_field_2d',
      title: 'F(x, y) = ⟨-y, x⟩ + Lingkaran Tertutup C',
      caption: 'Rotasi CCW murni: curl_z = ∂Q/∂x − ∂P/∂y = 2, div = 0. Klik Flow untuk partikel.',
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
        colorMode: 'magnitude',
        showParticles: true,
        highlightClosedCurve: { shape: 'circle', center: [0, 0], radius: 2.2, orientation: 'ccw' },
      },
    },
  },
  {
    id: 'contour_lagrange',
    unitTag: '18.02 Unit 2',
    labelId: 'Kontur Level Curves, Gradien & Lagrange',
    labelEn: 'Contour Plot, Gradient ∇f & Lagrange Constraint',
    spec: {
      chartType: 'contour_plot',
      title: 'f(x, y) = x² + 2y² dengan Kendala x + y = 2',
      caption: 'Ekstremum terjadi saat kurva kontur menyinggung garis kendala (∇f ∥ ∇g).',
      xLabel: 'x',
      yLabel: 'y',
      xMin: -3.5,
      xMax: 3.5,
      yMin: -3.5,
      yMax: 3.5,
      contourPlot: {
        zExpr: 'x^2 + 2*y^2',
        levels: 10,
        constraintExpr: 'x + y - 2',
        showGradientAt: [1.33, 0.67],
      },
    },
  },
  {
    id: 'polar_rose',
    unitTag: '18.01 Unit 4',
    labelId: 'Kurva Polar r(θ) = a·cos(3θ)',
    labelEn: 'Polar Curve r(θ) = a·cos(3θ)',
    spec: {
      chartType: 'polar',
      title: 'Kurva Polar Dinamis: r(θ) = a·cos(3θ)',
      caption: 'Geser parameter amplitudo a untuk melihat skala kelopak polar.',
      xLabel: 'x = r cos(θ)',
      yLabel: 'y = r sin(θ)',
      xMin: -3.5,
      xMax: 3.5,
      yMin: -3.5,
      yMax: 3.5,
      functions: [
        { expr: 'a*cos(3*theta)', label: 'r = a cos(3θ)', exprType: 'polar', tMin: 0, tMax: 6.28318, color: '#E8A838' },
      ],
      interactiveSliders: [{ name: 'a', label: 'a', min: 0.5, max: 3.2, step: 0.1, defaultValue: 2.4 }],
    },
  },
];

const PRESETS_3D: CalculusPreset3D[] = [
  {
    id: 'saddle_tangent',
    unitTag: '18.02 Unit 2',
    labelId: 'Permukaan Pelana + Bidang Singgung & ∇f',
    labelEn: 'Saddle Surface + Tangent Plane & Gradient ∇f',
    spec: {
      kind: 'surface_3d',
      title: 'z = 0.25(x² - y²) dengan Bidang Singgung & ∇f',
      caption: 'Titik pelana di (0,0); bidang singgung & vektor gradien ditampilkan di (1.2, 0.8).',
      domain: { xMin: -2.8, xMax: 2.8, yMin: -2.8, yMax: 2.8 },
      surface3D: {
        zExpr: '0.25*(x^2 - y^2)',
        showLevelCurves: true,
        tangentPoint: [1.2, 0.8],
        showGradientVector: true,
        colorBy: 'height',
      },
    },
  },
  {
    id: 'washer_revolution',
    unitTag: '18.01 Unit 3',
    labelId: 'Benda Putar 3D (Metode Cincin / Washer)',
    labelEn: 'Solid of Revolution (Washer Method)',
    spec: {
      kind: 'solid_of_revolution',
      title: 'Rotasi antara y = √x dan y = 0.5x mengelilingi sumbu-X',
      caption: 'Geser sudut θ untuk membelah irisan cincin dalam/luar secara 3D.',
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
    id: 'curl_vortex_3d',
    unitTag: '18.02 Unit 4',
    labelId: 'Medan Vektor 3D: Curl & Teorema Stokes',
    labelEn: '3D Vector Field: Curl ∇×F & Stokes Surface',
    spec: {
      kind: 'vector_field_3d',
      title: 'F(x,y,z) = ⟨-y, x, 0.35·z⟩ (Rotasi + Ekspansi Z)',
      caption: 'Klik "Aliran 3D" untuk animasi partikel · Bidang disk memperlihatkan fluks curl.',
      domain: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5, zMin: -2.5, zMax: 2.5 },
      vectorField3D: {
        pExpr: '-y',
        qExpr: 'x',
        rExpr: '0.35*z',
        showFluxSurface: 'disk',
        showCurlProbe: true,
        colorBy: 'curl',
      },
    },
  },
  {
    id: 'divergence_gauss_3d',
    unitTag: '18.02 Unit 4',
    labelId: 'Medan Sumber Radial: Divergensi & Teorema Gauss',
    labelEn: 'Radial Source Field: Divergence ∇·F & Gauss Sphere',
    spec: {
      kind: 'vector_field_3d',
      title: 'F(x,y,z) = ⟨x, y, z⟩ melalui Bola Tertutup S',
      caption: 'Divergensi positif konstan ∇·F = 3 → fluks keluar neto positif menembus bola S.',
      domain: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5, zMin: -2.5, zMax: 2.5 },
      vectorField3D: {
        pExpr: 'x',
        qExpr: 'y',
        rExpr: 'z',
        showFluxSurface: 'sphere',
        colorBy: 'divergence',
      },
    },
  },
  {
    id: 'space_curve_helix',
    unitTag: '18.02 Unit 1',
    labelId: 'Kurva Ruang 3D r(t) + Vektor Kecepatan & Percepatan',
    labelEn: '3D Space Curve r(t) + Velocity & Acceleration',
    spec: {
      kind: 'space_curve_3d',
      title: 'Heliks: r(t) = ⟨1.8 cos(t), 1.8 sin(t), 0.35 t⟩',
      caption: 'Panah hijau = kecepatan r′(t); panah merah = percepatan sentripetal r″(t).',
      domain: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: -2, zMax: 3 },
      spaceCurve3D: {
        xExpr: '1.8*cos(t)',
        yExpr: '1.8*sin(t)',
        zExpr: '0.35*t - 1.5',
        tMin: 0,
        tMax: 9.42,
        showVelocityAccel: true,
      },
    },
  },
];

export const CalculusMiniLabModal: React.FC<CalculusMiniLabModalProps> = ({
  isOpen,
  uiLang,
  onClose,
}) => {
  const isId = uiLang === 'id';
  const [dim, setDim] = useState<LabDimension>('3d');
  const [selected2DId, setSelected2DId] = useState<string>(PRESETS_2D[0].id);
  const [selected3DId, setSelected3DId] = useState<string>(PRESETS_3D[0].id);
  const [custom2DSpec, setCustom2DSpec] = useState<ScientificGraphSpec | null>(null);
  const [custom3DSpec, setCustom3DSpec] = useState<Calculus3DSpec | null>(null);

  const active2D = useMemo(
    () => PRESETS_2D.find((p) => p.id === selected2DId) || PRESETS_2D[0],
    [selected2DId]
  );
  const active3D = useMemo(
    () => PRESETS_3D.find((p) => p.id === selected3DId) || PRESETS_3D[0],
    [selected3DId]
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30]">
          <div className="flex items-center gap-2.5">
            <Compass className="w-4 h-4 text-[#E8A838]" />
            <div>
              <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
                {isId
                  ? 'Lab Kalkulus Interaktif 2D & 3D (Kalkulus 1–3)'
                  : 'Interactive 2D & 3D Calculus Lab (Calc I–III)'}
              </h2>
              <p className="text-[11px] text-[#94969C]">
                {isId
                  ? 'Limit, Riemann, Bidang Arah, Gradien, Benda Putar, Divergensi & Curl (MIT 18.01–18.02)'
                  : 'Limits, Riemann, Slope Fields, Gradients, Solids of Revolution, Divergence & Curl'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F4F3EF]"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dimension Switcher + Presets */}
        <div className="px-6 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0E0F11] border border-[#272A30]">
              <button
                type="button"
                onClick={() => setDim('3d')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  dim === '3d'
                    ? 'bg-[#60A5FA] text-[#0E0F11]'
                    : 'text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                {isId ? 'Desmos 3D / WebGL (Calc III)' : '3D WebGL Engine (Calc III)'}
              </button>
              <button
                type="button"
                onClick={() => setDim('2d')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  dim === '2d'
                    ? 'bg-[#E8A838] text-[#111214]'
                    : 'text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                {isId ? 'Grafik 2D Kalkulus (Calc I–II)' : '2D Calculus Plotter (Calc I–II)'}
              </button>
            </div>
          </div>

          {/* Preset Selector Grid */}
          <div className="flex flex-wrap gap-1.5">
            {dim === '3d'
              ? PRESETS_3D.map((p) => {
                  const active = p.id === active3D.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelected3DId(p.id);
                        setCustom3DSpec(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors text-xs ${
                        active
                          ? 'bg-[#1E2025] border-[#60A5FA] text-[#F4F3EF]'
                          : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#D4D3CE]'
                      }`}
                    >
                      <span className="font-mono text-[10px] text-[#60A5FA] block">
                        {p.unitTag}
                      </span>
                      <span className="font-medium">{isId ? p.labelId : p.labelEn}</span>
                    </button>
                  );
                })
              : PRESETS_2D.map((p) => {
                  const active = p.id === active2D.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelected2DId(p.id);
                        setCustom2DSpec(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors text-xs ${
                        active
                          ? 'bg-[#1E2025] border-[#E8A838] text-[#F4F3EF]'
                          : 'bg-[#0E0F11] border-[#272A30] text-[#94969C] hover:text-[#D4D3CE]'
                      }`}
                    >
                      <span className="font-mono text-[10px] text-[#E8A838] block">
                        {p.unitTag}
                      </span>
                      <span className="font-medium">{isId ? p.labelId : p.labelEn}</span>
                    </button>
                  );
                })}
          </div>
        </div>

        {/* Active Canvas Area */}
        <div className="p-6 overflow-y-auto flex-1">
          {dim === '3d' ? (
            <Calculus3DVisualPanel
              spec={custom3DSpec || active3D.spec}
              uiLang={uiLang}
              isAnswered={true}
              editable={true}
              onSpecChange={(next) => setCustom3DSpec(next)}
            />
          ) : (
            <ScientificGraphRenderer
              spec={custom2DSpec || active2D.spec}
              uiLang={uiLang}
              isAnswered={true}
              editable={true}
              onSpecChange={(next) => setCustom2DSpec(next)}
            />
          )}
        </div>
      </div>
    </div>
  );
};

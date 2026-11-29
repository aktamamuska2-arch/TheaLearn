import React, { useMemo, useRef, useState } from 'react';
import { ChemistryVisualSpec, UiLanguage } from '../types';
import { RichStudyText } from './RichStudyText';
import { RotateCw } from 'lucide-react';

interface ChemistryVisualPanelProps {
  spec: ChemistryVisualSpec;
  isAnswered?: boolean;
  hideSpoilerLabels?: boolean;
  uiLang?: UiLanguage;
}

function formatChemicalEquationDisplay(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return s;
  if (s.includes('$') || s.includes('\\ce{')) return s;
  return s.replace(/\s*->\s*/g, ' → ').replace(/\s*<=>\s*/g, ' ⇌ ');
}

// =========================================================================
// 3D VSEPR GEOMETRY COORDINATES (Normalized unit vectors)
// =========================================================================

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Vsepr3DLayout {
  bonds: Vec3[];
  lones: Vec3[];
}

function normalizeVec(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function getVsepr3DLayout(bondPairs: number, lonePairs: number): Vsepr3DLayout {
  const key = `${bondPairs}:${lonePairs}`;
  const s3 = Math.sqrt(3) / 2;
  const tet: Vec3[] = [
    normalizeVec({ x: 0, y: -1, z: 0 }),
    normalizeVec({ x: 0.9428, y: 0.3333, z: 0 }),
    normalizeVec({ x: -0.4714, y: 0.3333, z: 0.8165 }),
    normalizeVec({ x: -0.4714, y: 0.3333, z: -0.8165 }),
  ];
  const triBi: Vec3[] = [
    { x: 0, y: -1, z: 0 }, // axial top
    { x: 0, y: 1, z: 0 }, // axial bottom
    { x: 1, y: 0, z: 0 }, // eq 1
    { x: -0.5, y: 0, z: s3 }, // eq 2
    { x: -0.5, y: 0, z: -s3 }, // eq 3
  ];
  const oct: Vec3[] = [
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
  ];

  switch (key) {
    case '2:0':
      return { bonds: [{ x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }], lones: [] };
    case '3:0':
      return {
        bonds: [
          { x: 0, y: -1, z: 0 },
          { x: s3, y: 0.5, z: 0 },
          { x: -s3, y: 0.5, z: 0 },
        ],
        lones: [],
      };
    case '2:1':
      return {
        bonds: [
          { x: s3, y: 0.5, z: 0 },
          { x: -s3, y: 0.5, z: 0 },
        ],
        lones: [{ x: 0, y: -1, z: 0 }],
      };
    case '4:0':
      return { bonds: tet, lones: [] };
    case '3:1':
      return { bonds: [tet[1], tet[2], tet[3]], lones: [tet[0]] };
    case '2:2':
      return { bonds: [tet[2], tet[3]], lones: [tet[0], tet[1]] };
    case '5:0':
      return { bonds: triBi, lones: [] };
    case '4:1':
      return { bonds: [triBi[0], triBi[1], triBi[3], triBi[4]], lones: [triBi[2]] };
    case '3:2':
      return { bonds: [triBi[0], triBi[1], triBi[2]], lones: [triBi[3], triBi[4]] };
    case '2:3':
      return { bonds: [triBi[0], triBi[1]], lones: [triBi[2], triBi[3], triBi[4]] };
    case '6:0':
      return { bonds: oct, lones: [] };
    case '5:1':
      return { bonds: [oct[0], oct[2], oct[3], oct[4], oct[5]], lones: [oct[1]] };
    case '4:2':
      return { bonds: [oct[2], oct[3], oct[4], oct[5]], lones: [oct[0], oct[1]] };
    default:
      return { bonds: tet.slice(0, Math.min(4, bondPairs)), lones: [] };
  }
}

function rotate3D(v: Vec3, rx: number, ry: number): Vec3 {
  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const x1 = v.x * cosY + v.z * sinY;
  const z1 = -v.x * sinY + v.z * cosY;

  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);
  const y2 = v.y * cosX - z1 * sinX;
  const z2 = v.y * sinX + z1 * cosX;

  return { x: x1, y: y2, z: z2 };
}

const InteractiveVseprViewer: React.FC<{
  spec: Extract<ChemistryVisualSpec, { kind: 'vsepr' }>;
  revealLabels: boolean;
  isId: boolean;
}> = ({ spec, revealLabels, isId }) => {
  const [rot, setRot] = useState({ x: 0.32, y: -0.45 });
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const layout = useMemo(
    () => getVsepr3DLayout(spec.bondPairs, spec.lonePairs),
    [spec.bondPairs, spec.lonePairs]
  );

  const projectedNodes = useMemo(() => {
    const cx = 135;
    const cy = 110;
    const scale = 68;
    const nodes: Array<{
      kind: 'central' | 'outer' | 'lone';
      x: number;
      y: number;
      z: number;
      label: string;
    }> = [{ kind: 'central', x: cx, y: cy, z: 0, label: spec.centralAtom }];

    layout.bonds.forEach((b) => {
      const r = rotate3D(b, rot.x, rot.y);
      const persp = 1 + r.z * 0.16;
      nodes.push({
        kind: 'outer',
        x: cx + r.x * scale * persp,
        y: cy + r.y * scale * persp,
        z: r.z,
        label: spec.outerAtom,
      });
    });

    layout.lones.forEach((l) => {
      const r = rotate3D(l, rot.x, rot.y);
      const persp = 1 + r.z * 0.14;
      nodes.push({
        kind: 'lone',
        x: cx + r.x * (scale * 0.78) * persp,
        y: cy + r.y * (scale * 0.78) * persp,
        z: r.z,
        label: 'PEB',
      });
    });

    return nodes.sort((a, b) => a.z - b.z);
  }, [layout, rot, spec.centralAtom, spec.outerAtom]);

  return (
    <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-mono font-semibold text-[#E8A838]">
          {isId ? 'Visualisasi Molekul 3D (Putar dengan Drag)' : 'Interactive 3D Molecule Viewer'}
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-[#94969C]">{spec.formula}</span>
          <button
            type="button"
            onClick={() => setRot({ x: 0.32, y: -0.45 })}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#272A30] text-[11px] text-[#94969C] hover:text-[#F4F3EF]"
          >
            <RotateCw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
        <div className="rounded-lg bg-[#111214] border border-[#22252A] flex items-center justify-center p-2 select-none">
          <svg
            viewBox="0 0 270 220"
            className="w-full max-w-[270px] h-[200px] cursor-grab active:cursor-grabbing touch-none"
            onPointerDown={(e) => {
              dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
              (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.lastX;
              const dy = e.clientY - dragRef.current.lastY;
              dragRef.current.lastX = e.clientX;
              dragRef.current.lastY = e.clientY;
              setRot((prev) => ({
                x: Math.max(-1.4, Math.min(1.4, prev.x + dy * 0.012)),
                y: prev.y + dx * 0.012,
              }));
            }}
            onPointerUp={() => {
              dragRef.current.active = false;
            }}
          >
            {/* Bonds / Lone pair connectors drawn from center (135, 110) */}
            {projectedNodes.map((n, idx) => {
              if (n.kind === 'central') return null;
              if (n.kind === 'lone') {
                return (
                  <line
                    key={`line-l-${idx}`}
                    x1={135}
                    y1={110}
                    x2={n.x}
                    y2={n.y}
                    stroke="#E8A838"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    strokeOpacity={0.7}
                  />
                );
              }
              return (
                <line
                  key={`line-b-${idx}`}
                  x1={135}
                  y1={110}
                  x2={n.x}
                  y2={n.y}
                  stroke="#94969C"
                  strokeWidth={Math.max(2.2, 3.4 + n.z)}
                  strokeLinecap="round"
                  strokeOpacity={0.88}
                />
              );
            })}

            {/* Depth-sorted spheres */}
            {projectedNodes.map((n, idx) => {
              if (n.kind === 'central') {
                return (
                  <g key={`node-c-${idx}`}>
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={20}
                      fill="#E8A838"
                      stroke="#111214"
                      strokeWidth={2}
                    />
                    <text
                      x={n.x}
                      y={n.y + 4}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="700"
                      fill="#111214"
                    >
                      {n.label}
                    </text>
                  </g>
                );
              }
              if (n.kind === 'lone') {
                return (
                  <g key={`node-l-${idx}`} opacity={0.85}>
                    <ellipse
                      cx={n.x}
                      cy={n.y}
                      rx={14}
                      ry={10}
                      fill="#E8A838"
                      fillOpacity={0.18}
                      stroke="#E8A838"
                      strokeWidth={1.2}
                      strokeDasharray="3 2"
                    />
                    <text
                      x={n.x}
                      y={n.y + 3}
                      textAnchor="middle"
                      fontSize="9"
                      fontFamily="monospace"
                      fill="#E8A838"
                    >
                      :
                    </text>
                  </g>
                );
              }
              const r = 13 + n.z * 2.5;
              return (
                <g key={`node-o-${idx}`}>
                  <circle
                    cx={n.x}
                    cy={n.y}
                    r={Math.max(9, r)}
                    fill="#34D399"
                    stroke="#0F211B"
                    strokeWidth={1.8}
                    opacity={0.78 + n.z * 0.2}
                  />
                  <text
                    x={n.x}
                    y={n.y + 3.5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#071A10"
                  >
                    {n.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Spec Readout Grid */}
        <div className="space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-2.5">
              <span className="text-[10px] text-[#94969C] block">PEI / PEB</span>
              <span className="text-sm font-semibold text-[#F4F3EF]">
                {spec.bondPairs} PEI · {spec.lonePairs} PEB
              </span>
            </div>
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-2.5">
              <span className="text-[10px] text-[#94969C] block">Notasi AXE</span>
              <span className="text-sm font-semibold text-[#E8A838]">
                {revealLabels ? spec.axeNotation : '???'}
              </span>
            </div>
          </div>

          {revealLabels ? (
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-[#94969C]">{isId ? 'Bentuk Molekul' : 'Geometry'}</span>
                <span className="text-[#F4F3EF] font-semibold text-right">{spec.geometryName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#94969C]">{isId ? 'Hibridisasi / Sudut' : 'Hybrid / Angle'}</span>
                <span className="text-[#34D399] font-mono">
                  {spec.hybridization} · {spec.bondAngle}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#94969C]">{isId ? 'Kepolaran & Gaya' : 'Polarity & IMF'}</span>
                <span className="text-[#D4D3CE] text-right">
                  {spec.polarity} · {spec.imf}
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 text-[#94969C] leading-relaxed">
              {isId
                ? 'Seret model 3D di sebelah kiri untuk mengamati orientasi ikatan dan pasangan elektron bebas sebelum memilih jawaban.'
                : 'Drag the 3D model on the left to inspect bond angles and lone pairs before answering.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// =========================================================================
// INTERACTIVE MAXWELL-BOLTZMANN DISTRIBUTION PANEL
// =========================================================================

const MaxwellBoltzmannPanel: React.FC<{
  spec: Extract<ChemistryVisualSpec, { kind: 'maxwell_boltzmann' }>;
  isId: boolean;
}> = ({ spec, isId }) => {
  const [tempK, setTempK] = useState(spec.temperatureK || 300);
  const [eaKj, setEaKj] = useState(spec.eaKj || 65);
  const [showCatalyst, setShowCatalyst] = useState(Boolean(spec.catalystEaKj));

  const effectiveEa = showCatalyst
    ? Math.max(15, spec.catalystEaKj ?? eaKj * 0.65)
    : eaKj;

  const { curvePath, shadedPath, eaX, catX, pctEffective, maxY } = useMemo(() => {
    const w = 440;
    const h = 190;
    const padL = 36;
    const padR = 16;
    const padT = 16;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const eMax = 140;

    // Normalized Maxwell-Boltzmann speed/KE curve f(E) = C * sqrt(E) * exp(-E / (scale * T))
    const kT = (tempK / 300) * 26;
    const pdf = (e: number) => Math.sqrt(Math.max(0, e)) * Math.exp(-e / kT);

    const samples = 110;
    const rawPts: Array<{ e: number; y: number }> = [];
    let peak = 0;
    let totalArea = 0;
    let effectiveArea = 0;
    const de = eMax / samples;

    for (let i = 0; i <= samples; i++) {
      const e = i * de;
      const y = pdf(e);
      if (y > peak) peak = y;
      rawPts.push({ e, y });
      if (i > 0) {
        totalArea += y * de;
        if (e >= effectiveEa) effectiveArea += y * de;
      }
    }

    const scaleY = peak > 0 ? (plotH * 0.88) / peak : 1;
    const toSvgX = (e: number) => padL + (e / eMax) * plotW;
    const toSvgY = (y: number) => padT + plotH - y * scaleY;

    const lineCmds = rawPts.map(
      (p, idx) => `${idx === 0 ? 'M' : 'L'} ${toSvgX(p.e).toFixed(1)} ${toSvgY(p.y).toFixed(1)}`
    );

    const shadePts = rawPts.filter((p) => p.e >= effectiveEa);
    const baseAxisY = padT + plotH;
    let areaPath = '';
    if (shadePts.length > 0) {
      const startX = toSvgX(effectiveEa);
      const startY = toSvgY(pdf(effectiveEa));
      const parts = [
        `M ${startX.toFixed(1)} ${baseAxisY.toFixed(1)}`,
        `L ${startX.toFixed(1)} ${startY.toFixed(1)}`,
        ...shadePts.map((p) => `L ${toSvgX(p.e).toFixed(1)} ${toSvgY(p.y).toFixed(1)}`),
        `L ${toSvgX(eMax).toFixed(1)} ${baseAxisY.toFixed(1)}`,
        'Z',
      ];
      areaPath = parts.join(' ');
    }

    return {
      curvePath: lineCmds.join(' '),
      shadedPath: areaPath,
      eaX: toSvgX(eaKj),
      catX: toSvgX(effectiveEa),
      pctEffective: totalArea > 0 ? Math.round((effectiveArea / totalArea) * 1000) / 10 : 0,
      maxY: baseAxisY,
    };
  }, [tempK, eaKj, effectiveEa]);

  return (
    <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-mono font-semibold text-[#E8A838]">
          {spec.title || (isId ? 'Kurva Distribusi Maxwell-Boltzmann' : 'Maxwell-Boltzmann Distribution')}
        </span>
        <span className="font-mono tabular-nums text-[#34D399]">
          {isId ? 'Fraksi Partikel E ≥ Ea:' : 'Effective Fraction:'} {pctEffective}%
        </span>
      </div>

      <svg viewBox="0 0 440 190" className="w-full h-auto">
        <line x1="36" y1="16" x2="36" y2={maxY} stroke="#343840" strokeWidth="1" />
        <line x1="36" y1={maxY} x2="424" y2={maxY} stroke="#343840" strokeWidth="1" />

        {shadedPath && (
          <path d={shadedPath} fill={showCatalyst ? '#34D399' : '#E8A838'} fillOpacity="0.26" />
        )}
        <path d={curvePath} fill="none" stroke="#F4F3EF" strokeWidth="2.2" />

        {/* Ea Threshold */}
        <line
          x1={eaX}
          y1="20"
          x2={eaX}
          y2={maxY}
          stroke="#F87171"
          strokeWidth="1.6"
          strokeDasharray="4 3"
        />
        <text x={Math.min(400, eaX + 4)} y="30" fill="#F87171" fontSize="10" fontFamily="monospace">
          Ea ({eaKj})
        </text>

        {showCatalyst && (
          <>
            <line
              x1={catX}
              y1="20"
              x2={catX}
              y2={maxY}
              stroke="#34D399"
              strokeWidth="1.6"
              strokeDasharray="3 2"
            />
            <text
              x={Math.max(40, catX - 4)}
              y="44"
              textAnchor="end"
              fill="#34D399"
              fontSize="10"
              fontFamily="monospace"
            >
              Ea_katalis ({Math.round(effectiveEa)})
            </text>
          </>
        )}

        <text x="230" y="182" textAnchor="middle" fill="#94969C" fontSize="10" fontFamily="sans-serif">
          {isId ? 'Energi Kinetik Partikel (kJ/mol)' : 'Particle Kinetic Energy (kJ/mol)'}
        </text>
        <text
          x="14"
          y="96"
          textAnchor="middle"
          fill="#94969C"
          fontSize="10"
          transform="rotate(-90 14 96)"
        >
          {isId ? 'Jumlah Partikel' : 'Particles'}
        </text>
      </svg>

      {/* Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <label className="block space-y-1 text-xs">
          <div className="flex justify-between font-mono tabular-nums">
            <span className="text-[#D4D3CE]">{isId ? 'Suhu (T)' : 'Temperature (T)'}</span>
            <span className="text-[#E8A838] font-semibold">{tempK} K</span>
          </div>
          <input
            type="range"
            min={250}
            max={600}
            step={10}
            value={tempK}
            onChange={(e) => setTempK(Number(e.target.value))}
            className="w-full accent-[#E8A838]"
          />
        </label>

        <label className="block space-y-1 text-xs">
          <div className="flex justify-between font-mono tabular-nums">
            <span className="text-[#D4D3CE]">
              {isId ? 'Energi Aktivasi (Ea)' : 'Activation Energy (Ea)'}
            </span>
            <span className="text-[#F87171] font-semibold">{eaKj} kJ/mol</span>
          </div>
          <input
            type="range"
            min={25}
            max={120}
            step={5}
            value={eaKj}
            onChange={(e) => setEaKj(Number(e.target.value))}
            className="w-full accent-[#F87171]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94969C]">
        <label className="inline-flex items-center gap-2 cursor-pointer text-[#D4D3CE]">
          <input
            type="checkbox"
            checked={showCatalyst}
            onChange={(e) => setShowCatalyst(e.target.checked)}
            className="accent-[#34D399]"
          />
          <span>
            {isId
              ? 'Aktifkan Katalis (menurunkan Ea tanpa mengubah suhu)'
              : 'Enable Catalyst (lowers Ea)'}
          </span>
        </label>
        <span>
          {isId
            ? 'Suhu menaikkan energi partikel (Ea tetap); katalis menurunkan ambang Ea.'
            : 'Temperature shifts particle energy; catalyst lowers Ea.'}
        </span>
      </div>
    </div>
  );
};

// =========================================================================
// MAIN PANEL ROUTER
// =========================================================================

export const ChemistryVisualPanel: React.FC<ChemistryVisualPanelProps> = ({
  spec,
  isAnswered = false,
  hideSpoilerLabels = true,
  uiLang = 'id',
}) => {
  const isId = uiLang === 'id';
  const revealLabels = isAnswered || !hideSpoilerLabels;

  if (spec.kind === 'vsepr') {
    return <InteractiveVseprViewer spec={spec} revealLabels={revealLabels} isId={isId} />;
  }

  if (spec.kind === 'mbs_table') {
    const showFilledRows = revealLabels;
    const fmt = (n: number) => (Math.abs(n) < 1e-6 ? '0' : String(Math.round(n * 1000) / 1000));

    return (
      <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-semibold text-[#F4F3EF]">
            <RichStudyText text={formatChemicalEquationDisplay(spec.equation)} inlineOnly />
          </div>
          <span
            className={`font-mono text-[11px] ${
              spec.isBalanced ? 'text-[#34D399]' : 'text-[#FBBF24]'
            }`}
          >
            {spec.isBalanced
              ? isId
                ? 'Persamaan Setara'
                : 'Balanced'
              : spec.balanceNote || (isId ? 'Periksa penyetaraan' : 'Check balance')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums border-collapse">
            <thead>
              <tr className="border-b border-[#272A30] text-[#94969C]">
                <th className="py-2 px-2.5 text-left font-semibold">
                  {isId ? 'Tahap' : 'Stage'} ({spec.unitLabel || 'mol'})
                </th>
                {spec.species.map((sp, i) => (
                  <th key={`${sp}-${i}`} className="py-2 px-2.5 text-center text-[#F4F3EF]">
                    {spec.coefficients[i] > 1 ? `${spec.coefficients[i]} ` : ''}
                    {sp}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#22252A]">
              <tr>
                <td className="py-2 px-2.5 text-[#D4D3CE] font-sans font-medium">
                  M ({isId ? 'Mula-mula' : 'Initial'})
                </td>
                {spec.initialMoles.map((val, i) => (
                  <td key={i} className="py-2 px-2.5 text-center text-[#F4F3EF]">
                    {fmt(val)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2 px-2.5 text-[#E8A838] font-sans font-medium">
                  B ({isId ? 'Bereaksi' : 'Change'})
                </td>
                {spec.reactedMoles.map((val, i) => (
                  <td key={i} className="py-2 px-2.5 text-center text-[#E8A838]">
                    {showFilledRows ? `${val > 0 ? '+' : ''}${fmt(val)}` : '—'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-2 px-2.5 text-[#34D399] font-sans font-medium">
                  S ({isId ? 'Sisa' : 'Final'})
                </td>
                {spec.remainingMoles.map((val, i) => (
                  <td key={i} className="py-2 px-2.5 text-center text-[#34D399] font-semibold">
                    {showFilledRows ? fmt(val) : '—'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        {showFilledRows && (
          <div className="text-[11px] text-[#94969C] font-mono">
            {isId ? 'Pereaksi Pembatas:' : 'Limiting Reactant:'}{' '}
            <span className="text-[#E8A838] font-semibold">{spec.limitingSpecies}</span>
          </div>
        )}
      </div>
    );
  }

  if (spec.kind === 'thermo_diagram') {
    const vals = [spec.eReactant, spec.eProduct, spec.eaPeak];
    const minE = Math.min(...vals) - 25;
    const maxE = Math.max(...vals) + 25;
    const span = Math.max(10, maxE - minE);
    const toY = (e: number) => 175 - ((e - minE) / span) * 140;

    const yR = toY(spec.eReactant);
    const yP = toY(spec.eProduct);
    const yPeak = toY(spec.eaPeak);
    const arrowColor = spec.isExothermic ? '#34D399' : '#F87171';

    return (
      <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono font-semibold text-[#E8A838]">
            {isId ? 'Diagram Tingkat Energi Reaksi' : 'Reaction Energy Diagram'}
          </span>
          <span className="font-mono text-[11px] text-[#94969C]">
            {revealLabels
              ? `${spec.isExothermic ? 'Eksoterm' : 'Endoterm'} · ΔH = ${spec.deltaH > 0 ? '+' : ''}${spec.deltaH} kJ`
              : spec.reactionLabel}
          </span>
        </div>

        <svg viewBox="0 0 420 205" className="w-full h-auto">
          <defs>
            <marker
              id="dhArrow"
              markerWidth="7"
              markerHeight="7"
              refX="3.5"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 7 3.5, 0 7" fill={arrowColor} />
            </marker>
            <marker
              id="eaArrow"
              markerWidth="6"
              markerHeight="6"
              refX="3"
              refY="3"
              orient="auto"
            >
              <polygon points="0 0, 6 3, 0 6" fill="#E8A838" />
            </marker>
          </defs>

          {/* Axes */}
          <line x1="48" y1="16" x2="48" y2="184" stroke="#343840" strokeWidth="1.2" />
          <line x1="48" y1="184" x2="398" y2="184" stroke="#343840" strokeWidth="1.2" />
          <text x="16" y="100" textAnchor="middle" fill="#94969C" fontSize="10" transform="rotate(-90 16 100)">
            Entalpi / E (kJ)
          </text>
          <text x="225" y="199" textAnchor="middle" fill="#94969C" fontSize="10">
            {isId ? 'Koordinat Reaksi' : 'Reaction Coordinate'}
          </text>

          {/* Reactant Plateau */}
          <line x1="66" y1={yR} x2="146" y2={yR} stroke="#60A5FA" strokeWidth="2.5" />
          <text x="106" y={yR - 6} textAnchor="middle" fill="#60A5FA" fontSize="10" fontFamily="monospace">
            E_reaktan = {spec.eReactant}
          </text>

          {/* Product Plateau */}
          <line x1="274" y1={yP} x2="366" y2={yP} stroke="#34D399" strokeWidth="2.5" />
          <text x="320" y={yP - 6} textAnchor="middle" fill="#34D399" fontSize="10" fontFamily="monospace">
            E_produk = {spec.eProduct}
          </text>

          {/* Smooth Activation Curve */}
          <path
            d={`M 146 ${yR} C 180 ${yR}, 182 ${yPeak}, 210 ${yPeak} C 238 ${yPeak}, 240 ${yP}, 274 ${yP}`}
            fill="none"
            stroke="#F4F3EF"
            strokeWidth="2.2"
          />

          {/* Peak dashed reference */}
          <line x1="146" y1={yPeak} x2="210" y2={yPeak} stroke="#3E424B" strokeDasharray="3 3" />
          <text x="210" y={yPeak - 6} textAnchor="middle" fill="#E8A838" fontSize="10" fontFamily="monospace">
            Puncak = {spec.eaPeak}
          </text>

          {/* Ea arrow (from E_reactant to Peak) */}
          <line
            x1="158"
            y1={yR}
            x2="158"
            y2={yPeak + 4}
            stroke="#E8A838"
            strokeWidth="1.5"
            markerEnd="url(#eaArrow)"
          />
          <text x="163" y={(yR + yPeak) / 2} fill="#E8A838" fontSize="9.5" fontFamily="monospace">
            Ea
          </text>

          {/* Signed ΔH Arrow */}
          <line x1="146" y1={yR} x2="274" y2={yR} stroke="#272A30" strokeDasharray="3 3" />
          <line
            x1="286"
            y1={yR}
            x2="286"
            y2={yP + (spec.isExothermic ? -4 : 4)}
            stroke={arrowColor}
            strokeWidth="2"
            markerEnd="url(#dhArrow)"
          />
          <text x="294" y={(yR + yP) / 2 + 3} fill={arrowColor} fontSize="10" fontFamily="monospace" fontWeight="700">
            {revealLabels ? `ΔH = ${spec.deltaH > 0 ? '+' : ''}${spec.deltaH}` : 'ΔH = ?'}
          </text>
        </svg>
      </div>
    );
  }

  if (spec.kind === 'hess_steps') {
    const opLabel = (op: string, factor: number) => {
      if (op === 'keep') return isId ? 'Tetap' : 'Keep';
      if (op === 'reverse') return isId ? 'Dibalik (× -1)' : 'Reverse (× -1)';
      if (op === 'multiply') return isId ? `Dikali ${factor}` : `Multiply ×${factor}`;
      return isId ? `Dibalik & ×${factor}` : `Reverse & ×${factor}`;
    };

    return (
      <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono font-semibold text-[#E8A838]">
            {isId ? 'Kalkulator Langkah Hukum Hess' : "Hess's Law Step Breakdown"}
          </span>
          <span className="text-[#D4D3CE]">
            {isId ? 'Target:' : 'Target:'}{' '}
            <RichStudyText text={formatChemicalEquationDisplay(spec.targetEquation)} inlineOnly />
          </span>
        </div>

        <div className="divide-y divide-[#22252A] border border-[#22252A] rounded-lg overflow-hidden">
          {spec.steps.map((st, idx) => (
            <div key={idx} className="px-3.5 py-2.5 bg-[#17191C]/60 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="space-y-0.5 min-w-0">
                <div className="text-[#F4F3EF]">
                  <RichStudyText text={formatChemicalEquationDisplay(st.equation)} inlineOnly />
                </div>
                <div className="text-[11px] font-mono text-[#94969C]">
                  ΔH₀ = {st.originalDeltaH > 0 ? '+' : ''}
                  {st.originalDeltaH} kJ
                  {revealLabels ? ` · ${opLabel(st.operation, st.factor)}` : ''}
                </div>
              </div>
              <div className="font-mono font-semibold tabular-nums text-[#E8A838]">
                {revealLabels
                  ? `ΔH' = ${st.adjustedDeltaH > 0 ? '+' : ''}${st.adjustedDeltaH} kJ`
                  : 'ΔH = ?'}
              </div>
            </div>
          ))}
        </div>

        {revealLabels && (
          <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#0F211B] border border-[#34D399]/35 text-xs font-mono tabular-nums">
            <span className="text-[#D4D3CE]">{isId ? 'Penjumlahan Total:' : 'Total Enthalpy:'}</span>
            <span className="text-[#34D399] font-bold">
              ΔH_total = {spec.totalDeltaH > 0 ? '+' : ''}
              {spec.totalDeltaH} kJ
            </span>
          </div>
        )}
      </div>
    );
  }

  if (spec.kind === 'kinetics_table') {
    const hasB = Boolean(spec.labelB);
    return (
      <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono font-semibold text-[#E8A838]">
            {isId ? 'Tabel Data Percobaan Laju Reaksi' : 'Reaction Rate Experimental Data'}
          </span>
          <span className="text-[#D4D3CE]">
            <RichStudyText text={formatChemicalEquationDisplay(spec.equation)} inlineOnly />
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums border-collapse">
            <thead>
              <tr className="border-b border-[#272A30] text-[#94969C]">
                <th className="py-2 px-3 text-left">{isId ? 'Percobaan' : 'Run'}</th>
                <th className="py-2 px-3 text-right">[{spec.labelA}] (M)</th>
                {hasB && <th className="py-2 px-3 text-right">[{spec.labelB}] (M)</th>}
                <th className="py-2 px-3 text-right">{isId ? 'Laju v (M/s)' : 'Rate v (M/s)'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#22252A]">
              {spec.experiments.map((ex) => (
                <tr key={ex.run}>
                  <td className="py-2 px-3 text-[#D4D3CE]">#{ex.run}</td>
                  <td className="py-2 px-3 text-right text-[#F4F3EF]">{ex.concA}</td>
                  {hasB && <td className="py-2 px-3 text-right text-[#F4F3EF]">{ex.concB}</td>}
                  <td className="py-2 px-3 text-right text-[#E8A838] font-semibold">{ex.rate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {revealLabels && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#34D399] pt-1 border-t border-[#22252A]">
            <span>Orde [{spec.labelA}] = {spec.orderA}</span>
            {hasB && typeof spec.orderB === 'number' && <span>· Orde [{spec.labelB}] = {spec.orderB}</span>}
            <span>· k = {spec.kValue} {spec.kUnit}</span>
          </div>
        )}
      </div>
    );
  }

  if (spec.kind === 'maxwell_boltzmann') {
    return <MaxwellBoltzmannPanel spec={spec} isId={isId} />;
  }

  if (spec.kind === 'lab_beakers') {
    return (
      <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
        <div className="text-xs font-mono font-semibold text-[#E8A838]">
          {spec.title || (isId ? 'Desain Percobaan Gelas Kimia' : 'Lab Beaker Comparison')}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {spec.trials.slice(0, 4).map((tr, idx) => {
            const tempHeight = Math.max(8, Math.min(34, (tr.temperatureC / 80) * 34));
            const liquidFillOpacity = Math.min(0.42, 0.14 + tr.molarity * 0.12);
            return (
              <div
                key={idx}
                className="rounded-lg bg-[#17191C] border border-[#272A30] p-3 flex flex-col items-center gap-2 text-center"
              >
                <span className="text-xs font-mono font-semibold text-[#F4F3EF]">{tr.label}</span>
                <svg viewBox="0 0 100 100" className="w-24 h-24">
                  {/* Beaker glass */}
                  <path
                    d="M 22 20 L 22 86 Q 22 92 28 92 L 66 92 Q 72 92 72 86 L 72 20"
                    fill="none"
                    stroke="#686B73"
                    strokeWidth="2"
                  />
                  {/* Liquid */}
                  <rect
                    x="23"
                    y="44"
                    width="48"
                    height="47"
                    rx="3"
                    fill="#60A5FA"
                    fillOpacity={liquidFillOpacity}
                  />
                  {/* Solid particles inside */}
                  {tr.particleForm === 'serbuk' &&
                    [
                      [32, 82], [38, 86], [45, 81], [52, 85], [60, 82], [41, 76], [55, 78], [48, 87],
                    ].map(([px, py], pIdx) => (
                      <circle key={pIdx} cx={px} cy={py} r="2" fill="#E8A838" />
                    ))}
                  {tr.particleForm === 'keping' && (
                    <>
                      <rect x="30" y="75" width="14" height="11" rx="2" fill="#E8A838" />
                      <rect x="48" y="77" width="15" height="9" rx="2" fill="#E8A838" />
                    </>
                  )}
                  {tr.particleForm === 'pita' && (
                    <path
                      d="M 29 82 Q 37 72 46 82 T 64 80"
                      fill="none"
                      stroke="#E8A838"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                    />
                  )}
                  {tr.particleForm === 'larutan' && (
                    <>
                      <circle cx="36" cy="64" r="2.2" fill="#34D399" />
                      <circle cx="56" cy="58" r="2.2" fill="#34D399" />
                      <circle cx="46" cy="72" r="2.2" fill="#34D399" />
                    </>
                  )}
                  {/* Catalyst bubbles */}
                  {tr.hasCatalyst && (
                    <>
                      <circle cx="38" cy="56" r="2.2" fill="none" stroke="#34D399" strokeWidth="1.2" />
                      <circle cx="50" cy="50" r="2.8" fill="none" stroke="#34D399" strokeWidth="1.2" />
                      <circle cx="58" cy="62" r="2" fill="none" stroke="#34D399" strokeWidth="1.2" />
                    </>
                  )}
                  {/* Thermometer beside beaker */}
                  <rect x="81" y="24" width="6" height="58" rx="3" fill="#0E0F11" stroke="#3E424B" />
                  <rect
                    x="82.5"
                    y={80 - tempHeight}
                    width="3"
                    height={tempHeight}
                    rx="1.5"
                    fill="#F87171"
                  />
                  <circle cx="84" cy="83" r="5" fill="#F87171" />
                </svg>

                <div className="text-[11px] font-mono tabular-nums space-y-0.5 text-[#D4D3CE]">
                  <div>
                    {tr.reactantFormula} · {tr.molarity} M
                  </div>
                  <div className="text-[#94969C]">
                    {tr.particleForm} · {tr.temperatureC}°C
                  </div>
                  {tr.hasCatalyst && <div className="text-[#34D399]">+ Katalis</div>}
                  {typeof tr.durationSec === 'number' && (
                    <div className="text-[#E8A838]">{tr.durationSec}s</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return null;
};

import React, { useMemo, useState } from 'react';
import { UiLanguage } from '../types';
import {
  buildThermoEnergyDiagram,
  solveMbsStoichiometry,
  solveVseprRuleEngine,
} from '../utils/chemistryEngine';
import { ChemistryVisualPanel } from './ChemistryVisualPanel';
import { FlaskConical, X } from 'lucide-react';

interface ChemistryMiniLabModalProps {
  isOpen: boolean;
  uiLang: UiLanguage;
  onClose: () => void;
}

type LabTab = 'vsepr' | 'maxwell' | 'thermo' | 'mbs';

const VSEPR_PRESETS = [
  { label: 'CH₄ (Tetrahedral)', central: 'C', outer: 'H', count: 4, bo: 1, charge: 0, formula: 'CH4', hasH: false },
  { label: 'NH₃ (Piramida Trigonal)', central: 'N', outer: 'H', count: 3, bo: 1, charge: 0, formula: 'NH3', hasH: true },
  { label: 'H₂O (Bengkok)', central: 'O', outer: 'H', count: 2, bo: 1, charge: 0, formula: 'H2O', hasH: true },
  { label: 'CO₂ (Linear)', central: 'C', outer: 'O', count: 2, bo: 2, charge: 0, formula: 'CO2', hasH: false },
  { label: 'SF₄ (Jungkat-Jungkit)', central: 'S', outer: 'F', count: 4, bo: 1, charge: 0, formula: 'SF4', hasH: false },
  { label: 'ClF₃ (Bentuk T)', central: 'Cl', outer: 'F', count: 3, bo: 1, charge: 0, formula: 'ClF3', hasH: false },
  { label: 'XeF₄ (Segiempat Planar)', central: 'Xe', outer: 'F', count: 4, bo: 1, charge: 0, formula: 'XeF4', hasH: false },
  { label: 'SF₆ (Oktahedral)', central: 'S', outer: 'F', count: 6, bo: 1, charge: 0, formula: 'SF6', hasH: false },
];

export const ChemistryMiniLabModal: React.FC<ChemistryMiniLabModalProps> = ({
  isOpen,
  uiLang,
  onClose,
}) => {
  const isId = uiLang === 'id';
  const [tab, setTab] = useState<LabTab>('vsepr');

  // VSEPR state
  const [vPresetIdx, setVPresetIdx] = useState(1);

  // Thermo diagram state
  const [eReactant, setEReactant] = useState(120);
  const [eProduct, setEProduct] = useState(45);
  const [eaPeak, setEaPeak] = useState(190);

  // MBS state
  const [nMol, setNMol] = useState(2);
  const [hMol, setHMol] = useState(4.5);

  const vseprResult = useMemo(() => {
    const p = VSEPR_PRESETS[vPresetIdx] || VSEPR_PRESETS[0];
    return solveVseprRuleEngine({
      centralZOrSymbol: p.central,
      outerZOrSymbol: p.outer,
      outerCount: p.count,
      bondOrderPerOuter: p.bo,
      charge: p.charge,
      formula: p.formula,
      hasDirectHOnNOF: p.hasH,
    });
  }, [vPresetIdx]);

  const thermoResult = useMemo(() => {
    const safePeak = Math.max(eaPeak, Math.max(eReactant, eProduct) + 15);
    return buildThermoEnergyDiagram({
      reactionLabel: 'Reaktan → Produk',
      eReactant,
      eProduct,
      eaPeak: safePeak,
    });
  }, [eReactant, eProduct, eaPeak]);

  const mbsResult = useMemo(() => {
    return solveMbsStoichiometry({
      equation: 'N2 + 3H2 -> 2NH3',
      species: [
        { formula: 'N2', coefficient: 1, role: 'reactant', initialMoles: nMol },
        { formula: 'H2', coefficient: 3, role: 'reactant', initialMoles: hMol },
        { formula: 'NH3', coefficient: 2, role: 'product', initialMoles: 0 },
      ],
    });
  }, [nMol, hMol]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl max-h-[88vh] overflow-hidden rounded-xl bg-[#17191C] border border-[#272A30] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30]">
          <div className="flex items-center gap-2.5">
            <FlaskConical className="w-4 h-4 text-[#E8A838]" />
            <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
              {isId ? 'Lab Simulasi Kimia Interaktif' : 'Interactive Chemistry Mini-Lab'}
            </h2>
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

        {/* Tab Bar */}
        <div className="px-6 pt-4">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0E0F11] border border-[#272A30] w-fit">
            {(
              [
                ['vsepr', isId ? 'Builder VSEPR 3D' : '3D VSEPR'],
                ['maxwell', 'Maxwell-Boltzmann'],
                ['thermo', isId ? 'Diagram Energi' : 'Energy Diagram'],
                ['mbs', isId ? 'Kalkulator MBS' : 'MBS Calculator'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === k
                    ? 'bg-[#17191C] text-[#E8A838] border border-[#343840]'
                    : 'text-[#94969C] hover:text-[#F4F3EF]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {tab === 'vsepr' && (
            <>
              <div className="flex flex-wrap gap-2">
                {VSEPR_PRESETS.map((p, idx) => (
                  <button
                    key={p.formula}
                    type="button"
                    onClick={() => setVPresetIdx(idx)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors ${
                      vPresetIdx === idx
                        ? 'bg-[#1E2025] border-[#E8A838] text-[#E8A838]'
                        : 'bg-[#0E0F11] border-[#272A30] text-[#D4D3CE] hover:border-[#3E424B]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <ChemistryVisualPanel
                spec={vseprResult.visualSpec}
                hideSpoilerLabels={false}
                isAnswered={true}
                uiLang={uiLang}
              />
            </>
          )}

          {tab === 'maxwell' && (
            <ChemistryVisualPanel
              spec={{
                kind: 'maxwell_boltzmann',
                title: isId
                  ? 'Eksplorasi Suhu, Energi Aktivasi & Katalis'
                  : 'Explore Temperature, Ea & Catalyst',
                temperatureK: 300,
                eaKj: 65,
              }}
              hideSpoilerLabels={false}
              isAnswered={true}
              uiLang={uiLang}
            />
          )}

          {tab === 'thermo' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="block space-y-1">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-[#60A5FA]">E_reaktan</span>
                    <span>{eReactant} kJ</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={220}
                    step={5}
                    value={eReactant}
                    onChange={(e) => setEReactant(Number(e.target.value))}
                    className="w-full accent-[#60A5FA]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-[#34D399]">E_produk</span>
                    <span>{eProduct} kJ</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={220}
                    step={5}
                    value={eProduct}
                    onChange={(e) => setEProduct(Number(e.target.value))}
                    className="w-full accent-[#34D399]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-[#E8A838]">E_puncak (Ea)</span>
                    <span>{Math.max(eaPeak, Math.max(eReactant, eProduct) + 15)} kJ</span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={300}
                    step={5}
                    value={eaPeak}
                    onChange={(e) => setEaPeak(Number(e.target.value))}
                    className="w-full accent-[#E8A838]"
                  />
                </label>
              </div>
              <ChemistryVisualPanel
                spec={thermoResult.visualSpec}
                hideSpoilerLabels={false}
                isAnswered={true}
                uiLang={uiLang}
              />
            </>
          )}

          {tab === 'mbs' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="block space-y-1">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-[#D4D3CE]">Mol awal N₂</span>
                    <span className="text-[#E8A838]">{nMol} mol</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={5}
                    step={0.5}
                    value={nMol}
                    onChange={(e) => setNMol(Number(e.target.value))}
                    className="w-full accent-[#E8A838]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-[#D4D3CE]">Mol awal H₂</span>
                    <span className="text-[#E8A838]">{hMol} mol</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={10}
                    step={0.5}
                    value={hMol}
                    onChange={(e) => setHMol(Number(e.target.value))}
                    className="w-full accent-[#E8A838]"
                  />
                </label>
              </div>
              <ChemistryVisualPanel
                spec={mbsResult.visualSpec}
                hideSpoilerLabels={false}
                isAnswered={true}
                uiLang={uiLang}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};

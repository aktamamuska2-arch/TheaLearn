/// <reference types="node" />
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { ApiKeySlot, StudyGuideSection } from '../src/types';
import {
  DEFAULT_ROLE_MODELS,
  DEFAULT_SLOT_MODEL_OVERRIDES,
  resolveSixRoleAssignments,
} from '../src/constants/agentRoles';
import {
  computeStudyGuideOverallStatus,
  parseStrictGuideCriticPayload,
  runStudyGuideAuditCouncil,
  sanitizeStudyGuideSection,
  sanitizeStudyGuideText,
} from '../src/utils/studyGuideAudit';

function makeRichSection(overrides: Partial<StudyGuideSection> = {}): StudyGuideSection {
  return {
    title: overrides.title ?? 'Kesetimbangan Kimia & Pergeseran Le Chatelier',
    summary:
      overrides.summary ??
      'Kesetimbangan dinamis tercapai saat laju reaksi maju sama dengan laju reaksi balik pada sistem tertutup.',
    deepExplanation:
      overrides.deepExplanation ??
      'Ketika sistem berada dalam kesetimbangan pada suhu konstan, kuosien reaksi $Q_c$ bernilai sama dengan konstanta kesetimbangan $K_c$. Apabila konsentrasi salah satu pereaksi ditambah, laju reaksi maju meningkat sesaat sehingga $Q_c < K_c$ dan sistem bergeser ke kanan.\n\nPenting diperhatikan bahwa perubahan tekanan atau konsentrasi hanya menggeser posisi kesetimbangan tanpa mengubah nilai numerik $K_c$. Nilai $K_c$ hanya berubah ketika ==suhu sistem berubah== sesuai persamaan van \'t Hoff.',
    mechanismOrDerivation: overrides.mechanismOrDerivation ?? [
      'Bandingkan kuosien reaksi $Q_c$ dengan konstanta kesetimbangan $K_c$.',
      'Jika $Q_c < K_c$, laju reaksi maju mendominasi hingga kesetimbangan baru tercapai.',
    ],
    keyPoints: overrides.keyPoints ?? [
      'Kesetimbangan bersifat dinamis, bukan reaksi berhenti.',
      'Katalis mempercepat tercapainya kesetimbangan tanpa menggeser $K_c$.',
    ],
    workedExamples: overrides.workedExamples ?? [
      {
        title: 'Pengaruh Penambahan $N_2$ pada Sintesis Amonia',
        problemOrCase:
          'Pada reaksi $N_2(g) + 3H_2(g) \\rightleftharpoons 2NH_3(g)$, gas $N_2$ disuntikkan pada suhu tetap.',
        stepByStepSolution: [
          'Konsentrasi $[N_2]$ meningkat sehingga penyebut $Q_c$ membesar dan $Q_c < K_c$.',
          'Reaksi bergeser ke kanan membentuk lebih banyak $NH_3$ dan mengonsumsi sebagian $H_2$.',
        ],
        takeaway: 'Penambahan pereaksi menurunkan $Q_c$ sesaat dan memicu pergeseran ke produk.',
      },
    ],
    commonPitfalls: overrides.commonPitfalls ?? [
      {
        misconception: 'Mengira penambahan katalis meningkatkan hasil produk kesetimbangan.',
        correction:
          'Katalis menurunkan energi aktivasi reaksi maju dan balik secara setara sehingga hanya mempercepat waktu tercapainya kesetimbangan, tidak mengubah $K_c$ maupun komposisi akhir.',
      },
    ],
    synthesisNote:
      overrides.synthesisNote ??
      'Hubungkan konsep $Q_c$ vs $K_c$ dengan termodinamika $\\Delta G = \\Delta G^\\circ + RT \\ln Q$.',
    glossary: overrides.glossary ?? [
      {
        term: 'Kuosien Reaksi (Qc)',
        definition: 'Perbandingan hasil kali konsentrasi produk terhadap pereaksi pada kondisi tertentu.',
      },
    ],
  };
}

describe('Study Guide Multi-Agent Check & Balance Council', () => {
  it('skips Chief Editor Reconciler when both Depth Critic and Pedagogy Critic unanimously pass', async () => {
    const calledRoles: string[] = [];

    const result = await runStudyGuideAuditCouncil({
      overview: 'Ringkasan kesetimbangan kimia lengkap.',
      conceptConnections: ['Kinetika bertemu termodinamika melalui Q vs K.'],
      sections: [makeRichSection()],
      sourceSegments: ['Materi lengkap kesetimbangan kimia dan Le Chatelier...'],
      language: 'id',
      authorSlot: 1,
      authorModel: 'model-author',
      depthCriticSlot: 3,
      depthCriticModel: 'model-depth',
      pedagogyCriticSlot: 5,
      pedagogyCriticModel: 'model-ped',
      reconcilerSlot: 6,
      reconcilerModel: 'model-editor',
      callAgent: async ({ role, preferredSlot }) => {
        calledRoles.push(role);
        return {
          content: JSON.stringify({
            overallVerdict: 'pass',
            overallNote: 'Kedalaman dan kejelasan memadai tanpa penyederhanaan berlebih.',
            sectionFindings: [
              { sectionIndex: 0, verdict: 'pass' },
            ],
          }),
          usedSlotIndex: preferredSlot,
          modelId: `mock-${role}`,
          latencyMs: 120,
        };
      },
    });

    assert.deepEqual(calledRoles.sort(), ['depth_critic', 'pedagogy_critic']);
    assert.equal(result.auditSummary.overallStatus, 'pass');
    assert.equal(result.auditSummary.reconcilerDecision, 'not_required');
    assert.equal(result.auditSummary.depthVerdict, 'pass');
    assert.equal(result.auditSummary.pedagogyVerdict, 'pass');
  });

  it('invokes Chief Editor Reconciler to deepen oversimplified sections flagged by critics', async () => {
    const shallowSection: StudyGuideSection = {
      title: 'Hukum Hess & Entalpi Reaksi',
      summary: 'Entalpi hanya bergantung pada keadaan awal dan akhir.',
      deepExplanation: 'Terlalu singkat.',
      keyPoints: ['Delta H bersifat aditif.'],
      glossary: [],
    };

    const calledRoles: string[] = [];

    const result = await runStudyGuideAuditCouncil({
      overview: 'Ringkasan termokimia.',
      sections: [shallowSection],
      sourceSegments: [
        'Hukum Hess menyatakan bahwa perubahan entalpi reaksi total tidak bergantung pada lintasan reaksi, melainkan hanya keadaan awal dan akhir. Jika reaksi dibalik, tanda Delta H dibalik; jika dikali koefisien n, Delta H dikali n. Materi panjang >600 karakter untuk memicu evaluasi mendalam terhadap kondisi standar 298 K dan 1 atm serta contoh penerapan tiga tahap pembakaran karbon.',
      ],
      language: 'id',
      authorSlot: 1,
      authorModel: 'model-author',
      depthCriticSlot: 3,
      depthCriticModel: 'model-depth',
      pedagogyCriticSlot: 5,
      pedagogyCriticModel: 'model-ped',
      reconcilerSlot: 6,
      reconcilerModel: 'model-editor',
      callAgent: async ({ role, preferredSlot }) => {
        calledRoles.push(role);
        if (role === 'depth_critic') {
          return {
            content: JSON.stringify({
              overallVerdict: 'revise',
              overallNote: 'Bagian 0 terlalu dangkal dan menghilangkan aturan pembalikan tanda Delta H.',
              sectionFindings: [
                {
                  sectionIndex: 0,
                  verdict: 'revise',
                  missingNuances: 'Aturan membalik dan mengalikan persamaan termokimia hilang.',
                  concreteUpgrade: 'Tambahkan penjelasan mendalam serta contoh 2 tahap.',
                },
              ],
            }),
            usedSlotIndex: preferredSlot,
            modelId: 'mock-depth',
            latencyMs: 95,
          };
        }
        if (role === 'pedagogy_critic') {
          return {
            content: JSON.stringify({
              overallVerdict: 'revise',
              overallNote: 'Belum ada contoh kasus bertahap dan peringatan jebakan umum.',
              sectionFindings: [
                {
                  sectionIndex: 0,
                  verdict: 'revise',
                  missingNuances: 'Tidak ada workedExamples maupun commonPitfalls.',
                  concreteUpgrade: 'Sertakan contoh hitung siklus Hess lengkap.',
                },
              ],
            }),
            usedSlotIndex: preferredSlot,
            modelId: 'mock-pedagogy',
            latencyMs: 110,
          };
        }

        // Chief Editor Reconciler
        return {
          content: JSON.stringify({
            improvedOverview:
              'Termokimia menganalisis aliran energi kalor reaksi kimia pada tekanan tetap melalui fungsi keadaan entalpi.',
            conceptConnections: ['Hukum Hess menghubungkan siklus reaksi bertahap dengan entalpi pembentukan standar.'],
            reconcilerNote: 'Memperdalam penjelasan Hukum Hess, contoh siklus 2 tahap, dan jebakan koefisien.',
            revisedSections: [
              {
                sectionIndex: 0,
                deepExplanation:
                  'Karena entalpi ($H$) merupakan ==fungsi keadaan==, perubahan entalpi total $\\Delta H$ hanya ditentukan oleh keadaan awal reaktan dan keadaan akhir produk.\n\nKonsekuensi langsungnya: membalik persamaan reaksi membalik tanda $\\Delta H$, sedangkan mengalikan seluruh koefisien dengan faktor $n$ turut mengalikan nilai $\\Delta H$ sebesar $n$ kali.',
                mechanismOrDerivation: [
                  'Identifikasi reaksi target dan fase zat (padat, cair, gas).',
                  'Balik atau skalakan persamaan tahap perantara agar spesi non-target saling meniadakan.',
                ],
                workedExamples: [
                  {
                    title: 'Menghitung Pembentukan CO dari Karbon',
                    problemOrCase: 'Diketahui $\\Delta H_1 = -393.5\\text{ kJ}$ dan $\\Delta H_2 = -283.0\\text{ kJ}$.',
                    stepByStepSolution: [
                      'Balik reaksi oksidasi CO menjadi CO2 sehingga $\\Delta H = +283.0\\text{ kJ}$.',
                      'Jumlahkan: $\\Delta H_{\\text{total}} = -393.5 + 283.0 = -110.5\\text{ kJ}$.',
                    ],
                    takeaway: 'Selalu cek fase zat sebelum mencoret spesi perantara.',
                  },
                ],
                commonPitfalls: [
                  {
                    misconception: 'Mencoret zat dengan rumus kimia sama padahal fasenya berbeda.',
                    correction:
                      'Hanya spesi dengan fase identik (misal sama-sama $H_2O(l)$) yang boleh dicoret langsung karena perubahan fase membutuhkan entalpi tambahan.',
                  },
                ],
                keyPoints: [
                  'Entalpi adalah fungsi keadaan.',
                  'Pembalikan reaksi membalik tanda $\\Delta H$.',
                  'Fase zat wajib sama sebelum eliminasi antar tahap.',
                ],
                glossary: [
                  {
                    term: 'Fungsi Keadaan',
                    definition: 'Besaran termodinamika yang hanya bergantung pada kondisi awal dan akhir.',
                  },
                ],
              },
            ],
          }),
          usedSlotIndex: preferredSlot,
          modelId: 'mock-editor',
          latencyMs: 210,
        };
      },
    });

    assert.equal(calledRoles.includes('chief_editor'), true);
    assert.equal(result.auditSummary.overallStatus, 'reconciled');
    assert.equal(result.auditSummary.reconcilerDecision, 'reconciled');
    assert.deepEqual(result.auditSummary.revisedSectionIndices, [0]);
    assert.ok((result.sections[0].deepExplanation || '').includes('fungsi keadaan'));
    assert.equal(result.sections[0].workedExamples?.length, 1);
    assert.equal(result.sections[0].commonPitfalls?.length, 1);
    assert.equal(result.conceptConnections?.length, 1);
  });

  it('fails closed to unverified when critic JSON fails or reconciler omits flagged sections', async () => {
    const badParse = parseStrictGuideCriticPayload('{malformed json', 2);
    assert.equal(badParse.verdict, 'unverified');

    const statusOnMissingCritic = computeStudyGuideOverallStatus({
      depthVerdict: 'unverified',
      pedagogyVerdict: 'pass',
      reconcilerDecision: 'not_required',
      revisedCount: 0,
    });
    assert.equal(statusOnMissingCritic, 'unverified');

    const failClosedResult = await runStudyGuideAuditCouncil({
      overview: 'Ringkasan.',
      sections: [makeRichSection()],
      sourceSegments: ['Sumber materi singkat.'],
      language: 'id',
      authorSlot: 1,
      authorModel: 'm1',
      depthCriticSlot: 3,
      depthCriticModel: 'm3',
      pedagogyCriticSlot: 5,
      pedagogyCriticModel: 'm5',
      reconcilerSlot: 6,
      reconcilerModel: 'm6',
      callAgent: async ({ role, preferredSlot }) => {
        if (role === 'depth_critic') {
          return {
            content: JSON.stringify({
              overallVerdict: 'revise',
              overallNote: 'Perlu tambahan syarat suhu.',
              sectionFindings: [{ sectionIndex: 0, verdict: 'revise' }],
            }),
            usedSlotIndex: preferredSlot,
            modelId: 'm3',
            latencyMs: 50,
          };
        }
        if (role === 'pedagogy_critic') {
          throw new Error('Timeout 504');
        }
        // Chief editor throws -> must stay unverified
        throw new Error('Rate limit 429');
      },
    });

    assert.equal(failClosedResult.auditSummary.pedagogyVerdict, 'unverified');
    assert.equal(failClosedResult.auditSummary.reconcilerDecision, 'unverified');
    assert.equal(failClosedResult.auditSummary.overallStatus, 'unverified');
  });

  it('sanitizes Study Guide markdown tables, arrows, and unbalanced math signs safely', () => {
    const cleaned = sanitizeStudyGuideText(
      'Reaksi A + B -> C berjalan cepat.\\n\\n| Zat | Fase | |---|---| | A | gas |\\nNilai $x tetap.'
    );
    assert.ok(cleaned.includes('A + B → C'));
    assert.ok(cleaned.includes('| Zat | Fase |\n|---|---|'));
    assert.equal((cleaned.match(/\$/g) || []).length % 2, 0);

    const sec = sanitizeStudyGuideSection(
      makeRichSection({
        summary: 'Perubahan X -> Y pada tekanan tetap.',
      })
    );
    assert.ok(sec.summary.includes('X → Y'));
  });
});

describe('Heterogeneous 3-Model Default Formation (Gemini, Luna, DeepSeek)', () => {
  it('defines the optimal default models across all 6 slots', () => {
    assert.equal(DEFAULT_SLOT_MODEL_OVERRIDES[1], 'gemini-3-8-flash');
    assert.equal(DEFAULT_SLOT_MODEL_OVERRIDES[2], 'gpt-6-luna');
    assert.equal(DEFAULT_SLOT_MODEL_OVERRIDES[3], 'deepseek-v4-1-flash-1017');
    assert.equal(DEFAULT_SLOT_MODEL_OVERRIDES[4], 'gemini-3-8-flash');
    assert.equal(DEFAULT_SLOT_MODEL_OVERRIDES[5], 'deepseek-v4-1-flash-1017');
    assert.equal(DEFAULT_SLOT_MODEL_OVERRIDES[6], 'gpt-6-luna');
  });

  it('assigns 3-model heterogeneous defaults across all 6 roles with dedicated slots', () => {
    const slots: ApiKeySlot[] = [
      { slotIndex: 1, label: 'K1', apiKey: 'coa_k1', status: 'ready', requestCount: 0 },
      { slotIndex: 2, label: 'K2', apiKey: 'coa_k2', status: 'ready', requestCount: 0 },
      { slotIndex: 3, label: 'K3', apiKey: 'coa_k3', status: 'ready', requestCount: 0 },
      { slotIndex: 4, label: 'K4', apiKey: 'coa_k4', status: 'ready', requestCount: 0 },
      { slotIndex: 5, label: 'K5', apiKey: 'coa_k5', status: 'ready', requestCount: 0 },
      { slotIndex: 6, label: 'K6', apiKey: 'coa_k6', status: 'ready', requestCount: 0 },
    ];

    const assignments = resolveSixRoleAssignments(slots, 1, 'gpt-6-luna', DEFAULT_SLOT_MODEL_OVERRIDES);

    assert.equal(assignments.architect.modelId, 'gemini-3-8-flash');
    assert.equal(assignments.builder.modelId, 'gpt-6-luna');
    assert.equal(assignments.substance_critic.modelId, 'deepseek-v4-1-flash-1017');
    assert.equal(assignments.psychometric_critic.modelId, 'gemini-3-8-flash');
    assert.equal(assignments.editorial_critic.modelId, 'deepseek-v4-1-flash-1017');
    assert.equal(assignments.arbitrator.modelId, 'gpt-6-luna');
  });

  it('preserves heterogeneous role models even when only 1 key is active without overrides', () => {
    const singleSlot: ApiKeySlot[] = [
      { slotIndex: 1, label: 'Single Key', apiKey: 'coa_k1', status: 'ready', requestCount: 0 },
    ];

    const assignments = resolveSixRoleAssignments(singleSlot, 1, 'gpt-6-luna', {});

    assert.equal(assignments.architect.modelId, 'gemini-3-8-flash');
    assert.equal(assignments.builder.modelId, 'gpt-6-luna');
    assert.equal(assignments.substance_critic.modelId, 'deepseek-v4-1-flash-1017');
    assert.equal(assignments.psychometric_critic.modelId, 'gemini-3-8-flash');
    assert.equal(assignments.editorial_critic.modelId, 'deepseek-v4-1-flash-1017');
    assert.equal(assignments.arbitrator.modelId, 'gpt-6-luna');
  });
});

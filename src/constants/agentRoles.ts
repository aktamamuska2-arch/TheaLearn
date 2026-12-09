import { AgentRoleId6, ApiKeySlot, SlotModelOverrides } from '../types';

export interface SixAgentRoleDefinition {
  roleId: Exclude<AgentRoleId6, 'layout_linter'>;
  preferredSlot: number; // 1..6
  defaultModelId: string;
  shortNameId: string;
  shortNameEn: string;
  titleId: string;
  titleEn: string;
  dimensionId: string;
  dimensionEn: string;
}

export const DEFAULT_ROLE_MODELS: Record<Exclude<AgentRoleId6, 'layout_linter'>, string> = {
  architect: 'gemini-3-8-flash',
  builder: 'gpt-6-luna',
  substance_critic: 'deepseek-v4-1-flash-1017',
  psychometric_critic: 'gemini-3-8-flash',
  editorial_critic: 'deepseek-v4-1-flash-1017',
  arbitrator: 'gpt-6-luna',
};

export const DEFAULT_SLOT_MODEL_OVERRIDES: SlotModelOverrides = {
  1: 'gemini-3-8-flash',
  2: 'gpt-6-luna',
  3: 'deepseek-v4-1-flash-1017',
  4: 'gemini-3-8-flash',
  5: 'deepseek-v4-1-flash-1017',
  6: 'gpt-6-luna',
};

export const SIX_AGENT_ROLES: SixAgentRoleDefinition[] = [
  {
    roleId: 'architect',
    preferredSlot: 1,
    defaultModelId: 'gemini-3-8-flash',
    shortNameId: 'Arsitek',
    shortNameEn: 'Architect',
    titleId: 'Syllabus Architect',
    titleEn: 'Syllabus Architect',
    dimensionId: 'Peta Materi & Jangkar PDF',
    dimensionEn: 'Syllabus Scope & Source Grounding',
  },
  {
    roleId: 'builder',
    preferredSlot: 2,
    defaultModelId: 'gpt-6-luna',
    shortNameId: 'Builder',
    shortNameEn: 'Builder',
    titleId: 'Question Builder',
    titleEn: 'Question Builder',
    dimensionId: 'Konstruksi Soal & Variasi Format',
    dimensionEn: 'Question Construction & Format Diversity',
  },
  {
    roleId: 'substance_critic',
    preferredSlot: 3,
    defaultModelId: 'deepseek-v4-1-flash-1017',
    shortNameId: 'Kritikus Ilmu',
    shortNameEn: 'Substance Critic',
    titleId: 'Adversarial Substance Critic',
    titleEn: 'Adversarial Substance Critic',
    dimensionId: 'Uji Buta, Logika & Pembela Pengecoh',
    dimensionEn: 'Blind Solve, Logic & Distractor Defense',
  },
  {
    roleId: 'psychometric_critic',
    preferredSlot: 4,
    defaultModelId: 'gemini-3-8-flash',
    shortNameId: 'Psikometrik',
    shortNameEn: 'Psychometrician',
    titleId: 'Bloom & Distractor Psychometrician',
    titleEn: 'Bloom & Distractor Psychometrician',
    dimensionId: 'Kedalaman Likert & Kualitas Jebakan',
    dimensionEn: 'Cognitive Depth & Distractor Quality',
  },
  {
    roleId: 'editorial_critic',
    preferredSlot: 5,
    defaultModelId: 'deepseek-v4-1-flash-1017',
    shortNameId: 'Editor Visual',
    shortNameEn: 'Editorial Critic',
    titleId: 'Human-Eye Editorial & Layout Critic',
    titleEn: 'Human-Eye Editorial & Layout Critic',
    dimensionId: 'Keterbacaan Mata Manusia & Tata Letak',
    dimensionEn: 'Human Readability & Layout Polish',
  },
  {
    roleId: 'arbitrator',
    preferredSlot: 6,
    defaultModelId: 'gpt-6-luna',
    shortNameId: 'Arbitrator',
    shortNameEn: 'Arbitrator',
    titleId: 'Arbitrator & Reconciler',
    titleEn: 'Arbitrator & Reconciler',
    dimensionId: 'Hakim Konflik & Sinkronisasi Kunci',
    dimensionEn: 'Conflict Judge & Final Reconciliation',
  },
];

export interface ResolvedRoleAssignment {
  roleId: Exclude<AgentRoleId6, 'layout_linter'>;
  preferredSlot: number;
  assignedSlotIndex: number;
  modelId: string;
  isDedicatedSlot: boolean;
}

/**
 * Distributes the 6 heterogeneous agent roles across healthy configured API slots.
 * - When all 6 slots are healthy, each role strictly maps to its dedicated slot (1..6).
 * - When fewer healthy slots exist, roles are spread round-robin while avoiding
 *   assigning Builder and Critic roles to the same slot whenever >= 2 healthy keys exist.
 * - Each role defaults to its specialized heterogeneous model (gemini-3-8-flash,
 *   gpt-6-luna, deepseek-v4-1-flash-1017) unless explicitly overridden by slot.
 */
export function resolveSixRoleAssignments(
  slots: ApiKeySlot[],
  activeSlotIndex: number,
  defaultModel: string,
  slotModelOverrides?: SlotModelOverrides
): Record<Exclude<AgentRoleId6, 'layout_linter'>, ResolvedRoleAssignment> {
  const now = Date.now();
  const healthy = slots.filter(
    (s) =>
      s.apiKey.trim().length > 0 &&
      s.status !== 'invalid' &&
      !(s.status === 'exhausted' && typeof s.cooldownUntil === 'number' && s.cooldownUntil > now)
  );

  const healthyByIdx = new Map<number, ApiKeySlot>(healthy.map((s) => [s.slotIndex, s]));
  const fallbackPool = healthy.length > 0 ? healthy : slots.filter((s) => s.apiKey.trim().length > 0);
  const effectivePool =
    fallbackPool.length > 0
      ? fallbackPool
      : [{ slotIndex: activeSlotIndex || 1, label: 'Slot 1', apiKey: '', status: 'empty' as const, requestCount: 0 }];

  // Pick Builder slot first: prefer Slot 2 if healthy, else activeSlotIndex, else first healthy
  const builderSlotObj =
    healthyByIdx.get(2) ||
    healthyByIdx.get(activeSlotIndex) ||
    effectivePool[0];
  const builderSlotIdx = builderSlotObj.slotIndex;

  // Non-builder pool for critics/arbitrator when >= 2 healthy keys exist
  const nonBuilderPool = effectivePool.filter((s) => s.slotIndex !== builderSlotIdx);
  let rrCursor = 0;

  const assignments = {} as Record<
    Exclude<AgentRoleId6, 'layout_linter'>,
    ResolvedRoleAssignment
  >;

  for (const roleDef of SIX_AGENT_ROLES) {
    let chosenSlot = roleDef.preferredSlot;
    let isDedicated = false;

    if (roleDef.roleId === 'builder') {
      chosenSlot = builderSlotIdx;
      isDedicated = Boolean(healthyByIdx.get(2));
    } else if (healthyByIdx.has(roleDef.preferredSlot)) {
      chosenSlot = roleDef.preferredSlot;
      isDedicated = chosenSlot !== builderSlotIdx || effectivePool.length === 1;
    } else if (nonBuilderPool.length > 0) {
      chosenSlot = nonBuilderPool[rrCursor % nonBuilderPool.length].slotIndex;
      rrCursor++;
      isDedicated = false;
    } else {
      chosenSlot = effectivePool[0].slotIndex;
      isDedicated = false;
    }

    const explicitSlotOverride = slotModelOverrides?.[chosenSlot]?.trim();
    const explicitPreferredOverride = slotModelOverrides?.[roleDef.preferredSlot]?.trim();
    const roleDefault = DEFAULT_ROLE_MODELS[roleDef.roleId] || roleDef.defaultModelId;
    const resolvedModel =
      explicitSlotOverride || explicitPreferredOverride || roleDefault || defaultModel;

    assignments[roleDef.roleId] = {
      roleId: roleDef.roleId,
      preferredSlot: roleDef.preferredSlot,
      assignedSlotIndex: chosenSlot,
      modelId: resolvedModel,
      isDedicatedSlot: isDedicated,
    };
  }

  return assignments;
}

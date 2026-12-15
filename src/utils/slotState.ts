import { ApiKeySlot } from '../types';

export type SlotUpdater = (prev: ApiKeySlot) => ApiKeySlot;
export type SlotMutateFn = (slotIndex: number, updater: SlotUpdater) => void;

export interface SlotPoolCoordinator {
  getSlots: () => ApiKeySlot[];
  getSlot: (slotIndex: number) => ApiKeySlot | undefined;
  acquireSlot: (slotIndex: number) => void;
  releaseSlot: (
    slotIndex: number,
    options?: { keepActiveOnSuccess?: boolean }
  ) => void;
  mutateSlot: SlotMutateFn;
  isSlotInFlight: (slotIndex: number) => boolean;
}

export function applySingleSlotMutation(
  slots: ApiKeySlot[],
  slotIndex: number,
  updater: SlotUpdater
): ApiKeySlot[] {
  let changed = false;
  const next = slots.map((s) => {
    if (s.slotIndex !== slotIndex) return s;
    changed = true;
    return updater(s);
  });
  return changed ? next : slots;
}

/**
 * Coordinates atomic single-slot updates across parallel AI workers without
 * letting stale worker snapshots overwrite concurrent slots' status, requestCount,
 * or cooldownUntil fields, and without demoting other concurrently active slots.
 */
export function createSlotCoordinator(params: {
  initialSlots: ApiKeySlot[];
  onSlotsChange: (updated: ApiKeySlot[]) => void;
  onSlotMutate?: SlotMutateFn;
}): SlotPoolCoordinator {
  let localSlots = params.initialSlots.map((s) => ({ ...s }));
  const inFlightCounts = new Map<number, number>();

  const mutateSlot: SlotMutateFn = (slotIndex, updater) => {
    localSlots = applySingleSlotMutation(localSlots, slotIndex, updater);
    if (params.onSlotMutate) {
      params.onSlotMutate(slotIndex, updater);
    } else {
      params.onSlotsChange(localSlots);
    }
  };

  const acquireSlot = (slotIndex: number) => {
    const nextCount = (inFlightCounts.get(slotIndex) ?? 0) + 1;
    inFlightCounts.set(slotIndex, nextCount);
    mutateSlot(slotIndex, (s) => ({
      ...s,
      status: 'active',
      cooldownUntil: undefined,
    }));
  };

  const releaseSlot = (
    slotIndex: number,
    options?: { keepActiveOnSuccess?: boolean }
  ) => {
    const currentCount = inFlightCounts.get(slotIndex) ?? 0;
    const nextCount = Math.max(0, currentCount - 1);
    if (nextCount === 0) {
      inFlightCounts.delete(slotIndex);
    } else {
      inFlightCounts.set(slotIndex, nextCount);
    }

    if (options?.keepActiveOnSuccess || nextCount > 0) {
      return;
    }

    mutateSlot(slotIndex, (s) => {
      if (s.status !== 'active') return s;
      return {
        ...s,
        status: s.apiKey.trim() ? 'ready' : 'empty',
      };
    });
  };

  return {
    getSlots: () => localSlots,
    getSlot: (slotIndex) => localSlots.find((s) => s.slotIndex === slotIndex),
    acquireSlot,
    releaseSlot,
    mutateSlot,
    isSlotInFlight: (slotIndex) => (inFlightCounts.get(slotIndex) ?? 0) > 0,
  };
}

import { ApiKeySlot } from '../types';

export interface ExtractedKeyMatch {
  key: string;
  detectedSlotIndex?: number; // 1 to 6
  detectedLabel?: string;
  sourceContext?: string;
}

export interface ParseApiKeysResult {
  matches: ExtractedKeyMatch[];
  assignedSlots: Array<{
    slotIndex: number; // 1 to 6
    key: string;
    label: string;
  }>;
  unassignedKeys: string[];
  totalDetected: number;
}

// Matches Coarena API key format: coa_... (alphanumeric, dash, underscore, len 16-64)
const COARENA_KEY_REGEX = /\bcoa_[a-zA-Z0-9_-]{16,64}\b/gi;

// Secondary fallback patterns for alternative API keys if user pastes them
const CA_KEY_REGEX = /\bca_[a-zA-Z0-9_-]{16,64}\b/gi;
const SK_KEY_REGEX = /\bsk-[a-zA-Z0-9_-]{20,80}\b/gi;

/**
 * Extracts and maps API keys from arbitrary notes text using pure deterministic regex & logic (no AI).
 * Detects line numbers (1..6), prefixes like "Slot 1:", "Key 2 -", "[3]", and sequential order.
 */
export function extractApiKeysFromText(rawText: string): ParseApiKeysResult {
  if (!rawText || typeof rawText !== 'string') {
    return { matches: [], assignedSlots: [], unassignedKeys: [], totalDetected: 0 };
  }

  // Normalize string but preserve character positions
  const cleanText = rawText.replace(/[\u200B-\u200D\uFEFF]/g, '');

  const rawMatches: Array<{
    key: string;
    index: number;
    detectedSlotIndex?: number;
    detectedLabel?: string;
    context: string;
  }> = [];

  const seenKeys = new Set<string>();

  const scanForPattern = (pattern: RegExp) => {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(cleanText)) !== null) {
      const key = match[0].trim();
      const matchIndex = match.index;

      if (seenKeys.has(key.toLowerCase())) {
        continue;
      }
      seenKeys.add(key.toLowerCase());

      // Look at context preceding the key (up to 50 characters before)
      const startContext = Math.max(0, matchIndex - 50);
      const preContext = cleanText.slice(startContext, matchIndex);

      // Check for slot numbering in preceding context
      // Patterns: "1.", "1)", "[1]", "Key 1:", "Slot 1 -", "No. 1", "#1", "1 :"
      let detectedSlotIndex: number | undefined;
      let detectedLabel: string | undefined;

      const numMatch = preContext.match(
        /(?:(?:slot|key|kunci|no\.?|nomor|akun)\s*[:#-]?\s*)?([1-6])\s*[\.:\)\-\]\s](?:\s*(?:coarena|api|key)?\s*[:=-]?\s*)?$/i
      );

      if (numMatch && numMatch[1]) {
        const parsedNum = parseInt(numMatch[1], 10);
        if (parsedNum >= 1 && parsedNum <= 6) {
          detectedSlotIndex = parsedNum;
        }
      }

      // Check for custom label in line if available (e.g. "Akun Utama 1", "Cadangan 2")
      const labelMatch = preContext.match(
        /([a-zA-Z0-9_\s]{2,20})\s*[:=-]\s*$/
      );
      if (labelMatch && labelMatch[1]) {
        const candidateLabel = labelMatch[1].trim();
        if (candidateLabel.length <= 16 && !/^(?:http|https|coa|sk)/i.test(candidateLabel)) {
          detectedLabel = candidateLabel;
        }
      }

      rawMatches.push({
        key,
        index: matchIndex,
        detectedSlotIndex,
        detectedLabel,
        context: cleanText.slice(Math.max(0, matchIndex - 15), Math.min(cleanText.length, matchIndex + key.length + 15)),
      });
    }
  };

  // 1. Scan Coarena standard keys first
  scanForPattern(COARENA_KEY_REGEX);

  // 2. Scan secondary formats if few or no keys found
  if (rawMatches.length === 0) {
    scanForPattern(CA_KEY_REGEX);
  }
  if (rawMatches.length === 0) {
    scanForPattern(SK_KEY_REGEX);
  }

  // Sort matches by their order in original text
  rawMatches.sort((a, b) => a.index - b.index);

  // Map to 6 slots deterministically
  const slotMap = new Map<number, { key: string; label: string }>();
  const unassignedKeys: string[] = [];

  // Pass 1: Place keys that had an explicit slot number (1..6)
  const remainingMatches: typeof rawMatches = [];
  for (const m of rawMatches) {
    if (m.detectedSlotIndex && !slotMap.has(m.detectedSlotIndex)) {
      slotMap.set(m.detectedSlotIndex, {
        key: m.key,
        label: m.detectedLabel || `Key ${m.detectedSlotIndex}`,
      });
    } else {
      remainingMatches.push(m);
    }
  }

  // Pass 2: Fill remaining empty slots (1 to 6) with remaining keys in order
  let currentSlotCursor = 1;
  for (const m of remainingMatches) {
    // Find next available slot 1..6
    while (currentSlotCursor <= 6 && slotMap.has(currentSlotCursor)) {
      currentSlotCursor++;
    }

    if (currentSlotCursor <= 6) {
      slotMap.set(currentSlotCursor, {
        key: m.key,
        label: m.detectedLabel || `Key ${currentSlotCursor}`,
      });
      currentSlotCursor++;
    } else {
      unassignedKeys.push(m.key);
    }
  }

  const assignedSlots: Array<{ slotIndex: number; key: string; label: string }> = [];
  for (let s = 1; s <= 6; s++) {
    if (slotMap.has(s)) {
      const item = slotMap.get(s)!;
      assignedSlots.push({
        slotIndex: s,
        key: item.key,
        label: item.label,
      });
    }
  }

  return {
    matches: rawMatches.map((m) => ({
      key: m.key,
      detectedSlotIndex: m.detectedSlotIndex,
      detectedLabel: m.detectedLabel,
      sourceContext: m.context,
    })),
    assignedSlots,
    unassignedKeys,
    totalDetected: rawMatches.length,
  };
}

/**
 * Merges extracted keys into existing slots, preserving existing labels and resetting status to 'ready'.
 */
export function applyExtractedKeysToSlots(
  currentSlots: ApiKeySlot[],
  extracted: ParseApiKeysResult,
  options?: {
    overwriteAll?: boolean; // If true, replaces all slots that have extracted keys
    preserveLabels?: boolean;
  }
): ApiKeySlot[] {
  const assignedMap = new Map(extracted.assignedSlots.map((item) => [item.slotIndex, item]));

  return currentSlots.map((slot) => {
    const extractedItem = assignedMap.get(slot.slotIndex);
    if (!extractedItem) {
      return slot;
    }

    const newKey = extractedItem.key.trim();
    const isNewKey = newKey !== slot.apiKey.trim();

    return {
      ...slot,
      apiKey: newKey,
      label:
        options?.preserveLabels && slot.label && slot.label !== `Key ${slot.slotIndex}`
          ? slot.label
          : extractedItem.label || slot.label || `Key ${slot.slotIndex}`,
      status: newKey ? (isNewKey ? 'ready' : slot.status) : 'empty',
      lastError: isNewKey ? undefined : slot.lastError,
      cooldownUntil: isNewKey ? undefined : slot.cooldownUntil,
    };
  });
}

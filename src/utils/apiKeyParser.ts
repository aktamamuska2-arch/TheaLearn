import { AiProvider, ApiKeySlot } from '../types';
import { detectProviderFromApiKey } from './aiProvider';

export interface ExtractedKeyMatch {
  key: string;
  provider: AiProvider;
  detectedSlotIndex?: number; // 1 to 6
  detectedLabel?: string;
  sourceContext?: string;
}

export interface ParseApiKeysResult {
  matches: ExtractedKeyMatch[];
  assignedSlots: Array<{
    slotIndex: number; // 1 to 6
    key: string;
    provider: AiProvider;
    label: string;
  }>;
  unassignedKeys: string[];
  totalDetected: number;
}

// Matches Coarena API key format: coa_... (alphanumeric, dash, underscore, len 16-64)
const COARENA_KEY_REGEX = /\bcoa_[a-zA-Z0-9_-]{16,64}\b/gi;

// Matches Groq API key format: gsk_... (alphanumeric, dash, underscore, len 20-120)
const GROQ_KEY_REGEX = /\bgsk_[a-zA-Z0-9_-]{20,120}\b/gi;

// Matches Google AI Studio API key formats: AQ.<token> or AIza<token>
const GEMINI_AQ_KEY_REGEX = /\bAQ\.[a-zA-Z0-9_-]{20,120}(?![a-zA-Z0-9_-])/g;
const GEMINI_AIZA_KEY_REGEX = /\bAIza[0-9A-Za-z_-]{30,50}(?![a-zA-Z0-9_-])/g;

// Secondary fallback patterns for alternative API keys if user pastes them
const CA_KEY_REGEX = /\bca_[a-zA-Z0-9_-]{16,64}\b/gi;
const SK_KEY_REGEX = /\bsk-[a-zA-Z0-9_-]{20,80}\b/gi;

/**
 * Extracts and maps API keys (Coarena, Groq & Google AI Studio) from arbitrary notes text using deterministic regex & logic.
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
    provider: AiProvider;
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

      let detectedSlotIndex: number | undefined;
      let detectedLabel: string | undefined;

      const currentLinePre = preContext.split(/\r?\n/).pop() || '';
      const numMatch =
        currentLinePre.match(
          /^\s*(?:(?:slot|key|kunci|no\.?|nomor|akun)\s*[:#-]?\s*)?[\[\(#]?([1-6])[\.\):\-\]]/i
        ) ||
        currentLinePre.match(
          /(?:^|\s)(?:slot|key|kunci|no\.?|nomor|akun)\s*[:#-]?\s*([1-6])(?:\s*[\.:\)\-\]]|\s*$)/i
        );

      if (numMatch && numMatch[1]) {
        const parsedNum = parseInt(numMatch[1], 10);
        if (parsedNum >= 1 && parsedNum <= 6) {
          detectedSlotIndex = parsedNum;
        }
      }

      const labelMatch = preContext.match(
        /([a-zA-Z0-9_\s]{2,20})\s*[:=-]\s*$/
      );
      if (labelMatch && labelMatch[1]) {
        const candidateLabel = labelMatch[1].trim();
        if (candidateLabel.length <= 16 && !/^(?:http|https|coa|gsk|sk|aq|aiza)/i.test(candidateLabel)) {
          detectedLabel = candidateLabel;
        }
      }

      const provider = detectProviderFromApiKey(key);
      rawMatches.push({
        key,
        provider,
        index: matchIndex,
        detectedSlotIndex,
        detectedLabel,
        context: cleanText.slice(Math.max(0, matchIndex - 15), Math.min(cleanText.length, matchIndex + key.length + 15)),
      });
    }
  };

  // 1. Always scan Coarena (coa_), Groq (gsk_), and Google AI Studio (AQ. / AIza) keys so mixed notes work seamlessly
  scanForPattern(COARENA_KEY_REGEX);
  scanForPattern(GROQ_KEY_REGEX);
  scanForPattern(GEMINI_AQ_KEY_REGEX);
  scanForPattern(GEMINI_AIZA_KEY_REGEX);

  // 2. Scan secondary formats if no primary keys found
  if (rawMatches.length === 0) {
    scanForPattern(CA_KEY_REGEX);
  }
  if (rawMatches.length === 0) {
    scanForPattern(SK_KEY_REGEX);
  }

  // Sort matches by their order in original text
  rawMatches.sort((a, b) => a.index - b.index);

  // Map to 6 slots deterministically
  const slotMap = new Map<number, { key: string; provider: AiProvider; label: string }>();
  const unassignedKeys: string[] = [];

  const defaultLabelFor = (slotNum: number, provider: AiProvider) =>
    provider === 'groq' ? `Groq ${slotNum}` : provider === 'gemini' ? `Gemini ${slotNum}` : `Key ${slotNum}`;

  // Pass 1: Place keys that had an explicit slot number (1..6)
  const remainingMatches: typeof rawMatches = [];
  for (const m of rawMatches) {
    if (m.detectedSlotIndex && !slotMap.has(m.detectedSlotIndex)) {
      slotMap.set(m.detectedSlotIndex, {
        key: m.key,
        provider: m.provider,
        label: m.detectedLabel || defaultLabelFor(m.detectedSlotIndex, m.provider),
      });
    } else {
      remainingMatches.push(m);
    }
  }

  // Pass 2: Fill remaining empty slots (1 to 6) with remaining keys in order
  let currentSlotCursor = 1;
  for (const m of remainingMatches) {
    while (currentSlotCursor <= 6 && slotMap.has(currentSlotCursor)) {
      currentSlotCursor++;
    }

    if (currentSlotCursor <= 6) {
      slotMap.set(currentSlotCursor, {
        key: m.key,
        provider: m.provider,
        label: m.detectedLabel || defaultLabelFor(currentSlotCursor, m.provider),
      });
      currentSlotCursor++;
    } else {
      unassignedKeys.push(m.key);
    }
  }

  const assignedSlots: Array<{ slotIndex: number; key: string; provider: AiProvider; label: string }> = [];
  for (let s = 1; s <= 6; s++) {
    if (slotMap.has(s)) {
      const item = slotMap.get(s)!;
      assignedSlots.push({
        slotIndex: s,
        key: item.key,
        provider: item.provider,
        label: item.label,
      });
    }
  }

  return {
    matches: rawMatches.map((m) => ({
      key: m.key,
      provider: m.provider,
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
 * Merges extracted keys into existing slots, preserving existing custom labels and resetting status to 'ready'.
 */
export function applyExtractedKeysToSlots(
  currentSlots: ApiKeySlot[],
  extracted: ParseApiKeysResult,
  options?: {
    overwriteAll?: boolean;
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
      provider: extractedItem.provider,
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

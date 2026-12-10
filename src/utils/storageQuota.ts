import {
  getAllBlobRegistry,
  getAllMaterialMappings,
  isOpfsSupported,
} from './nativeBinaryStore';
import { StudySet } from '../types';

export interface StorageEstimateResult {
  usageBytes: number;
  quotaBytes: number;
  usagePercent: number;
  persisted: boolean;
  supported: boolean;
  isChromium: boolean;
  isOpfsSupported: boolean;
}

export interface StorageInventoryItem {
  hash: string;
  filename: string;
  mimeType: string;
  size: number;
  refCount: number;
  storageBackend: 'opfs' | 'idb' | 'handle';
  referencedSets: Array<{ setId: string; setTitle: string }>;
  isOrphaned: boolean;
  updatedAt: number;
}

export interface StorageInventorySummary {
  items: StorageInventoryItem[];
  totalUniqueBytes: number;
  totalReferencedBytes: number;
  dedupSavedBytes: number;
  orphanedBytes: number;
  uniqueBlobCount: number;
  totalFileCount: number;
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export async function getStorageQuotaEstimate(): Promise<StorageEstimateResult> {
  const isChromium =
    typeof navigator !== 'undefined' &&
    /Chrome|Edg/i.test(navigator.userAgent) &&
    !/Firefox/i.test(navigator.userAgent);

  if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.estimate) {
    return {
      usageBytes: 0,
      quotaBytes: 0,
      usagePercent: 0,
      persisted: false,
      supported: false,
      isChromium,
      isOpfsSupported: isOpfsSupported(),
    };
  }

  try {
    const estimate = await navigator.storage.estimate();
    const usageBytes = estimate.usage || 0;
    const quotaBytes = estimate.quota || 0;
    const usagePercent = quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100)) : 0;
    const persisted =
      typeof navigator.storage.persisted === 'function' ? await navigator.storage.persisted() : false;

    return {
      usageBytes,
      quotaBytes,
      usagePercent,
      persisted,
      supported: true,
      isChromium,
      isOpfsSupported: isOpfsSupported(),
    };
  } catch {
    return {
      usageBytes: 0,
      quotaBytes: 0,
      usagePercent: 0,
      persisted: false,
      supported: true,
      isChromium,
      isOpfsSupported: isOpfsSupported(),
    };
  }
}

export async function requestStoragePersistence(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.persist) {
    return false;
  }
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageInventory(allStudySets: StudySet[]): Promise<StorageInventorySummary> {
  const [blobs, mappings] = await Promise.all([
    getAllBlobRegistry(),
    getAllMaterialMappings(),
  ]);
  const items: StorageInventoryItem[] = [];

  // Map materialId -> StudySet info
  const materialToSet = new Map<string, { setId: string; setTitle: string; nativeFileSize: number }>();
  let totalReferencedFiles = 0;

  for (const set of allStudySets) {
    for (const mat of set.materials) {
      if (mat.hasNativeBinary) {
        totalReferencedFiles++;
        materialToSet.set(mat.id, {
          setId: set.id,
          setTitle: set.title,
          nativeFileSize: mat.nativeFileSize || 0,
        });
      }
    }
  }

  // Join mappings -> StudySets grouped by hash
  const hashToSets = new Map<string, Array<{ setId: string; setTitle: string }>>();
  let totalReferencedBlobBytes = 0;

  for (const m of mappings) {
    const owner = materialToSet.get(m.id);
    if (!owner) continue;
    const list = hashToSets.get(m.hash) || [];
    if (!list.some((s) => s.setId === owner.setId)) {
      list.push({ setId: owner.setId, setTitle: owner.setTitle });
    }
    hashToSets.set(m.hash, list);
    if (m.storageBackend !== 'handle') {
      totalReferencedBlobBytes += owner.nativeFileSize || m.size || 0;
    }
  }

  let totalUniqueBytes = 0;
  let orphanedBytes = 0;

  for (const b of blobs) {
    totalUniqueBytes += b.size;
    const referenced = hashToSets.get(b.hash) || [];
    const isOrphaned = b.refCount <= 0 || referenced.length === 0;
    if (isOrphaned) {
      orphanedBytes += b.size;
    }

    items.push({
      hash: b.hash,
      filename: b.filename,
      mimeType: b.mimeType,
      size: b.size,
      refCount: referenced.length > 0 ? referenced.length : b.refCount,
      storageBackend: b.storageBackend,
      referencedSets: referenced,
      isOrphaned,
      updatedAt: b.updatedAt,
    });
  }

  // Also include zero-copy external FileSystemFileHandle mappings (0 bytes in browser quota)
  const seenHandleHashes = new Set<string>();
  for (const m of mappings) {
    if (m.storageBackend !== 'handle') continue;
    if (seenHandleHashes.has(m.hash)) continue;
    seenHandleHashes.add(m.hash);
    const referenced = hashToSets.get(m.hash) || [];
    items.push({
      hash: m.hash,
      filename: m.filename,
      mimeType: m.mimeType,
      size: m.size,
      refCount: referenced.length,
      storageBackend: 'handle',
      referencedSets: referenced,
      isOrphaned: referenced.length === 0,
      updatedAt: m.updatedAt,
    });
  }

  const dedupSavedBytes = Math.max(0, totalReferencedBlobBytes - totalUniqueBytes);

  return {
    items,
    totalUniqueBytes,
    totalReferencedBytes: totalReferencedBlobBytes,
    dedupSavedBytes,
    orphanedBytes,
    uniqueBlobCount: items.length,
    totalFileCount: totalReferencedFiles,
  };
}

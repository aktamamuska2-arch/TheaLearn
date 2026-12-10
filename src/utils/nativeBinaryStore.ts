import { computeSha256 } from './compression';

const DB_NAME = 'thealearn_native_binaries_v1';
const STORE_NAME = 'material_binaries';
const REGISTRY_STORE = 'blob_registry';
const MAPPINGS_STORE = 'material_mappings';
const DB_VERSION = 2;

export interface StoredMaterialBinary {
  id: string;
  mimeType: string;
  filename: string;
  size: number;
  data: ArrayBuffer;
  updatedAt: number;
  hash?: string;
  storageBackend?: 'opfs' | 'idb' | 'handle';
}

export interface BlobRegistryRecord {
  hash: string;
  size: number;
  mimeType: string;
  filename: string;
  refCount: number;
  storageBackend: 'opfs' | 'idb' | 'handle';
  updatedAt: number;
}

export interface MaterialMappingRecord {
  id: string;
  hash: string;
  filename: string;
  mimeType: string;
  size: number;
  storageBackend: 'opfs' | 'idb' | 'handle';
  fileHandle?: FileSystemFileHandle;
  updatedAt: number;
}

function openBinaryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(REGISTRY_STORE)) {
        db.createObjectStore(REGISTRY_STORE, { keyPath: 'hash' });
      }
      if (!db.objectStoreNames.contains(MAPPINGS_STORE)) {
        db.createObjectStore(MAPPINGS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Gagal membuka IndexedDB.'));
  });
}

/** Check if Origin Private File System (OPFS) is supported */
export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

/** Get OPFS blobs directory handle */
async function getOpfsBlobsDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!isOpfsSupported()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle('thealearn_blobs', { create: true });
  } catch {
    return null;
  }
}

/** Write an ArrayBuffer to OPFS */
async function writeBlobToOpfs(hash: string, buffer: ArrayBuffer): Promise<boolean> {
  const dir = await getOpfsBlobsDirectory();
  if (!dir) return false;
  try {
    const fileHandle = await dir.getFileHandle(`${hash}.bin`, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(buffer);
    await writable.close();
    return true;
  } catch (err) {
    console.warn('OPFS write failed, falling back to IndexedDB:', err);
    return false;
  }
}

/** Read an ArrayBuffer from OPFS */
async function readBlobFromOpfs(hash: string): Promise<ArrayBuffer | null> {
  const dir = await getOpfsBlobsDirectory();
  if (!dir) return null;
  try {
    const fileHandle = await dir.getFileHandle(`${hash}.bin`, { create: false });
    const file = await fileHandle.getFile();
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

/** Delete a blob file from OPFS */
async function deleteBlobFromOpfs(hash: string): Promise<void> {
  const dir = await getOpfsBlobsDirectory();
  if (!dir) return;
  try {
    await dir.removeEntry(`${hash}.bin`);
  } catch {
    // Ignore if not found
  }
}

/**
 * Save binary file with SHA-256 deduplication and OPFS / IndexedDB storage.
 */
export async function saveMaterialBinary(
  materialId: string,
  fileOrBlob: File | Blob,
  meta?: { filename?: string; mimeType?: string }
): Promise<{ hash: string; size: number; backend: 'opfs' | 'idb' }> {
  const arrayBuffer = await fileOrBlob.arrayBuffer();
  const hash = await computeSha256(arrayBuffer);
  const size = arrayBuffer.byteLength;
  const mimeType = meta?.mimeType || fileOrBlob.type || 'application/pdf';
  const filename =
    meta?.filename || (fileOrBlob instanceof File ? fileOrBlob.name : `${materialId}.bin`);

  const db = await openBinaryDb();

  // 1. Check if hash already exists in blob_registry
  let existingBlob: BlobRegistryRecord | null = null;
  try {
    existingBlob = await new Promise<BlobRegistryRecord | null>((resolve, reject) => {
      const tx = db.transaction(REGISTRY_STORE, 'readonly');
      const store = tx.objectStore(REGISTRY_STORE);
      const req = store.get(hash);
      req.onsuccess = () => resolve((req.result as BlobRegistryRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    existingBlob = null;
  }

  let chosenBackend: 'opfs' | 'idb' = 'idb';

  if (!existingBlob) {
    // Write new blob to OPFS if available, else IndexedDB
    const opfsSuccess = await writeBlobToOpfs(hash, arrayBuffer);
    if (opfsSuccess) {
      chosenBackend = 'opfs';
    } else {
      chosenBackend = 'idb';
      // Write to legacy material_binaries store for blob retention
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put({
          id: `hash_${hash}`,
          mimeType,
          filename,
          size,
          data: arrayBuffer,
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    // Save in registry
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(REGISTRY_STORE, 'readwrite');
      const store = tx.objectStore(REGISTRY_STORE);
      store.put({
        hash,
        size,
        mimeType,
        filename,
        refCount: 1,
        storageBackend: chosenBackend,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } else {
    chosenBackend = existingBlob.storageBackend === 'opfs' ? 'opfs' : 'idb';
    // Increment refCount
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(REGISTRY_STORE, 'readwrite');
      const store = tx.objectStore(REGISTRY_STORE);
      store.put({
        ...existingBlob,
        refCount: (existingBlob.refCount || 1) + 1,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // 2. Save material mapping (never duplicate raw ArrayBuffer into legacy STORE_NAME)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MAPPINGS_STORE, 'readwrite');
    const store = tx.objectStore(MAPPINGS_STORE);
    store.put({
      id: materialId,
      hash,
      filename,
      mimeType,
      size,
      storageBackend: chosenBackend,
      updatedAt: Date.now(),
    });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });

  return { hash, size, backend: chosenBackend };
}

/**
 * Save an external FileSystemFileHandle for zero-copy direct local disk access.
 */
export async function saveMaterialExternalHandle(
  materialId: string,
  handle: FileSystemFileHandle,
  meta?: { filename?: string; mimeType?: string }
): Promise<{ filename: string; mimeType: string; size: number }> {
  const file = await handle.getFile();
  const filename = meta?.filename || handle.name || file.name;
  const mimeType = meta?.mimeType || file.type || 'application/pdf';
  const size = file.size;
  const hash = `handle_${filename}_${size}`;

  const db = await openBinaryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MAPPINGS_STORE, 'readwrite');
    const store = tx.objectStore(MAPPINGS_STORE);
    store.put({
      id: materialId,
      hash,
      filename,
      mimeType,
      size,
      storageBackend: 'handle',
      fileHandle: handle,
      updatedAt: Date.now(),
    });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });

  return { filename, mimeType, size };
}

export interface MaterialBinaryLookupResult {
  binary: StoredMaterialBinary | null;
  needsPermission?: boolean;
  handleFilename?: string;
}

/**
 * Request read permission on a previously saved external FileSystemFileHandle (must be triggered by user gesture).
 */
export async function requestMaterialHandlePermission(materialId: string): Promise<boolean> {
  try {
    const db = await openBinaryDb();
    const mapping = await new Promise<MaterialMappingRecord | null>((resolve) => {
      try {
        const tx = db.transaction(MAPPINGS_STORE, 'readonly');
        const req = tx.objectStore(MAPPINGS_STORE).get(materialId);
        req.onsuccess = () => resolve((req.result as MaterialMappingRecord | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    db.close();
    if (!mapping?.fileHandle) return false;
    const handleAny = mapping.fileHandle as FileSystemFileHandle & {
      queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
      requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
    };
    if (typeof handleAny.requestPermission === 'function') {
      const state = await handleAny.requestPermission({ mode: 'read' });
      return state === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Retrieve binary ArrayBuffer plus handle permission status for a material item.
 */
export async function getMaterialBinaryWithStatus(
  materialId: string
): Promise<MaterialBinaryLookupResult> {
  try {
    const db = await openBinaryDb();

    // 1. Check material mapping
    const mapping = await new Promise<MaterialMappingRecord | null>((resolve) => {
      try {
        const tx = db.transaction(MAPPINGS_STORE, 'readonly');
        const store = tx.objectStore(MAPPINGS_STORE);
        const req = store.get(materialId);
        req.onsuccess = () => resolve((req.result as MaterialMappingRecord | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (mapping) {
      // 1A. External FileSystemFileHandle mode (Zero-Copy)
      if (mapping.storageBackend === 'handle' && mapping.fileHandle) {
        const handleAny = mapping.fileHandle as FileSystemFileHandle & {
          queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
        };
        if (typeof handleAny.queryPermission === 'function') {
          try {
            const perm = await handleAny.queryPermission({ mode: 'read' });
            if (perm !== 'granted') {
              db.close();
              return {
                binary: null,
                needsPermission: true,
                handleFilename: mapping.filename,
              };
            }
          } catch {
            // Fall through to getFile() check
          }
        }
        try {
          const file = await mapping.fileHandle.getFile();
          const buffer = await file.arrayBuffer();
          db.close();
          return {
            binary: {
              id: materialId,
              mimeType: mapping.mimeType,
              filename: mapping.filename,
              size: buffer.byteLength,
              data: buffer,
              updatedAt: mapping.updatedAt,
              hash: mapping.hash,
              storageBackend: 'handle',
            },
          };
        } catch {
          db.close();
          return {
            binary: null,
            needsPermission: true,
            handleFilename: mapping.filename,
          };
        }
      }

      // 1B. OPFS mode
      if (mapping.storageBackend === 'opfs') {
        const buffer = await readBlobFromOpfs(mapping.hash);
        if (buffer) {
          db.close();
          return {
            binary: {
              id: materialId,
              mimeType: mapping.mimeType,
              filename: mapping.filename,
              size: buffer.byteLength,
              data: buffer,
              updatedAt: mapping.updatedAt,
              hash: mapping.hash,
              storageBackend: 'opfs',
            },
          };
        }
      }

      // 1C. Check registry blob in IndexedDB
      const regBlob = await new Promise<StoredMaterialBinary | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(`hash_${mapping.hash}`);
          req.onsuccess = () => resolve((req.result as StoredMaterialBinary | undefined) ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (regBlob && regBlob.data) {
        db.close();
        return {
          binary: {
            id: materialId,
            mimeType: mapping.mimeType,
            filename: mapping.filename,
            size: regBlob.data.byteLength,
            data: regBlob.data,
            updatedAt: mapping.updatedAt,
            hash: mapping.hash,
            storageBackend: 'idb',
          },
        };
      }
    }

    // 2. Legacy direct lookup in material_binaries
    const legacy = await new Promise<StoredMaterialBinary | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(materialId);
      req.onsuccess = () => resolve((req.result as StoredMaterialBinary | undefined) ?? null);
      req.onerror = () => resolve(null);
    });

    db.close();
    return { binary: legacy };
  } catch {
    return { binary: null };
  }
}

/**
 * Retrieve binary ArrayBuffer for a material item.
 * Supports OPFS, external FileSystemFileHandle, and fallback to legacy IndexedDB.
 */
export async function getMaterialBinary(materialId: string): Promise<StoredMaterialBinary | null> {
  const res = await getMaterialBinaryWithStatus(materialId);
  return res.binary;
}

/**
 * Clone material binary without byte duplication (reference counting).
 */
export async function cloneMaterialBinary(
  sourceMaterialId: string,
  targetMaterialId: string
): Promise<boolean> {
  try {
    const db = await openBinaryDb();

    // 1. Check if mapping exists
    const mapping = await new Promise<MaterialMappingRecord | null>((resolve) => {
      try {
        const tx = db.transaction(MAPPINGS_STORE, 'readonly');
        const store = tx.objectStore(MAPPINGS_STORE);
        const req = store.get(sourceMaterialId);
        req.onsuccess = () => resolve((req.result as MaterialMappingRecord | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (mapping) {
      // Increment registry refCount
      if (mapping.hash && mapping.storageBackend !== 'handle') {
        await new Promise<void>((resolve) => {
          const tx = db.transaction(REGISTRY_STORE, 'readwrite');
          const store = tx.objectStore(REGISTRY_STORE);
          const req = store.get(mapping.hash);
          req.onsuccess = () => {
            const reg = req.result as BlobRegistryRecord | undefined;
            if (reg) {
              store.put({ ...reg, refCount: (reg.refCount || 1) + 1, updatedAt: Date.now() });
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }

      // Add target mapping
      await new Promise<void>((resolve) => {
        const tx = db.transaction(MAPPINGS_STORE, 'readwrite');
        const store = tx.objectStore(MAPPINGS_STORE);
        store.put({
          ...mapping,
          id: targetMaterialId,
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });

      db.close();
      return true;
    }

    // Legacy fallback clone
    const existing = await new Promise<StoredMaterialBinary | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(sourceMaterialId);
      req.onsuccess = () => resolve((req.result as StoredMaterialBinary | undefined) ?? null);
      req.onerror = () => resolve(null);
    });

    if (!existing) {
      db.close();
      return false;
    }

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        ...existing,
        id: targetMaterialId,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });

    db.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete material binary, decrementing refCount and cleaning up OPFS/IDB if orphaned.
 */
export async function deleteMaterialBinary(materialId: string): Promise<void> {
  try {
    const db = await openBinaryDb();

    // Check mapping
    const mapping = await new Promise<MaterialMappingRecord | null>((resolve) => {
      try {
        const tx = db.transaction(MAPPINGS_STORE, 'readonly');
        const store = tx.objectStore(MAPPINGS_STORE);
        const req = store.get(materialId);
        req.onsuccess = () => resolve((req.result as MaterialMappingRecord | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (mapping) {
      // Remove mapping
      await new Promise<void>((resolve) => {
        const tx = db.transaction(MAPPINGS_STORE, 'readwrite');
        const store = tx.objectStore(MAPPINGS_STORE);
        store.delete(materialId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });

      // Decrement registry refCount
      if (mapping.hash && mapping.storageBackend !== 'handle') {
        let shouldPurge = false;
        await new Promise<void>((resolve) => {
          const tx = db.transaction(REGISTRY_STORE, 'readwrite');
          const store = tx.objectStore(REGISTRY_STORE);
          const req = store.get(mapping.hash);
          req.onsuccess = () => {
            const reg = req.result as BlobRegistryRecord | undefined;
            if (reg) {
              const nextCount = (reg.refCount || 1) - 1;
              if (nextCount <= 0) {
                store.delete(mapping.hash);
                shouldPurge = true;
              } else {
                store.put({ ...reg, refCount: nextCount, updatedAt: Date.now() });
              }
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });

        if (shouldPurge) {
          if (mapping.storageBackend === 'opfs') {
            await deleteBlobFromOpfs(mapping.hash);
          }
          await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            store.delete(`hash_${mapping.hash}`);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
        }
      }
    }

    // Also delete from legacy store if present
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(materialId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors gracefully
  }
}

export async function deleteMaterialBinariesBulk(materialIds: string[]): Promise<void> {
  for (const id of materialIds) {
    await deleteMaterialBinary(id);
  }
}

/**
 * Get all blob registry entries to show storage inventory in UI.
 */
export async function getAllBlobRegistry(): Promise<BlobRegistryRecord[]> {
  try {
    const db = await openBinaryDb();
    const records = await new Promise<BlobRegistryRecord[]>((resolve) => {
      const tx = db.transaction(REGISTRY_STORE, 'readonly');
      const store = tx.objectStore(REGISTRY_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as BlobRegistryRecord[]) || []);
      req.onerror = () => resolve([]);
    });
    db.close();
    return records;
  } catch {
    return [];
  }
}

/**
 * Get all material -> blob mapping records.
 */
export async function getAllMaterialMappings(): Promise<MaterialMappingRecord[]> {
  try {
    const db = await openBinaryDb();
    const records = await new Promise<MaterialMappingRecord[]>((resolve) => {
      const tx = db.transaction(MAPPINGS_STORE, 'readonly');
      const store = tx.objectStore(MAPPINGS_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as MaterialMappingRecord[]) || []);
      req.onerror = () => resolve([]);
    });
    db.close();
    return records;
  } catch {
    return [];
  }
}

/**
 * Delete a specific blob by SHA-256 hash (or external handle hash), removing all mappings pointing to it
 * and returning the list of affected material IDs.
 */
export async function deleteBlobByHash(hash: string): Promise<string[]> {
  const affectedMaterialIds: string[] = [];
  try {
    const db = await openBinaryDb();

    const allMappings = await new Promise<MaterialMappingRecord[]>((resolve) => {
      const tx = db.transaction(MAPPINGS_STORE, 'readonly');
      const req = tx.objectStore(MAPPINGS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as MaterialMappingRecord[]) || []);
      req.onerror = () => resolve([]);
    });

    const targetMappings = allMappings.filter((m) => m.hash === hash);
    for (const m of targetMappings) {
      affectedMaterialIds.push(m.id);
    }

    if (targetMappings.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(MAPPINGS_STORE, 'readwrite');
        const store = tx.objectStore(MAPPINGS_STORE);
        for (const m of targetMappings) {
          store.delete(m.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    await new Promise<void>((resolve) => {
      const tx = db.transaction(REGISTRY_STORE, 'readwrite');
      tx.objectStore(REGISTRY_STORE).delete(hash);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });

    await deleteBlobFromOpfs(hash);

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(`hash_${hash}`);
      for (const id of affectedMaterialIds) {
        store.delete(id);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore gracefully
  }
  return affectedMaterialIds;
}

/**
 * Purge orphaned blobs and unreferenced OPFS/IDB entries not tied to any active StudySet material.
 */
export async function purgeOrphanedBlobs(
  activeMaterialIds: Set<string>
): Promise<{ removedCount: number; freedBytes: number }> {
  let removedCount = 0;
  let freedBytes = 0;

  try {
    const db = await openBinaryDb();
    const mappings = await new Promise<MaterialMappingRecord[]>((resolve) => {
      const tx = db.transaction(MAPPINGS_STORE, 'readonly');
      const req = tx.objectStore(MAPPINGS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as MaterialMappingRecord[]) || []);
      req.onerror = () => resolve([]);
    });

    const staleMappingIds: string[] = [];
    const activeHashes = new Map<string, number>();

    for (const m of mappings) {
      if (!activeMaterialIds.has(m.id)) {
        staleMappingIds.push(m.id);
      } else if (m.hash && m.storageBackend !== 'handle') {
        activeHashes.set(m.hash, (activeHashes.get(m.hash) || 0) + 1);
      }
    }

    if (staleMappingIds.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(MAPPINGS_STORE, 'readwrite');
        const store = tx.objectStore(MAPPINGS_STORE);
        for (const id of staleMappingIds) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    const blobs = await new Promise<BlobRegistryRecord[]>((resolve) => {
      const tx = db.transaction(REGISTRY_STORE, 'readonly');
      const req = tx.objectStore(REGISTRY_STORE).getAll();
      req.onsuccess = () => resolve((req.result as BlobRegistryRecord[]) || []);
      req.onerror = () => resolve([]);
    });

    const orphanedHashes: string[] = [];
    for (const b of blobs) {
      const liveRefs = activeHashes.get(b.hash) || 0;
      if (liveRefs === 0) {
        orphanedHashes.push(b.hash);
        freedBytes += b.size || 0;
        removedCount++;
      } else if (b.refCount !== liveRefs) {
        // Reconcile accurate refCount
        await new Promise<void>((resolve) => {
          const tx = db.transaction(REGISTRY_STORE, 'readwrite');
          tx.objectStore(REGISTRY_STORE).put({ ...b, refCount: liveRefs, updatedAt: Date.now() });
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
    }

    for (const hash of orphanedHashes) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(REGISTRY_STORE, 'readwrite');
        tx.objectStore(REGISTRY_STORE).delete(hash);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      await deleteBlobFromOpfs(hash);
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(`hash_${hash}`);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    // Also scan OPFS directory for stray .bin files not in activeHashes
    const dir = await getOpfsBlobsDirectory();
    if (dir && typeof (dir as any).entries === 'function') {
      try {
        for await (const [name, handle] of (dir as any).entries()) {
          if (typeof name === 'string' && name.endsWith('.bin')) {
            const h = name.slice(0, -4);
            if (!activeHashes.has(h) && !orphanedHashes.includes(h)) {
              try {
                const file = await handle.getFile();
                freedBytes += file.size || 0;
                removedCount++;
              } catch {
                // ignore size lookup failure
              }
              await dir.removeEntry(name).catch(() => {});
            }
          }
        }
      } catch {
        // Ignore iterator errors on non-supporting environments
      }
    }

    db.close();
  } catch {
    // Ignore errors gracefully
  }

  return { removedCount, freedBytes };
}

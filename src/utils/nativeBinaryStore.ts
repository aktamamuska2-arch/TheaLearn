const DB_NAME = 'thealearn_native_binaries_v1';
const STORE_NAME = 'material_binaries';
const DB_VERSION = 1;

export interface StoredMaterialBinary {
  id: string;
  mimeType: string;
  filename: string;
  size: number;
  data: ArrayBuffer;
  updatedAt: number;
}

function openBinaryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Gagal membuka IndexedDB.'));
  });
}

export async function saveMaterialBinary(
  materialId: string,
  fileOrBlob: File | Blob,
  meta?: { filename?: string; mimeType?: string }
): Promise<void> {
  const arrayBuffer = await fileOrBlob.arrayBuffer();
  const db = await openBinaryDb();
  const record: StoredMaterialBinary = {
    id: materialId,
    mimeType: meta?.mimeType || fileOrBlob.type || 'application/pdf',
    filename:
      meta?.filename || (fileOrBlob instanceof File ? fileOrBlob.name : `${materialId}.bin`),
    size: arrayBuffer.byteLength,
    data: arrayBuffer,
    updatedAt: Date.now(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Gagal menyimpan berkas asli ke IndexedDB.'));
    };
  });
}

export async function getMaterialBinary(
  materialId: string
): Promise<StoredMaterialBinary | null> {
  try {
    const db = await openBinaryDb();
    return await new Promise<StoredMaterialBinary | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(materialId);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredMaterialBinary | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function deleteMaterialBinary(materialId: string): Promise<void> {
  try {
    const db = await openBinaryDb();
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
  if (materialIds.length === 0) return;
  try {
    const db = await openBinaryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const id of materialIds) {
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
    // Ignore cleanup errors gracefully
  }
}

export async function cloneMaterialBinary(
  sourceMaterialId: string,
  targetMaterialId: string
): Promise<boolean> {
  const existing = await getMaterialBinary(sourceMaterialId);
  if (!existing) return false;
  try {
    const db = await openBinaryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        ...existing,
        id: targetMaterialId,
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
    return true;
  } catch {
    return false;
  }
}

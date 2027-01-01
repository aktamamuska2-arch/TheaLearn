import React, { useEffect, useState } from 'react';
import {
  formatBytes,
  getStorageInventory,
  getStorageQuotaEstimate,
  requestStoragePersistence,
  StorageEstimateResult,
  StorageInventorySummary,
} from '../utils/storageQuota';
import { deleteBlobByHash, purgeOrphanedBlobs } from '../utils/nativeBinaryStore';
import {
  clearExpiredCaches,
  clearLastStorageError,
  getLastStorageError,
  getStorageRecoveryState,
  onStorageRecoveryStateChange,
  retryInitAppStorage,
  StorageErrorEvent,
  StorageRecoveryState,
} from '../utils/storage';
import { StudySet, UiLanguage } from '../types';
import {
  AlertTriangle,
  HardDrive,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  X,
  RefreshCw,
  FileText,
  Sparkles,
} from 'lucide-react';

interface StorageManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLang: UiLanguage;
  allStudySets: StudySet[];
  onStorageChanged?: () => void;
  onMaterialsBinaryRemoved?: (removedMaterialIds: string[]) => void;
}

export const StorageManagerModal: React.FC<StorageManagerModalProps> = ({
  isOpen,
  onClose,
  uiLang,
  allStudySets,
  onStorageChanged,
  onMaterialsBinaryRemoved,
}) => {
  const [quota, setQuota] = useState<StorageEstimateResult | null>(null);
  const [inventory, setInventory] = useState<StorageInventorySummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [confirmDeleteHash, setConfirmDeleteHash] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<StorageErrorEvent | null>(() =>
    getLastStorageError()
  );
  const [recoveryState, setRecoveryState] = useState<StorageRecoveryState>(() =>
    getStorageRecoveryState()
  );

  const isId = uiLang === 'id';

  const refreshData = async () => {
    setIsLoading(true);
    try {
      const q = await getStorageQuotaEstimate();
      setQuota(q);
      const inv = await getStorageInventory(allStudySets);
      setInventory(inv);
      setStorageError(getLastStorageError());
      setRecoveryState(getStorageRecoveryState());
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    refreshData();
    setActionNotice(null);
    setConfirmDeleteHash(null);
    setStorageError(getLastStorageError());
    setRecoveryState(getStorageRecoveryState());
    return onStorageRecoveryStateChange((next) => {
      setRecoveryState(next);
      setStorageError(getLastStorageError());
    });
  }, [isOpen, allStudySets]);

  if (!isOpen) return null;

  const handleRequestPersist = async () => {
    const granted = await requestStoragePersistence();
    await refreshData();
    if (granted) {
      setActionNotice(
        isId
          ? 'Penyimpanan berhasil dikunci permanen oleh browser (tidak akan dihapus otomatis saat disk menipis).'
          : 'Storage successfully granted persistent status by browser.'
      );
    } else {
      setActionNotice(
        isId
          ? 'Browser menolak izin kunci otomatis (biasanya perlu menambahkan bookmark situs atau memasang PWA).'
          : 'Browser declined automatic persistence (bookmarking the site or installing as PWA usually resolves this).'
      );
    }
  };

  const handleDeleteBlob = async (hash: string, filename: string) => {
    setIsLoading(true);
    try {
      const removedMaterialIds = await deleteBlobByHash(hash);
      setConfirmDeleteHash(null);
      if (removedMaterialIds.length > 0) {
        onMaterialsBinaryRemoved?.(removedMaterialIds);
      }
      await refreshData();
      onStorageChanged?.();
      setActionNotice(
        isId ? `Berkas "${filename}" telah dihapus.` : `File "${filename}" deleted.`
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handlePurgeOrphans = async () => {
    setIsLoading(true);
    try {
      const activeIds = new Set<string>();
      for (const s of allStudySets) {
        for (const m of s.materials) {
          if (m.hasNativeBinary) {
            activeIds.add(m.id);
          }
        }
      }
      const res = await purgeOrphanedBlobs(activeIds);
      await refreshData();
      onStorageChanged?.();
      if (res.removedCount > 0) {
        setActionNotice(
          isId
            ? `Berhasil membersihkan ${res.removedCount} berkas yatim (${formatBytes(res.freedBytes)} dibebaskan).`
            : `Cleaned up ${res.removedCount} orphaned files (${formatBytes(res.freedBytes)} freed).`
        );
      } else {
        setActionNotice(
          isId ? 'Tidak ada berkas yatim yang tersisa.' : 'No orphaned files found.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearTempCache = () => {
    const { clearedKeys } = clearExpiredCaches({ forceModelCache: true });
    clearLastStorageError();
    setStorageError(null);
    onStorageChanged?.();
    if (clearedKeys.length > 0) {
      setActionNotice(
        isId
          ? `Cache sementara dibersihkan (${clearedKeys.length} entri). Study Set dan riwayat belajar Anda tetap aman.`
          : `Temporary cache cleared (${clearedKeys.length} entries). Your Study Sets and learning history were not deleted.`
      );
    } else {
      setActionNotice(
        isId
          ? 'Tidak ada cache sementara yang perlu dibersihkan. Study Set dan riwayat belajar tetap aman.'
          : 'No temporary cache to clear. Your Study Sets and learning history remain intact.'
      );
    }
  };

  const orphanCount = inventory?.items.filter((i) => i.isOrphaned).length ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl bg-[#111214] border border-[#272A30] shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#272A30] bg-[#0E0F11]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#1E2025] text-[#E8A838]">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-display font-semibold text-[#F4F3EF]">
                {isId ? 'Kelola Brankas & Kuota Penyimpanan' : 'Storage Quota & Vault Manager'}
              </h2>
              <p className="text-xs text-[#94969C]">
                {isId
                  ? 'Chrome/Edge OPFS & IndexedDB Terkompresi'
                  : 'Chrome/Edge OPFS & Compressed IndexedDB'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshData}
              disabled={isLoading}
              className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
              title={isId ? 'Segarkan data' : 'Refresh'}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[#94969C] hover:text-[#F4F3EF] hover:bg-[#1E2025] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {(storageError || recoveryState.status !== 'normal') && (
            <div className="rounded-lg bg-[#2A1718] border border-red-500/40 p-3 text-xs text-red-200 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-red-100">
                    {recoveryState.status === 'conflict'
                      ? isId
                        ? 'Ditemukan konflik antara memori dan penyimpanan'
                        : 'Conflict detected between memory and stored data'
                      : recoveryState.status === 'read_failed' || recoveryState.status === 'recovery_failed'
                      ? isId
                        ? 'Pembacaan IndexedDB gagal — penulisan otomatis ditahan'
                        : 'IndexedDB read failed — automatic writes paused'
                      : storageError?.code === 'quota_exceeded'
                      ? isId
                        ? 'Kuota penyimpanan lokal penuh'
                        : 'Local storage quota reached'
                      : isId
                      ? 'Terjadi kendala saat menyimpan data lokal'
                      : 'Local storage write issue detected'}
                  </div>
                  <p className="text-red-200/80 mt-0.5">
                    {storageError?.message || recoveryState.lastErrorMessage || (isId ? 'Gunakan tombol coba lagi untuk memeriksa status IndexedDB.' : 'Use retry to recheck IndexedDB health.')}
                  </p>
                  {recoveryState.status !== 'normal' && recoveryState.status !== 'recovered' && (
                    <button
                      type="button"
                      disabled={recoveryState.isRecovering}
                      onClick={() => {
                        void retryInitAppStorage().then((next) => {
                          setRecoveryState(next);
                          onStorageChanged?.();
                        });
                      }}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#E8A838] hover:bg-[#f0b449] disabled:opacity-60 px-2.5 py-1 text-[11px] font-semibold text-[#111214] cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${recoveryState.isRecovering ? 'animate-spin' : ''}`} />
                      {isId ? 'Coba Pulihkan IndexedDB' : 'Retry IndexedDB Recovery'}
                    </button>
                  )}
                </div>
              </div>
              {recoveryState.idbReadFailedKeys.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearLastStorageError();
                    setStorageError(null);
                  }}
                  className="p-1 rounded text-red-300 hover:text-white hover:bg-red-500/20"
                  title={isId ? 'Tutup peringatan' : 'Dismiss warning'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {actionNotice && (
            <div className="rounded-lg bg-[#17191C] border border-[#E8A838]/40 p-3 text-xs text-[#E8A838] flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{actionNotice}</span>
            </div>
          )}

          {/* Quota Progress Bar */}
          <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F4F3EF]">
                {isId ? 'Kapasitas Disk Terpakai' : 'Disk Storage Usage'}
              </span>
              <span className="font-mono tabular-nums text-[#D4D3CE]">
                {quota ? formatBytes(quota.usageBytes) : '...'} /{' '}
                {quota && quota.quotaBytes > 0 ? formatBytes(quota.quotaBytes) : '...'} (
                {quota?.usagePercent ?? 0}%)
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-[#17191C] overflow-hidden border border-[#272A30]">
              <div
                className="h-full bg-gradient-to-r from-[#E8A838] to-[#F0B954] transition-all duration-300"
                style={{ width: `${Math.max(2, quota?.usagePercent ?? 0)}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E2025] text-xs">
              <div className="flex items-center gap-2">
                {quota?.persisted ? (
                  <span className="inline-flex items-center gap-1.5 text-[#34D399] font-medium">
                    <ShieldCheck className="w-4 h-4" />
                    {isId ? 'Terkunci Permanen (Anti-Hapus)' : 'Persisted (Safe from auto-clean)'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[#E8A838] font-medium">
                    <ShieldAlert className="w-4 h-4" />
                    {isId ? 'Penyimpanan Standar' : 'Best-Effort Storage'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearTempCache}
                  className="px-3 py-1 rounded-lg bg-[#1E2025] hover:bg-[#272A30] border border-[#2F333B] text-[#D4D3CE] font-medium text-xs transition-colors"
                  title={
                    isId
                      ? 'Hanya menghapus cache sementara (tidak menghapus Study Set atau riwayat belajar)'
                      : 'Clears temporary cache only (does not delete Study Sets or learning history)'
                  }
                >
                  {isId ? 'Bersihkan Cache Sementara' : 'Clear Temporary Cache'}
                </button>
                {!quota?.persisted && (
                  <button
                    type="button"
                    onClick={handleRequestPersist}
                    className="px-3 py-1 rounded-lg bg-[#E8A838] hover:bg-[#F0B954] text-[#111214] font-semibold text-xs transition-colors"
                  >
                    {isId ? 'Kunci Anti-Hapus Browser' : 'Request Persistent Storage'}
                  </button>
                )}
              </div>
            </div>
            <p className="text-[11px] text-[#94969C]">
              {isId
                ? 'Membersihkan cache sementara hanya menghapus daftar model yang kedaluwarsa; Study Set dan riwayat belajar tidak dihapus.'
                : 'Clearing temporary cache only removes expired model listings; Study Sets and learning history are not deleted.'}
            </p>
          </div>

          {/* Deduplication & Savings Summary */}
          {inventory && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-3 text-center">
                <div className="text-[11px] text-[#94969C]">
                  {isId ? 'Total Berkas Unik' : 'Unique Files'}
                </div>
                <div className="text-lg font-mono font-bold tabular-nums text-[#F4F3EF] mt-0.5">
                  {inventory.uniqueBlobCount}
                </div>
              </div>
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-3 text-center">
                <div className="text-[11px] text-[#94969C]">
                  {isId ? 'Ukuran Bersih di Disk' : 'Net Disk Footprint'}
                </div>
                <div className="text-lg font-mono font-bold tabular-nums text-[#F4F3EF] mt-0.5">
                  {formatBytes(inventory.totalUniqueBytes)}
                </div>
              </div>
              <div className="rounded-xl bg-[#17191C] border border-[#272A30] p-3 text-center">
                <div className="text-[11px] text-[#34D399]">
                  {isId ? 'Hemat Deduplikasi' : 'Dedup Space Saved'}
                </div>
                <div className="text-lg font-mono font-bold tabular-nums text-[#34D399] mt-0.5">
                  {formatBytes(inventory.dedupSavedBytes)}
                </div>
              </div>
            </div>
          )}

          {/* Stored Files List + Orphan Cleanup */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#F4F3EF]">
                {isId ? 'Daftar Berkas PDF/Gambar Tersimpan' : 'Stored PDF/Image Files'}
              </h3>
              {(orphanCount > 0 || (inventory?.orphanedBytes ?? 0) > 0) && (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handlePurgeOrphans}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#241D0F] hover:bg-[#332814] border border-[#E8A838]/40 text-[11px] font-medium text-[#E8A838] transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  {isId
                    ? `Bersihkan File Yatim (${orphanCount} · ${formatBytes(inventory?.orphanedBytes || 0)})`
                    : `Purge Orphaned (${orphanCount} · ${formatBytes(inventory?.orphanedBytes || 0)})`}
                </button>
              )}
            </div>

            {inventory && inventory.items.length === 0 ? (
              <div className="rounded-xl bg-[#0E0F11] border border-[#272A30] p-8 text-center text-xs text-[#94969C]">
                {isId
                  ? 'Belum ada berkas PDF asli yang tersimpan di brankas lokal.'
                  : 'No binary PDF files stored locally yet.'}
              </div>
            ) : (
              <div className="divide-y divide-[#272A30] border border-[#272A30] rounded-xl bg-[#0E0F11] overflow-hidden">
                {inventory?.items.map((item) => {
                  const isConfirming = confirmDeleteHash === item.hash;
                  return (
                    <div
                      key={item.hash}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-[#1E2025] text-[#E8A838] shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[#F4F3EF] truncate max-w-sm">
                            {item.filename || item.hash.slice(0, 16)}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-[#94969C] flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span>{formatBytes(item.size)}</span>
                            <span>·</span>
                            <span className="uppercase text-[#D4D3CE]">
                              {item.storageBackend === 'opfs'
                                ? 'OPFS (Chrome/Edge)'
                                : item.storageBackend === 'handle'
                                ? 'Zero-Copy Disk'
                                : 'IndexedDB'}
                            </span>
                            <span>·</span>
                            {item.isOrphaned ? (
                              <span className="text-[#FBBF24]">
                                {isId ? 'Yatim (tidak terpakai)' : 'Orphaned'}
                              </span>
                            ) : (
                              <span>
                                {item.referencedSets.length || item.refCount}{' '}
                                {isId ? 'Study Set' : 'sets'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => handleDeleteBlob(item.hash, item.filename)}
                              className="px-2.5 py-1 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] text-[#FEE2E2] text-[11px] font-semibold transition-colors"
                            >
                              {isId ? 'Ya, Hapus' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() => setConfirmDeleteHash(null)}
                              className="px-2.5 py-1 rounded-lg bg-[#1E2025] hover:bg-[#272A30] text-[#D4D3CE] text-[11px] transition-colors"
                            >
                              {isId ? 'Batal' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteHash(item.hash)}
                            className="p-1.5 rounded-lg text-[#94969C] hover:text-[#F87171] hover:bg-[#261214] transition-colors"
                            title={isId ? 'Hapus berkas' : 'Delete file'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-6 py-3.5 border-t border-[#272A30] bg-[#0E0F11]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#1E2025] hover:bg-[#272A30] text-xs font-semibold text-[#F4F3EF] transition-colors"
          >
            {isId ? 'Tutup' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
};

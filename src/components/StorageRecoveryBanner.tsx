import React from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw, ShieldAlert, X } from 'lucide-react';
import type { StorageRecoveryState } from '../utils/storage';
import type { UiLanguage } from '../types';

interface StorageRecoveryBannerProps {
  recoveryState: StorageRecoveryState;
  uiLang: UiLanguage;
  onRetry: () => void;
  onExportBackup: () => void;
  onKeepInMemory: () => void;
  onUsePersisted: () => void;
  onDismissSuccess: () => void;
}

export const StorageRecoveryBanner: React.FC<StorageRecoveryBannerProps> = ({
  recoveryState,
  uiLang,
  onRetry,
  onExportBackup,
  onKeepInMemory,
  onUsePersisted,
  onDismissSuccess,
}) => {
  const { status, isRecovering, hasUnsavedChanges, studySetsUsingFallbackPreview } = recoveryState;
  if (status === 'normal') return null;

  const isId = uiLang === 'id';

  if (status === 'recovered') {
    return (
      <div
        role="status"
        data-testid="storage-recovery-banner"
        className="mx-4 mt-3 rounded-xl border border-[#34D399]/35 bg-[#12201A] px-4 py-3 text-xs text-[#D1FAE5] flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-[#34D399] shrink-0" />
          <span>
            {isId
              ? 'Penyimpanan lokal berhasil dipulihkan. Perubahan Anda kembali tersimpan otomatis.'
              : 'Local storage recovered. Your changes are automatically saved again.'}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismissSuccess}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#A7F3D0] hover:bg-[#34D399]/15 transition-colors cursor-pointer"
          aria-label={isId ? 'Tutup pemberitahuan' : 'Dismiss notice'}
        >
          <X className="w-3.5 h-3.5" />
          {isId ? 'Tutup' : 'Dismiss'}
        </button>
      </div>
    );
  }

  const isConflict = status === 'conflict';
  const isReadIssue = status === 'read_failed' || status === 'recovery_failed';
  const isWriteIssue = status === 'write_failed';

  const title = isRecovering
    ? isId
      ? 'Sedang memulihkan penyimpanan lokal...'
      : 'Recovering local storage...'
    : isConflict
    ? isId
      ? 'Ditemukan dua versi data belajar yang berbeda'
      : 'Two different versions of your study data were found'
    : status === 'recovery_failed'
    ? isId
      ? 'Pemulihan penyimpanan belum berhasil'
      : 'Storage recovery did not succeed'
    : isReadIssue
    ? isId
      ? 'Mode perlindungan: penyimpanan lokal gagal dibaca'
      : 'Protected mode: local storage could not be read'
    : isWriteIssue
    ? isId
      ? 'Perubahan terbaru belum dapat dipastikan tersimpan'
      : 'Latest changes could not be confirmed saved'
    : '';

  const description = isRecovering
    ? isId
      ? 'Memeriksa kembali IndexedDB tanpa menimpa data di memori maupun penyimpanan.'
      : 'Rechecking IndexedDB without overwriting in-memory or persisted data.'
    : isConflict
    ? isId
      ? `Penyimpanan berhasil dibaca (${recoveryState.persistedStudySetCount} set), namun terdapat perubahan sementara di memori (${recoveryState.inMemoryStudySetCount} set). Ekspor cadangan terlebih dahulu sebelum memilih versi.`
      : `Stored data is readable (${recoveryState.persistedStudySetCount} sets), but unsaved edits exist in memory (${recoveryState.inMemoryStudySetCount} sets). Export a backup before choosing which version to keep.`
    : isReadIssue
    ? isId
      ? studySetsUsingFallbackPreview
        ? 'Data asli Anda mungkin masih tersimpan di IndexedDB. Aplikasi menampilkan pratinjau sementara dan menahan penulisan otomatis agar data asli tidak tertimpa.'
        : 'Data asli Anda mungkin masih tersimpan di IndexedDB. Aplikasi memakai cache cadangan dan menahan penulisan otomatis agar data asli tidak tertimpa.'
      : studySetsUsingFallbackPreview
      ? 'Your stored data may still exist in IndexedDB. Showing temporary preview data while blocking automatic writes to prevent overwrites.'
      : 'Your stored data may still exist in IndexedDB. Using legacy cache while blocking automatic writes to prevent overwrites.'
    : isId
    ? 'Ruang penyimpanan mungkin penuh atau transaksi IndexedDB terhenti. Ekspor cadangan JSON untuk mengamankan progres Anda.'
    : 'Storage quota may be full or an IndexedDB write aborted. Export a JSON backup to protect your progress.';

  const toneClass = isConflict
    ? 'border-[#E8A838]/45 bg-[#211B11] text-[#FDE68A]'
    : isReadIssue
    ? 'border-[#F87171]/40 bg-[#241616] text-[#FECACA]'
    : isRecovering
    ? 'border-[#343840] bg-[#17191C] text-[#D4D3CE]'
    : 'border-[#FBBF24]/40 bg-[#201A10] text-[#FEF3C7]';

  return (
    <div
      role="alert"
      data-testid="storage-recovery-banner"
      data-recovery-status={status}
      className={`mx-4 mt-3 rounded-xl border px-4 py-3 text-xs ${toneClass}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2.5 min-w-0">
          {isRecovering ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#E8A838] shrink-0 mt-0.5" />
          ) : isConflict ? (
            <ShieldAlert className="w-4 h-4 text-[#E8A838] shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
          )}
          <div className="space-y-1 min-w-0">
            <p className="font-semibold text-[#F4F3EF]">{title}</p>
            <p className="leading-relaxed opacity-90">{description}</p>
            {hasUnsavedChanges && !isConflict && (
              <p className="text-[11px] font-medium text-[#E8A838]">
                {isId
                  ? 'Ada perubahan di memori yang belum tersimpan permanen.'
                  : 'There are unsaved changes currently held only in memory.'}
              </p>
            )}
            {recoveryState.lastErrorMessage && !isRecovering && (
              <p className="text-[11px] font-mono opacity-75 break-words">
                {recoveryState.lastErrorMessage}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#343840] bg-[#17191C] hover:bg-[#1E2025] px-2.5 py-1.5 text-[11px] font-medium text-[#F4F3EF] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#E8A838]" />
            {isId ? 'Ekspor Cadangan' : 'Export Backup'}
          </button>

          {isConflict ? (
            <>
              <button
                type="button"
                onClick={onKeepInMemory}
                disabled={isRecovering}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E8A838] hover:bg-[#f0b449] disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-semibold text-[#111214] transition-colors cursor-pointer"
              >
                {isId ? 'Simpan Versi Memori' : 'Keep In-Memory'}
              </button>
              <button
                type="button"
                onClick={onUsePersisted}
                disabled={isRecovering}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#343840] bg-[#0E0F11] hover:bg-[#1E2025] disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-medium text-[#D4D3CE] transition-colors cursor-pointer"
              >
                {isId ? 'Pakai Data Tersimpan' : 'Use Stored Data'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onRetry}
              disabled={isRecovering}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E8A838] hover:bg-[#f0b449] disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-semibold text-[#111214] transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRecovering ? 'animate-spin' : ''}`} />
              {isRecovering
                ? isId
                  ? 'Memeriksa...'
                  : 'Checking...'
                : isId
                ? 'Coba Lagi'
                : 'Retry'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

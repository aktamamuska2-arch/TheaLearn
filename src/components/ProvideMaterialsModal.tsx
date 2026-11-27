import React, { useRef, useState } from 'react';
import {
  ApiKeySlot,
  MaterialItem,
  StudyLanguage,
  StudySet,
  UiLanguage,
} from '../types';
import { CATALOG_STUDY_SETS } from '../data/catalogSets';
import { extractImageTextWithVision } from '../services/coarenaService';
import {
  ClipboardPaste,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  GitMerge,
  GraduationCap,
  Info,
  Loader2,
  UploadCloud,
  X,
  Youtube,
} from 'lucide-react';

type MaterialTab = 'upload' | 'youtube' | 'paste' | 'combine' | 'catalog';

interface ProvideMaterialsModalProps {
  isOpen: boolean;
  onClose: () => void;
  uiLang: UiLanguage;
  studyLanguage: StudyLanguage;
  allStudySets: StudySet[];
  activeSetId: string;
  slots: ApiKeySlot[];
  activeSlotIndex: number;
  selectedModel: string;
  onSlotsChange: (slots: ApiKeySlot[]) => void;
  onActiveSlotChange: (idx: number) => void;
  onRotationNotice: (msg: string) => void;
  onAddMaterials: (items: MaterialItem[]) => void;
  onProceedWithoutMaterials: () => void;
}

export const ProvideMaterialsModal: React.FC<ProvideMaterialsModalProps> = ({
  isOpen,
  onClose,
  uiLang,
  studyLanguage,
  allStudySets,
  activeSetId,
  slots,
  activeSlotIndex,
  selectedModel,
  onSlotsChange,
  onActiveSlotChange,
  onRotationNotice,
  onAddMaterials,
  onProceedWithoutMaterials,
}) => {
  const [activeTab, setActiveTab] = useState<MaterialTab>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // YouTube state
  const [youtubeUrl, setYoutubeUrl] = useState('');

  // Paste state
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');

  // Combine state
  const [selectedCombineIds, setSelectedCombineIds] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;
  const isId = uiLang === 'id';

  const tabs: Array<{ id: MaterialTab; label: string; icon: React.ReactNode }> = [
    { id: 'upload', label: 'Upload', icon: <UploadCloud className="w-3.5 h-3.5" /> },
    { id: 'youtube', label: 'YouTube', icon: <Youtube className="w-3.5 h-3.5" /> },
    { id: 'paste', label: 'Paste', icon: <ClipboardPaste className="w-3.5 h-3.5" /> },
    { id: 'combine', label: 'Combine', icon: <GitMerge className="w-3.5 h-3.5" /> },
    { id: 'catalog', label: 'Catalog', icon: <GraduationCap className="w-3.5 h-3.5" /> },
  ];

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setIsProcessing(true);

    const added: MaterialItem[] = [];

    try {
      for (const file of Array.from(files)) {
        const lower = file.name.toLowerCase();

        // Image files -> Coarena Vision extraction
        if (
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif)$/i.test(lower)
        ) {
          setStatusMsg(
            isId
              ? `Mengekstrak teks dari gambar "${file.name}" dengan Coarena Vision...`
              : `Extracting text from image "${file.name}" via Coarena Vision...`
          );

          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read image file'));
            reader.readAsDataURL(file);
          });

          const extracted = await extractImageTextWithVision({
            imageDataUrl: dataUrl,
            filename: file.name,
            language: studyLanguage,
            slots,
            activeSlotIndex,
            model: selectedModel,
            onSlotsChange,
            onActiveSlotChange,
            onRotationNotice,
          });

          added.push({
            id: `mat-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sourceType: 'image',
            title: file.name,
            content: extracted,
            charCount: extracted.length,
            createdAt: Date.now(),
          });
          continue;
        }

        // Document / PDF / Text files -> Express memory extraction
        setStatusMsg(
          isId
            ? `Mengekstrak isi dokumen "${file.name}"...`
            : `Extracting document "${file.name}"...`
        );

        const formData = new FormData();
        formData.append('file', file);

        const res = await fetch('/api/extract/file', {
          method: 'POST',
          body: formData,
        });
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data?.error || `Gagal memproses ${file.name}`);
        }

        if (!data.extractedText || !String(data.extractedText).trim()) {
          throw new Error(
            isId
              ? `Berkas "${file.name}" tidak memiliki teks yang dapat dibaca (mungkin PDF scan gambar).`
              : `File "${file.name}" contains no readable text.`
          );
        }

        added.push({
          id: `mat-file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourceType: 'upload',
          title: data.filename || file.name,
          content: data.extractedText,
          charCount: data.charCount || data.extractedText.length,
          createdAt: Date.now(),
        });
      }

      if (added.length > 0) {
        onAddMaterials(added);
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekstrak berkas.');
    } finally {
      setIsProcessing(false);
      setStatusMsg(null);
    }
  };

  const handleExtractYouTube = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim()) return;
    setErrorMsg(null);
    setStatusMsg(isId ? 'Mengambil metadata & transkrip YouTube...' : 'Fetching YouTube transcript...');
    setIsProcessing(true);

    try {
      const res = await fetch('/api/extract/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: youtubeUrl.trim() }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data?.error || 'Gagal mengambil video YouTube');
      }

      if (!data.transcriptAvailable || !data.extractedText) {
        setErrorMsg(
          isId
            ? `Video "${data.title}" tidak memiliki transkrip/subtitle publik. Anda dapat menempelkan ringkasan materi lewat tab Paste.`
            : `Video "${data.title}" has no public captions. You can paste notes via the Paste tab.`
        );
        return;
      }

      onAddMaterials([
        {
          id: `mat-yt-${Date.now()}`,
          sourceType: 'youtube',
          title: `YouTube: ${data.title}`,
          sourceUrl: data.canonicalUrl,
          content: data.extractedText,
          charCount: data.charCount || data.extractedText.length,
          createdAt: Date.now(),
        },
      ]);
      setYoutubeUrl('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses tautan YouTube.');
    } finally {
      setIsProcessing(false);
      setStatusMsg(null);
    }
  };

  const handleSavePaste = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteContent.trim()) {
      setErrorMsg(isId ? 'Isi teks materi tidak boleh kosong.' : 'Material text cannot be empty.');
      return;
    }

    onAddMaterials([
      {
        id: `mat-paste-${Date.now()}`,
        sourceType: 'paste',
        title: pasteTitle.trim() || (isId ? 'Catatan Materi' : 'Pasted Study Notes'),
        content: pasteContent.trim(),
        charCount: pasteContent.trim().length,
        createdAt: Date.now(),
      },
    ]);
    setPasteTitle('');
    setPasteContent('');
    onClose();
  };

  const handleCombineSets = () => {
    const setsToMerge = allStudySets.filter((s) => selectedCombineIds.includes(s.id));
    if (setsToMerge.length === 0) return;

    const mergedItems: MaterialItem[] = [];
    for (const s of setsToMerge) {
      for (const m of s.materials) {
        mergedItems.push({
          ...m,
          id: `mat-comb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourceType: 'combined',
          title: `${s.title} · ${m.title}`,
          createdAt: Date.now(),
        });
      }
    }

    if (mergedItems.length === 0) {
      setErrorMsg(
        isId
          ? 'Study set yang dipilih belum memiliki materi teks.'
          : 'Selected study sets have no materials yet.'
      );
      return;
    }

    onAddMaterials(mergedItems);
    setSelectedCombineIds([]);
    onClose();
  };

  const otherSets = allStudySets.filter((s) => s.id !== activeSetId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-[540px] rounded-2xl bg-[#110829] border border-[#2E2252] shadow-2xl p-6 relative">
        {/* Close X */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 text-slate-300 hover:text-white p-1.5 rounded-lg hover:bg-[#1E1340] transition-colors"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Title */}
        <div className="flex items-center gap-2 mb-4">
          <h2 className="text-xl font-display font-semibold text-white">
            Provide your materials
          </h2>
          <span
            className="text-slate-300 hover:text-white cursor-help"
            title={
              isId
                ? 'Unggah PDF, DOCX, TXT, gambar catatan (OCR Vision), transkrip YouTube, atau tempel teks langsung.'
                : 'Upload PDF, DOCX, TXT, study images (Vision OCR), YouTube transcripts, or paste notes.'
            }
          >
            <Info className="w-4 h-4" />
          </span>
        </div>

        {/* 5 Tabs matching Screenshot 2 */}
        <div className="flex flex-wrap items-center gap-2 mb-5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-[#EAE4F8] text-[#110829] border-[#EAE4F8] font-semibold'
                    : 'bg-transparent text-slate-200 border-[#4A3B7A] hover:border-[#8B74CE]'
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div className="mb-4 rounded-xl bg-[#2D1426] border border-[#F87171]/40 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div className="mb-4 rounded-xl bg-[#1D133E] border border-[#C4A5E8]/40 px-3.5 py-2.5 text-xs text-[#E9D8FD] flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Tab Body */}
        {activeTab === 'upload' && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => !isProcessing && fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
              isDragging
                ? 'border-[#C4A5E8] bg-[#211547]'
                : 'border-[#53438A] bg-[#140B2F] hover:border-[#8D78CF]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
            <div className="flex items-center justify-center gap-3 text-white mb-2">
              <UploadCloud className="w-10 h-10 text-slate-100 shrink-0" />
              <div className="text-left">
                <p className="text-sm text-slate-100">
                  <strong className="font-semibold">Click</strong> to select or{' '}
                  <strong className="font-semibold">drag and drop</strong> to add files
                </p>
                <div className="flex items-center gap-2 mt-1.5 text-slate-300">
                  <FileAudio className="w-4 h-4" />
                  <FileVideo className="w-4 h-4" />
                  <FileText className="w-4 h-4" />
                  <FileImage className="w-4 h-4" />
                  <span className="text-[11px] text-slate-400">
                    PDF, DOCX, TXT, CSV, PNG/JPG (Vision)
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'youtube' && (
          <form onSubmit={handleExtractYouTube} className="space-y-3">
            <label className="block text-xs text-slate-300">
              {isId
                ? 'Tempel link video YouTube (sistem akan mengekstrak judul & transkrip subtitle secara otomatis):'
                : 'Paste a YouTube video URL to extract title and captions:'}
            </label>
            <input
              type="url"
              required
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full rounded-xl bg-[#0A051A] border border-[#3B2B6E] focus:border-[#C4A5E8] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isProcessing}
              className="w-full py-2.5 rounded-xl bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] font-semibold text-xs transition-colors disabled:opacity-60"
            >
              {isProcessing
                ? isId
                  ? 'Mengekstrak Transkrip...'
                  : 'Extracting Transcript...'
                : isId
                ? 'Ambil Transkrip YouTube'
                : 'Extract YouTube Transcript'}
            </button>
          </form>
        )}

        {activeTab === 'paste' && (
          <form onSubmit={handleSavePaste} className="space-y-3">
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder={isId ? 'Judul catatan (opsional)...' : 'Note title (optional)...'}
              className="w-full rounded-xl bg-[#0A051A] border border-[#3B2B6E] focus:border-[#C4A5E8] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
            <textarea
              rows={5}
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder={
                isId
                  ? 'Tempel ringkasan materi, teks buku, atau catatan kuliah di sini...'
                  : 'Paste lecture notes, textbook paragraphs, or raw study text here...'
              }
              className="w-full rounded-xl bg-[#0A051A] border border-[#3B2B6E] focus:border-[#C4A5E8] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none resize-none"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#C4A5E8] hover:bg-[#d2b8f0] text-[#0D061F] font-semibold text-xs transition-colors"
            >
              {isId ? 'Tambahkan Materi Teks' : 'Add Text Material'}
            </button>
          </form>
        )}

        {activeTab === 'combine' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-300">
              {isId
                ? 'Gabungkan materi dari Study Set lain yang tersimpan di browser:'
                : 'Combine materials from other saved Study Sets:'}
            </p>
            {otherSets.length === 0 ? (
              <div className="rounded-xl bg-[#160D33] border border-[#2E2252] p-4 text-xs text-slate-400">
                {isId
                  ? 'Belum ada Study Set lain yang tersedia untuk digabungkan.'
                  : 'No other Study Sets available to combine.'}
              </div>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-2">
                {otherSets.map((setItem) => {
                  const checked = selectedCombineIds.includes(setItem.id);
                  return (
                    <label
                      key={setItem.id}
                      className={`flex items-center justify-between gap-3 rounded-xl p-3 border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#221649] border-[#C4A5E8]'
                          : 'bg-[#160D33] border-[#2E2252]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedCombineIds((prev) =>
                              prev.includes(setItem.id)
                                ? prev.filter((id) => id !== setItem.id)
                                : [...prev, setItem.id]
                            )
                          }
                          className="accent-[#C4A5E8]"
                        />
                        <span className="text-xs font-medium text-white truncate">
                          {setItem.title}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {setItem.materials.length} mat
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              disabled={selectedCombineIds.length === 0}
              onClick={handleCombineSets}
              className="w-full py-2.5 rounded-xl bg-[#C4A5E8] hover:bg-[#d2b8f0] disabled:opacity-40 text-[#0D061F] font-semibold text-xs transition-colors"
            >
              {isId ? 'Gabungkan Materi Terpilih' : 'Merge Selected Materials'}
            </button>
          </div>
        )}

        {activeTab === 'catalog' && (
          <div className="space-y-2.5 max-h-56 overflow-y-auto">
            {CATALOG_STUDY_SETS.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#160D33] border border-[#2E2252] p-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{cat.title}</p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">{cat.promptTopic}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onAddMaterials(
                      cat.materials.map((m) => ({
                        ...m,
                        id: `mat-cat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        createdAt: Date.now(),
                      }))
                    );
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#271B4D] hover:bg-[#352568] text-xs font-medium text-[#C4A5E8] whitespace-nowrap shrink-0"
                >
                  {isId ? 'Pakai Materi' : 'Use Material'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Bottom Proceed without materials */}
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={() => {
              onProceedWithoutMaterials();
              onClose();
            }}
            className="px-4 py-2 rounded-full border border-[#6E5BA6] hover:border-[#C4A5E8] text-xs font-medium text-slate-100 hover:bg-[#1D123E] transition-colors"
          >
            Proceed without materials
          </button>
        </div>
      </div>
    </div>
  );
};

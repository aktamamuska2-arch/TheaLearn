import * as fflate from 'fflate';
import { FlashcardItem, LikertLevel, MistakeRecord, QuestionItem, StudySet } from '../types';
import { getDefaultIndicatorsForLikert } from '../constants/variability';
import { normalizeAuditSummary } from './questionAudit';
import {
  getMaterialBinaryWithStatus,
  requestMaterialHandlePermission,
  saveMaterialBinary,
} from './nativeBinaryStore';
import { buildDocumentHierarchy, saveDocumentHierarchy } from './documentHierarchy';
import { isSafeZipEntryPath } from './safeUrl';
import { migrateStudySetSchema } from './schemaMigration';
import { isValidSubjectFocus } from '../constants/subjectFocuses';

interface ZipBinaryManifestEntry {
  materialId: string;
  entryPath: string;
  title: string;
  mimeType: string;
  size: number;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function sanitizeSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'study-set'
  );
}

function getExtensionFromMime(mimeType?: string): string {
  if (!mimeType) return 'pdf';
  const lower = mimeType.toLowerCase();
  if (lower.includes('pdf')) return 'pdf';
  if (lower.includes('png')) return 'png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  return 'bin';
}

export function exportStudySetJson(studySet: StudySet): void {
  const payload = {
    schema: 'thealearn-studyset-v1',
    exportedAt: new Date().toISOString(),
    studySet,
  };
  downloadTextFile(
    `${sanitizeSlug(studySet.title)}.thealearn.json`,
    JSON.stringify(payload, null, 2),
    'application/json'
  );
}

export async function exportStudySetZip(
  studySet: StudySet,
  onProgress?: (msg: string) => void
): Promise<void> {
  const filename = `${sanitizeSlug(studySet.title)}.thealearn.zip`;

  // Acquire showSaveFilePicker immediately while transient user gesture is still valid
  let writable: FileSystemWritableFileStream | null = null;
  if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
    try {
      const handle = await (window as unknown as {
        showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle>;
      }).showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: 'TheaLearn Study Package', accept: { 'application/zip': ['.zip'] } }],
      });
      writable = await handle.createWritable();
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        onProgress?.('');
        return;
      }
      // Fall back to streamed Blob download if picker fails for another reason
      writable = null;
    }
  }

  onProgress?.('Menyiapkan paket arsip ZIP...');

  const fallbackChunks: Uint8Array<ArrayBuffer>[] = [];
  let writeChain = Promise.resolve();
  let streamError: Error | null = null;

  const zip = new fflate.Zip((err, chunk, final) => {
    if (err) {
      streamError = err;
      return;
    }
    if (chunk && chunk.byteLength > 0) {
      const ownedChunk = new Uint8Array(chunk);
      if (writable) {
        writeChain = writeChain.then(() => writable!.write(ownedChunk));
      } else {
        fallbackChunks.push(ownedChunk);
      }
    }
    if (final && writable) {
      writeChain = writeChain.then(() => writable!.close());
    }
  });

  // Pre-build entry descriptors for materials with native binaries
  const binaryManifest: ZipBinaryManifestEntry[] = [];
  const materialTargets: Array<{
    materialId: string;
    title: string;
    entryPath: string;
    mimeType: string;
  }> = [];

  for (const m of studySet.materials) {
    if (!m.hasNativeBinary) continue;
    const cleanName = sanitizeSlug(m.title);
    const ext = getExtensionFromMime(m.nativeMimeType);
    const entryPath = `materials/${m.id}_${cleanName}.${ext}`;
    const mimeType = m.nativeMimeType || 'application/pdf';
    materialTargets.push({
      materialId: m.id,
      title: m.title,
      entryPath,
      mimeType,
    });
    binaryManifest.push({
      materialId: m.id,
      entryPath,
      title: m.title,
      mimeType,
      size: m.nativeFileSize || 0,
    });
  }

  // Stream each binary one-by-one using ZipPassThrough (PDFs are already compressed; avoids multi-GB RAM spikes)
  let addedCount = 0;
  let skippedZeroCopy = 0;
  const confirmedManifest: ZipBinaryManifestEntry[] = [];
  const CHUNK_SIZE = 1024 * 1024; // 1 MB chunks

  for (let i = 0; i < materialTargets.length; i++) {
    const target = materialTargets[i];
    onProgress?.(`Mengemas berkas asli (${i + 1}/${materialTargets.length}): ${target.title}...`);

    let lookup = await getMaterialBinaryWithStatus(target.materialId);
    if (!lookup.binary && lookup.needsPermission) {
      const granted = await requestMaterialHandlePermission(target.materialId);
      if (granted) {
        lookup = await getMaterialBinaryWithStatus(target.materialId);
      }
    }

    if (!lookup.binary?.data) {
      skippedZeroCopy++;
      continue;
    }

    const bytes = new Uint8Array(lookup.binary.data);
    confirmedManifest.push({
      ...binaryManifest[i],
      mimeType: lookup.binary.mimeType || target.mimeType,
      size: bytes.byteLength,
    });

    const passEntry = new fflate.ZipPassThrough(target.entryPath);
    zip.add(passEntry);

    if (bytes.byteLength === 0) {
      passEntry.push(new Uint8Array(0), true);
    } else {
      for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_SIZE) {
        const end = Math.min(offset + CHUNK_SIZE, bytes.byteLength);
        const slice = bytes.subarray(offset, end);
        const isLast = end >= bytes.byteLength;
        passEntry.push(slice, isLast);
      }
    }

    addedCount++;
    // Yield periodically to keep UI responsive & flush writable queue
    await writeChain;
  }

  // Write studyset.json manifest (with confirmed binaryManifest) via ZipDeflate level 6
  const manifestPayload = {
    schema: 'thealearn-studyset-package-v2',
    exportedAt: new Date().toISOString(),
    binaryManifest: confirmedManifest,
    studySet,
  };
  const jsonEntry = new fflate.ZipDeflate('studyset.json', { level: 6 });
  zip.add(jsonEntry);
  jsonEntry.push(fflate.strToU8(JSON.stringify(manifestPayload, null, 2)), true);

  onProgress?.(`Menyelesaikan arsip ZIP (${addedCount} berkas)...`);
  zip.end();

  await writeChain;
  if (streamError) {
    if (writable) {
      await writable.abort().catch(() => {});
    }
    throw streamError;
  }

  if (!writable) {
    const blob = new Blob(fallbackChunks, { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  if (skippedZeroCopy > 0) {
    onProgress?.(
      `Arsip ZIP selesai (${addedCount} berkas dikemas, ${skippedZeroCopy} file Zero-Copy belum diberi izin akses).`
    );
  } else {
    onProgress?.(`Arsip ZIP selesai (${addedCount} berkas PDF/dokumen ikut terkemas).`);
  }
}

const MAX_ZIP_FILE_BYTES = 200 * 1024 * 1024;
const MAX_ZIP_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;
const MAX_STUDYSET_MANIFEST_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 500;

/**
 * Safely unpacks a ZIP archive using streaming decompression so actual
 * uncompressed byte sizes (not spoofable ZIP header `originalSize` fields)
 * and entry counts are strictly enforced before allocating memory.
 */
function unpackZipSafely(rawBytes: Uint8Array): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  let entryCount = 0;
  let totalActualBytes = 0;
  let fatalError: Error | null = null;

  const unzipper = new fflate.Unzip((file) => {
    if (fatalError) return;
    entryCount += 1;
    if (entryCount > MAX_ZIP_ENTRIES) {
      fatalError = new Error(`Jumlah berkas di dalam arsip ZIP melebihi batas maksimum ${MAX_ZIP_ENTRIES}.`);
      return;
    }
    if (!isSafeZipEntryPath(file.name)) {
      fatalError = new Error(`Jalur berkas di dalam arsip ZIP tidak aman: ${file.name}`);
      return;
    }
    const headerSize =
      typeof file.originalSize === 'number' && file.originalSize > 0 ? file.originalSize : 0;
    if (file.name === 'studyset.json' && headerSize > MAX_STUDYSET_MANIFEST_BYTES) {
      fatalError = new Error('Ukuran studyset.json di dalam arsip ZIP melebihi batas 25 MB.');
      return;
    }
    if (totalActualBytes + headerSize > MAX_ZIP_UNCOMPRESSED_BYTES) {
      fatalError = new Error('Total ukuran ekstrak arsip ZIP melebihi batas maksimum 250 MB.');
      return;
    }

    const isManifest = file.name === 'studyset.json';
    const chunks: Uint8Array[] = [];
    let fileActualBytes = 0;

    file.ondata = (err, data, final) => {
      if (fatalError) return;
      if (err) {
        fatalError = err;
        return;
      }
      if (data && data.byteLength > 0) {
        fileActualBytes += data.byteLength;
        totalActualBytes += data.byteLength;
        if (isManifest && fileActualBytes > MAX_STUDYSET_MANIFEST_BYTES) {
          fatalError = new Error('Ukuran aktual studyset.json di dalam arsip ZIP melebihi batas 25 MB.');
          return;
        }
        if (totalActualBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
          fatalError = new Error('Total ukuran aktual ekstrak arsip ZIP melebihi batas maksimum 250 MB.');
          return;
        }
        chunks.push(new Uint8Array(data));
      }
      if (final) {
        const merged = new Uint8Array(fileActualBytes);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        files[file.name] = merged;
      }
    };

    file.start();
  });
  unzipper.register(fflate.UnzipInflate);

  // Feed in 256 KB slices so decompression bombs trip limits immediately
  const FEED_CHUNK = 256 * 1024;
  for (let offset = 0; offset < rawBytes.byteLength; offset += FEED_CHUNK) {
    const end = Math.min(offset + FEED_CHUNK, rawBytes.byteLength);
    unzipper.push(rawBytes.subarray(offset, end), end >= rawBytes.byteLength);
    if (fatalError) {
      throw fatalError;
    }
  }
  if (rawBytes.byteLength === 0) {
    unzipper.push(new Uint8Array(0), true);
  }
  if (fatalError) {
    throw fatalError;
  }
  return files;
}

export async function importStudySetZip(
  file: File,
  onProgress?: (msg: string) => void
): Promise<StudySet> {
  if (file.size > MAX_ZIP_FILE_BYTES) {
    throw new Error('Ukuran arsip ZIP melebihi batas maksimum 200 MB.');
  }
  onProgress?.('Membuka arsip ZIP...');
  const buffer = await file.arrayBuffer();
  const unzipped = unpackZipSafely(new Uint8Array(buffer));

  const manifestBytes = unzipped['studyset.json'];
  if (!manifestBytes) {
    throw new Error('Berkas .zip tidak memiliki studyset.json yang valid.');
  }

  const manifestStr = fflate.strFromU8(manifestBytes);
  const parsedRaw = JSON.parse(manifestStr) as {
    binaryManifest?: ZipBinaryManifestEntry[];
  };
  const manifestByPath = new Map<string, ZipBinaryManifestEntry>();
  if (Array.isArray(parsedRaw?.binaryManifest)) {
    for (const entry of parsedRaw.binaryManifest) {
      if (entry?.entryPath && entry?.materialId) {
        manifestByPath.set(entry.entryPath, entry);
      }
    }
  }

  const studySet = parseImportedStudySetJson(manifestStr);

  onProgress?.('Memulihkan berkas asli ke brankas lokal...');
  for (const [path, bytes] of Object.entries(unzipped)) {
    if (!path.startsWith('materials/') || bytes.byteLength === 0) continue;

    const manifestEntry = manifestByPath.get(path);
    let targetMatId = manifestEntry?.materialId ?? null;
    let mimeType = manifestEntry?.mimeType || 'application/pdf';

    if (!targetMatId) {
      // Fallback for legacy v1 packages without binaryManifest
      const filename = path.slice('materials/'.length);
      const knownMatch = studySet.materials.find((m) => filename.startsWith(`${m.id}_`));
      if (knownMatch) {
        targetMatId = knownMatch.id;
      } else {
        const matIdMatch = filename.match(/^(mat-[a-z0-9-]+)_/i);
        targetMatId = matIdMatch ? matIdMatch[1] : null;
      }
      if (filename.endsWith('.png')) mimeType = 'image/png';
      else if (filename.endsWith('.jpg') || filename.endsWith('.jpeg')) mimeType = 'image/jpeg';
      else if (filename.endsWith('.webp')) mimeType = 'image/webp';
    }

    if (targetMatId) {
      const matchingMat = studySet.materials.find((m) => m.id === targetMatId);
      const ownedBytes = new Uint8Array(bytes);
      const blob = new Blob([ownedBytes], { type: mimeType });
      await saveMaterialBinary(targetMatId, blob, {
        filename: manifestEntry?.title || matchingMat?.title || path.slice('materials/'.length),
        mimeType,
      });
      if (matchingMat) {
        matchingMat.hasNativeBinary = true;
        matchingMat.nativeMimeType = mimeType;
        matchingMat.nativeFileSize = bytes.byteLength;
      }
    }
  }

  onProgress?.('Membangun indeks peta bab untuk AI...');
  for (const mat of studySet.materials) {
    if (mat.content || (mat.pageNotes && mat.pageNotes.length > 0)) {
      await saveDocumentHierarchy(
        buildDocumentHierarchy(mat.id, mat.title, mat.content || '', mat.pageNotes)
      );
    }
  }

  onProgress?.('Study Set dan semua berkas asli berhasil dipulihkan!');
  return studySet;
}

export function parseImportedStudySetJson(rawJson: string): StudySet {
  const parsed = JSON.parse(rawJson);
  const candidate = parsed?.studySet ?? parsed;
  if (!candidate || typeof candidate !== 'object' || typeof candidate.title !== 'string') {
    throw new Error('Format JSON Study Set tidak valid.');
  }
  const likert: LikertLevel =
    candidate.likertLevel >= 1 && candidate.likertLevel <= 6 ? candidate.likertLevel : 3;

  const draft: StudySet = {
    id: `set-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: candidate.title,
    promptTopic: typeof candidate.promptTopic === 'string' ? candidate.promptTopic : '',
    language:
      candidate.language === 'id' || candidate.language === 'en' ? candidate.language : 'auto',
    explanationLanguage:
      candidate.explanationLanguage === 'id' || candidate.explanationLanguage === 'en' || candidate.explanationLanguage === 'auto'
        ? candidate.explanationLanguage
        : 'auto',
    subjectFocus: isValidSubjectFocus(candidate.subjectFocus)
      ? candidate.subjectFocus
      : 'general',
    ...(typeof candidate.customSubjectLabel === 'string' && candidate.customSubjectLabel.trim()
      ? { customSubjectLabel: candidate.customSubjectLabel.trim().slice(0, 120) }
      : {}),
    materials: Array.isArray(candidate.materials) ? candidate.materials : [],
    questions: Array.isArray(candidate.questions)
      ? (candidate.questions as QuestionItem[]).map((q) =>
          q?.auditSummary ? { ...q, auditSummary: normalizeAuditSummary(q.auditSummary) } : q
        )
      : [],
    flashcards: Array.isArray(candidate.flashcards) ? candidate.flashcards : [],
    studyGuide: candidate.studyGuide ?? null,
    mindMap: candidate.mindMap ?? null,
    knowledgeGraph: candidate.knowledgeGraph ?? null,
    mistakes: Array.isArray(candidate.mistakes)
      ? (candidate.mistakes as MistakeRecord[]).map((m) =>
          m?.question?.auditSummary
            ? {
                ...m,
                question: {
                  ...m.question,
                  auditSummary: normalizeAuditSummary(m.question.auditSummary),
                },
              }
            : m
        )
      : [],
    weakSpotAnalysis: candidate.weakSpotAnalysis ?? null,
    level: typeof candidate.level === 'number' ? candidate.level : 1,
    xpPercent: typeof candidate.xpPercent === 'number' ? candidate.xpPercent : 0,
    masteryStars: typeof candidate.masteryStars === 'number' ? candidate.masteryStars : 0,
    barCompleted: typeof candidate.barCompleted === 'number' ? candidate.barCompleted : 0,
    barBaseTarget: typeof candidate.barBaseTarget === 'number' && candidate.barBaseTarget > 0 ? candidate.barBaseTarget : 20,
    barRemedialAdded: typeof candidate.barRemedialAdded === 'number' ? candidate.barRemedialAdded : 0,
    barChecklistStatuses: candidate.barChecklistStatuses && typeof candidate.barChecklistStatuses === 'object' ? candidate.barChecklistStatuses : {},
    completedStarChecklists: Array.isArray(candidate.completedStarChecklists) ? candidate.completedStarChecklists : [],
    feynmanSessions: candidate.feynmanSessions && typeof candidate.feynmanSessions === 'object' ? candidate.feynmanSessions : {},
    likertLevel: likert,
    enabledIndicators: Array.isArray(candidate.enabledIndicators)
      ? candidate.enabledIndicators
      : getDefaultIndicatorsForLikert(likert),
    updatedAt: Date.now(),
    ...(candidate.studySetSchemaVersion !== undefined
      ? { studySetSchemaVersion: candidate.studySetSchemaVersion }
      : {}),
    ...(candidate.learningEvidence !== undefined
      ? { learningEvidence: candidate.learningEvidence }
      : {}),
    ...(candidate.prunedEvidenceSummary !== undefined
      ? { prunedEvidenceSummary: candidate.prunedEvidenceSummary }
      : {}),
    ...(candidate.diagnoses !== undefined ? { diagnoses: candidate.diagnoses } : {}),
    ...(candidate.activeLearningSessions !== undefined
      ? { activeLearningSessions: candidate.activeLearningSessions }
      : {}),
    ...(candidate.retentionStates !== undefined
      ? { retentionStates: candidate.retentionStates }
      : {}),
    ...(candidate.masteryRecords !== undefined
      ? { masteryRecords: candidate.masteryRecords }
      : {}),
    ...(candidate.masteryHistory !== undefined
      ? { masteryHistory: candidate.masteryHistory }
      : {}),
    ...(candidate.learnerGoals !== undefined ? { learnerGoals: candidate.learnerGoals } : {}),
    ...(candidate.interventionHistory !== undefined
      ? { interventionHistory: candidate.interventionHistory }
      : {}),
  };

  const migrated = migrateStudySetSchema(draft);
  if (!migrated.studySet || migrated.status === 'failed') {
    throw new Error(
      migrated.errors[0] || 'Gagal memigrasikan data Study Set hasil impor.'
    );
  }
  return migrated.studySet;
}

export function exportFlashcardsAnkiTxt(studySet: StudySet): void {
  const lines = [
    '#separator:tab',
    '#html:false',
    `#deck:${studySet.title.replace(/\t|\n/g, ' ')}`,
    ...studySet.flashcards.map((card) => {
      const front = card.front.replace(/\t|\r?\n/g, ' ').trim();
      const back = card.back.replace(/\t|\r?\n/g, ' ').trim();
      const tag = `likert_${card.difficultyLikert}`;
      return `${front}\t${back}\t${tag}`;
    }),
  ];
  downloadTextFile(
    `${sanitizeSlug(studySet.title)}-anki.txt`,
    lines.join('\n'),
    'text/plain;charset=utf-8'
  );
}

export function exportFlashcardsCsv(studySet: StudySet): void {
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const rows = [
    'Front,Back,Hint,LikertDifficulty',
    ...studySet.flashcards.map((c) =>
      [
        escapeCsv(c.front),
        escapeCsv(c.back),
        escapeCsv(c.hint ?? ''),
        String(c.difficultyLikert),
      ].join(',')
    ),
  ];
  downloadTextFile(
    `${sanitizeSlug(studySet.title)}-flashcards.csv`,
    rows.join('\n'),
    'text/csv;charset=utf-8'
  );
}

export function parseAnkiOrCsvFlashcards(rawText: string): FlashcardItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  const cards: FlashcardItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /^front\s*[,;\t]\s*back/i.test(line)) continue;

    let front = '';
    let back = '';
    let hint = '';

    if (line.includes('\t')) {
      const parts = line.split('\t');
      front = parts[0]?.trim() ?? '';
      back = parts[1]?.trim() ?? '';
      hint = parts[2]?.trim() ?? '';
    } else if (line.includes(';')) {
      const parts = line.split(';');
      front = parts[0]?.trim() ?? '';
      back = parts[1]?.trim() ?? '';
    } else if (line.includes(',')) {
      const match = line.match(/^"((?:[^"]|"")*)"\s*,\s*"((?:[^"]|"")*)"(?:,\s*"((?:[^"]|"")*)")?/);
      if (match) {
        front = match[1].replace(/""/g, '"').trim();
        back = match[2].replace(/""/g, '"').trim();
        hint = match[3] ? match[3].replace(/""/g, '"').trim() : '';
      } else {
        const parts = line.split(',');
        front = parts[0]?.trim() ?? '';
        back = parts[1]?.trim() ?? '';
      }
    }

    if (front && back) {
      cards.push({
        id: `fc-imp-${Date.now()}-${i}`,
        front,
        back,
        hint: hint && !hint.startsWith('likert_') ? hint : undefined,
        difficultyLikert: 3,
        mastery: 'new',
        reviewCount: 0,
      });
    }
  }

  if (cards.length === 0) {
    throw new Error('Tidak ditemukan pasangan kartu Front/Back yang valid pada berkas.');
  }

  return cards;
}

import type { QuestionItem } from '../types';

export type MetaQuestionCategory =
  | 'author_lecturer'
  | 'filename'
  | 'institution_logo'
  | 'layout_pagination'
  | 'admin_course_meta';

export interface MetaQuestionDetection {
  isMeta: boolean;
  category?: MetaQuestionCategory;
  reason?: string;
}

export interface MetaQuestionCheckOptions {
  knownFilenames?: string[];
}

export interface SubstancePageSlice {
  pageNumber: number;
  text: string;
}

const FILE_EXT_RE = /\.(?:pdf|pptx?|docx?|xlsx?|csv|txt|md|rtf|png|jpe?g|webp|gif|bmp|heic)$/i;
const PAGE_MARKER_LINE_RE =
  /^\s*(?:===+\s*(?:HALAMAN|PAGE)\s+\d+[^\n]*===+|---\s*(?:HALAMAN|PAGE)\s+\d+[^\n]*---)\s*$/i;
const PAGE_SPLIT_RE =
  /(?:^|\n)(?:===+\s*(?:HALAMAN|PAGE)\s+(\d+)[^\n]*===+|---\s*(?:HALAMAN|PAGE)\s+(\d+)\s*---)/gi;

const EXPLICIT_ADMIN_LABEL_RE =
  /^(?:dosen(?:\s+(?:pengampu|pembimbing|pengajar|koordinator|tamu|matkul|mata\s+kuliah))?|pengampu|pengajar|guru(?:\s+(?:mapel|mata\s+pelajaran|pengampu|pembimbing))?|instruktur|tutor|lecturer|instructor|professor|teacher|facilitator|disusun\s+oleh|dibuat\s+oleh|ditulis\s+oleh|disiapkan\s+oleh|dipersembahkan\s+oleh|dipresentasikan\s+oleh|disampaikan\s+oleh|oleh|author(?:s)?|penulis\s*(?:modul|materi|slide)?|penyusun|pemateri|presenter|moderator|narasumber|nama\s+(?:file|berkas|dokumen|dosen|pengajar|mahasiswa|siswa|peserta|kelompok|lembaga|instansi|universitas)|file\s*name|filename|mata\s+kuliah|mata\s+pelajaran|mapel|matkul|kode\s+(?:mk|matkul|mata\s+kuliah|dokumen|berkas)|course(?:\s+(?:code|name|id))?|sks|bobot\s+sks|program\s+studi|prodi|jurusan|departemen|fakultas|universitas|institut|politeknik|sekolah\s+tinggi|akademi|kementerian|lembaga|instansi|institusi|yayasan|dinas\s+pendidikan|nip|nidn|nidk|nup|nim|nis|nisn|nrp|npm|kelas|rombongan\s+belajar|rombel|semester|tahun\s+(?:ajaran|akademik)|pertemuan(?:\s+ke-?)?|minggu(?:\s+ke-?)?|pekan(?:\s+ke-?)?|sesi(?:\s+ke-?)?|week|modul(?:\s+ke-?)?|tanggal|tgl|hari\/tanggal|date|waktu|durasi|ruang(?:an)?|gedung|kampus|alamat|kontak|contact|email|e-mail|surel|telp|telepon|hp|whatsapp|website|web|copyright|hak\s+cipta|sumber\s+(?:slide|file|dokumen)|prepared\s+by|presented\s+by|submitted\s+by|created\s+by|compiled\s+by|department\s+of|faculty\s+of|university\s+of|school\s+of|college\s+of|institute\s+of|academic\s+year|terima\s+kasih\s+kepada)\s*[:–—-]/i;

const ACADEMIC_DEGREE_PREFIX_RE = /^(?:Prof\.?|Dr\.?|Ir\.?|Drs\.?|Dra\.?|H\.|Hj\.|Ns\.|Apt\.|drg\.?)\s+[A-Z]/;
const ACADEMIC_DEGREE_SUFFIX_RE =
  /,?\s*(?:S\.Pd|S\.Si|S\.T|S\.Kom|S\.E|S\.H|S\.Ked|S\.KM|S\.Sos|S\.Hum|S\.Pt|S\.P|S\.Gz|S\.Tr\.\w+|M\.Pd|M\.Si|M\.T|M\.Kom|M\.Sc|M\.Eng|M\.M|M\.B\.A|M\.H|M\.Kes|M\.Biomed|M\.Psi|M\.A|M\.Phil|Ph\.D|D\.Phil|Ed\.D|Dr\.|Apt|Sp\.\w+|IPU|IPM|ASEAN\s+Eng)\.?(?:\s*,\s*|$)/;

const ACADEMIC_SENTENCE_VERB_RE =
  /\b(?:adalah|merupakan|ialah|yaitu|menemukan|merumuskan|menyatakan|mendirikan|membuktikan|mengusulkan|mengemukakan|menjelaskan|memimpin|menulis\s+(?:novel|buku|puisi|naskah|karya)|menciptakan|memperkenalkan|mengembangkan|berperan|berfungsi|berwenang|mengakibatkan|menyebabkan|menghasilkan|terjadi|digunakan|diperoleh|is|are|was|were|discovered|proposed|proved|states|stated|founded|developed|introduced|formulated|wrote|published|explains|causes|produces|leads\s+to)\b/i;

const STANDALONE_INSTITUTION_RE =
  /^(?:universitas|institut(?:\s+teknologi|\s+pertanian|\s+agama|\s+kesehatan)?|politeknik|sekolah\s+tinggi|fakultas|program\s+studi|prodi|jurusan|departemen|laboratorium\s+komputer|kementerian|dinas\s+pendidikan|balai\s+besar|sma(?:n|s|it)?|smk(?:n|s)?|smp(?:n|s|it)?|man|mts(?:n)?|sd(?:n|it)?|sekolah\s+(?:menengah|dasar)|university\s+of|institute\s+of|faculty\s+of|department\s+of|school\s+of|ministry\s+of)\s+[\p{L}\p{N}\s.,&'/-]{2,80}$/iu;

const ID_NUMBER_LINE_RE = /^(?:nip|nidn|nidk|nim|nisn|nrp|npm|isbn|issn|doi)\s*[.:–—-]?\s*[\d\s./-]{6,}$/i;
const BARE_CONTACT_LINE_RE =
  /^(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:https?:\/\/|www\.)\S+|(?:@[\w.-]{2,30})|(?:\+62|0\d{2,3})[\s-]?\d{3,4}[\s-]?\d{3,5})$/i;
const COPYRIGHT_OR_LOGO_RE =
  /^(?:©|\(c\)|copyright\b|all\s+rights?\s+reserved\b|hak\s+cipta\b|\[?\s*logo\b[^.!?]{0,90}\]?|watermark\b)/i;
const FILLER_SLIDE_LINE_RE =
  /^(?:terima\s+kasih|sekian(?:\s+dan\s+terima\s+kasih)?|thank\s+you(?:\s+(?:very\s+much|for\s+(?:listening|your\s+attention)))?|thanks\s+for\s+(?:listening|watching|your\s+attention)|ada\s+pertanyaan|pertanyaan|any\s+questions|questions|q\s*&\s*a|tanya\s+jawab|daftar\s+isi|table\s+of\s+contents|contents|outline|agenda|pokok\s+bahasan|selesai|the\s+end|end\s+of\s+(?:presentation|slides)|ass?alamu['’]?alaikum(?:\s+wr\.?\s*wb\.?|\s+warahmatullahi\s+wabarakatuh)?|wass?alamu['’]?alaikum(?:\s+wr\.?\s*wb\.?|\s+warahmatullahi\s+wabarakatuh)?|selamat\s+(?:pagi|siang|sore|malam))[\s!.?]*$/i;
const SEMESTER_TERM_LINE_RE =
  /^(?:(?:semester\s+(?:ganjil|genap|pendek|antara|gasal|\d{1,2}|[ivx]{1,4})(?:\s+(?:(?:ta|t\.a\.|tahun\s+(?:ajaran|akademik))\s*)?\d{4}(?:\s*[/–-]\s*\d{4})?)?)|(?:(?:tahun\s+(?:ajaran|akademik)|t\.a\.|ta)\s*\d{4}(?:\s*[/–-]\s*\d{4})?)|(?:pertemuan|minggu|pekan|week|session|pert\.?)\s*(?:ke-?)?\s*\d{1,2}|(?:kelas|class)\s+(?:x|xi|xii|\d{1,2}|[a-z])\b|(?:20\d{2}\s*[/–-]\s*20\d{2})|(?:halaman|hal\.?|page|slide)\s+\d+(?:\s*(?:dari|of|\/)\s*\d+)?)(?:\s*[·|•–—,-]\s*.{0,55})?$/i;
const NATIVE_PDF_PLACEHOLDER_RE =
  /^dokumen\s+pdf\s+asli\s+["“].+["”].*tersimpan\s+utuh\s+secara\s+lokal\s+di\s+indexeddb\.?$/i;
const STANDALONE_FILENAME_RE = /^[\w\s().-]{2,120}\.(?:pdf|pptx?|docx?|xlsx?|txt|md|png|jpe?g|webp)$/i;
const STANDALONE_DATE_RE =
  /^(?:\d{1,2}\s+(?:januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|ags|sep|oct|okt|nov|dec|des)\s+\d{4}|(?:senin|selasa|rabu|kamis|jumat|sabtu|minggu|monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+\d{1,2}\s+\w+\s+\d{4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})$/i;

function normalizeForLineFreq(line: string): string {
  return line
    .trim()
    .toLowerCase()
    .replace(/\b(?:halaman|hal\.?|page|slide)\s*\d+(?:\s*(?:dari|of|\/)\s*\d+)?\b/gi, '')
    .replace(/\b\d+\s*(?:\/|of|dari)\s*\d+\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[·|•–—\s-]+|[·|•–—\s-]+$/g, '');
}

/**
 * Returns true if a single short line is non-substantive document/slide metadata
 * (lecturer attribution, NIP/NIM, university header, logo note, copyright, filename, or filler slide).
 * Preserves full explanatory academic sentences that happen to mention scientists or institutions.
 */
export function isAdministrativeMetadataLine(rawLine: string): boolean {
  const line = String(rawLine || '')
    .replace(/^[-*•>\s]+/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .trim();

  if (!line || line.length > 180) return false;
  if (PAGE_MARKER_LINE_RE.test(line)) return false;

  if (NATIVE_PDF_PLACEHOLDER_RE.test(line)) return true;
  if (ID_NUMBER_LINE_RE.test(line)) return true;
  if (BARE_CONTACT_LINE_RE.test(line)) return true;
  if (COPYRIGHT_OR_LOGO_RE.test(line)) return true;
  if (FILLER_SLIDE_LINE_RE.test(line)) return true;
  if (STANDALONE_FILENAME_RE.test(line)) return true;
  if (STANDALONE_DATE_RE.test(line)) return true;
  if (EXPLICIT_ADMIN_LABEL_RE.test(line)) return true;

  // Never drop lines containing formulas/equations or academic explanatory verbs
  if (/[=<>∑∫√Δ±]/.test(line) || /\$.*\$/.test(line)) return false;
  if (ACADEMIC_SENTENCE_VERB_RE.test(line)) return false;

  if (line.length <= 100 && SEMESTER_TERM_LINE_RE.test(line)) return true;
  if (line.length <= 100 && STANDALONE_INSTITUTION_RE.test(line)) return true;

  // Standalone person name decorated with academic titles/degrees (e.g. "Prof. Dr. Budi Santoso, M.Si.")
  if (
    line.length <= 95 &&
    !line.includes('?') &&
    !line.includes(':') &&
    (ACADEMIC_DEGREE_PREFIX_RE.test(line) || ACADEMIC_DEGREE_SUFFIX_RE.test(line))
  ) {
    const wordCount = line.split(/\s+/).length;
    if (wordCount <= 10) return true;
  }

  return false;
}

/**
 * Removes short repeated running headers/footers that appear identically across >= 40% of pages
 * in a multi-page document (minimum 3 pages). Does not mutate the input array.
 */
export function stripRepeatedRunningHeadersFooters(
  pages: SubstancePageSlice[]
): SubstancePageSlice[] {
  if (pages.length < 3) return pages;

  const pagePresenceCount = new Map<string, number>();
  for (const page of pages) {
    const seenOnPage = new Set<string>();
    for (const rawLine of page.text.split('\n')) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.length > 120 || PAGE_MARKER_LINE_RE.test(trimmed)) continue;
      if (/[=<>∑∫]/.test(trimmed) || trimmed.startsWith('|')) continue;
      const norm = normalizeForLineFreq(trimmed);
      if (norm.length < 4 || norm.length > 110) continue;
      if (!seenOnPage.has(norm)) {
        seenOnPage.add(norm);
        pagePresenceCount.set(norm, (pagePresenceCount.get(norm) || 0) + 1);
      }
    }
  }

  const threshold = Math.max(3, Math.ceil(pages.length * 0.4));
  const repeatedLines = new Set<string>();
  for (const [norm, count] of pagePresenceCount.entries()) {
    if (count >= threshold) {
      repeatedLines.add(norm);
    }
  }

  if (repeatedLines.size === 0) return pages;

  return pages.map((page) => {
    const filtered = page.text
      .split('\n')
      .filter((rawLine) => {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.length > 120 || PAGE_MARKER_LINE_RE.test(trimmed)) return true;
        return !repeatedLines.has(normalizeForLineFreq(trimmed));
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return { pageNumber: page.pageNumber, text: filtered };
  });
}

/**
 * Strips administrative metadata lines from a single page/block while preserving page markers.
 */
export function stripAdminMetadataLines(text: string): {
  cleaned: string;
  removedLineCount: number;
  keptLineCount: number;
  substantiveCharCount: number;
} {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  let removedLineCount = 0;
  let keptLineCount = 0;
  let substantiveCharCount = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (kept.length > 0 && kept[kept.length - 1] !== '') {
        kept.push('');
      }
      continue;
    }
    if (PAGE_MARKER_LINE_RE.test(trimmed)) {
      kept.push(trimmed);
      continue;
    }
    if (isAdministrativeMetadataLine(trimmed)) {
      removedLineCount++;
      continue;
    }
    kept.push(rawLine.trimEnd());
    keptLineCount++;
    if (!/^\[(?:Catatan AI Halaman|Isi Lengkap Halaman|RINGKASAN AI|TRANSKRIP|CATATAN TULISAN TANGAN)/i.test(trimmed)) {
      substantiveCharCount += trimmed.length;
    }
  }

  return {
    cleaned: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    removedLineCount,
    keptLineCount,
    substantiveCharCount,
  };
}

/**
 * Detects whether a page inside a multi-page deck/document is effectively a cover slide,
 * divider/table-of-contents slide, or closing ("Terima Kasih") slide with minimal learning substance.
 */
export function isLowSubstanceMetaPage(
  pageText: string,
  pageNumber: number,
  totalPages: number
): boolean {
  if (totalPages < 2) return false;
  const { removedLineCount, keptLineCount, substantiveCharCount } = stripAdminMetadataLines(pageText);
  const totalNonEmpty = removedLineCount + keptLineCount;
  if (totalNonEmpty === 0) return true;
  if (substantiveCharCount === 0) return true;

  const metaRatio = removedLineCount / totalNonEmpty;
  const isBoundaryPage = pageNumber <= 1 || pageNumber >= totalPages;

  if (isBoundaryPage) {
    if (substantiveCharCount < 140 && removedLineCount >= 1) return true;
    if (substantiveCharCount < 200 && metaRatio >= 0.45) return true;
  }

  if (substantiveCharCount < 90 && metaRatio >= 0.5) return true;
  if (substantiveCharCount < 45 && keptLineCount <= 2) return true;

  return false;
}

/**
 * Non-destructively cleans a full material string for AI prompt consumption.
 * Preserves === HALAMAN N === markers, strips repeated headers/footers across pages,
 * removes administrative metadata lines, and drops cover/closing meta-only slides when
 * substantive pages exist. Falls back safely to lightly trimmed input if nothing remains.
 */
export function sanitizeMaterialForSubstance(rawText: string): string {
  const input = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!input) return '';

  const matches: Array<{ index: number; pageNumber: number }> = [];
  PAGE_SPLIT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PAGE_SPLIT_RE.exec(input)) !== null) {
    matches.push({ index: m.index, pageNumber: parseInt(m[1] || m[2] || '1', 10) });
  }

  if (matches.length <= 1) {
    const stripped = stripAdminMetadataLines(input);
    return stripped.substantiveCharCount > 0 ? stripped.cleaned : input;
  }

  const rawPages: SubstancePageSlice[] = [];
  const leading = input.slice(0, matches[0].index).trim();
  if (leading) {
    rawPages.push({ pageNumber: 0, text: leading });
  }
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index;
    const end = i + 1 < matches.length ? matches[i + 1].index : input.length;
    const slice = input.slice(start, end).trim();
    if (slice) {
      rawPages.push({ pageNumber: matches[i].pageNumber, text: slice });
    }
  }

  const withoutRunningChrome = stripRepeatedRunningHeadersFooters(rawPages);
  const totalPages = withoutRunningChrome.length;

  const processed = withoutRunningChrome.map((page, idx) => {
    const effectivePageNum = page.pageNumber > 0 ? page.pageNumber : idx + 1;
    const stripped = stripAdminMetadataLines(page.text);
    const isMetaOnly = isLowSubstanceMetaPage(page.text, effectivePageNum, totalPages);
    return {
      cleaned: stripped.cleaned,
      substantiveCharCount: stripped.substantiveCharCount,
      isMetaOnly,
    };
  });

  const substantivePages = processed.filter((p) => !p.isMetaOnly && p.substantiveCharCount > 0);
  const chosen =
    substantivePages.length > 0
      ? substantivePages
      : processed.filter((p) => p.substantiveCharCount > 0);

  if (chosen.length === 0) return input;
  return chosen.map((p) => p.cleaned).filter(Boolean).join('\n\n').trim();
}

/**
 * Formats a material title for AI prompt headers so raw file extensions and hash suffixes
 * (e.g. "KIMIA_-_ASAS_c058734a.pdf") are not surfaced as quiz targets.
 */
export function formatSourceLabelForPrompt(rawTitle: string): string {
  const original = String(rawTitle || '').trim();
  if (!original) return 'Materi Belajar';

  let cleaned = original.replace(FILE_EXT_RE, '');
  // Strip trailing upload hash suffix such as "_c058734a" or "-a1b2c3d4"
  cleaned = cleaned.replace(/[_\s-]+[0-9a-f]{6,12}$/i, '');
  cleaned = cleaned.replace(/_+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return cleaned || original.replace(FILE_EXT_RE, '').trim() || 'Materi Belajar';
}

const DOC_ANCHOR =
  '(?:materi|slide(?:nya)?|file(?:nya)?|berkas(?:nya)?|dokumen(?:nya)?|modul|ppt|pptx|pdf|docx|presentasi|handout|bahan\\s+ajar|powerpoint|diktat|kisi[- ]kisi|lkpd|lembar\\s+kerja|halaman\\s+sampul|cover|sampul|kop|header|footer|document|material|presentation|slide\\s*deck|slides|deck|module)';

const INST_ANCHOR =
  '(?:lembaga|instansi|institusi|universitas|kampus|perguruan\\s+tinggi|institut|politeknik|fakultas|prodi|program\\s+studi|jurusan|departemen|sekolah|madrasah|yayasan|penerbit|institution|university|college|campus|faculty|department|school|polytechnic|publisher)';

const AUTHOR_LECTURER_PATTERNS: RegExp[] = [
  // Direct question about lecturer / instructor / presenter
  /\b(?:siapa(?:kah)?|nama|sebutkan|who(?:\s+is|\s+are)?|what\s+is\s+the\s+name\s+of)\b.{0,45}\b(?:dosen(?:\s+(?:pengampu|pembimbing|pengajar|koordinator))?|pengampu|pengajar|pemateri|instruktur|lecturer|instructor|presenter|facilitator)\b/i,
  /\b(?:dosen(?:\s+(?:pengampu|pembimbing|pengajar))?|pengampu|pemateri|instruktur|lecturer|instructor)\b.{0,40}\b(?:pada|dari|dalam|di|yang\s+(?:membuat|menyusun|mengajar|mengampu|tertera|tercantum)|of|for)\b.{0,35}\b(?:materi|slide|file|berkas|dokumen|modul|ppt|pdf|presentasi|mata\s+kuliah|course|ini|tersebut|di\s+atas)\b/i,
  // Guru / penulis / penyusun / pembuat / author ONLY when anchored to a document/slide/file (never novels/poems/passages)
  new RegExp(
    `\\b(?:guru|penulis|penyusun|pembuat|pengarang|pengunggah|author|creator|compiler|uploader)\\b.{0,40}\\b(?:dari\\s+|pada\\s+|yang\\s+membuat\\s+|of\\s+(?:this|the)\\s+|who\\s+(?:made|created|wrote|prepared)\\s+(?:this|the)\\s+)?${DOC_ANCHOR}\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:siapa(?:kah)?|who)\\b.{0,30}\\b(?:membuat|menyusun|menulis|menyampaikan|mempresentasikan|mengunggah|menerbitkan|made|created|wrote|prepared|authored|presented|compiled|uploaded)\\s+(?:(?:this|the)\\s+)?(?:uploaded\\s+)?${DOC_ANCHOR}\\b`,
    'i'
  ),
  new RegExp(
    `\\b${DOC_ANCHOR}\\s+(?:ini|tersebut|di\\s+atas)\\s+(?:dibuat|disusun|ditulis|dipresentasikan|diunggah|diterbitkan|diampu|diajarkan)\\s+oleh\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:this|the)\\s+(?:uploaded\\s+)?${DOC_ANCHOR}\\s+(?:was\\s+)?(?:made|created|written|prepared|authored|presented|uploaded|taught)\\s+by\\b`,
    'i'
  ),
  // "Siapa nama yang tertera di tengah slide / cover?"
  /\bnama\s+(?:siapa(?:kah)?|yang\s+(?:tertera|tercantum|tertulis|ada|muncul))\s+(?:di|pada)\s+(?:bagian\s+)?(?:tengah|bawah|atas|cover|sampul|slide|halaman|dokumen|materi|modul|file|kop|header|footer)\b/i,
];

const FILENAME_PATTERNS: RegExp[] = [
  /\b(?:nama|judul)\s+(?:dari\s+)?(?:file(?:nya)?|berkas(?:nya)?|pdf|ppt|pptx|docx|folder|arsip|lampiran|dokumen(?:nya)?\s+(?:ini|tersebut|yang\s+diunggah)|slide(?:nya)?\s+(?:ini|tersebut|sampul|cover|judul)|presentasi\s+(?:ini|tersebut)|materi\s+(?:ini|tersebut|pada\s+slide)|modul\s+(?:ini|tersebut)|halaman\s+(?:sampul|cover|judul)|cover\s+(?:materi|dokumen|modul|slide))\b/i,
  /\b(?:format|ekstensi|jenis|ukuran|tipe)\s+(?:dari\s+)?(?:file(?:nya)?|berkas(?:nya)?|pdf|ppt|pptx|docx|arsip|lampiran|dokumen\s+(?:yang\s+diunggah|ini|tersebut))\b/i,
  /\b(?:file(?:nya)?|berkas(?:nya)?)\s+(?:ini|tersebut|yang\s+diunggah)\s+(?:bernama|berjudul|berformat|berekstensi)\b/i,
  /\b(?:judul|nama)\s+(?:materi|dokumen|file|berkas|slide|presentasi|pdf|ppt|modul)\s+(?:ini|tersebut)\s+(?:adalah|yaitu)\b/i,
  /\b(?:apa(?:kah)?)\s+(?:nama|judul|format|ekstensi)\s+(?:file(?:nya)?|berkas(?:nya)?|dokumen(?:nya)?|pdf|ppt|pptx|slide(?:nya)?|materi\s+ini)\b/i,
  /\b(?:file\s*name|filename)\b/i,
  /\b(?:name|title|format|extension|size)\s+of\s+(?:the|this)\s+(?:uploaded\s+)?(?:file|pdf|ppt|pptx|docx|document|slide\s*deck|presentation|slide|module|handout|material|cover\s*page|title\s*slide)\b/i,
];

const INSTITUTION_LOGO_PATTERNS: RegExp[] = [
  // Logo references anchored to identity-on-document or corner/chrome placement
  /\blogo\s+(?:apa(?:kah)?|mana(?:kah)?|siapa(?:kah)?|lembaga|instansi|institusi|universitas|kampus|fakultas|sekolah|resmi|milik|yang\s+(?:ada|terdapat|terletak|tertera|tercantum|muncul|ditampilkan))\b/i,
  /\blogo\b.{0,80}\b(?:pojok|sudut|kanan|kiri|atas|bawah|header|footer|kop|sampul|cover|slide|halaman|dokumen|materi|pdf|ppt|presentasi|berkas|corner|top[- ]right|top[- ]left|bottom[- ]right|bottom[- ]left|appears|shown|displayed|this\s+(?:slide|page|document|file|pdf|presentation|cover))\b/i,
  /\b(?:pojok|sudut|header|footer|kop|sampul|cover|top[- ]right|top[- ]left|bottom[- ]right|bottom[- ]left)\b.{0,60}\blogo\b/i,
  // Institution / university / faculty anchored strictly to creating or appearing on the document
  new RegExp(
    `\\b${INST_ANCHOR}\\b.{0,70}\\b(?:(?:yang\\s+)?(?:membuat|menyusun|menerbitkan|mengeluarkan|mengunggah|memproduksi)\\s+(?:(?:this|the)\\s+)?${DOC_ANCHOR}|(?:pembuat|penerbit|penyusun|asal)\\s+${DOC_ANCHOR}|(?:tertera|tercantum|tertulis|terdapat)\\s+(?:di|pada)\\s+(?:bagian\\s+)?(?:cover|sampul|kop|header|footer|slide|halaman|dokumen|materi|modul|file|pdf|pojok|sudut|kanan|kiri|tengah|atas|bawah)|(?:pada|di|dari)\\s+${DOC_ANCHOR}\\s+(?:ini|tersebut)|that\\s+(?:made|created|produced|issued|published|authored)\\s+(?:this|the)\\s+${DOC_ANCHOR}|(?:of|on|from)\\s+(?:this|the)\\s+(?:uploaded\\s+)?${DOC_ANCHOR})\\b`,
    'i'
  ),
  new RegExp(
    `\\b${DOC_ANCHOR}\\s+(?:ini|tersebut)\\s+(?:dibuat|disusun|diterbitkan|dikeluarkan|berasal)\\s+(?:oleh|dari)\\s+(?:${INST_ANCHOR}|apa(?:kah)?|mana(?:kah)?|siapa(?:kah)?)`,
    'i'
  ),
  new RegExp(
    `\\bwhich\\s+${INST_ANCHOR}\\s+(?:made|created|produced|issued|published|authored|presented)\\s+(?:this|the)\\s+${DOC_ANCHOR}\\b`,
    'i'
  ),
];

const LAYOUT_PAGINATION_PATTERNS: RegExp[] = [
  /\b(?:pada|di)\s+(?:halaman|hal\.?|slide)\s+(?:ke-?\s*)?(?:berapa(?:kah)?|mana(?:kah)?)\b/i,
  /\b(?:berapa(?:kah)?)\s+(?:jumlah|total)\s+(?:halaman|slide|lembar)\b/i,
  /\b(?:pojok|sudut|sisi)\s+(?:kanan|kiri)\s+(?:atas|bawah)\s+(?:terdapat|terletak|ada|berisi)\s+(?:apa(?:kah)?|gambar|logo|tulisan|teks|nama)\b/i,
  /\b(?:terletak|berada|posisi(?:nya)?|tertera|tercantum)\s+di\s+(?:bagian\s+)?(?:tengah|kanan|kiri|atas|bawah|pojok|sudut)\s+(?:halaman\s+sampul|cover|slide|kop|header|footer)\b/i,
  /\bwarna\s+(?:latar|background|tema|font|huruf)\s+(?:slide|presentasi|cover|sampul|dokumen)\b/i,
  /\b(?:on\s+what\s+(?:page|slide)|which\s+(?:page|slide)\s+number|what\s+(?:page|slide)\s+number|how\s+many\s+(?:pages|slides)\s+(?:are|does)\s+(?:in\s+)?(?:this|the)|what\s+(?:color|font)\s+is\s+(?:the\s+)?(?:slide|background|header|cover))\b/i,
];

const ADMIN_COURSE_META_PATTERNS: RegExp[] = [
  /\b(?:kode\s+(?:mk|matkul|mata\s+kuliah)|(?:jumlah|bobot)\s+sks|nomor\s+(?:nip|nidn|nim|nisn|nrp|npm)|(?:berapa(?:kah)?|apa(?:kah)?)\s+(?:nip|nidn|nim|nisn|nrp|npm)|alamat\s+email\s+(?:dosen|pengajar|pembuat|penulis|instansi|kampus)|semester\s+(?:berapa(?:kah)?|apa(?:kah)?)|tahun\s+(?:ajaran|akademik)\s+(?:berapa(?:kah)?|apa(?:kah)?)|pertemuan\s+(?:ke-?\s*)?berapa(?:kah)?|tanggal\s+(?:berapa(?:kah)?|pembuatan)\s+(?:materi|slide|file|dokumen|modul)|kapan\s+(?:materi|slide|file|dokumen|modul)\s+(?:ini|tersebut)\s+(?:dibuat|diunggah|disusun|dipresentasikan))\b/i,
  /\b(?:course\s+code|academic\s+year\s+of\s+(?:this|the)|what\s+semester\s+is\s+(?:this|the)|email\s+address\s+of\s+(?:the\s+)?(?:lecturer|instructor|author)|when\s+was\s+(?:this|the)\s+(?:file|pdf|slide|document|presentation|material)\s+(?:created|made|uploaded|updated))\b/i,
];

const META_MATCHING_LEFT_RE =
  /^(?:nama\s+(?:dosen|file|berkas|dokumen|lembaga|universitas|instansi|pengajar|penyusun)|dosen(?:\s+pengampu)?|logo(?:\s+(?:kanan|kiri|atas|bawah|lembaga|universitas|kampus)){0,3}|nip|nidn|nim|kode\s+(?:mk|mata\s+kuliah)|tahun\s+(?:ajaran|akademik)|semester|email\s+dosen|lecturer|filename|file\s*name|course\s+code)$/i;

function matchCategory(
  text: string
): { category: MetaQuestionCategory; reason: string } | null {
  if (AUTHOR_LECTURER_PATTERNS.some((re) => re.test(text))) {
    return {
      category: 'author_lecturer',
      reason: 'Soal menanyakan nama dosen/penyusun/pembuat dokumen, bukan substansi materi.',
    };
  }
  if (FILENAME_PATTERNS.some((re) => re.test(text))) {
    return {
      category: 'filename',
      reason: 'Soal menanyakan nama file/judul/format berkas, bukan substansi materi.',
    };
  }
  if (INSTITUTION_LOGO_PATTERNS.some((re) => re.test(text))) {
    return {
      category: 'institution_logo',
      reason: 'Soal menanyakan logo atau lembaga/kampus pada dokumen, bukan substansi materi.',
    };
  }
  if (LAYOUT_PAGINATION_PATTERNS.some((re) => re.test(text))) {
    return {
      category: 'layout_pagination',
      reason: 'Soal menanyakan posisi tata letak, warna slide, atau nomor halaman, bukan substansi materi.',
    };
  }
  if (ADMIN_COURSE_META_PATTERNS.some((re) => re.test(text))) {
    return {
      category: 'admin_course_meta',
      reason: 'Soal menanyakan metadata administratif (NIP/NIM/kode MK/semester/email/tanggal), bukan substansi materi.',
    };
  }
  return null;
}

export type MetaCheckQuestionInput =
  | string
  | Pick<
      QuestionItem,
      'question' | 'options' | 'correctIndex' | 'correctIndices' | 'matchingPairs' | 'dragDropConfig' | 'shortAnswerConfig' | 'matrixConfig'
    >;

/**
 * Deterministically checks whether a generated question asks about non-substantive document
 * metadata (lecturer name, filename, logo/institution on cover, slide layout/page number, or admin info).
 */
export function detectNonSubstantiveMetaQuestion(
  input: MetaCheckQuestionInput,
  options?: MetaQuestionCheckOptions
): MetaQuestionDetection {
  const stem = typeof input === 'string' ? input : String(input?.question || '');
  const trimmedStem = stem.trim();
  if (!trimmedStem) return { isMeta: false };

  const stemMatch = matchCategory(trimmedStem);
  if (stemMatch) {
    return { isMeta: true, ...stemMatch };
  }

  if (typeof input === 'string') return { isMeta: false };

  // Inspect structured interactive sub-prompts (matching, drag-drop, categorical matrix)
  if (Array.isArray(input.matchingPairs)) {
    for (const pair of input.matchingPairs) {
      const left = String(pair?.left || '').trim();
      const right = String(pair?.right || '').trim();
      if (META_MATCHING_LEFT_RE.test(left) || matchCategory(`${left} ${right}`)) {
        return {
          isMeta: true,
          category: 'admin_course_meta',
          reason: 'Item menjodohkan menanyakan metadata dokumen/sampul, bukan substansi materi.',
        };
      }
    }
  }

  if (Array.isArray(input.dragDropConfig?.slots)) {
    for (const slot of input.dragDropConfig.slots) {
      const hit = matchCategory(String(slot?.prompt || ''));
      if (hit) return { isMeta: true, ...hit };
    }
  }

  if (Array.isArray(input.matrixConfig?.rows)) {
    for (const row of input.matrixConfig.rows) {
      const hit = matchCategory(String(row?.statement || ''));
      if (hit) return { isMeta: true, ...hit };
    }
  }

  // Flag if the answer itself is literally an uploaded raw filename (e.g. "KIMIA_-_ASAS_c058734a.pdf")
  const knownFiles = (options?.knownFilenames || [])
    .map((f) => String(f || '').trim().toLowerCase())
    .filter((f) => f.length >= 4 && FILE_EXT_RE.test(f));

  if (knownFiles.length > 0) {
    const knownSet = new Set(knownFiles);
    const answerCandidates: string[] = [];
    if (Array.isArray(input.options)) {
      if (typeof input.correctIndex === 'number' && input.options[input.correctIndex]) {
        answerCandidates.push(input.options[input.correctIndex]);
      }
      if (Array.isArray(input.correctIndices)) {
        for (const ci of input.correctIndices) {
          if (input.options[ci]) answerCandidates.push(input.options[ci]);
        }
      }
    }
    if (Array.isArray(input.shortAnswerConfig?.acceptedAnswers)) {
      answerCandidates.push(...input.shortAnswerConfig.acceptedAnswers);
    }

    for (const ans of answerCandidates) {
      const normAns = String(ans || '').trim().toLowerCase().replace(/^["'`]+|["'`]+$/g, '');
      if (knownSet.has(normAns)) {
        return {
          isMeta: true,
          category: 'filename',
          reason: 'Kunci jawaban merupakan nama file yang diunggah, bukan substansi materi.',
        };
      }
    }
  }

  return { isMeta: false };
}

export function getKnownMaterialFilenames(
  materials?: Array<{ title?: string }>
): string[] {
  if (!Array.isArray(materials)) return [];
  return materials
    .map((m) => String(m?.title || '').trim())
    .filter((t) => FILE_EXT_RE.test(t));
}

export const SUBSTANCE_ONLY_PROMPT_RULE = `SUBSTANCE-ONLY MANDATE (STRICT — ZERO METADATA QUESTIONS):
- Test ONLY actual academic/learning substance (concepts, mechanisms, principles, formulas, reasoning, examples, and facts taught inside the subject).
- NEVER ask about or create items/nodes from non-substantive document metadata, cover slides, or administrative chrome, including:
  * Lecturer, teacher, author, presenter, or compiler names of the uploaded slide/file/document.
  * Filename, file format/extension, or document/cover title.
  * Logos (or their position/corner), university/school/faculty/department/institution names printed as headers, footers, watermarks, or cover attributions.
  * Page/slide numbers, total slide count, layout position, background color, or "Terima Kasih / Q&A" slides.
  * Course codes, SKS/credits, NIP/NIDN/NIM, semester, academic year, meeting/week number, emails, URLs, copyright notices, or upload/creation dates.
- Exception: Historical figures, scientists, literary authors, and civic/international institutions that are legitimately TAUGHT AS PART OF THE SUBJECT MATTER (e.g., Newton's laws, author of a studied novel, constitutional court powers, WHO) ARE valid substance.`;

export const SUBSTANCE_AUDIT_REJECT_RULE = `NON-SUBSTANTIVE METADATA CHECK: Immediately set verdict/decision to "reject" if a question asks about the lecturer/author/creator of the slide/document, filename/file format/cover title, institution/university/faculty/logo printed on the slide/header/footer, page/slide number, layout position (e.g. top-right corner), or administrative info (NIP/NIM, course code, semester, academic year, email, date) instead of testing actual subject-matter knowledge. (Real historical/scientific/literary figures and civic institutions taught as subject content remain valid.)`;

export const VISION_SUBSTANCE_ONLY_RULE = `SUBSTANCE-ONLY EXTRACTION RULE:
- Transcribe ONLY genuine educational/academic substance (concepts, headings of taught topics, explanations, formulas, equations, diagrams, charts, tables, worked examples, and meaningful handwritten study notes).
- COMPLETELY IGNORE decorative/administrative chrome: logos (e.g. corner university/company/ministry logos), watermarks, background art, lecturer/teacher/presenter names, NIP/NIDN/NIM, university/school/faculty/department header & footer banners, course codes, semester/academic year, filenames, emails, social handles, copyright notices, page numbers, and "Terima Kasih / Thank You / Q&A" filler text.
- If a page is strictly a cover/title slide or closing thank-you slide with NO actual teaching substance, set "isCoverOrMetaOnly": true, leave "transcribedText" as "", and do NOT describe the logo position, institution header, or lecturer name.`;

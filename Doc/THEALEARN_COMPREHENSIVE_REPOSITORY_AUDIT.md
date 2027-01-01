# TheaLearn — Comprehensive Repository Audit & Refactoring Blueprint

**Tanggal Audit:** 31 Desember 2026  
**Jenis Dokumen:** Independent Architecture Audit & Phased Refactoring Blueprint (Zero-Mutation Pass)  
**Target Aplikasi:** TheaLearn — aplikasi belajar personal *local-first* berbasis React 19 + Vite + Express + TypeScript  
**Batasan Ruang Lingkup:** Dokumen ini dibuat **tanpa memodifikasi satu pun file kode sumber, konfigurasi, test, `package.json`, atau `docs/` yang ada**. Seluruh temuan dibedakan secara eksplisit menggunakan label `FACT`, `INFERENCE`, `RISK`, `RECOMMENDATION`, dan `UNVERIFIED`.

> **Legenda Label Bukti**
> - **`FACT`** — Fakta terverifikasi langsung dari pembacaan file, perintah shell, `tsc`, test runner, atau output build pada sesi audit ini.
> - **`INFERENCE`** — Kesimpulan teknis yang ditarik dari kombinasi beberapa fakta yang diamati.
> - **`RISK`** — Potensi kegagalan, regresi, kehilangan data, celah keamanan, atau biaya pemeliharaan berdasarkan bukti yang ditemukan.
> - **`RECOMMENDATION`** — Usulan arsitektur atau tindakan perbaikan yang terukur dan proporsional untuk aplikasi personal *single-user*.
> - **`UNVERIFIED`** — Area yang belum dapat diverifikasi pada sesi ini (mis. perilaku runtime browser interaktif, respons upstream AI nyata, atau file yang hanya dibaca metadatanya).

---

## 1. Executive Summary

- **`FACT` — Skala Repositori Aktual:** Setelah mengecualikan `node_modules/`, `dist/`, `.aistudio/`, `.git/` (tidak ada), dan `public/assets/aistudio/`, repositori berisi **166 file** (163 file teks + 3 file biner), total **113.754 baris** (dihitung per newline LF) / **5.491.067 byte**. Dari jumlah tersebut terdapat **38 komponen UI** (`src/components/`), **62 modul utilitas/domain engine** (`src/utils/`), **2 service AI/riset** (`src/services/`), **4 file konstanta** (`src/constants/`), **1 data katalog** (`src/data/`), **1 backend monolitik** (`server.ts` + `server/quotaLedger.ts`), dan **32 file test** (`tests/*.test.ts`).
- **`FACT` — Kesehatan Build & Test Baseline:**
  - `npm run lint` (`tsc --noEmit`): **LULUS (exit 0)** — *catatan penting:* `tsconfig.json` belum mengaktifkan `"strict": true`.
  - `npm test` (`tsx --test tests/*.test.ts`): **LULUS (exit 0)** — **264/264 test**, 54 suite, 0 gagal, durasi **13.371 ms**.
  - `npm run build` (`vite build`): **LULUS (exit 0)** dalam **7,71 detik**, namun menghasilkan bundel utama **`dist/assets/index-DdtOmZlS.js` sebesar 4,4 MB (4.521,46 kB / gzip 1.260,86 kB)**.
  - Dependensi melingkar statis (Tarjan SCC > 1): **0 siklus (nihil)**.
- **`FACT` — Dokumen Baseline Lama Sudah Usang:** `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md` mencatat 15 file test / 154 test, `server.ts` 2.878 baris, dan `App.tsx` 3.917 baris. Kondisi aktual sudah berkembang menjadi **32 file test / 264 test**, `server.ts` **3.275 baris**, `App.tsx` **4.141 baris**, dan `coarenaService.ts` **8.727 baris**.
- **`FACT` — Empat Masalah Konkret Paling Mendesak:**
  1. **Risiko Kehilangan Data IndexedDB (`RISK` / HIGH):** `src/utils/storage.ts:235-253` (`initAppStorage`) jatuh diam-diam ke `CATALOG_STUDY_SETS` ketika `readCompressedIdbResult(KEYS.STUDY_SETS)` mengembalikan `status: 'error'` dan cache `localStorage` tidak tersedia. Mutasi pengguna berikutnya memanggil `saveStudySets()` dan dapat menimpa data IDB asli secara permanen.
  2. **CI/CD Rusak Karena Ketidakcocokan Lockfile (`FACT` / HIGH):** `.github/workflows/ci.yml:18` menjalankan `npm ci`, sementara repositori hanya memiliki `bun.lock` dan **tidak memiliki `package-lock.json`**.
  3. **Desinkronisasi State & Abort pada Penilaian Ulang AI (`FACT` / MEDIUM):** `src/App.tsx:1926-1969` (`handleAnswerQuestion` untuk `active_passive_rewrite`) mendaftarkan `controller` ke `remedialAbortRef` tanpa mendaftarkan pemilik set di `abortSetOwnerRef`, dan ketika `aiEval.isCorrect` berubah `false -> true`, tidak merekonsiliasi `learningEvidence`, `diagnoses`, `masteryRecords`, `retentionStates`, `knowledgeGraph`, maupun `barRemedialAdded`.
  4. **Silent Field Drop pada Export/Import (`FACT` / MEDIUM):** `src/utils/exportImport.ts:352-442` (`parseImportedStudySetJson`) membangun ulang `StudySet` secara manual sehingga menjatuhkan field opsional `customSubjectLabel`.
- **`INFERENCE` — Masalah Struktural Terbesar:** TheaLearn sebenarnya memiliki **fondasi algoritmik dan domain engine yang sangat kuat** (zero circular dependency, domain engine deterministik murni, proteksi SSRF serius, atomic quota ledger, dan 264 unit/integration test). Namun, pertumbuhan fitur P0–P8 yang cepat telah memusatkan terlalu banyak tanggung jawab ke beberapa *God modules*: `src/services/coarenaService.ts` (8.727 baris), `src/App.tsx` (4.141 baris), `server.ts` (3.275 baris), `src/utils/knowledgeGraph.ts` (3.103 baris), `src/services/researchAgentService.ts` (2.684 baris), `src/types.ts` (2.401 baris), dan komponen UI raksasa (`ApiKeyManagerModal.tsx` 2.423 baris, `SmartStudyView.tsx` 2.346 baris, `ScientificGraphRenderer.tsx` 2.112 baris, `StudyGuideView.tsx` 1.812 baris).
- **`RECOMMENDATION` — Arah Arsitektur Terbaik:** **Pragmatic Modular Monolith** (bukan Micro-Frontend, bukan rewrite Angular, bukan Clean/Hexagonal enterprise berlebihan) yang dipisahkan secara bertahap dengan pola *incremental strangler* di dalam struktur `src/domains/`, `src/features/`, `src/shared/`, dan `server/` sambil **wajib menjaga kompatibilitas native TypeScript type-stripping Node v22.24.0** (ekstensi `.ts` eksplisit, tanpa `enum` atau *parameter properties*) pada setiap modul yang diimpor backend.
- **Keterbatasan Utama Audit:** `.git/` tidak tersedia (tidak ada riwayat commit maupun rollback otomatis via Git di lingkungan ini), tidak dilakukan *interactive browser verification* (Playwright/screenshot) maupun uji HTTP langsung terhadap API provider AI eksternal, serta sebagian besar komponen UI sekunder dan domain engine di `src/utils/` diperiksa pada level metadata/import/ekspor (bukan pembacaan baris-demi-baris penuh). Detail jujur dicantumkan pada Bagian 3 dan *Audit Confidence and Coverage Statement*.

---

## 2. Audit Methodology

Audit ini dijalankan secara *read-only* terhadap workspace `/app/applet` (akar file tool `/`) dengan kombinasi teknik berikut:

1. **Inventarisasi File & Penghitungan Ukuran Eksak (`FACT`):** Penelusuran rekursif filesystem (Node ESM script) mengecualikan `node_modules/`, `dist/`, `.aistudio/`, `.git/`, dan `public/assets/aistudio/` untuk mendapatkan jumlah file, baris (LF), dan byte eksak.
2. **Analisis Grafik Dependensi Statis & Pola Kode (`FACT`):** Parsing impor statis & dinamis pada file TS/TSX/JS/JSX untuk deteksi dependensi melingkar (Tarjan SCC), *fan-in* / *fan-out*, *orphan module*, penggunaan `any` / `as any` / `@ts-ignore` / `catch` kosong / `console.*` / `fetch()` langsung di UI / `React.lazy` / `ErrorBoundary` / `window.open` / `eval` / `dangerouslySetInnerHTML`.
3. **Pembacaan Mendalam (*Deep Reading*) pada Jalur Kritis (`FACT`):**
   - Konfigurasi & CI: `package.json`, `tsconfig.json`, `vite.config.ts`, `.env.example`, `.gitignore`, `.github/workflows/ci.yml`, `metadata.json`, `index.html`, `src/main.tsx`, `src/index.css`, `walkthrough.md`, `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md`.
   - Backend: seluruh `server.ts` (3.275 baris) dan `server/quotaLedger.ts` (900 baris).
   - Persistensi & Utilitas Inti: seluruh `storage.ts`, `storageQuota.ts`, `schemaMigration.ts`, `exportImport.ts`, `nativeBinaryStore.ts`, `aiResponseValidator.ts`, `compression.ts`, `safeUrl.ts`, `safeMathParser.ts`, `apiResponse.ts`, `abort.ts`, `learningSync.ts`, `slotState.ts`, `src/constants/agentRoles.ts`.
   - Jendela Terarah (*Targeted Windows*): `src/App.tsx`, `src/types.ts`, `src/services/coarenaService.ts`, `src/services/researchAgentService.ts`, `src/utils/documentHierarchy.ts`, `src/utils/modelHealth.ts`, `src/utils/pipelineBenchmark.ts`, `src/utils/customRateLimiter.ts`, `src/utils/customProvider.ts`, `src/utils/geminiSmartRouter.ts`, `src/utils/knowledgeGraph.ts`, serta header/props/imports 6 komponen UI terbesar (`ApiKeyManagerModal.tsx`, `SmartStudyView.tsx`, `StudyGuideView.tsx`, `DeepResearchView.tsx`, `TestView.tsx`, `QuestionLearningContextDrawer.tsx`).
4. **Verifikasi Otomatis Non-Destruktif (`FACT`):** Menjalankan `node -v`, `npm -v`, `npm run lint`, `npm test`, `npm run build` (menghasilkan `dist/` yang berada dalam `.gitignore`), `bun audit`, dan uji impor langsung native Node v22.24.0 untuk modul shared backend.
5. **Triangulasi terhadap False Positive (`FACT`):** Setiap temuan regex (`eval`, `dangerouslySetInnerHTML`, dsb.) diverifikasi manual dengan membaca baris aktual sebelum dimasukkan sebagai temuan.

**Apa yang Tidak Dilakukan:**
- Tidak mengubah kode, konfigurasi, atau `docs/`.
- Tidak memanggil endpoint LLM eksternal (tidak ada API key yang dipasang/digunakan).
- Tidak menjalankan uji visual browser end-to-end (Playwright/screenshot) maupun uji beban memori/IDB 200 MB di browser nyata.
- Tidak mengklaim pembacaan baris-demi-baris atas seluruh 113.754 baris.

---

## 3. Repository Inventory

**Ringkasan Kuantitatif (`FACT`):**
- Total file terinventarisasi: **166 file** (163 teks + 3 biner; total **113.754 baris**, **5.491.067 byte**).
- Distribusi direktori: `(root)` 12, `.data/` 1, `.github/` 1, `docs/roadmap/` 5, `public/` 2, `server/` 1, `src/assets/` 1, `src/components/` 38, `src/constants/` 4, `src/data/` 1, `src/services/` 2, `src/` (entry/types/css) 3, `src/utils/` 62, `tests/` 32.
- Area dikecualikan dari daftar per-file: `node_modules/` (vendor), `dist/` (hasil build `.gitignore`), `.aistudio/` (metadata platform), `public/assets/aistudio/` (lampiran pengguna).

**Legenda Kategori:** `1` UI Component/View | `2` Backend/Server | `3` Service/AI/API | `4` Domain Engine/Utils/Data/Constants | `5` Types/Contracts | `6` Config/CI/Tooling | `7` Tests | `8` Docs/Assets/Runtime Data  
**Legenda Status Inspeksi:** `FI` = *Fully inspected* | `PI` = *Partially inspected* | `MI` = *Metadata/configuration inspected* | `EX` = *Generated/vendor/excluded* | `NI` = *Not inspected*

### 3.1 Root, Konfigurasi, CI, Docs, Aset, & Runtime Data (22 file)

| File Path | Baris | Byte | Kat | Status | Catatan |
|---|---:|---:|---:|---|---|
| `.data/gemini-quota-ledger.json` | 1 | 106 | 8 | MI | Data runtime lokal (`.gitignore`); izin file `-rw-r--r--`; isi tidak dicetak |
| `.env.example` | 2 | 29 | 6 | FI | Hanya template kosong `GEMINI_API_KEY=` dan `GROQ_API_KEY=` |
| `.github/workflows/ci.yml` | 21 | 380 | 6 | FI | Menjalankan `npm ci` padahal tidak ada `package-lock.json` |
| `.gitignore` | 10 | 86 | 6 | FI | Mengabaikan `dist/`, `.data/`, `.env*`, dll. |
| `DOKUMENTASI_SISTEM_PRD.md` | 408 | 55.059 | 8 | PI | Hanya header/30 baris awal dibaca |
| `bun.lock` | 1.246 | 142.801 | 6 | EX | Lockfile Bun (tidak dibaca penuh baris-per-baris; diperiksa keberadaannya vs CI) |
| `docs/roadmap/P2-P8_EXECUTION_PLAN.md` | 658 | 72.450 | 8 | MI | Hanya metadata ukuran & nama file |
| `docs/roadmap/P2-P8_PROGRESS.md` | 210 | 20.415 | 8 | MI | Hanya metadata ukuran & nama file |
| `docs/roadmap/P5-P7_REVISION_PLAN.md` | 232 | 30.969 | 8 | MI | Hanya metadata ukuran & nama file |
| `docs/roadmap/P5-P7_REVISION_REPORT.md` | 142 | 19.558 | 8 | MI | Hanya metadata ukuran & nama file |
| `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md` | 127 | 18.360 | 8 | FI | Baseline lama (usang dibanding kondisi repo aktual) |
| `favicon.ico` | BIN | 342.055 | 8 | MI | Duplikat ukuran identik dengan `public/favicon.ico` |
| `index.html` | 24 | 1.681 | 6 | FI | Entry HTML; `og:image` mengacu `/src/assets/images/...` |
| `metadata.json` | 6 | 394 | 6 | FI | Metadata AI Studio app |
| `package.json` | 51 | 1.326 | 6 | FI | Script, dependensi (beberapa dev pkg salah tempat di `dependencies`) |
| `public/favicon.ico` | BIN | 342.055 | 8 | MI | Duplikat biner ukuran identik dengan root `favicon.ico` |
| `public/favicon.svg` | 79 | 2.863 | 8 | MI | Aset SVG publik |
| `src/assets/images/thealearn_flow_logo_1797995026363.jpg` | BIN | 234.117 | 8 | MI | Disalin ke `dist/src/assets` oleh plugin `vite.config.ts` |
| `tsconfig.json` | 28 | 561 | 6 | FI | Belum `strict: true`, `types: ["vite/client"]` tanpa `"node"` |
| `vite.config.ts` | 45 | 1.511 | 6 | FI | Plugin `copy-unbundled-src-assets` & `DISABLE_HMR` |
| `walkthrough.md` | 59 | 8.467 | 8 | FI | Klaim mode file ledger `0600` berbeda dari aktual `-rw-r--r--` |
| `server.ts` | 3.275 | 118.546 | 2 | FI | Express backend monolitik (seluruh baris 1–3276 dibaca) |

### 3.2 Server Module (1 file) & Entry/Core `src/` (6 file)

| File Path | Baris | Byte | Kat | Status | Catatan |
|---|---:|---:|---:|---|---|
| `server/quotaLedger.ts` | 900 | 31.928 | 2 | FI | State machine quota ledger atomik `.tmp`+rename |
| `src/App.tsx` | 4.141 | 154.688 | 1 | PI | Dibaca lines 1–215, 350–585, 1735–1975 + grep seluruh hook/handler |
| `src/index.css` | 150 | 2.813 | 1 | FI | Tailwind v4 `@import "tailwindcss"` + theme tokens |
| `src/main.tsx` | 6 | 194 | 1 | FI | Mount React `StrictMode` tanpa `ErrorBoundary` |
| `src/types.ts` | 2.401 | 60.794 | 5 | PI | Dibaca lines 1310–1375, 2035–2401 + grep ekspor; 94 prod + 29 test fan-in |
| `src/services/coarenaService.ts` | 8.727 | 343.199 | 3 | PI | Dibaca lines 1–120, 850–960 + grep fungsi top-level & import (37 fan-out) |
| `src/services/researchAgentService.ts` | 2.684 | 99.688 | 3 | PI | Grep seluruh fungsi/import (`runDeepResearchMission` ~L1117–L2684) |

### 3.3 Komponen UI — `src/components/` (38 file)

| File Path | Baris | Byte | Kat | Status | Catatan |
|---|---:|---:|---:|---|---|
| `src/components/ActiveLearningDrawer.tsx` | 1.261 | 62.120 | 1 | MI | 26 `useState`, 7 `useMemo` |
| `src/components/ApiKeyManagerModal.tsx` | 2.423 | 114.138 | 1 | PI | Lines 1–120 dibaca; 21 `useState`, 2 `useEffect`, **3 `fetch()` langsung** |
| `src/components/Calculus3DVisualPanel.tsx` | 1.172 | 45.532 | 1 | MI | Grep: `container.innerHTML = ''` L181 (aman, pembersihan container) |
| `src/components/CalculusMiniLabModal.tsx` | 487 | 16.265 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/ChemistryMiniLabModal.tsx` | 283 | 10.764 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/ChemistryVisualPanel.tsx` | 1.033 | 38.416 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/CustomRateLimitsPanel.tsx` | 500 | 20.764 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/DeepResearchView.tsx` | 1.433 | 63.402 | 1 | PI | Lines 1–120 dibaca; 13 `useState`, 6 `useMemo`, 2 `useRef` |
| `src/components/DifficultySettingsModal.tsx` | 278 | 12.722 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/EnglishMiniLabModal.tsx` | 589 | 25.821 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/EnglishVisualPanel.tsx` | 586 | 24.863 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/ExcalidrawWhiteboardPanel.tsx` | 635 | 22.877 | 1 | MI | Menarik bundle besar `@excalidraw/excalidraw` |
| `src/components/FeynmanCoachPanel.tsx` | 452 | 16.250 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/FlashcardsView.tsx` | 584 | 25.078 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/GeminiSmartRoutingPanel.tsx` | 367 | 17.553 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/GlossaryText.tsx` | 26 | 510 | 1 | MI | Komponen kecil |
| `src/components/HomeView.tsx` | 546 | 24.260 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/InteractiveQuestionBody.tsx` | 1.367 | 56.590 | 1 | MI | 13 `useState`, 1 `useEffect` |
| `src/components/MasteryAnalyticsPanel.tsx` | 560 | 25.828 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/MaterialsView.tsx` | 795 | 36.433 | 1 | MI | 8 fan-out |
| `src/components/MatrixVisualPanel.tsx` | 657 | 26.392 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/MindMapView.tsx` | 811 | 36.779 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/MistakeNotebookView.tsx` | 582 | 25.949 | 1 | MI | 12 fan-out |
| `src/components/ProvideMaterialsModal.tsx` | 1.239 | 51.755 | 1 | MI | 14 `useState`, 2 `useRef`, **1 `fetch()` langsung** (L402), 2 `any`, 1 `as any` |
| `src/components/QuestionFlagModal.tsx` | 216 | 8.542 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/QuestionLearningContextDrawer.tsx` | 1.216 | 56.104 | 1 | PI | Lines 1–120 dibaca; 4 `useState`, 2 `useEffect`, 3 `useMemo` |
| `src/components/QuizNavigationPanel.tsx` | 422 | 16.834 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/ReasoningTraceDrawer.tsx` | 1.077 | 51.883 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/ResearchProseRenderer.tsx` | 509 | 16.985 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/RichStudyText.tsx` | 340 | 11.067 | 1 | MI | 14 prod fan-in; match `dangerouslySetInnerHTML` hanya komentar di L15 |
| `src/components/ScientificGraphRenderer.tsx` | 2.112 | 76.677 | 1 | MI | 8 `useState`, 5 `useEffect`, 9 `useMemo` |
| `src/components/SmartStudyView.tsx` | 2.346 | 106.931 | 1 | PI | Lines 1–120 dibaca; 17 `useState`, 1 `useEffect`, 3 `useMemo`, 26 fan-out |
| `src/components/SourceGroundingSplitDrawer.tsx` | 805 | 34.854 | 1 | MI | Dynamic import `pdfjs-dist`; 3 `any` |
| `src/components/StorageManagerModal.tsx` | 467 | 19.779 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/StudyGuideView.tsx` | 1.812 | 83.178 | 1 | PI | Lines 1–120 dibaca; 13 `useState`, 2 `useEffect`, 13 fan-out |
| `src/components/SubjectFocusSelector.tsx` | 269 | 10.217 | 1 | MI | Hanya metadata & fan-in/out |
| `src/components/TestView.tsx` | 1.327 | 55.398 | 1 | PI | Lines 1–120 dibaca; 12 `useState`, 4 `useEffect`, 2 `useMemo`, 21 fan-out |
| `src/components/TheaLearnLogo.tsx` | 97 | 3.478 | 1 | MI | Komponen kecil |

### 3.4 Constants (4 file) & Data (1 file)

| File Path | Baris | Byte | Kat | Status | Catatan |
|---|---:|---:|---:|---|---|
| `src/constants/agentRoles.ts` | 190 | 6.570 | 4 | FI | Duplikasi `DEFAULT_SLOT_MODEL_OVERRIDES` (juga ada di `storage.ts`) |
| `src/constants/misconceptions.ts` | 412 | 18.734 | 4 | MI | 5 prod fan-in |
| `src/constants/questionFlags.ts` | 89 | 3.702 | 4 | MI | 6 prod fan-in |
| `src/constants/variability.ts` | 186 | 8.085 | 4 | MI | 8 prod fan-in |
| `src/data/catalogSets.ts` | 712 | 32.635 | 4 | MI | Data seed default saat storage kosong |

### 3.5 Utilities & Domain Engines — `src/utils/` (62 file)

| File Path | Baris | Byte | Kat | Status | Catatan |
|---|---:|---:|---:|---|---|
| `src/utils/abort.ts` | 40 | 1.188 | 4 | FI | Helper AbortError; diimpor transitif oleh server |
| `src/utils/activeLearning.ts` | 1.688 | 62.698 | 4 | MI | Domain engine active learning P5 |
| `src/utils/adaptiveOrchestrator.ts` | 654 | 24.298 | 4 | MI | Domain engine adaptif P4 |
| `src/utils/aiActivityTracker.ts` | 278 | 7.726 | 4 | MI | Tracking aktivitas AI di UI |
| `src/utils/aiProvider.ts` | 402 | 13.737 | 3 | MI | Header, preset, deteksi provider |
| `src/utils/aiResponseValidator.ts` | 263 | 8.171 | 3 | FI | **ORPHAN: 0 prod importer** (hanya 1 test importer) |
| `src/utils/apiKeyParser.ts` | 237 | 7.674 | 3 | MI | Parser bulk API key |
| `src/utils/apiResponse.ts` | 76 | 1.885 | 3 | FI | Safe JSON response parser |
| `src/utils/artifactCache.ts` | 248 | 8.059 | 4 | MI | Bounded cache artefak |
| `src/utils/barProgress.ts` | 102 | 3.270 | 4 | MI | Kalkulasi progres XP bar |
| `src/utils/calculusEngine.ts` | 344 | 10.333 | 4 | MI | Engine kalkulus deterministik |
| `src/utils/chemistryEngine.ts` | 1.638 | 59.177 | 4 | MI | Engine kimia deterministik |
| `src/utils/clientFileExtractor.ts` | 218 | 6.895 | 3 | MI | Dynamic import `pdfjs-dist` & `mammoth`; 1 `fetch()` L169 |
| `src/utils/compression.ts` | 67 | 2.481 | 4 | FI | Kompresi/dekompresi gzip (`fflate`) |
| `src/utils/contentFingerprint.ts` | 315 | 10.600 | 4 | MI | Fingerprinting konten sumber |
| `src/utils/customProvider.ts` | 682 | 19.973 | 3 | PI | **Shared server/client**; impor eksplisit `.ts` |
| `src/utils/customRateLimiter.ts` | 735 | 23.406 | 3 | PI | **Shared server/client**; impor `.ts`; 7 prod fan-in |
| `src/utils/distractorEngineering.ts` | 662 | 25.079 | 4 | MI | Heuristik kualitas pengecoh soal |
| `src/utils/documentHierarchy.ts` | 618 | 20.494 | 4 | PI | Lines 1–120 dibaca; IDB `thealearn_hierarchy_store_v1` |
| `src/utils/englishEngine.ts` | 1.048 | 40.824 | 4 | MI | Engine bahasa Inggris deterministik |
| `src/utils/evidenceVerification.ts` | 520 | 19.000 | 4 | MI | Verifikasi bukti belajar |
| `src/utils/exportImport.ts` | 548 | 19.059 | 4 | FI | Bug: `customSubjectLabel` hilang saat import JSON |
| `src/utils/geminiQuotaTime.ts` | 248 | 8.889 | 3 | PI | **Shared server/client**; zero imports |
| `src/utils/geminiSmartRouter.ts` | 1.934 | 62.596 | 3 | PI | **Shared server/client**; impor `.ts`; 6 prod fan-in |
| `src/utils/importCleanup.ts` | 122 | 4.078 | 4 | MI | Pembersihan teks impor |
| `src/utils/jsonResilient.ts` | 389 | 10.782 | 3 | MI | Repair JSON output LLM |
| `src/utils/knowledgeArchitecture.ts` | 1.234 | 41.323 | 4 | MI | 12 prod fan-in; cakupan/arsitektur pengetahuan |
| `src/utils/knowledgeGraph.ts` | 3.103 | 114.392 | 4 | PI | Grep seluruh ekspor; 14 prod fan-in (monolit domain KG) |
| `src/utils/knowledgeGraphConsolidation.ts` | 628 | 23.046 | 4 | MI | Resolusi konflik & konsolidasi KG |
| `src/utils/knowledgeRetention.ts` | 533 | 18.278 | 4 | MI | SM-2 spaced repetition P6 |
| `src/utils/learnerProfile.ts` | 376 | 14.564 | 4 | MI | Profil pebelajar adaptif |
| `src/utils/learningDiagnosis.ts` | 666 | 24.314 | 4 | MI | Diagnosis kesalahan P3; 8 prod fan-in |
| `src/utils/learningEvidence.ts` | 1.167 | 40.457 | 4 | MI | Pencatatan & pruning bukti belajar P2–P7 |
| `src/utils/learningRecovery.ts` | 1.074 | 38.815 | 4 | MI | Navigasi pemulihan & fokus Study Guide P1 |
| `src/utils/learningSync.ts` | 64 | 2.162 | 4 | FI | Sinkronisasi status belajar ringan |
| `src/utils/localFallback.ts` | 1.294 | 52.365 | 4 | MI | Generator fallback lokal saat AI mati |
| `src/utils/masteryAnalytics.ts` | 674 | 24.729 | 4 | MI | Analitik penguasaan P7 |
| `src/utils/mathFormat.ts` | 2.258 | 76.786 | 4 | MI | Pemformatan LaTeX/KaTeX & sanitasi matematika besar |
| `src/utils/matrixEngine.ts` | 920 | 33.502 | 4 | MI | Engine matriks deterministik |
| `src/utils/modelHealth.ts` | 338 | 10.556 | 3 | PI | Lines 1–120 dibaca; cooldown slot/model |
| `src/utils/nativeBinaryStore.ts` | 862 | 27.224 | 4 | FI | IDB `thealearn_native_binaries_v1` + OPFS + FileHandle; 2 `any`, 2 `as any` |
| `src/utils/pdfVisionScanner.ts` | 418 | 14.288 | 3 | MI | Dynamic import `pdfjs-dist`; 3 `any` |
| `src/utils/pipelineBenchmark.ts` | 788 | 25.394 | 4 | PI | Lines 1–80 dibaca; **test-only harness** (0 prod importer, 2 test importer) |
| `src/utils/productionMetrics.ts` | 236 | 7.586 | 4 | MI | Metrik produksi internal |
| `src/utils/questionAudit.ts` | 1.646 | 54.832 | 4 | MI | Audit soal deterministik; 8 prod fan-in |
| `src/utils/questionDedupe.ts` | 68 | 2.300 | 4 | MI | Deduplikasi soal |
| `src/utils/questionHelpers.ts` | 737 | 23.648 | 4 | MI | 14 prod fan-in; penilaian & normalisasi jawaban |
| `src/utils/questionLayoutLinter.ts` | 407 | 13.822 | 4 | MI | Linter layout soal |
| `src/utils/questionReconciliation.ts` | 686 | 24.698 | 4 | MI | Rekonsiliasi status/riwayat soal P0 |
| `src/utils/safeMathParser.ts` | 347 | 9.059 | 4 | FI | Parser ekspresi matematika aman (tanpa `eval`/`Function`) |
| `src/utils/safeUrl.ts` | 185 | 6.988 | 4 | FI | **Shared server/client**; sanitasi URL & skema; zero imports |
| `src/utils/schemaMigration.ts` | 516 | 18.239 | 4 | FI | Migrasi skema StudySet P0–P8; duplikasi `VALID_SUBJECT_FOCUSES` |
| `src/utils/slotState.ts` | 97 | 2.823 | 3 | FI | Tipe & mutator state slot API |
| `src/utils/sourceGrounding.ts` | 288 | 10.673 | 4 | MI | Pencocokan grounding ke sumber materi |
| `src/utils/sourceSegmentation.ts` | 652 | 23.871 | 4 | MI | Segmentasi adaptif sumber teks |
| `src/utils/storage.ts` | 733 | 23.691 | 4 | FI | Bug kritis `initAppStorage` fallback IDB error; duplikasi konstanta |
| `src/utils/storageQuota.ts` | 204 | 5.742 | 4 | FI | Estimasi & monitoring kuota penyimpanan |
| `src/utils/studyFoundationGate.ts` | 151 | 4.886 | 4 | MI | Gate prasyarat sebelum kuis/ujian |
| `src/utils/studyGuideAudit.ts` | 1.169 | 43.222 | 4 | MI | Audit deterministik Study Guide |
| `src/utils/substanceFilter.ts` | 543 | 30.517 | 4 | MI | Filter substansi & kualitas materi |
| `src/utils/topicSearchGrounding.ts` | 180 | 5.538 | 4 | MI | Pencarian topik grounding |
| `src/utils/unifiedQualityEvaluator.ts` | 1.394 | 51.542 | 4 | MI | Evaluator & targeted repair kualitas artefak v3 |

### 3.6 Test Suites — `tests/` (32 file, seluruhnya `EX`/dijalankan via `npm test`, status baca: `MI`)

> Seluruh 32 file dieksekusi nyata melalui `npm test` (`264/264 pass`), namun kode internal masing-masing file test tidak dibaca baris-per-baris.

| File Path | Baris | Byte | Kat | Status |
|---|---:|---:|---:|---|
| `tests/adaptiveZeroWaitPipeline.test.ts` | 623 | 21.894 | 7 | MI |
| `tests/aiActivityAndReasoning.test.ts` | 229 | 7.725 | 7 | MI |
| `tests/aiProviderFailover.test.ts` | 502 | 20.887 | 7 | MI |
| `tests/architectureResilience.test.ts` | 806 | 27.068 | 7 | MI |
| `tests/benchmarkOrchestration.test.ts` | 67 | 3.172 | 7 | MI |
| `tests/calculusEngine.test.ts` | 173 | 7.182 | 7 | MI |
| `tests/customRateLimiter.test.ts` | 403 | 13.916 | 7 | MI |
| `tests/geminiQuotaV2.test.ts` | 303 | 12.306 | 7 | MI |
| `tests/geminiSmartRouter.test.ts` | 352 | 13.260 | 7 | MI |
| `tests/katexGate.test.ts` | 122 | 6.244 | 7 | MI |
| `tests/knowledgeGraphArchitecture.test.ts` | 1.568 | 53.984 | 7 | MI |
| `tests/matrixEngine.test.ts` | 380 | 13.579 | 7 | MI |
| `tests/modelHealth.test.ts` | 70 | 2.036 | 7 | MI |
| `tests/orchestrationV2.test.ts` | 309 | 11.314 | 7 | MI |
| `tests/orchestrationV3.test.ts` | 305 | 11.853 | 7 | MI |
| `tests/p0IntegrityAndReconciliation.test.ts` | 845 | 34.914 | 7 | MI |
| `tests/p1LearningRecovery.test.ts` | 1.044 | 40.801 | 7 | MI |
| `tests/p2KnowledgeArchitecture.test.ts` | 396 | 16.285 | 7 | MI |
| `tests/p3LearningDiagnosis.test.ts` | 308 | 11.453 | 7 | MI |
| `tests/p4AdaptiveOrchestrator.test.ts` | 189 | 6.974 | 7 | MI |
| `tests/p5ActiveLearning.test.ts` | 399 | 14.981 | 7 | MI |
| `tests/p5P7EvidenceIntegrity.test.ts` | 924 | 38.059 | 7 | MI |
| `tests/p6KnowledgeRetention.test.ts` | 153 | 6.086 | 7 | MI |
| `tests/p7MasteryAnalytics.test.ts` | 119 | 6.213 | 7 | MI |
| `tests/p8ReliabilityAndMigration.test.ts` | 801 | 27.073 | 7 | MI |
| `tests/questionAuditPipeline.test.ts` | 577 | 22.004 | 7 | MI |
| `tests/smartStudyNav.test.ts` | 223 | 7.874 | 7 | MI |
| `tests/storageAndHierarchy.test.ts` | 169 | 6.024 | 7 | MI |
| `tests/studyFoundationGate.test.ts` | 199 | 5.994 | 7 | MI |
| `tests/studyGuideAuditCouncil.test.ts` | 353 | 16.110 | 7 | MI |
| `tests/substanceFilter.test.ts` | 385 | 16.242 | 7 | MI |
| `tests/v31Correctness.test.ts` | 843 | 29.509 | 7 | MI |

---

## 4. Current Architecture Assessment

**`FACT` — Pola Arsitektur Aktual:** Monolit berlapis datar (*flat-layered monolith*) dengan **1 SPA React 19** (tanpa router berbasis URL, navigasi tab/state di `App.tsx`) dan **1 backend Express** (`server.ts`) yang juga bertindak sebagai proxy AI multi-provider, SSRF-guarded web/research fetcher, dan host static/Vite dev middleware. Tidak ada database server; seluruh data belajar pengguna disimpan di browser (3 IndexedDB + OPFS + FileSystemHandle + 15 key `localStorage`), sementara backend hanya menyimpan `.data/gemini-quota-ledger.json`.

**Kelebihan yang Sudah Terbukti (`FACT`):**
- **Nol dependensi melingkar statis** (Tarjan SCC > 1 = `[]`).
- **Domain engine murni** (kimia, kalkulus, matriks, bahasa Inggris, SM-2, diagnosis, mastery, audit soal) terpisah dari React dan mudah diuji dengan `tsx --test` (**264/264 lulus**).
- **Lapisan keamanan jaringan yang matang di backend**: header keamanan dasar, rate limiter in-memory, `assertPublicHttpUrl` + `isPrivateIpAddress`, proteksi redirect, dan redaksi secret.
- **Kompatibilitas native TS stripping Node v22.24.0**: `server.ts` berjalan langsung dengan `node server.ts` tanpa transpile step terpisah.

**Kelemahan Struktural Utama (`FACT` / `INFERENCE`):**
- **Tidak ada batas modul domain yang tegas:** `src/utils/` menampung 62 file campuran (utilitas umum, engine matematika/kimia/Inggris, persistensi IDB/OPFS, adaptor AI, validator, hingga benchmark test).
- **Konsentrasi state ekstrem di `App.tsx` (4.141 baris, 43 fan-out):** Menyatukan state shell, sinkronisasi 11 `useEffect` persistensi, manajemen slot API, orkestrasi generasi AI, grading/XP, recovery P1, diagnosis P3, dan Deep Research.
- **Kebocoran batas UI ↔ Backend:** `ApiKeyManagerModal.tsx` (3 `fetch()`) dan `ProvideMaterialsModal.tsx` (1 `fetch()`) memanggil endpoint `/api/*` langsung alih-alih lewat lapisan klien service.
- **Kopling silang runtime Browser ↔ Server tanpa folder `shared/`:** `server.ts` dan `server/quotaLedger.ts` mengimpor langsung file di dalam `src/utils/` (`customProvider.ts`, `customRateLimiter.ts`, `geminiSmartRouter.ts`, `geminiQuotaTime.ts`, `safeUrl.ts`, `abort.ts`) dan `src/types.ts`. Refactoring ekstensi impor atau `enum` di `src/utils/` berisiko langsung mematahkan `npm start`!

```mermaid
flowchart TB
  subgraph Browser["Browser (React 19 SPA — Bundle Utama 4,4 MB, Tanpa Lazy/ErrorBoundary)"]
    Main["src/main.tsx"] --> App["src/App.tsx (4.141 L, 43 fan-out)<br/>Shell + Persistensi + AI Orkestrasi + Grading/XP + Modal"]
    App --> Views["38 Komponen UI (src/components/)<br/>SmartStudyView (2.346 L), ApiKeyManagerModal (2.423 L),<br/>StudyGuideView (1.812 L), DeepResearchView (1.433 L), TestView (1.327 L), dll."]
    Views -->|"10 direct fetch() (4 di UI!)"| API
    App --> Coarena["src/services/coarenaService.ts<br/>(8.727 L, 37 fan-out)"]
    Views --> Research["src/services/researchAgentService.ts<br/>(2.684 L)"]
    Coarena --> Utils["src/utils/ (62 file campuran:<br/>Domain Engines + AI Routing + Storage + Helpers)"]
    Research --> Utils
    Views --> Utils
    App --> Utils
    Types["src/types.ts (2.401 L)<br/>94 prod + 29 test fan-in"]
    Utils -.-> Types
    Views -.-> Types
    Coarena -.-> Types
    Research -.-> Types
    Utils --> LocalStore[("3x IndexedDB + OPFS + FileHandle<br/>+ 15 localStorage keys (termasuk plaintext API key)")]
  end

  subgraph Server["Node v22.24.0 + Express (server.ts — 3.275 L)"]
    API["/api/ai/*, /api/gemini/quota/*,<br/>/api/extract/*, /api/research/*, /api/coarena/feedback"]
    API --> Ledger["server/quotaLedger.ts (900 L)<br/>Atomic .tmp+rename"]
    Ledger --> LedgerDisk[(".data/gemini-quota-ledger.json")]
    API -.->|"Impor langsung lintas folder<br/>(wajib ekstensi .ts!)"| SharedUtils["src/utils/{customProvider,customRateLimiter,<br/>geminiSmartRouter,geminiQuotaTime,safeUrl,abort}.ts"]
    API --> Providers["Upstream Eksternal:<br/>Gemini / Groq / Anthropic / OpenAI-Compatible<br/>Wikipedia / arXiv / OpenAlex / Web / YouTube"]
  end

  Coarena --> API
  Research --> API
```

---

## 5. Module-by-Module Analysis

| Modul | Ukuran | Peran Utama | Kekuatan | Masalah & Risiko Utama |
|---|---:|---|---|---|
| `src/services/coarenaService.ts` | 8.727 L | Satu pintu seluruh panggilan AI (failover 6 slot, SSE, JSON repair, generasi soal/study guide/flashcards/KG/tutor/OCR/Feynman) | Concurrency permit, rotasi slot, integrasi quota ledger | **`FACT`:** God module terbesar; `callCoarenaWithFailover` ~1.343 baris (L851–2194); 37 fan-out; mencampur transport HTTP, slot failover, prompt engineering, dan orkestrasi bisnis. **`RISK`:** Setiap perubahan prompt berisiko mengganggu mekanisme failover/streaming. |
| `src/App.tsx` | 4.141 L | Root state container, sinkronisasi storage, handler kuis/XP/ujian/materi/riset/modal | Semua alur tersambung tanpa dependency cycle | **`FACT`:** ~55+ `useState`, 16 `useRef`, 20+ `useEffect` (11 khusus persistensi), 43 fan-out. **`FACT`:** Bug abort owner & rekonsiliasi AI rewrite di L1926–1969. **`RISK`:** Re-render luas & regresi lintas fitur. |
| `server.ts` | 3.275 L | Express bootstrap, security headers, rate limit, SSRF guard, 5 search channel, extractor file/YouTube, proxy AI & quota API | Validasi IP privat komprehensif, redaksi secret, `memoryStorage` aman | **`FACT`:** Monolit 1 file tanpa route/service split; 3 cabang `await upstream.text()` tanpa `readTextWithLimit`; scraping HTML/XML berbasis regex pada search channel; `POST /api/ai/models` mempercayai `x-project-id` klien. |
| `src/utils/knowledgeGraph.ts` | 3.103 L | Skema kanonis KG, `ConceptIdentityRegistry`, validasi integritas, konversi MindMap, mastery update, binding Study Guide, migrasi | Deterministik, kaya test (`knowledgeGraphArchitecture.test.ts` 1.568 L) | **`FACT`:** 14 prod fan-in dalam satu file 3.103 L. **`INFERENCE`:** Perlu dipecah berdasarkan sub-tanggung jawab (registry, validator, traversal, mappers). |
| `src/services/researchAgentService.ts` | 2.684 L | Orkestrasi Deep Research multi-agen & fetch URL | Mendukung multi-channel & heterogeneous roster | **`FACT`:** `runDeepResearchMission` ~1.568 baris dalam satu fungsi (L1117–2684). |
| `src/components/ApiKeyManagerModal.tsx` | 2.423 L | Manajemen 6 slot API key, provider preset, smart routing Gemini, custom rate limits | Fitur sangat lengkap dan teruji untuk BYOK | **`FACT`:** 21 `useState`, 3 `fetch()` langsung ke `/api/*`, logika validasi & UI menyatu. |
| `src/types.ts` | 2.401 L | Barrel tunggal seluruh tipe aplikasi (UI, AI, KG, Math/Chem/Eng/Matrix, Research, P2–P9) | Satu sumber referensi tipe | **`FACT`:** 94 prod + 29 test fan-in; perubahan kecil memicu *blast radius* re-typecheck hampir seluruh repo. |
| `src/components/SmartStudyView.tsx` | 2.346 L | Ruang belajar aktif, kuis, tutor, lab mini, navigasi, rating/flag | Integrasi kaya ke visual panel & active learning | **`FACT`:** 17 `useState`, 26 fan-out; mencampur presentasi, orkestrasi tutor, dan status lokal drawer/lab. |
| `src/utils/mathFormat.ts` | 2.258 L | Normalisasi, parsing, dan pemformatan LaTeX/KaTeX | Komprehensif untuk konten STEM | **`INFERENCE`:** Ukuran besar rawan duplikasi aturan regex dan sulit diaudit tanpa pembagian sub-modul. |
| `src/components/ScientificGraphRenderer.tsx` | 2.112 L | Renderer grafik ilmiah 2D/Cartesian/fungsi | Visualisasi edukatif kaya | **`FACT`:** 8 `useState`, 5 `useEffect`, 9 `useMemo` dalam satu komponen. |
| `src/utils/geminiSmartRouter.ts` | 1.934 L | Kebijakan kuota, pemilihan model Gemini, pelacakan kapabilitas & trace | **Shared server/client**, diuji baik | **`RISK`:** Mengimpor langsung dengan `.ts` dari `src/utils/`; rawan rusak saat refactor jika batas `shared/` tidak tegas. |
| `src/components/StudyGuideView.tsx` | 1.812 L | Tampilan Study Guide, MindMap, preset grafik/3D, Feynman coach | Preset edukatif lengkap | **`FACT`:** 13 `useState`, 13 fan-out, konstanta `PRESET_GRAPHS` besar di dalam file view. |
| `src/utils/storage.ts` & `schemaMigration.ts` & `exportImport.ts` | 733 / 516 / 548 L | Persistensi IDB+localStorage, migrasi skema StudySet, ekspor/impor JSON & ZIP | Kompresi `fflate`, proteksi zip-slip (`isSafeZipEntryPath`) | **`FACT`:** Bug IDB error fallback (`storage.ts:235-253`), tanpa `tx.onabort`, un-debounced write, drop `customSubjectLabel` (`exportImport.ts`), duplikasi `VALID_SUBJECT_FOCUSES` & `DEFAULT_SLOT_MODEL_OVERRIDES`, `JSON.stringify` penuh pada setiap load (`schemaMigration.ts:209-210`). |
| `server/quotaLedger.ts` | 900 L | Buku besar kuota Gemini server-side (lease `reserved/dispatched/settled/released/uncertain`) | Atomic write `.tmp` + rename, redaksi secret | **`FACT`:** Impor lintas ke `../src/utils/geminiQuotaTime.ts` dan `../src/utils/geminiSmartRouter.ts`. Perizinan file runtime saat ini `-rw-r--r--` (bukan `0600`). |
| `src/utils/aiResponseValidator.ts` | 263 L | Validasi payload AI + `createVersionedRequestGuard()` | Ditulis rapi & ada unit test | **`FACT`:** **Orphan module — 0 importer produksi.** |
| `src/utils/pipelineBenchmark.ts` | 788 L | Benchmark orkestrasi `v2_baseline` / `batch_first` / `adaptive_hybrid_v3` | Berguna untuk evaluasi performa | **`FACT`:** **Test-only** (2 test importer, 0 prod importer); seharusnya dipindahkan ke `tests/benchmarks/` atau `scripts/`. |
| Domain Engines (`chemistryEngine`, `matrixEngine`, `calculusEngine`, `englishEngine`, `activeLearning`, `questionAudit`, `unifiedQualityEvaluator`, dll.) | 344–1.688 L | Logika deterministik & heuristik inti belajar | Pure TS, tanpa dependensi React, cocok untuk unit test | **`INFERENCE`:** Kualitas arsitektur baik namun terserak bersama utilitas infrastruktur di `src/utils/`. |

---

## 6. Technical Debt Register

| ID | Lokasi (Path:Line / Symbol) | Jenis & Bukti | Dampak & Risiko | Severity | Effort | Benefit | Conf. | Rekomendasi |
|---|---|---|---|---|---|---|---|---|
| **TD-01** | `src/utils/storage.ts:235-253` (`initAppStorage`), `L121-147` (`writeCompressedIdbNow`), `L461-467` (`saveStudySets`) | **`FACT`:** IDB `status === 'error'` jatuh ke `CATALOG_STUDY_SETS`; tanpa `tx.onabort`; write fire-and-forget tanpa debounce | **Kehilangan data pengguna permanen** pada mutasi berikutnya setelah kegagalan baca IDB | **CRITICAL** | S–M | Sangat Tinggi | High | Tambahkan flag `idbReadFailed` (read-only/recovery banner, blokir overwrite otomatis), tangani `tx.onabort`, tambahkan antrean/debounce write berurutan |
| **TD-02** | `.github/workflows/ci.yml:18` vs root (`bun.lock`, tanpa `package-lock.json`) | **`FACT`:** CI menjalankan `npm ci` tanpa `package-lock.json` | Pipeline CI **pasti gagal** di runner bersih | **HIGH** | XS | Tinggi | High | Selaraskan package manager (tambahkan `package-lock.json` atau ganti workflow ke Bun secara konsisten) |
| **TD-03** | `src/App.tsx:1926-1969` (`handleAnswerQuestion` AI rewrite refinement) | **`FACT`:** `controller` tidak masuk `abortSetOwnerRef`; flip `false->true` tidak merekonsiliasi P2–P7 evidence/diagnosis/mastery/retention/KG/`barRemedialAdded` | Abort salah sasaran lintas StudySet & inkonsistensi metrik penguasaan | **HIGH** | S–M | Tinggi | High | Daftarkan `abortSetOwnerRef.current.set(controller, targetSetId)` & jalankan helper rekonsiliasi kanonis bersama |
| **TD-04** | `src/services/coarenaService.ts` (8.727 L, `callCoarenaWithFailover` L851–2194) | **`FACT`:** God module 37 fan-out mencampur transport, failover, SSE, JSON repair, dan seluruh prompt fitur | Perubahan kecil memicu regresi luas & sangat sulit ditinjau | **HIGH** | L | Sangat Tinggi | High | Pecah bertahap per concern (transport/failover, SSE, JSON repair, prompt/feature builders) di bawah `src/services/ai/` atau `src/domains/ai/` |
| **TD-05** | `src/App.tsx` (4.141 L, 43 fan-out, 11 persistence `useEffect`) | **`FACT`:** Root orchestrator raksasa; `saveApiKeySlots` & `saveAvailableModels` jalan tanpa syarat saat mount | Re-render luas, kompleksitas state ekstrem, risiko race condition | **HIGH** | L | Sangat Tinggi | High | Ekstrak custom hooks per domain (`useStudySets`, `useApiSlots`, `useQuizFlow`, `useDeepResearch`, `useModals`) |
| **TD-06** | `server.ts` (3.275 L) + impor langsung ke `src/utils/*.ts` | **`FACT`:** Backend monolitik; 3 cabang `await upstream.text()` tanpa `readTextWithLimit`; scraping regex | Sulit dirawat; risiko OOM dari respons upstream besar; refactor `src/utils/` bisa mematahkan `npm start` | **HIGH** | M–L | Tinggi | High | Pindahkan modul bersama ke `shared/` (aturan Node `.ts` stripping!), pecah `server.ts` ke `server/routes/*` & `server/services/*`, pasang `readTextWithLimit` di semua branch |
| **TD-07** | `src/utils/exportImport.ts:352-442` (`parseImportedStudySetJson`) & `L254-269` (`importStudySetZip`) | **`FACT`:** Drops `customSubjectLabel`; `unzipSync` sinkron di main thread (batas 250 MB via header `originalSize` yang bisa 0/spoof) | Kehilangan label subjek kustom saat ekspor/impor; freeze UI / risiko zip bomb pada file besar | **MEDIUM** | S–M | Sedang–Tinggi | High | Pertahankan `customSubjectLabel` (+ round-trip test); validasi ukuran aktual pasca-dekompresi / batas chunk streaming |
| **TD-08** | `src/main.tsx`, `src/App.tsx`, bundel `dist/assets/index-DdtOmZlS.js` (**4,4 MB**) | **`FACT`:** 0 `React.lazy`/`Suspense`, 0 `ErrorBoundary` | Satu error render menjatuhkan seluruh aplikasi; waktu muat awal berat (1,26 MB gzip) | **MEDIUM** | S–M | Tinggi | High | Tambah `ErrorBoundary` global + per-panel (Excalidraw/3D/PDF), lazy-load view berat (`DeepResearchView`, `ExcalidrawWhiteboardPanel`, `Calculus3DVisualPanel`, `pdfjs`) |
| **TD-09** | `src/constants/agentRoles.ts:24-31` & `storage.ts:714-721`; `storage.ts:364-375`, `schemaMigration.ts:25-36`, `exportImport.ts:362-374` | **`FACT`:** Duplikasi `DEFAULT_SLOT_MODEL_OVERRIDES` (2 file) dan `VALID_SUBJECT_FOCUSES` (3 file) | Drift nilai default/validasi antar jalur load, migrasi, dan impor | **MEDIUM** | XS | Sedang | High | Satukan ke Single Source of Truth di `src/constants/` / `shared/` |
| **TD-10** | `src/utils/aiResponseValidator.ts` (263 L) & `src/utils/pipelineBenchmark.ts` (788 L) | **`FACT`:** 0 importer produksi | Kode mati/test-only tercampur di `src/utils/`; kesan palsu bahwa validasi P8 aktif di runtime | **MEDIUM** | S | Sedang | High | Audit apakah `aiResponseValidator` harus dipasang di pipeline AI atau diarsipkan; pindahkan `pipelineBenchmark.ts` ke `tests/benchmarks/` |
| **TD-11** | `tsconfig.json`, `package.json`, `bun audit` | **`FACT`:** Tanpa `strict: true`, tanpa `"node"` di `types`; dev pkg di `dependencies`; `autoprefixer`/`esbuild` tanpa impor langsung; 13 advisory (`ws`, `lodash-es`, `nanoid`, `katex`) | Bug nullability tidak tertangkap `tsc`; risiko transitive vuln & ukuran install | **MEDIUM** | M | Sedang–Tinggi | High | Bersihkan penempatan `devDependencies`, naikkan strictness bertahap (`strictNullChecks` dulu), audit & upgrade `@google/genai` dan `@excalidraw/excalidraw` |
| **TD-12** | `src/types.ts` (2.401 L), `src/utils/knowledgeGraph.ts` (3.103 L), `src/services/researchAgentService.ts` (2.684 L) | **`FACT`:** File monolit dengan fan-in ekstrem (`types.ts`: 94 prod + 29 test) | Blast radius besar & waktu pemahaman tinggi | **MEDIUM** | L | Tinggi | High | Pecah tipe per domain dengan re-export barrel `src/types.ts` agar backward-compatible; pecah KG dan `runDeepResearchMission` ke sub-modul |
| **TD-13** | `src/components/{ApiKeyManagerModal,SmartStudyView,StudyGuideView,DeepResearchView,TestView,ScientificGraphRenderer,ActiveLearningDrawer,InteractiveQuestionBody,ProvideMaterialsModal,QuestionLearningContextDrawer}.tsx` | **`FACT`:** 10 komponen > 1.200 baris; 4 panggilan `fetch()` langsung di UI (`ApiKeyManagerModal` 3, `ProvideMaterialsModal` 1) | Sulit diuji terisolasi & mencampur UI dengan HTTP transport | **MEDIUM** | M–L | Tinggi | High | Ekstrak `fetch()` ke service API client; pecah komponen > 1.200 L berdasarkan tab/panel/hook lokal |
| **TD-14** | `src/utils/schemaMigration.ts:209-210` & `src/utils/storage.ts` (save full array) | **`FACT`:** `JSON.stringify` penuh `KnowledgeGraphData` setiap load; re-gzip seluruh `StudySet[]` tiap perubahan | Potensi jank/GC tinggi seiring bertambahnya koleksi materi & riwayat belajar | **LOW–MED** | M | Sedang | Medium | Gunakan hash/versi/dirty-flag & debounce; simpan per-StudySet bila koleksi membesar |
| **TD-15** | Tidak ada `.git/` di workspace | **`FACT`:** `ls -la .git` → tidak ada | Tidak ada *version control* lokal untuk rollback atomik antar fase refactor | **HIGH (Process)** | XS | Sangat Tinggi | High | Inisialisasi Git/backup snapshot terverifikasi sebelum memulai refactoring kode apa pun |
| **TD-16** | `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md` & `walkthrough.md` | **`FACT`:** Angka file/test/baris & klaim mode file ledger `0600` tidak sinkron dengan kondisi aktual (`-rw-r--r--`) | Pengambilan keputusan berdasarkan dokumen basi | **LOW** | XS | Sedang | High | Perbarui atau tandai dokumen lama sebagai *historical snapshot* saat Fase 0 |

---

## 7. Data and Persistence Integrity

**Topologi Persistensi Aktual (`FACT`):**
1. **3 Database IndexedDB Terpisah:**
   - `thealearn_compressed_store_v1` (`src/utils/storage.ts` — StudySets, ExamHistory, FeedbackLogs, ResearchProjects dalam bentuk terkompresi gzip `fflate`)
   - `thealearn_native_binaries_v1` (`src/utils/nativeBinaryStore.ts` — blob biner/dokumen asli)
   - `thealearn_hierarchy_store_v1` (`src/utils/documentHierarchy.ts` — hierarki dokumen)
2. **OPFS & FileSystemFileHandle:** direktori `thealearn_blobs` dan tautan file eksternal (di `nativeBinaryStore.ts`).
3. **15 Key `localStorage`:**
   - `thealearn_study_sets_v1` (fallback legacy / cache < 800 KB)
   - `thealearn_active_set_id_v1`
   - `thealearn_coarena_slots_v1` (**plaintext API keys!**)
   - `thealearn_coarena_active_slot_v1`
   - `thealearn_coarena_model_v1`
   - `thealearn_coarena_models_cache_v1`
   - `thealearn_ui_lang_v1`
   - `thealearn_feedback_logs_v1`
   - `thealearn_exam_history_v1`
   - `thealearn_research_projects_v1`
   - `thealearn_slot_model_overrides_v1`
   - `thealearn_gemini_quota_v1`
   - `thealearn_gemini_capabilities_v1`
   - `thealearn_custom_rate_daily_v1`
   - `thealearn_model_health_v1`
4. **Disk Backend:** `.data/gemini-quota-ledger.json` (106 byte saat diaudit, `-rw-r--r--`, `.gitignore`).

**Evaluasi Integritas (`FACT` & `RISK`):**
- **`RISK` — Kritis (Data Loss on IDB Read Error):** Pada `src/utils/storage.ts:235-253`, meski migrasi awal tidak menulis ke IDB ketika `idbSetsRes.status !== 'missing'`, `cachedStudySets` tetap diisi `[...CATALOG_STUDY_SETS]`. Begitu pengguna membuat perubahan apa pun, `saveStudySets()` menimpa seluruh `KEYS.STUDY_SETS` di IDB dengan katalog default.
- **`RISK` — Transaksi IDB & Write Ordering:** `writeCompressedIdbNow` (`storage.ts:121-147`) tidak memasang handler `tx.onabort` dan `saveStudySets` dijalankan *fire-and-forget* tanpa debounce/serialisasi write — dua perubahan cepat bisa menulis secara *out-of-order*.
- **`FACT` — Export/Import Gap:** `parseImportedStudySetJson` (`exportImport.ts:352-442`) mempertahankan seluruh field P2–P8 (`learningEvidence`, `prunedEvidenceSummary`, `diagnoses`, `activeLearningSessions`, `retentionStates`, `masteryRecords`, `masteryHistory`, `learnerGoals`, `interventionHistory`), **tetapi menjatuhkan `customSubjectLabel`** (`src/types.ts:1336`). Impor selalu menghasilkan ID baru (`set-${Date.now()}-...`), sehingga re-import membuat duplikat alih-alih menawarkan opsi merge/replace.
- **`RISK` — Import ZIP Size & Main Thread:** `importStudySetZip` (`exportImport.ts:254-269`) memakai `fflate.unzipSync` secara sinkron di main thread dan mengandalkan `info.originalSize` dari header ZIP (bisa bernilai 0 atau dimodifikasi pada entry streaming).
- **`RECOMMENDATION`:** Jangan menggabungkan paksa 3 database IndexedDB sekaligus pada awal refactor (risiko migrasi tinggi!). Pertahankan nama DB & 15 key `localStorage` persis sama, tutup bug error-fallback + `tx.onabort` + `customSubjectLabel` terlebih dahulu, lalu rapikan lapisan akses lewat repository tipis (`StudySetStorageAdapter`, `PreferencesStore`).

---

## 8. AI and Backend Architecture

**Alur Backend Aktual (`FACT`):**
- Endpoint utama `server.ts`: health probes, 7 route `/api/gemini/quota/*`, `/api/ai/models`, `/api/ai/chat`, `/api/ai/chat/stream`, `/api/coarena/feedback`, `/api/extract/file`, `/api/extract/youtube`, `/api/research/fetch-url`, `/api/research/search`, serta Vite dev middleware / static serving `dist/`.
- `server/quotaLedger.ts` mengimplementasikan state machine lease (`reserved`, `dispatched`, `released`, `uncertain`, `settled`) dengan penulisan atomik `.tmp` + rename — ini **pola keandalan yang baik** dan harus dipertahankan.
- Bug `sk-` silent fallback ke DeepSeek yang mungkin ada di versi lampau **telah diperbaiki** pada `resolveUpstreamConfig` (`shouldReportUrlError = !syntax.ok && (hasExplicitBaseUrl || headerProviderRaw === 'custom')`).
- **Kelemahan Backend (`FACT`):**
  1. Duplikasi logika retry/error/stream parser untuk Gemini, Anthropic, dan OpenAI/Groq/Coarena di `/api/ai/chat/stream`.
  2. Tiga cabang pembacaan respons upstream (`server.ts` `/api/ai/chat/stream` cabang Anthropic JSON ~L2522, OpenAI JSON fallback ~L2711, dan `/api/coarena/feedback` ~L2831) memanggil `await upstream.text()` **tanpa `readTextWithLimit`**.
  3. Pencarian web/YouTube (`server.ts` ~L1147, L1215, L1269, L1312) bergantung pada regex scraping HTML/XML yang rapuh terhadap perubahan markup pihak ketiga.
  4. `POST /api/ai/models` mempercayai header `x-project-id` dari klien saat memperbarui capability cache.
  5. `server.ts` dan `server/quotaLedger.ts` berjalan di Node v22.24.0 native type stripping melalui impor langsung `.ts` ke `src/utils/` (`customProvider.ts`, `customRateLimiter.ts`, `geminiSmartRouter.ts`, `geminiQuotaTime.ts`, `safeUrl.ts`, `abort.ts`).
- **Kelemahan Frontend AI (`FACT`):**
  - `coarenaService.ts` (8.727 L) menggabungkan *infrastructure layer* (permit, slot failover, SSE, ledger client, JSON repair) dan *application/prompt layer* (semua fitur pembelajaran).
  - `researchAgentService.ts` (2.684 L) memusatkan seluruh misi riset dalam satu fungsi ~1.568 L.
  - `aiResponseValidator.ts` (263 L) **tidak pernah dipanggil di jalur produksi**, hanya diuji di unit test.
- **`RECOMMENDATION`:** Pisahkan **AI Transport & Resilience Layer** (`slots`, `failover`, `sse`, `rateLimit`, `quotaLedgerClient`, `jsonResilient`, `aiResponseValidator`) dari **Feature Prompt/Orchestration Builders** (`questionGen`, `studyGuideGen`, `kgGen`, `tutor`, `ocr`, `feynman`, `research`). Di backend, pisahkan `server.ts` menjadi `server/routes/*`, `server/services/*`, dan `server/middleware/*` dengan tetap mempertahankan kontrak `/api/*` 100% identik.

---

## 9. Frontend and UI Architecture

- **`FACT` — Komposisi & State:** 38 komponen di `src/components/`, tanpa library state eksternal (seluruhnya React state/props/refs yang diangkat ke `App.tsx`). Pendekatan tanpa Redux/Zustand **sebenarnya tepat** untuk skala single-user — masalahnya bukan ketiadaan library state, melainkan **penumpukan state di `App.tsx` dan 10 komponen > 1.200 baris** tanpa dekomposisi hook/sub-komponen.
- **`FACT` — Ukuran Komponen Terbesar & Hook Density:**
  - `ApiKeyManagerModal.tsx`: 2.423 L | 21 `useState`, 2 `useEffect`, 2 `useMemo`, 1 `useRef`, **3 `fetch()` langsung**
  - `SmartStudyView.tsx`: 2.346 L | 17 `useState`, 1 `useEffect`, 3 `useMemo`, 1 `useRef`
  - `ScientificGraphRenderer.tsx`: 2.112 L | 8 `useState`, 5 `useEffect`, 9 `useMemo`, 1 `useRef`
  - `StudyGuideView.tsx`: 1.812 L | 13 `useState`, 2 `useEffect`, 1 `useRef`
  - `DeepResearchView.tsx`: 1.433 L | 13 `useState`, 6 `useMemo`, 2 `useRef`
  - `InteractiveQuestionBody.tsx`: 1.367 L | 13 `useState`, 1 `useEffect`
  - `TestView.tsx`: 1.327 L | 12 `useState`, 4 `useEffect`, 2 `useMemo`, 1 `useRef`
  - `ActiveLearningDrawer.tsx`: 1.261 L | **26 `useState`**, 7 `useMemo`
  - `ProvideMaterialsModal.tsx`: 1.239 L | 14 `useState`, 2 `useRef`, **1 `fetch()` langsung**
  - `QuestionLearningContextDrawer.tsx`: 1.216 L | 4 `useState`, 2 `useEffect`, 3 `useMemo`, 1 `useRef`
- **`FACT` — Resiliensi UI & Code Splitting:** Nol `ErrorBoundary`, nol `React.lazy` / `Suspense`. Seluruh library berat (Excalidraw, Mermaid, Cytoscape, Three.js, KaTeX, PDF.js) masuk atau berdekatan dengan chunk awal (`index-DdtOmZlS.js` **4,4 MB**, `chunk-OKSO7T74` **1,8 MB**, `pdf.worker.min` **1.022 KB**, `dist` **690 KB**, `mermaid-parser.core` **662 KB**, `cytoscape.esm` **432 KB**, `pdf` **385 KB**).
- **`FACT` — Pelanggaran Batas Layer UI:** `ApiKeyManagerModal.tsx` (L220, L483, L502) dan `ProvideMaterialsModal.tsx` (L402) melakukan `fetch('/api/...')` langsung.
- **`RECOMMENDATION`:** Jangan menambah state manager eksternal baru. Pecah state ke custom hooks berbasis domain + Context ringan bila prop drilling melewati 2–3 level, tambahkan `ErrorBoundary` bertingkat, pindahkan 4 `fetch()` UI ke client service, dan gunakan `React.lazy` + `Suspense` untuk modul berat (Deep Research/Excalidraw, 3D Calculus, PDF Grounding Drawer).

---

## 10. Dependency and Tooling Audit

**Runtime & Environment (`FACT`):**
- Node: `v22.24.0` | npm: `10.9.9` | Bun: `1.4.5` (tersedia di container)
- Module system: `"type": "module"` | Build: Vite `^8.3.0` | TS: `^7.0.2` | Dev runner: `tsx ^4.21.0` | Start: `node server.ts`

**Temuan `package.json` (`FACT`):**
- **Salah penempatan di `dependencies` (seharusnya `devDependencies`):** `@types/katex`, `@types/multer`, `@types/pdf-parse`, `@types/three`, `@tailwindcss/vite`, `@vitejs/plugin-react`, `vite`.
- **Kemungkinan tidak dipakai langsung (`devDependencies`):** `autoprefixer` (Tailwind v4 memakai `@tailwindcss/vite`) dan `esbuild` (0 impor langsung; mungkin dibutuhkan transitive/historis — verifikasi sebelum hapus).
- **Lockfile Mismatch (CRITICAL CI BUG):** Repositori punya `bun.lock` dan **tidak punya `package-lock.json`**, sedangkan `.github/workflows/ci.yml` menjalankan `npm ci`.

**Temuan `tsconfig.json` & `vite.config.ts` (`FACT`):**
- `tsconfig.json`: tidak ada `"strict": true`, `"noUnusedLocals"`, maupun `"noUnusedParameters"`. `"types": ["vite/client"]` tidak memasukkan `"node"` walau `server.ts` ikut diperiksa (saat ini tertolong oleh implicit resolution/skipLibCheck). `"allowImportingTsExtensions": true` + `"noEmit": true` sangat tepat untuk mendukung native TS stripping Node v22.
- `vite.config.ts`: plugin `copy-unbundled-src-assets` menyalin `src/assets/` ke `dist/src/assets/` agar `/src/assets/images/...` (dipakai `index.html:11` `og:image`) tetap hidup di build produksi — **jangan dihapus** kecuali aset dipindah ke `public/` dan referensi diperbarui.

**Temuan `bun audit` (`FACT` — 13 advisories: 9 high, 3 moderate, 1 low):**

| Paket | Versi Terdampak | Severity | Sumber / Jalur | Catatan |
|---|---|---|---|---|
| `ws` | `8.23.2` | 2 High (`GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`) | `@google/genai > ws` | Perlu cek pembaruan `@google/genai` (penggunaan server-side!) |
| `lodash-es` | `4.17.21` | High (`GHSA-r5fr-rjxr-66jc`), Mod (`GHSA-xxjr-mmjv-4gpg`) | `@excalidraw/excalidraw > ... > @chevrotain/gast > lodash-es` | Transitive via Excalidraw/Mermaid |
| `nanoid` | `3.3.3, 4.0.2, 3.3.20` | 3 High + 1 Mod range (`GHSA-mwcw-c2x4-8c55`, `GHSA-28wg-ghj8-5hjv`, `GHSA-2v37-7h3g-55p8`, `GHSA-xwg4-73v4-xw9w`) | `@excalidraw/excalidraw`, `autoprefixer > postcss`, `vite > postcss` | Sebagian berkurang jika `autoprefixer` dihapus & toolchain diupgrade |
| `katex` | `0.16.47` (transitif) | 1 Low (`GHSA-238p-pmpm-9mq7`) | `@excalidraw/excalidraw > @excalidraw/mermaid-to-excalidraw > mermaid > katex` | Direct `katex@0.19.1` sudah melewati rentang rentan (`>=0.11.0 <0.18.2`) |

> **`UNVERIFIED`:** Keterjangkauan eksploitasi (*exploitability*) aktual dari keempat advisory transitive di atas terhadap alur pengguna TheaLearn tidak diuji secara dinamis.

**Pola Kualitas Kode TS/TSX Produksi (`FACT`):**
- `explicitAny`: **10** (`SourceGroundingSplitDrawer.tsx`: 3, `pdfVisionScanner.ts`: 3, `ProvideMaterialsModal.tsx`: 2, `nativeBinaryStore.ts`: 2)
- `asAny`: **3** (`nativeBinaryStore.ts`: 2, `ProvideMaterialsModal.tsx`: 1)
- `@ts-ignore`: **0** | `catch` kosong: **0** | `window.alert`/`window.open`: **0** | `console.*`: **10** (`server.ts`: 4, `storage.ts`: 4, `documentHierarchy.ts`: 1, `nativeBinaryStore.ts`: 1)
- **False positive terverifikasi (BUKAN kerentanan):** `safeMathParser.ts:8` (komentar tentang `eval`), `RichStudyText.tsx:15` (komentar tentang `dangerouslySetInnerHTML`), `Calculus3DVisualPanel.tsx:181` (`container.innerHTML = ''`).

---

## 11. Reliability, Security, and Performance

### A. Keamanan (Diklasifikasikan Ketat)

- **Confirmed Vulnerability (`FACT`):** Tidak ditemukan RCE/XSS/injection terkonfirmasi secara langsung dari inspeksi statis kode aplikasi sendiri.
- **Potential Vulnerability (`RISK`):**
  1. **Unbounded Upstream Read (`server.ts` ~L2522, L2711, L2831):** 3 cabang `await upstream.text()` tanpa `readTextWithLimit` berpotensi menghabiskan memori proses jika server upstream/custom endpoint mengembalikan respons sangat besar.
  2. **DNS Rebinding TOCTOU (`server.ts` ~L850):** Validasi DNS dilakukan oleh `assertPublicHttpUrl`, lalu `fetch` melakukan resolusi DNS ulang — risiko rendah untuk penggunaan personal lokal, sedang jika server terekspos ke jaringan tidak tepercaya.
  3. **Dependency Advisories (`bun audit`):** Terutama `ws@8.23.2` (2 high) di jalur server `@google/genai > ws`.
- **Design Concern (`FACT`):**
  1. **Plaintext BYOK API Keys di `localStorage` (`thealearn_coarena_slots_v1`):** Rentan bila terjadi XSS dari konten pihak ketiga/ekstensi browser; ini *trade-off* umum aplikasi local-first tanpa akun server/enkripsi OS.
  2. **Endpoint `/api/gemini/quota/*` (termasuk `POST /api/gemini/quota/reset`) & `/api/ai/*` tanpa autentikasi:** Dapat diterima untuk localhost single-user, **berisiko bila di-host publik**.
  3. **File Ledger `.data/gemini-quota-ledger.json` bermode `-rw-r--r--` (`0644`):** Berbeda dari klaim `0600` di `walkthrough.md`.
- **Hardening Opportunity (`RECOMMENDATION`):**
  1. Terapkan `readTextWithLimit` di seluruh respons upstream backend.
  2. Sanitasi `err.message` pada seluruh jalur error `POST /api/research/fetch-url` agar tidak membocorkan detail internal.
  3. Validasi/batasi `x-project-id` pada `POST /api/ai/models`.
  4. Pindahkan secret/API key sensitif bila suatu saat deployment berpindah ke multi-user/public hosting (tambahkan auth & server-side encryption).

### B. Keandalan (Reliability)

- **`RISK` (Tinggi):** `initAppStorage` menimpa IDB dengan katalog default setelah error baca (TD-01).
- **`FACT` (Sedang):** `App.tsx:1926-1969` abort lintas set & ketidaksinkronan rekonsiliasi AI rewrite (TD-03).
- **`FACT` (Sedang):** Tidak ada `ErrorBoundary` (TD-08).
- **`FACT` (Tinggi — Proses):** Tidak ada `.git/` lokal dan CI `npm ci` rusak (TD-02, TD-15).
- **Kekuatan (`FACT`):** Quota ledger atomik `.tmp`+rename, fail-closed checks, abort signal plumbing yang luas, dan nol `catch` kosong.

### C. Performa

- **`FACT`:** Chunk utama **`index-DdtOmZlS.js` = 4,4 MB (1,26 MB gzip)** + `chunk-OKSO7T74` **1,8 MB** karena ketiadaan `React.lazy`/route splitting.
- **`FACT`:** `saveStudySets` meng-gzip ulang & menulis seluruh `StudySet[]` tanpa debounce setiap mutasi.
- **`FACT`:** `schemaMigration.ts:209-210` menjalankan `JSON.stringify` penuh terhadap `KnowledgeGraphData` pada setiap load.
- **`FACT`:** `importStudySetZip` menjalankan `fflate.unzipSync` secara sinkron di main thread.
- **`UNVERIFIED`:** Waktu render awal (FCP/LCP/TTI), konsumsi RAM browser, dan durasi jank UI nyata belum diukur di browser.

---

## 12. Existing Test and Verification Assessment

**Perintah Aktual yang Dijalankan pada Sesi Audit (`FACT`):**

| Perintah | Hasil | Output Ringkas |
|---|---|---|
| `node -v` / `npm -v` | Exit 0 | `v22.24.0` / `10.9.9` |
| `npm run lint` (`tsc --noEmit`) | **Exit 0** | 0 error (catatan: non-`strict`!) |
| `npm test` (`tsx --test tests/*.test.ts`) | **Exit 0** | **264 test, 54 suite, 264 pass, 0 fail, 0 skip, 13.371 ms** |
| `npm run build` (`vite build`) | **Exit 0** | Built dalam `7,71s`; warning chunk size (`index-DdtOmZlS.js` 4.521,46 kB / gzip 1.260,86 kB) |
| `bun audit` | Exit 0 | 13 advisories (9 high, 3 moderate, 1 low) |
| Native Node ESM TS strip test (`safeUrl.ts`, `quotaLedger.ts`) | **Exit 0** | Kedua file terimpor langsung oleh `node v22.24.0` tanpa transpile |

**Penilaian Cakupan Test (`INFERENCE`):**
- **Sangat Kuat:** Domain engine deterministik (kalkulus, matriks, KG, diagnosis, adaptif, active learning, evidence integrity, retensi SM-2, mastery, audit soal, Study Guide council, substance filter, quota ledger, rate limiter, smart router, migrasi P0–P8).
- **Celah Besar (Blind Spots):**
  1. **Nol test UI/DOM/E2E browser** (React rendering, keyboard nav, Drawer/Modal, `ErrorBoundary`, lazy loading).
  2. **Nol test integrasi HTTP Express nyata** (`server.ts` route/SSRF/limit/header/multipart upload).
  3. **Nol test regresi** untuk 3 bug yang ditemukan: `initAppStorage` IDB error recovery, `parseImportedStudySetJson` field `customSubjectLabel`, dan `handleAnswerQuestion` AI rewrite flip `false -> true`.
  4. **Orphan/misplaced tests:** `aiResponseValidator.ts` diuji tapi tidak dipakai runtime; `pipelineBenchmark.ts` berada di `src/utils/` padahal hanya diimpor test.

---

## 13. Recommended Target Architecture

**`RECOMMENDATION` — Pragmatic Modular Monolith (Khusus Aplikasi Personal Local-First Single-User):**
Alih-alih menambah kerumitan enterprise yang tidak perlu, TheaLearn paling diuntungkan oleh pemisahan **batas tanggung jawab berbasis domain** dengan aturan dependensi satu arah yang sederhana:

1. **`shared/`** — Kontrak runtime & helper murni yang **boleh diimpor oleh Node `server.ts` DAN browser** (wajib ekstensi `.ts` eksplisit, nol `enum`, nol *parameter properties*, nol API DOM/Node).
2. **`server/`** — Backend Express modular (`routes/`, `services/`, `middleware/`, `quotaLedger.ts`) yang tetap mempertahankan semua endpoint `/api/*` dan `node server.ts`.
3. **`src/domains/`** — Engine domain murni bebas React (STEM engines, KG, Study Guide, Assessment, P2–P7 Learning Science).
4. **`src/infrastructure/`** — Adapter persistensi (IDB/localStorage/OPFS/export-import) & AI transport client (slot failover, SSE, rate limiter, response validator, API HTTP client).
5. **`src/features/`** — Fitur UI & hook orkestrasi terfokus (study, test, materials, guide, research, settings/api-keys, analytics) yang dapat di-lazy-load.
6. **`src/shared/`** — Komponen UI generik/visual reusable & utilitas umum ringan.
7. **`src/App.tsx` (Tipis)** — Hanya *composition root*, `ErrorBoundary`, routing state/tab, dan koneksi antar feature hook.

```mermaid
flowchart TB
  subgraph Shared["shared/ (Node v22 TS-strip safe: .ts ext, no enums)"]
    SC["types/ & constants/ & safeUrl.ts &<br/>geminiQuotaTime.ts & geminiSmartRouter.ts &<br/>customProvider.ts & customRateLimiter.ts & abort.ts"]
  end

  subgraph Server["server/ (Express Modular Monolith)"]
    Entry["server.ts (bootstrap tipis + Vite/static)"]
    Routes["server/routes/<br/>ai, quota, extract, research, feedback, health"]
    SServices["server/services/<br/>providers/, ssrfGuard, searchChannels, extractors"]
    QL["server/quotaLedger.ts"]
    Entry --> Routes --> SServices
    Routes --> QL
    SServices --> SC
    QL --> SC
  end

  subgraph Client["src/ (React 19 SPA + Lazy Code Splitting)"]
    App["src/App.tsx (tipis + ErrorBoundary + Suspense)"]
    Features["src/features/<br/>study, test, materials, study-guide,<br/>research, mistakes, flashcards, settings"]
    Domains["src/domains/ (Pure TS, bebas React)<br/>stem, knowledge-graph, assessment,<br/>learning-science, quality-audit"]
    Infra["src/infrastructure/<br/>storage/ (IDB safe + queue), ai/ (transport, failover, SSE, validator),<br/>api/ (satu-satunya tempat fetch '/api/*')"]
    UIShared["src/shared/ui/<br/>RichStudyText, Visual Panels, Drawers, Modals"]

    App --> Features
    Features --> Domains
    Features --> Infra
    Features --> UIShared
    Infra --> Domains
    Domains --> SC
    Infra --> SC
  end

  Infra --> Routes
```

---

## 14. Proposed Directory Structure

```text
/
├── shared/                        # Kontrak & helper lintas browser + Node v22 (.ts ext wajib)
│   ├── abort.ts
│   ├── constants/                 # Single Source of Truth (agentRoles, subjectFocuses, dll.)
│   ├── providers/                 # customProvider, customRateLimiter, geminiQuotaTime, geminiSmartRouter
│   ├── safeUrl.ts
│   └── types/                     # Pecahan domain dari src/types.ts (+ barrel index.ts)
├── server.ts                      # Entry Express tipis (bootstrap, middleware, mount routes, Vite/static)
├── server/
│   ├── quotaLedger.ts
│   ├── middleware/                # securityHeaders, rateLimit, errorHandler
│   ├── routes/                    # health, quota, ai, feedback, extract, research
│   └── services/                  # upstreamConfig, providers (gemini/anthropic/openai), ssrfGuard, search/, extractors/
├── src/
│   ├── main.tsx                   # Mount + Root ErrorBoundary
│   ├── App.tsx                    # App shell tipis (< 500–700 baris target)
│   ├── index.css
│   ├── types.ts                   # Compatibility barrel (re-export dari shared/types/) selama transisi
│   ├── data/
│   │   └── catalogSets.ts
│   ├── domains/                   # Logika domain murni (tanpa React/DOM)
│   │   ├── stem/                  # calculus, chemistry, matrix, english, mathFormat, safeMathParser
│   │   ├── knowledge-graph/       # Pecahan knowledgeGraph.ts, consolidation, knowledgeArchitecture
│   │   ├── assessment/            # questionHelpers, questionAudit, questionLayoutLinter, questionDedupe, questionReconciliation, distractorEngineering, substanceFilter
│   │   ├── study-guide/           # studyGuideAudit, sourceSegmentation, contentFingerprint, sourceGrounding, topicSearchGrounding
│   │   ├── learning-science/      # learningEvidence, learningDiagnosis, adaptiveOrchestrator, activeLearning, knowledgeRetention, masteryAnalytics, learnerProfile, learningRecovery, learningSync, barProgress, studyFoundationGate
│   │   └── quality/               # unifiedQualityEvaluator, artifactCache, evidenceVerification, productionMetrics, localFallback
│   ├── infrastructure/
│   │   ├── api/                   # Satu-satunya lapisan fetch('/api/*') untuk frontend
│   │   ├── ai/                    # failover, sse, concurrency, jsonResilient, aiResponseValidator, aiProvider, apiKeyParser, modelHealth, aiActivityTracker, slotState, promptBuilders/
│   │   ├── research/              # Pecahan researchAgentService.ts (planner, searcher, synthesizer, runner)
│   │   └── storage/               # storage, storageQuota, schemaMigration, exportImport, nativeBinaryStore, documentHierarchy, compression, clientFileExtractor, pdfVisionScanner, importCleanup
│   ├── features/                  # Vertical slices UI + hooks (lazy-loadable)
│   │   ├── home/
│   │   ├── materials/
│   │   ├── study-guide/
│   │   ├── smart-study/
│   │   ├── test-exam/
│   │   ├── mistakes/
│   │   ├── flashcards/
│   │   ├── deep-research/
│   │   └── settings/              # ApiKeyManagerModal (dipecah), CustomRateLimits, GeminiSmartRouting, StorageManager
│   └── shared/
│       └── ui/                    # RichStudyText, GlossaryText, TheaLearnLogo, visual panels, ErrorBoundary
└── tests/
    ├── *.test.ts                  # Unit & integration test (32 file existing tetap hijau)
    ├── server/                    # Test integrasi route/SSRF/limit baru
    └── benchmarks/                # pipelineBenchmark.ts dipindahkan ke sini
```

---

## 15. File-Level Migration Mapping

> Menggunakan 9 kategori baku: **`Keep`**, **`Split`**, **`Merge`**, **`Move`**, **`Rename`**, **`Replace`**, **`Deprecate`**, **`Investigate`**, **`Delete candidate`**.

| File / Kelompok Saat Ini | Kategori | Target / Tindakan | Catatan Preservasi |
|---|---|---|---|
| `vite.config.ts`, `index.html`, `src/index.css`, `metadata.json`, `.env.example`, `.gitignore` | **Keep** | Pertahankan di tempat | Jangan hapus `copy-unbundled-src-assets` selama `og:image` masih `/src/assets/...` |
| `src/assets/images/thealearn_flow_logo_1797995026363.jpg`, `public/favicon.*` | **Keep** | Pertahankan (audit duplikat root `favicon.ico`) | Cek referensi `favicon.ico` root sebelum kandidat hapus |
| `favicon.ico` (root) | **Investigate** / **Delete candidate** | Bandingkan referensi vs `public/favicon.ico` | Ukuran identik (342.055 byte) |
| `src/main.tsx` | **Keep** (+ patch kecil) | Tambahkan Root `ErrorBoundary` | Tidak mengubah mount behavior |
| `server/quotaLedger.ts` | **Keep** | Perbarui import ke `../shared/...` | Pertahankan `.tmp`+rename atomik & mode `0600` saat menulis |
| `server.ts` | **Split** | Tipiskan entry; pecah ke `server/{middleware,routes,services}/` | Pertahankan seluruh endpoint `/api/*` & `node server.ts` |
| `src/utils/{customProvider,customRateLimiter,geminiQuotaTime,geminiSmartRouter,safeUrl,abort}.ts` | **Move** | Pindah ke `shared/` (re-export shim sementara di path lama) | **Wajib** `.ts` ext eksplisit, tanpa `enum` |
| `src/types.ts` | **Split** | Pecah ke `shared/types/*.ts`; pertahankan `src/types.ts` sebagai barrel | 94 prod + 29 test fan-in — jangan putuskan impor lama mendadak |
| `src/constants/agentRoles.ts` | **Move** / **Merge** | Satukan `DEFAULT_SLOT_MODEL_OVERRIDES` & `VALID_SUBJECT_FOCUSES` ke `shared/constants/` | Hapus duplikasi di `storage.ts`, `schemaMigration.ts`, `exportImport.ts` |
| `src/constants/{misconceptions,questionFlags,variability}.ts` | **Keep** | Bisa pindah belakangan ke `src/domains/assessment/constants/` | Rendah risiko, tinggi keterbacaan |
| `src/data/catalogSets.ts` | **Keep** | Tetap di `src/data/` | Seed default untuk first-run kosong |
| `src/services/coarenaService.ts` | **Split** | Pecah ke `src/infrastructure/ai/` (transport, failover, SSE, ledger client, feature prompt builders) | Jaga facade kompatibilitas sementara untuk test & UI |
| `src/services/researchAgentService.ts` | **Split** | Pecah `runDeepResearchMission` ke `src/infrastructure/research/` | Pertahankan kontrak `ResearchProject` |
| `src/App.tsx` | **Split** | Ekstrak domain hooks & pindahkan JSX panel ke `src/features/` | Perbaiki TD-03 terlebih dahulu di fase awal |
| `src/utils/knowledgeGraph.ts` | **Split** | Pecah ke `src/domains/knowledge-graph/{schema,registry,validation,traversal,mappers,mastery,binding,migration}.ts` | Pertahankan barrel `index.ts` |
| `src/utils/mathFormat.ts` | **Split** | Pecah ke `src/domains/stem/mathFormat/` | Jaga test `katexGate.test.ts` |
| `src/utils/storage.ts`, `schemaMigration.ts`, `exportImport.ts` | **Move** (+ fix) | Pindah ke `src/infrastructure/storage/`; perbaiki TD-01, TD-07, duplikasi konstanta | **Jangan** ganti nama DB IDB atau 15 key `localStorage` |
| `src/utils/{storageQuota,nativeBinaryStore,documentHierarchy,compression,clientFileExtractor,pdfVisionScanner,importCleanup}.ts` | **Move** | Pindah ke `src/infrastructure/storage/` | Pertahankan nama DB IDB, OPFS dir, & perilaku `FileSystemFileHandle` |
| `src/utils/{aiProvider,apiKeyParser,apiResponse,jsonResilient,modelHealth,aiActivityTracker,slotState}.ts` | **Move** | Pindah ke `src/infrastructure/ai/` | Tambah wrapper `src/infrastructure/api/` untuk 4 `fetch()` UI |
| `src/utils/{calculusEngine,chemistryEngine,matrixEngine,englishEngine,safeMathParser}.ts` | **Move** | Pindah ke `src/domains/stem/` | Tidak mengubah algoritma deterministik |
| `src/utils/{questionHelpers,questionAudit,questionLayoutLinter,questionDedupe,questionReconciliation,distractorEngineering,substanceFilter}.ts` | **Move** | Pindah ke `src/domains/assessment/` | Pertahankan seluruh test kontrak |
| `src/utils/{learningEvidence,learningDiagnosis,adaptiveOrchestrator,activeLearning,knowledgeRetention,masteryAnalytics,learnerProfile,learningRecovery,learningSync,barProgress,studyFoundationGate}.ts` | **Move** | Pindah ke `src/domains/learning-science/` | Pertahankan seluruh test P0–P8 |
| `src/utils/{studyGuideAudit,sourceSegmentation,contentFingerprint,sourceGrounding,topicSearchGrounding,knowledgeArchitecture,knowledgeGraphConsolidation}.ts` | **Move** | Pindah ke `src/domains/study-guide/` atau `knowledge-graph/` | Jaga re-export bila diperlukan |
| `src/utils/{unifiedQualityEvaluator,artifactCache,evidenceVerification,productionMetrics,localFallback}.ts` | **Move** | Pindah ke `src/domains/quality/` | Tidak mengubah perilaku fail-closed |
| `src/utils/aiResponseValidator.ts` | **Investigate** | Evaluasi pasang di `src/infrastructure/ai/` atau **Deprecate** | Saat ini 0 prod importer; ada unit test |
| `src/utils/pipelineBenchmark.ts` | **Move** | Pindah ke `tests/benchmarks/pipelineBenchmark.ts` | Test-only (0 prod importer) |
| `src/components/{ApiKeyManagerModal,SmartStudyView,StudyGuideView,DeepResearchView,TestView,ScientificGraphRenderer,ActiveLearningDrawer,InteractiveQuestionBody,ProvideMaterialsModal,QuestionLearningContextDrawer}.tsx` | **Split** | Pecah sub-panel/tab/hook di folder `src/features/*/` masing-masing | Hapus 4 `fetch()` langsung di UI → lewat `src/infrastructure/api/` |
| Komponen UI lainnya (28 file < 1.200 L) | **Move** (bertahap) | Kelompokkan ke `src/features/*/` atau `src/shared/ui/` | Jangan diubah perilakunya bersamaan dengan refactor backend |
| `.github/workflows/ci.yml` | **Replace** (perbaikan baris) | Selaraskan dengan lockfile (`package-lock.json` atau Bun) | Wajib dilakukan di Fase 0/1 |
| `package.json` (`autoprefixer`, `esbuild`) | **Investigate** | Verifikasi apakah ada pemakaian implisit lalu hapus jika aman | Pindahkan `@types/*`, `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite` ke `devDependencies` |
| `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md` | **Deprecate** (beri catatan) | Tandai sebagai baseline historis (2026-12-18) | Jangan hapus tanpa persetujuan pengguna |
| `tests/*.test.ts` (32 file) | **Keep** | Tambah test regresi baru; sesuaikan path impor jika barrel sementara dipensiunkan | Jaga 264/264 pass di setiap fase |

---

## 16. Phased Refactoring Roadmap

**Aturan Preservasi Non-Negosiasi (Berlaku untuk SEMUA Fase):**
1. Tidak mengubah nama 3 database IndexedDB, direktori OPFS, atau 15 key `localStorage` tanpa migrasi lossless & rollback.
2. Tidak mengubah kontrak endpoint `/api/*` atau bentuk payload error tanpa pembaruan serentak klien-server.
3. Tidak merusak kompatibilitas `node server.ts` (Node v22.24.0 native TS type stripping: ekstensi `.ts` eksplisit, nol `enum`, nol parameter properties).
4. Tidak mengorbankan proteksi SSRF, secret redaction, rate limiting, atau atomic write quota ledger.
5. Tidak memicu *silent fallback* yang menimpa data pengguna dengan data katalog.
6. Tidak menurunkan jumlah test lulus (baseline minimum: **264/264**).
7. Setiap fase harus berakhir dalam kondisi `npm run lint`, `npm test`, dan `npm run build` **EXIT 0**.

| Fase | Tujuan & Ruang Lingkup | Prasyarat | Diizinkan / Dilarang | Dampak & Test Wajib | Kriteria Terima & Rollback | Risiko Residual |
|---|---|---|---|---|---|---|
| **Fase 0 — Safety Nets & Baseline** | Aktifkan Git lokal + snapshot backup, selaraskan CI lockfile (`npm ci` vs `bun.lock`), tambah test regresi untuk TD-01, TD-03, TD-07, tandai dokumen baseline lama | Tidak ada | **Boleh:** Git init, CI fix, tambah test. **Dilarang:** refactor kode produksi | `ci.yml`, `tests/`. Wajib: `lint`, `test` (>264), `build` | Snapshot rollback siap; test regresi merah pada bug lama (atau terdokumentasi); CI valid. Rollback: revert commit Fase 0 | Rendah |
| **Fase 1 — Bug Kritis, Single Source of Truth & ErrorBoundary** | Perbaiki TD-01 (`initAppStorage` IDB error guard + `tx.onabort` + serialisasi/debounce save), TD-03 (`abortSetOwnerRef` + rekonsiliasi AI rewrite), TD-07 (`customSubjectLabel` + validasi ukuran ZIP aktual), TD-09 (satukan `DEFAULT_SLOT_MODEL_OVERRIDES` & `VALID_SUBJECT_FOCUSES`), pasang `ErrorBoundary` global/panel, perbaiki 3 `await upstream.text()` tanpa limit | Fase 0 selesai | **Boleh:** patch terarah + test. **Dilarang:** memindah/memecah file besar | `storage.ts`, `App.tsx`, `exportImport.ts`, `agentRoles.ts`, `schemaMigration.ts`, `server.ts`, `main.tsx` | Semua test regresi baru lulus; data IDB tidak tertimpa saat error simulasi; `customSubjectLabel` round-trip utuh. Rollback: revert per patch | Rendah–Sedang |
| **Fase 2 — Shared Boundary & Modularisasi `server.ts`** | Buat `shared/` (pindahkan 6 modul shared dengan `.ts` ext + re-export shim sementara di `src/utils/`), pecah `server.ts` ke `server/{middleware,routes,services}/`, putuskan nasib `aiResponseValidator.ts` & pindahkan `pipelineBenchmark.ts` | Fase 1 selesai | **Boleh:** ekstrak route/service backend & `shared/`. **Dilarang:** ubah kontrak `/api/*` atau UI | `server.ts`, `server/*`, `shared/*`. Wajib: test `node server.ts` startup + test integrasi route/SSRF/limit baru | `server.ts` < 250 L; `node server.ts` boot bersih; semua route & SSRF test hijau. Rollback: revert commit Fase 2 | Sedang (node import resolution) |
| **Fase 3 — Pecah `coarenaService.ts` & `researchAgentService.ts` + API Client** | Pecah AI transport/failover/SSE/ledger client/prompt builders ke `src/infrastructure/ai/`; pecah `runDeepResearchMission`; buat `src/infrastructure/api/` & pindahkan 4 `fetch()` langsung dari UI | Fase 2 selesai | **Boleh:** ekstrak modul dengan facade re-export lama. **Dilarang:** ubah perilaku prompt/routing | `coarenaService.ts`, `researchAgentService.ts`, `ApiKeyManagerModal.tsx`, `ProvideMaterialsModal.tsx`. Wajib: failover, quota, rate limit, streaming test | Tidak ada `fetch('/api/')` tersisa di `src/components/`; tidak ada file AI > 800–1.000 L. Rollback: kembalikan facade ke implementasi lama | Sedang (regresi failover/streaming) |
| **Fase 4 — Organisasi Domain Engine & Partisi `src/types.ts`** | Kelompokkan `src/utils/` ke `src/domains/*` & `src/infrastructure/storage/` dengan barrel/re-export sementara; pecah `knowledgeGraph.ts`, `mathFormat.ts`, dan `src/types.ts` per domain | Fase 3 selesai | **Boleh:** move + re-export bertahap. **Dilarang:** ubah algoritma deterministik STEM/P0–P8 | Seluruh `src/utils/` & `src/types.ts`. Wajib: 0 cycle (cek Tarjan SCC), seluruh test domain hijau | `src/types.ts` hanya barrel; 0 circular dependency; tidak ada `utils/` campur aduk. Rollback: revert batch direktori | Sedang (import churn) |
| **Fase 5 — Pecah `App.tsx`, Oversized UI & Lazy Loading** | Ekstrak hook domain dari `App.tsx` (`useStudySets`, `useApiSlots`, `useQuizFlow`, `useDeepResearch`, `useModals`); pecah komponen > 1.200 L; pasang `React.lazy` + `Suspense` pada view/panel berat | Fase 4 selesai | **Boleh:** dekomposisi UI/hook + code splitting. **Dilarang:** tambah Redux/Zustand tanpa kebutuhan terbukti | `App.tsx`, `src/features/*`, `src/components/*`. Wajib: build chunk check + *manual/Playwright golden workflow smoke test* | `App.tsx` < 700 L; chunk utama turun signifikan (< 1,5 MB target awal); UI tetap identik secara fungsional. Rollback: revert per fitur UI | Sedang (regresi interaksi UI) |
| **Fase 6 — Tooling, TS Strictness & Cleanup Dependensi** | Pindahkan dev packages di `package.json`, audit `autoprefixer`/`esbuild`, aktifkan `strictNullChecks` lalu `strict: true` secara bertahap + tambah `"node"` di `tsconfig.json` (atau split `tsconfig.server.json`), tangani advisory `ws`/`lodash-es`/`nanoid`, hapus shim re-export lama yang sudah tak dipakai | Fase 5 selesai | **Boleh:** hardening config & upgrade minor/patch teruji. **Dilarang:** hapus plugin `copy-unbundled-src-assets` tanpa pindah aset | `package.json`, `tsconfig.json`, `src/**`. Wajib: `lint`, `test`, `build`, `bun audit` ulang | 0 error `strict` TS; 0 shim mati; advisory critical/high turun atau terdokumentasi. Rollback: revert `tsconfig`/upgrade paket | Sedang (breaking dep upgrade) |

---

## 17. Regression Prevention Strategy (Golden Workflows)

Setiap fase refactoring wajib mempertahankan 12 *golden workflows* berikut:

| # | Workflow | State Awal | Input / Aksi | Output / Perilaku Diharapkan | Data Berubah | Titik Gagal Kritis | Jenis Test |
|---|---|---|---|---|---|---|---|
| 1 | Bootstrap & First-Run | Storage kosong | Buka aplikasi | Memuat `CATALOG_STUDY_SETS`, tidak crash | IDB `thealearn_compressed_store_v1` | Hydration race, ErrorBoundary | Unit + E2E Smoke |
| 2 | IDB Load / Save / Corrupt Recovery | IDB ada data / simulasi error baca | Edit set / reload | Data asli aman; jika error baca, **tidak menimpa** dengan katalog | `cachedStudySets`, IDB | Silent overwrite (TD-01), `tx.onabort` | Unit + Integration |
| 3 | Export / Import JSON & ZIP | StudySet lengkap (`customSubjectLabel`, P2–P8, media) | Export → Import ulang | Semua field (termasuk `customSubjectLabel`) utuh; zip-slip & zip-bomb ditolak | StudySet baru hasil impor | Field drop (TD-07), `unzipSync` OOM | Unit Round-trip |
| 4 | Material Ingestion | StudySet baru | Upload PDF/DOCX/teks/URL/YouTube | Teks terekstrak, terhirarki, siap di-grounding | `materials`, native binary IDB | `/api/extract/*`, `clientFileExtractor`, CORS/SSRF | Integration |
| 5 | KG + MindMap Sync | StudySet bermateri | Generate / konsolidasi KG | MindMap & Study Guide binding konsisten, 0 edge putus | `knowledgeGraph`, `mindMap` | Migrasi KG, `ConceptIdentityRegistry` | Unit (`knowledgeGraphArchitecture`) |
| 6 | Study Guide Generation & Repair | Materi tersedia, KG ada | Generate Study Guide | Bagian terstruktur, teraudit, targeted repair lulus | `studyGuide` | Chunking, JSON repair, evaluator | Unit + Mock AI |
| 7 | SmartStudy Answering, AI Rewrite & XP | Sesi kuis aktif | Jawab salah → AI rubric koreksi ke benar | XP, `mistakes`, `learningEvidence`, `diagnoses`, `masteryRecords`, `retentionStates`, KG **konsisten** | `questions`, `mistakes`, P2–P7, XP bar | Abort owner & desync (TD-03) | Unit + E2E |
| 8 | Adaptive Learning, SM-2 & Analytics | Riwayat jawaban campuran | Selesaikan sesi / buka panel mastery | Jadwal review SM-2 & diagnosis akurat | `retentionStates`, `masteryRecords` | Kalkulasi interval, pruning evidence | Unit (P3–P7) |
| 9 | TestView Exam Session | Foundation gate terpenuhi | Mulai → jawab semua → submit | Skor tepat, `examHistory` tersimpan, mistake tercatat | `examHistory`, `mistakes` | Timer, flag sync, restore focus | Unit + E2E |
| 10 | AI 6-Slot Failover, Quota, Cancel & Streaming | ≥ 2 slot (1 limit/error) | Kirim prompt / batal di tengah stream | Rotasi slot otomatis, lease ledger settled/released, cancel bersih | `slot`, `quotaLedger.json`, `modelHealth` | Duplikasi logic stream, abort leak | Unit + Integration |
| 11 | Deep Research Mission | API key aktif | Jalankan riset multi-channel → konversi ke StudySet | Sumber terverifikasi, dossier terbentuk, URL aman | `researchProjects`, `studySets` | Regex scraper gagal, SSRF guard, timeout | Unit + Mock HTTP |
| 12 | API Key Config Persistence | Default slot kosong | Simpan key/preset/rate limit → reload | Konfigurasi bertahan, redaksi secret di log/error | `localStorage` slots/overrides/model | Key leak di error message, drift konstanta | Unit + E2E |

---

## 18. Risks, Unknowns, and Unverified Areas

- **`UNVERIFIED` — Perilaku Runtime Browser Nyata:** Tidak ada pengujian Playwright/headless browser yang dilakukan pada sesi ini; layout responsif, performa render 3D/Excalidraw/PDF.js, dan jank memori saat StudySet > 50 MB belum terukur.
- **`UNVERIFIED` — Respons Live Upstream Provider AI & Search Scraper:** Tidak ada panggilan keluar ke Gemini/Groq/Anthropic/OpenAI-compatible maupun Wikipedia/arXiv/OpenAlex/YouTube/DDG/Bing/GNews sehingga kerusakan scraper HTML/XML di dunia nyata belum terkonfirmasi.
- **`UNVERIFIED` — Isi Internal 32 File Test:** Seluruhnya dijalankan via `npm test` (264/264 lulus), tetapi assertion spesifik di dalam masing-masing file test tidak diaudit satu per satu untuk menilai apakah ada test yang rapuh atau terlalu terikat implementasi.
- **`UNVERIFIED` — Pembacaan Baris-per-Baris 28 Komponen UI & ~35 Utilitas Domain:** Diperiksa sebatas metadata (ukuran, fan-in/fan-out, regex keamanan, jumlah hook). Kemungkinan masih terdapat bug logika lokal di komponen/engine yang tidak terbaca penuh (mis. `ChemistryVisualPanel`, `EnglishEngine`, `ScientificGraphRenderer`).
- **`UNVERIFIED` — Dampak Aktual 13 Advisory `bun audit`:** Keterjangkauan kode rentan di runtime aplikasi belum dianalisis secara *call-graph reachability*.
- **`RISK` — Tidak Ada Git Lokal:** Jika refactoring dimulai sebelum Git/backup diinisialisasi, kesalahan modifikasi akan sulit di-rollback secara presisi.
- **`RISK` — Node v22 Native Type Stripping:** Memindahkan file lintas `src/` dan `server/` tanpa menjaga ekstensi `.ts` eksplisit atau tanpa sengaja memasukkan `enum`/parameter property akan membuat `npm start` (`node server.ts`) gagal seketika meskipun `vite build` dan `tsx` tetap lolos!

---

## 19. Final Architecture Recommendation

**Rekomendasi Utama (`RECOMMENDATION`):** Terapkan **Pragmatic Modular Monolith** secara bertahap (Fase 0 → Fase 6) di atas stack React 19 + Vite + Express + TypeScript yang sudah ada. Pertahankan kekuatan terbesar repositori ini (domain engine deterministik murni, 0 circular dependency, 264 test otomatis, quota ledger atomik, SSRF guard, kompatibilitas Node v22 native TS stripping) sambil mengurai God modules (`coarenaService.ts`, `App.tsx`, `server.ts`, `knowledgeGraph.ts`, `researchAgentService.ts`, `types.ts`), memperbaiki bug integritas data/CI nyata terlebih dahulu, dan menambahkan code splitting + `ErrorBoundary`.

**Alternatif yang Ditolak (Beserta Alasan Proporsional):**
1. **Micro-Frontend / Multi-Repo:** *Over-engineering* ekstrem untuk aplikasi personal single-user; menambah kompleksitas build, sinkronisasi tipe, dan deployment tanpa manfaat nyata.
2. **Rewrite ke Angular / Next.js / Framework Lain:** Membuang 113k baris domain logic & 264 test yang sudah lulus hanya untuk memindahkan masalah struktural yang sama ke framework baru.
3. **Enterprise Clean / Hexagonal Architecture (penuh Port/Adapter/DI Container/CQRS):** Terlalu banyak boilerplate untuk 1 pengguna lokal; cukup gunakan pemisahan pragmatis 4 lapis (`shared/`, `server/`, `src/domains/`, `src/infrastructure/`, `src/features/`).
4. **Pindah ke Database Cloud / PostgreSQL Sekarang:** Tidak diminta dan tidak diperlukan untuk workflow *local-first single-user*; memperbaiki keamanan baca/tulis IDB & export/import memberi nilai jauh lebih besar dengan risiko jauh lebih rendah.
5. **Big-Bang Rewrite Semua File Sekaligus:** Risiko regresi sangat tinggi terutama karena tidak ada Git awal maupun E2E browser test.

---

## 20. Next-Step Implementation Brief

Jika pengguna menyetujui untuk melanjutkan ke tahap eksekusi, langkah berikutnya yang paling aman dan bernilai tinggi adalah mengeksekusi **Fase 0 + Fase 1** saja sebagai satu siklus kecil yang terverifikasi:

1. **Inisialisasi Safety Net (Fase 0):**
   - Pastikan backup/Git lokal aktif agar setiap perubahan dapat di-rollback.
   - Selaraskan lockfile dengan `.github/workflows/ci.yml` (`npm ci` vs `bun.lock`).
   - Tambahkan catatan *historical snapshot* pada `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md`.
2. **Tutup Bug Data, CI, State, & Keamanan Terbukti (Fase 1):**
   - `src/utils/storage.ts`: cegah overwrite IDB dengan katalog saat `idbSetsRes.status === 'error'`, tambahkan `tx.onabort`, dan serialisasi/debounce penulisan `saveStudySets`.
   - `src/App.tsx`: perbaiki `abortSetOwnerRef` & rekonsiliasi P2–P7 pada `handleAnswerQuestion` AI rewrite refinement (`L1926-1969`).
   - `src/utils/exportImport.ts`: pertahankan `customSubjectLabel` saat import JSON & perketat validasi ukuran aktual ZIP.
   - `src/constants/agentRoles.ts` & `storage.ts` & `schemaMigration.ts` & `exportImport.ts`: satukan `DEFAULT_SLOT_MODEL_OVERRIDES` dan `VALID_SUBJECT_FOCUSES`.
   - `src/main.tsx`: tambahkan Root `ErrorBoundary`.
   - `server.ts`: gunakan `readTextWithLimit` pada 3 cabang `await upstream.text()` yang masih tanpa batas.
3. **Verifikasi Wajib Sebelum Melangkah ke Fase 2:**
   - Tambahkan unit test regresi spesifik untuk TD-01, TD-03, dan TD-07.
   - Jalankan `npm run lint`, `npm test`, `npm run build`, dan uji boot `node server.ts`.

---

## Audit Confidence and Coverage Statement

- **Tingkat Kepercayaan Keseluruhan:** **Tinggi (High)** untuk struktur repositori, metrik ukuran file, hasil `lint`/`test`/`build`/`audit`, dependensi melingkar, bug konkret yang dikutip baris-per-baris (`storage.ts`, `App.tsx`, `exportImport.ts`, `ci.yml`, `server.ts`), dan arsitektur backend (`server.ts` + `server/quotaLedger.ts`). **Sedang (Medium)** untuk detail logika internal komponen UI sekunder dan ~35 file domain engine di `src/utils/` yang tidak dibaca penuh.
- **Ringkasan Cakupan Inspeksi (166 File Total — Tidak Mengklaim 100%):**
  - **`Fully inspected` (FI):** **28 file** (termasuk seluruh `server.ts`, `server/quotaLedger.ts`, file konfigurasi/CI, `storage.ts`, `storageQuota.ts`, `schemaMigration.ts`, `exportImport.ts`, `nativeBinaryStore.ts`, `aiResponseValidator.ts`, `compression.ts`, `safeUrl.ts`, `safeMathParser.ts`, `apiResponse.ts`, `abort.ts`, `learningSync.ts`, `slotState.ts`, `agentRoles.ts`, `src/main.tsx`, `src/index.css`, `walkthrough.md`, `THEALEARN_ARCHITECTURE_BASELINE.md`).
  - **`Partially inspected` (PI):** **19 file** (`App.tsx`, `types.ts`, `coarenaService.ts`, `researchAgentService.ts`, `knowledgeGraph.ts`, `customProvider.ts`, `customRateLimiter.ts`, `geminiQuotaTime.ts`, `geminiSmartRouter.ts`, `documentHierarchy.ts`, `modelHealth.ts`, `pipelineBenchmark.ts`, `DOKUMENTASI_SISTEM_PRD.md`, dan 6 komponen UI terbesar).
  - **`Metadata/configuration inspected` (MI):** **118 file** (86 file non-test: 32 komponen UI lainnya, ~40 utilitas/konstanta/data, aset, dan 4 dokumen roadmap + **32 file `tests/*.test.ts`** yang dieksekusi penuh 264/264 lulus via `npm test` namun tidak diaudit baris-per-baris).
  - **`Generated/vendor/excluded` (EX):** **1 file** dalam tabel (`bun.lock`, diperiksa keberadaannya terhadap CI namun tidak dibaca baris-per-baris), di luar direktori yang dikecualikan (`node_modules/`, `dist/`, `.aistudio/`, `public/assets/aistudio/`).
  - **`Not inspected` (NI):** **0 file** di dalam daftar 166 file yang terlewat dari inventarisasi metadata.
- **Konfirmasi Zero-Mutation:** Tidak ada file aplikasi, test, konfigurasi, `package.json`, atau dokumen yang ada yang dimodifikasi selama audit ini. Satu-satunya artefak baru yang dibuat adalah `Doc/THEALEARN_COMPREHENSIVE_REPOSITORY_AUDIT.md`.

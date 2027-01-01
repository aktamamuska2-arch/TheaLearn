# THEALEARN — ARCHITECTURE BASELINE REPORT

> **HISTORICAL SNAPSHOT (2026-12-18):** Dokumen ini dipertahankan sebagai arsip baseline historis P0–P1 (`v1.7`, 15 file test / 154 test). Angka file, baris, dan status temuan tidak lagi mencerminkan kondisi repositori terkini. Untuk audit dan blueprint refactoring aktif, rujuk `Doc/THEALEARN_COMPREHENSIVE_REPOSITORY_AUDIT.md`.

**Audit Date:** 2026-12-18  
**Baseline Release:** P0 + P1 (`v1.7` — Learning Recovery System)  
**Git Metadata:** **Tidak tersedia** — workspace sandbox ini tidak memiliki direktori `.git` (`git status` mengembalikan `fatal: not a git repository`). Semua inspeksi dilakukan langsung terhadap working tree aktual.  
**Verified Baseline Tests:** `npm test` → **154 pass, 0 fail, 35 suites** (7.4s, runner `tsx --test tests/*.test.ts`).

---

## 1. Existing Architecture Overview
- **Runtime & Stack (`package.json`):**
  - Frontend: React `19.0.1`, Vite `8.3.0`, Tailwind CSS `v4.3.3`, TypeScript `7.0.2`, `lucide-react`, `motion`, `katex`, `three`, `@excalidraw/excalidraw`, `pdfjs-dist`, `fflate`.
  - Backend: Express `4.21.2` (`server.ts`, 2,878 lines) serving Vite middleware in dev (`NODE_ENV=development` or missing `dist/index.html`) or static `dist/` in prod, bound to `0.0.0.0:3000`.
  - AI SDK & Extraction: `@google/genai` `2.4.0`, `multer` `2.5.0` (15 MB memoryStorage), `mammoth`, `pdf-parse`, `youtube-transcript`.
  - Testing: Node built-in `node:test` via `tsx --test tests/*.test.ts` (15 test files). **Tidak ada** jsdom/Playwright/headless browser terpasang.
- **Model Penggunaan:** Single-user, local-first (browser storage + optional server proxy untuk AI API & ekstraksi dokumen/URL). Tidak ada sistem akun/authentication (dan tidak boleh ditambahkan tanpa kebutuhan).
- **State Management:** React state terpusat di `src/App.tsx` (3,917 lines) dengan `updateActiveSet` / `updateSetById`, disinkronkan ke `src/utils/storage.ts`.
- **Desain Visual:** Tema gelap Obsidian Editorial (`#111214` canvas, `#0E0F11` drawer/panel, `#17191C` surface, `#272A30`/`#343840` borders, `#E8A838` amber accent, `#34D399` emerald, `#F87171` coral, `#60A5FA` sky, `#FBBF24` warn).

---

## 2. Existing Feature Inventory (P0 & P1 Audit)

| Area | Status Aktual | File Utama | Catatan Audit |
|---|---|---|---|
| **Source Ingestion & Segmentation** | **Ada (P0)** | `src/utils/sourceSegmentation.ts`, `documentHierarchy.ts`, `clientFileExtractor.ts`, `server.ts` | Mendukung PDF/DOCX/TXT/YouTube/URL/Vision; `CanonicalSourceSegment` & `ProcessingManifest` sudah tersedia. |
| **Knowledge Graph (KG)** | **Ada (P0/v2)** | `src/utils/knowledgeGraph.ts` (3,103 lines) | `KG_SCHEMA_VERSION = 2`, 12 `KnowledgeRelationshipType`, 11 `KnowledgeEntityType`, `ConceptIdentityRegistry`, `validateKnowledgeGraphIntegrity`, `evaluateKnowledgeGraphReadiness`, `auditKnowledgeGraphCoverage`, `migrateKnowledgeGraphSchema`, `findPrerequisiteAncestors`, `identifyRootPrerequisiteGap`. **Gap P2:** `generateKgNodeId` berbasis slug judul (bukan ID independen judul saat rename); belum ada `reconcileConceptIdentities` lintas regenerasi dengan `unresolvedMappings`; `bindStudyGuideSectionsToGraph` mengisi `sectionId` fallback `sec-${idx+1}` (posisional) dan masih menimpa `relatedStudyGuideSectionIndex` (single index, bukan many-to-many eksplisit); belum ada `computeChangeImpactPlan` / incremental invalidation per konsep/section; `computeKnowledgeCoverageReport` unit-based terpadu perlu melengkapi audit chapter existing. |
| **Mind Map** | **Ada (P0)** | `src/components/MindMapView.tsx` (751 lines), `convertKnowledgeGraphToMindMap` | Sudah memproyeksikan `kgNodeId`, `relationType`, `evidenceCount`, `prerequisiteIds`. **Gap P2:** Baris 171 menganggap `!e.relationType` sebagai prasyarat; belum menampilkan kategori semantik `semantic_association` secara terpisah; navigasi Study Guide hanya memakai `studyGuideSectionIndex` tunggal; metadata visual layout/collapsed belum dipisahkan secara eksplisit. |
| **Study Guide** | **Ada (P0/P1)** | `src/components/StudyGuideView.tsx` (1,732 lines), `studyGuideAudit.ts` | Kaya elemen adaptif (`summary`, `deepExplanation`, `mechanismOrDerivation`, `keyPoints`, `workedExamples`, `commonPitfalls`, `synthesisNote`, `glossary`, visual, `conceptIds`, `prerequisiteIds`, `evidenceIds`, `relatedSectionIds`). **Gap P2:** `sectionId` belum dijamin non-posisional; belum ada UI coverage unit-based/status stale per section. |
| **Source Grounding & Evidence** | **Ada (P0/P1)** | `src/utils/evidenceVerification.ts`, `sourceGrounding.ts`, `SourceGroundingSplitDrawer.tsx` | Verifikasi deterministik terhadap halaman materi sudah berjalan (termasuk guard honesty P1). |
| **Question Reconciliation & P1 Recovery** | **Ada (P0/P1)** | `src/utils/questionReconciliation.ts`, `src/utils/learningRecovery.ts` (1,074 lines), `QuestionLearningContextDrawer.tsx` (1,123 lines) | `resolveQuestionLearningContext`, `resolveStudyGuideFocus`, `buildContextualDrillRequestParams`, `mergeDrillQuestionsSafely`, `shouldAcceptAsyncRecoveryResult` sudah berjalan & teruji (26 tes P1). |
| **Feynman Coach** | **Ada (Reuse P5)** | `src/components/FeynmanCoachPanel.tsx` (440 lines) | Multi-turn dengan AI, evaluasi `scoreClarity`/`scoreLogic`/`scoreAnalogy`/`statusLabel` (`needs_depth`, `logic_leap`, `memorized_only`, `analogy_flaw`, `mastered`). **Gap P5:** Tidak menyimpan canonical `conceptIds` dan tidak memancarkan `LearningEvidenceEvent` bersama. |
| **Flashcards** | **Ada (Reuse P5/P6)** | `src/components/FlashcardsView.tsx` (404 lines) | Flip card, manual add, Anki/CSV import/export, status `new`/`learning`/`known`. **Gap P5/P6:** `FlashcardItem` tidak punya `conceptIds?`; belum memancarkan `LearningEvidenceEvent`; belum ada spaced repetition per konsep atau review queue. |
| **Mistake Notebook & Weak-Spot Drill** | **Ada (Reuse P3/P7)** | `src/components/MistakeNotebookView.tsx` (458 lines), `src/constants/misconceptions.ts` (413 lines) | Mencatat soal salah dengan `misconceptionTags` domain-spesifik (Kimia & Inggris). **Gap P3:** Belum ada 8-kategori error taxonomy lintas domain, pemisahan `observedEvidence`/`aiInterpretation`/`diagnosis`, confidence-aware guardrail (1 salah ≠ misconception), atau kontrol override pengguna. |
| **Mini Labs & Deterministic Engines** | **Ada (Reuse P5)** | `CalculusMiniLabModal`, `ChemistryMiniLabModal`, `EnglishMiniLabModal`, `calculusEngine.ts`, `chemistryEngine.ts`, `matrixEngine.ts`, `englishEngine.ts` | Tersedia untuk verifikasi matematis/kimia/matriks/bahasa tanpa mengarang angka. |
| **Learner Profile** | **Ada (Reuse P3/P4/P7)** | `src/utils/learnerProfile.ts` (377 lines) | Menghitung `weakTopics`, `dominantMisconceptions`, `feynmanGaps`, `correctStreak`/`wrongStreak`, `conceptMastery` sederhana (akurasi `%`), dan `rootPrerequisiteGaps`. **Gap P7:** Hanya akurasi sederhana (bukan multi-dimensi, tanpa `confidence`/`consistency`/`trend`/`insufficient_evidence`/bottleneck 3-tingkat/histori snapshot/kontrol learner). |
| **AI Provider Orchestration** | **Ada (Audit P8)** | `src/utils/aiProvider.ts`, `customProvider.ts`, `customRateLimiter.ts`, `modelHealth.ts`, `slotState.ts`, `src/services/coarenaService.ts` | 6-slot failover (Coarena, Groq, Gemini, Custom OpenAI/Anthropic), rate limiter, model health, cooldown, `AbortController`, retry terbatas. **Gap P8:** Belum ada layer validasi terpadu (`aiResponseValidator.ts`) untuk output AI P3/P4/P5 sebelum disimpan ke store kanonik. |
| **Storage & Export/Import** | **Ada (Audit/Hardening P8)** | `src/utils/storage.ts` (558 lines), `storageQuota.ts` (205 lines), `nativeBinaryStore.ts` (862 lines), `exportImport.ts` (502 lines), `StorageManagerModal.tsx` (385 lines) | IndexedDB gzip-compressed + OPFS/Zero-Copy blob deduplication + bounded localStorage cache (800 KB) + UI quota manager + orphan cleanup + ZIP/JSON export/import. **Gap P8:** `writeCompressedIdbNow` menelan error (`console.warn` saja); `AVAILABLE_MODELS` tanpa TTL; belum ada `schemaMigration.ts` berversi untuk `StudySet` (saat ini hanya KG); `parseImportedStudySetJson` men-drop field P2–P8 jika tidak ditambahkan; `importStudySetZip` belum cek zip-slip path traversal / batas ukuran dekompresi. |

---

## 3. Existing Data Flow
1. **Ingestion:** User uploads/pastes/fetches material → `server.ts` (`/api/extract/*`, `/api/research/*`) atau `clientFileExtractor.ts` → `StudySet.materials` + binary vault (`nativeBinaryStore.ts`).
2. **Knowledge Building:** `coarenaService.ts` → `knowledgeGraph.ts` (`mergeExtractedGraphChunks`, `validateKnowledgeGraphIntegrity`, `evaluateKnowledgeGraphReadiness`) → `convertKnowledgeGraphToMindMap` → `bindStudyGuideSectionsToGraph`.
3. **Assessment:** `SmartStudyView` / `TestView` → `handleAnswerQuestion` di `src/App.tsx:1838` → update `barCompleted`/`xpPercent`/`masteryStars` (gamifikasi), `mistakes`, `updateKnowledgeGraphMastery` (sederhana), lalu `updateActiveSet` → `saveStudySets` (IDB gzip + bounded localStorage).
4. **Learning Recovery (P1):** User clicks `Pelajari / Cek Asal` → `QuestionLearningContextDrawer` → `resolveQuestionLearningContext` → buka `StudyGuideView` (fokus section), `SourceGroundingSplitDrawer`, atau `launchConceptDrill`.

---

## 4. Relevant Service & Component Map
- **Core State & Wiring:** `src/App.tsx`, `src/types.ts`
- **Knowledge & Recovery:** `src/utils/knowledgeGraph.ts`, `src/utils/learningRecovery.ts`, `src/utils/questionReconciliation.ts`, `src/utils/evidenceVerification.ts`, `src/utils/sourceSegmentation.ts`
- **Learner & Mistakes:** `src/utils/learnerProfile.ts`, `src/constants/misconceptions.ts`
- **Persistence & IO:** `src/utils/storage.ts`, `src/utils/storageQuota.ts`, `src/utils/exportImport.ts`, `src/utils/nativeBinaryStore.ts`, `src/utils/compression.ts`, `src/components/StorageManagerModal.tsx`
- **AI & Network:** `server.ts`, `src/services/coarenaService.ts`, `src/utils/aiProvider.ts`, `src/utils/customProvider.ts`, `src/utils/customRateLimiter.ts`, `src/utils/modelHealth.ts`, `src/utils/jsonResilient.ts`, `src/utils/abort.ts`
- **Views:** `SmartStudyView.tsx`, `TestView.tsx`, `StudyGuideView.tsx`, `MindMapView.tsx`, `FlashcardsView.tsx`, `MistakeNotebookView.tsx`, `FeynmanCoachPanel.tsx`, `QuestionLearningContextDrawer.tsx`, `DeepResearchView.tsx`, `ExcalidrawWhiteboardPanel.tsx`

---

## 5. Existing Data Models (`src/types.ts`)
- `StudySet` (line 1299): belum memiliki `studySetSchemaVersion`, `learningEvidence`, `diagnoses`, `activeLearningSessions`, `retentionStates`, `masteryRecords`, `masteryHistory`, `learnerGoals`, `interventionHistory`.
- `KnowledgeNode` (line 1070): memiliki `id`, `label`, `canonicalName`, `aliases`, `definition`, `prerequisiteConceptIds`, `masteryScore`, `relatedStudyGuideSectionIndex` (single index).
- `StudyGuideSection` (line 865): memiliki `sectionId?`, `conceptIds?`, `prerequisiteIds?`, `evidenceIds?`, `relatedSectionIds?`, `workedExamples?`, `commonPitfalls?`, `mechanismOrDerivation?`, `deepExplanation?`.
- `StudyGuideData` (line 910): belum memiliki `conceptSectionBindings?` eksplisit atau `staleSectionIds?`.
- `MindMapNode` (line 1224): memiliki `id`, `kgNodeId?`, `studyGuideSectionIndex?` (belum `studyGuideSectionId?` / `studyGuideSectionIds?`).
- `FlashcardItem` (line 820): belum memiliki `conceptIds?`.
- `FeynmanSession` (line 1565): belum memiliki `conceptIds?`.

---

## 6. Identified Architectural, Reliability & Security Risks

### Security Findings (Audit Tier 3 — Diperbaiki pada Tahap Awal/P8)
1. **[HIGH] Hex IPv4-mapped IPv6 bypass pada `isPrivateIpAddress` (`server.ts:725-735`):** `URL` menormalisasi `http://[::ffff:127.0.0.1]` menjadi `[::ffff:7f00:1]`. `net.isIP('7f00:1')` mengembalikan `0` (bukan `4`), sehingga lolos pengecekan loopback/link-local pada `/api/research/fetch-url` dan resolusi DNS (serta custom base URL via DNS). **Fix:** Decode bentuk hex IPv4-mapped IPv6 (`::ffff:XXXX:XXXX`) dan cek `isPrivateIpv4` (juga blokir bentuk `0:0:0:0:0:ffff:...` dan `64:ff9b::` NAT64).
2. **[MEDIUM] Silent fallback `sk-` API key ke DeepSeek saat `x-ai-base-url` invalid (`server.ts:151-166`):** Ketika user mengirim key berawalan `sk-` (mis. OpenAI/Anthropic) dengan `x-ai-base-url` tidak valid, `customUrlError` ditekan dan `baseUrl` diam-diam dialihkan ke `https://api.deepseek.com/v1`, berisiko mengirim API key ke host yang tidak dimaksudkan. **Fix:** Selalu kembalikan `customUrlError` kapan pun header `x-ai-base-url` eksplisit diberikan tetapi gagal validasi.
3. **[MEDIUM] Dynamic `href={src.url}` tanpa validasi protokol (`DeepResearchView.tsx:1112,1153,1238,1279`, `ExcalidrawWhiteboardPanel.tsx:582,601`, `server.ts:1244,1294`):** Kedua komponen sudah memakai `rel="noopener noreferrer"`, tetapi tidak menolak skema `javascript:`/`data:` jika berasal dari data terimpor atau feed RSS (Bing/Google News di `server.ts` tidak memfilter `http://`/`https://`). **Fix:** Tambah helper `toSafeHttpUrl()` di frontend & filter protokol pada RSS fallback `server.ts`.
4. **[MEDIUM] `importStudySetZip` tanpa validasi path traversal & batas dekompresi (`src/utils/exportImport.ts:245-270`):** `fflate.unzipSync` mengekstrak seluruh isi tanpa memeriksa segmen `..` / path absolut / batas total byte. **Fix:** Tolak entry dengan `..` atau prefix `/`/`\\`, cek batas ukuran file/manifest, dan gunakan filter/size cap.
5. **[LOW] Missing timeouts, query length cap, security headers & error leakage (`server.ts`):**
   - `/api/extract/youtube` (`2540`) & `/api/coarena/feedback` (`2442`) `fetch` tanpa timeout.
   - `/api/research/search` (`2718`) tidak membatasi panjang `query`.
   - `/api/extract/file` (`2517`) & global `/api` error handler (`2837`) mengembalikan `error.message` mentah pada 500.
   - Belum ada header `X-Content-Type-Options: nosniff` dan `Referrer-Policy: no-referrer` (Catatan: jangan set `X-Frame-Options: DENY/SAMEORIGIN` agar AI Studio preview iframe tetap bekerja).
   - `x-ai-base-url` DNS rebinding/redirect sudah dijaga (`redirect: 'error'` pada custom upstream, `redirect: 'manual'` pada `safeFetchWithRedirects`).
6. **[TRANSITIVE] `bun audit` (11 temuan transitive):** `katex@0.16.47` & `lodash-es@4.17.21` (di dalam `@excalidraw/excalidraw > mermaid`) serta `nanoid` (di dalam `@excalidraw/excalidraw`, `postcss`, `autoprefixer`, `vite`). Dependency langsung `katex` sudah `0.19.1`. Dicatat sebagai `Needs Follow-Up` (tidak memaksa upgrade major berisiko mematahkan Excalidraw/Vite).

### Reliability & Architecture Risks
- **Silent persistence failure (`storage.ts:86, 275`):** Error tulis IndexedDB hanya di-`console.warn`. Perlu reporter error eksplisit (`onStorageError` / `getLastStorageError`).
- **Positional section IDs (`knowledgeGraph.ts:2552, 2560`):** `sec-${idx+1}` berubah saat urutan section diacak sebelum disimpan; perlu ID berbasis konten stabil (`sec_<hash>`).
- **Single-index concept link (`KnowledgeNode.relatedStudyGuideSectionIndex`):** Tidak mendukung 1 konsep ↔ banyak section secara eksplisit.
- **No `StudySet` schema versioning (`storage.ts`, `exportImport.ts`):** Risiko kehilangan data saat field baru ditambahkan atau file lama diimpor.

---

## 7. Existing Test Coverage
15 file tes di `tests/` (35 suites, 154 tests, semua lulus):
`adaptiveZeroWaitPipeline`, `aiProviderFailover`, `architectureResilience`, `calculusEngine`, `customRateLimiter`, `katexGate`, `knowledgeGraphArchitecture`, `matrixEngine`, `p0IntegrityAndReconciliation`, `p1LearningRecovery`, `questionAuditPipeline`, `smartStudyNav`, `storageAndHierarchy`, `studyGuideAuditCouncil`, `substanceFilter`.

---

## 8. Required Changes for P2–P8 (Minimal & Cohesive)
- **Hardening awal (P8-08 kritis):** Patch `server.ts`, `DeepResearchView.tsx`, `ExcalidrawWhiteboardPanel.tsx`, `exportImport.ts`, tambah `src/utils/safeUrl.ts` (atau taruh di utilitas kecil).
- **P2:** Tambah `src/utils/knowledgeArchitecture.ts` (companion modular agar `knowledgeGraph.ts` 3,103 baris tetap ramping), update `src/types.ts`, integrasi ringan ke `knowledgeGraph.ts`, `learningRecovery.ts`, `MindMapView.tsx`, `StudyGuideView.tsx`, `App.tsx`.
- **P3 + Shared Evidence:** Tambah `src/utils/learningEvidence.ts` dan `src/utils/learningDiagnosis.ts` (reuse `misconceptions.ts` & `knowledgeGraph.ts`), wire ke `App.tsx`, `QuestionLearningContextDrawer.tsx`, `MistakeNotebookView.tsx`.
- **P4:** Tambah `src/utils/adaptiveOrchestrator.ts` (hybrid 3-layer), wire ke `SmartStudyView.tsx` (post-answer compact card), `QuestionLearningContextDrawer.tsx`, `App.tsx`.
- **P5:** Tambah `src/utils/activeLearning.ts` & `src/components/ActiveLearningDrawer.tsx` (reuse `FeynmanCoachPanel.tsx`, `workedExamples`, KG edges, dan deterministic engines), tag `FlashcardItem.conceptIds?` & `FeynmanSession.conceptIds?`.
- **P6:** Tambah `src/utils/knowledgeRetention.ts` (SM-2 klasik terverifikasi + review queue + KG-aware interleaving), wire ke `FlashcardsView.tsx` (sub-panel `Jadwal Review Konsep`) & `App.tsx` & `adaptiveOrchestrator.ts`.
- **P7:** Tambah `src/utils/masteryAnalytics.ts` & `src/components/MasteryAnalyticsPanel.tsx`, integrasikan sebagai sub-tab `Penguasaan & Analitik` di `MistakeNotebookView.tsx` & wire ke `App.tsx`.
- **P8:** Tambah `src/utils/schemaMigration.ts` & `src/utils/aiResponseValidator.ts`, perbaiki error reporting & cache TTL di `storage.ts`, integrasikan migrasi & preservasi field di `exportImport.ts`, tambah `tests/p8ReliabilityAndMigration.test.ts`.

---

## 9. Features That MUST Be Reused
- `src/utils/knowledgeGraph.ts` (canonical KG, `ConceptIdentityRegistry`, `findPrerequisiteAncestors`, `validateKnowledgeGraphIntegrity`, `evaluateKnowledgeGraphReadiness`, `convertKnowledgeGraphToMindMap`, `migrateKnowledgeGraphSchema`).
- `src/utils/learningRecovery.ts` & `QuestionLearningContextDrawer.tsx` (P1 recovery & `shouldAcceptAsyncRecoveryResult`).
- `src/utils/questionReconciliation.ts` & `src/utils/evidenceVerification.ts`.
- `src/constants/misconceptions.ts` (domain-specific tags sebagai sinyal tambahan untuk P3).
- `src/components/FeynmanCoachPanel.tsx` (Explain Back).
- `src/components/FlashcardsView.tsx` & `MistakeNotebookView.tsx` & `StudyGuideView.tsx` & `MindMapView.tsx` (UI hosts tanpa tab baru).
- `src/utils/storage.ts`, `storageQuota.ts`, `nativeBinaryStore.ts`, `StorageManagerModal.tsx`.
- `src/utils/aiProvider.ts`, `customProvider.ts`, `customRateLimiter.ts`, `modelHealth.ts`, `jsonResilient.ts`, `abort.ts`.

## 10. Features That MUST NOT Be Duplicated
- Tidak membuat canonical concept store/ID kedua.
- Tidak membuat storage quota manager baru.
- Tidak membuat komponen Feynman baru yang terpisah dari `FeynmanCoachPanel`.
- Tidak membuat tab navigasi top-level baru.
- Tidak mengganti runner test `tsx --test`.

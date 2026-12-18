# THEALEARN — P2–P8 EXECUTION JOURNAL & RECOVERY CHECKPOINT

> **Aturan Status (Strict):** Hanya gunakan `NOT STARTED` | `IN PROGRESS` | `BLOCKED` | `IMPLEMENTED` | `TESTED` | `VERIFIED`.  
> Sebuah task hanya boleh `VERIFIED` setelah implementasi diperiksa **dan** pengujian relevan dijalankan dengan hasil valid.

## Overall Status
`VERIFIED` — Seluruh fase P2–P8 (`v2.0`) beserta revisi terarah P5–P7 & integritas bukti (`v2.1`, termasuk skema `StudySet` v3, klasifikasi bukti 3 kategori + `legacy_unverified`, *distractor engineering*, redesign P5 bebas kewajiban menulis, hardening SM-2 anti-inflasi, dan *Estimated Mastery* `heuristic-v2`) telah diimplementasikan dan diverifikasi pada baseline lokal.

## Current Phase
`v2.1` (Revisi P5–P7 & Integritas Bukti) — seluruh fase P2–P8 dan `REV-00`–`REV-09` berada pada status `VERIFIED` (dengan catatan batasan non-blocking di bagian Known Bugs / Limitations).

## Current Task
`REV-09` — Laporan Akhir & Sinkronisasi Dokumen `v2.1` (`VERIFIED`).

## Phase & Task Status Matrix

### Roadmap & Baseline
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `DOC-01` | Save Stage 1 initial roadmap & progress journal | `VERIFIED` | Tersimpan di `docs/roadmap/P2-P8_EXECUTION_PLAN.md` & `P2-P8_PROGRESS.md`. |
| `DOC-02` | Repository audit & architecture baseline | `VERIFIED` | Tersimpan di `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md`. |

### P2 — Knowledge Architecture & Study Guide Evolution
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `P2-01` | Audit Knowledge Graph, Mind Map, and Study Guide | `VERIFIED` | Tercatat di `THEALEARN_ARCHITECTURE_BASELINE.md`. |
| `P2-02` | Explicit Relationship Semantics & Canonical KG Layer | `VERIFIED` | `classifyRelationshipSemantics`, `isLearningDependencyEdge`, `RELATIONSHIP_CATEGORY_LABELS` di `src/utils/knowledgeArchitecture.ts`. |
| `P2-03` | Stable Concept Identity & Confidence-Aware Reconciliation | `VERIFIED` | `ensureStableConceptIds`, `renameConceptPreservingIdentity`, `reconcileConceptIdentities`, `rewriteConceptReferences`. |
| `P2-04` | Stable Study Guide Section Mapping (Many-to-Many) | `VERIFIED` | `ensureStableStudyGuideSectionIds`, `buildConceptSectionBindings`, `resolveSectionIndexByIdOrFallback`, `resolveSectionsForConcept`, `resolveConceptsForSection`. |
| `P2-05` | Mind Map Visual Projection Separation | `VERIFIED` | `projectKnowledgeGraphToMindMap`; `MindMapView.tsx` memakai klasifikasi semantik ketat & filter `association`. |
| `P2-06` | Unit-Based Knowledge Coverage & Completeness | `VERIFIED` | `computeKnowledgeCoverageReport` + banner cakupan di `StudyGuideView.tsx`. |
| `P2-07` | Incremental Regeneration & Dependency-Aware Invalidation | `VERIFIED` | `computeChangeImpactPlan`, `applyIncrementalConceptUpdate`, lencana `Perlu disegarkan` pada bagian stale. |

### P3 — Learning Diagnosis Engine
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `P3-01` | Shared Learning Evidence Foundation | `VERIFIED` | `src/utils/learningEvidence.ts` (cap 2.500 event, idempoten, pemisahan ketat non-evaluatif). |
| `P3-02` | Extensible Error Taxonomy & Classification Rules | `VERIFIED` | `ERROR_TAXONOMY_REGISTRY` (8 kategori) di `src/utils/learningDiagnosis.ts`. |
| `P3-03` | Evidence-Based Deterministic Diagnosis Engine | `VERIFIED` | `diagnoseLearningDifficulty` dengan `missingSignals` eksplisit dan guardrail single-error (tidak pernah `CONFIRMED`). |
| `P3-04` | Optional AI Diagnosis Enrichment (Validated) | `VERIFIED` | `enrichDiagnosisWithAI` tervalidasi dan dibatasi untuk error tunggal jarang (cap 0.45). |
| `P3-05` | Diagnosis History, Pattern Analysis & User Override | `VERIFIED` | `summarizeDiagnosisHistory` (half-life 14 hari) & `applyDiagnosisOverride` (menjaga `observedEvidence` utuh). |
| `P3-06` | UI Integration (Assessment, Drawer, Mistake Notebook) | `VERIFIED` | Terhubung di `src/App.tsx`, `QuestionLearningContextDrawer.tsx`, dan `MistakeNotebookView.tsx` (dengan override inline). |

### P4 — Adaptive Learning Orchestrator
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `P4-01` | Intervention Contract & Policy Matrix | `VERIFIED` | Tipe `AdaptiveInterventionRecommendation` & `AdaptiveInterventionFeedback` di `src/types.ts`. |
| `P4-02` | Layer A: Deterministic Candidate Generator & Prioritizer | `VERIFIED` | `generateDeterministicCandidates` & `buildFallbackIntervention` di `src/utils/adaptiveOrchestrator.ts`. |
| `P4-03` | Layer B: Bounded AI Context Interpretation Hook | `VERIFIED` | `refineInterventionWithAI` dibatasi hanya pada ID kandidat valid. |
| `P4-04` | Layer C: Recommendation Validator | `VERIFIED` | `validateInterventionRecommendation` + `orchestrateNextInterventionAsync`. |
| `P4-05` | User Agency & Feedback Tracking | `VERIFIED` | `getNextAlternativeIntervention` & `recordInterventionFeedback` (accepted/skipped/dismissed/alternative_requested). |
| `P4-06` | Contextual UI Integration | `VERIFIED` | Bilah "Langkah Berikutnya" di `SmartStudyView.tsx` & `QuestionLearningContextDrawer.tsx` melalui `App.tsx`. |

### P5 — Integrated Active Learning Experience
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `P5-01` | Audit Existing Learning Features for Reuse | `VERIFIED` | `FeynmanCoachPanel` dipakai ulang langsung untuk `explain_back`. |
| `P5-02` | Common Activity Context Contract, Registry & Eligibility | `VERIFIED` | `ACTIVITY_REGISTRY`, `checkActivityEligibility`, `createActiveLearningContext` di `src/utils/activeLearning.ts`. |
| `P5-03` | Explain Back & Guided Application Workflows | `VERIFIED` | `FeynmanCoachPanel` diperluas `targetConceptIds`/`onEvaluationRecorded`; 5 tahap `buildGuidedApplicationSteps`. |
| `P5-04` | Conceptual Contrast, Predict & Explore, Transfer Challenge | `VERIFIED` | Kontras hanya berbasis koneksi KG; Predict & Explore mengunci jawaban hingga prediksi ditulis dan hanya memakai artefak terverifikasi; 3 tier transfer. |
| `P5-05` | ActiveLearningDrawer & Assessment-Progress Preservation | `VERIFIED` | Slide-over overlay `src/components/ActiveLearningDrawer.tsx` dipasang di `App.tsx` tanpa melepas `SmartStudyView`/`TestView`. |
| `P5-06` | Flashcards & Existing Mode Evidence Tagging | `VERIFIED` | `FlashcardsView.tsx` mendukung penautan konsep KG & callback `onFlashcardReviewed`; `FeynmanCoachPanel`, Smart Study, dan Test memancarkan event bukti. |
| `P5-07` | P4 ↔ P5 Integration & E2E Activity Verification | `VERIFIED` | `handleExecuteIntervention` di `App.tsx` & pengujian `tests/p5ActiveLearning.test.ts` + `tests/p8ReliabilityAndMigration.test.ts`. |

### P6 — Knowledge Retention System
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `P6-01` | SM-2 Engine & Per-Concept Retention State | `VERIFIED` | `src/utils/knowledgeRetention.ts` (`sm2-v1`, `stateVersion: 1`, tanpa dependensi baru). |
| `P6-02` | Multi-Format Retrieval Outcome Mapping | `VERIFIED` | `mapEvidenceToRetrievalQuality` (MCQ dibatasi 4, konstruktif/Feynman/transfer hingga 5, non-retrieval diabaikan). |
| `P6-03` | Explainable Review Queue | `VERIFIED` | `buildReviewQueue` dengan alasan transparan (overdue, risiko lupa, lapse, prasyarat, prioritas). |
| `P6-04` | Graph-Aware Interleaved Practice Selector | `VERIFIED` | `selectInterleavedConcepts` hanya mengambil konsep terhubung di KG. |
| `P6-05` | Persistence, Identity Resilience & P4 Integration | `VERIFIED` | Disimpan pada `StudySet.retentionStates`, disinkronkan via `learningSync.ts`, dipertahankan saat ekspor/impor. |
| `P6-06` | Contextual Review Queue UI | `VERIFIED` | Panel `Jadwal Review Konsep (SM-2)` di `FlashcardsView.tsx` dengan keterangan eksplisit jadwal review ≠ skor penguasaan. |

### P7 — Mastery Analytics & Learner Control
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `P7-01` | Evidence-Based Concept Mastery Estimator | `VERIFIED` | `computeAllConceptMastery` & `computeConceptMastery` di `src/utils/masteryAnalytics.ts` (O(N+E), mengabaikan event non-evaluatif & XP/bintang/level). |
| `P7-02` | Prerequisite Bottleneck Analysis | `VERIFIED` | `analyzePrerequisiteBottlenecks` & status bottleneck 5 tingkat. |
| `P7-03` | Historical Progression Snapshots | `VERIFIED` | `recordMasterySnapshot` (throttle 5 menit, batas 90 snapshot). |
| `P7-04` | Explainable Mastery Narrative Generator | `VERIFIED` | `generateMasteryExplanation` (ID/EN) menyertakan nama konsep, status, jumlah bukti, sesi, dan prasyarat lemah. |
| `P7-05` | Learner Control Model | `VERIFIED` | `LearnerGoalPreferences`, `togglePriorityConcept`, `toggleTargetConcept`, override diagnosis, & tombol re-assessment. |
| `P7-06` | MasteryAnalyticsPanel UI Integration | `VERIFIED` | `src/components/MasteryAnalyticsPanel.tsx` di dalam sub-tab `Penguasaan & Analitik` pada `MistakeNotebookView.tsx`. |
| `P7-07` | Cross-Phase Integration (P3/P4/P5/P6 ↔ P7) | `VERIFIED` | `src/utils/learningSync.ts` & wiring penuh di `src/App.tsx`. |

### P8 — Platform Reliability & Engineering Hardening
| Task ID | Title | Status | Notes |
|---|---|---|---|
| `P8-01` | Storage Architecture Audit & Quota Integration | `VERIFIED` | Pelaporan error kuota/tulis (`onStorageError`, `getLastStorageError`, `clearLastStorageError`) di `src/utils/storage.ts` & banner peringatan di `StorageManagerModal.tsx`. |
| `P8-02` | Data Lifecycle & Bounded Cache Policy | `VERIFIED` | TTL 6 jam untuk `AVAILABLE_MODELS` (kompatibel format array lama) & `clearExpiredCaches` yang menjaga `STUDY_SETS` dan riwayat belajar. |
| `P8-03` | Versioned Schema Migration & Backward Compatibility | `VERIFIED` | `src/utils/schemaMigration.ts` (`CURRENT_STUDY_SET_SCHEMA_VERSION = 2`), idempoten, penyelamatan korupsi parsial (`partial`), preserving P2 node metadata. |
| `P8-04` | AI Provider Orchestration Audit (1–2 Key Predictability) | `VERIFIED` | Diperbaiki di `server.ts` agar kunci `sk-` tidak diam-diam dialihkan ke DeepSeek ketika `x-ai-base-url` eksplisit tidak valid. |
| `P8-05` | AI Response Validation Layer | `VERIFIED` | `src/utils/aiResponseValidator.ts` (`parseJsonResilient`, batas 120.000 karakter, validasi kategori/rentang/ID/duplikat). |
| `P8-06` | Concurrency, Cancellation & Stale-Response Rejection | `VERIFIED` | `createVersionedRequestGuard` + integrasi `AbortController` & timeout server (`AbortSignal.timeout`). |
| `P8-07` | Performance Evaluation (Evidence-Based) | `VERIFIED` | 500 konsep + 2.000 event bukti diproses dalam ~15 ms (< 1.000 ms target) pada pengujian Node. |
| `P8-08` | Security Audit & Remediation | `VERIFIED` | `src/utils/safeUrl.ts`, hardening `server.ts`, sanitasi tautan eksternal di `DeepResearchView.tsx` & `ExcalidrawWhiteboardPanel.tsx`, validasi jalur/ukuran ZIP di `exportImport.ts`. Temuan transitif dependensi dicatat sebagai tindak lanjut di `walkthrough.md`. |
| `P8-09` | Cross-Phase Integration, Workflow E2E & Failure Tests | `VERIFIED` | `tests/p8ReliabilityAndMigration.test.ts` (13-step E2E, 9 skenario kegagalan, SSR smoke test 4 komponen UI, unit PoC keamanan). |
| `P8-10` | Final Verification, PRD Sync & Execution Report | `VERIFIED` | `npm test` 204/204, `tsc --noEmit` 0 error, `vite build` sukses, smoke check HTTP & PoC langsung, `DOKUMENTASI_SISTEM_PRD.md` & `walkthrough.md` diperbarui. |

### `v2.1` — P5–P7 Redirection & Evidence Integrity Revision
> Detail lengkap tercatat pada `docs/roadmap/P5-P7_REVISION_PLAN.md` dan `docs/roadmap/P5-P7_REVISION_REPORT.md`. *(Catatan: `docs/roadmap/P5-P7_EXECUTION_PLAN.md` tidak ada pada repositori ini.)*

| Task ID | Title | Status | Notes |
|---|---|---|---|
| `REV-00` | Audit aktual P5–P7 & modul pendukung | `VERIFIED` | Seluruh modul inti P3–P7, migrasi, dan UI dibaca langsung sebelum edit kode. |
| `REV-01` | Penyusunan `docs/roadmap/P5-P7_REVISION_PLAN.md` | `VERIFIED` | 10 bagian wajib + checkpoint progres dibuat sebelum implementasi. |
| `REV-02` | Skema `LearningEvidence` 3 kategori + allowlist + Feynman guard + arsip pruning | `VERIFIED` | `telemetry` / `self_report` / `evaluated_performance` / `legacy_unverified`, `isEvaluatedPerformanceEvent`, `feynman-rubric-v2`, `appendEvidenceWithArchive`. |
| `REV-03` | Migrasi skema `StudySet` v3 & ekspor/impor | `VERIFIED` | `CURRENT_STUDY_SET_SCHEMA_VERSION = 3`; data lama 100% dipertahankan; rebuild `retentionStates` & `masteryRecords` saat ada penurunan ke `legacy_unverified`; idempoten. |
| `REV-04` | Distractor engineering & kompatibilitas P3/P4 | `VERIFIED` | `src/utils/distractorEngineering.ts` (10 kategori, validator 8 kriteria, interpretasi tentatif `possible`); `learningDiagnosis.ts` & `adaptiveOrchestrator.ts` diselaraskan. |
| `REV-05` | Redesign P5 (*choice-first*, tanpa penulisan wajib) | `VERIFIED` | *Rapid Guided Problem Solving*, *Conceptual Contrast* (label tersamar), *Predict & Explore* (opsi/honest open), *Transfer Challenge* (soal berbeda/honest open), *Explain Back* opsional. |
| `REV-06` | Hardening P6 SM-2 & sync | `VERIFIED` | Guard hint/exposure/reliability, penghapusan cabang usang `'error_correction'`, anti-inflasi soal identik (`dampenedRepeat`), `rebuildRetentionStatesFromEvidence`. |
| `REV-07` | Refinement P7 *Estimated Mastery* & wiring `App.tsx` | `VERIFIED` | `MASTERY_MODEL_METADATA` (`heuristic-v2`, `isEmpiricallyCalibrated: false`), bobot menurun item identik, filter KG kanonis, lencana provenance, wiring multi-event. |
| `REV-08` | Pengujian & verifikasi `v2.1` | `VERIFIED` | `npm test` 215/215 lulus (54 suite), `tsc --noEmit` 0 error, `vite build` sukses, HTTP smoke check 6/6 (`200`). |
| `REV-09` | Laporan akhir & sinkronisasi dokumen `v2.1` | `VERIFIED` | `P5-P7_REVISION_REPORT.md` dibuat; `P5-P7_REVISION_PLAN.md`, `P2-P8_PROGRESS.md`, dan `DOKUMENTASI_SISTEM_PRD.md` disinkronkan. |

## Files Created or Modified
### Created
- `docs/roadmap/P2-P8_EXECUTION_PLAN.md`
- `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md`
- `docs/roadmap/P2-P8_PROGRESS.md`
- `walkthrough.md`
- `src/utils/safeUrl.ts`
- `src/utils/knowledgeArchitecture.ts`
- `src/utils/learningEvidence.ts`
- `src/utils/learningDiagnosis.ts`
- `src/utils/adaptiveOrchestrator.ts`
- `src/utils/activeLearning.ts`
- `src/utils/knowledgeRetention.ts`
- `src/utils/masteryAnalytics.ts`
- `src/utils/learningSync.ts`
- `src/utils/schemaMigration.ts`
- `src/utils/aiResponseValidator.ts`
- `src/components/ActiveLearningDrawer.tsx`
- `src/components/MasteryAnalyticsPanel.tsx`
- `tests/p2KnowledgeArchitecture.test.ts`
- `tests/p3LearningDiagnosis.test.ts`
- `tests/p4AdaptiveOrchestrator.test.ts`
- `tests/p5ActiveLearning.test.ts`
- `tests/p6KnowledgeRetention.test.ts`
- `tests/p7MasteryAnalytics.test.ts`
- `tests/p8ReliabilityAndMigration.test.ts`
- `src/utils/distractorEngineering.ts` (`v2.1`)
- `tests/p5P7EvidenceIntegrity.test.ts` (`v2.1`)
- `docs/roadmap/P5-P7_REVISION_PLAN.md` (`v2.1`)
- `docs/roadmap/P5-P7_REVISION_REPORT.md` (`v2.1`)

### Modified
- `server.ts`
- `src/types.ts`
- `src/App.tsx`
- `src/utils/storage.ts`
- `src/utils/exportImport.ts`
- `src/components/MindMapView.tsx`
- `src/components/StudyGuideView.tsx`
- `src/components/FeynmanCoachPanel.tsx`
- `src/components/FlashcardsView.tsx`
- `src/components/MistakeNotebookView.tsx`
- `src/components/QuestionLearningContextDrawer.tsx`
- `src/components/SmartStudyView.tsx`
- `src/components/StorageManagerModal.tsx`
- `src/components/DeepResearchView.tsx`
- `src/components/ExcalidrawWhiteboardPanel.tsx`
- `DOKUMENTASI_SISTEM_PRD.md`

## Architecture Decisions
- **AD-001 (Shared Evidence Foundation):** Satu log `LearningEvidenceEvent` kanonik opsional pada `StudySet` digunakan bersama oleh P3, P5, P6, dan P7.
- **AD-002 (Retention Algorithm):** SM-2 klasik terverifikasi (`sm2-v1`, `stateVersion: 1`, tanpa dependensi baru).
- **AD-003 (Zero New Top-Level Tabs):** Seluruh UI baru ditempatkan di surface existing (`MistakeNotebookView` sub-tab `Penguasaan & Analitik`, `FlashcardsView` panel `Jadwal Review Konsep (SM-2)`, `ActiveLearningDrawer` overlay slide-over, dan bilah kontekstual di `SmartStudyView`/`QuestionLearningContextDrawer`).
- **AD-004 (Backward Compatibility):** Semua field baru pada `StudySet` bersifat opsional dengan `studySetSchemaVersion = 2` dan migrasi idempoten; `bindStudyGuideSectionsToGraph` lama tetap dipertahankan agar kompatibel dengan kontrak P0/P1.
- **AD-005 (Strict Separation of Concerns):** Mind Map ≠ KG kanonik; Diagnosis ≠ skor penguasaan; Rekomendasi ≠ eksekusi; Penyelesaian aktivitas ≠ keberhasilan belajar; Jadwal review ≠ penguasaan; XP/streak/bintang/level ≠ penguasaan.
- **AD-006 (3-Category Evidence & `legacy_unverified`, `v2.1`):** Memisahkan `telemetry`, `self_report`, `evaluated_performance`, dan `legacy_unverified` melalui allowlist eksplisit; hanya `evaluated_performance` (`evaluated`) yang masuk mastery/SM-2; bobot P7 ditandai eksplisit sebagai heuristik (`heuristic-v2`, `isEmpiricallyCalibrated: false`).

## Tests Executed & Results
- **`v2.1` (terbaru):**
  - `npm test` (`tsx --test tests/*.test.ts`): **215/215 lulus** (54 suite, 0 gagal, 0 dibatalkan, 0 dilewati) — 204 baseline `v2.0` (termasuk `tests/p5ActiveLearning.test.ts` dan `tests/p8ReliabilityAndMigration.test.ts` yang diperbarui) + 11 pengujian baru (6 suite) pada `tests/p5P7EvidenceIntegrity.test.ts`.
  - `tsc --noEmit`: **0 error**.
  - `vite build`: **berhasil**.
  - Pemeriksaan HTTP langsung pada `http://127.0.0.1:3000`: `GET /`, `/src/utils/activeLearning.ts`, `/src/utils/distractorEngineering.ts`, `/src/utils/learningEvidence.ts`, `/src/components/ActiveLearningDrawer.tsx`, `/src/components/MasteryAnalyticsPanel.tsx` seluruhnya mengembalikan `200`.
- **`v2.0` (baseline sebelumnya):** `npm test` **204/204 lulus** (48 suite, 0 gagal, 0 dilewati) — 154 baseline + 50 pengujian P2–P8:
  - `tests/p2KnowledgeArchitecture.test.ts`: 8/8 lulus (1 suite)
  - `tests/p3LearningDiagnosis.test.ts`: 10/10 lulus (2 suite)
  - `tests/p4AdaptiveOrchestrator.test.ts`: 3/3 lulus (1 suite)
  - `tests/p5ActiveLearning.test.ts`: 5/5 lulus (1 suite)
  - `tests/p6KnowledgeRetention.test.ts`: 4/4 lulus (1 suite)
  - `tests/p7MasteryAnalytics.test.ts`: 3/3 lulus (1 suite)
  - `tests/p8ReliabilityAndMigration.test.ts`: 17/17 lulus (6 suite)
- `tsc --noEmit`: **0 error**.
- `vite build`: **berhasil**.
- Pemeriksaan HTTP langsung pada `http://127.0.0.1:3000` (setelah restart server): `GET /`, `/api/health`, `/src/App.tsx`, `/src/utils/knowledgeArchitecture.ts`, `/src/utils/masteryAnalytics.ts` seluruhnya mengembalikan `200`; header `X-Content-Type-Options: nosniff` dan `Referrer-Policy: no-referrer` aktif; semua permintaan uji ke alamat privat/internal dan kueri pencarian > 400 karakter ditolak dengan `400`.

## Known Bugs & Limitations
- Tidak ada direktori `.git` pada lingkungan sandbox (`git status` keluar dengan kode 128), sehingga pemeriksaan diff/commit git tidak dapat dijalankan di sini.
- Tidak tersedia *headless browser* (Playwright/Puppeteer) pada sandbox; verifikasi rendering UI menggunakan `react-dom/server` (`renderToStaticMarkup`) ditambah smoke check HTTP langsung.
- Audit dependensi sebelumnya (`bun audit`) mencatat 11 advisory transitif (7 tinggi, 3 sedang, 1 rendah) yang berasal dari sub-dependensi `@excalidraw/excalidraw` (`mermaid` → `katex@0.16.47`, `lodash-es@4.17.21`) serta `nanoid` di rantai tooling; `package.json` tidak diubah sesuai batasan nol perubahan dependensi.
- Dokumen `docs/roadmap/P5-P7_EXECUTION_PLAN.md` tidak tersedia pada repositori ini; seluruh jejak revisi `v2.1` dicatat di `P5-P7_REVISION_PLAN.md` dan `P5-P7_REVISION_REPORT.md`.
- Bobot dimensi, peluruhan waktu, dan ambang status P7 (`heuristic-v2`) merupakan heuristik sistem yang belum dikalibrasi secara empiris (`isEmpiricallyCalibrated: false`).

## Blockers
- None.

## Last Verified Repository State
- Versi target: `v2.1` (P0–P8 + Revisi P5–P7 & Integritas Bukti, `studySetSchemaVersion = 3`).
- `npm test`: 215/215 pass (54 suites).
- `tsc --noEmit`: 0 errors.
- `vite build`: succeeded.
- HTTP smoke check: 6/6 endpoints returned `200` on port `3000`.
- `package.json`: untouched (0 new dependencies).

## Exact Next Action
Jalankan uji klik interaktif di browser nyata (Playwright/manual) untuk memverifikasi seluruh 5 pola `ActiveLearningDrawer`, umpan balik distraktor progresif, lencana provenance pada `MasteryAnalyticsPanel`, serta antrean SM-2 pada `FlashcardsView`; secara terpisah, evaluasi pembaruan paket pada rilis dependensi berikutnya untuk menutup advisory transitif.

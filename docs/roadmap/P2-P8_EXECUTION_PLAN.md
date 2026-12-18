# THEALEARN — P2–P8 MASTER EXECUTION PLAN

**Status Dokumen:** Stage 1 — Initial Roadmap (dibuat sebelum audit repository mendalam & sebelum perubahan kode apa pun)  
**Target Repository:** `aktamamuska2-arch/TheaLearn`  
**Baseline Sebelum P2:** P0 + P1 (`v1.7` — Learning Recovery System)  
**Last Updated:** 2026-12-18  

> **Catatan Dua Tahap Dokumentasi:**
> - **Stage 1 (ini):** Rencana awal lengkap berbasis Master Development Directive P2–P8. Disimpan sebelum audit mendalam & perubahan kode agar seluruh pekerjaan dapat dipulihkan kapan saja.
> - **Stage 2 (menyusul setelah audit):** Akan diperbarui dengan pemetaan file aktual, fitur existing/parsial/belum tersedia, target reuse, risiko duplikasi, dan urutan eksekusi spesifik repository (termasuk temuan kritis P8 bila ada).

---

## 0. Visi Produk, Prinsip, dan Kontrak Lintas Fase

### 0.1. Visi Produk (Invarian)
**Assessment-centered learning, supported by structured knowledge and adaptive learning assistance.**
- Quiz dan assessment tetap menjadi aktivitas inti.
- Study Guide, Mind Map, Knowledge Graph, Diagnosis, Adaptive Orchestrator, Active Learning, Retention, dan Mastery Analytics bekerja sebagai **satu sistem terintegrasi** yang mendukung siklus belajar — bukan platform video course pasif dan bukan tumpukan menu terpisah.
- Tidak melakukan redesign visual menyeluruh atau menambah tab navigasi top-level yang tidak perlu.

### 0.2. Prinsip Arsitektur
1. **Inspect before implementing.**
2. **Reuse before creating** (hindari duplicate service/store/model).
3. **Single source of truth** (canonical concept IDs + shared learning evidence foundation).
4. **Evidence-based learning** (diagnosis, mastery, rekomendasi harus dapat ditelusuri ke bukti).
5. **Deterministic where possible** (scoring, validasi, status, eligibility, scheduling, fallback deterministik).
6. **AI where valuable** (interpretasi semantik, penjelasan, contrast, ranking terbatas dalam ruang valid).
7. **Explainability** (setiap diagnosis, rekomendasi, mastery state, dan prioritas review menjelaskan alasannya).
8. **Incremental development** (unit kecil, terverifikasi per fase).
9. **Backward compatibility** (semua perubahan schema `StudySet` opsional atau dimigrasi aman).
10. **User agency** (accept, skip, dismiss, try another, override diagnosis, atur target konsep tanpa memalsukan bukti).

### 0.3. Pembagian Tanggung Jawab Lintas Fase (Cross-Phase Contract)

| Fase | Subsistem | Tanggung Jawab Utama | Batas Larangan (Separation of Concerns) |
|---|---|---|---|
| **P2** | Knowledge Architecture | Menyimpan & menghubungkan struktur pengetahuan (KG canonical, Mind Map visual projection, Study Guide explanatory layer) | Mind Map ≠ canonical KG; Study Guide ≠ salinan mentah dokumen |
| **P3** | Learning Diagnosis | Mengidentifikasi kemungkinan penyebab kesalahan berbasis bukti + confidence | Diagnosis ≠ mastery score; 1 salah ≠ misconception permanen |
| **P4** | Adaptive Orchestrator | Memilih intervensi belajar berikutnya (hybrid 3-layer: deterministic → bounded AI → validator) | Recommendation ≠ execution; tidak menduplikasi P3/P5/P6 |
| **P5** | Active Learning | Menjalankan 5 pola aktivitas aktif & menghasilkan learning evidence | Activity completion ≠ learning success; dibuka ≠ selesai |
| **P6** | Retention System | Mengelola jadwal pengulangan per konsep & interleaved practice | Review scheduling / due date ≠ mastery score |
| **P7** | Mastery Analytics | Mengestimasi penguasaan konsep lintas dimensi bukti & kontrol learner | Gamification (XP/streak/stars) ≠ mastery |
| **P8** | Engineering Reliability | Storage lifecycle, schema migration, AI validation, concurrency, performa, keamanan, testing | Tidak mengubah fitur pedagogis; tidak menambah auth yang tak perlu |

### 0.4. Shared Identity & Evidence Foundation
- **Canonical Concept ID:** Seluruh subsistem (P2–P7) merujuk `conceptId` yang sama dari Knowledge Graph. Tidak ada ID konsep terpisah untuk diagnosis, retensi, mastery, atau aktivitas.
- **Shared Evidence Store (`LearningEvidenceEvent`):** Satu log kejadian belajar kanonik (opsional pada `StudySet`) yang direkam dari assessment, Feynman, guided application, flashcards, transfer challenge, dan diagnostic interaction.
  - Field inti: `evidenceId`, `timestamp`, `sourceType`, `activityId?`, `questionId?`, `conceptIds`, `prerequisiteConceptIds?`, `outcomeKind` (`activity_started` | `activity_completed` | `answer_correct` | `answer_incorrect` | `answer_partial` | `explained_accurately` | `explained_partially` | `skill_demonstrated` | `mastery_confirmed`), `capabilityDimension` (`recall` | `recognition` | `retrieval` | `conceptual` | `procedural` | `transfer`), `score?` (0–1), `reliability` (0–1), `observedSummary`, `metadata?`.
  - Menghindari duplikasi event yang sama di P3, P6, dan P7.
- **Arah Dependensi (Tanpa Circular Dependency):**
  `types` → `knowledgeGraph / knowledgeArchitecture` (P2) → `learningEvidence` (Shared) → `{learningDiagnosis (P3), activeLearning (P5), knowledgeRetention (P6), masteryAnalytics (P7)}` → `adaptiveOrchestrator (P4)` (hanya membaca ringkasan P3/P6/P7 & registry P5) → UI components & `App.tsx`. `schemaMigration` & `aiResponseValidator` (P8) bersifat utilitas lintas fase tanpa circular dependency.

### 0.5. Urutan Implementasi & Phase Gate
1. Dokumentasi awal & Audit Repository Baseline (`docs/roadmap/*`).
2. Perbaikan kritis P8 lebih awal (hanya jika audit menemukan risiko keamanan/korupsi data kritis).
3. **P2** → **P3** → **P4** → **P5** → **P6** → **P7** → **P8** (full hardening & E2E/failure tests).
4. **Phase Gate setiap fase:** Planning → Implementation → Verification (tests + type-check/build) → Documentation (`P2-P8_PROGRESS.md` + PRD).

---

## 1. P2 — Knowledge Architecture & Study Guide Evolution

### Visi & Tujuan
Menyatukan Knowledge Graph, Mind Map, dan Study Guide sebagai tiga representasi konsisten dari satu knowledge architecture: KG (canonical), Mind Map (proyeksi visual), Study Guide (lapisan penjelasan pedagogis adaptif).

### Masalah & Urgensi
Relasi berbasis array index atau judul yang dapat berubah rentan putus saat regenerasi, penyusunan ulang section, atau pengeditan judul. Tanpa identitas stabil, coverage berbasis unit nyata, dan invalidasi incremental, seluruh subsistem P3–P7 akan kehilangan kontinuitas data.

### Data Model & Kontrak Utama
- **Relationship Semantic Category:** `hierarchical` (`PART_OF`, `CONTAINS`, `IS_A`), `learning_dependency` (`PREREQUISITE_OF`, `REQUIRES`, `DERIVED_FROM`), `causal` (`CAUSES`, `ENABLES`, `INHIBITS`), `semantic_association` (`CONTRASTS_WITH`, `APPLIES_TO`, `RELATED_TO`, `EXAMPLE_OF`). Asosiasi ≠ prasyarat.
- **Stable Concept Identity:** ID non-positional (`cpt_<stable_token>`) terpisah dari judul/index. Reconciliation record menyimpan `matched`, `created`, `deprecated`, dan `unresolvedMappings` (confidence-aware, tidak blindly merge).
- **Explicit Concept-Section Binding (`ConceptSectionBinding`):** `{ bindingId, conceptId, sectionId, role: 'primary' | 'supporting', confidence, updatedAt }` mendukung many-to-many.
- **Knowledge Coverage Report (`KnowledgeCoverageReport`):** unit terverifikasi untuk `source`, `concept`, `relationship`, `studyGuide`, `evidence`, `unresolvedConceptIds`, `unmappedSegmentIds`, `lowConfidenceIds`, `status: 'empty' | 'partial' | 'ready'`, `warnings`.
- **Change Impact Plan (`IncrementalInvalidationPlan`):** `changedConceptIds`, `affectedSectionIds`, `affectedEdgeIds`, `affectedDownstreamConceptIds`, `preservedConceptIds`, `staleArtifacts`, `reason`.

### Risiko & Konflik
- Memutus navigasi P1 (`QuestionLearningContextDrawer`, `learningRecovery.ts`) atau data `StudySet` lama yang masih memakai `relatedStudyGuideSectionIndex` / `sectionId` kosong. Mitigasi: pertahankan fallback baca index hanya ketika `sectionId` belum ada, lalu migrasi ke `sectionId` stabil.
- False-positive merge konsep berbeda saat regenerasi. Mitigasi: threshold confidence ketat + simpan ke `unresolvedMappings`.

### Task Breakdown P2

#### `P2-01` — Audit Knowledge Graph, Mind Map, dan Study Guide Architecture
1. **Objective:** Memetakan implementasi aktual KG, Mind Map, Study Guide, dan integrasi P1.
2. **Technical explanation:** Memeriksa bagaimana ID konsep, tipe edge, konversi Mind Map, binding section Study Guide, freshness, dan coverage dihitung saat ini.
3. **Expected implementation:** Temuan terdokumentasi di `THEALEARN_ARCHITECTURE_BASELINE.md` & Stage 2 plan ini.
4. **Dependencies:** Stage 1 plan tersimpan.
5. **Acceptance criteria:** Semua gap identitas, relasi, binding, coverage, dan invalidasi tercatat dengan rujukan file aktual.
6. **Testing requirements:** Verifikasi baseline test existing lulus (`npm test`).

#### `P2-02` — Explicit Relationship Semantics & Canonical KG Layer
1. **Objective:** Memastikan relasi KG membedakan semantik secara eksplisit (hierarchical, learning dependency, causal, semantic association).
2. **Technical explanation:** Menyediakan classifier/metadata deterministik untuk setiap `KnowledgeEdge.type`, mencegah `RELATED_TO`/`CONTRASTS_WITH` diperlakukan sebagai prasyarat, serta mendukung field opsional `learningObjectives` dan `coverageStatus`.
3. **Expected implementation:** Helper `classifyRelationshipSemantics`, validasi edge, dan ekstensi tipe opsional di `src/types.ts` + `src/utils/knowledgeArchitecture.ts` / `knowledgeGraph.ts`.
4. **Dependencies:** `P2-01`.
5. **Acceptance criteria:** Fungsi prasyarat hanya membaca edge `learning_dependency` (bukan asosiasi); relasi tidak valid terdeteksi.
6. **Testing requirements:** Unit test klasifikasi relasi dan pembedaan prerequisite vs association.

#### `P2-03` — Stable Concept Identity & Confidence-Aware Reconciliation
1. **Objective:** Menjamin identitas konsep tidak bergantung pada array index, posisi Mind Map, urutan AI, atau judul mutable.
2. **Technical explanation:** Generator ID deterministik/stabil saat konsep baru dibuat, mekanisme rename/edit tanpa mengubah ID, serta `reconcileConceptIdentities` saat regenerasi menggunakan exact ID → canonical/alias exact → token overlap + evidence overlap dengan ambang confidence. Jika ragu, masuk `unresolvedMappings` (bukan auto-merge). Juga menyediakan rewiring helper agar referensi lintas artefak tetap konsisten.
3. **Expected implementation:** `ensureStableConceptIds`, `reconcileConceptIdentities`, `rewriteConceptReferences` pada utilitas P2; integrasi pada pipeline regenerasi/migrasi.
4. **Dependencies:** `P2-02`.
5. **Acceptance criteria:** Rename judul mempertahankan ID dan seluruh referensi; regenerasi mempertahankan ID konsep cocok ber-confidence tinggi; pasangan ambigu masuk `unresolvedMappings`.
6. **Testing requirements:** Unit test rename, reorder, exact match, alias match, ambiguous pair, dan referential rewiring.

#### `P2-04` — Stable Study Guide Section Mapping (Many-to-Many) & Adaptive Elements
1. **Objective:** Menghubungkan `Canonical Concept ID ↔ Study Guide Section ID` secara stabil, mendukung many-to-many, dan mempertahankan struktur elemen Study Guide adaptif sesuai domain.
2. **Technical explanation:** Menjamin setiap `StudyGuideSection` punya `sectionId` stabil, membangun daftar `ConceptSectionBinding` (`primary`/`supporting`), memperbarui resolver navigasi (`learningRecovery.ts`, `knowledgeGraph.ts`, `StudyGuideView.tsx`, `MindMapView.tsx`) agar memprioritaskan `sectionId` sebelum fallback index.
3. **Expected implementation:** `ensureStableStudyGuideSectionIds`, `buildConceptSectionBindings`, `resolveSectionsForConcept`, `resolveConceptsForSection`, update consumer P1/UI.
4. **Dependencies:** `P2-03`.
5. **Acceptance criteria:** Menukar urutan section tidak merusak mapping; 1 konsep ↔ banyak section dan 1 section ↔ banyak konsep bekerja tanpa ambigu; P1 navigasi soal→Study Guide tetap akurat.
6. **Testing requirements:** Unit & integration test reorder section, many-to-many lookup, dan regresi `p1LearningRecovery.test.ts`.

#### `P2-05` — Mind Map Visual Projection Separation
1. **Objective:** Memastikan Mind Map murni menjadi proyeksi visual dari canonical KG tanpa membuat identitas konsep kedua.
2. **Technical explanation:** Menyimpan metadata presentasi (posisi, collapsed, grouping, layout) terpisah (atau di field visual Mind Map) dan mengonfirmasi setiap node Mind Map merujuk `conceptId` kanonik.
3. **Expected implementation:** Audit & perketat `convertKnowledgeGraphToMindMap` dan handler `MindMapView.tsx` sehingga perubahan layout/collapse tidak memodifikasi node/edge KG kanonik.
4. **Dependencies:** `P2-03`, `P2-04`.
5. **Acceptance criteria:** Mengubah posisi/collapse Mind Map tidak mengubah struktur/relasi KG; semua node Mind Map terikat ke canonical concept ID.
6. **Testing requirements:** Integration test KG ↔ Mind Map projection & mutation isolation.

#### `P2-06` — Unit-Based Knowledge Coverage & Completeness
1. **Objective:** Menghitung coverage & readiness secara jujur berdasarkan unit yang dapat diverifikasi, tanpa false-positive.
2. **Technical explanation:** Menghitung cakupan sumber (segmen terpetakan vs total), konsep, relasi, Study Guide section, dan evidence. Mendeteksi `unresolvedConceptIds`, `unmappedSegmentIds`, dan `lowConfidenceIds`. Menetapkan status `partial` bila ada unit belum diproses atau unmapped.
3. **Expected implementation:** `computeKnowledgeCoverageReport` + integrasi ringkas ke UI `StudyGuideView` / `MindMapView` (status parsial jujur).
4. **Dependencies:** `P2-02`, `P2-04`.
5. **Acceptance criteria:** Materi parsial tidak pernah dilaporkan `ready`/100%; unit unmapped & low-confidence terlaporkan.
6. **Testing requirements:** Unit test materi kosong, parsial, low-confidence, dan lengkap.

#### `P2-07` — Incremental Regeneration & Dependency-Aware Invalidation
1. **Objective:** Memungkinkan pembaruan konsep/section secara incremental tanpa membangun ulang seluruh KG/Study Guide.
2. **Technical explanation:** Membedakan perubahan lokal (mis. definisi/catatan) dari perubahan struktural (mis. prerequisite berubah → berdampak ke konsep turunan via traversal DAG). Menghasilkan `IncrementalInvalidationPlan`, menandai artefak terdampak `stale`, mempertahankan yang tidak terdampak, dan menjalankan reconciliation pasca-perubahan.
3. **Expected implementation:** `computeChangeImpactPlan`, `applyIncrementalConceptUpdate`, `applyIncrementalSectionUpdate`, plus aksi UI ringkas untuk menandai/menyegarkan section terkait bila stale.
4. **Dependencies:** `P2-03`, `P2-04`, `P2-06`.
5. **Acceptance criteria:** Edit lokal hanya menandai konsep/section terkait; perubahan prerequisite menandai downstream concepts; artefak lain tetap utuh.
6. **Testing requirements:** Unit test local edit, prerequisite change propagation, cycle guard, dan post-update reconciliation.

### Definition of Done P2
Semua `P2-01..P2-07` berstatus `VERIFIED`, `tests/p2KnowledgeArchitecture.test.ts` lulus, regresi P0/P1 lulus, dan `P2-P8_PROGRESS.md` diperbarui.

---

## 2. Shared Evidence Foundation & P3 — Learning Diagnosis Engine

### Visi & Tujuan
Memahami *mengapa* pengguna salah (bukan sekadar benar/salah) melalui klasifikasi kesalahan terstruktur, berbasis bukti nyata, confidence-aware, dan terpisah tegas dari mastery.

### Data Model & Kontrak Utama
- **Error Taxonomy (`LearningErrorCategory`):**
  1. `prerequisite_gap`
  2. `conceptual_misconception`
  3. `procedural_error`
  4. `computational_error`
  5. `interpretation_error`
  6. `recall_failure`
  7. `reasoning_gap`
  8. `uncertain_cause`
  (Extensible via registry metadata.)
- **Diagnosis Contract (`LearningDiagnosisRecord`):**
  - `diagnosisId`, `questionId?`, `activityId?`, `targetConceptIds`, `relatedPrerequisiteIds?`, `errorCategory`, `status` (`CONFIRMED` | `INFERRED` | `UNCERTAIN`), `confidence` (0–1)
  - Pemisahan eksplisit 3 lapis:
    - `observedEvidence`: `{ summary, userAnswer?, expectedAnswer?, signalsUsed: string[], missingSignals: string[], evidenceIds: string[] }`
    - `aiInterpretation?`: `{ summary, provider?, model?, validated: boolean, generatedAt: number }`
    - `diagnosis`: `{ summary, reasoning, contributingFactors: string[] }`
  - `suggestedIntervention`: `{ type, reason, followUpPrompt? }`
  - `userOverride?`: `{ category?, note, overriddenAt }` (tidak menghapus `observedEvidence`)
  - `createdAt`, `updatedAt`.

### Task Breakdown P3

#### `P3-01` — Shared Learning Evidence Foundation
1. **Objective:** Membangun satu utilitas & kontrak `LearningEvidenceEvent` bersama untuk P3, P5, P6, dan P7.
2. **Technical explanation:** Factory deterministik untuk setiap sumber (assessment, Feynman, active learning, flashcard), deduplikasi/idempotency berbasis key, pemisahan tegas `outcomeKind` (started/completed/correct/explained/demonstrated/mastery_confirmed), dan helper query/recency/pruning terukur.
3. **Expected implementation:** `src/utils/learningEvidence.ts` + tipe di `src/types.ts` + field opsional `learningEvidence?` pada `StudySet`.
4. **Dependencies:** `P2-03`.
5. **Acceptance criteria:** Semua event merujuk canonical `conceptIds`; duplikat event idempotent dicegah; bounded retention policy tidak menghapus histori secara diam-diam tanpa batas yang jelas.
6. **Testing requirements:** Unit test factory, idempotency, filtering, dan pembedaan `outcomeKind`.

#### `P3-02` — Extensible Error Taxonomy & Classification Rules
1. **Objective:** Mendefinisikan 8 kategori kesalahan beserta aturan pembedaan non-tumpang-tindih dan label ramah pengguna.
2. **Technical explanation:** Registry deklaratif berisi definisi, indikator sinyal, default intervention mapping hint, dan tingkat bukti minimum untuk mencapai `INFERRED` / `CONFIRMED`.
3. **Expected implementation:** `ERROR_TAXONOMY_REGISTRY` dan helper lookup di `src/utils/learningDiagnosis.ts` (reusing/menyelaraskan `src/constants/misconceptions.ts` bila relevan).
4. **Dependencies:** `P3-01`.
5. **Acceptance criteria:** 8 kategori lengkap, dapat diperluas tanpa merusak tipe, dan setiap kategori memiliki batas aturan klasifikasi jelas.
6. **Testing requirements:** Unit test kelengkapan registry dan aturan ambang status.

#### `P3-03` — Evidence-Based Deterministic Diagnosis Engine
1. **Objective:** Menghasilkan diagnosis terstruktur dari sinyal aktual yang tersedia tanpa mengarang sinyal.
2. **Technical explanation:** Menggabungkan jawaban aktual vs kunci, tipe soal, eksplanasi/langkah kerja bila ada, riwayat kesalahan sebelumnya, kelemahan prasyarat dari KG + evidence, dan catatan Feynman bila ada. Mencatat secara eksplisit `missingSignals` (mis. tidak ada langkah kerja). Aturan confidence: **1 jawaban salah tunggal tanpa bukti tambahan tidak boleh menghasilkan `CONFIRMED` misconception** — maksimal `UNCERTAIN` atau `INFERRED` ber-confidence rendah.
3. **Expected implementation:** `diagnoseLearningDifficulty` di `src/utils/learningDiagnosis.ts`, memisahkan `observedEvidence`, `aiInterpretation`, dan `diagnosis`.
4. **Dependencies:** `P3-01`, `P3-02`, `P2-02`.
5. **Acceptance criteria:** Single wrong MCQ/math tanpa steps → `UNCERTAIN` / low-confidence `INFERRED`; kelemahan prasyarat terobservasi → `prerequisite_gap`; kesalahan numerik dekat dengan langkah benar → `computational_error`; bukti hilang selalu dicatat.
6. **Testing requirements:** Unit test semua 8 kategori, kasus ambigu, bukti tidak lengkap, dan single-error guardrail.

#### `P3-04` — Optional AI Diagnosis Enrichment (Validated & Fallback-Safe)
1. **Objective:** Menyediakan hook opsional untuk memperkaya interpretasi semantik diagnosis menggunakan AI orchestrator existing dengan validasi ketat.
2. **Technical explanation:** Ketika langkah kerja/penjelasan bebas tersedia dan AI aktif, mengisi `aiInterpretation` secara terpisah setelah melewati validasi JSON/enum/confidence. Tidak pernah menimpa `observedEvidence` dan tidak pernah menaikkan single error menjadi `CONFIRMED` tanpa bukti pendukung.
3. **Expected implementation:** `enrichDiagnosisWithAI` helper (pure adapter yang dapat diuji dengan mock fetcher/caller) + fallback deterministik penuh saat AI gagal/offline.
4. **Dependencies:** `P3-03`.
5. **Acceptance criteria:** Gagal AI → diagnosis deterministik tetap utuh; output AI invalid → ditolak aman; `aiInterpretation` terpisah dari `observedEvidence`.
6. **Testing requirements:** Unit test mock AI sukses, invalid output, dan failure fallback.

#### `P3-05` — Diagnosis History, Pattern Analysis & User Override
1. **Objective:** Melacak riwayat diagnosis lintas percobaan untuk mendeteksi pola kesalahan berulang dengan bobot recency, consistency, dan kualitas bukti, serta mendukung koreksi pengguna.
2. **Technical explanation:** `summarizeDiagnosisHistory` menghitung kategori dominan dengan exponential/recency decay (sehingga 1 kesalahan lama tidak selamanya mendominasi), pola prasyarat berulang, dan perubahan setelah latihan. `applyDiagnosisOverride` menyimpan koreksi pengguna tanpa menghapus bukti awal.
3. **Expected implementation:** Helper riwayat & override di `src/utils/learningDiagnosis.ts` + field opsional `diagnoses?` pada `StudySet`.
4. **Dependencies:** `P3-03`.
5. **Acceptance criteria:** Kesalahan lama teredam oleh bukti baru; pola berulang terdeteksi; override pengguna tersimpan terpisah dari bukti observasi; mastery score tidak dimodifikasi langsung oleh P3.
6. **Testing requirements:** Unit test recency weighting, repeated pattern detection, dan override preservation.

#### `P3-06` — UI Integration (Assessment, Context Drawer, Mistake Notebook)
1. **Objective:** Merekam evidence + diagnosis otomatis saat jawaban salah dan menampilkannya secara ringkas & dapat dikoreksi pada alur existing.
2. **Technical explanation:** Wire ke handler submission jawaban di `App.tsx`, tampilkan ringkasan diagnosis (status, confidence, alasan, keterbatasan bukti, dan tombol koreksi kategori) di `QuestionLearningContextDrawer` / `MistakeNotebookView` / `SmartStudyView`.
3. **Expected implementation:** Integrasi minimal tanpa menambah tab baru; tidak mengubah mastery permanen secara langsung.
4. **Dependencies:** `P3-03`, `P3-05`.
5. **Acceptance criteria:** Menjawab salah merekam diagnosis terkait canonical concept ID; pengguna dapat melihat alasan & mengoreksi kategori; UI mempertahankan estetika Obsidian Editorial.
6. **Testing requirements:** SSR smoke test (`renderToStaticMarkup`) & integration test flow jawaban → diagnosis → persist.

### Definition of Done P3
`P3-01..P3-06` berstatus `VERIFIED`, `tests/p3LearningDiagnosis.test.ts` lulus, pemisahan P3 vs P7 terverifikasi.

---

## 3. P4 — Adaptive Learning Orchestrator

### Visi & Tujuan
Menentukan *intervensi pembelajaran berikutnya* yang paling tepat dengan menggabungkan diagnosis P3, KG/prasyarat, Study Guide, riwayat belajar, retensi P6, mastery P7, dan preferensi learner.

### Arsitektur Hybrid 3-Layer
1. **Layer A — Deterministic Decision Rules:** Validasi ketersediaan data, pengecekan prasyarat, batas confidence, eligibility aktivitas (dari registry P5), policy table, prioritas dasar, dan deterministic fallback (`continue_assessment` atau `open_study_guide` atau `short_diagnostic`).
2. **Layer B — Bounded AI Context Interpretation:** Opsional — AI hanya boleh memilih/merangking dari daftar kandidat valid Layer A dan memperkaya penjelasan. Dilarang menciptakan tipe/target/aktivitas di luar kandidat valid.
3. **Layer C — Recommendation Validation:** `validateInterventionRecommendation` memverifikasi target concept eksis, target section eksis, aktivitas eligible & tersedia, bukti cukup, tidak bertentangan dengan kondisi terkini, dan jika gagal otomatis turun ke deterministic fallback.

### Kontrak Intervensi (`AdaptiveInterventionRecommendation`)
`interventionId`, `type` (`review_prerequisite` | `conceptual_contrast` | `alternative_explanation` | `guided_worked_example` | `targeted_practice` | `question_decomposition` | `retrieval_practice` | `step_reasoning` | `short_diagnostic` | `transfer_challenge` | `scheduled_review` | `open_study_guide` | `explain_back` | `continue_assessment`), `targetConceptIds`, `targetSectionIds`, `reason`, `supportingEvidence`, `priority` (`high` | `medium` | `low`), `confidence`, `estimatedEffort`, `availableActions`, `decisionSource` (`deterministic` | `hybrid_validated` | `fallback`), `validationNotes?`, `createdAt`.

### Task Breakdown P4

#### `P4-01` — Intervention Contract & Policy Matrix
1. **Objective:** Mendefinisikan kontrak rekomendasi intervensi dan policy mapping deterministik dari kondisi belajar ke kandidat tindakan.
2. **Technical explanation:** Memetakan 8 kategori diagnosis P3 + kondisi mastery kuat (`transfer_challenge`) + risiko lupa tinggi P6 (`scheduled_review`) ke kandidat tindakan yang benar-benar didukung aplikasi.
3. **Expected implementation:** Tipe di `src/types.ts` + policy table di `src/utils/adaptiveOrchestrator.ts`.
4. **Dependencies:** `P2-04`, `P3-03`.
5. **Acceptance criteria:** Semua 10 kondisi referensi terpetakan; tidak ada tindakan menuju fitur yang tidak ada.
6. **Testing requirements:** Unit test policy lookup untuk setiap kondisi.

#### `P4-02` — Layer A: Deterministic Candidate Generator & Prioritizer
1. **Objective:** Membangun mesin aturan deterministik yang menyaring kandidat berdasarkan data aktual, prasyarat, confidence, eligibility, dan konteks pengguna.
2. **Technical explanation:** Mengonsumsi input opsional (diagnosis, KG, Study Guide, recent evidence, retention queue summary, mastery summary, learner goals, dismissed/skipped IDs) dengan fallback aman saat sebagian data kosong.
3. **Expected implementation:** `generateDeterministicCandidates` & `buildFallbackIntervention` di `src/utils/adaptiveOrchestrator.ts`.
4. **Dependencies:** `P4-01`.
5. **Acceptance criteria:** Data kosong/minimal tetap menghasilkan fallback valid; diagnosis `UNCERTAIN` memprioritaskan klarifikasi singkat/diagnostic bukan vonis berat; prasyarat lemah diprioritaskan.
6. **Testing requirements:** Unit test semua kondisi termasuk empty state, partial state, dan skipped history.

#### `P4-03` — Layer B: Bounded AI Context Interpretation Hook
1. **Objective:** Memungkinkan AI merangking/menjelaskan kandidat valid secara opsional tanpa melampaui ruang keputusan valid.
2. **Technical explanation:** Menerima kandidat valid dari Layer A; hanya menerima pilihan `interventionId` yang ada dalam daftar kandidat; memvalidasi JSON output; fallback otomatis ke ranking deterministik bila AI gagal/invalid/offline.
3. **Expected implementation:** `refineInterventionWithAI` adapter (injectable caller untuk testabilitas).
4. **Dependencies:** `P4-02`.
5. **Acceptance criteria:** AI menyarankan ID di luar kandidat → ditolak & fallback; AI error → ranking deterministik tetap dipakai.
6. **Testing requirements:** Unit test mock AI valid pick, hallucinated pick rejection, dan error fallback.

#### `P4-04` — Layer C: Recommendation Validator
1. **Objective:** Memvalidasi setiap rekomendasi sebelum ditampilkan ke pengguna.
2. **Technical explanation:** Memeriksa eksistensi `targetConceptIds` di KG, `targetSectionIds` di Study Guide, ketersediaan aktivitas pada registry, kecukupan bukti untuk `transfer_challenge`, dan konsistensi dengan kondisi terkini.
3. **Expected implementation:** `validateInterventionRecommendation` + `orchestrateNextIntervention` (menjalankan A → optional B → C → fallback).
4. **Dependencies:** `P4-02`, `P4-03`.
5. **Acceptance criteria:** Rekomendasi dengan conceptId/sectionId palsu atau aktivitas tak tersedia selalu ditolak dan diganti fallback valid.
6. **Testing requirements:** Unit test semua cabang kegagalan validasi.

#### `P4-05` — User Agency & Feedback Tracking
1. **Objective:** Memberi kontrol penuh kepada pengguna (Accept, Skip, Dismiss, Try another, Open manually) dan mencatat feedback tanpa menganggapnya mastery.
2. **Technical explanation:** `recordInterventionFeedback` menyimpan `AdaptiveInterventionFeedback` (`accepted` | `skipped` | `dismissed` | `alternative_requested`) pada `StudySet.interventionHistory?`. `getNextAlternativeIntervention` memutar ke kandidat valid berikutnya.
3. **Expected implementation:** Helper feedback di `src/utils/adaptiveOrchestrator.ts` + persistence opsional di `StudySet`.
4. **Dependencies:** `P4-04`.
5. **Acceptance criteria:** Dismiss/skip memunculkan alternatif atau menyembunyikan; acceptance tidak menaikkan mastery.
6. **Testing requirements:** Unit test feedback recording, alternative rotation, dan non-mutation mastery.

#### `P4-06` — Contextual UI Integration (SmartStudyView & Learning Context Drawer)
1. **Objective:** Menampilkan kartu rekomendasi "Langkah Berikutnya" yang ringkas & dapat dieksekusi langsung dari konteks assessment.
2. **Technical explanation:** Menyajikan alasan, bukti pendukung singkat, estimasi usaha, tombol aksi utama, serta kontrol Skip / Dismiss / Alternatif lain / Buka Study Guide manual.
3. **Expected implementation:** Komponen ringkas/inline pada `SmartStudyView` (pasca-jawab) dan `QuestionLearningContextDrawer`, terhubung ke dispatcher aksi di `App.tsx` (buka Study Guide, launch P5 activity, launch drill, review jadwal).
4. **Dependencies:** `P4-04`, `P4-05`, `P5-05` (untuk launch aktivitas aktif).
5. **Acceptance criteria:** Semua aksi benar-benar membuka workflow valid tanpa kehilangan progres assessment; pengguna dapat dismiss/skip kapan saja.
6. **Testing requirements:** SSR smoke test & integration test Diagnosis → Orchestrator → Action dispatch.

### Definition of Done P4
`P4-01..P4-06` berstatus `VERIFIED`, `tests/p4AdaptiveOrchestrator.test.ts` lulus.

---

## 4. P5 — Integrated Active Learning Experience

### Visi & Tujuan
Mengintegrasikan fitur belajar aktif existing (`FeynmanCoachPanel`, `FlashcardsView`, `MiniLabModal`, `StudyGuideView`, `SmartStudyView`, Weak-Spot Drill, P1 recovery) ke dalam **Common Activity Context Contract** yang mendukung 5 pola pedagogis aktif dan menghasilkan `LearningEvidenceEvent` akurat tanpa kehilangan progres assessment.

### 5 Pola Aktivitas Pedagogis
1. **Explain Back** (`explain_back`) — berbasis `FeynmanCoachPanel`, terkait canonical `conceptIds`, evaluasi bermakna (bukan sekadar keyword match).
2. **Guided Application** (`guided_application`) — penyelesaian bertahap dengan hint progresif (understand → identify concept → choose method → execute step → review), tidak langsung membuka jawaban penuh.
3. **Conceptual Contrast** (`conceptual_contrast`) — membandingkan pasangan konsep yang benar-benar berhubungan/mudah tertukar dari KG (`CONTRASTS_WITH`, sibling/shared parent/prereq, `RELATED_TO`), menampilkan perbedaan inti, contoh/counterexample, dan miskonsepsi.
4. **Predict and Explore** (`predict_and_explore`) — alur situasi → tangkap prediksi pengguna → ungkap hasil terverifikasi (berasal dari data Study Guide/soal/engine deterministik `calculusEngine`/`chemistryEngine`/`matrixEngine`/`englishEngine` bila berlaku; **dilarang mengarang hasil numerik palsu**) → jelaskan perbedaan → hubungkan ke konsep.
5. **Transfer Challenge** (`transfer_challenge`) — menerapkan konsep pada konteks baru, tingkat kesulitan dipengaruhi mastery evidence & prerequisite strength, terhubung ke targeted drill.

### Common Activity Context Contract (`ActiveLearningContext`)
`activityId`, `activityType`, `targetConceptIds`, `prerequisiteConceptIds`, `studyGuideSectionIds`, `assessmentContext?` (`questionId`, `sourceMode`, `userAnswer?`), `learningObjective`, `completionStatus` (`not_started` | `in_progress` | `completed` | `abandoned`), `evidenceIds`, `openedAt`, `completedAt?`.

### Task Breakdown P5

#### `P5-01` — Audit Existing Learning Features for Reuse
1. **Objective:** Menginventarisasi fitur belajar aktif existing (`FeynmanCoachPanel`, `FlashcardsView`, Mini Labs, Worked Examples, Weak-Spot Drill, P1 recovery).
2. **Technical explanation:** Memeriksa prop, integrasi concept ID, dan event yang saat ini dihasilkan tiap fitur agar dapat di-reuse tanpa duplikasi.
3. **Expected implementation:** Tercatat di `THEALEARN_ARCHITECTURE_BASELINE.md` & Stage 2 plan.
4. **Dependencies:** Stage 1 plan tersimpan.
5. **Acceptance criteria:** Setiap fitur existing dipetakan ke status reuse/integrasi/gap.
6. **Testing requirements:** N/A (dokumentasi audit).

#### `P5-02` — Common Activity Context Contract, Registry & Eligibility
1. **Objective:** Membangun kontrak konteks aktivitas bersama dan registry aktivitas yang dapat diverifikasi oleh P4.
2. **Technical explanation:** `ACTIVITY_REGISTRY` mendaftarkan 5 pola + `retrieval_flashcard` + `study_guide_review`, masing-masing dengan fungsi `checkEligibility(context)` deterministik (mis. `conceptual_contrast` butuh pasangan konsep semantik valid di KG; `predict_and_explore` butuh skenario terverifikasi).
3. **Expected implementation:** `src/utils/activeLearning.ts` + tipe di `src/types.ts`.
4. **Dependencies:** `P2-04`, `P3-01`.
5. **Acceptance criteria:** P4 dapat menanyakan eligibility tiap aktivitas; membuka aktivitas hanya mencatat `in_progress` + `activity_started` (bukan `completed`).
6. **Testing requirements:** Unit test registry, eligibility, dan lifecycle guard.

#### `P5-03` — Explain Back & Guided Application Workflows
1. **Objective:** Menghubungkan `FeynmanCoachPanel` (Explain Back) ke canonical concept IDs & evidence, serta membangun alur Guided Application bertahap.
2. **Technical explanation:** Explain Back me-reuse `FeynmanCoachPanel` dengan konteks konsep dan callback evaluasi → emit `explained_accurately`/`explained_partially` (`conceptual`). Guided Application membangun langkah scaffolded dari soal / `workedExamples` / `mechanismOrDerivation` Study Guide, membuka hint satu per satu, dan emit `skill_demonstrated` / `activity_completed` (`procedural`).
3. **Expected implementation:** Builder & evaluator deterministik di `src/utils/activeLearning.ts` + hook opsional pada `FeynmanCoachPanel.tsx` + tab/view di `ActiveLearningDrawer.tsx`.
4. **Dependencies:** `P5-02`.
5. **Acceptance criteria:** Explain Back terikat canonical `conceptIds` dan menghasilkan evidence; Guided Application menahan jawaban penuh hingga hint/langkah dilalui; sekadar membuka tidak menandai selesai.
6. **Testing requirements:** Unit test lifecycle Explain Back & step-by-step Guided Application.

#### `P5-04` — Conceptual Contrast, Predict & Explore, dan Transfer Challenge
1. **Objective:** Mengimplementasikan 3 pola aktivitas aktif lainnya berbasis data KG/Study Guide/soal/engine terverifikasi.
2. **Technical explanation:**
   - `buildConceptualContrastPayload`: memilih pasangan dari edge `CONTRASTS_WITH` / shared prerequisite / sibling / `RELATED_TO` (tanpa pasangan acak tak terkait).
   - `buildPredictAndExplorePayload`: menggunakan skenario terverifikasi dari `workedExamples`, `commonPitfalls`, soal existing, atau mini-engine deterministik; menandai sumber verifikasi; menolak fabrikasi angka palsu.
   - `buildTransferChallengePayload`: memilih tingkat kesulitan (`foundational` | `applied` | `novel_transfer`) berdasarkan mastery & prerequisite strength, menyediakan refleksi/launch targeted transfer drill.
3. **Expected implementation:** Builder & evaluator di `src/utils/activeLearning.ts` + UI di `ActiveLearningDrawer.tsx`.
4. **Dependencies:** `P5-02`, `P2-02`.
5. **Acceptance criteria:** Ketiga pola berjalan nyata dengan data terverifikasi, mencatat prediksi sebelum reveal, dan memancarkan evidence sesuai dimensi (`conceptual`, `transfer`).
6. **Testing requirements:** Unit test pemilihan pasangan contrast, urutan predict-before-reveal, dan penyesuaian difficulty transfer.

#### `P5-05` — ActiveLearningDrawer & Assessment-Progress Preservation
1. **Objective:** Menyediakan antarmuka slide-over kontekstual (Obsidian Editorial) untuk menjalankan ke-5 pola langsung dari assessment/P4 tanpa mereset state kuis.
2. **Technical explanation:** Dibuka sebagai overlay drawer/modal di `App.tsx` (mirip `QuestionLearningContextDrawer`), sehingga `SmartStudyView` / `TestView` tetap mounted dan menjaga indeks soal, jawaban, timer, dan filter.
3. **Expected implementation:** `src/components/ActiveLearningDrawer.tsx` + wiring di `App.tsx`.
4. **Dependencies:** `P5-03`, `P5-04`.
5. **Acceptance criteria:** Membuka, menjalankan, dan menutup drawer tidak menghapus progres assessment; menutup sebelum selesai menandai `abandoned` (bukan `completed`).
6. **Testing requirements:** SSR smoke test `ActiveLearningDrawer` + integration test status lifecycle.

#### `P5-06` — Flashcards & Existing Mode Evidence Tagging
1. **Objective:** Menghubungkan `FlashcardsView` (bila flashcard terkait konsep) agar memancarkan `LearningEvidenceEvent` (`recall`) ke fondasi bersama.
2. **Technical explanation:** Menambah field opsional `conceptIds?` pada `FlashcardItem` dan callback opsional `onFlashcardReviewed` di `FlashcardsView.tsx` untuk merekam outcome `recall` dan memperbarui retensi P6.
3. **Expected implementation:** Edit minimal pada `src/types.ts`, `src/components/FlashcardsView.tsx`, dan `src/App.tsx`.
4. **Dependencies:** `P3-01`.
5. **Acceptance criteria:** Review flashcard dengan `conceptIds` menghasilkan evidence `recall` (tanpa menganggapnya `transfer` atau `mastery_confirmed`); flashcard lama tanpa `conceptIds` tetap berjalan normal.
6. **Testing requirements:** Unit/integration test emit evidence flashcard + regresi backward compatibility.

#### `P5-07` — P4 ↔ P5 Integration & End-to-End Activity Verification
1. **Objective:** Menghubungkan P4 recommendations langsung ke launcher P5 & memverifikasi alur evidence.
2. **Technical explanation:** Memastikan setiap action P4 untuk active learning membangun `ActiveLearningContext` yang valid dan membuka `ActiveLearningDrawer` pada pola yang tepat.
3. **Expected implementation:** Wiring dispatcher di `App.tsx` & sinkronisasi dengan `adaptiveOrchestrator.ts`.
4. **Dependencies:** `P4-06`, `P5-05`.
5. **Acceptance criteria:** Tidak ada rekomendasi P4 yang hanya berupa teks mati; setiap aktivitas yang diselesaikan menghasilkan evidence yang terlihat oleh P6/P7.
6. **Testing requirements:** Integration test `Orchestrator → ActiveLearning → Evidence`.

### Definition of Done P5
`P5-01..P5-07` berstatus `VERIFIED`, `tests/p5ActiveLearning.test.ts` lulus.

---

## 5. P6 — Knowledge Retention System

### Visi & Tujuan
Membantu pengguna mempertahankan pengetahuan jangka panjang per konsep melalui retrieval practice, spaced repetition, interleaved practice berbasis KG, dan kesadaran risiko lupa.

### Evaluasi Algoritma Scheduling: SM-2 vs FSRS

| Kriteria | **SM-2 (SuperMemo-2)** | **FSRS (Free Spaced Repetition Scheduler)** |
|---|---|---|
| **Data yang dibutuhkan** | Minimal: `repetitions`, `intervalDays`, `easeFactor` (default 2.5), `quality` (0–5) | `stability`, `difficulty`, `elapsedDays`, `scheduledDays`, `reps`, `lapses`, `state`, plus 17–19 parameter bobot `w[]` |
| **Implementasi & Dependency** | Rumus klasik persis & ringkas, **zero dependency**, mudah diaudit baris demi baris | Membutuhkan `ts-fsrs` (dependency baru) atau implementasi penuh 19-param FSRS-4.5/5 agar tidak menjadi "setengah rumus" |
| **Stabilitas & Determinisme** | Sangat stabil, deterministik penuh, mudah diprediksi sejak review pertama | Akurat untuk histori sangat besar (ribuan review), lebih sensitif terhadap kalibrasi parameter awal |
| **Kemudahan Pengujian** | Sangat mudah diuji terhadap spesifikasi klasik SM-2 (repetitions 1→1d, 2→6d, n→round(I*EF), EF floor 1.3) | Memerlukan fixture referensi versi FSRS spesifik |
| **Kesesuaian Local-First Single-User** | Optimal: ringan, nol overhead bundle, bekerja baik dari cold-start | Baik bila user punya histori ribuan kartu; overkill untuk cold-start multi-format |
| **Kompatibilitas Multi-Format Assessment** | Tinggi: outcome retrieval (flashcard/MCQ/short-answer/Feynman/transfer) dapat dipetakan secara transparan ke skala kualitas 0–5 | Memerlukan pemetaan ke rating 1–4 (Again/Hard/Good/Easy) |
| **Per-Concept State** | Sangat cocok & ringkas di IndexedDB/localStorage | Cocok namun state lebih besar |

**Keputusan Awal:** Menggunakan **SM-2 klasik terverifikasi** (`algorithm: 'sm2-v1'`, zero new dependency, `stateVersion: 1`) dengan spesifikasi persis:
- Input kualitas `q ∈ {0,1,2,3,4,5}`.
- Jika `q < 3` (lapse): `repetitions = 0`, `intervalDays = 1`, `lapses += 1` (dan `easeFactor` tetap diperbarui/dijaga ≥ 1.3 — menggunakan varian SM-2 standar: EF tidak dinaikkan saat lapse, diperbarui dengan `EF' = max(1.3, EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))`).
- Jika `q >= 3`: `repetitions === 0 → intervalDays = 1`; `repetitions === 1 → intervalDays = 6`; `repetitions >= 2 → intervalDays = Math.max(1, Math.round(intervalDays * easeFactor))`; `repetitions += 1`; `easeFactor = Math.max(1.3, EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))`.
- Estimasi `forgettingRisk` (0–1) dihitung secara transparan dari rasio `elapsedDays / max(1, intervalDays)` menggunakan fungsi eksponensial `1 - 2^(-elapsed / halfLife)` — diberi label jelas sebagai *estimasi risiko lupa berbasis interval* (bukan klaim FSRS retrievability terkalibrasi).
- Field `algorithm` dan `stateVersion` disimpan eksplisit sehingga migrasi ke `ts-fsrs` di masa depan tetap bersih tanpa kehilangan `reviewHistory`.

### Task Breakdown P6

#### `P6-01` — SM-2 Engine & Per-Concept Retention State
1. **Objective:** Mengimplementasikan algoritma SM-2 klasik murni dan model state retensi per konsep (`conceptId` kanonik).
2. **Technical explanation:** Menyimpan `conceptId`, `algorithm: 'sm2-v1'`, `stateVersion: 1`, `schedulingState` (`new` | `learning` | `review` | `relearning`), `repetitions`, `intervalDays`, `easeFactor`, `lapses`, `lastReviewedAt`, `nextReviewAt`, `lastQuality`, `forgettingRisk`, `reviewHistory` (terbatas rapi namun tidak menghapus ringkasan/histori utama).
3. **Expected implementation:** `src/utils/knowledgeRetention.ts` (`createInitialRetentionState`, `applySm2Review`, `computeForgettingRisk`) + tipe di `src/types.ts`.
4. **Dependencies:** `P2-03`, `P3-01`.
5. **Acceptance criteria:** Interval 1 → 6 → `round(6 * EF)`, EF floor 1.3, lapse reset repetitions ke 0 & interval 1, `reviewHistory` selalu append-only pada update state.
6. **Testing requirements:** Unit test setiap rating 0–5, urutan sukses, lapse, EF floor, dan boundary tanggal/timezone (UTC epoch ms).

#### `P6-02` — Multi-Format Retrieval Outcome Mapping
1. **Objective:** Memetakan berbagai format retrieval (flashcard, MCQ, short answer, Feynman, guided application, transfer) ke kualitas SM-2 secara transparan dengan bobot sesuai.
2. **Technical explanation:** Misalnya flashcard `Good` (q=4) bobot recall penuh; MCQ benar tanpa langkah mendapat ceiling quality lebih moderat (q=4) dibanding transfer/Feynman akurat (q=5); `activity_started` tidak pernah memicu review.
3. **Expected implementation:** `mapEvidenceToRetrievalQuality` di `src/utils/knowledgeRetention.ts`.
4. **Dependencies:** `P6-01`, `P3-01`.
5. **Acceptance criteria:** Event non-retrieval diabaikan; bobot antar format terdokumentasi dan konsisten; recall ≠ mastery.
6. **Testing requirements:** Unit test mapping untuk seluruh `sourceType` & `outcomeKind`.

#### `P6-03` — Explainable Review Queue
1. **Objective:** Membangun antrean review per konsep yang terurut dengan alasan prioritas yang dapat dijelaskan.
2. **Technical explanation:** `buildReviewQueue` menggabungkan keterlambatan (`overdueDays`), `forgettingRisk`, performa sebelumnya (`lastQuality`, `lapses`), apakah konsep merupakan prasyarat konsep lain (dari KG), dan apakah masuk target learner (`learnerGoals`). Setiap item membawa `priorityScore` & `reasons: string[]`.
3. **Expected implementation:** `buildReviewQueue` di `src/utils/knowledgeRetention.ts`.
4. **Dependencies:** `P6-01`, `P2-02`.
5. **Acceptance criteria:** Konsep overdue + prasyarat penting berada di atas; setiap item punya alasan manusiawi; konsep yang due tidak otomatis diberi label "tidak dikuasai".
6. **Testing requirements:** Unit test ordering, overdue/upcoming boundary, dan prerequisite boost.

#### `P6-04` — Graph-Aware Interleaved Practice Selector
1. **Objective:** Memilih set konsep untuk latihan interleaved berdasarkan relasi KG (bukan acak).
2. **Technical explanation:** `selectInterleavedConcepts` memilih pasangan/kelompok konsep yang memiliki edge `CONTRASTS_WITH`, shared prerequisite, atau `RELATED_TO` dari konsep target/due, dan menyusun urutan selang-seling yang menghindari topik tak terkait.
3. **Expected implementation:** `selectInterleavedConcepts` di `src/utils/knowledgeRetention.ts`.
4. **Dependencies:** `P6-03`, `P2-02`.
5. **Acceptance criteria:** Hanya mencampur konsep berhubungan; tidak mencampur komponen graf terpisah tanpa relasi.
6. **Testing requirements:** Unit test graf terhubung vs komponen terpisah.

#### `P6-05` — Persistence, Identity Resilience & P4 Integration
1. **Objective:** Memastikan state retensi tersimpan aman di `StudySet.retentionStates?`, tahan terhadap refresh/rename/reorder/regen, dan dibaca P4 untuk `scheduled_review`.
2. **Technical explanation:** Wire update retensi saat `LearningEvidenceEvent` retrieval tercatat di `App.tsx`; masukkan ringkasan due queue ke input P4 orchestrator; pastikan `rewriteConceptReferences` (P2) ikut memindahkan key `retentionStates` bila ID konsep di-rewire.
3. **Expected implementation:** Update `App.tsx`, `adaptiveOrchestrator.ts`, `knowledgeArchitecture.ts`.
4. **Dependencies:** `P6-03`, `P4-02`, `P2-03`.
5. **Acceptance criteria:** Rename konsep / reorder Study Guide / reorder Mind Map / refresh tidak menghapus `reviewHistory`; konsep due berisiko lupa tinggi memicu opsi `scheduled_review` di P4.
6. **Testing requirements:** Integration test persistence round-trip, rename resilience, dan P6→P4 trigger.

#### `P6-06` — Contextual Review Queue UI
1. **Objective:** Menyajikan "Jadwal Review Konsep" secara ringkas di dalam surface existing (`FlashcardsView` dan/atau badge kontekstual `HomeView`) tanpa menambah tab top-level baru.
2. **Technical explanation:** Menampilkan daftar konsep due/mendatang, alasan prioritas, estimasi risiko lupa, dan tombol langsung "Latih Soal", "Explain Back", atau "Latihan Interleaved".
3. **Expected implementation:** Sub-panel ringkas di `FlashcardsView.tsx` (dan prop callback dari `App.tsx`).
4. **Dependencies:** `P6-03`, `P6-04`, `P6-05`.
5. **Acceptance criteria:** Pengguna dapat melihat konsep due, alasannya, dan langsung memulai review; tampilan konsisten dengan Obsidian Editorial; teks menjelaskan secara jujur bahwa jadwal review ≠ skor mastery.
6. **Testing requirements:** SSR smoke test & integration test queue render.

### Definition of Done P6
`P6-01..P6-06` berstatus `VERIFIED`, `tests/p6KnowledgeRetention.test.ts` lulus.

---

## 6. P7 — Mastery Analytics & Learner Control

### Visi & Tujuan
Memperkirakan penguasaan tiap konsep berdasarkan agregasi bukti multi-dimensi yang transparan, dilengkapi analisis bottleneck prasyarat, histori perkembangan, penjelasan grounded, dan kontrol penuh learner.

### Model Mastery & State
- **Field terpisah (`ConceptMasteryAnalytics`):** `conceptId`, `estimatedMastery` (0–100 | `null` bila `not_evaluated`), `confidence` (0–1), `evidenceCount`, `consistency` (0–1), `trend` (`improving` | `stable` | `declining` | `insufficient_data`), `prerequisiteStatus` (`clear` | `observed_weak_prerequisite` | `possible_learning_bottleneck` | `confirmed_dependency_failure` | `no_prerequisites`), `state` (`not_evaluated` | `insufficient_evidence` | `developing` | `in_progress` | `proficient` | `strongly_demonstrated`), `dimensions` (`recall`, `recognition`, `retrieval`, `conceptual`, `procedural`, `transfer` — masing-masing `{ score, count, lastAt }`), `explanation`, `evidenceIds`, `updatedAt`.
- **Aturan Transisi State:**
  - 0 bukti evaluatif → `not_evaluated`.
  - 1–2 bukti (atau confidence < 0.35) → `insufficient_evidence` (tidak pernah langsung `proficient` atau `strongly_demonstrated`!).
  - ≥ 3 bukti: `developing` (<50), `in_progress` (50–74), `proficient` (75–87 dengan konsistensi memadai & ≥ 2 jenis/sesi bukti), `strongly_demonstrated` (≥88 dengan confidence ≥ 0.7, konsistensi tinggi, dan ≥ 1 bukti tingkat lanjut `conceptual`/`procedural`/`transfer`).
- **Pemisahan Gamification:** XP, streak, badge, dan jumlah aktivitas dibuka **tidak pernah** masuk ke rumus mastery.

### Task Breakdown P7

#### `P7-01` — Evidence-Based Concept Mastery Estimator
1. **Objective:** Menghitung estimasi mastery per konsep lintas 6 dimensi kemampuan secara deterministik & dapat diuji.
2. **Technical explanation:** Bobot per dimensi & kualitas bukti (`transfer` > `conceptual`/`procedural` > `retrieval` > `recognition` > `recall`), recency decay, consistency (variansi/stabilitas hasil terakhir), confidence (jumlah bukti + keragaman dimensi + recency), trend (perbandingan window awal vs akhir). Mengabaikan `activity_started`, `activity_completed` tanpa bukti hasil, dan seluruh metrik gamifikasi.
3. **Expected implementation:** `computeConceptMastery`, `computeAllConceptMastery` di `src/utils/masteryAnalytics.ts`.
4. **Dependencies:** `P3-01`, `P2-03`.
5. **Acceptance criteria:** 1 jawaban benar → `insufficient_evidence` (bukan `proficient`); `insufficient_evidence` terpisah dari `developing` (low mastery); XP/streak tidak memengaruhi angka; dimensi kemampuan terpisah akurat.
6. **Testing requirements:** Unit test semua 6 state, multi-dimension weighting, consistency, trend, dan single-answer guard.

#### `P7-02` — Prerequisite Bottleneck Analysis
1. **Objective:** Menganalisis hambatan prasyarat berbasis KG tanpa melebih-lebihkan sebab-akibat.
2. **Technical explanation:** Hanya menelusuri edge `learning_dependency`. Membedakan:
   - `observed_weak_prerequisite`: prasyarat lemah, konsep target belum dievaluasi atau belum cukup bukti.
   - `possible_learning_bottleneck`: prasyarat lemah/insufficient DAN konsep target lemah (1–2 bukti gagal).
   - `confirmed_dependency_failure`: prasyarat terbukti lemah DAN konsep target gagal berulang disertai diagnosis `prerequisite_gap` berulang/terkonfirmasi.
3. **Expected implementation:** `analyzePrerequisiteBottlenecks` di `src/utils/masteryAnalytics.ts`.
4. **Dependencies:** `P7-01`, `P2-02`, `P3-05`.
5. **Acceptance criteria:** Edge `RELATED_TO` tidak memicu bottleneck; ketiga tingkat klasifikasi dibedakan akurat.
6. **Testing requirements:** Unit test ketiga tingkat status dan non-prerequisite exclusion.

#### `P7-03` — Historical Progression Snapshots
1. **Objective:** Menyimpan snapshot berkala untuk melacak perkembangan mastery dari waktu ke waktu tanpa membengkakkan storage.
2. **Technical explanation:** `recordMasterySnapshot` menyimpan ringkasan per-timestamp (`snapshotId`, `timestamp`, `conceptStates: Record<string, { state, estimatedMastery, confidence }>`, `summary: { evaluatedCount, proficientCount, developingCount }`) dengan throttling/dedup (mis. hanya tambah bila ada perubahan state/mastery signifikan atau melewati interval minimum, serta batas kapasitas wajar).
3. **Expected implementation:** Helper snapshot di `src/utils/masteryAnalytics.ts` + field opsional `masteryHistory?` pada `StudySet`.
4. **Dependencies:** `P7-01`.
5. **Acceptance criteria:** Perubahan mastery tercatat kronologis; refresh tidak menghilangkan histori; tidak ada spam snapshot identik.
6. **Testing requirements:** Unit test recording, deduplication, dan cap policy.

#### `P7-04` — Explainable Mastery Narrative Generator
1. **Objective:** Menghasilkan penjelasan bahasa manusia yang 100% grounded pada `ConceptMasteryAnalytics` dan `LearningEvidenceEvent` aktual.
2. **Technical explanation:** Template deterministik berbasis data: menyebut state, jumlah bukti, dimensi terkuat/terlemah/belum teruji, trend, dan prasyarat bila relevan. Tidak pernah mengklaim kemampuan transfer bila bukti transfer = 0.
3. **Expected implementation:** `generateMasteryExplanation` di `src/utils/masteryAnalytics.ts`.
4. **Dependencies:** `P7-01`, `P7-02`.
5. **Acceptance criteria:** Narasi selalu konsisten dengan `dimensions`, `evidenceCount`, dan `prerequisiteStatus`; zero hallucinated claims.
6. **Testing requirements:** Unit test narasi untuk tiap state dan kondisi tanpa bukti transfer.

#### `P7-05` — Learner Control Model (Goals, Priority, Reassessment)
1. **Objective:** Menyimpan preferensi/target belajar pengguna secara terpisah dari evaluasi sistem.
2. **Technical explanation:** `LearnerGoalPreferences` (`targetConceptIds`, `priorityConceptIds`, `updatedAt`). Perubahan preferensi memengaruhi prioritas P4 & P6, **tidak pernah** mengubah `estimatedMastery` atau menghapus `learningEvidence`.
3. **Expected implementation:** Helper di `src/utils/masteryAnalytics.ts` + field opsional `learnerGoals?` pada `StudySet`.
4. **Dependencies:** `P7-01`.
5. **Acceptance criteria:** Menandai konsep sebagai target/prioritas tidak mengubah skor mastery; memengaruhi prioritas rekomendasi P4/queue P6.
6. **Testing requirements:** Unit test isolation preferensi vs mastery.

#### `P7-06` — MasteryAnalyticsPanel UI Integration
1. **Objective:** Menampilkan analitik penguasaan konsep, bottleneck, histori, inspeksi bukti, dan kontrol learner secara ringkas dalam surface existing (tanpa tab top-level baru).
2. **Technical explanation:** `src/components/MasteryAnalyticsPanel.tsx` diintegrasikan sebagai sub-tab/panel kontekstual di `MistakeNotebookView` (atau `StudyGuideView` — akan diputuskan pasti pada Stage 2 audit) dengan filter state, detail per konsep (6 dimensi, bukti pendukung, diagnosis + tombol override, tombol "Prioritaskan", tombol "Uji Ulang Konsep", tombol "Buka Study Guide"), serta pemisahan visual yang jelas dari metrik engagement.
3. **Expected implementation:** `src/components/MasteryAnalyticsPanel.tsx` + integrasi minimal di view existing & `App.tsx`.
4. **Dependencies:** `P7-01..P7-05`.
5. **Acceptance criteria:** Menampilkan state, confidence, evidence count, dimensi, bottleneck, histori ringkas, dan seluruh kontrol learner; tidak ada grafik dekoratif tanpa makna keputusan.
6. **Testing requirements:** SSR smoke test & integration test panel render.

#### `P7-07` — Cross-Phase Integration (P3/P4/P5/P6 ↔ P7)
1. **Objective:** Memastikan setiap `LearningEvidenceEvent` baru memperbarui mastery secara konsisten dan ringkasan mastery dikirim ke P4 (mis. untuk `transfer_challenge`) & P5 (penentuan difficulty).
2. **Technical explanation:** Pipeline sinkronisasi deterministik di `App.tsx` (1 helper tunggal `appendLearningEvidenceAndSync`) agar P3, P6, dan P7 selalu membaca event yang sama tanpa duplikasi.
3. **Expected implementation:** Helper orkestrasi state di `src/utils/learningEvidence.ts` / `App.tsx`.
4. **Dependencies:** `P7-01..P7-03`, `P6-05`, `P4-02`, `P5-04`.
5. **Acceptance criteria:** Satu event belajar → tersimpan 1 kali → memperbarui P6 (bila retrieval) + P7 (bila evaluatif) + snapshot bila berubah + terbaca oleh P4.
6. **Testing requirements:** Integration test `Evidence → Retention + Mastery + Orchestrator`.

### Definition of Done P7
`P7-01..P7-07` berstatus `VERIFIED`, `tests/p7MasteryAnalytics.test.ts` lulus.

---

## 7. P8 — Platform Reliability & Engineering Hardening (Cross-Cutting)

### Visi & Tujuan
Memastikan seluruh sistem P2–P7 andal di kondisi nyata: materi besar, error API, API key terbatas, storage hampir penuh, pembatalan, race condition, migrasi data lama, dan keamanan aplikasi.

### Task Breakdown P8

#### `P8-01` — Storage Architecture Audit & Quota Integration
1. **Objective:** Mengaudit `localStorage`, IndexedDB, `storage.ts`, `storageQuota.ts`, `StorageManagerModal.tsx`, `nativeBinaryStore.ts`, dan `exportImport.ts` untuk reuse/perbaikan (tanpa duplikasi).
2. **Technical explanation:** Mencari duplikasi data, cache tanpa batas, write tak perlu, unhandled quota error, dan korupted record.
3. **Expected implementation:** Audit tercatat di baseline + perbaikan terarah pada modul existing (termasuk penanganan gagal simpan yang jelas, bukan silent fail).
4. **Dependencies:** Stage 1 plan tersimpan.
5. **Acceptance criteria:** Tidak ada storage quota manager duplikat; kegagalan persistence dilaporkan jujur.
6. **Testing requirements:** Unit/failure test quota error & corrupted record handling.

#### `P8-02` — Data Lifecycle & Bounded Cache Policy
1. **Objective:** Membedakan data inti (learning history, KG, Study Guide) dari data sementara/cache serta menetapkan batas ukuran/TTL cache.
2. **Technical explanation:** Memastikan cache tidak tumbuh tanpa batas, sementara histori belajar inti tidak pernah dihapus otomatis tanpa kebijakan/aksi pengguna eksplisit.
3. **Expected implementation:** Helper cleanup/pruning terukur (hanya cache/transient & batas aman snapshot/telemetry) + ekspos info di `StorageManagerModal` bila relevan.
4. **Dependencies:** `P8-01`.
5. **Acceptance criteria:** Cache lama/berlebih dapat dibersihkan; data belajar inti tetap aman.
6. **Testing requirements:** Unit test TTL/cap cleanup dan preservasi data inti.

#### `P8-03` — Versioned Schema Migration & Backward Compatibility
1. **Objective:** Menjamin data `StudySet` lama (P0/P1/v1) dimigrasi aman ke schema P2–P8 tanpa kehilangan data.
2. **Technical explanation:** `src/utils/schemaMigration.ts` dengan `CURRENT_STUDY_SET_SCHEMA_VERSION = 2`. Langkah wajib: cek versi → validasi sebelum transformasi → transformasi aman idempotent (stable concept IDs, stable section IDs, default containers) → pertahankan data yang dapat diselamatkan → catat warning/error → kembalikan `status: 'up_to_date' | 'migrated' | 'partial' | 'failed'` (tidak pernah mengklaim berhasil bila gagal sebagian). Wire ke `storage.ts` & `exportImport.ts`.
3. **Expected implementation:** `src/utils/schemaMigration.ts` + integrasi load/import.
4. **Dependencies:** `P2-03`, `P2-04`.
5. **Acceptance criteria:** Fixture legacy v1 termigrasi utuh & idempotent; fixture korup sebagian menghasilkan `partial` + menyelamatkan field valid; fixture tak valid menghasilkan `failed` tanpa crash.
6. **Testing requirements:** Unit & integration test dengan legacy fixtures (bukan hanya data kosong), partial corruption, dan failed migration.

#### `P8-04` — AI Provider Orchestration Audit (1–2 Key Predictability)
1. **Objective:** Mengaudit multi-provider routing, slot API key, cooldown, rate limit, timeout, retry, dan `AbortController`.
2. **Technical explanation:** Memverifikasi perilaku saat hanya 1–2 API key aktif, cooldown 429, fallback order, dan penghindaran retry tanpa batas.
3. **Expected implementation:** Audit terdokumentasi + perbaikan terarah pada `aiProvider.ts` / `customProvider.ts` / `customRateLimiter.ts` / `modelHealth.ts` hanya bila ditemukan celah nyata.
4. **Dependencies:** Stage 1 plan tersimpan.
5. **Acceptance criteria:** Perilaku dapat diprediksi dengan 1–2 key; tidak ada infinite retry; timeout & abort bekerja.
6. **Testing requirements:** Regresi `aiProviderFailover.test.ts`, `customRateLimiter.test.ts` + test tambahan bila ada perbaikan.

#### `P8-05` — AI Response Validation Layer
1. **Objective:** Memvalidasi setiap output AI terstruktur sebelum disimpan ke canonical data store.
2. **Technical explanation:** `src/utils/aiResponseValidator.ts` memeriksa JSON valid, field wajib, `conceptId`/`sectionId`/`evidenceId` eksis, enum valid, rentang confidence `[0, 1]`, batas ukuran, duplikasi ID, dan relasi cacat.
3. **Expected implementation:** `src/utils/aiResponseValidator.ts` + wire pada path AI P3/P4/P5 (dan helper untuk KG/Study Guide).
4. **Dependencies:** `P2-03`, `P2-04`.
5. **Acceptance criteria:** Payload invalid/hallucinated ID/out-of-range confidence ditolak dengan pesan error jelas sebelum menyentuh state kanonik.
6. **Testing requirements:** Unit test untuk setiap aturan validasi & malformed JSON.

#### `P8-06` — Concurrency, Cancellation & Stale-Response Rejection
1. **Objective:** Mencegah race condition dan response lama menimpa data terbaru.
2. **Technical explanation:** Menggunakan request identity / version epoch token (`createRequestGuard` / `shouldAcceptVersionedResult`, memperluas `shouldAcceptAsyncRecoveryResult` dari P1) serta `AbortController` pada operasi async baru (diagnosis AI, orchestrator AI, incremental regeneration).
3. **Expected implementation:** Helper guard ringan + integrasi pada async handlers baru di `App.tsx` / `activeLearning` / `learningDiagnosis`.
4. **Dependencies:** `P8-04`.
5. **Acceptance criteria:** Response out-of-order (request #1 selesai setelah request #2) selalu ditolak; request dibatalkan tidak mengubah state.
6. **Testing requirements:** Unit test out-of-order resolution dan cancellation.

#### `P8-07` — Performance Evaluation (Evidence-Based)
1. **Objective:** Mengevaluasi bottleneck performa pada dokumen besar, graf besar, Study Guide, dan bank soal tanpa optimasi prematur.
2. **Technical explanation:** Audit kompleksitas `computeKnowledgeCoverageReport`, `computeAllConceptMastery`, `buildReviewQueue`, dan render list besar (memastikan penggunaan `Map`/`Set` O(N) bukan nested `.find()` O(N²), plus `useMemo` di panel baru).
3. **Expected implementation:** Benchmark ringkas / verifikasi kompleksitas pada tes + perbaikan terukur bila ditemukan O(N²).
4. **Dependencies:** `P2–P7`.
5. **Acceptance criteria:** Pemrosesan 500 konsep & 2.000 evidence berjalan cepat (<500ms di Node) tanpa loop kuadratik; tidak ada optimasi spekulatif.
6. **Testing requirements:** Performance sanity test di `tests/p8ReliabilityAndMigration.test.ts`.

#### `P8-08` — Security Audit & Remediation
1. **Objective:** Mengaudit dan memperbaiki celah keamanan pada backend (`server.ts`) dan frontend (`src/`).
2. **Technical explanation:** Memeriksa batas API key, validasi input & file upload (ukuran/MIME/ekstensi), sanitasi HTML/XSS, validasi URL (mencegah skema berbahaya & akses jaringan internal pada proxy custom), path traversal, CORS, rate limiting, kebocoran pesan error, dan penanganan output AI tak tepercaya. Tidak menambah auth yang tidak diminta model local-first.
3. **Expected implementation:** Perbaikan langsung pada temuan terverifikasi di `server.ts` / `src/` + dokumentasi ringkas hasil audit & verifikasi.
4. **Dependencies:** Stage 1 plan tersimpan (prioritas tinggi — jalankan audit di Step 2 dan perbaiki temuan kritis lebih awal).
5. **Acceptance criteria:** Seluruh temuan kritis/tinggi terverifikasi telah diperbaiki dan diuji; tidak ada secret di frontend.
6. **Testing requirements:** Unit/integration security verification tests + dependency audit bila tersedia.

#### `P8-09` — Cross-Phase Integration, Workflow E2E & Failure-Scenario Tests
1. **Objective:** Menambahkan suite pengujian terpadu yang mencakup 13 langkah alur E2E dan 9 skenario kegagalan menggunakan runner existing (`tsx --test`).
2. **Technical explanation:** Karena environment tidak memiliki headless browser, alur E2E diuji sebagai deterministic workflow integration (ingestion → KG → Mind Map/Study Guide → assessment → salah → diagnosis → orchestrator → active learning → evidence → mastery → retention → serialize/migrate/reload → konsistensi) plus SSR `renderToStaticMarkup` untuk komponen UI baru. Keterbatasan ketiadaan browser headless dilaporkan secara jujur.
3. **Expected implementation:** `tests/p8ReliabilityAndMigration.test.ts`.
4. **Dependencies:** `P2–P8-08`.
5. **Acceptance criteria:** Seluruh 13 langkah E2E dan 9 skenario kegagalan (AI provider gagal, timeout, invalid output, quota exceeded, partial processing, missing mapping, stale graph, failed migration, cancelled request) lulus.
6. **Testing requirements:** `npm test` (seluruh suite P0–P8).

#### `P8-10` — Final Verification, PRD Sync & Execution Report
1. **Objective:** Menjalankan verifikasi menyeluruh (`npm test`, `tsc --noEmit`, `vite build`, HTTP smoke check) dan menyinkronkan dokumentasi.
2. **Technical explanation:** Memastikan tidak ada regresi P0/P1/existing features, memperbarui `P2-P8_PROGRESS.md` & `DOKUMENTASI_SISTEM_PRD.md`, dan menyusun Final Execution Report (A–G).
3. **Expected implementation:** Update `docs/roadmap/P2-P8_PROGRESS.md`, `DOKUMENTASI_SISTEM_PRD.md`, restart dev server jika `server.ts` berubah.
4. **Dependencies:** Semua task prioritas selesai atau terdokumentasi statusnya.
5. **Acceptance criteria:** Build lulus, type-check lulus, semua test lulus (atau kegagalan dilaporkan jujur), HTTP 200 smoke check sukses.
6. **Testing requirements:** `npm test`, `tsc --noEmit`, `vite build`, HTTP check `http://127.0.0.1:3000/`.

### Definition of Done P8 & Keseluruhan P2–P8
Sesuai Section 14 Master Directive: Architecture, Functionality, Quality, Data Safety, dan Documentation seluruhnya terverifikasi secara jujur berdasarkan bukti eksekusi aktual.

---

## 8. Stage 2 — Repository-Specific Execution Mapping

*Diperbarui pada 2026-12-18 berdasarkan audit aktual di `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md`.*

### 8.1. Pemetaan Status Fitur & Target File Aktual

| Task Group | Sudah Tersedia (Reuse) | Parsial (Extend) | Belum Tersedia (Create) | Target File Utama |
|---|---|---|---|---|
| **P8-08 Kritis (Awal)** | `assertPublicHttpUrl`, `validateCustomBaseUrlSyntax`, `rel="noopener noreferrer"`, `multer` 15MB | `isPrivateIpAddress` (hex IPv6 bypass), `resolveUpstreamConfig` (`sk-` silent fallback), `importStudySetZip` (no zip-slip/size guard), `href` tanpa cek protokol, missing timeout/headers | Helper `toSafeHttpUrl` + helper `isPrivateIpAddress` yang teruji | `server.ts`, `src/utils/customProvider.ts`, `src/utils/exportImport.ts`, `src/components/DeepResearchView.tsx`, `src/components/ExcalidrawWhiteboardPanel.tsx` |
| **P2 (Knowledge Arch)** | `knowledgeGraph.ts` (12 relasi, `ConceptIdentityRegistry`, `evaluateKnowledgeGraphReadiness`, `findPrerequisiteAncestors`, `convertKnowledgeGraphToMindMap`, `migrateKnowledgeGraphSchema`) | `bindStudyGuideSectionsToGraph` (`sec-${idx+1}` posisional, single index), `MindMapView.tsx` (edge tanpa tipe dianggap prereq, navigasi index tunggal), `StudyGuideView.tsx` (belum ada coverage report unit-based/stale badge) | `src/utils/knowledgeArchitecture.ts` (semantic category, stable ID & reconciliation, many-to-many `ConceptSectionBinding`, `computeKnowledgeCoverageReport`, `computeChangeImpactPlan` / incremental invalidation) | `src/types.ts`, `src/utils/knowledgeArchitecture.ts`, `src/utils/knowledgeGraph.ts`, `src/utils/learningRecovery.ts`, `src/components/MindMapView.tsx`, `src/components/StudyGuideView.tsx` |
| **P3 (Diagnosis + Evidence)** | `src/constants/misconceptions.ts` (tag Kimia/Inggris), `MistakeRecord`, `MistakeNotebookView.tsx` | `learnerProfile.ts` (hanya hitung frekuensi tag & `rootPrerequisiteGaps`) | `src/utils/learningEvidence.ts`, `src/utils/learningDiagnosis.ts` | `src/types.ts`, `src/utils/learningEvidence.ts`, `src/utils/learningDiagnosis.ts`, `src/App.tsx`, `src/components/QuestionLearningContextDrawer.tsx`, `src/components/MistakeNotebookView.tsx` |
| **P4 (Orchestrator)** | `launchConceptDrill`, `handleNavigateToStudyGuideFromContext`, `QuestionLearningContextDrawer` | `learnerProfile.ts` (`pacingDirective` sederhana untuk prompt soal) | `src/utils/adaptiveOrchestrator.ts` (hybrid 3-layer A/B/C + feedback) | `src/types.ts`, `src/utils/adaptiveOrchestrator.ts`, `src/components/SmartStudyView.tsx`, `src/components/QuestionLearningContextDrawer.tsx`, `src/App.tsx` |
| **P5 (Active Learning)** | `FeynmanCoachPanel.tsx`, `FlashcardsView.tsx`, `workedExamples`, `commonPitfalls`, Mini Labs (`calculusEngine`, `chemistryEngine`, `matrixEngine`, `englishEngine`), P1 recovery | `FeynmanSession` & `FlashcardItem` (belum ada `conceptIds?` & emit evidence) | `src/utils/activeLearning.ts`, `src/components/ActiveLearningDrawer.tsx` | `src/types.ts`, `src/utils/activeLearning.ts`, `src/components/ActiveLearningDrawer.tsx`, `src/components/FeynmanCoachPanel.tsx`, `src/components/FlashcardsView.tsx`, `src/App.tsx` |
| **P6 (Retention)** | `FlashcardsView.tsx` (status manual `new`/`learning`/`known`), `storage.ts` | Belum ada scheduling per konsep | `src/utils/knowledgeRetention.ts` (SM-2 klasik `sm2-v1`, review queue, KG-aware interleaving) | `src/types.ts`, `src/utils/knowledgeRetention.ts`, `src/components/FlashcardsView.tsx`, `src/utils/adaptiveOrchestrator.ts`, `src/App.tsx` |
| **P7 (Mastery Analytics)** | `MistakeNotebookView.tsx` (host sub-tab), `findPrerequisiteAncestors`, `launchConceptDrill` | `learnerProfile.ts` (`ConceptMasteryRecord` sederhana) & `KnowledgeNode.masteryScore` | `src/utils/masteryAnalytics.ts`, `src/components/MasteryAnalyticsPanel.tsx` | `src/types.ts`, `src/utils/masteryAnalytics.ts`, `src/components/MasteryAnalyticsPanel.tsx`, `src/components/MistakeNotebookView.tsx`, `src/App.tsx` |
| **P8 (Reliability)** | `storage.ts`, `storageQuota.ts`, `nativeBinaryStore.ts`, `StorageManagerModal.tsx`, `aiProvider.ts`, `customRateLimiter.ts`, `modelHealth.ts`, `jsonResilient.ts`, `abort.ts` | `storage.ts` (silent IDB write error, model cache tanpa TTL), `exportImport.ts` (tidak mempertahankan field P2–P8) | `src/utils/schemaMigration.ts`, `src/utils/aiResponseValidator.ts` | `src/utils/schemaMigration.ts`, `src/utils/aiResponseValidator.ts`, `src/utils/storage.ts`, `src/utils/exportImport.ts`, `src/components/StorageManagerModal.tsx`, `tests/p8ReliabilityAndMigration.test.ts` |

### 8.2. Keputusan UI & Resolusi `UD-001` / `UD-002`
- **`UD-001` (Mastery UI Host):** `MasteryAnalyticsPanel` ditempatkan sebagai segmented sub-tab **`Penguasaan & Analitik`** di dalam **`MistakeNotebookView.tsx`** (bersanding dengan `Bank Soal Salah & Diagnosis`). Alasannya: `MistakeNotebookView` masih ringkas (458 baris), secara semantik merupakan pusat evaluasi/kelemahan, dan menjaga 0 tab navigasi top-level baru.
- **`UD-002` (Urutan Keamanan Kritis):** Ditemukan 1 bug HIGH (hex IPv4-mapped IPv6 bypass di `server.ts:727`) dan 3 bug MEDIUM (`sk-` silent fallback ke DeepSeek, `href` tanpa cek protokol, `importStudySetZip` tanpa zip-slip/size guard). Seluruhnya **diperbaiki segera sebelum memulai fitur P2**.
- **P6 UI Host:** Sub-bagian/toggle **`Jadwal Review Konsep`** ditempatkan langsung di `FlashcardsView.tsx` (menampilkan due queue, alasan prioritas, risiko lupa, dan aksi Latih Soal / Explain Back / Interleaved Practice).
- **P2 UI Host:** Indikator coverage unit-based jujur (parsial/unmapped/ready) & aksi stale section di `StudyGuideView.tsx` dan `MindMapView.tsx`.
- **P3/P4 UI Host:** Ringkasan diagnosis + override di `MistakeNotebookView.tsx` & `QuestionLearningContextDrawer.tsx`; kartu rekomendasi adaptif "Langkah Berikutnya" (Accept/Skip/Dismiss/Alternatif) di `SmartStudyView.tsx` (pasca-jawab) & `QuestionLearningContextDrawer.tsx`.
- **P5 UI Host:** `ActiveLearningDrawer.tsx` dibuka sebagai overlay slide-over dari `App.tsx` sehingga state kuis tetap utuh.

### 8.3. Urutan Eksekusi Final
1. **Batch 0 — Critical Security Fixes (`P8-08` core)** + `walkthrough.md` draft nanti.
2. **Batch 1 — Shared Contracts (`src/types.ts`) + P2 (`knowledgeArchitecture.ts` + integrasi)** + `tests/p2KnowledgeArchitecture.test.ts`.
3. **Batch 2 — Shared Evidence (`learningEvidence.ts`) + P3 (`learningDiagnosis.ts` + integrasi)** + `tests/p3LearningDiagnosis.test.ts`.
4. **Batch 3 — P5 (`activeLearning.ts` + `ActiveLearningDrawer.tsx` + Feynman/Flashcard tagging) & P6 (`knowledgeRetention.ts` + `FlashcardsView` queue)** — catatan: membuat registry P5 & tipe P6 sebelum/bersama P4 membuat kontrak `adaptiveOrchestrator.ts` langsung terhubung bersih ke eligibility P5 dan `scheduled_review` P6 tanpa stub!
5. **Batch 4 — P4 (`adaptiveOrchestrator.ts` + UI card)** + `tests/p4AdaptiveOrchestrator.test.ts`.
6. **Batch 5 — P7 (`masteryAnalytics.ts` + `MasteryAnalyticsPanel.tsx` + `MistakeNotebookView` sub-tab)** + `tests/p7MasteryAnalytics.test.ts`.
7. **Batch 6 — P8 Hardening (`schemaMigration.ts`, `aiResponseValidator.ts`, `storage.ts`, `exportImport.ts`, concurrency helper)** + `tests/p8ReliabilityAndMigration.test.ts` (unit + integration + 13-step E2E workflow + 9 failure scenarios + perf sanity + security PoC tests).
8. **Batch 7 — Final Verification, PRD Sync, `walkthrough.md` Security Summary + PoC, `restart_dev_server` (karena `server.ts` diubah), & Section 15 Report.**


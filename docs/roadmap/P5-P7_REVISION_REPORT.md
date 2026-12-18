# THEALEARN — P5–P7 REDIRECTION & EVIDENCE INTEGRITY REVISION REPORT (`v2.1`)

> **Tanggal:** 18 Desember 2026  
> **Versi sistem:** `v2.1` (Revisi terarah P5–P7 di atas baseline `v2.0` P0–P8)  
> **Status keseluruhan:** `VERIFIED`  
> **Rencana terkait:** `docs/roadmap/P5-P7_REVISION_PLAN.md`  
> **Catatan dokumen terdahulu:** `docs/roadmap/P5-P7_EXECUTION_PLAN.md` tidak ditemukan di repositori ini; dokumen roadmap yang tersedia adalah `docs/roadmap/P2-P8_EXECUTION_PLAN.md`, `docs/roadmap/P2-P8_PROGRESS.md`, dan `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md`.

---

## 1. Masalah Sebelum Revisi (Hasil Audit `v2.0`)

1. **Integritas bukti longgar (`src/utils/learningEvidence.ts`):**
   - `isEvaluativeOutcome` menggunakan *denylist* (`!NON_EVALUATIVE_OUTCOMES.has(...)`) sehingga `outcomeKind` baru/tak dikenal otomatis dianggap evaluatif.
   - Belum ada pemisahan kelas bukti (`telemetry`, `self_report`, `evaluated_performance`, `legacy_unverified`) maupun status evaluasi (`evaluated`, `unevaluated`, `uncertain`, `needs_review`).
   - `isRetrievalEvidence` meloloskan `prediction_evaluated` dan `transfer_evaluated` yang berasal dari *self-rating* pengguna, serta tidak menolak jawaban yang diberikan setelah solusi dibuka (`answerExposedBeforeResponse`).
   - `createFeynmanEvidence` tidak memvalidasi apakah jawaban pengguna kosong/trivial/berulang atau apakah skor rubrik AI valid (`0..5`, *finite*).
   - Pemangkasan log saat melewati 2.500 event tidak menyimpan ringkasan arsip untuk bukti evaluatif yang terpotong.
2. **P5 memaksa penulisan panjang & menilai *self-report* (`activeLearning.ts`, `ActiveLearningDrawer.tsx`):**
   - *Guided Application* memaksa 5 tahap teks + slider keyakinan diri `1–5` dan mengonversinya menjadi skor evaluatif `guided_application_completed`.
   - *Conceptual Contrast* mewajibkan refleksi tertulis dan menilai dari checkbox + panjang teks (`>= 25` karakter) sebagai `contrast_completed`.
   - *Predict & Explore* mewajibkan teks (`>= 5` karakter) lalu mengubah *self-rating* (`accurate`/`partial`/`incorrect`) menjadi `prediction_evaluated` (`isRetrieval: true`).
   - *Transfer Challenge* mewajibkan teks (`>= 10` karakter) lalu mengubah *self-rating* (`strong`/`developing`/`needs_work`) menjadi `transfer_evaluated` (`isRetrieval: true`).
   - Callback `onComplete` pada drawer hanya menerima satu event tunggal sehingga bukti objektif, refleksi, dan keyakinan tidak dapat dipisahkan rapi.
3. **Kualitas distraktor & kompatibilitas P3 (`learningDiagnosis.ts`):**
   - `QuestionItem` belum memiliki metadata opsi terstruktur (`optionId`, kategori miskonsepsi, hipotesis tentatif, alasan keliru, grounding) maupun validator kualitas soal/distraktor.
   - `learningDiagnosis.ts` belum menyaring `priorEvidence` melalui `isEvaluatedPerformanceEvent`.
4. **P6 SM-2 rentan inflasi & sinyal tidak sah (`knowledgeRetention.ts`):**
   - Belum memeriksa kelas bukti, status evaluasi, jumlah hint, reliabilitas evaluator, maupun eksposur jawaban.
   - Masih menyisakan cabang string usang `'error_correction'`.
   - Mengulang `questionId` identik dalam sesi yang sama tetap menaikkan `repetitions` dan `intervalDays`.
   - Belum ada fungsi rekonstruksi `retentionStates` pasca-migrasi.
5. **P7 Mastery belum membedakan keragaman soal & belum menandai sifat heuristik (`masteryAnalytics.ts`, `MasteryAnalyticsPanel.tsx`):**
   - 5 pengulangan `questionId` identik menghasilkan bobot dan keyakinan yang setara dengan 5 soal unik.
   - Belum membatasi perhitungan strictly ke ID node Knowledge Graph kanonis saat KG tersedia.
   - Belum menandai secara eksplisit bahwa bobot dimensi, peluruhan 21 hari, dan ambang status merupakan heuristik sistem (bukan standar psikometri terkalibrasi empiris).

---

## 2. Perubahan Arah Desain & Pedagogi

TheaLearn kembali menegakkan prinsip **quiz-first, evidence-driven, bebas kewajiban menulis panjang**:
- Pengguna dapat langsung memilih jawaban atau mengerjakan item singkat untuk mendapatkan umpan balik instan dan bukti performa objektif.
- Petunjuk (*hint*), langkah solusi, catatan coretan (*scratchpad*), refleksi, tingkat keyakinan (`1–5`), dan *self-rating* bersifat **100% opsional** dan dicatat terpisah — tidak pernah memaksa input teks dan tidak pernah menggantikan evaluasi objektif.
- Jika suatu konsep/artefak belum memiliki opsi atau kunci jawaban objektif (misalnya hanya *worked example* atau tidak ada soal transfer berbeda), sistem menampilkannya secara jujur (`canEvaluateObjectively: false`) dan mencatatnya sebagai `telemetry` / `self_report` tanpa mengarang distraktor maupun memalsukan skor mastery/SM-2.

---

## 3. Ringkasan Implementasi per Area

### 3.1 *Rapid Guided Problem Solving* & Pola P5 Lainnya
- **`guided_application` (*Pemecahan Masalah Cepat* / *Rapid Guided Problem Solving*):** Key pola dipertahankan demi kompatibilitas P4/data lama. `buildRapidGuidedProblemPayload` menyajikan opsi pilihan langsung (atau `short_answer` deterministik) bila soal tersedia, dengan hint progresif yang tidak membocorkan langkah akhir. `submitRapidGuidedProblem` memeriksa jawaban via `evaluateQuestionSubmission`, mengembalikan umpan balik progresif (benar/salah, penjelasan kunci, alasan opsi lain keliru, petunjuk distraktor tentatif), dan memisahkan `hint_revealed`, `confidence_reported`, serta `note_submitted` ke event terpisah. Jawaban kosong atau fallback *worked example* hanya memancarkan `telemetry`.
- **`conceptual_contrast` (*Kontras Konseptual*):** Mempertahankan pemilihan pasangan dari KG (`CONTRASTS_WITH` → prasyarat sama → sibling → `RELATED_TO`, menolak node terisolasi). Menyusun 2–3 item pencocokan deterministik dengan label konsep disamarkan (`[konsep ini]`). `submitConceptualContrast` memancarkan `contrast_evaluated` tertaut ke **kedua** `conceptIds`; refleksi tertulis hanya dicatat sebagai `telemetry` (`note_submitted`).
- **`predict_and_explore` (*Prediksi & Eksplorasi*):** Memprioritaskan artefak dengan opsi objektif (`target_question` / `answered_question` → `common_pitfall` tepat vs miskonsepsi). Untuk `worked_example`, menandai `canEvaluateObjectively: false` (tanpa distraktor buatan); prediksi terbuka + *self-rating* hanya memancarkan `telemetry` + `self_report` (`isEvaluative: false`, `isRetrieval: false`). Menolak mengarang hasil untuk node tanpa artefak (`null`).
- **`transfer_challenge` (*Tantangan Transfer*):** Mempertahankan 3 tier adaptif (`foundational`, `applied`, `novel_transfer`) dari `mastery`. Memilih soal berbeda (`id !== excludeQuestionId`) bila tersedia dan memancarkan `transfer_evaluated` (`dimension: 'transfer'`). Bila belum ada soal berbeda, menampilkan mode terbuka jujur + CTA *Drill Soal*.
- **`explain_back` (*Jelaskan Kembali · Opsional*):** Tetap memakai ulang `FeynmanCoachPanel` dengan keterangan bahwa jalur ini opsional dan dievaluasi berbasis rubrik AI tervalidasi.

### 3.2 Distractor Engineering & Kompatibilitas P3/P4
- **Modul baru `src/utils/distractorEngineering.ts`:**
  - `DISTRACTOR_CATEGORIES` (10 kategori miskonsepsi distraktor berlabel ID/EN yang dipetakan ke `LearningErrorCategory`).
  - `makeStableOptionId`, `extractQuestionOptionMetadata`, dan `interpretDistractorSelection` (selalu mengembalikan `status: 'possible'`, tidak pernah mengonfirmasi miskonsepsi dari satu jawaban salah).
  - `validateQuestionAndDistractors` memvalidasi 8 kriteria kualitas: `MISSING_ANSWER_KEY`, `INVALID_CORRECT_COUNT`, `DUPLICATE_OPTION`, `NEAR_DUPLICATE_OPTION`, `EMPTY_OR_AMBIGUOUS_OPTION`, `IMPLAUSIBLE_OR_TRIVIAL_DISTRACTOR`, `LENGTH_OUTLIER_OPTION`, `INVALID_MISCONCEPTION_MAPPING`, `MISSING_CONCEPT_LINK`, `INVALID_CONCEPT_LINK`, `MISSING_SOURCE_GROUNDING`, `INVALID_EVIDENCE_LINK`, dan `ANSWER_LEAKAGE`.
- **`src/utils/learningDiagnosis.ts`:** Menyaring `priorEvidence` melalui `isEvaluatedPerformanceEvent` dan menyematkan metadata distraktor tentatif (`selectedOptionId`, `distractorHypothesis`, `distractorCategory`, `interpretationStatus: 'possible'`) pada `observedEvidence`.
- **`src/utils/adaptiveOrchestrator.ts`:** Menyelaraskan label `guided_application` (*Pemecahan Masalah Cepat*) dan alasan `transfer_challenge` (*Estimasi penguasaan*).

### 3.3 Klasifikasi Bukti 3 Kategori (+ `legacy_unverified`)
Di `src/utils/learningEvidence.ts`:
1. **`telemetry`** (`activity_started`, `activity_completed`, `activity_abandoned`, `hint_revealed`, `activity_skipped`, `note_submitted`) — tidak pernah mengubah mastery atau SM-2.
2. **`self_report`** (`confidence_reported`, `self_rating_reported`) — konteks metakognitif opsional saja, tidak pernah masuk mastery atau SM-2.
3. **`evaluated_performance`** — **hanya** kategori ini (dengan `evaluationStatus: 'evaluated'`, `isEvaluative: true`, dan `outcomeKind` pada allowlist `EVALUATIVE_OUTCOMES`) yang lolos `isEvaluatedPerformanceEvent` dan masuk mastery/SM-2.
4. **`legacy_unverified`** — data historis v1/v2 berbasis penyelesaian/panjang teks/*self-rating* yang tetap disimpan utuh tanpa dihapus, tetapi dikecualikan dari mastery objektif & SM-2.

Pembaruan tambahan:
- `isEvaluativeOutcome` memakai allowlist eksplisit (string tak dikenal, `guided_application_completed`, dan `contrast_completed` → `false`).
- `isEligibleRetrievalEvent` (alias `isRetrievalEvidence`) mensyaratkan `isEvaluatedPerformanceEvent(ev) && ev.isRetrieval === true && ev.answerExposedBeforeResponse !== true`.
- `createFeynmanEvidence` (`evaluatorVersion: 'feynman-rubric-v2'`) menolak skor rubrik malformed/non-finite/di luar `0..5` (`needs_review`, `isEvaluative: false`) dan penjelasan kosong/trivial (`< 10` karakter atau `< 3` token atau `< 3` token unik → `uncertain`, `isEvaluative: false`), sembari mempertahankan rumus `(clarity + logic + analogy) / 15` untuk evaluasi valid.
- `createFlashcardEvidence` menetapkan `reliability: 0.72` dan `questionId: 'fc:' + card.id`.
- `appendEvidenceWithArchive` memangkas log saat melebihi 2.500 event dengan urutan `telemetry` → `self_report` → `legacy_unverified` → non-evaluatif → `evaluated_performance` terlama, serta merekam ringkasan bukti evaluatif yang terpotong ke `StudySet.prunedEvidenceSummary`.

### 3.4 P6 Retensi SM-2 (`src/utils/knowledgeRetention.ts`)
- Algoritma klasik `sm2-v1` (`stateVersion: 1`) dipertahankan; cabang usang `'error_correction'` dihapus.
- `mapEvidenceToRetrievalQuality` mensyaratkan `isEligibleRetrievalEvent`, membatasi kualitas MCQ/flashcard/active-learning objektif pada `4` (respons konstruktif/Feynman/transfer hingga `5`), menerapkan penalti hint (`1` hint `-1`, `2+` hint `-2`, batas bawah `2` bila lulus), membatasi kualitas ke `3` bila `reliability < 0.65`, dan menandai `dampenedRepeat` pada pengulangan `questionId` identik dalam sesi sama (atau jendela 30 menit bila tanpa `sessionId`).
- `applySm2Review` menerima argumen ke-7 opsional `meta?: Sm2ReviewMeta`; saat `dampenedRepeat && q >= 3`, riwayat tetap dicatat tanpa menaikkan `repetitions`, `intervalDays`, `easeFactor`, `nextReviewAt`, atau `totalReviews`.
- Menambahkan `rebuildRetentionStatesFromEvidence(events)` untuk rekonstruksi deterministik pasca-migrasi.

### 3.5 P7 *Estimated Mastery* & Heuristik Transparan (`src/utils/masteryAnalytics.ts`)
- Mengekspor `MASTERY_MODEL_METADATA = { version: 'heuristic-v2', isEmpiricallyCalibrated: false, recencyHalfLifeDays: 21, ... }`.
- Menyaring bukti ketat via `isEvaluatedPerformanceEvent`, menghitung `legacyExcludedCount`, dan membatasi konsep strictly ke node KG kanonis bila `knowledgeGraph.nodes.length > 0`.
- Menerapkan bobot menurun untuk pengulangan item identik (`1 / (1 + 0.85 * priorSameItem)`), peluruhan 21 hari, `reliability`, faktor kesulitan ringan, dan `exposureFactor` (`0.35` bila jawaban sudah terlihat sebelum menjawab).
- Menghitung `confidence` berbasis keragaman `uniqueQuestionCount` (45%), keragaman sumber/sesi (30%), konsistensi (15%), dan reliabilitas rata-rata (10%), dikalikan kesegaran.
- Memperketat ambang atas: `proficient` mensyaratkan `uniqueQuestionCount >= 2`; `strongly_demonstrated` mensyaratkan `uniqueQuestionCount >= 3`, `sessions >= 2`, `hasAdvancedDimension`, `confidence >= 0.7`, `consistency >= 0.75`, dan `estimatedMastery >= 88`.
- `generateMasteryExplanation` memakai framing *Estimated Mastery* / *Estimasi Penguasaan*, menyertakan jumlah soal unik, sesi, kesenjangan dimensi kuat vs lemah, prasyarat lemah, serta jumlah catatan `legacy_unverified` yang dikecualikan.

### 3.6 Perubahan UI & Wiring
- `src/components/ActiveLearningDrawer.tsx`: Antarmuka Obsidian Editorial berbasis pilihan untuk 5 pola tanpa kotak teks wajib, umpan balik progresif, panel bantuan/catatan/keyakinan opsional dapat dibuka-tutup, `onComplete` menerima `LearningEvidenceEvent | LearningEvidenceEvent[]`, prop opsional `onOpenStudyGuideSection`, serta guard penutupan agar sesi yang sudah disubmit tidak ter-abandon.
- `src/components/FeynmanCoachPanel.tsx`: Subjudul diperjelas bahwa sesi bersifat opsional dengan evaluasi rubrik AI tervalidasi.
- `src/components/MasteryAnalyticsPanel.tsx`: Banner *Estimated Mastery* + catatan heuristik non-kalibrasi empiris (`MASTERY_MODEL_METADATA`), strip metrik soal unik/sesi/reliabilitas/legacy-excluded, label `Explain Back (Opsional)`, dan lencana provenance (`Evaluated`, `Self-Report`, `Telemetry`, `Legacy Unverified`, `Uncertain`).
- `src/App.tsx`: `handleCompleteActiveLearning` menerima array/tunggal `LearningEvidenceEvent`, `createAssessmentEvidence` menerima `selectedOptionIndex`, `optionId`, `distractorCategory`, `misconceptionHypothesis`, serta `onOpenStudyGuideSection` diteruskan ke `ActiveLearningDrawer`.

### 3.7 Perubahan Model Data & Migrasi v3
- `CURRENT_STUDY_SET_SCHEMA_VERSION` dinaikkan dari `2` → `3` di `src/utils/schemaMigration.ts`.
- Seluruh field baru di `src/types.ts` bersifat aditif dan opsional.
- Saat migrasi dari versi `< 3`, seluruh event diklasifikasikan via `classifyAndMigrateLegacyEvidence` tanpa menghapus satu pun catatan lama. Event lama `guided_application_completed`, `contrast_completed`, serta self-rated `prediction_evaluated` & `transfer_evaluated` diturunkan ke `legacy_unverified`. Jika ada penurunan kelas, `retentionStates` dibangun ulang via `rebuildRetentionStatesFromEvidence` dan `masteryRecords` dihitung ulang via `computeAllConceptMastery`. Pengulangan migrasi bersifat idempoten (`status: 'up_to_date'`, 0 warning).
- `src/utils/learningSync.ts` menggunakan `appendEvidenceWithArchive` untuk menyimpan `prunedEvidenceSummary`, dan `src/utils/exportImport.ts` mempertahankannya pada `parseImportedStudySetJson`.

---

## 4. Inventaris Komponen: Dipertahankan, Diubah, Dipensiunkan

- **Dipertahankan:** Fondasi P0–P4 (KG kanonik, Study Guide, Mind Map, Learning Recovery P1, `evaluateQuestionSubmission`, orkestrator 3 lapis), algoritma SM-2 `sm2-v1`, `FeynmanCoachPanel`, `FlashcardsView`, `MistakeNotebookView`, struktur navigasi top-level (0 tab baru), `package.json` & `bun.lock` (0 dependensi baru).
- **Dibuat baru:** `src/utils/distractorEngineering.ts`, `tests/p5P7EvidenceIntegrity.test.ts`, `docs/roadmap/P5-P7_REVISION_PLAN.md`, `docs/roadmap/P5-P7_REVISION_REPORT.md`.
- **Diubah:** `src/types.ts`, `src/utils/learningEvidence.ts`, `src/utils/activeLearning.ts`, `src/utils/knowledgeRetention.ts`, `src/utils/masteryAnalytics.ts`, `src/utils/learningDiagnosis.ts`, `src/utils/adaptiveOrchestrator.ts`, `src/utils/learningSync.ts`, `src/utils/schemaMigration.ts`, `src/utils/exportImport.ts`, `src/components/ActiveLearningDrawer.tsx`, `src/components/FeynmanCoachPanel.tsx`, `src/components/MasteryAnalyticsPanel.tsx`, `src/App.tsx`, `tests/p5ActiveLearning.test.ts`, `tests/p8ReliabilityAndMigration.test.ts`, `docs/roadmap/P2-P8_PROGRESS.md`, `DOKUMENTASI_SISTEM_PRD.md`.
- **Dipensiunkan (digantikan):** `buildGuidedApplicationSteps`, `completeGuidedApplication`, `completeConceptualContrast`, `completePredictAndExplore`, `completeTransferChallenge` (diganti keluarga `buildRapidGuidedProblemPayload` & `submit*`), serta cabang string usang `'error_correction'` pada `knowledgeRetention.ts`.

---

## 5. Pengujian & Hasil Verifikasi Aktual

| Pemeriksaan | Perintah / Cakupan | Hasil |
|---|---|---|
| Unit, integrasi, migrasi v3, pruning & SSR | `npm test` (`tsx --test tests/*.test.ts`) | **215/215 lulus** (54 suite, 0 gagal, 0 dibatalkan, 0 dilewati) — naik +11 pengujian (+6 suite) dari baseline 204/204 |
| Type-checking | `tsc --noEmit` (`lint_applet`) | **0 error** |
| Build produksi | `vite build` (`compile_applet`) | **Berhasil** |
| Smoke check HTTP runtime (`127.0.0.1:3000`) | `GET /`, `/src/utils/activeLearning.ts`, `/src/utils/distractorEngineering.ts`, `/src/utils/learningEvidence.ts`, `/src/components/ActiveLearningDrawer.tsx`, `/src/components/MasteryAnalyticsPanel.tsx` | **Seluruhnya 200 OK** (6/6) |

Cakupan `tests/p5P7EvidenceIntegrity.test.ts` (11 pengujian / 6 suite):
- **8.1 Guided Problem Solving:** evaluasi benar/salah tanpa mengetik, submit kosong tetap `telemetry`, isolasi hint/catatan/confidence, `solutionRevealedBeforeAnswer` memutus `isRetrieval`.
- **8.2 Distractor Validation & Tentative Diagnosis:** 10 kategori, deteksi 8 kriteria cacat, interpretasi selalu `possible`, diagnosis tidak pernah `CONFIRMED` pada 1 kesalahan, dan mengabaikan `priorEvidence` non-evaluatif.
- **8.3 Evidence Integrity:** allowlist eksplisit, penolakan `telemetry`/`self_report`/unknown/legacy, validasi ketat Feynman (input trivial → `uncertain`, skor `NaN`/out-of-range → `needs_review`), dan eksklusi `conceptId` di luar KG kanonis.
- **8.4 P6 Retention:** pemetaan kualitas per format, penalti hint, penolakan jawaban exposed, anti-inflasi pengulangan soal identik dalam sesi sama (`dampenedRepeat`), kenaikan SM-2 pada soal berbeda lintas sesi, dan `rebuildRetentionStatesFromEvidence`.
- **8.5 P7 Mastery:** 0 event, 2 event, 5 pengulangan identik vs 5 soal unik, `strongly_demonstrated` lintas sesi, jawaban tidak konsisten, bottleneck prasyarat lemah, reliabilitas default flashcard, dan penjelasan *Estimated Mastery* + catatan `legacy_unverified`.
- **Migrasi v3, Pruning & SSR:** migrasi v2 → v3 (5 event dipertahankan, 4 diturunkan ke `legacy_unverified`, rebuild retensi & mastery, idempoten pada run ke-2), urutan pruning `telemetry → self_report → legacy_unverified → evaluated_performance` + arsip round-trip JSON, dan `renderToStaticMarkup` untuk seluruh 5 pola `ActiveLearningDrawer` + `MasteryAnalyticsPanel`.

---

## 6. Risiko & Batasan yang Masih Ada

1. **Tidak ada *headless browser* di sandbox:** Playwright/Puppeteer tidak tersedia sehingga verifikasi visual dan klik DOM dilakukan melalui `react-dom/server` (`renderToStaticMarkup`) dan *smoke check* HTTP langsung, bukan E2E browser penuh.
2. **Tidak ada direktori `.git` di sandbox:** Diff/commit git tidak dapat dieksekusi di lingkungan ini.
3. **Dokumen `docs/roadmap/P5-P7_EXECUTION_PLAN.md` tidak ada:** Tidak dapat disinkronkan secara langsung; seluruh artefak revisi dicatat di `P5-P7_REVISION_PLAN.md`, `P5-P7_REVISION_REPORT.md`, `P2-P8_PROGRESS.md`, dan `DOKUMENTASI_SISTEM_PRD.md`.
4. **Bobot & ambang P7 bersifat heuristik:** `MASTERY_MODEL_METADATA.isEmpiricallyCalibrated` bernilai `false`; kalibrasi empiris memerlukan data longitudinal nyata di luar cakupan rilis ini.
5. **Advisory dependensi transitif terdahulu:** `package.json` dan `bun.lock` sengaja tidak diubah sesuai batasan nol perubahan dependensi; advisory transitif lama pada sub-dependensi `@excalidraw/excalidraw` / tooling yang tercatat di `P2-P8_PROGRESS.md` tetap menjadi tindak lanjut rilis dependensi terpisah.

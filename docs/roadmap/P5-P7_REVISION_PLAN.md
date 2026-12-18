# THEALEARN — P5–P7 REDIRECTION & EVIDENCE INTEGRITY REVISION PLAN

> **Dokumen ini dibuat sebelum perubahan kode apa pun** sebagai catatan audit aktual, rencana arsitektur, dan checkpoint progres untuk revisi P5–P7 (`v2.1`).  
> **Catatan dokumen terdahulu:** `docs/roadmap/P5-P7_EXECUTION_PLAN.md` tidak tersedia pada repositori ini; dokumen roadmap yang ada adalah `docs/roadmap/P2-P8_EXECUTION_PLAN.md`, `docs/roadmap/P2-P8_PROGRESS.md`, dan `docs/roadmap/THEALEARN_ARCHITECTURE_BASELINE.md`.

**Prinsip Utama:**
> TheaLearn harus mengutamakan pengukuran pemahaman melalui interaksi belajar yang efisien, berkualitas, dan relevan. Pengguna tidak boleh dipaksa mendokumentasikan proses berpikir melalui penulisan panjang hanya agar sistem dapat mengukur kemampuan mereka.

---

## 1. Kondisi Implementasi Saat Ini (Hasil Audit Aktual)

Baseline aktif adalah `v2.0` (P0–P8) di atas Vite 8.3 + React 19 + TypeScript + Tailwind CSS v4 + Express 4 (`server.ts`), penyimpanan local-first (IndexedDB/OPFS/localStorage), `CURRENT_STUDY_SET_SCHEMA_VERSION = 2`, dengan 204/204 pengujian lulus pada baseline sebelumnya.

Ringkasan modul yang diaudit langsung:
- **`src/utils/learningEvidence.ts` (335 baris):** Menyediakan log terpadu `LearningEvidenceEvent` (cap 2.500 event, deduplikasi idempoten via `evidenceId` & `dedupeKey`), pembuat event `createEvidenceEvent`, `createAssessmentEvidence`, `createFeynmanEvidence`, `createFlashcardEvidence`, `createActiveLearningEvidence`.
- **`src/utils/activeLearning.ts` (775 baris):** Mendefinisikan `ACTIVITY_REGISTRY` (7 pola), generator payload (`buildGuidedApplicationSteps`, `buildConceptualContrastPayload`, `buildPredictAndExplorePayload`, `buildTransferChallengePayload`), dan fungsi penyelesaian (`completeGuidedApplication`, `completeConceptualContrast`, `completePredictAndExplore`, `completeTransferChallenge`, `abandonActiveLearning`).
- **`src/components/ActiveLearningDrawer.tsx` (624 baris):** Slide-over drawer untuk 5 aktivitas interaktif (`explain_back` memakai ulang `FeynmanCoachPanel`, `guided_application`, `conceptual_contrast`, `predict_and_explore`, `transfer_challenge`). Callback `onComplete` saat ini hanya menerima satu event tunggal (`event?: LearningEvidenceEvent`).
- **`src/components/FeynmanCoachPanel.tsx` (453 baris):** Panel dialog Feynman AI (memanggil `startFeynmanChallenge` dan `evaluateFeynmanExplanation` dari `coarenaService.ts`) dan meneruskan sesi yang selesai melalui `onSaveSession` / `onEvaluationRecorded`.
- **`src/utils/knowledgeRetention.ts` (366 baris):** Mesin SM-2 klasik (`sm2-v1`, `stateVersion: 1`), `computeForgettingRisk`, `mapEvidenceToRetrievalQuality`, `updateRetentionStatesFromEvidence`, `buildReviewQueue`, dan `selectInterleavedConcepts`.
- **`src/utils/masteryAnalytics.ts` (539 baris):** Estimator `computeAllConceptMastery` / `computeConceptMastery` (6 dimensi kemampuan, 6 status penguasaan, decay 21 hari), `analyzePrerequisiteBottlenecks`, `generateMasteryExplanation`, `recordMasterySnapshot`, `togglePriorityConcept`, `toggleTargetConcept`.
- **`src/components/MasteryAnalyticsPanel.tsx` (508 baris):** Panel inspeksi penguasaan di dalam `MistakeNotebookView.tsx` (sub-tab `Penguasaan & Analitik`).
- **`src/utils/learningDiagnosis.ts` (647 baris):** Mesin diagnosis deterministik P3 (8 kategori error) yang membaca `optionMisconceptions`, `workingSteps`, `priorEvidence`, `priorDiagnoses`, `knowledgeGraph`, dan `feynmanSessions`.
- **`src/utils/adaptiveOrchestrator.ts` (655 baris):** Orkestrator 3 lapis (A: deterministik, B: AI terbatas, C: validator + fallback) yang sudah memanggil `checkActivityEligibility`.
- **`src/utils/learningSync.ts` (57 baris):** Sinkronisasi murni `StudySet` saat event bukti/diagnosis baru dicatat.
- **`src/utils/schemaMigration.ts` (467 baris) & `src/utils/exportImport.ts` (546 baris):** Migrasi skema `StudySet` v1 → v2 yang idempoten dan menyelamatkan koleksi korup secara parsial.
- **`src/utils/questionHelpers.ts`:** Sudah menyediakan `evaluateQuestionSubmission` (mendukung `single_choice`, `multiple_choice`, `matching`, `drag_drop`, `short_answer`, `categorical_matrix`, `active_passive_rewrite`).

---

## 2. Masalah Desain dan Masalah Teknis yang Ditemukan

### 2.1 Masalah pada `learningEvidence.ts` & `types.ts`
1. **Denylist, bukan allowlist eksplisit (baris 26–45):** `isEvaluativeOutcome()` mengembalikan `!NON_EVALUATIVE_OUTCOMES.has(outcomeKind)` (hanya mengecualikan `activity_started`, `activity_completed`, `activity_abandoned`). Outcome kind yang tidak dikenal otomatis dianggap evaluatif.
2. **Tidak ada klasifikasi tiga kategori & status evaluasi:** `LearningEvidenceEvent` belum memiliki `evidenceClass` (`telemetry` | `self_report` | `evaluated_performance` | `legacy_unverified`), `evaluationStatus` (`evaluated` | `unevaluated` | `uncertain` | `needs_review`), `evaluationMethod`, `optionId`, `evaluatorVersion`, `sourceReferences`, `confidence`, `reliability`, `hintsUsedBeforeAnswer`, `answerExposedBeforeResponse`, maupun `contextKey`.
3. **Allowlist retrieval terlalu longgar (baris 32–49):** `isRetrievalEvidence` memasukkan `prediction_evaluated` dan `transfer_evaluated` tanpa syarat, padahal keduanya sebelumnya berasal dari *self-rating* pengguna, serta tidak memeriksa `evidenceClass`, `evaluationStatus`, atau apakah jawaban sudah dibuka sebelumnya (`answerExposedBeforeResponse`).
4. **Validasi Feynman lemah (baris 217–256):** `createFeynmanEvidence` tidak memeriksa apakah respons pengguna kosong/sangat singkat/non-substantif atau apakah skor rubrik AI valid/finite (`1..5`), sehingga output AI malformed (`NaN` / di luar rentang) tetap menghasilkan skor 0–1 dan status evaluatif.
5. **Pemangkasan log tanpa ringkasan arsip (baris 150–160):** Saat melebihi 2.500 event, setelah membuang non-evaluatif, event evaluatif terlama langsung terpotong tanpa ringkasan arsip per konsep yang dapat ditelusuri.

### 2.2 Masalah pada P5 (`activeLearning.ts` & `ActiveLearningDrawer.tsx`)
1. **Guided Application memaksa 5 kotak teks & menilai self-confidence (baris 629–662, drawer 238–363):** Pengguna harus melewati 5 langkah dengan textarea dan slider keyakinan diri `1–5`. Skor dihitung `completionRatio * 0.65 + confFactor * 0.35 - hintPenalty` dan dipancarkan sebagai `guided_application_completed` (`isEvaluative: true`)! Ini mencampur penyelesaian + *self-report* dengan penguasaan objektif.
2. **Conceptual Contrast mensyaratkan tulisan & menilai panjang teks + checkbox (baris 664–691, drawer 366–439):** Tombol simpan dinonaktifkan sampai pengguna mengisi `contrastReflection`, lalu skor ditentukan oleh `contrastIdentified` (checkbox) dan `trimmed.length >= 25 ? 0.78 : 0.6`, dicatat sebagai `contrast_completed` (`isEvaluative: true`).
3. **Predict & Explore mensyaratkan teks & menilai dari self-rating (baris 693–721, drawer 442–536):** Pengguna wajib mengetik minimal 5 karakter lalu menilai sendiri `accurate`/`partial`/`incorrect` → dikonversi menjadi `0.9`/`0.55`/`0.2` sebagai `prediction_evaluated` (`isEvaluative: true`, `isRetrieval: true`) yang bahkan masuk ke SM-2!
4. **Transfer Challenge mensyaratkan teks & menilai dari self-rating (baris 723–750, drawer 539–618):** Pengguna wajib mengetik minimal 10 karakter lalu menilai sendiri `strong`/`developing`/`needs_work` → dikonversi menjadi `0.9`/`0.6`/`0.25` sebagai `transfer_evaluated` (`isEvaluative: true`, `isRetrieval: true`, bobot `1.4`!).
5. **Satu event tunggal pada callback drawer:** `onComplete` hanya menerima 1 event, menyulitkan pemisahan antara bukti evaluasi objektif (`evaluated_performance`), sinyal metakognitif opsional (`self_report`), dan telemetri (`telemetry`).

### 2.3 Masalah pada Distractor & Kompatibilitas P3 (`learningDiagnosis.ts`)
1. **`QuestionItem` baru memiliki `optionMisconceptions?: Record<number, string>`:** Belum memiliki metadata opsi terstruktur (`optionId`, `misconceptionHypothesis`, `misconceptionCategory`, `whyIncorrect`, `relatedConceptIds`, `sourceGrounding`) maupun validator kualitas soal & distraktor (duplikat, implausibel, >1 kunci pada `single_choice`, kebocoran jawaban, konsistensi grounding).
2. **`learningDiagnosis.ts` belum menyaring `priorEvidence` melalui guard `isEvaluatedPerformanceEvent`:** Baris 218–228 hanya mengecek `ev.isEvaluative && ev.isCorrect === false`, sehingga event legacy/self-report atau event `uncertain` masih bisa terbaca sebagai riwayat kesalahan.

### 2.4 Masalah pada P6 (`knowledgeRetention.ts`)
1. **Tidak memverifikasi kelas bukti, status evaluasi, hint, atau eksposur jawaban:** `mapEvidenceToRetrievalQuality` belum menolak `legacy_unverified`, `self_report`, `telemetry`, status non-`evaluated`, maupun `answerExposedBeforeResponse === true`, dan belum menurunkan kualitas saat `hintsUsedBeforeAnswer > 0` atau `reliability` rendah.
2. **String usang `'error_correction'` (baris 146):** Tipe tersebut bukan bagian dari `QuestionType` aktif.
3. **Rentan inflasi pengulangan soal identik:** Mengulang `questionId` yang persis sama berulang kali dalam sesi yang sama (dengan `evidenceId` berbeda) terus menaikkan `repetitions` dan `intervalDays`.
4. **Belum ada helper rebuild pasca-migrasi:** Ketika migrasi v3 menandai event self-rated lama sebagai `legacy_unverified`, `retentionStates` harus dapat direkonstruksi ulang secara deterministik dari bukti retrieval yang sah.

### 2.5 Masalah pada P7 (`masteryAnalytics.ts` & `MasteryAnalyticsPanel.tsx`)
1. **Filter bukti masih bergantung pada denylist lama:** Belum mensyaratkan `evidenceClass === 'evaluated_performance'` dan `evaluationStatus === 'evaluated'`.
2. **Tidak membatasi ke node KG kanonis (baris 324–327):** Jika `knowledgeGraph` tersedia, event dengan `conceptId` liar/tidak valid tetap menghasilkan entri mastery.
3. **Tidak memperhitungkan keragaman soal unik / konteks:** 5 jawaban benar pada `questionId` identik memiliki bobot dan `countFactor` (`5/6`) yang sama dengan 5 soal unik berbeda, sehingga dapat memicu `confidence` dan status tinggi secara semu.
4. **Heuristik bobot & ambang belum ditandai secara eksplisit:** Belum ada `MASTERY_MODEL_METADATA` dan pesan transparan di UI bahwa bobot/ambang adalah heuristik sistem, bukan standar psikometri terkalibrasi empiris.
5. **UI `MasteryAnalyticsPanel.tsx` belum menonjolkan framing *Estimated Mastery*:** Belum menampilkan jumlah soal unik, reliabilitas rata-rata, jumlah bukti `legacy_unverified` yang dikecualikan, maupun lencana kelas bukti (`Evaluated` / `Self-Report` / `Telemetry` / `Legacy Unverified`).

---

## 3. Perubahan yang Direncanakan untuk P5

1. **Ubah `guided_application` menjadi *Rapid Guided Problem Solving* (Pemecahan Masalah Cepat):**
   - Pertahankan key pola `'guided_application'` untuk kompatibilitas P4/data lama, perbarui label dan deskripsi pada `ACTIVITY_REGISTRY` (dan `adaptiveOrchestrator.ts`).
   - Sajikan soal/masalah secara langsung dengan opsi pilihan yang dapat diklik (atau input singkat/numerik bila `short_answer`), dievaluasi langsung melalui kunci jawaban / `evaluateQuestionSubmission`.
   - Tampilkan umpan balik progresif pasca-jawab: benar/salah, penjelasan kunci, alasan mengapa opsi terpilih & opsi lain keliru, tautan konsep, tombol buka Study Guide, dan tombol drill soal serupa.
   - Jadikan *hint*, langkah demi langkah (*step-by-step*), catatan coretan (*scratchpad*), dan tingkat keyakinan (`1–5`) **100% opsional** — tidak pernah wajib dan tidak pernah menggantikan skor objektif.
   - Jawaban kosong tidak menghasilkan skor penguasaan (`telemetry`/`unevaluated`). Jika tidak ada soal dengan kunci objektif (`canEvaluateObjectively: false`), tampilkan *worked example*/kartu konsep + CTA drill dan catat hanya `telemetry`.
2. **Ubah `conceptual_contrast` menjadi interaksi pilihan/pencocokan cepat:**
   - Pertahankan pemilihan pasangan dari KG (`CONTRASTS_WITH` → prasyarat sama → sibling → `RELATED_TO`, tidak pernah acak).
   - Susun 1–3 item diskriminasi objektif deterministik dari `definition`/`summary`/`keyPoints` unik kedua konsep (dengan menyamarkan nama konsep agar tidak membocorkan jawaban). Pengguna memilih `primary` | `counterpart` tanpa wajib mengetik.
   - Catat `evaluated_performance` (`contrast_evaluated`, `dimension: 'conceptual'`) tertaut pada **kedua** `conceptIds` saat dijawab objektif. Tampilan berdampingan tetap tersedia (dapat dibuka/tutup); refleksi tertulis murni opsional (`telemetry`, tidak pernah dinilai dari panjang teks).
3. **Ubah `predict_and_explore` menjadi prediksi berbasis opsi terverifikasi:**
   - Prioritaskan artefak dengan opsi deterministik yang valid: (1) `target_question`/`answered_question` dengan `options` + `correctIndex`, (2) `common_pitfall` (pilihan objektif tepat vs keliru-miskonsepsi dengan koreksi terverifikasi), (3) `worked_example` (bila opsi tidak dapat dibentuk tanpa fabrikasi, tandai `canEvaluateObjectively: false` dan izinkan prediksi terbuka yang dicatat sebagai `unevaluated` / `self_report`, **bukan** `evaluated_performance` dan **bukan** `isRetrieval: true`).
   - Setelah pengguna memilih, buka hasil terverifikasi + penjelasan. Evaluasi objektif memancarkan `prediction_evaluated` (`isRetrieval: true` hanya bila `!answerExposedBeforeResponse`). Keyakinan opsional dicatat sebagai `self_report` terpisah.
4. **Ubah `transfer_challenge` menjadi skenario berbasis soal/pilihan:**
   - Pertahankan 3 tier adaptif (`foundational`, `applied`, `novel_transfer`).
   - Pilih soal berbeda (`id !== context.questionId`) dari `studySet.questions` yang menargetkan konsep tersebut (memprioritaskan `difficultyLikert` tinggi atau skenario/bacaan). Evaluasi objektif memancarkan `transfer_evaluated` (`dimension: 'transfer'`, `isRetrieval: true`).
   - Jika tidak ada soal transfer objektif berbeda, tampilkan `canEvaluateObjectively: false`, prompt skenario, CTA "Lanjut Drill Soal", dan catatan terbuka opsional (`self_report`/`unevaluated`) — **tidak pernah** mengubah *self-rating* menjadi mastery atau retrieval.
5. **Pertahankan `explain_back` (Feynman) sebagai jalur opsional:**
   - Tetap memakai ulang `FeynmanCoachPanel`; tambahkan keterangan transparan bahwa aktivitas ini opsional dan dievaluasi berbasis rubrik AI (dengan validasi ketat di `createFeynmanEvidence`).
6. **Perluas kontrak `ActiveLearningDrawer` & `App.tsx`:**
   - `onComplete` menerima `LearningEvidenceEvent | LearningEvidenceEvent[]` sehingga bukti objektif, `self_report`, dan `telemetry` dapat disimpan terpisah dalam satu aksi.
   - Tambahkan prop opsional `onOpenStudyGuideSection?: (sectionId: string) => void`.
   - Saat menjawab soal di `App.tsx`, kirim `selectedOptionIndex`, `optionId`, serta metadata distraktor tentatif ke `createAssessmentEvidence`.

---

## 4. Perubahan yang Direncanakan untuk P6

- **Pertahankan SM-2 klasik (`sm2-v1`, `stateVersion: 1`).**
- Hapus cabang usang `'error_correction'`.
- Perketat `mapEvidenceToRetrievalQuality(event, options?)`:
  - Kembalikan `null` kecuali `isEligibleRetrievalEvent(event)` bernilai `true` (menolak `telemetry`, `self_report`, `legacy_unverified`, status non-`evaluated`, dan `answerExposedBeforeResponse === true`).
  - Pemetaan kualitas 0–5 memperhitungkan: kebenaran, format/tipe (`constructed_response`/`feynman`/`transfer` hingga 5; `mcq`/`guided_problem_evaluated`/`prediction_evaluated`/`contrast_evaluated` dibatasi 4; `flashcard` dibatasi 4), `hintsUsedBeforeAnswer` (mengurangi kualitas 1–2 poin, minimal 2 jika benar), `difficultyLikert` (kalibrasi ringan), `reliability` (`< 0.65` membatasi kualitas ke 3), dan `sameSessionRepeat` / pengulangan soal identik.
- Perluas `RetentionReviewEntry` dengan field opsional `questionId?`, `contextKey?`, `sessionId?`, `hintsUsed?`, `reliability?`, `dampenedRepeat?`.
- Cegah inflasi interval SM-2 saat `questionId` identik diulang benar dalam sesi yang sama (catat entri riwayat tanpa menaikkan `repetitions` / `intervalDays` / `easeFactor`).
- Tambahkan `rebuildRetentionStatesFromEvidence(events)` untuk merekonstruksi `retentionStates` secara bersih pasca-migrasi v3.

---

## 5. Perubahan yang Direncanakan untuk P7

- Ekspor `MASTERY_MODEL_METADATA = { version: 'heuristic-v2', isEmpiricallyCalibrated: false, ... }`.
- Saring bukti ketat dengan `isEvaluatedPerformanceEvent(ev)` dan hitung `legacyExcludedCount` per konsep.
- Ketika `knowledgeGraph` memiliki node (`nodes.length > 0`), batasi perhitungan mastery strictly ke ID node KG kanonis (abaikan `conceptId` liar).
- Terapkan bobot menurun untuk pengulangan `questionId` identik (`1 / (1 + 0.85 * priorSameQuestionCount)`), dikombinasikan dengan *recency decay* (half-life 21 hari), `ev.reliability` (default 1), dan faktor kesulitan ringan (`0.85 + 0.06 * (difficultyLikert - 1)`).
- Tambahkan metrik opsional pada `ConceptMasteryAnalytics`: `uniqueQuestionCount?`, `distinctContextCount?`, `distinctDimensionCount?`, `averageReliability?`, `legacyExcludedCount?`, `modelVersion?`.
- Hitung `confidence` berbasis jumlah **item/soal unik** (`uniqueQuestionCount`), keragaman sesi, keragaman tipe sumber/asesmen, konsistensi, rata-rata reliabilitas, dan kesegaran data — sehingga 5 pengulangan soal identik selalu menghasilkan `confidence` lebih rendah dibanding 5 soal unik lintas sesi.
- Perketat ambang status:
  - `proficient`: `evaluative.length >= 3`, `uniqueQuestionCount >= 2`, `estimatedMastery >= 75`, `consistency >= 0.6`, dan `(sessions.size >= 2 || sourceTypes.size >= 2)`.
  - `strongly_demonstrated`: `estimatedMastery >= 88`, `confidence >= 0.7`, `consistency >= 0.75`, `uniqueQuestionCount >= 3`, `sessions.size >= 2`, dan `hasAdvancedDimension`.
- Perbarui `generateMasteryExplanation` agar memakai framing *Estimated Mastery* / *Estimasi Penguasaan*, menyebut jumlah soal unik, menyoroti dimensi kuat vs lemah, prasyarat lemah, dan jumlah bukti legacy yang dikecualikan jika `> 0`.
- Perbarui `MasteryAnalyticsPanel.tsx`: banner eksplisit *Estimated Mastery* + catatan heuristik non-kalibrasi empiris, metrik soal unik/sesi/reliabilitas, peringatan bila ada bukti legacy dikecualikan, serta lencana kelas bukti pada daftar bukti terbaru (menampilkan bukti evaluatif beserta ringkasan bukti non-evaluatif/legacy secara terpisah jika ada).

---

## 6. Perubahan pada Skema `LearningEvidence` & Distractor

- **Tipe baru di `src/types.ts` (seluruhnya aditif & opsional pada objek lama):**
  - `LearningEvidenceClass = 'telemetry' | 'self_report' | 'evaluated_performance' | 'legacy_unverified'`
  - `LearningEvaluationStatus = 'evaluated' | 'unevaluated' | 'uncertain' | 'needs_review'`
  - `LearningEvaluationMethod = 'answer_key' | 'deterministic_rule' | 'rubric_ai' | 'flashcard_recall' | 'self_report' | 'none'`
  - Perluasan `LearningEvidenceOutcomeKind`: `'hint_revealed'`, `'activity_skipped'`, `'confidence_reported'`, `'self_rating_reported'`, `'note_submitted'`, `'guided_problem_evaluated'`, `'contrast_evaluated'` (tetap mempertahankan kind lama `'guided_application_completed'`, `'contrast_completed'`, `'prediction_evaluated'`, `'transfer_evaluated'`).
  - Field opsional baru pada `LearningEvidenceEvent`: `evidenceClass?`, `evaluationStatus?`, `evaluationMethod?`, `assessmentType?`, `optionId?`, `selectedOptionIndex?`, `evaluatorVersion?`, `sourceReferences?`, `confidence?`, `reliability?`, `hintsUsedBeforeAnswer?`, `answerExposedBeforeResponse?`, `contextKey?`, `legacyReason?`, `distractorCategory?`, `misconceptionHypothesis?`.
  - `PrunedEvidenceArchiveSummary` & `StudySet.prunedEvidenceSummary?`.
  - `DistractorMisconceptionCategory` (10 kategori) & `QuestionOptionMetadata` + `QuestionItem.optionMetadata?`.
  - Field opsional pada `DiagnosisObservedEvidence`: `selectedOptionId?`, `distractorHypothesis?`, `distractorCategory?`, `interpretationStatus?`.
- **Modul baru `src/utils/distractorEngineering.ts`:**
  - `DISTRACTOR_CATEGORIES` (10 kategori dengan label ID/EN & pemetaan `LearningErrorCategory`).
  - `makeStableOptionId`, `extractQuestionOptionMetadata`, `interpretDistractorSelection` (selalu tentatif `'possible'`, tidak pernah otomatis `'confirmed_misconception'`).
  - `validateQuestionAndDistractors` (8 kriteria: kunci jawaban ada, jumlah jawaban benar tepat untuk tipe soal, duplikat/hampir duplikat, implausibel/trivial/kosong, validitas pemetaan miskonsepsi, tautan konsep KG valid, konsistensi grounding sumber, kebocoran jawaban sebelum menjawab).
- **Allowlist ketat di `src/utils/learningEvidence.ts`:**
  - `EVALUATIVE_OUTCOMES`: `'correct_response'`, `'partial_response'`, `'incorrect_response'`, `'feynman_evaluation'`, `'retrieval_known'`, `'retrieval_learning'`, `'guided_problem_evaluated'`, `'contrast_evaluated'`, `'prediction_evaluated'`, `'transfer_evaluated'`. (`guided_application_completed`, `contrast_completed`, dan string tak dikenal → `false`).
  - Guard `isEvaluatedPerformanceEvent(ev)` dan `isEligibleRetrievalEvent(ev)`.
  - Helper `createTelemetryEvidence`, `createSelfReportEvidence`, `classifyAndMigrateLegacyEvidence`, `appendEvidenceWithArchive`.
  - Pemangkasan prioritas: `telemetry` → `self_report` → `legacy_unverified` → `evaluated_performance` terlama (dengan arsip ringkasan ke `PrunedEvidenceArchiveSummary`).

---

## 7. Ketergantungan Antarmodul (Bebas Siklus)

```
src/types.ts
  ├── src/utils/knowledgeArchitecture.ts
  │     └── src/utils/distractorEngineering.ts
  ├── src/utils/learningEvidence.ts
  ├── src/utils/questionHelpers.ts
  ├── src/utils/learningDiagnosis.ts (imports types, knowledgeArchitecture, learningEvidence, distractorEngineering)
  ├── src/utils/activeLearning.ts (imports types, knowledgeArchitecture, learningEvidence, distractorEngineering, questionHelpers)
  ├── src/utils/knowledgeRetention.ts (imports types, knowledgeArchitecture, learningEvidence)
  ├── src/utils/masteryAnalytics.ts (imports types, knowledgeArchitecture, learningDiagnosis, learningEvidence)
  ├── src/utils/adaptiveOrchestrator.ts (imports activeLearning, knowledgeArchitecture, knowledgeRetention, learningDiagnosis)
  ├── src/utils/learningSync.ts (imports learningEvidence, knowledgeRetention, masteryAnalytics)
  └── src/utils/schemaMigration.ts (imports knowledgeGraph, knowledgeArchitecture, learningDiagnosis, learningEvidence, knowledgeRetention, masteryAnalytics)
        └── src/utils/exportImport.ts
```

Seluruh arah ketergantungan bersifat asiklik (DAG).

---

## 8. Risiko Migrasi dan Kompatibilitas Data

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Event lama `guided_application_completed` / `contrast_completed` / self-rated `prediction_evaluated` & `transfer_evaluated` hilang | Kehilangan riwayat belajar pengguna | **Tidak pernah dihapus.** Dimigrasi ke `evidenceClass: 'legacy_unverified'`, `evaluationStatus: 'unevaluated'`, `isEvaluative: false`, `isRetrieval: false` dengan `legacyReason` eksplisit. |
| Skor mastery atau jadwal SM-2 lama masih memuat hasil self-rating | Inkonsistensi setelah migrasi v3 | Saat migrasi dari versi `< 3` mendeteksi minimal 1 event yang diturunkan ke `legacy_unverified`, `retentionStates` dibangun ulang via `rebuildRetentionStatesFromEvidence` dan `masteryRecords` dihitung ulang via `computeAllConceptMastery`, disertai warning migrasi. |
| Migrasi v3 tidak idempoten | Warning berulang / mutasi tiada henti | Event yang sudah memiliki `evidenceClass` dan `evaluationStatus` valid tidak dimodifikasi ulang; pengulangan `migrateStudySetSchema` mengembalikan `status: 'up_to_date'`. |
| Event object literal lama di pengujian/impor tanpa `evidenceClass` | Tidak terhitung di mastery | Jalur load/impor selalu melewati `migrateStudySetSchema`; event v1/v2 `correct_response`/`feynman_evaluation`/`retrieval_known` otomatis diklasifikasikan sebagai `evaluated_performance` (`evaluated`). |
| Pemecahan `complete*` lama di `activeLearning.ts` | Patahnya pemanggil lama/tes | Ganti dengan API `submit*` yang eksplisit & perbarui seluruh pemanggil internal (`ActiveLearningDrawer.tsx`, `tests/p5ActiveLearning.test.ts`, `tests/p8ReliabilityAndMigration.test.ts`). |
| `prunedEvidenceSummary` hilang saat ekspor/impor | Hilangnya jejak arsip bukti terpotong | Pertahankan field tersebut di `schemaMigration.ts` dan `exportImport.ts` (`parseImportedStudySetJson`). |

---

## 9. Urutan Implementasi

1. **Tipe & Skema (`src/types.ts`)** — definisi klasifikasi bukti, status/metode evaluasi, metadata distraktor, arsip pruning, perluasan `RetentionReviewEntry` & `ConceptMasteryAnalytics`.
2. **Fondasi Bukti (`src/utils/learningEvidence.ts`)** — allowlist eksplisit, guard ketat, validasi Feynman, helper telemetri/self-report/migrasi legacy, pruning berarsip.
3. **Migrasi & Ekspor/Impor (`src/utils/schemaMigration.ts`, `src/utils/exportImport.ts`)** — bump ke `CURRENT_STUDY_SET_SCHEMA_VERSION = 3`, klasifikasi legacy, rebuild retensi & mastery bila ada penurunan kelas.
4. **Distractor Engineering & Kompatibilitas P3/P4 (`src/utils/distractorEngineering.ts`, `src/utils/learningDiagnosis.ts`, `src/utils/adaptiveOrchestrator.ts`)** — 10 kategori, validator 8 kriteria, interpretasi tentatif, filter `isEvaluatedPerformanceEvent`, penyelarasan label.
5. **Redesign P5 (`src/utils/activeLearning.ts`, `src/components/ActiveLearningDrawer.tsx`, `src/components/FeynmanCoachPanel.tsx`)** — Rapid Guided Problem Solving, Conceptual Contrast objektif, Predict & Explore opsi, Transfer Challenge skenario, Explain Back opsional.
6. **Hardening P6 & Sync (`src/utils/knowledgeRetention.ts`, `src/utils/learningSync.ts`)** — kualitas retrieval ketat, guard hint/exposure/reliability, anti-inflasi soal identik, `rebuildRetentionStatesFromEvidence`.
7. **Refinement P7 & Wiring (`src/utils/masteryAnalytics.ts`, `src/components/MasteryAnalyticsPanel.tsx`, `src/App.tsx`)** — heuristik eksplisit, bobot menurun soal identik, filter KG kanonis, framing *Estimated Mastery*, lencana provenance, wiring multi-event & Study Guide.
8. **Pengujian & Verifikasi** — perbarui tes terdampak, tambah `tests/p5P7EvidenceIntegrity.test.ts`, jalankan `npm test`, `tsc --noEmit`, `vite build`, dan smoke check HTTP.
9. **Dokumentasi & Laporan Akhir** — perbarui checkpoint dokumen ini, tulis `docs/roadmap/P5-P7_REVISION_REPORT.md`, sinkronkan `docs/roadmap/P2-P8_PROGRESS.md` dan `DOKUMENTASI_SISTEM_PRD.md`.

---

## 10. Acceptance Criteria & Strategi Pengujian

### Acceptance Criteria
- [x] Seluruh 5 pola P5 tidak lagi memaksa penulisan panjang untuk mendapatkan pengukuran; *Rapid Guided Problem Solving* dapat diselesaikan tanpa mengetik.
- [x] Tidak ada *self-rating*, *self-confidence*, panjang teks refleksi, atau `activity_started`/`activity_completed` yang otomatis menaikkan mastery atau menghasilkan skor retrieval SM-2.
- [x] `isEvaluativeOutcome` memakai allowlist eksplisit; outcome tak dikenal → `false`.
- [x] Input Feynman kosong/trivial atau skor AI malformed tidak menjadi `evaluated_performance` yang valid.
- [x] Validator distraktor mendeteksi seluruh 8 kriteria cacat (kunci hilang, jumlah kunci salah, duplikat, implausibel, mapping miskonsepsi invalid, link KG invalid, grounding hilang, kebocoran jawaban).
- [x] P6 SM-2 tetap mempertahankan `sm2-v1`, menolak event pasif/self-report/legacy/exposed, menurunkan kualitas saat pakai hint atau reliabilitas rendah, dan tidak menggembungkan interval pada pengulangan soal identik dalam sesi sama.
- [x] P7 mastery membedakan 5 soal unik lintas sesi vs 5 pengulangan soal identik, membatasi ke KG kanonis, mengecualikan `legacy_unverified`, dan menampilkan *Estimated Mastery* + catatan heuristik.
- [x] Migrasi v3 idempoten, mempertahankan 100% data lama tanpa menghapus, menandai legacy self-rated/completion-scored sebagai `legacy_unverified`, dan membangun ulang `retentionStates` & `masteryRecords`.
- [x] Tidak ada dependensi baru (`package.json` tidak berubah), tidak ada tab top-level baru, dan seluruh tes + `tsc --noEmit` + `vite build` lulus.

### Strategi Pengujian
1. **Unit & Integrasi Node (`npm test` / `tsx --test tests/*.test.ts`):**
   - Memperbarui kontrak tes di `tests/p5ActiveLearning.test.ts` dan `tests/p8ReliabilityAndMigration.test.ts` (sementara `p3`, `p6`, `p7` tetap kompatibel penuh tanpa perubahan).
   - Menambahkan `tests/p5P7EvidenceIntegrity.test.ts` mencakup seluruh skenario Bagian 8.1–8.5 (Guided Problem Solving, validasi distraktor, integritas bukti, retensi P6, mastery P7, migrasi v3, arsip pruning, SSR smoke test 5 pola `ActiveLearningDrawer` + `MasteryAnalyticsPanel`).
2. **Type-checking & Build:** `lint_applet` (`tsc --noEmit`) dan `compile_applet` (`vite build`).
3. **Runtime Smoke Check:** Permintaan HTTP ke `http://127.0.0.1:3000` untuk rute utama dan modul baru/terubah. *(Catatan: headless browser Playwright/Puppeteer tidak tersedia di sandbox sehingga E2E visual diuji via `renderToStaticMarkup` + HTTP smoke check).*

---

## Progress Checkpoint

> **Kosakata Status Ketat:** `NOT STARTED` | `IN PROGRESS` | `BLOCKED` | `IMPLEMENTED` | `TESTED` | `VERIFIED`

| ID | Tahap | Status | Catatan |
|---|---|---|---|
| `REV-00` | Audit aktual P5–P7 & modul pendukung | `VERIFIED` | Seluruh file inti telah dibaca langsung sebelum menulis kode. |
| `REV-01` | Penyusunan `docs/roadmap/P5-P7_REVISION_PLAN.md` | `VERIFIED` | 10 bagian wajib + checkpoint tertulis sebelum edit kode dan disinkronkan setelah verifikasi. |
| `REV-02` | Skema `LearningEvidence`, allowlist, Feynman guard, arsip pruning | `VERIFIED` | `src/types.ts`, `src/utils/learningEvidence.ts` (3 kategori + `legacy_unverified`, `feynman-rubric-v2`, `appendEvidenceWithArchive`). |
| `REV-03` | Migrasi skema v3 & ekspor/impor | `VERIFIED` | `src/utils/schemaMigration.ts` (`CURRENT_STUDY_SET_SCHEMA_VERSION = 3`), `src/utils/exportImport.ts` (`prunedEvidenceSummary`). |
| `REV-04` | Distractor engineering & kompatibilitas P3/P4 | `VERIFIED` | `src/utils/distractorEngineering.ts` (10 kategori, validator 8 kriteria), `learningDiagnosis.ts`, `adaptiveOrchestrator.ts`. |
| `REV-05` | Redesign P5 (`activeLearning.ts`, `ActiveLearningDrawer.tsx`, `FeynmanCoachPanel.tsx`) | `VERIFIED` | Rapid Guided Problem Solving, Contrast objektif, Predict opsi, Transfer skenario, Explain Back opsional. |
| `REV-06` | Hardening P6 (`knowledgeRetention.ts`, `learningSync.ts`) | `VERIFIED` | Quality mapping ketat, anti-inflasi soal identik (`dampenedRepeat`), `rebuildRetentionStatesFromEvidence`. |
| `REV-07` | Refinement P7 & wiring `App.tsx` | `VERIFIED` | `masteryAnalytics.ts` (`heuristic-v2`), `MasteryAnalyticsPanel.tsx` (*Estimated Mastery* + provenance), `App.tsx`. |
| `REV-08` | Pengujian (`npm test`, `tsc --noEmit`, `vite build`, HTTP check) | `VERIFIED` | `npm test` 215/215 lulus (54 suite), `tsc --noEmit` 0 error, `vite build` sukses, HTTP smoke check 6/6 (`200`). |
| `REV-09` | Laporan akhir & sinkronisasi dokumen (`REVISION_REPORT`, `PROGRESS`, `PRD`) | `VERIFIED` | `P5-P7_REVISION_REPORT.md` dibuat; `P2-P8_PROGRESS.md` dan `DOKUMENTASI_SISTEM_PRD.md` disinkronkan ke `v2.1`. |

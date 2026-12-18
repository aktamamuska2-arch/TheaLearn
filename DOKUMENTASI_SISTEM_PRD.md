# TheaLearn — Blueprint Sistem, PRD & Evaluasi Menyeluruh

> **Dokumen Hidup (Living Document)**  
> **Versi sistem:** v2.1 (P0–P8 · Revisi P5–P7 & Integritas Bukti)  
> **Terakhir diperbarui:** 18 Desember 2026  
> **Lokasi file:** `/DOKUMENTASI_SISTEM_PRD.md`  
> **Tujuan:** Menjadi panduan lengkap dalam bahasa manusia agar pemilik/pengembang aplikasi dapat memahami seluruh konteks, fitur, mekanisme internal, arsitektur AI, penyimpanan data, hingga hasil evaluasi jujur sistem saat ini beserta roadmap perbaikannya. Setiap perubahan besar pada sistem wajib dicatat di bagian **Log Pembaruan** pada akhir dokumen ini.

---

## 1. Visi, Konteks & Masalah yang Diselesaikan

**TheaLearn** (*Coarena Adaptive Study Studio*) adalah studio belajar adaptif berbasis AI yang dirancang agar pengguna bisa mengubah bahan belajar mentah apa pun (PDF diktat, catatan tulisan tangan, gambar papan tulis, video YouTube, atau topik bebas) menjadi pengalaman latihan aktif yang terkalibrasi, terverifikasi kebenarannya, dan menyenangkan.

Masalah utama aplikasi belajar AI pada umumnya adalah:
1. **Halusinasi & kunci jawaban salah**: 1 model AI membuat soal sekaligus membenarkan dirinya sendiri tanpa pengawasan.
2. **Format berantakan di layar manusia**: tabel terlipat sebaris, simbol matematika/kimia mentah (`->`, `M/s` miring), atau paragraf menumpuk tanpa jeda.
3. **Kelelahan kuota API (Rate Limit 429/402)**: proses terhenti total ketika 1 API key habis limit.
4. **Belajar pasif & hafalan dangkal**: tidak ada kalibrasi kedalaman berpikir (Bloom/Likert), tidak ada bukti halaman PDF asli, dan kesalahan tidak dilacak menjadi penguatan terarah.
5. **Waktu tunggu memblokir antarmuka (*latency fatigue*)**: menunggu seluruh paket soal, audit berulang, dan acuan silabus selesai secara sekuensial merusak suasana belajar pengguna.

**Jawaban TheaLearn:**
- Menggunakan hingga **6 API Key Coarena paralel** dengan **rotasi failover otomatis** + pembagian peran **6 Agen Heterogen (Check & Balance)**.
- **Arsitektur Zero-Wait & Streaming Progresif**: Soal batch pertama (2 soal) langsung disajikan untuk dikerjakan dalam hitungan detik tanpa memblokir layar, sementara sisa soal, prefetch latar belakang, dan Arsitek Silabus diproses paralel.
- Memadukan **LLM dengan Mesin Deterministik** (khususnya Kimia & Bahasa Inggris + Parser Matematika aman) sehingga hitungan rumus, tata bahasa, dan grafik selalu terverifikasi oleh kode.
- **Integritas Fail-Closed & Cek Buta**: Kunci jawaban tidak pernah dibocorkan ke penilai, kegagalan jaringan/output menghasilkan status `unverified` (bukan lolos), dan koreksi Arbitrator wajib melewati verifikasi buta ulang oleh Kritikus Ilmu.
- Menyediakan **Source Grounding berdampingan** dengan berkas PDF asli yang tersimpan lokal di **IndexedDB** serta **Mode Feynman AI**.

---

## 2. Arsitektur Teknis & Penyimpanan Data

### 2.1 Tumpukan Teknologi (Tech Stack)
- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`src/App.tsx` sebagai pusat state & orkestrasi tab).
- **Animasi & Visual:** `motion` (Framer Motion), `lucide-react`, `katex` (untuk rendering matematika & kimia `\ce{...}`), `@excalidraw/excalidraw` (papan diagram Deep Research), dan SVG kustom (`ScientificGraphRenderer`, `ChemistryVisualPanel`, `EnglishVisualPanel`).
- **Ekstraksi Dokumen:** `pdfjs-dist` (render PDF & vision page-by-page di browser), `pdf-parse` & `mammoth` (ekstraksi teks PDF/DOCX di backend), `youtube-transcript` (transkrip YouTube).
- **Backend Proxy (`server.ts`):** Express server di port `3000` yang melayani 3 fungsi utama:
  1. Menyajikan aplikasi Vite (mode development) atau bundle statis `dist/` (mode produksi).
  2. Menjadi proxy aman ke endpoint Coarena (`https://coarena.ai/api/v1`) via `/api/coarena/models`, `/api/coarena/chat`, `/api/coarena/chat/stream` (SSE streaming), dan `/api/coarena/feedback`.
  3. Menangani ekstraksi berkas (`/api/extract/file`), transkrip YouTube (`/api/extract/youtube`), pembacaan URL/PDF jarak jauh (`/api/research/fetch-url`), dan pencarian multi-kanal (`/api/research/search`) dengan **proteksi SSRF** (memblokir IP privat/localhost dan redirect berbahaya).

### 2.2 Arsitektur Penyimpanan Lokal (Zero-Cloud / Privasi Lokal)
Seluruh data pengguna disimpan **100% lokal di browser** (tanpa database cloud atau login wajib):

| Media Penyimpanan | Kunci / Store | Data yang Disimpan |
|---|---|---|
| **`localStorage`** | `thealearn_study_sets_v1` | Daftar Study Set, teks materi hasil ekstrak, Study Guide, Checklist, Flashcards, Bank Soal, Bank Salah, sesi Feynman. |
| **`localStorage`** | `thealearn_coarena_slots_v1` | 6 Slot API Key Coarena (`coa_...`), status (`empty`/`ready`/`active`/`exhausted`/`invalid`), jumlah request, waktu cooldown. |
| **`localStorage`** | `thealearn_slot_model_overrides_v1` & `thealearn_coarena_model_v1` | Model global terpilih + override model khusus per slot (Slot 1–6). |
| **`localStorage`** | `thealearn_exam_history_v1`, `thealearn_research_projects_v1`, `thealearn_feedback_logs_v1` | Maks. 30 riwayat ujian, maks. 20 proyek Deep Research, maks. 100 log feedback AI, bahasa UI (`id`/`en`), & cache daftar model live. |
| **`IndexedDB`** | `thealearn_native_binaries_v1` (`material_binaries`) | Berkas biner asli (`ArrayBuffer`) PDF dan gambar agar fitur **Cek Halaman Materi** dapat membuka dokumen asli berdampingan secara instan meski halaman di-refresh. |

---

## 3. Mesin Multi-Key & Sistem 6 Agen Heterogen (Check & Balance)

### 3.1 Kolam 6 API Key & Failover Otomatis (`coarenaService.ts` + `modelHealth.ts`)
- Pengguna dapat mengisi hingga **6 API Key Coarena** (manual, tempel 1 per slot, atau **Auto-Detect dari Catatan** via `apiKeyParser.ts`).
- Sistem melacak **skor kesehatan per pasangan `(Slot, Model)`** (sukses, gagal, rata-rata latensi, dan apakah model mendukung `response_format: json_object`).
- Jika slot mengalami `429` (limit) atau `402` (kuota), slot otomatis masuk **cooldown 45 detik** dan berpindah ke slot sehat berikutnya tanpa memutus sesi belajar. Jika `401/403`, slot ditandai `invalid`.
- **4 Lapis Ketahanan Output Soal:**
  1. *Strict JSON + Streaming SSE* + penyelamatan array objek parsial (`salvageArrayItems`).
  2. *Tier 2 AI JSON Repair*: bila JSON terpotong, dikirim ke model perbaikan suhu rendah.
  3. *Tier 3 Adaptive Split-Batch Halving*: batch gagal dipecah menjadi sub-batch lebih kecil dengan `leanMode`.
  4. *Tier 4 Deterministic Local Fallback* (`localFallback.ts`): jika seluruh API gagal/offline, soal tetap tersusun secara lokal dari isi materi pengguna.

### 3.2 Pembagian Peran 6 Agen Heterogen & Formasi Default 3 Model (`src/constants/agentRoles.ts`)
Alih-alih satu AI memonopoli seluruh proses atau menggunakan satu model tunggal yang rentan bias homogen dan rate limit, sistem mengaktifkan **formasi default 3 model komplementer** lintas 6 slot peran:

| Slot Ideal | Peran Agen | Model Default Coarena | Dimensi Tugas & Karakter Model |
|---|---|---|---|
| **Slot 1** | **Syllabus Architect** (`architect`) | `gemini-3-8-flash` | *Massive context window & low latency* untuk memetakan dokumen panjang menjadi silabus terstruktur (*Checklist Acuan*). |
| **Slot 2** | **Question Builder** (`builder`) | `gpt-6-luna` | Menghasilkan studi kasus naratif yang luwes, instruksi terstruktur kaya, variasi stimulus, dan langkah awal. |
| **Slot 3** | **Adversarial Substance Critic** (`substance_critic`) | `deepseek-v4-1-flash-1017` | *Berjalan paralel & buta.* Logika eksak kuat untuk memverifikasi hukum alam, rumus kimia/matematika, dan membela opsi pengecoh tanpa kompromi. |
| **Slot 4** | **Bloom & Distractor Psychometrician** (`psychometric_critic`) | `gemini-3-8-flash` | *Berjalan paralel.* Kecepatan tinggi dalam mengaudit sisi pedagogis: kedalaman Likert 1–6, kebocoran petunjuk, dan validitas pengecoh. |
| **Slot 5** | **Human-Eye Editorial & Layout Critic** (`editorial_critic`) | `deepseek-v4-1-flash-1017` | *Berjalan paralel.* Menerima pratinjau layar manusia, memoles jeda paragraf, merapikan tabel Markdown, dan KaTeX matematika. |
| **Slot 6** | **Arbitrator & Final Reconciler** (`arbitrator`) | `gpt-6-luna` | Kematangan *instruction-following* untuk menimbang argumen dua pihak, mendamaikan sengketa, dan sinkronisasi kunci jawaban. |

> **Catatan Distribusi Cerdas:** Jika seluruh 6 API key aktif, setiap peran terkunci di slot khususnya masing-masing (1–6). Jika hanya tersedia 1–5 key sehat, router `resolveSixRoleAssignments` tetap menugaskan model default spesialis perannya masing-masing karena 1 key Coarena dapat memanggil model apa pun, sekaligus memisahkan slot **Builder** dari slot **Critic/Arbitrator** agar pengawasan tetap independen. Tombol **Formasi 3-Model Ideal** di modal API Keys memungkinkan pengguna mereset atau menerapkan formasi ini kapan saja dalam satu klik.

### 3.3 Pembersih Tata Letak Deterministik (`src/utils/questionLayoutLinter.ts` + `mathFormat.ts`)
Sebelum menyentuh mata pengguna (dan juga diterapkan saat render soal lama di `SmartStudyView` & `TestView`), mesin linter lokal otomatis:
- Mengurai tabel Markdown asli (termasuk mengekspansi tabel yang terlipat dalam 1 baris `| Kolom | ... | |---|---| ...`) menjadi elemen `<table>` rapi.
- Menghapus tabel teks duplikat secara otomatis apabila panel visual terstruktur (`kinetics_table`, `mbs_table`, `hess_steps`) sudah aktif.
- Melindungi satuan ilmiah seperti `(M/s)`, `(g/mol)`, `(kJ/mol)`, `(mol/L)` agar **tidak** berubah menjadi pecahan miring ($\frac{M}{s}$).
- Mengonversi panah reaksi mentah `->` menjadi `→` (dan `⇌` di tabel kesetimbangan), menyeimbangkan tanda `$` ganjil agar KaTeX tidak rusak, memutus kalimat perintah (`Pilih SEMUA...`, `Tentukan...`) ke paragraf baru, dan membuang istilah glosarium yatim.

### 3.4 Transparansi Live di Alur Reasoning (`ReasoningTraceDrawer.tsx`)
Pengguna dapat membuka drawer **Alur Reasoning** di pojok kanan bawah kapan saja untuk memantau:
1. **Formasi 6 Agen Heterogen**: daftar langsung slot & model yang sedang memegang peran 1–6.
2. **Stream Berpikir AI Langsung**: token penalaran `<think>` / streaming JSON real-time per slot.
3. **Timeline Audit Multi-Agen**: jejak tiap tahap (`1. Arsitek` → `2. Builder` → `Pembersih Tata Letak` → `3–5. Kritikus Paralel` → `6. Arbitrator` → `Cek Buta Pasca-Rekonsiliasi`) lengkap dengan badge putusan (`LULUS`, `REVISI`, `DIREKONSILIASI`, `TOLAK`, `DIBERSIHKAN`) dan latensi.
4. **Reasoning Soal Aktif (`auditSummary`)**: kartu rincian per soal yang menampilkan siapa Builder-nya, perbaikan tata letak otomatis apa yang dilakukan, catatan masing-masing dari 3 kritikus, putusan Arbitrator, dan hasil cek buta pasca-rekonsiliasi.
5. **Skor Kesehatan & Latensi `(Slot, Model)`**: tabel performa tiap kombinasi key dan model, lengkap dengan kolom **Audit OK** yang menghitung reputasi kualitas soal builder `(passRate - 0.7) * 0.55 - rejectRate * 0.45`.

### 3.5 Zero-Wait Streaming & Latensi Minimum (`coarenaService.ts` & `App.tsx`)
Untuk mencegah kebosanan menunggu (*loading spinners*), pipeline pembuatan soal dirombak menjadi:
- **Sub-Batch Cepat (TTQ Minimum):** Permintaan $\ge 3$ soal otomatis memecah 2 soal pertama ke worker awal. Begitu 2 soal ini selesai diaudit, callback `onBatchReady` langsung menyuntikkannya ke layar pengguna. Pengguna dapat langsung membaca dan menjawab soal #1 sementara sisa sub-batch diproses di latar belakang.
- **Arsitek Silabus Paralel:** Jika acuan materi belum dibuat, `generateStudyGuide` dijalankan secara *asynchronous* bersamaan dengan pembuatan soal tanpa menghalangi batch pertama.
- **Mode Ujian Streaming:** Pada tab **Test**, sesi ujian langsung berstatus *running* begitu batch awal siap, sementara soal lanjutan dialirkan langsung ke peta navigasi nomor (*Question Map*).
- **Prefetch Spekulatif Agresif:** Ketika soal belum terjawab di Smart Study tersisa $< 5$, sistem secara diam-diam mem-prefetch sub-batch baru dari slot sehat. Tab sekitar (*Materials, Study Guide, Bank Salah*) juga melakukan *pre-warming* saat sisa $< 2$.
- **Silent Background Auto-Reauditor:** Soal non-fallback yang berstatus `unverified` akibat *timeout* sementara akan diaudit ulang secara senyap saat pengguna sedang membaca atau menjawab soal.

### 3.6 Integritas Fail-Closed & Verifikasi Buta Pasca-Rekonsiliasi
Sistem audit dijamin **ketat fail-closed (anti fail-open)**:
- **Sanitasi Kunci Total:** Kritikus Ilmu tidak pernah menerima `correctIndex`, `correctIndices`, `correctTokenId`, `acceptedAnswers`, `correctColumnIndex`, `expectedAnswer`, maupun pasangan kunci `matchingPairs`. Semua objek soal disanitasi menyeluruh sebelum dikirim ke kritikus.
- **Status Kuartet Eksplisit:** Hanya ada status `pass`, `revise`, `reject`, dan `unverified`. Masalah jaringan, timeout, malformed JSON, atau hasil yang terpotong otomatis menghasilkan `unverified`, **bukan `pass`**.
- **Anti-Monopoli Arbitrator:** Arbitrator tidak bisa sewenang-wenang mengubah kunci jawaban lalu menyatakan dirinya "approved". Jika Arbitrator mengubah teks soal, opsi, atau kunci jawaban (`reconcile`), soal tersebut wajib melewati **Verifikasi Buta Pasca-Rekonsiliasi** oleh Kritikus Ilmu. Jika hasil cek buta tidak sepakat atau gagal, soal tetap berstatus `unverified` dan tidak diluluskan.

---

## 4. Sistem Pedagogi & Pengalaman Belajar Adaptif

### 4.1 Kalibrasi Kesulitan Likert 1–6 & 10 Indikator Kebervariasian (`variability.ts`)
- **Likert 1–6:** Mulai dari ingatan dasar C1 (Level 1), pemahaman C2 (2), aplikasi C3 (3), analisis C4 (4), sintesis multi-langkah C5 (5), hingga evaluasi kritis HOTS ekstrem C6 (6).
- **10 Indikator Kebervariasian** yang dapat di-toggle mandiri atau otomatis menyesuaikan Likert:
  1. Kedalaman Kognitif Bloom
  2. Kompleksitas Skenario & Konteks
  3. Penalaran Multi-Langkah
  4. Kualitas Pengecoh (Miskonsepsi)
  5. Integrasi Lintas Konsep
  6. Variasi Format Stimulus
  7. Logika Pengecualian & Kasus Batas
  8. Transfer ke Konteks Baru
  9. Penyaringan & Densitas Informasi
  10. Pergeseran Sudut Pandang & Sintaksis

### 4.2 Progress Bar Percepatan Non-Linear & Remedial (`barProgress.ts`)
- Setiap bar terdiri dari target dasar **20 soal** (`barBaseTarget`) + **1 soal remedial tambahan** setiap kali pengguna menjawab salah (`barRemedialAdded`).
- **Kurva Akselerasi:** Separuh pertama bar ($0 \to \text{total}/2$) naik perlahan dari **0% ke 30%** untuk menguji fondasi; separuh kedua melonjak lebih cepat dari **30% ke 100%** (Fase Akselerasi).
- Setiap salah menjawab di Smart Study, sistem diam-diam membuat **soal remedial terparafrase** (`generateParaphrasedRemedialQuestion` atau cadangan lokal) dan menaruhnya di akhir antrean.
- Mengisi 1 bar penuh (100%) menyalakan **1 Bintang**; mengumpulkan **3 Bintang** menaikkan **Level Study Set** secara permanen.

### 4.3 7 Tipe Soal Interaktif + Mode Prosedural (`InteractiveQuestionBody.tsx`)
1. `single_choice`: Pilihan ganda 4 atau 5 opsi (`A–E`).
2. `multiple_choice`: Pilihan ganda kompleks (*Pilih SEMUA yang benar*).
3. `matching`: Pencocokan pasangan konsep kiri–kanan.
4. `drag_drop`: Menyeret/menempatkan token konsep ke slot kalimat/alur.
5. `short_answer`: Isian singkat numerik/teks dengan toleransi angka & cek satuan opsional.
6. `categorical_matrix`: Matriks klasifikasi 2 kolom (mis. Fakta vs Opini, Benar vs Salah, Eksoterm vs Endoterm).
7. `active_passive_rewrite`: Transformasi kalimat Aktif ↔ Pasif dengan grader deterministik + rubrik AI fallback (`gradeActivePassiveRewriteWithAi`).
- *Bonus:* Soal level tinggi atau Bahasa Inggris tertentu menyediakan **Mode Prosedural Bertahap (`proceduralSteps`)** dan **Evidence Lock** (pada soal Reading, siswa wajib menandai/memverifikasi bukti kutipan di teks sebelum membuka opsi jawaban).

### 4.4 Siklus Tertutup Profil Adaptif Pelajar & Meso Auto-Pacing (`src/utils/learnerProfile.ts`)
Model AI tidak lagi membuat soal secara buta atau terisolasi. Seluruh jejak interaksi pengguna dikumpulkan menjadi **Profil Adaptif Pelajar**:
- **Target Checklist Cerdas (`selectDynamicChecklistTargets`):** Mengutamakan subtopik berstatus `needs_review` dan subtopik yang terdeteksi memiliki celah pemahaman pada evaluasi Feynman, lalu menyelingi subtopik `pending` secara merata antar-bagian materi.
- **Deteksi Miskonsepsi Dominan:** Riwayat kesalahan dari Bank Salah dianalisis frekuensinya (mis. *causal reversal, formula confusion*) untuk dijadikan target pembuatan pengecoh yang menantang.
- **Anti-Pattern dari Rating Negatif:** Teks soal yang pernah di-*downvote* oleh pengguna dicatat agar Builder tidak mengulang kalimat ambigu, jebakan negatif ganda, atau gaya bahasa serupa.
- **Meso Auto-Pacing:**
  - Jika pengguna mencatat $\ge 3$ jawaban benar beruntun: mode **`stretch_challenge`** aktif (mendorong soal transfer lintas-konsep, analisis mendalam, atau format non-MCQ).
  - Jika pengguna mengalami $\ge 2$ kesalahan beruntun: mode **`reinforce_scaffold`** aktif (menyederhanakan bahasa soal, memperjelas stem, dan memperkaya langkah penyelesaian).

---

## 5. Ekosistem Fitur & Navigasi Aplikasi (8 Tab Utama + Komponen Pendamping)

1. **Home (`HomeView.tsx`)**:
   - Mengelola banyak Study Set (termasuk 2 katalog bawaan: *Sistem Pencernaan Manusia & Enzim* dan *Algorithms & Big-O Complexity*), memilih **Fokus Mata Pelajaran** (`general`, `chemistry`, `english`, `mathematics`, `physics`, `biology`, `indonesian`, `history`, `economics`), membuat set baru, dan **Ekspor/Impor JSON**.
2. **Materials (`MaterialsView.tsx` + `ProvideMaterialsModal.tsx`)**:
   - Mendukung impor dari **Upload Berkas** (PDF, DOCX, TXT, MD, CSV, JSON, gambar, hingga audio/video wrapper), **YouTube URL** (ambil metadata + transkrip ID/EN), **Teks Tempelan**, **Gabungkan Set Lain**, dan **Katalog**.
   - **Transparent PDF Scanner (`pdfVisionScanner.ts`)**: dua mode pindai PDF — `native_fast` (teks digital cepat + ringkasan halaman AI) dan `vision_hybrid` (merender halaman PDF ke gambar untuk dibaca model Vision ketika ada tulisan tangan, diagram, atau scan buram) dengan pratinjau halaman demi halaman yang transparan dan bisa dibatalkan.
3. **Smart Study (`SmartStudyView.tsx`)**:
   - Ruang latihan utama dengan header XP/Bintang, tombol **Checklist Acuan** yang bisa dibuka/ditutup, **Cek Materi** (membuka laci dokumen PDF asli), **Tutor AI ("Learn More")**, **Ajari AI (Mode Feynman)**, tombol aksi (**Question History**, **Acak Soal**, **Mulai Awal**, **Hapus & Buat Ulang**, **Mini Lab** khusus Kimia/Inggris), serta tombol Rating Jempol ke Coarena `/feedback`.
4. **Study Guide (`StudyGuideView.tsx` + `MindMapView.tsx`)**:
   - Menyajikan ringkasan terstruktur, poin kunci ber-stabilo kuning (`==...==`), glosarium interaktif, grafik ilmiah, tombol **Cek di Halaman Materi**, **Peta Konsep (Mind Map)** interaktif yang tiap nodenya bisa langsung di-*drill* jadi soal latihan, serta **Mode Feynman AI** per subtopik.
5. **Flashcards (`FlashcardsView.tsx`)**:
   - Kartu belajar 2 sisi (*depan/belakang + petunjuk*), pelacakan penguasaan (`Baru`, `Sedang Dipelajari`, `Dikuasai`), pembuatan kartu AI (8 kartu per batch), dan **Ekspor/Impor format Anki `.txt` maupun `.csv`**.
6. **Test (`TestView.tsx`)**:
   - Simulasi ujian dengan batas waktu, peluncuran instan berbasis *streaming batch*, navigasi nomor soal dengan fitur **Tandai (Flag)** dan placeholder dinamis, serta halaman hasil analitik skor lengkap per **Indikator Kebervariasian** dan cara penyelesaian langkah demi langkah.
7. **Bank Salah (`MistakeNotebookView.tsx`)**:
   - Otomatis mencatat semua jawaban salah dari Smart Study & Test beserta tag miskonsepsinya (`misconceptions.ts`). Menyediakan **Analisis Pola Kelemahan AI** dan tombol **Latihan Fokus Kelemahan (Weak-Spot Drill)** yang kini diaudit penuh oleh Dewan 6 Agen.
8. **Deep Research (`DeepResearchView.tsx` + `researchAgentService.ts`)**:
   - Mesin riset mendalam yang mengambil sumber nyata dari **Wikipedia, arXiv, OpenAlex, Pencarian Web, URL langsung, dan YouTube** (SSRF-safe).
   - Menjalankan tim agen multi-key dinamis (2–6 key, lengkap dengan peran *Orchestrator, Explorer, Critic, Analyst, Writer/Excalidraw Architect, QA + Deputy Watchdog*) untuk menghasilkan laporan bersitasi `[C#]`, matriks perbandingan, diagram alur, papan **Excalidraw** interaktif, dan tombol konversi menjadi Study Set baru.
9. **Pendamping Lintas Tab**:
   - **Cek Halaman Materi (`SourceGroundingSplitDrawer.tsx`)**: panel belah kanan (*split drawer*) yang menampilkan **halaman PDF/gambar asli** dari `IndexedDB` dengan zoom, pencarian lokal, dan **kotak highlight kuning langsung di atas teks halaman PDF**, disertai tombol tutup di pojok kanan atas & tombol `Esc`.
   - **Sidebar & Drawer Responsif**: navigasi samping kiri bisa dilipat/tutup untuk mode fokus penuh ke tengah layar.

---

## 6. Mesin Deterministik Khusus Mata Pelajaran

Selain LLM, TheaLearn memiliki 2 mesin verifikasi kode murni (*deterministic engines*) agar soal eksak dan bahasa terhindar dari kesalahan hitung/tata bahasa AI:

1. **Chemistry Engine (`src/utils/chemistryEngine.ts` + `ChemistryVisualPanel.tsx` + `ChemistryMiniLabModal.tsx`)**:
   - Menghitung dan merender visual SVG interaktif untuk: **Geometri Molekul VSEPR & Gaya Antarmolekul (IMF)**, **Stoikiometri MBS (Mula-Bereaksi-Sisa) & Pereaksi Pembatas** lengkap dengan cek penyetaraan reaksi, **Diagram Energi Termokimia ($\Delta H$, $E_a$)**, **Siklus Hukum Hess**, **$\Delta H_f^\circ$**, **Energi Ikatan**, **Kalorimetri ($q = m c \Delta T$)**, **Tabel & Grafik Orde Laju Reaksi ($v = k[A]^x[B]^y$)**, **Kurva Maxwell-Boltzmann**, serta **Simulasi Tabung Lab**.
   - Tersedia pula **Mini Lab Kimia** interaktif untuk bereksperimen bebas.
2. **English Engine (`src/utils/englishEngine.ts` + `EnglishVisualPanel.tsx` + `EnglishMiniLabModal.tsx`)**:
   - Kamus **Irregular Verbs (V1–V2–V3)** & aturan **10 Tenses Passive Voice**, pendeteksi sinyal waktu/konjungsi teks, validasi keunikan opsi grammar (`verifyPassiveUniquenessLocally`), pengecekan soal jebakan Active vs Passive, **Reading Evidence Lock**, serta grader transformasi `active_passive_rewrite` & **Mini Lab Bahasa Inggris**.

---

## 7. Evaluasi Sistem Menyeluruh (Audit Teknis & Pengalaman Pengguna)

Berikut adalah evaluasi objektif berdasarkan pemeriksaan langsung kode saat ini:

### A. Kekuatan Utama (Sudah Berjalan Baik)
- **Zero-Wait User Flow:** Soal batch pertama (2 soal) dapat langsung dijawab tanpa menunggu sisa batch atau checklist, mengeliminasi kebosanan menunggu (*loading fatigue*).
- **Integritas Multi-Agen Fail-Closed:** Bebas kebocoran kunci jawaban, tidak ada kelulusan otomatis (*fail-open*), dan Arbitrator dibatasi oleh verifikasi buta ulang (*blind post-check*).
- **Ketahanan & Arsitektur Anti-Single-Point-of-Failure:** Kombinasi 6 API slot failover + 4 lapis fallback generasi soal membuat aplikasi hampir tidak pernah mati total.
- **Kualitas Soal Berbasis Check & Balance:** Dewan 6 Agen memastikan soal tidak langsung lolos mentah-mentah — ada uji buta, pembelaan pengecoh, audit psikometrik Bloom, polish tata letak, dan sinkronisasi Arbitrator.
- **Hybrid AI + Kode Deterministik:** Grafik matematika (`safeMathParser.ts` tanpa `eval()`), kalkulasi kimia (`chemistryEngine.ts`), dan tata bahasa Inggris (`englishEngine.ts`) menjamin akurasi matematis dan tampilan visual kaya.
- **Privasi & Keamanan Backend:** Proxy Coarena tidak membocorkan secret server, upload file diproses *in-memory*, dan fetcher URL Deep Research sudah dilindungi anti-SSRF.

### B. Kelemahan & Celah yang Perlu Diwaspadai (Hasil Audit Kode)
1. **Batas Kuota `localStorage` (~5–10 MB):**
   - Biner PDF/gambar sudah aman di `IndexedDB`, tetapi teks ekstrak materi, daftar soal, riwayat ujian, Study Guide, dan proyek Deep Research masih disimpan di `localStorage`.
2. **Kinerja & Rate Limit Jika User Hanya Punya 1–2 API Key:**
   - Saat semua 6 slot terisi, beban terbagi merata. Namun jika hanya 1 API key yang aktif, panggilan multi-peran pada key yang sama bisa memicu antrean atau laju konsumsi limit lebih cepat.
3. **Cakupan Mesin Deterministik Baru 2 Mata Pelajaran:**
   - Baru **Kimia** dan **Bahasa Inggris** yang memiliki engine deterministik & Mini Lab interaktif. Mata pelajaran **Matematika**, **Fisika**, **Biologi**, dan **Ekonomi** belum memiliki validator hitungan khusus di luar grafik fungsi `ScientificGraphRenderer`.
4. **Tidak Ada Sinkronisasi Lintas Perangkat (Ekspor JSON Tidak Membawa Biner PDF):**
   - Fitur Ekspor/Impor `.json` memindahkan teks dan progres belajar, namun berkas biner PDF asli di `IndexedDB` tidak ikut terbawa ke file ekspor karena ukurannya besar.
5. **Ketergantungan Pencarian Web Publik di Deep Research:**
   - Modul `/api/research/search` mengandalkan API terbuka (Wikipedia, arXiv, OpenAlex, RSS/HTML scraping) tanpa mesin pencari berbayar khusus.

---

## 8. Roadmap Pengembangan yang Disarankan

1. **Prioritas Tinggi — Migrasi Penyimpanan Teks Berat ke IndexedDB + Indikator Kapasitas:**
   - Memindahkan penyimpanan `studySets`, `examHistory`, dan `researchProjects` ke `IndexedDB` serta memberi peringatan jika kuota penyimpanan lokal hampir penuh.
2. **Prioritas Menengah — Perluasan Engine Mapel Tambahan:**
   - Menambahkan mesin deterministik tahap berikutnya untuk **Fisika** (kinematika, hukum Newton, rangkaian listrik) dan **Matematika** (langkah aljabar/kalkulus simbolik dasar).
3. **Prioritas Menengah — Optimasi Mode Hemat Key (1–2 Slot):**
   - Jika hanya ada 1 slot sehat, menggabungkan 3 kritikus menjadi 1 panggilan terstruktur (*Unified 3-Lens Critique*) agar tetap mendapat audit 3 dimensi tanpa memicu 429 beruntun.
4. **Prioritas Tambahan — Paket Ekspor Lengkap (`.zip` / Bundling PDF):**
   - Opsional menyertakan file PDF asli dari `IndexedDB` saat ekspor backup Study Set.

---

## 9. Log Pembaruan Sistem (Changelog)

| Tanggal | Versi / Tahap | Ringkasan Perubahan Utama |
|---|---|---|
| **18 Des 2026** | **v1.7 — P1: Sistem Pemulihan Belajar Kontekstual (Learning Recovery System)** | (1) Pemetaan soal-ke-pengetahuan deterministik ber-provenance (`src/utils/learningRecovery.ts`) dengan prioritas `targetConceptIds` eksplisit → `relatedSectionIndices` tervalidasi → `section.conceptIds` → `evidenceIds` → prasyarat kedalaman 1 & 2, tanpa mengarang bagian atau menaikkan status `inferred` ke `explicit`/`explicit_page_verified`. (2) Evolusi tombol `Cek Materi` / `Source` (tanpa duplikasi tombol) menjadi panel kontekstual 5 bagian (`QuestionLearningContextDrawer.tsx`: A. Konsep yang Diuji, B. Catatan Terkait, C. Prasyarat Konsep, D. Sumber Materi Asli, E. Tindakan Belajar kondisional) di Smart Study, Test Mode berjalan (tanpa membocorkan kunci jawaban), dan Review Ujian, termasuk untuk Study Set tanpa file unggahan. (3) Navigasi Study Guide deterministik berbasis `studyGuideFocus` (`nonce`) yang otomatis membuka sub-tab `guide`, menyorot konsep penghubung, serta menampilkan bilah sticky `Kembali ke Soal` / `Kembali ke Ujian`. (4) Latihan konsep kontekstual (`launchConceptDrill`) yang menggunakan ulang `generateAdaptiveQuestions` (orkestrasi 6 slot, zero-wait `onBatchReady`, audit 6 agen, dan cadangan lokal), menjaga target kanonik ketat (termasuk prasyarat) tanpa tertimpa `selectDynamicChecklistTargets` atau `targetConceptIds` halusinasi LLM, serta aman terhadap abort/pergantian Study Set/epoch. (5) Preservasi sesi Smart Study & Test Mode dengan menjaga komponen tetap ter-mount per `activeSet.id` (`hidden` saat tidak aktif) dan menjeda timer hitung mundur ujian saat pengguna sementara membuka Study Guide atau latihan konsep. (6) Penambahan 26 uji regresi deterministik P1 (`tests/p1LearningRecovery.test.ts`). |
| **18 Des 2026** | **v1.6 — Integritas P0: Ingesti Penuh, Readiness Graf, Rekonsiliasi Zero-Wait & Grounding Deterministik** | (1) Penambahan `sourceSegmentation.ts` (segmentasi kanonik tanpa batas 6/8 segmen + `ProcessingManifest` + penanda parsial). (2) Pemisahan status readiness Knowledge Graph, sidik jari menyertakan `pageNotes` & preferensi mapel, serta dekupel dari `studyGuide.checklist`. (3) Pipeline rekonsiliasi soal pasca-generasi yang idempoten dengan `appliedMasteryLedger` dan pemetaan ber-provenance + gerbang keyakinan (`canProjectConceptMastery`). (4) Subgraph retrieval kontekstual & Mind Map drill berbasis canonical `targetConceptIds`. (5) Verifikasi bukti & source grounding deterministik multi-tingkat (`evidenceVerification.ts`, `sourceGrounding.ts`). (6) Perluasan audit konsistensi lintas artefak + 7 skenario uji regresi P0 (`tests/p0IntegrityAndReconciliation.test.ts`). |
| **1 Des 2026** | **v1.5 — Study Guide Mendalam & Dewan 4 Agen Check & Balance** | (1) **Anti-Oversimplification Textbook Mode**: Penulis Study Guide (`architect`, Slot 1) kini menghasilkan `deepExplanation` multi-paragraf dengan rumus LaTeX `$$...$$`, tabel perbandingan, alur mekanisme/derivasi (`mechanismOrDerivation`), contoh kasus bertahap (`workedExamples`), jebakan miskonsepsi (`commonPitfalls`), catatan sintesis, jembatan konsep lintas bagian, serta glosarium bab. (2) **Dewan Check & Balance Study Guide (`src/utils/studyGuideAudit.ts`)**: setiap Study Guide diaudit paralel oleh **Agen 2 Kritikus Kedalaman & Sumber** (Slot 3) dan **Agen 3 Kritikus Kejelasan & Pedagogi** (Slot 5); bagian yang dangkal otomatis diperdalam oleh **Agen 4 Editor Utama & Rekonsiliator** (Slot 6) dengan status **fail-closed** (`pass` / `reconciled` / `unverified`). (3) **UI Study Guide Baru (`StudyGuideView.tsx`)**: Daftar Isi lompat cepat, panel transparan Detail Dewan 4 Agen, toggle pembahasan contoh kasus, kartu komparasi Miskonsepsi vs Aturan Tepat, glosarium bab interaktif, serta ekspor `Copy Markdown` penuh. |
| **30 Nov 2026** | **v1.4 — Zero-Wait Streaming, Cek Buta Pasca-Rekonsiliasi & Profil Adaptif** | (1) **Zero-Wait & Streaming Progresif**: pembuatan soal dipecah menjadi sub-batch cepat dengan callback `onBatchReady` (batch 1 = 2 soal langsung muncul untuk dijawab seketika); ujian (TestView) langsung mulai pada batch 1; Study Guide Architect berjalan paralel tanpa memblokir soal. (2) **Prefetch Agresif & Auto-Reauditor Senyap**: prefetch otomatis saat soal belum terjawab $< 5$, serta re-audit di latar belakang saat idle untuk soal `unverified`. (3) **Integritas Fail-Closed & Cek Buta**: sanitasi total kunci jawaban (zero leak pada semua 7 tipe soal & visual), status fail-closed (`pass`, `revise`, `reject`, `unverified`), dan verifikasi buta ulang (*blind post-check*) oleh Kritikus Ilmu untuk setiap rekonsiliasi Arbitrator. (4) **Rekonsiliasi Non-MCQ**: Arbitrator mendukung koreksi pilihan ganda kompleks, isian singkat, matriks klasifikasi, dan pencocokan. (5) **Siklus Tertutup Profil Adaptif**: integrasi tag miskonsepsi, sesi Feynman belum tuntas, flashcard bermasalah, anti-pattern rating jempol ke bawah, dan meso auto-pacing (`stretch_challenge` vs `reinforce_scaffold`). (6) **Reputasi Audit Builder di Model Health** + Weak-Spot Drill diaudit 6 agen. (7) **16 Unit Tests (11 Test Suites) 100% Lulus**. |
| **29 Nov 2026** | **v1.3 — 6-Agent Check & Balance + Layout Linter** | (1) Perbaikan startup dev server di `server.ts` agar Vite dev middleware tetap aktif dan tidak bentrok port `8080`. (2) Penambahan `mathFormat.ts` & `RichStudyText.tsx` untuk tabel Markdown asli, proteksi satuan ilmiah `(M/s)`, dan pembersih `questionLayoutLinter.ts`. (3) Arsitektur **6 Agen Heterogen** lintas 6 slot API. (4) Transparansi formasi agen, stream berpikir, dan `auditSummary` di `ReasoningTraceDrawer.tsx`. |
| **Sebelumnya** | **v1.2 — Grounding PDF & Feynman** | Penyimpanan berkas PDF/gambar asli di `IndexedDB` (`nativeBinaryStore.ts`), `SourceGroundingSplitDrawer` berdampingan dengan highlight PDF, Mode Feynman AI, serta tombol tutup sidebar & drawer agar fokus ke tengah. |
| **Sebelumnya** | **v1.1 — Deep Research, Engines & Exam Mode** | Penambahan tab Deep Research (2–6 agen + Excalidraw), `chemistryEngine.ts` + Mini Lab Kimia, `englishEngine.ts` + Mini Lab Inggris, Mistake Notebook, dan Test Mode analitik. |
| **Awal** | **v1.0 — Fondasi TheaLearn** | Rotasi 6 API key Coarena otomatis, kalibrasi Likert 1–6 + 10 Indikator Kebervariasian, Study Guide Checklist, Progress Bar akselerasi non-linear, 7 tipe soal interaktif, dan Flashcards. |

---

## 10. Arsitektur Integritas Pengetahuan & Rekonsiliasi (Implementasi P0)

Pembaruan P0 berfokus pada keandalan data pengetahuan, akurasi sitasi sumber, dan konsistensi lintas artefak tanpa mengorbankan alur **Zero-Wait Question Delivery**:

1. **Ingesti Sumber Kanonik Tanpa Pemotongan (`src/utils/sourceSegmentation.ts`):**
   - `buildCanonicalSourceSegments()` memproses seluruh materi dan catatan per halaman (`pageNotes`: `rawText`, `aiSummaryNote`, `scribbleTranscript`, `extractionMode`) secara berurutan tanpa batas maksimum 6/8 segmen.
   - `buildProcessingManifest()` mencatat `totalSegments`, `succeededSegments`, `failedSegments`, `retriedSegments`, `unresolvedSegmentIndices`, `pagesRepresented`, `isPartial`, dan `completenessStatus`. Segmen yang gagal dapat dicoba ulang secara individual; hasil parsial tetap disimpan dengan penanda eksplisit (`isPartialCoverage`, `missingCoverageNotes`) di Study Guide dan Knowledge Graph.
2. **Readiness Knowledge Graph & Siklus Independen (`src/utils/knowledgeGraph.ts`):**
   - `computeCanonicalMaterialFingerprint()` menyertakan konten lengkap, seluruh `pageNotes`, `subjectFocus`, `language`, `explanationLanguage`, `KG_SCHEMA_VERSION`, dan `KG_PIPELINE_VERSION`.
   - `evaluateKnowledgeGraphReadiness()` memisahkan 5 dimensi: `freshnessStatus`, `structuralStatus`, `completenessStatus`, `evidenceStatus`, dan `readinessStatus` (`ready` | `usable_partial` | `stale` | `fallback_only` | `not_ready`). Graf parsial tetap dapat dipakai ulang tanpa mengklaim kelengkapan penuh dan tidak memicu loop regenerasi otomatis saat material belum berubah (`shouldSkipAutomaticKnowledgeGraphRegen()`).
   - `ensureStudyGuideArchitect()` di `src/App.tsx` memisahkan kesiapan Knowledge Graph dari keberadaan `studyGuide.checklist`.
3. **Rekonsiliasi Soal Zero-Wait (`src/utils/questionReconciliation.ts` & `src/App.tsx`):**
   - Batch 1 soal tetap langsung dikirim saat graf belum selesai. Setelah Knowledge Graph berstatus `ready` atau `usable_partial`, rekonsiliasi latar belakang (`reconcileQuestionsWithKnowledgeGraph()`) menautkan `targetConceptIds`, `prerequisiteConceptIds`, `evidenceIds`, `relatedSectionIndices`, `graphVersion`, dan status/sumber pemetaan (`explicit` | `resolved` | `inferred` | `unmapped`) secara **idempoten** serta aman terhadap pergantian Study Set maupun proses konkuren.
   - Pertanyaan asli, opsi, kunci jawaban, langkah solusi, jawaban pengguna, skor benar/salah, flag, rating, dan catatan salah tidak pernah ditimpa. Penguasaan konsep di Knowledge Graph menggunakan `appliedMasteryLedger` (`questionId` -> `KnowledgeMasteryEvent`) agar jawaban yang sudah tercatat tidak dihitung ganda; pemetaan berkeyakinan rendah (`unmapped` atau `inferred` < 0,76) diblokir oleh `canProjectConceptMastery()` di graf maupun `learnerProfile.ts`.
   - Pengambilan konteks graf (`buildKnowledgeGraphPromptContext()`) menggunakan *contextual subgraph retrieval* terarah (konsep target + prasyarat + bukti terkait), dan `handleDrillMindMapNode()` meneruskan `targetConceptIds` serta `mappingSourceHint: 'mindmap_drill'` tanpa mengubah `promptTopic`.
4. **Verifikasi Bukti & Source Grounding Deterministik (`src/utils/evidenceVerification.ts`, `src/utils/sourceGrounding.ts`):**
   - `resolveSourceGrounding()` dan `SourceGroundingSplitDrawer.tsx` memisahkan tingkatan grounding (`explicit_page_verified`, `explicit_page_unverified`, `excerpt_page_matched`, `document_only`, `unresolved`) dan **tidak** memalsukan halaman 1 ketika dokumen hanya cocok di level berkas.
   - `verifyEvidenceItemAgainstMaterials()` dijalankan di dalam `validateKnowledgeGraphIntegrity()` untuk mencocokkan kutipan (termasuk normalisasi notasi matematika/eksponen) serta batas halaman secara deterministik, sehingga klaim `verified: true` dari AI maupun klaim `inferred` tidak otomatis dianggap terverifikasi.
   - `buildCompactSourceContextForAudit()` (`src/utils/studyGuideAudit.ts`) memasok konteks segmen yang diprioritaskan per bagian beserta bukti/simpul graf terkait untuk audit Study Guide.
5. **Audit Konsistensi Lintas Artefak & Kompatibilitas Migrasi (`validateCrossArtifactConsistency()`, `migrateKnowledgeGraphSchema()`):**
   - Mendeteksi soal tanpa `targetConceptIds`, ID konsep/bukti menggantung (*dangling*), referensi `sourceMaterialId` maupun `sourceMaterialIds` yang tidak valid, halaman di luar batas dokumen, `graphVersion` hilang/usang, `orphanedEvidenceIds`, serta divergensi simpul/sisi Mind Map, dengan status `pass` | `pass_with_warnings` | `needs_reconciliation` | `unverified` | `failed`.
   - Data lama dimigrasi aman melalui `migrateKnowledgeGraphSchema()` tanpa menghapus riwayat belajar pengguna.
6. **Batasan yang Masih Ada:**
   - Pembandingan bukti bersifat deterministik berbasis teks & normalisasi simbol dasar; isi di dalam gambar/tulisan tangan yang tidak memiliki transkrip teks/`pageNotes` belum dapat diverifikasi secara visual di klien, dan uji integrasi langsung ke API LLM jarak jauh tidak dijalankan pada rangkaian uji luring.

---

## 11. Sistem Pemulihan Belajar Kontekstual (Implementasi P1)

Pembaruan P1 menghubungkan soal asesmen (Smart Study dan Test Mode) secara langsung ke konsep Knowledge Graph, bagian Study Guide yang relevan, prasyarat konsep, bukti sumber asli, dan latihan konsep terarah tanpa menambah tab baru, tanpa mengubah skema persisten `StudySet`, dan tanpa menduplikasi mesin P0 yang sudah ada.

### 11.1 Arsitektur & Alur Data

```
Soal Aktif (Smart Study / Test Berjalan / Review Ujian)
  └─ Tombol "Cek Materi" / "Source" / "Lihat Asal Soal"
       └─ App.tsx (learningContextRequest)
            └─ QuestionLearningContextDrawer.tsx
                 └─ resolveQuestionLearningContext() [src/utils/learningRecovery.ts]
                      ├─ resolveQuestionConceptMapping() [P0 questionReconciliation.ts]
                      ├─ verifyEvidenceItemAgainstMaterials() [P0 evidenceVerification.ts]
                      ├─ resolveSourceGrounding() [P0 sourceGrounding.ts]
                      ├─ Peringkat bagian Study Guide + validasi batas indeks (resolveStudyGuideFocus)
                      └─ Prasyarat kedalaman 1 & 2 (tahan siklus) + relasi KG langsung
                           ├─ "Buka Penjelasan Lengkap" / "Pelajari Konsep Prasyarat"
                           │    └─ StudyGuideView (studyGuideFocus + sticky returnContext banner)
                           ├─ "Latihan Konsep Ini" / "Latih Prasyarat"
                           │    └─ launchConceptDrill() -> generateAdaptiveQuestions() (6-slot, zero-wait, 6-agent audit, localFallback)
                           │         └─ SmartStudyView (activeDrillContext banner + "Kembali ke Soal Asal / Ujian")
                           └─ "Buka Sumber Asli"
                                └─ SourceGroundingSplitDrawer (tombol "Konteks" kembali ke panel P1)
```

### 11.2 Prioritas Pemetaan & Kejujuran Provenance (`src/utils/learningRecovery.ts`)

1. **Prioritas bagian Study Guide:** `targetConceptIds` eksplisit (`node.relatedStudyGuideSectionIndex` & `section.conceptIds`) → `question.relatedSectionIndices` yang valid secara batas integer → konsep `resolved`/`inferred` dan konsep tambahan → irisan `evidenceIds`. Indeks negatif, `NaN`, pecahan, atau di luar batas ditolak ke `rejectedSectionIndices`.
2. **Pemetaan tanpa fabrikasi:** Jika tidak ada hubungan kanonik/bukti yang valid, `primarySection` bernilai `null`. Bagian prasyarat tidak pernah disamarkan sebagai bagian konsep utama (`condition: 'mapped_prereq_only'`).
3. **Pelestarian provenance:** Status `explicit`, `resolved`, `inferred`, dan `unmapped` dijaga ketat. Bukti terverifikasi dari simpul konsep **hanya** boleh mengisi `sourcePageNumber`/`sourceExcerpt` yang kosong jika bukti tersebut terpasang langsung pada `question.evidenceIds` atau pemetaan konsepnya `explicit`, sehingga pemetaan `inferred` tidak pernah menaikkan soal tanpa halaman menjadi `explicit_page_verified`.
4. **Kepatuhan tingkat grounding P0:** Panel menampilkan tingkatan `explicit_page_verified`, `explicit_page_unverified`, `excerpt_page_matched`, `document_only` (nama dokumen tanpa nomor halaman palsu), dan `unresolved` (tidak mengklaim dokumen pertama sebagai sumber soal).

### 11.3 Interaksi Pengguna Baru & Diperbarui

- **Panel Konteks Belajar 5 Bagian (`QuestionLearningContextDrawer.tsx`):** Responsif (`w-full` mobile, `sm:w-[460px]`, `lg:w-[42vw] xl:w-[40vw] max-w-[600px]`), mendukung aksesibilitas (`role="complementary"`, `aria-label`, `aria-expanded`, fokus awal tombol tutup, dan tutup via `Escape`), serta **tidak pernah** menampilkan opsi jawaban, kunci jawaban, atau `solutionSteps`. Empat tombol aksi pada Bagian E (`Buka Penjelasan Lengkap`, `Pelajari Konsep Prasyarat`, `Latihan Konsep Ini`, `Buka Sumber Asli`) hanya dirender ketika targetnya valid dan tersedia.
- **Smart Study (`SmartStudyView.tsx`):** Tombol `Cek Materi` dan `Lihat Asal Soal & Materi` kini tetap tersedia meskipun `materials.length === 0` (Study Set berbasis topik/Study Guide). Banner `ActiveConceptDrillContext` menampilkan konsep atau prasyarat yang sedang dilatih beserta tombol kembali ke soal asal/ujian.
- **Test Mode (`TestView.tsx`):** Tombol `Cek Materi` / `Source` ditambahkan pada header ujian berjalan, dan tombol `Lihat Asal Soal` pada review ujian dibuka tanpa syarat `materials.length > 0`. Timer hitung mundur otomatis dijeda ketika `isActiveTab === false`. Saat kembali, posisi soal aktif (mode berjalan) atau kartu pembahasan `exam-review-q-<id>` beserta sorotan sementara (mode selesai) dipulihkan.
- **Study Guide (`StudyGuideView.tsx`):** Fokus bagian menggunakan `studyGuideFocus` bernonce yang berpindah ke sub-tab `guide` dan melakukan scroll melalui `requestAnimationFrame` + timer cadangan (`240ms`) agar tidak berlomba dengan animasi transisi. Bilah sticky `Pemulihan Belajar` memudahkan pengguna kembali ke Smart Study atau Test Mode (dengan indikator `Timer ujian dijeda` saat ujian aktif).
- **Source Grounding (`SourceGroundingSplitDrawer.tsx`):** Menambahkan tombol `Konteks` untuk kembali ke panel P1, memvalidasi `relatedSectionIndex` terhadap jumlah bagian Study Guide, serta menampilkan label `verificationStatus` pada bukti KG.

### 11.4 Keputusan Teknis Utama

- **Preservasi sesi tanpa remount (`src/App.tsx`):** `SmartStudyView` dan `TestView` (dimount secara malas per `activeSet.id`) dipindahkan keluar dari `<AnimatePresence mode="wait">` dan disembunyikan dengan kelas CSS `hidden` saat tab tidak aktif. Seluruh state lokal ujian (sesi, jawaban, status selesai, timer, `activeIdx`, `examGenAbortRef`) dan state lokal Smart Study (riwayat tutor AI, Feynman, bukti terbuka, panel navigasi) tetap utuh lintas navigasi pemulihan, namun tetap di-reset bersih saat `activeSet.id` berganti.
- **Integritas target latihan konsep (`src/services/coarenaService.ts` & `src/utils/localFallback.ts`):**
  - `generateAdaptiveQuestions` tidak lagi memanggil `selectDynamicChecklistTargets` ketika `targetConceptIds` diberikan tanpa `targetChecklistItems`.
  - `conceptFocusBlock` (diperkaya definisi, ringkasan, detail, prasyarat langsung, dan bukti terverifikasi) kini tetap disisipkan ke `chunkContext` meskipun `batchChecklist` tidak kosong.
  - Saat `mappingSourceHint` adalah `'contextual_drill'` atau `'mindmap_drill'` dengan `preferredTargetConceptIds`, `raw.targetConceptIds` dari output LLM tidak digabungkan agar latihan prasyarat tidak tercampur kembali dengan konsep utama.
  - `buildLocalQuestionsFallback` menerima `targetConceptIds` dan `mappingSourceHint`, memprioritaskan fakta dari simpul target (termasuk jalur `subjectFocus: 'english'`), dan menyematkan metadata pemetaan kanonik sembari menjaga `isLocalFallback: true`.
- **Keamanan asinkron & idempotensi (`launchConceptDrill`):** Menggunakan kunci idempotensi `${setId}::${conceptId}`, mendaftarkan `AbortController` ke `abortSetOwnerRef`, memeriksa `shouldAcceptAsyncRecoveryResult` (abort, `activeSetIdRef`, dan `questionResetEpochRef`), serta menggabungkan soal melalui `mergeDrillQuestionsSafely` tanpa menimpa atau menduplikasi soal lama.

### 11.5 Hasil Verifikasi Otomatis

- `npm test` (`tsx --test tests/*.test.ts`): **154/154 lulus** (35 suite, 0 gagal), termasuk **26 pengujian baru** pada `tests/p1LearningRecovery.test.ts` (pemetaan, kejujuran grounding, latihan konsep kontekstual termasuk mock `fetch` untuk `generateAdaptiveQuestions`, preservasi sesi, dan rendering SSR `QuestionLearningContextDrawer` & `StudyGuideView`).
- `tsc --noEmit`: lulus tanpa error.
- `vite build`: lulus tanpa error.

### 11.6 Batasan yang Masih Ada

- State pemulihan (`learningContextRequest`, `recoveryReturn`, `studyGuideFocus`, `activeDrillContext`) dan sesi ujian berjalan pada `TestView` bersifat in-memory sehingga tidak bertahan setelah *hard reload* browser penuh.
- Pengujian UI P1 dijalankan secara deterministik melalui `react-dom/server` (`renderToStaticMarkup`) pada lingkungan Node tanpa *headless browser* (sehingga perilaku *smooth scroll* DOM aktual, klik interaktif penuh, dan *timer tick* nyata di browser diverifikasi melalui inspeksi kode dan *smoke check* HTTP server).
- Verifikasi bukti tetap berbasis pencocokan teks deterministik; isi visual di dalam gambar tanpa transkrip/`pageNotes` belum dapat diverifikasi otomatis di klien.

---

## 12. Pembaruan Sistem P2–P8 (v2.0)

Pembaruan **v2.0** memperluas TheaLearn dari pemulihan belajar kontekstual (P1) menjadi siklus belajar adaptif utuh (**Materi → Knowledge Graph → Study Guide → Asesmen → Diagnosis → Orkestrasi → Active Learning → Retensi → Analitik Penguasaan**) tanpa mengubah fokus utama berbasis asesmen dan **tanpa menambah tab navigasi tingkat atas baru**.

### 12.1 Ringkasan Modul Baru & Perubahan Utama
- **P2 — Arsitektur Pengetahuan (`src/utils/knowledgeArchitecture.ts`, `MindMapView.tsx`, `StudyGuideView.tsx`):**
  - Klasifikasi semantik relasi eksplisit (memisahkan dependensi belajar dari asosiasi/hierarki) dengan filter `association` pada Mind Map.
  - Identitas konsep & bagian Study Guide yang stabil (`stableId`, `sec_<slug>_<hash>`), rekonsiliasi sadar-keyakinan, serta pemetaan many-to-many `conceptSectionBindings`.
  - Laporan cakupan pengetahuan jujur (`computeKnowledgeCoverageReport`) dan invalidasi inkremental sadar-dependensi (`Perlu disegarkan` pada bagian terdampak).
- **P3 — Bukti Belajar & Diagnosis (`src/utils/learningEvidence.ts`, `src/utils/learningDiagnosis.ts`):**
  - Log bukti kanonik bersama `LearningEvidenceEvent` (maks. 2.500 entri, idempoten, memisahkan event evaluatif dari penyelesaian aktivitas mentah).
  - Taksonomi 8 kategori kesalahan (`ERROR_TAXONOMY_REGISTRY`), mesin diagnosis deterministik berbasis sinyal teramati (dengan `missingSignals` eksplisit dan guardrail agar satu kesalahan tunggal tidak pernah dilabeli `CONFIRMED`), pengayaan AI opsional terbatas, peluruhan riwayat 14 hari, serta override pengguna yang menjaga `observedEvidence` tetap utuh.
- **P4 — Orkestrator Adaptif (`src/utils/adaptiveOrchestrator.ts`):**
  - Pipeline 3 lapis: generator kandidat deterministik → pemeringkatan AI opsional terbatas hanya pada ID kandidat valid → validator rekomendasi + fallback aman.
  - Pelacakan umpan balik pengguna (`accepted`, `skipped`, `dismissed`, `alternative_requested`) yang terhubung ke `SmartStudyView.tsx` dan `QuestionLearningContextDrawer.tsx`.
- **P5 — Active Learning Terintegrasi (`src/utils/activeLearning.ts`, `ActiveLearningDrawer.tsx`):**
  - Panel geser (*slide-over*) untuk 5 pola aktivitas: *Explain Back* (memakai ulang `FeynmanCoachPanel`), *Guided Application* (5 tahap), *Conceptual Contrast* (hanya pasangan terhubung di KG), *Predict & Explore* (mengunci jawaban hingga prediksi ditulis, hanya dari artefak terverifikasi), dan *Transfer Challenge* (3 tingkat).
  - Pemasangan overlay menjaga state `SmartStudyView` dan `TestView` tetap utuh tanpa *remount*.
- **P6 — Retensi Pengetahuan SM-2 (`src/utils/knowledgeRetention.ts`, `FlashcardsView.tsx`):**
  - Penjadwalan SM-2 klasik terverifikasi (`sm2-v1`, `stateVersion: 1`, tanpa paket npm baru) dengan pemetaan kualitas multi-format (pilihan ganda dibatasi 4, respons konstruktif/Feynman/transfer hingga 5, non-retrieval diabaikan).
  - Antrean review yang dapat dijelaskan dan pemilih latihan selang-seling berbasis KG di dalam panel `Jadwal Review Konsep (SM-2)` pada `FlashcardsView` (dengan keterangan eksplisit bahwa jadwal review bukan skor penguasaan).
- **P7 — Analitik Penguasaan & Kontrol Pembelajar (`src/utils/masteryAnalytics.ts`, `learningSync.ts`, `MasteryAnalyticsPanel.tsx`, `MistakeNotebookView.tsx`):**
  - Estimasi penguasaan multi-dimensi (6 dimensi, 6 status, `O(N+E)`) yang mengabaikan event non-evaluatif serta XP/bintang/level.
  - Deteksi bottleneck prasyarat, snapshot progres historis (throttle 5 menit, maks. 90 snapshot), penjelasan naratif ID/EN, dan kontrol prioritas/override/re-assessment di sub-tab `Penguasaan & Analitik` pada `MistakeNotebookView`.
- **P8 — Keandalan Platform, Migrasi & Pengamanan (`src/utils/schemaMigration.ts`, `aiResponseValidator.ts`, `safeUrl.ts`, `storage.ts`, `exportImport.ts`, `StorageManagerModal.tsx`, `server.ts`):**
  - Migrasi skema `StudySet` v2 yang idempoten, kompatibel mundur dengan seluruh field baru bersifat opsional, dan mampu menyelamatkan koleksi yang rusak sebagian (`partial`).
  - Validator output AI terstruktur (batas 120.000 karakter, pemeriksaan kategori/rentang/ID/duplikat) dan *versioned request guard* untuk menolak respons asinkron yang kedaluwarsa.
  - Pelaporan error kuota/tulis penyimpanan lokal, TTL 6 jam untuk cache daftar model, tombol pembersihan cache sementara (tanpa menghapus Study Set atau riwayat belajar), validasi jalur & ukuran arsip ZIP, sanitasi tautan eksternal, header keamanan HTTP, batas timeout & kueri server, serta pencegahan pengalihan diam-diam untuk base URL kustom yang tidak valid.

### 12.2 Verifikasi v2.0
- `npm test`: **204/204 lulus** (48 suite, 0 gagal), terdiri dari 154 pengujian baseline P0/P1 dan 50 pengujian baru (`tests/p2*.test.ts`–`tests/p8*.test.ts`).
- `tsc --noEmit`: lulus tanpa error.
- `vite build`: lulus tanpa error.
- Pemeriksaan server langsung di port `3000`: seluruh endpoint utama mengembalikan `200`, header keamanan aktif, dan seluruh permintaan uji tidak valid ditolak dengan `400`.

---

## 13. Revisi P5–P7 & Integritas Bukti (v2.1)

Pembaruan **v2.1** mengarahkan ulang P5–P7 agar seluruh pengukuran pemahaman bersifat **efisien, berbasis pilihan/evaluasi objektif, dan bebas kewajiban menulis panjang**, tanpa membangun ulang P0–P4, tanpa menambah tab top-level baru, dan tanpa menambah dependensi (`package.json` tetap tidak berubah). Laporan lengkap tersedia di `docs/roadmap/P5-P7_REVISION_REPORT.md`.

### 13.1 Perubahan Utama
- **Pemisahan Ketat Bukti (`src/utils/learningEvidence.ts`, `src/types.ts`):**
  - Membagi event menjadi 3 kategori utama ditambah 1 kategori historis: `telemetry`, `self_report`, `evaluated_performance`, dan `legacy_unverified`.
  - `isEvaluativeOutcome` memakai allowlist eksplisit (outcome tak dikenal, `guided_application_completed`, dan `contrast_completed` mengembalikan `false`). Hanya `evaluated_performance` berstatus `evaluated` yang memengaruhi mastery dan SM-2 yang memenuhi syarat (`answerExposedBeforeResponse !== true`).
  - `createFeynmanEvidence` (`feynman-rubric-v2`) memvalidasi substansi penjelasan pengguna (input kosong/trivial → `uncertain`) serta keabsahan skor rubrik AI (`0..5` *finite*; malformed → `needs_review`).
  - `appendEvidenceWithArchive` memangkas log di atas 2.500 event dengan urutan prioritas `telemetry` → `self_report` → `legacy_unverified` → non-evaluatif → `evaluated_performance` terlama, lalu meringkas bukti evaluatif yang terpotong ke `StudySet.prunedEvidenceSummary`.
- **Distractor Engineering (`src/utils/distractorEngineering.ts`, `learningDiagnosis.ts`):**
  - Menyediakan 10 kategori miskonsepsi distraktor, validator kualitas soal/distraktor 8 kriteria (`validateQuestionAndDistractors`), dan interpretasi tentatif (`status: 'possible'`) agar satu kesalahan tunggal tidak pernah otomatis dilabeli miskonsepsi terkonfirmasi.
- **Redesign P5 (`src/utils/activeLearning.ts`, `ActiveLearningDrawer.tsx`, `FeynmanCoachPanel.tsx`):**
  - *Rapid Guided Problem Solving* (`guided_application`): menjawab langsung tanpa wajib mengetik; hint, langkah solusi, catatan coretan, dan keyakinan `1–5` 100% opsional dan dicatat sebagai event terpisah.
  - *Conceptual Contrast*: pencocokan cepat deterministik dengan label konsep disamarkan (tertaut pada kedua `conceptIds`).
  - *Predict & Explore* & *Transfer Challenge*: memprioritaskan soal/opsi objektif terverifikasi; bila belum tersedia (misalnya hanya *worked example* atau belum ada soal transfer berbeda), berjalan dalam mode terbuka jujur (`canEvaluateObjectively: false`) yang dicatat sebagai `telemetry` / `self_report` saja.
  - *Explain Back*: tetap memakai ulang `FeynmanCoachPanel` sebagai jalur opsional berbasis rubrik AI tervalidasi.
- **Hardening P6 SM-2 (`src/utils/knowledgeRetention.ts`):**
  - Mempertahankan SM-2 klasik (`sm2-v1`), menghapus cabang usang `'error_correction'`, menerapkan penalti hint & batas reliabilitas rendah, mencegah inflasi interval pada pengulangan `questionId` identik dalam sesi sama (`dampenedRepeat`), serta menambahkan `rebuildRetentionStatesFromEvidence`.
- **Refinement P7 *Estimated Mastery* (`src/utils/masteryAnalytics.ts`, `MasteryAnalyticsPanel.tsx`):**
  - Mengekspor `MASTERY_MODEL_METADATA` (`version: 'heuristic-v2'`, `isEmpiricallyCalibrated: false`), membatasi konsep strictly ke node KG kanonis saat tersedia, menerapkan bobot menurun pada pengulangan soal identik, memperketat ambang `proficient` / `strongly_demonstrated` dengan syarat `uniqueQuestionCount`, serta menampilkan framing *Estimated Mastery* dan lencana provenance di UI.
- **Migrasi Skema v3 (`src/utils/schemaMigration.ts`, `exportImport.ts`):**
  - Menaikkan `CURRENT_STUDY_SET_SCHEMA_VERSION` ke `3` secara idempoten. Seluruh catatan lama tetap dipertahankan tanpa dihapus; event lama berbasis penyelesaian/*self-rating* ditandai `legacy_unverified`, dan `retentionStates` + `masteryRecords` dibangun ulang otomatis saat terjadi penurunan kelas. `prunedEvidenceSummary` dipertahankan saat ekspor/impor JSON.

### 13.2 Verifikasi v2.1
- `npm test`: **215/215 lulus** (54 suite, 0 gagal, 0 dilewati), termasuk 11 pengujian baru (6 suite) di `tests/p5P7EvidenceIntegrity.test.ts` serta pembaruan `tests/p5ActiveLearning.test.ts` dan `tests/p8ReliabilityAndMigration.test.ts`.
- `tsc --noEmit`: lulus tanpa error.
- `vite build`: lulus tanpa error.
- Smoke check HTTP pada `http://127.0.0.1:3000`: 6/6 rute/modul utama mengembalikan `200`.





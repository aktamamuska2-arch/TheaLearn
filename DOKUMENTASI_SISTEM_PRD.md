# TheaLearn — Blueprint Sistem, PRD & Evaluasi Menyeluruh

> **Dokumen Hidup (Living Document)**  
> **Terakhir diperbarui:** 29 November 2026  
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

**Jawaban TheaLearn:**
- Menggunakan hingga **6 API Key Coarena paralel** dengan **rotasi failover otomatis** + pembagian peran **6 Agen Heterogen (Check & Balance)**.
- Memadukan **LLM dengan Mesin Deterministik** (khususnya Kimia & Bahasa Inggris + Parser Matematika aman) sehingga hitungan rumus, tata bahasa, dan grafik selalu terverifikasi oleh kode.
- Menyediakan **Source Grounding berdampingan** dengan berkas PDF asli yang tersimpan lokal di **IndexedDB**, **Mode Feynman AI**, serta **Mochi si Slime Lab** sebagai teman belajar berfisika.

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

### 3.2 Pembagian Peran 6 Agen Heterogen (`src/constants/agentRoles.ts`)
Alih-alih satu AI memonopoli seluruh proses, seluruh 6 slot API dibagi menjadi **tim pengawasan lintas dimensi**. Sistem bekerja di **semua level Likert (1–6)** dan **semua tipe soal**:

| Slot Ideal | Peran Agen | Dimensi Tugas & Pengawasan |
|---|---|---|
| **Slot 1** | **Syllabus Architect** (`architect`) | Memetakan isi materi & halaman PDF menjadi silabus terstruktur (*Checklist Acuan*), lalu memilih target konsep yang belum dikuasai sebelum pembuatan soal. |
| **Slot 2** | **Question Builder** (`builder`) | Mengonstruksi soal interaktif, variasi stimulus, opsi pengecoh, grafik/visual, serta langkah penyelesaian awal. Jika soal > 4, Builder bisa memecah worker paralel lintas slot sehat. |
| **Slot 3** | **Adversarial Substance Critic** (`substance_critic`) | *Berjalan paralel.* Menjawab soal secara **buta** (tanpa melihat kunci Builder), mencoba **membela setiap opsi pengecoh** untuk mencari ambiguitas, dan memeriksa kesesuaian fakta dengan materi asli. |
| **Slot 4** | **Bloom & Distractor Psychometrician** (`psychometric_critic`) | *Berjalan paralel.* Mengaudit sisi pedagogis: apakah soal benar-benar sedalam target **Likert 1–6**, apakah ada **kebocoran petunjuk** (mis. opsi benar jauh lebih panjang), dan apakah pengecoh berbasis miskonsepsi nyata. |
| **Slot 5** | **Human-Eye Editorial & Layout Critic** (`editorial_critic`) | *Berjalan paralel.* Menerima **pratinjau tampilan layar manusia** (`buildHumanScreenPreview`) + laporan dari Linter Lokal, lalu memoles jeda paragraf, kalimat perintah yang bertumpuk, dan membuang redundansi tanpa mengubah angka/konsep. |
| **Slot 6** | **Arbitrator & Final Reconciler** (`arbitrator`) | Menjadi hakim akhir. Menimbang laporan 3 kritikus, menyinkronkan ulang `correctIndex`, `options`, `solutionSteps`, dan `explanationBullets` jika direvisi agar tidak saling bertentangan, atau mengeluarkan putusan `reject` agar soal dibuat ulang oleh Builder (Slot 2) dengan catatan kesalahan eksplisit. |

> **Catatan Distribusi Cerdas:** Jika seluruh 6 API key aktif, setiap peran terkunci di slot khususnya masing-masing (1–6). Jika hanya tersedia 2–5 key sehat, router `resolveSixRoleAssignments` mendistribusikan peran secara *round-robin* dan berusaha memisahkan slot **Builder** dari slot **Critic/Arbitrator** agar pengawasan tetap independen.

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
3. **Timeline Audit Multi-Agen**: jejak tiap tahap (`1. Arsitek` → `2. Builder` → `Pembersih Tata Letak` → `3–5. Kritikus Paralel` → `6. Arbitrator`) lengkap dengan badge putusan (`LULUS`, `REVISI`, `TOLAK`, `DIBERSIHKAN`) dan latensi.
4. **Reasoning Soal Aktif (`auditSummary`)**: kartu rincian per soal yang menampilkan siapa Builder-nya, perbaikan tata letak otomatis apa yang dilakukan, catatan masing-masing dari 3 kritikus, hingga putusan akhir Arbitrator.
5. **Skor Kesehatan & Latensi `(Slot, Model)`**: tabel performa tiap kombinasi key dan model.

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
   - Simulasi ujian dengan batas waktu, pilihan sumber soal (AI baru dengan Dewan 6 Agen atau bank soal yang ada), navigasi nomor soal dengan fitur **Tandai (Flag)**, serta halaman hasil analitik skor lengkap per **Indikator Kebervariasian** dan cara penyelesaian langkah demi langkah.
7. **Bank Salah (`MistakeNotebookView.tsx`)**:
   - Otomatis mencatat semua jawaban salah dari Smart Study & Test beserta tag miskonsepsinya (`misconceptions.ts`). Menyediakan **Analisis Pola Kelemahan AI** dan tombol **Latihan Fokus Kelemahan (Weak-Spot Drill)**.
8. **Deep Research (`DeepResearchView.tsx` + `researchAgentService.ts`)**:
   - Mesin riset mendalam yang mengambil sumber nyata dari **Wikipedia, arXiv, OpenAlex, Pencarian Web, URL langsung, dan YouTube** (SSRF-safe).
   - Menjalankan tim agen multi-key dinamis (2–6 key, lengkap dengan peran *Orchestrator, Explorer, Critic, Analyst, Writer/Excalidraw Architect, QA + Deputy Watchdog*) untuk menghasilkan laporan bersitasi `[C#]`, matriks perbandingan, diagram alur, papan **Excalidraw** interaktif, dan tombol konversi menjadi Study Set baru.
9. **Pendamping Lintas Tab**:
   - **Cek Halaman Materi (`SourceGroundingSplitDrawer.tsx`)**: panel belah kanan (*split drawer*) yang menampilkan **halaman PDF/gambar asli** dari `IndexedDB` dengan zoom, pencarian lokal, dan **kotak highlight kuning langsung di atas teks halaman PDF**, disertai tombol tutup di pojok kanan atas & tombol `Esc`.
   - **Mochi si Slime Lab (`MochiMascot.tsx`)**: maskot SVG dengan simulasi fisika 60fps (*gravitasi, memantul di tepi layar, squash & stretch, mode pusing saat dilempar*), bisa ditempel/dilepas (*Pin*), diajak ngobrol kontekstual sesuai tab/soal yang sedang dibuka, dan menjadi pintasan instan ke **Mode Feynman**.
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
- **Ketahanan & Arsitektur Anti-Single-Point-of-Failure:** Kombinasi 6 API slot failover + 4 lapis fallback generasi soal membuat aplikasi hampir tidak pernah mati total meski ada key kena limit atau output JSON AI terpotong.
- **Kualitas Soal Berbasis Check & Balance:** Dewan 6 Agen memastikan soal tidak langsung lolos mentah-mentah — ada uji buta, pembelaan pengecoh, audit psikometrik Bloom, polish tata letak, dan sinkronisasi Arbitrator.
- **Hybrid AI + Kode Deterministik:** Grafik matematika (`safeMathParser.ts` tanpa `eval()`), kalkulasi kimia (`chemistryEngine.ts`), dan tata bahasa Inggris (`englishEngine.ts`) menjamin akurasi matematis dan tampilan visual kaya.
- **Privasi & Keamanan Backend:** Proxy Coarena tidak membocorkan secret server, upload file diproses *in-memory*, dan fetcher URL Deep Research sudah dilindungi anti-SSRF.

### B. Kelemahan & Celah yang Perlu Diwaspadai (Hasil Audit Kode)
1. **Batas Kuota `localStorage` (~5–10 MB):**
   - Biner PDF/gambar sudah aman di `IndexedDB`, tetapi teks ekstrak materi (maks. 60.000 karakter per materi), daftar soal, riwayat ujian, Study Guide, dan proyek Deep Research masih disimpan dalam satu string JSON sinkron di `localStorage`.
   - *Dampak:* Jika pengguna membuat banyak Study Set atau beberapa proyek Deep Research besar, `localStorage` berisiko penuh dan `safeWrite` akan gagal menyimpan perubahan baru secara diam-diam.
2. **Kinerja & Rate Limit Jika User Hanya Punya 1–2 API Key:**
   - Saat semua 6 slot terisi, beban terbagi merata. Namun jika hanya 1 API key yang aktif, 1 sesi pembuatan soal memanggil Builder + 3 Kritikus paralel + Arbitrator pada key yang sama, yang bisa memicu antrean lambat atau rate limit lebih cepat.
3. **Celah Konsistensi Audit di Jalur Sekunder:**
   - Jalur utama **Smart Study** (`generateAdaptiveQuestions`) dan **Test** sudah memakai pipeline 6 Agen lengkap, tetapi hanya mengaudit maks. `6` soal AI pertama per pemanggilan (`slice(0, 6)`).
   - Sementara itu, generator **Remedial Background** dan **Weak-Spot Drill** belum melewati 3 Kritikus paralel penuh (hanya melewati pembersih tata letak `sanitizeAndLintQuestion` saat disimpan/dirender).
4. **Cakupan Mesin Deterministik Baru 2 Mata Pelajaran:**
   - Baru **Kimia** dan **Bahasa Inggris** yang memiliki engine deterministik & Mini Lab interaktif. Mata pelajaran **Matematika**, **Fisika**, **Biologi**, dan **Ekonomi** belum memiliki validator hitungan khusus di luar grafik fungsi `ScientificGraphRenderer`.
5. **Tidak Ada Sinkronisasi Lintas Perangkat (Ekspor JSON Tidak Membawa Biner PDF):**
   - Fitur Ekspor/Impor `.json` memindahkan teks dan progres belajar, namun berkas biner PDF asli di `IndexedDB` tidak ikut terbawa ke file ekspor karena ukurannya besar.
6. **Ketergantungan Pencarian Web Publik di Deep Research:**
   - Modul `/api/research/search` mengandalkan API terbuka (Wikipedia, arXiv, OpenAlex, RSS/HTML scraping) tanpa mesin pencari berbayar khusus, sehingga beberapa situs web komersial yang memblokir bot tidak selalu bisa diambil teks penuhnya.

---

## 8. Roadmap Pengembangan yang Disarankan

1. **Prioritas Tinggi — Migrasi Penyimpanan Teks Berat ke IndexedDB + Indikator Kapasitas:**
   - Memindahkan penyimpanan `studySets`, `examHistory`, dan `researchProjects` ke `IndexedDB` (atau memisahkan teks `materials.content` ke IndexedDB) serta memberi peringatan jika kuota penyimpanan lokal hampir penuh.
2. **Prioritas Menengah — Perluasan Dewan Pengawas & Engine Mapel:**
   - Mengikutsertakan jalur **Weak-Spot Drill** dan **Remedial** minimal ke *Editorial Linter + Substance Check*, serta menghapus batas `slice(0, 6)` saat membuat batch besar (mis. ujian 10–20 soal).
   - Menambahkan mesin deterministik tahap berikutnya untuk **Fisika** (kinematika, hukum Newton, rangkaian listrik) dan **Matematika** (langkah aljabar/kalkulus simbolik dasar).
3. **Prioritas Menengah — Optimasi Mode Hemat Key (1–2 Slot):**
   - Jika hanya ada 1 slot sehat, menggabungkan 3 kritikus menjadi 1 panggilan terstruktur (*Unified 3-Lens Critique*) agar tetap mendapat audit 3 dimensi tanpa memicu 429 beruntun, sementara 3–6 slot tetap paralel penuh.
4. **Prioritas Tambahan — Paket Ekspor Lengkap (`.zip` / Bundling PDF):**
   - Opsional menyertakan file PDF asli dari `IndexedDB` saat ekspor backup Study Set.

---

## 9. Log Pembaruan Sistem (Changelog)

| Tanggal | Versi / Tahap | Ringkasan Perubahan Utama |
|---|---|---|
| **29 Nov 2026** | **v1.3 — 6-Agent Check & Balance + Layout Linter** | (1) Perbaikan startup dev server di `server.ts` agar Vite dev middleware tetap aktif dan tidak bentrok port `8080`. (2) Penambahan `mathFormat.ts` & `RichStudyText.tsx` untuk tabel Markdown asli, proteksi satuan ilmiah `(M/s)`, dan pembersih `questionLayoutLinter.ts` (hapus tabel duplikat jika visual panel aktif, pisahkan paragraf perintah, render-time sanitization soal lama). (3) Arsitektur **6 Agen Heterogen** (`agentRoles.ts` + `coarenaService.ts`) lintas 6 slot API: Architect (1), Builder (2), Substance Critic (3), Psychometrician (4), Editorial Critic (5), Arbitrator (6). (4) Transparansi penuh formasi agen, verdict badge, dan `auditSummary` per soal di `ReasoningTraceDrawer.tsx` serta peran tiap slot di `ApiKeyManagerModal.tsx`. |
| **Sebelumnya** | **v1.2 — Grounding PDF, Mochi & Feynman** | Penyimpanan berkas PDF/gambar asli di `IndexedDB` (`nativeBinaryStore.ts`), `SourceGroundingSplitDrawer` berdampingan dengan highlight PDF, Mode Feynman AI, Mochi si Slime Lab berfisika 60fps, serta tombol tutup sidebar & drawer agar fokus ke tengah. |
| **Sebelumnya** | **v1.1 — Deep Research, Engines & Exam Mode** | Penambahan tab Deep Research (2–6 agen + Excalidraw), `chemistryEngine.ts` + Mini Lab Kimia, `englishEngine.ts` + Mini Lab Inggris, Mistake Notebook, dan Test Mode analitik. |
| **Awal** | **v1.0 — Fondasi TheaLearn** | Rotasi 6 API key Coarena otomatis, kalibrasi Likert 1–6 + 10 Indikator Kebervariasian, Study Guide Checklist, Progress Bar akselerasi non-linear, 7 tipe soal interaktif, dan Flashcards. |

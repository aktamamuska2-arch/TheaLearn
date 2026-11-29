import { QuestionItem } from '../types';

export interface MisconceptionMeta {
  id: string;
  chapter:
    | 'VSEPR & Gaya Antarmolekul'
    | 'Stoikiometri'
    | 'Termokimia'
    | 'Laju Reaksi'
    | 'Grammar: Passive Voice'
    | 'Reading: Discussion Text'
    | 'Umum';
  labelId: string;
  labelEn: string;
  descriptionId: string;
  remediationTipId: string;
}

export const MISCONCEPTION_TAXONOMY: Record<string, MisconceptionMeta> = {
  lupa_koefisien: {
    id: 'lupa_koefisien',
    chapter: 'Stoikiometri',
    labelId: 'Lupa koefisien reaksi',
    labelEn: 'Forgot reaction coefficient',
    descriptionId:
      'Tidak membagi mol dengan koefisien untuk mencari pereaksi pembatas atau tidak mengali koefisien pada hitungan mol/ΔHf/energi ikatan.',
    remediationTipId:
      'Selalu cek penyetaraan reaksi terlebih dahulu, lalu bagi mol mula-mula dengan koefisien masing-masing.',
  },
  salah_pereaksi_pembatas: {
    id: 'salah_pereaksi_pembatas',
    chapter: 'Stoikiometri',
    labelId: 'Salah pereaksi pembatas',
    labelEn: 'Wrong limiting reactant',
    descriptionId:
      'Memilih pereaksi yang massa/mol awalnya paling kecil tanpa membandingkan rasio mol/koefisien, atau memakai pereaksi berlebih sebagai dasar reaksi.',
    remediationTipId:
      'Hitung rasio (mol mula-mula / koefisien) untuk setiap reaktan; nilai terkecil adalah pereaksi pembatas.',
  },
  salah_mr: {
    id: 'salah_mr',
    chapter: 'Stoikiometri',
    labelId: 'Kesalahan hitung Mr / Ar',
    labelEn: 'Molar mass / Ar error',
    descriptionId:
      'Menghitung Mr dengan Ar dari ingatan umum yang berbeda dengan Ar bulat pada soal atau keliru menjumlahkan indeks atom.',
    remediationTipId:
      'Gunakan tepat nilai Ar yang dicantumkan pada soal dan kalikan setiap Ar dengan indeks atomnya.',
  },
  tanda_delta_h_terbalik: {
    id: 'tanda_delta_h_terbalik',
    chapter: 'Termokimia',
    labelId: 'Sering salah tanda ΔH',
    labelEn: 'Flipped ΔH sign',
    descriptionId:
      'Tertukar tanda positif/negatif antara reaksi eksoterm (ΔH < 0) dan endoterm (ΔH > 0), atau menghitung ΣΔHf pereaksi − produk.',
    remediationTipId:
      'Ingat: eksoterm melepas kalor (ΔH negatif, E_produk < E_reaktan); ΔH = ΣΔHf produk − ΣΔHf pereaksi.',
  },
  konversi_j_kj: {
    id: 'konversi_j_kj',
    chapter: 'Termokimia',
    labelId: 'Satuan J vs kJ / lupa ÷ mol',
    labelEn: 'J/kJ unit or per-mol error',
    descriptionId:
      'Lupa mengonversi Joule ke kiloJoule (÷ 1000) pada kalorimeter q = m·c·ΔT atau lupa membagi −q dengan jumlah mol bereaksi.',
    remediationTipId:
      'Ubah q dari J ke kJ dengan dibagi 1000, lalu ΔH = −q_kJ / n_mol dengan tanda berlawanan dari perubahan suhu.',
  },
  unsur_bebas_hf_nol: {
    id: 'unsur_bebas_hf_nol',
    chapter: 'Termokimia',
    labelId: 'Lupa ΔHf° unsur bebas = 0',
    labelEn: 'Forgot free-element ΔHf° = 0',
    descriptionId:
      'Menganggap unsur bebas standar seperti O2(g), H2(g), N2(g), atau C(s) memiliki ΔHf° bukan nol atau keliru memperlakukannya dalam persamaan.',
    remediationTipId:
      'Semua unsur bebas dalam wujud standarnya memiliki ΔHf° = 0 kJ/mol sehingga tidak menyumbang nilai entalpi pembentukan.',
  },
  ikatan_putus_terbentuk_terbalik: {
    id: 'ikatan_putus_terbentuk_terbalik',
    chapter: 'Termokimia',
    labelId: 'Salah energi ikatan (putus vs terbentuk)',
    labelEn: 'Bond energy broken vs formed error',
    descriptionId:
      'Terbalik menggunakan ΣE_terbentuk − ΣE_putus atau keliru menghitung jumlah ikatan kovalen pada struktur Lewis (misalnya C=O vs C−H).',
    remediationTipId:
      'Gambarkan struktur Lewis lengkap, hitung jumlah tiap jenis ikatan, lalu gunakan ΔH = ΣE_ikatan_putus (kiri) − ΣE_ikatan_terbentuk (kanan).',
  },
  salah_peb_vsepr: {
    id: 'salah_peb_vsepr',
    chapter: 'VSEPR & Gaya Antarmolekul',
    labelId: 'Salah PEB / notasi AXE VSEPR',
    labelEn: 'VSEPR lone pair / AXE error',
    descriptionId:
      'Keliru menentukan jumlah Pasangan Elektron Bebas (PEB) pada atom pusat atau menyamakan geometri domain elektron dengan bentuk molekul.',
    remediationTipId:
      'Hitung PEB = (elektron valensi atom pusat − elektron terikat) / 2, lalu bedakan notasi domain total dengan bentuk molekul aktual.',
  },
  salah_gaya_antarmolekul: {
    id: 'salah_gaya_antarmolekul',
    chapter: 'VSEPR & Gaya Antarmolekul',
    labelId: 'Salah identifikasi gaya antarmolekul',
    labelEn: 'Intermolecular force error',
    descriptionId:
      'Menganggap molekul mengandung H otomatis punya ikatan hidrogen padahal H tidak terikat pada N, O, atau F, atau salah menilai kepolaran.',
    remediationTipId:
      'Gunakan pohon keputusan: H terikat langsung pada N/O/F → ikatan hidrogen; molekul polar simetri tidak nol → dipol-dipol; nonpolar → gaya London.',
  },
  orde_laju_keliru: {
    id: 'orde_laju_keliru',
    chapter: 'Laju Reaksi',
    labelId: 'Salah menentukan orde reaksi',
    labelEn: 'Wrong reaction order',
    descriptionId:
      'Membandingkan dua percobaan saat dua konsentrasi berubah sekaligus atau menyamakan koefisien reaksi langsung dengan orde laju.',
    remediationTipId:
      'Pilih dua data percobaan di mana hanya satu konsentrasi yang berubah sementara konsentrasi zat lain tetap konstan.',
  },
  satuan_k_salah: {
    id: 'satuan_k_salah',
    chapter: 'Laju Reaksi',
    labelId: 'Satuan konstanta k keliru',
    labelEn: 'Wrong rate constant k unit',
    descriptionId:
      'Menuliskan satuan tetapan laju k tanpa menyesuaikan dengan orde total reaksi (orde 0: M/s, orde 1: 1/s, orde 2: 1/(M·s)).',
    remediationTipId:
      'Rumus cepat satuan k = M^(1 − n_total) · s^(−1), sehingga orde total langsung menentukan pangkat M.',
  },
  tumbukan_ea_terbalik: {
    id: 'tumbukan_ea_terbalik',
    chapter: 'Laju Reaksi',
    labelId: 'Salah konsep Ea vs suhu/katalis',
    labelEn: 'Ea vs temperature/catalyst error',
    descriptionId:
      'Mengira kenaikan suhu menurunkan energi aktivasi Ea, padahal suhu meningkatkan fraksi partikel berenergi ≥ Ea sedangkan katalis menurunkan Ea.',
    remediationTipId:
      'Suhu → geser kurva Maxwell-Boltzmann ke kanan (Ea tetap). Katalis → sediakan jalur alternatif dengan Ea lebih rendah.',
  },
  satuan_isian_kurang: {
    id: 'satuan_isian_kurang',
    chapter: 'Umum',
    labelId: 'Nilai benar tetapi satuan keliru/kurang',
    labelEn: 'Missing or wrong unit',
    descriptionId:
      'Angka hasil perhitungan sudah tepat, tetapi lupa menuliskan satuan yang diminta soal atau tertukar satuannya.',
    remediationTipId:
      'Selalu periksa satuan yang diminta pada bagian akhir pertanyaan sebelum menekan tombol kirim.',
  },

  // --- ENGLISH GRAMMAR: PASSIVE VOICE ---
  missing_be: {
    id: 'missing_be',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Lupa auxiliary "be / been / being" pada pasif',
    labelEn: 'Missing passive "be"',
    descriptionId:
      'Memilih bentuk aktif seperti "has made" atau "built" padahal subjek menerima tindakan sehingga wajib ada to be + V3.',
    remediationTipId:
      'Pastikan selalu ada pasangan lengkap: [to be / have been / modal be] + V3 pada kalimat pasif.',
  },
  confused_being_been_be: {
    id: 'confused_being_been_be',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Sering tertukar being / been / be',
    labelEn: 'Confused being / been / be',
    descriptionId:
      'Tertukar antara "being" (untuk continuous: is/was being + V3), "been" (untuk perfect: has/have/had been + V3), dan "be" (untuk modal/will: will/must be + V3).',
    remediationTipId:
      'Ingat 3 pasangan emas: Continuous → am/is/are/was/were + BEING + V3; Perfect → has/have/had + BEEN + V3; Modal/Future → will/can/must + BE + V3.',
  },
  active_wrong_tense: {
    id: 'active_wrong_tense',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Menggunakan bentuk aktif & salah tense',
    labelEn: 'Active voice with wrong tense',
    descriptionId:
      'Memilih kata kerja aktif (seperti "are making" atau "were exploring") untuk subjek benda/penerima aksi, atau mengabaikan cue word penanda waktu.',
    remediationTipId:
      'Cek dulu: apakah subjek melakukan aksi (aktif) atau menerima aksi (pasif)? Lalu identifikasi cue word penanda tense-nya.',
  },
  agreement_and_active: {
    id: 'agreement_and_active',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Salah subject-verb agreement & aktif',
    labelEn: 'Subject-verb agreement & active error',
    descriptionId:
      'Keliru memilih auxiliary tunggal/jamak (has vs have, is vs are, was vs were) sekaligus memakai bentuk aktif alih-alih V3 pasif.',
    remediationTipId:
      'Periksa inti subjek sebelum preposisi (mis. "Several improvements" = jamak → have/were), baru pasangkan auxiliary pasif + V3.',
  },
  subject_verb_agreement: {
    id: 'subject_verb_agreement',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Salah kesesuaian subjek tunggal/jamak (is/are, was/were, has/have)',
    labelEn: 'Subject-verb agreement error',
    descriptionId:
      'Memilih auxiliary tunggal untuk subjek jamak atau sebaliknya (terutama pada frasa subjek panjang seperti "The results of the test...").',
    remediationTipId:
      'Temukan kata benda utama (head noun) di subjek sebelum kata "of/in/to" untuk menentukan tunggal (is/was/has) atau jamak (are/were/have).',
  },
  wrong_v3: {
    id: 'wrong_v3',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Keliru bentuk Past Participle (V3 / irregular verb)',
    labelEn: 'Wrong V3 / irregular participle',
    descriptionId:
      'Memakai V1 atau V2 (misalnya "is build", "was wrote", "were took") sebagai kata kerja pasif alih-alih V3 ("built", "written", "taken").',
    remediationTipId:
      'Latih kartu V1–V2–V3 kata kerja tak beraturan; pasif wajib memakai kolom ke-3 (V3) seperti built, written, given, chosen.',
  },
  wrong_tense: {
    id: 'wrong_tense',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Salah memilih tense dari cue word',
    labelEn: 'Wrong tense for cue word',
    descriptionId:
      'Struktur pasifnya benar, tetapi waktunya meleset (mis. memakai "was built" padahal ada cue "recently" atau "at the moment").',
    remediationTipId:
      'Sorot cue word lebih dulu: recently/since → Present Perfect; at the moment → Continuous; last year/ago → Simple Past; before X happened → Past Perfect.',
  },
  pronoun_case_error: {
    id: 'pronoun_case_error',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Salah ubah pronomina subjek ↔ objek (they ↔ them)',
    labelEn: 'Pronoun case swap error',
    descriptionId:
      'Saat mengubah kalimat aktif ke pasif (atau sebaliknya), lupa mengubah pronoun subjek ↔ objek (I↔me, he↔him, she↔her, we↔us, they↔them).',
    remediationTipId:
      'Di depan kata kerja gunakan I/he/she/we/they; sesudah "by" atau di posisi objek gunakan me/him/her/us/them.',
  },
  trap_active_voice: {
    id: 'trap_active_voice',
    chapter: 'Grammar: Passive Voice',
    labelId: 'Terjebak soal jebakan kalimat aktif',
    labelEn: 'Fell for active-voice trap',
    descriptionId:
      'Otomatis memilih bentuk pasif di tengah latihan pasif padahal subjek dalam kalimat tersebut justru pelaku aktif ("Students are exploring...").',
    remediationTipId:
      'Jangan menebak pasif secara mekanis! Selalu uji apakah subjek melakukan aksi (Active) atau dikenai aksi (Passive).',
  },

  // --- ENGLISH READING: DISCUSSION TEXT ---
  too_extreme: {
    id: 'too_extreme',
    chapter: 'Reading: Discussion Text',
    labelId: 'Tertarik opsi terlalu ekstrem (always / never / all)',
    labelEn: 'Picked too-extreme distractor',
    descriptionId:
      'Memilih pernyataan mutlak (always, never, completely, everyone) padahal teks diskusi menggunakan bahasa bernuansa (may, some, tend to, however).',
    remediationTipId:
      'Waspadai kata ekstrem seperti always/only/completely; teks diskusi akademis umumnya berimbang dan terbatas ruang lingkupnya.',
  },
  opposite_text: {
    id: 'opposite_text',
    chapter: 'Reading: Discussion Text',
    labelId: 'Memilih pernyataan berkebalikan dengan teks',
    labelEn: 'Opposite to passage evidence',
    descriptionId:
      'Memilih kesimpulan yang bertolak belakang dengan argumen atau bukti yang dinyatakan dalam paragraf.',
    remediationTipId:
      'Garis bawahi kalimat bukti (evidence) di paragraf terlebih dahulu sebelum mengunci pilihan.',
  },
  out_of_scope: {
    id: 'out_of_scope',
    chapter: 'Reading: Discussion Text',
    labelId: 'Menganggap info luar teks (out of scope) sebagai benar',
    labelEn: 'Out-of-scope assumption',
    descriptionId:
      'Memilih opsi yang terdengar logis secara umum, tetapi tidak pernah disebutkan atau disiratkan dalam bacaan.',
    remediationTipId:
      'Gunakan prinsip "Bukti Dulu": setiap jawaban benar harus memiliki jangkar kalimat eksplisit/implisit di dalam teks.',
  },
  partially_true: {
    id: 'partially_true',
    chapter: 'Reading: Discussion Text',
    labelId: 'Tertipu opsi benar sebagian (partially true)',
    labelEn: 'Partially true distractor',
    descriptionId:
      'Separuh klaim sesuai dengan bacaan, tetapi separuh lainnya ditambahkan secara keliru atau hanya mewakili satu sisi argumen.',
    remediationTipId:
      'Periksa seluruh klausa pada opsi—satu detail yang salah membuat seluruh opsi salah.',
  },
  unsupported_inference: {
    id: 'unsupported_inference',
    chapter: 'Reading: Discussion Text',
    labelId: 'Kesimpulan melompat terlalu jauh (unsupported inference)',
    labelEn: 'Unsupported inference leap',
    descriptionId:
      'Membuat dugaan spekulatif yang tidak ditopang petunjuk tidak langsung maupun signal words dalam paragraf.',
    remediationTipId:
      'Inference yang valid selalu berakar pada kombinasi fakta teks + penghubung logis, bukan asumsi pribadi.',
  },
  missed_signal_word: {
    id: 'missed_signal_word',
    chapter: 'Reading: Discussion Text',
    labelId: 'Terlewat signal word kontras (however / on the other hand)',
    labelEn: 'Missed discourse signal word',
    descriptionId:
      'Salah menangkap posisi penulis atau perpindahan argumen pro→kontra karena melewatkan penanda wacana seperti however, nevertheless, atau whereas.',
    remediationTipId:
      'Perhatikan signal word: however / on the other hand menandai peralihan dari argumen Pro ke argumen Kontra atau kesimpulan.',
  },
  confused_fact_opinion: {
    id: 'confused_fact_opinion',
    chapter: 'Reading: Discussion Text',
    labelId: 'Tertukar Fakta vs Opini dalam teks diskusi',
    labelEn: 'Confused Fact vs Opinion',
    descriptionId:
      'Menganggap opini evaluatif ("should", "beneficial", "harmful") sebagai fakta terukur, atau sebaliknya.',
    remediationTipId:
      'Fakta dapat diverifikasi (angka, studi, peristiwa); Opini memuat penilaian nilai, modal "should", atau sudut pandang pendukung/penentang.',
  },
  wrong_evidence_span: {
    id: 'wrong_evidence_span',
    chapter: 'Reading: Discussion Text',
    labelId: 'Salah memilih kalimat bukti pendukung',
    labelEn: 'Wrong supporting evidence span',
    descriptionId:
      'Menunjuk kalimat atau paragraf yang membahas topik mirip tetapi bukan bukti langsung bagi pertanyaan.',
    remediationTipId:
      'Cocokkan kata kunci pertanyaan dan periksa rujukan pronomina (it/they/this) di kalimat sebelum dan sesudahnya.',
  },
};

export function getMisconceptionLabel(id: string, isId = true): string {
  const meta = MISCONCEPTION_TAXONOMY[id];
  if (!meta) return id;
  return isId ? meta.labelId : meta.labelEn;
}

export function inferMisconceptionTagsForMistake(params: {
  question: QuestionItem;
  chosenIndex?: number;
  userAnswerSummary?: string;
}): string[] {
  const { question, chosenIndex } = params;
  const tags = new Set<string>();

  if (
    typeof chosenIndex === 'number' &&
    chosenIndex >= 0 &&
    question.optionMisconceptions?.[chosenIndex]
  ) {
    tags.add(question.optionMisconceptions[chosenIndex]);
  }

  if (question.rewriteEvaluation?.errorTag && MISCONCEPTION_TAXONOMY[question.rewriteEvaluation.errorTag]) {
    tags.add(question.rewriteEvaluation.errorTag);
  }

  if (question.isTrapQuestion) {
    tags.add('trap_active_voice');
  }

  if (Array.isArray(question.misconceptionTags)) {
    for (const t of question.misconceptionTags) {
      if (t && MISCONCEPTION_TAXONOMY[t]) {
        tags.add(t);
      }
    }
  }

  if (tags.size === 0) {
    const lower = `${question.question} ${question.explanationBullets.join(' ')}`.toLowerCase();
    if (
      question.subjectFocus === 'english' ||
      Boolean(question.englishSkill) ||
      Boolean(question.readingPassage)
    ) {
      if (question.readingSkillTag === 'fact_vs_opinion' || question.englishSkill === 'fact_vs_opinion') {
        tags.add('confused_fact_opinion');
      } else if (question.readingSkillTag === 'inference') {
        tags.add('unsupported_inference');
      } else if (question.englishSkill === 'discussion_structure' || /however|on the other hand|argument|pro|contra|conclusion/.test(lower)) {
        tags.add('missed_signal_word');
      } else if (question.readingPassage) {
        tags.add('out_of_scope');
      } else if (/\b(being|been)\b/.test(lower)) {
        tags.add('confused_being_been_be');
      } else if (/v3|past participle|irregular/.test(lower)) {
        tags.add('wrong_v3');
      } else if (/pronoun|they|them|by\s+/.test(lower) && question.questionType === 'active_passive_rewrite') {
        tags.add('pronoun_case_error');
      } else if (/passive|pasif/.test(lower)) {
        tags.add('missing_be');
      }
    } else if (/vsepr|hibridisasi|kepolaran|antarmolekul|peb|pei|axe/.test(lower)) {
      tags.add(
        /hidrogen|dipol|london|antarmolekul/.test(lower)
          ? 'salah_gaya_antarmolekul'
          : 'salah_peb_vsepr'
      );
    } else if (/mbs|pereaksi pembatas|stoikiometri|mol|mr\b/.test(lower)) {
      tags.add(
        /pembatas/.test(lower) ? 'salah_pereaksi_pembatas' : 'lupa_koefisien'
      );
    } else if (/kalorimeter|q\s*=\s*m/.test(lower)) {
      tags.add('konversi_j_kj');
    } else if (/energi ikatan|lewis/.test(lower)) {
      tags.add('ikatan_putus_terbentuk_terbalik');
    } else if (/hess|Δhf|delta hf|eksoterm|endoterm|entalpi/.test(lower)) {
      tags.add('tanda_delta_h_terbalik');
    } else if (/orde|laju reaksi|tetapan laju|percobaan/.test(lower)) {
      tags.add(/satuan/.test(lower) ? 'satuan_k_salah' : 'orde_laju_keliru');
    } else if (/maxwell|tumbukan|energi aktivasi|katalis/.test(lower)) {
      tags.add('tumbukan_ea_terbalik');
    }
  }

  return Array.from(tags);
}

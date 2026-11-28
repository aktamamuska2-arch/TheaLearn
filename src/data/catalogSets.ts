import { StudySet } from '../types';
import { getDefaultIndicatorsForLikert } from '../constants/variability';

export const CATALOG_STUDY_SETS: StudySet[] = [
  {
    id: 'catalog-biologi-pencernaan',
    title: 'Sistem Pencernaan Manusia & Enzim',
    promptTopic: 'Pencernaan karbohidrat, protein, lemak, enzim pencernaan, dan penyerapan nutrisi di usus halus.',
    language: 'id',
    level: 1,
    xpPercent: 79,
    masteryStars: 0,
    barCompleted: 17,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 3,
    enabledIndicators: getDefaultIndicatorsForLikert(3),
    updatedAt: Date.now(),
    materials: [
      {
        id: 'mat-bio-1',
        sourceType: 'catalog',
        title: 'Ringkasan Pencernaan Nutrisi & Penyerapan Usus Halus',
        charCount: 980,
        createdAt: Date.now(),
        content: `Sistem pencernaan manusia ==memecah makromolekul makanan menjadi monomer sederhana== agar dapat diserap oleh dinding usus halus (jonjot/vili usus) ke dalam aliran darah atau pembuluh kil (lakteal).

1. Pencernaan Karbohidrat:
- Dimulai di rongga mulut oleh ==enzim amilase (ptialin) dalam saliva== yang menghidrolisis amilum (pati) menjadi maltosa.
- Di usus halus, amilase pankreas melanjutkan pemecahan amilum menjadi disakarida (maltosa, sukrosa, laktosa).
- Enzim disakaridase pada dinding usus halus (maltase, sukrase, laktase) memecah disakarida menjadi ==monosakarida, terutama glukosa, galaktosa, dan fruktosa==.
- Glukosa diserap melalui epitel usus halus masuk ke kapiler darah menuju hati melalui vena porta hepatika untuk menjadi sumber energi seluler.

2. Pencernaan Protein:
- Dimulai di lambung oleh ==enzim pepsin (diaktifkan dari pepsinogen oleh HCl)== menjadi pepton dan proteosa.
- Di usus halus, tripsin dan kimotripsin dari pankreas serta peptidase memecah rantai polipeptida menjadi asam amino yang diserap ke kapiler darah.

3. Pencernaan Lemak:
- ==Garam empedu dari hati/kantong empedu mengemulsikan lemak di duodenum== sebelum hidrolisis enzimatis.
- Enzim lipase pankreas menghidrolisis trigliserida menjadi ==asam lemak dan gliserol yang diserap melalui pembuluh kil (sistem limfatik)==.`,
      },
    ],
    questions: [
      {
        id: 'q-bio-1',
        question: 'Hasil akhir pencernaan karbohidrat yang diserap usus halus adalah ...',
        options: ['Gliserol', 'Asam lemak', 'Glukosa', 'Asam amino'],
        correctIndex: 2,
        difficultyLikert: 2,
        activeIndicators: ['bloom_depth', 'plausible_distractors'],
        glossaryTerms: [
          {
            term: 'karbohidrat',
            definition:
              'Senyawa organik makromolekul (pati, gula, serat) yang menjadi sumber energi utama tubuh setelah dipecah menjadi monosakarida.',
          },
          {
            term: 'amilase',
            definition:
              'Enzim pencernaan yang dihasilkan kelenjar ludah dan pankreas untuk memecah amilum (polisakarida) menjadi maltosa.',
          },
        ],
        explanationBullets: [
          'Pencernaan karbohidrat dimulai di mulut dengan enzim amilase, yang mengubah amilum menjadi maltosa sebelum masuk ke usus halus.',
          'Di usus halus, enzim seperti maltase dan sukrase melanjutkan proses pencernaan, mengubah maltosa dan sukrosa menjadi glukosa.',
          'Glukosa yang dihasilkan kemudian diserap melalui dinding usus halus ke dalam aliran darah untuk digunakan sebagai sumber energi.',
        ],
        userAnswerIndex: 2,
        userRating: null,
      },
      {
        id: 'q-bio-2',
        question:
          'Seorang pasien mengalami sumbatan pada saluran empedu sehingga cairan empedu tidak mencapai duodenum. Proses pencernaan makromolekul manakah yang paling terhambat efisiensinya?',
        options: [
          'Hidrolisis amilum oleh amilase saliva di mulut',
          'Emulsifikasi lemak sebelum dipecah oleh enzim lipase pankreas',
          'Aktivasi pepsinogen menjadi pepsin di lumen lambung',
          'Penyerapan glukosa menuju kapiler vena porta hepatika',
        ],
        correctIndex: 1,
        difficultyLikert: 4,
        activeIndicators: [
          'bloom_depth',
          'scenario_framing',
          'multi_hop_reasoning',
          'plausible_distractors',
          'negation_edge_cases',
        ],
        glossaryTerms: [
          {
            term: 'empedu',
            definition:
              'Cairan yang diproduksi hati untuk mengemulsikan globula lemak besar menjadi butiran kecil agar luas permukaan kerja lipase meningkat.',
          },
          {
            term: 'lipase',
            definition:
              'Enzim pankreas yang memecah molekul lemak (trigliserida) menjadi asam lemak dan gliserol.',
          },
        ],
        explanationBullets: [
          'Garam empedu berperan mengemulsikan lemak di duodenum menjadi partikel mikroskopis.',
          'Tanpa empedu, enzim lipase tetap diproduksi namun sulit mengakses bagian dalam globula lemak besar.',
          'Pencernaan karbohidrat di mulut dan aktivasi pepsin di lambung tidak bergantung pada cairan empedu.',
        ],
        userAnswerIndex: null,
        userRating: null,
      },
      {
        id: 'q-bio-3',
        question:
          'Berbeda dengan glukosa dan asam amino yang masuk ke kapiler darah, hasil akhir pencernaan lemak berupa asam lemak rantai panjang dan gliserol di usus halus terutama diangkut melalui ...',
        options: [
          'Vena porta hepatika langsung menuju hati',
          'Pembuluh kil (lakteal) pada sistem limfatik',
          'Arteri mesenterika menuju jantung bagian kiri',
          'Saluran pankreas kembali ke kantong empedu',
        ],
        correctIndex: 1,
        difficultyLikert: 3,
        activeIndicators: ['cross_concept_synthesis', 'plausible_distractors', 'perspective_shift'],
        glossaryTerms: [
          {
            term: 'gliserol',
            definition:
              'Senyawa alkohol berkarbon tiga hasil hidrolisis trigliserida bersama asam lemak.',
          },
          {
            term: 'lakteal',
            definition:
              'Pembuluh limfe khusus di tengah vili usus halus yang menyerap lemak teremulsi dalam bentuk kilomikron.',
          },
        ],
        explanationBullets: [
          'Monosakarida (glukosa) dan asam amino diserap melalui epitel vili ke kapiler darah menuju vena porta hepatika.',
          'Asam lemak dan gliserol dirakit kembali menjadi kilomikron dan masuk ke pembuluh kil (lakteal) sistem limfatik.',
        ],
        userAnswerIndex: null,
        userRating: null,
      },
      {
        id: 'q-bio-4',
        question:
          'Pada uji laboratorium, 100 mL larutan pati 2% dicampur dengan enzim amilase pada suhu 37°C dan pH 7. Jika pH diturunkan drastis menjadi pH 2 (menyerupai lambung), apa yang terjadi terhadap laju pembentukan maltosa?',
        options: [
          'Meningkat dua kali lipat karena suasana asam mengaktifkan amilase',
          'Menurun tajam hingga berhenti karena amilase terdenaturasi pada pH asam',
          'Tetap konstan selama suhu dipertahankan pada 37°C',
          'Berubah menjadi pembentukan asam amino oleh pepsinogen',
        ],
        correctIndex: 1,
        difficultyLikert: 4,
        activeIndicators: [
          'bloom_depth',
          'scenario_framing',
          'multi_hop_reasoning',
          'plausible_distractors',
          'information_filtering',
        ],
        glossaryTerms: [
          {
            term: 'amilase',
            definition:
              'Enzim pencernaan karbohidrat dengan pH optimum netral (~6,7–7,0) yang tidak aktif pada pH sangat asam.',
          },
          {
            term: 'maltosa',
            definition:
              'Disakarida yang tersusun atas dua molekul glukosa hasil pemecahan amilum oleh amilase.',
          },
        ],
        explanationBullets: [
          'Amilase saliva bekerja optimal pada pH netral sekitar 6,8–7,0 di rongga mulut.',
          'Saat memasuki lingkungan sangat asam (pH 2), struktur tersier amilase terganggu sehingga aktivitas katalitiknya berhenti.',
        ],
        visualGraph: {
          chartType: 'function_plot',
          title: 'Kurva Laju Aktivitas Enzim Pencernaan vs pH',
          caption: 'Amilase saliva optimal di pH ~7, sedangkan pepsin lambung optimal di pH ~2.',
          xLabel: 'Tingkat pH Lingkungan',
          yLabel: 'Aktivitas Relatif (%)',
          xMin: 1,
          xMax: 10,
          yMin: 0,
          yMax: 110,
          functions: [
            {
              expr: '100 * exp(-0.45 * (x - 7)^2)',
              label: 'Amilase Saliva',
              color: '#C4A5E8',
            },
            {
              expr: '95 * exp(-0.65 * (x - 2)^2)',
              label: 'Pepsin Lambung',
              color: '#4ADE80',
              dashed: true,
            },
          ],
          markers: [
            { x: 7, y: 100, label: 'Optimum Amilase (pH 7)' },
            { x: 2, y: 95, label: 'Optimum Pepsin (pH 2)' },
          ],
        },
        userAnswerIndex: null,
        userRating: null,
      },
      {
        id: 'q-bio-5',
        question:
          'Jika luas permukaan vili usus halus berkurang hingga 60% akibat peradangan mukosa kronis, dampak fisiologis paling langsung terhadap metabolisme energi pasca-makan adalah ...',
        options: [
          'Peningkatan sekresi HCl lambung untuk mempercepat pengosongan usus',
          'Penurunan efisiensi absorpsi glukosa dan asam amino ke pembuluh darah',
          'Perubahan fungsi empedu menjadi enzim pemecah disakarida',
          'Berhentinya pencernaan pati di rongga mulut oleh kelenjar parotis',
        ],
        correctIndex: 1,
        difficultyLikert: 5,
        activeIndicators: [
          'bloom_depth',
          'scenario_framing',
          'multi_hop_reasoning',
          'cross_concept_synthesis',
          'negation_edge_cases',
          'perspective_shift',
        ],
        glossaryTerms: [
          {
            term: 'vili',
            definition:
              'Tonjolan mikroskopis dinding usus halus yang memperluas bidang penyerapan nutrisi.',
          },
          {
            term: 'glukosa',
            definition:
              'Monosakarida utama hasil akhir pencernaan karbohidrat yang diserap ke darah.',
          },
        ],
        explanationBullets: [
          'Vili dan mikrovili usus halus berfungsi memaksimalkan luas permukaan penyerapan monomer nutrisi.',
          'Pengurangan 60% luas vili menurunkan laju difusi dan transpor aktif glukosa serta asam amino ke kapiler darah.',
        ],
        userAnswerIndex: null,
        userRating: null,
      },
    ],
    flashcards: [
      {
        id: 'fc-bio-1',
        front: 'Apa hasil akhir pencernaan karbohidrat yang diserap oleh dinding usus halus?',
        back: 'Monosakarida (terutama Glukosa, fruktosa, dan galaktosa), yang kemudian masuk ke kapiler darah.',
        hint: 'Enzim maltase & sukrase bekerja di tahap akhir.',
        difficultyLikert: 2,
        mastery: 'known',
        reviewCount: 2,
      },
      {
        id: 'fc-bio-2',
        front: 'Enzim amilase (ptialin) mengubah amilum menjadi apa?',
        back: 'Maltosa (disakarida) — dimulai sejak makanan dikunyah di rongga mulut.',
        hint: 'Polisakarida -> Disakarida',
        difficultyLikert: 2,
        mastery: 'learning',
        reviewCount: 1,
      },
      {
        id: 'fc-bio-3',
        front: 'Mengapa garam empedu penting sebelum lipase bekerja?',
        back: 'Garam empedu mengemulsikan globula lemak besar menjadi tetesan kecil sehingga memperluas bidang kerja enzim lipase.',
        hint: 'Proses fisik, bukan hidrolisis enzimatik.',
        difficultyLikert: 4,
        mastery: 'new',
        reviewCount: 0,
      },
    ],
    studyGuide: {
      overview:
        'Materi ini merangkum pencernaan mekanis dan kimiawi makromolekul (karbohidrat, protein, dan lemak) beserta ==jalur penyerapannya yang berbeda di vili usus halus==.',
      generatedAt: Date.now(),
      sections: [
        {
          title: 'Jalur Pencernaan Karbohidrat',
          summary:
            'Pecahnya rantai pati panjang menjadi glukosa berlangsung bertahap dari mulut hingga ==brush border usus halus==.',
          keyPoints: [
            'Mulut: ==Enzim amilase saliva mengubah amilum menjadi maltosa== pada pH netral.',
            'Duodenum: Amilase pankreas melanjutkan pemecahan pati tersisa.',
            'Usus Halus: Maltase, sukrase, dan laktase memecah disakarida menjadi ==glukosa untuk diserap ke aliran darah==.',
          ],
          glossary: [
            {
              term: 'karbohidrat',
              definition: 'Sumber energi utama sel yang diserap dalam bentuk monosakarida.',
            },
            {
              term: 'amilase',
              definition: 'Enzim pemecah amilum menjadi maltosa.',
            },
          ],
        },
        {
          title: 'Pencernaan Protein & Lemak',
          summary:
            '==Protein membutuhkan suasana asam lambung untuk pepsin==, sementara ==lemak membutuhkan emulsi empedu sebelum hidrolisis lipase==.',
          keyPoints: [
            'Protein: Pepsin (lambung) + Tripsin/Peptidase (usus halus) menghasilkan ==asam amino==.',
            'Lemak: Garam empedu (emulsi fisik) + Lipase pankreas menghasilkan ==asam lemak & gliserol==.',
            'Jalur angkut: Asam amino & glukosa ke kapiler darah; ==lemak ke pembuluh kil (lakteal)==.',
          ],
          glossary: [
            {
              term: 'Gliserol',
              definition: 'Hasil akhir pencernaan trigliserida bersama asam lemak.',
            },
          ],
        },
      ],
    },
    mindMap: {
      title: 'Alur Pencernaan Enzimatik & Penyerapan Nutrisi',
      rootId: 'mm-mulut',
      generatedAt: Date.now(),
      nodes: [
        {
          id: 'mm-mulut',
          label: '1. Rongga Mulut',
          category: 'Tahap Awal',
          stage: 0,
          summary: 'Pencernaan mekanis (gigi) & kimiawi oleh enzim amilase saliva yang mengubah amilum menjadi maltosa pada pH ~7.',
        },
        {
          id: 'mm-lambung',
          label: '2. Lambung',
          category: 'Asam & Protein',
          stage: 1,
          summary: 'HCl (pH ~2) mengaktifkan pepsinogen menjadi pepsin untuk memecah protein menjadi pepton serta menghentikan amilase.',
        },
        {
          id: 'mm-duodenum',
          label: '3. Usus Dua Belas Jari',
          category: 'Enzim Pankreas & Empedu',
          stage: 2,
          summary: 'Empedu mengemulsikan lemak; amilase, tripsin, dan lipase pankreas bekerja pada suasana basa ringan.',
        },
        {
          id: 'mm-jejunum',
          label: '4. Dinding Usus Halus',
          category: 'Hidrolisis Akhir',
          stage: 3,
          summary: 'Enzim maltase, sukrase, laktase, dan peptidase memecah disakarida & peptida menjadi glukosa dan asam amino.',
        },
        {
          id: 'mm-kapiler',
          label: '5A. Kapiler Vili -> Hati',
          category: 'Jalur Darah',
          stage: 4,
          summary: 'Glukosa dan asam amino diserap ke kapiler darah menuju vena porta hepatika sebagai sumber energi seluler.',
        },
        {
          id: 'mm-lakteal',
          label: '5B. Pembuluh Kil (Lakteal)',
          category: 'Jalur Limfatik',
          stage: 4,
          summary: 'Asam lemak dan gliserol membentuk kilomikron dan diangkut melalui sistem limfatik.',
        },
      ],
      edges: [
        { from: 'mm-mulut', to: 'mm-lambung', label: 'bolus + maltosa' },
        { from: 'mm-lambung', to: 'mm-duodenum', label: 'kimus asam + pepton' },
        { from: 'mm-duodenum', to: 'mm-jejunum', label: 'lemak teremulsi + oligomer' },
        { from: 'mm-jejunum', to: 'mm-kapiler', label: 'glukosa & asam amino' },
        { from: 'mm-jejunum', to: 'mm-lakteal', label: 'asam lemak & gliserol' },
      ],
    },
    mistakes: [],
    weakSpotAnalysis: null,
  },
  {
    id: 'catalog-algo-complexity',
    title: 'Algorithms & Big-O Complexity',
    promptTopic: 'Time and space complexity, binary search, hash tables, recursion trees, and sorting trade-offs.',
    language: 'en',
    level: 2,
    xpPercent: 30,
    masteryStars: 1,
    barCompleted: 10,
    barBaseTarget: 20,
    barRemedialAdded: 0,
    likertLevel: 4,
    enabledIndicators: getDefaultIndicatorsForLikert(4),
    updatedAt: Date.now() - 3600_000,
    materials: [
      {
        id: 'mat-algo-1',
        sourceType: 'catalog',
        title: 'Asymptotic Analysis & Core Data Structures',
        charCount: 840,
        createdAt: Date.now() - 3600_000,
        content: `Big-O notation characterizes the ==asymptotic upper bound of an algorithm's growth rate== as input size $n$ approaches infinity:
$$T(n) = O(f(n))$$
- $O(1)$: ==Constant time lookup== in an array by index or a well-distributed hash table.
- $O(\\log n)$: ==Binary search halves the sorted search space at each step==; balanced BST operations.
- $O(n \\log n)$: Merge Sort (==guaranteed $O(n \\log n)$ time, $O(n)$ auxiliary space==) and Quick Sort (average $O(n \\log n)$, worst-case $O(n^2)$ with bad pivots, $O(\\log n)$ stack space).
- $O(n^2)$: Nested pairwise comparisons such as Bubble Sort or Insertion Sort on reverse-sorted arrays (though Insertion Sort is ==$O(n)$ on nearly sorted data==).`,
      },
    ],
    questions: [
      {
        id: 'q-algo-1',
        question:
          'A team needs to sort a nearly sorted stream of 50,000 sensor timestamps under strict memory constraints where auxiliary O(n) buffer allocation is prohibited. Which algorithm offers the best practical fit?',
        options: [
          'Standard Merge Sort with top-down recursion',
          'Insertion Sort taking advantage of adaptive O(n) behavior',
          'Counting Sort across 64-bit Unix nanosecond integers',
          'Selection Sort to guarantee linear time on sorted inputs',
        ],
        correctIndex: 1,
        difficultyLikert: 4,
        activeIndicators: [
          'bloom_depth',
          'scenario_framing',
          'plausible_distractors',
          'negation_edge_cases',
          'perspective_shift',
        ],
        glossaryTerms: [
          {
            term: 'auxiliary',
            definition: 'Extra temporary memory allocated by an algorithm beyond the input array itself.',
          },
          {
            term: 'adaptive',
            definition: 'A property of sorting algorithms that run faster when the input is already partially ordered.',
          },
        ],
        explanationBullets: [
          'Insertion Sort operates in-place with O(1) auxiliary space and approaches O(n) time when data is nearly sorted.',
          'Standard Merge Sort requires O(n) extra buffer memory, violating the constraint.',
          'Selection Sort always performs O(n^2) comparisons even on nearly sorted inputs.',
        ],
        userAnswerIndex: null,
        userRating: null,
      },
    ],
    flashcards: [
      {
        id: 'fc-algo-1',
        front: 'What is the worst-case time complexity of Merge Sort vs Quick Sort?',
        back: 'Merge Sort is guaranteed O(n log n) in the worst case; Quick Sort degrades to O(n^2) with consistently poor pivot choices.',
        hint: 'Think about partition balance.',
        difficultyLikert: 3,
        mastery: 'new',
        reviewCount: 0,
      },
    ],
    studyGuide: null,
    mindMap: null,
    mistakes: [],
    weakSpotAnalysis: null,
  },
];

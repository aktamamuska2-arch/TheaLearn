import {
  ActivePassiveRewriteConfig,
  EnglishSkillKind,
  LikertLevel,
  ProceduralStepItem,
  QuestionItem,
  RewriteEvaluationResult,
} from '../types';

export type PassiveTenseId =
  | 'simple_present'
  | 'present_continuous'
  | 'simple_past'
  | 'past_continuous'
  | 'present_perfect'
  | 'past_perfect'
  | 'simple_future'
  | 'modal'
  | 'be_going_to'
  | 'future_perfect';

export interface PassiveFormulaEntry {
  id: PassiveTenseId;
  labelId: string;
  labelEn: string;
  activeFormula: string;
  passiveFormula: string;
  singularAux: string;
  pluralAux: string;
  beParticle: '' | 'be' | 'being' | 'been';
  cueHints: string[];
  exampleActive: string;
  examplePassive: string;
}

export const PASSIVE_FORMULA_TABLE: Record<PassiveTenseId, PassiveFormulaEntry> = {
  simple_present: {
    id: 'simple_present',
    labelId: 'Simple Present Passive',
    labelEn: 'Simple Present Passive',
    activeFormula: 'S + V1(s/es) + O',
    passiveFormula: 'S + am / is / are + V3',
    singularAux: 'is',
    pluralAux: 'are',
    beParticle: '',
    cueHints: ['every day', 'usually', 'always', 'often', 'in general', 'generally'],
    exampleActive: 'Farmers grow rice in Indonesia.',
    examplePassive: 'Rice is grown in Indonesia.',
  },
  present_continuous: {
    id: 'present_continuous',
    labelId: 'Present Continuous Passive',
    labelEn: 'Present Continuous Passive',
    activeFormula: 'S + am / is / are + V-ing + O',
    passiveFormula: 'S + am / is / are + being + V3',
    singularAux: 'is being',
    pluralAux: 'are being',
    beParticle: 'being',
    cueHints: ['at the moment', 'right now', 'currently', 'now', 'today'],
    exampleActive: 'Engineers are repairing the bridge right now.',
    examplePassive: 'The bridge is being repaired right now.',
  },
  simple_past: {
    id: 'simple_past',
    labelId: 'Simple Past Passive',
    labelEn: 'Simple Past Passive',
    activeFormula: 'S + V2 + O',
    passiveFormula: 'S + was / were + V3',
    singularAux: 'was',
    pluralAux: 'were',
    beParticle: '',
    cueHints: ['yesterday', 'last year', 'last week', 'ago', 'in 1998', 'in 2020'],
    exampleActive: 'The architect designed the museum in 2015.',
    examplePassive: 'The museum was designed in 2015.',
  },
  past_continuous: {
    id: 'past_continuous',
    labelId: 'Past Continuous Passive',
    labelEn: 'Past Continuous Passive',
    activeFormula: 'S + was / were + V-ing + O',
    passiveFormula: 'S + was / were + being + V3',
    singularAux: 'was being',
    pluralAux: 'were being',
    beParticle: 'being',
    cueHints: ['while', 'at 8 p.m. yesterday', 'when the power went out'],
    exampleActive: 'They were testing the solar panel when we arrived.',
    examplePassive: 'The solar panel was being tested when we arrived.',
  },
  present_perfect: {
    id: 'present_perfect',
    labelId: 'Present Perfect Passive',
    labelEn: 'Present Perfect Passive',
    activeFormula: 'S + has / have + V3 + O',
    passiveFormula: 'S + has / have + been + V3',
    singularAux: 'has been',
    pluralAux: 'have been',
    beParticle: 'been',
    cueHints: ['recently', 'lately', 'since', 'for years', 'already', 'yet', 'so far'],
    exampleActive: 'The ministry has made several important improvements recently.',
    examplePassive: 'Several important improvements have been made recently.',
  },
  past_perfect: {
    id: 'past_perfect',
    labelId: 'Past Perfect Passive',
    labelEn: 'Past Perfect Passive',
    activeFormula: 'S + had + V3 + O',
    passiveFormula: 'S + had + been + V3',
    singularAux: 'had been',
    pluralAux: 'had been',
    beParticle: 'been',
    cueHints: ['before', 'by the time', 'after', 'already ... when'],
    exampleActive: 'Workers had completed the tunnel before the rain started.',
    examplePassive: 'The tunnel had been completed before the rain started.',
  },
  simple_future: {
    id: 'simple_future',
    labelId: 'Simple Future Passive (will)',
    labelEn: 'Simple Future Passive (will)',
    activeFormula: 'S + will + V1 + O',
    passiveFormula: 'S + will + be + V3',
    singularAux: 'will be',
    pluralAux: 'will be',
    beParticle: 'be',
    cueHints: ['tomorrow', 'next week', 'in the future', 'soon', 'by next year'],
    exampleActive: 'The school will announce the results tomorrow.',
    examplePassive: 'The results will be announced tomorrow.',
  },
  modal: {
    id: 'modal',
    labelId: 'Modal Passive (can/must/should/may)',
    labelEn: 'Modal Passive (can/must/should/may)',
    activeFormula: 'S + modal + V1 + O',
    passiveFormula: 'S + modal + be + V3',
    singularAux: 'must be',
    pluralAux: 'must be',
    beParticle: 'be',
    cueHints: ['must', 'should', 'can', 'could', 'may', 'might'],
    exampleActive: 'Students must submit the essay before Friday.',
    examplePassive: 'The essay must be submitted before Friday.',
  },
  be_going_to: {
    id: 'be_going_to',
    labelId: 'Be Going To Passive',
    labelEn: 'Be Going To Passive',
    activeFormula: 'S + am/is/are + going to + V1 + O',
    passiveFormula: 'S + am/is/are + going to be + V3',
    singularAux: 'is going to be',
    pluralAux: 'are going to be',
    beParticle: 'be',
    cueHints: ['next month', 'soon', 'planned to', 'going to'],
    exampleActive: 'The city is going to build a new library.',
    examplePassive: 'A new library is going to be built.',
  },
  future_perfect: {
    id: 'future_perfect',
    labelId: 'Future Perfect Passive',
    labelEn: 'Future Perfect Passive',
    activeFormula: 'S + will + have + V3 + O',
    passiveFormula: 'S + will + have + been + V3',
    singularAux: 'will have been',
    pluralAux: 'will have been',
    beParticle: 'been',
    cueHints: ['by the end of', 'by 2030', 'before next semester'],
    exampleActive: 'The team will have finished the report by Friday.',
    examplePassive: 'The report will have been finished by Friday.',
  },
};

export interface IrregularVerbEntry {
  v1: string;
  v2: string;
  v3: string;
  meaningId: string;
}

export const IRREGULAR_VERBS_LEXICON: IrregularVerbEntry[] = [
  { v1: 'arise', v2: 'arose', v3: 'arisen', meaningId: 'muncul / timbul' },
  { v1: 'bear', v2: 'bore', v3: 'borne', meaningId: 'menanggung / melahirkan' },
  { v1: 'beat', v2: 'beat', v3: 'beaten', meaningId: 'mengalahkan / memukul' },
  { v1: 'become', v2: 'became', v3: 'become', meaningId: 'menjadi' },
  { v1: 'begin', v2: 'began', v3: 'begun', meaningId: 'memulai' },
  { v1: 'bend', v2: 'bent', v3: 'bent', meaningId: 'membengkokkan' },
  { v1: 'bind', v2: 'bound', v3: 'bound', meaningId: 'mengikat' },
  { v1: 'bite', v2: 'bit', v3: 'bitten', meaningId: 'menggigit' },
  { v1: 'blow', v2: 'blew', v3: 'blown', meaningId: 'meniup' },
  { v1: 'break', v2: 'broke', v3: 'broken', meaningId: 'memecahkan / merusak' },
  { v1: 'bring', v2: 'brought', v3: 'brought', meaningId: 'membawa' },
  { v1: 'broadcast', v2: 'broadcast', v3: 'broadcast', meaningId: 'menyiarkan' },
  { v1: 'build', v2: 'built', v3: 'built', meaningId: 'membangun' },
  { v1: 'burn', v2: 'burned', v3: 'burnt', meaningId: 'membakar' },
  { v1: 'buy', v2: 'bought', v3: 'bought', meaningId: 'membeli' },
  { v1: 'catch', v2: 'caught', v3: 'caught', meaningId: 'menangkap' },
  { v1: 'choose', v2: 'chose', v3: 'chosen', meaningId: 'memilih' },
  { v1: 'come', v2: 'came', v3: 'come', meaningId: 'datang' },
  { v1: 'cost', v2: 'cost', v3: 'cost', meaningId: 'berharga / memakan biaya' },
  { v1: 'cut', v2: 'cut', v3: 'cut', meaningId: 'memotong' },
  { v1: 'deal', v2: 'dealt', v3: 'dealt', meaningId: 'menangani / berurusan' },
  { v1: 'dig', v2: 'dug', v3: 'dug', meaningId: 'menggali' },
  { v1: 'do', v2: 'did', v3: 'done', meaningId: 'melakukan' },
  { v1: 'draw', v2: 'drew', v3: 'drawn', meaningId: 'menggambar / menarik' },
  { v1: 'drink', v2: 'drank', v3: 'drunk', meaningId: 'meminum' },
  { v1: 'drive', v2: 'drove', v3: 'driven', meaningId: 'mengendarai / mendorong' },
  { v1: 'eat', v2: 'ate', v3: 'eaten', meaningId: 'memakan' },
  { v1: 'fall', v2: 'fell', v3: 'fallen', meaningId: 'jatuh' },
  { v1: 'feed', v2: 'fed', v3: 'fed', meaningId: 'memberi makan' },
  { v1: 'feel', v2: 'felt', v3: 'felt', meaningId: 'merasakan' },
  { v1: 'fight', v2: 'fought', v3: 'fought', meaningId: 'melawan / bertarung' },
  { v1: 'find', v2: 'found', v3: 'found', meaningId: 'menemukan' },
  { v1: 'fly', v2: 'flew', v3: 'flown', meaningId: 'terbang / menerbangkan' },
  { v1: 'forbid', v2: 'forbade', v3: 'forbidden', meaningId: 'melarang' },
  { v1: 'forget', v2: 'forgot', v3: 'forgotten', meaningId: 'melupakan' },
  { v1: 'forgive', v2: 'forgave', v3: 'forgiven', meaningId: 'memaafkan' },
  { v1: 'freeze', v2: 'froze', v3: 'frozen', meaningId: 'membekukan' },
  { v1: 'get', v2: 'got', v3: 'gotten', meaningId: 'mendapatkan' },
  { v1: 'give', v2: 'gave', v3: 'given', meaningId: 'memberikan' },
  { v1: 'go', v2: 'went', v3: 'gone', meaningId: 'pergi' },
  { v1: 'grow', v2: 'grew', v3: 'grown', meaningId: 'menumbuhkan / tumbuh' },
  { v1: 'hang', v2: 'hung', v3: 'hung', meaningId: 'menggantung' },
  { v1: 'have', v2: 'had', v3: 'had', meaningId: 'memiliki' },
  { v1: 'hear', v2: 'heard', v3: 'heard', meaningId: 'mendengar' },
  { v1: 'hide', v2: 'hid', v3: 'hidden', meaningId: 'menyembunyikan' },
  { v1: 'hit', v2: 'hit', v3: 'hit', meaningId: 'memukul / mengenai' },
  { v1: 'hold', v2: 'held', v3: 'held', meaningId: 'menyelenggarakan / memegang' },
  { v1: 'hurt', v2: 'hurt', v3: 'hurt', meaningId: 'melukai' },
  { v1: 'keep', v2: 'kept', v3: 'kept', meaningId: 'menjaga / menyimpan' },
  { v1: 'know', v2: 'knew', v3: 'known', meaningId: 'mengetahui / mengenal' },
  { v1: 'lay', v2: 'laid', v3: 'laid', meaningId: 'meletakkan' },
  { v1: 'lead', v2: 'led', v3: 'led', meaningId: 'memimpin' },
  { v1: 'leave', v2: 'left', v3: 'left', meaningId: 'meninggalkan' },
  { v1: 'lend', v2: 'lent', v3: 'lent', meaningId: 'meminjamkan' },
  { v1: 'let', v2: 'let', v3: 'let', meaningId: 'membiarkan' },
  { v1: 'lose', v2: 'lost', v3: 'lost', meaningId: 'kehilangan' },
  { v1: 'make', v2: 'made', v3: 'made', meaningId: 'membuat' },
  { v1: 'mean', v2: 'meant', v3: 'meant', meaningId: 'berarti / bermaksud' },
  { v1: 'meet', v2: 'met', v3: 'met', meaningId: 'menemui / memenuhi' },
  { v1: 'overcome', v2: 'overcame', v3: 'overcome', meaningId: 'mengatasi' },
  { v1: 'pay', v2: 'paid', v3: 'paid', meaningId: 'membayar' },
  { v1: 'put', v2: 'put', v3: 'put', meaningId: 'menaruh / meletakkan' },
  { v1: 'read', v2: 'read', v3: 'read', meaningId: 'membaca' },
  { v1: 'rebuild', v2: 'rebuilt', v3: 'rebuilt', meaningId: 'membangun kembali' },
  { v1: 'ride', v2: 'rode', v3: 'ridden', meaningId: 'mengendarai' },
  { v1: 'ring', v2: 'rang', v3: 'rung', meaningId: 'membunyikan / menelepon' },
  { v1: 'rise', v2: 'rose', v3: 'risen', meaningId: 'naik / terbit' },
  { v1: 'run', v2: 'ran', v3: 'run', meaningId: 'menjalankan / berlari' },
  { v1: 'say', v2: 'said', v3: 'said', meaningId: 'mengatakan' },
  { v1: 'see', v2: 'saw', v3: 'seen', meaningId: 'melihat' },
  { v1: 'seek', v2: 'sought', v3: 'sought', meaningId: 'mencari' },
  { v1: 'sell', v2: 'sold', v3: 'sold', meaningId: 'menjual' },
  { v1: 'send', v2: 'sent', v3: 'sent', meaningId: 'mengirimkan' },
  { v1: 'set', v2: 'set', v3: 'set', meaningId: 'mengatur / menetapkan' },
  { v1: 'shake', v2: 'shook', v3: 'shaken', meaningId: 'mengguncang' },
  { v1: 'show', v2: 'showed', v3: 'shown', meaningId: 'menunjukkan' },
  { v1: 'shut', v2: 'shut', v3: 'shut', meaningId: 'menutup' },
  { v1: 'sing', v2: 'sang', v3: 'sung', meaningId: 'menyanyi' },
  { v1: 'sink', v2: 'sank', v3: 'sunk', meaningId: 'menenggelamkan' },
  { v1: 'sit', v2: 'sat', v3: 'sat', meaningId: 'duduk' },
  { v1: 'speak', v2: 'spoke', v3: 'spoken', meaningId: 'berbicara' },
  { v1: 'spend', v2: 'spent', v3: 'spent', meaningId: 'menghabiskan' },
  { v1: 'spread', v2: 'spread', v3: 'spread', meaningId: 'menyebarkan' },
  { v1: 'stand', v2: 'stood', v3: 'stood', meaningId: 'berdiri / menopang' },
  { v1: 'steal', v2: 'stole', v3: 'stolen', meaningId: 'mencuri' },
  { v1: 'stick', v2: 'stuck', v3: 'stuck', meaningId: 'menempelkan' },
  { v1: 'strike', v2: 'struck', v3: 'struck', meaningId: 'menyerang / memukul' },
  { v1: 'swear', v2: 'swore', v3: 'sworn', meaningId: 'bersumpah' },
  { v1: 'sweep', v2: 'swept', v3: 'swept', meaningId: 'menyapu' },
  { v1: 'swim', v2: 'swam', v3: 'swum', meaningId: 'berenang' },
  { v1: 'take', v2: 'took', v3: 'taken', meaningId: 'mengambil' },
  { v1: 'teach', v2: 'taught', v3: 'taught', meaningId: 'mengajar' },
  { v1: 'tear', v2: 'tore', v3: 'torn', meaningId: 'merobek' },
  { v1: 'tell', v2: 'told', v3: 'told', meaningId: 'menceritakan / memberi tahu' },
  { v1: 'think', v2: 'thought', v3: 'thought', meaningId: 'memikirkan' },
  { v1: 'throw', v2: 'threw', v3: 'thrown', meaningId: 'melempar' },
  { v1: 'understand', v2: 'understood', v3: 'understood', meaningId: 'memahami' },
  { v1: 'undergo', v2: 'underwent', v3: 'undergone', meaningId: 'menjalani' },
  { v1: 'undertake', v2: 'undertook', v3: 'undertaken', meaningId: 'melaksanakan' },
  { v1: 'wake', v2: 'woke', v3: 'woken', meaningId: 'membangunkan' },
  { v1: 'wear', v2: 'wore', v3: 'worn', meaningId: 'mengenakan' },
  { v1: 'win', v2: 'won', v3: 'won', meaningId: 'memenangkan' },
  { v1: 'withdraw', v2: 'withdrew', v3: 'withdrawn', meaningId: 'menarik kembali' },
  { v1: 'write', v2: 'wrote', v3: 'written', meaningId: 'menulis' },
];

const VERB_BY_V1 = new Map(IRREGULAR_VERBS_LEXICON.map((v) => [v.v1.toLowerCase(), v]));
const VERB_BY_ANY = new Map<string, IrregularVerbEntry>();
for (const entry of IRREGULAR_VERBS_LEXICON) {
  VERB_BY_ANY.set(entry.v1.toLowerCase(), entry);
  VERB_BY_ANY.set(entry.v2.toLowerCase(), entry);
  VERB_BY_ANY.set(entry.v3.toLowerCase(), entry);
}

export function lookupVerbForms(word: string): IrregularVerbEntry {
  const clean = word.trim().toLowerCase();
  const known = VERB_BY_V1.get(clean) || VERB_BY_ANY.get(clean);
  if (known) return known;

  const regV3 = toRegularPastParticiple(clean);
  return {
    v1: clean,
    v2: regV3,
    v3: regV3,
    meaningId: 'kata kerja reguler (-ed)',
  };
}

export function toRegularPastParticiple(v1: string): string {
  const w = v1.trim().toLowerCase();
  if (!w) return '';
  if (w.endsWith('e')) return `${w}d`;
  if (/[^aeiou]y$/.test(w)) return `${w.slice(0, -1)}ied`;
  if (/^[bcdfghjklmnpqrstvwxyz]+[aeiou][bcdfghjklmnpqrstvz]$/.test(w)) {
    return `${w}${w.slice(-1)}ed`;
  }
  return `${w}ed`;
}

export const CUE_WORD_RULES: Array<{
  pattern: RegExp;
  cueLabel: string;
  tenseId: PassiveTenseId;
  reasonId: string;
}> = [
  {
    pattern: /\b(at the moment|right now|currently|nowadays|today)\b/i,
    cueLabel: 'at the moment / right now / currently',
    tenseId: 'present_continuous',
    reasonId: 'Menunjukkan proses yang sedang berlangsung saat ini -> is/am/are + being + V3.',
  },
  {
    pattern: /\b(recently|lately|so far|already|yet|since\s+\w+|for\s+\d+\s+(?:years|months|days|weeks))\b/i,
    cueLabel: 'recently / lately / since / for',
    tenseId: 'present_perfect',
    reasonId: 'Menunjukkan hasil yang sudah terjadi hingga kini -> has/have + been + V3.',
  },
  {
    pattern: /\b(before\s+.+?\b(?:was|were|started|arrived|introduced|launched|opened)\b|by the time\s+.+?\b(?:was|were|arrived|finished)\b)/i,
    cueLabel: 'before ... (past event) / by the time',
    tenseId: 'past_perfect',
    reasonId: 'Aksi terjadi lebih dulu sebelum peristiwa lampau lain -> had + been + V3.',
  },
  {
    pattern: /\b(while\s+.+?\b(?:was|were)\b|at\s+\d+(?::\d+)?\s*(?:a\.m\.|p\.m\.)\s+yesterday)\b/i,
    cueLabel: 'while / specific past time',
    tenseId: 'past_continuous',
    reasonId: 'Sedang berlangsung di waktu tertentu di masa lampau -> was/were + being + V3.',
  },
  {
    pattern: /\b(yesterday|last\s+(?:year|month|week|night)|(?:\d+|several|two|three)\s+(?:years|months|days|weeks)\s+ago|in\s+(?:19\d\d|20[0-2]\d))\b/i,
    cueLabel: 'yesterday / last ... / ago / past year',
    tenseId: 'simple_past',
    reasonId: 'Menunjukkan waktu lampau yang sudah selesai -> was/were + V3.',
  },
  {
    pattern: /\b(by the end of|by\s+20[3-9]\d|before next\s+\w+)\b/i,
    cueLabel: 'by the end of / by 2030',
    tenseId: 'future_perfect',
    reasonId: 'Sudah akan tuntas sebelum titik waktu di masa depan -> will have + been + V3.',
  },
  {
    pattern: /\b(tomorrow|next\s+(?:week|month|year)|in the future|soon)\b/i,
    cueLabel: 'tomorrow / next ... / in the future',
    tenseId: 'simple_future',
    reasonId: 'Menunjukkan peristiwa masa depan -> will + be + V3.',
  },
  {
    pattern: /\b(every\s+(?:day|week|month|year)|usually|always|often|regularly|generally)\b/i,
    cueLabel: 'every day / usually / always',
    tenseId: 'simple_present',
    reasonId: 'Menunjukkan kebiasaan atau fakta umum -> am/is/are + V3.',
  },
  {
    pattern: /\b(must|should|can|could|may|might|ought to|have to)\b/i,
    cueLabel: 'modal (must / should / can)',
    tenseId: 'modal',
    reasonId: 'Setelah modal selalu diikuti bentuk dasar "be" + V3 -> modal + be + V3.',
  },
];

export const SIGNAL_WORDS_LIST: string[] = [
  'however',
  'on the other hand',
  'nevertheless',
  'nonetheless',
  'although',
  'even though',
  'whereas',
  'in contrast',
  'despite',
  'furthermore',
  'moreover',
  'in addition',
  'therefore',
  'consequently',
  'thus',
  'as a result',
  'in conclusion',
  'to conclude',
  'overall',
  'supporters argue',
  'critics argue',
  'proponents',
  'opponents',
];

export function detectGrammarCuesInText(text: string): {
  matchedCues: string[];
  suggestedTenseId?: PassiveTenseId;
  reasonId?: string;
} {
  const matchedCues: string[] = [];
  let suggestedTenseId: PassiveTenseId | undefined;
  let reasonId: string | undefined;

  for (const rule of CUE_WORD_RULES) {
    const match = text.match(rule.pattern);
    if (match?.[0]) {
      const token = match[0].trim();
      if (!matchedCues.some((c) => c.toLowerCase() === token.toLowerCase())) {
        matchedCues.push(token);
      }
      if (!suggestedTenseId) {
        suggestedTenseId = rule.tenseId;
        reasonId = rule.reasonId;
      }
    }
  }

  return { matchedCues, suggestedTenseId, reasonId };
}

export function detectSignalWordsInText(text: string): string[] {
  const lower = text.toLowerCase();
  return SIGNAL_WORDS_LIST.filter((sw) => {
    const escaped = sw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
  });
}

export interface EnglishScenarioSpec {
  skill?: EnglishSkillKind;
  tenseId?: PassiveTenseId;
  subjectNumber?: 'singular' | 'plural' | 'first_singular';
  baseVerbV1?: string;
  modalWord?: string;
  cueWord?: string;
  isTrapQuestion?: boolean;
  includeProceduralBlocks?: boolean;
}

function buildPassivePhraseFromSpec(params: {
  tenseId: PassiveTenseId;
  subjectNumber: 'singular' | 'plural' | 'first_singular';
  v3: string;
  modalWord?: string;
}): { auxParts: string[]; fullPhrase: string; wrongTenseActive: string; missingBeActive: string; wrongAuxSwapped: string; wrongAgreementActive: string } {
  const { tenseId, subjectNumber, v3, modalWord } = params;
  const isPlural = subjectNumber === 'plural';
  const isFirst = subjectNumber === 'first_singular';

  switch (tenseId) {
    case 'present_continuous': {
      const be1 = isFirst ? 'am' : isPlural ? 'are' : 'is';
      const altBe1 = isPlural ? 'is' : 'are';
      return {
        auxParts: [be1, 'being'],
        fullPhrase: `${be1} being ${v3}`,
        missingBeActive: `${be1} ${v3}`,
        wrongTenseActive: `${be1} ${v3}ing`.replace(/eing$/, 'ing'),
        wrongAuxSwapped: `${be1} been ${v3}`,
        wrongAgreementActive: `${altBe1} being ${v3}`,
      };
    }
    case 'simple_past': {
      const be1 = isPlural ? 'were' : 'was';
      const altBe1 = isPlural ? 'was' : 'were';
      return {
        auxParts: [be1],
        fullPhrase: `${be1} ${v3}`,
        missingBeActive: v3,
        wrongTenseActive: `${isPlural ? 'are' : 'is'} ${v3}`,
        wrongAuxSwapped: `${be1} being ${v3}`,
        wrongAgreementActive: `${altBe1} ${v3}`,
      };
    }
    case 'past_continuous': {
      const be1 = isPlural ? 'were' : 'was';
      const altBe1 = isPlural ? 'was' : 'were';
      return {
        auxParts: [be1, 'being'],
        fullPhrase: `${be1} being ${v3}`,
        missingBeActive: `${be1} ${v3}`,
        wrongTenseActive: `${isPlural ? 'are' : 'is'} being ${v3}`,
        wrongAuxSwapped: `${be1} been ${v3}`,
        wrongAgreementActive: `${altBe1} being ${v3}`,
      };
    }
    case 'present_perfect': {
      const have1 = isPlural || isFirst ? 'have' : 'has';
      const altHave1 = isPlural ? 'has' : 'have';
      return {
        auxParts: [have1, 'been'],
        fullPhrase: `${have1} been ${v3}`,
        missingBeActive: `${have1} ${v3}`,
        wrongTenseActive: `${isPlural ? 'are' : 'is'} ${v3}`,
        wrongAuxSwapped: `${have1} being ${v3}`,
        wrongAgreementActive: `${altHave1} been ${v3}`,
      };
    }
    case 'past_perfect':
      return {
        auxParts: ['had', 'been'],
        fullPhrase: `had been ${v3}`,
        missingBeActive: `had ${v3}`,
        wrongTenseActive: `${isPlural ? 'have' : 'has'} been ${v3}`,
        wrongAuxSwapped: `had being ${v3}`,
        wrongAgreementActive: `was been ${v3}`,
      };
    case 'simple_future':
      return {
        auxParts: ['will', 'be'],
        fullPhrase: `will be ${v3}`,
        missingBeActive: `will ${v3}`,
        wrongTenseActive: `will being ${v3}`,
        wrongAuxSwapped: `will been ${v3}`,
        wrongAgreementActive: `is be ${v3}`,
      };
    case 'modal': {
      const mod = modalWord || 'must';
      return {
        auxParts: [mod, 'be'],
        fullPhrase: `${mod} be ${v3}`,
        missingBeActive: `${mod} ${v3}`,
        wrongTenseActive: `${mod} been ${v3}`,
        wrongAuxSwapped: `${mod} being ${v3}`,
        wrongAgreementActive: `${mod} is ${v3}`,
      };
    }
    case 'be_going_to': {
      const be1 = isFirst ? 'am' : isPlural ? 'are' : 'is';
      const altBe1 = isPlural ? 'is' : 'are';
      return {
        auxParts: [be1, 'going to be'],
        fullPhrase: `${be1} going to be ${v3}`,
        missingBeActive: `${be1} going to ${v3}`,
        wrongTenseActive: `${be1} going to been ${v3}`,
        wrongAuxSwapped: `${be1} going to being ${v3}`,
        wrongAgreementActive: `${altBe1} going to be ${v3}`,
      };
    }
    case 'future_perfect':
      return {
        auxParts: ['will have', 'been'],
        fullPhrase: `will have been ${v3}`,
        missingBeActive: `will have ${v3}`,
        wrongTenseActive: `will been ${v3}`,
        wrongAuxSwapped: `will have being ${v3}`,
        wrongAgreementActive: `will has been ${v3}`,
      };
    case 'simple_present':
    default: {
      const be1 = isFirst ? 'am' : isPlural ? 'are' : 'is';
      const altBe1 = isPlural ? 'is' : 'are';
      return {
        auxParts: [be1],
        fullPhrase: `${be1} ${v3}`,
        missingBeActive: v3,
        wrongTenseActive: `${isPlural ? 'were' : 'was'} ${v3}`,
        wrongAuxSwapped: `${be1} been ${v3}`,
        wrongAgreementActive: `${altBe1} ${v3}`,
      };
    }
  }
}

function buildPassiveProceduralSteps(params: {
  tenseMeta: PassiveFormulaEntry;
  cueWord: string;
  auxParts: string[];
  v3: string;
  v1: string;
}): ProceduralStepItem[] {
  const { tenseMeta, cueWord, auxParts, v3, v1 } = params;
  const allTenses = Object.values(PASSIVE_FORMULA_TABLE);
  const altTenses = allTenses.filter((t) => t.id !== tenseMeta.id).slice(0, 3);
  const tenseOptions = [tenseMeta.labelEn, ...altTenses.map((t) => t.labelEn)];

  const expectedBlocks = [...auxParts, v3];
  const distractorBlocks = ['being', 'been', 'be', v1].filter(
    (b) => b && !expectedBlocks.includes(b)
  );
  const blockBank = Array.from(new Set([...expectedBlocks, ...distractorBlocks.slice(0, 3)]));

  return [
    {
      id: 'pas-step-1',
      stepKind: 'choice',
      prompt: `Langkah 1 (Identify Cue Word): Penanda waktu/konteks apakah yang menjadi kunci pada kalimat soal ini?`,
      hint: `Cari kata keterangan waktu atau modal seperti "recently", "at the moment", "last year", atau "before".`,
      options: [
        cueWord || tenseMeta.cueHints[0],
        'yesterday evening (Simple Past)',
        'next century (Future)',
        'no time cue (Always Active)',
      ].filter((v, i, arr) => arr.indexOf(v) === i),
      correctIndex: 0,
      explanation: `Cue word "${cueWord || tenseMeta.cueHints[0]}" mengarahkan pemilihan tense kalimat.`,
    },
    {
      id: 'pas-step-2',
      stepKind: 'choice',
      prompt: `Langkah 2 (Determine Tense & Voice): Pola tense pasif mana yang paling sesuai?`,
      hint: `Cocokkan cue word dengan tabel rumus Passive Voice.`,
      options: tenseOptions,
      correctIndex: 0,
      explanation: `Rumus yang dipakai adalah ${tenseMeta.labelEn}: ${tenseMeta.passiveFormula}.`,
    },
    {
      id: 'pas-step-3',
      stepKind: 'passive_blocks',
      prompt: `Langkah 3 (Susun Blok Auxiliary + V3): Klik/susun blok kata kerja pasif secara berurutan.`,
      hint: `Rumus target: ${tenseMeta.passiveFormula}`,
      blockBank,
      expectedBlocks,
      explanation: `Susunan tepat adalah [${expectedBlocks.join('] [')}] sesuai rumus ${tenseMeta.passiveFormula}.`,
    },
  ];
}

/**
 * Checks whether an MCQ passive voice question has duplicate or grammatically indistinguishable options.
 */
export function verifyPassiveUniquenessLocally(
  options: string[],
  correctIndex: number
): { isUnique: boolean; reason?: string } {
  const normalized = options.map((o) =>
    o.trim().toLowerCase().replace(/\s+/g, ' ')
  );
  const seen = new Set<string>();
  for (const opt of normalized) {
    if (seen.has(opt)) {
      return { isUnique: false, reason: `Opsi duplikat terdeteksi: "${opt}"` };
    }
    seen.add(opt);
  }
  const key = normalized[correctIndex];
  if (!key) {
    return { isUnique: false, reason: 'Indeks kunci jawaban tidak valid.' };
  }
  return { isUnique: true };
}

/**
 * Checks locally if an "inference" reading question actually matches verbatim wording in the evidence quote.
 */
export function checkInferenceVsExplicitLocally(q: QuestionItem): QuestionItem {
  if (q.readingSkillTag !== 'inference' || !q.readingEvidence?.quote) {
    return q;
  }
  const correctText =
    q.questionType === 'single_choice' || !q.questionType
      ? (q.options[q.correctIndex] || '').toLowerCase()
      : '';
  if (!correctText || correctText.length < 18) return q;

  const stop = new Set(['that', 'this', 'with', 'from', 'they', 'their', 'have', 'been', 'will', 'were', 'which', 'because', 'about']);
  const tokens = correctText
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stop.has(w));
  if (tokens.length < 3) return q;

  const quoteLower = q.readingEvidence.quote.toLowerCase();
  const overlapCount = tokens.filter((t) => quoteLower.includes(t)).length;
  const overlapRatio = overlapCount / tokens.length;

  // If almost every key lexical token appears verbatim in the cited quote, it is explicit, not inference
  if (overlapRatio >= 0.85) {
    return {
      ...q,
      readingSkillTag: 'explicit',
      explanationBullets: [
        ...q.explanationBullets,
        '[Cek Inference vs Explicit] Informasi ini dinyatakan secara langsung di kalimat bukti sehingga diklasifikasikan sebagai Explicit Information.',
      ],
    };
  }
  return q;
}

export function applyDeterministicEnglishSpec(
  question: QuestionItem,
  spec: EnglishScenarioSpec | null | undefined,
  likertLevel: LikertLevel,
  desiredOptionCount: 4 | 5 = 4
): QuestionItem {
  let enriched: QuestionItem = {
    ...question,
    subjectFocus: 'english',
  };

  // Auto-detect grammar cues in stem
  const cueDetection = detectGrammarCuesInText(enriched.question);
  if (cueDetection.matchedCues.length > 0 && (!enriched.cueWords || enriched.cueWords.length === 0)) {
    enriched.cueWords = cueDetection.matchedCues;
  }

  // Auto-detect signal words in reading passage
  if (enriched.readingPassage && enriched.readingPassage.paragraphs.length > 0) {
    const joinedText = enriched.readingPassage.paragraphs.map((p) => p.text).join(' ');
    const detectedSignals = detectSignalWordsInText(joinedText);
    if (detectedSignals.length > 0) {
      enriched.readingPassage = {
        ...enriched.readingPassage,
        signalWords: Array.from(
          new Set([...(enriched.readingPassage.signalWords || []), ...detectedSignals])
        ),
      };
    }
    enriched = checkInferenceVsExplicitLocally(enriched);
  }

  if (!spec) {
    return enriched;
  }

  if (spec.skill && !enriched.englishSkill) {
    enriched.englishSkill = spec.skill;
  }
  if (typeof spec.isTrapQuestion === 'boolean') {
    enriched.isTrapQuestion = spec.isTrapQuestion;
  }
  if (spec.cueWord) {
    enriched.cueWords = Array.from(new Set([spec.cueWord, ...(enriched.cueWords || [])]));
  }

  if (spec.skill === 'passive_voice' && spec.tenseId && PASSIVE_FORMULA_TABLE[spec.tenseId]) {
    const tenseMeta = PASSIVE_FORMULA_TABLE[spec.tenseId];
    const verbInfo = lookupVerbForms(spec.baseVerbV1 || 'make');
    const subjNum = spec.subjectNumber || 'singular';
    const built = buildPassivePhraseFromSpec({
      tenseId: tenseMeta.id,
      subjectNumber: subjNum,
      v3: verbInfo.v3,
      modalWord: spec.modalWord,
    });

    enriched.englishVisual = {
      kind: 'passive_formula_cue',
      tenseId: tenseMeta.id,
      tenseLabel: tenseMeta.labelEn,
      formula: tenseMeta.passiveFormula,
      cueWord: spec.cueWord || enriched.cueWords?.[0] || tenseMeta.cueHints[0],
      explanationId: cueDetection.reasonId || `${tenseMeta.labelEn}: ${tenseMeta.passiveFormula}`,
      isTrapQuestion: Boolean(spec.isTrapQuestion),
      baseVerbV1: verbInfo.v1,
      v2: verbInfo.v2,
      v3: verbInfo.v3,
    };

    // If single_choice and non-trap, verify option key & attach error taxonomy when missing
    if (
      (enriched.questionType === 'single_choice' || !enriched.questionType) &&
      !spec.isTrapQuestion
    ) {
      const currentCorrectText = (enriched.options[enriched.correctIndex] || '').toLowerCase();
      // If AI option already matches V3 + passive auxiliary, preserve AI's wording and add error tags if missing
      const hasV3 = currentCorrectText.includes(verbInfo.v3.toLowerCase());
      if (!hasV3 && enriched.options.length >= 4) {
        const idx = enriched.correctIndex;
        const nextOpts = [...enriched.options];
        nextOpts[idx] = built.fullPhrase;
        const distractors = [
          { text: built.missingBeActive, tag: 'missing_be' },
          { text: built.wrongAuxSwapped, tag: 'confused_being_been_be' },
          { text: built.wrongTenseActive, tag: 'active_wrong_tense' },
          { text: built.wrongAgreementActive, tag: 'subject_verb_agreement' },
        ];
        const nextMisconceptions: Record<number, string> = { ...(enriched.optionMisconceptions || {}) };
        let dCursor = 0;
        for (let i = 0; i < desiredOptionCount; i++) {
          if (i === idx) continue;
          const d = distractors[dCursor % distractors.length];
          dCursor++;
          if (!nextOpts[i] || nextOpts[i].toLowerCase() === built.fullPhrase.toLowerCase()) {
            nextOpts[i] = d.text;
          }
          if (!nextMisconceptions[i]) {
            nextMisconceptions[i] = d.tag;
          }
        }
        enriched.options = nextOpts.slice(0, desiredOptionCount);
        enriched.optionMisconceptions = nextMisconceptions;
      }

      if (
        (!enriched.proceduralSteps || enriched.proceduralSteps.length === 0) &&
        (likertLevel >= 3 || spec.includeProceduralBlocks)
      ) {
        enriched.proceduralSteps = buildPassiveProceduralSteps({
          tenseMeta,
          cueWord: spec.cueWord || enriched.cueWords?.[0] || tenseMeta.cueHints[0],
          auxParts: built.auxParts,
          v3: verbInfo.v3,
          v1: verbInfo.v1,
        });
      }
    }
  }

  return enriched;
}

const PRONOUN_CASE_MAP: Array<[RegExp, RegExp, string]> = [
  [/\bthey\b/i, /\bby\s+them\b/i, 'they ↔ them'],
  [/\bwe\b/i, /\bby\s+us\b/i, 'we ↔ us'],
  [/\bhe\b/i, /\bby\s+him\b/i, 'he ↔ him'],
  [/\bshe\b/i, /\bby\s+her\b/i, 'she ↔ her'],
  [/\bi\b/, /\bby\s+me\b/i, 'I ↔ me'],
];

function normalizeEnglishSentence(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[“”"']/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '')
    .trim();
}

function stripTrailingByAgent(normalized: string): string {
  return normalized
    .replace(/\s+by\s+[a-z0-9\s'-]+$/i, '')
    .trim();
}

function stripMiddleOrTrailingByAgent(normalized: string): string {
  // Remove "by <agent>" either at end or right before common trailing time expressions
  return normalized
    .replace(
      /\s+by\s+(?:me|him|her|us|them|someone|somebody|people|the\s+\w+|\w+)(?=\s+(?:yesterday|today|tomorrow|recently|lately|last\s+\w+|next\s+\w+|every\s+\w+|in\s+\d{4}|at\s+\d+|before\s+|since\s+)|$)/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function detectSentenceAuxProfile(normalized: string): {
  isPassivePattern: boolean;
  tenseHint: string;
} {
  if (/\bwill\s+have\s+been\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'future_perfect' };
  }
  if (/\b(?:has|have)\s+been\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'present_perfect' };
  }
  if (/\bhad\s+been\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'past_perfect' };
  }
  if (/\b(?:am|is|are)\s+being\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'present_continuous' };
  }
  if (/\b(?:was|were)\s+being\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'past_continuous' };
  }
  if (/\b(?:will|can|could|must|should|may|might)\s+be\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'modal_or_future' };
  }
  if (/\b(?:was|were)\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'simple_past' };
  }
  if (/\b(?:am|is|are)\s+\w+/i.test(normalized)) {
    return { isPassivePattern: true, tenseHint: 'simple_present' };
  }
  return { isPassivePattern: false, tenseHint: 'active' };
}

/**
 * Deterministic Normalizer + Structural Grader for Active <-> Passive Rewrites.
 * Checks tense preservation, auxiliary + V3 validity, object<->subject & pronoun swap, and optional by+agent.
 */
export function evaluateActivePassiveRewrite(
  userInput: string,
  config: ActivePassiveRewriteConfig
): RewriteEvaluationResult {
  const userNorm = normalizeEnglishSentence(userInput);
  if (!userNorm) {
    return {
      scorePercent: 0,
      isCorrect: false,
      passedTense: false,
      passedVoiceV3: false,
      passedObjectSubjectSwap: false,
      passedByAgent: false,
      feedback: 'Jawaban belum diisi.',
      errorTag: 'missing_be',
      gradedBy: 'deterministic',
    };
  }

  const candidates = [config.expectedAnswer, ...(config.acceptedVariants || [])]
    .map(normalizeEnglishSentence)
    .filter(Boolean);

  const allowOptionalBy = config.allowOptionalByAgent !== false;
  const userHasByClause = /\bby\s+\w+/i.test(userNorm);

  // 1. Direct normalized match (allow omitting "by <agent>" ONLY when the user did not write a "by ..." phrase)
  for (const cand of candidates) {
    const exactMatch = userNorm === cand;
    const omittedAgentMatch =
      allowOptionalBy &&
      !userHasByClause &&
      (userNorm === stripTrailingByAgent(cand) ||
        userNorm === stripMiddleOrTrailingByAgent(cand));

    if (exactMatch || omittedAgentMatch) {
      return {
        scorePercent: 100,
        isCorrect: true,
        passedTense: true,
        passedVoiceV3: true,
        passedObjectSubjectSwap: true,
        passedByAgent: true,
        feedback: exactMatch
          ? 'Tepat! Struktur tense, auxiliary pasif + V3, pertukaran subjek-objek, dan pelengkap sesuai aturan.'
          : 'Benar! Bentuk pasif tanpa "by + pelaku" tetap valid secara gramatikal.',
        gradedBy: 'deterministic',
      };
    }
  }

  // 2. Structural rule diagnostics
  const expectedNorm = candidates[0] || '';
  const sourceNorm = normalizeEnglishSentence(config.sourceSentence);
  const expectedProfile = detectSentenceAuxProfile(expectedNorm);
  const userProfile = detectSentenceAuxProfile(userNorm);

  let passedTense = true;
  let passedVoiceV3 = true;
  let passedObjectSubjectSwap = true;
  let passedByAgent = true;
  let errorTag: string | undefined;
  const issues: string[] = [];

  if (config.direction === 'active_to_passive') {
    if (!userProfile.isPassivePattern) {
      passedVoiceV3 = false;
      errorTag = 'missing_be';
      issues.push('Bentuk pasif belum memiliki pasangan "to be / been / being + V3".');
    } else if (expectedProfile.tenseHint !== userProfile.tenseHint) {
      if (
        (expectedProfile.tenseHint.includes('continuous') && userProfile.tenseHint.includes('perfect')) ||
        (expectedProfile.tenseHint.includes('perfect') && userProfile.tenseHint.includes('continuous'))
      ) {
        errorTag = 'confused_being_been_be';
      } else {
        errorTag = 'wrong_tense';
      }
      passedTense = false;
      issues.push(`Tense harus dipertahankan (${config.targetTense}).`);
    }

    // Check pronoun case swap (e.g. source "They" -> passive "by them")
    for (const [subjRegex, objRegex, label] of PRONOUN_CASE_MAP) {
      if (
        subjRegex.test(sourceNorm) &&
        /\bby\b/.test(userNorm) &&
        !objRegex.test(userNorm) &&
        subjRegex.test(userNorm.split(/\bby\b/)[1] || '')
      ) {
        passedObjectSubjectSwap = false;
        passedByAgent = false;
        errorTag = errorTag || 'pronoun_case_error';
        issues.push(`Periksa perubahan pronomina setelah "by" (${label}).`);
      }
    }
  } else {
    // passive_to_active
    if (userProfile.isPassivePattern && expectedProfile.tenseHint === 'active') {
      passedVoiceV3 = false;
      errorTag = 'trap_active_voice';
      issues.push('Kalimat target harus berbentuk AKTIF (subjek menjadi pelaku), bukan pasif.');
    }
  }

  // Token overlap with expected sentence (excluding stop words)
  const expectedTokens = expectedNoStopWords(
    expectedNoAgentOrFull(expectedNorm, allowOptionalBy && !userHasByClause)
  );
  const userTokens = expectedNoStopWords(
    expectedNoAgentOrFull(userNorm, allowOptionalBy && !userHasByClause)
  );
  const hitCount = expectedTokens.filter((t) => userTokens.includes(t)).length;
  const tokenCoverage = expectedTokens.length > 0 ? hitCount / expectedTokens.length : 0;

  // Detect wrong V3 when verb stem overlaps partially or auxiliary matches but verb fails
  if (passedTense && passedVoiceV3 && tokenCoverage < 0.75) {
    passedVoiceV3 = false;
    errorTag = errorTag || 'wrong_v3';
    issues.push(`Pastikan kata kerja utama berbentuk V3/kata kerja tepat sesuai "${config.expectedAnswer}".`);
  }

  // Detect object-subject position check: first 2 tokens of expected sentence should match start of user answer
  const expectedHead = stripTrailingByAgent(expectedNorm).split(' ').slice(0, 2).join(' ');
  const userHead = stripTrailingByAgent(userNorm).split(' ').slice(0, 2).join(' ');
  if (expectedHead && !userHead.startsWith(expectedHead)) {
    passedObjectSubjectSwap = false;
    errorTag = errorTag || 'pronoun_case_error';
    issues.push('Periksa urutan pertukaran Objek menjadi Subjek di awal kalimat.');
  }

  const checksPassed = [passedTense, passedVoiceV3, passedObjectSubjectSwap, passedByAgent].filter(Boolean).length;
  const scorePercent = Math.round((checksPassed / 4) * 100);
  const isCorrect =
    passedTense &&
    passedVoiceV3 &&
    passedObjectSubjectSwap &&
    passedByAgent &&
    tokenCoverage >= 0.85;

  return {
    scorePercent,
    isCorrect,
    passedTense,
    passedVoiceV3,
    passedObjectSubjectSwap,
    passedByAgent,
    feedback: isCorrect
      ? 'Jawaban memenuhi aturan tata bahasa aktif ↔ pasif.'
      : issues.join(' ') || `Bandingkan struktur dengan jawaban acuan: "${config.expectedAnswer}".`,
    errorTag: isCorrect ? undefined : errorTag || 'wrong_tense',
    gradedBy: 'deterministic',
  };
}

function expectedNoAgentOrFull(s: string, stripAgent: boolean): string {
  return stripAgent ? stripTrailingByAgent(s) : s;
}

function expectedNoStopWords(s: string): string[] {
  const stop = new Set(['a', 'an', 'the', 'by']);
  return s
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0 && !stop.has(w));
}

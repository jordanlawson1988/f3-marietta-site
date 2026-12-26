/**
 * Tokens for the knowledge index. The same function runs over documents and
 * questions, so a word always stems the same way on both sides.
 */

const STOPWORDS = new Set(
  (
    'a about above after again all also am an and any are as at be been before being below between both but by ' +
    'can could did do does doing done down during each few for from further get gets got had has have having he ' +
    'her here hers him his how i if in into is it its itself just know let like me more most my myself need no ' +
    'nor not now of off on once one only or other our ours out over own please really same she should so some ' +
    'such tell than that the their them then there these they thing this those through to too under until up us ' +
    'very want was we were what whats when where which while who whom whos why will with would you your yours ' +
    'im ive id ill dont doesnt isnt arent cant wont'
  ).split(' '),
);

/**
 * "HIM" (High Impact Man) in capitals is an F3 word; "him" is a filler word
 * and a stopword. Without this the term could not be found by its own name:
 * "What is a HIM?" searched for nothing.
 */
const HIM_TOKEN = 'f3him';

/** Strips accents, folds smart quotes and drops apostrophes so "Q’d" and "Q'd" both read "qd". */
function normalize(text: string): string {
  return text
    .replace(/\bHIMs?\b/g, HIM_TOKEN)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’‛′`']/g, '');
}

/** Light suffix folding: enough for plurals and -ing/-ed, without a stemmer's surprises. */
export function stem(word: string): string {
  if (/^\d+s$/.test(word)) return word.slice(0, -1);
  if (/^\d+$/.test(word) || word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) {
    const base = word.slice(0, -3);
    return /(.)\1$/.test(base) ? base.slice(0, -1) : base;
  }
  if (word.endsWith('ed') && word.length > 4) {
    const base = word.slice(0, -2);
    return /(.)\1$/.test(base) ? base.slice(0, -1) : base;
  }
  if (/(sses|xes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) return word.slice(0, -1);
  return word;
}

/**
 * A looser key for "is this question exactly that title": stopwords removed,
 * but every other word kept, so "T-Merkin" reads "t merkin", not "merkin".
 */
export function exactKey(text: string): string {
  return normalize(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stem)
    .join(' ');
}

export function tokenize(text: string): string[] {
  const words = normalize(text).split(/[^a-z0-9]+/);
  const out: string[] = [];
  for (const word of words) {
    if (!word || STOPWORDS.has(word)) continue;
    const s = stem(word);
    // "11s" stems to "11"; single letters other than an F3 "q" carry no meaning.
    if (s.length === 1 && s !== 'q') continue;
    out.push(s);
  }
  return out;
}

/**
 * Everyday words and the F3 terms for them. Keys and values are matched
 * after tokenizing, so plurals and -ing forms are covered.
 */
const SYNONYMS: Record<string, string[]> = {
  pushup: ['merkin'],
  push: ['merkin'],
  situp: ['big boy', 'situp'],
  squat: ['squat', 'air squat'],
  leader: ['q', 'nantan'],
  lead: ['q'],
  instructor: ['q'],
  charge: ['nantan', 'q'],
  newbie: ['fng'],
  beginner: ['fng', 'first workout'],
  first: ['fng'],
  new: ['fng'],
  newcomer: ['fng'],
  location: ['ao'],
  place: ['ao'],
  where: ['ao', 'workout'],
  park: ['ao'],
  meet: ['workout'],
  people: ['pax'],
  guys: ['pax'],
  men: ['pax', 'him'],
  participant: ['pax'],
  recap: ['backblast'],
  report: ['backblast'],
  writeup: ['backblast'],
  coffee: ['coffeeteria'],
  breakfast: ['coffeeteria'],
  free: ['cost'],
  cost: ['free', 'cost'],
  price: ['free', 'cost'],
  pay: ['free', 'cost'],
  fee: ['free', 'cost'],
  money: ['free', 'cost'],
  wear: ['gear', 'wear'],
  bring: ['gear', 'bring'],
  equipment: ['gear', 'coupon'],
  weight: ['coupon'],
  block: ['coupon'],
  cinderblock: ['coupon'],
  women: ['women'],
  woman: ['women'],
  wife: ['women'],
  pray: ['prayer', 'third f', 'faith'],
  prayer: ['third f', 'faith'],
  god: ['faith', 'third f'],
  church: ['faith', 'religious'],
  religion: ['religious', 'faith'],
  hurt: ['injury'],
  knee: ['injury'],
  back: ['injury'],
  shoulder: ['injury'],
  injured: ['injury'],
  pain: ['injury'],
  rain: ['raining', 'weather'],
  weather: ['raining', 'cold'],
  cold: ['cold', 'weather'],
  late: ['late'],
  early: ['early', 'gloom'],
  dark: ['gloom'],
  morning: ['gloom'],
  time: ['schedule'],
  schedule: ['workout'],
  sat: ['saturday'],
  sun: ['sunday'],
  mon: ['monday'],
  tue: ['tuesday'],
  tues: ['tuesday'],
  wed: ['wednesday'],
  thu: ['thursday'],
  thur: ['thursday'],
  thurs: ['thursday'],
  fri: ['friday'],
};

/** Expansion terms count at this fraction of a word the person typed. */
const SYNONYM_WEIGHT = 0.5;

export interface QueryTerm {
  term: string;
  weight: number;
}

/** The question's own tokens (weight 1) plus F3 expansions (lower weight), deduplicated. */
export function expandQuery(query: string): QueryTerm[] {
  // Expansions are looked up on the raw words, before stopwords drop
  // question words like "where" that still say what is being asked.
  const rawWords = normalize(query).split(/[^a-z0-9]+/).filter(Boolean).map(stem);
  const terms = new Map<string, number>();
  for (const token of tokenize(query)) terms.set(token, 1);
  // "what is a him", typed in lowercase: nothing else in the question, so it
  // is the term he means.
  if (terms.size === 0 && rawWords.includes('him')) terms.set(HIM_TOKEN, 1);
  for (const word of rawWords) {
    for (const phrase of SYNONYMS[word] ?? []) {
      for (const token of tokenize(phrase)) {
        if (!terms.has(token)) terms.set(token, SYNONYM_WEIGHT);
      }
    }
  }
  return [...terms].map(([term, weight]) => ({ term, weight }));
}

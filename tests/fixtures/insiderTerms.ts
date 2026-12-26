/**
 * F3 words a man who has never been to a workout cannot know. One list, read
 * by the content tests and by the live search eval (which counts how many of
 * them an answer leans on).
 *
 * A term is fine where it is the subject ("What is an FNG?") or where the
 * sentence teaches it ("the man leading that day is called the Q").
 */
import { splitPageLinks } from '../../src/lib/faq/pageLinks';

export const INSIDER_TERMS: ReadonlyArray<readonly [name: string, pattern: RegExp]> = [
  ['post', /\b(?:posts?|posted|posting)\b/i],
  ['AO', /\bAOs?\b/],
  ['PAX', /\bPAX\b/],
  ['Q', /\b(?:Site |V)?Q(?:s|'d|'ing|ing)?\b/],
  ['FNG', /\bFNGs?\b/],
  ['COT', /\bCOTs?\b/],
  ['BOM', /\bBOM\b/],
  ['HIM', /\bHIMs?\b/],
  ['EH', /\bEH\b/],
  ['HC', /\bHC\b/],
  ['Gloom', /\bgloom\b/i],
  ['the Six', /\bthe six\b/i],
  ['fartsack', /fartsack/i],
  ['beatdown', /\bbeatdowns?\b/i],
  ['merkin', /\bmerkins?\b/i],
  ['coupon', /\bcoupons?\b/i],
  ['Nantan', /\bnantan\b/i],
  ['Convergence', /\bconvergences?\b/i],
  ['Coffeeteria', /coffeeteria/i],
  ['mumblechatter', /mumble ?chatter/i],
  ['the Thang', /\bthe thang\b/i],
  ['fall in', /\bfall(?:s|ing)? in\b/i],
  ['bolt', /\bbolt\b/i],
  ['2.0', /\b2\.0s?\b/],
  ['Preblast', /\bpreblasts?\b/i],
  ['Backblast', /\bbackblasts?\b/i],
  ['shovel flag', /\bshovel flags?\b/i],
  ['Name-o-rama', /\bname-?[ao]-?rama\b/i],
  ['muster', /\bmuster\b/i],
  ['Red Pill', /\bred pill\b/i],
  ['Sad Clown', /\bsad clowns?\b/i],
];

/** The names of the insider terms a text uses, each once. */
export function insiderTermsIn(text: string): string[] {
  return INSIDER_TERMS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

/** Words that mark a sentence as explaining the term it uses. */
const TEACHES = /\b(?:called|call|short for|stands for|known as|means|name for|word for)\b/i;

/**
 * The insider terms a text uses without teaching them. `subject` is what the
 * reader asked about (a question, or an entry's title and aliases): a term
 * named there is his word, not ours.
 */
export function untaughtInsiderTerms(text: string, subject = ''): string[] {
  // "the Backblasts page" is the name of a page in the menu, not a term.
  const prose = splitPageLinks(text)
    .filter((part): part is string => typeof part === 'string')
    .join(' ');
  const sentences = prose.split(/(?<=[.!?])\s+/);
  return INSIDER_TERMS.filter(([, pattern]) => {
    if (pattern.test(subject)) return false;
    return sentences.some((s) => pattern.test(s) && !TEACHES.test(s) && !glossedInPlace(s, pattern));
  }).map(([name]) => name);
}

/**
 * "the Q (the man leading)", "Friendly New Guy (FNG)", "the Six, the last man
 * in the group": the term is explained right where it stands.
 */
function glossedInPlace(sentence: string, pattern: RegExp): boolean {
  const term = pattern.source;
  const flags = pattern.flags;
  return (
    new RegExp(`${term}\\s*\\(`, flags).test(sentence) ||
    new RegExp(`\\(\\s*(?:the |an? )?${term}\\s*[),]`, flags).test(sentence) ||
    new RegExp(`${term},\\s+(?:the|our|a|an|or|which|where|F3)\\b`, flags).test(sentence)
  );
}

/**
 * The narrower list held against the pages on the first-timer path
 * (tests/siteSimplify.test.ts reads page source, where FNG and Q are taught
 * in JSX the sentence rule above cannot follow).
 */
export const FIRST_TIMER_PAGE_INSIDER = /\bmuster\b|posts of assembly|\bthe gloom\b|\bfall in\b|first whistle|the thang/i;
export const FIRST_TIMER_PAGE_INSIDER_CAPS = /\bHIM\b|\bAOs?\b|\bPAX\b|\bFNGs\b/;

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Where a knowledge search result comes from, and what the AI answer was
 * based on. Declared once: the search index, the API routes, the home-page
 * search and the AMA widget all read these. Client-safe (no imports).
 */

export const SEARCH_SOURCE_KINDS = ['lexicon', 'exicon', 'faq', 'guide', 'page', 'workout', 'backblast'] as const;
export type SearchSourceKind = (typeof SEARCH_SOURCE_KINDS)[number];

/** Badge text on a result. */
export const SEARCH_SOURCE_LABELS: Record<SearchSourceKind, string> = {
  lexicon: 'Lexicon',
  exicon: 'Exicon',
  faq: 'FAQ',
  guide: 'Guide',
  page: 'Page',
  workout: 'Workout',
  backblast: 'Backblast',
};

/**
 * What an answer rests on.
 * - `knowledge`: the F3 Marietta knowledge base (cited results).
 * - `general`: the knowledge base had nothing on it; Claude answered from
 *   general F3 knowledge.
 * - `off_topic`: not an F3 question; the answer redirects.
 */
export const ANSWER_BASES = ['knowledge', 'general', 'off_topic'] as const;
export type AnswerBasis = (typeof ANSWER_BASES)[number];

/** Longest question the search accepts, in characters. */
export const MAX_SEARCH_QUERY_LENGTH = 200;

/** Starter questions under the home-page search box. */
export const SEARCH_EXAMPLES = [
  'What should I bring to my first workout?',
  'Is there a workout on Saturday?',
  'What is a Merkin?',
  "I'm out of shape. Can I still come?",
] as const;

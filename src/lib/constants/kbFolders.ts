/**
 * Which knowledge-base folders under data/content feed which index. Declared
 * once: the glossary sync (scripts/syncGlossary.ts) and the knowledge search
 * (src/lib/search/staticCorpus.ts) both read these, and a test checks that
 * every folder with content is in exactly one list.
 */

/** Merged into f3Glossary.ts as Lexicon entries. */
export const GLOSSARY_LEXICON_FOLDERS = ['lexicon', 'leadership', 'Misc', 'q-guides'] as const;

/** Merged into f3Glossary.ts as Exicon entries. */
export const GLOSSARY_EXICON_FOLDERS = ['exicon', 'workouts'] as const;

/** Not glossary terms: indexed straight from the markdown by the knowledge search. */
export const SEARCH_ONLY_FOLDERS = {
  faq: 'faq',
  gear: 'guide',
  'famous-beatdowns': 'guide',
} as const;

/** Folders that hold only a README describing the format, so far. */
export const PLACEHOLDER_FOLDERS = ['culture', 'events', 'regions', 'stories'] as const;

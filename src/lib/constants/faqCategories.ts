/**
 * The groups the FAQ page lists its questions under, in the order a man new
 * to F3 gets to them. An entry names its group in the `category` line of its
 * file in data/content/faq (held by tests/faqContent.test.ts).
 */
export const FAQ_CATEGORIES = [
  "Before you come",
  "At the workout",
  "About F3",
  "Getting more involved",
  "Words you'll hear",
] as const;

export type FaqCategory = (typeof FAQ_CATEGORIES)[number];

/** The group of term definitions. It comes last and links to the full F3 Terms page. */
export const FAQ_TERMS_CATEGORY: FaqCategory = "Words you'll hear";

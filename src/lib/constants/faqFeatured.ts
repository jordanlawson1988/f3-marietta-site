/**
 * The questions the FAQ page opens on: what a man asks before his first
 * workout, in the order he asks it. The other entries stay in the knowledge
 * base, where the page's search and the home-page search both find them.
 *
 * Each slug is a file in data/content/faq (held by tests/siteSimplify.test.ts).
 */
export const FEATURED_FAQ_SLUGS = [
  "what-happens-at-my-first-workout",
  "do-i-need-to-sign-up",
  "how-much-does-it-cost",
  "im-out-of-shape-should-i-wait",
  "what-if-i-cant-keep-up",
  "do-i-need-to-bring-anything",
  "what-should-i-wear",
  "how-long-is-a-workout",
  "why-is-it-so-early",
  "what-if-its-raining",
  "how-old-do-i-have-to-be",
  "is-it-a-religious-group",
] as const;

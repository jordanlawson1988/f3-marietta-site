/**
 * Site-wide hero photo slots.
 *
 * Each hero surface owns one slot number, which indexes into the ranked
 * list from getHeroPhotos (biggest PAX group first). Keeping the map in one
 * place guarantees two pages never share a photo by accident and that the
 * assignment is stable across builds instead of shuffling per request.
 *
 * Order is the visual pecking order: the home hero shows the single biggest
 * group of the quarter, then the home closing block, then the page headers
 * roughly in the order a new visitor reaches them.
 */
export const HERO_SLOTS = {
  home: 0,
  impact: 1,
  about: 2,
  workouts: 3,
  newHere: 4,
  faq: 5,
  contact: 6,
  glossary: 7,
} as const;

export type HeroSlot = keyof typeof HERO_SLOTS;

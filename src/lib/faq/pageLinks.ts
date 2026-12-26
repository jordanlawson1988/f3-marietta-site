import { flattenNav, NAV_ITEMS } from "@/lib/constants/navigation";

export type PageLink = { text: string; href: string };

/**
 * FAQ answers are plain text: the search returns them word for word and the
 * AI features read them. They name pages the way the menu does ("the Workouts
 * page"), and this turns each of those names into a link where the answer is
 * shown. The names come from the menu, so a renamed page cannot leave a dead
 * mention behind without tests/faqContent.test.ts failing.
 */
const PAGES = flattenNav(NAV_ITEMS)
  .map((link) => ({ name: link.name, href: link.href }))
  // Longest first, so "F3 Terms page" is not read as some shorter name.
  .sort((a, b) => b.name.length - a.name.length);

const PAGE_MENTION = new RegExp(
  `\\b(${PAGES.map((p) => p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}) page\\b`,
  "g",
);

/** The text cut into plain stretches and page links, in order. */
export function splitPageLinks(text: string): Array<string | PageLink> {
  const parts: Array<string | PageLink> = [];
  let last = 0;
  for (const match of text.matchAll(PAGE_MENTION)) {
    const page = PAGES.find((p) => p.name === match[1]);
    if (!page) continue;
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push({ text: match[0], href: page.href });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

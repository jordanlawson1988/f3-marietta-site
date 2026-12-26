import { FAQ_CATEGORIES } from "@/lib/constants/faqCategories";
import type { FAQEntry, FaqGroup } from "@/lib/faq/types";

/**
 * The full list as the page shows it: the groups in FAQ_CATEGORIES order, and
 * inside each the questions the page opens on first (in that order), then the
 * rest by name. An entry filed under a group this list does not know (one
 * added in the admin editor, say) still shows, after the known groups.
 */
export function groupFaqEntries(entries: FAQEntry[], featured: readonly string[]): FaqGroup[] {
  const known = FAQ_CATEGORIES as readonly string[];
  const strays = [...new Set(entries.map((e) => e.category).filter((c) => !known.includes(c)))].sort((a, b) =>
    a.localeCompare(b),
  );
  const rank = (slug: string) => {
    const i = featured.indexOf(slug);
    return i < 0 ? featured.length : i;
  };

  return [...known, ...strays]
    .map((category) => ({
      category,
      entries: entries
        .filter((e) => e.category === category)
        .sort((a, b) => rank(a.slug) - rank(b.slug) || a.question.localeCompare(b.question)),
    }))
    .filter((group) => group.entries.length > 0);
}

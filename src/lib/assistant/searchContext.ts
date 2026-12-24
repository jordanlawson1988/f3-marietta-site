import { SEARCH_SOURCE_LABELS } from '@/lib/constants/searchSources';
import type { KnowledgeSearchResult } from '@/lib/search/searchKnowledge';
import type { RelatedEntry, RelatedPage } from '@/types/assistant';

/** Results the widget's answer is grounded in, and how much of each it sees. */
const CONTEXT_RESULTS = 6;
const CONTEXT_CHARS = 1_000;
/** A glossary chip only when the term is among this many top results. */
const ENTRY_RANK_LIMIT = 4;

/**
 * The query-specific context for the AMA widget: the top knowledge-search
 * results (glossary, FAQ, guides, the live schedule, recent backblasts) and
 * today's date, so "tomorrow" and "Saturday" resolve and schedule answers
 * come from the schedule rather than the model's guess.
 */
export function knowledgeContext({ hits, docFor }: KnowledgeSearchResult, now = new Date()): string {
  const today = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  });
  const lines = [
    `Today is ${today} (Eastern time). Only state AO days, times and places that appear below; otherwise point to /workouts.`,
  ];
  for (const hit of hits.slice(0, CONTEXT_RESULTS)) {
    const doc = docFor(hit.id);
    if (!doc) continue;
    const text = doc.text.length > CONTEXT_CHARS ? `${doc.text.slice(0, CONTEXT_CHARS)}…` : doc.text;
    lines.push(`[${SEARCH_SOURCE_LABELS[doc.kind]}] ${doc.title}${doc.url ? ` (${doc.url})` : ''}\n${text}`);
  }
  return lines.join('\n\n');
}

/** Glossary terms that rank near the top, as the widget's term chips. */
export function relatedEntriesFrom(result: KnowledgeSearchResult): RelatedEntry[] {
  return result.hits
    .slice(0, ENTRY_RANK_LIMIT)
    .filter((h) => h.kind === 'lexicon' || h.kind === 'exicon')
    .map((h) => ({
      type: SEARCH_SOURCE_LABELS[h.kind],
      term: h.title,
      slug: h.id.slice(h.id.indexOf(':') + 1),
      url: h.url ?? '/glossary',
    }));
}

/** Other results with a page (FAQ, pages, workouts, backblasts) as related links. */
export function relatedPagesFrom(result: KnowledgeSearchResult): RelatedPage[] {
  const pages: RelatedPage[] = [];
  for (const h of result.hits) {
    if (h.kind === 'lexicon' || h.kind === 'exicon' || !h.url) continue;
    if (pages.some((p) => p.url === h.url)) continue;
    pages.push({ title: h.title, url: h.url });
    if (pages.length === 3) break;
  }
  return pages;
}

import type { SearchSourceKind } from '@/lib/constants/searchSources';

/** One searchable item: a glossary term, an FAQ, a guide section, a page, a workout, a backblast. */
export interface SearchDoc {
  /** Stable and unique across the index, e.g. "exicon:merkin", "faq:what-should-i-wear". */
  id: string;
  kind: SearchSourceKind;
  title: string;
  /** Plain text. Markdown is stripped before indexing. */
  text: string;
  /** Site link for the result, when the item has a page. */
  url?: string;
  /** Aliases, tags and keywords: weighted between the title and the body. */
  keywords?: string[];
  /** YYYY-MM-DD, for dated items (backblasts): "most recent" questions sort on it. */
  date?: string;
}

/** A ranked result, safe to send to the browser. */
export interface SearchHit {
  id: string;
  kind: SearchSourceKind;
  title: string;
  snippet: string;
  url?: string;
  score: number;
  /** The question is exactly this item's title ("What is a Merkin?" -> Merkin). */
  exact?: true;
}

/** GET /api/search. */
export interface SearchResponse {
  query: string;
  hits: SearchHit[];
}

/** POST /api/search/answer. `model` is null when the knowledge base answered directly. */
export interface SearchAnswerResponse {
  answer: string;
  basis: import('@/lib/constants/searchSources').AnswerBasis;
  sources: SearchHit[];
  model: string | null;
}

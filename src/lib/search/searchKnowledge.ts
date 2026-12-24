import { buildIndex, getIndexedDoc, searchIndex, type SearchIndex } from '@/lib/search/bm25';
import { getLiveDocs } from '@/lib/search/liveCorpus';
import { getStaticDocs } from '@/lib/search/staticCorpus';
import type { SearchDoc, SearchHit } from '@/lib/search/types';

/**
 * The one knowledge search: the static knowledge base plus the live schedule
 * and recent backblasts, ranked together. Used by /api/search, the AI answer
 * and the AMA widget.
 */

let cached: { key: string; index: SearchIndex } | null = null;

/** "Who Q'd Kenmo last?", "latest backblast", "most recently". */
const RECENCY = /\b(recent|recently|latest|newest|last|lately|yesterday|this week|last week)\b/i;
/** Matching backblasts considered for date order, and how many lead. */
const RECENCY_POOL = 40;
const RECENCY_LEAD = 3;

/** Changes whenever a live document is added, removed or edited. */
function liveKey(docs: SearchDoc[]): string {
  let h = 2166136261;
  for (const d of docs) {
    const s = `${d.id}|${d.title}|${d.text.length}`;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return `${docs.length}:${(h >>> 0).toString(36)}`;
}

export interface KnowledgeSearchOptions {
  limit?: number;
  /** Tests pass their own; production reads Neon through the data cache. */
  loadLive?: () => Promise<SearchDoc[]>;
}

export interface KnowledgeSearchResult {
  hits: SearchHit[];
  /** Full document for a hit (the answer step reads the whole text). */
  docFor: (id: string) => SearchDoc | undefined;
}

export async function searchKnowledge(query: string, opts: KnowledgeSearchOptions = {}): Promise<KnowledgeSearchResult> {
  const live = await (opts.loadLive ?? getLiveDocs)();
  const key = liveKey(live);
  if (!cached || cached.key !== key) {
    cached = { key, index: buildIndex([...getStaticDocs(), ...live]) };
  }
  const index = cached.index;
  const limit = opts.limit ?? 8;
  const docFor = (id: string) => getIndexedDoc(index, id);

  if (!RECENCY.test(query)) return { hits: searchIndex(index, query, { limit }), docFor };

  // Relevance cannot tell an old backblast from last week's: among the ones
  // that match, the newest lead, then the rest by relevance.
  const pool = searchIndex(index, query, { limit: RECENCY_POOL });
  const newest = pool
    .filter((h) => h.kind === 'backblast' && docFor(h.id)?.date)
    .sort((a, b) => (docFor(b.id)!.date! < docFor(a.id)!.date! ? -1 : 1))
    .slice(0, RECENCY_LEAD);
  const lead = new Set(newest.map((h) => h.id));
  return { hits: [...newest, ...pool.filter((h) => !lead.has(h.id))].slice(0, limit), docFor };
}

import type { SearchDoc, SearchHit } from '@/lib/search/types';
import type { SearchSourceKind } from '@/lib/constants/searchSources';
import { sameLengthAsTitle } from '@/lib/search/query';
import { exactKey, expandQuery, tokenize } from '@/lib/search/tokenize';

/**
 * BM25 ranking over the knowledge documents, with the title and keywords
 * weighted above the body (a simple BM25F). Built in memory: the corpus is a
 * few thousand short documents, so a build takes milliseconds and a query
 * well under one.
 */

const FIELD_WEIGHTS = { title: 3, keywords: 2, text: 1 } as const;
const K1 = 1.2;
const B = 0.75;
/** A question that matches a title exactly is almost always asking for that item. */
const EXACT_TITLE_BONUS = 4;
const SNIPPET_LENGTH = 220;
/**
 * Prior by source. The glossary has ~1,700 short entries and the FAQ 50, so
 * without a nudge a glossary title that shares one word ("Butt-Hurt") beats
 * the FAQ written for the question ("What if I have an injury?"). People
 * asking on the site are mostly newcomers, whom the FAQ and pages serve.
 */
const KIND_BOOST: Partial<Record<SearchSourceKind, number>> = { faq: 1.5, page: 1.2, workout: 1.3 };

interface IndexedDoc {
  doc: SearchDoc;
  /** Weighted term frequency across fields. */
  tf: Map<string, number>;
  length: number;
  normalizedTitle: string;
}

export interface SearchIndex {
  docs: IndexedDoc[];
  /** Term -> indexes into docs. */
  postings: Map<string, number[]>;
  idf: Map<string, number>;
  avgLength: number;
  byId: Map<string, SearchDoc>;
}

function addField(tf: Map<string, number>, text: string, weight: number): number {
  const tokens = tokenize(text);
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + weight);
  return tokens.length * weight;
}

export function buildIndex(docs: SearchDoc[]): SearchIndex {
  const indexed: IndexedDoc[] = [];
  const postings = new Map<string, number[]>();

  docs.forEach((doc, i) => {
    const tf = new Map<string, number>();
    let length = addField(tf, doc.title, FIELD_WEIGHTS.title);
    length += addField(tf, (doc.keywords ?? []).join(' '), FIELD_WEIGHTS.keywords);
    length += addField(tf, doc.text, FIELD_WEIGHTS.text);
    for (const term of tf.keys()) {
      const list = postings.get(term);
      if (list) list.push(i);
      else postings.set(term, [i]);
    }
    indexed.push({ doc, tf, length, normalizedTitle: exactKey(doc.title) });
  });

  const n = indexed.length;
  const idf = new Map<string, number>();
  for (const [term, list] of postings) {
    idf.set(term, Math.log(1 + (n - list.length + 0.5) / (list.length + 0.5)));
  }
  const avgLength = n === 0 ? 0 : indexed.reduce((sum, d) => sum + d.length, 0) / n;
  return { docs: indexed, postings, idf, avgLength, byId: new Map(docs.map((d) => [d.id, d])) };
}

/** The indexed document behind a hit (full text, for the answer step). */
export function getIndexedDoc(index: SearchIndex, id: string): SearchDoc | undefined {
  return index.byId.get(id);
}

export interface SearchOptions {
  limit?: number;
}

export function searchIndex(index: SearchIndex, query: string, opts: SearchOptions = {}): SearchHit[] {
  const limit = opts.limit ?? 10;
  const terms = expandQuery(query);
  if (terms.length === 0 || index.docs.length === 0) return [];

  const scores = new Map<number, number>();
  for (const { term, weight } of terms) {
    const list = index.postings.get(term);
    if (!list) continue;
    const idf = index.idf.get(term) ?? 0;
    for (const i of list) {
      const d = index.docs[i];
      const tf = d.tf.get(term) ?? 0;
      const norm = tf + K1 * (1 - B + (B * d.length) / (index.avgLength || 1));
      scores.set(i, (scores.get(i) ?? 0) + weight * idf * ((tf * (K1 + 1)) / norm));
    }
  }

  const queryKey = exactKey(query);
  const exact = new Set<number>();
  for (const [i, score] of scores) {
    const d = index.docs[i];
    let s = score * (KIND_BOOST[d.doc.kind] ?? 1);
    if (queryKey && d.normalizedTitle === queryKey && sameLengthAsTitle(query, d.doc.title)) {
      s += EXACT_TITLE_BONUS * (index.idf.get(tokenize(query)[0] ?? '') ?? 1);
      exact.add(i);
    }
    scores.set(i, s);
  }

  const matchTerms = terms.map((t) => t.term);
  return [...scores]
    .sort((a, b) => b[1] - a[1] || index.docs[a[0]].doc.title.localeCompare(index.docs[b[0]].doc.title))
    .slice(0, limit)
    .map(([i, score]) => {
      const { doc } = index.docs[i];
      return {
        id: doc.id,
        kind: doc.kind,
        title: doc.title,
        snippet: makeSnippet(doc.text, matchTerms),
        ...(doc.url ? { url: doc.url } : {}),
        score: Math.round(score * 100) / 100,
        ...(exact.has(i) ? { exact: true as const } : {}),
      };
    });
}

/** The stretch of text around the first matched word, cut at word boundaries. */
export function makeSnippet(text: string, terms: string[]): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= SNIPPET_LENGTH) return clean;

  const words = clean.split(' ');
  let hitAt = words.findIndex((w) => terms.includes(tokenize(w)[0] ?? ''));
  if (hitAt < 0) hitAt = 0;

  let start = Math.max(0, hitAt - 8);
  let out = words.slice(start, hitAt).join(' ');
  let end = hitAt;
  while (end < words.length && out.length + words[end].length + 1 <= SNIPPET_LENGTH - 2) {
    out = out ? `${out} ${words[end]}` : words[end];
    end += 1;
  }
  // Short tail: pull the window back so the snippet still fills its length.
  while (start > 0 && out.length + words[start - 1].length + 1 <= SNIPPET_LENGTH - 2) {
    start -= 1;
    out = `${words[start]} ${out}`;
  }
  return `${start > 0 ? '…' : ''}${out}${end < words.length ? '…' : ''}`;
}

import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { exiconEntries, lexiconEntries, type GlossaryEntry } from '@/../data/f3Glossary';
import { SEARCH_ONLY_FOLDERS } from '@/lib/constants/kbFolders';
import type { SearchSourceKind } from '@/lib/constants/searchSources';
import { buildIndex, type SearchIndex } from '@/lib/search/bm25';
import { SITE_PAGES } from '@/lib/search/sitePages';
import type { SearchDoc } from '@/lib/search/types';

/**
 * Everything in the knowledge base that ships with the code: the glossary
 * (F3 Nation Codex + local overrides, synced on every build), the FAQ, gear
 * and famous-beatdown markdown, the region knowledge docs and the site pages.
 * It changes only with a deploy, so it is read once per server instance.
 * Live data (the workout schedule, recent backblasts) is in liveCorpus.ts.
 */

const DATA_DIR = path.join(process.cwd(), 'data');
const KB_DIR = path.join(DATA_DIR, 'content');

/**
 * The region knowledge docs, each split into one document per "## " section.
 * data/faq.md is not one of them: it was an older six-question copy of the
 * FAQ in data/content/faq, and indexing both listed the same answer twice.
 */
const KNOWLEDGE_DOCS = [
  { id: 'about', file: 'f3-about.md', url: '/about' },
  { id: 'mission', file: 'f3-mission-core-principles.md', url: '/about' },
  { id: 'first-workout', file: 'f3-first-workout.md', url: '/new-here' },
  { id: 'leadership', file: 'f3-leadership.md', url: '/about' },
  { id: 'marietta', file: 'f3-marietta-region.md', url: '/about' },
] as const;

/** Markdown to plain text: headings, emphasis, links, lists and code marks removed. */
export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__|\*|_)(\S[^*_]*?)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function section(body: string, heading: string): string {
  const match = body.match(new RegExp(`###\\s+${heading}\\s+([\\s\\S]*?)(?=\\n###\\s|$)`, 'i'));
  return match ? match[1].trim() : '';
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string' && value.trim()) return [value];
  return [];
}

function glossaryDocs(entries: GlossaryEntry[], kind: 'lexicon' | 'exicon'): SearchDoc[] {
  return entries.map((e) => ({
    id: `${kind}:${e.id}`,
    kind,
    title: e.term,
    text: [e.shortDescription, e.longDescription].filter(Boolean).join(' '),
    url: `/glossary#${e.id}`,
    ...(e.keywords?.length ? { keywords: e.keywords } : {}),
  }));
}

function markdownFiles(folder: string): { slug: string; raw: string }[] {
  const dir = path.join(KB_DIR, folder);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .sort()
    .map((f) => ({ slug: f.replace(/\.md$/, ''), raw: fs.readFileSync(path.join(dir, f), 'utf-8') }));
}

function kbFolderDocs(folder: string, kind: SearchSourceKind): SearchDoc[] {
  const docs: SearchDoc[] = [];
  for (const { slug, raw } of markdownFiles(folder)) {
    const { data, content } = matter(raw);
    const keywords = [...stringList(data.aliases), ...stringList(data.tags), ...stringList(data.keywords)];

    if (kind === 'faq') {
      const question = section(content, 'Question') || String(data.title ?? '');
      const answer = section(content, 'Answer');
      if (!question || !answer) continue;
      docs.push({ id: `faq:${slug}`, kind, title: stripMarkdown(question), text: stripMarkdown(answer), url: `/faq#${slug}`, keywords });
      continue;
    }

    const title = typeof data.title === 'string' ? data.title : slug;
    const description = typeof data.description === 'string' ? data.description : '';
    // Glossary-style files keep their sections; free-form ones (famous
    // beatdowns) are indexed whole.
    const sections = ['Definition', "How it's used", "How it's done", 'Variations', 'Notes']
      .map((h) => section(content, h))
      .filter((s) => s && s !== '-');
    const body = sections.length > 0 ? sections.join('\n') : content.replace(/^#\s+.*$/m, '');
    const text = stripMarkdown([description, body].filter(Boolean).join('\n'));
    if (!text) continue;
    docs.push({ id: `${kind}:${folder}/${slug}`, kind, title, text, keywords });
  }
  return docs;
}

function knowledgeDocs(): SearchDoc[] {
  const docs: SearchDoc[] = [];
  for (const k of KNOWLEDGE_DOCS) {
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(DATA_DIR, k.file), 'utf-8');
    } catch {
      continue;
    }
    const docTitle = raw.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? k.id;
    const parts = raw.split(/^##\s+/m);
    const intro = stripMarkdown(parts[0].replace(/^#\s+.+$/m, ''));
    if (intro) docs.push({ id: `page:${k.id}`, kind: 'page', title: docTitle, text: intro, url: k.url });
    parts.slice(1).forEach((part, i) => {
      const [heading, ...rest] = part.split('\n');
      const text = stripMarkdown(rest.join('\n'));
      if (text) docs.push({ id: `page:${k.id}#${i + 1}`, kind: 'page', title: heading.trim(), text, url: k.url });
    });
  }
  return docs;
}

let cachedDocs: SearchDoc[] | null = null;
let cachedIndex: SearchIndex | null = null;

export function getStaticDocs(): SearchDoc[] {
  if (cachedDocs) return cachedDocs;
  const docs = [
    ...glossaryDocs(lexiconEntries, 'lexicon'),
    ...glossaryDocs(exiconEntries, 'exicon'),
    ...Object.entries(SEARCH_ONLY_FOLDERS).flatMap(([folder, kind]) => kbFolderDocs(folder, kind)),
    ...knowledgeDocs(),
    ...SITE_PAGES.map((p) => ({ ...p, kind: 'page' as const })),
  ];
  // A term can be in the Codex twice (e.g. an alias that slugifies the same):
  // keep the first, so ids stay unique.
  const seen = new Set<string>();
  cachedDocs = docs.filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
  return cachedDocs;
}

let cachedFaq: SearchDoc[] | null = null;

/**
 * Every FAQ entry, sorted by id. The order is part of the cached answer
 * prompt (entry N is cited as [FN]), so it must not depend on file-system
 * order.
 */
export function getFaqDocs(): SearchDoc[] {
  if (!cachedFaq) {
    cachedFaq = getStaticDocs()
      .filter((d) => d.kind === 'faq')
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return cachedFaq;
}

/** The static documents' index, built once per server instance. */
export function getStaticIndex(): SearchIndex {
  if (!cachedIndex) cachedIndex = buildIndex(getStaticDocs());
  return cachedIndex;
}

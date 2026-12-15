import { unstable_cache } from 'next/cache';
import { getSql } from '@/lib/db';
import { exiconEntries } from '@/../data/f3Glossary';
import { filterExiconForFocus } from '@/lib/beatdown/exicon';
import { computeUsageSafe, emptyUsage, lookbackStart, type UsageEvent } from '@/lib/beatdown/usage';
import { loadFamousBeatdowns, findFamousBeatdown } from '@/lib/beatdown/loadFamousBeatdowns';
import { getAoBeatdownContext } from '@/lib/beatdown/aoContext';
import type { AoIntel, BeatdownInputs, UsageSummary } from '@/types/beatdown';

export interface KnowledgeRow {
  id: number;
  generated_at: string;
  source_event_count: number;
}

export interface RecentBackblast {
  event_date: string | null;
  q_name: string | null;
  title: string | null;
  content_text: string | null;
}

export interface BeatdownContext {
  knowledgeContent: string | null;
  knowledgeVersion: number | null;
  /**
   * The latest knowledge row regardless of freshness. Generation ignores it
   * once stale, but the builder still reports it so a Q can see that the
   * archive analysis has gone blind rather than silently losing it.
   */
  knowledge: KnowledgeRow | null;
  /** True when `knowledge` exists but is past the staleness window. */
  knowledgeStale: boolean;
  recentAtAo: RecentBackblast[];
  /** Backblasts on file for this AO (or region-wide when none is selected). */
  onFile: number;
  /** Per-AO analysis from the latest knowledge row, when an AO is selected. */
  aoIntel: AoIntel | null;
  /**
   * Exercise usage over the last USAGE_WINDOW_DAYS days (the AO's backblasts, or
   * region-wide) plus the worth-a-try list. Informational: nothing is withheld.
   */
  usage: UsageSummary;
}

// Knowledge is rebuilt by the daily reconcile cron whenever new backblasts
// land. Two weeks of staleness tolerance keeps generation from going
// knowledge-blind if a few cron runs fail in a row.
const KNOWLEDGE_STALE_DAYS = 14;

/** Only the AO matters for context assembly — the intel route passes a stub. */
export type ContextInputs = Pick<BeatdownInputs, 'ao_display_name'>;

export async function buildBeatdownContext(inputs: ContextInputs): Promise<BeatdownContext> {
  const sql = getSql();

  const knowledgePromise = sql`
    SELECT id, content, per_ao_summary, generated_at, source_event_count
    FROM marietta_bd_knowledge
    ORDER BY generated_at DESC
    LIMIT 1
  ` as unknown as Promise<
    { id: number; content: string; per_ao_summary: unknown; generated_at: string; source_event_count: number }[]
  >;

  // With no AO the region IS the scope, so read the region-wide excerpt window
  // directly rather than only as a fallback when the knowledge row is missing.
  const primaryRecentPromise = inputs.ao_display_name
    ? (sql`
        SELECT id, event_date, q_name, title, content_text
        FROM f3_events
        WHERE event_kind = 'backblast'
          AND is_deleted = false
          AND ao_display_name = ${inputs.ao_display_name}
        ORDER BY event_date DESC NULLS LAST, created_at DESC
        LIMIT 10
      ` as unknown as Promise<
        { id: string; event_date: string | null; q_name: string | null; title: string | null; content_text: string | null }[]
      >)
    : (sql`
        SELECT id, event_date, q_name, title, content_text
        FROM f3_events
        WHERE event_kind = 'backblast'
          AND is_deleted = false
        ORDER BY event_date DESC NULLS LAST, created_at DESC
        LIMIT 20
      ` as unknown as Promise<
        { id: string; event_date: string | null; q_name: string | null; title: string | null; content_text: string | null }[]
      >);

  // Archive depth for the selected AO. Bundled into the same Promise.all so
  // the whole context still costs one Neon wake — compute hygiene matters
  // more here than statement count.
  const onFilePromise = inputs.ao_display_name
    ? (sql`
        SELECT count(*)::int AS n
        FROM f3_events
        WHERE event_kind = 'backblast'
          AND is_deleted = false
          AND ao_display_name = ${inputs.ao_display_name}
      ` as unknown as Promise<{ n: number }[]>)
    : (sql`
        SELECT count(*)::int AS n
        FROM f3_events
        WHERE event_kind = 'backblast'
          AND is_deleted = false
      ` as unknown as Promise<{ n: number }[]>);

  // Usage is informational, so it loads on its own promise: a failure there
  // degrades to an empty summary instead of rejecting the whole context build.
  const usagePromise = loadUsage(inputs.ao_display_name);

  const [knowledgeRows, primaryRecent, onFileRows, usage] = await Promise.all([
    knowledgePromise,
    primaryRecentPromise,
    onFilePromise,
    usagePromise,
  ]);

  let knowledgeContent: string | null = null;
  let knowledgeVersion: number | null = null;
  let knowledge: KnowledgeRow | null = null;
  let knowledgeStale = false;
  let aoIntel: AoIntel | null = null;

  if (knowledgeRows.length > 0) {
    const row = knowledgeRows[0];
    knowledge = {
      id: row.id,
      generated_at: row.generated_at,
      source_event_count: row.source_event_count,
    };
    const ageMs = Date.now() - new Date(row.generated_at).getTime();
    if (ageMs < KNOWLEDGE_STALE_DAYS * 24 * 3600 * 1000) {
      knowledgeContent = row.content;
      knowledgeVersion = row.id;
      if (inputs.ao_display_name) {
        aoIntel = pickAoIntel(row.per_ao_summary, inputs.ao_display_name);
      }
    } else {
      knowledgeStale = true;
    }
  }

  const recentAtAo: RecentBackblast[] = primaryRecent.map((r) => ({
    event_date: r.event_date,
    q_name: r.q_name,
    title: r.title,
    content_text: r.content_text,
  }));

  // For a thin AO with no knowledge doc to lean on, top the window up
  // region-wide, skipping any IDs already present.
  if (inputs.ao_display_name && !knowledgeContent && primaryRecent.length < 5) {
    const seenIds = new Set(primaryRecent.map((r) => r.id));
    const fallback = (await sql`
      SELECT id, event_date, q_name, title, content_text
      FROM f3_events
      WHERE event_kind = 'backblast'
        AND is_deleted = false
      ORDER BY event_date DESC NULLS LAST, created_at DESC
      LIMIT 20
    `) as unknown as {
      id: string;
      event_date: string | null;
      q_name: string | null;
      title: string | null;
      content_text: string | null;
    }[];
    for (const row of fallback) {
      if (seenIds.has(row.id)) continue;
      recentAtAo.push({
        event_date: row.event_date,
        q_name: row.q_name,
        title: row.title,
        content_text: row.content_text,
      });
    }
  }

  return {
    knowledgeContent,
    knowledgeVersion,
    knowledge,
    knowledgeStale,
    recentAtAo,
    onFile: onFileRows[0]?.n ?? 0,
    aoIntel,
    usage,
  };
}

/** How long a computed usage summary is reused. Backblasts land a few times a week. */
export const USAGE_CACHE_SECONDS = 600;

/**
 * One bounded read for the usage view: date, AO and text for the six-week window
 * plus the dormant-favorites lookback, region-wide. AO scoping and the region
 * fallback happen in memory, so a quiet AO costs no extra round trip.
 * LIMIT is a backstop (about 150 backblasts fall in a typical seven-month span).
 *
 * Only the small computed summary is cached (the raw rows could exceed the
 * cache item size limit). A thrown error is not cached by unstable_cache. The
 * date is part of the key so the window rolls over at midnight UTC.
 */
const computeUsageCached = unstable_cache(
  async (aoDisplayName: string, day: string) => {
    const sql = getSql();
    const events = (await sql`
      SELECT event_date, ao_display_name, content_text
      FROM f3_events
      WHERE event_kind = 'backblast'
        AND is_deleted = false
        AND event_date >= ${lookbackStart(day)}
      ORDER BY event_date DESC
      LIMIT 1500
    `) as unknown as UsageEvent[];
    return computeUsageSafe({
      events,
      exicon: exiconEntries,
      aoDisplayName: aoDisplayName || null,
      today: day,
    });
  },
  ['beatdown-usage-v1'],
  { revalidate: USAGE_CACHE_SECONDS, tags: ['beatdown-usage'] },
);

async function loadUsage(aoDisplayName: string | null): Promise<UsageSummary> {
  try {
    return await computeUsageCached(aoDisplayName ?? '', new Date().toISOString().slice(0, 10));
  } catch (err) {
    console.error('[beatdown:usage] load failed, serving empty usage', err);
    return emptyUsage(aoDisplayName);
  }
}

/** Defensive parse of the jsonb per_ao_summary column for one AO. */
function pickAoIntel(perAoSummary: unknown, aoDisplayName: string): AoIntel | null {
  if (!perAoSummary || typeof perAoSummary !== 'object') return null;
  const entry = (perAoSummary as Record<string, unknown>)[aoDisplayName];
  if (!entry || typeof entry !== 'object') return null;
  const e = entry as Record<string, unknown>;
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

  const intel: AoIntel = {
    top_exercises: strings(e.top_exercises),
    common_formats: strings(e.common_formats),
    voice_samples: strings(e.voice_samples),
  };
  const crowdPleasers = strings(e.crowd_pleasers);
  const recentTrends = strings(e.recent_trends);
  if (crowdPleasers.length > 0) intel.crowd_pleasers = crowdPleasers;
  if (recentTrends.length > 0) intel.recent_trends = recentTrends;

  const hasContent =
    intel.top_exercises.length > 0 || intel.common_formats.length > 0 || intel.voice_samples.length > 0;
  return hasContent ? intel : null;
}

export function loadStaticContext(inputs: BeatdownInputs) {
  return {
    aoContext: inputs.ao_display_name ? getAoBeatdownContext(inputs.ao_display_name) : null,
    exiconSubset: filterExiconForFocus(inputs.focus),
    famousBdLibrary: loadFamousBeatdowns(),
    selectedFamousBd: findFamousBeatdown(inputs.famous_bd),
  };
}

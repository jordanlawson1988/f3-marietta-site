import { createHash } from 'crypto';

/**
 * What the knowledge rebuild reads, and how it decides whether there is
 * anything new to read. Pure: no database, no model.
 */

/** Newest backblasts the rebuild reads. Bounds the prompt as the archive grows. */
export const KNOWLEDGE_MAX_SOURCE_EVENTS = 500;
/** Characters of each backblast that reach the prompt. */
export const KNOWLEDGE_EVENT_CHARS = 900;

/**
 * The builder ignores a knowledge document older than this, so a stretch of
 * failed rebuilds cannot leave it drafting from old news.
 */
export const KNOWLEDGE_STALE_DAYS = 14;

/**
 * The scheduled job rebuilds at most this often. One rebuild is one Opus call
 * over the whole archive: about 20 cents at 220 backblasts, more as it grows.
 * Rebuilt every night a backblast lands, that alone is most of a $5 month
 * (see DEFAULT_AI_MONTHLY_BUDGET_USD). Weekly keeps the document inside
 * KNOWLEDGE_STALE_DAYS with one retry to spare.
 */
export const KNOWLEDGE_MIN_REBUILD_DAYS = 7;

export interface KnowledgeSourceEvent {
  event_date: string | null;
  q_name: string | null;
  ao_display_name: string | null;
  content_text: string | null;
}

/** The latest stored knowledge row, as far as the skip decision needs it. */
export interface StoredKnowledgeSource {
  source_event_count: number;
  /** Null on rows written before fingerprints existed. */
  source_fingerprint: string | null;
  generated_at: string | Date;
}

/**
 * A hash of exactly what the prompt would contain. A count cannot tell an
 * edited backblast from an unchanged one, and it stops moving at all once the
 * archive is past KNOWLEDGE_MAX_SOURCE_EVENTS (the query always returns that
 * many), which would have ended rebuilds for good.
 */
export function knowledgeFingerprint(events: KnowledgeSourceEvent[]): string {
  const hash = createHash('sha256');
  for (const e of events) {
    hash.update(
      [
        e.ao_display_name ?? '',
        String(e.event_date ?? ''),
        e.q_name ?? '',
        (e.content_text ?? '').slice(0, KNOWLEDGE_EVENT_CHARS),
      ].join('\u0001'),
    );
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

export type RebuildDecision =
  | { rebuild: true }
  | { rebuild: false; reason: 'no_new_backblasts' | 'rebuilt_recently' };

/**
 * @param force an admin asked for it: neither check applies.
 * @param now for tests.
 */
export function shouldRebuildKnowledge(
  latest: StoredKnowledgeSource | null,
  events: KnowledgeSourceEvent[],
  force: boolean,
  now: Date = new Date(),
): RebuildDecision {
  if (force || !latest) return { rebuild: true };
  const unchanged =
    latest.source_fingerprint === null
      ? latest.source_event_count === events.length
      : latest.source_fingerprint === knowledgeFingerprint(events);
  if (unchanged) return { rebuild: false, reason: 'no_new_backblasts' };

  // An unreadable date gives NaN, which is not "recent": the rebuild goes ahead.
  const ageMs = now.getTime() - new Date(latest.generated_at).getTime();
  if (ageMs < KNOWLEDGE_MIN_REBUILD_DAYS * 24 * 3600 * 1000) return { rebuild: false, reason: 'rebuilt_recently' };
  return { rebuild: true };
}

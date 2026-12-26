import { unstable_cache } from 'next/cache';
import { getSql } from '@/lib/db';
import { SCHEDULE_START_TIMES_CACHE_SECONDS, SCHEDULE_START_TIMES_TAG } from '@/lib/workouts/getScheduleStartTimes';
import { aoAnchorId, aoCardId, dayName, formatStartTime } from '@/lib/workouts/scheduleDisplay';
import type { SearchDoc } from '@/lib/search/types';

/**
 * The parts of the knowledge base that live in Neon: the active workout
 * schedule and recent backblasts. Read through the Next data cache so a search
 * does not wake Neon each time: the schedule shares the tag the admin
 * workout routes already revalidate, and a new backblast from Slack clears
 * SEARCH_BACKBLASTS_TAG.
 */

export const SEARCH_BACKBLASTS_TAG = 'search-backblasts';
const BACKBLAST_CACHE_SECONDS = 3_600;
/** How far back the search reads backblasts, and at most how many. */
const BACKBLAST_WINDOW_DAYS = 120;
const BACKBLAST_LIMIT = 250;
const BACKBLAST_TEXT_CHARS = 900;

export interface WorkoutRow {
  ao_name: string;
  workout_type: string;
  day_of_week: number;
  start_time: string;
  end_time: string | null;
  location_name: string | null;
  address: string;
  region_name: string;
}

export interface BackblastRow {
  id: string;
  title: string | null;
  ao_display_name: string | null;
  /** YYYY-MM-DD. */
  event_date: string | null;
  q_name: string | null;
  pax_count: number | null;
  content_text: string | null;
}

export function workoutDocs(rows: WorkoutRow[]): SearchDoc[] {
  return rows.map((w) => {
    const anchor = aoAnchorId(w.ao_name, w.day_of_week);
    const day = dayName(w.day_of_week);
    const start = formatStartTime(w.start_time);
    const time = w.end_time ? `${start} to ${formatStartTime(w.end_time)}` : start;
    const place = [w.location_name, w.address].filter(Boolean).join(', ');
    return {
      id: `workout:${anchor}`,
      kind: 'workout' as const,
      title: `${w.ao_name} · ${day} ${start}`,
      text: `${w.ao_name} is a ${w.workout_type} workout every ${day}, ${time}, at ${place}. Region: ${w.region_name}. Free, outdoors, rain or shine.`,
      url: `/workouts#${aoCardId(w.ao_name)}`,
      keywords: [w.ao_name, day, w.workout_type, w.region_name],
    };
  });
}

function formatDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function backblastDocs(rows: BackblastRow[]): SearchDoc[] {
  return rows.map((b) => {
    const title = b.title?.trim() || 'Backblast';
    // Slackblast often titles a backblast with just the AO name.
    const ao = b.ao_display_name && b.ao_display_name.toLowerCase() !== title.toLowerCase() ? b.ao_display_name : null;
    const titleParts = [title, ao, b.event_date ? formatDate(b.event_date) : null];
    const facts = [b.q_name ? `Q: ${b.q_name}.` : null, b.pax_count ? `${b.pax_count} PAX.` : null].filter(Boolean).join(' ');
    const body = (b.content_text ?? '').replace(/\s+/g, ' ').trim().slice(0, BACKBLAST_TEXT_CHARS);
    return {
      id: `backblast:${b.id}`,
      kind: 'backblast' as const,
      title: titleParts.filter(Boolean).join(' · '),
      text: [facts, body].filter(Boolean).join(' '),
      url: `/backblasts/${b.id}`,
      keywords: [b.ao_display_name, b.q_name].filter((v): v is string => Boolean(v)),
      ...(b.event_date ? { date: b.event_date } : {}),
    };
  });
}

const querySchedule = unstable_cache(
  async (): Promise<WorkoutRow[]> => {
    const sql = getSql();
    const rows = await sql`
      SELECT w.ao_name, w.workout_type, w.day_of_week, w.start_time::text AS start_time,
             w.end_time::text AS end_time, w.location_name, w.address, r.name AS region_name
      FROM workout_schedule w JOIN regions r ON r.id = w.region_id
      WHERE w.is_active = true AND r.is_active = true
      ORDER BY r.sort_order, w.ao_name, w.day_of_week`;
    return rows as WorkoutRow[];
  },
  ['search-workout-schedule-v1'],
  { revalidate: SCHEDULE_START_TIMES_CACHE_SECONDS, tags: [SCHEDULE_START_TIMES_TAG] },
);

const queryBackblasts = unstable_cache(
  async (): Promise<BackblastRow[]> => {
    const sql = getSql();
    // Slackblast lets a Q post the same backblast twice; like the backblasts
    // page, keep the newest message per channel, AO and date (rows without a
    // date are each their own).
    const rows = await sql`
      SELECT * FROM (
        SELECT DISTINCT ON (slack_channel_id, ao_display_name, COALESCE(event_date::text, id::text))
               id, title, ao_display_name, event_date::text AS event_date, q_name, pax_count,
               left(content_text, ${BACKBLAST_TEXT_CHARS}) AS content_text, created_at
        FROM f3_events
        WHERE event_kind = 'backblast' AND is_deleted = false
          AND COALESCE(event_date, created_at::date) >= current_date - ${BACKBLAST_WINDOW_DAYS}::int
        ORDER BY slack_channel_id, ao_display_name, COALESCE(event_date::text, id::text), slack_message_ts DESC
      ) latest
      ORDER BY event_date DESC NULLS LAST, created_at DESC
      LIMIT ${BACKBLAST_LIMIT}`;
    return rows as BackblastRow[];
  },
  ['search-recent-backblasts-v1'],
  { revalidate: BACKBLAST_CACHE_SECONDS, tags: [SEARCH_BACKBLASTS_TAG] },
);

/**
 * Live documents, or none when Neon is unreachable: the search still answers
 * from the static knowledge base. The cache does not keep a thrown result.
 */
export async function getLiveDocs(): Promise<SearchDoc[]> {
  const [schedule, backblasts] = await Promise.all([
    querySchedule().catch((err) => {
      console.error('[search] schedule load failed:', err);
      return [] as WorkoutRow[];
    }),
    queryBackblasts().catch((err) => {
      console.error('[search] backblast load failed:', err);
      return [] as BackblastRow[];
    }),
  ]);
  return [...workoutDocs(schedule), ...backblastDocs(backblasts)];
}

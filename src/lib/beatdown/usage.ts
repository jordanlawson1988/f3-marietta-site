import type { GlossaryEntry } from '@/../data/f3Glossary';
import { entryTags, isRoutineEntry } from '@/lib/beatdown/exicon';
import {
  USAGE_LOOKBACK_DAYS,
  USAGE_WINDOW_DAYS,
  WORTH_TRY_COUNT,
  type UsageEntry,
  type UsageSummary,
  type WorthTryEntry,
} from '@/types/beatdown';

/**
 * Exercise usage over the last USAGE_WINDOW_DAYS days, plus a short list of
 * exercises worth working in that have not run. Everything here is pure: events
 * and the Exicon come in, a UsageSummary goes out, so it can be tested without a
 * database. The count for an exercise is the number of backblasts that used it
 * (not raw mentions). Nothing here withholds anything from generation.
 */

export interface UsageEvent {
  event_date: string | Date | null;
  ao_display_name: string | null;
  content_text: string | null;
}

export interface ComputeUsageArgs {
  /** Backblasts covering at least the window plus the lookback. Extra rows are ignored. */
  events: UsageEvent[];
  exicon: GlossaryEntry[];
  aoDisplayName: string | null;
  /** ISO date or Date for "now". Injected so results are testable and stable. */
  today: string | Date;
  worthCount?: number;
  minTermLength?: number;
}

const DAY_MS = 86_400_000;
const MIN_DESCRIPTION_LENGTH = 15;
const MAX_DESCRIPTION_LENGTH = 140;

/** Entries tagged as single movements. Untagged entries are allowed but ranked after these. */
const EXERCISE_TAGS = new Set([
  'exercise', 'legs', 'arms', 'core', 'mary', 'full body', 'upper body', 'lower body',
  'cardio', 'coupon', 'flexibility', 'warmup', 'abs', 'run',
]);
/** Music entries are song-driven formats, not single movements. */
const FORMAT_ONLY_TAGS = new Set(['music']);

// ---------------------------------------------------------------------------
// Dates (UTC, ISO strings)
// ---------------------------------------------------------------------------

export function toIsoDate(d: string | Date | null | undefined): string | null {
  if (!d) return null;
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  const s = d.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function todayIso(today: string | Date): string {
  return toIsoDate(today) ?? new Date().toISOString().slice(0, 10);
}

/** First day of the usage window: `today` is the last, so the window is exactly USAGE_WINDOW_DAYS days. */
export function windowStart(today: string | Date): string {
  return addDays(todayIso(today), -(USAGE_WINDOW_DAYS - 1));
}

/** First day the lookback for dormant favorites reaches back to. */
export function lookbackStart(today: string | Date): string {
  return addDays(windowStart(today), -USAGE_LOOKBACK_DAYS);
}

/** ISO year and week folded into one number that changes each Monday. */
export function isoWeekIndex(today: string | Date): number {
  const d = new Date(`${todayIso(today)}T00:00:00Z`);
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const isoYear = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(isoYear, 0, 1)) / DAY_MS + 1) / 7);
  return isoYear * 53 + week;
}

// ---------------------------------------------------------------------------
// Exicon compilation (patterns built once per Exicon array)
// ---------------------------------------------------------------------------

interface ExerciseGroup {
  key: string;
  term: string;
  description: string;
  pattern: RegExp;
  entry: GlossaryEntry;
  /** A single movement, not a format, routine, song or stub. See isRealExercise. */
  real: boolean;
}

const compiled = new WeakMap<GlossaryEntry[], Map<number, ExerciseGroup[]>>();

/**
 * Fold a term to the movement it names. Strips one trailing "s" only, which is
 * exactly the set of duplicates the Exicon carries (LBC/LBCs, Mountain
 * Climber/Mountain Climbers). Stripping "es" too would break Blockee/Blockees.
 */
function canonicalKey(term: string): string {
  const lower = term.toLowerCase();
  return lower.endsWith('s') ? lower.slice(0, -1) : lower;
}

/**
 * Case-insensitive, word-bounded, plural-tolerant matcher. Lookarounds are used
 * instead of \b because Exicon terms can start or end with digits or
 * punctuation ("11s", "1st & 10").
 */
function termPattern(term: string): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pluralSuffix = /s$/i.test(term) ? '' : '(?:s|es)?';
  return new RegExp(`(?<![\\w])${escaped}${pluralSuffix}(?![\\w])`, 'i');
}

function compileExicon(exicon: GlossaryEntry[], minTermLength: number): ExerciseGroup[] {
  let byMin = compiled.get(exicon);
  if (!byMin) {
    byMin = new Map();
    compiled.set(exicon, byMin);
  }
  const hit = byMin.get(minTermLength);
  if (hit) return hit;

  const chosen = new Map<string, GlossaryEntry>();
  for (const e of exicon) {
    if (!e.term || e.term.length < minTermLength) continue;
    const key = canonicalKey(e.term);
    const existing = chosen.get(key);
    // Same movement under another spelling: keep the shorter (singular) label.
    if (!existing || e.term.length < existing.term.length) chosen.set(key, e);
  }

  const groups = [...chosen.entries()].map(([key, entry]) => {
    const description = entry.shortDescription ?? '';
    return {
      key,
      term: entry.term,
      description,
      pattern: termPattern(entry.term),
      entry,
      real: isRealExercise(entry.term, description, entry),
    };
  });
  byMin.set(minTermLength, groups);
  return groups;
}

// ---------------------------------------------------------------------------
// Core
// ---------------------------------------------------------------------------

interface DatedText {
  date: string;
  text: string;
}

function countGroup(group: ExerciseGroup, rows: DatedText[]): { count: number; last: string | null } {
  let count = 0;
  let last: string | null = null;
  for (const r of rows) {
    if (!group.pattern.test(r.text)) continue;
    count++;
    if (!last || r.date > last) last = r.date;
  }
  return { count, last };
}

export function computeUsage(args: ComputeUsageArgs): UsageSummary {
  const today = todayIso(args.today);
  const start = windowStart(today);
  const lookStart = lookbackStart(today);
  const worthCount = args.worthCount ?? WORTH_TRY_COUNT;
  const groups = compileExicon(args.exicon, args.minTermLength ?? 3);

  const dated = args.events
    .map((e) => ({ date: toIsoDate(e.event_date), ao: e.ao_display_name, text: e.content_text ?? '' }))
    .filter((e): e is { date: string; ao: string | null; text: string } => e.date !== null);

  const inWindow = (e: { date: string }) => e.date >= start && e.date <= today;
  const inLookback = (e: { date: string }) => e.date >= lookStart && e.date < start;

  const aoName = args.aoDisplayName;
  const aoWindow = aoName ? dated.filter((e) => e.ao === aoName && inWindow(e)) : [];
  const useAo = aoName !== null && aoWindow.length > 0;
  const inScope = (e: { ao: string | null }) => !useAo || e.ao === aoName;

  const windowRows = dated.filter((e) => inWindow(e) && inScope(e));
  const lookbackRows = dated.filter((e) => inLookback(e) && inScope(e));

  const windowTexts = windowRows.filter((r) => r.text);
  const entries: UsageEntry[] = [];
  const usedKeys = new Set<string>();
  for (const g of groups) {
    if (!g.real) continue;
    const { count, last } = countGroup(g, windowTexts);
    if (count === 0) continue;
    usedKeys.add(g.key);
    entries.push({ term: g.term, used: count, last_used: last });
  }
  entries.sort(
    (a, b) =>
      b.used - a.used ||
      (b.last_used ?? '').localeCompare(a.last_used ?? '') ||
      a.term.localeCompare(b.term)
  );

  const priorCounts = new Map<string, { count: number; last: string | null }>();
  const lookbackTexts = lookbackRows.filter((r) => r.text);
  for (const g of groups) {
    if (!g.real || usedKeys.has(g.key)) continue;
    const c = countGroup(g, lookbackTexts);
    if (c.count > 0) priorCounts.set(g.key, c);
  }

  const worth_a_try = selectWorthATry({ groups, usedKeys, priorCounts, today, count: worthCount });

  return {
    scope: useAo ? 'ao' : 'region',
    scope_label: useAo ? (aoName as string) : 'Region-wide',
    requested_ao: aoName,
    fell_back_to_region: aoName !== null && !useAo,
    backblasts: windowRows.length,
    entries,
    worth_a_try,
  };
}

// ---------------------------------------------------------------------------
// Worth a try
// ---------------------------------------------------------------------------

function trimDescription(raw: string): string {
  const flat = raw.replace(/\s+/g, ' ').trim();
  if (flat.length <= MAX_DESCRIPTION_LENGTH) return flat;
  const cut = flat.slice(0, MAX_DESCRIPTION_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/**
 * What counts as "an exercise" in both lists: not a routine or format (Workouts,
 * Routine tags), not a song-driven Music entry, not a stub with no real
 * description, and not an untagged format that leads with a digit ("21s").
 * Tags only; there is no name list.
 */
function isRealExercise(term: string, description: string, entry: GlossaryEntry): boolean {
  if (description.trim().length < MIN_DESCRIPTION_LENGTH) return false;
  if (isRoutineEntry(entry)) return false;
  if (entryTags(entry).some((t) => FORMAT_ONLY_TAGS.has(t))) return false;
  if (/^\d/.test(term)) return false;
  return true;
}

function isTaggedExercise(g: ExerciseGroup): boolean {
  return entryTags(g.entry).some((t) => EXERCISE_TAGS.has(t));
}

interface SelectArgs {
  groups: ExerciseGroup[];
  usedKeys: Set<string>;
  priorCounts: Map<string, { count: number; last: string | null }>;
  today: string;
  count: number;
}

/** FNV-1a, 32 bit. Stable across runs and platforms, unlike Math.random. */
function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Order a pool by a hash of ISO week plus term. Each term's rank depends only
 * on the week and its own name, so adding or removing other terms from the pool
 * (a new backblast landing mid-week) cannot reshuffle the ones already picked,
 * and the order changes every week even when the pool is no larger than the list.
 */
function weekOrdered(pool: ExerciseGroup[], week: number): ExerciseGroup[] {
  return pool
    .map((g) => ({ g, h: fnv1a(`${week}:${g.term}`) }))
    .sort((a, b) => a.h - b.h || a.g.term.localeCompare(b.g.term))
    .map((x) => x.g);
}

function selectWorthATry({ groups, usedKeys, priorCounts, today, count }: SelectArgs): WorthTryEntry[] {
  const out: WorthTryEntry[] = [];
  const chosen = new Set<string>();
  const push = (g: ExerciseGroup, basis: WorthTryEntry['basis']) => {
    chosen.add(g.key);
    out.push({ term: g.term, description: trimDescription(g.description), basis });
  };

  // 1. Dormant favorites: used before the window, not in it, ranked by earlier use.
  const dormant = groups
    .filter((g) => !usedKeys.has(g.key) && priorCounts.has(g.key))
    .sort((a, b) => {
      const pa = priorCounts.get(a.key)!;
      const pb = priorCounts.get(b.key)!;
      return (
        pb.count - pa.count ||
        (pb.last ?? '').localeCompare(pa.last ?? '') ||
        a.term.localeCompare(b.term)
      );
    });
  for (const g of dormant) {
    if (out.length >= count) break;
    push(g, 'dormant');
  }

  // 2. Top up from exercises never seen, rotated by ISO week so the list is
  //    stable within a week and moves on the next.
  if (out.length < count) {
    const unseen = groups.filter(
      (g) => !usedKeys.has(g.key) && !priorCounts.has(g.key) && !chosen.has(g.key) && g.real,
    );
    const week = isoWeekIndex(today);
    // Exercise-tagged entries first; untagged real exercises only top up the rest.
    const ordered = [
      ...weekOrdered(unseen.filter(isTaggedExercise), week),
      ...weekOrdered(unseen.filter((g) => !isTaggedExercise(g)), week),
    ];
    for (const g of ordered) {
      if (out.length >= count) break;
      push(g, 'unseen');
    }
  }

  return out;
}

/** A valid summary with nothing in it, for when usage cannot be computed. */
export function emptyUsage(aoDisplayName: string | null): UsageSummary {
  return {
    scope: aoDisplayName ? 'ao' : 'region',
    scope_label: aoDisplayName ?? 'Region-wide',
    requested_ao: aoDisplayName,
    fell_back_to_region: false,
    backblasts: 0,
    entries: [],
    worth_a_try: [],
  };
}

/**
 * computeUsage that never throws: usage is informational, so a bad row or a
 * malformed Exicon entry must not take a generation down with it.
 */
export function computeUsageSafe(args: ComputeUsageArgs): UsageSummary {
  try {
    return computeUsage(args);
  } catch (err) {
    console.error('[beatdown:usage] computeUsage failed, serving empty usage', err);
    return emptyUsage(args.aoDisplayName);
  }
}

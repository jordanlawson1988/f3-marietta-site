import { parseResponse, stripCodeFences } from '@/lib/beatdown/parseResponse';
import type { BeatdownDraft, BeatdownExerciseItem, BeatdownSections } from '@/types/beatdown';

/**
 * Content guard for model drafts. The schema guarantees shape, not substance:
 * live drafts came back with an empty COT, a COT of ["x"], and a format note
 * of "x" (caused by the schema's property order, fixed in schema.ts; this
 * guard stays as a second check). A draft that fails here is never shown as
 * AI output.
 */

export type DraftSection = 'warmup' | 'thang' | 'cot';
type SectionData<S extends DraftSection> = BeatdownSections[S];

/** The reply was not valid JSON or not a draft at all. */
export class DraftParseError extends Error {
  constructor(cause: unknown) {
    super(`Model reply is not a usable draft: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'DraftParseError';
  }
}

/** Well-formed JSON whose content is empty or placeholder. */
export class UnusableDraftError extends Error {
  constructor(readonly reason: string) {
    super(`Model draft is unusable: ${reason}`);
    this.name = 'UnusableDraftError';
  }
}

/** Not a string, or empty / one or two characters after trimming. */
export function isPlaceholder(value: unknown): boolean {
  return typeof value !== 'string' || value.trim().length <= 2;
}

type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

function checkItems(section: string, items: unknown): Checked<BeatdownExerciseItem[]> {
  if (!Array.isArray(items) || items.length === 0) return { ok: false, reason: `${section} has no items` };
  if (items.some((item) => isPlaceholder((item as BeatdownExerciseItem | null)?.exercise))) {
    return { ok: false, reason: `${section} has a placeholder exercise` };
  }
  return { ok: true, value: items as BeatdownExerciseItem[] };
}

/** A placeholder free-text note is blanked, not grounds for rejection. */
function cleanNote(value: unknown): string {
  return isPlaceholder(value) ? '' : (value as string);
}

export function checkSection<S extends DraftSection>(
  section: S,
  data: SectionData<S>
): { ok: true; data: SectionData<S> } | { ok: false; reason: string } {
  const raw = data as unknown as Record<string, unknown>;
  if (section === 'cot') {
    const points = raw.talking_points;
    if (!Array.isArray(points) || points.length === 0) return { ok: false, reason: 'cot has no talking points' };
    if (points.some(isPlaceholder)) return { ok: false, reason: 'cot has a placeholder talking point' };
    return { ok: true, data: { ...raw, talking_points: points, notes: cleanNote(raw.notes) } as SectionData<S> };
  }

  const items = checkItems(section, raw.items);
  if (!items.ok) return items;
  if (section === 'thang') {
    return { ok: true, data: { ...raw, items: items.value, format_note: cleanNote(raw.format_note) } as SectionData<S> };
  }
  return { ok: true, data: { ...raw, items: items.value } as SectionData<S> };
}

export function checkDraft(draft: BeatdownDraft): { ok: true; draft: BeatdownDraft } | { ok: false; reason: string } {
  if (isPlaceholder(draft.title)) return { ok: false, reason: 'placeholder title' };

  const sections = { ...draft.sections };
  for (const name of ['warmup', 'thang', 'cot'] as const) {
    const result = checkSection(name, draft.sections[name]);
    if (!result.ok) return result;
    (sections as Record<DraftSection, unknown>)[name] = result.data;
  }
  return { ok: true, draft: { ...draft, sections } };
}

/** Parse and guard a full draft. Throws DraftParseError or UnusableDraftError. */
export function readDraft(text: string): BeatdownDraft {
  let draft: BeatdownDraft;
  try {
    draft = parseResponse(text);
  } catch (err) {
    throw new DraftParseError(err);
  }
  const checked = checkDraft(draft);
  if (!checked.ok) throw new UnusableDraftError(checked.reason);
  return checked.draft;
}

/** Parse and guard one regenerated section. Throws DraftParseError or UnusableDraftError. */
export function readSection<S extends DraftSection>(text: string, section: S): SectionData<S> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFences(text));
  } catch (err) {
    throw new DraftParseError(err);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DraftParseError(new Error(`${section} is not an object`));
  }
  const checked = checkSection(section, parsed as SectionData<S>);
  if (!checked.ok) throw new UnusableDraftError(checked.reason);
  return checked.data;
}

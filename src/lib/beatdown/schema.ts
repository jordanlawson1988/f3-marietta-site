import type { JsonSchema } from '@/lib/claude';
import { SOURCE_KINDS } from '@/lib/beatdown/source';

/**
 * Structured-output schemas for the Beatdown Builder. They mirror
 * BeatdownDraft / BeatdownSections in src/types/beatdown.ts, and
 * parseResponse() stays behind them as a second line of defense.
 *
 * Structured-output rules these follow: every object sets
 * additionalProperties: false; no numeric, string-length or array-length
 * constraints (unsupported). Every property is required, so `source` is
 * always present on model output even though older saved drafts lack it.
 *
 * Property order matters: the model writes fields in schema order. With
 * thang{items, format_note} and cot last, 9 of 16 real drafts ended in filler
 * after the Thang list ("format_note":"x", "cot":{"talking_points":[]}) at
 * low, medium and high effort. Without a schema the content was complete but
 * 2 of 8 replies were invalid JSON (a stray brace after the long lists).
 * With short fields first and the long exercise list last, 9 of 9 were
 * complete and valid. So at every level the exercise list is the last
 * property and nothing required follows it (tests/beatdownSchemaOrder.test.ts).
 */
const STRING = { type: 'string' } as const;
const STRING_LIST = { type: 'array', items: STRING } as const;

function object(properties: Record<string, JsonSchema>): JsonSchema {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

const EXERCISE_ITEM = object({
  exercise: STRING,
  reps: STRING,
  note: STRING,
  source: { type: 'string', enum: [...SOURCE_KINDS] },
});

const EXERCISE_LIST = { type: 'array', items: EXERCISE_ITEM } as const;

/** One schema per section the regenerate route can rebuild. */
export const BEATDOWN_SECTION_SCHEMAS = {
  warmup: object({ items: EXERCISE_LIST }),
  thang: object({ format_note: STRING, items: EXERCISE_LIST }),
  cot: object({ talking_points: STRING_LIST, notes: STRING }),
} as const satisfies Record<'warmup' | 'thang' | 'cot', JsonSchema>;

export const BEATDOWN_DRAFT_SCHEMA: JsonSchema = object({
  title: STRING,
  sections: object({
    header: object({ title: STRING, ao_name: STRING, length_min: { type: 'integer' }, summary: STRING }),
    cot: BEATDOWN_SECTION_SCHEMAS.cot,
    warmup: BEATDOWN_SECTION_SCHEMAS.warmup,
    thang: BEATDOWN_SECTION_SCHEMAS.thang,
  }),
});

import type { OutputConfig } from '@anthropic-ai/sdk/resources/messages';

/**
 * Every Claude model the app calls, and how hard each task thinks, declared
 * once. Client-safe: no runtime SDK import, so UI labels can read these too.
 *
 * Model IDs are complete as written. Never append a date suffix.
 */
export const CLAUDE_OPUS_MODEL = 'claude-opus-5-5';
export const CLAUDE_HAIKU_MODEL = 'claude-haiku-5-5';
/** Instagram captions and newsletters (src/lib/claude.ts). Not part of the beatdown/assistant work. */
export const CLAUDE_AUTOMATION_MODEL = 'claude-sonnet-4-20250514';

/** `output_config.effort`. Thinking depth, and with it latency and cost. */
export type ClaudeEffort = NonNullable<OutputConfig['effort']>;

export interface ClaudeTask {
  model: string;
  effort: ClaudeEffort;
  /**
   * Opt into the server-side refusal fallback (beta). Claude Haiku 5.5 has no
   * server-side fallback, so it must stay false there.
   */
  refusalFallback: boolean;
}

/**
 * Model and effort per call site. Changing a model or an effort level is a
 * one-line edit here.
 * - Builder routes use `medium`. In live tests, `low` filled the tail of the
 *   draft with junk (COT of [] twice and ["x"] once, a format note of "x")
 *   while `medium` gave full COTs and real format notes, at 15-16s a draft.
 * - The knowledge rebuild is a daily background analysis, also `medium`.
 * - The assistant answers short questions, so it stays at `low`.
 */
export const CLAUDE_TASKS = {
  beatdownGenerate: { model: CLAUDE_OPUS_MODEL, effort: 'medium', refusalFallback: true },
  beatdownRegenerate: { model: CLAUDE_OPUS_MODEL, effort: 'medium', refusalFallback: true },
  beatdownKnowledge: { model: CLAUDE_OPUS_MODEL, effort: 'medium', refusalFallback: true },
  assistant: { model: CLAUDE_HAIKU_MODEL, effort: 'low', refusalFallback: false },
} as const satisfies Record<string, ClaudeTask>;

/** The model the Beatdown Builder UI names before a draft exists. */
export const BEATDOWN_MODEL_LABEL: string = CLAUDE_TASKS.beatdownGenerate.model;

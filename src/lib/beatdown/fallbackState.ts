import { normalizeFallbackReason, type FallbackReason } from '@/types/beatdown';

export type DraftSection = 'warmup' | 'thang' | 'cot';

/** Which sections of the current draft are template output, not model output. */
export type TemplateSections = Record<DraftSection, boolean>;

/** A whole-draft fallback makes every section a template; an AI draft makes none. */
export function initialTemplateSections(reason: FallbackReason | null): TemplateSections {
  const on = reason !== null;
  return { warmup: on, thang: on, cot: on };
}

/**
 * Record the result of regenerating one section. An AI result clears that
 * section; a template result marks it. Other sections are untouched.
 */
export function applySectionResult(
  prev: TemplateSections,
  section: DraftSection,
  rawReason: unknown,
): TemplateSections {
  return { ...prev, [section]: normalizeFallbackReason(rawReason) !== null };
}

export function hasTemplateSections(s: TemplateSections): boolean {
  return s.warmup || s.thang || s.cot;
}

// Schema for the AI Beatdown Builder. See docs/superpowers/specs/2026-04-27-ai-beatdown-builder-design.md
export type BeatdownFocus = 'full' | 'legs' | 'core' | 'upper' | 'cardio';

export type BeatdownTheme =
  | 'fng-friendly'
  | 'holiday'
  | 'q-school'
  | 'birthday-q'
  | 'ruck'
  | 'honor'
  | null;

export type BeatdownEquipment = 'bodyweight' | 'coupon' | 'sandbag' | 'kettlebell' | 'sled';

export interface BeatdownInputs {
  ao_id: string | null;
  ao_display_name: string | null;
  focus: BeatdownFocus;
  theme: BeatdownTheme;
  equipment: BeatdownEquipment[];
  famous_bd: string | null;
  q_notes: string;
  length_min: number;
}

export const LENGTH_PRESETS: number[] = [30, 45, 60];
export const DEFAULT_LENGTH_MIN = 45;
export const MIN_LENGTH_MIN = 15;
export const MAX_LENGTH_MIN = 240;

export interface BeatdownExerciseItem {
  exercise: string;
  reps: string;
  note: string;
  /**
   * Why this exercise is here — see SOURCE_KINDS in lib/beatdown/source.ts.
   * Optional: older saved beatdowns predate it and the model may omit it.
   */
  source?: string;
}

export interface BeatdownSections {
  header: { title: string; ao_name: string; length_min: number; summary: string };
  warmup: { items: BeatdownExerciseItem[] };
  thang: { items: BeatdownExerciseItem[]; format_note: string };
  cot: { talking_points: string[]; notes: string };
}

export interface BeatdownDraft {
  title: string;
  sections: BeatdownSections;
}

export interface BeatdownRecord extends BeatdownDraft {
  short_id: string;
  inputs: BeatdownInputs;
  generation_model: string;
  generation_ms: number;
  created_at: string;
}

/**
 * Per-AO analysis produced by the knowledge pipeline. The first three
 * fields are the original contract; the optional fields were added to the
 * knowledge prompt later and may be absent on older rows (the knowledge
 * schema now requires them on every new row).
 */
export interface AoIntel {
  top_exercises: string[];
  common_formats: string[];
  voice_samples: string[];
  crowd_pleasers?: string[];
  recent_trends?: string[];
}

export interface MariettaBdKnowledge {
  id: number;
  generated_at: string;
  source_event_count: number;
  content: string;
  per_ao_summary: Record<string, AoIntel>;
}

export const FOCUS_OPTIONS: { value: BeatdownFocus; label: string }[] = [
  { value: 'full', label: 'Full Body' },
  { value: 'legs', label: 'Legs' },
  { value: 'core', label: 'Core' },
  { value: 'upper', label: 'Upper' },
  { value: 'cardio', label: 'Cardio' },
];

export const THEME_OPTIONS: { value: NonNullable<BeatdownTheme>; label: string }[] = [
  { value: 'fng-friendly', label: 'FNG-friendly' },
  { value: 'holiday', label: 'Holiday' },
  { value: 'q-school', label: 'Q-school' },
  { value: 'birthday-q', label: 'Birthday Q' },
  { value: 'ruck', label: 'Ruck' },
  { value: 'honor', label: 'Honor' },
];

export const EQUIPMENT_OPTIONS: { value: BeatdownEquipment; label: string }[] = [
  { value: 'bodyweight', label: 'Bodyweight' },
  { value: 'coupon', label: 'Coupon' },
  { value: 'sandbag', label: 'Sandbag' },
  { value: 'kettlebell', label: 'Kettlebell' },
  { value: 'sled', label: 'Sled' },
];

// ---------------------------------------------------------------------------
// Fallback drafts
// ---------------------------------------------------------------------------

/**
 * Why a response carries a template draft instead of an AI-written one.
 * Declared once and consumed by the generate and regenerate routes, the
 * response types and the builder UI. The public never sees the billing
 * cause: `ai_model_unavailable` covers it (and anything else that takes the
 * model offline for more than a blip) without naming credits.
 * - `ai_model_busy`        — transient: rate limit, overload, 5xx, timeout, or
 *                            no usable draft this time (refusal, max_tokens)
 * - `ai_model_unavailable` — the owner must act: credit, key, permission, or a
 *                            request the API rejects (bad parameter, model not available)
 * Classified in src/lib/claude.ts (classifyClaudeError).
 */
export const FALLBACK_REASONS = ['ai_model_busy', 'ai_model_unavailable'] as const;

export type FallbackReason = (typeof FALLBACK_REASONS)[number];

/** Shown near any draft that came back with a fallback reason. */
export const FALLBACK_NOTICE =
  'The AI model is unavailable right now. This is a template draft built from the Exicon, not an AI-written beatdown. Try again later for a full draft.';

/** Tolerant parse for client code reading a response it does not control. */
export function normalizeFallbackReason(raw: unknown): FallbackReason | null {
  return typeof raw === 'string' && (FALLBACK_REASONS as readonly string[]).includes(raw)
    ? (raw as FallbackReason)
    : null;
}

/** Honest 503 for routes that cannot serve a template fallback. */
export const AI_UNAVAILABLE_MESSAGE =
  'The AI model is unavailable right now. Please try again later.';

// ---------------------------------------------------------------------------
// Intel — what the builder learned from the backblast archive, shaped for the
// client. v2 read all of this and showed the Q none of it; v3 puts it on the
// page. Nothing here is withheld from generation: it informs, it does not gate.
// ---------------------------------------------------------------------------

/**
 * How much the archive actually supports a draft for this AO.
 * - `strong` — enough events on file AND a per-AO intel block to draw on
 * - `thin`   — too few events, or no intel block, so the region doc carries it
 * - `region` — no AO selected at all; there is no terrain or local voice
 */
export type IntelConfidence = 'strong' | 'thin' | 'region';

/**
 * The window the exercise-usage view is measured over. Declared once: the
 * query bound, the pure usage math, the prompt and every UI label read these.
 */
export const USAGE_WINDOW_WEEKS = 6;
export const USAGE_WINDOW_DAYS = USAGE_WINDOW_WEEKS * 7;
export const USAGE_WINDOW_LABEL = `last ${USAGE_WINDOW_WEEKS} weeks`;
/** How far before the window to look for "dormant favorites" (about 6 months). */
export const USAGE_LOOKBACK_DAYS = 183;
/** Length of the "worth a try" list. */
export const WORTH_TRY_COUNT = 8;

/** One row of the usage list: an Exicon exercise and how many beatdowns used it. */
export interface UsageEntry {
  term: string;
  /** Backblasts in the window that used the term (not raw mentions). */
  used: number;
  /** ISO date (YYYY-MM-DD) of the most recent backblast using it. */
  last_used: string | null;
}

/**
 * An exercise NOT run in the window that is worth working in.
 * - `dormant` — used in the six months before the window, not in it
 * - `unseen`  — not seen in the window or the lookback at all
 */
export interface WorthTryEntry {
  term: string;
  /** Short Exicon description, trimmed for display. */
  description: string;
  basis: 'dormant' | 'unseen';
}

export interface UsageSummary {
  /** What the counts were measured over: the AO, or the whole region. */
  scope: 'ao' | 'region';
  /** The AO's display name, or 'Region-wide'. A fallback is flagged by `fell_back_to_region`. */
  scope_label: string;
  /** The AO the Q asked about, if any, even when the data fell back to region. */
  requested_ao: string | null;
  /** True when the AO had no backblasts in the window so region-wide was used. */
  fell_back_to_region: boolean;
  /** Backblasts in the window for this scope: the denominator for `used`. */
  backblasts: number;
  /** Every exercise used at least once, most used to least used. */
  entries: UsageEntry[];
  /** Exercises not run in the window, in display order. */
  worth_a_try: WorthTryEntry[];
}

/** A backblast read into the prompt as an excerpt, for the Q to audit. */
export interface IntelSource {
  event_date: string | null;
  q_name: string | null;
  title: string | null;
}

export interface BeatdownIntel {
  ao_display_name: string | null;
  confidence: IntelConfidence;
  /** Backblasts on file for this AO across the whole archive. */
  on_file: number;
  knowledge_version: number | null;
  knowledge_generated_at: string | null;
  source_event_count: number | null;
  /**
   * True when a knowledge row exists but is past KNOWLEDGE_STALE_DAYS, so
   * generation has dropped it and is running on the raw backblast window.
   * Absent knowledge is not stale — it is absent.
   */
  knowledge_stale: boolean;
  ao_intel: AoIntel | null;
  usage: UsageSummary;
  sources: IntelSource[];
}

/** Body of a successful POST /api/beatdown/generate. */
export interface GenerateBeatdownResponse extends BeatdownDraft {
  generation_ms: number;
  model: string;
  knowledge_version: number | null;
  intel: BeatdownIntel;
  /** Present only when `sections` is a template draft, not model output. */
  fallback_reason?: FallbackReason;
}

/** Body of a successful POST /api/beatdown/regenerate-section. */
export interface RegenerateSectionResponse {
  section: 'warmup' | 'thang' | 'cot';
  data: BeatdownSections['warmup'] | BeatdownSections['thang'] | BeatdownSections['cot'];
  generation_ms: number;
  model: string;
  fallback_reason?: FallbackReason;
}

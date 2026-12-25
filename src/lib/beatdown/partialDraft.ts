import type { BeatdownExerciseItem } from '@/types/beatdown';

/**
 * Reading a draft while the model is still writing it. The reply is one JSON
 * object that arrives a few characters at a time; this turns whatever has
 * arrived into the part of the draft that is already finished, so the builder
 * can show the beatdown filling in instead of a wait. Client-safe.
 *
 * What is shown here is a preview. The finished reply still goes through
 * readDraft (parse + content guard) before it becomes the draft.
 */

// ---------------------------------------------------------------------------
// A JSON reader that stops where the text stops
// ---------------------------------------------------------------------------

interface Parsed {
  value: unknown;
  /** False when the value was cut off by the end of the text. */
  done: boolean;
}

const NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const LITERALS: [string, unknown][] = [
  ['true', true],
  ['false', false],
  ['null', null],
];

class Reader {
  private pos = 0;
  constructor(private readonly text: string) {}

  private skipSpace(): void {
    while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) this.pos += 1;
  }

  private atEnd(): boolean {
    return this.pos >= this.text.length;
  }

  /** A finished string, or null when it is cut off or malformed. */
  private readString(): string | null {
    const start = this.pos;
    let i = start + 1;
    while (i < this.text.length) {
      const ch = this.text[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        try {
          const value = JSON.parse(this.text.slice(start, i + 1)) as string;
          this.pos = i + 1;
          return value;
        } catch {
          return null;
        }
      }
      i += 1;
    }
    return null;
  }

  /**
   * The next value, as far as it goes. Null when nothing of it can be used:
   * a scalar that is cut off (a half-written string, a number that may have
   * more digits coming) or text that is not JSON.
   */
  readValue(): Parsed | null {
    this.skipSpace();
    if (this.atEnd()) return null;
    const ch = this.text[this.pos];

    if (ch === '{') return this.readObject();
    if (ch === '[') return this.readArray();
    if (ch === '"') {
      const value = this.readString();
      return value === null ? null : { value, done: true };
    }

    for (const [word, value] of LITERALS) {
      if (this.text.startsWith(word, this.pos)) {
        this.pos += word.length;
        return { value, done: true };
      }
    }

    NUMBER.lastIndex = this.pos;
    const match = NUMBER.exec(this.text);
    if (match) {
      // "4" at the very end may be the start of "45": wait for what follows.
      if (this.pos + match[0].length >= this.text.length) return null;
      this.pos += match[0].length;
      return { value: Number(match[0]), done: true };
    }
    return null;
  }

  /** Keeps every finished member, and a nested object or list as far as it goes. */
  private readObject(): Parsed {
    const value: Record<string, unknown> = {};
    this.pos += 1;
    for (;;) {
      this.skipSpace();
      if (this.atEnd()) return { value, done: false };
      if (this.text[this.pos] === '}') {
        this.pos += 1;
        return { value, done: true };
      }
      if (this.text[this.pos] !== '"') return { value, done: false };
      const key = this.readString();
      if (key === null) return { value, done: false };
      this.skipSpace();
      if (this.atEnd() || this.text[this.pos] !== ':') return { value, done: false };
      this.pos += 1;

      const member = this.readValue();
      if (member === null) return { value, done: false };
      value[key] = member.value;
      if (!member.done) return { value, done: false };

      this.skipSpace();
      if (this.atEnd()) return { value, done: false };
      if (this.text[this.pos] === ',') {
        this.pos += 1;
        continue;
      }
      if (this.text[this.pos] === '}') {
        this.pos += 1;
        return { value, done: true };
      }
      return { value, done: false };
    }
  }

  /** Keeps finished elements only: the one being written is left out. */
  private readArray(): Parsed {
    const value: unknown[] = [];
    this.pos += 1;
    for (;;) {
      this.skipSpace();
      if (this.atEnd()) return { value, done: false };
      if (this.text[this.pos] === ']') {
        this.pos += 1;
        return { value, done: true };
      }
      const element = this.readValue();
      if (element === null || !element.done) return { value, done: false };
      value.push(element.value);

      this.skipSpace();
      if (this.atEnd()) return { value, done: false };
      if (this.text[this.pos] === ',') {
        this.pos += 1;
        continue;
      }
      if (this.text[this.pos] === ']') {
        this.pos += 1;
        return { value, done: true };
      }
      return { value, done: false };
    }
  }
}

/**
 * Parse as much of a JSON object as has arrived. Never throws. Returns
 * undefined when there is no object yet. Whatever it returns is a subset of
 * what the finished text will parse to: nothing is guessed.
 */
export function parsePartialJson(text: string): unknown {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  return new Reader(text.slice(start)).readValue()?.value;
}

// ---------------------------------------------------------------------------
// The draft so far
// ---------------------------------------------------------------------------

/** The finished parts of a draft that is still being written. */
export interface PartialBeatdownDraft {
  title?: string;
  summary?: string;
  /** COT talking points finished so far. */
  cot?: string[];
  warmup?: BeatdownExerciseItem[];
  format_note?: string;
  thang?: BeatdownExerciseItem[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** A real line of text: the same bar the content guard sets (isPlaceholder). */
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 2 ? value : undefined;
}

function items(section: unknown): BeatdownExerciseItem[] | undefined {
  const list = record(section)?.items;
  if (!Array.isArray(list)) return undefined;
  const out: BeatdownExerciseItem[] = [];
  for (const raw of list) {
    const item = record(raw);
    const exercise = text(item?.exercise);
    if (!item || !exercise) continue;
    out.push({
      exercise,
      reps: typeof item.reps === 'string' ? item.reps : '',
      note: typeof item.note === 'string' ? item.note : '',
      ...(typeof item.source === 'string' ? { source: item.source } : {}),
    });
  }
  return out;
}

export function partialDraft(replyText: string): PartialBeatdownDraft {
  const root = record(parsePartialJson(replyText));
  if (!root) return {};
  const sections = record(root.sections);
  const header = record(sections?.header);
  const points = record(sections?.cot)?.talking_points;

  const draft: PartialBeatdownDraft = {};
  const title = text(root.title) ?? text(header?.title);
  if (title) draft.title = title;
  const summary = text(header?.summary);
  if (summary) draft.summary = summary;
  if (Array.isArray(points)) draft.cot = points.map(text).filter((p): p is string => Boolean(p));
  const warmup = items(sections?.warmup);
  if (warmup) draft.warmup = warmup;
  const formatNote = text(record(sections?.thang)?.format_note);
  if (formatNote) draft.format_note = formatNote;
  const thang = items(sections?.thang);
  if (thang) draft.thang = thang;
  return draft;
}

/** Equal for two partial drafts that would look the same on screen. */
export function partialDraftKey(draft: PartialBeatdownDraft): string {
  return JSON.stringify(draft);
}

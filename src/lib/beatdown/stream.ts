import type { PartialBeatdownDraft } from '@/lib/beatdown/partialDraft';
import type { BeatdownIntel, GenerateBeatdownResponse } from '@/types/beatdown';

/**
 * The wire format for a draft that is shown while it is being written: one
 * JSON event per line (NDJSON). The generate route writes it, the builder
 * page reads it. Client-safe.
 *
 * - `intel`: what the draft is being written against, sent before the model
 *   is called.
 * - `partial`: the finished parts of the draft so far. A preview.
 * - `done`: the final response, exactly what the non-streaming route returns
 *   (the checked draft, or the template draft with its fallback reason).
 * - `error`: nothing could be served.
 */
export type GenerateStreamEvent =
  | { type: 'intel'; intel: BeatdownIntel }
  | { type: 'partial'; draft: PartialBeatdownDraft }
  | { type: 'done'; payload: GenerateBeatdownResponse }
  | { type: 'error'; message: string };

const EVENT_TYPES: readonly GenerateStreamEvent['type'][] = ['intel', 'partial', 'done', 'error'];

/** Sent as the request's Accept header to ask for the stream, and as the reply's Content-Type. */
export const BEATDOWN_STREAM_CONTENT_TYPE = 'application/x-ndjson';

export function wantsDraftStream(request: Request): boolean {
  return (request.headers.get('accept') ?? '').includes(BEATDOWN_STREAM_CONTENT_TYPE);
}

/** One event, one line. JSON.stringify escapes line breaks inside strings. */
export function encodeStreamEvent(event: GenerateStreamEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/**
 * Turns the reply's text chunks back into events. Chunks can end anywhere, so
 * a line is only read once its newline has arrived (or the stream has ended).
 * A line that is not a known event is skipped.
 */
export function createStreamDecoder(onEvent: (event: GenerateStreamEvent) => void): {
  push: (chunk: string) => void;
  end: () => void;
} {
  let buffer = '';

  const read = (line: string) => {
    if (!line.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    const type = (parsed as { type?: unknown } | null)?.type;
    if (parsed && typeof parsed === 'object' && EVENT_TYPES.includes(type as GenerateStreamEvent['type'])) {
      onEvent(parsed as GenerateStreamEvent);
    }
  };

  return {
    push(chunk) {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        read(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    },
    end() {
      read(buffer);
      buffer = '';
    },
  };
}

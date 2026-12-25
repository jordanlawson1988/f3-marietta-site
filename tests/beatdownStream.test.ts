import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  BEATDOWN_STREAM_CONTENT_TYPE,
  createStreamDecoder,
  encodeStreamEvent,
  wantsDraftStream,
  type GenerateStreamEvent,
} from "../src/lib/beatdown/stream";

const PARTIAL: GenerateStreamEvent = { type: "partial", draft: { title: "Stairway to Spartacus", cot: ["Count-o-rama.\nName-o-rama."] } };
const ERROR: GenerateStreamEvent = { type: "error", message: "Generation failed. Please try again." };

function decodeAll(chunks: string[]): GenerateStreamEvent[] {
  const events: GenerateStreamEvent[] = [];
  const decoder = createStreamDecoder((e) => events.push(e));
  for (const chunk of chunks) decoder.push(chunk);
  decoder.end();
  return events;
}

test("an event is one line, even when its text holds line breaks", () => {
  const line = encodeStreamEvent(PARTIAL);
  assert.ok(line.endsWith("\n"));
  assert.equal(line.trimEnd().includes("\n"), false);
  assert.deepEqual(JSON.parse(line), PARTIAL);
});

test("decoder: events arrive whole however the bytes are split", () => {
  const wire = encodeStreamEvent(PARTIAL) + encodeStreamEvent(ERROR);
  assert.deepEqual(decodeAll([wire]), [PARTIAL, ERROR]);
  for (let cut = 1; cut < wire.length; cut++) {
    assert.deepEqual(decodeAll([wire.slice(0, cut), wire.slice(cut)]), [PARTIAL, ERROR], `cut at ${cut}`);
  }
  assert.deepEqual(decodeAll([...wire]), [PARTIAL, ERROR], "one character at a time");
});

test("decoder: a last line with no newline still counts, blank and broken lines are skipped", () => {
  assert.deepEqual(decodeAll([encodeStreamEvent(PARTIAL).trimEnd()]), [PARTIAL]);
  assert.deepEqual(decodeAll(["\n\n", encodeStreamEvent(ERROR), "\n"]), [ERROR]);
  assert.deepEqual(decodeAll(["not json\n", encodeStreamEvent(ERROR), '{"type":"mystery"}\n', '"a string"\n']), [ERROR]);
  assert.deepEqual(decodeAll(['{"type":"partial","draft":{"ti']), [], "a cut-off line is dropped, not guessed");
});

test("only a client that asks for the stream gets one", () => {
  const withAccept = (accept?: string) => new Request("https://x.test/api/beatdown/generate", { method: "POST", headers: accept ? { accept } : {} });
  assert.equal(wantsDraftStream(withAccept(BEATDOWN_STREAM_CONTENT_TYPE)), true);
  assert.equal(wantsDraftStream(withAccept(`application/json, ${BEATDOWN_STREAM_CONTENT_TYPE}`)), true);
  assert.equal(wantsDraftStream(withAccept("application/json")), false);
  assert.equal(wantsDraftStream(withAccept("*/*")), false);
  assert.equal(wantsDraftStream(withAccept()), false);
});

test("the route streams with the shared helpers and still checks the finished draft", () => {
  const route = readFileSync("src/app/api/beatdown/generate/route.ts", "utf8");
  assert.match(route, /wantsDraftStream\(request\)/);
  assert.match(route, /encodeStreamEvent\(/);
  assert.match(route, /partialDraft\(/);
  assert.match(route, /readDraft\(result\.text\)/, "the preview never replaces the checked draft");
  assert.match(route, /no-transform/);
});

test("the builder page asks for the stream and reads it with the shared decoder", () => {
  const page = readFileSync("src/app/beatdown-builder/BeatdownBuilderClient.tsx", "utf8");
  assert.match(page, /BEATDOWN_STREAM_CONTENT_TYPE/);
  assert.match(page, /createStreamDecoder\(/);
});

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  knowledgeFingerprint,
  shouldRebuildKnowledge,
  type KnowledgeSourceEvent,
} from "../src/lib/beatdown/knowledgeSource";

function event(i: number, text = `Backblast ${i}: merkins and a mosey.`): KnowledgeSourceEvent {
  return { event_date: `2026-12-${String((i % 28) + 1).padStart(2, "0")}`, q_name: `Q${i}`, ao_display_name: "The Battlefield", content_text: text };
}
const many = (n: number, from = 0) => Array.from({ length: n }, (_, i) => event(from + i));

test("fingerprint: same events give the same value, in a stable hex form", () => {
  const a = knowledgeFingerprint(many(5));
  assert.equal(a, knowledgeFingerprint(many(5)));
  assert.match(a, /^[0-9a-f]{64}$/);
});

test("fingerprint: an edited backblast changes it even though the count is the same", () => {
  const before = many(5);
  const after = many(5);
  after[2] = event(2, "Backblast 2: the Q rewrote this one.");
  assert.notEqual(knowledgeFingerprint(before), knowledgeFingerprint(after));
});

test("fingerprint: text past what the prompt reads does not count", () => {
  const long = "x".repeat(900);
  assert.equal(
    knowledgeFingerprint([event(1, `${long}tail one`)]),
    knowledgeFingerprint([event(1, `${long}tail two`)]),
  );
});

test("rebuild: nothing stored yet", () => {
  assert.deepEqual(shouldRebuildKnowledge(null, many(3), false), { rebuild: true });
});

test("rebuild: skipped when the same backblasts were already read", () => {
  const events = many(4);
  const latest = { source_event_count: 4, source_fingerprint: knowledgeFingerprint(events) };
  assert.deepEqual(shouldRebuildKnowledge(latest, events, false), { rebuild: false, reason: "no_new_backblasts" });
});

test("rebuild: an edit triggers it though the count did not move", () => {
  const events = many(4);
  const latest = { source_event_count: 4, source_fingerprint: knowledgeFingerprint(events) };
  const edited = [...events];
  edited[0] = event(0, "Edited after the fact.");
  assert.deepEqual(shouldRebuildKnowledge(latest, edited, false), { rebuild: true });
});

test("rebuild: still triggers once the archive is past the 500 the job reads", () => {
  // The job reads the newest 500. Before and after a new backblast lands the
  // count is 500 both times; only the content differs.
  const before = many(500, 0);
  const after = [event(999), ...before.slice(0, 499)];
  const latest = { source_event_count: 500, source_fingerprint: knowledgeFingerprint(before) };
  assert.equal(after.length, before.length);
  assert.deepEqual(shouldRebuildKnowledge(latest, after, false), { rebuild: true });
});

test("rebuild: a row from before fingerprints falls back to the count", () => {
  const events = many(4);
  assert.deepEqual(
    shouldRebuildKnowledge({ source_event_count: 4, source_fingerprint: null }, events, false),
    { rebuild: false, reason: "no_new_backblasts" },
  );
  assert.deepEqual(
    shouldRebuildKnowledge({ source_event_count: 3, source_fingerprint: null }, events, false),
    { rebuild: true },
  );
});

test("rebuild: force always rebuilds", () => {
  const events = many(4);
  const latest = { source_event_count: 4, source_fingerprint: knowledgeFingerprint(events) };
  assert.deepEqual(shouldRebuildKnowledge(latest, events, true), { rebuild: true });
});

test("the job stores the fingerprint and decides with shouldRebuildKnowledge", () => {
  const src = readFileSync("src/lib/beatdown/buildKnowledge.ts", "utf8");
  assert.match(src, /shouldRebuildKnowledge\(/);
  assert.match(src, /source_fingerprint/);
  assert.doesNotMatch(src, /source_event_count === events\.length/);
});

test("the prompt and the fingerprint read the same number of characters", () => {
  const prompt = readFileSync("src/lib/beatdown/prompts/marietta-knowledge.ts", "utf8");
  assert.match(prompt, /KNOWLEDGE_EVENT_CHARS/);
  assert.doesNotMatch(prompt, /slice\(0, 900\)/);
});

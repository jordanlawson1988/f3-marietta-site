import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  KNOWLEDGE_MIN_REBUILD_DAYS,
  KNOWLEDGE_STALE_DAYS,
  knowledgeFingerprint,
  shouldRebuildKnowledge,
  type KnowledgeSourceEvent,
  type StoredKnowledgeSource,
} from "../src/lib/beatdown/knowledgeSource";

function event(i: number, text = `Backblast ${i}: merkins and a mosey.`): KnowledgeSourceEvent {
  return { event_date: `2026-12-${String((i % 28) + 1).padStart(2, "0")}`, q_name: `Q${i}`, ao_display_name: "The Battlefield", content_text: text };
}
const many = (n: number, from = 0) => Array.from({ length: n }, (_, i) => event(from + i));

const NOW = new Date("2026-12-25T07:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 3600 * 1000).toISOString();
/** The stored row for a rebuild that read `events`, `age` days before NOW. */
const stored = (events: KnowledgeSourceEvent[], age = 30): StoredKnowledgeSource => ({
  source_event_count: events.length,
  source_fingerprint: knowledgeFingerprint(events),
  generated_at: daysAgo(age),
});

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
  assert.deepEqual(shouldRebuildKnowledge(stored(events), events, false, NOW), { rebuild: false, reason: "no_new_backblasts" });
});

test("rebuild: an edit triggers it though the count did not move", () => {
  const events = many(4);
  const edited = [...events];
  edited[0] = event(0, "Edited after the fact.");
  assert.deepEqual(shouldRebuildKnowledge(stored(events), edited, false, NOW), { rebuild: true });
});

test("rebuild: still triggers once the archive is past the 500 the job reads", () => {
  // The job reads the newest 500. Before and after a new backblast lands the
  // count is 500 both times; only the content differs.
  const before = many(500, 0);
  const after = [event(999), ...before.slice(0, 499)];
  assert.equal(after.length, before.length);
  assert.deepEqual(shouldRebuildKnowledge(stored(before), after, false, NOW), { rebuild: true });
});

test("rebuild: a row from before fingerprints falls back to the count", () => {
  const events = many(4);
  assert.deepEqual(
    shouldRebuildKnowledge({ source_event_count: 4, source_fingerprint: null, generated_at: daysAgo(30) }, events, false, NOW),
    { rebuild: false, reason: "no_new_backblasts" },
  );
  assert.deepEqual(
    shouldRebuildKnowledge({ source_event_count: 3, source_fingerprint: null, generated_at: daysAgo(30) }, events, false, NOW),
    { rebuild: true },
  );
});

test("rebuild: force always rebuilds", () => {
  const events = many(4);
  assert.deepEqual(shouldRebuildKnowledge(stored(events), events, true, NOW), { rebuild: true });
  // ...including inside the weekly wait.
  assert.deepEqual(shouldRebuildKnowledge(stored(events, 1), many(5), true, NOW), { rebuild: true });
});

// --- once a week ----------------------------------------------------------
// Each rebuild is one Opus call over the whole archive (about 20 cents at 220
// backblasts). Run every night a backblast lands, that is most of a $5 month.

test("rebuild: new backblasts inside a week of the last rebuild wait", () => {
  assert.equal(KNOWLEDGE_MIN_REBUILD_DAYS, 7);
  const before = many(4);
  assert.deepEqual(shouldRebuildKnowledge(stored(before, 1), many(5), false, NOW), { rebuild: false, reason: "rebuilt_recently" });
  assert.deepEqual(shouldRebuildKnowledge(stored(before, 6.9), many(5), false, NOW), { rebuild: false, reason: "rebuilt_recently" });
});

test("rebuild: a week after the last one, new backblasts trigger it", () => {
  assert.deepEqual(shouldRebuildKnowledge(stored(many(4), 7), many(5), false, NOW), { rebuild: true });
});

test("rebuild: a stored row with no readable date does not block rebuilds for good", () => {
  const latest = { ...stored(many(4)), generated_at: "not a date" };
  assert.deepEqual(shouldRebuildKnowledge(latest, many(5), false, NOW), { rebuild: true });
});

test("the weekly wait leaves a retry before the builder stops trusting the document", () => {
  assert.ok(KNOWLEDGE_MIN_REBUILD_DAYS * 2 <= KNOWLEDGE_STALE_DAYS);
  // One declaration: the builder reads the same cutoff.
  const context = readFileSync("src/lib/beatdown/buildContext.ts", "utf8");
  assert.doesNotMatch(context, /const KNOWLEDGE_STALE_DAYS\s*=/);
  assert.match(context, /KNOWLEDGE_STALE_DAYS/);
});

test("the scheduled rebuild checks the month's budget before the model call", () => {
  const src = readFileSync("src/lib/beatdown/buildKnowledge.ts", "utf8");
  assert.match(src, /isAiMonthSpent\(/);
  assert.ok(src.indexOf("isAiMonthSpent(") < src.indexOf("callClaude("), "budget check must come before the model call");
  assert.match(src, /generated_at/);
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

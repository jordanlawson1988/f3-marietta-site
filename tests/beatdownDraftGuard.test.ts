import { test } from "node:test";
import { strict as assert } from "node:assert";
import { fixtureDraft } from "./fixtures/beatdown";
import {
  DraftParseError,
  UnusableDraftError,
  checkDraft,
  checkSection,
  isPlaceholder,
  readDraft,
  readSection,
} from "../src/lib/beatdown/draftGuard";
import type { BeatdownDraft } from "../src/types/beatdown";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function unusable(draft: BeatdownDraft): string {
  const result = checkDraft(draft);
  assert.equal(result.ok, false, "expected the draft to be unusable");
  return result.ok ? "" : result.reason;
}

test("placeholders: empty, whitespace, or one or two characters", () => {
  for (const v of ["", "   ", "x", " x ", "ab", undefined, null, 7]) {
    assert.equal(isPlaceholder(v), true, JSON.stringify(v));
  }
  for (const v of ["SSH", "Merkins", "BOM"]) {
    assert.equal(isPlaceholder(v), false, v);
  }
});

test("a complete draft passes unchanged", () => {
  const result = checkDraft(fixtureDraft);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok && result.draft, fixtureDraft);
});

test("the empty COT seen in live junk-tail drafts is unusable", () => {
  const d = clone(fixtureDraft);
  d.sections.cot = { talking_points: [], notes: "" };
  assert.match(unusable(d), /cot/i);
});

test("a placeholder talking point is unusable", () => {
  const d = clone(fixtureDraft);
  d.sections.cot = { talking_points: ["x"], notes: "x" };
  assert.match(unusable(d), /talking point/i);
});

test("an empty warmup or thang is unusable", () => {
  const noWarmup = clone(fixtureDraft);
  noWarmup.sections.warmup.items = [];
  assert.match(unusable(noWarmup), /warmup/);

  const noThang = clone(fixtureDraft);
  noThang.sections.thang.items = [];
  assert.match(unusable(noThang), /thang/);
});

test("a placeholder exercise name or title is unusable", () => {
  const badExercise = clone(fixtureDraft);
  badExercise.sections.thang.items[1].exercise = "x";
  assert.match(unusable(badExercise), /exercise/);

  const badTitle = clone(fixtureDraft);
  badTitle.title = " ";
  assert.match(unusable(badTitle), /title/);
});

test("a non-array list is unusable, not a crash", () => {
  const d = clone(fixtureDraft) as unknown as { sections: { cot: { talking_points: unknown } } };
  d.sections.cot.talking_points = "Count-o-rama";
  assert.equal(checkDraft(d as unknown as BeatdownDraft).ok, false);
});

test("a placeholder format_note or notes is blanked, not rejected, and the input is not mutated", () => {
  const d = clone(fixtureDraft);
  d.sections.thang.format_note = "x";
  d.sections.cot.notes = "ab";
  const result = checkDraft(d);
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.draft.sections.thang.format_note, "");
  assert.equal(result.ok && result.draft.sections.cot.notes, "");
  assert.equal(d.sections.thang.format_note, "x");
});

test("sections are checked on their own for regenerate", () => {
  assert.equal(checkSection("cot", { talking_points: [], notes: "" }).ok, false);
  assert.equal(checkSection("warmup", { items: [] }).ok, false);
  const thang = checkSection("thang", { items: fixtureDraft.sections.thang.items, format_note: "x" });
  assert.equal(thang.ok, true);
  assert.deepEqual(thang.ok && thang.data, { items: fixtureDraft.sections.thang.items, format_note: "" });
});

test("readDraft: bad JSON or a missing section is a parse error; junk content is unusable", () => {
  assert.throws(() => readDraft('{"title": "half'), DraftParseError);
  assert.throws(() => readDraft('{"title":"x","sections":{}}'), DraftParseError);
  const junk = clone(fixtureDraft);
  junk.sections.cot.talking_points = [];
  assert.throws(() => readDraft(JSON.stringify(junk)), UnusableDraftError);
  assert.deepEqual(readDraft(JSON.stringify(fixtureDraft)), fixtureDraft);
});

test("readSection: bad JSON is a parse error; junk content is unusable", () => {
  assert.throws(() => readSection("{", "cot"), DraftParseError);
  assert.throws(() => readSection("[]", "cot"), DraftParseError);
  assert.throws(() => readSection('{"talking_points":["x"],"notes":""}', "cot"), UnusableDraftError);
  assert.deepEqual(readSection('{"talking_points":["Count-o-rama"],"notes":"x"}', "cot"), {
    talking_points: ["Count-o-rama"],
    notes: "",
  });
});

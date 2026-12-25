import { test } from "node:test";
import { strict as assert } from "node:assert";
import { parsePartialJson, partialDraft, partialDraftKey } from "../src/lib/beatdown/partialDraft";

const FULL = {
  title: "Stairway to Spartacus",
  sections: {
    header: { title: "Stairway to Spartacus", ao_name: "The Battlefield", length_min: 45, summary: "Coupons, then 11s on the \"stairs\"." },
    cot: { talking_points: ["Count-o-rama and Name-o-rama.", "Joshua 1:9."], notes: "Close with prayer." },
    warmup: {
      items: [
        { exercise: "SSH", reps: "x 20 IC", note: "", source: "exicon" },
        { exercise: "Imperial Walkers", reps: "x 15 IC", note: "Slow count", source: "ao_history" },
      ],
    },
    thang: {
      format_note: "Two rounds, then the stairs.",
      items: [
        { exercise: "Coupon Curls", reps: "x 20", note: "", source: "exicon" },
        { exercise: "Merkins", reps: "x 11 → 1", note: "", source: "ao_history" },
        { exercise: "Squats", reps: "x 1 → 11", note: "", source: "exicon" },
      ],
    },
  },
};
const TEXT = JSON.stringify(FULL);

// --- the generic parser ---------------------------------------------------

test("partial JSON: a complete document parses to itself", () => {
  assert.deepEqual(parsePartialJson(TEXT), FULL);
  assert.deepEqual(parsePartialJson(JSON.stringify(FULL, null, 2)), FULL);
});

test("partial JSON: nothing usable yet", () => {
  for (const text of ["", "   ", "{", '{"ti', '{"title"', '{"title":', '{"title":"Stair']) {
    const value = parsePartialJson(text);
    assert.ok(value === undefined || JSON.stringify(value) === "{}", `${JSON.stringify(text)} -> ${JSON.stringify(value)}`);
  }
});

test("partial JSON: a half-written string or number is left out, a finished one is kept", () => {
  assert.deepEqual(parsePartialJson('{"a":"done","b":"half'), { a: "done" });
  assert.deepEqual(parsePartialJson('{"a":4'), {}, "4 could be the start of 45");
  assert.deepEqual(parsePartialJson('{"a":45,'), { a: 45 });
  assert.deepEqual(parsePartialJson('{"a":45}'), { a: 45 });
  assert.deepEqual(parsePartialJson('{"a":tru'), {});
  assert.deepEqual(parsePartialJson('{"a":true,"b":nul'), { a: true });
  assert.deepEqual(parsePartialJson('{"a":null,"b":false}'), { a: null, b: false });
});

test("partial JSON: a list keeps its finished elements and drops the one being written", () => {
  assert.deepEqual(parsePartialJson('{"items":["one","two","thr'), { items: ["one", "two"] });
  assert.deepEqual(parsePartialJson('{"items":[{"exercise":"SSH","reps":"x 20"},{"exercise":"Merk'), {
    items: [{ exercise: "SSH", reps: "x 20" }],
  });
  assert.deepEqual(parsePartialJson('{"items":[{"exercise":"SSH","reps":"x 20"},{"exercise":"Merkins"'), {
    items: [{ exercise: "SSH", reps: "x 20" }],
  });
  assert.deepEqual(parsePartialJson('{"items":['), { items: [] });
});

test("partial JSON: a nested object is kept with what it has so far", () => {
  assert.deepEqual(parsePartialJson('{"sections":{"header":{"title":"T","ao_name":"The Batt'), {
    sections: { header: { title: "T" } },
  });
});

test("partial JSON: escapes and unicode inside strings", () => {
  assert.deepEqual(parsePartialJson('{"a":"say \\"hi\\"","b":"x \\u2192 y","c":"line\\nbreak","d":"tail\\'), {
    a: 'say "hi"',
    b: "x → y",
    c: "line\nbreak",
  });
});

test("partial JSON: text before the object is skipped, garbage never throws", () => {
  assert.deepEqual(parsePartialJson('```json\n{"a":1}'), { a: 1 });
  for (const junk of ["]", "nope", '{"a" 1}', '{"a":1 "b":2}', "{,}", '{"a":[1,,2]}', "\u0000{"]) {
    assert.doesNotThrow(() => parsePartialJson(junk), junk);
  }
});

test("partial JSON: every prefix of a real draft parses, and never invents a value", () => {
  // The property the live preview rests on: whatever has arrived so far reads
  // as a subset of the finished draft.
  const isSubset = (part: unknown, whole: unknown): boolean => {
    if (Array.isArray(part)) {
      return Array.isArray(whole) && part.length <= whole.length && part.every((v, i) => isSubset(v, whole[i]));
    }
    if (part && typeof part === "object") {
      if (!whole || typeof whole !== "object" || Array.isArray(whole)) return false;
      return Object.entries(part).every(([k, v]) => k in (whole as object) && isSubset(v, (whole as Record<string, unknown>)[k]));
    }
    return part === whole;
  };
  for (let i = 0; i <= TEXT.length; i++) {
    const value = parsePartialJson(TEXT.slice(0, i));
    if (value === undefined) continue;
    assert.ok(isSubset(value, FULL), `prefix of ${i} characters: ${JSON.stringify(value)}`);
  }
});

// --- the draft view of it -------------------------------------------------

test("partial draft: empty until something has arrived", () => {
  assert.deepEqual(partialDraft(""), {});
  assert.deepEqual(partialDraft('{"title":"Stair'), {});
});

test("partial draft: fills in the order the model writes it", () => {
  const upTo = (marker: string) => TEXT.slice(0, TEXT.indexOf(marker) + marker.length);

  const header = partialDraft(upTo('stairs\\"."'));
  assert.equal(header.title, "Stairway to Spartacus");
  assert.equal(header.summary, 'Coupons, then 11s on the "stairs".');
  assert.equal(header.cot, undefined);

  const cot = partialDraft(upTo('"Count-o-rama and Name-o-rama."'));
  assert.deepEqual(cot.cot, ["Count-o-rama and Name-o-rama."]);
  assert.equal(cot.warmup, undefined);

  const warmup = partialDraft(upTo('"source":"exicon"}'));
  assert.deepEqual(warmup.warmup, [{ exercise: "SSH", reps: "x 20 IC", note: "", source: "exicon" }]);
  assert.deepEqual(warmup.cot, ["Count-o-rama and Name-o-rama.", "Joshua 1:9."]);
  assert.equal(warmup.thang, undefined);

  const done = partialDraft(TEXT);
  assert.equal(done.thang?.length, 3);
  assert.equal(done.format_note, "Two rounds, then the stairs.");
  assert.equal(done.warmup?.length, 2);
});

test("partial draft: placeholder exercises and wrong shapes are never shown", () => {
  const draft = partialDraft(
    JSON.stringify({
      title: 7,
      sections: {
        cot: { talking_points: ["x", "A real point.", 3] },
        warmup: { items: [{ exercise: "x", reps: "x 10" }, { exercise: "Merkins" }, "nope", { exercise: "Squats", reps: 5 }] },
        thang: "not an object",
      },
    }),
  );
  assert.equal(draft.title, undefined);
  assert.deepEqual(draft.cot, ["A real point."]);
  assert.deepEqual(draft.warmup, [
    { exercise: "Merkins", reps: "", note: "" },
    { exercise: "Squats", reps: "", note: "" },
  ]);
  assert.equal(draft.thang, undefined);
});

test("partial draft key: changes only when something new can be shown", () => {
  const a = partialDraft(TEXT.slice(0, TEXT.indexOf('"Joshua')));
  const b = partialDraft(TEXT.slice(0, TEXT.indexOf('"Joshua') + 5));
  const c = partialDraft(TEXT.slice(0, TEXT.indexOf('"Joshua 1:9."') + 13));
  assert.equal(partialDraftKey(a), partialDraftKey(b), "a half-written talking point shows nothing new");
  assert.notEqual(partialDraftKey(b), partialDraftKey(c));
});

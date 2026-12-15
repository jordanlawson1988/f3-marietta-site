import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  computeUsage,
  computeUsageSafe,
  emptyUsage,
  isoWeekIndex,
  lookbackStart,
  windowStart,
  type UsageEvent,
} from "../src/lib/beatdown/usage";
import {
  USAGE_WINDOW_DAYS,
  USAGE_LOOKBACK_DAYS,
  USAGE_WINDOW_LABEL,
  WORTH_TRY_COUNT,
} from "../src/types/beatdown";
import type { GlossaryEntry } from "../data/f3Glossary";

const TODAY = "2026-12-15";

function entry(term: string, extra: Partial<GlossaryEntry> = {}): GlossaryEntry {
  return {
    id: term.toLowerCase().replace(/\W+/g, "-"),
    term,
    shortDescription: `A description of ${term} that is long enough to count.`,
    category: "Legs",
    ...extra,
  };
}

function ev(date: string | Date | null, text: string, ao: string | null = "The Battlefield"): UsageEvent {
  return { event_date: date, ao_display_name: ao, content_text: text };
}

const EXICON: GlossaryEntry[] = [
  entry("Merkin", { category: "Arms" }),
  entry("Burpee", { category: "Cardio" }),
  entry("Squat"),
  entry("Bear Crawl"),
  entry("AB"), // too short, skipped
];

test("window constants: 6 weeks is 42 days and the label says so", () => {
  assert.equal(USAGE_WINDOW_DAYS, 42);
  assert.match(USAGE_WINDOW_LABEL, /6 weeks/);
  assert.equal(WORTH_TRY_COUNT, 8);
});

test("windowStart is 41 days back so the window spans exactly 42 days including today", () => {
  assert.equal(windowStart(TODAY), "2026-11-04");
  // lookback begins USAGE_LOOKBACK_DAYS before the window starts
  const ms = Date.parse(windowStart(TODAY)) - Date.parse(lookbackStart(TODAY));
  assert.equal(ms / 86_400_000, USAGE_LOOKBACK_DAYS);
});

test("only backblasts dated inside the window are counted", () => {
  const events = [
    ev("2026-12-15", "Merkins"), // today, in
    ev("2026-11-04", "Merkins"), // first day of the window, in
    ev("2026-11-03", "Merkins"), // one day before, out
    ev("2026-12-16", "Merkins"), // future, out
    ev(null, "Merkins"), // undated, out
  ];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: null, today: TODAY });
  assert.equal(usage.backblasts, 2);
  assert.equal(usage.entries.find((e) => e.term === "Merkin")?.used, 2);
});

test("Date objects from the driver are accepted as event dates", () => {
  const usage = computeUsage({
    events: [ev(new Date("2026-12-10T00:00:00Z"), "Burpees")],
    exicon: EXICON,
    aoDisplayName: null,
    today: TODAY,
  });
  assert.equal(usage.backblasts, 1);
  assert.equal(usage.entries[0].last_used, "2026-12-10");
});

test("count is backblasts that used the term, not raw mentions", () => {
  const events = [
    ev("2026-12-10", "Merkins, more merkins, and MERKIN again"),
    ev("2026-12-08", "Burpees"),
  ];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: null, today: TODAY });
  assert.equal(usage.entries.find((e) => e.term === "Merkin")?.used, 1);
});

test("sorted most used to least used, ties by most recent, then alphabetical", () => {
  const events = [
    ev("2026-12-10", "Merkins and Burpees and Squats"),
    ev("2026-12-12", "Merkins and Squats"),
    ev("2026-12-14", "Bear Crawl"),
    ev("2026-12-14", "Merkins"),
  ];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: null, today: TODAY });
  // Merkin 3, Squat 2, then Bear Crawl (1, 12-14) beats Burpee (1, 12-10) on recency.
  assert.deepEqual(
    usage.entries.map((e) => [e.term, e.used]),
    [["Merkin", 3], ["Squat", 2], ["Bear Crawl", 1], ["Burpee", 1]]
  );
});

test("a full tie on count and date falls back to alphabetical", () => {
  const events = [ev("2026-12-14", "Squats and Burpees and Merkins")];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: null, today: TODAY });
  assert.deepEqual(usage.entries.map((e) => e.term), ["Burpee", "Merkin", "Squat"]);
});

test("every exercise used at least once is listed, uncapped", () => {
  const many = Array.from({ length: 40 }, (_, i) => entry(`Move${String.fromCharCode(65 + (i % 26))}${i}x`));
  const text = many.map((m) => m.term).join(", ");
  const usage = computeUsage({ events: [ev("2026-12-14", text)], exicon: many, aoDisplayName: null, today: TODAY });
  assert.equal(usage.entries.length, 40);
});

test("singular and plural Exicon entries fold into one row, keeping the singular", () => {
  const exicon = [entry("Mountain Climbers"), entry("Mountain Climber"), entry("LBCs"), entry("LBC")];
  const events = [
    ev("2026-12-14", "Mountain Climbers and LBCs"),
    ev("2026-12-12", "More Mountain Climbers"),
  ];
  const usage = computeUsage({ events, exicon, aoDisplayName: null, today: TODAY });
  assert.deepEqual(
    usage.entries.map((e) => [e.term, e.used]).sort(),
    [["LBC", 1], ["Mountain Climber", 2]]
  );
});

test("matching is word-bounded, case-insensitive and skips terms under 3 characters", () => {
  const events = [ev("2026-12-14", "We admired the burpeetastic sunrise. AB work. squats")];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: null, today: TODAY });
  assert.deepEqual(usage.entries.map((e) => e.term), ["Squat"]);
});

test("a selected AO scopes the count to that AO's backblasts", () => {
  const events = [
    ev("2026-12-14", "Merkins", "The Battlefield"),
    ev("2026-12-13", "Burpees", "Black Ops"),
    ev("2026-12-12", "Merkins", "Black Ops"),
  ];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: "The Battlefield", today: TODAY });
  assert.equal(usage.scope, "ao");
  assert.equal(usage.scope_label, "The Battlefield");
  assert.equal(usage.backblasts, 1);
  assert.equal(usage.fell_back_to_region, false);
  assert.deepEqual(usage.entries.map((e) => e.term), ["Merkin"]);
});

test("an AO with nothing in the window falls back to region-wide and says so", () => {
  const events = [
    ev("2026-12-13", "Burpees", "Black Ops"),
    ev("2026-12-12", "Merkins", "Black Ops"),
    ev("2026-01-05", "Squats", "The Battlefield"), // old, outside the window
  ];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: "The Battlefield", today: TODAY });
  assert.equal(usage.scope, "region");
  assert.equal(usage.fell_back_to_region, true);
  assert.equal(usage.requested_ao, "The Battlefield");
  assert.equal(usage.backblasts, 2);
  assert.match(usage.scope_label, /region/i);
});

test("no AO selected is region scope without a fallback flag", () => {
  const usage = computeUsage({ events: [ev("2026-12-14", "Merkins")], exicon: EXICON, aoDisplayName: null, today: TODAY });
  assert.equal(usage.scope, "region");
  assert.equal(usage.fell_back_to_region, false);
  assert.equal(usage.requested_ao, null);
});

test("an empty archive yields empty lists instead of throwing", () => {
  const usage = computeUsage({ events: [], exicon: EXICON, aoDisplayName: null, today: TODAY });
  assert.equal(usage.backblasts, 0);
  assert.deepEqual(usage.entries, []);
});

// ---- worth a try ----------------------------------------------------------

const BIG: GlossaryEntry[] = Array.from({ length: 60 }, (_, i) =>
  entry(`Exercise ${String.fromCharCode(97 + (i % 26))}${i}`, { category: i % 2 ? "Legs" : "Core" })
);

test("worth-a-try never includes anything used in the window", () => {
  const events = [ev("2026-12-14", "Exercise a0, Exercise b1, Exercise c2")];
  const usage = computeUsage({ events, exicon: BIG, aoDisplayName: null, today: TODAY });
  const names = usage.worth_a_try.map((w) => w.term);
  for (const used of ["Exercise a0", "Exercise b1", "Exercise c2"]) {
    assert.ok(!names.includes(used), `${used} was used in the window`);
  }
});

test("worth-a-try is capped at WORTH_TRY_COUNT and carries descriptions", () => {
  const usage = computeUsage({ events: [ev("2026-12-14", "chatter")], exicon: BIG, aoDisplayName: null, today: TODAY });
  assert.equal(usage.worth_a_try.length, WORTH_TRY_COUNT);
  for (const w of usage.worth_a_try) assert.ok(w.description.length > 0);
});

test("dormant favorites come first, ranked by their earlier count", () => {
  const events = [
    ev("2026-12-14", "chatter only"),
    // earlier than the window (before 2026-11-04) but inside the lookback
    ev("2026-09-01", "Exercise a0 and Exercise b1"),
    ev("2026-09-08", "Exercise b1"),
    ev("2026-09-15", "Exercise b1 and Exercise c2"),
  ];
  const usage = computeUsage({ events, exicon: BIG, aoDisplayName: null, today: TODAY });
  const top = usage.worth_a_try.slice(0, 3).map((w) => [w.term, w.basis]);
  assert.deepEqual(top, [
    ["Exercise b1", "dormant"],
    ["Exercise c2", "dormant"], // ties with a0 on count, more recent
    ["Exercise a0", "dormant"],
  ]);
  assert.equal(usage.worth_a_try[3].basis, "unseen");
});

test("something used in the window is not dormant even if it was also used earlier", () => {
  const events = [
    ev("2026-12-14", "Exercise a0"),
    ev("2026-09-01", "Exercise a0 and Exercise b1"),
  ];
  const usage = computeUsage({ events, exicon: BIG, aoDisplayName: null, today: TODAY });
  const names = usage.worth_a_try.map((w) => w.term);
  assert.ok(!names.includes("Exercise a0"));
  assert.equal(usage.worth_a_try[0].term, "Exercise b1");
});

test("events older than the lookback do not make an exercise dormant", () => {
  const events = [ev("2026-12-14", "chatter"), ev("2025-01-01", "Exercise a0")];
  const usage = computeUsage({ events, exicon: BIG, aoDisplayName: null, today: TODAY });
  assert.ok(usage.worth_a_try.every((w) => w.basis === "unseen"));
});

test("unseen top-up skips routine and format entries and entries with no real description", () => {
  const exicon = [
    entry("Real One", { category: "Legs" }),
    entry("Eleven Ladder", { category: "Routine" }),
    entry("Mixtape", { category: "Music" }),
    entry("Format Thing", { category: "Workouts" }),
    entry("Tagged Routine", { category: undefined, keywords: ["Routine"] }),
    entry("Stub", { shortDescription: "" }),
    entry("21s Format", { category: undefined }),
    entry("Plain Move", { category: undefined }),
  ];
  const usage = computeUsage({ events: [ev("2026-12-14", "chatter")], exicon, aoDisplayName: null, today: TODAY });
  const names = usage.worth_a_try.map((w) => w.term);
  assert.deepEqual(names.sort(), ["Plain Move", "Real One"]);
});

test("exercise-tagged entries are preferred over untagged ones", () => {
  const exicon = [
    ...Array.from({ length: 10 }, (_, i) => entry(`Tagged ${i}`, { category: "Legs" })),
    ...Array.from({ length: 10 }, (_, i) => entry(`Untagged ${i}`, { category: undefined })),
  ];
  const usage = computeUsage({ events: [ev("2026-12-14", "chatter")], exicon, aoDisplayName: null, today: TODAY });
  assert.ok(usage.worth_a_try.every((w) => w.term.startsWith("Tagged")));
});

test("the selection is deterministic for a given week and rotates the next week", () => {
  const events = [ev("2026-12-14", "chatter")];
  const run = (today: string) =>
    computeUsage({ events, exicon: BIG, aoDisplayName: null, today }).worth_a_try.map((w) => w.term);
  // 2026-12-14 (Mon) through 2026-12-20 (Sun) share ISO week 51.
  assert.deepEqual(run("2026-12-14"), run("2026-12-15"));
  assert.deepEqual(run("2026-12-15"), run("2026-12-20"));
  assert.notDeepEqual(run("2026-12-15"), run("2026-12-22"));
});

test("isoWeekIndex changes on Monday and is stable inside a week", () => {
  assert.equal(isoWeekIndex("2026-12-14"), isoWeekIndex("2026-12-20"));
  assert.notEqual(isoWeekIndex("2026-12-20"), isoWeekIndex("2026-12-21"));
  // Year boundary: 2026-12-28 and 2027-01-03 are the same ISO week (53 of 2026).
  assert.equal(isoWeekIndex("2026-12-28"), isoWeekIndex("2027-01-03"));
});

test("a scarce pool returns what exists without repeating", () => {
  const exicon = [entry("Only One")];
  const usage = computeUsage({ events: [ev("2026-12-14", "chatter")], exicon, aoDisplayName: null, today: TODAY });
  assert.deepEqual(usage.worth_a_try.map((w) => w.term), ["Only One"]);
});

test("worth-a-try respects AO scope: a term used only at another AO is unseen here", () => {
  const events = [
    ev("2026-12-14", "Merkins", "The Battlefield"),
    ev("2026-12-13", "Burpees", "Black Ops"),
  ];
  const usage = computeUsage({ events, exicon: EXICON, aoDisplayName: "The Battlefield", today: TODAY });
  assert.ok(usage.worth_a_try.map((w) => w.term).includes("Burpee"));
  assert.ok(!usage.worth_a_try.map((w) => w.term).includes("Merkin"));
});

// ---- real-exercise rule, stability, degradation ----------------------------

const MIXED: GlossaryEntry[] = [
  entry("Merkin", { category: "Arms" }),
  entry("Plain Untagged", { category: undefined }),
  entry("Amrap Format", { category: "Workouts" }),
  entry("Dora Format", { category: "Routine" }),
  entry("Tape Music", { category: "Music" }),
  entry("21s Format", { category: undefined }),
  entry("No Desc", { shortDescription: "" }),
];

test("the usage list applies the same real-exercise rule as worth-a-try", () => {
  const text = "Merkins, Plain Untagged, Amrap Format, Dora Format, Tape Music, 21s Format, No Desc";
  const usage = computeUsage({ events: [ev("2026-12-14", text)], exicon: MIXED, aoDisplayName: null, today: TODAY });
  assert.deepEqual(usage.entries.map((e) => e.term).sort(), ["Merkin", "Plain Untagged"]);
});

test("untagged real exercises are kept in the usage list", () => {
  const usage = computeUsage({ events: [ev("2026-12-14", "Plain Untagged")], exicon: MIXED, aoDisplayName: null, today: TODAY });
  assert.deepEqual(usage.entries.map((e) => e.term), ["Plain Untagged"]);
});

test("dormant favorites exclude formats and routines", () => {
  const events = [
    ev("2026-12-14", "chatter"),
    ev("2026-09-01", "Amrap Format, Dora Format, Tape Music, Merkins"),
  ];
  const usage = computeUsage({ events, exicon: MIXED, aoDisplayName: null, today: TODAY });
  assert.deepEqual(usage.worth_a_try.filter((w) => w.basis === "dormant").map((w) => w.term), ["Merkin"]);
});

test("the unseen list does not shift when an unrelated term is used mid-week", () => {
  const before = computeUsage({ events: [ev("2026-12-14", "chatter")], exicon: BIG, aoDisplayName: null, today: TODAY });
  const picked = new Set(before.worth_a_try.map((w) => w.term));
  const other = BIG.find((e) => !picked.has(e.term))!;
  const after = computeUsage({
    events: [ev("2026-12-14", "chatter"), ev("2026-12-15", other.term)],
    exicon: BIG,
    aoDisplayName: null,
    today: "2026-12-16",
  });
  assert.deepEqual(after.worth_a_try.map((w) => w.term), before.worth_a_try.map((w) => w.term));
});

test("a pool of exactly the list size still reorders week to week", () => {
  const eight = BIG.slice(0, WORTH_TRY_COUNT);
  const run = (today: string) =>
    computeUsage({ events: [ev("2026-12-14", "chatter")], exicon: eight, aoDisplayName: null, today }).worth_a_try.map((w) => w.term);
  assert.equal(run("2026-12-15").length, 8);
  assert.notDeepEqual(run("2026-12-15"), run("2026-12-22"));
});

test("emptyUsage is a valid, empty summary", () => {
  const u = emptyUsage("The Battlefield");
  assert.deepEqual([u.entries, u.worth_a_try, u.backblasts], [[], [], 0]);
  assert.equal(u.requested_ao, "The Battlefield");
});

test("computeUsageSafe degrades to empty usage instead of throwing", () => {
  const bad = { events: null, exicon: EXICON, aoDisplayName: "The Battlefield", today: TODAY } as unknown as Parameters<typeof computeUsage>[0];
  assert.throws(() => computeUsage(bad));
  const u = computeUsageSafe(bad);
  assert.deepEqual(u.entries, []);
  assert.equal(u.requested_ao, "The Battlefield");
});

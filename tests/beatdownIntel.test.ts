import { test } from "node:test";
import { strict as assert } from "node:assert";
import { shapeIntel, THIN_HISTORY_THRESHOLD } from "../src/lib/beatdown/intel";
import type { AoIntel, UsageSummary } from "../src/types/beatdown";

const KNOWLEDGE = { id: 37, generated_at: "2026-08-20T07:02:00.000Z", source_event_count: 124 };

const AO_INTEL: AoIntel = {
  top_exercises: ["Merkin", "Squat"],
  common_formats: ["11s on the back hill"],
  voice_samples: ["The gloom delivered."],
};

function usageSummary(overrides: Partial<UsageSummary> = {}): UsageSummary {
  return {
    window_days: 42,
    scope: "region",
    scope_label: "Region-wide",
    requested_ao: null,
    fell_back_to_region: false,
    backblasts: 0,
    entries: [],
    worth_a_try: [],
    ...overrides,
  };
}

function recentRows(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    event_date: `2026-08-${String(i + 1).padStart(2, "0")}`,
    q_name: "Hammer",
    title: `Backblast ${i + 1}`,
  }));
}

test("no AO selected reports region scope", () => {
  const intel = shapeIntel({
    aoDisplayName: null,
    onFile: 124,
    knowledge: KNOWLEDGE,
    aoIntel: null,
    usage: usageSummary(),
    recent: recentRows(20),
  });
  assert.equal(intel.confidence, "region");
  assert.equal(intel.ao_display_name, null);
});

test("an AO under the threshold reports thin history", () => {
  const intel = shapeIntel({
    aoDisplayName: "CSAUP",
    onFile: THIN_HISTORY_THRESHOLD - 1,
    knowledge: KNOWLEDGE,
    aoIntel: AO_INTEL,
    usage: usageSummary(),
    recent: recentRows(4),
  });
  assert.equal(intel.confidence, "thin");
});

test("an AO with events on file but no intel block still reports thin", () => {
  const intel = shapeIntel({
    aoDisplayName: "Black Ops",
    onFile: 22,
    knowledge: KNOWLEDGE,
    aoIntel: null,
    usage: usageSummary(),
    recent: recentRows(10),
  });
  assert.equal(intel.confidence, "thin");
});

test("strong history carries knowledge provenance", () => {
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: KNOWLEDGE,
    aoIntel: AO_INTEL,
    usage: usageSummary(),
    recent: recentRows(10),
  });
  assert.equal(intel.confidence, "strong");
  assert.equal(intel.knowledge_version, 37);
  assert.equal(intel.source_event_count, 124);
  assert.equal(intel.knowledge_generated_at, KNOWLEDGE.generated_at);
});

test("the usage summary is passed through whole, counts and denominator intact", () => {
  const usage = usageSummary({
    scope: "ao",
    scope_label: "The Battlefield",
    requested_ao: "The Battlefield",
    backblasts: 26,
    entries: [
      { term: "Merkin", used: 9, last_used: "2026-12-10" },
      { term: "Squat", used: 7, last_used: null },
    ],
    worth_a_try: [{ term: "Bear Crawl", description: "Crawl on all fours.", basis: "unseen" }],
  });
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: KNOWLEDGE,
    aoIntel: AO_INTEL,
    usage,
    recent: recentRows(10),
  });
  assert.deepEqual(intel.usage, usage);
  assert.equal(intel.usage.entries[0].used, 9);
  assert.equal(intel.usage.backblasts, 26);
});

test("the payload has no lock vocabulary and no legacy ledger field", () => {
  const intel = shapeIntel({
    aoDisplayName: null,
    onFile: 5,
    knowledge: KNOWLEDGE,
    aoIntel: null,
    usage: usageSummary(),
    recent: recentRows(3),
  });
  assert.equal("ledger" in intel, false);
  assert.equal("window" in intel, false);
  assert.doesNotMatch(JSON.stringify(intel), /lock/i);
});

test("sources are the excerpts read, separate from the usage window", () => {
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: KNOWLEDGE,
    aoIntel: AO_INTEL,
    usage: usageSummary({ backblasts: 26 }),
    recent: recentRows(10),
  });
  assert.equal(intel.sources.length, 10);
  assert.equal(intel.usage.backblasts, 26);
  assert.equal(intel.on_file, 41);
});

test("a missing knowledge row degrades instead of throwing", () => {
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: null,
    aoIntel: null,
    usage: usageSummary(),
    recent: recentRows(10),
  });
  assert.equal(intel.knowledge_version, null);
  assert.equal(intel.knowledge_generated_at, null);
  assert.equal(intel.source_event_count, null);
  assert.equal(intel.confidence, "thin");
});

test("sources are passed through for the Q to audit", () => {
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: KNOWLEDGE,
    aoIntel: AO_INTEL,
    usage: usageSummary(),
    recent: [{ event_date: "2026-08-15", q_name: "Hammer", title: "11s on the back hill" }],
  });
  assert.deepEqual(intel.sources, [
    { event_date: "2026-08-15", q_name: "Hammer", title: "11s on the back hill" },
  ]);
});

test("an empty archive yields empty usage rather than a crash", () => {
  const intel = shapeIntel({
    aoDisplayName: "The Last Stand",
    onFile: 0,
    knowledge: null,
    aoIntel: null,
    usage: usageSummary(),
    recent: [],
  });
  assert.equal(intel.on_file, 0);
  assert.deepEqual(intel.usage.entries, []);
  assert.deepEqual(intel.sources, []);
  assert.equal(intel.confidence, "thin");
});

test("a stale knowledge row is reported, not hidden", () => {
  // buildContext drops knowledge past KNOWLEDGE_STALE_DAYS, so generation runs
  // blind. The Q should be told that, not shown a version number that is not
  // actually feeding the draft.
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: { id: 34, generated_at: "2026-08-04T07:02:00.000Z", source_event_count: 118 },
    knowledgeStale: true,
    aoIntel: AO_INTEL,
    usage: usageSummary(),
    recent: recentRows(10),
  });
  assert.equal(intel.knowledge_version, 34);
  assert.equal(intel.knowledge_stale, true);
});

test("fresh knowledge is not flagged stale", () => {
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: KNOWLEDGE,
    knowledgeStale: false,
    aoIntel: AO_INTEL,
    usage: usageSummary(),
    recent: recentRows(10),
  });
  assert.equal(intel.knowledge_stale, false);
});

test("no knowledge row at all is not stale, it is absent", () => {
  const intel = shapeIntel({
    aoDisplayName: "The Battlefield",
    onFile: 41,
    knowledge: null,
    aoIntel: AO_INTEL,
    usage: usageSummary(),
    recent: recentRows(10),
  });
  assert.equal(intel.knowledge_version, null);
  assert.equal(intel.knowledge_stale, false);
});

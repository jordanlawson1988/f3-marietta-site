import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildUserPrompt, type UserPromptArgs } from "../src/lib/beatdown/prompts/user";
import { BEATDOWN_SYSTEM_INSTRUCTION } from "../src/lib/beatdown/prompts/system";
import type { BeatdownInputs, UsageSummary } from "../src/types/beatdown";

const INPUTS: BeatdownInputs = {
  ao_id: "ao-1",
  ao_display_name: "The Battlefield",
  focus: "full",
  theme: null,
  equipment: ["bodyweight"],
  famous_bd: null,
  q_notes: "",
  length_min: 60,
};

function usage(overrides: Partial<UsageSummary> = {}): UsageSummary {
  return {
    window_days: 42,
    scope: "ao",
    scope_label: "The Battlefield",
    requested_ao: "The Battlefield",
    fell_back_to_region: false,
    backblasts: 26,
    entries: [],
    worth_a_try: [],
    ...overrides,
  };
}

function baseArgs(overrides: Partial<UserPromptArgs> = {}): UserPromptArgs {
  return {
    inputs: INPUTS,
    aoContext: null,
    knowledgeContent: "Region knowledge doc",
    recentAtAo: [],
    exiconSubset: [],
    famousBdLibrary: [],
    selectedFamousBd: null,
    aoIntel: null,
    usage: usage(),
    ...overrides,
  };
}

test("AO intel block renders top exercises, formats, and voice samples", () => {
  const prompt = buildUserPrompt(
    baseArgs({
      aoIntel: {
        top_exercises: ["Merkins", "Bonnie Blairs"],
        common_formats: ["Dora", "Stations"],
        voice_samples: ["The gloom delivered."],
      },
    })
  );
  assert.match(prompt, /\[PINNED — AO Intel: The Battlefield/);
  assert.match(prompt, /Merkins/);
  assert.match(prompt, /Dora/);
  assert.match(prompt, /The gloom delivered\./);
});

test("AO intel block is omitted when no intel exists", () => {
  const prompt = buildUserPrompt(baseArgs());
  assert.doesNotMatch(prompt, /AO Intel/);
});

test("usage block lists exercises with counts against the window and last-used dates", () => {
  const prompt = buildUserPrompt(
    baseArgs({
      usage: usage({
        entries: [
          { term: "Merkin", used: 9, last_used: "2026-12-10" },
          { term: "11s", used: 2, last_used: "2026-12-01" },
        ],
      }),
    })
  );
  assert.match(prompt, /\[DYNAMIC — Exercise usage at The Battlefield, last 6 weeks \(26 backblasts\)/);
  assert.match(prompt, /- Merkin \(9 of 26, last on 2026-12-10\)/);
  assert.match(prompt, /- 11s \(2 of 26, last on 2026-12-01\)/);
});

test("usage block is labelled region-wide when no AO is selected", () => {
  const prompt = buildUserPrompt(
    baseArgs({
      inputs: { ...INPUTS, ao_id: null, ao_display_name: null },
      usage: usage({
        scope: "region",
        scope_label: "Region-wide",
        requested_ao: null,
        entries: [{ term: "Burpee", used: 3, last_used: "2026-12-10" }],
      }),
    })
  );
  assert.match(prompt, /Exercise usage across F3 Marietta, last 6 weeks/);
});

test("usage block says so when the AO had nothing in the window and region-wide data is shown", () => {
  const prompt = buildUserPrompt(
    baseArgs({
      usage: usage({
        scope: "region",
        scope_label: "Region-wide (no backblasts at The Battlefield in the window)",
        fell_back_to_region: true,
        entries: [{ term: "Burpee", used: 3, last_used: "2026-12-10" }],
      }),
    })
  );
  assert.match(prompt, /across F3 Marietta/);
  assert.match(prompt, /no backblasts at The Battlefield in the last 6 weeks/);
});

test("usage block shows only the top 20 entries", () => {
  const entries = Array.from({ length: 30 }, (_, i) => ({
    term: `Move ${i}`,
    used: 30 - i,
    last_used: "2026-12-10",
  }));
  const prompt = buildUserPrompt(baseArgs({ usage: usage({ entries }) }));
  assert.match(prompt, /- Move 19 \(/);
  assert.doesNotMatch(prompt, /- Move 20 \(/);
});

test("worth-a-try block lists exercises with descriptions", () => {
  const prompt = buildUserPrompt(
    baseArgs({
      usage: usage({
        worth_a_try: [
          { term: "Bear Crawl", description: "Crawl forward on hands and feet.", basis: "dormant" },
          { term: "Dolly", description: "Core work on your back.", basis: "unseen" },
        ],
      }),
    })
  );
  assert.match(prompt, /\[DYNAMIC — Not run in the last 6 weeks, worth working in\]/);
  assert.match(prompt, /- Bear Crawl: Crawl forward on hands and feet\./);
  assert.match(prompt, /- Dolly: Core work on your back\./);
});

test("guidance says nothing is off limits, favors variety, and asks for one to three fresh picks", () => {
  const prompt = buildUserPrompt(
    baseArgs({
      usage: usage({
        entries: [{ term: "Merkin", used: 9, last_used: "2026-12-10" }],
        worth_a_try: [{ term: "Dolly", description: "Core work on your back.", basis: "unseen" }],
      }),
    })
  );
  assert.match(prompt, /nothing is off limits/i);
  assert.match(prompt, /any exercise may be used/i);
  assert.match(prompt, /variety/i);
  assert.match(prompt, /one to three/i);
});

test("the prompt carries no avoid or lock language", () => {
  const prompt = buildUserPrompt(
    baseArgs({
      usage: usage({
        entries: [{ term: "Merkin", used: 9, last_used: "2026-12-10" }],
        worth_a_try: [{ term: "Dolly", description: "Core work on your back.", basis: "unseen" }],
      }),
    })
  );
  assert.doesNotMatch(prompt, /avoid|\block(s|ed)?\b|released|off-limits|do not use/i);
  assert.doesNotMatch(BEATDOWN_SYSTEM_INSTRUCTION, /avoid|\block(s|ed)?\b/i);
});

test("with no usage data at all, neither usage block nor guidance is emitted", () => {
  const prompt = buildUserPrompt(baseArgs());
  assert.doesNotMatch(prompt, /Exercise usage/);
  assert.doesNotMatch(prompt, /worth working in/);
  assert.doesNotMatch(prompt, /nothing is off limits/i);
});

test("system instruction scales to requested duration instead of hardcoding 45", () => {
  assert.doesNotMatch(BEATDOWN_SYSTEM_INSTRUCTION, /Total beatdown is 45 minutes/);
  assert.match(BEATDOWN_SYSTEM_INSTRUCTION, /requested length/i);
  assert.match(BEATDOWN_SYSTEM_INSTRUCTION, /history/i);
  assert.match(BEATDOWN_SYSTEM_INSTRUCTION, /variety/i);
});

test("existing prompt blocks are preserved", () => {
  const prompt = buildUserPrompt(baseArgs());
  assert.match(prompt, /\[PINNED — F3 Marietta Knowledge\]/);
  assert.match(prompt, /\[Q INPUTS\]/);
  assert.match(prompt, /Length: 60 minutes/);
});

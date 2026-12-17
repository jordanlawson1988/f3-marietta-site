import { test } from "node:test";
import { strict as assert } from "node:assert";
import { BEATDOWN_DRAFT_SCHEMA, BEATDOWN_SECTION_SCHEMAS } from "../src/lib/beatdown/schema";
import { BEATDOWN_SYSTEM_INSTRUCTION } from "../src/lib/beatdown/prompts/system";
import { buildRegeneratePrompt } from "../src/lib/beatdown/prompts/regenerate";
import { fixtureDraft, fixtureInputs } from "./fixtures/beatdown";

/**
 * Junk-tail regression. The model writes properties in schema order. When a
 * required field came after the long exercise lists, real drafts often ended in
 * filler for it ("format_note":"x", a COT of []). Long exercise lists go last.
 */
type Schema = Record<string, unknown>;

const keys = (s: Schema) => Object.keys((s.properties ?? {}) as Schema);
const prop = (s: Schema, k: string) => (s.properties as Record<string, Schema>)[k];

function isExerciseList(s: Schema): boolean {
  const items = s.items as Schema | undefined;
  return s.type === "array" && !!items && "exercise" in ((items.properties ?? {}) as Schema);
}

/** Every object: required in property order, and nothing after an exercise list. */
function orderProblems(s: Schema, path = "$"): string[] {
  const problems: string[] = [];
  if (s.type === "object") {
    const ks = keys(s);
    assert.deepEqual(s.required, ks, `${path}: required must list properties in order`);
    const listAt = ks.findIndex((k) => isExerciseList(prop(s, k)));
    if (listAt !== -1 && listAt !== ks.length - 1) {
      problems.push(`${path}: ${ks.slice(listAt + 1).join(", ")} after exercise list ${ks[listAt]}`);
    }
    if ("items" in ((s.properties ?? {}) as Schema) && ks.at(-1) !== "items") {
      problems.push(`${path}: items is not the last property`);
    }
    for (const k of ks) problems.push(...orderProblems(prop(s, k), `${path}.${k}`));
  }
  if (s.type === "array" && s.items) problems.push(...orderProblems(s.items as Schema, `${path}[]`));
  return problems;
}

test("junk-tail regression: no required field follows a long exercise list in the draft schema", () => {
  assert.deepEqual(orderProblems(BEATDOWN_DRAFT_SCHEMA), []);
});

test("junk-tail regression: sections are header, cot, warmup, thang, so the Thang list ends the draft", () => {
  const sections = prop(BEATDOWN_DRAFT_SCHEMA, "sections");
  assert.deepEqual(keys(BEATDOWN_DRAFT_SCHEMA), ["title", "sections"]);
  assert.deepEqual(keys(sections), ["header", "cot", "warmup", "thang"]);
  assert.deepEqual(keys(prop(sections, "thang")), ["format_note", "items"]);
});

test("junk-tail regression: the regenerate section schemas follow the same order", () => {
  for (const [name, schema] of Object.entries(BEATDOWN_SECTION_SCHEMAS)) {
    assert.deepEqual(orderProblems(schema, name), [], name);
  }
  assert.deepEqual(keys(BEATDOWN_SECTION_SCHEMAS.thang), ["format_note", "items"]);
  assert.deepEqual(keys(BEATDOWN_SECTION_SCHEMAS.cot), ["talking_points", "notes"]);
});

// ---------------------------------------------------------------------------
// The prompts describe the same key order as the schema
// ---------------------------------------------------------------------------

function assertInOrder(text: string, names: string[], label: string) {
  const at = names.map((n) => text.indexOf(`"${n}"`));
  for (const [i, pos] of at.entries()) assert.ok(pos !== -1, `${label}: "${names[i]}" missing`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, `${label}: expected ${names.join(" < ")}`);
}

test("junk-tail regression: the system prompt's # Schema block lists keys in schema order", () => {
  const block = BEATDOWN_SYSTEM_INSTRUCTION.slice(BEATDOWN_SYSTEM_INSTRUCTION.indexOf("# Schema"));
  const sections = prop(BEATDOWN_DRAFT_SCHEMA, "sections");
  assertInOrder(block, keys(sections), "sections");
  const thangLine = block.split("\n").find((l) => l.includes('"thang"')) ?? "";
  assertInOrder(thangLine, keys(prop(sections, "thang")), "thang");
});

test("junk-tail regression: the regenerate output shape lists keys in schema order", () => {
  const args = {
    inputs: fixtureInputs,
    aoContext: null,
    knowledgeContent: null,
    recentAtAo: [],
    exiconSubset: [],
    famousBdLibrary: [],
    selectedFamousBd: null,
    aoIntel: null,
    usage: {
      scope: "region" as const,
      scope_label: "Region-wide",
      requested_ao: null,
      fell_back_to_region: false,
      backblasts: 0,
      entries: [],
      worth_a_try: [],
    },
  };
  for (const section of ["warmup", "thang", "cot"] as const) {
    const { tail } = buildRegeneratePrompt(args, fixtureDraft, section);
    const shape = tail.slice(tail.indexOf("Output JSON in this exact shape:"));
    const topLevel = keys(BEATDOWN_SECTION_SCHEMAS[section]);
    assertInOrder(shape, topLevel, section);
  }
});

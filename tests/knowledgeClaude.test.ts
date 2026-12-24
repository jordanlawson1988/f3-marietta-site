import { test } from "node:test";
import { strict as assert } from "node:assert";
import { auditStructuredOutputSchema, forbiddenRequestKeys, validate } from "./helpers/jsonSchemaSubset";
import {
  KNOWLEDGE_JOB_BUDGET_MS,
  KNOWLEDGE_MIN_BUDGET_MS,
  buildKnowledgeRequest,
  knowledgeSchema,
  parseKnowledgeResponse,
  qualifyingAos,
} from "../src/lib/beatdown/knowledgeRequest";
import {
  KNOWLEDGE_MIN_AO_BACKBLASTS,
  KNOWLEDGE_SYSTEM_INSTRUCTION,
} from "../src/lib/beatdown/prompts/marietta-knowledge";
import { CLAUDE_OPUS_MODEL } from "../src/lib/constants/aiModels";
import { REFUSAL_FALLBACK_BETA } from "../src/lib/claude";

const INTEL = {
  top_exercises: ["Merkins", "Bear Crawl"],
  common_formats: ["11s"],
  voice_samples: ["The hill always wins."],
  crowd_pleasers: ["Dora 1-2-3"],
  recent_trends: ["More coupon work"],
};

const GOOD = {
  content: "# F3 Marietta\nHills, coupons and 11s.",
  per_ao_summary: { "The Battlefield": INTEL, "Iron Mountain": INTEL },
};

test("only AOs with enough backblasts get a summary slot", () => {
  const grouped = new Map<string, unknown[]>([
    ["The Battlefield", [1, 2, 3, 4]],
    ["Iron Mountain", [1, 2, 3]],
    ["The Pit", [1, 2]],
  ]);
  assert.equal(KNOWLEDGE_MIN_AO_BACKBLASTS, 3);
  assert.deepEqual(qualifyingAos(grouped), ["The Battlefield", "Iron Mountain"]);
});

test("the prompt's omit rule still reads '< 3 backblasts' and comes from the same constant", () => {
  assert.match(KNOWLEDGE_SYSTEM_INSTRUCTION, /If an AO has < 3 backblasts, omit it from per_ao_summary\./);
});

/** What the model sends: one entry per AO. Stored and read as GOOD. */
const WIRE = {
  content: GOOD.content,
  per_ao_summary: [
    { ao: "The Battlefield", ...INTEL },
    { ao: "Iron Mountain", ...INTEL },
  ],
};

test("the knowledge schema lists one entry per AO and fits structured outputs", () => {
  const schema = knowledgeSchema(["The Battlefield", "Iron Mountain"]);
  assert.deepEqual(auditStructuredOutputSchema(schema), []);
  assert.deepEqual(validate(schema, WIRE), []);

  const unknownAo = { ...WIRE, per_ao_summary: [{ ao: "The Pit", ...INTEL }] };
  assert.notDeepEqual(validate(schema, unknownAo), []);

  const missingField = { ...WIRE, per_ao_summary: [{ ao: "Iron Mountain", ...INTEL, recent_trends: undefined }] };
  assert.notDeepEqual(validate(schema, JSON.parse(JSON.stringify(missingField))), []);
});

test("the schema does not grow a block per AO (the API rejected that grammar as too large)", () => {
  // 2026-12-24: six AOs keyed as fixed properties got 400 "The compiled
  // grammar is too large". The intel block must appear once, whatever the count.
  const aos = Array.from({ length: 12 }, (_, i) => `AO ${i}`);
  const text = JSON.stringify(knowledgeSchema(aos));
  assert.equal(text.split('"top_exercises":{').length - 1, 1);
});

test("with no qualifying AOs the summary is an empty list", () => {
  const schema = knowledgeSchema([]);
  assert.deepEqual(auditStructuredOutputSchema(schema), []);
  assert.deepEqual(validate(schema, { content: "x", per_ao_summary: [] }), []);
});

test("the knowledge request is claude-opus-5-5 at medium effort with the schema and no sampling params", () => {
  const req = buildKnowledgeRequest("ARCHIVE", ["The Battlefield"]);
  assert.equal(req.model, CLAUDE_OPUS_MODEL);
  assert.equal(req.output_config?.effort, "medium");
  assert.deepEqual(req.output_config?.format, {
    type: "json_schema",
    schema: knowledgeSchema(["The Battlefield"]),
  });
  assert.deepEqual(forbiddenRequestKeys(req as unknown as Record<string, unknown>), []);
  assert.deepEqual(req.betas, [REFUSAL_FALLBACK_BETA]);
  assert.equal(req.fallbacks, "default");
  assert.ok(req.max_tokens >= 16_000, "room for medium-effort thinking plus the document");
});

test("the knowledge request carries the system prompt as-is and is not cached (daily job)", () => {
  const req = buildKnowledgeRequest("ARCHIVE", []);
  assert.equal(req.system, KNOWLEDGE_SYSTEM_INSTRUCTION);
  assert.deepEqual(req.messages, [{ role: "user", content: "ARCHIVE" }]);
  assert.doesNotMatch(JSON.stringify(req), /cache_control/);
});

test("parseKnowledgeResponse turns the model's list back into the stored per-AO map", () => {
  assert.deepEqual(parseKnowledgeResponse(JSON.stringify(WIRE)), GOOD);
  assert.deepEqual(parseKnowledgeResponse('{"content":"x","per_ao_summary":[]}'), { content: "x", per_ao_summary: {} });
  assert.throws(() => parseKnowledgeResponse('{"per_ao_summary":[]}'), /content/);
  assert.throws(() => parseKnowledgeResponse('{"content":"","per_ao_summary":[]}'), /content/);
  assert.throws(() => parseKnowledgeResponse('{"content":"x","per_ao_summary":{}}'), /per_ao_summary/);
  assert.throws(() => parseKnowledgeResponse('{"content":"x","per_ao_summary":[{"top_exercises":[]}]}'), /per_ao_summary/);
  assert.throws(() => parseKnowledgeResponse('{"content": "cut'));
});

test("the stored map never carries the ao key inside an AO's intel", () => {
  const parsed = parseKnowledgeResponse(JSON.stringify(WIRE));
  assert.equal("ao" in parsed.per_ao_summary["The Battlefield"], false);
});

test("the job budget fits the 300s maxDuration of both callers with time to spare", () => {
  assert.ok(KNOWLEDGE_JOB_BUDGET_MS <= 280_000);
  assert.ok(KNOWLEDGE_MIN_BUDGET_MS < KNOWLEDGE_JOB_BUDGET_MS);
});

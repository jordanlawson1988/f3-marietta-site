import { test } from "node:test";
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import Anthropic from "@anthropic-ai/sdk";
import { fixtureDraft } from "./fixtures/beatdown";
import { auditStructuredOutputSchema, forbiddenRequestKeys, validate } from "./helpers/jsonSchemaSubset";
import {
  BEATDOWN_DRAFT_SCHEMA,
  BEATDOWN_SECTION_SCHEMAS,
} from "../src/lib/beatdown/schema";
import {
  BEATDOWN_BUDGETS,
  beatdownDeadlineMs,
  buildGenerateRequest,
  buildRegenerateRequest,
  generateFallbackReason,
  regenerateFailure,
} from "../src/lib/beatdown/claudeRequests";
import { parseResponse } from "../src/lib/beatdown/parseResponse";
import { BEATDOWN_SYSTEM_INSTRUCTION } from "../src/lib/beatdown/prompts/system";
import { SOURCE_KINDS } from "../src/lib/beatdown/source";
import { CLAUDE_OPUS_MODEL } from "../src/lib/constants/aiModels";
import {
  REFUSAL_FALLBACK_BETA,
  ClaudeDeadlineError,
  ClaudeNotConfiguredError,
  ClaudeStopError,
} from "../src/lib/claude";
import { DraftParseError, UnusableDraftError } from "../src/lib/beatdown/draftGuard";
import type { BeatdownDraft } from "../src/types/beatdown";

/** What a model reply looks like: the fixture with every exercise attributed. */
const MODEL_DRAFT: BeatdownDraft = {
  ...fixtureDraft,
  sections: {
    ...fixtureDraft.sections,
    warmup: { items: fixtureDraft.sections.warmup.items.map((i) => ({ ...i, source: "region" })) },
    thang: {
      ...fixtureDraft.sections.thang,
      items: fixtureDraft.sections.thang.items.map((i) => ({ ...i, source: "fresh" })),
    },
  },
};

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** Walk into a JSON schema by property path. */
function at(schema: unknown, ...path: string[]): Record<string, unknown> {
  return path.reduce((node, key) => (node as Record<string, unknown>)[key], schema) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

test("the draft schema fits structured outputs: closed objects, all required, no unsupported keywords", () => {
  assert.deepEqual(auditStructuredOutputSchema(BEATDOWN_DRAFT_SCHEMA), []);
  for (const s of Object.values(BEATDOWN_SECTION_SCHEMAS)) {
    assert.deepEqual(auditStructuredOutputSchema(s), []);
  }
});

test("the draft schema accepts a known-good beatdown", () => {
  assert.deepEqual(validate(BEATDOWN_DRAFT_SCHEMA, MODEL_DRAFT), []);
});

test("the draft schema rejects drift from the BeatdownDraft shape", () => {
  const missingCot = clone(MODEL_DRAFT) as unknown as { sections: Record<string, unknown> };
  delete missingCot.sections.cot;
  assert.notDeepEqual(validate(BEATDOWN_DRAFT_SCHEMA, missingCot), []);

  const extraKey = clone(MODEL_DRAFT) as unknown as Record<string, unknown>;
  extraKey.mary = [];
  assert.notDeepEqual(validate(BEATDOWN_DRAFT_SCHEMA, extraKey), []);

  const badSource = clone(MODEL_DRAFT);
  badSource.sections.warmup.items[0].source = "vibes";
  assert.notDeepEqual(validate(BEATDOWN_DRAFT_SCHEMA, badSource), []);

  const stringLength = clone(MODEL_DRAFT) as unknown as { sections: { header: { length_min: unknown } } };
  stringLength.sections.header.length_min = "45";
  assert.notDeepEqual(validate(BEATDOWN_DRAFT_SCHEMA, stringLength), []);
});

test("the source enum is SOURCE_KINDS, not a second copy", () => {
  const source = at(BEATDOWN_SECTION_SCHEMAS.warmup, "properties", "items", "items", "properties", "source");
  assert.deepEqual(source.enum, [...SOURCE_KINDS]);
});

test("the section schemas are the same objects the draft schema uses", () => {
  const sections = at(BEATDOWN_DRAFT_SCHEMA, "properties", "sections", "properties");
  assert.equal(sections.warmup, BEATDOWN_SECTION_SCHEMAS.warmup);
  assert.equal(sections.thang, BEATDOWN_SECTION_SCHEMAS.thang);
  assert.equal(sections.cot, BEATDOWN_SECTION_SCHEMAS.cot);
  assert.deepEqual(validate(BEATDOWN_SECTION_SCHEMAS.thang, MODEL_DRAFT.sections.thang), []);
  assert.deepEqual(validate(BEATDOWN_SECTION_SCHEMAS.cot, MODEL_DRAFT.sections.cot), []);
});

test("parseResponse stays a second line of defense", () => {
  assert.deepEqual(parseResponse(JSON.stringify(MODEL_DRAFT)), MODEL_DRAFT);
  assert.throws(() => parseResponse('{"title":"x"}'), /Missing sections/);
  assert.throws(() => parseResponse('{"title":"x","sections":{"header":{},"warmup":{},"thang":{}}}'), /Missing section: cot/);
  assert.throws(() => parseResponse('{"sections":{}}'), /Missing title/);
  assert.throws(() => parseResponse('{"title": "half'));
});

// ---------------------------------------------------------------------------
// Request builders
// ---------------------------------------------------------------------------

test("generate asks claude-opus-5-5 at medium effort for the draft schema, with no sampling params", () => {
  const req = buildGenerateRequest("PROMPT", 45);
  assert.equal(req.model, CLAUDE_OPUS_MODEL);
  // Live low-effort drafts came back with an empty or "x" COT and format note.
  assert.equal(req.output_config?.effort, "medium");
  assert.deepEqual(req.output_config?.format, { type: "json_schema", schema: BEATDOWN_DRAFT_SCHEMA });
  assert.deepEqual(forbiddenRequestKeys(req as unknown as Record<string, unknown>), []);
  assert.deepEqual(req.messages, [{ role: "user", content: "PROMPT" }]);
});

test("generate opts into the server-side refusal fallback", () => {
  const req = buildGenerateRequest("PROMPT", 45);
  assert.deepEqual(req.betas, [REFUSAL_FALLBACK_BETA]);
  assert.equal(req.fallbacks, "default");
});

test("generate caches the system prompt, unchanged", () => {
  const req = buildGenerateRequest("PROMPT", 45);
  assert.deepEqual(req.system, [
    { type: "text", text: BEATDOWN_SYSTEM_INSTRUCTION, cache_control: { type: "ephemeral" } },
  ]);
});

test("generate leaves room for thinking and longer beatdowns get more output room", () => {
  const short = buildGenerateRequest("PROMPT", 30).max_tokens;
  const long = buildGenerateRequest("PROMPT", 120).max_tokens;
  assert.ok(short >= 8_000, `short=${short}`);
  assert.ok(long > short, `long=${long} short=${short}`);
});

test("regenerate asks for only the chosen section's schema", () => {
  for (const section of ["warmup", "thang", "cot"] as const) {
    const req = buildRegenerateRequest({ base: "BASE", tail: "TAIL" }, section);
    assert.equal(req.model, CLAUDE_OPUS_MODEL);
    assert.equal(req.output_config?.effort, "medium");
    assert.deepEqual(req.output_config?.format, { type: "json_schema", schema: BEATDOWN_SECTION_SCHEMAS[section] });
    assert.deepEqual(forbiddenRequestKeys(req as unknown as Record<string, unknown>), []);
    assert.equal(req.fallbacks, "default");
  }
});

test("regenerate caches the shared base prompt and keeps the volatile tail last", () => {
  const req = buildRegenerateRequest({ base: "BASE", tail: "TAIL" }, "thang");
  assert.deepEqual(req.messages, [
    {
      role: "user",
      content: [
        { type: "text", text: "BASE", cache_control: { type: "ephemeral" } },
        { type: "text", text: "TAIL" },
      ],
    },
  ]);
});

test("each builder route's budget matches its maxDuration and leaves time to answer", () => {
  assert.deepEqual(BEATDOWN_BUDGETS.generate, { maxDurationS: 120, routeBudgetMs: 100_000, minCallMs: 20_000 });
  assert.deepEqual(BEATDOWN_BUDGETS.regenerate, { maxDurationS: 60, routeBudgetMs: 50_000, minCallMs: 8_000 });
  const files = {
    generate: "src/app/api/beatdown/generate/route.ts",
    regenerate: "src/app/api/beatdown/regenerate-section/route.ts",
  } as const;
  for (const route of ["generate", "regenerate"] as const) {
    const b = BEATDOWN_BUDGETS[route];
    // Route segment config must be a literal, so check the file says the same number.
    const declared = /export const maxDuration = (\d+);/.exec(readFileSync(files[route], "utf8"));
    assert.equal(Number(declared?.[1]), b.maxDurationS, `${route} maxDuration`);
    assert.ok(b.maxDurationS * 1000 - b.routeBudgetMs >= 10_000, `${route} keeps a margin to serve the fallback`);
    assert.ok(b.minCallMs < b.routeBudgetMs);
  }
});

test("the model call is skipped when too little of the route budget is left", () => {
  const start = 1_000_000;
  for (const route of ["generate", "regenerate"] as const) {
    const { routeBudgetMs, minCallMs } = BEATDOWN_BUDGETS[route];
    assert.equal(beatdownDeadlineMs(route, start, start), routeBudgetMs);
    assert.equal(beatdownDeadlineMs(route, start, start + 5_000), routeBudgetMs - 5_000);
    assert.equal(beatdownDeadlineMs(route, start, start + routeBudgetMs - minCallMs), minCallMs);
    assert.equal(beatdownDeadlineMs(route, start, start + routeBudgetMs - minCallMs + 1), null);
  }
  // 90-minute beatdowns measured 36-38s: generate must still call with 40s left; regenerate must not.
  assert.equal(beatdownDeadlineMs("generate", start, start + 60_000), 40_000);
  assert.equal(beatdownDeadlineMs("regenerate", start, start + 60_000), null);
});

// ---------------------------------------------------------------------------
// Failure handling
// ---------------------------------------------------------------------------

const h = () => new Headers();
const errBody = (type: string) => ({ type: "error", error: { type, message: "x" } });

test("generate: refusal and max_tokens serve the template, never a parsed draft", () => {
  assert.equal(generateFallbackReason(new ClaudeStopError("refusal", "bio", "")), "ai_model_busy");
  assert.equal(generateFallbackReason(new ClaudeStopError("max_tokens", null, '{"title":')), "ai_model_busy");
});

test("generate: every API error that is not busy serves the template as unavailable", () => {
  const unavailable = [
    new Anthropic.PaymentRequiredError(402, errBody("billing_error"), undefined, h()),
    new Anthropic.BadRequestError(400, errBody("invalid_request_error"), undefined, h()),
    new Anthropic.NotFoundError(404, errBody("not_found_error"), undefined, h()),
    Anthropic.APIError.generate(418, errBody("teapot_error"), undefined, h()),
    new ClaudeNotConfiguredError(),
  ];
  for (const err of unavailable) {
    assert.equal(generateFallbackReason(err), "ai_model_unavailable", String(err));
  }
  assert.equal(generateFallbackReason(new ClaudeDeadlineError(1)), "ai_model_busy");
});

test("generate: a bad or junk draft after a 200 serves the template; only bugs are real errors", () => {
  assert.equal(generateFallbackReason(new DraftParseError(new SyntaxError("Unexpected end"))), "ai_model_busy");
  assert.equal(generateFallbackReason(new UnusableDraftError("cot has no talking points")), "ai_model_busy");
  assert.equal(generateFallbackReason(new TypeError("x is undefined")), null);
});

test("regenerate: refusal, max_tokens and account failures are the honest 503; busy is a template", () => {
  assert.equal(regenerateFailure(new ClaudeStopError("refusal", null, "")), "unavailable");
  assert.equal(regenerateFailure(new ClaudeStopError("max_tokens", null, "")), "unavailable");
  assert.equal(
    regenerateFailure(new Anthropic.AuthenticationError(401, errBody("authentication_error"), undefined, h())),
    "unavailable",
  );
  assert.equal(
    regenerateFailure(new Anthropic.OverloadedError(529, errBody("overloaded_error"), undefined, h())),
    "busy",
  );
  assert.equal(regenerateFailure(new TypeError("x is undefined")), "error");
});

test("regenerate: 400, 404, unknown statuses and unparseable JSON are the honest 503", () => {
  assert.equal(regenerateFailure(new Anthropic.BadRequestError(400, errBody("invalid_request_error"), undefined, h())), "unavailable");
  assert.equal(regenerateFailure(new Anthropic.NotFoundError(404, errBody("not_found_error"), undefined, h())), "unavailable");
  assert.equal(regenerateFailure(Anthropic.APIError.generate(418, errBody("teapot_error"), undefined, h())), "unavailable");
  assert.equal(regenerateFailure(new DraftParseError(new SyntaxError("bad json"))), "unavailable");
});

test("regenerate: a junk section falls back like a busy model", () => {
  assert.equal(regenerateFailure(new UnusableDraftError("cot has no talking points")), "busy");
});

test("the system prompt asks for real content in every field", () => {
  assert.match(BEATDOWN_SYSTEM_INSTRUCTION, /every field must carry real content/i);
  assert.match(BEATDOWN_SYSTEM_INSTRUCTION, /format_note explains the Thang's structure and timing/);
  assert.match(BEATDOWN_SYSTEM_INSTRUCTION, /three to six talking points/);
});

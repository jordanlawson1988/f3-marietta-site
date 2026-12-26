import { test } from "node:test";
import { strict as assert } from "node:assert";
import { forbiddenRequestKeys } from "./helpers/jsonSchemaSubset";
import {
  ASSISTANT_DEADLINE_MS,
  ASSISTANT_NO_ANSWER,
  assistantAnswer,
  buildAssistantRequest,
  buildAssistantSystem,
} from "../src/lib/assistant/claudeRequest";
import { CLAUDE_HAIKU_MODEL } from "../src/lib/constants/aiModels";
import { ClaudeStopError } from "../src/lib/claude";

const PERSONA = "You are the F3 Marietta assistant.";
const CONTEXT = "--- F3 GLOSSARY ENTRIES ---\nTerm: Merkin";

// The exact system text the route sent before the migration.
const WITH_CONTEXT = `${PERSONA}\n\n--- QUERY-SPECIFIC F3 CONTEXT ---\nWhen relevant, ground your answer in this retrieved content:\n${CONTEXT}`;
const WITHOUT_CONTEXT = `${PERSONA}\n\n--- QUERY-SPECIFIC F3 CONTEXT ---\nNo specific Lexicon/Exicon/Knowledge matches were retrieved for this query. Answer from your loaded F3 persona above. If the question isn't about F3, redirect per the Topic Boundary rules.`;

const joined = (blocks: { text: string }[]) => blocks.map((b) => b.text).join("");

test("the system text is unchanged, split after the persona so the persona can be cached", () => {
  const withCtx = buildAssistantSystem(PERSONA, CONTEXT);
  assert.equal(joined(withCtx), WITH_CONTEXT);
  assert.deepEqual(withCtx[0], { type: "text", text: PERSONA, cache_control: { type: "ephemeral" } });
  assert.equal(withCtx[1].cache_control, undefined, "retrieved context is volatile and goes last, uncached");

  assert.equal(joined(buildAssistantSystem(PERSONA, null)), WITHOUT_CONTEXT);
});

test("a missing persona sends no empty cached block", () => {
  const blocks = buildAssistantSystem("", CONTEXT);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].cache_control, undefined);
  assert.ok(blocks[0].text.length > 0);
});

test("the assistant asks claude-haiku-5-5 at low effort, with no sampling params and no fallback", () => {
  const req = buildAssistantRequest(PERSONA, CONTEXT, "what is a merkin?");
  assert.equal(req.model, CLAUDE_HAIKU_MODEL);
  assert.equal(req.output_config?.effort, "low");
  assert.equal(req.output_config?.format, undefined, "free-text answer: no JSON schema");
  assert.deepEqual(forbiddenRequestKeys(req as unknown as Record<string, unknown>), []);
  // Haiku 5.5 has no server-side fallback: a fallbacks list is a 400.
  assert.equal(req.fallbacks, undefined);
  assert.equal(req.betas, undefined);
  assert.deepEqual(req.messages, [{ role: "user", content: "what is a merkin?" }]);
  assert.ok(req.max_tokens >= 1_024, "room for thinking plus a short answer");
});

test("the assistant call is bounded well inside a request a person is waiting on", () => {
  assert.ok(ASSISTANT_DEADLINE_MS <= 30_000);
});

test("answers: trimmed text, the canned reply when empty or refused, partial text on max_tokens", () => {
  assert.equal(assistantAnswer({ text: "  A Merkin is a push-up.  " }), "A Merkin is a push-up.");
  assert.equal(assistantAnswer({ text: "   " }), ASSISTANT_NO_ANSWER);
  assert.equal(assistantAnswer(new ClaudeStopError("refusal", "general_harms", "partial")), ASSISTANT_NO_ANSWER);
  assert.equal(assistantAnswer(new ClaudeStopError("max_tokens", null, " A Merkin is ")), "A Merkin is");
  assert.equal(assistantAnswer(new ClaudeStopError("max_tokens", null, "")), ASSISTANT_NO_ANSWER);
});

test("the canned reply is unchanged", () => {
  assert.equal(ASSISTANT_NO_ANSWER, "Couldn't come up with an answer. Try the FAQ or the F3 Terms page, or ask us through the Contact page.");
});

test("the FAQ rides in the cached block, after the persona and before the retrieved context", () => {
  const FAQ = "[F1] Can I bring a friend?\nYes. Bring him.";
  const blocks = buildAssistantSystem(PERSONA, CONTEXT, FAQ);
  assert.equal(blocks.length, 2);
  assert.ok(blocks[0].cache_control, "persona and FAQ are stable: cached together");
  assert.ok(blocks[0].text.startsWith(PERSONA));
  assert.match(blocks[0].text, /--- F3 MARIETTA FAQ \(complete\) ---/);
  assert.match(blocks[0].text, /\[F1\] Can I bring a friend\?/);
  assert.equal(blocks[1].cache_control, undefined);
  assert.doesNotMatch(blocks[1].text, /\[F1\]/);

  // No FAQ: exactly the text sent before.
  assert.equal(joined(buildAssistantSystem(PERSONA, CONTEXT, "")), WITH_CONTEXT);
  const req = buildAssistantRequest(PERSONA, CONTEXT, "can my buddy come?", FAQ);
  assert.match((req.system as { text: string }[])[0].text, /\[F1\]/);
});

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildFngLabeler } from "../src/lib/stats/getFngsList";

const label = buildFngLabeler(new Map([["U01ABC12345", "Freight Train"], ["U02ABC12345", "BlacknMild"]]), new Map());

test("a typed name takes the spelling of the matching Slack user, without tagging him", () => {
  assert.deepEqual(label("n:blacknmild"), { key: "n:blacknmild", label: "BlacknMild", slackUserId: null });
});
test("an unknown name is title-cased", () => {
  assert.equal(label("n:moon juke").label, "Moon Juke");
});
test("a Slack id resolves to the same identity as the typed name", () => {
  assert.equal(label("U02ABC12345").key, label("n:blacknmild").key);
});

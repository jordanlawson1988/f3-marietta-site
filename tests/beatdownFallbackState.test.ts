import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  applySectionResult,
  hasTemplateSections,
  initialTemplateSections,
} from "../src/lib/beatdown/fallbackState";

test("a fully AI draft starts with no template sections", () => {
  assert.equal(hasTemplateSections(initialTemplateSections(null)), false);
});

test("a fallback draft starts with every section a template", () => {
  const s = initialTemplateSections("ai_model_unavailable");
  assert.equal(hasTemplateSections(s), true);
  assert.deepEqual(s, { warmup: true, thang: true, cot: true });
});

test("a successful AI regenerate clears that section, and the notice stays until all are clear", () => {
  let s = initialTemplateSections("ai_model_busy");
  s = applySectionResult(s, "warmup", null);
  assert.equal(s.warmup, false);
  assert.equal(hasTemplateSections(s), true);
  s = applySectionResult(s, "thang", null);
  s = applySectionResult(s, "cot", null);
  assert.equal(hasTemplateSections(s), false);
});

test("a section regenerated as a template marks only that section", () => {
  const s = applySectionResult(initialTemplateSections(null), "thang", "ai_model_busy");
  assert.deepEqual(s, { warmup: false, thang: true, cot: false });
});

test("an unknown reason string is not treated as a template", () => {
  const s = applySectionResult(initialTemplateSections(null), "cot", "mystery");
  assert.equal(hasTemplateSections(s), false);
});

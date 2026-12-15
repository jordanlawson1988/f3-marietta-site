import { test } from "node:test";
import { strict as assert } from "node:assert";
import { isBillingGeminiError, isTransientGeminiError } from "../src/lib/ai/gemini";
import {
  FALLBACK_REASONS,
  FALLBACK_NOTICE,
  normalizeFallbackReason,
} from "../src/types/beatdown";

const DEPLETED_MESSAGE =
  '{"error":{"code":402,"message":"Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.","status":"RESOURCE_EXHAUSTED"}}';

function apiError(status: number, message: string) {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

test("a 402 status is a billing error", () => {
  assert.equal(isBillingGeminiError(apiError(402, "anything")), true);
});

test("the production depleted-credits error is a billing error and not transient", () => {
  const err = apiError(402, DEPLETED_MESSAGE);
  assert.equal(isBillingGeminiError(err), true);
  assert.equal(isTransientGeminiError(err), false);
});

test("the depleted-credits message alone is enough, even without a status", () => {
  assert.equal(isBillingGeminiError(new Error(DEPLETED_MESSAGE)), true);
  assert.equal(isBillingGeminiError(new Error("Your prepayment credits are depleted.")), true);
});

test("a 429 RESOURCE_EXHAUSTED rate limit is transient, not billing", () => {
  const err = apiError(
    429,
    '{"error":{"code":429,"message":"Quota exceeded for requests per minute.","status":"RESOURCE_EXHAUSTED"}}'
  );
  assert.equal(isBillingGeminiError(err), false);
  assert.equal(isTransientGeminiError(err), true);
});

test("a 429 that carries the depleted-credits message is billing, and not transient", () => {
  const err = apiError(429, DEPLETED_MESSAGE);
  assert.equal(isBillingGeminiError(err), true);
  assert.equal(isTransientGeminiError(err), false);
});

test("503 overload and unrelated errors are not billing", () => {
  assert.equal(isBillingGeminiError(apiError(503, "The model is overloaded")), false);
  assert.equal(isBillingGeminiError(new Error("boom")), false);
  assert.equal(isBillingGeminiError(null), false);
  assert.equal(isBillingGeminiError(undefined), false);
});

test("fallback reasons are declared once and normalize defensively", () => {
  assert.deepEqual([...FALLBACK_REASONS], ["ai_model_busy", "ai_model_unavailable"]);
  for (const r of FALLBACK_REASONS) {
    assert.equal(normalizeFallbackReason(r), r);
  }
  assert.equal(normalizeFallbackReason("something_new"), null);
  assert.equal(normalizeFallbackReason(undefined), null);
  assert.equal(normalizeFallbackReason(42), null);
});

test("the public fallback notice never mentions billing or credits and has no em dash", () => {
  assert.doesNotMatch(FALLBACK_NOTICE, /billing|credit|payment|prepay/i);
  assert.doesNotMatch(FALLBACK_NOTICE, /—/);
  assert.match(FALLBACK_NOTICE, /unavailable/i);
  assert.match(FALLBACK_NOTICE, /template/i);
  assert.match(FALLBACK_NOTICE, /Exicon/);
  assert.match(FALLBACK_NOTICE, /try again later/i);
});

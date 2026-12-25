import { test } from "node:test";
import { strict as assert } from "node:assert";
import Anthropic from "@anthropic-ai/sdk";
import {
  AI_CALL_BLOCKED_LOG_TAG,
  ClaudeDeadlineError,
  ClaudeNotConfiguredError,
  ClaudeStopError,
  callClaude,
  classifyClaudeError,
  describeClaudeError,
  readClaudeText,
  type ClaudeClient,
  type ClaudeMessage,
  type ClaudeRequest,
} from "../src/lib/claude";
import {
  FALLBACK_NOTICE,
  FALLBACK_REASONS,
  normalizeFallbackReason,
} from "../src/types/beatdown";

// ---------------------------------------------------------------------------
// Fixtures: SDK errors built the way the SDK builds them, and canned messages.
// ---------------------------------------------------------------------------

function body(type: string, errorCode?: string) {
  return {
    type: "error",
    error: {
      type,
      message: "human-readable text that classification must never read",
      ...(errorCode ? { details: { error_code: errorCode } } : {}),
    },
  };
}

const headers = () => new Headers({ "request-id": "req_test" });

function message(overrides: Partial<ClaudeMessage>): ClaudeMessage {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [],
    stop_reason: "end_turn",
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 10, output_tokens: 5 },
    ...overrides,
  } as unknown as ClaudeMessage;
}

const REQUEST = {
  model: "claude-opus-5-5",
  max_tokens: 100,
  messages: [{ role: "user", content: "hi" }],
} as ClaudeRequest;

function fakeClient(impl: {
  create?: (params: unknown, opts: unknown) => Promise<ClaudeMessage>;
  stream?: (params: unknown, opts: unknown) => { finalMessage: () => Promise<ClaudeMessage> };
}): ClaudeClient {
  return {
    beta: {
      messages: {
        create: impl.create ?? (() => Promise.reject(new Error("create not expected"))),
        stream: impl.stream ?? (() => { throw new Error("stream not expected"); }),
      },
    },
  } as unknown as ClaudeClient;
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

test("rate limits, 5xx, overload, gateway timeouts and connection failures are busy", () => {
  const busy = [
    new Anthropic.RateLimitError(429, body("rate_limit_error"), undefined, headers()),
    new Anthropic.InternalServerError(500, body("api_error"), undefined, headers()),
    new Anthropic.ServiceUnavailableError(503, body("api_error"), undefined, headers()),
    new Anthropic.GatewayTimeoutError(504, body("timeout_error"), undefined, headers()),
    new Anthropic.OverloadedError(529, body("overloaded_error"), undefined, headers()),
    new Anthropic.RequestTimeoutError(408, body("timeout_error"), undefined, headers()),
    new Anthropic.APIConnectionError({ message: "socket hang up" }),
    new Anthropic.APIConnectionTimeoutError(),
    new ClaudeDeadlineError(45_000),
  ];
  for (const err of busy) {
    assert.equal(classifyClaudeError(err), "ai_model_busy", err.constructor.name);
  }
});

test("an error event inside a stream (no HTTP status) is classified by its type", () => {
  const overloaded = new Anthropic.APIError(undefined, body("overloaded_error"), undefined, undefined);
  const rateLimited = new Anthropic.APIError(undefined, body("rate_limit_error"), undefined, undefined);
  const billing = new Anthropic.APIError(undefined, body("billing_error"), undefined, undefined);
  assert.equal(classifyClaudeError(overloaded), "ai_model_busy");
  assert.equal(classifyClaudeError(rateLimited), "ai_model_busy");
  assert.equal(classifyClaudeError(billing), "ai_model_unavailable");
});

test("authentication, permission and the out-of-credit 402 are unavailable", () => {
  const unavailable = [
    new Anthropic.AuthenticationError(401, body("authentication_error"), undefined, headers()),
    new Anthropic.PermissionDeniedError(403, body("permission_error"), undefined, headers()),
    new Anthropic.PaymentRequiredError(402, body("billing_error"), undefined, headers()),
  ];
  for (const err of unavailable) {
    assert.equal(classifyClaudeError(err), "ai_model_unavailable", err.constructor.name);
  }
});

test("a billing_error type is unavailable whatever status carries it", () => {
  const asBadRequest = new Anthropic.BadRequestError(400, body("billing_error"), undefined, headers());
  assert.equal(classifyClaudeError(asBadRequest), "ai_model_unavailable");
});

test("the monthly spend cap is unavailable, not a rate limit to wait out", () => {
  const spendCap = new Anthropic.EnforcedSpendLimitReachedError(
    429,
    body("rate_limit_error", "enforced_spend_limit_reached"),
    undefined,
    headers(),
  );
  assert.equal(classifyClaudeError(spendCap), "ai_model_unavailable");
});

test("any other API error is unavailable: a rejected request or model needs the owner, not a retry", () => {
  const unavailable = [
    new Anthropic.BadRequestError(400, body("invalid_request_error"), undefined, headers()),
    new Anthropic.NotFoundError(404, body("not_found_error"), undefined, headers()),
    new Anthropic.ContentTooLargeError(413, body("request_too_large"), undefined, headers()),
    Anthropic.APIError.generate(418, body("teapot_error"), undefined, headers()),
    Anthropic.APIError.generate(418, undefined, undefined, headers()),
  ];
  for (const err of unavailable) {
    assert.equal(classifyClaudeError(err), "ai_model_unavailable", `${err.constructor.name} ${err.status}`);
  }
});

test("a missing API key is unavailable", () => {
  assert.equal(classifyClaudeError(new ClaudeNotConfiguredError()), "ai_model_unavailable");
});

test("errors that never reached the API stay real errors", () => {
  const real = [
    new Error("boom"),
    new TypeError("x is undefined"),
    new SyntaxError("Unexpected token"),
    new ClaudeStopError("refusal", "bio", ""),
    null,
    undefined,
    "a string",
  ];
  for (const err of real) {
    assert.equal(classifyClaudeError(err), null, String(err));
  }
});

test("the blocked-call log tag is provider-neutral and stable", () => {
  assert.equal(AI_CALL_BLOCKED_LOG_TAG, "AI_CALL_BLOCKED");
  assert.doesNotMatch(AI_CALL_BLOCKED_LOG_TAG, /gemini|google|claude|anthropic/i);
});

test("error descriptions carry status, type, code and request id, never the message body", () => {
  const err = new Anthropic.PaymentRequiredError(402, body("billing_error"), undefined, headers());
  const text = describeClaudeError(err);
  assert.match(text, /PaymentRequiredError/);
  assert.match(text, /status=402/);
  assert.match(text, /type=billing_error/);
  assert.match(text, /request_id=req_test/);
});

// ---------------------------------------------------------------------------
// stop_reason handling: only a finished turn becomes text
// ---------------------------------------------------------------------------

test("a finished turn returns its text blocks joined, skipping thinking and fallback blocks", () => {
  const result = readClaudeText(
    message({
      model: "claude-opus-5",
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } },
        { type: "text", text: '{"a":' },
        { type: "text", text: "1}" },
      ] as unknown as ClaudeMessage["content"],
      usage: {
        input_tokens: 1,
        output_tokens: 1,
        iterations: [{ type: "message" }, { type: "fallback_message" }],
      } as unknown as ClaudeMessage["usage"],
    }),
  );
  assert.equal(result.text, '{"a":1}');
  assert.equal(result.model, "claude-opus-5");
  assert.equal(result.fallbackServed, true);
});

test("after a mid-stream refusal fallback, only the text after the last fallback block is the answer", () => {
  const result = readClaudeText(
    message({
      model: "claude-opus-5",
      content: [
        { type: "text", text: '{"title":"Hill Rep' },
        { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } },
        { type: "text", text: '{"title":"Hill Repeats"}' },
      ] as unknown as ClaudeMessage["content"],
    }),
  );
  assert.equal(result.text, '{"title":"Hill Repeats"}');
  assert.deepEqual(JSON.parse(result.text), { title: "Hill Repeats" });
});

test("a refusal never becomes text, even when partial output came back", () => {
  const msg = message({
    stop_reason: "refusal",
    stop_details: { type: "refusal", category: "bio", explanation: null } as unknown as ClaudeMessage["stop_details"],
    content: [{ type: "text", text: '{"title":"half' }] as unknown as ClaudeMessage["content"],
  });
  assert.throws(
    () => readClaudeText(msg),
    (err: unknown) =>
      err instanceof ClaudeStopError && err.stopReason === "refusal" && err.category === "bio",
  );
});

test("max_tokens never becomes text; the partial is kept on the error only", () => {
  const msg = message({
    stop_reason: "max_tokens",
    content: [{ type: "text", text: '{"title":"cut off' }] as unknown as ClaudeMessage["content"],
  });
  assert.throws(
    () => readClaudeText(msg),
    (err: unknown) =>
      err instanceof ClaudeStopError &&
      err.stopReason === "max_tokens" &&
      err.partialText === '{"title":"cut off',
  );
});

test("any other stop reason is not treated as a finished answer", () => {
  for (const stop of ["model_context_window_exceeded", "pause_turn", "tool_use", null]) {
    assert.throws(
      () => readClaudeText(message({ stop_reason: stop as ClaudeMessage["stop_reason"] })),
      ClaudeStopError,
      String(stop),
    );
  }
});

// ---------------------------------------------------------------------------
// callClaude: request options, deadline, streaming
// ---------------------------------------------------------------------------

test("callClaude sends an explicit timeout, retry count and abort signal", async () => {
  let seen: { timeout?: number; maxRetries?: number; signal?: AbortSignal } = {};
  const client = fakeClient({
    create: async (_params, opts) => {
      seen = opts as typeof seen;
      return message({ content: [{ type: "text", text: "ok" }] as unknown as ClaudeMessage["content"] });
    },
  });
  const result = await callClaude(REQUEST, { deadlineMs: 12_345, maxRetries: 1, client });
  assert.equal(result.text, "ok");
  assert.equal(seen.timeout, 12_345);
  assert.equal(seen.maxRetries, 1);
  assert.ok(seen.signal instanceof AbortSignal);
});

test("callClaude streams and reads the final message when asked to", async () => {
  let streamed = false;
  const client = fakeClient({
    stream: () => {
      streamed = true;
      return {
        finalMessage: async () =>
          message({ content: [{ type: "text", text: "streamed" }] as unknown as ClaudeMessage["content"] }),
      };
    },
  });
  const result = await callClaude(REQUEST, { deadlineMs: 1_000, maxRetries: 0, stream: true, client });
  assert.equal(streamed, true);
  assert.equal(result.text, "streamed");
});

test("callClaude with onText streams, and hands over the text so far as it arrives", async () => {
  const seen: string[] = [];
  const client = fakeClient({
    stream: () => {
      const listeners: ((delta: string, snapshot: string) => void)[] = [];
      const stream = {
        on(event: string, listener: (delta: string, snapshot: string) => void) {
          if (event === "text") listeners.push(listener);
          return stream;
        },
        finalMessage: async () => {
          for (const [delta, snapshot] of [["{\"a\"", "{\"a\""], [":1}", "{\"a\":1}"]]) {
            for (const l of listeners) l(delta, snapshot);
          }
          return message({ content: [{ type: "text", text: "{\"a\":1}" }] as unknown as ClaudeMessage["content"] });
        },
      };
      return stream;
    },
  });
  const result = await callClaude(REQUEST, { deadlineMs: 1_000, maxRetries: 0, client, onText: (text) => seen.push(text) });
  assert.deepEqual(seen, ['{"a"', '{"a":1}']);
  assert.equal(result.text, '{"a":1}');
});

test("callClaude: a listener that throws does not break the call", async () => {
  const client = fakeClient({
    stream: () => {
      let listener: ((delta: string, snapshot: string) => void) | null = null;
      const stream = {
        on(_event: string, l: (delta: string, snapshot: string) => void) {
          listener = l;
          return stream;
        },
        finalMessage: async () => {
          listener?.("x", "x");
          return message({ content: [{ type: "text", text: "fine" }] as unknown as ClaudeMessage["content"] });
        },
      };
      return stream;
    },
  });
  const result = await callClaude(REQUEST, {
    deadlineMs: 1_000,
    maxRetries: 0,
    client,
    onText: () => {
      throw new Error("preview bug");
    },
  });
  assert.equal(result.text, "fine");
});

test("callClaude turns a refusal into a ClaudeStopError", async () => {
  const client = fakeClient({ create: async () => message({ stop_reason: "refusal" }) });
  await assert.rejects(callClaude(REQUEST, { deadlineMs: 1_000, maxRetries: 0, client }), ClaudeStopError);
});

test("callClaude reports a missed deadline as ClaudeDeadlineError, which is busy", async () => {
  const client = fakeClient({
    create: (_params, opts) =>
      new Promise((_resolve, reject) => {
        const { signal } = opts as { signal: AbortSignal };
        // Stands in for the open socket of a real request. AbortSignal.timeout
        // does not keep Node alive on its own, so without this the process can
        // run out of work before the 20 ms deadline fires and Node 22 cancels
        // this test and every test after it in the file. It also turns "the
        // deadline never fired" into a failure, not a hang.
        const socket = setTimeout(() => reject(new Error("the deadline never aborted the request")), 5_000);
        signal.addEventListener("abort", () => {
          clearTimeout(socket);
          reject(new Anthropic.APIUserAbortError());
        });
      }),
  });
  await assert.rejects(
    callClaude(REQUEST, { deadlineMs: 20, maxRetries: 0, client }),
    (err: unknown) => err instanceof ClaudeDeadlineError && classifyClaudeError(err) === "ai_model_busy",
  );
});

test("callClaude passes SDK errors through untouched for classification", async () => {
  const sdkError = new Anthropic.PaymentRequiredError(402, body("billing_error"), undefined, headers());
  const client = fakeClient({ create: async () => { throw sdkError; } });
  await assert.rejects(callClaude(REQUEST, { deadlineMs: 1_000, maxRetries: 0, client }), (err: unknown) => err === sdkError);
});

// ---------------------------------------------------------------------------
// Fallback vocabulary (carried over from the provider-specific test it replaces)
// ---------------------------------------------------------------------------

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

import Anthropic from '@anthropic-ai/sdk';
import type { CaptionGeneration } from '@/types/automation';
import type { FallbackReason } from '@/types/beatdown';
import { CLAUDE_TASKS, type ClaudeTask } from '@/lib/constants/aiModels';

// ---------------------------------------------------------------------------
// The one Anthropic client
// ---------------------------------------------------------------------------

let anthropicInstance: Anthropic | null = null;

/** ANTHROPIC_API_KEY is not set. Classified as unavailable: the owner has to fix it. */
export class ClaudeNotConfiguredError extends Error {
  constructor() {
    super('ANTHROPIC_API_KEY not configured');
    this.name = 'ClaudeNotConfiguredError';
  }
}

function getAnthropic(): Anthropic {
  if (!anthropicInstance) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new ClaudeNotConfiguredError();
    }
    anthropicInstance = new Anthropic();
  }
  return anthropicInstance;
}

/** Routes check this before doing work they would have to throw away. */
export function isClaudeConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

// ---------------------------------------------------------------------------
// Task calls (beatdown builder, knowledge rebuild, AMA assistant)
// ---------------------------------------------------------------------------

export type ClaudeRequest = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type ClaudeMessage = Anthropic.Beta.Messages.BetaMessage;
export type ClaudeTextBlock = Anthropic.Beta.Messages.BetaTextBlockParam;
/** The slice of the client the task calls use. Tests pass a fake. */
export type ClaudeClient = Pick<Anthropic, 'beta'>;
export type JsonSchema = Record<string, unknown>;

/**
 * Server-side refusal fallback (beta). On a safety-classifier decline the API
 * re-runs the same request on the model Anthropic recommends for that refusal
 * category, inside the same call. Rate limits, overloads and server errors are
 * never retried this way.
 */
export const REFUSAL_FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** Cache a stable prefix (5-minute TTL). */
export const EPHEMERAL_CACHE = { type: 'ephemeral' } as const;

export interface ClaudeRequestParts {
  system: string | ClaudeTextBlock[];
  user: string | ClaudeTextBlock[];
  maxTokens: number;
  /** Structured outputs: the reply is constrained to this JSON schema. */
  schema?: JsonSchema;
}

/**
 * The request every task call sends. No `thinking` (adaptive is the default
 * and the only mode these models accept), no sampling parameters (400 on API
 * version 2026-10-21), no prefill.
 */
export function buildClaudeRequest(task: ClaudeTask, parts: ClaudeRequestParts): ClaudeRequest {
  return {
    model: task.model,
    max_tokens: parts.maxTokens,
    system: parts.system,
    messages: [{ role: 'user', content: parts.user }],
    output_config: {
      effort: task.effort,
      ...(parts.schema ? { format: { type: 'json_schema' as const, schema: parts.schema } } : {}),
    },
    ...(task.refusalFallback ? { betas: [REFUSAL_FALLBACK_BETA], fallbacks: 'default' as const } : {}),
  };
}

export interface ClaudeCallOptions {
  /**
   * Hard ceiling for the whole call: retries, retry-after waits, the response
   * body and the stream. The SDK's own `timeout` only covers the wait for
   * response headers, so the deadline is also enforced with an abort signal.
   */
  deadlineMs: number;
  maxRetries: number;
  /** Stream and read the final message (long requests). */
  stream?: boolean;
  /**
   * Streams, and is called with the reply text so far each time more arrives,
   * for showing a draft while it is being written. A preview only: the result
   * of the call is still the checked final message. After a refusal fallback
   * the text starts over from the model that took the request.
   */
  onText?: (textSoFar: string) => void;
  client?: ClaudeClient;
}

export interface ClaudeResult {
  text: string;
  /** The model that produced the reply (a fallback model if one served it). */
  model: string;
  fallbackServed: boolean;
  usage: ClaudeMessage['usage'];
}

/** The call ran out of its time budget. Counts as busy, not as a real error. */
export class ClaudeDeadlineError extends Error {
  constructor(readonly deadlineMs: number, options?: { cause?: unknown }) {
    super(`Claude call exceeded its ${deadlineMs}ms deadline`, options);
    this.name = 'ClaudeDeadlineError';
  }
}

/**
 * The model answered but did not finish a normal turn (refusal, max_tokens,
 * anything other than end_turn / stop_sequence). Its text is never a result.
 */
export class ClaudeStopError extends Error {
  constructor(
    readonly stopReason: string | null,
    readonly category: string | null,
    /** Text that came back before the stop. Never parse it as an answer. */
    readonly partialText: string,
  ) {
    super(`Claude stopped with stop_reason=${stopReason ?? 'null'}${category ? ` category=${category}` : ''}`);
    this.name = 'ClaudeStopError';
  }
}

export async function callClaude(params: ClaudeRequest, opts: ClaudeCallOptions): Promise<ClaudeResult> {
  const client = opts.client ?? getAnthropic();
  const signal = AbortSignal.timeout(opts.deadlineMs);
  const requestOptions = { timeout: opts.deadlineMs, maxRetries: opts.maxRetries, signal };

  let message: ClaudeMessage;
  try {
    if (opts.onText) {
      const onText = opts.onText;
      const stream = client.beta.messages.stream(params, requestOptions);
      stream.on('text', (_delta, snapshot) => {
        // The preview must never take the call down with it.
        try {
          onText(snapshot);
        } catch (err) {
          console.warn('[claude] onText listener threw:', err instanceof Error ? err.message : err);
        }
      });
      message = await stream.finalMessage();
    } else {
      message = opts.stream
        ? await client.beta.messages.stream(params, requestOptions).finalMessage()
        : await client.beta.messages.create(params, requestOptions);
    }
  } catch (err) {
    if (signal.aborted) throw new ClaudeDeadlineError(opts.deadlineMs, { cause: err });
    throw err;
  }
  return readClaudeText(message);
}

/**
 * Check `stop_reason` before reading content. The answer is the text blocks
 * after the last `fallback` block: when a refusal fallback takes over
 * mid-stream, the declined model's partial text comes before that block and
 * the fallback model's full answer after it. Thinking blocks carry no answer.
 */
export function readClaudeText(message: ClaudeMessage): ClaudeResult {
  const lastFallback = message.content.map((block) => block.type).lastIndexOf('fallback');
  const text = message.content
    .slice(lastFallback + 1)
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('');

  if (message.stop_reason !== 'end_turn' && message.stop_reason !== 'stop_sequence') {
    throw new ClaudeStopError(message.stop_reason, message.stop_details?.category ?? null, text);
  }

  const fallbackServed = (message.usage.iterations ?? []).some((entry) => entry.type === 'fallback_message');
  return { text, model: message.model, fallbackServed, usage: message.usage };
}

// ---------------------------------------------------------------------------
// Automation (captions, newsletters)
// ---------------------------------------------------------------------------

/** Bounds one caption or newsletter call, retries included. */
const AUTOMATION_DEADLINE_MS = 120_000;
const AUTOMATION_MAX_RETRIES = 2;
const STRING = { type: 'string' } as const;

function objectSchema(properties: Record<string, JsonSchema>): JsonSchema {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

const CAPTION_SCHEMA = objectSchema({
  caption: STRING,
  story_text: STRING,
  hashtags: { type: 'array', items: STRING },
  alt_text: STRING,
});
const NEWSLETTER_SCHEMA = objectSchema({ title: STRING, body_markdown: STRING, body_slack_mrkdwn: STRING });

/** Told the model and token counts of a finished call, for the usage log. */
export type ClaudeMeter = (model: string, usage: ClaudeResult['usage']) => void;

async function generateJson<T>(
  task: ClaudeTask,
  parts: ClaudeRequestParts,
  client?: ClaudeClient,
  meter?: ClaudeMeter,
): Promise<T> {
  const result = await callClaude(buildClaudeRequest(task, parts), {
    deadlineMs: AUTOMATION_DEADLINE_MS,
    maxRetries: AUTOMATION_MAX_RETRIES,
    client,
  });
  // Metered before parsing: a reply that does not parse was still paid for.
  meter?.(result.model, result.usage);
  return JSON.parse(result.text) as T;
}

export async function generateCaption(
  systemPrompt: string,
  userPrompt: string,
  client?: ClaudeClient,
  meter?: ClaudeMeter
): Promise<CaptionGeneration> {
  const parsed = await generateJson<CaptionGeneration>(
    CLAUDE_TASKS.caption,
    { system: systemPrompt, user: userPrompt, maxTokens: 4096, schema: CAPTION_SCHEMA },
    client,
    meter
  );
  if (!parsed.caption || !Array.isArray(parsed.hashtags)) {
    throw new Error('Claude returned unexpected JSON structure for caption');
  }
  return parsed;
}

export async function generateNewsletter(
  systemPrompt: string,
  userPrompt: string,
  client?: ClaudeClient,
  meter?: ClaudeMeter
): Promise<{ title: string; body_markdown: string; body_slack_mrkdwn: string }> {
  const parsed = await generateJson<{ title: string; body_markdown: string; body_slack_mrkdwn: string }>(
    CLAUDE_TASKS.newsletter,
    { system: systemPrompt, user: userPrompt, maxTokens: 12_000, schema: NEWSLETTER_SCHEMA },
    client,
    meter
  );
  if (!parsed.body_slack_mrkdwn) {
    throw new Error('Claude returned unexpected JSON structure for newsletter');
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

/**
 * Stable, greppable tag for failures the owner has to fix: the account
 * (credit, key, permission) or a request the API rejects (bad parameter,
 * model not available). Logged at error level: filter Vercel logs on it.
 */
export const AI_CALL_BLOCKED_LOG_TAG = 'AI_CALL_BLOCKED';

const UNAVAILABLE_TYPES = new Set(['billing_error', 'authentication_error', 'permission_error']);
const BUSY_TYPES = new Set(['rate_limit_error', 'overloaded_error', 'api_error', 'timeout_error']);

/**
 * Which kind of fallback an upstream failure earns, or null for an error that
 * never reached the API (a bug). Classified by SDK error class and the API's
 * error type, never by message.
 * - `ai_model_busy`: rate limit, 5xx/overloaded, connection failure, timeout.
 * - `ai_model_unavailable`: every other API error. The account cannot call the
 *   model (401, 403, 402 billing_error, the monthly spend cap, a missing key)
 *   or the API rejected the request (400, 404, any unknown status). Retrying
 *   will not help; the owner has to act.
 */
export function classifyClaudeError(err: unknown): FallbackReason | null {
  if (err instanceof ClaudeDeadlineError) return 'ai_model_busy';
  if (err instanceof ClaudeNotConfiguredError) return 'ai_model_unavailable';
  if (!(err instanceof Anthropic.APIError)) return null;

  // Account problems first: a spend cap is a 429 subclass, and a billing_error
  // type outranks whatever status carried it.
  if (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError ||
    err instanceof Anthropic.PaymentRequiredError ||
    err instanceof Anthropic.EnforcedSpendLimitReachedError ||
    err instanceof Anthropic.ContractSpendLimitReachedError ||
    (err.type !== null && UNAVAILABLE_TYPES.has(err.type))
  ) {
    return 'ai_model_unavailable';
  }

  // APIConnectionTimeoutError and APIUserAbortError (only our deadline aborts)
  // extend these, so they land here too.
  if (err instanceof Anthropic.APIConnectionError || err instanceof Anthropic.APIUserAbortError) {
    return 'ai_model_busy';
  }
  if (
    err instanceof Anthropic.RateLimitError ||
    err instanceof Anthropic.RequestTimeoutError ||
    err instanceof Anthropic.InternalServerError
  ) {
    return 'ai_model_busy';
  }
  // An error event inside a stream has no HTTP status: branch on its type.
  if (err.type !== null && BUSY_TYPES.has(err.type)) return 'ai_model_busy';

  return 'ai_model_unavailable';
}

/** One log line with what identifies the failure, without the response body. */
export function describeClaudeError(err: unknown): string {
  if (err instanceof Anthropic.APIError) {
    return [
      err.name,
      `status=${err.status ?? 'none'}`,
      `type=${err.type ?? 'none'}`,
      `code=${err.errorCode ?? 'none'}`,
      `request_id=${err.requestID ?? 'none'}`,
    ].join(' ');
  }
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err);
}

/** Time left in a route's budget for the model call, never below `floorMs`. */
export function remainingBudgetMs(startedAt: number, budgetMs: number, floorMs = 1_000): number {
  return Math.max(floorMs, budgetMs - (Date.now() - startedAt));
}

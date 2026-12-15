import Anthropic from '@anthropic-ai/sdk';
import type { CaptionGeneration } from '@/types/automation';
import type { FallbackReason } from '@/types/beatdown';
import { CLAUDE_AUTOMATION_MODEL, type ClaudeTask } from '@/lib/constants/aiModels';

// ---------------------------------------------------------------------------
// The one Anthropic client
// ---------------------------------------------------------------------------

let anthropicInstance: Anthropic | null = null;

function getAnthropic(): Anthropic {
  if (!anthropicInstance) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY not configured');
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
// Automation (captions, newsletters): unchanged behavior
// ---------------------------------------------------------------------------

function cleanJsonResponse(text: string): string {
  return text.replace(/^```json?\n?/, '').replace(/\n?```$/, '').trim();
}

export async function generateCaption(
  systemPrompt: string,
  userPrompt: string
): Promise<CaptionGeneration> {
  const message = await getAnthropic().messages.create({
    model: CLAUDE_AUTOMATION_MODEL,
    max_tokens: 1024,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
  });

  const text = message.content[0].type === 'text' ? message.content[0].text : '';
  const parsed = JSON.parse(cleanJsonResponse(text));

  if (!parsed.caption || !Array.isArray(parsed.hashtags)) {
    throw new Error('Claude returned unexpected JSON structure for caption');
  }

  return parsed as CaptionGeneration;
}

export async function generateNewsletter(
  systemPrompt: string,
  userPrompt: string
): Promise<{ title: string; body_markdown: string; body_slack_mrkdwn: string }> {
  const message = await getAnthropic().messages.create({
    model: CLAUDE_AUTOMATION_MODEL,
    max_tokens: 2048,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
  });

  const text = message.content[0].type === 'text' ? message.content[0].text : '';
  const parsed = JSON.parse(cleanJsonResponse(text));

  if (!parsed.body_slack_mrkdwn) {
    throw new Error('Claude returned unexpected JSON structure for newsletter');
  }

  return parsed;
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
    message = opts.stream
      ? await client.beta.messages.stream(params, requestOptions).finalMessage()
      : await client.beta.messages.create(params, requestOptions);
  } catch (err) {
    if (signal.aborted) throw new ClaudeDeadlineError(opts.deadlineMs, { cause: err });
    throw err;
  }
  return readClaudeText(message);
}

/**
 * Check `stop_reason` before reading content. Text blocks are joined in order;
 * thinking blocks and fallback switch-point blocks carry no answer text.
 */
export function readClaudeText(message: ClaudeMessage): ClaudeResult {
  const text = message.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('');

  if (message.stop_reason !== 'end_turn' && message.stop_reason !== 'stop_sequence') {
    throw new ClaudeStopError(message.stop_reason, message.stop_details?.category ?? null, text);
  }

  const fallbackServed = (message.usage.iterations ?? []).some((entry) => entry.type === 'fallback_message');
  return { text, model: message.model, fallbackServed, usage: message.usage };
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

/**
 * Stable, greppable tag for failures the owner has to fix on the account
 * (credit, key, permission). Logged at error level: filter Vercel logs on it.
 */
export const AI_ACCOUNT_BLOCKED_LOG_TAG = 'AI_ACCOUNT_BLOCKED';

const UNAVAILABLE_TYPES = new Set(['billing_error', 'authentication_error', 'permission_error']);
const BUSY_TYPES = new Set(['rate_limit_error', 'overloaded_error', 'api_error', 'timeout_error']);

/**
 * Which kind of fallback an upstream failure earns, or null for a real error.
 * Classified by SDK error class and the API's error type, never by message.
 * - `ai_model_unavailable`: the account cannot call the model (401, 403, 402
 *   billing_error, the monthly spend cap). Retrying will not help.
 * - `ai_model_busy`: rate limit, 5xx/overloaded, connection failure, timeout.
 */
export function classifyClaudeError(err: unknown): FallbackReason | null {
  if (err instanceof ClaudeDeadlineError) return 'ai_model_busy';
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

  return null;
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

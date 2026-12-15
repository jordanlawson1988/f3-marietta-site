import {
  ClaudeStopError,
  EPHEMERAL_CACHE,
  buildClaudeRequest,
  type ClaudeRequest,
  type ClaudeTextBlock,
} from '@/lib/claude';
import { CLAUDE_TASKS } from '@/lib/constants/aiModels';

/** Shown when the model gives no usable answer. Wording unchanged from before the migration. */
export const ASSISTANT_NO_ANSWER = "Couldn't generate an answer. Check the Glossary page or ask in Slack.";

/** A person is waiting on the widget: bound the whole call, one retry for a fast failure. */
export const ASSISTANT_DEADLINE_MS = 25_000;
export const ASSISTANT_MAX_RETRIES = 1;
/** Room for low-effort thinking (it counts toward max_tokens) plus a short answer. */
const ASSISTANT_MAX_TOKENS = 2_048;

/**
 * The persona (static, several thousand tokens) followed by the retrieved
 * context for this query (volatile). Same text, same order as before; split
 * into two blocks so the persona is cached and follow-up questions read it
 * back.
 */
export function buildAssistantSystem(persona: string, queryContext: string | null): ClaudeTextBlock[] {
  const contextBlock = queryContext
    ? `\n\n--- QUERY-SPECIFIC F3 CONTEXT ---\nWhen relevant, ground your answer in this retrieved content:\n${queryContext}`
    : `\n\n--- QUERY-SPECIFIC F3 CONTEXT ---\nNo specific Lexicon/Exicon/Knowledge matches were retrieved for this query. Answer from your loaded F3 persona above. If the question isn't about F3, redirect per the Topic Boundary rules.`;

  // A text block may not be empty, so a missing persona sends the context alone.
  if (!persona) return [{ type: 'text', text: contextBlock }];
  return [
    { type: 'text', text: persona, cache_control: EPHEMERAL_CACHE },
    { type: 'text', text: contextBlock },
  ];
}

export function buildAssistantRequest(persona: string, queryContext: string | null, query: string): ClaudeRequest {
  return buildClaudeRequest(CLAUDE_TASKS.assistant, {
    system: buildAssistantSystem(persona, queryContext),
    user: query,
    maxTokens: ASSISTANT_MAX_TOKENS,
  });
}

/**
 * The text the widget shows. A refusal gets the canned reply (as an empty or
 * blocked answer did before); a max_tokens cut-off keeps whatever text came
 * back, as the previous provider's truncated text was returned.
 */
export function assistantAnswer(outcome: { text: string } | ClaudeStopError): string {
  const text =
    outcome instanceof ClaudeStopError
      ? outcome.stopReason === 'max_tokens' ? outcome.partialText : ''
      : outcome.text;
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed : ASSISTANT_NO_ANSWER;
}

import { getSlackClient } from './slackClient';

export type JoinOutcome = { status: 'in' } | { status: 'cannot_join'; reason: string };

type JoinCapableClient = { conversations: { join: (args: { channel: string }) => Promise<unknown> } };

// Slack errors that mean "the bot cannot self-join this channel" — surfaced, not thrown.
const CANNOT_JOIN_ERRORS = new Set([
  'is_archived',
  'method_not_supported_for_channel_type', // private channel
  'missing_scope',
  'channel_not_found',
  'is_private',
]);

/** Join a public Slack channel. Returns `in` (joined or already a member) or `cannot_join`. */
export async function joinSlackChannel(
  channelId: string,
  client: JoinCapableClient = getSlackClient()
): Promise<JoinOutcome> {
  try {
    await client.conversations.join({ channel: channelId });
    return { status: 'in' };
  } catch (err) {
    const code = (err as { data?: { error?: string } })?.data?.error;
    if (code && CANNOT_JOIN_ERRORS.has(code)) {
      return { status: 'cannot_join', reason: code };
    }
    throw err;
  }
}

function slackErrorCode(err: unknown): string {
  const code = (err as { data?: { error?: string } })?.data?.error;
  return code ?? (err instanceof Error ? err.message : 'unknown error');
}

/** Backfill iff the channel is newly enabled (false→true) and the bot can see it. */
export function shouldBackfill(prevEnabled: boolean, nextEnabled: boolean, botInChannel: boolean): boolean {
  return nextEnabled && !prevEnabled && botInChannel;
}

export type BotStatus = { inChannel: boolean; backfilled: number; warning: string | null };

interface ResolveBotDeps {
  join: (channelId: string) => Promise<JoinOutcome>;
  reconcile: (channel: { slack_channel_id: string; ao_display_name: string }) => Promise<{ processed: number }>;
}

/** On create/enable: join the channel and (on enable-transition) backfill its history. Never throws — returns status. */
export async function resolveBotForChannel(
  args: { slackChannelId: string; displayName: string; prevEnabled: boolean; nextEnabled: boolean },
  deps: ResolveBotDeps
): Promise<BotStatus> {
  const { slackChannelId, displayName, prevEnabled, nextEnabled } = args;
  if (!nextEnabled) return { inChannel: false, backfilled: 0, warning: null };

  let outcome: JoinOutcome;
  try {
    outcome = await deps.join(slackChannelId);
  } catch (err) {
    // The channel row is already saved: reporting an error here would send the
    // admin back to a retry that fails with "already registered".
    return {
      inChannel: false,
      backfilled: 0,
      warning: `${displayName} is saved, but Slack didn't respond as expected (${slackErrorCode(err)}). Turn the channel off and on again later to connect the bot.`,
    };
  }
  if (outcome.status === 'cannot_join') {
    return {
      inChannel: false,
      backfilled: 0,
      warning: `Couldn't auto-join ${displayName} (${outcome.reason}). Invite @f3_marietta_backblast to the channel in Slack.`,
    };
  }

  if (shouldBackfill(prevEnabled, nextEnabled, true)) {
    try {
      const { processed } = await deps.reconcile({ slack_channel_id: slackChannelId, ao_display_name: displayName });
      return { inChannel: true, backfilled: processed, warning: null };
    } catch (err) {
      return {
        inChannel: true,
        backfilled: 0,
        warning: `The bot joined ${displayName}, but loading its past posts failed (${slackErrorCode(err)}). Use Sync from Slack to try again.`,
      };
    }
  }
  return { inChannel: true, backfilled: 0, warning: null };
}

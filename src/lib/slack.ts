// Advent's Slack bot (SLACK_BOT_TOKEN, made from slack-manifest.yml).
import { SLACK_ADVENT_CHANNEL, SLACK_BOT_TOKEN } from 'astro:env/server';

type SlackResponse = { ok: boolean; error?: string; [key: string]: unknown };

/** Calls a Slack Web API method as the bot. Resolves with Slack's answer,
 *  which may be { ok: false }; rejects if Slack can't be reached. The
 *  arguments go form-encoded: some methods (users.lookupByEmail) ignore a
 *  JSON body and answer invalid_arguments. */
async function slack(method: string, params: Record<string, string>): Promise<SlackResponse> {
  const response = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SLACK_BOT_TOKEN}` },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 429) {
    // too fast: Slack says how many seconds to wait
    return { ok: false, error: 'ratelimited', retryAfter: Number(response.headers.get('Retry-After')) || 30 };
  }
  return (await response.json()) as SlackResponse;
}

/** Whether the bot has a token, so it can send anything at all. */
export const slackConfigured = () => Boolean(SLACK_BOT_TOKEN);

export type PostResult =
  | { ok: true; ts: string }
  | { ok: false; error: string; retryAfter?: number };

/** Posts a message (Slack mrkdwn) as the bot, to a channel or, given a user
 *  ID, as a DM. With blocks, `text` is what notifications show. Rejects
 *  only if Slack can't be reached. */
export async function postMessage(channel: string, text: string, blocks?: unknown[]): Promise<PostResult> {
  if (!SLACK_BOT_TOKEN) return { ok: false, error: "The Slack bot isn't set up (SLACK_BOT_TOKEN)." };
  const params: Record<string, string> = { channel, text, unfurl_links: 'false', unfurl_media: 'false' };
  if (blocks?.length) params.blocks = JSON.stringify(blocks);
  const body = await slack('chat.postMessage', params);
  if (body.ok) return { ok: true, ts: String(body.ts ?? '') };
  return { ok: false, error: body.error ?? 'unknown_error', retryAfter: body.retryAfter as number | undefined };
}

/** The bot's own profile link for a Slack ID: <@U123>, which Slack shows as
 *  their name. */
export const mention = (slackId: string) => `<@${slackId}>`;

/** Adds someone to #advent (SLACK_ADVENT_CHANNEL). Resolves true if they've
 *  just been added, false if they were already in it or it didn't work. The
 *  bot must be in the channel. */
async function invite(slackId: string): Promise<boolean> {
  const body = await slack('conversations.invite', { channel: SLACK_ADVENT_CHANNEL, users: slackId });
  // already_in_channel is fine; guests (cant_invite, user_is_restricted)
  // can't be added by a bot
  if (!body.ok && body.error !== 'already_in_channel') {
    console.error(`Couldn't add ${slackId} to #advent: ${body.error}`);
  }
  return body.ok;
}

const enabled = () => Boolean(SLACK_BOT_TOKEN && SLACK_ADVENT_CHANNEL);

/** Adds someone who signed in to #advent. Runs in the background and never
 *  throws: sign-in shouldn't fail or slow down because of Slack. */
export function addToAdventChannel(slackId: string | null | undefined): void {
  if (!enabled() || !slackId) return;
  invite(slackId).catch((error) => console.error(`Couldn't add ${slackId} to #advent: ${error}`));
}

/** Adds whoever has this email in Slack to #advent, and DMs them to say so:
 *  nothing checks that the email was theirs, so they should know why. Runs
 *  in the background and never throws. */
export function addRsvpToAdventChannel(email: string): void {
  if (!enabled()) return;
  (async () => {
    const found = await slack('users.lookupByEmail', { email });
    if (!found.ok) {
      // users_not_found just means they're not in the Slack
      if (found.error !== 'users_not_found') console.error(`Couldn't look up an RSVP in Slack: ${found.error}`);
      return;
    }
    const slackId = (found.user as { id: string }).id;
    if (!(await invite(slackId))) return;
    const sent = await slack('chat.postMessage', {
      channel: slackId,
      text:
        `Hey! You've been added to <#${SLACK_ADVENT_CHANNEL}> because your email was used to RSVP ` +
        `for Advent (https://advent.hackclub.com). If that wasn't you, feel free to leave the channel.`,
    });
    if (!sent.ok) console.error(`Couldn't DM ${slackId} about #advent: ${sent.error}`);
  })().catch((error) => console.error(`Couldn't add an RSVP to #advent: ${error}`));
}

export type ChannelInfo =
  | { ok: true; name: string; isPrivate: boolean; isArchived: boolean; creator: string | null }
  | { ok: false; error: string };

/** A channel's name, whether it's private or archived, and who made it
 *  (conversations.info, with channels:read: public channels need no
 *  joining, and private ones the bot isn't in answer channel_not_found).
 *  For the Slack bot missions' pre-ship checks. Rejects if Slack can't be
 *  reached. */
export async function channelInfo(channel: string): Promise<ChannelInfo> {
  if (!SLACK_BOT_TOKEN) return { ok: false, error: 'not_configured' };
  const body = await slack('conversations.info', { channel });
  if (!body.ok) return { ok: false, error: body.error ?? 'unknown_error' };
  const c = body.channel as { name?: string; is_private?: boolean; is_archived?: boolean; is_channel?: boolean; is_im?: boolean; is_mpim?: boolean; creator?: string };
  return {
    ok: true,
    name: c.name ?? '',
    isPrivate: Boolean(c.is_private || c.is_im || c.is_mpim),
    isArchived: Boolean(c.is_archived),
    creator: c.creator ?? null,
  };
}

export type SlackUser = { id: string; isBot: boolean; name: string; appId: string | null; customPicture: boolean };

// users.info answers, kept for a while: channels share members, and Slack
// only says who's a bot one person at a time
const userCache = ((globalThis as { __adventSlackUsers?: Map<string, { at: number; user: SlackUser | null }> }).__adventSlackUsers ??= new Map());
const USER_CACHE_FOR = 30 * 60_000;

/** Someone in the Slack (null if there's no such user, or they're
 *  deactivated): whether they're a bot, which app, and whether their picture
 *  is their own. A bot's own picture is the app icon uploaded for it; Slack's
 *  default one is a gravatar of a stock avatar. Rejects if Slack refuses. */
export async function slackUser(id: string): Promise<SlackUser | null> {
  const hit = userCache.get(id);
  if (hit && Date.now() - hit.at < USER_CACHE_FOR) return hit.user;
  const body = await slack('users.info', { user: id });
  if (!body.ok && body.error !== 'user_not_found') throw new Error(`users.info: ${body.error}`);
  const u = body.user as
    | { is_bot?: boolean; deleted?: boolean; name?: string; real_name?: string; profile?: { is_custom_image?: boolean; image_72?: string; real_name?: string; display_name?: string; api_app_id?: string } }
    | undefined;
  const user: SlackUser | null =
    u && !u.deleted
      ? {
          id,
          isBot: Boolean(u.is_bot),
          name: u.profile?.display_name || u.profile?.real_name || u.real_name || u.name || id,
          appId: u.profile?.api_app_id || null,
          customPicture: u.profile?.is_custom_image === true || /^https:\/\/avatars\.slack-edge\.com\//.test(u.profile?.image_72 ?? ''),
        }
      : null;
  userCache.set(id, { at: Date.now(), user });
  if (userCache.size > 20_000) userCache.delete(userCache.keys().next().value!);
  return user;
}

/** A public channel's member IDs (up to `max`); `complete` says whether that
 *  was all of them. Rejects if Slack refuses. */
export async function channelMembers(channel: string, max = 3000): Promise<{ members: string[]; complete: boolean }> {
  const members: string[] = [];
  let cursor = '';
  do {
    const body = await slack('conversations.members', { channel, limit: '1000', ...(cursor ? { cursor } : {}) });
    if (!body.ok) throw new Error(`conversations.members: ${body.error}`);
    members.push(...((body.members as string[]) ?? []));
    cursor = String((body.response_metadata as { next_cursor?: string } | undefined)?.next_cursor ?? '');
  } while (cursor && members.length < max);
  return { members, complete: !cursor };
}

/**
 * The private explanations sent when a click on a reply's "Share publicly"
 * button posts nothing.
 */

/**
 * The `/debuginteractions` retrigger replays a recorded share click with a
 * stand-in interaction that has no message to share.
 */
export const SHARE_NOT_REPLAYABLE_MESSAGE =
  'Sharing works only from the Share publicly button on the reply itself, so it cannot be replayed.';

export const SHARE_MEMBER_CANNOT_POST_MESSAGE =
  "You can't post messages in this channel, so this reply was not shared.";

export const SHARE_BOT_CANNOT_POST_MESSAGE =
  "I'm not allowed to post messages in this channel, so this reply was not shared.";

export const SHARE_TOO_LONG_MESSAGE =
  "This reply is too long to share: with a line saying who shared it, it would go over Discord's 2000-character limit.";

export const SHARE_ALREADY_SHARED_MESSAGE =
  'This reply has already been shared, or is being shared right now.';

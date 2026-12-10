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

/** The text of the private message that offers to share a full reply. */
export const SHARE_PROMPT_MESSAGE = 'Share the reply above with the channel?';

/** A share prompt the bot no longer holds, such as after a restart. */
export const SHARE_PROMPT_GONE_MESSAGE =
  'This share offer has expired, so the reply was not shared. Run the command again to share it.';

/** Discord rejected the post for a reason other than permissions. */
export const SHARE_FAILED_MESSAGE =
  'Something went wrong, so this reply was not shared. You can try again.';

/** The post failed in a way that does not show whether it went out. */
export const SHARE_OUTCOME_UNKNOWN_MESSAGE =
  'Something went wrong while sharing this reply, and I could not confirm whether it was posted. Check the channel before trying again.';

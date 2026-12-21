import type { TpFeedEmbedLike } from './tp-feed-embed';

/**
 * One message from the TP feed channel, as far as the feed parser reads it.
 * Each caller maps its own message shape to this: the bot a discord.js
 * `Message` (`webhookId`, `embeds[0]`), a tool a raw REST message
 * (`webhook_id`, `embeds[0]`).
 */
export interface TpFeedMessageInput {
  readonly id: string;
  /** Whether a webhook (TP's integration) posted the message. */
  readonly fromWebhook: boolean;
  /** The message's first embed, if it has one. */
  readonly embed: TpFeedEmbedLike | undefined;
}

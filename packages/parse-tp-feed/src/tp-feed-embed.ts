/** One embed field, as far as this package reads it. */
export interface TpFeedEmbedFieldLike {
  readonly name: string;
  readonly value?: string;
}

/**
 * The part of a TP webhook embed this package reads. Structural on
 * purpose: discord.js's `Embed` (the live bot) and the raw REST JSON a tool
 * fetches both satisfy it, so this package needs no discord.js dependency.
 */
export interface TpFeedEmbedLike {
  readonly title?: string | null;
  readonly description?: string | null;
  readonly url?: string | null;
  readonly author?: {
    readonly name?: string;
    readonly url?: string | null;
  } | null;
  readonly fields?: readonly TpFeedEmbedFieldLike[];
  readonly footer?: { readonly text?: string } | null;
}

/** The embed author name TP gives every advancement report. */
export const TP_FEED_ADVANCEMENT_AUTHOR = 'New skill/characteristic';

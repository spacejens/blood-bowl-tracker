/**
 * One embed field, as far as this package reads it. `value` also accepts
 * `undefined`, for the reason given on {@link TpFeedEmbedLike}.
 */
export interface TpFeedEmbedFieldLike {
  readonly name: string;
  readonly value?: string | undefined;
}

/**
 * The part of a TP webhook embed this package reads. Structural on
 * purpose: discord.js's `Embed` (the live bot) and the raw REST JSON a tool
 * fetches both satisfy it, so this package needs no discord.js dependency.
 *
 * Every optional field also accepts `undefined`, because a tool passes the
 * output of its zod schema, whose optional fields are typed that way, and this
 * package only reads them.
 */
export interface TpFeedEmbedLike {
  readonly title?: string | null | undefined;
  readonly description?: string | null | undefined;
  readonly url?: string | null | undefined;
  readonly author?:
    | {
        readonly name?: string | undefined;
        readonly url?: string | null | undefined;
      }
    | null
    | undefined;
  readonly fields?: readonly TpFeedEmbedFieldLike[] | undefined;
  readonly footer?: { readonly text?: string | undefined } | null | undefined;
}

/** The embed author name TP gives every advancement report. */
export const TP_FEED_ADVANCEMENT_AUTHOR = 'New skill/characteristic';

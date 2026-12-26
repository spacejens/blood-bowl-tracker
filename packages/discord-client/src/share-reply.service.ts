import { randomUUID } from 'node:crypto';

import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type {
  ButtonInteraction,
  InteractionReplyOptions,
  Message,
  RepliableInteraction,
} from 'discord.js';
import {
  DiscordAPIError,
  MessageFlags,
  RESTJSONErrorCodes,
  userMention,
} from 'discord.js';

import { ALREADY_ANSWERED_REPLY } from './already-answered-reply';
import { ChannelPostPermissionService } from './channel-post-permission.service';
import type { CommandReply } from './interaction-reply-shape.service';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import { ShareButtonService } from './share-button.service';
import {
  SHARE_ALREADY_SHARED_MESSAGE,
  SHARE_BOT_CANNOT_POST_MESSAGE,
  SHARE_FAILED_MESSAGE,
  SHARE_MEMBER_CANNOT_POST_MESSAGE,
  SHARE_NOT_REPLAYABLE_MESSAGE,
  SHARE_OUTCOME_UNKNOWN_MESSAGE,
  SHARE_PROMPT_GONE_MESSAGE,
  SHARE_PROMPT_MESSAGE,
  SHARE_TOO_LONG_MESSAGE,
} from './share-reply-messages';

/** Discord's limit on a message's text. */
const MAX_MESSAGE_LENGTH = 2000;

/** How many shared private messages are remembered to refuse a repeat share. */
const MAX_REMEMBERED_SHARES = 1000;

/** How many share prompts are held, so the offer can still be accepted. */
const MAX_REMEMBERED_PROMPTS = 200;

/** A private reply to share, and the interaction whose reply it is. */
interface ShareSource {
  message: Message;
  replyInteraction: RepliableInteraction;
  /** The key of the share prompt that was clicked, if one was. */
  promptKey?: string;
}

/** The Discord API errors meaning the bot may not post in the channel. */
const BOT_REFUSED_ERROR_CODES: ReadonlySet<number | string> = new Set([
  RESTJSONErrorCodes.MissingAccess,
  RESTJSONErrorCodes.MissingPermissions,
]);

/**
 * Handles a click on a private reply's "Share publicly" button: posts the
 * reply to the channel as a normal bot message, then removes the private
 * reply.
 *
 * The post copies the reply's text, embeds and components except the share
 * button, so others can explore from it (their clicks are answered
 * privately, as on any public bot post). Its text starts with a line naming
 * the user who shared it, with every mention suppressed so nobody is
 * notified.
 *
 * Nothing is posted, and the user gets a new private explanation instead,
 * when the member cannot post in the channel (re-checked here, since it may
 * have changed since the reply, and unknown permissions count as cannot),
 * when the bot cannot, or when the attribution line would push the text
 * over Discord's 2000-character limit. Text is never truncated.
 *
 * Once the checks pass the click is acknowledged straight away, before the
 * post is sent, so a slow post cannot outlast Discord's three seconds for
 * answering. From then on the handler answers the interaction itself and
 * returns `ALREADY_ANSWERED_REPLY`, so the dispatcher sends nothing more: the
 * public post is the confirmation, and the private reply is deleted. A
 * private reply that a command edited while the post was being sent (a
 * progress message becoming its result) is left in place, so the new version
 * is not lost unseen. A refusal by Discord after the acknowledgement is sent
 * as a new private message.
 *
 * The `/debuginteractions` retrigger calls this handler with a stand-in
 * interaction that has only `customId` and `member`; there is no message to
 * share, so it answers with an explanation.
 */
@Injectable()
export class ShareReplyService {
  private readonly logger = new Logger(ShareReplyService.name);
  /** Private messages, at an edit, whose post is being sent right now. */
  private readonly pendingShares = new Set<string>();
  /** Private messages, at an edit, already shared, most recent last. */
  private readonly completedShares = new Set<string>();
  /** Replies offered through a share prompt, oldest first, by prompt key. */
  private readonly prompts = new Map<
    string,
    { message: Message; interaction: RepliableInteraction }
  >();

  constructor(
    private readonly shareButton: ShareButtonService,
    private readonly postPermission: ChannelPostPermissionService,
    private readonly replyShape: InteractionReplyShapeService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async share(
    interaction: ButtonInteraction,
  ): Promise<string | InteractionReplyOptions> {
    if (typeof interaction.deferUpdate !== 'function') {
      return SHARE_NOT_REPLAYABLE_MESSAGE;
    }
    if (this.postPermission.memberPermission(interaction) !== 'allowed') {
      return SHARE_MEMBER_CANNOT_POST_MESSAGE;
    }
    const source = this.sourceOf(interaction);
    if (!source) {
      return SHARE_PROMPT_GONE_MESSAGE;
    }
    const { message } = source;
    const { channel } = interaction;
    if (
      !channel?.isSendable() ||
      !this.postPermission.botCanPost(interaction)
    ) {
      return SHARE_BOT_CANNOT_POST_MESSAGE;
    }
    const attribution = `Shared by ${userMention(interaction.user.id)}`;
    const content =
      message.content === ''
        ? attribution
        : `${attribution}\n${message.content}`;
    if (content.length > MAX_MESSAGE_LENGTH) {
      return SHARE_TOO_LONG_MESSAGE;
    }
    const embeds = message.embeds.map((embed) => embed.toJSON());
    const components = this.shareButton.withoutShareRow(
      message.components.map((component) => component.toJSON()),
    );
    const shareKey = `${message.id}@${message.editedTimestamp ?? 0}`;
    if (!this.claim(shareKey)) {
      return SHARE_ALREADY_SHARED_MESSAGE;
    }
    try {
      await interaction.deferUpdate();
    } catch (error) {
      this.settle(shareKey, false);
      throw error;
    }
    try {
      await channel.send({
        content,
        embeds,
        components,
        allowedMentions: { parse: [] },
      });
    } catch (error) {
      // An error response from Discord means it did not post; any other
      // failure (a lost response, a timeout) may have happened after it did,
      // so that claim is kept rather than risking a duplicate.
      this.settle(shareKey, !(error instanceof DiscordAPIError));
      await this.explainPrivately(interaction, this.failureMessage(error));
      return ALREADY_ANSWERED_REPLY;
    }
    this.settle(shareKey, true);
    await this.removePrivateReplies(interaction, source);
    return ALREADY_ANSWERED_REPLY;
  }

  /**
   * Records the private message, at its current edit, as being shared,
   * unless it already is (or was): two clicks arriving before the button is
   * taken off would otherwise both post. The key includes when the message
   * was last edited, so a command that replaces its reply (such as a progress
   * message becoming its result) can have the new content shared.
   */
  private claim(shareKey: string): boolean {
    if (
      this.pendingShares.has(shareKey) ||
      this.completedShares.has(shareKey)
    ) {
      return false;
    }
    this.pendingShares.add(shareKey);
    return true;
  }

  /**
   * Ends a claim once its send has settled. A post known not to have
   * happened releases its claim so the user can try once more; one that did
   * happen, or may have, keeps it among the completed shares. Only the most recent
   * `MAX_REMEMBERED_SHARES` completed shares are kept, so the record cannot
   * grow without bound; an old private reply whose record is gone can be
   * shared again. Claims still being sent are never evicted.
   */
  private settle(shareKey: string, posted: boolean): void {
    this.pendingShares.delete(shareKey);
    if (!posted) {
      return;
    }
    this.completedShares.add(shareKey);
    const [oldest] = this.completedShares;
    if (
      this.completedShares.size > MAX_REMEMBERED_SHARES &&
      oldest !== undefined
    ) {
      this.completedShares.delete(oldest);
    }
  }

  /**
   * Sends `content` as a private follow-up. The click is already
   * acknowledged, so a failure here is only logged: letting it reach the
   * dispatcher would have it edit the private reply into an error message.
   */
  private async explainPrivately(
    interaction: ButtonInteraction,
    content: string,
  ): Promise<void> {
    try {
      await interaction.followUp({
        content,
        flags: MessageFlags.Ephemeral,
      });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to explain a failed share',
        error,
      );
    }
  }

  /**
   * The private explanation for a failed post. The failure is logged unless
   * it is the bot lacking permission, which the user can act on. Only an
   * error response from Discord shows that nothing was posted; any other
   * failure leaves the outcome unknown.
   */
  private failureMessage(error: unknown): string {
    if (error instanceof DiscordAPIError) {
      if (BOT_REFUSED_ERROR_CODES.has(error.code)) {
        return SHARE_BOT_CANNOT_POST_MESSAGE;
      }
      this.errorLog.logError(this.logger, 'Failed to share a reply', error);
      return SHARE_FAILED_MESSAGE;
    }
    this.errorLog.logError(
      this.logger,
      'Failed to share a reply, outcome unknown',
      error,
    );
    return SHARE_OUTCOME_UNKNOWN_MESSAGE;
  }

  /**
   * Offers to share the reply just sent to `interaction` when it has no room
   * for the share button, because all five of its action rows are in use:
   * sends a private follow-up carrying the button, which shares that reply.
   * Does nothing for any other reply. The offer is held in memory, so it
   * stops working when the bot restarts. A failure to make the offer is
   * ignored; the reply itself has already gone out.
   */
  async offerPrompt(
    interaction: RepliableInteraction,
    reply: CommandReply,
  ): Promise<void> {
    if (!this.replyShape.needsSharePrompt(reply, interaction)) {
      return;
    }
    try {
      const message = await interaction.fetchReply();
      const key = randomUUID();
      this.prompts.set(key, { message, interaction });
      const [oldest] = this.prompts.keys();
      if (this.prompts.size > MAX_REMEMBERED_PROMPTS && oldest !== undefined) {
        this.prompts.delete(oldest);
      }
      await interaction.followUp({
        content: SHARE_PROMPT_MESSAGE,
        flags: MessageFlags.Ephemeral,
        components: [this.shareButton.row(key)],
      });
    } catch {
      // The offer is optional.
    }
  }

  /**
   * The private reply a click shares: the message the button is on, or for
   * the button of a share prompt the reply it was offered for. `undefined`
   * when that prompt is no longer held.
   */
  private sourceOf(interaction: ButtonInteraction): ShareSource | undefined {
    const promptKey = this.shareButton.promptKey(interaction.customId);
    if (promptKey === undefined) {
      return { message: interaction.message, replyInteraction: interaction };
    }
    const prompt = this.prompts.get(promptKey);
    return (
      prompt && {
        message: prompt.message,
        replyInteraction: prompt.interaction,
        promptKey,
      }
    );
  }

  /**
   * Deletes the private reply the shared post was made from, unless a
   * command edited it since (a progress message becoming its result), and the
   * share prompt that was clicked, if one was. A failure to read or delete
   * is ignored: the post is already public and the record of the share
   * stops a second one.
   */
  private async removePrivateReplies(
    interaction: ButtonInteraction,
    source: ShareSource,
  ): Promise<void> {
    const { message, replyInteraction, promptKey } = source;
    const current = await replyInteraction.fetchReply().catch(() => undefined);
    const edited =
      current && current.editedTimestamp !== message.editedTimestamp;
    if (!edited) {
      await replyInteraction.deleteReply().catch(() => undefined);
    }
    if (promptKey !== undefined) {
      this.prompts.delete(promptKey);
      await interaction.deleteReply().catch(() => undefined);
    }
  }
}

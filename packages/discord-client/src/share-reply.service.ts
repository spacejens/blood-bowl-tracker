import { Injectable } from '@nestjs/common';
import type { ButtonInteraction, InteractionReplyOptions } from 'discord.js';
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes } from 'discord.js';

import { ALREADY_ANSWERED_REPLY } from './already-answered-reply';
import { ChannelPostPermissionService } from './channel-post-permission.service';
import { ShareButtonService } from './share-button.service';
import {
  SHARE_ALREADY_SHARED_MESSAGE,
  SHARE_BOT_CANNOT_POST_MESSAGE,
  SHARE_MEMBER_CANNOT_POST_MESSAGE,
  SHARE_NOT_REPLAYABLE_MESSAGE,
  SHARE_TOO_LONG_MESSAGE,
} from './share-reply-messages';

/** Discord's limit on a message's text. */
const MAX_MESSAGE_LENGTH = 2000;

/** How many shared private messages are remembered to refuse a repeat share. */
const MAX_REMEMBERED_SHARES = 1000;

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
  /** Private messages, at an edit, whose post is being sent right now. */
  private readonly pendingShares = new Set<string>();
  /** Private messages, at an edit, already shared, most recent last. */
  private readonly completedShares = new Set<string>();

  constructor(
    private readonly shareButton: ShareButtonService,
    private readonly postPermission: ChannelPostPermissionService,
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
    const { channel, message } = interaction;
    if (
      !channel?.isSendable() ||
      !this.postPermission.botCanPost(interaction)
    ) {
      return SHARE_BOT_CANNOT_POST_MESSAGE;
    }
    const attribution = `Shared by <@${interaction.user.id}>`;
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
      if (
        error instanceof DiscordAPIError &&
        BOT_REFUSED_ERROR_CODES.has(error.code)
      ) {
        await interaction.followUp({
          content: SHARE_BOT_CANNOT_POST_MESSAGE,
          flags: MessageFlags.Ephemeral,
        });
        return ALREADY_ANSWERED_REPLY;
      }
      throw error;
    }
    this.settle(shareKey, true);
    await this.removePrivateReply(interaction);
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
    if (this.completedShares.size > MAX_REMEMBERED_SHARES) {
      const [oldest] = this.completedShares;
      this.completedShares.delete(oldest);
    }
  }

  /**
   * Deletes the private reply the shared post was made from, unless a
   * command edited it since the click (a progress message becoming its
   * result). A failure to read or delete it is ignored: the post is already
   * public and the record of the share stops a second one.
   */
  private async removePrivateReply(
    interaction: ButtonInteraction,
  ): Promise<void> {
    try {
      const current = await interaction.fetchReply().catch(() => undefined);
      if (
        current &&
        current.editedTimestamp !== interaction.message.editedTimestamp
      ) {
        return;
      }
      await interaction.deleteReply();
    } catch {
      // Nothing more to do for a reply that cannot be deleted.
    }
  }
}

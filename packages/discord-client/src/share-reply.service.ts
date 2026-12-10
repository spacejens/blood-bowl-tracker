import { Injectable } from '@nestjs/common';
import type { ButtonInteraction, InteractionReplyOptions } from 'discord.js';
import { DiscordAPIError, RESTJSONErrorCodes } from 'discord.js';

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
 * reply to the channel as a normal bot message, then takes the button off
 * the private reply.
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
 * On success the click is answered by updating only the components of the
 * message it is on, leaving its text and embeds as they are now, so a command
 * that edited its reply while the post was being sent keeps that edit. The
 * share row is not among the components kept. The handler has then answered
 * the interaction itself and returns `ALREADY_ANSWERED_REPLY`, so the
 * dispatcher sends nothing more. The public post is the confirmation.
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
    if (typeof interaction.update !== 'function') {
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
        return SHARE_BOT_CANNOT_POST_MESSAGE;
      }
      throw error;
    }
    this.settle(shareKey, true);
    if (await this.wasEditedSince(interaction)) {
      // A newer version of the reply, with its own share button, has replaced
      // the one that was shared; leave it as it is.
      await interaction.deferUpdate();
    } else {
      await interaction.update({ components });
    }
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
   * Whether the private message was edited after the click that is being
   * answered, such as a progress message becoming its result while the post
   * was being sent. A message that cannot be read again counts as unedited.
   */
  private async wasEditedSince(
    interaction: ButtonInteraction,
  ): Promise<boolean> {
    try {
      const current = await interaction.webhook.fetchMessage(
        interaction.message.id,
      );
      return current.editedTimestamp !== interaction.message.editedTimestamp;
    } catch {
      return false;
    }
  }
}

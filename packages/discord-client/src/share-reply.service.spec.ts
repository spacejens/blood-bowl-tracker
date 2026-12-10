import { Test } from '@nestjs/testing';
import type { ButtonInteraction } from 'discord.js';
import {
  DiscordAPIError,
  PermissionFlagsBits,
  PermissionsBitField,
  RESTJSONErrorCodes,
} from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ALREADY_ANSWERED_REPLY } from './already-answered-reply';
import { ChannelPostPermissionService } from './channel-post-permission.service';
import {
  SHARE_BUTTON_CUSTOM_ID,
  ShareButtonService,
} from './share-button.service';
import { EXPECTED_SHARE_ROW } from './share-button.test-helpers';
import { ShareReplyService } from './share-reply.service';
import {
  SHARE_ALREADY_SHARED_MESSAGE,
  SHARE_BOT_CANNOT_POST_MESSAGE,
  SHARE_MEMBER_CANNOT_POST_MESSAGE,
  SHARE_NOT_REPLAYABLE_MESSAGE,
  SHARE_TOO_LONG_MESSAGE,
} from './share-reply-messages';

const EMBED = { title: 'Orc' };
const DRILL_ROW = {
  type: 1,
  components: [
    { type: 2, style: 2, label: 'Orc', custom_id: 'deepdive:race:1' },
  ],
};
const ATTRIBUTION = 'Shared by <@u1>';

function apiError(code: number): DiscordAPIError {
  return new DiscordAPIError(
    { code, message: 'Discord said no' },
    code,
    403,
    'POST',
    '/channels/c1/messages',
    {},
  );
}

interface ClickOptions {
  /** The id of the private message the button is on. */
  messageId?: string;
  /** When the private message was last edited; `null` if never. */
  editedTimestamp?: number | null;
  content?: string;
  member?: bigint[] | null;
  app?: bigint[];
  thread?: boolean;
  /** `null` means Discord gave no channel object. */
  sendable?: boolean | null;
}

/** A click on the share button of a private reply in a guild channel. */
function shareClick({
  messageId = 'm1',
  editedTimestamp = null,
  content = 'Orc facts',
  member = [PermissionFlagsBits.SendMessages],
  app = [PermissionFlagsBits.SendMessages],
  thread = false,
  sendable = true,
}: ClickOptions = {}) {
  const send = vi.fn().mockResolvedValue(undefined);
  const update = vi.fn().mockResolvedValue(undefined);
  const deferUpdate = vi.fn().mockResolvedValue(undefined);
  const fetchMessage = vi.fn().mockResolvedValue({ editedTimestamp });
  const channel =
    sendable === null
      ? null
      : { isSendable: () => sendable, isThread: () => thread, send };
  const interaction = {
    customId: SHARE_BUTTON_CUSTOM_ID,
    user: { id: 'u1' },
    guildId: 'g1',
    memberPermissions: member === null ? null : new PermissionsBitField(member),
    appPermissions: new PermissionsBitField(app),
    channel,
    message: {
      id: messageId,
      editedTimestamp,
      content,
      embeds: [{ toJSON: () => EMBED }],
      components: [
        { toJSON: () => DRILL_ROW },
        { toJSON: () => EXPECTED_SHARE_ROW },
      ],
    },
    update,
    deferUpdate,
    webhook: { fetchMessage },
  } as unknown as ButtonInteraction;
  return { interaction, send, update, deferUpdate, fetchMessage };
}

describe('ShareReplyService', () => {
  let service: ShareReplyService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ShareReplyService,
        ShareButtonService,
        ChannelPostPermissionService,
      ],
    }).compile();
    service = moduleRef.get(ShareReplyService);
  });

  describe('when the reply can be shared', () => {
    it('posts the content with a silent attribution line, the embeds and the other components', async () => {
      const { interaction, send } = shareClick();

      await service.share(interaction);

      expect(send).toHaveBeenCalledWith({
        content: `${ATTRIBUTION}\nOrc facts`,
        embeds: [EMBED],
        components: [DRILL_ROW],
        allowedMentions: { parse: [] },
      });
    });

    it('posts only the attribution line when the reply has no text', async () => {
      const { interaction, send } = shareClick({ content: '' });

      await service.share(interaction);

      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ content: ATTRIBUTION }),
      );
    });

    it('then takes the share button off by updating only the components, and sends nothing more', async () => {
      const { interaction, send, update } = shareClick();

      const result = await service.share(interaction);

      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({ components: [DRILL_ROW] });
      expect(send.mock.invocationCallOrder[0]).toBeLessThan(
        update.mock.invocationCallOrder[0],
      );
      expect(result).toBe(ALREADY_ANSWERED_REPLY);
    });

    it('posts in a thread when both may send messages in threads', async () => {
      const { interaction, send } = shareClick({
        member: [PermissionFlagsBits.SendMessagesInThreads],
        app: [PermissionFlagsBits.SendMessagesInThreads],
        thread: true,
      });

      await service.share(interaction);

      expect(send).toHaveBeenCalled();
    });

    it('posts content exactly at the 2000-character limit', async () => {
      const content = 'x'.repeat(2000 - `${ATTRIBUTION}\n`.length);
      const { interaction, send } = shareClick({ content });

      await service.share(interaction);

      expect(send).toHaveBeenCalled();
    });
  });

  describe('when nothing is posted', () => {
    async function expectRefused(
      click: ReturnType<typeof shareClick>,
      message: string,
    ): Promise<void> {
      await expect(service.share(click.interaction)).resolves.toBe(message);
      expect(click.send).not.toHaveBeenCalled();
      expect(click.update).not.toHaveBeenCalled();
    }

    it('refuses a member who cannot post in the channel', async () => {
      await expectRefused(
        shareClick({ member: [] }),
        SHARE_MEMBER_CANNOT_POST_MESSAGE,
      );
    });

    it("refuses when the member's permissions are unknown", async () => {
      await expectRefused(
        shareClick({ member: null }),
        SHARE_MEMBER_CANNOT_POST_MESSAGE,
      );
    });

    it('refuses a member who can post in channels but not in threads, in a thread', async () => {
      await expectRefused(
        shareClick({
          member: [PermissionFlagsBits.SendMessages],
          app: [PermissionFlagsBits.SendMessagesInThreads],
          thread: true,
        }),
        SHARE_MEMBER_CANNOT_POST_MESSAGE,
      );
    });

    it('explains when the bot cannot post in the channel', async () => {
      await expectRefused(
        shareClick({ app: [] }),
        SHARE_BOT_CANNOT_POST_MESSAGE,
      );
    });

    it('explains when the channel cannot be sent to', async () => {
      await expectRefused(
        shareClick({ sendable: false }),
        SHARE_BOT_CANNOT_POST_MESSAGE,
      );
    });

    it('explains when there is no channel object', async () => {
      await expectRefused(
        shareClick({ sendable: null }),
        SHARE_BOT_CANNOT_POST_MESSAGE,
      );
    });

    it('refuses content one character over the limit with the attribution line', async () => {
      const content = 'x'.repeat(2001 - `${ATTRIBUTION}\n`.length);
      await expectRefused(shareClick({ content }), SHARE_TOO_LONG_MESSAGE);
    });

    it('explains that a replayed share click cannot share anything', async () => {
      const standIn = {
        customId: SHARE_BUTTON_CUSTOM_ID,
      } as unknown as ButtonInteraction;

      await expect(service.share(standIn)).resolves.toBe(
        SHARE_NOT_REPLAYABLE_MESSAGE,
      );
    });
  });

  describe('when the same reply is shared again', () => {
    it('refuses a second click on a reply that was already shared', async () => {
      const first = shareClick();
      const second = shareClick();
      await service.share(first.interaction);

      await expect(service.share(second.interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
      expect(second.send).not.toHaveBeenCalled();
      expect(second.update).not.toHaveBeenCalled();
    });

    it('refuses a second click while the first share is still being sent', async () => {
      const first = shareClick();
      let finishSend: () => void = () => undefined;
      first.send.mockReturnValue(
        new Promise<void>((resolve) => {
          finishSend = resolve;
        }),
      );
      const second = shareClick();

      const firstShare = service.share(first.interaction);
      await expect(service.share(second.interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
      finishSend();
      await firstShare;

      expect(first.send).toHaveBeenCalledTimes(1);
      expect(second.send).not.toHaveBeenCalled();
    });

    it('lets the same message be shared again after it was edited, such as a command replacing its progress with its result', async () => {
      await service.share(shareClick({ editedTimestamp: 1000 }).interaction);
      const afterEdit = shareClick({ editedTimestamp: 2000 });

      await service.share(afterEdit.interaction);

      expect(afterEdit.send).toHaveBeenCalledTimes(1);
    });

    it('still refuses the same message at the same edit', async () => {
      await service.share(shareClick({ editedTimestamp: 1000 }).interaction);
      const repeat = shareClick({ editedTimestamp: 1000 });

      await expect(service.share(repeat.interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
    });

    it('lets a different reply be shared', async () => {
      await service.share(shareClick({ messageId: 'm1' }).interaction);
      const other = shareClick({ messageId: 'm2' });

      await service.share(other.interaction);

      expect(other.send).toHaveBeenCalledTimes(1);
    });

    it('lets the user try again after a post that failed', async () => {
      const failed = shareClick();
      failed.send.mockRejectedValue(apiError(RESTJSONErrorCodes.MissingAccess));
      await service.share(failed.interaction);
      const retry = shareClick();

      await service.share(retry.interaction);

      expect(retry.send).toHaveBeenCalledTimes(1);
    });

    it('keeps a reply shared when only taking the button off failed', async () => {
      const first = shareClick();
      first.update.mockRejectedValue(new Error('too late'));
      await expect(service.share(first.interaction)).rejects.toThrow(
        'too late',
      );

      await expect(service.share(shareClick().interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
    });

    it('leaves the message alone when it was edited while the post was being sent, so the new version keeps its share button', async () => {
      const click = shareClick({ editedTimestamp: 100 });
      click.fetchMessage.mockResolvedValue({ editedTimestamp: 200 });

      await service.share(click.interaction);

      expect(click.update).not.toHaveBeenCalled();
      expect(click.deferUpdate).toHaveBeenCalledTimes(1);
    });

    it('still takes the button off when the message cannot be re-read', async () => {
      const click = shareClick();
      click.fetchMessage.mockRejectedValue(new Error('unknown message'));

      await service.share(click.interaction);

      expect(click.update).toHaveBeenCalledWith({ components: [DRILL_ROW] });
    });

    it('keeps refusing a share that is still being sent however many others complete meanwhile', async () => {
      const slow = shareClick({ messageId: 'slow' });
      let finishSend: () => void = () => undefined;
      slow.send.mockReturnValue(
        new Promise<void>((resolve) => {
          finishSend = resolve;
        }),
      );
      const pending = service.share(slow.interaction);
      for (let n = 0; n < 1001; n += 1) {
        await service.share(shareClick({ messageId: `m${n}` }).interaction);
      }
      const repeat = shareClick({ messageId: 'slow' });

      await expect(service.share(repeat.interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
      finishSend();
      await pending;

      expect(repeat.send).not.toHaveBeenCalled();
    });

    it('forgets the oldest shares once it remembers too many', async () => {
      for (let n = 0; n < 1001; n += 1) {
        await service.share(shareClick({ messageId: `m${n}` }).interaction);
      }
      const oldest = shareClick({ messageId: 'm0' });

      await service.share(oldest.interaction);

      expect(oldest.send).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the post fails', () => {
    it.each([
      RESTJSONErrorCodes.MissingPermissions,
      RESTJSONErrorCodes.MissingAccess,
    ])(
      'explains that the bot cannot post when Discord refuses it (%i), keeping the button',
      async (code) => {
        const click = shareClick();
        click.send.mockRejectedValue(apiError(code));

        await expect(service.share(click.interaction)).resolves.toBe(
          SHARE_BOT_CANNOT_POST_MESSAGE,
        );
        expect(click.update).not.toHaveBeenCalled();
      },
    );

    it('rethrows any other failure, keeping the button', async () => {
      const click = shareClick();
      const failure = new Error('network down');
      click.send.mockRejectedValue(failure);

      await expect(service.share(click.interaction)).rejects.toBe(failure);
      expect(click.update).not.toHaveBeenCalled();
    });

    it('keeps refusing a repeat after a failure that does not show whether Discord posted, such as a lost response', async () => {
      const click = shareClick();
      click.send.mockRejectedValue(new Error('network down'));
      await expect(service.share(click.interaction)).rejects.toThrow(
        'network down',
      );
      const repeat = shareClick();

      await expect(service.share(repeat.interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
      expect(repeat.send).not.toHaveBeenCalled();
    });

    it('lets the user try again after Discord rejected the post with an error response', async () => {
      const click = shareClick();
      click.send.mockRejectedValue(apiError(RESTJSONErrorCodes.UnknownChannel));
      await expect(service.share(click.interaction)).rejects.toThrow();
      const retry = shareClick();

      await service.share(retry.interaction);

      expect(retry.send).toHaveBeenCalledTimes(1);
    });

    it('rethrows a Discord API error that is not a permission refusal', async () => {
      const click = shareClick();
      const failure = apiError(RESTJSONErrorCodes.UnknownChannel);
      click.send.mockRejectedValue(failure);

      await expect(service.share(click.interaction)).rejects.toBe(failure);
    });
  });
});

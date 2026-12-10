import { Test } from '@nestjs/testing';
import type { ButtonInteraction } from 'discord.js';
import {
  DiscordAPIError,
  PermissionFlagsBits,
  PermissionsBitField,
  RESTJSONErrorCodes,
} from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChannelPostPermissionService } from './channel-post-permission.service';
import {
  SHARE_BUTTON_CUSTOM_ID,
  ShareButtonService,
} from './share-button.service';
import { EXPECTED_SHARE_ROW } from './share-button.test-helpers';
import { ShareReplyService } from './share-reply.service';
import {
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
  content?: string;
  member?: bigint[] | null;
  app?: bigint[];
  thread?: boolean;
  /** `null` means Discord gave no channel object. */
  sendable?: boolean | null;
}

/** A click on the share button of a private reply in a guild channel. */
function shareClick({
  content = 'Orc facts',
  member = [PermissionFlagsBits.SendMessages],
  app = [PermissionFlagsBits.SendMessages],
  thread = false,
  sendable = true,
}: ClickOptions = {}) {
  const send = vi.fn().mockResolvedValue(undefined);
  const deferUpdate = vi.fn().mockResolvedValue(undefined);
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
      content,
      embeds: [{ toJSON: () => EMBED }],
      components: [
        { toJSON: () => DRILL_ROW },
        { toJSON: () => EXPECTED_SHARE_ROW },
      ],
    },
    deferUpdate,
  } as unknown as ButtonInteraction;
  return { interaction, send, deferUpdate };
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

    it('then acknowledges the click as an update and returns the message without the share button', async () => {
      const { interaction, send, deferUpdate } = shareClick();

      const result = await service.share(interaction);

      expect(deferUpdate).toHaveBeenCalledTimes(1);
      expect(send.mock.invocationCallOrder[0]).toBeLessThan(
        deferUpdate.mock.invocationCallOrder[0],
      );
      expect(result).toEqual({
        content: 'Orc facts',
        embeds: [EMBED],
        components: [DRILL_ROW],
      });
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
      expect(click.deferUpdate).not.toHaveBeenCalled();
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
        expect(click.deferUpdate).not.toHaveBeenCalled();
      },
    );

    it('rethrows any other failure, keeping the button', async () => {
      const click = shareClick();
      const failure = new Error('network down');
      click.send.mockRejectedValue(failure);

      await expect(service.share(click.interaction)).rejects.toBe(failure);
      expect(click.deferUpdate).not.toHaveBeenCalled();
    });

    it('rethrows a Discord API error that is not a permission refusal', async () => {
      const click = shareClick();
      const failure = apiError(RESTJSONErrorCodes.UnknownChannel);
      click.send.mockRejectedValue(failure);

      await expect(service.share(click.interaction)).rejects.toBe(failure);
    });
  });
});

import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ButtonInteraction, RepliableInteraction } from 'discord.js';
import {
  DiscordAPIError,
  PermissionFlagsBits,
  PermissionsBitField,
  RESTJSONErrorCodes,
} from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ALREADY_ANSWERED_REPLY } from './already-answered-reply';
import { ChannelPostPermissionService } from './channel-post-permission.service';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import {
  SHARE_BUTTON_CUSTOM_ID,
  ShareButtonService,
} from './share-button.service';
import { EXPECTED_SHARE_ROW } from './share-button.test-helpers';
import { ShareReplyService } from './share-reply.service';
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

const EMBED = { title: 'Orc' };
const DRILL_ROW = {
  type: 1,
  components: [
    { type: 2, style: 2, label: 'Orc', custom_id: 'deepdive:race:1' },
  ],
};
const ATTRIBUTION = 'Shared by <@u1>';
const ROW = { type: 1, components: [] };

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
  /** The button's custom id; the reserved one unless a share prompt's. */
  customId?: string;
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
  customId = SHARE_BUTTON_CUSTOM_ID,
}: ClickOptions = {}) {
  const send = vi.fn().mockResolvedValue(undefined);
  const deferUpdate = vi.fn().mockResolvedValue(undefined);
  const deleteReply = vi.fn().mockResolvedValue(undefined);
  const followUp = vi.fn().mockResolvedValue(undefined);
  const fetchReply = vi.fn().mockResolvedValue({ editedTimestamp });
  const channel =
    sendable === null
      ? null
      : { isSendable: () => sendable, isThread: () => thread, send };
  const interaction = {
    customId,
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
    deferUpdate,
    deleteReply,
    followUp,
    fetchReply,
  } as unknown as ButtonInteraction;
  return { interaction, send, deferUpdate, deleteReply, followUp, fetchReply };
}

describe('ShareReplyService', () => {
  let service: ShareReplyService;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ShareReplyService,
        ShareButtonService,
        ChannelPostPermissionService,
        InteractionReplyShapeService,
        { provide: ErrorLogService, useValue: errorLog },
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

    it('acknowledges the click before posting, then deletes the private reply, and sends nothing more', async () => {
      const { interaction, send, deferUpdate, deleteReply } = shareClick();

      const result = await service.share(interaction);

      expect(deferUpdate).toHaveBeenCalledTimes(1);
      expect(deferUpdate.mock.invocationCallOrder[0]).toBeLessThan(
        defined(send.mock.invocationCallOrder[0]),
      );
      expect(deleteReply).toHaveBeenCalledTimes(1);
      expect(send.mock.invocationCallOrder[0]).toBeLessThan(
        defined(deleteReply.mock.invocationCallOrder[0]),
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

  describe('when the same reply is shared again', () => {
    it('refuses a second click on a reply that was already shared', async () => {
      const first = shareClick();
      const second = shareClick();
      await service.share(first.interaction);

      await expect(service.share(second.interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
      expect(second.send).not.toHaveBeenCalled();
      expect(second.deferUpdate).not.toHaveBeenCalled();
    });

    it('refuses a second click while the first share is still being sent', async () => {
      const first = shareClick();
      const { promise: sent, resolve: finishSend }: PromiseWithResolvers<void> =
        Promise.withResolvers();
      first.send.mockReturnValue(sent);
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

    it('keeps a reply shared when only deleting the private reply failed', async () => {
      const first = shareClick();
      first.deleteReply.mockRejectedValue(new Error('too late'));
      await expect(service.share(first.interaction)).resolves.toBe(
        ALREADY_ANSWERED_REPLY,
      );

      await expect(service.share(shareClick().interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
    });

    it('leaves the private reply alone when it was edited while the post was being sent, so the new version is not lost', async () => {
      const click = shareClick({ editedTimestamp: 100 });
      click.fetchReply.mockResolvedValue({ editedTimestamp: 200 });

      await service.share(click.interaction);

      expect(click.deleteReply).not.toHaveBeenCalled();
    });

    it('still deletes the private reply when it cannot be re-read', async () => {
      const click = shareClick();
      click.fetchReply.mockRejectedValue(new Error('unknown message'));

      await service.share(click.interaction);

      expect(click.deleteReply).toHaveBeenCalledTimes(1);
    });

    it('lets the user try again when the click could not be acknowledged', async () => {
      const first = shareClick();
      first.deferUpdate.mockRejectedValue(new Error('interaction expired'));
      await expect(service.share(first.interaction)).rejects.toThrow(
        'interaction expired',
      );
      const retry = shareClick();

      await service.share(retry.interaction);

      expect(first.send).not.toHaveBeenCalled();
      expect(retry.send).toHaveBeenCalledTimes(1);
    });

    it('keeps refusing a share that is still being sent however many others complete meanwhile', async () => {
      const slow = shareClick({ messageId: 'slow' });
      const { promise: sent, resolve: finishSend }: PromiseWithResolvers<void> =
        Promise.withResolvers();
      slow.send.mockReturnValue(sent);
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
      'explains privately that the bot cannot post when Discord refuses it (%i), keeping the private reply',
      async (code) => {
        const click = shareClick();
        click.send.mockRejectedValue(apiError(code));

        await expect(service.share(click.interaction)).resolves.toBe(
          ALREADY_ANSWERED_REPLY,
        );
        expect(click.followUp).toHaveBeenCalledWith({
          content: SHARE_BOT_CANNOT_POST_MESSAGE,
          flags: 64,
        });
        expect(click.deleteReply).not.toHaveBeenCalled();
        expect(errorLog.logError).not.toHaveBeenCalled();
      },
    );

    it('says privately that it could not confirm the outcome after any other failure, keeping the private reply', async () => {
      const click = shareClick();
      click.send.mockRejectedValue(new Error('network down'));

      await expect(service.share(click.interaction)).resolves.toBe(
        ALREADY_ANSWERED_REPLY,
      );
      expect(click.followUp).toHaveBeenCalledWith({
        content: SHARE_OUTCOME_UNKNOWN_MESSAGE,
        flags: 64,
      });
      expect(click.deleteReply).not.toHaveBeenCalled();
    });

    it('leaves the private reply alone and does not throw when the explanation cannot be sent either', async () => {
      const click = shareClick();
      const postFailure = new Error('network down');
      const followUpFailure = new Error('interaction expired');
      click.send.mockRejectedValue(postFailure);
      click.followUp.mockRejectedValue(followUpFailure);

      await expect(service.share(click.interaction)).resolves.toBe(
        ALREADY_ANSWERED_REPLY,
      );
      expect(click.deleteReply).not.toHaveBeenCalled();
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.any(Logger),
        'Failed to share a reply, outcome unknown',
        postFailure,
      );
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.any(Logger),
        'Failed to explain a failed share',
        followUpFailure,
      );
    });

    it('logs a failure it could not explain', async () => {
      const click = shareClick();
      const failure = new Error('network down');
      click.send.mockRejectedValue(failure);

      await service.share(click.interaction);

      expect(errorLog.logError).toHaveBeenCalledTimes(1);
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.any(Logger),
        'Failed to share a reply, outcome unknown',
        failure,
      );
    });

    it('keeps refusing a repeat after a failure that does not show whether Discord posted, such as a lost response', async () => {
      const click = shareClick();
      click.send.mockRejectedValue(new Error('network down'));
      await service.share(click.interaction);
      const repeat = shareClick();

      await expect(service.share(repeat.interaction)).resolves.toBe(
        SHARE_ALREADY_SHARED_MESSAGE,
      );
      expect(repeat.send).not.toHaveBeenCalled();
    });

    it('lets the user try again after Discord rejected the post with an error response', async () => {
      const click = shareClick();
      click.send.mockRejectedValue(apiError(RESTJSONErrorCodes.UnknownChannel));
      await service.share(click.interaction);
      const retry = shareClick();

      await service.share(retry.interaction);

      expect(retry.send).toHaveBeenCalledTimes(1);
    });

    it('says privately that nothing was posted, and may be retried, after a Discord error that is not a permission refusal', async () => {
      const click = shareClick();
      const error = apiError(RESTJSONErrorCodes.UnknownChannel);
      click.send.mockRejectedValue(error);

      await expect(service.share(click.interaction)).resolves.toBe(
        ALREADY_ANSWERED_REPLY,
      );
      expect(click.followUp).toHaveBeenCalledWith({
        content: SHARE_FAILED_MESSAGE,
        flags: 64,
      });
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.any(Logger),
        'Failed to share a reply',
        error,
      );
    });
  });

  describe('a share prompt for a reply with no room for the button', () => {
    /** The command's own reply, whose message is what gets shared. */
    function fullReply(editedTimestamp: number | null = null) {
      const message = (
        shareClick({ editedTimestamp }).interaction as unknown as {
          message: unknown;
        }
      ).message;
      return {
        guildId: 'g1',
        memberPermissions: null,
        fetchReply: vi.fn().mockResolvedValue(message),
        followUp: vi.fn().mockResolvedValue(undefined),
        deleteReply: vi.fn().mockResolvedValue(undefined),
      };
    }

    const FULL = {
      content: 'deep dive',
      components: [ROW, ROW, ROW, ROW, ROW],
    };

    async function offered(reply = fullReply()) {
      await service.offerPrompt(reply as unknown as RepliableInteraction, FULL);
      const [options] = reply.followUp.mock.calls[0] as [
        { components: { components: { custom_id: string }[] }[] },
      ];
      return {
        reply,
        customId: defined(options.components[0]?.components[0]).custom_id,
      };
    }

    it('sends a private follow-up whose button carries a key', async () => {
      const reply = fullReply();

      await service.offerPrompt(reply as unknown as RepliableInteraction, FULL);

      expect(reply.followUp).toHaveBeenCalledWith({
        content: SHARE_PROMPT_MESSAGE,
        flags: 64,
        components: [
          {
            ...EXPECTED_SHARE_ROW,
            components: [
              {
                ...EXPECTED_SHARE_ROW.components[0],
                custom_id: expect.stringMatching(
                  new RegExp(
                    `^${RegExp.escape(SHARE_BUTTON_CUSTOM_ID)}:.+`,
                    'v',
                  ),
                ) as unknown,
              },
            ],
          },
        ],
      });
    });

    it('does not let a failure to offer disturb the reply that was sent', async () => {
      const reply = fullReply();
      reply.followUp.mockRejectedValue(new Error('no room'));

      await expect(
        service.offerPrompt(reply as unknown as RepliableInteraction, FULL),
      ).resolves.toBeUndefined();
    });

    it('offers nothing for a reply the share button fits on', async () => {
      const reply = fullReply();

      await service.offerPrompt(reply as unknown as RepliableInteraction, {
        content: 'x',
        components: [ROW],
      });

      expect(reply.followUp).not.toHaveBeenCalled();
    });

    it('shares the original reply on a click of the prompt, then deletes both private messages', async () => {
      const { reply, customId } = await offered();
      const click = shareClick({ customId, content: 'the prompt text' });

      const result = await service.share(click.interaction);

      expect(click.send).toHaveBeenCalledWith({
        content: `${ATTRIBUTION}\nOrc facts`,
        embeds: [EMBED],
        components: [DRILL_ROW],
        allowedMentions: { parse: [] },
      });
      expect(reply.deleteReply).toHaveBeenCalledTimes(1);
      expect(click.deleteReply).toHaveBeenCalledTimes(1);
      expect(result).toBe(ALREADY_ANSWERED_REPLY);
    });

    it('keeps the original reply, but not the prompt, when a command edited it meanwhile', async () => {
      const { reply, customId } = await offered();
      reply.fetchReply.mockResolvedValue({ editedTimestamp: 5 });
      const click = shareClick({ customId });

      await service.share(click.interaction);

      expect(reply.deleteReply).not.toHaveBeenCalled();
      expect(click.deleteReply).toHaveBeenCalledTimes(1);
    });

    it('refuses a second click on the prompt of a reply already shared', async () => {
      const { customId } = await offered();
      await service.share(shareClick({ customId }).interaction);

      await expect(
        service.share(shareClick({ customId }).interaction),
      ).resolves.toBe(SHARE_PROMPT_GONE_MESSAGE);
    });

    it('explains that a prompt the bot does not hold any more cannot share anything', async () => {
      const click = shareClick({
        customId: `${SHARE_BUTTON_CUSTOM_ID}:unknown`,
      });

      await expect(service.share(click.interaction)).resolves.toBe(
        SHARE_PROMPT_GONE_MESSAGE,
      );
      expect(click.send).not.toHaveBeenCalled();
    });

    it('still refuses a member who cannot post in the channel', async () => {
      const { customId } = await offered();
      const click = shareClick({ customId, member: [] });

      await expect(service.share(click.interaction)).resolves.toBe(
        SHARE_MEMBER_CANNOT_POST_MESSAGE,
      );
    });

    it('forgets the oldest prompts once it holds too many', async () => {
      const first = await offered();
      for (let n = 0; n < 200; n += 1) {
        await offered();
      }

      await expect(
        service.share(shareClick({ customId: first.customId }).interaction),
      ).resolves.toBe(SHARE_PROMPT_GONE_MESSAGE);
    });
  });
});

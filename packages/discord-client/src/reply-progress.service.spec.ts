import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type {
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import { ReplyProgressService } from './reply-progress.service';

const EXPIRED = new Error('Invalid Webhook Token');
const CHANNEL_MESSAGE: InteractionReplyOptions = {
  content: '<@u1> shaped',
  allowedMentions: { users: ['u1'] },
};

/**
 * A deferred slash-command interaction exposing only what the service
 * touches, with a fresh channel and message stub behind
 * `client.channels.fetch`.
 */
function stub(options: { channelId?: string | null } = {}) {
  const edit = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  const send = vi.fn().mockResolvedValue({ edit, delete: remove });
  const isSendable = vi.fn().mockReturnValue(true);
  const fetch = vi.fn().mockResolvedValue({ isSendable, send });
  const editReply = vi.fn().mockResolvedValue(undefined);
  const interaction = {
    commandName: 'slowstuff',
    channelId: options.channelId === undefined ? 'c1' : options.channelId,
    user: { id: 'u1', tag: 'admin#0001' },
    editReply,
    client: { channels: { fetch } },
  } as unknown as ChatInputCommandInteraction;
  return { interaction, editReply, fetch, isSendable, send, edit, remove };
}

const SHAPED_PROGRESS = { content: 'shaped progress' };

describe('ReplyProgressService', () => {
  let service: ReplyProgressService;
  let replyShape: MockProxy<InteractionReplyShapeService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    replyShape = mock<InteractionReplyShapeService>();
    replyShape.isReplyExpired.calledWith(EXPIRED).mockReturnValue(true);
    replyShape.toChannelMessage.mockReturnValue(CHANNEL_MESSAGE);
    replyShape.toEditReply.mockReturnValue(SHAPED_PROGRESS);
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReplyProgressService,
        { provide: InteractionReplyShapeService, useValue: replyShape },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(ReplyProgressService);
  });

  beforeEach(() => {
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation(() => undefined);
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('update', () => {
    it("edits the interaction's reply with the progress text", async () => {
      const { interaction, editReply } = stub();

      await service.update(interaction, 'Teams: 1/2');

      expect(replyShape.toEditReply).toHaveBeenCalledWith(
        'Teams: 1/2',
        interaction,
      );
      expect(editReply).toHaveBeenCalledWith(SHAPED_PROGRESS);
      expect(errorLog.logWarn).not.toHaveBeenCalled();
    });

    it('posts one channel message, mentioning the user, once the token expired for an opted-in command', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, fetch, send } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await service.update(interaction, 'Teams: 1/2');

      expect(replyShape.toChannelMessage).toHaveBeenCalledWith(
        'Teams: 1/2',
        'u1',
      );
      expect(fetch).toHaveBeenCalledWith('c1');
      expect(send).toHaveBeenCalledWith(CHANNEL_MESSAGE);
      expect(errorLog.logWarn).not.toHaveBeenCalled();
    });

    it('edits that channel message on later updates, leaving the expired reply alone', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send, edit } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await service.update(interaction, 'Teams: 1/2');
      await service.update(interaction, 'Teams: 2/2 ✓');

      expect(editReply).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(1);
      expect(replyShape.toChannelMessage).toHaveBeenLastCalledWith(
        'Teams: 2/2 ✓',
        'u1',
      );
      expect(edit).toHaveBeenCalledWith(CHANNEL_MESSAGE);
    });

    it('warns and stops trying when the token expired for a command that did not opt in', async () => {
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await service.update(interaction, 'Teams: 1/2');
      await service.update(interaction, 'Teams: 2/2 ✓');

      expect(send).not.toHaveBeenCalled();
      expect(editReply).toHaveBeenCalledTimes(1);
      expect(errorLog.logWarn).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to update the /slowstuff progress',
        EXPIRED,
      );
    });

    it('warns and stops trying when the edit fails for another reason', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(new Error('Missing Access'));

      await service.update(interaction, 'Teams: 1/2');
      await service.update(interaction, 'Teams: 2/2 ✓');

      expect(send).not.toHaveBeenCalled();
      expect(editReply).toHaveBeenCalledTimes(1);
      expect(errorLog.logWarn).toHaveBeenCalledTimes(1);
    });

    it('warns and stops trying when the channel post fails', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(EXPIRED);
      const error = new Error('Missing Access');
      send.mockRejectedValue(error);

      await service.update(interaction, 'Teams: 1/2');
      await service.update(interaction, 'Teams: 2/2 ✓');

      expect(send).toHaveBeenCalledTimes(1);
      expect(editReply).toHaveBeenCalledTimes(1);
      expect(errorLog.logWarn).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to update the /slowstuff progress',
        error,
      );
    });

    it('warns and stops trying when editing the channel message fails', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, edit } = stub();
      editReply.mockRejectedValue(EXPIRED);
      edit.mockRejectedValue(new Error('Unknown Message'));

      await service.update(interaction, 'Teams: 1/2');
      await service.update(interaction, 'Teams: 2/2 ✓');
      await service.update(interaction, 'Matches: 0/3');

      expect(edit).toHaveBeenCalledTimes(1);
      expect(errorLog.logWarn).toHaveBeenCalledTimes(1);
    });

    it('fails quietly, without a warning, for an interaction that cannot be edited at all, such as a retrigger stand-in', async () => {
      const synthetic = {
        options: {},
      } as unknown as ChatInputCommandInteraction;

      await expect(
        service.update(synthetic, 'Teams: 1/2'),
      ).resolves.toBeUndefined();

      expect(errorLog.logWarn).not.toHaveBeenCalled();
    });

    it('does not let a task that throws break a later update or the final post', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValueOnce(new Error('Missing Access'));
      errorLog.logWarn.mockImplementationOnce(() => {
        throw new Error('logger broke');
      });

      await expect(
        service.update(interaction, 'Teams: 1/2'),
      ).resolves.toBeUndefined();
      await service.postToChannel(interaction, 'the result', 'slowstuff');

      expect(send).toHaveBeenCalledWith(CHANNEL_MESSAGE);
    });

    it('tracks each interaction on its own', async () => {
      const failing = stub();
      failing.editReply.mockRejectedValue(new Error('Missing Access'));
      const working = stub();

      await service.update(failing.interaction, 'Teams: 1/2');
      await service.update(working.interaction, 'Teams: 1/2');

      expect(working.editReply).toHaveBeenCalledWith(SHAPED_PROGRESS);
    });
  });

  describe('replace', () => {
    const EDIT = { content: 'interrupted' };

    beforeEach(() => {
      replyShape.toEditReply.mockReturnValue(EDIT);
    });

    it('edits the reply with the reply shaped for an edit', async () => {
      const { interaction, editReply, send } = stub();

      await service.replace(interaction, 'interrupted');

      expect(replyShape.toEditReply).toHaveBeenCalledWith(
        'interrupted',
        interaction,
      );
      expect(editReply).toHaveBeenCalledWith(EDIT);
      expect(send).not.toHaveBeenCalled();
    });

    it('posts to the channel when the reply expired and the command allows it', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await service.replace(interaction, 'interrupted');

      expect(replyShape.toChannelMessage).toHaveBeenCalledWith(
        'interrupted',
        'u1',
      );
      expect(send).toHaveBeenCalledWith(CHANNEL_MESSAGE);
    });

    it('deletes a progress message already moved to the channel before posting', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send, remove } = stub();
      editReply.mockRejectedValue(EXPIRED);
      await service.update(interaction, 'Teams: 1/2');

      await service.replace(interaction, 'interrupted');

      expect(remove).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenLastCalledWith(CHANNEL_MESSAGE);
    });

    it('logs, posting nothing, when the reply expired but the command did not opt in', async () => {
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await expect(
        service.replace(interaction, 'interrupted'),
      ).resolves.toBeUndefined();

      expect(send).not.toHaveBeenCalled();
      expect(errorLog.logError).toHaveBeenCalledWith(
        service['logger'],
        'Failed to replace the /slowstuff reply',
        EXPIRED,
      );
    });

    it('logs any other failure instead of rejecting', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      const error = new Error('Missing Access');
      editReply.mockRejectedValue(error);

      await expect(
        service.replace(interaction, 'interrupted'),
      ).resolves.toBeUndefined();

      expect(send).not.toHaveBeenCalled();
      expect(errorLog.logError).toHaveBeenCalledWith(
        service['logger'],
        'Failed to replace the /slowstuff reply',
        error,
      );
    });

    it('does nothing for an interaction that cannot be edited', async () => {
      const standIn = { options: {} } as unknown as ChatInputCommandInteraction;

      await expect(
        service.replace(standIn, 'interrupted'),
      ).resolves.toBeUndefined();
      expect(replyShape.toEditReply).not.toHaveBeenCalled();
    });

    it('waits for the progress update underway before replacing', async () => {
      const { interaction, editReply } = stub();
      const order: string[] = [];
      let finishUpdate!: () => void;
      editReply.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishUpdate = () => {
              order.push('update');
              resolve();
            };
          }),
      );
      editReply.mockImplementationOnce(() => {
        order.push('replace');
        return Promise.resolve();
      });
      const updating = service.update(interaction, 'Teams: 1/2');
      const replacing = service.replace(interaction, 'interrupted');
      await new Promise((resolve) => setImmediate(resolve));
      finishUpdate();
      await Promise.all([updating, replacing]);

      expect(order).toEqual(['update', 'replace']);
    });

    it('ignores progress updates after the reply was replaced', async () => {
      const { interaction, editReply } = stub();

      await service.replace(interaction, 'interrupted');
      await service.update(interaction, 'Teams: 2/2');

      expect(editReply).toHaveBeenCalledTimes(1);
    });

    it('makes a later channel post of the reply post nothing', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await service.replace(interaction, 'interrupted');
      await service.postToChannel(interaction, 'interrupted', 'slowstuff');

      expect(send).toHaveBeenCalledTimes(1);
    });

    it('leaves the final reply to a later channel post when the edit failed for another reason', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(new Error('Missing Access'));

      await service.replace(interaction, 'interrupted');
      await service.postToChannel(interaction, 'result', 'slowstuff');

      expect(replyShape.toChannelMessage).toHaveBeenCalledWith('result', 'u1');
      expect(send).toHaveBeenCalledWith(CHANNEL_MESSAGE);
    });

    it('lets a later replace try again when the edit failed for another reason', async () => {
      const { interaction, editReply } = stub();
      editReply.mockRejectedValueOnce(new Error('Missing Access'));

      await service.replace(interaction, 'interrupted');
      await service.replace(interaction, 'interrupted');

      expect(editReply).toHaveBeenCalledTimes(2);
    });

    it('leaves the final reply to a later channel post when the channel could not be found before posting', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, fetch, send } = stub();
      editReply.mockRejectedValue(EXPIRED);
      fetch.mockResolvedValueOnce(null);

      await service.replace(interaction, 'interrupted');
      await service.postToChannel(interaction, 'result', 'slowstuff');

      expect(send).toHaveBeenCalledTimes(1);
      expect(replyShape.toChannelMessage).toHaveBeenLastCalledWith(
        'result',
        'u1',
      );
    });

    it('does not delete the moved progress message again on a later channel post, when the channel could not be found', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, fetch, send, remove } = stub();
      editReply.mockRejectedValue(EXPIRED);
      await service.update(interaction, 'Teams: 1/2');
      fetch.mockResolvedValueOnce(null);

      await service.replace(interaction, 'interrupted');
      await service.postToChannel(interaction, 'result', 'slowstuff');

      expect(remove).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(2);
      expect(replyShape.toChannelMessage).toHaveBeenLastCalledWith(
        'result',
        'u1',
      );
    });

    it('keeps its channel post final when sending it failed, as it may have arrived', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(EXPIRED);
      send.mockRejectedValueOnce(new Error('socket hang up'));

      await service.replace(interaction, 'interrupted');
      await service.postToChannel(interaction, 'result', 'slowstuff');

      expect(send).toHaveBeenCalledTimes(1);
    });

    it('replaces only once', async () => {
      const { interaction, editReply } = stub();

      await service.replace(interaction, 'interrupted');
      await service.replace(interaction, 'interrupted');

      expect(editReply).toHaveBeenCalledTimes(1);
    });
  });

  describe('postToChannel', () => {
    it('posts at most one final reply per interaction', async () => {
      const logSpy = vi.spyOn(Logger.prototype, 'log');
      const { interaction, send } = stub();

      await service.postToChannel(interaction, 'the result', 'slowstuff');
      await service.postToChannel(interaction, 'the result', 'slowstuff');

      expect(send).toHaveBeenCalledTimes(1);
      expect(logSpy).toHaveBeenCalledWith(
        'Not posting the /slowstuff reply to its channel: the interaction already has its final reply',
      );
    });

    it('posts the reply to the channel, shaped as a channel message', async () => {
      const { interaction, fetch, send } = stub();
      const reply = { content: 'private', channelReply: 'public' };

      await service.postToChannel(interaction, reply, 'slowstuff');

      expect(replyShape.toChannelMessage).toHaveBeenCalledWith(reply, 'u1');
      expect(fetch).toHaveBeenCalledWith('c1');
      expect(send).toHaveBeenCalledWith(CHANNEL_MESSAGE);
    });

    it('deletes the progress message and posts the result as a new message', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send, remove } = stub();
      editReply.mockRejectedValue(EXPIRED);
      await service.update(interaction, 'Teams: 1/2');

      await service.postToChannel(interaction, 'the result', 'slowstuff');

      expect(remove).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(2);
      expect(replyShape.toChannelMessage).toHaveBeenLastCalledWith(
        'the result',
        'u1',
      );
      expect(send).toHaveBeenLastCalledWith(CHANNEL_MESSAGE);
    });

    it('logs who the redirected reply is for and where it goes, without its content', async () => {
      const logSpy = vi.spyOn(Logger.prototype, 'log');
      const { interaction } = stub();

      await service.postToChannel(
        interaction,
        'the secret answer',
        'slowstuff',
      );

      expect(logSpy).toHaveBeenCalledWith(
        'Posting the /slowstuff reply for admin#0001 (u1) to channel c1 instead, as the interaction expired',
      );
      expect(logSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('the secret answer'),
      );
    });

    it('logs, without throwing, when the channel post fails', async () => {
      const { interaction, send } = stub();
      const error = new Error('Missing Access');
      send.mockRejectedValue(error);

      await expect(
        service.postToChannel(interaction, 'the answer', 'slowstuff'),
      ).resolves.toBeUndefined();

      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to post the /slowstuff reply to channel c1',
        error,
      );
    });

    it('warns and still posts the result when deleting the progress message fails', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, remove, send } = stub();
      editReply.mockRejectedValue(EXPIRED);
      await service.update(interaction, 'Teams: 1/2');
      const error = new Error('Unknown Message');
      remove.mockRejectedValue(error);

      await service.postToChannel(interaction, 'the answer', 'slowstuff');

      expect(errorLog.logWarn).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('/slowstuff'),
        error,
      );
      expect(send).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenLastCalledWith(CHANNEL_MESSAGE);
      expect(errorLog.logError).not.toHaveBeenCalled();
    });

    it('logs, without throwing, when the result cannot be posted after the progress message was deleted', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send } = stub();
      editReply.mockRejectedValue(EXPIRED);
      await service.update(interaction, 'Teams: 1/2');
      const error = new Error('Missing Access');
      send.mockRejectedValue(error);

      await expect(
        service.postToChannel(interaction, 'the answer', 'slowstuff'),
      ).resolves.toBeUndefined();

      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to post the /slowstuff reply to channel c1',
        error,
      );
    });

    it('logs when the interaction has no channel to post to', async () => {
      const { interaction, fetch, send } = stub({ channelId: null });
      fetch.mockResolvedValue(null);
      const logSpy = vi.spyOn(Logger.prototype, 'log');

      await service.postToChannel(interaction, 'the answer', 'slowstuff');

      expect(send).not.toHaveBeenCalled();
      expect(logSpy).toHaveBeenCalledWith(
        'Posting the /slowstuff reply for admin#0001 (u1) to channel unknown instead, as the interaction expired',
      );
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to post the /slowstuff reply to channel unknown',
        new Error('Discord channel not found: '),
      );
    });

    it('logs when the channel cannot be posted to', async () => {
      const { interaction, isSendable, send } = stub();
      isSendable.mockReturnValue(false);

      await service.postToChannel(interaction, 'the answer', 'slowstuff');

      expect(send).not.toHaveBeenCalled();
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to post the /slowstuff reply to channel c1',
        new Error('Discord channel is not sendable: c1'),
      );
    });
  });

  describe('ordering', () => {
    it('posts only one channel message for overlapping updates once the token expired', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send, edit } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await Promise.all([
        service.update(interaction, 'Teams: 1/2'),
        service.update(interaction, 'Teams: 2/2 ✓'),
      ]);

      expect(send).toHaveBeenCalledTimes(1);
      expect(edit).toHaveBeenCalledTimes(1);
    });

    it('lets the final post wait for an in-flight update, then replace its message', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send, remove } = stub();
      editReply.mockRejectedValue(EXPIRED);

      await Promise.all([
        service.update(interaction, 'Teams: 1/2'),
        service.postToChannel(interaction, 'the result', 'slowstuff'),
      ]);

      expect(send).toHaveBeenCalledTimes(2);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(replyShape.toChannelMessage).toHaveBeenLastCalledWith(
        'the result',
        'u1',
      );
    });

    it('deletes the progress message before posting the final reply', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send, remove } = stub();
      editReply.mockRejectedValue(EXPIRED);
      await service.update(interaction, 'Teams: 1/2');
      const {
        promise: deleted,
        resolve: finishDeletion,
      }: PromiseWithResolvers<void> = Promise.withResolvers();
      remove.mockReturnValue(deleted);

      const posting = service.postToChannel(
        interaction,
        'the result',
        'slowstuff',
      );
      await vi.waitFor(() => {
        expect(remove).toHaveBeenCalledTimes(1);
      });
      expect(send).toHaveBeenCalledTimes(1);

      finishDeletion();
      await posting;

      expect(send).toHaveBeenCalledTimes(2);
      expect(replyShape.toChannelMessage).toHaveBeenLastCalledWith(
        'the result',
        'u1',
      );
    });

    it('ignores updates arriving after the final post', async () => {
      service.allowChannelFallback('slowstuff');
      const { interaction, editReply, send, edit } = stub();
      editReply.mockRejectedValue(EXPIRED);
      await service.update(interaction, 'Teams: 1/2');
      await service.postToChannel(interaction, 'the result', 'slowstuff');
      editReply.mockClear();
      edit.mockClear();

      await service.update(interaction, 'Matches: 0/3');

      expect(edit).not.toHaveBeenCalled();
      expect(editReply).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledTimes(2);
    });
  });
});

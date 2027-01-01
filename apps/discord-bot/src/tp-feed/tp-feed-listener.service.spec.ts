import type { MessageHandler } from '@blood-bowl-tracker/discord-client';
import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { TpFeedParserService } from '@blood-bowl-tracker/parse-tp-feed';
import { Test } from '@nestjs/testing';
import type { Message } from 'discord.js';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { TpFeedFormatterService } from './tp-feed-formatter.service';
import { TpFeedImportService } from './tp-feed-import.service';
import type { TpFeedImportFailure } from './tp-feed-import-result';
import { TpFeedListenerService } from './tp-feed-listener.service';

const IMPORT_FAILURE: TpFeedImportFailure = {
  failed: true,
  headline: 'TP import of team 1 failed',
  errors: ['Team: no coach'],
};
const SOURCE_CHANNEL = '910000000000000000';
const DEBUG_CHANNEL = '920000000000000000';
const MESSAGE_URL =
  'https://discord.com/channels/900000000000000000/910000000000000000/930000000000000000';
const PROCESSED_REACTION = '✔️';
const IGNORED_REACTION = '✖️';
const NOT_A_NOTIFICATION_REACTION = '❔';

/**
 * A fake discord.js message. Pass a `react` mock to assert on, or to make
 * reacting fail; each call otherwise gets its own fresh mock.
 */
function message(channelId: string, react = vi.fn()): Message {
  return {
    id: 'm1',
    channelId,
    url: MESSAGE_URL,
    react,
    webhookId: null,
    embeds: [],
  } as unknown as Message;
}

describe('TpFeedListenerService', () => {
  let service: TpFeedListenerService;
  let discordClient: DeepMockProxy<DiscordClientService>;
  let config: MockProxy<DiscordBotConfigService>;
  let parser: MockProxy<TpFeedParserService>;
  let formatter: MockProxy<TpFeedFormatterService>;
  let feedImport: MockProxy<TpFeedImportService>;
  let errorLog: MockProxy<ErrorLogService>;

  /** The handler the service registered, for driving a fake messageCreate. */
  function registeredHandler(): MessageHandler {
    const call = discordClient.registerMessageHandler.mock.calls.at(0);
    if (!call) throw new Error('no message handler was registered');
    return call[0];
  }

  beforeEach(async () => {
    discordClient = mockDeep<DiscordClientService>();
    config = mock<DiscordBotConfigService>();
    parser = mock<TpFeedParserService>();
    formatter = mock<TpFeedFormatterService>();
    feedImport = mock<TpFeedImportService>();
    feedImport.enqueue.mockResolvedValue({ failed: false });
    formatter.formatImportFailure.mockReturnValue(
      'TP import of team 1 failed — https://tp/r/1',
    );
    config.getTpFeedSourceDiscordChannelId.mockReturnValue(SOURCE_CHANNEL);
    config.getDebugDiscordChannelId.mockReturnValue(DEBUG_CHANNEL);
    config.getTpScrapingEnabled.mockReturnValue(true);
    parser.parse.mockReturnValue({
      status: 'event',
      event: {
        kind: 'hired',
        playerNumber: '3',
        playerName: 'Ragnfred Brownlock',
        position: 'Halfling Hefty',
        teamName: "Satan's Little Helpers",
        link: 'https://tp/r/1',
      },
    });
    formatter.format.mockReturnValue('Hired: #3 Ragnfred Brownlock');
    formatter.formatUnrecognized.mockReturnValue(
      `Unrecognized TP notification — ${MESSAGE_URL}`,
    );
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedListenerService,
        { provide: DiscordClientService, useValue: discordClient },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: TpFeedParserService, useValue: parser },
        { provide: TpFeedFormatterService, useValue: formatter },
        { provide: TpFeedImportService, useValue: feedImport },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(TpFeedListenerService);
  });

  it('registers a message handler when a source channel is configured', () => {
    service.onModuleInit();

    expect(discordClient.registerMessageHandler).toHaveBeenCalledWith(
      expect.any(Function),
    );
  });

  it('never registers a handler when no source channel is configured', () => {
    config.getTpFeedSourceDiscordChannelId.mockReturnValue(undefined);

    service.onModuleInit();

    expect(discordClient.registerMessageHandler).not.toHaveBeenCalled();
  });

  it('posts the formatted interpretation to the debug channel, then reacts', async () => {
    const react = vi.fn();
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(parser.parse).toHaveBeenCalled();
    expect(formatter.format).toHaveBeenCalled();
    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content: 'Hired: #3 Ragnfred Brownlock',
      allowedMentions: { parse: [] },
      flags: [MessageFlags.SuppressEmbeds],
    });
    expect(discordClient.sendMessage).toHaveBeenCalledTimes(1);
    expect(react).toHaveBeenCalledWith(PROCESSED_REACTION);
  });

  it('reacts ❔ to a message that is not a notification at all', async () => {
    const react = vi.fn();
    parser.parse.mockReturnValue({ status: 'not-a-notification' });
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(feedImport.enqueue).not.toHaveBeenCalled();
    expect(discordClient.sendMessage).not.toHaveBeenCalled();
    expect(react).toHaveBeenCalledExactlyOnceWith(NOT_A_NOTIFICATION_REACTION);
  });

  it('hands the parser the message id, its webhook origin and its first embed', async () => {
    const embed = { title: ':football:  1 min - Start of match' };
    service.onModuleInit();

    await registeredHandler()(
      Object.assign(message(SOURCE_CHANNEL), {
        webhookId: 'w1',
        embeds: [embed, { title: 'second' }],
      }),
    );

    expect(parser.parse).toHaveBeenCalledExactlyOnceWith({
      id: 'm1',
      fromWebhook: true,
      embed,
    });
  });

  it('tells the parser a message without a webhook or embed is from neither', async () => {
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL));

    expect(parser.parse).toHaveBeenCalledExactlyOnceWith({
      id: 'm1',
      fromWebhook: false,
      embed: undefined,
    });
  });

  it('ignores a message from any other channel without parsing or reacting', async () => {
    const react = vi.fn();
    service.onModuleInit();

    await registeredHandler()(message('999999999999999999', react));

    expect(parser.parse).not.toHaveBeenCalled();
    expect(discordClient.sendMessage).not.toHaveBeenCalled();
    expect(react).not.toHaveBeenCalled();
  });

  it('posts nothing and reacts ✖️ when the parser ignores the message', async () => {
    const react = vi.fn();
    parser.parse.mockReturnValue({ status: 'ignored' });
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(formatter.format).not.toHaveBeenCalled();
    expect(formatter.formatUnrecognized).not.toHaveBeenCalled();
    expect(feedImport.enqueue).not.toHaveBeenCalled();
    expect(discordClient.sendMessage).not.toHaveBeenCalled();
    expect(config.getDebugDiscordChannelId).not.toHaveBeenCalled();
    expect(react).toHaveBeenCalledExactlyOnceWith(IGNORED_REACTION);
  });

  it('posts an unrecognized notice linking to the original message, but does not react', async () => {
    const react = vi.fn();
    parser.parse.mockReturnValue({ status: 'unrecognized' });
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(formatter.formatUnrecognized).toHaveBeenCalledWith(MESSAGE_URL);
    expect(formatter.format).not.toHaveBeenCalled();
    expect(feedImport.enqueue).not.toHaveBeenCalled();
    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content: `Unrecognized TP notification — ${MESSAGE_URL}`,
      allowedMentions: { parse: [] },
      flags: [MessageFlags.SuppressEmbeds],
    });
    expect(react).not.toHaveBeenCalled();
  });

  it('logs and swallows a failure to post an unrecognized notice, and does not react', async () => {
    const react = vi.fn();
    const error = new Error('channel gone');
    parser.parse.mockReturnValue({ status: 'unrecognized' });
    discordClient.sendMessage.mockRejectedValue(error);
    service.onModuleInit();

    await expect(
      registeredHandler()(message(SOURCE_CHANNEL, react)),
    ).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      `Failed to post TP feed message to channel ${DEBUG_CHANNEL}`,
      error,
    );
    expect(react).not.toHaveBeenCalled();
  });

  it('enqueues the parsed event before posting its description', async () => {
    const order: string[] = [];
    feedImport.enqueue.mockImplementation(() => {
      order.push('enqueue');
      return Promise.resolve({ failed: false });
    });
    discordClient.sendMessage.mockImplementation(() => {
      order.push('post');
      return Promise.resolve();
    });
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL));

    expect(feedImport.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'hired', link: 'https://tp/r/1' }),
    );
    expect(order).toEqual(['enqueue', 'post']);
  });

  it('reacts only after the import has finished', async () => {
    let importFinished = false;
    let importFinishedWhenReacting: boolean | undefined;
    feedImport.enqueue.mockImplementation(async () => {
      await Promise.resolve();
      importFinished = true;
      return { failed: false };
    });
    const react = vi.fn((_emoji: string) => {
      importFinishedWhenReacting = importFinished;
    });
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(importFinishedWhenReacting).toBe(true);
  });

  it('posts an import failure after the description, and does not react', async () => {
    const react = vi.fn();
    feedImport.enqueue.mockResolvedValue(IMPORT_FAILURE);
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(formatter.formatImportFailure).toHaveBeenCalledWith(
      IMPORT_FAILURE,
      'https://tp/r/1',
    );
    expect(discordClient.sendMessage).toHaveBeenNthCalledWith(
      1,
      DEBUG_CHANNEL,
      expect.objectContaining({ content: 'Hired: #3 Ragnfred Brownlock' }),
    );
    expect(discordClient.sendMessage).toHaveBeenNthCalledWith(
      2,
      DEBUG_CHANNEL,
      {
        content: 'TP import of team 1 failed — https://tp/r/1',
        allowedMentions: { parse: [] },
        flags: [MessageFlags.SuppressEmbeds],
      },
    );
    expect(react).not.toHaveBeenCalled();
  });

  it("posts a merged burst's shared failure once, and reacts to none of its messages", async () => {
    const firstReact = vi.fn();
    const secondReact = vi.fn();
    parser.parse.mockReturnValue({
      status: 'event',
      event: { kind: 'competition-trophy', link: 'https://tp/c/awards' },
    });
    formatter.format.mockReturnValue('Competition trophy announced');
    feedImport.enqueue
      .mockResolvedValueOnce(IMPORT_FAILURE)
      .mockResolvedValueOnce({ ...IMPORT_FAILURE, alreadyReported: true });
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, firstReact));
    await registeredHandler()(message(SOURCE_CHANNEL, secondReact));

    expect(formatter.formatImportFailure).toHaveBeenCalledTimes(1);
    expect(discordClient.sendMessage).toHaveBeenCalledTimes(3);
    expect(discordClient.sendMessage).toHaveBeenLastCalledWith(
      DEBUG_CHANNEL,
      expect.objectContaining({ content: 'Competition trophy announced' }),
    );
    expect(firstReact).not.toHaveBeenCalled();
    expect(secondReact).not.toHaveBeenCalled();
  });

  it('does not react when the description post failed, even though the import succeeded', async () => {
    const react = vi.fn();
    discordClient.sendMessage.mockRejectedValue(new Error('channel gone'));
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(feedImport.enqueue).toHaveBeenCalled();
    expect(react).not.toHaveBeenCalled();
  });

  it('still posts the import failure, and does not react, when the description post failed too', async () => {
    const react = vi.fn();
    feedImport.enqueue.mockResolvedValue(IMPORT_FAILURE);
    discordClient.sendMessage
      .mockRejectedValueOnce(new Error('channel gone'))
      .mockResolvedValueOnce(undefined);
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(discordClient.sendMessage).toHaveBeenCalledTimes(2);
    expect(discordClient.sendMessage).toHaveBeenNthCalledWith(
      2,
      DEBUG_CHANNEL,
      expect.objectContaining({
        content: 'TP import of team 1 failed — https://tp/r/1',
      }),
    );
    expect(react).not.toHaveBeenCalled();
  });

  it('logs and swallows a failure to post an import failure, and does not react', async () => {
    const react = vi.fn();
    const error = new Error('channel gone');
    feedImport.enqueue.mockResolvedValue(IMPORT_FAILURE);
    discordClient.sendMessage
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(error);
    service.onModuleInit();

    await expect(
      registeredHandler()(message(SOURCE_CHANNEL, react)),
    ).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      `Failed to post TP feed message to channel ${DEBUG_CHANNEL}`,
      error,
    );
    expect(react).not.toHaveBeenCalled();
  });

  describe('when the import was skipped', () => {
    const SKIP_NOTICE =
      'TP import of competition s31 skipped. Already imported: nothing to do';
    const SKIP_LINE = `${SKIP_NOTICE} — https://tp/c/news`;

    beforeEach(() => {
      parser.parse.mockReturnValue({
        status: 'event',
        event: { kind: 'competition-news', link: 'https://tp/c/news' },
      });
      formatter.format.mockReturnValue('Competition news posted');
      formatter.formatImportSkipped.mockReturnValue(SKIP_LINE);
      feedImport.enqueue.mockResolvedValue({
        failed: false,
        skipNotice: SKIP_NOTICE,
      });
    });

    it('posts the skip line after the description, then reacts', async () => {
      const react = vi.fn();
      service.onModuleInit();

      await registeredHandler()(message(SOURCE_CHANNEL, react));

      expect(formatter.formatImportSkipped).toHaveBeenCalledExactlyOnceWith(
        SKIP_NOTICE,
        'https://tp/c/news',
      );
      expect(discordClient.sendMessage).toHaveBeenCalledTimes(2);
      expect(discordClient.sendMessage).toHaveBeenNthCalledWith(
        1,
        DEBUG_CHANNEL,
        expect.objectContaining({ content: 'Competition news posted' }),
      );
      expect(discordClient.sendMessage).toHaveBeenNthCalledWith(
        2,
        DEBUG_CHANNEL,
        {
          content: SKIP_LINE,
          allowedMentions: { parse: [] },
          flags: [MessageFlags.SuppressEmbeds],
        },
      );
      expect(react).toHaveBeenCalledExactlyOnceWith(PROCESSED_REACTION);
    });

    it('posts the skip line of merged news posts once, and reacts to them all', async () => {
      const firstReact = vi.fn();
      const secondReact = vi.fn();
      feedImport.enqueue
        .mockResolvedValueOnce({ failed: false, skipNotice: SKIP_NOTICE })
        .mockResolvedValueOnce({ failed: false });
      service.onModuleInit();

      await registeredHandler()(message(SOURCE_CHANNEL, firstReact));
      await registeredHandler()(message(SOURCE_CHANNEL, secondReact));

      expect(formatter.formatImportSkipped).toHaveBeenCalledTimes(1);
      expect(discordClient.sendMessage).toHaveBeenCalledTimes(3);
      expect(firstReact).toHaveBeenCalledExactlyOnceWith(PROCESSED_REACTION);
      expect(secondReact).toHaveBeenCalledExactlyOnceWith(PROCESSED_REACTION);
    });

    it('does not react when posting the skip line failed', async () => {
      const react = vi.fn();
      const error = new Error('channel gone');
      discordClient.sendMessage
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(error);
      service.onModuleInit();

      await registeredHandler()(message(SOURCE_CHANNEL, react));

      expect(errorLog.logError).toHaveBeenCalledWith(
        service['logger'],
        `Failed to post TP feed message to channel ${DEBUG_CHANNEL}`,
        error,
      );
      expect(react).not.toHaveBeenCalled();
    });

    it('still posts the skip line, and does not react, when the description post failed', async () => {
      const react = vi.fn();
      discordClient.sendMessage
        .mockRejectedValueOnce(new Error('channel gone'))
        .mockResolvedValueOnce(undefined);
      service.onModuleInit();

      await registeredHandler()(message(SOURCE_CHANNEL, react));

      expect(discordClient.sendMessage).toHaveBeenNthCalledWith(
        2,
        DEBUG_CHANNEL,
        expect.objectContaining({ content: SKIP_LINE }),
      );
      expect(react).not.toHaveBeenCalled();
    });
  });

  it('logs and swallows a failure to post, and does not react', async () => {
    const react = vi.fn();
    const error = new Error('channel gone');
    discordClient.sendMessage.mockRejectedValue(error);
    service.onModuleInit();

    await expect(
      registeredHandler()(message(SOURCE_CHANNEL, react)),
    ).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      `Failed to post TP feed message to channel ${DEBUG_CHANNEL}`,
      error,
    );
    expect(react).not.toHaveBeenCalled();
  });

  it('reacts only after the debug-channel post has completed', async () => {
    let postCompleted = false;
    let postCompletedWhenReacting: boolean | undefined;
    discordClient.sendMessage.mockImplementation(async () => {
      await Promise.resolve();
      postCompleted = true;
    });
    const react = vi.fn((_emoji: string) => {
      postCompletedWhenReacting = postCompleted;
    });
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(react).toHaveBeenCalledWith(PROCESSED_REACTION);
    expect(postCompletedWhenReacting).toBe(true);
  });

  it('logs and swallows a failure to react', async () => {
    const error = new Error('Unknown Message');
    const react = vi.fn().mockRejectedValue(error);
    service.onModuleInit();

    await expect(
      registeredHandler()(message(SOURCE_CHANNEL, react)),
    ).resolves.toBeUndefined();

    expect(react).toHaveBeenCalledWith(PROCESSED_REACTION);
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      `Failed to react to TP feed message m1 in channel ${SOURCE_CHANNEL}`,
      error,
    );
  });

  it('passes a non-Error rejection from reacting to the error log', async () => {
    const react = vi.fn().mockRejectedValue('rate limited');
    service.onModuleInit();

    await registeredHandler()(message(SOURCE_CHANNEL, react));

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      `Failed to react to TP feed message m1 in channel ${SOURCE_CHANNEL}`,
      'rate limited',
    );
  });

  describe('when TP scraping is disabled', () => {
    beforeEach(() => {
      config.getTpScrapingEnabled.mockReturnValue(false);
    });

    it('still echoes the interpretation to the debug channel, but imports nothing and does not react', async () => {
      const react = vi.fn();
      service.onModuleInit();

      await registeredHandler()(message(SOURCE_CHANNEL, react));

      expect(parser.parse).toHaveBeenCalled();
      expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
        content: 'Hired: #3 Ragnfred Brownlock',
        allowedMentions: { parse: [] },
        flags: [MessageFlags.SuppressEmbeds],
      });
      expect(discordClient.sendMessage).toHaveBeenCalledTimes(1);
      expect(feedImport.enqueue).not.toHaveBeenCalled();
      expect(formatter.formatImportFailure).not.toHaveBeenCalled();
      expect(react).not.toHaveBeenCalled();
    });

    it('reacts ✖️, not ✔️, to a message the parser ignores', async () => {
      const react = vi.fn();
      parser.parse.mockReturnValue({ status: 'ignored' });
      service.onModuleInit();

      await registeredHandler()(message(SOURCE_CHANNEL, react));

      expect(feedImport.enqueue).not.toHaveBeenCalled();
      expect(react).toHaveBeenCalledExactlyOnceWith(IGNORED_REACTION);
    });

    it('still reports an unrecognized message to the debug channel, without reacting', async () => {
      const react = vi.fn();
      parser.parse.mockReturnValue({ status: 'unrecognized' });
      service.onModuleInit();

      await registeredHandler()(message(SOURCE_CHANNEL, react));

      expect(formatter.formatUnrecognized).toHaveBeenCalledWith(MESSAGE_URL);
      expect(feedImport.enqueue).not.toHaveBeenCalled();
      expect(react).not.toHaveBeenCalled();
    });
  });

  describe('settle', () => {
    /** Flushes pending promise callbacks. */
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    it('resolves at once when no handler is in flight', async () => {
      service.onModuleInit();

      await expect(service.settle()).resolves.toBeUndefined();
    });

    it('waits for a handler whose import has not finished, failure line included', async () => {
      const { promise: imported, resolve: finishImport } =
        Promise.withResolvers<TpFeedImportFailure>();
      feedImport.enqueue.mockReturnValue(imported);
      service.onModuleInit();
      const handled = registeredHandler()(message(SOURCE_CHANNEL));
      let settled = false;
      const settling = service.settle().then(() => {
        settled = true;
      });
      await flush();
      expect(settled).toBe(false);

      finishImport(IMPORT_FAILURE);
      await settling;
      await handled;

      expect(discordClient.sendMessage).toHaveBeenCalledWith(
        DEBUG_CHANNEL,
        expect.objectContaining({
          content: 'TP import of team 1 failed — https://tp/r/1',
        }),
      );
    });

    it('resolves, never rejects, when a handler fails', async () => {
      const boom = new Error('parser broke');
      parser.parse.mockImplementation(() => {
        throw boom;
      });
      service.onModuleInit();
      const handled = registeredHandler()(message(SOURCE_CHANNEL));

      await expect(service.settle()).resolves.toBeUndefined();
      await expect(handled).rejects.toBe(boom);
    });

    it('stops waiting for a handler once it has finished', async () => {
      service.onModuleInit();
      await registeredHandler()(message(SOURCE_CHANNEL));
      let settled = false;

      void service.settle().then(() => {
        settled = true;
      });
      await flush();

      expect(settled).toBe(true);
    });
  });
});

import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { TpFeedBlockNoticeService } from './tp-feed-block-notice.service';
import { TpFeedFormatterService } from './tp-feed-formatter.service';

const DEBUG_CHANNEL = 'debug-channel';
const RETRY_AT = new Date('2026-09-29T12:05:00.000Z');

describe('TpFeedBlockNoticeService', () => {
  let service: TpFeedBlockNoticeService;
  let discordClient: DeepMockProxy<DiscordClientService>;
  let config: MockProxy<DiscordBotConfigService>;
  let formatter: MockProxy<TpFeedFormatterService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    discordClient = mockDeep<DiscordClientService>();
    config = mock<DiscordBotConfigService>();
    config.getTpFeedDebugDiscordChannelId.mockReturnValue(DEBUG_CHANNEL);
    formatter = mock<TpFeedFormatterService>();
    formatter.formatBlocked.mockReturnValue('blocked notice');
    formatter.formatResumed.mockReturnValue('resumed notice');
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedBlockNoticeService,
        { provide: DiscordClientService, useValue: discordClient },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: TpFeedFormatterService, useValue: formatter },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(TpFeedBlockNoticeService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('posts the block notice to the debug channel without mentions or previews, and logs it as a warning', async () => {
    await service.announceBlocked(RETRY_AT, 403);

    expect(formatter.formatBlocked).toHaveBeenCalledWith(RETRY_AT, 403);
    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content: 'blocked notice',
      allowedMentions: { parse: [] },
      flags: [MessageFlags.SuppressEmbeds],
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith('blocked notice');
  });

  it('posts the resume notice to the debug channel and logs it', async () => {
    await service.announceResumed();

    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content: 'resumed notice',
      allowedMentions: { parse: [] },
      flags: [MessageFlags.SuppressEmbeds],
    });
    expect(Logger.prototype.log).toHaveBeenCalledWith('resumed notice');
  });

  it('hands the status TP answered to the formatter', async () => {
    await service.announceBlocked(RETRY_AT, 429);

    expect(formatter.formatBlocked).toHaveBeenCalledWith(RETRY_AT, 429);
  });

  it('only logs when no debug channel is configured', async () => {
    config.getTpFeedDebugDiscordChannelId.mockReturnValue(undefined);

    await service.announceBlocked(RETRY_AT, 403);

    expect(discordClient.sendMessage).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith('blocked notice');
  });

  it('logs a failed post instead of rejecting', async () => {
    const error = new Error('missing access');
    discordClient.sendMessage.mockRejectedValue(error);

    await expect(service.announceResumed()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post TP block/resume notice to channel debug-channel',
      error,
    );
  });

  it('logs a failed post that rejected with a non-Error', async () => {
    discordClient.sendMessage.mockRejectedValue('nope');

    await service.announceResumed();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post TP block/resume notice to channel debug-channel',
      'nope',
    );
  });

  it('posts an interrupted import as a failure line, without logging it again', async () => {
    const failure = {
      failed: true as const,
      headline: 'TP import interrupted by a restart',
      errors: [],
      alreadyReported: true as const,
    };
    formatter.formatImportFailure.mockReturnValue('interrupted line');

    await service.announceInterrupted(failure, 'https://tp/link');

    expect(formatter.formatImportFailure).toHaveBeenCalledWith(
      failure,
      'https://tp/link',
    );
    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content: 'interrupted line',
      allowedMentions: { parse: [] },
      flags: [MessageFlags.SuppressEmbeds],
    });
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });

  it('logs a failed interrupted-import post instead of rejecting', async () => {
    const error = new Error('missing access');
    discordClient.sendMessage.mockRejectedValue(error);
    formatter.formatImportFailure.mockReturnValue('interrupted line');

    await expect(
      service.announceInterrupted(
        { failed: true, headline: 'h', errors: [] },
        'https://tp/link',
      ),
    ).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post interrupted TP feed import https://tp/link to channel debug-channel',
      error,
    );
  });
});

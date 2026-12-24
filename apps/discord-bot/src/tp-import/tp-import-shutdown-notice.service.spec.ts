import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MessageFlags } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { NumberFormatterService } from '../shared/number-formatter.service';
import { TpImportShutdownNoticeService } from './tp-import-shutdown-notice.service';

const DEBUG_CHANNEL = 'debug-channel';
const POST_OPTIONS = {
  allowedMentions: { parse: [] },
  flags: [MessageFlags.SuppressEmbeds],
};

describe('TpImportShutdownNoticeService', () => {
  let service: TpImportShutdownNoticeService;
  let discordClient: DeepMockProxy<DiscordClientService>;
  let config: MockProxy<DiscordBotConfigService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    discordClient = mockDeep<DiscordClientService>();
    config = mock<DiscordBotConfigService>();
    config.getTpFeedDebugDiscordChannelId.mockReturnValue(DEBUG_CHANNEL);
    errorLog = mock<ErrorLogService>();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpImportShutdownNoticeService,
        NumberFormatterService,
        { provide: DiscordClientService, useValue: discordClient },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(TpImportShutdownNoticeService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('announces the wait, naming each running import and the maximum wait, and logs it', async () => {
    await service.announceWaiting({
      descriptions: [
        '/importtp of https://tp/a',
        'TP feed import of https://tp/b',
      ],
      maxWaitMs: 270_000,
    });

    const content =
      'Restart delayed: waiting up to 270 s for 2 running TP imports to finish.\n' +
      '- /importtp of https://tp/a\n' +
      '- TP feed import of https://tp/b';
    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content,
      ...POST_OPTIONS,
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(content);
  });

  it('speaks of one import in the singular', async () => {
    await service.announceWaiting({
      descriptions: ['/importtp of x'],
      maxWaitMs: 270_000,
    });

    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content:
        'Restart delayed: waiting up to 270 s for 1 running TP import to finish.\n- /importtp of x',
      ...POST_OPTIONS,
    });
  });

  it("cuts a wait notice to Discord's 2000-character limit", async () => {
    await service.announceWaiting({
      descriptions: ['x'.repeat(2100)],
      maxWaitMs: 270_000,
    });

    const posted = discordClient.sendMessage.mock.calls[0][1] as {
      content: string;
    };
    expect(posted.content).toHaveLength(2000);
    expect(
      posted.content.startsWith('Restart delayed: waiting up to 270 s'),
    ).toBe(true);
    expect(posted.content.endsWith('…')).toBe(true);
  });

  it('announces how many imports were interrupted', async () => {
    await service.announceInterrupted(2);

    const content =
      'Restarting now: 2 TP imports had not finished when the wait ran out.';
    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content,
      ...POST_OPTIONS,
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(content);
  });

  it('speaks of one interrupted import in the singular', async () => {
    await service.announceInterrupted(1);

    expect(discordClient.sendMessage).toHaveBeenCalledWith(DEBUG_CHANNEL, {
      content:
        'Restarting now: 1 TP import had not finished when the wait ran out.',
      ...POST_OPTIONS,
    });
  });

  it('only logs when no debug channel is configured', async () => {
    config.getTpFeedDebugDiscordChannelId.mockReturnValue(undefined);

    await service.announceInterrupted(1);

    expect(discordClient.sendMessage).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalled();
  });

  it('logs a failed post instead of rejecting', async () => {
    const error = new Error('missing access');
    discordClient.sendMessage.mockRejectedValue(error);

    await expect(service.announceInterrupted(1)).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post TP import shutdown notice to channel debug-channel',
      error,
    );
  });
});

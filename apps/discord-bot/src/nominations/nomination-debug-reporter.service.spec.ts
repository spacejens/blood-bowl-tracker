import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { NominationDebugReporterService } from './nomination-debug-reporter.service';

describe('NominationDebugReporterService', () => {
  let service: NominationDebugReporterService;
  let channelMessages: MockProxy<ChannelMessageService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    const config = mock<DiscordBotConfigService>();
    config.getDebugDiscordChannelId.mockReturnValue('555');
    channelMessages = mock<ChannelMessageService>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationDebugReporterService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ChannelMessageService, useValue: channelMessages },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(NominationDebugReporterService);
  });

  it('posts the line to the debug channel without pinging anyone', async () => {
    await service.report('Something was missed');

    expect(channelMessages.postMessage).toHaveBeenCalledWith('555', {
      content: 'Something was missed',
      allowed_mentions: { parse: [] },
    });
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('logs a failed post with the dropped line and resolves', async () => {
    const error = new Error('down');
    channelMessages.postMessage.mockRejectedValue(error);

    await expect(service.report('line')).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to report to the debug channel 555; the dropped line was: line',
      error,
    );
  });
});

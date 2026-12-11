import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { PoisonGameEvent } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { GameEventsDebugReporterService } from './game-events-debug-reporter.service';

const EVENT: PoisonGameEvent = {
  id: 9,
  type: 'era_ended',
  origin: 'clock',
  payload: { eraId: 3 },
  reason: 'eraId: expected number',
};

describe('GameEventsDebugReporterService', () => {
  let service: GameEventsDebugReporterService;
  let config: MockProxy<DiscordBotConfigService>;
  let channelMessages: MockProxy<ChannelMessageService>;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    channelMessages = mock<ChannelMessageService>();
    channelMessages.postMessage.mockResolvedValue('1');
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventsDebugReporterService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ChannelMessageService, useValue: channelMessages },
      ],
    }).compile();
    service = moduleRef.get(GameEventsDebugReporterService);
  });

  it('posts nothing when no debug channel is configured', async () => {
    config.getGameEventsDebugDiscordChannelId.mockReturnValue(undefined);

    await service.report(EVENT);

    expect(channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('posts the event details to the debug channel without mentions', async () => {
    config.getGameEventsDebugDiscordChannelId.mockReturnValue('555');

    await service.report(EVENT);

    expect(channelMessages.postMessage).toHaveBeenCalledTimes(1);
    const [channelId, body] = channelMessages.postMessage.mock.calls[0];
    expect(channelId).toBe('555');
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).toContain('Poison game event 9');
    expect(body.content).toContain('era_ended');
    expect(body.content).toContain('clock');
    expect(body.content).toContain('eraId: expected number');
    expect(body.content).toContain('```json\n{\n  "eraId": 3\n}\n```');
  });

  it('truncates a long payload to fit the message limit', async () => {
    config.getGameEventsDebugDiscordChannelId.mockReturnValue('555');

    await service.report({ ...EVENT, payload: { text: 'x'.repeat(5000) } });

    const body = channelMessages.postMessage.mock.calls[0][1];
    expect(body.content?.length).toBeLessThanOrEqual(2000);
    expect(body.content).toContain('…');
  });

  it('truncates a long reason to fit the message limit', async () => {
    config.getGameEventsDebugDiscordChannelId.mockReturnValue('555');

    await service.report({
      ...EVENT,
      reason: 'r'.repeat(5000),
      payload: { text: 'x'.repeat(5000) },
    });

    const body = channelMessages.postMessage.mock.calls[0][1];
    expect(body.content?.length).toBeLessThanOrEqual(2000);
  });

  it('rejects when the post fails', async () => {
    config.getGameEventsDebugDiscordChannelId.mockReturnValue('555');
    channelMessages.postMessage.mockRejectedValue(new Error('missing access'));

    await expect(service.report(EVENT)).rejects.toThrow('missing access');
  });
});

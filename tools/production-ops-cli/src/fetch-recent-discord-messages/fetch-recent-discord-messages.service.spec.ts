import { DiscordRestService } from '@blood-bowl-tracker/production-access';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { FetchRecentDiscordMessagesService } from './fetch-recent-discord-messages.service';

describe('FetchRecentDiscordMessagesService', () => {
  let service: FetchRecentDiscordMessagesService;
  let discordRest: MockProxy<DiscordRestService>;

  beforeEach(async () => {
    discordRest = mock<DiscordRestService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        FetchRecentDiscordMessagesService,
        { provide: DiscordRestService, useValue: discordRest },
      ],
    }).compile();
    service = moduleRef.get(FetchRecentDiscordMessagesService);
  });

  it('fetches the channel’s recent messages with the count, returning Discord’s body unchanged', async () => {
    const body = [{ id: '1', embeds: [{ title: 'Round 3' }] }];
    discordRest.getRecentMessages.mockResolvedValue(body);

    const result = await service.run('123456789', 5);

    expect(discordRest.getRecentMessages).toHaveBeenCalledWith(
      '123456789',
      5,
      undefined,
    );
    expect(result).toBe(body);
  });

  it('accepts a count of 100, the top of Discord’s allowed range', async () => {
    discordRest.getRecentMessages.mockResolvedValue([]);

    await service.run('123456789', 100);

    expect(discordRest.getRecentMessages).toHaveBeenCalledWith(
      '123456789',
      100,
      undefined,
    );
  });

  it('propagates a Discord failure unchanged', async () => {
    discordRest.getRecentMessages.mockRejectedValue(
      new Error('Discord API request for channel 123456789 failed'),
    );

    await expect(service.run('123456789', 5)).rejects.toThrow(
      /channel 123456789 failed/v,
    );
  });

  it('rejects a count above Discord’s limit before reading the token or calling Discord', async () => {
    await expect(service.run('123456789', 101)).rejects.toThrow(
      /between 1 and 100/v,
    );
    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
  });

  it('rejects a count below 1 before reading the token or calling Discord', async () => {
    await expect(service.run('123456789', 0)).rejects.toThrow(
      /between 1 and 100/v,
    );
    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
  });

  it('rejects a non-integer count before reading the token or calling Discord', async () => {
    await expect(service.run('123456789', 2.5)).rejects.toThrow(
      /between 1 and 100/v,
    );
    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
  });

  it('rejects a non-numeric channel id before reading the token or calling Discord', async () => {
    await expect(service.run('not-a-snowflake', 5)).rejects.toThrow(
      /snowflake/v,
    );
    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
  });

  it('passes the before message id through when paging back', async () => {
    discordRest.getRecentMessages.mockResolvedValue([]);

    await service.run('123456789', 100, '987654321');

    expect(discordRest.getRecentMessages).toHaveBeenCalledWith(
      '123456789',
      100,
      '987654321',
    );
  });

  it('rejects a non-numeric before id before reading the token or calling Discord', async () => {
    await expect(service.run('123456789', 5, 'abc')).rejects.toThrow(
      /before must be a Discord message id/v,
    );
    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
  });

  it("accepts a count of 1, the bottom of Discord's allowed range", async () => {
    discordRest.getRecentMessages.mockResolvedValue([]);

    await service.run('123456789', 1);

    expect(discordRest.getRecentMessages).toHaveBeenCalledWith(
      '123456789',
      1,
      undefined,
    );
  });

  it('explains the allowed count range in the error, quoting the offending count', async () => {
    await expect(service.run('123456789', 101)).rejects.toThrow(
      new Error(
        "count must be an integer between 1 and 100 (Discord's own limit for this endpoint), got 101.",
      ),
    );
  });

  it.each(['abc123', '123abc'])(
    'rejects channel id %s that is only partly digits',
    async (channelId) => {
      await expect(service.run(channelId, 5)).rejects.toThrow(
        new Error(
          `channel id must be a Discord snowflake (digits only), got '${channelId}'.`,
        ),
      );
      expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
    },
  );

  it.each(['abc123', '123abc'])(
    'rejects before id %s that is only partly digits',
    async (before) => {
      await expect(service.run('123456789', 5, before)).rejects.toThrow(
        new Error(
          `before must be a Discord message id (digits only), got '${before}'.`,
        ),
      );
      expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
    },
  );
});

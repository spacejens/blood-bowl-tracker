import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { DeepdiveBounty } from '@blood-bowl-tracker/game-data-queries';
import { BountiesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import { DiscordBotConfigService } from '../../discord-bot-config.service';
import { PlayerBountyLineService } from './player-bounty-line.service';
import { PlayerBountySectionService } from './player-bounty-section.service';

const ACTIVE: DeepdiveBounty = {
  amount: 50000,
  outcome: 'active',
  settledAt: null,
  announcementMessageId: '300',
  settlementMessageId: null,
};

describe('PlayerBountySectionService', () => {
  let service: PlayerBountySectionService;
  let bountiesQueries: MockProxy<BountiesQueriesService>;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let config: MockProxy<DiscordBotConfigService>;
  let channelMessages: MockProxy<ChannelMessageService>;
  let bountyLine: MockProxy<PlayerBountyLineService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    bountiesQueries = mock<BountiesQueriesService>();
    bountiesQueries.findDeepdiveSummary.mockResolvedValue([ACTIVE]);
    databaseTimeout = mockDatabaseTimeout();
    config = mock<DiscordBotConfigService>();
    config.getBountiesDiscordChannelId.mockReturnValue('200');
    channelMessages = mock<ChannelMessageService>();
    channelMessages.findChannel.mockResolvedValue({
      guildId: '100',
      holdsPosts: false,
    });
    bountyLine = mock<PlayerBountyLineService>();
    bountyLine.build.mockReturnValue('the bounty line');
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerBountySectionService,
        { provide: BountiesQueriesService, useValue: bountiesQueries },
        { provide: DatabaseTimeoutService, useValue: databaseTimeout },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ChannelMessageService, useValue: channelMessages },
        { provide: PlayerBountyLineService, useValue: bountyLine },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(PlayerBountySectionService);
  });

  it("builds the line from the player's bounties and the bounties channel", async () => {
    await expect(service.build(7)).resolves.toBe('the bounty line');

    expect(bountiesQueries.findDeepdiveSummary).toHaveBeenCalledWith(7);
    expect(channelMessages.findChannel).toHaveBeenCalledWith('200');
    expect(bountyLine.build).toHaveBeenCalledWith({
      bounties: [ACTIVE],
      channel: { guildId: '100', channelId: '200', holdsPosts: false },
    });
  });

  it('builds a channel that holds posts when the bounties channel is a forum', async () => {
    channelMessages.findChannel.mockResolvedValue({
      guildId: '100',
      holdsPosts: true,
    });

    await service.build(7);

    expect(bountyLine.build).toHaveBeenCalledWith({
      bounties: [ACTIVE],
      channel: { guildId: '100', channelId: '200', holdsPosts: true },
    });
  });

  it('shows nothing and asks Discord nothing for a player without bounties', async () => {
    bountiesQueries.findDeepdiveSummary.mockResolvedValue([]);

    await expect(service.build(7)).resolves.toBeUndefined();

    expect(channelMessages.findChannel).not.toHaveBeenCalled();
    expect(bountyLine.build).not.toHaveBeenCalled();
  });

  it('builds without a channel when none is configured', async () => {
    config.getBountiesDiscordChannelId.mockReturnValue(undefined);

    await service.build(7);

    expect(channelMessages.findChannel).not.toHaveBeenCalled();
    expect(bountyLine.build).toHaveBeenCalledWith({
      bounties: [ACTIVE],
      channel: undefined,
    });
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(errorLog.logWarn).not.toHaveBeenCalled();
  });

  it('builds without a channel when the channel is in no guild', async () => {
    channelMessages.findChannel.mockResolvedValue({
      guildId: undefined,
      holdsPosts: false,
    });

    await service.build(7);

    expect(bountyLine.build).toHaveBeenCalledWith({
      bounties: [ACTIVE],
      channel: undefined,
    });
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(errorLog.logWarn).not.toHaveBeenCalled();
  });

  it('builds without a channel and logs a warning when the guild lookup times out', async () => {
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);

    await expect(service.build(7)).resolves.toBe('the bounty line');

    expect(bountyLine.build).toHaveBeenCalledWith({
      bounties: [ACTIVE],
      channel: undefined,
    });
    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to look up the guild of bounties channel 200',
      'timed out',
    );
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(databaseTimeout.run).toHaveBeenLastCalledWith(
      expect.anything(),
      null,
      800,
    );
  });

  it('builds without a channel and logs when the guild lookup fails', async () => {
    const failure = new Error('503 Service Unavailable');
    channelMessages.findChannel.mockRejectedValue(failure);

    await expect(service.build(7)).resolves.toBe('the bounty line');

    expect(bountyLine.build).toHaveBeenCalledWith({
      bounties: [ACTIVE],
      channel: undefined,
    });
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to look up the guild of bounties channel 200',
      failure,
    );
  });

  it('shows nothing and logs when the query times out', async () => {
    stubDatabaseTimeoutOnce(databaseTimeout);

    await expect(service.build(7)).resolves.toBeUndefined();

    expect(bountyLine.build).not.toHaveBeenCalled();
    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to look up the bounties of player 7',
      'timed out',
    );
  });

  it('shows nothing and logs when the query fails', async () => {
    const failure = new Error('connection lost');
    bountiesQueries.findDeepdiveSummary.mockRejectedValue(failure);

    await expect(service.build(7)).resolves.toBeUndefined();

    expect(bountyLine.build).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to look up the bounties of player 7',
      failure,
    );
  });
});

import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import type { CronJob } from 'cron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { InsightsCommandService } from '../slash-commands/insights-command.service';
import { RandomInsightsSchedulerService } from './random-insights-scheduler.service';
import { RandomInsightsScopeService } from './random-insights-scope.service';

describe('RandomInsightsSchedulerService', () => {
  let insightsCommand: MockProxy<InsightsCommandService>;
  let discordClient: MockProxy<DiscordClientService>;
  let config: MockProxy<DiscordBotConfigService>;
  let registry: MockProxy<SchedulerRegistry>;
  let scope: MockProxy<RandomInsightsScopeService>;
  let errorLog: MockProxy<ErrorLogService>;
  let service: RandomInsightsSchedulerService;

  beforeEach(async () => {
    insightsCommand = mock<InsightsCommandService>();
    insightsCommand.resolveRandomFact.mockResolvedValue('a random fact');
    discordClient = mock<DiscordClientService>();
    discordClient.sendMessage.mockResolvedValue(undefined);
    config = mock<DiscordBotConfigService>();
    config.getRandomInsightsCron.mockReturnValue('0 * * * *');
    config.getRandomInsightsDiscordChannelId.mockReturnValue('99');
    registry = mock<SchedulerRegistry>();
    scope = mock<RandomInsightsScopeService>();
    scope.pickScope.mockResolvedValue({});
    errorLog = mock<ErrorLogService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        RandomInsightsSchedulerService,
        { provide: InsightsCommandService, useValue: insightsCommand },
        { provide: DiscordClientService, useValue: discordClient },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: SchedulerRegistry, useValue: registry },
        { provide: RandomInsightsScopeService, useValue: scope },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(RandomInsightsSchedulerService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The job handed to the mocked registry by start(). */
  function registeredJob(): CronJob {
    return defined(registry.addCronJob.mock.calls[0]?.[1]);
  }

  it('registers and starts a cron job built from the configured expression', () => {
    service.start();

    expect(registry.addCronJob).toHaveBeenCalledTimes(1);
    expect(registry.addCronJob.mock.calls[0]?.[0]).toBe('random-insights');
    const job = registeredJob();
    expect(job.isActive).toBe(true);
    expect(job.cronTime.source).toBe('0 * * * *');
    void job.stop();
  });

  it('posts an insight when the job ticks', async () => {
    service.start();
    const job = registeredJob();
    void job.stop();

    await job.fireOnTick();
    // The job's onTick fires postRandomInsight without awaiting it (a
    // deliberate fire-and-forget so a slow tick can't block the scheduler),
    // and it awaits scope resolution before resolving the fact. Flush
    // the microtask queue so that work has actually landed before asserting.
    await new Promise((resolve) => setImmediate(resolve));

    expect(insightsCommand.resolveRandomFact).toHaveBeenCalledWith({});
    expect(discordClient.sendMessage).toHaveBeenCalledWith(
      '99',
      'a random fact',
    );
  });

  it('resolves the insight under the scope chosen for this tick', async () => {
    scope.pickScope.mockResolvedValue({
      era: { id: 1, name: 'BB2020', startDate: '2020-01-01', endDate: null },
    });

    await service.postRandomInsight();

    expect(insightsCommand.resolveRandomFact).toHaveBeenCalledWith({
      era: { id: 1, name: 'BB2020', startDate: '2020-01-01', endDate: null },
    });
  });

  it('throws at bootstrap when the cron expression is invalid', () => {
    config.getRandomInsightsCron.mockReturnValue('not a cron expression');
    expect(() => {
      service.start();
    }).toThrow();
    expect(registry.addCronJob).not.toHaveBeenCalled();
  });

  it('throws at bootstrap when the discord channel config is invalid', () => {
    config.getRandomInsightsDiscordChannelId.mockImplementation(() => {
      throw new Error('invalid RANDOM_INSIGHTS_DISCORD_CHANNEL_ID');
    });
    expect(() => {
      service.start();
    }).toThrow('invalid RANDOM_INSIGHTS_DISCORD_CHANNEL_ID');
    expect(registry.addCronJob).not.toHaveBeenCalled();
  });

  it('throws at bootstrap when the filter probability config is invalid', () => {
    scope.validateConfig.mockImplementation(() => {
      throw new Error('invalid RANDOM_INSIGHTS_FILTER_PROBABILITY');
    });
    expect(() => {
      service.start();
    }).toThrow('invalid RANDOM_INSIGHTS_FILTER_PROBABILITY');
    expect(registry.addCronJob).not.toHaveBeenCalled();
  });

  it('posts the resolved insight to the configured channel', async () => {
    const embed = {
      embeds: [{ title: 'Coaches', description: '1. Roze — 9' }],
    };
    insightsCommand.resolveRandomFact.mockResolvedValue(embed);

    await service.postRandomInsight();

    expect(discordClient.sendMessage).toHaveBeenCalledWith('99', embed);
  });

  it('swallows and logs a failure to post, so later ticks still run', async () => {
    const error = new Error('Discord is down');
    discordClient.sendMessage.mockRejectedValue(error);

    await expect(service.postRandomInsight()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post scheduled random insight to channel 99',
      error,
    );
  });

  it('logs without a channel when the channel is not configured', async () => {
    const error = new Error(
      'RANDOM_INSIGHTS_DISCORD_CHANNEL_ID is not configured',
    );
    config.getRandomInsightsDiscordChannelId.mockImplementation(() => {
      throw error;
    });

    await expect(service.postRandomInsight()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post scheduled random insight',
      error,
    );
  });

  it('swallows a failure to resolve the insight', async () => {
    const failure = new Error('db gone');
    insightsCommand.resolveRandomFact.mockRejectedValue(failure);
    await expect(service.postRandomInsight()).resolves.toBeUndefined();
    expect(discordClient.sendMessage).not.toHaveBeenCalled();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      expect.any(String),
      failure,
    );
  });
});

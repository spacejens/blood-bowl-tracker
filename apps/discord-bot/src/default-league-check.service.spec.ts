import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DefaultLeagueCheckService } from './default-league-check.service';
import { DiscordBotConfigService } from './discord-bot-config.service';
import { DEFAULT_LEAGUE_NOT_FOUND_MESSAGE } from './error-messages';
import { DefaultLeagueService } from './insights/default-league.service';
import { StartupNotifierService } from './startup-notifier.service';

describe('DefaultLeagueCheckService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let defaultLeague: MockProxy<DefaultLeagueService>;
  let startupNotifier: MockProxy<StartupNotifierService>;
  let errorLog: MockProxy<ErrorLogService>;
  let service: DefaultLeagueCheckService;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    config.getDefaultLeagueName.mockReturnValue('tLoEG');
    defaultLeague = mock<DefaultLeagueService>();
    defaultLeague.resolve.mockResolvedValue({ id: 3, name: 'tLoEG' });
    startupNotifier = mock<StartupNotifierService>();
    startupNotifier.postConfigurationProblem.mockResolvedValue(undefined);
    errorLog = mock<ErrorLogService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        DefaultLeagueCheckService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: DefaultLeagueService, useValue: defaultLeague },
        { provide: StartupNotifierService, useValue: startupNotifier },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(DefaultLeagueCheckService);
    vi.spyOn(service['logger'], 'log').mockImplementation(() => undefined);
  });

  it('does nothing when no default league is configured', async () => {
    config.getDefaultLeagueName.mockReturnValue(undefined);
    await service.check();
    expect(defaultLeague.resolve).not.toHaveBeenCalled();
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
  });

  it('logs the default league and posts nothing when it exists', async () => {
    await service.check();
    expect(service['logger'].log).toHaveBeenCalledWith(
      'Default league is tLoEG (id 3)',
    );
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
  });

  it('reports a configured league that does not exist to the startup channel', async () => {
    config.getDefaultLeagueName.mockReturnValue('Nowhere');
    defaultLeague.resolve.mockResolvedValue(undefined);
    await service.check();
    expect(startupNotifier.postConfigurationProblem).toHaveBeenCalledWith(
      'DEFAULT_LEAGUE_NAME',
      `"Nowhere": ${DEFAULT_LEAGUE_NOT_FOUND_MESSAGE}`,
    );
  });

  it('logs and swallows a failed lookup', async () => {
    const error = new Error('db down');
    defaultLeague.resolve.mockRejectedValue(error);
    await expect(service.check()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to check the default league',
      error,
    );
    expect(startupNotifier.postConfigurationProblem).not.toHaveBeenCalled();
  });

  it('logs and swallows a failed post', async () => {
    const error = new Error('discord down');
    defaultLeague.resolve.mockResolvedValue(undefined);
    startupNotifier.postConfigurationProblem.mockRejectedValue(error);
    await expect(service.check()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to post the default league problem to the startup channel',
      error,
    );
  });
});

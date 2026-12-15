import { LeaguesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { DefaultLeagueService } from './default-league.service';

describe('DefaultLeagueService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let leagues: MockProxy<LeaguesQueriesService>;
  let service: DefaultLeagueService;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    config.getDefaultLeagueName.mockReturnValue(undefined);
    leagues = mock<LeaguesQueriesService>();
    leagues.findByName.mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        DefaultLeagueService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: LeaguesQueriesService, useValue: leagues },
      ],
    }).compile();
    service = moduleRef.get(DefaultLeagueService);
  });

  it('resolves nothing, without a lookup, when no default is configured', async () => {
    await expect(service.resolve()).resolves.toBeUndefined();
    expect(leagues.findByName).not.toHaveBeenCalled();
  });

  it('resolves the configured league by name', async () => {
    config.getDefaultLeagueName.mockReturnValue('tLoEG');
    leagues.findByName.mockResolvedValue({ id: 3, name: 'tLoEG' });
    await expect(service.resolve()).resolves.toEqual({ id: 3, name: 'tLoEG' });
    expect(leagues.findByName).toHaveBeenCalledWith('tLoEG');
  });

  it('looks the league up again on every call, so a later import is picked up', async () => {
    config.getDefaultLeagueName.mockReturnValue('tLoEG');
    leagues.findByName
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: 3, name: 'tLoEG' });
    vi.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);

    await expect(service.resolve()).resolves.toBeUndefined();
    await expect(service.resolve()).resolves.toEqual({ id: 3, name: 'tLoEG' });
    expect(leagues.findByName).toHaveBeenCalledTimes(2);
  });

  it('warns and resolves nothing when the configured league does not exist', async () => {
    config.getDefaultLeagueName.mockReturnValue('Nowhere');
    const warn = vi
      .spyOn(service['logger'], 'warn')
      .mockImplementation(() => undefined);

    await expect(service.resolve()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'DEFAULT_LEAGUE_NAME "Nowhere" matches no league; covering all leagues',
    );
  });
});

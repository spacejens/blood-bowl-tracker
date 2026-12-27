import {
  CompetitionsQueriesService,
  ErasQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import { DefaultLeagueService } from './default-league.service';
import { RandomInsightsScopeService } from './random-insights-scope.service';
import { RandomSourceService } from './random-source.service';

const ONGOING_ERA = {
  id: 1,
  name: 'BB2020',
  leagueName: 'BBL',
  startDate: '2021-09-01',
  endDate: null,
};
const FINISHED_ERA = {
  id: 2,
  name: 'BB2016',
  leagueName: 'BBL',
  startDate: '2017-01-01',
  endDate: '2020-12-31',
};

describe('RandomInsightsScopeService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let random: MockProxy<RandomSourceService>;
  let eras: MockProxy<ErasQueriesService>;
  let competitions: MockProxy<CompetitionsQueriesService>;
  let clock: MockProxy<ClockService>;
  let defaultLeague: MockProxy<DefaultLeagueService>;
  let service: RandomInsightsScopeService;

  beforeEach(async () => {
    config = mock<DiscordBotConfigService>();
    config.getRandomInsightsFilterProbability.mockReturnValue(50);
    config.getRandomInsightsFilterCurrentEraProbability.mockReturnValue(75);
    random = mock<RandomSourceService>();
    eras = mock<ErasQueriesService>();
    eras.listErasWithLeague.mockResolvedValue([ONGOING_ERA, FINISHED_ERA]);
    competitions = mock<CompetitionsQueriesService>();
    competitions.listAllWithEraId.mockResolvedValue([
      {
        id: 10,
        name: 'Season 5',
        eraId: 1,
        startDate: '2023-10-01',
        endDate: null,
      },
      {
        id: 11,
        name: 'Season 1',
        eraId: 2,
        startDate: '2023-10-01',
        endDate: null,
      },
    ]);

    clock = mock<ClockService>();
    clock.now.mockReturnValue(new Date('2026-06-01T12:00:00.000Z'));
    defaultLeague = mock<DefaultLeagueService>();
    defaultLeague.resolve.mockResolvedValue(undefined);

    const moduleRef = await Test.createTestingModule({
      providers: [
        RandomInsightsScopeService,
        EraEndDateService,
        { provide: ClockService, useValue: clock },
        { provide: DefaultLeagueService, useValue: defaultLeague },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: RandomSourceService, useValue: random },
        { provide: ErasQueriesService, useValue: eras },
        { provide: CompetitionsQueriesService, useValue: competitions },
      ],
    }).compile();
    service = moduleRef.get(RandomInsightsScopeService);
  });

  /**
   * Drive the percent rolls in the order the service makes them: first
   * "filter at all?", then "ongoing eras only?".
   */
  function rolls(...results: boolean[]): void {
    let index = 0;
    random.rollPercent.mockImplementation(() => results[index++] ?? false);
  }

  /**
   * Drive the successive `pick` calls: the nth call returns the element at
   * `indexes[n]` of whatever list the service offers.
   */
  function picks(...indexes: number[]): void {
    let call = 0;
    random.pick.mockImplementation(
      (items: readonly unknown[]) => items[indexes[call++] ?? 0],
    );
  }

  it('returns an unfiltered scope when the filter roll misses', async () => {
    rolls(false);
    expect(await service.pickScope()).toEqual({});
    expect(random.rollPercent).toHaveBeenCalledWith(50);
    expect(eras.listErasWithLeague).not.toHaveBeenCalled();
  });

  it('scopes to an ongoing era when the current-era roll hits', async () => {
    eras.listErasWithLeague.mockResolvedValue([FINISHED_ERA, ONGOING_ERA]);
    rolls(true, true);
    // dimension pick -> index 0 = 'era'; era pick -> index 0 of the ongoing-only list.
    picks(0, 0);
    expect(await service.pickScope()).toEqual({
      era: {
        id: ONGOING_ERA.id,
        name: ONGOING_ERA.name,
        startDate: ONGOING_ERA.startDate,
        endDate: ONGOING_ERA.endDate,
      },
    });
    expect(eras.listErasWithLeague).toHaveBeenCalledWith({});
    expect(random.rollPercent).toHaveBeenCalledWith(75);
  });

  it('treats an era whose last day is still ahead as ongoing', async () => {
    const endingLater = { ...FINISHED_ERA, id: 3, endDate: '2026-12-31' };
    eras.listErasWithLeague.mockResolvedValue([FINISHED_ERA, endingLater]);
    rolls(true, true);
    picks(0, 0);
    expect(await service.pickScope()).toEqual({
      era: {
        id: endingLater.id,
        name: endingLater.name,
        startDate: endingLater.startDate,
        endDate: endingLater.endDate,
      },
    });
  });

  it('does not treat an era that has not started as ongoing', async () => {
    const notStarted = { ...ONGOING_ERA, id: 4, startDate: '2026-12-01' };
    // With no ongoing era the pick falls back to the full list, where index 0
    // is the finished era; a start-blind filter would pick notStarted instead.
    eras.listErasWithLeague.mockResolvedValue([FINISHED_ERA, notStarted]);
    rolls(true, true);
    picks(0, 0);
    expect(await service.pickScope()).toEqual({
      era: {
        id: FINISHED_ERA.id,
        name: FINISHED_ERA.name,
        startDate: FINISHED_ERA.startDate,
        endDate: FINISHED_ERA.endDate,
      },
    });
  });

  it('scopes to any era when the current-era roll misses', async () => {
    rolls(true, false);
    // era pick -> index 1 = the finished era, reachable only from the full list.
    picks(0, 1);
    expect(await service.pickScope()).toEqual({
      era: {
        id: FINISHED_ERA.id,
        name: FINISHED_ERA.name,
        startDate: FINISHED_ERA.startDate,
        endDate: FINISHED_ERA.endDate,
      },
    });
  });

  it('falls back to all eras when none are ongoing', async () => {
    eras.listErasWithLeague.mockResolvedValue([FINISHED_ERA]);
    rolls(true, true);
    picks(0, 0);
    expect(await service.pickScope()).toEqual({
      era: {
        id: FINISHED_ERA.id,
        name: FINISHED_ERA.name,
        startDate: FINISHED_ERA.startDate,
        endDate: FINISHED_ERA.endDate,
      },
    });
  });

  it('scopes to a competition in an ongoing era when the current-era roll hits', async () => {
    eras.listErasWithLeague.mockResolvedValue([FINISHED_ERA, ONGOING_ERA]);
    competitions.listAllWithEraId.mockResolvedValue([
      {
        id: 11,
        name: 'Season 1',
        eraId: 2,
        startDate: '2023-10-01',
        endDate: null,
      },
      {
        id: 10,
        name: 'Season 5',
        eraId: 1,
        startDate: '2023-10-01',
        endDate: null,
      },
    ]);
    rolls(true, true);
    // dimension pick -> index 1 = 'competition'; competition pick -> index 0 of
    // the candidates left after filtering to the ongoing era.
    picks(1, 0);
    expect(await service.pickScope()).toEqual({
      competition: {
        id: 10,
        name: 'Season 5',
        startDate: '2023-10-01',
        endDate: null,
      },
    });
    expect(competitions.listAllWithEraId).toHaveBeenCalled();
  });

  it('scopes to any competition when the current-era roll misses', async () => {
    rolls(true, false);
    // competition pick -> index 1, which belongs to the finished era.
    picks(1, 1);
    expect(await service.pickScope()).toEqual({
      competition: {
        id: 11,
        name: 'Season 1',
        startDate: '2023-10-01',
        endDate: null,
      },
    });
  });

  it('returns an unfiltered scope when there are no eras at all', async () => {
    eras.listErasWithLeague.mockResolvedValue([]);
    rolls(true, true);
    picks(0, 0);
    expect(await service.pickScope()).toEqual({});
  });

  it('returns an unfiltered scope when no competition matches the candidate eras', async () => {
    competitions.listAllWithEraId.mockResolvedValue([]);
    rolls(true, true);
    picks(1, 0);
    expect(await service.pickScope()).toEqual({});
  });

  describe('with a default league', () => {
    const DEFAULT = { id: 9, name: 'tLoEG' };

    beforeEach(() => {
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
    });

    it('scopes an unfiltered post to the default league', async () => {
      rolls(false);
      expect(await service.pickScope()).toEqual({ league: DEFAULT });
      expect(eras.listErasWithLeague).not.toHaveBeenCalled();
    });

    it("draws an era only from the default league's eras", async () => {
      rolls(true, false);
      picks(0, 0);
      expect(await service.pickScope()).toEqual({
        era: {
          id: ONGOING_ERA.id,
          name: ONGOING_ERA.name,
          startDate: ONGOING_ERA.startDate,
          endDate: ONGOING_ERA.endDate,
        },
      });
      expect(eras.listErasWithLeague).toHaveBeenCalledWith({ leagueId: 9 });
    });

    it("draws a competition only from the default league's eras", async () => {
      eras.listErasWithLeague.mockResolvedValue([FINISHED_ERA]);
      rolls(true, false);
      picks(1, 0);
      expect(await service.pickScope()).toEqual({
        competition: {
          id: 11,
          name: 'Season 1',
          startDate: '2023-10-01',
          endDate: null,
        },
      });
      expect(eras.listErasWithLeague).toHaveBeenCalledWith({ leagueId: 9 });
    });

    it('falls back to the default league when it has no eras', async () => {
      eras.listErasWithLeague.mockResolvedValue([]);
      rolls(true, true);
      picks(0, 0);
      expect(await service.pickScope()).toEqual({ league: DEFAULT });
    });

    it('falls back to the default league when its eras have no competitions', async () => {
      competitions.listAllWithEraId.mockResolvedValue([]);
      rolls(true, true);
      picks(1, 0);
      expect(await service.pickScope()).toEqual({ league: DEFAULT });
    });
  });

  describe('validateConfig', () => {
    it('reads both percent-probability getters, propagating a throw', () => {
      config.getRandomInsightsFilterProbability.mockImplementation(() => {
        throw new Error('invalid RANDOM_INSIGHTS_FILTER_PROBABILITY');
      });

      expect(() => {
        service.validateConfig();
      }).toThrow('invalid RANDOM_INSIGHTS_FILTER_PROBABILITY');
    });

    it('propagates a throw from the current-era probability getter', () => {
      config.getRandomInsightsFilterCurrentEraProbability.mockImplementation(
        () => {
          throw new Error(
            'invalid RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY',
          );
        },
      );

      expect(() => {
        service.validateConfig();
      }).toThrow('invalid RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY');
    });

    it('does not throw when both getters return valid values', () => {
      expect(() => {
        service.validateConfig();
      }).not.toThrow();
      expect(config.getRandomInsightsFilterProbability).toHaveBeenCalled();
      expect(
        config.getRandomInsightsFilterCurrentEraProbability,
      ).toHaveBeenCalled();
    });
  });
});

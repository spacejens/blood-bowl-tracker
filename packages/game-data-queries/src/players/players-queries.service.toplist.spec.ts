import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  CASUALTY_CAUSED_TYPES,
  CASUALTY_SUFFERED_TYPES,
  COMPLETION_TYPES,
  DEATH_CAUSED_TYPES,
  DEFLECTION_TYPES,
  FACT_SCOPE_ALL_TIME,
  FOUL_TYPES,
  INTERCEPTION_TYPES,
  LASTING_INJURY_SUFFERED_TYPES,
  MVP_AWARD_TYPES,
  SENT_OFF_TYPES,
  SERIOUS_INJURY_CAUSED_TYPES,
  SERIOUS_INJURY_SUFFERED_TYPES,
  TOUCHDOWN_TYPES,
} from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { LikePatternService } from '../shared/like-pattern.service';
import { MatchEventCountsService } from '../shared/match-event-counts.service';
import { TrophyAwardCountsService } from '../shared/trophy-award-counts.service';
import { SppInMatchService } from '../spp/spp-in-match.service';
import { SppToplistService } from '../spp/spp-toplist.service';
import { PlayersQueriesService } from './players-queries.service';

describe('PlayersQueriesService toplist queries', () => {
  let service: PlayersQueriesService;
  let likePattern: MockProxy<LikePatternService>;
  let sppToplist: MockProxy<SppToplistService>;
  let sppInMatch: MockProxy<SppInMatchService>;
  let matchEventCounts: MockProxy<MatchEventCountsService>;
  let trophyAwardCounts: MockProxy<TrophyAwardCountsService>;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayersQueriesService,
        { provide: LikePatternService, useValue: likePattern },
        { provide: SppInMatchService, useValue: sppInMatch },
        { provide: SppToplistService, useValue: sppToplist },
        { provide: MatchEventCountsService, useValue: matchEventCounts },
        { provide: TrophyAwardCountsService, useValue: trophyAwardCounts },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(PlayersQueriesService);
    return { db, chains };
  }

  beforeEach(() => {
    likePattern = mock<LikePatternService>();
    sppToplist = mock<SppToplistService>();
    sppInMatch = mock<SppInMatchService>();
    matchEventCounts = mock<MatchEventCountsService>();
    trophyAwardCounts = mock<TrophyAwardCountsService>();
  });

  it.each([
    ['countMvpAwardsByPlayer', 'acting', MVP_AWARD_TYPES],
    ['countTouchdownsScoredByPlayer', 'acting', TOUCHDOWN_TYPES],
    ['countCompletionsByPlayer', 'acting', COMPLETION_TYPES],
    ['countInterceptionsByPlayer', 'acting', INTERCEPTION_TYPES],
    ['countDeflectionsByPlayer', 'acting', DEFLECTION_TYPES],
    ['countCasualtiesCausedByPlayer', 'acting', CASUALTY_CAUSED_TYPES],
    [
      'countSeriousInjuriesCausedByPlayer',
      'acting',
      SERIOUS_INJURY_CAUSED_TYPES,
    ],
    ['countDeathsCausedByPlayer', 'acting', DEATH_CAUSED_TYPES],
    ['countFoulsCommittedByPlayer', 'acting', FOUL_TYPES],
    ['countTimesSentOffByPlayer', 'consequence', SENT_OFF_TYPES],
    ['countCasualtiesSufferedByPlayer', 'consequence', CASUALTY_SUFFERED_TYPES],
    [
      'countSeriousInjuriesSufferedByPlayer',
      'consequence',
      SERIOUS_INJURY_SUFFERED_TYPES,
    ],
    [
      'countLastingInjuriesSufferedByPlayer',
      'consequence',
      LASTING_INJURY_SUFFERED_TYPES,
    ],
  ] as const)(
    '%s asks MatchEventCountsService for its own selector and returns the rows',
    async (method, role, types) => {
      const rows = [
        { playerId: 1, name: 'Griff Oberwald', count: 7 },
        { playerId: 2, name: 'Morg n Thorg', count: 3 },
      ];
      matchEventCounts.countMatchEventsByPlayer.mockResolvedValue(rows);
      await build();

      await expect(service[method](FACT_SCOPE_ALL_TIME, 21)).resolves.toEqual(
        rows,
      );

      expect(matchEventCounts.countMatchEventsByPlayer).toHaveBeenCalledWith({
        selector: { role, types },
        scope: FACT_SCOPE_ALL_TIME,
        limit: 21,
      });
    },
  );

  it('countMvpAwardsByPlayer forwards a non-default scope verbatim', async () => {
    const rows = [{ playerId: 1, name: 'Griff Oberwald', count: 2 }];
    matchEventCounts.countMatchEventsByPlayer.mockResolvedValue(rows);
    await build();

    await expect(
      service.countMvpAwardsByPlayer({ eraId: 20 }, 21),
    ).resolves.toEqual(rows);

    expect(matchEventCounts.countMatchEventsByPlayer).toHaveBeenCalledWith({
      selector: { role: 'acting', types: MVP_AWARD_TYPES },
      scope: { eraId: 20 },
      limit: 21,
    });
  });

  it('countTrophiesByPlayer returns the rows TrophyAwardCountsService resolves to', async () => {
    const rows = [
      { playerId: 1, name: 'Griff Oberwald', count: 3 },
      { playerId: 2, name: 'Morg n Thorg', count: 1 },
    ];
    trophyAwardCounts.countTrophiesByPlayer.mockResolvedValue(rows);
    const { db } = await build();
    await expect(
      service.countTrophiesByPlayer(FACT_SCOPE_ALL_TIME, 21),
    ).resolves.toEqual(rows);
    // The query itself lives on the shared service, covered by its own
    // spec; this service must not issue one of its own.
    expect(db.select).not.toHaveBeenCalled();
  });

  it('countTrophiesByPlayer forwards the whole scope and limit verbatim', async () => {
    // The shared service is what drops the match category, so the whole
    // scope object is handed over unchanged.
    trophyAwardCounts.countTrophiesByPlayer.mockResolvedValue([]);
    await build();
    await service.countTrophiesByPlayer(
      { leagueId: 9, eraId: 20, competitionId: 30, category: 'cup_final' },
      21,
    );
    expect(trophyAwardCounts.countTrophiesByPlayer).toHaveBeenCalledWith(
      { leagueId: 9, eraId: 20, competitionId: 30, category: 'cup_final' },
      21,
    );
  });

  it('topPlayersByTotalSpp ranks by the stored spp_total for the all-time scope', async () => {
    const rows = [
      { playerId: 1, name: 'Griff Oberwald', count: 128 },
      { playerId: 2, name: 'Morg n Thorg', count: 96 },
    ];
    const { db, chains } = await build(rows);

    await expect(
      service.topPlayersByTotalSpp(FACT_SCOPE_ALL_TIME, 21),
    ).resolves.toEqual(rows);
    expect(db.select).toHaveBeenCalledTimes(1);
    expect(sppToplist.topPlayersBySppSum).not.toHaveBeenCalled();
    const query = defined(chains[0]);
    expect(query.limit).toHaveBeenCalledWith(21);
    // players -> teamEras -> eras -> positions, so a league scope can filter on eras.
    expect(query.innerJoin).toHaveBeenCalledTimes(3);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
      'team_eras.id',
      'players.team_era_id',
    ]);
    expect(query.orderBy).toHaveBeenCalledTimes(1);
    expect(extractJoinColumns(firstCallArg(query.orderBy))).toEqual([
      'players.spp_total',
    ]);
  });

  it('topPlayersByTotalSpp reports the stored spp_total column as the count', async () => {
    const { db } = await build([]);

    await service.topPlayersByTotalSpp(FACT_SCOPE_ALL_TIME, 21);

    const fields = firstCallArg(db.select) as { count: unknown };
    expect(extractJoinColumns(fields.count)).toEqual(['players.spp_total']);
  });

  it('topPlayersByTotalSpp excludes players with no stored spp_total', async () => {
    const { chains } = await build([]);

    await service.topPlayersByTotalSpp(FACT_SCOPE_ALL_TIME, 21);

    // The IS NOT NULL guard binds no value; the star-player exclusion binds false.
    const query = defined(chains[0]);
    expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([false]);
    expect(extractJoinColumns(firstCallArg(query.where))).toEqual([
      'players.spp_total',
      'positions.is_star_player',
    ]);
  });

  it('topPlayersByTotalSpp excludes star players from the stored-total ranking', async () => {
    const { chains } = await build([]);

    await service.topPlayersByTotalSpp(FACT_SCOPE_ALL_TIME, 21);

    // players -> teamEras -> eras -> positions
    const query = defined(chains[0]);
    expect(query.innerJoin).toHaveBeenCalledTimes(3);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 2, 1))).toEqual([
      'positions.id',
      'players.position_id',
    ]);
    expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([false]);
  });

  it('topPlayersByTotalSpp filters by the era the player record belongs to', async () => {
    const { chains } = await build([]);

    await service.topPlayersByTotalSpp({ eraId: 20 }, 21);

    expect(
      extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
    ).toEqual([20, false]);
  });

  it('topPlayersByTotalSpp filters by league through the player era', async () => {
    const { chains } = await build([]);

    await service.topPlayersByTotalSpp({ leagueId: 9 }, 21);

    expect(
      extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
    ).toEqual([9, false]);
  });

  it('topPlayersByTotalSpp sums match events instead when a competition is scoped', async () => {
    const rows = [{ playerId: 1, name: 'Griff Oberwald', count: 12 }];
    const { db } = await build([]);
    sppToplist.topPlayersBySppSum.mockResolvedValue(rows);

    await expect(
      service.topPlayersByTotalSpp({ competitionId: 30 }, 21),
    ).resolves.toEqual(rows);
    expect(sppToplist.topPlayersBySppSum).toHaveBeenCalledWith(
      { competitionId: 30 },
      21,
    );
    expect(db.select).not.toHaveBeenCalled();
  });

  it('topPlayersByTotalSpp sums match events instead when a match category is scoped', async () => {
    const rows = [{ playerId: 1, name: 'Griff Oberwald', count: 5 }];
    const { db } = await build([]);
    sppToplist.topPlayersBySppSum.mockResolvedValue(rows);

    await expect(
      service.topPlayersByTotalSpp({ category: 'season_final' }, 21),
    ).resolves.toEqual(rows);
    expect(sppToplist.topPlayersBySppSum).toHaveBeenCalledWith(
      { category: 'season_final' },
      21,
    );
    expect(db.select).not.toHaveBeenCalled();
  });

  it('topPlayersBySppInMatch delegates to SppInMatchService with the scope and limit', async () => {
    const rows = [
      {
        playerId: 1,
        name: 'Griff Oberwald',
        teamId: 10,
        teamName: 'Reikland Reavers',
        opponents: [{ teamId: 11, teamName: 'Gouged Eye' }],
        count: 12,
        date: '2020-03-01',
        category: 'normal' as const,
        competitionId: 30,
        competitionName: 'Season 1',
        eraName: 'Era 3',
      },
    ];
    const { db } = await build([]);
    sppInMatch.topPlayersBySppInMatch.mockResolvedValue(rows);

    await expect(
      service.topPlayersBySppInMatch({ eraId: 20 }, 21),
    ).resolves.toEqual(rows);
    expect(sppInMatch.topPlayersBySppInMatch).toHaveBeenCalledWith(
      { eraId: 20 },
      21,
    );
    expect(db.select).not.toHaveBeenCalled();
  });

  it('topPlayersByMatchesWithSpp delegates to SppInMatchService with the scope and limit', async () => {
    const rows = [{ playerId: 1, name: 'Griff Oberwald', count: 5 }];
    const { db } = await build([]);
    sppInMatch.topPlayersByMatchesWithSpp.mockResolvedValue(rows);

    await expect(
      service.topPlayersByMatchesWithSpp({ competitionId: 30 }, 21),
    ).resolves.toEqual(rows);
    expect(sppInMatch.topPlayersByMatchesWithSpp).toHaveBeenCalledWith(
      { competitionId: 30 },
      21,
    );
    expect(db.select).not.toHaveBeenCalled();
  });

  describe('topPlayersByTotalSppForTeam', () => {
    it('returns the team rows the query resolves to, capped to the limit', async () => {
      const rows = [
        {
          playerId: 5,
          name: 'Griff',
          count: 42,
          positionId: 60,
          positionName: 'Blitzer',
          isStarPlayer: false,
        },
        {
          playerId: 8,
          name: 'Grim',
          count: 17,
          positionId: 61,
          positionName: 'Runner',
          isStarPlayer: false,
        },
      ];
      const { chains } = await build(rows);

      await expect(service.topPlayersByTotalSppForTeam(7, 10)).resolves.toEqual(
        rows,
      );

      expect(chains[0]?.limit).toHaveBeenCalledWith(10);
    });

    it('reports the stored spp_total column as the count', async () => {
      const { db } = await build([]);

      await service.topPlayersByTotalSppForTeam(7, 10);

      const fields = firstCallArg(db.select) as { count: unknown };
      expect(extractJoinColumns(fields.count)).toEqual(['players.spp_total']);
    });

    it('scopes to the given team, skips null totals and excludes star players', async () => {
      const { chains } = await build([]);

      await service.topPlayersByTotalSppForTeam(7, 10);

      // The IS NOT NULL guard binds no value; the team id and the star-player
      // exclusion each bind one.
      const query = defined(chains[0]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        7,
        false,
      ]);
      expect(extractJoinColumns(firstCallArg(query.where))).toEqual([
        'players.spp_total',
        'teams.id',
        'positions.is_star_player',
      ]);
    });

    it('reaches the team through the player team-era, so every era counts', async () => {
      const { chains } = await build([]);

      await service.topPlayersByTotalSppForTeam(7, 10);

      // players -> teamEras -> teams -> positions
      const query = defined(chains[0]);
      expect(query.innerJoin).toHaveBeenCalledTimes(3);
      const joinConditions = query.innerJoin.mock.calls.map((call) =>
        extractJoinColumns(call[1]),
      );
      expect(joinConditions).toEqual([
        ['team_eras.id', 'players.team_era_id'],
        ['teams.id', 'team_eras.team_id'],
        ['positions.id', 'players.position_id'],
      ]);
    });

    it('orders by the stored SPP total descending with no secondary tiebreak', async () => {
      const { chains } = await build([]);

      await service.topPlayersByTotalSppForTeam(7, 10);

      const query = defined(chains[0]);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
      expect(query.orderBy.mock.calls[0]).toHaveLength(1);
      expect(extractJoinColumns(firstCallArg(query.orderBy))).toEqual([
        'players.spp_total',
      ]);
      expect(sqlText(firstCallArg(query.orderBy))).toContain(' desc');
    });
  });
});

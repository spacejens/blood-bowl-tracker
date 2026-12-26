import type { Db } from '@blood-bowl-tracker/db';
import { DB, isPlayed, matches } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  FACT_SCOPE_ALL_TIME,
  MatchScopeFilterService,
} from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { FoulsSufferedCountsService } from './fouls-suffered-counts.service';
import { selectedKeys } from './select-assertions.test-helpers';

describe('FoulsSufferedCountsService', () => {
  let service: FoulsSufferedCountsService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        FoulsSufferedCountsService,
        MatchScopeFilterService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(FoulsSufferedCountsService);
    return { db, chains };
  }

  it('countByTeam returns the rows the query resolves to', async () => {
    const rows = [{ teamId: 1, name: '40 grinders', count: 9 }];
    const { db } = await build(rows);
    await expect(service.countByTeam(FACT_SCOPE_ALL_TIME, 21)).resolves.toEqual(
      rows,
    );
    expect(db.select).toHaveBeenCalledTimes(1);
    expect(selectedKeys(db.select)).toEqual(['teamId', 'name', 'count']);
  });

  it('countByCoach returns the rows the query resolves to', async () => {
    const rows = [{ coachId: 1, name: 'Roze Madder', count: 14 }];
    const { db } = await build(rows);
    await expect(
      service.countByCoach(FACT_SCOPE_ALL_TIME, 21),
    ).resolves.toEqual(rows);
    expect(db.select).toHaveBeenCalledTimes(1);
    expect(selectedKeys(db.select)).toEqual(['coachId', 'name', 'count']);
  });

  it('countByCoach reaches the coach through the suffering team', async () => {
    const { chains } = await build([]);
    await service.countByCoach(FACT_SCOPE_ALL_TIME, 21);
    const query = defined(chains[0]);
    expect(query.innerJoin).toHaveBeenCalledTimes(6);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 5, 1))).toEqual([
      'coaches.id',
      'teams.coach_id',
    ]);
  });

  describe.each(['countByTeam', 'countByCoach'] as const)('%s', (method) => {
    it('joins the victim player optionally, so a foul with no known victim stays in', async () => {
      const { chains } = await build([]);
      await service[method](FACT_SCOPE_ALL_TIME, 21);
      const query = defined(chains[0]);
      expect(query.leftJoin).toHaveBeenCalledTimes(1);
      expect(extractJoinColumns(firstCallArg(query.leftJoin, 0, 1))).toEqual([
        'players.id',
        'match_events.consequence_player_id',
      ]);
    });

    it('joins the suffering side by team, then by player, then as the other side of two', async () => {
      const { chains } = await build([]);
      await service[method](FACT_SCOPE_ALL_TIME, 21);
      expect(
        extractJoinColumns(firstCallArg(defined(chains[0]).innerJoin, 1, 1)),
      ).toEqual([
        'match_teams.match_id',
        'match_events.match_id',
        // Rule 1: the recorded suffering team.
        'match_teams.id',
        'match_events.consequence_match_team_id',
        // Rule 2: the recorded suffering player's team.
        'match_events.consequence_match_team_id',
        'match_teams.team_era_id',
        'players.team_era_id',
        // Rule 3: neither recorded, so the side that did not commit it.
        'match_events.consequence_match_team_id',
        'match_events.consequence_player_id',
        'match_teams.id',
        'match_events.acting_match_team_id',
        'match_sides.match_id',
        'match_events.match_id',
      ]);
    });

    it('counts only fouls of played matches, with every scope applied', async () => {
      const { chains } = await build([]);
      await service[method](
        {
          leagueId: 9,
          eraId: 20,
          competitionId: 30,
          category: 'season_final',
        },
        21,
      );
      const query = defined(chains[0]);
      const where = firstCallArg(query.where);
      expect(containsCondition(where, isPlayed(matches))).toBe(true);
      expect(extractAllFilterValues(where)).toEqual([
        'foul',
        9,
        20,
        30,
        'season_final',
      ]);
      expect(query.limit).toHaveBeenCalledWith(21);
    });
  });
});

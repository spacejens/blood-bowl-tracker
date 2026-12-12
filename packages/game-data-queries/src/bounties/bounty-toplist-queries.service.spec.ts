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
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { selectedKeys } from '../shared/select-assertions.test-helpers';
import { BountyToplistQueriesService } from './bounty-toplist-queries.service';

type Method =
  | 'sumBountiesPostedByTeam'
  | 'sumBountiesPlacedByTeam'
  | 'sumBountiesClaimedByTeam'
  | 'sumBountiesEscapedByTeam'
  | 'sumBountiesPostedByCoach'
  | 'sumBountiesPlacedByCoach'
  | 'sumBountiesClaimedByCoach'
  | 'sumBountiesEscapedByCoach'
  | 'sumBountiesPlacedByPlayer'
  | 'sumBountiesEscapedByPlayer';

const NOT_REMOVED = [
  'active',
  'claimed',
  'killed',
  'escaped_retired',
  'escaped_era_ended',
];
const ESCAPED = ['escaped_retired', 'escaped_era_ended'];

interface Case {
  method: Method;
  /** The select keys, which also name the grouping. */
  keys: string[];
  /** The group-by columns. */
  groupBy: [string, string];
  /** The column the team era join (innerJoin #1) matches team_eras.id to. */
  teamEraColumn: string;
  innerJoins: number;
  outcomes: string[];
}

const TEAM = {
  keys: ['teamId', 'name', 'count'],
  groupBy: ['teams.id', 'teams.name'] as [string, string],
  innerJoins: 4,
};
const COACH = {
  keys: ['coachId', 'name', 'count'],
  groupBy: ['coaches.id', 'coaches.name'] as [string, string],
  innerJoins: 5,
};
const PLAYER = {
  keys: ['playerId', 'name', 'count'],
  groupBy: ['players.id', 'players.name'] as [string, string],
  innerJoins: 3,
};

const cases: Case[] = [
  {
    method: 'sumBountiesPostedByTeam',
    ...TEAM,
    teamEraColumn: 'bounties.paying_team_era_id',
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesPlacedByTeam',
    ...TEAM,
    teamEraColumn: 'players.team_era_id',
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesClaimedByTeam',
    ...TEAM,
    teamEraColumn: 'bounties.claiming_team_era_id',
    outcomes: ['claimed'],
  },
  {
    method: 'sumBountiesEscapedByTeam',
    ...TEAM,
    teamEraColumn: 'players.team_era_id',
    outcomes: ESCAPED,
  },
  {
    method: 'sumBountiesPostedByCoach',
    ...COACH,
    teamEraColumn: 'bounties.paying_team_era_id',
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesPlacedByCoach',
    ...COACH,
    teamEraColumn: 'players.team_era_id',
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesClaimedByCoach',
    ...COACH,
    teamEraColumn: 'bounties.claiming_team_era_id',
    outcomes: ['claimed'],
  },
  {
    method: 'sumBountiesEscapedByCoach',
    ...COACH,
    teamEraColumn: 'players.team_era_id',
    outcomes: ESCAPED,
  },
  {
    method: 'sumBountiesPlacedByPlayer',
    ...PLAYER,
    teamEraColumn: 'players.team_era_id',
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesEscapedByPlayer',
    ...PLAYER,
    teamEraColumn: 'players.team_era_id',
    outcomes: ESCAPED,
  },
];

async function build(...rowsPerQuery: unknown[][]): Promise<{
  service: BountyToplistQueriesService;
  db: Db;
  chains: QueryChain[];
}> {
  const { db, chains } = mockDb(...rowsPerQuery);
  const moduleRef = await Test.createTestingModule({
    providers: [BountyToplistQueriesService, { provide: DB, useValue: db }],
  }).compile();
  return { service: moduleRef.get(BountyToplistQueriesService), db, chains };
}

function run(
  service: BountyToplistQueriesService,
  method: Method,
  scope: FactScope,
): Promise<unknown> {
  return service[method](scope, 21);
}

describe.each(cases)(
  'BountyToplistQueriesService.$method',
  ({ method, keys, groupBy, teamEraColumn, innerJoins, outcomes }) => {
    it('returns the rows the query resolves to, limited to the fetch limit', async () => {
      const rows = [
        { [keys[0]]: 1, name: 'First', count: 150000 },
        { [keys[0]]: 2, name: 'Second', count: 50000 },
      ];
      const { service, db, chains } = await build(rows);
      await expect(run(service, method, FACT_SCOPE_ALL_TIME)).resolves.toEqual(
        rows,
      );
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(keys);
      expect(chains[0].limit).toHaveBeenCalledWith(21);
    });

    it('totals the gold of the bounties rather than counting them', async () => {
      const { service, db } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      const selection = firstCallArg(db.select) as { count: unknown };
      expect(extractJoinColumns(selection.count)).toEqual(['bounties.amount']);
      expect(sqlText(selection.count)).toContain('coalesce(sum(');
      expect(sqlText(selection.count)).toContain('::int');
    });

    it('attributes each bounty through the right team era and groups by the ranked entity', async () => {
      const { service, chains } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      expect(chains[0].innerJoin).toHaveBeenCalledTimes(innerJoins);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['players.id', 'bounties.player_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 1, 1)),
      ).toEqual(['team_eras.id', teamEraColumn]);
      expect(extractJoinColumns(firstCallArg(chains[0].groupBy, 0, 0))).toEqual(
        [groupBy[0]],
      );
      expect(extractJoinColumns(firstCallArg(chains[0].groupBy, 0, 1))).toEqual(
        [groupBy[1]],
      );
      expect(chains[0].orderBy).toHaveBeenCalledTimes(1);
    });

    it('counts only the outcomes this total covers when unscoped', async () => {
      const { service, chains } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual(
        outcomes,
      );
    });

    it('filters by league when a leagueId is given', async () => {
      const { service, chains } = await build([]);
      await run(service, method, { leagueId: 9 });
      expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual([
        ...outcomes,
        9,
      ]);
    });

    it('filters by era when an eraId is given', async () => {
      const { service, chains } = await build([]);
      await run(service, method, { eraId: 20 });
      expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual([
        ...outcomes,
        20,
      ]);
    });

    it('ignores a competition and a match category, which bounties have no dimension for', async () => {
      const { service, chains } = await build([]);
      await run(service, method, { competitionId: 30, category: 'cup_final' });
      expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual(
        outcomes,
      );
    });
  },
);

describe('BountyToplistQueriesService coach grouping', () => {
  it('reaches the coach through the team', async () => {
    const { service, chains } = await build([]);
    await service.sumBountiesPostedByCoach(FACT_SCOPE_ALL_TIME, 21);
    expect(extractJoinColumns(firstCallArg(chains[0].innerJoin, 4, 1))).toEqual(
      ['coaches.id', 'teams.coach_id'],
    );
  });
});

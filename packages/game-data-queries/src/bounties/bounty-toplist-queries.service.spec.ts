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
import { defined } from '@blood-bowl-tracker/test-support';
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
  /** The group-by columns, which are also the order-by tiebreakers. */
  groupBy: [string, string];
  /** Every inner join's condition columns, in order. */
  joins: string[][];
  outcomes: string[];
}

/** The player and its team era and era, which scope every query. */
const PLAYER_SCOPE_JOINS = [
  ['players.id', 'bounties.player_id'],
  ['team_eras.id', 'players.team_era_id'],
  ['eras.id', 'team_eras.era_id'],
];

/** The scope joins, then the credited team era and its team. */
function teamJoins(attributedTeamEraColumn: string): string[][] {
  return [
    ...PLAYER_SCOPE_JOINS,
    ['attributed_team_eras.id', attributedTeamEraColumn],
    ['teams.id', 'attributed_team_eras.team_id'],
  ];
}

/** The team joins plus the coach of the credited team. */
function coachJoins(attributedTeamEraColumn: string): string[][] {
  return [
    ...teamJoins(attributedTeamEraColumn),
    ['coaches.id', 'teams.coach_id'],
  ];
}

const TEAM = {
  keys: ['teamId', 'name', 'count'],
  groupBy: ['teams.id', 'teams.name'] as [string, string],
};
const COACH = {
  keys: ['coachId', 'name', 'count'],
  groupBy: ['coaches.id', 'coaches.name'] as [string, string],
};
const PLAYER = {
  keys: ['playerId', 'name', 'count'],
  groupBy: ['players.id', 'players.name'] as [string, string],
  joins: PLAYER_SCOPE_JOINS,
};

const cases: Case[] = [
  {
    method: 'sumBountiesPostedByTeam',
    ...TEAM,
    joins: teamJoins('bounties.paying_team_era_id'),
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesPlacedByTeam',
    ...TEAM,
    joins: teamJoins('players.team_era_id'),
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesClaimedByTeam',
    ...TEAM,
    joins: teamJoins('bounties.claiming_team_era_id'),
    outcomes: ['claimed'],
  },
  {
    method: 'sumBountiesEscapedByTeam',
    ...TEAM,
    joins: teamJoins('players.team_era_id'),
    outcomes: ESCAPED,
  },
  {
    method: 'sumBountiesPostedByCoach',
    ...COACH,
    joins: coachJoins('bounties.paying_team_era_id'),
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesPlacedByCoach',
    ...COACH,
    joins: coachJoins('players.team_era_id'),
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesClaimedByCoach',
    ...COACH,
    joins: coachJoins('bounties.claiming_team_era_id'),
    outcomes: ['claimed'],
  },
  {
    method: 'sumBountiesEscapedByCoach',
    ...COACH,
    joins: coachJoins('players.team_era_id'),
    outcomes: ESCAPED,
  },
  {
    method: 'sumBountiesPlacedByPlayer',
    ...PLAYER,
    outcomes: NOT_REMOVED,
  },
  {
    method: 'sumBountiesEscapedByPlayer',
    ...PLAYER,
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
  ({ method, keys, groupBy, joins, outcomes }) => {
    it('returns the rows the query resolves to, limited to the fetch limit', async () => {
      const idKey = defined(keys[0]);
      const rows = [
        { [idKey]: 1, name: 'First', count: 150000 },
        { [idKey]: 2, name: 'Second', count: 50000 },
      ];
      const { service, db, chains } = await build(rows);
      await expect(run(service, method, FACT_SCOPE_ALL_TIME)).resolves.toEqual(
        rows,
      );
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(keys);
      expect(chains[0]?.limit).toHaveBeenCalledWith(21);
    });

    it('totals the gold of the bounties rather than counting them', async () => {
      const { service, db } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      const selection = firstCallArg(db.select) as { count: unknown };
      expect(extractJoinColumns(selection.count)).toEqual(['bounties.amount']);
      expect(sqlText(selection.count)).toContain('coalesce(sum(');
      expect(sqlText(selection.count)).toContain('::int');
    });

    it('scopes through the player and credits each bounty through the right team era', async () => {
      const { service, chains } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      const joinColumns = defined(chains[0]).innerJoin.mock.calls.map(
        (call: unknown[]) => extractJoinColumns(call[1]),
      );
      expect(joinColumns).toEqual(joins);
    });

    it('groups by the ranked entity', async () => {
      const { service, chains } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      const query = defined(chains[0]);
      expect(extractJoinColumns(firstCallArg(query.groupBy, 0, 0))).toEqual([
        groupBy[0],
      ]);
      expect(extractJoinColumns(firstCallArg(query.groupBy, 0, 1))).toEqual([
        groupBy[1],
      ]);
    });

    it('ranks by the gold total, breaking ties by name and then id', async () => {
      const { service, chains } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      const query = defined(chains[0]);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
      const [total, byName, byId] = defined(
        query.orderBy.mock.calls[0],
      ) as unknown[];
      expect(sqlText(total)).toContain('coalesce(sum(');
      expect(sqlText(total)).toContain(' desc');
      expect(extractJoinColumns(byName)).toEqual([groupBy[1]]);
      expect(sqlText(byName)).toContain(' asc');
      expect(extractJoinColumns(byId)).toEqual([groupBy[0]]);
      expect(sqlText(byId)).toContain(' asc');
    });

    it('counts only the outcomes this total covers when unscoped', async () => {
      const { service, chains } = await build([]);
      await run(service, method, FACT_SCOPE_ALL_TIME);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(outcomes);
    });

    it('filters by league when a leagueId is given', async () => {
      const { service, chains } = await build([]);
      await run(service, method, { leagueId: 9 });
      const where = firstCallArg(defined(chains[0]).where);
      expect(extractAllFilterValues(where)).toEqual([...outcomes, 9]);
      expect(extractJoinColumns(where)).toEqual([
        'bounties.outcome',
        'eras.league_id',
      ]);
    });

    it('filters by era when an eraId is given', async () => {
      const { service, chains } = await build([]);
      await run(service, method, { eraId: 20 });
      const where = firstCallArg(defined(chains[0]).where);
      expect(extractAllFilterValues(where)).toEqual([...outcomes, 20]);
      expect(extractJoinColumns(where)).toEqual([
        'bounties.outcome',
        'team_eras.era_id',
      ]);
    });

    it('ignores a competition and a match category, which bounties have no dimension for', async () => {
      const { service, chains } = await build([]);
      await run(service, method, { competitionId: 30, category: 'cup_final' });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(outcomes);
    });
  },
);

import { DB } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  is,
  mockDb,
  SQL,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { describe, expect, it } from 'vitest';

import { SppInMatchService } from './spp-in-match.service';

// MatchScopeFilterService is passed real: it is a pure, dependency-free
// condition builder (CLAUDE.md "pure decision service" carve-out), exactly as
// in the other scoped query specs.
async function makeService(db: MockDbResult): Promise<SppInMatchService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      SppInMatchService,
      MatchScopeFilterService,
      { provide: DB, useValue: db.db },
    ],
  }).compile();
  return moduleRef.get(SppInMatchService);
}

const griffRow = {
  playerId: 1,
  name: 'Griff Oberwald',
  teamId: 10,
  teamName: 'Reikland Reavers',
  opponents: [{ teamId: 11, teamName: 'Gouged Eye' }],
  count: 12,
  date: '2020-03-01',
  category: 'normal',
  competitionId: 30,
  competitionName: 'Season 1',
  eraName: 'Era 3',
};

function selectedOpponents(db: MockDbResult): string {
  const select = (db.db as unknown as { select: Mock }).select;
  const selection = firstCallArg(select) as Record<string, unknown>;
  return sqlText(selection.opponents);
}

function selectedDate(db: MockDbResult): string {
  const select = (db.db as unknown as { select: Mock }).select;
  const selection = firstCallArg(select) as Record<string, unknown>;
  return sqlText(selection.date);
}

describe('SppInMatchService.topPlayersBySppInMatch', () => {
  it('returns the grouped rows the query resolves to, capped to the limit', async () => {
    const rows = [griffRow, { ...griffRow, count: 9, date: '2020-03-08' }];
    const db = mockDb(rows);
    const service = await makeService(db);

    await expect(service.topPlayersBySppInMatch({}, 21)).resolves.toEqual(rows);
    expect(db.chains[0].limit).toHaveBeenCalledWith(21);
  });

  it('returns an empty list when nothing matches', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await expect(service.topPlayersBySppInMatch({}, 21)).resolves.toEqual([]);
  });

  it('applies no action-type restriction, only the star-player exclusion, when unscoped', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    expect(extractAllFilterValues(firstCallArg(db.chains[0].where))).toEqual([
      false,
    ]);
  });

  it.each([
    [{ leagueId: 9 }, 9],
    [{ eraId: 20 }, 20],
    [{ competitionId: 30 }, 30],
    [{ category: 'season_final' as const }, 'season_final'],
  ])('narrows to the scope %o', async (scope, value) => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch(scope, 21);

    expect(extractAllFilterValues(firstCallArg(db.chains[0].where))).toEqual([
      value,
      false,
    ]);
  });

  it('groups by player and match (plus the joined entities they determine)', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    expect(db.chains[0].groupBy).toHaveBeenCalledTimes(1);
    const groupColumns = db.chains[0].groupBy.mock.calls[0].map(
      (column: unknown) => extractJoinColumns(column)[0],
    );
    expect(groupColumns).toEqual([
      'players.id',
      'matches.id',
      'teams.id',
      'competitions.id',
      'competition_eras.id',
    ]);
  });

  it('drops player-match groups whose SPP sum is zero via HAVING', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    expect(db.chains[0].having).toHaveBeenCalledTimes(1);
    // ne(sqlExpr, 0) inlines the literal 0 as a raw chunk, not a Param.
    const condition = firstCallArg(db.chains[0].having);
    expect(is(condition, SQL)).toBe(true);
    expect((condition as SQL).queryChunks).toContainEqual(0);
  });

  it('orders by the summed SPP, most first', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    const orderBy = sqlText(firstCallArg(db.chains[0].orderBy));
    expect(orderBy).toContain('coalesce(sum(');
    expect(orderBy).toContain(' desc');
  });

  it('joins the acting side, its match, competition, era and team, with no join to the opposing sides', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    const joins = db.chains[0].innerJoin.mock.calls.map((call: unknown[]) =>
      extractJoinColumns(call[1]),
    );
    expect(joins).toEqual([
      ['players.id', 'match_events.acting_player_id'],
      ['positions.id', 'players.position_id'],
      ['match_teams.id', 'match_events.acting_match_team_id'],
      ['matches.id', 'match_teams.match_id'],
      ['competitions.id', 'matches.competition_id'],
      ['competition_eras.id', 'competitions.era_id'],
      ['team_eras.id', 'match_teams.team_era_id'],
      ['eras.id', 'team_eras.era_id'],
      ['teams.id', 'team_eras.team_id'],
    ]);
  });

  it('lists every opposing side, ordered, from a subquery rather than a join, so the SPP sum is not repeated per opponent', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    const opponents = selectedOpponents(db);
    expect(opponents).toContain('json_agg(');
    expect(opponents).toContain(' order by ');
    expect(opponents).toContain(' opponent_match_teams');
    expect(db.chains[0].innerJoin).toHaveBeenCalledTimes(9);
  });

  it('reports the match date as the UTC calendar day of the played-at timestamp', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    expect(selectedDate(db)).toBe("( at time zone 'UTC')::date");
  });

  it('leaves out matches with no opposing side', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppInMatch({}, 21);

    expect(sqlText(firstCallArg(db.chains[0].where))).toContain('exists (');
  });
});

const reaversRow = {
  teamId: 10,
  teamName: 'Reikland Reavers',
  opponents: [{ teamId: 11, teamName: 'Gouged Eye' }],
  count: 15,
  date: '2020-03-01',
  category: 'normal',
  competitionId: 30,
  competitionName: 'Season 1',
  eraName: 'Era 3',
};

describe('SppInMatchService.topTeamsBySppInMatch', () => {
  it('returns the grouped rows the query resolves to, capped to the limit', async () => {
    const rows = [reaversRow, { ...reaversRow, count: 9, date: '2020-03-08' }];
    const db = mockDb(rows);
    const service = await makeService(db);

    await expect(service.topTeamsBySppInMatch({}, 21)).resolves.toEqual(rows);
    expect(db.chains[0].limit).toHaveBeenCalledWith(21);
  });

  it('returns an empty list when nothing matches', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await expect(service.topTeamsBySppInMatch({}, 21)).resolves.toEqual([]);
  });

  it('applies only the star-player exclusion when unscoped', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    expect(extractAllFilterValues(firstCallArg(db.chains[0].where))).toEqual([
      false,
    ]);
  });

  it.each([
    [{ leagueId: 9 }, 9],
    [{ eraId: 20 }, 20],
    [{ competitionId: 30 }, 30],
    [{ category: 'season_final' as const }, 'season_final'],
  ])('narrows to the scope %o', async (scope, value) => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch(scope, 21);

    expect(extractAllFilterValues(firstCallArg(db.chains[0].where))).toEqual([
      value,
      false,
    ]);
  });

  it('groups by team and match (plus the joined entities they determine), not by player', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    expect(db.chains[0].groupBy).toHaveBeenCalledTimes(1);
    const groupColumns = db.chains[0].groupBy.mock.calls[0].map(
      (column: unknown) => extractJoinColumns(column)[0],
    );
    expect(groupColumns).toEqual([
      'teams.id',
      'matches.id',
      'competitions.id',
      'competition_eras.id',
    ]);
  });

  it('drops team-match groups whose SPP sum is zero via HAVING', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    expect(db.chains[0].having).toHaveBeenCalledTimes(1);
    // ne(sqlExpr, 0) inlines the literal 0 as a raw chunk, not a Param.
    const condition = firstCallArg(db.chains[0].having);
    expect(is(condition, SQL)).toBe(true);
    expect((condition as SQL).queryChunks).toContainEqual(0);
  });

  it('orders by the summed SPP, most first', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    const orderBy = sqlText(firstCallArg(db.chains[0].orderBy));
    expect(orderBy).toContain('coalesce(sum(');
    expect(orderBy).toContain(' desc');
  });

  it('joins the same acting-side tables as the player query', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    const joins = db.chains[0].innerJoin.mock.calls.map((call: unknown[]) =>
      extractJoinColumns(call[1]),
    );
    expect(joins).toEqual([
      ['players.id', 'match_events.acting_player_id'],
      ['positions.id', 'players.position_id'],
      ['match_teams.id', 'match_events.acting_match_team_id'],
      ['matches.id', 'match_teams.match_id'],
      ['competitions.id', 'matches.competition_id'],
      ['competition_eras.id', 'competitions.era_id'],
      ['team_eras.id', 'match_teams.team_era_id'],
      ['eras.id', 'team_eras.era_id'],
      ['teams.id', 'team_eras.team_id'],
    ]);
  });

  it('lists every opposing side, ordered, from a subquery rather than a join, so the SPP sum is not repeated per opponent', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    const opponents = selectedOpponents(db);
    expect(opponents).toContain('json_agg(');
    expect(opponents).toContain(' order by ');
    expect(opponents).toContain(' opponent_match_teams');
    expect(db.chains[0].innerJoin).toHaveBeenCalledTimes(9);
  });

  it('reports the match date as the UTC calendar day of the played-at timestamp', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    expect(selectedDate(db)).toBe("( at time zone 'UTC')::date");
  });

  it('leaves out matches with no opposing side', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topTeamsBySppInMatch({}, 21);

    expect(sqlText(firstCallArg(db.chains[0].where))).toContain('exists (');
  });
});

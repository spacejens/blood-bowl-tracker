import { DB, isPlayed, matches } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  is,
  mockDb,
  SQL,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { SppToplistService } from './spp-toplist.service';

async function makeService(db: MockDbResult): Promise<SppToplistService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      SppToplistService,
      MatchScopeFilterService,
      { provide: DB, useValue: db.db },
    ],
  }).compile();
  return moduleRef.get(SppToplistService);
}

describe('SppToplistService.topPlayersBySppSum', () => {
  it('returns the grouped rows the query resolves to, capped to the limit', async () => {
    const rows = [
      { playerId: 1, name: 'Griff Oberwald', count: 42 },
      { playerId: 2, name: 'Morg n Thorg', count: 17 },
    ];
    const db = mockDb(rows);
    const service = await makeService(db);

    await expect(
      service.topPlayersBySppSum({ competitionId: 30 }, 21),
    ).resolves.toEqual(rows);
    const query = defined(db.chains[0]);
    expect(query.limit).toHaveBeenCalledWith(21);
    expect(query.groupBy).toHaveBeenCalledTimes(1);
  });

  it('counts only played matches', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppSum({ competitionId: 30 }, 21);

    expect(
      containsCondition(
        firstCallArg(defined(db.chains[0]).where),
        isPlayed(matches),
      ),
    ).toBe(true);
  });

  it('filters by competition and applies no action-type restriction', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppSum({ competitionId: 30 }, 21);

    // Only the competition id: SPP-earning events are not one fixed type set,
    // so unlike every count* query there is no inArray(actionType, ...) here.
    expect(
      extractAllFilterValues(firstCallArg(defined(db.chains[0]).where)),
    ).toEqual([30, false]);
  });

  it('filters by match category', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppSum({ category: 'season_final' }, 21);

    expect(
      extractAllFilterValues(firstCallArg(defined(db.chains[0]).where)),
    ).toEqual(['season_final', false]);
  });

  it('excludes players whose scoped sum is zero via HAVING', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppSum({ competitionId: 30 }, 21);

    const query = defined(db.chains[0]);
    expect(query.having).toHaveBeenCalledTimes(1);
    // ne(sqlExpr, 0) inlines the literal 0 as a raw SQL chunk rather than a
    // Param (drizzle only parameterizes comparisons against a Column), so
    // extractAllFilterValues (which only recognizes Param) can't see it —
    // walk the condition's own queryChunks for the raw literal instead.
    const condition = firstCallArg(query.having);
    expect(is(condition, SQL)).toBe(true);
    expect((condition as SQL).queryChunks).toContainEqual(0);
  });

  it('orders by the summed SPP, most first', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppSum({ competitionId: 30 }, 21);

    const query = defined(db.chains[0]);
    expect(query.orderBy).toHaveBeenCalledTimes(1);
    const orderBy = sqlText(firstCallArg(query.orderBy));
    expect(orderBy).toContain('coalesce(sum(');
    expect(orderBy).toContain(' desc');
  });

  it('joins the acting side of the event through to matches and eras', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppSum({ competitionId: 30 }, 21);

    const query = defined(db.chains[0]);
    expect(query.innerJoin).toHaveBeenCalledTimes(6);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
      'players.id',
      'match_events.acting_player_id',
    ]);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
      'match_teams.id',
      'match_events.acting_match_team_id',
    ]);
  });

  it('excludes star players from the scoped ranking', async () => {
    const db = mockDb([]);
    const service = await makeService(db);

    await service.topPlayersBySppSum({ competitionId: 30 }, 21);

    const query = defined(db.chains[0]);
    expect(query.innerJoin).toHaveBeenCalledTimes(6);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 5, 1))).toEqual([
      'positions.id',
      'players.position_id',
    ]);
    expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
      30,
      false,
    ]);
  });
});

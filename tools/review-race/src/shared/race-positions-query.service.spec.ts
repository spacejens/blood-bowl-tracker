import { DB } from '@blood-bowl-tracker/db';
import type { MockDbResult, SQL } from '@blood-bowl-tracker/db/test-helpers';
import { mockDb, PgDialect } from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { RacePositionsQueryService } from './race-positions-query.service';

async function makeService(
  dbResult: MockDbResult,
): Promise<RacePositionsQueryService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      RacePositionsQueryService,
      { provide: DB, useValue: dbResult.db },
    ],
  }).compile();
  return moduleRef.get(RacePositionsQueryService);
}

describe('RacePositionsQueryService', () => {
  it("returns the race's eras", async () => {
    const rows = [
      {
        eraId: 1,
        eraName: 'First era',
        startDate: '2010-01-01',
        endDate: null,
      },
    ];
    const service = await makeService(mockDb(rows));

    expect(await service.erasFor(7)).toEqual(rows);
  });

  it('binds the race id into the era query', async () => {
    const dbResult = mockDb([]);
    const service = await makeService(dbResult);

    await service.erasFor(7);

    const condition = defined(
      dbResult.chains[0]?.where.mock.calls[0],
    )[0] as SQL;
    const { params } = new PgDialect().sqlToQuery(condition);
    expect(params).toEqual([7]);
  });

  it("returns the race's positions per era", async () => {
    const rows = [
      {
        positionId: 11,
        positionName: 'Dwarf Blitzer',
        eraId: 1,
        eraName: 'First era',
      },
    ];
    const service = await makeService(mockDb(rows));

    expect(await service.positionsFor(7)).toEqual(rows);
  });

  it('excludes star players from the positions query', async () => {
    const dbResult = mockDb([]);
    const service = await makeService(dbResult);

    await service.positionsFor(7);

    const condition = defined(
      dbResult.chains[0]?.where.mock.calls[0],
    )[0] as SQL;
    const { sql: renderedSql, params } = new PgDialect().sqlToQuery(condition);
    const rendered = renderedSql.toLowerCase();
    expect(rendered).toContain('is_star_player');
    expect(rendered).toContain('race_id');
    expect(params).toEqual([7, false]);
  });

  it("returns the distinct rules sets the race's eras map to", async () => {
    const rows = [
      {
        rulesSetId: 2,
        rulesSetName: 'CRP',
        moveFormat: 'bare',
        strengthFormat: 'bare',
        agilityFormat: 'bare',
        passingFormat: 'absent',
        armourFormat: 'bare',
      },
    ];
    const service = await makeService(mockDb(rows));

    expect(await service.rulesSetsFor(7)).toEqual(rows);
  });

  it("groups the race's era ids by the rules set they map to", async () => {
    const service = await makeService(
      mockDb([
        { eraId: 10, rulesSetId: 100 },
        { eraId: 20, rulesSetId: 100 },
        { eraId: 20, rulesSetId: 200 },
      ]),
    );

    expect(await service.rulesSetEraIds(7)).toEqual(
      new Map([
        [100, new Set([10, 20])],
        [200, new Set([20])],
      ]),
    );
  });

  it('binds the race id into the rules-set era query', async () => {
    const dbResult = mockDb([]);
    const service = await makeService(dbResult);

    await service.rulesSetEraIds(7);

    const condition = defined(
      dbResult.chains[0]?.where.mock.calls[0],
    )[0] as SQL;
    const { params } = new PgDialect().sqlToQuery(condition);
    expect(params).toEqual([7]);
  });

  it('groups era ids by position, including a position spanning two eras', async () => {
    const service = await makeService(mockDb([]));

    expect(
      service.positionEraIds([
        {
          positionId: 1,
          positionName: 'Zombie',
          eraId: 10,
          eraName: 'Third Era',
        },
        {
          positionId: 1,
          positionName: 'Zombie',
          eraId: 20,
          eraName: 'Fourth Era',
        },
        {
          positionId: 2,
          positionName: 'Skeleton',
          eraId: 20,
          eraName: 'Fourth Era',
        },
      ]),
    ).toEqual(
      new Map([
        [1, new Set([10, 20])],
        [2, new Set([20])],
      ]),
    );
  });
});

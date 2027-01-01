import { DB, isPlayed, matches } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { CoachTeamSummariesService } from './coach-team-summaries.service';

describe('CoachTeamSummariesService', () => {
  async function build(
    rows: unknown[],
  ): Promise<MockDbResult & { service: CoachTeamSummariesService }> {
    const mocked = mockDb(rows);
    const moduleRef = await Test.createTestingModule({
      providers: [
        CoachTeamSummariesService,
        { provide: DB, useValue: mocked.db },
      ],
    }).compile();
    return { ...mocked, service: moduleRef.get(CoachTeamSummariesService) };
  }

  it('maps each row by coach id, without a span when nothing is played', async () => {
    const { service } = await build([
      {
        coachId: 1,
        latestTeamName: 'Reavers',
        teamCount: 4,
        start: '2019-05-01',
        end: '2026-02-03',
      },
      {
        coachId: 2,
        latestTeamName: 'Hoppers',
        teamCount: 1,
        start: null,
        end: null,
      },
    ]);

    expect(await service.getTeamSummariesByIds([1, 2])).toEqual(
      new Map([
        [
          1,
          {
            latestTeamName: 'Reavers',
            teamCount: 4,
            played: { start: '2019-05-01', end: '2026-02-03' },
          },
        ],
        [2, { latestTeamName: 'Hoppers', teamCount: 1, played: undefined }],
      ]),
    );
  });

  it('reads the requested coaches in one query, joining only played matches', async () => {
    const { db, chains, service } = await build([]);

    await service.getTeamSummariesByIds([4, 7]);

    expect(db.select).toHaveBeenCalledTimes(1);
    const query = defined(chains[0]);
    expect(extractFilterValues(firstCallArg(query.where))).toEqual([4, 7]);
    expect(
      containsCondition(firstCallArg(query.leftJoin, 2, 1), isPlayed(matches)),
    ).toBe(true);
  });

  it('returns an empty map without querying when no ids are given', async () => {
    const { db, service } = await build([]);

    expect(await service.getTeamSummariesByIds([])).toEqual(new Map());
    expect(db.select).not.toHaveBeenCalled();
  });
});

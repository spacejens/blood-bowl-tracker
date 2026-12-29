import {
  asc,
  competitionNominations,
  DB,
  eq,
  isNull,
} from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { LeaderNominationRecordsService } from './leader-nomination-records.service';

async function makeService(...rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const moduleRef = await Test.createTestingModule({
    providers: [
      LeaderNominationRecordsService,
      { provide: DB, useValue: mocked.db },
    ],
  }).compile();
  return {
    ...mocked,
    service: moduleRef.get(LeaderNominationRecordsService),
  };
}

const at = new Date('2026-12-29T12:00:00Z');
const leader = {
  playerId: 7,
  reason: 'Season leader: most SPP (42).',
  nominatorDiscordUserId: '999',
};
const inGrace = eq(competitionNominations.stage, 'grace');
const unmarked = isNull(competitionNominations.leadersNominatedAt);

describe('LeaderNominationRecordsService', () => {
  it('lists the competitions in grace that are not dealt with', async () => {
    const { service, chains } = await makeService([
      { competitionId: 5 },
      { competitionId: 6 },
    ]);

    await expect(service.due()).resolves.toEqual([5, 6]);
    const where = firstCallArg(defined(chains[0]).where);
    expect(containsCondition(where, inGrace)).toBe(true);
    expect(containsCondition(where, unmarked)).toBe(true);
    expect(defined(chains[0]).orderBy).toHaveBeenCalledWith(
      asc(competitionNominations.competitionId),
    );
  });

  it('stores all nominations and the mark in the transaction that holds the stage', async () => {
    const { service, chains, transaction } = await makeService(
      [{ id: 1 }],
      [{ id: 50 }, { id: 51 }],
    );

    await expect(
      service.store({
        competitionId: 5,
        leaders: [leader, { ...leader, playerId: 8 }],
        at,
      }),
    ).resolves.toEqual([50, 51]);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(chains).toHaveLength(3);
    const held = defined(chains[0]);
    const where = firstCallArg(held.where);
    expect(extractAllFilterValues(where)).toContain(5);
    expect(containsCondition(where, inGrace)).toBe(true);
    expect(containsCondition(where, unmarked)).toBe(true);
    expect(held.for).toHaveBeenCalledWith('update');
    const stored = {
      ...leader,
      competitionId: 5,
      matchId: null,
      byBot: true,
    };
    expect(defined(chains[1]).values).toHaveBeenCalledWith([
      stored,
      { ...stored, playerId: 8 },
    ]);
    const mark = defined(chains[2]);
    expect(mark.set).toHaveBeenCalledWith({ leadersNominatedAt: at });
    expect(extractAllFilterValues(firstCallArg(mark.where))).toEqual([5]);
  });

  it('only marks a competition without leaders', async () => {
    const { service, chains } = await makeService([{ id: 1 }]);

    await expect(
      service.store({ competitionId: 5, leaders: [], at }),
    ).resolves.toEqual([]);
    expect(chains).toHaveLength(2);
    expect(defined(chains[1]).set).toHaveBeenCalledWith({
      leadersNominatedAt: at,
    });
  });

  it('stores nothing for a competition already dealt with', async () => {
    const { service, chains } = await makeService([]);

    await expect(
      service.store({ competitionId: 5, leaders: [leader], at }),
    ).resolves.toEqual([]);
    expect(chains).toHaveLength(1);
  });
});

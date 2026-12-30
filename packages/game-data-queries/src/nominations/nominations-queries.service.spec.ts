import {
  competitionNominations,
  competitions,
  DB,
  eq,
  eras,
  isNull,
  isPlayed,
  matches,
  ne,
  nominations,
  takesNominationsNow,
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
import { mock } from 'vitest-mock-extended';

import { LikePatternService } from '../shared/like-pattern.service';
import { selectedKeys } from '../shared/select-assertions.test-helpers';
import { NominationsQueriesService } from './nominations-queries.service';

async function makeService(...rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const likePattern = mock<LikePatternService>();
  likePattern.escape.mockReturnValue('escaped');
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationsQueriesService,
      { provide: DB, useValue: mocked.db },
      { provide: LikePatternService, useValue: likePattern },
    ],
  }).compile();
  return {
    ...mocked,
    likePattern,
    service: moduleRef.get(NominationsQueriesService),
  };
}

const nomination = {
  id: 5,
  competitionId: 32,
  competitionName: 'Major Season 32',
  playerId: 7,
  playerName: 'Griff',
  matchId: null,
  matchName: null,
  matchPlayedAt: null,
  reason: 'Three touchdowns',
  nominatorDiscordUserId: '111',
  byBot: false,
};

describe('NominationsQueriesService', () => {
  it('finds a standing nomination, with only a played match', async () => {
    const { service, chains, db } = await makeService([nomination]);

    await expect(service.findById(5)).resolves.toEqual(nomination);
    expect(selectedKeys(db.select)).toContain('matchId');
    const query = defined(chains[0]);
    const where = firstCallArg(query.where);
    expect(extractAllFilterValues(where)).toEqual([5]);
    expect(containsCondition(where, isNull(nominations.removedAt))).toBe(true);
    expect(
      containsCondition(firstCallArg(query.leftJoin, 0, 1), isPlayed(matches)),
    ).toBe(true);
  });

  it('finds nothing for a missing or removed nomination', async () => {
    const { service } = await makeService([]);

    await expect(service.findById(5)).resolves.toBeUndefined();
  });

  it("lists a competition's standing nominations", async () => {
    const { service, chains } = await makeService([nomination]);

    await expect(service.listByCompetition(32)).resolves.toEqual([nomination]);
    const where = firstCallArg(defined(chains[0]).where);
    expect(extractAllFilterValues(where)).toEqual([32]);
    expect(containsCondition(where, isNull(nominations.removedAt))).toBe(true);
  });

  it('offers a nominator their own where nominations are taken', async () => {
    const { service, chains, likePattern } = await makeService([nomination]);

    await expect(
      service.searchRemovable({
        prefix: 'Gr',
        limit: 25,
        by: { discordUserId: '111', isAdmin: false },
      }),
    ).resolves.toEqual([nomination]);
    expect(likePattern.escape).toHaveBeenCalledWith('Gr');
    const query = defined(chains[0]);
    const where = firstCallArg(query.where);
    expect(extractAllFilterValues(where)).toContain('111');
    expect(
      containsCondition(where, takesNominationsNow(competitionNominations)),
    ).toBe(true);
    expect(query.limit).toHaveBeenCalledWith(25);
  });

  it("offers an admin everyone's until voting is over", async () => {
    const { service, chains } = await makeService([nomination]);

    await service.searchRemovable({
      prefix: '',
      limit: 25,
      by: { discordUserId: '222', isAdmin: true },
    });

    const where = firstCallArg(defined(chains[0]).where);
    expect(extractAllFilterValues(where)).not.toContain('222');
    expect(
      containsCondition(where, ne(competitionNominations.stage, 'awarded')),
    ).toBe(true);
    expect(
      containsCondition(where, ne(competitionNominations.stage, 'unawarded')),
    ).toBe(true);
    expect(extractAllFilterValues(where)).toEqual(
      expect.arrayContaining(['awarded', 'unawarded']),
    );
  });

  it('searches the competitions that have nominations', async () => {
    const rows = [
      {
        id: 32,
        name: 'Major Season 32',
        leagueName: 'The Major',
        startDate: '2026-09-01',
        endDate: null,
      },
    ];
    const { service, chains, likePattern } = await makeService(rows);

    await expect(service.searchCompetitions('Maj', 25)).resolves.toEqual(rows);
    expect(likePattern.escape).toHaveBeenCalledWith('Maj');
    expect(defined(chains[0]).limit).toHaveBeenCalledWith(25);
    expect(
      containsCondition(
        firstCallArg(defined(chains[1]).where),
        isNull(nominations.removedAt),
      ),
    ).toBe(true);
  });

  it('counts all standing nominations when given no scope', async () => {
    const counts = { byUsers: 8, byBot: 4 };
    const { service, chains } = await makeService([counts]);

    await expect(service.countByNominator()).resolves.toEqual(counts);
    expect(chains).toHaveLength(1);
    const where = firstCallArg(defined(chains[0]).where);
    expect(extractAllFilterValues(where)).toEqual([]);
    expect(containsCondition(where, isNull(nominations.removedAt))).toBe(true);
  });

  it.each([
    { scope: { leagueId: 9 }, condition: eq(eras.leagueId, 9) },
    { scope: { eraId: 5 }, condition: eq(competitions.eraId, 5) },
    {
      scope: { competitionId: 32 },
      condition: eq(nominations.competitionId, 32),
    },
  ])('counts only the nominations in $scope', async ({ scope, condition }) => {
    const { service, chains } = await makeService([{ byUsers: 0, byBot: 0 }]);

    await expect(service.countByNominator(scope)).resolves.toEqual({
      byUsers: 0,
      byBot: 0,
    });
    const where = firstCallArg(defined(chains[0]).where);
    expect(extractAllFilterValues(where)).toEqual(Object.values(scope));
    expect(containsCondition(where, condition)).toBe(true);
    expect(containsCondition(where, isNull(nominations.removedAt))).toBe(true);
  });
});

import {
  competitionNominations,
  DB,
  isPlayed,
  lte,
  matches,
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
import { NominationCandidatesService } from './nomination-candidates.service';

/** The eligibility rule builds three subqueries before the outer query runs. */
async function makeService(...rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const likePattern = mock<LikePatternService>();
  likePattern.escape.mockReturnValue('escaped');
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationCandidatesService,
      { provide: DB, useValue: mocked.db },
      { provide: LikePatternService, useValue: likePattern },
    ],
  }).compile();
  return {
    ...mocked,
    likePattern,
    service: moduleRef.get(NominationCandidatesService),
  };
}

const player = { id: 7, name: 'Griff' };

describe('NominationCandidatesService', () => {
  it('lists the competitions that take nominations now', async () => {
    const rows = [{ id: 32, name: 'Major Season 32' }];
    const { service, chains } = await makeService(rows);

    await expect(service.listOpenCompetitions()).resolves.toEqual(rows);
    expect(
      containsCondition(
        firstCallArg(defined(chains[0]).where),
        takesNominationsNow(competitionNominations),
      ),
    ).toBe(true);
  });

  it('searches eligible players by an escaped name prefix', async () => {
    const { service, chains, likePattern } = await makeService([player]);

    await expect(
      service.searchEligiblePlayers({
        competitionId: 32,
        prefix: 'Gr_',
        limit: 25,
      }),
    ).resolves.toEqual([player]);
    expect(likePattern.escape).toHaveBeenCalledWith('Gr_');
    expect(defined(chains[0]).limit).toHaveBeenCalledWith(25);
  });

  it('counts only events of played matches of the competition', async () => {
    const { service, chains } = await makeService([player]);

    await service.findEligiblePlayer(32, 7);

    for (const events of [chains[1], chains[2]]) {
      const where = firstCallArg(defined(events).where);
      expect(extractAllFilterValues(where)).toEqual([32]);
      expect(containsCondition(where, isPlayed(matches))).toBe(true);
    }
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[3]).where)),
    ).toEqual([32]);
  });

  it('finds an eligible player, and none for anyone else', async () => {
    const eligible = await makeService([player]);
    await expect(eligible.service.findEligiblePlayer(32, 7)).resolves.toEqual(
      player,
    );

    const other = await makeService([]);
    await expect(
      other.service.findEligiblePlayer(32, 7),
    ).resolves.toBeUndefined();
  });

  it("returns the player's matches with the teams of each", async () => {
    const later = {
      id: 45,
      name: 'Round 2',
      playedAt: new Date('2026-12-08T18:00:00Z'),
    };
    const earlier = {
      id: 44,
      name: 'Round 1',
      playedAt: new Date('2026-12-01T18:00:00Z'),
    };
    const { service, chains } = await makeService(
      [],
      [later, earlier],
      [
        { matchId: 44, teamName: 'Reavers' },
        { matchId: 44, teamName: 'Gougers' },
      ],
    );

    await expect(service.findPlayerMatches(32, 7)).resolves.toEqual([
      { ...later, teamNames: [] },
      { ...earlier, teamNames: ['Reavers', 'Gougers'] },
    ]);
    expect(
      containsCondition(
        firstCallArg(defined(chains[1]).where),
        isPlayed(matches),
      ),
    ).toBe(true);
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[1]).where)),
    ).toEqual([32, 7]);
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[2]).where)),
    ).toEqual([45, 44]);
  });

  it('looks up no teams when the player has no matches', async () => {
    const { service, chains } = await makeService([], []);

    await expect(service.findPlayerMatches(32, 7)).resolves.toEqual([]);
    expect(chains).toHaveLength(2);
  });

  it("looks for the player's death among played matches", async () => {
    const { service, chains } = await makeService([], []);

    await service.findPlayerMatches(32, 7);

    const where = firstCallArg(defined(chains[0]).where);
    expect(extractAllFilterValues(where)).toEqual([7, 'death']);
    expect(containsCondition(where, isPlayed(matches))).toBe(true);
  });

  it('offers no match played after the one the player died in', async () => {
    const diedAt = new Date('2026-12-01T18:00:00Z');
    const { service, chains } = await makeService([{ playedAt: diedAt }], []);

    await service.findPlayerMatches(32, 7);

    expect(
      containsCondition(
        firstCallArg(defined(chains[1]).where),
        lte(matches.playedAt, diedAt),
      ),
    ).toBe(true);
  });
});

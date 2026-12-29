import { DB, inArray, isNull, nominations } from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { NominationVoteTallyService } from './nomination-vote-tally.service';

const griff = { playerId: 7, playerName: 'Griff' };
const zara = { playerId: 8, playerName: 'Zara' };

async function makeService(...rows: QueryOutcome[]) {
  const mocked = mockDb(...rows);
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationVoteTallyService,
      { provide: DB, useValue: mocked.db },
    ],
  }).compile();
  return { ...mocked, service: moduleRef.get(NominationVoteTallyService) };
}

describe('NominationVoteTallyService', () => {
  it('takes every player with a standing nomination as a candidate', async () => {
    const { service, chains } = await makeService([griff, zara]);

    await expect(service.candidates(32, 'voting')).resolves.toEqual([
      griff,
      zara,
    ]);
    expect(
      containsCondition(
        firstCallArg(defined(chains[0]).where),
        isNull(nominations.removedAt),
      ),
    ).toBe(true);
  });

  it('narrows a re-vote to the players who tied', async () => {
    const { service, chains } = await makeService(
      [{ playerIds: [7, 9] }],
      [griff],
    );

    await expect(service.candidates(32, 'revote')).resolves.toEqual([griff]);
    expect(
      containsCondition(
        firstCallArg(defined(chains[1]).where),
        inArray(nominations.playerId, [7, 9]),
      ),
    ).toBe(true);
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[1]).where)),
    ).toEqual(expect.arrayContaining([32, 7, 9]));
  });

  it.each([[[{ playerIds: null }]], [[]]])(
    'has no candidates for a re-vote never held: %j',
    async (rows) => {
      const { service, chains } = await makeService(rows);

      await expect(service.candidates(32, 'revote')).resolves.toEqual([]);
      expect(chains).toHaveLength(1);
    },
  );

  it('counts votes for current candidates only', async () => {
    const { service } = await makeService(
      [griff, zara],
      [
        { playerId: 7, votes: 2 },
        { playerId: 99, votes: 5 },
      ],
    );

    await expect(service.tally(32, 'voting')).resolves.toEqual([
      { ...griff, votes: 2 },
      { ...zara, votes: 0 },
    ]);
  });

  it('counts the votes of this competition and round', async () => {
    const { service, chains } = await makeService([griff], []);

    await service.tally(32, 'voting');

    const condition = firstCallArg(defined(chains[1]).where);
    expect(extractJoinColumns(condition)).toEqual([
      'nomination_votes.competition_id',
      'nomination_votes.round',
    ]);
    expect(extractAllFilterValues(condition)).toEqual([32, 'voting']);
  });

  it.each([
    ['one leader', [2, 1], ['Griff']],
    ['a tie', [2, 2], ['Griff', 'Zara']],
    ['no votes at all', [0, 0], ['Griff', 'Zara']],
  ])('finds the leaders with %s', async (_name, [a, b], names) => {
    const { service } = await makeService();

    expect(
      service
        .leaders([
          { ...griff, votes: defined(a) },
          { ...zara, votes: defined(b) },
        ])
        .map((leader) => leader.playerName),
    ).toEqual(names);
  });

  it('has no leaders without candidates', async () => {
    const { service } = await makeService();

    expect(service.leaders([])).toEqual([]);
  });
});

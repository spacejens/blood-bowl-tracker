import { DB } from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { NominationVoteTallyService } from './nomination-vote-tally.service';
import { NominationVotesService } from './nomination-votes.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const LATER = new Date('2026-12-29T12:00:00Z');
const running = { stage: 'voting', votingEndsAt: LATER, revoteEndsAt: null };
const round = { competitionId: 32, round: 'voting' } as const;
const vote = { ...round, playerId: 7, voterDiscordUserId: '111' };

async function makeService(...rows: QueryOutcome[]) {
  const mocked = mockDb(...rows);
  const tally = mock<NominationVoteTallyService>();
  tally.candidates.mockResolvedValue([{ playerId: 7, playerName: 'Griff' }]);
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationVotesService,
      { provide: DB, useValue: mocked.db },
      { provide: NominationVoteTallyService, useValue: tally },
    ],
  }).compile();
  return { ...mocked, tally, service: moduleRef.get(NominationVotesService) };
}

describe('NominationVotesService', () => {
  describe('roundState', () => {
    it.each([
      ['a running round', [running], { state: 'running', endsAt: LATER }],
      [
        'one whose ballot is not posted',
        [{ ...running, votingEndsAt: null }],
        { state: 'not_started' },
      ],
      [
        'one at its deadline',
        [{ ...running, votingEndsAt: NOW }],
        { state: 'closed' },
      ],
      [
        'the first round during a re-vote',
        [{ ...running, stage: 'revote', revoteEndsAt: LATER }],
        { state: 'closed' },
      ],
      ['an unknown competition', [], { state: 'closed' }],
    ])('describes %s', async (_name, rows, state) => {
      const { service } = await makeService(rows);

      await expect(service.roundState(round, NOW)).resolves.toEqual(state);
    });

    it('reads the re-vote by its own deadline', async () => {
      const { service } = await makeService([
        { stage: 'revote', votingEndsAt: NOW, revoteEndsAt: LATER },
      ]);

      await expect(
        service.roundState({ competitionId: 32, round: 'revote' }, NOW),
      ).resolves.toEqual({ state: 'running', endsAt: LATER });
    });
  });

  it.each([
    [[{ id: 1, playerId: 7 }], 7],
    [[], undefined],
  ])('reads the current vote from %j', async (rows, playerId) => {
    const { service } = await makeService(rows);

    await expect(service.currentVote(round, '111')).resolves.toBe(playerId);
  });

  describe('cast', () => {
    it('stores a first vote while holding the stage', async () => {
      const { service, chains, transaction } = await makeService([running], []);

      await expect(service.cast(vote, NOW)).resolves.toEqual({
        outcome: 'recorded',
        playerName: 'Griff',
        endsAt: LATER,
      });
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(chains[0]?.for).toHaveBeenCalledWith('update');
      expect(chains[2]?.values).toHaveBeenCalledWith(vote);
    });

    it('looks up the earlier vote of this voter in this round', async () => {
      const { service, chains } = await makeService([running], []);

      await service.cast(vote, NOW);

      const condition = firstCallArg(defined(chains[1]).where);
      expect(extractJoinColumns(condition)).toEqual([
        'nomination_votes.competition_id',
        'nomination_votes.round',
        'nomination_votes.voter_discord_user_id',
      ]);
      expect(extractAllFilterValues(condition)).toEqual([32, 'voting', '111']);
    });

    it('reads the candidates within the transaction', async () => {
      const { service, tally, transaction } = await makeService();
      const tx = mockDb([running], []);
      transaction.mockImplementation((callback: (handle: unknown) => unknown) =>
        callback(tx.db),
      );

      await service.cast(vote, NOW);

      expect(tally.candidates).toHaveBeenCalledWith(32, 'voting', tx.db);
    });

    it('changes an earlier vote', async () => {
      const { service, chains } = await makeService(
        [running],
        [{ id: 5, playerId: 8 }],
      );

      await service.cast(vote, NOW);

      expect(chains[2]?.set).toHaveBeenCalledWith({ playerId: 7 });
    });

    it('writes nothing when the vote is the same', async () => {
      const { service, chains } = await makeService(
        [running],
        [{ id: 5, playerId: 7 }],
      );

      await expect(service.cast(vote, NOW)).resolves.toMatchObject({
        outcome: 'recorded',
      });
      expect(chains).toHaveLength(2);
    });

    it.each([
      ['not_started', [{ ...running, votingEndsAt: null }]],
      ['closed', [{ ...running, votingEndsAt: NOW }]],
    ])('answers %s without storing', async (outcome, rows) => {
      const { service, chains } = await makeService(rows);

      await expect(service.cast(vote, NOW)).resolves.toEqual({ outcome });
      expect(chains).toHaveLength(1);
    });

    it('refuses a player who is no candidate', async () => {
      const { service, tally, chains } = await makeService([running]);
      tally.candidates.mockResolvedValue([]);

      await expect(service.cast(vote, NOW)).resolves.toEqual({
        outcome: 'not_candidate',
      });
      expect(chains).toHaveLength(1);
    });
  });
});

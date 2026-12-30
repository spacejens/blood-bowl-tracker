import { DB } from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { TrophyAwardsService } from '../trophy-awards/trophy-awards.service';
import { NominatedTrophiesService } from './nominated-trophies.service';
import { NominationVoteClosingService } from './nomination-vote-closing.service';
import type { CandidateVotes } from './nomination-vote-tally.service';
import { NominationVoteTallyService } from './nomination-vote-tally.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const LATER = new Date('2026-12-28T12:00:01Z');
const voting = {
  id: 1,
  stage: 'voting',
  votingEndsAt: NOW,
  revoteEndsAt: null,
};
const revote = { ...voting, stage: 'revote', revoteEndsAt: NOW };
const competition = { name: 'Season 32', competitionGroupId: 2, leagueId: 3 };
const griff: CandidateVotes = { playerId: 7, playerName: 'Griff', votes: 2 };
const zara: CandidateVotes = { playerId: 8, playerName: 'Zara', votes: 1 };

async function makeService(
  stored: object | undefined,
  tallied: CandidateVotes[] = [],
  competitions: object[] = [competition],
) {
  const rows: QueryOutcome[] = [
    stored === undefined ? [] : [stored],
    competitions,
  ];
  const mocked = mockDb(...rows);
  const trophies = mock<NominatedTrophiesService>();
  trophies.acceptingIds.mockResolvedValue([4]);
  trophies.isAwarded.mockResolvedValue(false);
  const tally = mock<NominationVoteTallyService>();
  tally.tally.mockResolvedValue(tallied);
  const awards = mock<TrophyAwardsService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationVoteClosingService,
      { provide: DB, useValue: mocked.db },
      { provide: NominatedTrophiesService, useValue: trophies },
      { provide: NominationVoteTallyService, useValue: tally },
      { provide: TrophyAwardsService, useValue: awards },
    ],
  }).compile();
  return {
    ...mocked,
    trophies,
    tally,
    awards,
    service: moduleRef.get(NominationVoteClosingService),
  };
}

const awardTo = (playerId: number) => ({
  trophyId: 4,
  competitionId: 32,
  playerId,
});

describe('NominationVoteClosingService', () => {
  it('awards the one leader, in the transaction that ends voting', async () => {
    const { service, trophies, tally, awards, chains, transaction, db } =
      await makeService(voting, [griff, zara]);
    tally.leaders.mockReturnValue([griff]);

    await expect(service.close(32, NOW)).resolves.toEqual({
      outcome: 'awarded',
      competitionName: 'Season 32',
      playerNames: ['Griff'],
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(chains[0]?.for).toHaveBeenCalledWith('update');
    expect(trophies.acceptingIds).toHaveBeenCalledWith(
      { competitionGroupId: 2, leagueId: 3 },
      db,
    );
    expect(trophies.isAwarded).toHaveBeenCalledWith(32, [4], db);
    expect(tally.tally).toHaveBeenCalledWith(32, 'voting', db);
    expect(awards.awardNew.mock.calls).toEqual([[db, awardTo(7)]]);
    expect(chains[2]?.set).toHaveBeenCalledWith({ stage: 'awarded' });
  });

  it('awards every nominated trophy', async () => {
    const { service, tally, trophies, awards } = await makeService(voting, [
      griff,
    ]);
    trophies.acceptingIds.mockResolvedValue([4, 5]);
    tally.leaders.mockReturnValue([griff]);

    await service.close(32, NOW);

    expect(awards.awardNew.mock.calls.map(([, a]) => a.trophyId)).toEqual([
      4, 5,
    ]);
  });

  it('holds a re-vote between the players who tied', async () => {
    const tied = [griff, { ...zara, votes: 2 }];
    const { service, tally, awards, chains } = await makeService(voting, tied);
    tally.leaders.mockReturnValue(tied);

    await expect(service.close(32, NOW)).resolves.toEqual({
      outcome: 'revote',
      competitionName: 'Season 32',
      playerNames: ['Griff', 'Zara'],
    });
    expect(awards.awardNew).not.toHaveBeenCalled();
    expect(chains[2]?.set).toHaveBeenCalledWith({
      stage: 'revote',
      revoteCandidatePlayerIds: [7, 8],
    });
  });

  it.each([2, 0])(
    'awards everyone who tied in the re-vote, with %i votes each',
    async (votes) => {
      const tied = [
        { ...griff, votes },
        { ...zara, votes },
      ];
      const { service, tally, awards } = await makeService(revote, tied);
      tally.leaders.mockReturnValue(tied);

      await expect(service.close(32, NOW)).resolves.toMatchObject({
        outcome: 'awarded',
        playerNames: ['Griff', 'Zara'],
      });
      expect(tally.tally).toHaveBeenCalledWith(32, 'revote', expect.anything());
      expect(awards.awardNew.mock.calls.map(([, a]) => a)).toEqual([
        awardTo(7),
        awardTo(8),
      ]);
    },
  );

  it.each([
    {
      name: 'nobody voted',
      outcome: 'no_votes',
      stored: voting,
      tallied: [{ ...griff, votes: 0 }],
    },
    {
      name: 'no candidate is left',
      outcome: 'no_candidates',
      stored: voting,
      tallied: [],
    },
    {
      name: 'no candidate is left in the re-vote',
      outcome: 'no_candidates',
      stored: revote,
      tallied: [],
    },
    {
      name: 'no candidate was there when voting started',
      outcome: 'no_candidates',
      stored: { ...voting, votingEndsAt: null },
      tallied: [],
    },
  ])('awards nothing when $name', async ({ outcome, stored, tallied }) => {
    const { service, awards, chains } = await makeService(stored, tallied);

    await expect(service.close(32, NOW)).resolves.toEqual({
      outcome,
      competitionName: 'Season 32',
    });
    expect(awards.awardNew).not.toHaveBeenCalled();
    expect(chains[2]?.set).toHaveBeenCalledWith({ stage: 'unawarded' });
  });

  it.each([voting, { ...voting, votingEndsAt: null }, revote])(
    'adds no award to a trophy already awarded: %j',
    async (stored) => {
      const { service, trophies, awards, chains } = await makeService(stored, [
        griff,
      ]);
      trophies.isAwarded.mockResolvedValue(true);

      await expect(service.close(32, NOW)).resolves.toEqual({
        outcome: 'already_awarded',
        competitionName: 'Season 32',
      });
      expect(awards.awardNew).not.toHaveBeenCalled();
      expect(chains[2]?.set).toHaveBeenCalledWith({
        stage: 'awarded',
        resultAnnouncedAt: NOW,
      });
    },
  );

  it.each([
    ['one that still runs', { ...voting, votingEndsAt: LATER }],
    ['a re-vote that still runs', { ...revote, revoteEndsAt: LATER }],
    ['a competition in another stage', { ...voting, stage: 'awarded' }],
    ['an unknown competition', undefined],
  ])('leaves %s alone', async (_name, stored) => {
    const { service, chains } = await makeService(stored, [griff]);

    await expect(service.close(32, NOW)).resolves.toBeUndefined();
    expect(chains).toHaveLength(1);
  });

  it('leaves a round whose ballot is not posted yet alone', async () => {
    const { service, chains } = await makeService(
      { ...voting, votingEndsAt: null },
      [griff],
    );

    await expect(service.close(32, NOW)).resolves.toBeUndefined();
    expect(chains).toHaveLength(2);
  });

  it('fails rather than announcing a winner of no trophy', async () => {
    const { service, tally, trophies } = await makeService(voting, [griff]);
    trophies.acceptingIds.mockResolvedValue([]);
    tally.leaders.mockReturnValue([griff]);

    await expect(service.close(32, NOW)).rejects.toThrow(
      'no trophy that takes nominations',
    );
  });

  it('fails for a round of an unknown competition', async () => {
    const { service, chains } = await makeService(voting, [griff], []);

    await expect(service.close(32, NOW)).rejects.toThrow(
      'Competition 32 does not exist',
    );
    expect(chains).toHaveLength(2);
  });

  it('lists the rounds to look at', async () => {
    const { service, chains } = await makeService({ competitionId: 32 });

    await expect(service.dueCompetitionIds(NOW)).resolves.toEqual([32]);
    expect(chains[0]?.where).toHaveBeenCalledTimes(1);
  });
});

import {
  competitionNominations,
  DB,
  eq,
  inArray,
  isNotNull,
  isPlayed,
  lte,
  matches,
} from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import { containsCondition, mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { DecidingMatchesService } from './deciding-matches.service';
import { NominatedTrophiesService } from './nominated-trophies.service';
import { NominationStagesService } from './nomination-stages.service';

const competition = {
  name: 'Major Season 1',
  type: 'season',
  playoffPlaces: 4,
  competitionGroupId: 2,
  leagueId: 3,
  stage: null,
};
const onePlayed = [{ category: 'normal' }];
const bothDecidingPlayed = [
  { category: 'season_final' },
  { category: 'season_bronze' },
];
const onlyFinalPlayed = [{ category: 'season_final' }];

/** What an opening check reads, where it differs from a due competition's. */
interface OpeningFacts {
  competition?: readonly object[];
  trophyIds?: readonly number[];
  awarded?: boolean;
  matches?: readonly object[];
}

/** The query outcomes of one opening check, in issue order. */
const openingQueries = (facts: OpeningFacts = {}): QueryOutcome[] => [
  [...(facts.competition ?? [competition])],
  [...(facts.matches ?? onePlayed)],
];

function mockTrophies(facts: OpeningFacts = {}) {
  const trophies = mock<NominatedTrophiesService>();
  trophies.acceptingIds.mockResolvedValue([...(facts.trophyIds ?? [4])]);
  trophies.isAwarded.mockResolvedValue(facts.awarded ?? false);
  return trophies;
}

const violation = () =>
  Object.assign(new Error('dup'), {
    code: '23505',
    table_name: 'competition_nominations',
    constraint_name: 'competition_nominations_competition_id_unique',
  });

async function buildService(facts: OpeningFacts, rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationStagesService,
      DecidingMatchesService,
      { provide: NominatedTrophiesService, useValue: mockTrophies(facts) },
      { provide: DB, useValue: mocked.db },
    ],
  }).compile();
  return { ...mocked, service: moduleRef.get(NominationStagesService) };
}

const makeService = (...rowsPerQuery: QueryOutcome[]) =>
  buildService({}, rowsPerQuery);

const makeServiceWith = (
  facts: OpeningFacts,
  ...rowsPerQuery: QueryOutcome[]
) => buildService(facts, rowsPerQuery);

/** Each case that keeps a competition closed, with the refusal it gets. */
const refusals = [
  ['unknown competition', 'not_found', { competition: [] }],
  ['no accepting trophy', 'not_accepting', { trophyIds: [] }],
  [
    'existing stage',
    'already_opened',
    { competition: [{ ...competition, stage: 'open' }] },
  ],
  ['no matches played', 'no_played_match', { matches: [] }],
  ['award present', 'already_awarded', { awarded: true }],
] as const;

/** The queries issued by one refused check: an unknown competition issues one. */
const refusedQueries = (refusal: string, overrides: OpeningFacts) =>
  refusal === 'not_found'
    ? openingQueries(overrides).slice(0, 1)
    : openingQueries(overrides);

describe('NominationStagesService', () => {
  describe('openAfterImport', () => {
    it('opens a competition that is due', async () => {
      const queries = openingQueries();
      const { service, chains } = await makeService(...queries);

      await expect(service.openAfterImport(1)).resolves.toBe(true);
      expect(chains).toHaveLength(queries.length + 1);
      expect(chains.at(-1)?.values).toHaveBeenCalledWith({
        competitionId: 1,
        stage: 'open',
      });
    });

    it.each([
      ...refusals,
      [
        'deciding matches played',
        'decided',
        { matches: bothDecidingPlayed },
      ] as const,
      [
        'final of a two-place season played',
        'decided',
        {
          competition: [{ ...competition, playoffPlaces: 2 }],
          matches: onlyFinalPlayed,
        },
      ] as const,
    ])('stays closed: %s', async (_name, refusal, overrides) => {
      const queries = refusedQueries(refusal, overrides);
      const { service, chains } = await makeServiceWith(overrides, ...queries);

      await expect(service.openAfterImport(1)).resolves.toBe(false);
      expect(chains).toHaveLength(queries.length);
    });

    it('returns false when a concurrent call opened it first', async () => {
      const { service } = await makeService(...openingQueries(), violation());

      await expect(service.openAfterImport(1)).resolves.toBe(false);
    });

    it('rethrows any other insert error', async () => {
      const failure = new Error('connection lost');
      const { service } = await makeService(...openingQueries(), failure);

      await expect(service.openAfterImport(1)).rejects.toBe(failure);
    });

    it('reads only played matches', async () => {
      const { service, chains } = await makeService(...openingQueries());

      await service.openAfterImport(1);

      const where: unknown = defined(chains[1]).where.mock.calls[0]?.[0];
      expect(containsCondition(where, isPlayed(matches))).toBe(true);
    });
  });

  describe('openByHand', () => {
    it.each(refusals)('refuses: %s', async (_name, refusal, overrides) => {
      const queries = refusedQueries(refusal, overrides);
      const { service, chains } = await makeServiceWith(overrides, ...queries);

      await expect(service.openByHand(1)).resolves.toEqual({
        outcome: refusal,
      });
      expect(chains).toHaveLength(queries.length);
    });

    it('opens a season whose deciding matches are played', async () => {
      const { service, chains } = await makeService(
        ...openingQueries({ matches: bothDecidingPlayed }),
      );

      await expect(service.openByHand(1)).resolves.toEqual({
        outcome: 'opened',
        competitionName: 'Major Season 1',
      });
      expect(chains.at(-1)?.values).toHaveBeenCalledWith({
        competitionId: 1,
        stage: 'open',
      });
    });

    it('reports already opened when a concurrent call opened it first', async () => {
      const { service } = await makeService(...openingQueries(), violation());

      await expect(service.openByHand(1)).resolves.toEqual({
        outcome: 'already_opened',
      });
    });
  });

  const now = new Date('2026-12-28T12:00:00Z');

  describe('nextDeadline', () => {
    const at = (hour: number) => new Date(Date.UTC(2026, 11, 28, hour));
    const row = (
      stage: 'grace' | 'voting' | 'revote',
      ends: {
        graceEndsAt: Date;
        votingEndsAt?: Date;
        revoteEndsAt?: Date;
        leadersNominatedAt?: Date;
      },
    ) => ({
      stage,
      votingEndsAt: null,
      revoteEndsAt: null,
      leadersNominatedAt: null,
      ...ends,
    });

    it('returns the earliest deadline of a running stage', async () => {
      const { service, chains } = await makeService([
        row('grace', { graceEndsAt: at(16) }),
        row('voting', { graceEndsAt: at(13), votingEndsAt: at(15) }),
        row('revote', {
          graceEndsAt: at(13),
          votingEndsAt: at(13),
          revoteEndsAt: at(14),
        }),
      ]);

      await expect(service.nextDeadline(now)).resolves.toEqual(at(14));
      const where: unknown = defined(chains[0]).where.mock.calls[0]?.[0];
      expect(where).toEqual(
        inArray(competitionNominations.stage, ['grace', 'voting', 'revote']),
      );
    });

    it('leaves out deadlines already reached and rounds not started', async () => {
      const { service } = await makeService([
        row('voting', { graceEndsAt: at(10), votingEndsAt: now }),
        row('voting', { graceEndsAt: at(10) }),
      ]);

      await expect(service.nextDeadline(now)).resolves.toBeUndefined();
    });

    it('leaves out a grace period that waits for its leaders', async () => {
      const { service } = await makeService([
        row('grace', { graceEndsAt: now }),
      ]);

      await expect(service.nextDeadline(now)).resolves.toBeUndefined();
    });

    it('keeps a grace period that is over and only waits for voting', async () => {
      const { service } = await makeService([
        row('grace', { graceEndsAt: at(11), leadersNominatedAt: at(10) }),
      ]);

      await expect(service.nextDeadline(now)).resolves.toEqual(at(11));
    });
  });

  describe('startGracePeriods', () => {
    const options = { now, gracePeriodHours: 2 };

    it('starts the grace period of a decided competition', async () => {
      const { service, chains } = await makeService(
        [{ id: 1, type: 'season', playoffPlaces: 4 }],
        bothDecidingPlayed,
        [{ competitionId: 1 }],
      );

      await expect(service.startGracePeriods(options)).resolves.toEqual([1]);
      expect(chains[2]?.set).toHaveBeenCalledWith({
        stage: 'grace',
        graceEndsAt: new Date('2026-12-28T14:00:00Z'),
      });
      const where: unknown = defined(chains[2]).where.mock.calls[0]?.[0];
      expect(
        containsCondition(where, eq(competitionNominations.stage, 'open')),
      ).toBe(true);
      expect(chains[0]?.from).toHaveBeenCalledWith(competitionNominations);
    });

    it('leaves an undecided competition open', async () => {
      const { service, chains } = await makeService(
        [{ id: 1, type: 'season', playoffPlaces: 4 }],
        onePlayed,
      );

      await expect(service.startGracePeriods(options)).resolves.toEqual([]);
      // The open list and the matches: no update.
      expect(chains).toHaveLength(2);
    });

    it.each([
      { playoffPlaces: 2, graceStarted: [1] },
      { playoffPlaces: 4, graceStarted: [] },
      { playoffPlaces: null, graceStarted: [] },
    ])(
      'with $playoffPlaces playoff places and only the final played, starts the grace period of $graceStarted',
      async ({ playoffPlaces, graceStarted }) => {
        const { service } = await makeService(
          [{ id: 1, type: 'season', playoffPlaces }],
          onlyFinalPlayed,
          ...(graceStarted.length > 0 ? [[{ competitionId: 1 }]] : []),
        );

        await expect(service.startGracePeriods(options)).resolves.toEqual(
          graceStarted,
        );
      },
    );

    it('does not report a competition that had already left open', async () => {
      const { service } = await makeService(
        [{ id: 1, type: 'season', playoffPlaces: 4 }],
        bothDecidingPlayed,
        [],
      );

      await expect(service.startGracePeriods(options)).resolves.toEqual([]);
    });
  });

  describe('startVoting', () => {
    it('moves on expired competitions whose leaders are nominated', async () => {
      const { service, chains } = await makeService([
        { competitionId: 5 },
        { competitionId: 6 },
      ]);

      await expect(service.startVoting(now)).resolves.toEqual([5, 6]);
      expect(chains[0]?.set).toHaveBeenCalledWith({ stage: 'voting' });
      const where: unknown = defined(chains[0]).where.mock.calls[0]?.[0];
      for (const condition of [
        eq(competitionNominations.stage, 'grace'),
        lte(competitionNominations.graceEndsAt, now),
        isNotNull(competitionNominations.leadersNominatedAt),
      ]) {
        expect(containsCondition(where, condition)).toBe(true);
      }
    });
  });
});

import {
  asc,
  competitionNominations,
  DB,
  eq,
  gt,
  isNotNull,
  isPlayed,
  lte,
  matches,
  or,
} from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import { containsCondition, mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { DecidingMatchesService } from './deciding-matches.service';
import { NominationStagesService } from './nomination-stages.service';

const competition = {
  name: 'Major Season 1',
  type: 'season',
  playoffPlaces: 4,
  competitionGroupId: 2,
  leagueId: 3,
  stage: null,
};
const trophy = [{ id: 4 }];
const onePlayed = [{ category: 'normal' }];
const bothDecidingPlayed = [
  { category: 'season_final' },
  { category: 'season_bronze' },
];
const onlyFinalPlayed = [{ category: 'season_final' }];

/** The rows an opening check reads, where they differ from a due one. */
interface OpeningRows {
  competition?: readonly object[];
  trophies?: readonly object[];
  awards?: readonly object[];
  matches?: readonly object[];
}

/** The query outcomes of one opening check, in issue order. */
const openingQueries = (overrides: OpeningRows = {}): QueryOutcome[] => {
  const trophies = overrides.trophies ?? trophy;
  return [
    [...(overrides.competition ?? [competition])],
    [...trophies],
    ...(trophies.length > 0 ? [[...(overrides.awards ?? [])]] : []),
    [...(overrides.matches ?? onePlayed)],
  ];
};

const violation = () =>
  Object.assign(new Error('dup'), {
    code: '23505',
    table_name: 'competition_nominations',
    constraint_name: 'competition_nominations_competition_id_unique',
  });

async function makeService(...rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const moduleRef = await Test.createTestingModule({
    providers: [
      NominationStagesService,
      DecidingMatchesService,
      { provide: DB, useValue: mocked.db },
    ],
  }).compile();
  return { ...mocked, service: moduleRef.get(NominationStagesService) };
}

/** Each case that keeps a competition closed, with the refusal it gets. */
const refusals = [
  ['unknown competition', 'not_found', { competition: [] }],
  ['no accepting trophy', 'not_accepting', { trophies: [] }],
  [
    'existing stage',
    'already_opened',
    { competition: [{ ...competition, stage: 'open' }] },
  ],
  ['no matches played', 'no_played_match', { matches: [] }],
  ['award present', 'already_awarded', { awards: [{ id: 9 }] }],
] as const;

/** The queries issued by one refused check: an unknown competition issues one. */
const refusedQueries = (refusal: string, overrides: OpeningRows) =>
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
      const { service, chains } = await makeService(...queries);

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

      const where: unknown = defined(chains[3]).where.mock.calls[0]?.[0];
      expect(containsCondition(where, isPlayed(matches))).toBe(true);
    });
  });

  describe('openByHand', () => {
    it.each(refusals)('refuses: %s', async (_name, refusal, overrides) => {
      const queries = refusedQueries(refusal, overrides);
      const { service, chains } = await makeService(...queries);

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

  describe('nextGraceEnd', () => {
    it('returns the earliest deadline still to act on', async () => {
      const graceEndsAt = new Date('2026-12-28T14:00:00Z');
      const { service, chains } = await makeService([{ graceEndsAt }]);

      await expect(service.nextGraceEnd(now)).resolves.toEqual(graceEndsAt);
      const where: unknown = defined(chains[0]).where.mock.calls[0]?.[0];
      expect(
        containsCondition(where, eq(competitionNominations.stage, 'grace')),
      ).toBe(true);
      expect(
        containsCondition(
          where,
          defined(
            or(
              gt(competitionNominations.graceEndsAt, now),
              isNotNull(competitionNominations.leadersNominatedAt),
            ),
          ),
        ),
      ).toBe(true);
      expect(chains[0]?.orderBy).toHaveBeenCalledWith(
        asc(competitionNominations.graceEndsAt),
      );
      expect(chains[0]?.limit).toHaveBeenCalledWith(1);
    });

    it('returns undefined with no such competition', async () => {
      const { service } = await makeService([]);

      await expect(service.nextGraceEnd(now)).resolves.toBeUndefined();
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

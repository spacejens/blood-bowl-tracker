import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  isPlayed,
  isUnplayed,
  matches,
  matchExternalIds,
  matchTeams,
  playedAtOf,
} from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  is,
  mockDb,
  PgDialect,
  SQL,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock } from 'vitest';
import { describe, expect, it } from 'vitest';

import {
  MatchCategoryMismatchError,
  MatchesService,
  MatchScheduleConflictError,
  MatchUpsertConflictError,
} from './matches.service';

const fakeMatch = {
  id: 1,
  competitionId: 20,
  playedAt: new Date('2021-09-25'),
  name: 'Final',
  createdAt: new Date('2026-01-01'),
};

describe('MatchesService', () => {
  let service: MatchesService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
    transaction: Mock;
  }> {
    const { db, chains, transaction } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [MatchesService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(MatchesService);
    return { db, chains, transaction };
  }

  const baseData = {
    competitionId: 20,
    playedAt: new Date('2021-09-25'),
    name: 'Final',
    category: 'normal' as const,
    externalIds: [{ externalSystemId: 1, externalId: '89' }],
    teamEraIds: [] as number[],
  };

  describe('clearAwaitsBotNominations', () => {
    it('clears the mark of one match', async () => {
      const { db, chains } = await build([]);

      await service.clearAwaitsBotNominations(7);

      expect(db.update).toHaveBeenCalledWith(matches);
      expect(firstCallArg(defined(chains[0]).set)).toEqual({
        awaitsBotNominations: false,
      });
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([7]);
    });
  });

  describe('upsert', () => {
    it('creates a new match when no external IDs match', async () => {
      // query 0: competition-type lookup for the category check; query 1:
      // external-id lookup finds nothing; query 2: the insert returns the
      // row; query 3: the one external ID is new and gets inserted; query 4:
      // no team-era links to sync (teamEraIds is empty).
      const { db, chains } = await build([{ type: 'season' }], [], [fakeMatch]);

      const result = await service.upsert(baseData);

      expect(result).toEqual({
        match: { ...fakeMatch, teamEraIds: [] },
        created: true,
      });
      expect(chains).toHaveLength(5);
      expect(db.insert).toHaveBeenCalledWith(matches);
      expect(db.update).not.toHaveBeenCalled();
    });

    it('inserts the match with its competitionId and playedAt', async () => {
      const { chains } = await build([{ type: 'season' }], [], [fakeMatch]);

      await service.upsert(baseData);

      expect(firstCallArg(defined(chains[2]).values)).toEqual({
        competitionId: 20,
        playedAt: new Date('2021-09-25'),
        scheduledAt: null,
        name: 'Final',
        category: 'normal',
        removed: false,
      });
    });

    it('marks a new played match for bot nominations when asked to', async () => {
      const { chains } = await build([{ type: 'season' }], [], [fakeMatch]);

      await service.upsert(baseData, { markForBotNominations: true });

      expect(firstCallArg(defined(chains[2]).values)).toMatchObject({
        awaitsBotNominations: true,
      });
    });

    it('marks no match stored as not yet played, even when asked to', async () => {
      const { chains } = await build([{ type: 'season' }], [], [fakeMatch]);

      await service.upsert(
        {
          competitionId: 20,
          name: 'Final',
          category: 'normal',
          scheduledAt: new Date('2027-01-05T19:00:00Z'),
          externalIds: baseData.externalIds,
          teamEraIds: [],
        },
        { markForBotNominations: true },
      );

      expect(firstCallArg(defined(chains[2]).values)).not.toHaveProperty(
        'awaitsBotNominations',
      );
    });

    it('marks a stored match only if it was not played yet', async () => {
      const { chains } = await build(
        [{ type: 'season' }],
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert(baseData, { markForBotNominations: true });

      const set = firstCallArg(defined(chains[2]).set) as Record<
        string,
        unknown
      >;
      const rendered = new PgDialect().sqlToQuery(
        set.awaitsBotNominations as SQL,
      );
      expect(rendered.sql).toMatch(
        /CASE WHEN .*played_at.* IS NULL THEN true ELSE .*awaits_bot_nominations.* END/v,
      );
    });

    it('updates the matching match when exactly one external ID matches', async () => {
      // query 0: competition-type lookup for the category check; query 1:
      // external-id lookup finds one owner; query 2: the update returns the
      // row; the external ID already exists, so no join-table insert; query
      // 3: no team-era links to sync.
      const { db, chains } = await build(
        [{ type: 'season' }],
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      const result = await service.upsert(baseData);

      expect(result.created).toBe(false);
      expect(chains).toHaveLength(4);
      expect(db.update).toHaveBeenCalledWith(matches);
      expect(firstCallArg(defined(chains[2]).set)).toEqual({
        competitionId: 20,
        playedAt: new Date('2021-09-25'),
        scheduledAt: null,
        name: 'Final',
        category: 'normal',
        removed: false,
      });
    });

    it('throws MatchUpsertConflictError when external IDs match different matches', async () => {
      const { db, chains } = await build(
        [{ type: 'season' }],
        [
          { ownerId: 1, externalSystemId: 1, externalId: '89' },
          { ownerId: 2, externalSystemId: 1, externalId: '90' },
        ],
      );

      await expect(service.upsert(baseData)).rejects.toThrow(
        MatchUpsertConflictError,
      );
      expect(chains).toHaveLength(2);
      expect(db.insert).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    });

    describe('with exclusiveExternalSystemId', () => {
      const twoIds = {
        ...baseData,
        externalIds: [
          { externalSystemId: 1, externalId: '89' },
          { externalSystemId: 1, externalId: 'a-uuid' },
        ],
      };

      it('writes the match when it carries only the sent ids under the system', async () => {
        // query 0: category check; query 1: '89' is stored on match 1;
        // query 2: the update; query 3: 'a-uuid' is inserted; query 4: the
        // guard reads the match's ids under system 1, inside the transaction.
        const { chains, transaction } = await build(
          [{ type: 'season' }],
          [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
          [fakeMatch],
          [],
          [{ externalId: '89' }, { externalId: 'a-uuid' }],
        );

        await expect(
          service.upsert(twoIds, { exclusiveExternalSystemId: 1 }),
        ).resolves.toMatchObject({ created: false });
        expect(chains[4]?.from).toHaveBeenCalledWith(matchExternalIds);
        expect(transaction).toHaveBeenCalledTimes(1);
      });

      it('fails with MatchUpsertConflictError when the match also carries an id it was not sent', async () => {
        const { db, chains } = await build(
          [{ type: 'season' }],
          [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
          [fakeMatch],
          [],
          [
            { externalId: '89' },
            { externalId: 'other-uuid' },
            { externalId: 'a-uuid' },
          ],
        );

        await expect(
          service.upsert(
            { ...twoIds, teamEraIds: [100, 101] },
            { exclusiveExternalSystemId: 1 },
          ),
        ).rejects.toThrow(
          new MatchUpsertConflictError(
            'Match 1 also carries external id(s) other-uuid under external system 1, which this upsert did not send',
          ),
        );
        // The team links are synced only after the guarded write, so the
        // rejected upsert neither reads nor writes them.
        expect(db.insert).not.toHaveBeenCalledWith(matchTeams);
        for (const chain of chains) {
          expect(chain.from).not.toHaveBeenCalledWith(matchTeams);
        }
      });
    });

    it('inserts only the external-id pairs that are new', async () => {
      const { chains } = await build(
        [{ type: 'season' }],
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        ...baseData,
        externalIds: [
          { externalSystemId: 1, externalId: '89' },
          { externalSystemId: 2, externalId: '90' },
        ],
      });

      expect(chains).toHaveLength(5);
      expect(firstCallArg(defined(chains[3]).values)).toEqual([
        { matchId: 1, externalSystemId: 2, externalId: '90' },
      ]);
    });

    it('does not insert external-id rows when all pairs already exist', async () => {
      const { db, chains } = await build(
        [{ type: 'season' }],
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert(baseData);

      expect(chains).toHaveLength(4);
      expect(db.insert).not.toHaveBeenCalledWith(matchExternalIds);
    });

    it('inserts only the match_teams rows that are new', async () => {
      const { chains } = await build(
        [{ type: 'season' }],
        [],
        [fakeMatch],
        [],
        [{ teamEraId: 100 }],
      );

      const result = await service.upsert({
        ...baseData,
        teamEraIds: [100, 101],
      });

      expect(chains).toHaveLength(6);
      expect(firstCallArg(defined(chains[5]).values)).toEqual([
        { matchId: 1, teamEraId: 101 },
      ]);
      expect(result.match.teamEraIds).toEqual([100, 101]);
    });

    it('does not insert match_teams rows when all links already exist', async () => {
      const { db, chains } = await build(
        [{ type: 'season' }],
        [],
        [fakeMatch],
        [],
        [{ teamEraId: 100 }, { teamEraId: 101 }],
      );

      const result = await service.upsert({
        ...baseData,
        teamEraIds: [100, 101],
      });

      expect(chains).toHaveLength(5);
      expect(db.insert).not.toHaveBeenCalledWith(matchTeams);
      expect(result.match.teamEraIds).toEqual([100, 101]);
    });

    it('updates only the supplied column, leaving competitionId and playedAt alone', async () => {
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        name: 'Semi-final',
        teamEraIds: [],
        externalIds: [{ externalSystemId: 1, externalId: '89' }],
      });

      expect(firstCallArg(defined(chains[1]).set)).toEqual({
        name: 'Semi-final',
      });
    });

    it('writes the category through to the insert values', async () => {
      const { chains } = await build([{ type: 'season' }], [], [fakeMatch]);

      await service.upsert({
        competitionId: 3,
        playedAt: new Date('2026-06-13T00:00:00Z'),
        name: 'Final',
        category: 'season_final',
        externalIds: [{ externalSystemId: 1, externalId: '1830' }],
        teamEraIds: [],
      });

      expect(firstCallArg(defined(chains[2]).values)).toEqual(
        expect.objectContaining({ category: 'season_final' }),
      );
    });
  });

  describe('category/competition-type validation', () => {
    it('rejects cup_final on a season competition', async () => {
      const { db } = await build([{ type: 'season' }]);

      await expect(
        service.upsert({
          competitionId: 3,
          category: 'cup_final',
          externalIds: [{ externalSystemId: 1, externalId: '1830' }],
          teamEraIds: [],
        }),
      ).rejects.toBeInstanceOf(MatchCategoryMismatchError);
      expect(db.insert).not.toHaveBeenCalled();
    });

    it.each([
      ['season_final'],
      ['season_semi_final'],
      ['season_bronze'],
      ['season_qualifier'],
    ] as const)('rejects %s on a cup competition', async (category) => {
      await build([{ type: 'cup' }]);

      await expect(
        service.upsert({
          competitionId: 3,
          category,
          externalIds: [{ externalSystemId: 1, externalId: '1830' }],
          teamEraIds: [],
        }),
      ).rejects.toBeInstanceOf(MatchCategoryMismatchError);
    });

    it.each([
      ['season_final', 'season'],
      ['season_semi_final', 'season'],
      ['season_bronze', 'season'],
      ['season_qualifier', 'season'],
      ['cup_final', 'cup'],
    ] as const)('allows %s on a %s competition', async (category, type) => {
      await build([{ type }], [], [fakeMatch]);

      await expect(
        service.upsert({
          competitionId: 3,
          playedAt: new Date('2021-09-25'),
          name: 'Final',
          category,
          externalIds: [{ externalSystemId: 1, externalId: '1830' }],
          teamEraIds: [],
        }),
      ).resolves.toMatchObject({ created: true });
    });

    it('names the category, competition type and competition in the rejection', async () => {
      await build([{ type: 'season' }]);

      await expect(
        service.upsert({
          competitionId: 3,
          category: 'cup_final',
          externalIds: [{ externalSystemId: 1, externalId: '1830' }],
          teamEraIds: [],
        }),
      ).rejects.toThrow(
        'Match category "cup_final" is not valid for a competition of type "season" (competition 3).',
      );
    });

    it('allows normal on either competition type', async () => {
      for (const type of ['season', 'cup'] as const) {
        await build([{ type }], [], [fakeMatch]);

        await expect(
          service.upsert({
            competitionId: 3,
            playedAt: new Date('2021-09-25'),
            name: 'Final',
            category: 'normal',
            externalIds: [{ externalSystemId: 1, externalId: '1830' }],
            teamEraIds: [],
          }),
        ).resolves.toBeDefined();
      }
    });

    it('throws when the competition does not exist', async () => {
      await build([]);

      await expect(
        service.upsert({
          competitionId: 999,
          category: 'normal',
          externalIds: [{ externalSystemId: 1, externalId: '1830' }],
          teamEraIds: [],
        }),
      ).rejects.toThrow(/competition 999/v);
    });

    it('skips the check when the payload carries no competitionId', async () => {
      // an overlay update naming only external ids: no competitionId in the
      // payload, so the first query issued is the external-id resolve, not
      // a competitions lookup.
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '1830' }],
        [fakeMatch],
      );

      await service.upsert({
        name: 'Final',
        category: 'cup_final',
        externalIds: [{ externalSystemId: 1, externalId: '1830' }],
        teamEraIds: [],
      });

      expect(chains).toHaveLength(3);
    });
  });

  describe('scheduled matches', () => {
    it('inserts a planned match with its scheduledAt and no playedAt', async () => {
      const { chains } = await build([{ type: 'season' }], [], [fakeMatch]);

      await service.upsert({
        ...baseData,
        playedAt: undefined,
        scheduledAt: new Date('2027-01-05T19:00:00Z'),
      });

      const values = firstCallArg(defined(chains[2]).values) as Record<
        string,
        unknown
      >;
      expect(values.scheduledAt).toEqual(new Date('2027-01-05T19:00:00Z'));
      expect(values).not.toHaveProperty('playedAt');
    });

    it('clears scheduledAt in the same write that sets playedAt', async () => {
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        playedAt: new Date('2027-01-05T21:00:00Z'),
        teamEraIds: [],
        externalIds: [{ externalSystemId: 1, externalId: '89' }],
      });

      expect(firstCallArg(defined(chains[1]).set)).toEqual({
        playedAt: new Date('2027-01-05T21:00:00Z'),
        scheduledAt: null,
        removed: false,
      });
    });

    it('leaves scheduledAt alone when neither time is sent', async () => {
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        name: 'Semi-final',
        teamEraIds: [],
        externalIds: [{ externalSystemId: 1, externalId: '89' }],
      });

      expect(firstCallArg(defined(chains[1]).set)).toEqual({
        name: 'Semi-final',
      });
    });

    it('updates scheduledAt through a CASE on the stored played_at, not a plain value', async () => {
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        teamEraIds: [],
        scheduledAt: new Date('2027-01-05T19:00:00Z'),
        externalIds: [{ externalSystemId: 1, externalId: '89' }],
      });

      const set = firstCallArg(defined(chains[1]).set) as Record<
        string,
        unknown
      >;
      expect(is(set.scheduledAt, SQL)).toBe(true);
      const rendered = new PgDialect().sqlToQuery(set.scheduledAt as SQL);
      expect(rendered.sql).toMatch(/CASE WHEN .*played_at.* IS NULL THEN/v);
      expect(rendered.sql).toContain('ELSE NULL END');
      expect(rendered.params).toHaveLength(1);
    });

    it('rejects scheduledAt sent together with playedAt, before any query', async () => {
      const { db } = await build();

      await expect(
        service.upsert({
          ...baseData,
          scheduledAt: new Date('2027-01-05T19:00:00Z'),
        }),
      ).rejects.toThrow(MatchScheduleConflictError);
      expect(db.select).not.toHaveBeenCalled();
    });

    it('clears a stored scheduledAt with a plain null', async () => {
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        teamEraIds: [],
        scheduledAt: null,
        externalIds: [{ externalSystemId: 1, externalId: '89' }],
      });

      expect(firstCallArg(defined(chains[1]).set)).toEqual({
        scheduledAt: null,
        removed: false,
      });
    });

    it('accepts a null scheduledAt together with playedAt', async () => {
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        teamEraIds: [],
        playedAt: new Date('2027-01-05T21:00:00Z'),
        scheduledAt: null,
        externalIds: [{ externalSystemId: 1, externalId: '89' }],
      });

      expect(firstCallArg(defined(chains[1]).set)).toEqual({
        playedAt: new Date('2027-01-05T21:00:00Z'),
        scheduledAt: null,
        removed: false,
      });
    });
    it.each([
      ['a scheduled time', { scheduledAt: new Date('2027-01-05T19:00:00Z') }],
      ['no scheduled time', { scheduledAt: null }],
      ['a played time', { playedAt: new Date('2027-01-05T21:00:00Z') }],
    ])('restores a removed match written with %s', async (_kind, times) => {
      const { chains } = await build(
        [{ ownerId: 1, externalSystemId: 1, externalId: '89' }],
        [fakeMatch],
      );

      await service.upsert({
        ...times,
        teamEraIds: [],
        externalIds: [{ externalSystemId: 1, externalId: '89' }],
      });

      expect(firstCallArg(defined(chains[1]).set)).toMatchObject({
        removed: false,
      });
    });
  });

  describe('findByFixture', () => {
    const options = {
      competitionId: 20,
      name: 'Round 3',
      teamEraIds: [31, 32],
      externalSystemId: 1,
    };
    const playedAt7 = new Date('2026-01-10T18:00:00.000Z');
    const playedAt8 = new Date('2026-02-07T18:00:00.000Z');

    it('only looks at played matches', async () => {
      const { chains } = await build([]);

      await service.findByFixture(options);

      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    });

    it('returns each match linked to every team era, with its played date, external ids and all its team eras', async () => {
      const { chains, db } = await build(
        [
          { id: 7, playedAt: playedAt7 },
          { id: 8, playedAt: playedAt8 },
        ],
        [
          { matchId: 7, teamEraId: 31 },
          { matchId: 7, teamEraId: 32 },
          { matchId: 8, teamEraId: 31 },
          { matchId: 8, teamEraId: 32 },
          { matchId: 8, teamEraId: 33 },
        ],
        [
          { matchId: 7, externalId: '566088' },
          { matchId: 7, externalId: 'other' },
          { matchId: 8, externalId: '566089' },
        ],
      );

      await expect(service.findByFixture(options)).resolves.toEqual([
        {
          matchId: 7,
          playedAt: playedAt7,
          externalIds: ['566088', 'other'],
          teamEraIds: [31, 32],
        },
        {
          matchId: 8,
          playedAt: playedAt8,
          externalIds: ['566089'],
          teamEraIds: [31, 32, 33],
        },
      ]);
      // The canned rows above carry playedAt whatever is selected, so the
      // selection itself is what shows the column is read.
      expect(db.select).toHaveBeenNthCalledWith(1, {
        id: matches.id,
        playedAt: playedAtOf(matches),
      });
      expect(chains[0]?.from).toHaveBeenCalledWith(matches);
      expect(chains[0]?.innerJoin.mock.calls[0]?.[0]).toBe(matchTeams);
      expect(chains[0]?.groupBy).toHaveBeenCalled();
      expect(chains[0]?.having).toHaveBeenCalled();
      expect(chains[1]?.from).toHaveBeenCalledWith(matchTeams);
      expect(chains[2]?.from).toHaveBeenCalledWith(matchExternalIds);
    });

    it('returns a match with no external ids under the system as an empty list', async () => {
      await build(
        [{ id: 7, playedAt: playedAt7 }],
        [
          { matchId: 7, teamEraId: 31 },
          { matchId: 7, teamEraId: 32 },
        ],
        [],
      );

      await expect(service.findByFixture(options)).resolves.toEqual([
        {
          matchId: 7,
          playedAt: playedAt7,
          externalIds: [],
          teamEraIds: [31, 32],
        },
      ]);
    });

    it('issues no team or external-id query when no match fits', async () => {
      const { db } = await build([]);

      await expect(service.findByFixture(options)).resolves.toEqual([]);
      expect(db.select).toHaveBeenCalledTimes(1);
    });

    it('queries nothing for no team eras', async () => {
      const { db } = await build();

      await expect(
        service.findByFixture({ ...options, teamEraIds: [] }),
      ).resolves.toEqual([]);
      expect(db.select).not.toHaveBeenCalled();
    });
  });

  describe('findUnplayedExternalIds', () => {
    it("returns the external ids of the competition's matches not played yet, removed ones included", async () => {
      const { db, chains } = await build([
        { externalId: 'a-uuid' },
        { externalId: '662797' },
      ]);

      await expect(
        service.findUnplayedExternalIds({
          competitionId: 20,
          externalSystemId: 1,
        }),
      ).resolves.toEqual(['a-uuid', '662797']);
      expect(db.select).toHaveBeenCalledWith({
        externalId: matchExternalIds.externalId,
      });
      expect(chains[0]?.from).toHaveBeenCalledWith(matches);
      expect(chains[0]?.innerJoin.mock.calls[0]?.[0]).toBe(matchExternalIds);
      const where = firstCallArg(defined(chains[0]).where);
      expect(containsCondition(where, isUnplayed(matches))).toBe(true);
      expect(extractJoinColumns(where)).not.toContain('matches.removed');
      expect(extractJoinColumns(where)).toEqual(
        expect.arrayContaining([
          'matches.competition_id',
          'matches_external_ids.external_system_id',
        ]),
      );
      expect(extractAllFilterValues(where)).toEqual([20, 1]);
    });
  });

  describe('resolve', () => {
    const uuid = { externalSystemId: 1, externalId: 'a-uuid' };

    it('answers the id of the match carrying the external id', async () => {
      const { chains } = await build([
        { ownerId: 7, externalSystemId: 1, externalId: 'a-uuid' },
      ]);

      await expect(service.resolve(uuid)).resolves.toEqual({
        found: true,
        id: 7,
      });
      expect(chains[0]?.from).toHaveBeenCalledWith(matchExternalIds);
    });

    it('reports not found for an external id no match carries', async () => {
      await build([]);

      await expect(service.resolve(uuid)).resolves.toEqual({ found: false });
    });
  });
});

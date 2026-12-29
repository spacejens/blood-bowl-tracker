import type { Db } from '@blood-bowl-tracker/db';
import {
  asc,
  DB,
  eq,
  isUpcoming,
  matches,
  matchesHistory,
  matchTeams,
  matchTeamsHistory,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { MatchesService } from '../src/matches/matches.service';
import {
  PlannedMatchesService,
  SurplusMatchTeamsError,
} from '../src/matches/planned-matches.service';
import { connectTestDb, insertOne } from './e2e-database';
import type { MatchFixtures } from './match-fixtures.test-helpers';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

const SCHEDULED = new Date('2027-01-05T19:00:00Z');
const PLAYED = new Date('2027-01-05T21:00:00Z');

describe('Planned matches (real Postgres)', () => {
  let db: Db;
  let service: PlannedMatchesService;
  let matchesService: MatchesService;
  let fixtures: MatchFixtures;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    fixtures = await seedMatchFixtures(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlannedMatchesService,
        MatchesService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(PlannedMatchesService);
    matchesService = moduleRef.get(MatchesService);
  });

  const externalIds = (externalId: string) => [
    { externalSystemId: fixtures.externalSystemId, externalId },
  ];

  const plan = async (externalId: string): Promise<number> => {
    const { match } = await matchesService.upsert({
      competitionId: fixtures.competitionId,
      name: 'Round 4',
      category: 'normal',
      scheduledAt: SCHEDULED,
      externalIds: externalIds(externalId),
      teamEraIds: fixtures.teamEraIds,
    });
    return match.id;
  };

  const play = (externalId: string) =>
    matchesService.upsert({
      playedAt: PLAYED,
      externalIds: externalIds(externalId),
      teamEraIds: [],
    });

  /** As `play`, the way a live import writes it. */
  const playLive = (externalId: string) =>
    matchesService.upsert(
      {
        playedAt: PLAYED,
        externalIds: externalIds(externalId),
        teamEraIds: [],
      },
      { markForBotNominations: true },
    );

  /** The cutoff defaults to a minute ahead, past every match stored so far. */
  const remove = (
    listed: string[],
    storedBefore = new Date(Date.now() + 60_000),
  ) =>
    service.removeUnlisted({
      competitionId: fixtures.competitionId,
      externalSystemId: fixtures.externalSystemId,
      listedExternalIds: new Set(listed),
      storedBefore,
    });

  const stored = async (matchId: number) => {
    const rows = await db.select().from(matches).where(eq(matches.id, matchId));
    return defined(rows[0]);
  };

  const links = (matchId: number) =>
    db
      .select({ id: matchTeams.id, teamEraId: matchTeams.teamEraId })
      .from(matchTeams)
      .where(eq(matchTeams.matchId, matchId))
      .orderBy(asc(matchTeams.id));

  describe('removeUnlisted', () => {
    it('flags an unlisted match, keeping it out of the upcoming ones', async () => {
      const gone = await plan('gone');
      const kept = await plan('kept');

      await expect(remove(['kept'])).resolves.toEqual([
        { matchId: gone, externalIds: ['gone'] },
      ]);

      const upcoming = await db
        .select({ id: matches.id })
        .from(matches)
        .where(isUpcoming(matches));
      expect(upcoming).toEqual([{ id: kept }]);
      const history = await db
        .select()
        .from(matchesHistory)
        .where(eq(matchesHistory.id, gone));
      expect(history).toHaveLength(2);
    });

    it('reports a removed match only once', async () => {
      await plan('gone');
      await remove([]);

      await expect(remove([])).resolves.toEqual([]);
    });

    it('leaves a played match and one without an id under the system alone', async () => {
      const played = await plan('played');
      await play('played');
      const manual = await insertOne(
        db
          .insert(matches)
          .values({
            competitionId: fixtures.competitionId,
            name: 'By hand',
            category: 'normal',
          })
          .returning(),
      );

      await expect(remove([])).resolves.toEqual([]);
      expect((await stored(played)).removed).toBe(false);
      expect((await stored(manual.id)).removed).toBe(false);
    });

    it('leaves a match stored after the cutoff alone', async () => {
      const match = await plan('new');

      await expect(remove([], new Date(Date.now() - 60_000))).resolves.toEqual(
        [],
      );
      expect((await stored(match)).removed).toBe(false);
    });

    it('is undone when the match is planned again', async () => {
      const match = await plan('back');
      await remove([]);

      await plan('back');

      expect((await stored(match)).removed).toBe(false);
    });

    it('still finds a removed match, which a result completes and restores', async () => {
      const match = await plan('back');
      await remove([]);
      await expect(
        matchesService.findUnplayedExternalIds({
          competitionId: fixtures.competitionId,
          externalSystemId: fixtures.externalSystemId,
        }),
      ).resolves.toEqual(['back']);

      await play('back');

      expect(await stored(match)).toMatchObject({
        removed: false,
        playedAt: PLAYED,
      });
    });
  });

  describe('awaiting bot nominations', () => {
    it('marks a planned match that a live import plays', async () => {
      const id = await plan('m');

      const { match } = await playLive('m');

      expect(match.awaitsBotNominations).toBe(true);
      expect((await stored(id)).awaitsBotNominations).toBe(true);
    });

    it('leaves a match already played unmarked', async () => {
      const id = await plan('m');
      await play('m');

      await playLive('m');

      expect((await stored(id)).awaitsBotNominations).toBe(false);
    });

    it('keeps the mark when a live import writes the match again', async () => {
      const id = await plan('m');
      await playLive('m');

      await playLive('m');

      expect((await stored(id)).awaitsBotNominations).toBe(true);
    });

    it('does not mark a match again once the mark is cleared', async () => {
      const id = await plan('m');
      await playLive('m');
      await matchesService.clearAwaitsBotNominations(id);

      await playLive('m');

      expect((await stored(id)).awaitsBotNominations).toBe(false);
    });

    it('keeps the mark through a bulk import', async () => {
      const id = await plan('m');
      await playLive('m');

      await play('m');

      expect((await stored(id)).awaitsBotNominations).toBe(true);
    });
  });

  it('rejects a played match flagged as removed', async () => {
    await expect(
      db.insert(matches).values({
        competitionId: fixtures.competitionId,
        name: 'Round 1',
        category: 'normal',
        playedAt: PLAYED,
        removed: true,
      }),
    ).rejects.toMatchObject({
      cause: { constraint_name: 'matches_removed_only_when_unplayed' },
    });
  });

  describe('replaceTeams', () => {
    it('updates the changed team in place, keeping the old one in history', async () => {
      const match = await plan('m');
      const before = await links(match);
      const [home] = fixtures.teamEraIds;
      const [third] = fixtures.otherTeamEraIds;

      await expect(
        service.replaceTeams({ matchId: match, teamEraIds: [home, third] }),
      ).resolves.toEqual({ applied: true });

      const replaced = defined(before[1]);
      expect(await links(match)).toEqual([
        before[0],
        { id: replaced.id, teamEraId: third },
      ]);
      const history = await db
        .select()
        .from(matchTeamsHistory)
        .where(eq(matchTeamsHistory.id, replaced.id));
      expect(history).toHaveLength(2);
    });

    it('replaces both teams', async () => {
      const match = await plan('m');

      await service.replaceTeams({
        matchId: match,
        teamEraIds: fixtures.otherTeamEraIds,
      });

      expect((await links(match)).map((link) => link.teamEraId)).toEqual(
        fixtures.otherTeamEraIds,
      );
    });

    it('keeps a match whose teams changed after the cutoff', async () => {
      const match = await plan('m');
      const [home] = fixtures.teamEraIds;
      const [third] = fixtures.otherTeamEraIds;
      // The database's clock, which stamps updated_at.
      const { updatedAt: plannedAt } = defined(
        (
          await db
            .select({ updatedAt: matches.updatedAt })
            .from(matches)
            .where(eq(matches.id, match))
        )[0],
      );
      const storedBefore = new Date(plannedAt.getTime() + 1);
      await new Promise((resolve) => setTimeout(resolve, 20));

      await service.replaceTeams({ matchId: match, teamEraIds: [home, third] });

      await expect(remove([], storedBefore)).resolves.toEqual([]);
    });

    it('leaves exactly the two current teams once the match is then played', async () => {
      const match = await plan('m');
      const [home] = fixtures.teamEraIds;
      const [third] = fixtures.otherTeamEraIds;
      const current = [home, third];

      await service.replaceTeams({ matchId: match, teamEraIds: current });
      await play('m');
      await matchesService.upsert({
        externalIds: externalIds('m'),
        teamEraIds: current,
      });

      expect((await stored(match)).playedAt).toEqual(PLAYED);
      expect((await links(match)).map((link) => link.teamEraId)).toEqual(
        current,
      );
    });

    it("leaves a played match's teams alone", async () => {
      const match = await plan('m');
      await play('m');

      await expect(
        service.replaceTeams({
          matchId: match,
          teamEraIds: fixtures.otherTeamEraIds,
        }),
      ).resolves.toEqual({ applied: false });
      expect((await links(match)).map((link) => link.teamEraId)).toEqual(
        fixtures.teamEraIds,
      );
    });

    it('fails for a match with surplus teams, changing nothing', async () => {
      const match = await plan('m');
      await db
        .insert(matchTeams)
        .values({ matchId: match, teamEraId: fixtures.otherTeamEraIds[0] });
      const before = await links(match);

      await expect(
        service.replaceTeams({
          matchId: match,
          teamEraIds: fixtures.otherTeamEraIds,
        }),
      ).rejects.toThrow(SurplusMatchTeamsError);
      expect(await links(match)).toEqual(before);
    });
  });
});

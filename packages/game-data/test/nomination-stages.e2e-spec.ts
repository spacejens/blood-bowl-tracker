import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionGroups,
  competitionNominations,
  competitions,
  DB,
  eq,
  leagues,
  matches,
  trophies,
  trophyAwards,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type {
  MatchCategory,
  NominationStage,
} from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DecidingMatchesService } from '../src/nominations/deciding-matches.service';
import { NominatedTrophiesService } from '../src/nominations/nominated-trophies.service';
import { NominationStagesService } from '../src/nominations/nomination-stages.service';
import { connectTestDb, insertOne } from './e2e-database';
import type { MatchFixtures } from './match-fixtures.test-helpers';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

/**
 * Opening and advancing against the real schema: which trophies make a
 * competition take nominations, which awards and matches count, and that each
 * stage change happens once.
 */

interface StoredStage {
  stage: NominationStage;
  graceEndsAt: Date | null;
}

describe('nomination stages (real Postgres)', () => {
  let db: Db;
  let service: NominationStagesService;
  let fixtures: MatchFixtures;
  let groupId: number;
  let eraId: number;
  let leagueId: number;

  const NOW = new Date('2026-12-28T12:00:00Z');
  const GRACE_END = new Date('2026-12-28T14:00:00Z');

  const stored = (): Promise<StoredStage[]> =>
    db
      .select({
        stage: competitionNominations.stage,
        graceEndsAt: competitionNominations.graceEndsAt,
      })
      .from(competitionNominations);

  const addTrophy = (
    scope: { competitionGroupId: number } | { leagueId: number },
    acceptsNominations = true,
  ) =>
    insertOne(
      db
        .insert(trophies)
        .values({
          name: 'Season MVP',
          recipientKind: 'player',
          awardRuleKind: 'manual',
          awardProcedure: 'Voted.',
          acceptsNominations,
          sortOrder: 1,
          ...scope,
        })
        .returning(),
    );

  const addMatch = async (
    category: MatchCategory,
    overrides: { playedAt?: Date | null } = {},
  ): Promise<void> => {
    await db.insert(matches).values({
      competitionId: fixtures.competitionId,
      name: category,
      category,
      playedAt: new Date('2026-12-01T18:00:00Z'),
      ...overrides,
    });
  };

  const setPlayoffPlaces = async (playoffPlaces: number): Promise<void> => {
    await db
      .update(competitions)
      .set({ playoffPlaces })
      .where(eq(competitions.id, fixtures.competitionId));
  };

  const advanceAt = async (
    now: Date,
    gracePeriodHours = 2,
    stages = service,
  ) => ({
    graceStarted: await stages.startGracePeriods({ now, gracePeriodHours }),
    votingStarted: await stages.startVoting(now),
  });

  const markLeadersNominated = async (): Promise<void> => {
    await db
      .update(competitionNominations)
      .set({ leadersNominatedAt: NOW })
      .where(eq(competitionNominations.stage, 'grace'));
  };

  /** A service with nothing but the database, as a new deployment has. */
  const buildService = async (): Promise<NominationStagesService> => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationStagesService,
        DecidingMatchesService,
        NominatedTrophiesService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    return moduleRef.get(NominationStagesService);
  };

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    fixtures = await seedMatchFixtures(db);
    const competition = defined(
      (
        await db
          .select({
            groupId: competitions.competitionGroupId,
            eraId: competitions.eraId,
            leagueId: competitionGroups.leagueId,
          })
          .from(competitions)
          .innerJoin(
            competitionGroups,
            eq(competitionGroups.id, competitions.competitionGroupId),
          )
          .where(eq(competitions.id, fixtures.competitionId))
      ).at(0),
    );
    ({ groupId, eraId, leagueId } = competition);
    service = await buildService();
  });

  it('opens a competition of the trophy group, once', async () => {
    await addTrophy({ competitionGroupId: groupId });
    await addMatch('normal');

    expect(await service.openAfterImport(fixtures.competitionId)).toBe(true);
    expect(await service.openAfterImport(fixtures.competitionId)).toBe(false);
    expect(await stored()).toEqual([{ stage: 'open', graceEndsAt: null }]);
  });

  it("opens a competition of the trophy's league", async () => {
    await addTrophy({ leagueId });
    await addMatch('normal');

    expect(await service.openAfterImport(fixtures.competitionId)).toBe(true);
  });

  it('ignores a trophy scoped to another group or league', async () => {
    const otherLeague = await insertOne(
      db.insert(leagues).values({ name: 'Other League' }).returning(),
    );
    const otherGroup = await insertOne(
      db
        .insert(competitionGroups)
        .values({ name: 'Other Cup', leagueId, namePattern: '^Other Cup$' })
        .returning(),
    );
    await addTrophy({ competitionGroupId: otherGroup.id });
    await addTrophy({ leagueId: otherLeague.id });
    await addMatch('normal');

    expect(await service.openByHand(fixtures.competitionId)).toEqual({
      outcome: 'not_accepting',
    });
    expect(await stored()).toEqual([]);
  });

  it('ignores a trophy that does not accept nominations', async () => {
    await addTrophy({ competitionGroupId: groupId }, false);
    await addMatch('normal');

    expect(await service.openAfterImport(fixtures.competitionId)).toBe(false);
    expect(await service.openByHand(fixtures.competitionId)).toEqual({
      outcome: 'not_accepting',
    });
    expect(await stored()).toEqual([]);
  });

  it('refuses a competition that already awarded the trophy', async () => {
    const trophy = await addTrophy({ competitionGroupId: groupId });
    await addMatch('normal');
    await db.insert(trophyAwards).values({
      trophyId: trophy.id,
      competitionId: fixtures.competitionId,
      teamEraId: fixtures.teamEraIds[0],
    });

    expect(await service.openByHand(fixtures.competitionId)).toEqual({
      outcome: 'already_awarded',
    });
  });

  it('ignores an award of the trophy in another competition', async () => {
    const trophy = await addTrophy({ competitionGroupId: groupId });
    await addMatch('normal');
    const other = await insertOne(
      db
        .insert(competitions)
        .values({
          name: 'Earlier Season',
          type: 'season',
          eraId,
          competitionGroupId: groupId,
        })
        .returning(),
    );
    await db.insert(trophyAwards).values({
      trophyId: trophy.id,
      competitionId: other.id,
      teamEraId: fixtures.teamEraIds[0],
    });

    expect(await service.openByHand(fixtures.competitionId)).toEqual({
      outcome: 'opened',
      competitionName: 'Upcoming Season',
    });
  });

  it('moves an opened competition through grace to voting', async () => {
    await addTrophy({ competitionGroupId: groupId });
    await addMatch('normal');
    await service.openAfterImport(fixtures.competitionId);
    const unmoved = { graceStarted: [], votingStarted: [] };

    expect(await advanceAt(NOW)).toEqual(unmoved);

    await addMatch('season_final');
    await addMatch('season_bronze');
    expect(await advanceAt(NOW)).toEqual({
      graceStarted: [fixtures.competitionId],
      votingStarted: [],
    });
    expect(await stored()).toEqual([
      { stage: 'grace', graceEndsAt: GRACE_END },
    ]);

    // A longer configured period does not move the stored deadline.
    expect(await advanceAt(NOW, 10)).toEqual(unmoved);
    expect(await stored()).toEqual([
      { stage: 'grace', graceEndsAt: GRACE_END },
    ]);

    // Voting waits for the leaders to be nominated, and so does the timer.
    expect(await advanceAt(GRACE_END)).toEqual(unmoved);
    expect(await service.nextDeadline(GRACE_END)).toBeUndefined();
    await markLeadersNominated();
    expect(await service.nextDeadline(GRACE_END)).toEqual(GRACE_END);

    expect(await advanceAt(GRACE_END)).toEqual({
      graceStarted: [],
      votingStarted: [fixtures.competitionId],
    });
    expect(await stored()).toEqual([
      { stage: 'voting', graceEndsAt: GRACE_END },
    ]);

    expect(await advanceAt(GRACE_END)).toEqual(unmoved);
  });

  it('returns the earliest deadline of the running grace periods and votes', async () => {
    expect(await service.nextDeadline(NOW)).toBeUndefined();

    const addStage = async (
      name: string,
      stage: NominationStage,
      {
        graceEndsAt = null,
        votingEndsAt = null,
      }: { graceEndsAt?: Date | null; votingEndsAt?: Date | null } = {},
    ): Promise<void> => {
      const competition = await insertOne(
        db
          .insert(competitions)
          .values({
            name,
            type: 'season',
            eraId,
            competitionGroupId: groupId,
          })
          .returning(),
      );
      await db.insert(competitionNominations).values({
        competitionId: competition.id,
        stage,
        graceEndsAt,
        votingEndsAt,
      });
    };
    await addStage('Open', 'open');
    // A deadline already reached does not count.
    await addStage('Due', 'voting', { graceEndsAt: NOW, votingEndsAt: NOW });
    await addStage('Later', 'grace', {
      graceEndsAt: new Date('2026-12-28T16:00:00Z'),
    });
    await addStage('Sooner', 'grace', { graceEndsAt: GRACE_END });

    expect(await service.nextDeadline(NOW)).toEqual(GRACE_END);

    const votingEnd = new Date('2026-12-28T13:00:00Z');
    await addStage('Voting', 'voting', {
      graceEndsAt: NOW,
      votingEndsAt: votingEnd,
    });

    expect(await service.nextDeadline(NOW)).toEqual(votingEnd);
  });

  it('continues a grace period from stored state in a new service', async () => {
    await setPlayoffPlaces(2);
    await addTrophy({ competitionGroupId: groupId });
    await addMatch('normal');
    await service.openAfterImport(fixtures.competitionId);
    await addMatch('season_final');
    await advanceAt(NOW);
    await markLeadersNominated();

    const deployed = await buildService();

    expect(await deployed.nextDeadline(NOW)).toEqual(GRACE_END);
    expect(await advanceAt(GRACE_END, 2, deployed)).toEqual({
      graceStarted: [],
      votingStarted: [fixtures.competitionId],
    });
  });

  it('waits for the bronze match unless the season has two playoff places', async () => {
    await addTrophy({ competitionGroupId: groupId });
    await addMatch('normal');
    await service.openAfterImport(fixtures.competitionId);
    await addMatch('season_final');
    const unmoved = { graceStarted: [], votingStarted: [] };

    expect(await advanceAt(NOW)).toEqual(unmoved);
    await setPlayoffPlaces(4);
    expect(await advanceAt(NOW)).toEqual(unmoved);
    await setPlayoffPlaces(2);
    expect(await advanceAt(NOW)).toEqual({
      graceStarted: [fixtures.competitionId],
      votingStarted: [],
    });
  });

  it('does not count a planned bronze match', async () => {
    await addTrophy({ competitionGroupId: groupId });
    await addMatch('normal');
    await service.openAfterImport(fixtures.competitionId);
    await addMatch('season_bronze', { playedAt: null });
    await addMatch('season_final');

    expect(await advanceAt(NOW)).toEqual({
      graceStarted: [],
      votingStarted: [],
    });
  });
});

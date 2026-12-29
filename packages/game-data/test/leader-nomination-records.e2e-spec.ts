import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionNominations,
  DB,
  nominations,
  players,
  positions,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { NominationStage } from '@blood-bowl-tracker/domain-enums';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { LeaderNomination } from '../src/nominations/leader-nomination-records.service';
import { LeaderNominationRecordsService } from '../src/nominations/leader-nomination-records.service';
import { connectTestDb, insertOne } from './e2e-database';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

const PAST = new Date('2020-01-01T00:00:00Z');
const AT = new Date('2026-12-29T12:00:00Z');

describe('leader nomination records (real Postgres)', () => {
  let db: Db;
  let service: LeaderNominationRecordsService;
  let competitionId: number;
  let leaders: LeaderNomination[];

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      providers: [
        LeaderNominationRecordsService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(LeaderNominationRecordsService);
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const fixtures = await seedMatchFixtures(db);
    ({ competitionId } = fixtures);
    const position = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Blitzer', isStarPlayer: false })
        .returning(),
    );
    const stored = await db
      .insert(players)
      .values(
        ['Griff', 'Varag'].map((name) => ({
          name,
          teamEraId: fixtures.teamEraIds[0],
          positionId: position.id,
        })),
      )
      .returning();
    leaders = stored.map(({ id, name }) => ({
      playerId: id,
      reason: `${name} leads`,
      nominatorDiscordUserId: '999',
    }));
  });

  const setStage = async (stage: NominationStage): Promise<void> => {
    await db.insert(competitionNominations).values({
      competitionId,
      stage,
      graceEndsAt: stage === 'open' ? null : PAST,
    });
  };

  it('stores the leaders once, also with the deadline passed', async () => {
    await setStage('grace');
    await expect(service.due()).resolves.toEqual([competitionId]);

    await expect(
      service.store({ competitionId, leaders, at: AT }),
    ).resolves.toHaveLength(2);
    await expect(service.due()).resolves.toEqual([]);
    await expect(
      service.store({ competitionId, leaders, at: AT }),
    ).resolves.toEqual([]);

    const rows = await db.select().from(nominations);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.byBot && row.matchId === null)).toBe(true);
    await expect(
      db
        .select({ at: competitionNominations.leadersNominatedAt })
        .from(competitionNominations),
    ).resolves.toEqual([{ at: AT }]);
  });

  it('stores them once when two callers race', async () => {
    await setStage('grace');

    await Promise.all([
      service.store({ competitionId, leaders, at: AT }),
      service.store({ competitionId, leaders, at: AT }),
    ]);

    await expect(db.select().from(nominations)).resolves.toHaveLength(2);
  });

  it('leaves the competition due when one nomination cannot be stored', async () => {
    await setStage('grace');
    const unknown: LeaderNomination = {
      playerId: 999_999,
      reason: 'Nobody',
      nominatorDiscordUserId: '999',
    };

    await expect(
      service.store({
        competitionId,
        leaders: [...leaders, unknown],
        at: AT,
      }),
    ).rejects.toThrow();

    await expect(db.select().from(nominations)).resolves.toEqual([]);
    await expect(service.due()).resolves.toEqual([competitionId]);
  });

  it.each<NominationStage>(['open', 'voting'])(
    'has nothing due for a competition in %s',
    async (stage) => {
      await setStage(stage);

      await expect(service.due()).resolves.toEqual([]);
      await expect(
        service.store({ competitionId, leaders, at: AT }),
      ).resolves.toEqual([]);
    },
  );
});

import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionNominations,
  DB,
  eq,
  matches,
  nominations,
  players,
  positions,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { NominationStage } from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { NewNominationInput } from '../src/nominations/nomination-records.service';
import { NominationRecordsService } from '../src/nominations/nomination-records.service';
import { connectTestDb, insertOne } from './e2e-database';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

/**
 * Storing and removing against the real schema: which stages and deadlines
 * allow each, and that a removal keeps the row.
 */

const HOUR_MS = 60 * 60 * 1000;
const owner = { discordUserId: '111', isAdmin: false };
const admin = { discordUserId: '222', isAdmin: true };

describe('nomination records (real Postgres)', () => {
  let db: Db;
  let service: NominationRecordsService;
  let input: NewNominationInput;
  let matchId: number;

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      providers: [NominationRecordsService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(NominationRecordsService);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const fixtures = await seedMatchFixtures(db);
    const position = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Blitzer', isStarPlayer: false })
        .returning(),
    );
    const player = await insertOne(
      db
        .insert(players)
        .values({
          name: 'Griff',
          teamEraId: fixtures.teamEraIds[0],
          positionId: position.id,
        })
        .returning(),
    );
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId: fixtures.competitionId,
          name: 'Round 1',
          category: 'normal',
          playedAt: new Date('2027-01-05T21:00:00Z'),
        })
        .returning(),
    );
    matchId = match.id;
    input = {
      competitionId: fixtures.competitionId,
      playerId: player.id,
      matchId: undefined,
      reason: 'Three touchdowns',
      nominatorDiscordUserId: owner.discordUserId,
      byBot: false,
    };
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  /** Moves the competition to `stage`; `graceHours` counts from now. */
  async function setStage(
    stage: NominationStage,
    graceHours = 1,
  ): Promise<void> {
    const values = {
      stage,
      graceEndsAt:
        stage === 'open' ? null : new Date(Date.now() + graceHours * HOUR_MS),
    };
    const updated = await db
      .update(competitionNominations)
      .set(values)
      .returning();
    if (updated.length === 0) {
      await db
        .insert(competitionNominations)
        .values({ competitionId: input.competitionId, ...values });
    }
  }

  async function create(): Promise<number> {
    const result = await service.create(input);
    if (result.outcome !== 'created') {
      throw new Error('The nomination was refused');
    }
    return result.nominationId;
  }

  it.each<[NominationStage, number | undefined, 'created' | 'closed']>([
    ['open', undefined, 'created'],
    ['grace', 1, 'created'],
    ['grace', -1, 'closed'],
    ['voting', -1, 'closed'],
  ])(
    'a competition in %s (grace ends in %s h) answers a nomination with %s',
    async (stage, graceHours, outcome) => {
      await setStage(stage, graceHours);

      await expect(service.create(input)).resolves.toMatchObject({ outcome });
    },
  );

  it('refuses a competition that was never opened', async () => {
    await expect(service.create(input)).resolves.toEqual({
      outcome: 'closed',
    });
  });

  it('stores the same player any number of times', async () => {
    await setStage('open');
    await create();
    await create();

    await expect(db.select().from(nominations)).resolves.toHaveLength(2);
  });

  it("stores the bot's nomination of a player for a match once, even after its removal", async () => {
    await setStage('open');
    const byBot = { ...input, matchId, byBot: true };
    const first = await service.create(byBot);
    if (first.outcome !== 'created') {
      throw new Error('The nomination was refused');
    }

    await expect(service.create(byBot)).resolves.toEqual({
      outcome: 'duplicate',
    });
    await expect(
      service.remove(first.nominationId, admin),
    ).resolves.toMatchObject({ outcome: 'removed' });
    await expect(service.create(byBot)).resolves.toEqual({
      outcome: 'duplicate',
    });
    await expect(db.select().from(nominations)).resolves.toHaveLength(1);
  });

  it('lets a person nominate a player for the same match twice', async () => {
    await setStage('open');
    const byPerson = { ...input, matchId };

    await service.create(byPerson);
    await service.create(byPerson);

    await expect(db.select().from(nominations)).resolves.toHaveLength(2);
  });

  it('lets the bot nominate the same player for another match', async () => {
    await setStage('open');
    const [match] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, matchId));
    const { id: _id, ...columns } = defined(match);
    const other = await insertOne(
      db.insert(matches).values(columns).returning(),
    );
    const byBot = { ...input, matchId, byBot: true };

    await service.create(byBot);

    await expect(
      service.create({ ...byBot, matchId: other.id }),
    ).resolves.toMatchObject({ outcome: 'created' });
  });

  it('lets the bot nominate another player for the same match', async () => {
    await setStage('open');
    const [player] = await db.select().from(players);
    const other = await insertOne(
      db
        .insert(players)
        .values({
          name: 'Varag',
          teamEraId: defined(player).teamEraId,
          positionId: defined(player).positionId,
        })
        .returning(),
    );
    const byBot = { ...input, matchId, byBot: true };

    await service.create(byBot);

    await expect(
      service.create({ ...byBot, playerId: other.id }),
    ).resolves.toMatchObject({ outcome: 'created' });
  });

  it('keeps a removed nomination and its post id, and removes it once', async () => {
    await setStage('open');
    const id = await create();
    await expect(service.setChannelMessageId(id, '900')).resolves.toBe(true);

    await expect(service.remove(id, owner)).resolves.toEqual({
      outcome: 'removed',
      channelMessageId: '900',
    });
    await expect(db.select().from(nominations)).resolves.toEqual([
      expect.objectContaining({
        id,
        channelMessageId: '900',
        removedAt: expect.any(Date) as unknown,
      }),
    ]);
    await expect(service.remove(id, owner)).resolves.toEqual({
      outcome: 'not_found',
    });
    await expect(service.setChannelMessageId(id, '901')).resolves.toBe(false);
  });

  it('refuses the owner once the grace deadline has passed', async () => {
    await setStage('open');
    const id = await create();
    await setStage('grace', -1);

    await expect(service.remove(id, owner)).resolves.toEqual({
      outcome: 'closed',
    });
  });

  it('lets only an admin remove a nomination once voting has started', async () => {
    await setStage('open');
    const id = await create();
    await setStage('voting');

    await expect(service.remove(id, owner)).resolves.toEqual({
      outcome: 'closed',
    });
    await expect(service.remove(id, admin)).resolves.toEqual({
      outcome: 'removed',
      channelMessageId: null,
    });
  });
});

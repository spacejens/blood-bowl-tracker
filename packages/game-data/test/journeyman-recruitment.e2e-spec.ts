import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  eq,
  externalSystems,
  playerAdvancements,
  playerAdvancementsHistory,
  playerExternalIds,
  players,
  positionRulesSets,
  positionRulesSetSkills,
  positions,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  GameEventOriginContextService,
  GameEventPublisherService,
} from '@blood-bowl-tracker/game-events';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CharacteristicAdvancementPlannerService } from '../src/player-skills/characteristic-advancement-planner.service';
import { JourneymanLonerService } from '../src/player-skills/journeyman-loner.service';
import { PaidAdvancementSlotsService } from '../src/player-skills/paid-advancement-slots.service';
import { PlayerAdvancementSyncPlannerService } from '../src/player-skills/player-advancement-sync-planner.service';
import { PlayerSkillsService } from '../src/player-skills/player-skills.service';
import { PlayerCharacteristicsValidationService } from '../src/players/player-characteristics-validation.service';
import { PlayerLastingInjuryValidationService } from '../src/players/player-lasting-injury-validation.service';
import { PlayerStatusEventsService } from '../src/players/player-status-events.service';
import { PlayersService } from '../src/players/players.service';
import { CharacteristicFormatValidationService } from '../src/shared/characteristic-format-validation.service';
import { connectTestDb, insertOne } from './e2e-database';
import type { LonerPlayerSeed } from './loner-player.test-helpers';
import { seedLonerPlayer } from './loner-player.test-helpers';

/** A starting Loner row, active or retired. */
const startingLoner = (removed: boolean) => ({
  source: 'starting',
  advancementOrder: null,
  isFreeExtra: false,
  removed,
});

describe('Recruiting a journeyman through player upserts and skill syncs (real Postgres)', () => {
  let db: Db;
  let playersService: PlayersService;
  let playerSkills: PlayerSkillsService;
  let journeymen: JourneymanLonerService;
  let seed: LonerPlayerSeed;
  let externalSystemId: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    seed = await seedLonerPlayer(db);
    const system = await insertOne(
      db
        .insert(externalSystems)
        .values({ name: 'tourplay.net', category: 'imported_data_source' })
        .returning(),
    );
    externalSystemId = system.id;
    await db.insert(playerExternalIds).values({
      playerId: seed.playerId,
      externalSystemId,
      externalId: '1',
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayersService,
        PlayerCharacteristicsValidationService,
        CharacteristicFormatValidationService,
        PlayerLastingInjuryValidationService,
        PlayerStatusEventsService,
        GameEventPublisherService,
        GameEventOriginContextService,
        JourneymanLonerService,
        PaidAdvancementSlotsService,
        PlayerSkillsService,
        PlayerAdvancementSyncPlannerService,
        CharacteristicAdvancementPlannerService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    playersService = moduleRef.get(PlayersService);
    playerSkills = moduleRef.get(PlayerSkillsService);
    journeymen = moduleRef.get(JourneymanLonerService);
  });

  async function upsert(isJourneyman: boolean): Promise<void> {
    const player = defined(
      (await db.select().from(players).where(eq(players.id, seed.playerId)))[0],
    );
    await playersService.upsert({
      name: player.name,
      teamEraId: player.teamEraId,
      positionId: player.positionId,
      isJourneyman,
      externalIds: [{ externalSystemId, externalId: '1' }],
    });
  }

  async function lonerRows(): Promise<Record<string, unknown>[]> {
    return db
      .select({
        source: playerAdvancements.source,
        advancementOrder: playerAdvancements.advancementOrder,
        isFreeExtra: playerAdvancements.isFreeExtra,
        removed: playerAdvancements.removed,
      })
      .from(playerAdvancements)
      .where(eq(playerAdvancements.skillId, seed.skillIds.Loner));
  }

  it("turns a recruit's still-listed Loner into a gained free extra, and back on re-marking", async () => {
    await upsert(true);
    await upsert(false);
    expect(await lonerRows()).toEqual([startingLoner(true)]);

    await playerSkills.sync({
      entries: [
        {
          playerId: seed.playerId,
          skillId: seed.skillIds.Loner,
          source: 'chosen',
          advancementOrder: 1,
        },
      ],
    });

    expect(await lonerRows()).toEqual([
      {
        source: 'chosen',
        advancementOrder: 1,
        isFreeExtra: true,
        removed: false,
      },
    ]);

    await upsert(true);

    expect(await lonerRows()).toEqual([startingLoner(false)]);
  });

  it('leaves a starting Loner a failed recruitment left behind until the marker changes again', async () => {
    await upsert(true);
    // The marker already reads false, as if an earlier write had stored it
    // but failed before retiring the Loner.
    await db
      .update(players)
      .set({ isJourneyman: false })
      .where(eq(players.id, seed.playerId));

    await upsert(false);
    expect(await lonerRows()).toEqual([startingLoner(false)]);

    await upsert(true);
    await upsert(false);
    expect(await lonerRows()).toEqual([startingLoner(true)]);
  });

  it('never touches the native starting Loner of a position with no rules-set rows', async () => {
    const minotaur = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Minotaur', isStarPlayer: false })
        .returning(),
    );
    await db
      .update(players)
      .set({ positionId: minotaur.id })
      .where(eq(players.id, seed.playerId));
    const row = await insertOne(
      db
        .insert(playerAdvancements)
        .values({
          playerId: seed.playerId,
          skillId: seed.skillIds.Loner,
          source: 'starting',
        })
        .returning(),
    );
    const historyRows = async (): Promise<number> =>
      (
        await db
          .select()
          .from(playerAdvancementsHistory)
          .where(eq(playerAdvancementsHistory.id, row.id))
      ).length;
    const before = await historyRows();

    await upsert(false);
    await upsert(false);
    await upsert(false);

    expect(await lonerRows()).toEqual([startingLoner(false)]);
    expect(await historyRows()).toBe(before);
  });

  it('keeps the starting Loner of a player whose position starts with it', async () => {
    const positionRulesSet = defined(
      (
        await db.select({ id: positionRulesSets.id }).from(positionRulesSets)
      )[0],
    );
    await db.insert(positionRulesSetSkills).values({
      positionRulesSetId: positionRulesSet.id,
      skillId: seed.skillIds.Loner,
    });
    await db.insert(playerAdvancements).values({
      playerId: seed.playerId,
      skillId: seed.skillIds.Loner,
      source: 'starting',
    });

    await upsert(false);
    await upsert(false);

    expect(await lonerRows()).toEqual([startingLoner(false)]);
  });

  it('keeps the starting Loner of a star-player position with no starting skills recorded', async () => {
    const mercenary = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Giant Mercenary', isStarPlayer: true })
        .returning(),
    );
    await db
      .update(players)
      .set({ positionId: mercenary.id })
      .where(eq(players.id, seed.playerId));
    await db.insert(playerAdvancements).values({
      playerId: seed.playerId,
      skillId: seed.skillIds.Loner,
      source: 'starting',
    });

    await upsert(false);
    await upsert(false);

    expect(await lonerRows()).toEqual([startingLoner(false)]);
  });

  it('ignores a stale ensure that resumes after the player was recruited', async () => {
    await upsert(true);
    await upsert(false);

    // An overlapping write that stored the marker true before the recruit's
    // write now resumes and ensures his Loner.
    await journeymen.ensureStartingLoner(seed.playerId);

    expect(await lonerRows()).toEqual([startingLoner(true)]);
  });

  it('ignores a stale retire that resumes after the player was marked again', async () => {
    await upsert(true);

    // An overlapping write that stored the marker false before this one now
    // resumes and retires his Loner.
    await journeymen.retireStartingLoner(seed.playerId);

    expect(await lonerRows()).toEqual([startingLoner(false)]);
  });
});

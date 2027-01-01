import 'reflect-metadata';

import type { FillIncompletePlayer } from '@blood-bowl-tracker/api-contract';
import type { Db } from '@blood-bowl-tracker/db';
import {
  advancementCosts,
  and,
  asc,
  coaches,
  eq,
  eraRulesSets,
  eras,
  externalSystems,
  leagues,
  or,
  playerAdvancements,
  playerExternalIds,
  players,
  positionRulesSets,
  positionRulesSetSkillCategories,
  positions,
  races,
  rulesSets,
  skillRulesSets,
  skills,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { TP_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/domain-enums';
import {
  CharacteristicFormatMismatchError,
  INCOMPLETE_PLAYER_CRITERIA,
  IncompletePlayerFillError,
  PlayerFillModule,
  PlayerFillReductionsRecordService,
  PlayerFillService,
  PlayersModule,
  PlayersService,
  SkillValidationError,
} from '@blood-bowl-tracker/game-data';
import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { IncompleteImportPlayersService } from '../src/players/incomplete-import-players.service';
import { PlayersQueriesModule } from '../src/players/players-queries.module';
import { makeDbModule } from './db-module';
import { connectTestDb, insertOne } from './e2e-database';

interface Seed {
  playerId: number;
  teamEraId: number;
  positionId: number;
  tpSystemId: number;
  blockId: number;
  dodgeId: number;
  hatredId: number;
  rulesSetId: number;
}

/**
 * One BB2020 lineman (general and agility primary) on a TP team, stored
 * with nothing but his name, position and TP id, so every incomplete
 * criterion matches. A chosen primary skill costs 6 SPP as advancement 1.
 */
async function seed(db: Db): Promise<Seed> {
  const tp = await insertOne(
    db
      .insert(externalSystems)
      .values({
        name: TP_EXTERNAL_SYSTEM_NAME,
        category: 'imported_data_source',
      })
      .returning(),
  );
  const league = await insertOne(
    db.insert(leagues).values({ name: 'L' }).returning(),
  );
  const bb2020 = await insertOne(
    db
      .insert(rulesSets)
      .values({ name: 'BB2020', passingFormat: 'plus' })
      .returning(),
  );
  const era = await insertOne(
    db
      .insert(eras)
      .values({ name: 'Third', leagueId: league.id, startDate: '2020-01-01' })
      .returning(),
  );
  await db
    .insert(eraRulesSets)
    .values({ eraId: era.id, rulesSetId: bb2020.id });
  const block = await insertOne(
    db.insert(skills).values({ name: 'Block' }).returning(),
  );
  const dodge = await insertOne(
    db.insert(skills).values({ name: 'Dodge' }).returning(),
  );
  const hatred = await insertOne(
    db.insert(skills).values({ name: 'Hatred' }).returning(),
  );
  await db.insert(skillRulesSets).values([
    { skillId: block.id, rulesSetId: bb2020.id, category: 'general' },
    { skillId: dodge.id, rulesSetId: bb2020.id, category: 'agility' },
  ]);
  await db.insert(advancementCosts).values([
    ...[6, 8, 12, 16, 20, 30].map((sppCost, index) => ({
      rulesSetId: bb2020.id,
      advancementNumber: index + 1,
      advancementKind: 'chosen_primary_skill' as const,
      sppCost,
    })),
    ...[18, 20, 24, 28, 32, 42].map((sppCost, index) => ({
      rulesSetId: bb2020.id,
      advancementNumber: index + 1,
      advancementKind: 'random_characteristic' as const,
      sppCost,
    })),
  ]);
  const lineman = await insertOne(
    db
      .insert(positions)
      .values({ name: 'Lineman', isStarPlayer: false })
      .returning(),
  );
  const linemanBb2020 = await insertOne(
    db
      .insert(positionRulesSets)
      .values({
        positionId: lineman.id,
        rulesSetId: bb2020.id,
        move: 6,
        strength: 3,
        agility: 3,
        passing: 4,
        armour: 9,
      })
      .returning(),
  );
  await db.insert(positionRulesSetSkillCategories).values([
    {
      positionRulesSetId: linemanBb2020.id,
      skillCategory: 'general',
      access: 'primary',
    },
    {
      positionRulesSetId: linemanBb2020.id,
      skillCategory: 'agility',
      access: 'primary',
    },
  ]);
  const coach = await insertOne(
    db.insert(coaches).values({ name: 'C' }).returning(),
  );
  const race = await insertOne(
    db.insert(races).values({ name: 'Human' }).returning(),
  );
  const team = await insertOne(
    db
      .insert(teams)
      .values({ name: 'T', raceId: race.id, coachId: coach.id })
      .returning(),
  );
  const teamEra = await insertOne(
    db.insert(teamEras).values({ teamId: team.id, eraId: era.id }).returning(),
  );
  const player = await insertOne(
    db
      .insert(players)
      .values({
        name: 'Incomplete',
        teamEraId: teamEra.id,
        positionId: lineman.id,
      })
      .returning(),
  );
  await db.insert(playerExternalIds).values({
    playerId: player.id,
    externalSystemId: tp.id,
    externalId: '586220',
  });
  return {
    playerId: player.id,
    teamEraId: teamEra.id,
    positionId: lineman.id,
    tpSystemId: tp.id,
    blockId: block.id,
    dodgeId: dodge.id,
    hatredId: hatred.id,
    rulesSetId: bb2020.id,
  };
}

describe('Filling in a missing TP player (real Postgres)', () => {
  let db: Db;
  let service: PlayerFillService;
  let reductionsRecord: PlayerFillReductionsRecordService;
  let playersService: PlayersService;
  let incomplete: IncompleteImportPlayersService;
  let origin: GameEventOriginContextService;
  let seeded: Seed;

  const fill = (data: FillIncompletePlayer) =>
    origin.run('manual-import', () => service.fill(data));

  /** An upsert as the TP import makes it. */
  const importPlayer = (data: Parameters<PlayersService['upsert']>[0]) =>
    origin.run('tp-import', () => playersService.upsert(data));

  const entry = (
    overrides: Partial<FillIncompletePlayer> = {},
  ): FillIncompletePlayer => ({
    playerId: seeded.playerId,
    status: 'active',
    characteristics: {
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
    },
    sppTotal: 8,
    unspentSpp: 2,
    startingSkills: [{ skillId: seeded.blockId, attributeValue: null }],
    advancements: [
      {
        kind: 'skill',
        skillId: seeded.dodgeId,
        attributeValue: null,
        source: 'chosen',
        isFreeExtra: false,
      },
    ],
    ...overrides,
  });

  const storedRows = () =>
    db
      .select({
        skillId: playerAdvancements.skillId,
        source: playerAdvancements.source,
        advancementOrder: playerAdvancements.advancementOrder,
        orderConfirmed: playerAdvancements.orderConfirmed,
      })
      .from(playerAdvancements)
      .where(eq(playerAdvancements.playerId, seeded.playerId))
      .orderBy(asc(playerAdvancements.id));

  const storedPlayer = async () =>
    defined(
      (
        await db.select().from(players).where(eq(players.id, seeded.playerId))
      )[0],
    );

  /** Whether a manual fill would still find data missing on the player. */
  const hasMissingData = async () => {
    const rows = await db
      .select({ id: players.id })
      .from(players)
      .where(
        and(eq(players.id, seeded.playerId), or(...INCOMPLETE_PLAYER_CRITERIA)),
      );
    return rows.length > 0;
  };

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    seeded = await seed(db);
    const moduleRef = await Test.createTestingModule({
      imports: [
        makeDbModule(db),
        PlayerFillModule,
        PlayersModule,
        PlayersQueriesModule,
      ],
    }).compile();
    service = moduleRef.get(PlayerFillService);
    origin = moduleRef.get(GameEventOriginContextService);
    reductionsRecord = moduleRef.get(PlayerFillReductionsRecordService);
    playersService = moduleRef.get(PlayersService);
    incomplete = moduleRef.get(IncompleteImportPlayersService);
  });

  it('fills the player in, leaving only his unexplained SPP adjustment to count', async () => {
    expect(await hasMissingData()).toBe(true);

    await expect(fill(entry())).resolves.toEqual({
      playerId: seeded.playerId,
      outcome: 'filled',
    });

    expect(await hasMissingData()).toBe(false);
    // No match event explains his 8 SPP, so the command still counts him.
    expect(await incomplete.findTeamsWithIncompletePlayers()).toHaveLength(1);
    const [player] = await db
      .select()
      .from(players)
      .where(eq(players.id, seeded.playerId));
    expect(player).toMatchObject({
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
      sppTotal: 8,
      unspentSpp: 2,
      sppAdjustment: 8,
      status: 'active',
    });
    expect(await storedRows()).toEqual([
      {
        skillId: seeded.blockId,
        source: 'starting',
        advancementOrder: null,
        orderConfirmed: false,
      },
      {
        skillId: seeded.dodgeId,
        source: 'chosen',
        advancementOrder: 1,
        orderConfirmed: true,
      },
    ]);
  });

  it('numbers the paid advancements around a free extra, and answers unchanged on a re-run', async () => {
    // Dodge is paid advancement 1 (6 SPP) and the AG increase paid
    // advancement 2 (20 SPP); Hatred is free by name, so 4 of 30 is unspent.
    const mixed = entry({
      characteristics: {
        move: 6,
        strength: 3,
        agility: 2,
        passing: 4,
        armour: 9,
      },
      sppTotal: 30,
      unspentSpp: 4,
      advancements: [
        {
          kind: 'skill',
          skillId: seeded.dodgeId,
          attributeValue: null,
          source: 'chosen',
          isFreeExtra: false,
        },
        {
          kind: 'skill',
          skillId: seeded.hatredId,
          attributeValue: 'Dwarf',
          source: 'chosen',
          isFreeExtra: false,
        },
        { kind: 'characteristic', characteristic: 'AG' },
      ],
    });

    await expect(fill(mixed)).resolves.toEqual({
      playerId: seeded.playerId,
      outcome: 'filled',
    });
    const rows = await db
      .select({
        skillId: playerAdvancements.skillId,
        characteristic: playerAdvancements.characteristic,
        isFreeExtra: playerAdvancements.isFreeExtra,
        advancementOrder: playerAdvancements.advancementOrder,
        orderConfirmed: playerAdvancements.orderConfirmed,
      })
      .from(playerAdvancements)
      .where(eq(playerAdvancements.playerId, seeded.playerId))
      .orderBy(asc(playerAdvancements.id));
    expect(rows).toEqual([
      {
        skillId: seeded.blockId,
        characteristic: null,
        isFreeExtra: false,
        advancementOrder: null,
        orderConfirmed: false,
      },
      {
        skillId: seeded.dodgeId,
        characteristic: null,
        isFreeExtra: false,
        advancementOrder: 1,
        orderConfirmed: true,
      },
      {
        skillId: seeded.hatredId,
        characteristic: null,
        isFreeExtra: true,
        advancementOrder: 2,
        orderConfirmed: false,
      },
      {
        skillId: null,
        characteristic: 'AG',
        isFreeExtra: false,
        advancementOrder: 2,
        orderConfirmed: true,
      },
    ]);
    const firstPlayer = await storedPlayer();

    await expect(fill(mixed)).resolves.toEqual({
      playerId: seeded.playerId,
      outcome: 'unchanged',
    });
    expect(await storedPlayer()).toEqual(firstPlayer);
  });

  it('answers unchanged when the same entry is applied again', async () => {
    await fill(entry());
    const firstPlayer = await storedPlayer();
    const firstRows = await storedRows();

    await expect(fill(entry())).resolves.toEqual({
      playerId: seeded.playerId,
      outcome: 'unchanged',
    });
    expect(await storedPlayer()).toEqual(firstPlayer);
    expect(await storedRows()).toEqual(firstRows);
    expect(firstRows).toHaveLength(2);
  });

  it('keeps the filled status through an upsert that omits it', async () => {
    await fill(entry());

    // The shape the bulk TP import sends for a player whose TP entry has no
    // status: no status, and the total deferred to the SPP sync.
    await playersService.upsert({
      name: 'Incomplete',
      teamEraId: seeded.teamEraId,
      positionId: seeded.positionId,
      externalIds: [
        { externalSystemId: seeded.tpSystemId, externalId: '586220' },
      ],
    });

    expect((await storedPlayer()).status).toBe('active');
    expect(await hasMissingData()).toBe(false);
  });

  it('refuses a different entry once the player is complete', async () => {
    await fill(entry());
    const playerBefore = await storedPlayer();
    const rowsBefore = await storedRows();

    await expect(fill(entry({ status: 'dead' }))).rejects.toThrow(
      IncompletePlayerFillError,
    );
    expect(await storedPlayer()).toEqual(playerBefore);
    expect(await storedRows()).toEqual(rowsBefore);
  });

  it('refuses an entry that contradicts a stored value, writing nothing', async () => {
    await db
      .update(players)
      .set({ move: 5 })
      .where(eq(players.id, seeded.playerId));
    const before = await storedPlayer();
    expect(before.move).toBe(5);

    await expect(fill(entry())).rejects.toThrow(IncompletePlayerFillError);
    expect(await storedPlayer()).toEqual(before);
    expect(await storedRows()).toEqual([]);
  });

  it('refuses advancements the reported spend does not allow, writing nothing', async () => {
    const before = await storedPlayer();
    await expect(fill(entry({ unspentSpp: 0 }))).rejects.toThrow(
      IncompletePlayerFillError,
    );

    expect(await storedPlayer()).toEqual(before);
    expect(await storedRows()).toEqual([]);
    expect(await hasMissingData()).toBe(true);
  });

  it('refuses a skill listed both as starting and gained, writing nothing', async () => {
    const before = await storedPlayer();
    await expect(
      fill(
        entry({
          startingSkills: [{ skillId: seeded.dodgeId, attributeValue: null }],
        }),
      ),
    ).rejects.toThrow(SkillValidationError);
    expect(await storedPlayer()).toEqual(before);
    expect(await storedRows()).toEqual([]);
  });

  it('refuses a missing PA under a rules set with Passing, writing nothing', async () => {
    const before = await storedPlayer();
    await expect(
      fill(
        entry({
          characteristics: {
            move: 6,
            strength: 3,
            agility: 3,
            passing: null,
            armour: 9,
          },
        }),
      ),
    ).rejects.toThrow(CharacteristicFormatMismatchError);
    expect(await storedPlayer()).toEqual(before);
    expect(await storedRows()).toEqual([]);
    expect(await hasMissingData()).toBe(true);
  });

  const reducedArmour = () =>
    entry({
      characteristics: {
        move: 6,
        strength: 3,
        agility: 3,
        passing: 4,
        armour: 8,
      },
    });

  it('records the lasting reduction a fill leaves on the line', async () => {
    await fill(reducedArmour());

    expect(await storedPlayer()).toMatchObject({
      armour: 8,
      moveReductionCount: 0,
      strengthReductionCount: 0,
      agilityReductionCount: 0,
      passingReductionCount: 0,
      armourReductionCount: 1,
      nigglingInjuryCount: 0,
      missNextGame: false,
    });
  });

  it('replaces a filled reduction when a later import finds it healed', async () => {
    await fill(reducedArmour());
    expect(await storedPlayer()).toMatchObject({
      armour: 8,
      armourReductionCount: 1,
    });

    // The shape the TP import sends for a player his team's roster lists.
    await importPlayer({
      name: 'Incomplete',
      teamEraId: seeded.teamEraId,
      positionId: seeded.positionId,
      status: 'active',
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
      rulesSetId: seeded.rulesSetId,
      missNextGame: false,
      nigglingInjuryCount: 0,
      moveReductionCount: 0,
      strengthReductionCount: 0,
      agilityReductionCount: 0,
      passingReductionCount: 0,
      armourReductionCount: 0,
      externalIds: [
        { externalSystemId: seeded.tpSystemId, externalId: '586220' },
      ],
    });

    expect(await storedPlayer()).toMatchObject({
      armour: 9,
      armourReductionCount: 0,
    });
    expect(await hasMissingData()).toBe(false);
  });

  it('keeps a filled reduction through an import that reports no injury state', async () => {
    await fill(reducedArmour());

    // The shape sent for a player only match files show.
    await importPlayer({
      name: 'Incomplete',
      teamEraId: seeded.teamEraId,
      positionId: seeded.positionId,
      status: 'retired',
      externalIds: [
        { externalSystemId: seeded.tpSystemId, externalId: '586220' },
      ],
    });

    expect(await storedPlayer()).toMatchObject({
      armour: 8,
      armourReductionCount: 1,
    });
  });

  it('records the reductions of a player filled without them, once', async () => {
    await fill(reducedArmour());
    await db
      .update(players)
      .set({ armourReductionCount: 0 })
      .where(eq(players.id, seeded.playerId));

    await expect(
      reductionsRecord.record({ playerId: seeded.playerId }),
    ).resolves.toEqual({ playerId: seeded.playerId, outcome: 'recorded' });
    expect((await storedPlayer()).armourReductionCount).toBe(1);
    await expect(
      reductionsRecord.record({ playerId: seeded.playerId }),
    ).resolves.toEqual({ playerId: seeded.playerId, outcome: 'unchanged' });
  });

  it('refuses to record the reductions of a player still incomplete', async () => {
    await expect(
      reductionsRecord.record({ playerId: seeded.playerId }),
    ).rejects.toThrow(IncompletePlayerFillError);
  });
});

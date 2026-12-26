import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  advancementCosts,
  eq,
  eraRulesSets,
  playerAdvancements,
  players,
  positionRulesSets,
  positionRulesSetSkillCategories,
  positions,
  rulesSets,
  skillRulesSets,
  skills,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { AdvancementKind } from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AdvancementsQueriesModule } from '../src/advancements/advancements-queries.module';
import { PlayerUnspentSppService } from '../src/advancements/player-unspent-spp.service';
import { makeDbModule } from './db-module';
import { connectTestDb, insertOne } from './e2e-database';
import { joinEra, seedLeague, seedTeam } from './match-fixtures';

const BB2020_COSTS: [AdvancementKind, number[]][] = [
  ['random_primary_skill', [3, 4, 6, 8, 10, 15]],
  ['chosen_primary_skill', [6, 8, 12, 16, 20, 30]],
  ['random_secondary_skill', [6, 8, 12, 16, 20, 30]],
  ['chosen_secondary_skill', [12, 14, 18, 22, 26, 40]],
  ['random_characteristic', [18, 20, 24, 28, 32, 50]],
];

/**
 * A BB2020 lineman with 30 SPP and two chosen skills: Block is primary,
 * Mighty Blow primary or secondary (the position has no access row for
 * strength), so he has spent 14 to 20. And a star player.
 */
async function seed(db: Db): Promise<{ typed: number; star: number }> {
  const { eraId } = await seedLeague(db, 'A');
  const teamEraId = await joinEra(db, await seedTeam(db, 'Team'), eraId);
  const bb2020 = await insertOne(
    db.insert(rulesSets).values({ name: 'BB2020' }).returning(),
  );
  await db.insert(eraRulesSets).values({ eraId, rulesSetId: bb2020.id });
  await db.insert(advancementCosts).values(
    BB2020_COSTS.flatMap(([advancementKind, sppCosts]) =>
      sppCosts.map((sppCost, index) => ({
        rulesSetId: bb2020.id,
        advancementNumber: index + 1,
        advancementKind,
        sppCost,
      })),
    ),
  );
  const [block, mightyBlow] = await db
    .insert(skills)
    .values([{ name: 'Block' }, { name: 'Mighty Blow' }])
    .returning();
  await db.insert(skillRulesSets).values([
    { skillId: defined(block).id, rulesSetId: bb2020.id, category: 'general' },
    {
      skillId: defined(mightyBlow).id,
      rulesSetId: bb2020.id,
      category: 'strength',
    },
  ]);
  const [lineman, starPosition] = await db
    .insert(positions)
    .values([
      { name: 'Lineman', isStarPlayer: false },
      { name: 'Griff Oberwald', isStarPlayer: true },
    ])
    .returning();
  const linemanBb2020 = await insertOne(
    db
      .insert(positionRulesSets)
      .values({
        positionId: defined(lineman).id,
        rulesSetId: bb2020.id,
        move: 6,
        strength: 3,
        agility: 3,
        passing: 4,
        armour: 9,
      })
      .returning(),
  );
  await db.insert(positionRulesSetSkillCategories).values({
    positionRulesSetId: linemanBb2020.id,
    skillCategory: 'general',
    access: 'primary',
  });
  const [typed, star] = await db
    .insert(players)
    .values([
      {
        name: 'Typed',
        teamEraId,
        positionId: defined(lineman).id,
        sppTotal: 30,
      },
      {
        name: 'Star',
        teamEraId,
        positionId: defined(starPosition).id,
        sppTotal: 100,
      },
    ])
    .returning();
  await db.insert(playerAdvancements).values(
    [block, mightyBlow].map((skill) => ({
      playerId: defined(typed).id,
      skillId: defined(skill).id,
      source: 'chosen' as const,
    })),
  );
  return { typed: defined(typed).id, star: defined(star).id };
}

describe('PlayerUnspentSppService (real Postgres)', () => {
  let db: Db;
  let service: PlayerUnspentSppService;
  let seeded: { typed: number; star: number };

  const store = (unspentSpp: number) =>
    db.update(players).set({ unspentSpp }).where(eq(players.id, seeded.typed));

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
      imports: [makeDbModule(db), AdvancementsQueriesModule],
    }).compile();
    service = moduleRef.get(PlayerUnspentSppService);
  });

  it('keeps the modelled range when nothing is stored', async () => {
    expect(await service.forPlayer(seeded.typed)).toEqual({
      status: 'known',
      totalSpp: 30,
      advancementsGained: 2,
      spentMin: 14,
      spentMax: 20,
      unspentMin: 10,
      unspentMax: 16,
      cheapestNextCost: 6,
      coversAnother: 'yes',
      storedVerdict: 'none_stored',
      storedUnspentSpp: null,
    });
  });

  it('settles a player to the stored figure inside the modelled range', async () => {
    await store(12);

    expect(await service.forPlayer(seeded.typed)).toEqual({
      status: 'known',
      totalSpp: 30,
      advancementsGained: 2,
      spentMin: 18,
      spentMax: 18,
      unspentMin: 12,
      unspentMax: 12,
      cheapestNextCost: 6,
      coversAnother: 'yes',
      storedVerdict: 'settled',
      storedUnspentSpp: 12,
    });
  });

  it('keeps the range and flags a stored figure outside it', async () => {
    await store(25);

    expect(await service.forPlayer(seeded.typed)).toMatchObject({
      unspentMin: 10,
      unspentMax: 16,
      storedVerdict: 'outside_range',
      storedUnspentSpp: 25,
    });
  });

  it('answers a batch, leaving out a player that does not exist', async () => {
    const missing = Math.max(seeded.typed, seeded.star) + 1000;

    const results = await service.forPlayers([
      seeded.typed,
      seeded.star,
      missing,
    ]);

    expect(results.size).toBe(2);
    expect(results.get(seeded.typed)).toMatchObject({ status: 'known' });
    expect(results.get(seeded.star)).toEqual({
      status: 'unknown',
      reason: 'star_player',
    });
    expect(await service.forPlayer(missing)).toBeUndefined();
  });
});

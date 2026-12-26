import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  competitionGroups,
  competitions,
  DB,
  eq,
  eras,
  leagues,
  playerAdvancements,
  players,
  positions,
  races,
  skills,
  teamEras,
  teams,
  trophies,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { UnspentSppDecisionService } from '../src/advancements/unspent-spp-decision.service';
import { CharacteristicAdvancementPlannerService } from '../src/player-skills/characteristic-advancement-planner.service';
import { PaidAdvancementSlotsService } from '../src/player-skills/paid-advancement-slots.service';
import { PlayerAdvancementSyncPlannerService } from '../src/player-skills/player-advancement-sync-planner.service';
import { PlayerSkillsService } from '../src/player-skills/player-skills.service';
import { TrophyAwardsService } from '../src/trophy-awards/trophy-awards.service';
import { connectTestDb, insertOne } from './e2e-database';

interface Fixtures {
  competitionId: number;
  playerId: number;
  trophyIds: [number, number];
  tentaclesId: number;
  twoHeadsId: number;
  hatredId: number;
}

/** A player holding gained rows of three skills, none yet flagged free. */
async function seed(db: Db): Promise<Fixtures> {
  const league = await insertOne(
    db.insert(leagues).values({ name: 'Test League' }).returning(),
  );
  const era = await insertOne(
    db
      .insert(eras)
      .values({
        name: 'Test Era',
        leagueId: league.id,
        startDate: '2020-01-01',
      })
      .returning(),
  );
  const coach = await insertOne(
    db.insert(coaches).values({ name: 'Test Coach' }).returning(),
  );
  const race = await insertOne(
    db.insert(races).values({ name: 'Test Race' }).returning(),
  );
  const team = await insertOne(
    db
      .insert(teams)
      .values({ name: 'Test Team', raceId: race.id, coachId: coach.id })
      .returning(),
  );
  const teamEra = await insertOne(
    db.insert(teamEras).values({ teamId: team.id, eraId: era.id }).returning(),
  );
  const group = await insertOne(
    db
      .insert(competitionGroups)
      .values({
        name: 'Major Season',
        leagueId: league.id,
        namePattern: '^Major Season\\s*\\d+$',
      })
      .returning(),
  );
  const competition = await insertOne(
    db
      .insert(competitions)
      .values({
        name: 'Season 1',
        type: 'season',
        eraId: era.id,
        competitionGroupId: group.id,
        startDate: '2020-02-01',
      })
      .returning(),
  );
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
        name: 'Test Player',
        teamEraId: teamEra.id,
        positionId: position.id,
      })
      .returning(),
  );
  const trophyIds: number[] = [];
  for (const name of ['Most Valuable Player', 'Best Newcomer']) {
    const trophy = await insertOne(
      db
        .insert(trophies)
        .values({
          name,
          recipientKind: 'player',
          sortOrder: 2000,
          competitionGroupId: group.id,
          leagueId: null,
          awardRuleKind: 'manual',
          awardProcedure: 'Voted on by all coaches after the season.',
        })
        .returning(),
    );
    trophyIds.push(trophy.id);
  }
  const tentacles = await insertOne(
    db.insert(skills).values({ name: 'Tentacles' }).returning(),
  );
  const twoHeads = await insertOne(
    db.insert(skills).values({ name: 'Two Heads' }).returning(),
  );
  const hatred = await insertOne(
    db.insert(skills).values({ name: 'Hatred' }).returning(),
  );
  for (const skill of [tentacles, twoHeads, hatred]) {
    await db.insert(playerAdvancements).values({
      playerId: player.id,
      skillId: skill.id,
      source: 'chosen',
      attributeValue: null,
      advancementOrder: 1,
    });
  }
  return {
    competitionId: competition.id,
    playerId: player.id,
    trophyIds: [defined(trophyIds[0]), defined(trophyIds[1])],
    tentaclesId: tentacles.id,
    twoHeadsId: twoHeads.id,
    hatredId: hatred.id,
  };
}

describe('Changing a trophy award granted skill (real Postgres)', () => {
  let db: Db;
  let service: TrophyAwardsService;
  let fixtures: Fixtures;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    fixtures = await seed(db);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TrophyAwardsService,
        PlayerSkillsService,
        PlayerAdvancementSyncPlannerService,
        CharacteristicAdvancementPlannerService,
        PaidAdvancementSlotsService,
        { provide: DB, useValue: db },
        {
          provide: UnspentSppDecisionService,
          useValue: mock<UnspentSppDecisionService>(),
        },
      ],
    }).compile();
    service = moduleRef.get(TrophyAwardsService);
  });

  async function freeSkillIds(): Promise<number[]> {
    const rows = await db.select().from(playerAdvancements);
    return rows
      .filter((row) => row.isFreeExtra)
      .flatMap((row) => (row.skillId === null ? [] : [row.skillId]))
      .sort((a, b) => a - b);
  }

  function award(
    trophyIndex: 0 | 1,
    grantedSkillId?: number | null,
  ): Parameters<TrophyAwardsService['upsert']>[0] {
    return {
      trophyId: fixtures.trophyIds[trophyIndex],
      competitionId: fixtures.competitionId,
      playerId: fixtures.playerId,
      grantedSkillId,
    };
  }

  it('marks the granted skill free on a new award', async () => {
    await service.upsert(award(0, fixtures.tentaclesId));

    expect(await freeSkillIds()).toEqual([fixtures.tentaclesId]);
  });

  it('unmarks the old skill and marks the new one when the skill changes', async () => {
    await service.upsert(award(0, fixtures.tentaclesId));

    await service.upsert(award(0, fixtures.twoHeadsId));

    expect(await freeSkillIds()).toEqual([fixtures.twoHeadsId]);
  });

  it('unmarks the old skill when the skill is cleared', async () => {
    await service.upsert(award(0, fixtures.tentaclesId));

    await service.upsert(award(0, null));

    expect(await freeSkillIds()).toEqual([]);
  });

  it('keeps the old skill free while another award of the player grants it', async () => {
    await service.upsert(award(0, fixtures.tentaclesId));
    await service.upsert(award(1, fixtures.tentaclesId));

    await service.upsert(award(0, fixtures.twoHeadsId));

    expect(await freeSkillIds()).toEqual(
      [fixtures.tentaclesId, fixtures.twoHeadsId].sort((a, b) => a - b),
    );
  });

  it('never unmarks Hatred, which is free by its own rule', async () => {
    await service.upsert(award(0, fixtures.hatredId));
    await db
      .update(playerAdvancements)
      .set({ isFreeExtra: true })
      .where(eq(playerAdvancements.skillId, fixtures.hatredId));

    await service.upsert(award(0, null));

    expect(await freeSkillIds()).toEqual([fixtures.hatredId]);
  });
});

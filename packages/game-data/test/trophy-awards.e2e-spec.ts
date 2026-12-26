import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  competitionGroups,
  competitions,
  DB,
  eras,
  leagues,
  players,
  positions,
  races,
  skills,
  teamEras,
  teams,
  trophies,
  trophyAwards,
  trophyAwardsHistory,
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
import { PlayerSkillsService } from '../src/player-skills/player-skills.service';
import { TrophyAwardsService } from '../src/trophy-awards/trophy-awards.service';
import { connectTestDb, insertOne } from './e2e-database';

interface TrophyFixtures {
  competitionId: number;
  teamEraId: number;
  playerId: number;
  playerTrophyId: number;
  teamTrophyId: number;
  skillId: number;
}

/**
 * The minimum real rows a trophy award points at, inserted in
 * foreign-key order. There is no fixture-builder framework on purpose: each
 * e2e spec seeds exactly what it needs, inline.
 */
async function seedTrophyFixtures(db: Db): Promise<TrophyFixtures> {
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
  const playerTrophy = await insertOne(
    db
      .insert(trophies)
      .values({
        name: 'Most Valuable Player',
        recipientKind: 'player',
        sortOrder: 2000,
        competitionGroupId: group.id,
        leagueId: null,
        awardRuleKind: 'manual',
        awardProcedure: 'Voted on by all coaches after the season.',
      })
      .returning(),
  );
  const teamTrophy = await insertOne(
    db
      .insert(trophies)
      .values({
        name: '1st Place',
        recipientKind: 'team',
        sortOrder: 1000,
        competitionGroupId: group.id,
        leagueId: null,
        awardRuleKind: 'manual',
        awardProcedure: 'Taken from the season standings.',
      })
      .returning(),
  );
  const skill = await insertOne(
    db.insert(skills).values({ name: 'Tentacles' }).returning(),
  );

  return {
    competitionId: competition.id,
    teamEraId: teamEra.id,
    playerId: player.id,
    playerTrophyId: playerTrophy.id,
    teamTrophyId: teamTrophy.id,
    skillId: skill.id,
  };
}

describe('TrophyAwardsService.upsert (real Postgres)', () => {
  let db: Db;
  let service: TrophyAwardsService;
  let fixtures: TrophyFixtures;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    fixtures = await seedTrophyFixtures(db);
    // The same Test.createTestingModule shape every other spec uses; the only
    // deviation from CLAUDE.md's "Testing services" section is that DB is
    // given a real migrated Db instead of mockDb(), which is the whole point
    // of an e2e spec. Direct instantiation stays forbidden.
    const moduleRef = await Test.createTestingModule({
      providers: [
        TrophyAwardsService,
        { provide: DB, useValue: db },
        {
          provide: UnspentSppDecisionService,
          useValue: mock<UnspentSppDecisionService>(),
        },
        {
          provide: PlayerSkillsService,
          useValue: mock<PlayerSkillsService>(),
        },
      ],
    }).compile();
    service = moduleRef.get(TrophyAwardsService);
  });

  it('records a player award once and returns the same row on re-award', async () => {
    const data = {
      trophyId: fixtures.playerTrophyId,
      competitionId: fixtures.competitionId,
      teamEraId: fixtures.teamEraId,
      playerId: fixtures.playerId,
    };

    const first = await service.upsert(data);
    expect(first.created).toBe(true);

    // The re-import case: when the same award is upserted twice, the second
    // insert really does conflict with the natural-key unique constraint
    // inside Postgres, and the service reads the existing row back instead of
    // erroring.
    const second = await service.upsert(data);
    expect(second.created).toBe(false);
    expect(second.trophyAward.id).toBe(first.trophyAward.id);

    const rows = await db.select().from(trophyAwards);
    expect(rows).toHaveLength(1);
  });

  it('leaves no orphaned history row behind when the re-award conflicts', async () => {
    const data = {
      trophyId: fixtures.playerTrophyId,
      competitionId: fixtures.competitionId,
      teamEraId: fixtures.teamEraId,
      playerId: fixtures.playerId,
    };

    await service.upsert(data);
    await service.upsert(data);

    // The BEFORE INSERT versioning trigger fires for the losing insert too;
    // because the statement raises the unique violation itself, Postgres rolls
    // the trigger's write back with it. A history row surviving here would be
    // orphaned: its deferred FK back to trophy_awards.id would have nothing to
    // point at, failing the re-import's transaction at commit.
    const history = await db.select().from(trophyAwardsHistory);
    expect(history).toHaveLength(1);
    expect(defined(history[0]).id).toBe(
      defined((await db.select().from(trophyAwards))[0]).id,
    );
  });

  it('dedups a team award, whose playerId is null, via NULLS NOT DISTINCT', async () => {
    const data = {
      trophyId: fixtures.teamTrophyId,
      competitionId: fixtures.competitionId,
      teamEraId: fixtures.teamEraId,
      playerId: null,
    };

    const first = await service.upsert(data);
    const second = await service.upsert(data);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.trophyAward.id).toBe(first.trophyAward.id);
    expect(await db.select().from(trophyAwards)).toHaveLength(1);
  });

  it('keeps a curated granted skill when an importer re-upserts the award without one', async () => {
    const base = {
      trophyId: fixtures.playerTrophyId,
      competitionId: fixtures.competitionId,
      playerId: fixtures.playerId,
    };

    // Importer first, curation second, importer again: order must not matter.
    await service.upsert(base);
    const curated = await service.upsert({
      ...base,
      grantedSkillId: fixtures.skillId,
    });
    const reimported = await service.upsert(base);

    expect(curated.trophyAward.grantedSkillId).toBe(fixtures.skillId);
    expect(reimported.trophyAward.grantedSkillId).toBe(fixtures.skillId);
    const rows = await db.select().from(trophyAwards);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.grantedSkillId).toBe(fixtures.skillId);
    // One history version for the insert, one for the overlay update.
    expect(await db.select().from(trophyAwardsHistory)).toHaveLength(2);
  });

  it('stores a granted skill on a freshly inserted award', async () => {
    const result = await service.upsert({
      trophyId: fixtures.playerTrophyId,
      competitionId: fixtures.competitionId,
      playerId: fixtures.playerId,
      grantedSkillId: fixtures.skillId,
    });

    expect(result.created).toBe(true);
    expect(result.trophyAward.grantedSkillId).toBe(fixtures.skillId);
  });
});

import type { Db } from '@blood-bowl-tracker/db';
import {
  coaches,
  DB,
  eras,
  externalSystems,
  leagues,
  races,
  teamEraExternalIds,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TeamNameCasingService } from '../src/teams/team-name-casing.service';
import { TeamsService } from '../src/teams/teams.service';
import { connectTestDb, insertOne } from './e2e-database';

/** Team-era external ids against real Postgres. */

interface Fixtures {
  systemId: number;
  eraA: number;
  eraB: number;
  raceId: number;
  coachId: number;
}

describe('team-era external ids (real Postgres)', () => {
  let db: Db;
  let service: TeamsService;
  let f: Fixtures;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const system = await insertOne(
      db
        .insert(externalSystems)
        .values({ name: 'Source', category: 'imported_data_source' })
        .returning(),
    );
    const league = await insertOne(
      db.insert(leagues).values({ name: 'Fixture League' }).returning(),
    );
    const [eraA, eraB] = await db
      .insert(eras)
      .values([
        { name: 'Era A', leagueId: league.id, startDate: '2020-01-01' },
        { name: 'Era B', leagueId: league.id, startDate: '2021-01-01' },
      ])
      .returning();
    const race = await insertOne(
      db.insert(races).values({ name: 'Fixture Race' }).returning(),
    );
    const coach = await insertOne(
      db.insert(coaches).values({ name: 'Coach' }).returning(),
    );
    f = {
      systemId: system.id,
      eraA: defined(eraA).id,
      eraB: defined(eraB).id,
      raceId: race.id,
      coachId: coach.id,
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsService,
        TeamNameCasingService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(TeamsService);
  });

  it('records the ids on the team era and keeps them on a re-run', async () => {
    const payload = {
      name: 'Team',
      raceId: f.raceId,
      coachId: f.coachId,
      eras: [f.eraA],
      eraExternalIds: [
        { externalSystemId: f.systemId, externalId: 'roster-a' },
      ],
      externalIds: [{ externalSystemId: f.systemId, externalId: 'team' }],
    };
    const { team } = await service.upsert(payload);
    await service.upsert(payload);

    const rows = await db.select().from(teamEraExternalIds);
    expect(rows.map((r) => [r.teamEraId, r.externalId])).toEqual([
      [defined(team.eras[0]).id, 'roster-a'],
    ]);
  });

  it('keeps each era its own ids', async () => {
    const base = {
      name: 'Team',
      raceId: f.raceId,
      coachId: f.coachId,
      externalIds: [{ externalSystemId: f.systemId, externalId: 'team' }],
    };
    await service.upsert({
      ...base,
      eras: [f.eraA],
      eraExternalIds: [
        { externalSystemId: f.systemId, externalId: 'roster-a' },
      ],
    });
    const { team } = await service.upsert({
      ...base,
      eras: [f.eraB],
      eraExternalIds: [
        { externalSystemId: f.systemId, externalId: 'roster-b' },
      ],
    });

    const byEra = new Map(team.eras.map((e) => [e.id, e.eraId]));
    const rows = await db.select().from(teamEraExternalIds);
    expect(
      rows.map((r) => [byEra.get(r.teamEraId), r.externalId]).sort(),
    ).toEqual([
      [f.eraA, 'roster-a'],
      [f.eraB, 'roster-b'],
    ]);
  });

  it('skips an id another team era already has, keeping the import going', async () => {
    const base = {
      name: 'Team',
      raceId: f.raceId,
      coachId: f.coachId,
      externalIds: [{ externalSystemId: f.systemId, externalId: 'team' }],
      eraExternalIds: [
        { externalSystemId: f.systemId, externalId: 'roster-a' },
      ],
    };
    const first = await service.upsert({ ...base, eras: [f.eraA] });

    await expect(
      service.upsert({ ...base, eras: [f.eraB] }),
    ).resolves.toBeDefined();

    const byEra = new Map(first.team.eras.map((e) => [e.id, e.eraId]));
    const rows = await db.select().from(teamEraExternalIds);
    expect(rows.map((r) => [byEra.get(r.teamEraId), r.externalId])).toEqual([
      [f.eraA, 'roster-a'],
    ]);
  });

  it('records an id requested twice once instead of failing the insert', async () => {
    const duplicated = { externalSystemId: f.systemId, externalId: 'roster-a' };
    const { team } = await service.upsert({
      name: 'Team',
      raceId: f.raceId,
      coachId: f.coachId,
      eras: [f.eraA],
      eraExternalIds: [duplicated, duplicated],
      externalIds: [{ externalSystemId: f.systemId, externalId: 'team' }],
    });

    const rows = await db.select().from(teamEraExternalIds);
    expect(rows.map((r) => [r.teamEraId, r.externalId])).toEqual([
      [defined(team.eras[0]).id, 'roster-a'],
    ]);
  });
});

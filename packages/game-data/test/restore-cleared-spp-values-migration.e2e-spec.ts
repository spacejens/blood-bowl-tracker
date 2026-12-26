/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Db, NewMatchEvent } from '@blood-bowl-tracker/db';
import {
  eq,
  eraRulesSets,
  externalSystems,
  inArray,
  matches,
  matchEventExternalIds,
  matchEvents,
  matchEventsHistory,
  players,
  positions,
  races,
  rulesSets,
  sppAwardValues,
  sql,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { connectTestDb, insertOne } from './e2e-database';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

const MIGRATIONS_DIR = join(__dirname, '../../db/migrations');

async function runMigration(db: Db): Promise<void> {
  const folder = readdirSync(MIGRATIONS_DIR).find((name) =>
    name.endsWith('_restore_cleared_spp_values'),
  );
  if (folder === undefined) {
    throw new Error('No restore_cleared_spp_values migration was found.');
  }
  await db.execute(
    sql.raw(
      readFileSync(join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf-8'),
    ),
  );
}

interface Seeded {
  matchId: number;
  bblSystemId: number;
  tpSystemId: number;
  /** A player of a race with no award row of its own. */
  baselinePlayerId: number;
  /** A player of a race whose touchdown award overrides the baseline. */
  overridePlayerId: number;
}

async function seed(db: Db): Promise<Seeded> {
  const { competitionId, teamEraIds } = await seedMatchFixtures(db);
  const [bblSystem, tpSystem] = await db
    .insert(externalSystems)
    .values([
      { name: 'tloeg.bbleague.se', category: 'imported_data_source' },
      { name: 'tourplay.net', category: 'imported_data_source' },
    ])
    .returning();
  const match = await insertOne(
    db
      .insert(matches)
      .values({ competitionId, name: 'Match', category: 'normal' })
      .returning(),
  );

  const [baselineTeamEra, overrideTeamEra] = await db
    .select()
    .from(teamEras)
    .where(inArray(teamEras.id, teamEraIds))
    .orderBy(teamEras.id);
  const overrideRace = await insertOne(
    db.insert(races).values({ name: 'Override Race' }).returning(),
  );
  await db
    .update(teams)
    .set({ raceId: overrideRace.id })
    .where(eq(teams.id, defined(overrideTeamEra).teamId));

  const [rulesSet, otherRulesSet] = await db
    .insert(rulesSets)
    .values([{ name: 'Era Rules' }, { name: 'Other Rules' }])
    .returning();
  const eraRulesSetId = defined(rulesSet).id;
  await db.insert(eraRulesSets).values({
    eraId: defined(baselineTeamEra).eraId,
    rulesSetId: eraRulesSetId,
  });
  await db.insert(sppAwardValues).values([
    { rulesSetId: eraRulesSetId, actionType: 'touchdown', sppValue: 3 },
    {
      rulesSetId: eraRulesSetId,
      raceId: overrideRace.id,
      actionType: 'touchdown',
      sppValue: 2,
    },
    {
      rulesSetId: defined(otherRulesSet).id,
      actionType: 'completion',
      sppValue: 1,
    },
  ]);

  const position = await insertOne(
    db
      .insert(positions)
      .values({ name: 'Lineman', isStarPlayer: false })
      .returning(),
  );
  const [baselinePlayer, overridePlayer] = await db
    .insert(players)
    .values([
      {
        name: 'Baseline',
        teamEraId: defined(baselineTeamEra).id,
        positionId: position.id,
      },
      {
        name: 'Override',
        teamEraId: defined(overrideTeamEra).id,
        positionId: position.id,
      },
    ])
    .returning();
  return {
    matchId: match.id,
    bblSystemId: defined(bblSystem).id,
    tpSystemId: defined(tpSystem).id,
    baselinePlayerId: defined(baselinePlayer).id,
    overridePlayerId: defined(overridePlayer).id,
  };
}

describe('restore_cleared_spp_values migration (real Postgres)', () => {
  let db: Db;
  let ids: Seeded;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    ids = await seed(db);
  });

  /** Stores one event with an external id in `systemId`; returns its id. */
  async function addEvent(
    values: Omit<NewMatchEvent, 'matchId'>,
    systemId = ids.bblSystemId,
  ): Promise<number> {
    const event = await insertOne(
      db
        .insert(matchEvents)
        .values({ matchId: ids.matchId, ...values })
        .returning(),
    );
    await db.insert(matchEventExternalIds).values({
      matchEventId: event.id,
      externalSystemId: systemId,
      externalId: `event-${event.id}`,
    });
    return event.id;
  }

  async function sppValueOf(eventId: number): Promise<number | null> {
    const event = defined(
      (
        await db.select().from(matchEvents).where(eq(matchEvents.id, eventId))
      )[0],
    );
    return event.sppValue;
  }

  it('fills a cleared value from the baseline award', async () => {
    const eventId = await addEvent({
      actingPlayerId: ids.baselinePlayerId,
      actionType: 'touchdown',
    });

    await runMigration(db);

    expect(await sppValueOf(eventId)).toBe(3);
  });

  it('prefers a race-specific award over the baseline', async () => {
    const eventId = await addEvent({
      actingPlayerId: ids.overridePlayerId,
      actionType: 'touchdown',
    });

    await runMigration(db);

    expect(await sppValueOf(eventId)).toBe(2);
  });

  it('keeps a value that is already stored', async () => {
    const eventId = await addEvent({
      actingPlayerId: ids.baselinePlayerId,
      actionType: 'touchdown',
      sppValue: 7,
    });

    await runMigration(db);

    expect(await sppValueOf(eventId)).toBe(7);
  });

  it('leaves a TP event alone', async () => {
    const eventId = await addEvent(
      { actingPlayerId: ids.baselinePlayerId, actionType: 'touchdown' },
      ids.tpSystemId,
    );

    await runMigration(db);

    expect(await sppValueOf(eventId)).toBeNull();
  });

  it('leaves a TP event alone when it also has a BBL external id', async () => {
    const eventId = await addEvent({
      actingPlayerId: ids.baselinePlayerId,
      actionType: 'touchdown',
    });
    await db.insert(matchEventExternalIds).values({
      matchEventId: eventId,
      externalSystemId: ids.tpSystemId,
      externalId: `tp-event-${eventId}`,
    });

    await runMigration(db);

    expect(await sppValueOf(eventId)).toBeNull();
  });

  it('leaves an event with no acting player alone', async () => {
    const eventId = await addEvent({ actionType: 'touchdown' });

    await runMigration(db);

    expect(await sppValueOf(eventId)).toBeNull();
  });

  it('leaves an action the rules set of the era has no award for alone', async () => {
    const eventId = await addEvent({
      actingPlayerId: ids.baselinePlayerId,
      actionType: 'completion',
    });

    await runMigration(db);

    expect(await sppValueOf(eventId)).toBeNull();
  });

  it('writes one history version, and none when run again', async () => {
    const eventId = await addEvent({
      actingPlayerId: ids.baselinePlayerId,
      actionType: 'touchdown',
    });

    await runMigration(db);
    await runMigration(db);

    const history = await db
      .select()
      .from(matchEventsHistory)
      .where(eq(matchEventsHistory.id, eventId));
    expect(history).toHaveLength(2);
  });

  it('does nothing on an empty database', async () => {
    await resetGameDataTables(db);

    await expect(runMigration(db)).resolves.toBeUndefined();
  });
});

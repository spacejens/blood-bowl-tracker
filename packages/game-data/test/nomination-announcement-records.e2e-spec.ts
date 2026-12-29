import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionNominations,
  competitions,
  DB,
  eq,
  matches,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { NominationStage } from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DecidingMatchesService } from '../src/nominations/deciding-matches.service';
import { NominatedTrophiesService } from '../src/nominations/nominated-trophies.service';
import { NominationAnnouncementRecordsService } from '../src/nominations/nomination-announcement-records.service';
import { NominationStagesService } from '../src/nominations/nomination-stages.service';
import { NominationVoteTallyService } from '../src/nominations/nomination-vote-tally.service';
import { connectTestDb } from './e2e-database';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

/**
 * Which stored states call for a message, and that each is claimed once,
 * against the real schema.
 */

const NOW = new Date('2026-12-28T12:00:00Z');
const GRACE_END = new Date('2026-12-28T14:00:00Z');

interface StoredState {
  stage: NominationStage;
  graceEndsAt?: Date;
  openAnnouncedAt?: Date;
  graceAnnouncedAt?: Date;
  resultAnnouncedAt?: Date;
}

describe('nomination announcement records (real Postgres)', () => {
  let db: Db;
  let service: NominationAnnouncementRecordsService;
  let competitionId: number;

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationAnnouncementRecordsService,
        NominationStagesService,
        DecidingMatchesService,
        NominatedTrophiesService,
        NominationVoteTallyService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(NominationAnnouncementRecordsService);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    ({ competitionId } = await seedMatchFixtures(db));
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  const store = async (state: StoredState): Promise<void> => {
    await db.insert(competitionNominations).values({ competitionId, ...state });
  };

  const dueKinds = async (now = NOW): Promise<string[]> =>
    (await service.due(now)).map((announcement) => announcement.kind);

  it.each<[string, StoredState, string[]]>([
    ['open', { stage: 'open' }, ['opening']],
    ['open and announced', { stage: 'open', openAnnouncedAt: NOW }, []],
    [
      'in grace, opening announced',
      { stage: 'grace', graceEndsAt: GRACE_END, openAnnouncedAt: NOW },
      ['last_call'],
    ],
    [
      'in grace, never announced',
      { stage: 'grace', graceEndsAt: GRACE_END },
      ['late_opening'],
    ],
    [
      'in grace and announced',
      { stage: 'grace', graceEndsAt: GRACE_END, graceAnnouncedAt: NOW },
      [],
    ],
    ['in grace, deadline reached', { stage: 'grace', graceEndsAt: NOW }, []],
    ['in voting', { stage: 'voting', graceEndsAt: GRACE_END }, []],
    ['awarded', { stage: 'awarded', graceEndsAt: GRACE_END }, ['result']],
    [
      'awarded and announced',
      { stage: 'awarded', graceEndsAt: GRACE_END, resultAnnouncedAt: NOW },
      [],
    ],
    ['unawarded', { stage: 'unawarded', graceEndsAt: GRACE_END }, []],
  ])('a competition %s is due %j', async (_name, state, kinds) => {
    await store(state);

    expect(await dueKinds()).toEqual(kinds);
  });

  it('leaves out an open competition whose deciding matches are played', async () => {
    await store({ stage: 'open' });
    await db
      .update(competitions)
      .set({ playoffPlaces: 2 })
      .where(eq(competitions.id, competitionId));
    await db.insert(matches).values({
      competitionId,
      name: 'Final',
      category: 'season_final',
      playedAt: new Date('2026-12-01T18:00:00Z'),
    });

    expect(await dueKinds()).toEqual([]);
  });

  it.each<StoredState>([
    { stage: 'open' },
    { stage: 'grace', graceEndsAt: GRACE_END, openAnnouncedAt: NOW },
    { stage: 'grace', graceEndsAt: GRACE_END },
    { stage: 'awarded', graceEndsAt: GRACE_END },
  ])('claims once, until released: %j', async (state) => {
    await store(state);
    const due = await service.due(NOW);
    const announcement = defined(due[0]);

    expect(await service.claim(announcement, NOW)).toBe(true);
    expect(await service.claim(announcement, NOW)).toBe(false);
    expect(await service.due(NOW)).toEqual([]);

    await service.release(announcement);
    expect(await service.due(NOW)).toEqual(due);
  });

  it('does not claim a message whose stage is over', async () => {
    await store({ stage: 'open' });
    const announcement = defined((await service.due(NOW))[0]);
    await db
      .update(competitionNominations)
      .set({ stage: 'grace', graceEndsAt: GRACE_END });

    expect(await service.claim(announcement, NOW)).toBe(false);
    expect(await dueKinds()).toEqual(['late_opening']);
  });
});

import { DB, eraEndEvents } from '@blood-bowl-tracker/db';
import {
  DrizzleQueryError,
  extractAllFilterValues,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { EraEndEventsService } from './era-end-events.service';

function uniqueViolation(): Error {
  const pgError = Object.assign(new Error('duplicate key'), {
    code: '23505',
    table_name: 'era_end_events',
    constraint_name: 'era_end_events_era_id_unique',
  });
  return new DrizzleQueryError('insert into "era_end_events" ...', [], pgError);
}

async function makeService(...outcomes: Parameters<typeof mockDb>) {
  const db = mockDb(...outcomes);
  const publisher = mock<GameEventPublisherService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      EraEndEventsService,
      { provide: DB, useValue: db.db },
      { provide: GameEventPublisherService, useValue: publisher },
    ],
  }).compile();
  return { service: moduleRef.get(EraEndEventsService), db, publisher };
}

describe('EraEndEventsService', () => {
  it('publishes era_ended for every ended unpublished era', async () => {
    const { service, db, publisher } = await makeService([
      { id: 3 },
      { id: 4 },
    ]);

    await expect(service.publishEndedEras('2026-12-11')).resolves.toBe(2);

    expect(db.transaction).toHaveBeenCalledTimes(2);
    expect(db.chains[1].values).toHaveBeenCalledWith({ eraId: 3 });
    expect(db.chains[2].values).toHaveBeenCalledWith({ eraId: 4 });
    expect(db.db.insert).toHaveBeenCalledWith(eraEndEvents);
    expect(publisher.publish).toHaveBeenCalledWith(
      { type: 'era_ended', payload: { eraId: 3 } },
      db.db,
    );
    expect(publisher.publish).toHaveBeenCalledWith(
      { type: 'era_ended', payload: { eraId: 4 } },
      db.db,
    );
  });

  it('selects eras ended before today without a bookkeeping row', async () => {
    const { service, db } = await makeService([]);

    await expect(service.publishEndedEras('2026-12-11')).resolves.toBe(0);

    const where = firstCallArg(db.chains[0].where);
    expect(extractAllFilterValues(where)).toContain('2026-12-11');
    const text = sqlText(where);
    expect(text).toContain('<');
    expect(text).toContain('not exists');
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('skips an era whose bookkeeping row a concurrent run wrote', async () => {
    const { service, publisher } = await makeService(
      [{ id: 3 }, { id: 4 }],
      uniqueViolation(),
    );

    await expect(service.publishEndedEras('2026-12-11')).resolves.toBe(1);

    expect(publisher.publish).toHaveBeenCalledTimes(1);
    expect(publisher.publish).toHaveBeenCalledWith(
      { type: 'era_ended', payload: { eraId: 4 } },
      expect.anything(),
    );
  });

  it('rethrows any other error', async () => {
    const { service } = await makeService(
      [{ id: 3 }],
      new Error('connection lost'),
    );

    await expect(service.publishEndedEras('2026-12-11')).rejects.toThrow(
      'connection lost',
    );
  });
});

import type { SQL } from '@blood-bowl-tracker/db';
import { DB, eras } from '@blood-bowl-tracker/db';
import {
  firstCallArg,
  mockDb,
  PgDialect,
} from '@blood-bowl-tracker/db/test-helpers';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { EraEndEventsService } from './era-end-events.service';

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
  it('publishes era_ended in era id order for every era it flagged', async () => {
    const { service, db, publisher } = await makeService([
      { id: 4 },
      { id: 3 },
    ]);

    await expect(service.publishEndedEras('2026-12-11')).resolves.toBe(2);

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.db.update).toHaveBeenCalledWith(eras);
    expect(db.chains[0]?.set).toHaveBeenCalledWith({ endEventPublished: true });
    expect(publisher.publish.mock.calls).toEqual([
      [{ type: 'era_ended', payload: { eraId: 3 } }, db.db],
      [{ type: 'era_ended', payload: { eraId: 4 } }, db.db],
    ]);
  });

  it('flags only eras ended before today whose event is unpublished', async () => {
    const { service, db } = await makeService([]);

    await service.publishEndedEras('2026-12-11');

    const query = new PgDialect().sqlToQuery(
      firstCallArg(defined(db.chains[0]).where) as SQL,
    );
    expect(query.sql).toBe(
      '(("game_data"."eras"."end_date" < $1) and ("game_data"."eras"."end_event_published" = $2))',
    );
    expect(query.params).toEqual(['2026-12-11', false]);
  });

  it('publishes nothing when a concurrent run already flagged every era', async () => {
    const { service, publisher } = await makeService([]);

    await expect(service.publishEndedEras('2026-12-11')).resolves.toBe(0);

    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('propagates a failed publish so the flags roll back with it', async () => {
    const { service, publisher } = await makeService([{ id: 3 }]);
    publisher.publish.mockRejectedValue(new Error('no origin'));

    await expect(service.publishEndedEras('2026-12-11')).rejects.toThrow(
      'no origin',
    );
  });
});

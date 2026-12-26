import { DB, gameEvents } from '@blood-bowl-tracker/db';
import { firstCallArg, mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { GameEventOriginContextService } from './game-event-origin-context.service';
import { GameEventPublisherService } from './game-event-publisher.service';
import { MissingGameEventOriginError } from './missing-game-event-origin-error';

describe('GameEventPublisherService', () => {
  let originContext: MockProxy<GameEventOriginContextService>;

  async function build(...rows: unknown[][]) {
    const dbMock = mockDb(...rows);
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameEventPublisherService,
        { provide: GameEventOriginContextService, useValue: originContext },
        { provide: DB, useValue: dbMock.db },
      ],
    }).compile();
    return { service: moduleRef.get(GameEventPublisherService), ...dbMock };
  }

  beforeEach(() => {
    originContext = mock<GameEventOriginContextService>();
    originContext.current.mockReturnValue('tp-live');
  });

  it('inserts the event with the context origin and current schema version', async () => {
    const { service, db, chains } = await build([]);
    await service.publish({ type: 'era_ended', payload: { eraId: 5 } });
    expect(db.insert).toHaveBeenCalledWith(gameEvents);
    expect(firstCallArg(defined(chains[0]).values)).toEqual({
      type: 'era_ended',
      origin: 'tp-live',
      schemaVersion: 1,
      payload: { eraId: 5 },
    });
  });

  it('inserts through the given transaction instead of the pool', async () => {
    const { service, db } = await build();
    const tx = mockDb([]);
    await service.publish({ type: 'era_ended', payload: { eraId: 5 } }, tx.db);
    expect(tx.db.insert).toHaveBeenCalledWith(gameEvents);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('throws and writes nothing when no origin is set', async () => {
    originContext.current.mockReturnValue(undefined);
    const { service, db } = await build();
    await expect(
      service.publish({ type: 'era_ended', payload: { eraId: 5 } }),
    ).rejects.toThrow(MissingGameEventOriginError);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('throws on a payload the schema rejects, before writing', async () => {
    const { service, db } = await build();
    await expect(
      service.publish({
        type: 'era_ended',
        payload: { eraId: -1 },
      }),
    ).rejects.toThrow();
    expect(db.insert).not.toHaveBeenCalled();
  });
});

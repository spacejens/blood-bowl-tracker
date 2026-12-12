import type { DbOrTx } from '@blood-bowl-tracker/db';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PlayerStatusEventsService } from './player-status-events.service';

describe('PlayerStatusEventsService', () => {
  let service: PlayerStatusEventsService;
  let publisher: MockProxy<GameEventPublisherService>;
  let tx: MockProxy<DbOrTx>;

  beforeEach(async () => {
    tx = mock<DbOrTx>();
    publisher = mock<GameEventPublisherService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerStatusEventsService,
        { provide: GameEventPublisherService, useValue: publisher },
      ],
    }).compile();
    service = moduleRef.get(PlayerStatusEventsService);
  });

  it.each([
    [{ playerId: 1, from: 'active', to: 'dead' }, true],
    [{ playerId: 1, from: null, to: 'active' }, true],
    [{ playerId: 1, from: 'dead', to: 'dead' }, false],
    [{ playerId: 1, from: 'active', to: null }, false],
  ] as const)('publishes %o: %s', async (change, published) => {
    await service.publishIfChanged(change, tx);
    if (published) {
      expect(publisher.publish).toHaveBeenCalledWith(
        { type: 'player_status_changed', payload: change },
        tx,
      );
    } else {
      expect(publisher.publish).not.toHaveBeenCalled();
    }
  });
});

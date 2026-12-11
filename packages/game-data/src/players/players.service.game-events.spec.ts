import { DB } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { JourneymanLonerService } from '../player-skills/journeyman-loner.service';
import { PlayerCharacteristicsValidationService } from './player-characteristics-validation.service';
import { PlayerLastingInjuryValidationService } from './player-lasting-injury-validation.service';
import { PlayerStatusEventsService } from './player-status-events.service';
import { PlayersService } from './players.service';

const fakePlayer = {
  id: 1,
  name: 'Griff Oberwald',
  teamEraId: 10,
  positionId: 20,
  status: 'dead',
  isJourneyman: false,
};

describe('PlayersService game events', () => {
  let service: PlayersService;
  let statusEvents: MockProxy<PlayerStatusEventsService>;
  const externalIds = [{ externalSystemId: 1, externalId: '12345' }];
  const base = { name: 'Griff Oberwald', teamEraId: 10, positionId: 20 };

  async function build(...rowsPerQuery: unknown[][]): Promise<MockDbResult> {
    const dbMock = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayersService,
        {
          provide: PlayerCharacteristicsValidationService,
          useValue: mock<PlayerCharacteristicsValidationService>(),
        },
        PlayerLastingInjuryValidationService,
        {
          provide: JourneymanLonerService,
          useValue: mock<JourneymanLonerService>(),
        },
        { provide: PlayerStatusEventsService, useValue: statusEvents },
        { provide: DB, useValue: dbMock.db },
      ],
    }).compile();
    service = moduleRef.get(PlayersService);
    return dbMock;
  }

  beforeEach(() => {
    statusEvents = mock<PlayerStatusEventsService>();
  });

  it('publishes the change when an update moves the status, reading the previous row under a lock', async () => {
    // query 0: external-id lookup; 1: previous-row select; 2: update;
    // 3: the missing external id is not needed, so no further query.
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '12345' }],
      [{ ...fakePlayer, status: 'active' }],
      [fakePlayer],
    );

    await service.upsert({ ...base, status: 'dead', externalIds });

    expect(chains[1].for).toHaveBeenCalledWith('update');
    expect(statusEvents.publishIfChanged).toHaveBeenCalledWith(
      { playerId: 1, from: 'active', to: 'dead' },
      expect.anything(),
    );
  });

  it('publishes from null when the upsert creates the player', async () => {
    await build([], [{ ...fakePlayer, status: 'active' }]);

    await service.upsert({ ...base, status: 'active', externalIds });

    expect(statusEvents.publishIfChanged).toHaveBeenCalledWith(
      { playerId: 1, from: null, to: 'active' },
      expect.anything(),
    );
  });

  it('reads no previous row and publishes nothing when the payload has no status', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: '12345' }],
      [fakePlayer],
    );

    await service.upsert({ ...base, externalIds });

    expect(chains).toHaveLength(2);
    expect(chains[1].for).not.toHaveBeenCalled();
    expect(statusEvents.publishIfChanged).not.toHaveBeenCalled();
  });

  it('rejects when publishing fails, so the transaction rolls back', async () => {
    await build([], [fakePlayer]);
    statusEvents.publishIfChanged.mockRejectedValue(new Error('no origin'));

    await expect(
      service.upsert({ ...base, status: 'dead', externalIds }),
    ).rejects.toThrow('no origin');
  });
});

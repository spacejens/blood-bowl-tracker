import type { DbOrTx, MatchEvent } from '@blood-bowl-tracker/db';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PlayerKilledEventsService } from './player-killed-events.service';

const death = {
  id: 1,
  matchId: 10,
  actingMatchTeamId: 100,
  consequenceMatchTeamId: 101,
  actingPlayerId: 9,
  consequencePlayerId: 5,
  actionType: 'death',
  consequenceType: 'death',
} as MatchEvent;

describe('PlayerKilledEventsService', () => {
  let service: PlayerKilledEventsService;
  let publisher: MockProxy<GameEventPublisherService>;
  let tx: MockProxy<DbOrTx>;

  beforeEach(async () => {
    tx = mock<DbOrTx>();
    publisher = mock<GameEventPublisherService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerKilledEventsService,
        { provide: GameEventPublisherService, useValue: publisher },
      ],
    }).compile();
    service = moduleRef.get(PlayerKilledEventsService);
  });

  it('publishes a new death with both killer fields', async () => {
    await service.publishIfNewDeath(
      { row: death, previous: undefined, killerTeamEraId: 500 },
      tx,
    );

    expect(publisher.publish).toHaveBeenCalledWith(
      {
        type: 'player_killed',
        payload: {
          playerId: 5,
          matchId: 10,
          killerPlayerId: 9,
          killerTeamEraId: 500,
        },
      },
      tx,
    );
  });

  it('omits the killer fields when the death names no killer', async () => {
    await service.publishIfNewDeath(
      {
        row: { ...death, actingPlayerId: null, actingMatchTeamId: null },
        previous: undefined,
        killerTeamEraId: undefined,
      },
      tx,
    );

    expect(publisher.publish).toHaveBeenCalledWith(
      { type: 'player_killed', payload: { playerId: 5, matchId: 10 } },
      tx,
    );
  });

  it('does not publish a re-import of an identical death', async () => {
    await service.publishIfNewDeath(
      { row: death, previous: { ...death }, killerTeamEraId: 500 },
      tx,
    );

    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it.each([
    ['killer player', { actingPlayerId: 8 }],
    ['killer team', { actingMatchTeamId: 101 }],
    ['dead player', { consequencePlayerId: 6 }],
    ['consequence type', { consequenceType: 'casualty' }],
  ] as const)(
    'publishes when the previous row differed in %s',
    async (_name, difference) => {
      await service.publishIfNewDeath(
        {
          row: death,
          previous: { ...death, ...difference },
          killerTeamEraId: 500,
        },
        tx,
      );

      expect(publisher.publish).toHaveBeenCalledOnce();
    },
  );

  it('publishes once when a stored death gains its victim', async () => {
    await service.publishIfNewDeath(
      {
        row: death,
        previous: { ...death, consequencePlayerId: null },
        killerTeamEraId: 500,
      },
      tx,
    );

    expect(publisher.publish).toHaveBeenCalledOnce();
  });

  it('does not publish a non-death consequence', async () => {
    await service.publishIfNewDeath(
      {
        row: { ...death, consequenceType: 'casualty' },
        previous: undefined,
        killerTeamEraId: 500,
      },
      tx,
    );

    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('does not publish a death without a dead player', async () => {
    await service.publishIfNewDeath(
      {
        row: { ...death, consequencePlayerId: null },
        previous: undefined,
        killerTeamEraId: 500,
      },
      tx,
    );

    expect(publisher.publish).not.toHaveBeenCalled();
  });
});

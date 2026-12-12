import type { StoredGameEvent } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BountySettlementRulesService } from './bounty-settlement-rules.service';

const envelope = {
  id: 1,
  origin: 'tp-live',
  occurredAt: new Date('2026-12-11T06:00:00Z'),
} as const;

function statusChanged(
  to: 'active' | 'dead' | 'retired' | 'temporarily_retired',
): StoredGameEvent {
  return {
    ...envelope,
    type: 'player_status_changed',
    payload: { playerId: 4, from: 'active', to },
  };
}

describe('BountySettlementRulesService', () => {
  let service: BountySettlementRulesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BountySettlementRulesService],
    }).compile();
    service = moduleRef.get(BountySettlementRulesService);
  });

  it('claims a bounty for a kill by a known team era', () => {
    expect(
      service.plan({
        ...envelope,
        type: 'player_killed',
        payload: {
          playerId: 4,
          matchId: 9,
          killerPlayerId: 6,
          killerTeamEraId: 12,
        },
      }),
    ).toEqual({
      target: { kind: 'player', playerId: 4 },
      from: ['active', 'killed', 'escaped_retired'],
      outcome: 'claimed',
      claim: { teamEraId: 12, playerId: 6, matchId: 9 },
    });
  });

  it('claims without a killer player when only the team era is known', () => {
    expect(
      service.plan({
        ...envelope,
        type: 'player_killed',
        payload: { playerId: 4, matchId: 9, killerTeamEraId: 12 },
      })?.claim,
    ).toEqual({ teamEraId: 12, playerId: null, matchId: 9 });
  });

  it('marks a kill by an unknown team as killed, without a claim', () => {
    expect(
      service.plan({
        ...envelope,
        type: 'player_killed',
        payload: { playerId: 4, matchId: 9 },
      }),
    ).toEqual({
      target: { kind: 'player', playerId: 4 },
      from: ['active', 'escaped_retired'],
      outcome: 'killed',
      claim: null,
    });
  });

  it('marks a player who died as killed', () => {
    expect(service.plan(statusChanged('dead'))).toEqual({
      target: { kind: 'player', playerId: 4 },
      from: ['active', 'escaped_retired'],
      outcome: 'killed',
      claim: null,
    });
  });

  it('marks a retired player as escaped', () => {
    expect(service.plan(statusChanged('retired'))).toEqual({
      target: { kind: 'player', playerId: 4 },
      from: ['active'],
      outcome: 'escaped_retired',
      claim: null,
    });
  });

  it('does nothing for a player becoming active', () => {
    expect(service.plan(statusChanged('active'))).toBeUndefined();
  });

  it('does nothing for a player becoming temporarily retired', () => {
    expect(service.plan(statusChanged('temporarily_retired'))).toBeUndefined();
  });

  it('marks the bounties of an ended era as escaped', () => {
    expect(
      service.plan({ ...envelope, type: 'era_ended', payload: { eraId: 5 } }),
    ).toEqual({
      target: { kind: 'era', eraId: 5 },
      from: ['active'],
      outcome: 'escaped_era_ended',
      claim: null,
    });
  });
});

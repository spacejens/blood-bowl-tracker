import type {
  BountyOutcome,
  SettledBountyOutcome,
} from '@blood-bowl-tracker/domain-enums';
import type { StoredGameEvent } from '@blood-bowl-tracker/game-events';
import { Injectable } from '@nestjs/common';

import type { BountyClaim } from './bounties.service';

/**
 * What one game event does to bounties: whose bounties, which outcomes they
 * may move from, and the outcome they move to. `from` never contains the
 * target outcome, `claimed` or `removed`, so handling the same event twice
 * changes nothing the second time.
 */
export interface BountySettlementPlan {
  target: { kind: 'player'; playerId: number } | { kind: 'era'; eraId: number };
  from: readonly BountyOutcome[];
  outcome: SettledBountyOutcome;
  claim: BountyClaim | undefined;
}

/**
 * Decides which bounty settlement, if any, a game event calls for.
 *
 * A death corrects a bounty that already escaped, whether its player
 * retired or its era ended: a player only ever plays in one era, so a death
 * recorded after the era's end still belongs to it.
 */
@Injectable()
export class BountySettlementRulesService {
  plan(event: StoredGameEvent): BountySettlementPlan | undefined {
    switch (event.type) {
      case 'player_killed': {
        const { playerId, matchId, killerPlayerId, killerTeamEraId } =
          event.payload;
        const target = { kind: 'player', playerId } as const;
        if (killerTeamEraId === undefined) {
          return {
            target,
            from: ['active', 'escaped_retired', 'escaped_era_ended'],
            outcome: 'killed',
            claim: undefined,
          };
        }
        return {
          target,
          from: ['active', 'killed', 'escaped_retired', 'escaped_era_ended'],
          outcome: 'claimed',
          claim: {
            teamEraId: killerTeamEraId,
            playerId: killerPlayerId ?? null,
            matchId,
          },
        };
      }
      case 'player_status_changed': {
        const target = {
          kind: 'player',
          playerId: event.payload.playerId,
        } as const;
        if (event.payload.to === 'dead') {
          return {
            target,
            from: ['active', 'escaped_retired', 'escaped_era_ended'],
            outcome: 'killed',
            claim: undefined,
          };
        }
        if (event.payload.to === 'retired') {
          return {
            target,
            from: ['active'],
            outcome: 'escaped_retired',
            claim: undefined,
          };
        }
        return undefined;
      }
      case 'era_ended':
        return {
          target: { kind: 'era', eraId: event.payload.eraId },
          from: ['active'],
          outcome: 'escaped_era_ended',
          claim: undefined,
        };
    }
  }
}

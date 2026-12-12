import type { GameEventType } from '@blood-bowl-tracker/domain-enums';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import { BountiesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import type {
  GameEventSubscriber,
  StoredGameEvent,
} from '@blood-bowl-tracker/game-events';
import { Injectable } from '@nestjs/common';

import { BountySettlementAnnouncerService } from './bounty-settlement-announcer.service';
import type { BountySettlementPlan } from './bounty-settlement-rules.service';
import { BountySettlementRulesService } from './bounty-settlement-rules.service';

/**
 * Settles bounties from game events and announces each settlement.
 *
 * Every player the event concerns is settled, then announced, one at a
 * time and in order. The settlement instant is the event's `occurredAt`, so
 * a redelivered event settles nothing new and the announcer finds the same
 * bounties again. Any failure is rethrown, so the dispatcher retries the
 * whole event: players already settled are left as they are, and the
 * announcer finishes what it had not posted yet. Settlements from a BBL
 * import are stored without being announced.
 */
@Injectable()
export class BountySettlementSubscriberService implements GameEventSubscriber {
  readonly name = 'bounty-settlement';
  readonly eventTypes: readonly GameEventType[] = [
    'player_status_changed',
    'player_killed',
    'era_ended',
  ];

  constructor(
    private readonly rules: BountySettlementRulesService,
    private readonly bounties: BountiesService,
    private readonly bountiesQueries: BountiesQueriesService,
    private readonly announcer: BountySettlementAnnouncerService,
  ) {}

  async handle(event: StoredGameEvent): Promise<void> {
    const plan = this.rules.plan(event);
    if (plan === undefined) {
      return;
    }
    const settledAt = event.occurredAt;
    const silent = event.origin === 'bbl-import';
    for (const playerId of await this.playerIds(plan)) {
      await this.bounties.settleForPlayer({
        playerId,
        from: plan.from,
        outcome: plan.outcome,
        claim: plan.claim,
        settledAt,
      });
      await this.announcer.announce({ playerId, settledAt, silent });
    }
  }

  private async playerIds(plan: BountySettlementPlan): Promise<number[]> {
    return plan.target.kind === 'player'
      ? [plan.target.playerId]
      : this.bountiesQueries.findPlayerIdsWithActiveBountiesInEra(
          plan.target.eraId,
        );
  }
}

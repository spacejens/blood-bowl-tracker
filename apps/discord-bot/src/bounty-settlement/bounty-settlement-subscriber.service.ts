import type { GameEventType } from '@blood-bowl-tracker/domain-enums';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import {
  BountiesQueriesService,
  ErasQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import type {
  GameEventSubscriber,
  StoredGameEvent,
} from '@blood-bowl-tracker/game-events';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { Injectable } from '@nestjs/common';

import { BountySettlementAnnouncerService } from './bounty-settlement-announcer.service';
import type { BountySettlementPlan } from './bounty-settlement-rules.service';
import { BountySettlementRulesService } from './bounty-settlement-rules.service';

/**
 * Settles bounties from game events and announces each settlement.
 *
 * Every player the event concerns is settled first, one at a time and in
 * order, and only then is each of them announced, again in order. Storing
 * the settlements therefore never depends on Discord being reachable: when
 * an announcement fails, every player of the event is already settled. The
 * settlement instant is the event's `occurredAt`, except for an ended era,
 * which settles at the era's end instant.
 *
 * Any failure is rethrown, so the dispatcher redelivers the whole event.
 * A redelivery settles every player again, which finds nothing left to
 * settle for those already settled, and then announces every player again:
 * the announcer looks up the bounties settled at that instant and posts
 * whatever it had not posted yet. An era target is looked up again as the
 * era's players with an active bounty plus those whose bounties were
 * settled as escaped at that same instant, so players settled before the
 * failure are still in the list. Settlements from a BBL import are stored
 * without being announced.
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
    private readonly erasQueries: ErasQueriesService,
    private readonly eraEndDate: EraEndDateService,
  ) {}

  async handle(event: StoredGameEvent): Promise<void> {
    const plan = this.rules.plan(event);
    if (plan === undefined) {
      return;
    }
    const settledAt = await this.settledAt(event);
    const silent = event.origin === 'bbl-import';
    const playerIds = await this.playerIds(plan, settledAt);
    for (const playerId of playerIds) {
      await this.bounties.settleForPlayer({
        playerId,
        from: plan.from,
        outcome: plan.outcome,
        claim: plan.claim,
        settledAt,
      });
    }
    for (const playerId of playerIds) {
      await this.announcer.announce({ playerId, settledAt, silent });
    }
  }

  /**
   * When the settlement happened: the end of the era for an ended era (00:00
   * UTC on the day after its last day, the same instant a BBL import
   * stores), otherwise the event's own `occurredAt`. Derived from the era
   * row, so a redelivery settles at the same instant.
   *
   * BBL-imported era-end escapes carry that same instant, so a redelivered
   * era_ended event for an era whose bounties were imported from BBL also
   * picks those up when matching by `settledAt`. That is accepted: a
   * redelivery of an era end is rare, and the guard it would need is not
   * worth the extra state.
   */
  private async settledAt(event: StoredGameEvent): Promise<Date> {
    if (event.type !== 'era_ended') {
      return event.occurredAt;
    }
    const era = await this.erasQueries.findById(event.payload.eraId);
    return era === undefined || era.endDate === null
      ? event.occurredAt
      : this.eraEndDate.endInstant(era.endDate);
  }

  private async playerIds(
    plan: BountySettlementPlan,
    settledAt: Date,
  ): Promise<number[]> {
    return plan.target.kind === 'player'
      ? [plan.target.playerId]
      : this.bountiesQueries.findPlayerIdsToSettleInEra({
          eraId: plan.target.eraId,
          settledAt,
        });
  }
}

import type { FactScope } from '@blood-bowl-tracker/game-data';
import { BountyToplistQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { COACH_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  COACH_BOUNTY_TOPLIST_NO_DATA_MESSAGE,
  COACH_BOUNTY_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import type { ToplistResolver } from './toplist-factory.service';
import { ToplistFactoryService } from './toplist-factory.service';

type CoachBountyMethod =
  | 'sumBountiesPostedByCoach'
  | 'sumBountiesPlacedByCoach'
  | 'sumBountiesClaimedByCoach'
  | 'sumBountiesEscapedByCoach';

type CoachBountyRow = { coachId: number; name: string; count: number };

/**
 * The four coach bounty toplists, ranked by gold summed over every team the
 * coach has coached. Like every coach toplist, rows carry no context suffix.
 */
@Injectable()
export class CoachBountyToplistService {
  private readonly resolvers: Record<
    CoachBountyMethod,
    ToplistResolver<BountyToplistQueriesService>
  >;

  private readonly coachLink: EntityLink<{ coachId: number }> = {
    customIdPrefix: COACH_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row: { coachId: number }) => row.coachId,
  };

  constructor(
    private readonly bountyToplists: BountyToplistQueriesService,
    private readonly toplistFactory: ToplistFactoryService,
    private readonly numbers: NumberFormatterService,
  ) {
    this.resolvers = this.toplistFactory.makeResolvers<
      CoachBountyMethod,
      BountyToplistQueriesService,
      CoachBountyRow
    >({
      titles: {
        sumBountiesPostedByCoach: 'Coaches by bounty gold posted',
        sumBountiesPlacedByCoach:
          'Coaches by bounty gold placed on their players',
        sumBountiesClaimedByCoach: 'Coaches by bounty gold claimed',
        sumBountiesEscapedByCoach: 'Coaches by bounty gold escaped',
      },
      timeoutMessage: COACH_BOUNTY_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: COACH_BOUNTY_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.coachLink,
      formatRow: (row) =>
        `${row.rank}. ${row.name} — ${this.numbers.gp(row.count)}`,
    });
  }

  resolvePosted(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesPostedByCoach(this.bountyToplists, scope);
  }

  resolvePlaced(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesPlacedByCoach(this.bountyToplists, scope);
  }

  resolveClaimed(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesClaimedByCoach(this.bountyToplists, scope);
  }

  resolveEscaped(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesEscapedByCoach(this.bountyToplists, scope);
  }
}

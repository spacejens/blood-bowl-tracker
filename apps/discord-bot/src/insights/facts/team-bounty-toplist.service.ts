import type { FactScope } from '@blood-bowl-tracker/game-data';
import { BountyToplistQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  TEAM_BOUNTY_TOPLIST_NO_DATA_MESSAGE,
  TEAM_BOUNTY_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import { TeamContextService } from '../team-context.service';
import type { ToplistResolver } from './toplist-factory.service';
import { ToplistFactoryService } from './toplist-factory.service';

type TeamBountyMethod =
  | 'sumBountiesPostedByTeam'
  | 'sumBountiesPlacedByTeam'
  | 'sumBountiesClaimedByTeam'
  | 'sumBountiesEscapedByTeam';

/**
 * `contextSuffix` is optional so the undecorated query rows are assignable;
 * `decorateTeamRows` fills it in before the rows reach the embed.
 */
type TeamBountyRow = {
  teamId: number;
  name: string;
  count: number;
  contextSuffix?: string;
};

/**
 * The four team bounty toplists, ranked by gold: posted, placed on the
 * team's players, claimed, and escaped by the team's players. Rows show the
 * gold in `gp` and, like every team toplist, the team's race and coach.
 */
@Injectable()
export class TeamBountyToplistService {
  private readonly resolvers: Record<
    TeamBountyMethod,
    ToplistResolver<BountyToplistQueriesService>
  >;

  private readonly teamLink: EntityLink<{ teamId: number }> = {
    customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row: { teamId: number }) => row.teamId,
  };

  constructor(
    private readonly bountyToplists: BountyToplistQueriesService,
    private readonly teamContext: TeamContextService,
    private readonly toplistFactory: ToplistFactoryService,
    private readonly numbers: NumberFormatterService,
  ) {
    this.resolvers = this.toplistFactory.makeResolvers<
      TeamBountyMethod,
      BountyToplistQueriesService,
      TeamBountyRow
    >({
      titles: {
        sumBountiesPostedByTeam: 'Teams by bounty gold posted',
        sumBountiesPlacedByTeam: 'Teams by bounty gold placed on their players',
        sumBountiesClaimedByTeam: 'Teams by bounty gold claimed',
        sumBountiesEscapedByTeam: 'Teams by bounty gold escaped',
      },
      timeoutMessage: TEAM_BOUNTY_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_BOUNTY_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      decorateRows: (rows) => this.decorateTeamRows(rows),
      formatRow: (row) =>
        `${row.rank}. ${row.name}${row.contextSuffix ?? ''} — ${this.numbers.gp(row.count)}`,
    });
  }

  /** Same context as every team toplist: race and coach. */
  private decorateTeamRows(rows: TeamBountyRow[]): Promise<TeamBountyRow[]> {
    return this.teamContext.attachSuffixes(rows, (row) => row.teamId, {
      includeRace: true,
      includeCoach: true,
    });
  }

  resolvePosted(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesPostedByTeam(this.bountyToplists, scope);
  }

  resolvePlaced(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesPlacedByTeam(this.bountyToplists, scope);
  }

  resolveClaimed(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesClaimedByTeam(this.bountyToplists, scope);
  }

  resolveEscaped(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesEscapedByTeam(this.bountyToplists, scope);
  }
}

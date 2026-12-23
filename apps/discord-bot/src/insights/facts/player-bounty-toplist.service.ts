import type { FactScope } from '@blood-bowl-tracker/game-data';
import { BountyToplistQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  PLAYER_BOUNTY_TOPLIST_NO_DATA_MESSAGE,
  PLAYER_BOUNTY_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import { PlayerContextService } from '../player-context.service';
import type { ToplistResolver } from './toplist-factory.service';
import { ToplistFactoryService } from './toplist-factory.service';

type PlayerBountyMethod =
  'sumBountiesPlacedByPlayer' | 'sumBountiesEscapedByPlayer';

/**
 * `contextSuffix` is optional so the undecorated query rows are assignable;
 * `decoratePlayerRows` fills it in before the rows reach the embed.
 */
type PlayerBountyRow = {
  playerId: number;
  name: string;
  count: number;
  contextSuffix?: string;
};

/**
 * The two player bounty toplists, ranked by gold: placed on the player, and
 * escaped by them. There is no claimed toplist (the recorded killers are not
 * reliable enough) and no posted one (players post nothing).
 */
@Injectable()
export class PlayerBountyToplistService {
  private readonly resolvers: Record<
    PlayerBountyMethod,
    ToplistResolver<BountyToplistQueriesService>
  >;

  private readonly playerLink: EntityLink<{ playerId: number }> = {
    customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row: { playerId: number }) => row.playerId,
  };

  constructor(
    private readonly bountyToplists: BountyToplistQueriesService,
    private readonly playerContext: PlayerContextService,
    private readonly toplistFactory: ToplistFactoryService,
    private readonly numbers: NumberFormatterService,
  ) {
    this.resolvers = this.toplistFactory.makeResolvers<
      PlayerBountyMethod,
      BountyToplistQueriesService,
      PlayerBountyRow
    >({
      titles: {
        sumBountiesPlacedByPlayer: 'Players by bounty gold placed on them',
        sumBountiesEscapedByPlayer: 'Players by bounty gold escaped',
      },
      timeoutMessage: PLAYER_BOUNTY_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: PLAYER_BOUNTY_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.playerLink,
      decorateRows: (rows, scope) => this.decoratePlayerRows(rows, scope),
      formatRow: (row) =>
        `${row.rank}. ${row.name}${row.contextSuffix ?? ''} — ${this.numbers.gp(row.count)}`,
    });
  }

  /**
   * Same context as every player toplist: the era is left out only when the
   * toplist is era-scoped, since its headline already names the era.
   */
  private decoratePlayerRows(
    rows: PlayerBountyRow[],
    scope: FactScope,
  ): Promise<PlayerBountyRow[]> {
    return this.playerContext.attachSuffixes(rows, (row) => row.playerId, {
      includePosition: true,
      includeTeam: true,
      includeRace: true,
      includeEra: scope.eraId === undefined,
      includeCoach: true,
    });
  }

  resolvePlaced(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesPlacedByPlayer(this.bountyToplists, scope);
  }

  resolveEscaped(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.sumBountiesEscapedByPlayer(
      this.bountyToplists,
      scope,
    );
  }
}

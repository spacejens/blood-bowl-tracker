import type { FactScope } from '@blood-bowl-tracker/game-data';
import { PlayersQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  PLAYER_TOPLIST_NO_DATA_MESSAGE,
  PLAYER_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import { PlayerContextService } from '../player-context.service';
import type {
  ScopedCountMethods,
  ToplistResolver,
} from './toplist-factory.service';
import { ToplistFactoryService } from './toplist-factory.service';

/**
 * `topPlayersBySppInMatch` has the same (scope, limit) shape, but its rows are
 * one per player and match and need their own row format, so
 * PlayerSppInMatchToplistService resolves it instead of this uniform table.
 */
type PlayerToplistMethod = Exclude<
  ScopedCountMethods<PlayersQueriesService>,
  'topPlayersBySppInMatch'
>;

/**
 * The row shape every player toplist renders. `contextSuffix` is optional so the
 * undecorated rows a `PlayersQueriesService` count method returns are still assignable
 * here; `decoratePlayerRows` fills it in before the rows reach the embed.
 */
interface PlayerToplistRow {
  playerId: number;
  name: string;
  count: number;
  contextSuffix?: string;
}

/**
 * Every player toplist is the same resolver over a different count: the
 * methods list below is the whole of what varies.
 */
@Injectable()
export class PlayerToplistService {
  private readonly resolvers: Record<
    PlayerToplistMethod,
    ToplistResolver<PlayersQueriesService>
  >;

  private readonly playerLink: EntityLink<{ playerId: number }> = {
    customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row: { playerId: number }) => row.playerId,
  };

  constructor(
    private readonly playersQueries: PlayersQueriesService,
    private readonly playerContext: PlayerContextService,
    private readonly toplistFactory: ToplistFactoryService,
    private readonly numbers: NumberFormatterService,
  ) {
    this.resolvers = this.toplistFactory.makeResolvers<
      PlayerToplistMethod,
      PlayersQueriesService,
      PlayerToplistRow
    >({
      methods: [
        'countMvpAwardsByPlayer',
        'countTouchdownsScoredByPlayer',
        'countCompletionsByPlayer',
        'countInterceptionsByPlayer',
        'countDeflectionsByPlayer',
        'countCasualtiesCausedByPlayer',
        'countSeriousInjuriesCausedByPlayer',
        'countDeathsCausedByPlayer',
        'countFoulsCommittedByPlayer',
        'countTimesSentOffByPlayer',
        'countCasualtiesSufferedByPlayer',
        'countSeriousInjuriesSufferedByPlayer',
        'countLastingInjuriesSufferedByPlayer',
        'countTrophiesByPlayer',
        'topPlayersByTotalSpp',
        'topPlayersByMatchesWithSpp',
      ],
      timeoutMessage: PLAYER_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: PLAYER_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.playerLink,
      decorateRows: (rows, scope) => this.decoratePlayerRows(rows, scope),
      formatRow: (row) => this.formatPlayerRow(row),
    });
  }

  /**
   * No player toplist is scoped to a team, race or coach, so those always add
   * information. The era is the exception: an era-scoped toplist already names
   * the era in its headline, so repeating it on every row says nothing.
   */
  private decoratePlayerRows(
    rows: PlayerToplistRow[],
    scope: FactScope,
  ): Promise<PlayerToplistRow[]> {
    return this.playerContext.attachSuffixes(rows, (row) => row.playerId, {
      includePosition: true,
      includeTeam: true,
      includeRace: true,
      includeEra: scope.eraId === undefined,
      includeCoach: true,
    });
  }

  private formatPlayerRow(row: PlayerToplistRow & { rank: number }): string {
    return `${row.rank}. ${row.name}${row.contextSuffix ?? ''} — ${this.numbers.count(row.count)}`;
  }

  resolveMvps(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countMvpAwardsByPlayer(this.playersQueries, scope);
  }

  resolveTouchdownsScored(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countTouchdownsScoredByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveCompletions(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countCompletionsByPlayer(this.playersQueries, scope);
  }

  resolveInterceptions(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countInterceptionsByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveDeflections(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countDeflectionsByPlayer(this.playersQueries, scope);
  }

  resolveCasualtiesCaused(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countCasualtiesCausedByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveSeriousInjuriesCaused(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countSeriousInjuriesCausedByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveDeathsCaused(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countDeathsCausedByPlayer(this.playersQueries, scope);
  }

  resolveFoulsCommitted(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countFoulsCommittedByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveTimesSentOff(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countTimesSentOffByPlayer(this.playersQueries, scope);
  }

  resolveCasualtiesSuffered(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countCasualtiesSufferedByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveSeriousInjuriesSuffered(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countSeriousInjuriesSufferedByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveLastingInjuriesSuffered(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countLastingInjuriesSufferedByPlayer(
      this.playersQueries,
      scope,
    );
  }

  resolveTotalSpp(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolvers.topPlayersByTotalSpp(this.playersQueries, scope);
  }

  resolveMatchesWithSpp(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.topPlayersByMatchesWithSpp(
      this.playersQueries,
      scope,
    );
  }

  resolveTrophiesWon(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolvers.countTrophiesByPlayer(this.playersQueries, scope);
  }
}

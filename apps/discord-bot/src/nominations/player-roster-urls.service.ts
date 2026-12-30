import {
  PlayerDeathService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { PlayerTpLinkEligibilityService } from '../tp-links/player-tp-link-eligibility.service';
import type { TpLookup } from '../tp-links/tp-links.service';
import { TpLinksService } from '../tp-links/tp-links.service';

/**
 * The TP roster pages a nominated player is on, so that nomination posts and
 * ballots link the same ones.
 */
@Injectable()
export class PlayerRosterUrlsService {
  private readonly logger = new Logger(PlayerRosterUrlsService.name);

  constructor(
    private readonly players: PlayersQueriesService,
    private readonly playerDeath: PlayerDeathService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly tpLinks: TpLinksService,
    private readonly tpEligibility: PlayerTpLinkEligibilityService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * The player's team roster pages, in the order to show them; none when TP
   * does not list the player. Never rejects: a failed lookup is logged, gives
   * none and is told as `failed`.
   */
  async forPlayer(playerId: number): Promise<TpLookup<readonly string[]>> {
    let teamEraId: number | undefined;
    try {
      teamEraId = await this.teamEraOnTp(playerId);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to look up whether player ${playerId} is on a TP roster`,
        error,
      );
      return { links: [], failed: true };
    }
    if (teamEraId === undefined) {
      return { links: [], failed: false };
    }
    const { links, failed } = await this.tpLinks.lookUpTeamEraLinks([
      teamEraId,
    ]);
    return { links: links.get(teamEraId) ?? [], failed };
  }

  /** The player's team era while the player is on its TP team page. */
  private async teamEraOnTp(playerId: number): Promise<number | undefined> {
    const player = await this.databaseTimeout.runOrThrow(
      this.players.findById(playerId),
    );
    if (player === undefined) {
      return undefined;
    }
    const killer = await this.databaseTimeout.runOrThrow(
      this.playerDeath.getKillerInfo(playerId),
    );
    return this.tpEligibility.isOnTpTeamPage({
      status: player.status,
      deathRecorded: killer !== undefined,
    })
      ? player.teamEraId
      : undefined;
  }
}

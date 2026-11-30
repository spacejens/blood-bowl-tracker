import type { FactScope } from '@blood-bowl-tracker/game-data';
import type { PlayerSppInMatchRow } from '@blood-bowl-tracker/game-data-queries';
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
import { LeaderboardService } from '../leaderboard.service';
import type { TeamContextOptions } from '../team-context.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';

/** A single-match SPP row with both teams' race/coach suffixes attached. */
type SppInMatchToplistRow = PlayerSppInMatchRow & {
  teamSuffix: string;
  opponentSuffix: string;
};

/**
 * Players ranked by the most SPP gained in one single match. Hand-written
 * rather than a toplist-factory entry because each row names a match (both
 * teams, date, category, competition) and so needs its own `formatRow`; a
 * player appears once per outstanding match. Ranking and ties are
 * LeaderboardService.resolveToplist's.
 */
@Injectable()
export class PlayerSppInMatchToplistService {
  private readonly playerLink: EntityLink<{ playerId: number }> = {
    customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row: { playerId: number }) => row.playerId,
  };

  /** The list is not scoped to a race or coach, so both always add information. */
  private readonly teamContextOptions: TeamContextOptions = {
    includeRace: true,
    includeCoach: true,
  };

  constructor(
    private readonly playersQueries: PlayersQueriesService,
    private readonly leaderboard: LeaderboardService,
    private readonly categoryLabel: MatchCategoryLabelService,
    private readonly teamContext: TeamContextService,
    private readonly numbers: NumberFormatterService,
  ) {}

  resolve(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<SppInMatchToplistRow>({
      title: 'Players by SPP gained in a single match',
      fetchRows: async (limit) =>
        this.decorate(
          await this.playersQueries.topPlayersBySppInMatch(scope, limit),
        ),
      timeoutMessage: PLAYER_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: PLAYER_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.playerLink,
      formatRow: (row) => this.formatRow(row, scope),
    });
  }

  /**
   * TeamContextService attaches one `contextSuffix` per call, so the player's
   * own team and the opponent are looked up separately and the two suffixes
   * kept under their own names. attachSuffixes preserves row order.
   */
  private async decorate(
    rows: PlayerSppInMatchRow[],
  ): Promise<SppInMatchToplistRow[]> {
    const [own, opponent] = await Promise.all([
      this.teamContext.attachSuffixes(
        rows,
        (row) => row.teamId,
        this.teamContextOptions,
      ),
      this.teamContext.attachSuffixes(
        rows,
        (row) => row.opponentTeamId,
        this.teamContextOptions,
      ),
    ]);
    return rows.map((row, index) => ({
      ...row,
      teamSuffix: own[index].contextSuffix,
      opponentSuffix: opponent[index].contextSuffix,
    }));
  }

  /**
   * An era-scoped toplist already names the era in its headline, so the
   * competition's era is repeated only when the scope does not fix one.
   */
  private formatRow(
    row: SppInMatchToplistRow & { rank: number },
    scope: FactScope,
  ): string {
    const competition =
      scope.eraId === undefined
        ? `${row.competitionName} (${row.eraName})`
        : row.competitionName;
    return (
      `${row.rank}. ${row.name} — ${this.numbers.count(row.count)} SPP — ` +
      `${row.teamName}${row.teamSuffix} vs ${row.opponentTeamName}${row.opponentSuffix} — ` +
      `${row.date}, ${this.categoryLabel.label(row.category)}, ${competition}`
    );
  }
}

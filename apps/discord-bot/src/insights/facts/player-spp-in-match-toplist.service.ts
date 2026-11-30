import type { FactScope } from '@blood-bowl-tracker/game-data';
import type { PlayerSppInMatchRow } from '@blood-bowl-tracker/game-data-queries';
import { PlayersQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import {
  PLAYER_TOPLIST_NO_DATA_MESSAGE,
  PLAYER_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';
import type { PlayerContextOptions } from '../player-context.service';
import { PlayerContextService } from '../player-context.service';
import type { TeamContextOptions } from '../team-context.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';

/**
 * A single-match SPP row with the player's position suffix and both teams'
 * race/coach suffixes attached.
 */
type SppInMatchToplistRow = PlayerSppInMatchRow & {
  positionSuffix: string;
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
  private readonly playerLink: EntityLink<PlayerSppInMatchRow> = {
    customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row) => row.playerId,
    label: (row) => row.name,
  };

  /** Shown after the player buttons: own team, opposing team, competition. */
  private readonly extraLinks: EntityLink<PlayerSppInMatchRow>[] = [
    {
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: (row) => row.teamId,
      label: (row) => row.teamName,
    },
    {
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: (row) => row.opponentTeamId,
      label: (row) => row.opponentTeamName,
    },
    {
      customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
      entityId: (row) => row.competitionId,
      label: (row) => row.competitionName,
    },
  ];

  /** The list is not scoped to a race or coach, so both always add information. */
  private readonly teamContextOptions: TeamContextOptions = {
    includeRace: true,
    includeCoach: true,
  };

  /**
   * The row already names the player's team, so the player's own context is
   * only the position.
   */
  private readonly playerContextOptions: PlayerContextOptions = {
    includePosition: true,
    includeTeam: false,
    includeRace: false,
    includeEra: false,
    includeCoach: false,
  };

  constructor(
    private readonly playersQueries: PlayersQueriesService,
    private readonly leaderboard: LeaderboardService,
    private readonly categoryLabel: MatchCategoryLabelService,
    private readonly teamContext: TeamContextService,
    private readonly playerContext: PlayerContextService,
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
      extraEntityLinks: this.extraLinks,
      formatRow: (row) => this.formatRow(row, scope),
    });
  }

  /**
   * The context services attach one `contextSuffix` per call, so the player's
   * position, own team and the opponent are looked up separately and the
   * suffixes kept under their own names. attachSuffixes preserves row order.
   */
  private async decorate(
    rows: PlayerSppInMatchRow[],
  ): Promise<SppInMatchToplistRow[]> {
    const [position, own, opponent] = await Promise.all([
      this.playerContext.attachSuffixes(
        rows,
        (row) => row.playerId,
        this.playerContextOptions,
      ),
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
      positionSuffix: position[index].contextSuffix,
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
      `${row.rank}. ${row.name}${row.positionSuffix} — ${this.numbers.count(row.count)} SPP — ` +
      `${row.teamName}${row.teamSuffix} vs ${row.opponentTeamName}${row.opponentSuffix} — ` +
      `${row.date}, ${this.categoryLabel.label(row.category)}, ${competition}`
    );
  }
}

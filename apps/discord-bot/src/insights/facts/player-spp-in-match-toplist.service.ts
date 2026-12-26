import type { FactScope } from '@blood-bowl-tracker/game-data';
import type {
  PlayerSppInMatchRow,
  SppInMatchOpponent,
} from '@blood-bowl-tracker/game-data-queries';
import { PlayersQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import {
  PLAYER_SPP_IN_MATCH_TOPLIST_NO_DATA_MESSAGE,
  PLAYER_SPP_IN_MATCH_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink, ExtraEntityLink } from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';
import type { PlayerContextOptions } from '../player-context.service';
import { PlayerContextService } from '../player-context.service';
import type { TeamContextOptions } from '../team-context.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';
import { OpponentListFormatterService } from './opponent-list-formatter.service';

/**
 * A single-match SPP row with the player's position suffix, the player's
 * team's race/coach suffix and every opponent's race/coach suffix attached.
 */
type SppInMatchToplistRow = Omit<PlayerSppInMatchRow, 'opponents'> & {
  positionSuffix: string;
  teamSuffix: string;
  opponents: (SppInMatchOpponent & { suffix: string })[];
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
  private readonly playerLink: EntityLink<SppInMatchToplistRow> = {
    customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row) => row.playerId,
    label: (row) => row.name,
  };

  /** Shown after the player buttons: own team, the opposing teams, competition. */
  private readonly extraLinks: ExtraEntityLink<SppInMatchToplistRow>[] = [
    {
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: (row) => row.teamId,
      label: (row) => row.teamName,
    },
    {
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entities: (row) =>
        row.opponents.map((opponent) => ({
          entityId: opponent.teamId,
          label: opponent.teamName,
        })),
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
    private readonly opponentList: OpponentListFormatterService,
  ) {}

  resolve(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<SppInMatchToplistRow>({
      fetchRows: async (limit) =>
        this.decorate(
          await this.playersQueries.topPlayersBySppInMatch(scope, limit),
        ),
      timeoutMessage: PLAYER_SPP_IN_MATCH_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: PLAYER_SPP_IN_MATCH_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.playerLink,
      extraEntityLinks: this.extraLinks,
      formatRow: (row) => this.formatRow(row, scope),
    });
  }

  /**
   * The context services attach one `contextSuffix` per call, so the player's
   * position, own team and the opponents are looked up separately. The
   * opponents of every row are flattened into one lookup and handed back to
   * their rows in order. attachSuffixes preserves input order.
   */
  private async decorate(
    rows: PlayerSppInMatchRow[],
  ): Promise<SppInMatchToplistRow[]> {
    const [position, own, opponentSuffixes] = await Promise.all([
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
        rows.flatMap((row) => row.opponents),
        (opponent) => opponent.teamId,
        this.teamContextOptions,
      ),
    ]);
    let next = 0;
    return rows.map((row, index) => ({
      ...row,
      positionSuffix: this.suffixAt(position, index),
      teamSuffix: this.suffixAt(own, index),
      opponents: row.opponents.map((opponent) => ({
        ...opponent,
        suffix: this.suffixAt(opponentSuffixes, next++),
      })),
    }));
  }

  /** The suffix of the looked-up row at `index`. */
  private suffixAt(rows: { contextSuffix: string }[], index: number): string {
    const row = rows.at(index);
    if (row === undefined) {
      throw new Error(`No context suffix was looked up for row ${index}`);
    }
    return row.contextSuffix;
  }

  /**
   * An era-scoped toplist already names the era in its headline, so the
   * competition's era is repeated only when the scope does not fix one. The
   * match category appears only for a knock-out stage, not a normal match.
   */
  private formatRow(
    row: SppInMatchToplistRow & { rank: number },
    scope: FactScope,
  ): string {
    const competition =
      scope.eraId === undefined
        ? `${row.competitionName} (${row.eraName})`
        : row.competitionName;
    const matchDetails = this.categoryLabel.matchDetails({
      date: row.date,
      category: row.category,
      competition,
    });
    return (
      `${row.rank}. ${row.name}${row.positionSuffix} — ${this.numbers.count(row.count)} SPP — ` +
      `${row.teamName}${row.teamSuffix} vs ${this.opponentList.format(row.opponents)} — ${matchDetails}`
    );
  }
}

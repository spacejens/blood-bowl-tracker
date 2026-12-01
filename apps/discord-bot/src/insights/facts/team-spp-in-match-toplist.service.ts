import type { FactScope } from '@blood-bowl-tracker/game-data';
import type { TeamSppInMatchRow } from '@blood-bowl-tracker/game-data-queries';
import { TeamsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import {
  TEAM_TOPLIST_NO_DATA_MESSAGE,
  TEAM_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';
import type { TeamContextOptions } from '../team-context.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';

/**
 * A single-match team SPP row named after its team (the leaderboard's
 * ranking shape needs a `name`), with both teams' race/coach suffixes
 * attached.
 */
type TeamSppInMatchToplistRow = TeamSppInMatchRow & {
  name: string;
  teamSuffix: string;
  opponentSuffix: string;
};

/**
 * Teams ranked by the most SPP their players gained together in one single
 * match. Hand-written rather than a toplist-factory entry because each row
 * names a match (opponent, date, category, competition) and so needs its own
 * `formatRow`; a team appears once per outstanding match. Ranking and ties
 * are LeaderboardService.resolveToplist's.
 */
@Injectable()
export class TeamSppInMatchToplistService {
  private readonly teamLink: EntityLink<TeamSppInMatchRow> = {
    customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row) => row.teamId,
    label: (row) => row.teamName,
  };

  /** Shown after the team buttons: opposing team, then competition. */
  private readonly extraLinks: EntityLink<TeamSppInMatchRow>[] = [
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

  constructor(
    private readonly teamsQueries: TeamsQueriesService,
    private readonly leaderboard: LeaderboardService,
    private readonly categoryLabel: MatchCategoryLabelService,
    private readonly teamContext: TeamContextService,
    private readonly numbers: NumberFormatterService,
  ) {}

  resolve(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<TeamSppInMatchToplistRow>({
      title: 'Teams by SPP gained in a single match',
      fetchRows: async (limit) =>
        this.decorate(
          await this.teamsQueries.topTeamsBySppInMatch(scope, limit),
        ),
      timeoutMessage: TEAM_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      extraEntityLinks: this.extraLinks,
      formatRow: (row) => this.formatRow(row, scope),
    });
  }

  /**
   * TeamContextService attaches one `contextSuffix` per call, so the own
   * team and the opponent are looked up separately and the suffixes kept
   * under their own names. attachSuffixes preserves row order.
   */
  private async decorate(
    rows: TeamSppInMatchRow[],
  ): Promise<TeamSppInMatchToplistRow[]> {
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
      name: row.teamName,
      teamSuffix: own[index].contextSuffix,
      opponentSuffix: opponent[index].contextSuffix,
    }));
  }

  /**
   * An era-scoped toplist already names the era in its headline, so the
   * competition's era is repeated only when the scope does not fix one.
   */
  private formatRow(
    row: TeamSppInMatchToplistRow & { rank: number },
    scope: FactScope,
  ): string {
    const competition =
      scope.eraId === undefined
        ? `${row.competitionName} (${row.eraName})`
        : row.competitionName;
    return (
      `${row.rank}. ${row.teamName}${row.teamSuffix} — ${this.numbers.count(row.count)} SPP — ` +
      `vs ${row.opponentTeamName}${row.opponentSuffix} — ` +
      `${row.date}, ${this.categoryLabel.label(row.category)}, ${competition}`
    );
  }
}

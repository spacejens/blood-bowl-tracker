import type { FactScope } from '@blood-bowl-tracker/game-data';
import type {
  SppInMatchOpponent,
  TeamSppInMatchRow,
} from '@blood-bowl-tracker/game-data-queries';
import { TeamsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import {
  TEAM_SPP_IN_MATCH_TOPLIST_NO_DATA_MESSAGE,
  TEAM_SPP_IN_MATCH_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink, ExtraEntityLink } from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';
import type { TeamContextOptions } from '../team-context.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';
import { OpponentListFormatterService } from './opponent-list-formatter.service';

/**
 * A single-match team SPP row named after its team (the leaderboard's
 * ranking shape needs a `name`), with the team's and every opponent's
 * race/coach suffix attached.
 */
type TeamSppInMatchToplistRow = Omit<TeamSppInMatchRow, 'opponents'> & {
  name: string;
  teamSuffix: string;
  opponents: (SppInMatchOpponent & { suffix: string })[];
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
  private readonly teamLink: EntityLink<TeamSppInMatchToplistRow> = {
    customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row) => row.teamId,
    label: (row) => row.teamName,
  };

  /** Shown after the team buttons: the opposing teams, then competition. */
  private readonly extraLinks: ExtraEntityLink<TeamSppInMatchToplistRow>[] = [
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

  constructor(
    private readonly teamsQueries: TeamsQueriesService,
    private readonly leaderboard: LeaderboardService,
    private readonly categoryLabel: MatchCategoryLabelService,
    private readonly teamContext: TeamContextService,
    private readonly numbers: NumberFormatterService,
    private readonly opponentList: OpponentListFormatterService,
  ) {}

  resolve(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<TeamSppInMatchToplistRow>({
      fetchRows: async (limit) =>
        this.decorate(
          await this.teamsQueries.topTeamsBySppInMatch(scope, limit),
        ),
      timeoutMessage: TEAM_SPP_IN_MATCH_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: TEAM_SPP_IN_MATCH_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      extraEntityLinks: this.extraLinks,
      formatRow: (row) => this.formatRow(row, scope),
    });
  }

  /**
   * TeamContextService attaches one `contextSuffix` per call, so the own
   * teams and the opponents are looked up separately. The opponents of every
   * row are flattened into one lookup and handed back to their rows in
   * order. attachSuffixes preserves input order.
   */
  private async decorate(
    rows: TeamSppInMatchRow[],
  ): Promise<TeamSppInMatchToplistRow[]> {
    const [own, opponentSuffixes] = await Promise.all([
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
      name: row.teamName,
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
    row: TeamSppInMatchToplistRow & { rank: number },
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
      `${row.rank}. ${row.teamName}${row.teamSuffix} — ${this.numbers.count(row.count)} SPP — ` +
      `vs ${this.opponentList.format(row.opponents)} — ${matchDetails}`
    );
  }
}

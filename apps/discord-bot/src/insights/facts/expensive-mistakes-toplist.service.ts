import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import type { FactScope } from '@blood-bowl-tracker/game-data';
import { TeamsStatisticsService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  EXPENSIVE_MISTAKES_BIGGEST_TOPLIST_NO_DATA_MESSAGE,
  EXPENSIVE_MISTAKES_BIGGEST_TOPLIST_TIMEOUT_MESSAGE,
  EXPENSIVE_MISTAKES_TOTAL_TOPLIST_NO_DATA_MESSAGE,
  EXPENSIVE_MISTAKES_TOTAL_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { EntityLink } from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';

type MistakeRow = { teamId: number; name: string; count: number };
type BiggestMistakeRow = MistakeRow & {
  date: string;
  category: MatchCategory;
};

/**
 * Two hand-written resolvers (rather than the uniform toplist-factory shape)
 * because each needs a different custom `formatRow`: the totals list appends
 * `gp`, and the biggest-events list also appends the match date — and the
 * factory applies a single formatRow across a whole titles table, so the two
 * cannot share one. Both rank in the application layer via LeaderboardService's
 * resolveToplist/topRanksWithTies.
 */
@Injectable()
export class ExpensiveMistakesToplistService {
  private readonly teamLink: EntityLink<{ teamId: number }> = {
    customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
    entityId: (row: { teamId: number }) => row.teamId,
  };

  constructor(
    private readonly teamStatistics: TeamsStatisticsService,
    private readonly leaderboard: LeaderboardService,
    private readonly categoryLabel: MatchCategoryLabelService,
    private readonly teamContext: TeamContextService,
    private readonly numbers: NumberFormatterService,
  ) {}

  /** Money rendered with a thousands separator and a `gp` suffix, e.g. `150,000 gp`. */
  private gp(amount: number): string {
    return `${this.numbers.count(amount)} gp`;
  }

  /**
   * Neither list is scoped to a single race or coach, so both toplists show
   * both, matching every TeamToplistService toplist.
   */
  private decorateTeamRows<T extends { teamId: number }>(
    rows: T[],
  ): Promise<(T & { contextSuffix: string })[]> {
    return this.teamContext.attachSuffixes(rows, (row) => row.teamId, {
      includeRace: true,
      includeCoach: true,
    });
  }

  resolveTotal(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<
      MistakeRow & { contextSuffix?: string }
    >({
      title: 'Teams by money lost to expensive mistakes',
      fetchRows: async (limit) =>
        this.decorateTeamRows(
          await this.teamStatistics.sumExpensiveMistakesByTeam(scope, limit),
        ),
      timeoutMessage: EXPENSIVE_MISTAKES_TOTAL_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: EXPENSIVE_MISTAKES_TOTAL_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      formatRow: (row) =>
        `${row.rank}. ${row.name}${row.contextSuffix ?? ''} — ${this.gp(row.count)}`,
    });
  }

  resolveBiggest(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<
      BiggestMistakeRow & { contextSuffix?: string }
    >({
      title: 'Biggest expensive mistakes',
      fetchRows: async (limit) =>
        this.decorateTeamRows(
          await this.teamStatistics.listBiggestExpensiveMistakes(scope, limit),
        ),
      timeoutMessage: EXPENSIVE_MISTAKES_BIGGEST_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: EXPENSIVE_MISTAKES_BIGGEST_TOPLIST_NO_DATA_MESSAGE,
      entityLink: this.teamLink,
      formatRow: (row) =>
        `${row.rank}. ${row.name}${row.contextSuffix ?? ''} — ${this.gp(row.count)} (${this.suffix(row)})`,
    });
  }

  /** The parenthesised suffix: the date, plus the label of a knock-out stage. */
  private suffix(row: { date: string; category: MatchCategory }): string {
    const label = this.categoryLabel.notableLabel(row.category);
    return label === undefined ? row.date : `${row.date}, ${label}`;
  }
}

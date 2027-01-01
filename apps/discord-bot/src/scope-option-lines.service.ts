import type {
  CompetitionGroupSummary,
  LeagueAndDates,
  LeagueSummary,
} from '@blood-bowl-tracker/game-data-queries';
import {
  CompetitionGroupsQueriesService,
  CompetitionsQueriesService,
  ErasQueriesService,
  LeaguesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import {
  ComponentTextService,
  MAX_OPTION_TEXT_LENGTH,
} from './component-text.service';
import { DateRangeFormatterService } from './shared/date-range-formatter.service';
import { NumberFormatterService } from './shared/number-formatter.service';

/**
 * The second lines of dropdown options for the entities that scope others:
 * competitions, competition groups, eras and leagues. Each method reads one
 * kind in one batch query and returns its lines keyed by entity id; an entity
 * that is not found has none. `EntityOptionDescriptionsService` decides when
 * to read them and handles failures.
 */
@Injectable()
export class ScopeOptionLinesService {
  constructor(
    private readonly competitions: CompetitionsQueriesService,
    private readonly competitionGroups: CompetitionGroupsQueriesService,
    private readonly eras: ErasQueriesService,
    private readonly leagues: LeaguesQueriesService,
    private readonly dateRanges: DateRangeFormatterService,
    private readonly numbers: NumberFormatterService,
    private readonly componentText: ComponentTextService,
  ) {}

  async competitionLines(
    competitionIds: number[],
  ): Promise<Map<number, string>> {
    return this.datedLines(
      await this.competitions.getLeagueAndDatesByIds(competitionIds),
    );
  }

  async eraLines(eraIds: number[]): Promise<Map<number, string>> {
    return this.datedLines(await this.eras.getLeagueAndDatesByIds(eraIds));
  }

  async competitionGroupLines(
    competitionGroupIds: number[],
  ): Promise<Map<number, string>> {
    const summaries =
      await this.competitionGroups.getSummariesByIds(competitionGroupIds);
    return new Map(
      [...summaries].map(([id, summary]) => [id, this.groupLine(summary)]),
    );
  }

  async leagueLines(leagueIds: number[]): Promise<Map<number, string>> {
    const summaries = await this.leagues.getSummariesByIds(leagueIds);
    return new Map(
      [...summaries].map(([id, summary]) => [id, this.leagueLine(summary)]),
    );
  }

  private datedLines(
    entities: ReadonlyMap<number, LeagueAndDates>,
  ): Map<number, string> {
    return new Map(
      [...entities].map(([id, { leagueName, startDate, endDate }]) => [
        id,
        this.afterLeagueName(
          leagueName,
          this.dateRanges.format(startDate, endDate),
        ),
      ]),
    );
  }

  private groupLine({
    leagueName,
    competitionCount,
    startDate,
    endDate,
  }: CompetitionGroupSummary): string {
    return this.afterLeagueName(
      leagueName,
      [
        this.numbers.counted(competitionCount, 'competition'),
        ...this.years(startDate, endDate),
      ].join(', '),
    );
  }

  private leagueLine({
    eraCount,
    competitionCount,
    startDate,
    endDate,
  }: LeagueSummary): string {
    return [
      ...this.years(startDate, endDate),
      this.numbers.counted(eraCount, 'era'),
      this.numbers.counted(competitionCount, 'competition'),
    ].join(', ');
  }

  /** The years as a part of a line; no part when nothing has started. */
  private years(startDate: string | null, endDate: string | null): string[] {
    return startDate === null
      ? []
      : [this.dateRanges.formatYears(startDate, endDate)];
  }

  /**
   * The league name followed by `details`. Only the name is cut to fit, so the
   * details always show. A blank name is left out.
   */
  private afterLeagueName(leagueName: string, details: string): string {
    const name = leagueName.trim();
    if (name === '') {
      return details;
    }
    const ending = `, ${details}`;
    return `${this.componentText.fitText(name, MAX_OPTION_TEXT_LENGTH - ending.length)}${ending}`;
  }
}

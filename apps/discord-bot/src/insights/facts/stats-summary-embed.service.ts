import type {
  MatchStatusCounts,
  NominationCounts,
  TrophyAwardRecipientCounts,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { NumberFormatterService } from '../../shared/number-formatter.service';

/**
 * The one description every stats view renders, in the one order. Leagues, eras
 * and competitions arrive pre-rendered because the era and competition views
 * state them as literals ("Leagues: 1") where the all-time view counts them,
 * and the competitions line folds in its seasons/cups breakdown.
 */
export interface StatsSummaryValues {
  leagues: string;
  eras: string;
  externalSystems: number;
  rulesSets: number;
  races: number;
  positions: number;
  skills: number;
  keywords: number;
  coaches: number;
  competitions: string;
  /**
   * A plain number in every view: the competition view has exactly one group
   * (`competitions.competitionGroupId` is NOT NULL), so it passes the literal
   * 1 rather than querying for it.
   */
  competitionGroups: number;
  trophies: number;
  trophyAwards: TrophyAwardRecipientCounts;
  nominations: NominationCounts;
  teams: number;
  players: number;
  matches: MatchStatusCounts;
  matchEvents: number;
}

/** Renders the counts of a stats view as its embed. */
@Injectable()
export class StatsSummaryEmbedService {
  constructor(private readonly numbers: NumberFormatterService) {}

  render(values: StatsSummaryValues): InteractionReplyOptions {
    const description = [
      `Leagues: ${values.leagues}`,
      `Eras: ${values.eras}`,
      `External systems: ${this.numbers.count(values.externalSystems)}`,
      `Rules sets: ${this.numbers.count(values.rulesSets)}`,
      `Races: ${this.numbers.count(values.races)}`,
      `Positions: ${this.numbers.count(values.positions)}`,
      `Skills: ${this.numbers.count(values.skills)}`,
      `Keywords: ${this.numbers.count(values.keywords)}`,
      `Coaches: ${this.numbers.count(values.coaches)}`,
      `Competitions: ${values.competitions}`,
      `Competition groups: ${this.numbers.count(values.competitionGroups)}`,
      `Trophies: ${this.numbers.count(values.trophies)}`,
      `Trophy awards: ${this.trophyAwardsLine(values.trophyAwards)}`,
      `Season MVP nominations: ${this.nominationsLine(values.nominations)}`,
      `Teams: ${this.numbers.count(values.teams)}`,
      `Players: ${this.numbers.count(values.players)}`,
      `Matches: ${this.matchesLine(values.matches)}`,
      `Match events: ${this.numbers.count(values.matchEvents)}`,
    ].join('\n');

    return { embeds: [{ title: 'Statistics', description }] };
  }

  /** `12 (8 seasons, 4 cups)`, with each noun agreeing with its number. */
  competitionsLine(total: number, seasons: number, cups: number): string {
    return `${this.numbers.count(total)} (${this.numbers.counted(seasons, 'season')}, ${this.numbers.counted(cups, 'cup')})`;
  }

  /** `12 (8 team, 4 player)`. */
  private trophyAwardsLine({
    teamAwards,
    playerAwards,
  }: TrophyAwardRecipientCounts): string {
    return `${this.numbers.count(teamAwards + playerAwards)} (${this.numbers.count(teamAwards)} team, ${this.numbers.count(playerAwards)} player)`;
  }

  /** `12 (8 by users, 4 by the bot)`. */
  private nominationsLine({ byUsers, byBot }: NominationCounts): string {
    return `${this.numbers.count(byUsers + byBot)} (${this.numbers.count(byUsers)} by users, ${this.numbers.count(byBot)} by the bot)`;
  }

  /** `12 (2 planned, 1 scheduled, 9 played)`. */
  private matchesLine({
    planned,
    scheduled,
    played,
  }: MatchStatusCounts): string {
    return `${this.numbers.count(planned + scheduled + played)} (${this.numbers.count(planned)} planned, ${this.numbers.count(scheduled)} scheduled, ${this.numbers.count(played)} played)`;
  }
}

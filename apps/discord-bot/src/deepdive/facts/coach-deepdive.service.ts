import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import type { EntityComponentEntry } from '../../entity-components.service';
import { EntityComponentsService } from '../../entity-components.service';
import {
  DEEPDIVE_COACH_CAREER_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_ERAS_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_NO_MATCHES_MESSAGE,
  DEEPDIVE_COACH_NOT_FOUND_MESSAGE,
  DEEPDIVE_COACH_TEAM_CONTEXT_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_TEAMS_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_TIMEOUT_MESSAGE,
} from '../../error-messages';
import {
  LeaderboardService,
  MAX_LEADERBOARD_ENTRIES,
} from '../../insights/leaderboard.service';
import { TeamContextService } from '../../insights/team-context.service';
import { DateRangeFormatterService } from '../../shared/date-range-formatter.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import {
  COACH_BUTTON_CUSTOM_ID_PREFIX,
  ERA_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import { CoachRecentTeamsSectionService } from './coach-recent-teams-section.service';
import { CoachTrophiesSectionService } from './coach-trophies-section.service';

interface Coach {
  id: number;
  name: string;
}
interface CareerSpan {
  start: string;
  end: string;
}
interface TopTeam {
  id: number;
  name: string;
  count: number;
}
interface Era {
  id: number;
  name: string;
}

/** Position at which the top-teams list opens a tie group (5th place). */
const TOP_TEAMS_TOP_ENTRIES = 5;

/**
 * Composes the coach header (eras), career span, trophies, recent teams and
 * top-teams list into a single embed. The trophy and recent-teams blocks come
 * from their own section services, which handle their own timeouts and return
 * the message to reply with when one fires. Shared by `/deepdive coach:<id>`
 * and the coach deepdive buttons. Each DB call is wrapped in
 * `databaseTimeout.run` with a `null` sentinel so a timeout is
 * distinguishable from a genuine "not found" / "no matches" (`undefined`).
 */
@Injectable()
export class CoachDeepdiveService {
  constructor(
    private readonly coachesQueries: CoachesQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly leaderboard: LeaderboardService,
    private readonly entityComponents: EntityComponentsService,
    private readonly teamContext: TeamContextService,
    private readonly numbers: NumberFormatterService,
    private readonly dateRangeFormatter: DateRangeFormatterService,
    private readonly trophiesSection: CoachTrophiesSectionService,
    private readonly recentTeamsSection: CoachRecentTeamsSectionService,
  ) {}

  async resolve(coachId: number): Promise<string | InteractionReplyOptions> {
    const coach: Coach | undefined | null = await this.databaseTimeout.run(
      this.coachesQueries.findById(coachId),
      null,
    );
    if (coach === null) {
      return DEEPDIVE_COACH_TIMEOUT_MESSAGE;
    }
    if (coach === undefined) {
      return DEEPDIVE_COACH_NOT_FOUND_MESSAGE;
    }

    const eraRows: Era[] | null = await this.databaseTimeout.run(
      this.coachesQueries.listEras(coachId),
      null,
    );
    if (eraRows === null) {
      return DEEPDIVE_COACH_ERAS_TIMEOUT_MESSAGE;
    }
    const eraNames =
      eraRows.length > 0
        ? eraRows.map((era) => era.name).join(', ')
        : 'None recorded';
    const headerEntries: EntityComponentEntry[] = eraRows.map((era) => ({
      customIdPrefix: ERA_BUTTON_CUSTOM_ID_PREFIX,
      entityId: String(era.id),
      label: era.name,
    }));

    const span: CareerSpan | undefined | null = await this.databaseTimeout.run(
      this.coachesQueries.getCareerSpan(coachId),
      null,
    );
    if (span === null) {
      return DEEPDIVE_COACH_CAREER_TIMEOUT_MESSAGE;
    }
    if (span === undefined) {
      const { components, overflowNote } =
        await this.entityComponents.buildEntityComponents(headerEntries);
      return {
        embeds: [
          {
            title: `${this.entityComponents.getEmojiForPrefix(COACH_BUTTON_CUSTOM_ID_PREFIX)} ${coach.name}`,
            description: [
              `Eras: ${eraNames}`,
              DEEPDIVE_COACH_NO_MATCHES_MESSAGE,
              ...(overflowNote === undefined ? [] : [overflowNote]),
            ].join('\n'),
          },
        ],
        ...(components.length > 0 ? { components } : {}),
      };
    }

    const topTeams: TopTeam[] | null = await this.databaseTimeout.run(
      this.coachesQueries.getTopTeamsByMatchesPlayed(
        coachId,
        MAX_LEADERBOARD_ENTRIES,
      ),
      null,
    );
    if (topTeams === null) {
      return DEEPDIVE_COACH_TEAMS_TIMEOUT_MESSAGE;
    }

    const { rows: ranked, truncatedCount } = this.leaderboard.topRanksWithTies(
      topTeams,
      TOP_TEAMS_TOP_ENTRIES,
    );
    // The list is already scoped to this one coach, so only the race adds
    // information; the coach half would repeat on every row. Wrapped in the
    // same timeout handling as every other DB call in this method, since
    // attachSuffixes does its own DB round trip.
    const decorated:
      (TopTeam & { rank: number; contextSuffix: string })[] | null =
      await this.databaseTimeout.run(
        this.teamContext.attachSuffixes(ranked, (row) => row.id, {
          includeRace: true,
          includeCoach: false,
        }),
        null,
      );
    if (decorated === null) {
      return DEEPDIVE_COACH_TEAM_CONTEXT_TIMEOUT_MESSAGE;
    }
    const teamLines = decorated.map(
      (row) =>
        `${row.rank}. ${row.name}${row.contextSuffix} — ${this.numbers.count(row.count)}`,
    );
    if (truncatedCount > 0) {
      teamLines.push(`…and ${this.numbers.count(truncatedCount)} more tied.`);
    }

    const trophies = await this.trophiesSection.build(coachId);
    if (typeof trophies === 'string') {
      return trophies;
    }
    const recentTeams = await this.recentTeamsSection.build(coachId);
    if (typeof recentTeams === 'string') {
      return recentTeams;
    }

    // buildEntityComponents has no internal prioritisation (first-N /
    // first-group wins), so the order here is the button priority: trophies
    // (the most specific content), then recent teams, then top teams, then
    // the era header. A recent team that is also a top team keeps only its
    // top-team button, so it is not offered twice.
    const topTeamEntries = ranked.map((row): EntityComponentEntry => ({
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: String(row.id),
      label: row.name,
    }));
    const topTeamIds = new Set(topTeamEntries.map((entry) => entry.entityId));
    const { components, overflowNote } =
      await this.entityComponents.buildEntityComponents([
        ...trophies.entries,
        ...recentTeams.entries.filter(
          (entry) => !topTeamIds.has(entry.entityId),
        ),
        ...topTeamEntries,
        ...headerEntries,
      ]);

    // An empty section is omitted outright, its blank line included.
    const blocks = [
      trophies.lines,
      recentTeams.lines,
      ['Top teams by matches played:', ...teamLines],
    ].filter((block) => block.length > 0);
    const description = [
      `Eras: ${eraNames}`,
      `Career: ${this.dateRangeFormatter.format(span.start, span.end)}`,
      ...blocks.flatMap((block) => ['', ...block]),
      ...(overflowNote === undefined ? [] : [overflowNote]),
    ].join('\n');

    return {
      embeds: [
        {
          title: `${this.entityComponents.getEmojiForPrefix(COACH_BUTTON_CUSTOM_ID_PREFIX)} ${coach.name}`,
          description: this.enforceDescriptionLimit(description),
        },
      ],
      ...(components.length > 0 ? { components } : {}),
    };
  }

  /**
   * Absolute safety net for Discord's embed description limit. The trophy
   * (20 rows), recent-teams (5 rows) and top-teams (up to 10 rows) blocks are
   * row-capped, but names have no length ceiling, so a handful of long names
   * could still exceed the limit and make Discord reject the whole
   * interaction. Same shape as `PlayerDeepdiveService.enforceDescriptionLimit`.
   */
  private enforceDescriptionLimit(description: string): string {
    if (description.length <= MAX_DESCRIPTION_LENGTH) {
      return description;
    }
    return `${description.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…`;
  }
}

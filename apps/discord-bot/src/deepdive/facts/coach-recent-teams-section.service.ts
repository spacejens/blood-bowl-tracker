import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  DEEPDIVE_COACH_RECENT_TEAM_CONTEXT_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_RECENT_TEAMS_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { TeamContextService } from '../../insights/team-context.service';
import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../button-custom-ids';
import type { CoachDeepdiveSection } from './coach-deepdive-section';

interface RecentTeam {
  id: number;
  name: string;
  lastPlayed: string;
}

/** How many of the coach's most recently played teams are listed. */
const MAX_RECENT_TEAMS = 5;

/**
 * The coach deepdive's "Recent teams:" block: the coach's most recently
 * played teams, newest first, each with its race and the day of its latest
 * match, plus a drill-down entry per team. Only the race is appended: the
 * whole list is scoped to the one coach the embed is about. Each database
 * call is wrapped in `databaseTimeout.run` with a `null` sentinel, and a
 * timeout is returned as the message the deepdive should reply with.
 */
@Injectable()
export class CoachRecentTeamsSectionService {
  constructor(
    private readonly coachesQueries: CoachesQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly teamContext: TeamContextService,
  ) {}

  async build(coachId: number): Promise<CoachDeepdiveSection | string> {
    const teams: RecentTeam[] | null = await this.databaseTimeout.run(
      this.coachesQueries.getRecentTeams(coachId, MAX_RECENT_TEAMS),
      null,
    );
    if (teams === null) {
      return DEEPDIVE_COACH_RECENT_TEAMS_TIMEOUT_MESSAGE;
    }
    if (teams.length === 0) {
      return { lines: [], entries: [] };
    }

    const decorated: (RecentTeam & { contextSuffix: string })[] | null =
      await this.databaseTimeout.run(
        this.teamContext.attachSuffixes(teams, (team) => team.id, {
          includeRace: true,
          includeCoach: false,
        }),
        null,
      );
    if (decorated === null) {
      return DEEPDIVE_COACH_RECENT_TEAM_CONTEXT_TIMEOUT_MESSAGE;
    }

    return {
      lines: [
        'Recent teams:',
        ...decorated.map(
          (team) => `${team.name}${team.contextSuffix} — ${team.lastPlayed}`,
        ),
      ],
      entries: teams.map((team) => ({
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(team.id),
        label: team.name,
      })),
    };
  }
}

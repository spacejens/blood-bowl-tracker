import type { OnThisDateScheduledMatch } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import { time, TimestampStyles } from 'discord.js';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import { OVERFLOW_NOTE_BUDGET } from '../../description-limits';
import type { EntityComponentEntry } from '../../entity-components.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';

const HEADING = 'Scheduled matches:';

/**
 * The most characters the section may take, so a busy match day cannot crowd
 * the rest of the reply out of Discord's description limit.
 */
const MAX_SECTION_LENGTH = 2000;

export interface ScheduledMatchesSectionOptions {
  /** In the order to show them. */
  matches: OnThisDateScheduledMatch[];
  /** False when the reply is about one competition, which its title names. */
  showCompetition: boolean;
}

export interface ScheduledMatchesSection {
  /** The heading and the rows, or nothing without matches. */
  lines: string[];
  /** One drill-down entry per team of each match that made it into the text. */
  entries: EntityComponentEntry[];
}

/** Builds the "Scheduled matches:" section of the on-this-date insight. */
@Injectable()
export class ScheduledMatchesSectionService {
  constructor(private readonly numbers: NumberFormatterService) {}

  /**
   * Shows the leading matches that fit in `MAX_SECTION_LENGTH`, and an exact
   * note for the rest. Only shown matches get entries, so no button points at
   * a team the reader cannot see.
   */
  build(options: ScheduledMatchesSectionOptions): ScheduledMatchesSection {
    const { matches, showCompetition } = options;
    if (matches.length === 0) {
      return { lines: [], entries: [] };
    }

    let budget = MAX_SECTION_LENGTH - HEADING.length - OVERFLOW_NOTE_BUDGET;
    const lines = [HEADING];
    const shown: OnThisDateScheduledMatch[] = [];
    for (const match of matches) {
      const row = this.row(match, showCompetition);
      const cost = row.length + 1; // the newline before the row
      if (cost > budget) {
        break;
      }
      budget -= cost;
      lines.push(row);
      shown.push(match);
    }

    const notShown = matches.length - shown.length;
    if (notShown > 0) {
      lines.push(`…and ${this.numbers.count(notShown)} more not shown.`);
    }
    return {
      lines,
      entries: shown.flatMap((match) => this.entries(match)),
    };
  }

  /**
   * The time is a Discord timestamp, which each reader sees in their own time
   * zone. Near midnight UTC the shown day can differ from the asked date.
   */
  private row(
    match: OnThisDateScheduledMatch,
    showCompetition: boolean,
  ): string {
    const when = time(match.scheduledAt, TimestampStyles.LongDateShortTime);
    const teams = match.teams
      .map((team) => `${team.teamName} (${team.raceName}, ${team.coachName})`)
      .join(' vs ');
    const competition = showCompetition ? ` (${match.competitionName})` : '';
    return `${when} — ${teams}${competition}`;
  }

  private entries(match: OnThisDateScheduledMatch): EntityComponentEntry[] {
    return match.teams.map((team) => ({
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: String(team.teamId),
      label: team.teamName,
    }));
  }
}

import type { TrophySummary } from '@blood-bowl-tracker/game-data-queries';
import {
  PositionsQueriesService,
  RacesQueriesService,
  TrophiesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { NumberFormatterService } from './shared/number-formatter.service';

/**
 * The second lines of dropdown options for races, positions and trophies.
 * Each method reads one kind in one batch query and returns its lines keyed
 * by entity id; an entity with nothing to say has none.
 * `EntityOptionDescriptionsService` decides when to read them and handles
 * failures. Lines are not shortened here: whoever builds the option cuts the
 * end of one that is too long.
 */
@Injectable()
export class CatalogOptionLinesService {
  constructor(
    private readonly races: RacesQueriesService,
    private readonly positions: PositionsQueriesService,
    private readonly trophies: TrophiesQueriesService,
    private readonly numbers: NumberFormatterService,
  ) {}

  async raceLines(raceIds: number[]): Promise<Map<number, string>> {
    const teamCounts = await this.races.getTeamCountsByIds(raceIds);
    return new Map(
      [...teamCounts].map(([id, teamCount]) => [
        id,
        teamCount === 0 ? 'No teams' : this.numbers.counted(teamCount, 'team'),
      ]),
    );
  }

  async positionLines(positionIds: number[]): Promise<Map<number, string>> {
    const raceNames = await this.positions.getRaceNamesByIds(positionIds);
    return new Map(
      [...raceNames].flatMap(([id, names]) => {
        const line = names
          .map((name) => name.trim())
          .filter((name) => name !== '')
          .join(', ');
        return line === '' ? [] : [[id, line] as const];
      }),
    );
  }

  async trophyLines(trophyIds: number[]): Promise<Map<number, string>> {
    const summaries = await this.trophies.getSummariesByIds(trophyIds);
    return new Map(
      [...summaries].map(([id, summary]) => [id, this.trophyLine(summary)]),
    );
  }

  /**
   * Group or league, recipient and description. A blank name or description
   * is left out; without the name, the recipient starts the line.
   */
  private trophyLine({
    scopeName,
    recipientKind,
    description,
  }: TrophySummary): string {
    const name = scopeName.trim();
    const recipient = `${recipientKind} trophy`;
    const start =
      name === ''
        ? `${recipient.charAt(0).toUpperCase()}${recipient.slice(1)}`
        : `${name}, ${recipient}`;
    const details = description?.trim() ?? '';
    return details === '' ? start : `${start}: ${details}`;
  }
}

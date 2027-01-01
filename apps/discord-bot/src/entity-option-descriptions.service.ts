import type { CoachTeamSummary } from '@blood-bowl-tracker/game-data-queries';
import {
  CoachTeamSummariesService,
  PlayerContextNamesService,
  StarPlayersService,
  TeamRaceCoachNamesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import {
  ComponentTextService,
  MAX_OPTION_TEXT_LENGTH,
} from './component-text.service';
import { DatabaseTimeoutService } from './database-timeout.service';
import type { ButtonCustomIdPrefix } from './deepdive/button-custom-ids';
import {
  COACH_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from './deepdive/button-custom-ids';
import { NumberFormatterService } from './shared/number-formatter.service';

/** One entity offered in a dropdown: its routing prefix and bare id. */
export interface EntityOptionTarget {
  customIdPrefix: ButtonCustomIdPrefix;
  entityId: string;
}

/** Second lines by routing prefix and entity id; an entity without one is absent. */
export type EntityOptionDescriptions = ReadonlyMap<
  ButtonCustomIdPrefix,
  ReadonlyMap<string, string>
>;

/**
 * How long to wait for one lookup, unless the caller says otherwise. `/insights`
 * and `/deepdive` replies are not deferred and have to land inside Discord's ~3
 * second window, and these lists have already had one database guard of 2
 * seconds, so a slow lookup is given up on early. A caller that has deferred
 * its reply can afford to wait longer.
 */
const OPTION_LINES_TIMEOUT_MS = 800;

/** Reads the second lines of one kind of entity, keyed by entity id. */
type LineLookup = (entityIds: number[]) => Promise<Map<number, string>>;

/**
 * The second line of dropdown options, which tells apart entities of the same
 * name. The one place that words it, for every dropdown that offers entities.
 * To give another kind of entity a second line, add its lookup to `lookups`.
 *
 * One batch query per kind. The line is extra context, so a lookup that times
 * out or fails leaves its options without one instead of failing the reply.
 * Whoever builds the option cuts a line that is too long; only a line whose
 * end must survive the cut is shortened here.
 */
@Injectable()
export class EntityOptionDescriptionsService {
  private readonly logger = new Logger(EntityOptionDescriptionsService.name);

  private readonly lookups: ReadonlyMap<ButtonCustomIdPrefix, LineLookup> =
    new Map<ButtonCustomIdPrefix, LineLookup>([
      [PLAYER_BUTTON_CUSTOM_ID_PREFIX, (ids) => this.playerLines(ids)],
      [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, (ids) => this.starPlayerLines(ids)],
      [TEAM_BUTTON_CUSTOM_ID_PREFIX, (ids) => this.teamLines(ids)],
      [COACH_BUTTON_CUSTOM_ID_PREFIX, (ids) => this.coachLines(ids)],
    ]);

  constructor(
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly playerContextNames: PlayerContextNamesService,
    private readonly starPlayers: StarPlayersService,
    private readonly teamRaceCoachNames: TeamRaceCoachNamesService,
    private readonly coachTeamSummaries: CoachTeamSummariesService,
    private readonly numbers: NumberFormatterService,
    private readonly componentText: ComponentTextService,
    private readonly errorLog: ErrorLogService,
  ) {}

  async linesFor(
    targets: readonly EntityOptionTarget[],
    timeoutMs: number = OPTION_LINES_TIMEOUT_MS,
  ): Promise<EntityOptionDescriptions> {
    const kinds = Map.groupBy(targets, (target) => target.customIdPrefix);
    const lines = [...kinds].flatMap(([prefix, group]) => {
      const lookup = this.lookups.get(prefix);
      return lookup === undefined
        ? []
        : [this.linesOfKind(prefix, lookup(this.ids(group)), timeoutMs)];
    });
    return new Map(await Promise.all(lines));
  }

  private ids(targets: readonly EntityOptionTarget[]): number[] {
    return targets.map((target) => Number(target.entityId));
  }

  private async linesOfKind(
    prefix: ButtonCustomIdPrefix,
    lookup: Promise<Map<number, string>>,
    timeoutMs: number,
  ): Promise<[ButtonCustomIdPrefix, ReadonlyMap<string, string>]> {
    let lines = new Map<number, string>();
    try {
      lines = await this.databaseTimeout.run(lookup, lines, timeoutMs);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to look up the second lines of dropdown options',
        error,
      );
    }
    return [
      prefix,
      new Map([...lines].map(([id, line]) => [String(id), line])),
    ];
  }

  /** The context a player's name has in the toplists, except the race. */
  private async playerLines(playerIds: number[]): Promise<Map<number, string>> {
    const names =
      await this.playerContextNames.getPlayerContextNamesByIds(playerIds);
    return new Map(
      [...names].flatMap(
        ([id, { positionName, teamName, eraName, coachName }]) => {
          const line = this.joinNames([
            positionName,
            teamName,
            eraName,
            coachName,
          ]);
          return line === '' ? [] : [[id, line] as const];
        },
      ),
    );
  }

  private async starPlayerLines(
    positionIds: number[],
  ): Promise<Map<number, string>> {
    const totals =
      await this.starPlayers.getHireTotalsByPositionIds(positionIds);
    return new Map(
      [...totals].map(([id, { hireCount, teamCount }]) => [
        id,
        hireCount === 0
          ? 'Never hired'
          : `Hired ${this.numbers.counted(hireCount, 'time')} by ${this.numbers.counted(teamCount, 'team')}`,
      ]),
    );
  }

  private async teamLines(teamIds: number[]): Promise<Map<number, string>> {
    const names =
      await this.teamRaceCoachNames.getRaceAndCoachNamesByIds(teamIds);
    return new Map(
      [...names].flatMap(([id, { raceName, coachName }]) => {
        const line = this.joinNames([raceName, coachName]);
        return line === '' ? [] : [[id, line] as const];
      }),
    );
  }

  private async coachLines(coachIds: number[]): Promise<Map<number, string>> {
    const summaries =
      await this.coachTeamSummaries.getTeamSummariesByIds(coachIds);
    return new Map(
      [...summaries].flatMap(([id, summary]) => {
        const line = this.coachLine(summary);
        return line === '' ? [] : [[id, line] as const];
      }),
    );
  }

  /**
   * Latest team, number of other teams and years of play. Only the team name
   * is cut to fit, so the count and years always show. A blank team name is
   * left out together with the count, which means nothing without it.
   */
  private coachLine({
    latestTeamName,
    teamCount,
    played,
  }: CoachTeamSummary): string {
    const years =
      played === undefined ? '' : this.yearRange(played.start, played.end);
    const name = latestTeamName.trim();
    if (name === '') {
      return years;
    }
    const others =
      teamCount > 1 ? ` + ${this.numbers.count(teamCount - 1)} more` : '';
    const ending = `${others}${years === '' ? '' : `, ${years}`}`;
    return `${this.componentText.fitText(name, MAX_OPTION_TEXT_LENGTH - ending.length)}${ending}`;
  }

  /** The years of two YYYY-MM-DD days, written once when they are the same. */
  private yearRange(start: string, end: string): string {
    const startYear = start.slice(0, 4);
    const endYear = end.slice(0, 4);
    return startYear === endYear ? startYear : `${startYear}–${endYear}`;
  }

  private joinNames(names: readonly string[]): string {
    return names
      .map((name) => name.trim())
      .filter((name) => name !== '')
      .join(', ');
  }
}

import {
  PlayerContextNamesService,
  StarPlayersService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from './database-timeout.service';
import type { ButtonCustomIdPrefix } from './deepdive/button-custom-ids';
import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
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
 * Lines are returned at full length; whoever builds the option cuts them.
 */
@Injectable()
export class EntityOptionDescriptionsService {
  private readonly logger = new Logger(EntityOptionDescriptionsService.name);

  private readonly lookups: ReadonlyMap<ButtonCustomIdPrefix, LineLookup> =
    new Map<ButtonCustomIdPrefix, LineLookup>([
      [PLAYER_BUTTON_CUSTOM_ID_PREFIX, (ids) => this.playerLines(ids)],
      [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, (ids) => this.starPlayerLines(ids)],
    ]);

  constructor(
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly playerContextNames: PlayerContextNamesService,
    private readonly starPlayers: StarPlayersService,
    private readonly numbers: NumberFormatterService,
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
          const line = [positionName, teamName, eraName, coachName]
            .map((name) => name.trim())
            .filter((name) => name !== '')
            .join(', ');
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
}

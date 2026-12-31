import type {
  PositionCharacteristics,
  PositionKeyword,
  PositionStartingSkill,
} from '@blood-bowl-tracker/game-data';
import {
  PositionRulesSetKeywordsService,
  PositionRulesSetSkillsService,
  PositionRulesSetsService,
} from '@blood-bowl-tracker/game-data';
import type {
  PositionHeader,
  PositionTopPlayer,
} from '@blood-bowl-tracker/game-data-queries';
import { PositionsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import type { EntityComponentEntry } from '../../entity-components.service';
import { EntityComponentsService } from '../../entity-components.service';
import {
  DEEPDIVE_POSITION_CHARACTERISTICS_TIMEOUT_MESSAGE,
  DEEPDIVE_POSITION_KEYWORDS_TIMEOUT_MESSAGE,
  DEEPDIVE_POSITION_NO_CHARACTERISTICS_MESSAGE,
  DEEPDIVE_POSITION_NO_PLAYERS_MESSAGE,
  DEEPDIVE_POSITION_NOT_FOUND_MESSAGE,
  DEEPDIVE_POSITION_PLAYER_CONTEXT_TIMEOUT_MESSAGE,
  DEEPDIVE_POSITION_PLAYER_COUNT_TIMEOUT_MESSAGE,
  DEEPDIVE_POSITION_SKILLS_TIMEOUT_MESSAGE,
  DEEPDIVE_POSITION_TIMEOUT_MESSAGE,
  DEEPDIVE_POSITION_TOP_PLAYERS_TIMEOUT_MESSAGE,
} from '../../error-messages';
import {
  LeaderboardService,
  MAX_LEADERBOARD_ENTRIES,
} from '../../insights/leaderboard.service';
import { PlayerContextService } from '../../insights/player-context.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  POSITION_BUTTON_CUSTOM_ID_PREFIX,
  RACE_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import { PositionKeywordsSectionService } from './position-keywords-section.service';
import { PositionStatLineService } from './position-stat-line.service';

/** Position at which the top-players list opens a tie group (5th place). */
const TOP_PLAYERS_TOP_ENTRIES = 5;

/**
 * Composes a position's header, its stat line under every rules set it has
 * recorded characteristics for, how many players have held it, and its top
 * players by career SPP, into a single embed. Shared by
 * `/deepdive position:<id>` and the position drill-down buttons.
 *
 * Each stat line is rendered by the shared `PositionStatLineService`, which
 * pairs a rules set's characteristics -- in *that rules set's own* declared
 * formats, since how a position changed between rules sets is the reason
 * this view exists -- with that rules set's starting skills. A rules set
 * whose Passing characteristic is `absent` omits the field entirely rather
 * than printing a placeholder, and one with no starting skills recorded
 * shows no skills at all -- just its characteristics -- rather than a
 * placeholder. The same service renders the star player deepdive's lines,
 * so the two views can never drift apart.
 *
 * Each DB call is wrapped in `databaseTimeout.run` with a `null` sentinel so
 * a timeout stays distinguishable from a genuine "not found" (`undefined`).
 */
@Injectable()
export class PositionDeepdiveService {
  constructor(
    private readonly positionsQueries: PositionsQueriesService,
    private readonly positionRulesSets: PositionRulesSetsService,
    private readonly positionRulesSetSkills: PositionRulesSetSkillsService,
    private readonly positionRulesSetKeywords: PositionRulesSetKeywordsService,
    private readonly statLine: PositionStatLineService,
    private readonly keywordsSection: PositionKeywordsSectionService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly leaderboard: LeaderboardService,
    private readonly entityComponents: EntityComponentsService,
    private readonly playerContext: PlayerContextService,
    private readonly numbers: NumberFormatterService,
  ) {}

  async resolve(positionId: number): Promise<string | InteractionReplyOptions> {
    const position: PositionHeader | undefined | null =
      await this.databaseTimeout.run(
        this.positionsQueries.findById(positionId),
        null,
      );
    if (position === null) {
      return DEEPDIVE_POSITION_TIMEOUT_MESSAGE;
    }
    if (position === undefined) {
      return DEEPDIVE_POSITION_NOT_FOUND_MESSAGE;
    }

    const rulesSetRows: PositionCharacteristics[] | null =
      await this.databaseTimeout.run(
        this.positionRulesSets.listByPosition(positionId),
        null,
      );
    if (rulesSetRows === null) {
      return DEEPDIVE_POSITION_CHARACTERISTICS_TIMEOUT_MESSAGE;
    }

    let statLines: string[];
    let keywordLines: string[] = [];
    if (rulesSetRows.length === 0) {
      statLines = [DEEPDIVE_POSITION_NO_CHARACTERISTICS_MESSAGE];
    } else {
      const skillRows: PositionStartingSkill[] | null =
        await this.databaseTimeout.run(
          this.positionRulesSetSkills.listByPosition(positionId),
          null,
        );
      if (skillRows === null) {
        return DEEPDIVE_POSITION_SKILLS_TIMEOUT_MESSAGE;
      }
      statLines = this.statLine.formatLines(rulesSetRows, skillRows);

      const keywordRows: PositionKeyword[] | null =
        await this.databaseTimeout.run(
          this.positionRulesSetKeywords.listByPosition(positionId),
          null,
        );
      if (keywordRows === null) {
        return DEEPDIVE_POSITION_KEYWORDS_TIMEOUT_MESSAGE;
      }
      keywordLines = this.keywordsSection.build(keywordRows);
    }

    const playerCount: number | null = await this.databaseTimeout.run(
      this.positionsQueries.countPlayers(positionId),
      null,
    );
    if (playerCount === null) {
      return DEEPDIVE_POSITION_PLAYER_COUNT_TIMEOUT_MESSAGE;
    }

    const topPlayers: PositionTopPlayer[] | null =
      await this.databaseTimeout.run(
        this.positionsQueries.listTopPlayersBySpp(
          positionId,
          MAX_LEADERBOARD_ENTRIES,
        ),
        null,
      );
    if (topPlayers === null) {
      return DEEPDIVE_POSITION_TOP_PLAYERS_TIMEOUT_MESSAGE;
    }

    const raceNames =
      position.races.length > 0
        ? position.races.map((race) => race.name).join(', ')
        : 'None recorded';

    // `topRanksWithTies` ranks by a `count` field, so SPP is surfaced under
    // that name for ranking only; the rendered line still reads as SPP.
    const { rows: ranked, truncatedCount } = this.leaderboard.topRanksWithTies(
      topPlayers.map((player) => ({ ...player, count: player.sppTotal })),
      TOP_PLAYERS_TOP_ENTRIES,
    );
    // Every listed player already holds this position, so repeating it would
    // say nothing new, and a position is not scoped to one race. Era is a
    // different case: a position's roster slot spans many eras, so two of
    // its top players can come from very different points in the game's
    // history, and the era is what tells them apart. Wrapped in the same
    // timeout handling as every other DB call in this method, since
    // attachSuffixes does its own DB round trip — skipped entirely when
    // there is nothing to decorate, so a position with no players never
    // risks the player-context timeout message in place of the correct
    // "no players" view.
    const decorated:
      | (PositionTopPlayer & {
          count: number;
          rank: number;
          contextSuffix: string;
        })[]
      | null =
      ranked.length === 0
        ? []
        : await this.databaseTimeout.run(
            this.playerContext.attachSuffixes(ranked, (row) => row.id, {
              includePosition: false,
              includeTeam: true,
              includeRace: false,
              includeEra: true,
              includeCoach: true,
            }),
            null,
          );
    if (decorated === null) {
      return DEEPDIVE_POSITION_PLAYER_CONTEXT_TIMEOUT_MESSAGE;
    }
    const playerLines =
      decorated.length === 0
        ? [DEEPDIVE_POSITION_NO_PLAYERS_MESSAGE]
        : decorated.map(
            (row) =>
              `${row.rank}. ${row.name}${row.contextSuffix} — ${this.numbers.count(row.sppTotal)}`,
          );
    if (truncatedCount > 0) {
      playerLines.push(`…and ${this.numbers.count(truncatedCount)} more tied.`);
    }

    // Races first, then the top players: `buildEntityComponents` has no
    // internal prioritisation (first-N wins), and a position's races are the
    // context a reader needs before any individual who held it.
    //
    // The top players get plain player buttons because they are always regular
    // players: a star position's deepdive is not reachable in normal use (see
    // `PlayerRowButtonService`).
    const entries: EntityComponentEntry[] = [
      ...position.races.map((race): EntityComponentEntry => ({
        customIdPrefix: RACE_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(race.id),
        label: race.name,
      })),
      ...ranked.map((player): EntityComponentEntry => ({
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(player.id),
        label: player.name,
      })),
    ];
    const { components, overflowNote } =
      await this.entityComponents.buildEntityComponents(entries);

    const description = [
      `Races: ${raceNames}`,
      '',
      ...statLines,
      ...keywordLines,
      '',
      `Held by ${this.numbers.counted(playerCount, 'player')}`,
      '',
      'Top players by SPP:',
      ...playerLines,
      ...(overflowNote === undefined ? [] : [overflowNote]),
    ].join('\n');

    return {
      embeds: [
        {
          title: `${this.entityComponents.getEmojiForPrefix(POSITION_BUTTON_CUSTOM_ID_PREFIX)} ${position.name}`,
          description: this.enforceDescriptionLimit(description),
        },
      ],
      ...(components.length > 0 ? { components } : {}),
    };
  }

  /**
   * Absolute safety net for Discord's embed description limit. Race and
   * player names, and how many rules sets a position spans, are all
   * unbounded in practice, so this measures the actual assembled string
   * rather than trusting any of this method's inputs to stay small — the
   * same last-resort truncation `PlayerDeepdiveService` and
   * `StarPlayerDeepdiveService` apply to their own descriptions.
   */
  private enforceDescriptionLimit(description: string): string {
    if (description.length <= MAX_DESCRIPTION_LENGTH) {
      return description;
    }
    return `${description.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…`;
  }
}

import type { CoachHonor } from '@blood-bowl-tracker/game-data-queries';
import { TrophyAwardsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import type { EntityComponentEntry } from '../../entity-components.service';
import {
  DEEPDIVE_COACH_TEAM_CONTEXT_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_TROPHIES_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { PlayerContextService } from '../../insights/player-context.service';
import { TeamContextService } from '../../insights/team-context.service';
import { EraSectionGrouperService } from '../../shared/era-section-grouper.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { TROPHY_BUTTON_CUSTOM_ID_PREFIX } from '../button-custom-ids';
import { PlayerRowButtonService } from '../player-row-button.service';
import type { CoachDeepdiveSection } from './coach-deepdive-section';

/**
 * Most honors listed in one coach embed. Deliberately its own constant, and
 * lower than the team deepdive's cap: each row here also names the winning
 * team and its race, so rows are longer, and the embed description has a
 * hard length limit. The true total comes from `countByCoach`, so the
 * overflow note reports an exact remainder.
 */
const MAX_COACH_HONORS = 20;

type PlayerCoachHonor = CoachHonor & {
  playerId: number;
  playerName: string;
  playerPositionId: number;
  playerPositionName: string;
  playerIsStarPlayer: boolean;
};

/** Context suffixes per recipient: by team id for team honors, by player id for player honors. */
interface RecipientSuffixes {
  teams: Map<number, string>;
  players: Map<number, string>;
}

/**
 * The coach deepdive's trophy block: everything the coach's teams and their
 * players have won, in per-era sections headed `<era heading> trophies:`,
 * newest era first, plus a drill-down entry per trophy (and per winning
 * player). Unlike the team deepdive, every row names its recipient, since a
 * coach can own several teams: a team award as `Team (Race)`, a player award
 * as `Player (Position, Team, Race)`. The coach is never named: the embed is
 * about that coach. Each database call is wrapped in `databaseTimeout.run`
 * with a `null` sentinel, and a timeout is returned as the message the
 * deepdive should reply with.
 */
@Injectable()
export class CoachTrophiesSectionService {
  constructor(
    private readonly trophyAwardsQueries: TrophyAwardsQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly teamContext: TeamContextService,
    private readonly playerContext: PlayerContextService,
    private readonly eraSectionGrouper: EraSectionGrouperService,
    private readonly playerRowButton: PlayerRowButtonService,
    private readonly numbers: NumberFormatterService,
  ) {}

  async build(coachId: number): Promise<CoachDeepdiveSection | string> {
    // Count and list share one timeout message: they are two halves of the
    // same "what has this coach won?" answer.
    const total: number | null = await this.databaseTimeout.run(
      this.trophyAwardsQueries.countByCoach(coachId),
      null,
    );
    if (total === null) {
      return DEEPDIVE_COACH_TROPHIES_TIMEOUT_MESSAGE;
    }
    // A coach confirmed to have won nothing has nothing to list, so skip the
    // list query rather than risk a spurious timeout on it.
    if (total === 0) {
      return { lines: [], entries: [] };
    }
    const honors: CoachHonor[] | null = await this.databaseTimeout.run(
      this.trophyAwardsQueries.listByCoach(coachId, MAX_COACH_HONORS),
      null,
    );
    if (honors === null) {
      return DEEPDIVE_COACH_TROPHIES_TIMEOUT_MESSAGE;
    }
    // A list that raced a deletion can come back empty against a stale
    // nonzero total; there is no section to head either way.
    if (honors.length === 0) {
      return { lines: [], entries: [] };
    }

    const suffixes = await this.lookUpSuffixes(honors);
    if (suffixes === null) {
      return DEEPDIVE_COACH_TEAM_CONTEXT_TIMEOUT_MESSAGE;
    }

    const lines = this.eraSectionGrouper
      .group(honors)
      .flatMap((section, index) => [
        ...(index === 0 ? [] : ['']),
        `${section.eraHeading} trophies:`,
        ...section.rows.map((honor) => this.formatHonor(honor, suffixes)),
      ]);
    const notShown = total - honors.length;
    if (notShown > 0) {
      lines.push(`…and ${this.numbers.count(notShown)} more not shown.`);
    }

    return {
      lines,
      entries: honors.flatMap((honor) => this.buildHonorEntries(honor)),
    };
  }

  /**
   * One batched lookup per recipient kind, each skipped when no honor is of
   * that kind. Returns `null` when either lookup times out.
   */
  private async lookUpSuffixes(
    honors: CoachHonor[],
  ): Promise<RecipientSuffixes | null> {
    const teamHonors = honors.filter((honor) => !this.isPlayerHonor(honor));
    const playerHonors = honors.filter((honor) => this.isPlayerHonor(honor));

    let teams = new Map<number, string>();
    if (teamHonors.length > 0) {
      const decorated = await this.databaseTimeout.run(
        this.teamContext.attachSuffixes(teamHonors, (honor) => honor.teamId, {
          includeRace: true,
          includeCoach: false,
        }),
        null,
      );
      if (decorated === null) {
        return null;
      }
      teams = new Map(
        decorated.map((honor) => [honor.teamId, honor.contextSuffix]),
      );
    }

    let players = new Map<number, string>();
    if (playerHonors.length > 0) {
      const decorated = await this.databaseTimeout.run(
        this.playerContext.attachSuffixes(
          playerHonors,
          (honor) => honor.playerId,
          {
            includePosition: true,
            includeTeam: true,
            includeRace: true,
            includeEra: false,
            includeCoach: false,
          },
        ),
        null,
      );
      if (decorated === null) {
        return null;
      }
      players = new Map(
        decorated.map((honor) => [honor.playerId, honor.contextSuffix]),
      );
    }

    return { teams, players };
  }

  /**
   * `<competition> (<trophy>): <recipient>`. The era is left off because the
   * section heading names it.
   */
  private formatHonor(honor: CoachHonor, suffixes: RecipientSuffixes): string {
    const recipient = this.isPlayerHonor(honor)
      ? `${honor.playerName}${suffixes.players.get(honor.playerId) ?? ''}`
      : `${honor.teamName}${suffixes.teams.get(honor.teamId) ?? ''}`;
    return `${honor.competitionName} (${honor.trophyName}): ${recipient}`;
  }

  /** Drill down to the trophy and, for a player award, to the player. */
  private buildHonorEntries(honor: CoachHonor): EntityComponentEntry[] {
    const trophyEntry: EntityComponentEntry = {
      customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
      entityId: String(honor.trophyId),
      label: honor.trophyName,
    };
    return this.isPlayerHonor(honor)
      ? [
          trophyEntry,
          this.playerRowButton.buildPlayerRowButton({
            playerId: honor.playerId,
            playerName: honor.playerName,
            positionId: honor.playerPositionId,
            positionName: honor.playerPositionName,
            isStarPlayer: honor.playerIsStarPlayer,
          }),
        ]
      : [trophyEntry];
  }

  /**
   * Narrows to the player-award shape. Checks every player field together so
   * the filter, the suffix lookup and both formatters agree on what counts as
   * a player honor (the fields are all null or all set, since `players` and
   * `positions` are left-joined and `players.position_id` is NOT NULL).
   */
  private isPlayerHonor(honor: CoachHonor): honor is PlayerCoachHonor {
    return (
      honor.playerId !== null &&
      honor.playerName !== null &&
      honor.playerPositionId !== null &&
      honor.playerPositionName !== null &&
      honor.playerIsStarPlayer !== null
    );
  }
}

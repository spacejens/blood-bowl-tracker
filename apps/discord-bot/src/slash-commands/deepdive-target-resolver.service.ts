import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { CoachDeepdiveService } from '../deepdive/facts/coach-deepdive.service';
import { CompetitionDeepdiveService } from '../deepdive/facts/competition-deepdive.service';
import { CompetitionGroupDeepdiveService } from '../deepdive/facts/competition-group-deepdive.service';
import { EraDeepdiveService } from '../deepdive/facts/era-deepdive.service';
import { LeagueDeepdiveService } from '../deepdive/facts/league-deepdive.service';
import { PlayerDeepdiveService } from '../deepdive/facts/player-deepdive.service';
import { PositionDeepdiveService } from '../deepdive/facts/position-deepdive.service';
import { RaceDeepdiveService } from '../deepdive/facts/race-deepdive.service';
import { StarPlayerDeepdiveService } from '../deepdive/facts/star-player-deepdive.service';
import { TeamDeepdiveService } from '../deepdive/facts/team-deepdive.service';
import { TrophyDeepdiveService } from '../deepdive/facts/trophy-deepdive.service';
import { DEEPDIVE_INVALID_TARGET_MESSAGE } from '../error-messages';

/**
 * Turns a raw `/deepdive` target value — a slash-command option, a button
 * customId's id part, or a select menu's chosen value — into the rendered
 * deepdive for that target.
 *
 * Kept separate from `DeepdiveCommandService` for the same reason
 * `DeepdiveAutocompleteService` is: that file would otherwise exceed the
 * repo's 500-line ceiling. This half depends only on the deepdive fact
 * resolvers, the other half only on the Discord command/interaction plumbing.
 *
 * Every target parses its value the same way, through `resolveTarget`: a
 * value that is missing (an empty selection) or not an integer is rejected up
 * front, before any database lookup, since an unguarded `NaN` would reach the
 * query layer and make Postgres reject the query. An id no row has is the
 * fact service's to report.
 */
@Injectable()
export class DeepdiveTargetResolverService {
  constructor(
    private readonly eraDeepdive: EraDeepdiveService,
    private readonly coachDeepdive: CoachDeepdiveService,
    private readonly teamDeepdive: TeamDeepdiveService,
    private readonly playerDeepdive: PlayerDeepdiveService,
    private readonly positionDeepdive: PositionDeepdiveService,
    private readonly raceDeepdive: RaceDeepdiveService,
    private readonly competitionDeepdive: CompetitionDeepdiveService,
    private readonly competitionGroupDeepdive: CompetitionGroupDeepdiveService,
    private readonly trophyDeepdive: TrophyDeepdiveService,
    private readonly starPlayerDeepdive: StarPlayerDeepdiveService,
    private readonly leagueDeepdive: LeagueDeepdiveService,
  ) {}

  resolveEra(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.eraDeepdive.resolve(id));
  }

  resolveCoach(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.coachDeepdive.resolve(id));
  }

  resolveTeam(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.teamDeepdive.resolve(id));
  }

  resolvePlayer(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.playerDeepdive.resolve(id));
  }

  /**
   * The id here is a `positions.id` — a star's identity — not a `players.id`,
   * which is why it has its own resolver rather than sharing `resolvePlayer`.
   */
  resolveStarPlayer(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) =>
      this.starPlayerDeepdive.resolve(id),
    );
  }

  /**
   * The id here is a `positions.id`, like `resolveStarPlayer`'s — but it goes
   * to the position's own view (its characteristics per rules set), not to a
   * star's hire history.
   */
  resolvePosition(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.positionDeepdive.resolve(id));
  }

  resolveRace(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.raceDeepdive.resolve(id));
  }

  resolveCompetition(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) =>
      this.competitionDeepdive.resolve(id),
    );
  }

  resolveTrophy(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.trophyDeepdive.resolve(id));
  }

  resolveCompetitionGroup(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) =>
      this.competitionGroupDeepdive.resolve(id),
    );
  }

  resolveLeague(
    value: string | undefined,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveTarget(value, (id) => this.leagueDeepdive.resolve(id));
  }

  /** Parses one target id and hands it to that target's fact service. */
  private resolveTarget(
    value: string | undefined,
    resolve: (id: number) => Promise<string | InteractionReplyOptions>,
  ): Promise<string | InteractionReplyOptions> {
    const id = Number(value);
    if (!Number.isInteger(id)) {
      return Promise.resolve(DEEPDIVE_INVALID_TARGET_MESSAGE);
    }
    return resolve(id);
  }
}

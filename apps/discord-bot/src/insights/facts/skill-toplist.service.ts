import type { FactScope } from '@blood-bowl-tracker/game-data';
import type { SkillPlayerCount } from '@blood-bowl-tracker/game-data-queries';
import { SkillsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import {
  SKILL_TOPLIST_NO_DATA_MESSAGE,
  SKILL_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { LeaderboardService } from '../leaderboard.service';

/**
 * The `skill.toplist.players.*` facts: skills ranked by how many players hold
 * them, split by how the skill was acquired.
 *
 * Hand-written like RaceToplistService and StarPlayerToplistService rather than
 * assembled through ToplistFactoryService: the four resolvers differ only in
 * backing query, which one private helper says more directly than the factory
 * would.
 *
 * No `entityLink`: skills have no `/deepdive` view to drill into, so there is
 * nothing for a per-row button to open. No `formatRow` either - a skill name
 * needs no contextual suffix (unlike a position, whose name repeats across
 * races), so the leaderboard's default `rank. name - count` line is right.
 */
@Injectable()
export class SkillToplistService {
  constructor(
    private readonly skillsQueries: SkillsQueriesService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  private resolveSkillToplist(
    fetchRows: (limit: number) => Promise<SkillPlayerCount[]>,
  ): Promise<string | InteractionReplyOptions> {
    return this.leaderboard.resolveToplist<SkillPlayerCount>({
      fetchRows,
      timeoutMessage: SKILL_TOPLIST_TIMEOUT_MESSAGE,
      noDataMessage: SKILL_TOPLIST_NO_DATA_MESSAGE,
    });
  }

  /** Every skill a player currently has, starting skills included. */
  resolveAny(scope: FactScope): Promise<string | InteractionReplyOptions> {
    return this.resolveSkillToplist((limit) =>
      this.skillsQueries.countPlayersBySkillAny(scope, limit),
    );
  }

  /**
   * Skills gained via advancement of any kind - chosen, randomly rolled, or a
   * source that only records "gained" without saying how.
   */
  resolveAdvancementAny(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveSkillToplist((limit) =>
      this.skillsQueries.countPlayersBySkillAdvancement(scope, limit),
    );
  }

  /** Skills gained as a freely chosen advancement. */
  resolveAdvancementChosen(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveSkillToplist((limit) =>
      this.skillsQueries.countPlayersBySkillChosen(scope, limit),
    );
  }

  /** Skills gained as a randomly rolled advancement. */
  resolveAdvancementRandom(
    scope: FactScope,
  ): Promise<string | InteractionReplyOptions> {
    return this.resolveSkillToplist((limit) =>
      this.skillsQueries.countPlayersBySkillRandom(scope, limit),
    );
  }
}

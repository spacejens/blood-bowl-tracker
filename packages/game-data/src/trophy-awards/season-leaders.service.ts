import type { TrophyAwardRuleRole } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

import { MaxTrophyLeadersService } from './max-trophy-leaders.service';
import type { MaxTrophyRule, TrophyRuleEventTypes } from './trophy-rule-types';
import { TrophyRulesService } from './trophy-rules.service';

/** Who leads a competition in what one trophy is awarded for. */
export interface SeasonLeaderCategory {
  trophyName: string;
  kind: MaxTrophyRule['awardRuleKind'];
  /** The event types counted; both lists empty means every event. */
  types: TrophyRuleEventTypes;
  /** The event types left out of what is counted. */
  excludedTypes: TrophyRuleEventTypes;
  /** Whether the players who did it or those it happened to are counted. */
  role: TrophyAwardRuleRole;
  /** Whether only players in some positions can lead. */
  restrictsPositions: boolean;
  figure: number;
  /** Never empty; several when tied, in id order. */
  playerIds: number[];
}

/**
 * Finds a competition's statistical leaders in the categories whose trophies
 * are curated to nominate them, by the rules that award those trophies.
 *
 * Everything is computed from match events. An award recorded by hand or by a
 * source importer is not consulted.
 */
@Injectable()
export class SeasonLeadersService {
  constructor(
    private readonly rules: TrophyRulesService,
    private readonly maxLeaders: MaxTrophyLeadersService,
  ) {}

  /**
   * The categories in the trophies' sort order. One whose trophy would go
   * unawarded, for a zero maximum or too large a tie, is left out.
   */
  async find(competitionId: number): Promise<SeasonLeaderCategory[]> {
    const scope = await this.rules.findScope(competitionId);
    if (scope === undefined) {
      return [];
    }
    const rules = await this.rules.findComputable(scope, {
      nominatingLeaders: true,
    });
    if (rules.length === 0) {
      return [];
    }
    const categories: SeasonLeaderCategory[] = [];
    for (const { rule, curation } of await this.rules.loadCurations(rules)) {
      // The database flags no such trophy; this narrows the type.
      if (rule.awardRuleKind === 'career_threshold') {
        continue;
      }
      const leaders = await this.maxLeaders.compute({
        rule,
        curation,
        competitionId,
      });
      const first = leaders.at(0);
      if (first !== undefined) {
        categories.push({
          trophyName: rule.name,
          kind: rule.awardRuleKind,
          types: curation.types,
          excludedTypes: curation.excludedTypes,
          // As `MaxTrophyLeadersService` counts a rule without a role.
          role: rule.awardRuleRole ?? 'acting',
          restrictsPositions: curation.eligiblePositionIds !== undefined,
          figure: first.figure,
          playerIds: leaders
            .map((leader) => leader.playerId)
            .toSorted((a, b) => a - b),
        });
      }
    }
    return categories;
  }
}

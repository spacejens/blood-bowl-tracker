import type { ComputeMissingTrophyAwardsResult } from '@blood-bowl-tracker/api-contract';
import type { Db } from '@blood-bowl-tracker/db';
import { DB, eq, trophyAwards } from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { MaxTrophyLeadersService } from './max-trophy-leaders.service';
import { CareerThresholdTrophyRuleService } from './threshold-trophy-rule.service';
import { TrophyAwardsService } from './trophy-awards.service';
import type { CuratedTrophyRule, TrophyRuleWinner } from './trophy-rule-types';
import { TrophyRulesService } from './trophy-rules.service';

/**
 * Fills in the trophy awards a source importer did not record, from the
 * match/player statistics already imported for a competition.
 *
 * This is the single entry point for the whole feature: every caller — the BBL
 * importer, the TP importer, and any future one — passes a competition id and
 * nothing else, so no caller holds any trophy-matching, gap-detection or rule
 * logic of its own.
 */
@Injectable()
export class MissingTrophyAwardsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly rules: TrophyRulesService,
    private readonly maxLeaders: MaxTrophyLeadersService,
    private readonly careerThreshold: CareerThresholdTrophyRuleService,
    private readonly trophyAwards: TrophyAwardsService,
  ) {}

  async computeMissingAwards(
    competitionId: number,
  ): Promise<ComputeMissingTrophyAwardsResult> {
    const empty: ComputeMissingTrophyAwardsResult = {
      competitionId,
      createdAwardCount: 0,
      awardedTrophyIds: [],
    };
    const scope = await this.rules.findScope(competitionId);
    if (scope === undefined) {
      return empty;
    }
    const applicable = await this.rules.findComputable(scope);
    if (applicable.length === 0) {
      return empty;
    }

    // Gap detection: only fill in what the source importer itself did not
    // record. `career_threshold` is deliberately exempt — a lifetime trophy
    // can legitimately go to a second player in the same competition, so its
    // one-award-per-player check lives per player in its rule service.
    const alreadyAwarded = await this.db
      .selectDistinct({ trophyId: trophyAwards.trophyId })
      .from(trophyAwards)
      .where(eq(trophyAwards.competitionId, competitionId));
    const alreadyAwardedIds = new Set(
      alreadyAwarded.map((row) => row.trophyId),
    );
    const pending = applicable.filter(
      (rule) =>
        rule.awardRuleKind === 'career_threshold' ||
        !alreadyAwardedIds.has(rule.id),
    );
    if (pending.length === 0) {
      return empty;
    }

    let createdAwardCount = 0;
    const awardedTrophyIds: number[] = [];
    for (const curated of await this.rules.loadCurations(pending)) {
      const trophyId = curated.rule.id;
      const winners = await this.computeWinners(curated, {
        competitionId,
        leagueId: scope.leagueId,
      });
      let createdForTrophy = 0;
      for (const winner of winners) {
        const { created } = await this.trophyAwards.upsert({
          trophyId,
          competitionId,
          teamEraId: winner.teamEraId,
          playerId: winner.playerId,
        });
        if (created) {
          createdForTrophy += 1;
        }
      }
      if (createdForTrophy > 0) {
        createdAwardCount += createdForTrophy;
        awardedTrophyIds.push(trophyId);
      }
    }
    return { competitionId, createdAwardCount, awardedTrophyIds };
  }

  /**
   * The database's `trophies_award_rule` check gives a career rule its role,
   * threshold and measure, so the fallbacks only satisfy the type system.
   */
  private computeWinners(
    { rule, curation }: CuratedTrophyRule,
    { competitionId, leagueId }: { competitionId: number; leagueId: number },
  ): Promise<TrophyRuleWinner[]> {
    if (rule.awardRuleKind !== 'career_threshold') {
      return this.maxLeaders.compute({ rule, curation, competitionId });
    }
    return this.careerThreshold.compute({
      trophyId: rule.id,
      // Both scopes: the figure accumulates across the league, but the award
      // only lands here if this is the competition the player actually crossed
      // the threshold in.
      competitionId,
      leagueId,
      role: rule.awardRuleRole ?? 'acting',
      types: curation.types,
      eligiblePositionIds: curation.eligiblePositionIds,
      threshold: rule.awardRuleThreshold ?? 0,
      measure: rule.awardRuleMeasure ?? 'event_count',
    });
  }
}

import { TrophiesImportService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import type { ProcessContext } from '../references/process-context';
import { ReferenceResolverService } from '../references/reference-resolver.service';

@Injectable()
export class TrophiesProcessor {
  constructor(
    private readonly trophiesImport: TrophiesImportService,
    private readonly refResolver: ReferenceResolverService,
  ) {}

  /**
   * Upsert every declared trophy. A trophy names either the competition group
   * it belongs to or the league it is awarded across, by an explicit
   * external-id pair resolved against the database through the API's resolve
   * procedure like any other cross-reference; an entry naming an unknown
   * group or league is skipped (an authoring error), an omitted reference
   * passes `undefined` through leaving the stored value alone, and an entry
   * supplying neither or both is caught by the database's check constraint
   * at write time rather than here.
   */
  async process(ctx: ProcessContext): Promise<number> {
    let imported = 0;
    for (const entry of ctx.data.trophies) {
      const group = await this.refResolver.resolveOptionalRef({
        ref: entry.competitionGroup,
        systemIds: ctx.systemIds,
        errors: ctx.errors,
        item: entry,
        label: `Cannot import trophy "${entry.name}"`,
        kind: 'competitionGroup',
      });
      if (!group.ok) {
        continue;
      }
      const league = await this.refResolver.resolveOptionalRef({
        ref: entry.league,
        systemIds: ctx.systemIds,
        errors: ctx.errors,
        item: entry,
        label: `Cannot import trophy "${entry.name}"`,
        kind: 'league',
      });
      if (!league.ok) {
        continue;
      }
      const upserted = await this.trophiesImport.upsert(
        {
          name: entry.name,
          recipientKind: entry.recipientKind,
          description: entry.description,
          competitionGroupId: group.id,
          leagueId: league.id,
          awardRuleKind: entry.awardRuleKind,
          // Explicit nulls, not omissions: a trophy reclassified from one rule
          // kind to another must clear the columns its new kind forbids, or
          // the database's `trophies_award_rule` check rejects the write.
          awardProcedure: entry.awardProcedure ?? null,
          awardRuleRole: entry.awardRuleRole ?? null,
          awardRuleTieCutoff: entry.awardRuleTieCutoff ?? null,
          awardRuleThreshold: entry.awardRuleThreshold ?? null,
          awardRuleMeasure: entry.awardRuleMeasure ?? null,
          // Passed through as is, unlike the rule columns above: an omitted
          // grant must leave the stored flag alone, never clear it.
          grantsSkill: entry.grantsSkill,
          // Passed through as is, like grantsSkill: an omitted flag must leave
          // the stored value alone.
          acceptsNominations: entry.acceptsNominations,
          // Passed through as is, like grantsSkill: an omitted flag must leave
          // the stored value alone.
          nominatesSeasonLeaders: entry.nominatesSeasonLeaders,
          // Passed through as is, like grantsSkill: an omitted sort order
          // must leave the stored value alone.
          sortOrder: entry.sortOrder,
          awardRuleMatchEventTypes: entry.awardRuleMatchEventTypes,
          awardRuleExcludedMatchEventTypes:
            entry.awardRuleExcludedMatchEventTypes,
          awardRuleEligiblePositions: entry.awardRuleEligiblePositions,
          externalIds: this.refResolver.toExternalIds(
            entry.externalIds,
            ctx.systemIds,
          ),
        },
        ctx.errors,
      );
      if (upserted) {
        imported += 1;
      }
    }
    return imported;
  }
}

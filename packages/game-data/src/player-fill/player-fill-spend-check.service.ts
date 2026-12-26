import type { Db } from '@blood-bowl-tracker/db';
import { and, DB, inArray, skillRulesSets } from '@blood-bowl-tracker/db';
import type { SkillCategory } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import type { SpendCheckOrder } from '../advancements/advancement-order-spend-check.service';
import { AdvancementOrderSpendCheckService } from '../advancements/advancement-order-spend-check.service';
import { UnspentSppService } from '../advancements/unspent-spp.service';
import type {
  AdvancementRow,
  RulesSetAdvancementInput,
} from '../advancements/unspent-spp.types';
import type { PlannedFillRow } from './player-fill.types';

export interface PlayerFillSpendInput {
  playerId: number;
  planned: PlannedFillRow[];
  sppTotal: number;
  unspentSpp: number;
}

/**
 * Checks a fill's advancements against the SPP it reports as spent (total
 * minus unspent) before anything is written, the same check a curated
 * advancement order gets (AdvancementOrderSpendCheckService), with the
 * listed order as the only one allowed. The rows are not stored yet, so the
 * pricing inputs of the player's era (UnspentSppService) get the planned
 * rows, under ids 1 to n, in place of his stored ones, and the categories of
 * the planned skills under each of those rules sets. A problem reads after
 * the player's name.
 */
@Injectable()
export class PlayerFillSpendCheckService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly unspentSpp: UnspentSppService,
    private readonly spendCheck: AdvancementOrderSpendCheckService,
  ) {}

  async problem(input: PlayerFillSpendInput): Promise<string | undefined> {
    const reported = this.spendCheck.reportedSpend(input);
    if (reported.kind === 'inconsistent') {
      return reported.problem;
    }
    // Both figures are given, so this is not expected; an unestablished
    // spend is still refused rather than let through unchecked.
    if (reported.kind !== 'spent') {
      return ' has no reported spend to check the advancements against';
    }
    const rows = input.planned.map((row, at): AdvancementRow => ({
      id: this.rowId(at),
      skillId: row.skillId,
      source: row.source,
      isFreeExtra: row.isFreeExtra,
      advancementOrder: null,
      orderConfirmed: false,
    }));
    const order: SpendCheckOrder = {
      playerId: input.playerId,
      rowIdsInOrder: input.planned.flatMap((row, at) =>
        row.paidNumber === null ? [] : [this.rowId(at)],
      ),
      freeRowIds: new Set(
        rows.filter((row) => row.isFreeExtra).map((row) => row.id),
      ),
      spent: reported.spent,
    };
    return this.spendCheck.plannedSpendProblem(
      order,
      await this.rulesSetInputs(input.playerId, rows),
    );
  }

  /** The stand-in id of the planned row at `index`: 1 to n. */
  private rowId(index: number): number {
    return index + 1;
  }

  /** The era's pricing inputs with the planned rows and their categories. */
  private async rulesSetInputs(
    playerId: number,
    rows: AdvancementRow[],
  ): Promise<RulesSetAdvancementInput[]> {
    const stored =
      (await this.unspentSpp.advancementInputsForPlayers([playerId])).get(
        playerId,
      ) ?? [];
    const skillIds = [
      ...new Set(
        rows.flatMap((row) => (row.skillId === null ? [] : [row.skillId])),
      ),
    ];
    const rulesSetIds = stored.map((input) => input.rulesSetId);
    const categoryRows =
      skillIds.length === 0 || rulesSetIds.length === 0
        ? []
        : await this.db
            .select({
              skillId: skillRulesSets.skillId,
              rulesSetId: skillRulesSets.rulesSetId,
              category: skillRulesSets.category,
            })
            .from(skillRulesSets)
            .where(
              and(
                inArray(skillRulesSets.skillId, skillIds),
                inArray(skillRulesSets.rulesSetId, rulesSetIds),
              ),
            );
    return stored.map((input) => ({
      ...input,
      candidatesInput: {
        ...input.candidatesInput,
        skills: rows,
        skillCategories: new Map<number, SkillCategory>(
          categoryRows
            .filter((row) => row.rulesSetId === input.rulesSetId)
            .map((row) => [row.skillId, row.category]),
        ),
      },
    }));
  }
}

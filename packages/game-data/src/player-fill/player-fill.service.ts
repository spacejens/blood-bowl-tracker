import type {
  ExternalId,
  FillIncompletePlayer,
  FillIncompletePlayerResult,
} from '@blood-bowl-tracker/api-contract';
import type { Db } from '@blood-bowl-tracker/db';
import { DB, eq, players } from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { JourneymanLonerService } from '../player-skills/journeyman-loner.service';
import { PlayerAdvancementReadsService } from '../player-skills/player-advancement-reads.service';
import { PlayerSkillsService } from '../player-skills/player-skills.service';
import { PlayerCharacteristicsValidationService } from '../players/player-characteristics-validation.service';
import { PlayerStatusEventsService } from '../players/player-status-events.service';
import { CharacteristicFormatMismatchError } from '../shared/characteristic-format-mismatch-error';
import { IncompletePlayerFillError } from '../shared/incomplete-player-fill-error';
import { SppTotalsService } from '../spp/spp-totals.service';
import type {
  LastingReductionCounts,
  PlannedFillRow,
  PlayerFillState,
} from './player-fill.types';
import { PlayerFillComparisonService } from './player-fill-comparison.service';
import { PlayerFillEntriesService } from './player-fill-entries.service';
import { PlayerFillReductionsService } from './player-fill-reductions.service';
import { PlayerFillSpendCheckService } from './player-fill-spend-check.service';
import { PlayerFillStateService } from './player-fill-state.service';

/**
 * Writes the complete data a manual import batch supplies for one existing
 * TP player still missing data (`players.fillIncomplete`; see
 * docs/import-manual/filling-missing-players.md).
 *
 * The player must exist, have a TP external id and not be a star player.
 * One no longer counted as incomplete (INCOMPLETE_PLAYER_CRITERIA, read by
 * PlayerFillStateService) is never written: stored exactly as the entry
 * would leave him (a re-run), the answer is `unchanged`; otherwise the entry
 * is refused. For an incomplete player, every stored non-default value must
 * agree with the entry (PlayerFillComparisonService), the characteristics
 * must fit some rules set of his era (PlayerCharacteristicsValidationService)
 * and the advancements must cost exactly the SPP reported as spent
 * (PlayerFillSpendCheckService). Every check runs before any write, and a
 * refusal (IncompletePlayerFillError, or CharacteristicFormatMismatchError)
 * writes nothing.
 *
 * An accepted entry is written in one transaction: the advancement rows by
 * PlayerSkillsService.sync (starting skills as `starting`, advancements
 * confirmed and numbered from 1, his increases reconciled, the unspent SPP
 * kept), then the player's characteristics, SPP total, unspent SPP, status
 * and the five lasting stat-reduction counts PlayerFillReductionsService
 * derives from the entry's line and increases, never below the stored count
 * (his niggling injuries and miss-next-game are not written), publishing the status change when the
 * status differs from the stored one (PlayerStatusEventsService). The SPP
 * adjustment is computed the way the TP sync does it, total minus the
 * era-correct event sum (SppTotalsService), clamped at 0, and only when none
 * is stored.
 *
 * An entry with `journeyman: true` is accepted only for a player whose
 * stored marker is set and whose position is basic (not a Big Guy), and
 * must not list Loner: his stored starting Loner is expected beside the
 * entry's rows, and JourneymanLonerService.ensureStartingLoner keeps it
 * in the same transaction. Without it, the marker and Loner are not touched.
 *
 * The reads happen before the transaction, so a concurrent write between
 * them is not excluded; manual imports run one at a time. The previous
 * status, which the published status change starts from, and the stored
 * reduction counts are read again
 * inside the transaction with the player row locked (`FOR UPDATE`), so a
 * concurrent live import cannot make the event's `from` wrong.
 */
@Injectable()
export class PlayerFillService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly state: PlayerFillStateService,
    private readonly entries: PlayerFillEntriesService,
    private readonly comparison: PlayerFillComparisonService,
    private readonly spendCheck: PlayerFillSpendCheckService,
    private readonly reads: PlayerAdvancementReadsService,
    private readonly characteristicsValidation: PlayerCharacteristicsValidationService,
    private readonly playerSkills: PlayerSkillsService,
    private readonly sppTotals: SppTotalsService,
    private readonly loner: JourneymanLonerService,
    private readonly reductions: PlayerFillReductionsService,
    private readonly statusEvents: PlayerStatusEventsService,
  ) {}

  async fill(data: FillIncompletePlayer): Promise<FillIncompletePlayerResult> {
    const { playerId } = data;
    const refuse = (problem: string): IncompletePlayerFillError =>
      new IncompletePlayerFillError(`Player ${playerId}${problem}`);
    const state = await this.state.load(playerId);
    if (state === undefined) {
      throw refuse(' does not exist');
    }
    const { tpExternalId } = state;
    if (tpExternalId === undefined) {
      throw refuse(' is not a TP player');
    }
    if (state.isStarPlayer) {
      throw refuse(' is a star player');
    }
    const lonerRows = await this.journeymanLonerRows(state, data);
    const syncEntries = this.entries.entries(data);
    const planned = this.entries.plan(
      await this.reads.resolveFreeExtras(syncEntries),
    );
    const { contradictions, identical } = this.comparison.compare({
      fields: state.fields,
      rows: state.rows,
      data,
      planned: [...planned, ...lonerRows],
    });
    if (!state.incomplete) {
      if (identical) {
        return { playerId, outcome: 'unchanged' };
      }
      const detail =
        contradictions.length === 0 ? '' : `: ${contradictions.join('; ')}`;
      throw refuse(
        ` already has complete data that differs from the entry${detail}`,
      );
    }
    if (contradictions.length > 0) {
      throw refuse(
        `: the entry contradicts stored data: ${contradictions.join('; ')}`,
      );
    }
    await this.validateCharacteristics(state, tpExternalId, data);
    const spendProblem = await this.spendCheck.problem({
      playerId,
      planned,
      sppTotal: data.sppTotal,
      unspentSpp: data.unspentSpp,
    });
    if (spendProblem !== undefined) {
      throw refuse(spendProblem);
    }
    const sppAdjustment = await this.sppAdjustment(state, data);
    const derived = await this.reductions.derive({
      positionId: state.positionId,
      eraId: state.eraId,
      line: data.characteristics,
      increases: planned.flatMap((row) =>
        row.characteristic === null ? [] : [row.characteristic],
      ),
    });
    await this.db.transaction(async (tx) => {
      const locked = (
        await tx
          .select({
            status: players.status,
            moveReductionCount: players.moveReductionCount,
            strengthReductionCount: players.strengthReductionCount,
            agilityReductionCount: players.agilityReductionCount,
            passingReductionCount: players.passingReductionCount,
            armourReductionCount: players.armourReductionCount,
          })
          .from(players)
          .where(eq(players.id, playerId))
          .for('update')
      ).at(0);
      if (locked === undefined) {
        throw new Error(`Player ${playerId} vanished while being filled`);
      }
      await this.playerSkills.sync(
        { entries: syncEntries, characteristicPlayerIds: [playerId] },
        { keepUnspentSpp: true, tx },
      );
      await tx
        .update(players)
        .set({
          ...data.characteristics,
          sppTotal: data.sppTotal,
          unspentSpp: data.unspentSpp,
          status: data.status,
          sppAdjustment,
          ...this.higherCounts(locked, derived),
        })
        .where(eq(players.id, playerId));
      await this.statusEvents.publishIfChanged(
        { playerId, from: locked.status, to: data.status },
        tx,
      );
      if (data.journeyman === true) {
        await this.loner.ensureStartingLoner(playerId, { tx });
      }
    });
    return { playerId, outcome: 'filled' };
  }

  /**
   * Per characteristic, the higher of the stored and the derived reduction
   * count. A fill never lowers a stored count, which may be one TP reports,
   * and still records a reduction only the entry's increases reveal.
   */
  private higherCounts(
    stored: LastingReductionCounts,
    derived: LastingReductionCounts,
  ): LastingReductionCounts {
    return {
      moveReductionCount: Math.max(
        stored.moveReductionCount,
        derived.moveReductionCount,
      ),
      strengthReductionCount: Math.max(
        stored.strengthReductionCount,
        derived.strengthReductionCount,
      ),
      agilityReductionCount: Math.max(
        stored.agilityReductionCount,
        derived.agilityReductionCount,
      ),
      passingReductionCount: Math.max(
        stored.passingReductionCount,
        derived.passingReductionCount,
      ),
      armourReductionCount: Math.max(
        stored.armourReductionCount,
        derived.armourReductionCount,
      ),
    };
  }

  /**
   * For a journeyman entry, the starting Loner rows he is expected to end
   * with (PlayerFillEntriesService.journeymanLonerRows), after refusing the
   * entry when his stored marker is not set, his position is a Big Guy one
   * (not basic), or the entry lists a Loner itself. Empty for any other
   * entry, which never reads or touches Loner.
   */
  private async journeymanLonerRows(
    state: PlayerFillState,
    data: FillIncompletePlayer,
  ): Promise<PlannedFillRow[]> {
    if (data.journeyman !== true) {
      return [];
    }
    const refuse = (problem: string): IncompletePlayerFillError =>
      new IncompletePlayerFillError(`Player ${data.playerId}${problem}`);
    if (!state.isJourneyman) {
      throw refuse(' is not marked a journeyman');
    }
    if (state.isBigGuyPosition) {
      throw refuse(' is not in a basic position');
    }
    const lonerIds = await this.loner.findLonerSkillIds();
    const listsLoner =
      data.startingSkills.some((skill) => lonerIds.includes(skill.skillId)) ||
      data.advancements.some(
        (advancement) =>
          advancement.kind === 'skill' &&
          lonerIds.includes(advancement.skillId),
      );
    if (listsLoner) {
      throw refuse(' lists Loner among the skills of a journeyman entry');
    }
    return this.entries.journeymanLonerRows(state.rows, lonerIds);
  }

  /**
   * Accept the characteristics when some rules set of the player's era
   * allows them; otherwise rethrow the last rules set's refusal.
   */
  private async validateCharacteristics(
    state: PlayerFillState,
    tpExternalId: ExternalId,
    data: FillIncompletePlayer,
  ): Promise<void> {
    let refusal: CharacteristicFormatMismatchError | undefined;
    for (const rulesSetId of state.rulesSetIds) {
      try {
        await this.characteristicsValidation.validate({
          externalIds: [tpExternalId],
          rulesSetId,
          ...data.characteristics,
        });
        return;
      } catch (error) {
        if (!(error instanceof CharacteristicFormatMismatchError)) {
          throw error;
        }
        refusal = error;
      }
    }
    if (refusal !== undefined) {
      throw refusal;
    }
    throw new IncompletePlayerFillError(
      `Player ${data.playerId}'s era has no rules set to check the characteristics against`,
    );
  }

  /** The stored adjustment, or total minus the era-correct event sum, at least 0. */
  private async sppAdjustment(
    state: PlayerFillState,
    data: FillIncompletePlayer,
  ): Promise<number> {
    if (state.fields.sppAdjustment !== null) {
      return state.fields.sppAdjustment;
    }
    const eraCorrect =
      (await this.sppTotals.totalsForPlayers([data.playerId])).get(
        data.playerId,
      ) ?? 0;
    return Math.max(0, data.sppTotal - eraCorrect);
  }
}

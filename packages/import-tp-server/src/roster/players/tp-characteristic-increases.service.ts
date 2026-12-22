import type {
  CharacteristicLine,
  ImportError,
  PlayerLastingInjuries,
  RulesSet,
} from '@blood-bowl-tracker/api-contract';
import type {
  CharacteristicFormat,
  PlayerCharacteristic,
  PlayerCharacteristicCounts,
} from '@blood-bowl-tracker/domain-enums';
import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import type { PositionCharacteristics } from '@blood-bowl-tracker/game-data';
import { PositionRulesSetsService } from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

/** The five reduction counters the same importer already derived. */
type PlayerCharacteristicReductions = Omit<
  PlayerLastingInjuries,
  'missNextGame' | 'nigglingInjuryCount'
>;

/** Per-import memo of baseline reads and already-reported gaps. */
export interface IncreaseBaselineCache {
  baselinesByPositionId: Map<
    number,
    Map<number, PositionCharacteristics> | undefined
  >;
  reportedGaps: Set<string>;
}

/** One characteristic, paired with its increase key and reduction counter. */
interface Comparison {
  key: keyof CharacteristicLine;
  increase: PlayerCharacteristic;
  reduction: keyof PlayerCharacteristicReductions;
  format: CharacteristicFormat;
  /**
   * Whether a LOWER stored number is the better one. True only for Agility
   * and Passing under a roll-target format: those are targets the PLAYER
   * rolls, so a smaller target is easier to make. Armour under the same
   * format is the opposite -- it is a target the OPPONENT rolls to hurt the
   * player -- and every characteristic under `bare` is a plain "more is
   * better" number. The same reading `TpLastingInjuryBuilderService` applies
   * in the opposite direction.
   */
  lowerIsBetter: boolean;
}

const ZERO_REDUCTIONS: PlayerCharacteristicReductions = {
  moveReductionCount: 0,
  strengthReductionCount: 0,
  agilityReductionCount: 0,
  passingReductionCount: 0,
  armourReductionCount: 0,
};

/**
 * Server-side implementation of the characteristic-increase arithmetic, for
 * this package's TP roster import, which cannot depend on the RPC-client
 * `packages/import`. Reads its fallback baseline straight from the database
 * and keeps no state between imports (see `newCache`).
 *
 * Derives how many times each of a player's five characteristics has been
 * increased by advancement.
 *
 * Used for a roster that does not state its players' characteristic
 * modifiers; one that does needs no arithmetic. What such a roster does give
 * is the player's current characteristics, and what the position they hold
 * starts with under their own rules set is already stored in
 * `position_rules_sets` -- read back rather than held as a second,
 * hand-duplicated copy, the same thing `TpMercenaryCharacteristicsService`
 * does with the same call.
 *
 * For each characteristic:
 *
 *   increaseCount = max(0, gap + reductionCount)
 *
 * where `gap` is how far the current value sits on the BETTER side of the
 * baseline. Adding the outstanding reduction count back is what keeps an
 * increase visible on a characteristic that a lasting injury has since pushed
 * back down: the two cancel in the raw value but not in the tally. The clamp
 * at 0 covers the opposite case -- a value on the worse side of the baseline
 * with no reduction recorded for it is a data gap, not a negative advancement.
 *
 * A result is either complete or `undefined` (send nothing): the skills sync
 * lists the player in `characteristicPlayerIds`, which replaces their stored
 * increases as a whole, only when all five counts are known. A rules set with
 * no Passing characteristic still reports `PA: 0` for that reason.
 */
@Injectable()
export class TpCharacteristicIncreasesService {
  constructor(
    private readonly positionRulesSets: PositionRulesSetsService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
  ) {}

  /**
   * A fresh per-import cache. One import reads each position's baseline at
   * most once; nothing carries over to the next import, which matters in
   * the long-lived processes this runs in.
   */
  newCache(): IncreaseBaselineCache {
    return { baselinesByPositionId: new Map(), reportedGaps: new Set() };
  }

  /**
   * The five counts for one player, or `undefined` when no baseline covers
   * their (position, rules set) pair -- an error condition, since the
   * positions step always runs before players. A failed read adds no error of
   * its own: the baseline read already recorded one, and piling a second on
   * top would be misleading.
   *
   * `baseline`, when supplied, is used INSTEAD of the internal
   * `positionRulesSets.listByPosition` DB read -- for a caller (TP) that
   * already has a per-player baseline embedded in its own source data and
   * needs its increase counts measured against exactly that baseline, the
   * same one its reduction-count computation already uses, rather than a
   * separate DB read that could disagree with it. A caller with no such
   * embedded baseline (BBL) simply omits it and keeps using the DB-read path
   * below.
   */
  async forPlayer(options: {
    player: { label: string; positionId: number };
    rulesSet: RulesSet;
    current: CharacteristicLine;
    reductions: PlayerCharacteristicReductions | undefined;
    baseline: CharacteristicLine | undefined;
    cache: IncreaseBaselineCache;
    errors: ImportError[];
  }): Promise<PlayerCharacteristicCounts | undefined> {
    const { player, rulesSet, current, reductions, cache, errors } = options;
    let baseline: CharacteristicLine;
    if (options.baseline !== undefined) {
      baseline = options.baseline;
    } else {
      const baselines = await this.baselines({
        positionId: player.positionId,
        cache,
        errors,
      });
      if (baselines === undefined) {
        return undefined;
      }
      const stored = baselines.get(rulesSet.id);
      if (stored === undefined) {
        const key = `${player.positionId}|${rulesSet.id}`;
        if (!cache.reportedGaps.has(key)) {
          cache.reportedGaps.add(key);
          errors.push(
            this.importResults.error({
              item: { position: player.positionId, rulesSet: rulesSet.id },
              message:
                `Imported ${player.label} without characteristic-increase ` +
                `counts: position ${player.positionId} has no stored ` +
                `characteristics under rules set "${rulesSet.name}", so ` +
                'there is no baseline to measure their advancements against.',
            }),
          );
        }
        return undefined;
      }
      baseline = stored;
    }

    const applied = reductions ?? ZERO_REDUCTIONS;
    const counts: PlayerCharacteristicCounts = {
      MA: 0,
      ST: 0,
      AG: 0,
      PA: 0,
      AV: 0,
    };
    for (const comparison of this.comparisons(rulesSet)) {
      const currentValue = current[comparison.key];
      const baselineValue = baseline[comparison.key];
      if (
        comparison.format === 'absent' ||
        currentValue === null ||
        baselineValue === null
      ) {
        // A rules set with no such characteristic has nothing to advance, but
        // the result is all-or-nothing, so the count is reported as 0.
        continue;
      }
      const gap = comparison.lowerIsBetter
        ? baselineValue - currentValue
        : currentValue - baselineValue;
      counts[comparison.increase] = Math.max(
        0,
        gap + applied[comparison.reduction],
      );
    }
    return counts;
  }

  /** One position's stored baselines, read at most once per cache. */
  private async baselines(options: {
    positionId: number;
    cache: IncreaseBaselineCache;
    errors: ImportError[];
  }): Promise<Map<number, PositionCharacteristics> | undefined> {
    const { positionId, cache, errors } = options;
    if (cache.baselinesByPositionId.has(positionId)) {
      return cache.baselinesByPositionId.get(positionId);
    }
    const rows = await this.recorder.record({
      run: () => this.positionRulesSets.listByPosition(positionId),
      item: { positionRulesSets: positionId },
      errors,
      buildErrorMessage: (error) =>
        `Failed to list characteristics for position ${positionId}: ${this.recorder.messageOf(error)}`,
    });
    const baselines =
      rows === undefined
        ? undefined
        : new Map(rows.map((row) => [row.rulesSetId, row]));
    cache.baselinesByPositionId.set(positionId, baselines);
    return baselines;
  }

  /** The five characteristics, each with this rules set's reading of it. */
  private comparisons(rulesSet: RulesSet): Comparison[] {
    const rollTarget = (format: CharacteristicFormat): boolean =>
      format === 'plus' || format === 'plus_zero_legal';
    const byIncrease: Record<
      PlayerCharacteristic,
      Omit<Comparison, 'increase'>
    > = {
      MA: {
        key: 'move',
        reduction: 'moveReductionCount',
        format: rulesSet.moveFormat,
        lowerIsBetter: false,
      },
      ST: {
        key: 'strength',
        reduction: 'strengthReductionCount',
        format: rulesSet.strengthFormat,
        lowerIsBetter: false,
      },
      AG: {
        key: 'agility',
        reduction: 'agilityReductionCount',
        format: rulesSet.agilityFormat,
        lowerIsBetter: rollTarget(rulesSet.agilityFormat),
      },
      PA: {
        key: 'passing',
        reduction: 'passingReductionCount',
        format: rulesSet.passingFormat,
        lowerIsBetter: rollTarget(rulesSet.passingFormat),
      },
      AV: {
        key: 'armour',
        reduction: 'armourReductionCount',
        format: rulesSet.armourFormat,
        lowerIsBetter: false,
      },
    };
    return PLAYER_CHARACTERISTICS.map((increase) => ({
      increase,
      ...byIncrease[increase],
    }));
  }
}

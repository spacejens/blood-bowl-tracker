import type { PlayerCharacteristicCounts } from '@blood-bowl-tracker/domain-enums';
import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Injectable } from '@nestjs/common';

/** One line-up entry's modifiers, counted per characteristic and direction. */
export interface TpRawAttributeModifiers {
  improvements: PlayerCharacteristicCounts;
  reductions: PlayerCharacteristicCounts;
}

/**
 * Reads the `attributeModifiers` list of a TP roster file's line-up entries:
 * one `{ attribute, value }` per modifier, where 1 is an improvement and -1 a
 * reduction, also for Agility and Passing.
 *
 * TP leaves the list out for an unmodified player, and older downloads have
 * it on no player, so whether a roster states modifiers is asked of the whole
 * file (`statedBy`). Only when it does is an entry without the list a player
 * with no modifiers.
 *
 * Lenient like the rest of the raw side: an entry it cannot read is left out
 * of the counts. Deliberately does not use `packages/parse-tp`, whose reading
 * of these files is code under review.
 */
@Injectable()
export class TpAttributeModifiersReaderService {
  constructor(private readonly properties: LenientPropertyService) {}

  /** Whether any of a roster file's entries carries the list. */
  statedBy(lineUps: readonly unknown[]): boolean {
    return lineUps.some((entry) =>
      Array.isArray(this.properties.property(entry, 'attributeModifiers')),
    );
  }

  /** The entry's counts, all zero when it carries no list. */
  countsOf(entry: unknown): TpRawAttributeModifiers {
    const counts: TpRawAttributeModifiers = {
      improvements: { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 },
      reductions: { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 },
    };
    const list = this.properties.property(entry, 'attributeModifiers');
    for (const modifier of Array.isArray(list) ? (list as unknown[]) : []) {
      const attribute = this.properties.property(modifier, 'attribute');
      const value = this.properties.property(modifier, 'value');
      const characteristic = PLAYER_CHARACTERISTICS.find(
        (known) => known === attribute,
      );
      if (characteristic === undefined) {
        continue;
      }
      if (value === 1) {
        counts.improvements[characteristic] += 1;
      } else if (value === -1) {
        counts.reductions[characteristic] += 1;
      }
    }
    return counts;
  }
}

import type {
  CharacteristicLine,
  RulesSetFormats,
} from '@blood-bowl-tracker/api-contract';
import { FillCharacteristicNamesService } from '@blood-bowl-tracker/manual-batch';
import { Injectable } from '@nestjs/common';

import type {
  CharacteristicFormatsByKey,
  CharacteristicLineByKey,
} from './fill-plan.types';

/** Turns the columns the fill queries select into the planner's row fields. */
@Injectable()
export class FillRowShapesService {
  constructor(private readonly names: FillCharacteristicNamesService) {}

  line(row: CharacteristicLine): CharacteristicLineByKey {
    return this.names.toBatchNames(row);
  }

  formats(row: RulesSetFormats): CharacteristicFormatsByKey {
    return this.names.toBatchNames({
      move: row.moveFormat,
      strength: row.strengthFormat,
      agility: row.agilityFormat,
      passing: row.passingFormat,
      armour: row.armourFormat,
    });
  }

  /**
   * An aggregated match time a fill query read, without the null its type
   * allows: drizzle types `min` and `max` as possibly null, but every query
   * using this keeps only played matches, which always have a time.
   */
  matchTime(value: Date | null): Date {
    if (value === null) {
      throw new Error('A match time the query guarantees is missing');
    }
    return value;
  }
}

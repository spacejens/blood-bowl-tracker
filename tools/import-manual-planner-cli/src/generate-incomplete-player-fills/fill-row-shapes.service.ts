import type {
  CharacteristicLine,
  RulesSetFormats,
} from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import type {
  CharacteristicFormatsByKey,
  CharacteristicLineByKey,
} from './fill-plan.types';

/** Turns the columns the fill queries select into the planner's row fields. */
@Injectable()
export class FillRowShapesService {
  line(row: CharacteristicLine): CharacteristicLineByKey {
    return {
      ma: row.move,
      st: row.strength,
      ag: row.agility,
      pa: row.passing,
      av: row.armour,
    };
  }

  formats(row: RulesSetFormats): CharacteristicFormatsByKey {
    return {
      ma: row.moveFormat,
      st: row.strengthFormat,
      ag: row.agilityFormat,
      pa: row.passingFormat,
      av: row.armourFormat,
    };
  }

  /**
   * A match time a fill query read, without the null its type allows:
   * drizzle types `min`, `max` and the nullable `played_at` column as
   * possibly null, but every query using this keeps only played matches,
   * which always have a time.
   */
  matchTime(value: Date | null): Date {
    if (value === null) {
      throw new Error('A match time the query guarantees is missing');
    }
    return value;
  }
}

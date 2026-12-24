import type { CharacteristicLine } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

import type { IncompletePlayerFillEntry } from './manual-batch-schemas';

/**
 * Which characteristic each short name of a fill entry stands for in the API
 * contract, in both directions: the importer reads entries, and the planner
 * names what it reads from the database the way it writes entries.
 *
 * Pure, with no I/O and no dependencies.
 */
@Injectable()
export class FillCharacteristicNamesService {
  /** One value per characteristic, under the batch file's names. */
  toBatchNames<Values extends Record<keyof CharacteristicLine, unknown>>(
    values: Values,
  ): {
    ma: Values['move'];
    st: Values['strength'];
    ag: Values['agility'];
    pa: Values['passing'];
    av: Values['armour'];
  } {
    return {
      ma: values.move,
      st: values.strength,
      ag: values.agility,
      pa: values.passing,
      av: values.armour,
    };
  }

  /** An entry's line as the contract names it; a left-out PA is null. */
  toContractLine({
    ma,
    st,
    ag,
    pa,
    av,
  }: IncompletePlayerFillEntry['characteristics']): CharacteristicLine {
    return {
      move: ma,
      strength: st,
      agility: ag,
      passing: pa ?? null,
      armour: av,
    };
  }
}

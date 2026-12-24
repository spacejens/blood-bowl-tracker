import type {
  CharacteristicFormat,
  PlayerCharacteristic,
} from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

/**
 * Whether a LOWER stored number is the better one for the player. True only
 * for Agility and Passing under a target-number format (`plus` or
 * `plus_zero_legal`): those are targets the PLAYER rolls, so a smaller one is
 * easier to make. Armour under the same format is a target the OPPONENT rolls
 * to hurt the player, so a bigger number protects better, and every
 * characteristic under any other format is a plain "more is better" number.
 *
 * Pure decision logic, with no I/O and no dependencies.
 */
@Injectable()
export class CharacteristicDirectionService {
  lowerIsBetter(
    characteristic: PlayerCharacteristic,
    format: CharacteristicFormat,
  ): boolean {
    return (
      (characteristic === 'AG' || characteristic === 'PA') &&
      (format === 'plus' || format === 'plus_zero_legal')
    );
  }
}

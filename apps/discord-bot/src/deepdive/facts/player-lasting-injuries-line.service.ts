import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import type { PlayerDetail } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { NumberFormatterService } from '../../shared/number-formatter.service';
import { REDUCTION_FIELDS } from './reduction-fields';

/** The player fields the lasting-injuries line reads. */
export type LastingInjuryFields = Pick<
  PlayerDetail,
  | 'missNextGame'
  | 'nigglingInjuryCount'
  | (typeof REDUCTION_FIELDS)[keyof typeof REDUCTION_FIELDS]
>;

/**
 * `Lasting injuries: Miss next game, 1 niggling injury, ST -1` — what is
 * currently outstanding for the player, not what they have ever suffered.
 * Under newer rules sets these heal, so this is live state; the career
 * tally is a separate fact the event counts already cover.
 *
 * `undefined` — the whole line omitted — for a player with no active
 * lasting injury. Unlike the characteristics line, which is omitted because
 * it cannot be written correctly, this is omitted because "no injuries" is
 * the overwhelmingly common case and a "none" line on every healthy player
 * would be noise.
 */
@Injectable()
export class PlayerLastingInjuriesLineService {
  constructor(private readonly numbers: NumberFormatterService) {}

  build(player: LastingInjuryFields): string | undefined {
    const parts: string[] = [];
    if (player.missNextGame) {
      parts.push('Miss next game');
    }
    if (player.nigglingInjuryCount > 0) {
      parts.push(
        this.numbers.counted(
          player.nigglingInjuryCount,
          'niggling injury',
          'niggling injuries',
        ),
      );
    }
    for (const label of PLAYER_CHARACTERISTICS) {
      const count = player[REDUCTION_FIELDS[label]];
      if (count > 0) {
        parts.push(`${label} -${count}`);
      }
    }
    return parts.length === 0
      ? undefined
      : `Lasting injuries: ${parts.join(', ')}`;
  }
}

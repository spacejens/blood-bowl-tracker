import { Injectable } from '@nestjs/common';

import { OptionIdService } from '../option-id.service';

/** A player picked for one competition. */
export interface NominationPlayerOption {
  competitionId: number;
  playerId: number;
}

/**
 * The value of `/nominate`'s `player` option. The same player can be eligible
 * in several competitions, so it holds both ids.
 *
 * Pure over the pure `OptionIdService`, so specs pass both real.
 */
@Injectable()
export class NominationPlayerOptionService {
  constructor(private readonly optionId: OptionIdService) {}

  format({ competitionId, playerId }: NominationPlayerOption): string {
    return `${competitionId}:${playerId}`;
  }

  /** Undefined for anything the option's suggestions never hold. */
  parse(value: string): NominationPlayerOption | undefined {
    const [competition, player, ...rest] = value.split(':');
    if (competition === undefined || player === undefined || rest.length > 0) {
      return undefined;
    }
    const competitionId = this.optionId.parse(competition);
    const playerId = this.optionId.parse(player);
    return competitionId === undefined || playerId === undefined
      ? undefined
      : { competitionId, playerId };
  }
}

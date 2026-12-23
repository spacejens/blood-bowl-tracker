import type { ModelledUnspentSpp } from '@blood-bowl-tracker/game-data';
import { UnspentSppService } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';

import type { PlayerUnspentSppResult } from './player-unspent-spp.types';
import { StoredUnspentSppSettlementService } from './stored-unspent-spp-settlement.service';

/**
 * How much of a player's SPP is unspent, for the player deepdive:
 * `UnspentSppService`'s modelled range, settled against the stored
 * `players.unspent_spp`. A stored figure inside the range settles the result
 * to that one value; one outside it leaves the range and flags the result
 * (`storedVerdict`).
 */
@Injectable()
export class PlayerUnspentSppService {
  constructor(
    private readonly unspentSpp: UnspentSppService,
    private readonly settlement: StoredUnspentSppSettlementService,
  ) {}

  /** One player's result, or undefined when no such player exists. */
  async forPlayer(
    playerId: number,
  ): Promise<PlayerUnspentSppResult | undefined> {
    return (await this.forPlayers([playerId])).get(playerId);
  }

  /**
   * Each requested player's result, keyed by player id. A requested id with
   * no player is absent. Same batching rules as
   * `UnspentSppService.modelledForPlayers`.
   */
  async forPlayers(
    playerIds: number[],
  ): Promise<Map<number, PlayerUnspentSppResult>> {
    const modelled = await this.unspentSpp.modelledForPlayers(playerIds);
    return new Map(
      [...modelled].map(([playerId, entry]) => [playerId, this.settled(entry)]),
    );
  }

  private settled({
    result,
    storedUnspentSpp,
    nextCosts,
  }: ModelledUnspentSpp): PlayerUnspentSppResult {
    return result.status === 'unknown'
      ? result
      : this.settlement.settle(result, { stored: storedUnspentSpp, nextCosts });
  }
}

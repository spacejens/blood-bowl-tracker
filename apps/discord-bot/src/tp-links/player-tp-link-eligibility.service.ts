import type { PlayerStatus } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

/**
 * Whether a player is worth a "Show in TP" link. TP's team page lists only the
 * current players, so a retired or dead player is not on it. An unknown status
 * keeps the link. Pure and dependency-free.
 */
@Injectable()
export class PlayerTpLinkEligibilityService {
  isOnTpTeamPage(player: {
    status: PlayerStatus | null;
    /** A death recorded in match events, whatever the stored status says. */
    deathRecorded?: boolean;
  }): boolean {
    if (player.deathRecorded === true) {
      return false;
    }
    return player.status !== 'retired' && player.status !== 'dead';
  }
}

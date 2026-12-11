import { Injectable } from '@nestjs/common';

/**
 * The seam through which a player's announcement in the bounties channel is
 * brought in line with their bounties. Every bounty admin command calls
 * `refresh` once its change is stored, with the id of the player the bounty
 * is on, whose announcement is the one to update. It currently performs no
 * action.
 */
@Injectable()
export class BountyAnnouncementService {
  refresh(_playerId: number): Promise<void> {
    return Promise.resolve();
  }
}

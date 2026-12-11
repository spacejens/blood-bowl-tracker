import { Injectable } from '@nestjs/common';

/**
 * Keeps a player's announcement in the bounties channel in step with their
 * active bounties. Every bounty admin command calls `refresh` once its change
 * is stored. For now it does nothing: posting, editing and deleting the
 * announcement is a separate piece of work that fills this seam in.
 */
@Injectable()
export class BountyAnnouncementService {
  refresh(_playerId: number): Promise<void> {
    return Promise.resolve();
  }
}

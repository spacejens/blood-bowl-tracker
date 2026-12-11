import { Module } from '@nestjs/common';

import { BountyAnnouncementService } from './bounty-announcement.service';

/** The bounties-channel announcement of each player's active bounties. */
@Module({
  providers: [BountyAnnouncementService],
  exports: [BountyAnnouncementService],
})
export class BountyAnnouncementsModule {}

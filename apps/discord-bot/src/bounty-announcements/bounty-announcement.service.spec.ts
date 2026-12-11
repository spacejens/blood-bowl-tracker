import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { BountyAnnouncementService } from './bounty-announcement.service';

describe('BountyAnnouncementService', () => {
  it('refreshes a player’s announcement without doing anything yet', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BountyAnnouncementService],
    }).compile();

    await expect(
      moduleRef.get(BountyAnnouncementService).refresh(2),
    ).resolves.toBeUndefined();
  });
});

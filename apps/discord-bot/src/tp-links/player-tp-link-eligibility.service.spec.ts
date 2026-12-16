import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { PlayerTpLinkEligibilityService } from './player-tp-link-eligibility.service';

describe('PlayerTpLinkEligibilityService', () => {
  let service: PlayerTpLinkEligibilityService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [PlayerTpLinkEligibilityService],
    }).compile();
    service = moduleRef.get(PlayerTpLinkEligibilityService);
  });

  it.each(['active', 'temporarily_retired', null] as const)(
    'links a player whose stored status is %s',
    (status) => {
      expect(service.isOnTpTeamPage({ status })).toBe(true);
    },
  );

  it.each(['retired', 'dead'] as const)(
    'does not link a player whose stored status is %s',
    (status) => {
      expect(service.isOnTpTeamPage({ status })).toBe(false);
    },
  );

  it('does not link a player whose death is recorded in match events', () => {
    expect(
      service.isOnTpTeamPage({ status: 'active', deathRecorded: true }),
    ).toBe(false);
  });

  it('links a player with no recorded death', () => {
    expect(service.isOnTpTeamPage({ status: null, deathRecorded: false })).toBe(
      true,
    );
  });
});

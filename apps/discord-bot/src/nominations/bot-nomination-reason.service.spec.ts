import type { MatchFeat } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BotNominationReasonService } from './bot-nomination-reason.service';
import { NominationTextService } from './nomination-text.service';

describe('BotNominationReasonService', () => {
  let service: BotNominationReasonService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BotNominationReasonService, NominationTextService],
    }).compile();
    service = moduleRef.get(BotNominationReasonService);
  });

  it.each<[MatchFeat, string]>([
    [
      { kind: 'carried_the_win', spp: 9 },
      'Earned all 9 non-MVP SPP of the winning team.',
    ],
    [{ kind: 'big_haul', spp: 14 }, 'Earned 14 SPP.'],
    [{ kind: 'touchdowns', count: 4 }, 'Scored 4 touchdowns.'],
    [{ kind: 'casualties', count: 5 }, 'Caused 5 casualties.'],
    [{ kind: 'kills', count: 2 }, 'Killed 2 opponents.'],
    [
      { kind: 'all_rounder' },
      'Scored a touchdown, completed a pass and caused a casualty.',
    ],
    [
      { kind: 'interception_and_touchdown' },
      'Made an interception and scored a touchdown.',
    ],
    [{ kind: 'died_a_hero', spp: 6 }, 'Died after earning 6 SPP.'],
    [
      { kind: 'veteran_slayer', victimName: 'Griff', careerSpp: 45 },
      'Killed Griff, who had earned 45 SPP.',
    ],
    [
      { kind: 'star_slayer', victimName: "Morg 'n' Thorg" },
      "Killed star player Morg 'n' Thorg.",
    ],
  ])('says %j', (feat, reason) => {
    expect(service.reason([feat])).toBe(reason);
  });

  it('joins several feats into one sentence', () => {
    expect(
      service.reason([
        { kind: 'touchdowns', count: 4 },
        { kind: 'star_slayer', victimName: "Morg 'n' Thorg" },
      ]),
    ).toBe("Scored 4 touchdowns; killed star player Morg 'n' Thorg.");
  });

  it('cuts a reason longer than a nomination may have', () => {
    const reason = service.reason(
      Array.from({ length: 10 }, () => ({
        kind: 'star_slayer',
        victimName: 'x'.repeat(100),
      })),
    );

    expect(reason).toHaveLength(500);
    expect(reason.endsWith('…')).toBe(true);
  });
});

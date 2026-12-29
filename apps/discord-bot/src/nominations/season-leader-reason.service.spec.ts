import type { SeasonLeaderCategory } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NominationTextService } from './nomination-text.service';
import { SeasonLeaderReasonService } from './season-leader-reason.service';

const category = (
  actionTypes: SeasonLeaderCategory['types']['actionTypes'],
  overrides: Partial<SeasonLeaderCategory> = {},
): SeasonLeaderCategory => ({
  trophyName: 'The Trophy',
  kind: 'max_count',
  types: { actionTypes, consequenceTypes: [] },
  figure: 7,
  playerIds: [5],
  ...overrides,
});
const spp = category([], { kind: 'max_spp_sum', figure: 42 });

describe('SeasonLeaderReasonService', () => {
  let service: SeasonLeaderReasonService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [SeasonLeaderReasonService, NominationTextService],
    }).compile();
    service = moduleRef.get(SeasonLeaderReasonService);
  });

  it.each<[string, SeasonLeaderCategory]>([
    ['most SPP (42)', spp],
    ['most touchdowns (7)', category(['touchdown'])],
    ['most completions (7)', category(['completion'])],
    ['most fouls (7)', category(['foul'])],
    ['most kills (7)', category(['death'])],
    [
      'most casualties (7)',
      category(['badly_hurt', 'casualty', 'serious_injury', 'death']),
    ],
  ])('says %s', (phrase, led) => {
    expect(service.reason([led])).toBe(`Season leader: ${phrase}.`);
  });

  it.each([
    ['an event it has no word for', category(['interception'])],
    ['several unrelated events', category(['touchdown', 'completion'])],
    [
      'events that also need a consequence',
      category(['foul'], {
        types: { actionTypes: ['foul'], consequenceTypes: ['casualty'] },
      }),
    ],
  ])('names the trophy for %s', (_name, led) => {
    expect(service.reason([led])).toBe('Season leader: The Trophy (7).');
  });

  it('lists every category in the order given', () => {
    expect(service.reason([category(['touchdown']), spp])).toBe(
      'Season leader: most touchdowns (7), most SPP (42).',
    );
  });

  it('cuts a reason longer than a nomination may have', () => {
    const reason = service.reason(
      Array.from({ length: 10 }, () =>
        category([], { trophyName: 'x'.repeat(100) }),
      ),
    );

    expect(reason).toHaveLength(500);
    expect(reason.endsWith('…')).toBe(true);
  });
});

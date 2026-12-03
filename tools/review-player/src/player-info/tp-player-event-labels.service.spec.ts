import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpPlayerEventLabelsService } from './tp-player-event-labels.service';

describe('TpPlayerEventLabelsService', () => {
  let service: TpPlayerEventLabelsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpPlayerEventLabelsService],
    }).compile();
    service = moduleRef.get(TpPlayerEventLabelsService);
  });

  it('describes a known player-attributed code', () => {
    expect(service.describe(4)).toBe('4 (touchdown)');
  });

  it.each([
    [3, '3 (completion)'],
    [5, '5 (interception)'],
    [6, '6 (casualty caused)'],
    [7, '7 (MVP award)'],
    [8, '8 (injury)'],
    [25, '25 (deflection)'],
    [31, '31 (foul)'],
    [32, '32 (sent off)'],
    [46, '46 (successful landing)'],
  ])('labels code %i', (code, expected) => {
    expect(service.describe(code)).toBe(expected);
  });

  it('shows an unknown code bare', () => {
    expect(service.describe(99)).toBe('99');
  });
});

import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpRawCodeLabelsService } from './tp-raw-code-labels.service';

describe('TpRawCodeLabelsService', () => {
  let service: TpRawCodeLabelsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpRawCodeLabelsService],
    }).compile();
    service = moduleRef.get(TpRawCodeLabelsService);
  });

  it('shows the code and its label for a known code', () => {
    expect(service.describe(4)).toBe('4 (touchdown)');
    expect(service.describe(31)).toBe('31 (foul)');
  });

  it.each([
    [3, 'completion'],
    [4, 'touchdown'],
    [5, 'interception'],
    [6, 'casualty caused'],
    [7, 'MVP award'],
    [8, 'injury'],
    [10, 'weather'],
    [11, 'inducements roll'],
    [12, 'winnings'],
    [13, 'fan factor'],
    [14, 'expensive mistake'],
    [15, 'journeyman signing'],
    [20, 'concession'],
    [23, 'prayers to Nuffle'],
    [25, 'deflection'],
    [26, 'dedicated fans roll'],
    [31, 'foul'],
    [32, 'sent off'],
    [42, 'secret objective'],
    [46, 'successful landing'],
  ])('labels code %i as %s', (code, label) => {
    expect(service.describe(code)).toBe(`${code} (${label})`);
  });

  it('shows the bare code for a code it has no label for', () => {
    expect(service.describe(99)).toBe('99');
  });
});

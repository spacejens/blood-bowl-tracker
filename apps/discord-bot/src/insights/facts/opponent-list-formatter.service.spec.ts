import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { OpponentListFormatterService } from './opponent-list-formatter.service';

describe('OpponentListFormatterService.format', () => {
  let service: OpponentListFormatterService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [OpponentListFormatterService],
    }).compile();
    service = moduleRef.get(OpponentListFormatterService);
  });

  it('writes one opponent with its suffix', () => {
    expect(
      service.format([{ teamName: 'Gouged Eye', suffix: ' (Orc, Bob)' }]),
    ).toBe('Gouged Eye (Orc, Bob)');
  });

  it('joins two opponents with "and"', () => {
    expect(
      service.format([
        { teamName: 'A', suffix: ' (x)' },
        { teamName: 'B', suffix: '' },
      ]),
    ).toBe('A (x) and B');
  });

  it('joins three opponents with commas, one also before the final "and"', () => {
    expect(
      service.format([
        { teamName: 'A', suffix: ' (x)' },
        { teamName: 'B', suffix: ' (y)' },
        { teamName: 'C', suffix: ' (z)' },
      ]),
    ).toBe('A (x), B (y), and C (z)');
  });
});

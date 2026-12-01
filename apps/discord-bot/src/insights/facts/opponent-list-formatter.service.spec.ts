import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { OpponentListFormatterService } from './opponent-list-formatter.service';

async function makeService(): Promise<OpponentListFormatterService> {
  const moduleRef = await Test.createTestingModule({
    providers: [OpponentListFormatterService],
  }).compile();
  return moduleRef.get(OpponentListFormatterService);
}

describe('OpponentListFormatterService.format', () => {
  it('writes one opponent with its suffix', async () => {
    const service = await makeService();

    expect(
      service.format([{ teamName: 'Gouged Eye', suffix: ' (Orc, Bob)' }]),
    ).toBe('Gouged Eye (Orc, Bob)');
  });

  it('joins two opponents with "and"', async () => {
    const service = await makeService();

    expect(
      service.format([
        { teamName: 'A', suffix: ' (x)' },
        { teamName: 'B', suffix: '' },
      ]),
    ).toBe('A (x) and B');
  });

  it('joins three opponents with commas and a final "and"', async () => {
    const service = await makeService();

    expect(
      service.format([
        { teamName: 'A', suffix: ' (x)' },
        { teamName: 'B', suffix: ' (y)' },
        { teamName: 'C', suffix: ' (z)' },
      ]),
    ).toBe('A (x), B (y) and C (z)');
  });
});

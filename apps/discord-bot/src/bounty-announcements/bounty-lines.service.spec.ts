import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NumberFormatterService } from '../shared/number-formatter.service';
import type { BountyLine } from './bounty-lines.service';
import { BountyLinesService } from './bounty-lines.service';
import { BountyPayerService } from './bounty-payer.service';

function bounty(overrides: Partial<BountyLine>): BountyLine {
  return {
    amount: 50000,
    reason: 'Killed our thrower',
    payingTeamName: 'Reavers',
    ...overrides,
  };
}

const ROOMY = 3000;

describe('BountyLinesService', () => {
  let service: BountyLinesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountyLinesService,
        NumberFormatterService,
        BountyPayerService,
      ],
    }).compile();
    service = moduleRef.get(BountyLinesService);
  });

  describe('total', () => {
    it('sums the bounties and counts them in the plural', () => {
      expect(
        service.total(
          [bounty({ amount: 50000 }), bounty({ amount: 30000 })],
          undefined,
        ),
      ).toBe('**Total: 80,000 gp** from 2 bounties');
    });

    it('counts a single bounty in the singular', () => {
      expect(service.total([bounty({})], undefined)).toBe(
        '**Total: 50,000 gp** from 1 bounty',
      );
    });

    it('appends the overflow note on its own line', () => {
      expect(service.total([bounty({})], '…and 30 more without a link.')).toBe(
        '**Total: 50,000 gp** from 1 bounty\n…and 30 more without a link.',
      );
    });
  });

  describe('list', () => {
    it('says a bounty with no paying team is from a mysterious stranger', () => {
      expect(service.list([bounty({ payingTeamName: null })], ROOMY)).toBe(
        '- **50,000 gp** from a mysterious stranger: Killed our thrower',
      );
    });

    it('shows each bounty in the given order', () => {
      expect(
        service.list(
          [
            bounty({ amount: 50000, reason: 'Killed our thrower' }),
            bounty({
              amount: 30000,
              reason: 'Fouled our star',
              payingTeamName: 'Bog Hoppers',
            }),
          ],
          ROOMY,
        ),
      ).toBe(
        '- **50,000 gp** from Reavers: Killed our thrower\n' +
          '- **30,000 gp** from Bog Hoppers: Fouled our star',
      );
    });

    it('keeps reasons whole when everything fits', () => {
      const reason = 'r'.repeat(1000);

      expect(service.list([bounty({ reason })], ROOMY)).toBe(
        `- **50,000 gp** from Reavers: ${reason}`,
      );
    });

    it.each([
      { count: 5, length: 500 },
      { count: 7, length: 250 },
      { count: 13, length: 125 },
    ])(
      'cuts every reason to $length characters when $count long reasons do not fit at the longer lengths',
      ({ count, length }) => {
        const bounties = Array.from({ length: count }, () =>
          bounty({ reason: 'r'.repeat(1000) }),
        );

        const lines = service.list(bounties, 3400).split('\n');

        expect(lines).toHaveLength(count);
        for (const line of lines) {
          expect(line).toBe(
            `- **50,000 gp** from Reavers: ${'r'.repeat(length - 1)}…`,
          );
        }
      },
    );

    it('keeps reasons whole when the text fills the budget exactly', () => {
      const bounties = [bounty({ reason: 'r'.repeat(1000) })];
      const exact = service.list(bounties, ROOMY).length;

      expect(service.list(bounties, exact)).toBe(
        `- **50,000 gp** from Reavers: ${'r'.repeat(1000)}`,
      );
    });

    it('shortens reasons when the text is one character over the budget', () => {
      const bounties = [bounty({ reason: 'r'.repeat(1000) })];
      const exact = service.list(bounties, ROOMY).length;

      expect(service.list(bounties, exact - 1)).toBe(
        `- **50,000 gp** from Reavers: ${'r'.repeat(499)}…`,
      );
    });

    it('never cuts a character in two when shortening a reason', () => {
      const reason = `${'r'.repeat(998)}${'😀'.repeat(11)}`;

      const line = service.list([bounty({ reason })], ROOMY);

      expect(line).toBe(`- **50,000 gp** from Reavers: ${'r'.repeat(998)}…`);
      expect(line).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    });

    it('keeps a surrogate pair that ends just before the cut', () => {
      const reason = `${'r'.repeat(997)}${'😀'.repeat(11)}`;

      expect(service.list([bounty({ reason })], ROOMY)).toBe(
        `- **50,000 gp** from Reavers: ${'r'.repeat(997)}😀…`,
      );
    });

    it('collapses whitespace in a reason so it cannot start new list lines', () => {
      const reason =
        '  Killed our thrower\n- **1 gp** from Fakers:\t\tforged  ';

      expect(service.list([bounty({ reason })], ROOMY)).toBe(
        '- **50,000 gp** from Reavers: Killed our thrower - **1 gp** from Fakers: forged',
      );
    });

    it('measures a reason after collapsing its whitespace', () => {
      const reason = `${'r'.repeat(500)}\n\n${'r'.repeat(499)}`;

      expect(service.list([bounty({ reason })], ROOMY)).toBe(
        `- **50,000 gp** from Reavers: ${'r'.repeat(500)} ${'r'.repeat(499)}`,
      );
    });

    it('collapses trailing bounties when even short reasons do not fit', () => {
      const bounties = Array.from({ length: 40 }, () =>
        bounty({ amount: 1000, reason: 'r'.repeat(1000) }),
      );

      const list = service.list(bounties, 3400);
      const lines = list.split('\n');
      const kept = lines.slice(0, -1);
      const more = /^…and (\d+) more\.$/.exec(defined(lines[lines.length - 1]));

      expect(more).not.toBeNull();
      expect(kept.length + Number(more?.[1])).toBe(40);
      for (const line of kept) {
        expect(line).toBe(`- **1,000 gp** from Reavers: ${'r'.repeat(124)}…`);
      }
      expect(list.length).toBeLessThanOrEqual(3400);
      // As many lines as fit: one more would not.
      const oneMore = [...kept, lines[0], lines[lines.length - 1]].join('\n');
      expect(oneMore.length).toBeGreaterThan(3400);
    });
  });
});

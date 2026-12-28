import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { nominationDetail } from '../../nominations/nomination.test-helpers';
import { NominationTextService } from '../../nominations/nomination-text.service';
import type { ListedNomination } from './nomination-list-pages.service';
import { NominationListPagesService } from './nomination-list-pages.service';

function listed(overrides: Partial<ListedNomination> = {}): ListedNomination {
  return {
    ...nominationDetail(),
    contextSuffix: ' (Blitzer, Reavers)',
    ...overrides,
  };
}

const repeat = (count: number, nomination: ListedNomination) =>
  Array.from({ length: count }, () => nomination);

describe('NominationListPagesService', () => {
  let service: NominationListPagesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NominationListPagesService, NominationTextService],
    }).compile();
    service = moduleRef.get(NominationListPagesService);
  });

  it('has no pages for no nominations', () => {
    expect(service.buildPages([])).toEqual([]);
  });

  it('shows player, reason, match and nominator, in the order given', () => {
    expect(
      service.buildPages([
        listed({ reason: 'Three\ntouchdowns' }),
        listed({
          playerName: 'Morg',
          matchName: 'Final',
          matchPlayedAt: new Date('2026-12-01T18:00:00Z'),
          nominatorDiscordUserId: '222',
        }),
      ]),
    ).toEqual([
      [
        'Griff (Blitzer, Reavers)',
        'Reason: Three touchdowns',
        'Nominated by: <@111>',
        '',
        'Morg (Blitzer, Reavers)',
        'Reason: Three touchdowns',
        'Match: Final (2026-12-01)',
        'Nominated by: <@222>',
      ].join('\n'),
    ]);
  });

  it('puts at most ten nominations on a page', () => {
    const pages = service.buildPages(repeat(11, listed()));

    expect(pages.map((page) => page.split('\n\n').length)).toEqual([10, 1]);
  });

  it('keeps pages short when reasons grow by being escaped', () => {
    const pages = service.buildPages(
      repeat(9, listed({ reason: '['.repeat(500) })),
    );

    for (const page of pages) {
      expect(page.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    }
    expect(pages.join('')).toContain('\\[');
  });

  it('starts a new page before one gets too long for Discord', () => {
    const pages = service.buildPages(
      repeat(9, listed({ reason: 'x'.repeat(500) })),
    );

    expect(pages.map((page) => page.split('\n\n').length)).toEqual([7, 2]);
    for (const page of pages) {
      expect(page.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    }
  });
});

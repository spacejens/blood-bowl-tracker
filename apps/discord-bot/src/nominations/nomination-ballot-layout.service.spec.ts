import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ballotNomination } from './nomination.test-helpers';
import {
  MAX_BALLOT_PAGE_LENGTH,
  NominationBallotLayoutService,
} from './nomination-ballot-layout.service';
import { NominationTextService } from './nomination-text.service';

const griff = {
  playerName: 'Griff',
  context: 'Blitzer, Reavers',
  rosterUrls: [],
  nominations: [ballotNomination()],
};

describe('NominationBallotLayoutService', () => {
  let service: NominationBallotLayoutService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NominationBallotLayoutService, NominationTextService],
    }).compile();
    service = moduleRef.get(NominationBallotLayoutService);
  });

  it('lists each candidate with all their nominations', () => {
    expect(
      service.pages([
        {
          ...griff,
          nominations: [
            ballotNomination({
              matchName: 'Final',
              matchPlayedAt: new Date('2026-12-01T18:00:00Z'),
            }),
            ballotNomination({ reason: '# Big *hit*' }),
          ],
        },
        { ...griff, playerName: 'Zara', context: undefined },
      ]),
    ).toEqual([
      [
        '### Griff',
        'Blitzer, Reavers',
        '- Three touchdowns',
        '  Nominated by <@111> for Final (2026-12-01)',
        '- \\# Big \\*hit\\*',
        '  Nominated by <@111>',
        '',
        '### Zara',
        '- Three touchdowns',
        '  Nominated by <@111>',
      ].join('\n'),
    ]);
  });

  it('names no match whose playing time is unknown', () => {
    const [page] = service.pages([
      {
        ...griff,
        nominations: [
          ballotNomination({ matchName: 'Final', matchPlayedAt: null }),
        ],
      },
    ]);

    expect(page?.endsWith('\n  Nominated by <@111>')).toBe(true);
  });

  it('has no pages without candidates', () => {
    expect(service.pages([])).toEqual([]);
  });

  it('starts a new page before a candidate that does not fit', () => {
    const candidates = Array.from({ length: 20 }, (_, index) => ({
      ...griff,
      playerName: `Player ${index}`,
      nominations: [ballotNomination({ reason: 'x'.repeat(500) })],
    }));

    const pages = service.pages(candidates);

    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      expect(page.length).toBeLessThanOrEqual(MAX_BALLOT_PAGE_LENGTH);
      expect(page.startsWith('### Player ')).toBe(true);
    }
    expect(pages.join('\n').match(/### /gv)).toHaveLength(20);
  });

  it('repeats the name when a candidate continues on the next page', () => {
    const pages = service.pages([
      {
        ...griff,
        nominations: Array.from({ length: 10 }, () =>
          ballotNomination({ reason: 'x'.repeat(500) }),
        ),
      },
    ]);

    expect(pages).toHaveLength(2);
    expect(pages[1]?.startsWith('### Griff (continued)\n- x')).toBe(true);
    expect(pages.join('\n').match(/Nominated by/gv)).toHaveLength(10);
  });
});

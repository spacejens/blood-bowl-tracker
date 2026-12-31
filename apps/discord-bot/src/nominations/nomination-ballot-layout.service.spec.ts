import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpLinkLineService } from '../tp-links/tp-link-line.service';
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

const UUID = '01234567-89ab-cdef-0123-456789abcdef';
const TP = 'https://tourplay.net/en/blood-bowl/';
const ROSTER_URL = `${TP}roster/${UUID}`;
const MATCH_URL = `${TP}tloeg-blood-bowl-league-sasong-31/match/${UUID}`;
const final = {
  matchId: 9,
  matchName: 'Final',
  matchPlayedAt: new Date('2026-12-01T18:00:00Z'),
};

describe('NominationBallotLayoutService', () => {
  let service: NominationBallotLayoutService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationBallotLayoutService,
        NominationTextService,
        TpLinkLineService,
      ],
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

  describe('TP links', () => {
    it('ends the team line and the nominator line with the links', () => {
      expect(
        service.pages([
          {
            ...griff,
            rosterUrls: ['r'],
            nominations: [
              ballotNomination({ ...final, matchUrl: 'm' }),
              ballotNomination(),
            ],
          },
        ]),
      ).toEqual([
        [
          '### Griff',
          'Blitzer, Reavers · [Roster in TP](r)',
          '- Three touchdowns',
          '  Nominated by <@111> for Final (2026-12-01) · [Match in TP](m)',
          '- Three touchdowns',
          '  Nominated by <@111>',
        ].join('\n'),
      ]);
    });

    it('gives the roster link a line of its own without a team line', () => {
      const [page] = service.pages([
        { ...griff, context: undefined, rosterUrls: ['r'] },
      ]);

      expect(page?.startsWith('### Griff\n[Roster in TP](r)\n- ')).toBe(true);
    });

    it('links every roster of a team with several', () => {
      const [page] = service.pages([{ ...griff, rosterUrls: ['r1', 'r2'] }]);

      expect(page).toContain(
        'Blitzer, Reavers · [Roster A in TP](r1) · [Roster B in TP](r2)\n',
      );
    });

    it('leaves the link out where a candidate continues', () => {
      const pages = service.pages([
        {
          ...griff,
          rosterUrls: ['r'],
          nominations: Array.from({ length: 10 }, () =>
            ballotNomination({ reason: 'x'.repeat(500) }),
          ),
        },
      ]);

      expect(pages).toHaveLength(2);
      expect(pages[1]?.startsWith('### Griff (continued)\n- x')).toBe(true);
      expect(pages.join('\n').match(/Roster in TP/gv)).toHaveLength(1);
    });

    /** Candidates over several pages, all with the links given. */
    const ballot = (
      rosterUrls: readonly string[],
      matchUrl: string | undefined,
    ) =>
      Array.from({ length: 12 }, (_, player) => ({
        ...griff,
        playerName: `Player ${player}`,
        rosterUrls,
        nominations: Array.from({ length: 2 }, (_unused, index) =>
          ballotNomination({
            ...final,
            matchUrl,
            reason: `${index} ${'x'.repeat(300)}`,
          }),
        ),
      }));

    /** The names and reasons on each page. */
    const outline = (pages: readonly string[]) =>
      pages.map((page) => page.match(/^(?:###|-) .*$/gmv));

    it.each([
      ['every link', [ROSTER_URL], MATCH_URL],
      ['only roster links', [ROSTER_URL], undefined],
      ['only match links', [], MATCH_URL],
    ])(
      'breaks pages at the same places with %s as with none',
      (_label, rosterUrls, matchUrl) => {
        const without = service.pages(ballot([], undefined));
        const pages = service.pages(ballot(rosterUrls, matchUrl));

        expect(without.length).toBeGreaterThan(1);
        expect(outline(pages)).toEqual(outline(without));
        for (const page of pages) {
          expect(page.length).toBeLessThanOrEqual(MAX_BALLOT_PAGE_LENGTH);
        }
      },
    );

    it('keeps pages within the limit when links exceed their allowance', () => {
      const rosterUrls = Array.from({ length: 5 }, () => ROSTER_URL);

      for (const page of service.pages(ballot(rosterUrls, MATCH_URL))) {
        expect(page.length).toBeLessThanOrEqual(MAX_BALLOT_PAGE_LENGTH);
      }
    });
  });
});

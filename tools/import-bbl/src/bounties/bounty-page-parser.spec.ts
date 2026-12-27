import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';
import { BountyPageParser } from './bounty-page-parser';
import {
  ACTIVE_CARD,
  bountyPage,
  EMPTY_PAID_CARD,
  PAID_CARD,
} from './bounty-page-parser.test-helpers';

describe('BountyPageParser', () => {
  let parser: BountyPageParser;

  beforeEach(async () => {
    // NormalizeExtractedTextService is pure and dependency-free, so it is
    // passed real rather than mocked with a copy of its algorithm.
    const moduleRef = await Test.createTestingModule({
      providers: [BountyPageParser, NormalizeExtractedTextService],
    }).compile();
    parser = moduleRef.get(BountyPageParser);
  });

  it('reads an active card: player, total, and each donation with its team and reason', () => {
    expect(parser.parseBountyPage(bountyPage([ACTIVE_CARD]))).toEqual([
      {
        pid: '4482',
        total: 70000,
        donations: [
          {
            amount: 70000,
            teamCode: 'dri',
            reason: 'Olaf need a good stomping!',
          },
        ],
      },
    ]);
  });

  it('does not read the bountied player’s own team link as a donation or a collector', () => {
    const card = defined(parser.parseBountyPage(bountyPage([ACTIVE_CARD]))[0]);

    expect(card.donations.map((d) => d.teamCode)).toEqual(['dri']);
    expect(card.paid).toBeUndefined();
  });

  it('reads a paid card with several donations, its match and its collecting team', () => {
    expect(parser.parseBountyPage(bountyPage([PAID_CARD], true))).toEqual([
      {
        pid: '27',
        total: 250000,
        donations: [
          {
            amount: 50000,
            teamCode: 'vor',
            reason: 'Top CAS infliktur spot is resurved fer ORKS ONLY!',
          },
          {
            amount: 100000,
            teamCode: 'zhu',
            reason: 'Det är dags för Tyra att pensioneras..',
          },
          { amount: 100000, teamCode: 'voo' },
        ],
        paid: { matchId: '1034', collectingTeamCode: 'fro' },
      },
    ]);
  });

  it('reads a card whose donation table is empty as having no donations', () => {
    expect(parser.parseBountyPage(bountyPage([EMPTY_PAID_CARD], true))).toEqual(
      [
        {
          pid: '42',
          total: 50000,
          donations: [],
          paid: { matchId: '490', collectingTeamCode: 'win' },
        },
      ],
    );
  });

  it('reads every card of a page in page order', () => {
    const cards = parser.parseBountyPage(
      bountyPage([PAID_CARD, EMPTY_PAID_CARD], true),
    );

    expect(cards.map((card) => card.pid)).toEqual(['27', '42']);
  });

  it('reads a total with two spacer-image thousands separators', () => {
    const card = ACTIVE_CARD.replace(
      /<b>70<img[^>]*>000<\/b>/v,
      '<b>1<img src="x.gif">200<img src="x.gif">000</b>',
    );

    expect(parser.parseBountyPage(bountyPage([card]))[0]?.total).toBe(1200000);
  });

  it('keeps a reason that is not wrapped in quotes', () => {
    const card = ACTIVE_CARD.replace(
      '&quot;Olaf need a good stomping!&quot;',
      'Olaf need a good stomping!',
    );

    expect(
      parser.parseBountyPage(bountyPage([card]))[0]?.donations[0]?.reason,
    ).toBe('Olaf need a good stomping!');
  });

  it('leaves out a reason that is empty once its quotes are stripped', () => {
    const card = ACTIVE_CARD.replace(
      '&quot;Olaf need a good stomping!&quot;',
      '&quot;&quot;',
    );

    expect(parser.parseBountyPage(bountyPage([card]))[0]?.donations[0]).toEqual(
      {
        amount: 70000,
        teamCode: 'dri',
      },
    );
  });

  it('returns no cards for a page without any', () => {
    expect(parser.parseBountyPage(bountyPage([]))).toEqual([]);
  });

  it('throws when a card anchor is not followed by its table', () => {
    expect(() =>
      parser.parseBountyPage(bountyPage(['<a name="9"></a><p>gone</p>'])),
    ).toThrow(/not followed by its card table/v);
  });

  it('throws when a card has no player link', () => {
    const card = ACTIVE_CARD.replace(
      'default.asp?p=pl&pid=4482',
      'default.asp?p=xx',
    );

    expect(() => parser.parseBountyPage(bountyPage([card]))).toThrow(
      /has no player link/v,
    );
  });

  it('throws when a card has no readable total', () => {
    const card = ACTIVE_CARD.replace(
      /<b>70<img[^>]*>000<\/b>/v,
      '<b>seventy</b>',
    );

    expect(() => parser.parseBountyPage(bountyPage([card]))).toThrow(
      /player 4482 has no readable total/v,
    );
  });

  it('throws when a card has no donations table', () => {
    const card = ACTIVE_CARD.replace('Recorded donations:', 'Something else:');

    expect(() => parser.parseBountyPage(bountyPage([card]))).toThrow(
      /player 4482 has no donations table/v,
    );
  });

  it('throws when a donation row names no paying team', () => {
    const card = ACTIVE_CARD.replace(
      "<a href='default.asp?p=tm&t=dri'>Drive-by&nbsp;Kings</a>",
      'Drive-by Kings',
    );

    expect(() => parser.parseBountyPage(bountyPage([card]))).toThrow(
      /donation row on the bounty card for player 4482/v,
    );
  });

  it('throws when a donation row has no amount', () => {
    const card = ACTIVE_CARD.replace(/70<img[^>]*>000 from /v, 'from ');

    expect(() => parser.parseBountyPage(bountyPage([card]))).toThrow(
      /donation row on the bounty card for player 4482/v,
    );
  });

  it('throws when a card on the paid page does not say where it was claimed', () => {
    expect(() =>
      parser.parseBountyPage(bountyPage([ACTIVE_CARD], true)),
    ).toThrow(/paid bounty card for player 4482 does not say/v);
  });

  it('throws when a paid card names no match', () => {
    const card = PAID_CARD.replace(
      "<a href='default.asp?p=m&m=1034'>",
      "<a href='default.asp?p=xx'>",
    );

    expect(() => parser.parseBountyPage(bountyPage([card], true))).toThrow(
      /player 27 names no match or no collecting team/v,
    );
  });

  it('throws when a paid card names no collecting team', () => {
    const card = PAID_CARD.replace(
      "<a href='default.asp?p=tm&t=fro'>",
      "<a href='default.asp?p=xx'>",
    );

    expect(() => parser.parseBountyPage(bountyPage([card], true))).toThrow(
      /player 27 names no match or no collecting team/v,
    );
  });
});

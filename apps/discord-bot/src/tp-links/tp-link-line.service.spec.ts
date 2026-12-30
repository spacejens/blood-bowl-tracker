import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpLinkLineService } from './tp-link-line.service';

describe('TpLinkLineService', () => {
  let line: TpLinkLineService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpLinkLineService],
    }).compile();
    line = moduleRef.get(TpLinkLineService);
  });

  describe('single', () => {
    it('writes one link for one url', () => {
      expect(line.single(['https://tp.example/x'])).toBe(
        '[Show in TP](https://tp.example/x)',
      );
    });

    it('writes no link without urls', () => {
      expect(line.single(undefined)).toBeUndefined();
    });

    it('writes no link for an empty list', () => {
      expect(line.single([])).toBeUndefined();
    });

    it('writes one lettered link per url, in the given order', () => {
      expect(
        line.single(['https://tp.example/a', 'https://tp.example/b']),
      ).toBe(
        'Show in TP: [Roster A](https://tp.example/a) · [Roster B](https://tp.example/b)',
      );
    });

    it.each([
      [2, 'C'],
      [25, 'Z'],
      [26, 'AA'],
      [27, 'AB'],
      [51, 'AZ'],
      [52, 'BA'],
      [701, 'ZZ'],
      [702, 'AAA'],
    ])('letters url %i as %s', (index, letters) => {
      const urls = Array.from({ length: index + 1 }, (_, i) => `u${i}`);

      expect(line.single(urls)).toMatch(
        new RegExp(` · \\[Roster ${letters}\\]\\(u${index}\\)$`, 'v'),
      );
    });
  });

  describe('rosterAndMatch', () => {
    it('labels the roster and the match', () => {
      expect(line.rosterAndMatch({ rosterUrls: ['r'], matchUrl: 'm' })).toBe(
        'Show in TP: [Roster](r) · [Match](m)',
      );
    });

    it('labels a roster on its own', () => {
      expect(
        line.rosterAndMatch({ rosterUrls: ['r'], matchUrl: undefined }),
      ).toBe('Show in TP: [Roster](r)');
    });

    it('labels a match on its own', () => {
      expect(line.rosterAndMatch({ rosterUrls: [], matchUrl: 'm' })).toBe(
        'Show in TP: [Match](m)',
      );
    });

    it('letters several rosters, in the given order', () => {
      expect(
        line.rosterAndMatch({ rosterUrls: ['r1', 'r2'], matchUrl: 'm' }),
      ).toBe('Show in TP: [Roster A](r1) · [Roster B](r2) · [Match](m)');
    });

    it('writes no line without links', () => {
      expect(
        line.rosterAndMatch({ rosterUrls: [], matchUrl: undefined }),
      ).toBeUndefined();
    });
  });

  describe('rosterInTp', () => {
    it('writes one link for one roster', () => {
      expect(line.rosterInTp(['r'])).toBe('[Roster in TP](r)');
    });

    it('letters several rosters, in the given order', () => {
      expect(line.rosterInTp(['r1', 'r2'])).toBe(
        '[Roster A in TP](r1) · [Roster B in TP](r2)',
      );
    });

    it('writes nothing without rosters', () => {
      expect(line.rosterInTp([])).toBeUndefined();
    });
  });

  describe('matchInTp', () => {
    it('writes a link', () => {
      expect(line.matchInTp('m')).toBe('[Match in TP](m)');
    });

    it('writes nothing without a match page', () => {
      expect(line.matchInTp(undefined)).toBeUndefined();
    });
  });

  describe('perEra', () => {
    it('writes one labelled link per era, in the given order', () => {
      expect(
        line.perEra([
          { label: 'BB2020', urls: ['https://tp.example/b'] },
          { label: 'BB2016', urls: ['https://tp.example/a'] },
        ]),
      ).toBe(
        'Show in TP: [BB2020](https://tp.example/b) · [BB2016](https://tp.example/a)',
      );
    });

    it('letters each link of an era with several urls', () => {
      expect(
        line.perEra([
          { label: 'BB2020', urls: ['https://tp.example/c'] },
          {
            label: 'Third era',
            urls: ['https://tp.example/a', 'https://tp.example/b'],
          },
        ]),
      ).toBe(
        'Show in TP: [BB2020](https://tp.example/c) · [Third era (A)](https://tp.example/a) · [Third era (B)](https://tp.example/b)',
      );
    });

    it('escapes brackets in a label', () => {
      expect(line.perEra([{ label: 'Era [old]', urls: ['u'] }])).toBe(
        'Show in TP: [Era \\[old\\]](u)',
      );
    });

    it('escapes brackets in a lettered label', () => {
      expect(line.perEra([{ label: 'Era [old]', urls: ['u', 'v'] }])).toBe(
        'Show in TP: [Era \\[old\\] (A)](u) · [Era \\[old\\] (B)](v)',
      );
    });

    it('leaves out an era with no urls', () => {
      expect(
        line.perEra([
          { label: 'BB2020', urls: [] },
          { label: 'BB2016', urls: ['u'] },
        ]),
      ).toBe('Show in TP: [BB2016](u)');
    });

    it("continues an era's letters past Z", () => {
      const urls = Array.from({ length: 28 }, (_, index) => `u${index}`);
      expect(line.perEra([{ label: 'Era', urls }])).toMatch(
        / · \[Era \(AA\)\]\(u26\) · \[Era \(AB\)\]\(u27\)$/v,
      );
    });

    it('writes no line without links', () => {
      expect(line.perEra([])).toBeUndefined();
    });

    it('writes no line when no era has a url', () => {
      expect(line.perEra([{ label: 'BB2020', urls: [] }])).toBeUndefined();
    });
  });

  it('appends the line when it fits exactly', () => {
    expect(line.appendIfFits('abc', 'de', 6)).toBe('abc\nde');
  });

  it('leaves the text alone when the line would overflow by one', () => {
    expect(line.appendIfFits('abc', 'de', 5)).toBe('abc');
  });

  it('leaves the text alone without a line', () => {
    expect(line.appendIfFits('abc', undefined, 100)).toBe('abc');
  });

  it('appends a paragraph after a blank line when it fits exactly', () => {
    expect(line.appendParagraphIfFits('abc', 'de', 7)).toBe('abc\n\nde');
  });

  it('leaves the text alone when the paragraph would overflow by one', () => {
    expect(line.appendParagraphIfFits('abc', 'de', 6)).toBe('abc');
  });

  it('leaves the text alone without a paragraph', () => {
    expect(line.appendParagraphIfFits('abc', undefined, 100)).toBe('abc');
  });
});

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

  it('writes a single link', () => {
    expect(line.single('https://tp.example/x')).toBe(
      '[Show in TP](https://tp.example/x)',
    );
  });

  it('writes no single link without a url', () => {
    expect(line.single(undefined)).toBeUndefined();
  });

  it('writes one labelled link per era, in the given order', () => {
    expect(
      line.perEra([
        { label: 'BB2020', url: 'https://tp.example/b' },
        { label: 'BB2016', url: 'https://tp.example/a' },
      ]),
    ).toBe(
      'Show in TP: [BB2020](https://tp.example/b) · [BB2016](https://tp.example/a)',
    );
  });

  it('escapes brackets in a label', () => {
    expect(line.perEra([{ label: 'Era [old]', url: 'u' }])).toBe(
      'Show in TP: [Era \\[old\\]](u)',
    );
  });

  it('writes no per-era line without links', () => {
    expect(line.perEra([])).toBeUndefined();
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

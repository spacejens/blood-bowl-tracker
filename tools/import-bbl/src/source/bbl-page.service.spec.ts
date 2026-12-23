import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BblPageService } from './bbl-page.service';

describe('BblPageService', () => {
  let service: BblPageService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BblPageService],
    }).compile();
    service = moduleRef.get(BblPageService);
  });

  it('parses a team page filename into type and params', () => {
    expect(service.parseFilename('default.asp?p=tm&t=knu')).toEqual({
      type: 'tm',
      params: { t: 'knu' },
    });
  });

  it('parses a filename with multiple params', () => {
    expect(service.parseFilename('default.asp?p=mp&act=inj&pid=1489')).toEqual({
      type: 'mp',
      params: { act: 'inj', pid: '1489' },
    });
  });

  it('returns undefined when the file is not a BBL page', () => {
    expect(service.parseFilename('index.html')).toBeUndefined();
    expect(
      service.parseFilename('wget-output-20230802105338-1.log'),
    ).toBeUndefined();
  });

  it('returns undefined when there is no p= param', () => {
    expect(service.parseFilename('default.asp?foo=bar')).toBeUndefined();
  });

  it('returns undefined for filenames without a query string', () => {
    expect(service.parseFilename('default.asp')).toBeUndefined();
  });

  it('returns undefined for filenames with a similar but inexact prefix', () => {
    expect(service.parseFilename('default.aspx?p=tm')).toBeUndefined();
  });

  it('returns undefined for a filename with a different prefix of the same length even when a p= param follows', () => {
    expect(service.parseFilename('wrongprefix_p=tm&t=knu')).toBeUndefined();
  });

  it('skips query segments that have no = sign', () => {
    expect(service.parseFilename('default.asp?p=tm&broken&t=knu')).toEqual({
      type: 'tm',
      params: { t: 'knu' },
    });
  });

  it('normalizes param values to NFC (some filesystems, e.g. macOS APFS, return NFD-decomposed filenames while page content decodes to NFC)', () => {
    // "a" (U+0061) + COMBINING RING ABOVE (U+030A) -- the decomposed form
    const nfdA = 'å';
    // LATIN SMALL LETTER A WITH RING ABOVE (U+00E5) -- the precomposed form
    const nfcA = 'å';
    expect(nfdA).not.toBe(nfcA);
    expect(nfdA.normalize('NFC')).toBe(nfcA);

    const parsed = service.parseFilename(`default.asp?p=tm&t=g${nfdA}s`);
    expect(parsed?.params.t).toBe(`g${nfcA}s`);
  });
});

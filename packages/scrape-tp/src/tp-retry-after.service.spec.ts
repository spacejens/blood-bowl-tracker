import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpRetryAfterService } from './tp-retry-after.service';

const NOW = Date.parse('2026-09-29T12:00:00.000Z');
const MINUTE = 60_000;

describe('TpRetryAfterService', () => {
  let service: TpRetryAfterService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpRetryAfterService],
    }).compile();
    service = moduleRef.get(TpRetryAfterService);
  });

  it('reads delta-seconds', () => {
    expect(service.pauseMs('120', NOW)).toBe(120_000);
  });

  it('ignores surrounding whitespace', () => {
    expect(service.pauseMs(' 90 ', NOW)).toBe(90_000);
  });

  it('reads an HTTP date as the time left until it', () => {
    expect(service.pauseMs('Tue, 29 Sep 2026 12:03:00 GMT', NOW)).toBe(
      3 * MINUTE,
    );
  });

  it('caps delta-seconds at 30 minutes', () => {
    expect(service.pauseMs('7200', NOW)).toBe(30 * MINUTE);
  });

  it('caps an HTTP date at 30 minutes', () => {
    expect(service.pauseMs('Tue, 29 Sep 2026 14:00:00 GMT', NOW)).toBe(
      30 * MINUTE,
    );
  });

  it('gives no pause when the header is absent', () => {
    expect(service.pauseMs(null, NOW)).toBeUndefined();
  });

  it('gives no pause for a value that is neither seconds nor a date', () => {
    expect(service.pauseMs('soon', NOW)).toBeUndefined();
  });

  it('gives no pause for zero seconds', () => {
    expect(service.pauseMs('0', NOW)).toBeUndefined();
  });

  it('gives no pause for a date that is not in the future', () => {
    expect(
      service.pauseMs('Tue, 29 Sep 2026 12:00:00 GMT', NOW),
    ).toBeUndefined();
  });

  it('gives no pause for fractional seconds: not a date either', () => {
    expect(service.pauseMs('1.5', NOW)).toBeUndefined();
  });

  it('gives no pause for negative seconds', () => {
    expect(service.pauseMs('-1', NOW)).toBeUndefined();
  });

  it('gives no pause for an empty header', () => {
    expect(service.pauseMs('', NOW)).toBeUndefined();
  });

  it.each([
    ['negative seconds that would parse as a far-off year', '-3600'],
    ['fractional seconds that would parse as a far-off year', '9999.5'],
    ['a date not in the IMF-fixdate form', '12/31/2999'],
    [
      'an IMF-fixdate with a zone other than GMT',
      'Tue, 29 Sep 2026 14:00:00 UTC',
    ],
    ['an obsolete RFC 850 date', 'Tuesday, 29-Sep-26 14:00:00 GMT'],
    ['an IMF-fixdate with trailing text', 'Tue, 29 Sep 2026 14:00:00 GMT x'],
  ])('gives no pause for %s', (_label, header) => {
    expect(service.pauseMs(header, NOW)).toBeUndefined();
  });

  it('gives no pause for a blank header', () => {
    expect(service.pauseMs(' \t ', NOW)).toBeUndefined();
  });

  it('reads a valid IMF-fixdate, minutes ahead', () => {
    expect(service.pauseMs('Tue, 29 Sep 2026 12:10:00 GMT', NOW)).toBe(
      10 * MINUTE,
    );
  });

  it('gives no pause for a whitespace-only header', () => {
    expect(service.pauseMs('   ', NOW)).toBeUndefined();
  });
});

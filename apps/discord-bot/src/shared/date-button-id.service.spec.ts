import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DateButtonIdService } from './date-button-id.service';
import { MonthDayService } from './month-day.service';

describe('DateButtonIdService', () => {
  let service: DateButtonIdService;
  let monthDay: MockProxy<MonthDayService>;

  const LEAP_DAY = { month: 2, day: 29 };

  beforeEach(async () => {
    monthDay = mock<MonthDayService>();
    monthDay.parse.mockReturnValue(LEAP_DAY);

    const moduleRef = await Test.createTestingModule({
      providers: [
        DateButtonIdService,
        { provide: MonthDayService, useValue: monthDay },
      ],
    }).compile();
    service = moduleRef.get(DateButtonIdService);
  });

  it('encodes an unscoped date as a zero-padded MM-DD', () => {
    expect(service.encode(LEAP_DAY, {})).toBe('02-29');
    expect(service.encode({ month: 12, day: 3 }, {})).toBe('12-03');
  });

  it('encodes a league scope', () => {
    expect(service.encode(LEAP_DAY, { leagueId: 5 })).toBe('02-29:league:5');
  });

  it('encodes an era scope', () => {
    expect(service.encode(LEAP_DAY, { eraId: 12 })).toBe('02-29:era:12');
  });

  it('encodes a competition scope', () => {
    expect(service.encode(LEAP_DAY, { competitionId: 7 })).toBe(
      '02-29:competition:7',
    );
  });

  it('encodes a match-category scope', () => {
    expect(service.encode(LEAP_DAY, { category: 'normal' })).toBe(
      '02-29:matchCategory:normal',
    );
  });

  it('encodes an explicit all-leagues scope', () => {
    expect(service.encode(LEAP_DAY, { allLeagues: true })).toBe('02-29:all');
  });

  it('round-trips an explicit all-leagues scope', () => {
    expect(
      service.decode(service.encode(LEAP_DAY, { allLeagues: true })),
    ).toEqual({
      monthDay: LEAP_DAY,
      scopeToken: { kind: 'all' },
    });
  });

  it('returns undefined for a two-segment id that is not the all-leagues token', () => {
    expect(service.decode('02-29:everything')).toBeUndefined();
  });

  it('decodes an unscoped id, delegating the date to MonthDayService', () => {
    expect(service.decode('02-29')).toEqual({
      monthDay: LEAP_DAY,
      scopeToken: undefined,
    });
    expect(monthDay.parse).toHaveBeenCalledWith('02-29');
  });

  it('round-trips a league scope', () => {
    expect(service.decode(service.encode(LEAP_DAY, { leagueId: 5 }))).toEqual({
      monthDay: LEAP_DAY,
      scopeToken: { kind: 'league', id: 5 },
    });
  });

  it('round-trips an era scope', () => {
    expect(service.decode(service.encode(LEAP_DAY, { eraId: 12 }))).toEqual({
      monthDay: LEAP_DAY,
      scopeToken: { kind: 'era', id: 12 },
    });
  });

  it('round-trips a competition scope', () => {
    expect(
      service.decode(service.encode(LEAP_DAY, { competitionId: 7 })),
    ).toEqual({
      monthDay: LEAP_DAY,
      scopeToken: { kind: 'competition', id: 7 },
    });
  });

  it('round-trips a match-category scope', () => {
    expect(
      service.decode(service.encode(LEAP_DAY, { category: 'season_final' })),
    ).toEqual({
      monthDay: LEAP_DAY,
      scopeToken: { kind: 'matchCategory', value: 'season_final' },
    });
  });

  it('encodes only the first scope field when several are somehow set', () => {
    expect(service.encode(LEAP_DAY, { leagueId: 5, eraId: 12 })).toBe(
      '02-29:league:5',
    );
  });

  it('returns undefined when the date part is not a real calendar date', () => {
    monthDay.parse.mockReturnValue(undefined);
    expect(service.decode('02-30')).toBeUndefined();
  });

  it('returns undefined for an unknown scope kind', () => {
    expect(service.decode('02-29:coach:5')).toBeUndefined();
  });

  it('returns undefined for a non-numeric entity id', () => {
    expect(service.decode('02-29:league:abc')).toBeUndefined();
  });

  it('returns undefined for entity ids that Number() would coerce but encode never produces', () => {
    expect(service.decode('02-29:league:')).toBeUndefined();
    expect(service.decode('02-29:league:-5')).toBeUndefined();
    expect(service.decode('02-29:league: 5')).toBeUndefined();
    expect(service.decode('02-29:league:5.0')).toBeUndefined();
    expect(service.decode('02-29:league:0x5')).toBeUndefined();
  });

  it('returns undefined for a match category that is not a real one', () => {
    expect(service.decode('02-29:matchCategory:brawl')).toBeUndefined();
  });

  it('returns undefined when the id has the wrong number of segments', () => {
    expect(service.decode('02-29:league')).toBeUndefined();
    expect(service.decode('02-29:league:5:extra')).toBeUndefined();
  });

  it('returns undefined for an all-leagues token with a trailing segment', () => {
    expect(service.decode('02-29:all:extra')).toBeUndefined();
    expect(service.decode('02-29:all:5')).toBeUndefined();
  });
});

import type { Db } from '@blood-bowl-tracker/db';
import { DB, isPlayed, matches, sql } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  FACT_SCOPE_ALL_TIME,
  MatchScopeFilterService,
} from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { CalendarDates } from '../shared/calendar-dates.service';
import { CalendarDatesService } from '../shared/calendar-dates.service';
import { DateToplistService } from './date-toplist.service';

describe('DateToplistService', () => {
  // A scope narrow enough that most of the calendar has no matches at all, so
  // these rows check that zero-count dates — Feb 29 among them — are still
  // included in the result.
  const rows = [
    { month: 1, day: 1, count: 0 },
    { month: 2, day: 29, count: 0 },
    { month: 6, day: 1, count: 9 },
  ];

  // Stands in for the subquery CalendarDatesService returns; real `sql`
  // fragments so `sqlText` can prove the outer query references them.
  const calendar = {
    month: sql`"calendar_dates"."month"`,
    day: sql`"calendar_dates"."day"`,
  } as unknown as CalendarDates;

  let service: DateToplistService;
  let db: Db;
  let chains: QueryChain[];
  let calendarDates: MockProxy<CalendarDatesService>;

  beforeEach(async () => {
    // chains[0] is the date_counts subquery; chains[1] is the outer ranking
    // query, and only it resolves to rows.
    ({ db, chains } = mockDb([], rows));
    calendarDates = mock<CalendarDatesService>();
    calendarDates.allDates.mockReturnValue(calendar);
    const moduleRef = await Test.createTestingModule({
      providers: [
        DateToplistService,
        MatchScopeFilterService,
        { provide: CalendarDatesService, useValue: calendarDates },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(DateToplistService);
  });

  it('returns the rows the query produces, descending', async () => {
    await expect(
      service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21),
    ).resolves.toEqual(rows);
  });

  it('returns the rows the query produces, ascending', async () => {
    await expect(
      service.getMatchCountsByDateAscending(FACT_SCOPE_ALL_TIME, 21),
    ).resolves.toEqual(rows);
  });

  it('ranks the full calendar, so dates with no matches are candidates too', async () => {
    await service.getMatchCountsByDateAscending(FACT_SCOPE_ALL_TIME, 21);
    expect(calendarDates.allDates).toHaveBeenCalledTimes(1);
    expect(firstCallArg(defined(chains[1]).from)).toBe(calendar);
  });

  it('left joins the match counts on month and day, so zero-match dates survive', async () => {
    await service.getMatchCountsByDateAscending(FACT_SCOPE_ALL_TIME, 21);
    const query = defined(chains[1]);
    expect(query.leftJoin).toHaveBeenCalledTimes(1);
    const condition = sqlText(firstCallArg(query.leftJoin, 0, 1));
    expect(condition).toContain('"calendar_dates"."month"');
    expect(condition).toContain('"calendar_dates"."day"');
  });

  it('reports a missing match count as zero', async () => {
    await service.getMatchCountsByDateAscending(FACT_SCOPE_ALL_TIME, 21);
    const fields = firstCallArg(db.select, 1) as { count: unknown };
    expect(sqlText(fields.count)).toContain('coalesce');
  });

  it('counts distinct matches, so the match-teams join cannot double-count', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    const fields = firstCallArg(db.select) as { count: unknown };
    expect(sqlText(fields.count)).toContain('distinct');
  });

  it('extracts the month and day in UTC, matching the on-this-date filter', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    const fields = firstCallArg(db.select) as { month: unknown; day: unknown };
    expect(sqlText(fields.month)).toContain('extract(month from');
    expect(sqlText(fields.month)).toContain("at time zone 'UTC'");
    expect(sqlText(fields.day)).toContain('extract(day from');
    expect(sqlText(fields.day)).toContain("at time zone 'UTC'");
  });

  it('joins matches through match teams, team eras and eras so the scope filter can apply', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    const query = defined(chains[0]);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 0, 1))).toEqual([
      'match_teams.match_id',
      'matches.id',
    ]);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 1, 1))).toEqual([
      'team_eras.id',
      'match_teams.team_era_id',
    ]);
    expect(extractJoinColumns(firstCallArg(query.innerJoin, 2, 1))).toEqual([
      'eras.id',
      'team_eras.era_id',
    ]);
  });

  it('counts only played matches', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    expect(
      containsCondition(
        firstCallArg(defined(chains[0]).where),
        isPlayed(matches),
      ),
    ).toBe(true);
  });

  it('groups the match counts by the extracted month and day', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    const query = defined(chains[0]);
    expect(query.groupBy).toHaveBeenCalledTimes(1);
    const groupBy = defined(query.groupBy.mock.calls[0]);
    expect(sqlText(groupBy[0])).toContain('extract(month from');
    expect(sqlText(groupBy[1])).toContain('extract(day from');
  });

  it('orders the descending toplist by count descending, then chronologically for stable ties', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    const orderBy = defined(chains[1]?.orderBy.mock.calls[0]);
    expect(sqlText(orderBy[0])).toContain('coalesce');
    expect(sqlText(orderBy[0])).toContain(' desc');
    expect(sqlText(orderBy[1])).toContain('"calendar_dates"."month"');
    expect(sqlText(orderBy[2])).toContain('"calendar_dates"."day"');
  });

  it('orders the ascending toplist by count ascending, then chronologically for stable ties', async () => {
    await service.getMatchCountsByDateAscending(FACT_SCOPE_ALL_TIME, 21);
    const orderBy = defined(chains[1]?.orderBy.mock.calls[0]);
    expect(sqlText(orderBy[0])).toContain(' asc');
    expect(sqlText(orderBy[0])).not.toContain(' desc');
    expect(sqlText(orderBy[1])).toContain('"calendar_dates"."month"');
    expect(sqlText(orderBy[2])).toContain('"calendar_dates"."day"');
  });

  it('applies the caller limit to the ranked calendar, not to the match counts', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    expect(chains[1]?.limit).toHaveBeenCalledWith(21);
    expect(defined(chains[0]).limit).not.toHaveBeenCalled();
  });

  it('applies no scope filter when the scope is all-time', async () => {
    await service.getMatchCountsByDateDescending(FACT_SCOPE_ALL_TIME, 21);
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
    ).toEqual([]);
  });

  it.each([
    {
      scope: { leagueId: 9 },
      method: 'getMatchCountsByDateDescending',
      value: 9,
    },
    {
      scope: { eraId: 20 },
      method: 'getMatchCountsByDateDescending',
      value: 20,
    },
    {
      scope: { competitionId: 7 },
      method: 'getMatchCountsByDateAscending',
      value: 7,
    },
    {
      scope: { category: 'cup_final' },
      method: 'getMatchCountsByDateAscending',
      value: 'cup_final',
    },
  ] as const)(
    'filters by $scope through the shared scope filter',
    async ({ scope, method, value }) => {
      await service[method](scope, 21);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toContain(value);
    },
  );
});

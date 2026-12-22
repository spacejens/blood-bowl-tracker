import {
  DB,
  isUpcoming,
  matches,
  sql,
  UTC_TODAY,
} from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { OnThisDateScheduledMatchesService } from './on-this-date-scheduled-matches.service';

describe('OnThisDateScheduledMatchesService', () => {
  let service: OnThisDateScheduledMatchesService;

  const EARLY = new Date('2027-01-05T17:00:00Z');
  const LATE = new Date('2027-01-05T19:00:00Z');

  async function build(rows: unknown[]): Promise<QueryChain[]> {
    const { db, chains } = mockDb(rows);
    const moduleRef = await Test.createTestingModule({
      providers: [
        OnThisDateScheduledMatchesService,
        MatchScopeFilterService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(OnThisDateScheduledMatchesService);
    return chains;
  }

  it('groups the team rows into one entry per match, keeping the row order', async () => {
    await build([
      {
        matchId: 9,
        scheduledAt: EARLY,
        competitionName: 'Season 1',
        teamId: 1,
        teamName: 'Reikland Reavers',
      },
      {
        matchId: 9,
        scheduledAt: EARLY,
        competitionName: 'Season 1',
        teamId: 2,
        teamName: 'Gouged Eye',
      },
      {
        matchId: 4,
        scheduledAt: LATE,
        competitionName: 'Cup 1',
        teamId: 3,
        teamName: 'Champions of Death',
      },
    ]);

    await expect(
      service.listScheduledMatches({ month: 1, day: 5, scope: {} }),
    ).resolves.toEqual([
      {
        matchId: 9,
        scheduledAt: EARLY,
        competitionName: 'Season 1',
        teams: [
          { teamId: 1, teamName: 'Reikland Reavers' },
          { teamId: 2, teamName: 'Gouged Eye' },
        ],
      },
      {
        matchId: 4,
        scheduledAt: LATE,
        competitionName: 'Cup 1',
        teams: [{ teamId: 3, teamName: 'Champions of Death' }],
      },
    ]);
  });

  it('returns nothing when no match is scheduled', async () => {
    await build([]);
    await expect(
      service.listScheduledMatches({ month: 1, day: 5, scope: {} }),
    ).resolves.toEqual([]);
  });

  it('reads only upcoming matches scheduled today or later', async () => {
    const chains = await build([]);
    await service.listScheduledMatches({ month: 1, day: 5, scope: {} });
    const where = firstCallArg(chains[0].where);
    expect(containsCondition(where, isUpcoming(matches))).toBe(true);
    expect(
      containsCondition(
        where,
        sql`(${matches.scheduledAt} at time zone 'UTC')::date >= ${UTC_TODAY}`,
      ),
    ).toBe(true);
  });

  it('filters by the scope, the month and the day', async () => {
    const chains = await build([]);
    await service.listScheduledMatches({
      month: 2,
      day: 29,
      scope: { leagueId: 9 },
    });
    expect(extractAllFilterValues(firstCallArg(chains[0].where))).toEqual([
      9, 2, 29,
    ]);
  });
});

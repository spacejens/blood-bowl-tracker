import type { OnThisDateScheduledMatch } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { ScheduledMatchesSectionService } from './scheduled-matches-section.service';

function match(
  overrides: Partial<OnThisDateScheduledMatch> = {},
): OnThisDateScheduledMatch {
  return {
    matchId: 1,
    scheduledAt: new Date('2027-01-05T19:00:00Z'),
    competitionName: 'Season 12',
    teams: [
      {
        teamId: 20,
        teamName: 'Reikland Reavers',
        raceName: 'Human',
        coachName: 'Jens',
      },
      {
        teamId: 21,
        teamName: 'Gouged Eye',
        raceName: 'Orc',
        coachName: 'Bob',
      },
    ],
    ...overrides,
  };
}

describe('ScheduledMatchesSectionService', () => {
  let service: ScheduledMatchesSectionService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ScheduledMatchesSectionService, NumberFormatterService],
    }).compile();
    service = moduleRef.get(ScheduledMatchesSectionService);
  });

  it('renders nothing without matches', () => {
    expect(service.build({ matches: [], showCompetition: true })).toEqual({
      lines: [],
      entries: [],
    });
  });

  it('renders the heading and one row per match', () => {
    const { lines } = service.build({
      matches: [
        match(),
        match({
          matchId: 2,
          scheduledAt: new Date('2027-01-05T19:00:01.900Z'),
          competitionName: 'Cup 3',
        }),
      ],
      showCompetition: true,
    });
    expect(lines).toEqual([
      'Scheduled matches:',
      '<t:1799175600:f> — Reikland Reavers (Human, Jens) vs Gouged Eye (Orc, Bob) (Season 12)',
      '<t:1799175601:f> — Reikland Reavers (Human, Jens) vs Gouged Eye (Orc, Bob) (Cup 3)',
    ]);
  });

  it('leaves the competition name out when asked to', () => {
    const { lines } = service.build({
      matches: [match()],
      showCompetition: false,
    });
    expect(lines[1]).toBe(
      '<t:1799175600:f> — Reikland Reavers (Human, Jens) vs Gouged Eye (Orc, Bob)',
    );
  });

  it('names every team of a match with more than two', () => {
    const { lines } = service.build({
      matches: [
        match({
          teams: [
            { teamId: 1, teamName: 'A', raceName: 'Orc', coachName: 'Bob' },
            { teamId: 2, teamName: 'B', raceName: 'Elf', coachName: 'Sue' },
            { teamId: 3, teamName: 'C', raceName: 'Dwarf', coachName: 'Al' },
          ],
        }),
      ],
      showCompetition: false,
    });
    expect(lines[1]).toBe(
      '<t:1799175600:f> — A (Orc, Bob) vs B (Elf, Sue) vs C (Dwarf, Al)',
    );
  });

  it('offers a team button entry for each team of each row', () => {
    const { entries } = service.build({
      matches: [match()],
      showCompetition: true,
    });
    expect(entries).toEqual([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '20',
        label: 'Reikland Reavers',
      },
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '21',
        label: 'Gouged Eye',
      },
    ]);
  });

  describe('length limit', () => {
    // 2000, minus the 80 reserved for the "not shown" note and the heading.
    const ROWS_BUDGET = 2000 - 80 - 'Scheduled matches:'.length;
    // A row without its team names, plus the newline before it.
    const ROW_OVERHEAD =
      '<t:1799175600:f> —  (Orc, Bob) vs  (Orc, Bob)'.length + 1;

    /** A match whose row costs exactly `cost` characters, newline included. */
    function matchCosting(cost: number, matchId: number) {
      const context = { raceName: 'Orc', coachName: 'Bob' };
      return match({
        matchId,
        teams: [
          { teamId: matchId * 10, teamName: 'x', ...context },
          {
            teamId: matchId * 10 + 1,
            teamName: 'y'.repeat(cost - ROW_OVERHEAD - 1),
            ...context,
          },
        ],
      });
    }

    it('shows rows that fill the limit exactly and counts the rest', () => {
      const half = ROWS_BUDGET / 2;
      const { lines, entries } = service.build({
        matches: [1, 2, 3].map((id) => matchCosting(half, id)),
        showCompetition: false,
      });
      expect(lines).toHaveLength(4);
      expect(lines[3]).toBe('…and 1 more not shown.');
      expect(lines.join('\n').length).toBeLessThanOrEqual(2000);
      expect(entries.map((entry) => entry.entityId)).toEqual([
        '10',
        '11',
        '20',
        '21',
      ]);
    });

    it('drops a row that is one character too long, and every row after it', () => {
      const half = ROWS_BUDGET / 2;
      const { lines } = service.build({
        matches: [
          matchCosting(half, 1),
          matchCosting(half + 1, 2),
          matchCosting(100, 3),
        ],
        showCompetition: false,
      });
      expect(lines).toHaveLength(3);
      expect(lines[2]).toBe('…and 2 more not shown.');
    });
  });
});

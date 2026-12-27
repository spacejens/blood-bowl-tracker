import type {
  OnThisDateKilledPlayer,
  OnThisDateScheduledMatch,
  PlayerDeepdiveCategoryCounts,
} from '@blood-bowl-tracker/game-data-queries';
import {
  OnThisDateScheduledMatchesService,
  OnThisDateService,
} from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { InteractionReplyOptions } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import { PlayerKillerInfoFormatterService } from '../../deepdive/facts/player-killer-info-formatter.service';
import { PlayerRowButtonService } from '../../deepdive/player-row-button.service';
import {
  MAX_DESCRIPTION_LENGTH,
  OVERFLOW_NOTE_BUDGET,
} from '../../description-limits';
import type { EntityComponentEntry } from '../../entity-components.service';
import {
  CALENDAR_EMOJI,
  EntityComponentsService,
} from '../../entity-components.service';
import { nullEntityComponents } from '../../entity-components-mock.test-helpers';
import {
  ON_THIS_DATE_NO_EVENTS_MESSAGE,
  ON_THIS_DATE_NO_MATCHES_MESSAGE,
  ON_THIS_DATE_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { EventCountLinesService } from '../../shared/event-count-lines.service';
import type { MonthDay } from '../../shared/month-day.service';
import { MonthDayService } from '../../shared/month-day.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import {
  MAX_LEADERBOARD_ENTRIES,
  TOPLIST_FETCH_LIMIT,
} from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';
import { OnThisDateFactsService } from './on-this-date.service';
import { ScheduledMatchesSectionService } from './scheduled-matches-section.service';

const ZERO_COUNTS: PlayerDeepdiveCategoryCounts = {
  simple: [],
  casualties: { total: 0, seriousInjuries: 0, killed: 0 },
  fouls: { total: 0, seriousInjuries: 0, killed: 0 },
};

const MONTH_DAY: MonthDay = { month: 2, day: 29 };

const SCHEDULED_MATCH: OnThisDateScheduledMatch = {
  matchId: 5,
  scheduledAt: new Date('2028-02-29T19:00:00Z'),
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
};

const SCHEDULED_ENTRY: EntityComponentEntry = {
  customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
  entityId: '20',
  label: 'Reikland Reavers',
};

function victim(
  overrides: Partial<OnThisDateKilledPlayer> = {},
): OnThisDateKilledPlayer {
  return {
    playerId: 1,
    name: 'Griff Oberwald',
    sppTotal: 120,
    positionId: 10,
    positionName: 'Blitzer',
    isStarPlayer: false,
    teamId: 20,
    teamName: 'Reikland Reavers',
    raceId: 30,
    raceName: 'Human',
    coachId: 40,
    coachName: 'Bob',
    matchDate: '2019-03-14',
    eraId: 3,
    eraName: 'Third era',
    killer: {
      kind: 'team',
      teamId: 99,
      teamName: 'Gouged Eye',
      raceId: 98,
      raceName: 'Orc',
      coachId: 97,
      coachName: 'Grimly',
      viaFoul: false,
    },
    ...overrides,
  };
}

type RankedVictimRow = OnThisDateKilledPlayer & { count: number; rank: number };

/** A victim as the ranking hands it back: with its count and its given rank. */
function rankedVictim(
  rank: number,
  overrides: Partial<OnThisDateKilledPlayer> = {},
): RankedVictimRow {
  const row = victim(overrides);
  return { ...row, count: row.sppTotal, rank };
}

/**
 * Cans the three lookups behind the "Famous deaths" section with the same
 * rows: the victims fetched, the ranking of them, and their killers.
 */
function stubFamousDeaths(
  rows: RankedVictimRow[],
  ties: { truncatedCount?: number; tieGroupOpenEnded?: boolean } = {},
): void {
  onThisDate.getTopKilledPlayers.mockResolvedValue(rows);
  leaderboard.topRanksWithTies.mockReturnValue({
    rows,
    truncatedCount: ties.truncatedCount ?? 0,
    tieGroupOpenEnded: ties.tieGroupOpenEnded ?? false,
  });
  onThisDate.getKillersForVictims.mockResolvedValue(rows);
}

let onThisDate: MockProxy<OnThisDateService>;
let databaseTimeout: MockProxy<DatabaseTimeoutService>;
let entityComponents: MockProxy<EntityComponentsService>;
let leaderboard: MockProxy<LeaderboardService>;
let eventCountLines: MockProxy<EventCountLinesService>;
let monthDay: MockProxy<MonthDayService>;
let killerInfo: MockProxy<PlayerKillerInfoFormatterService>;
let playerRowButton: MockProxy<PlayerRowButtonService>;
let scheduledMatches: MockProxy<OnThisDateScheduledMatchesService>;
let scheduledSection: MockProxy<ScheduledMatchesSectionService>;
let service: OnThisDateFactsService;

beforeEach(async () => {
  onThisDate = mock<OnThisDateService>();
  databaseTimeout = mockDatabaseTimeout();
  entityComponents = nullEntityComponents();
  leaderboard = mock<LeaderboardService>();
  eventCountLines = mock<EventCountLinesService>();
  monthDay = mock<MonthDayService>();
  killerInfo = mock<PlayerKillerInfoFormatterService>();
  playerRowButton = mock<PlayerRowButtonService>();
  scheduledMatches = mock<OnThisDateScheduledMatchesService>();
  scheduledSection = mock<ScheduledMatchesSectionService>();
  scheduledMatches.listScheduledMatches.mockResolvedValue([]);
  scheduledSection.build.mockReturnValue({ lines: [], entries: [] });

  onThisDate.countMatchesPlayed.mockResolvedValue(3);
  onThisDate.getEventCounts.mockResolvedValue(ZERO_COUNTS);
  onThisDate.getTopKilledPlayers.mockResolvedValue([]);
  onThisDate.getKillersForVictims.mockResolvedValue([]);
  monthDay.format.mockReturnValue('February 29');
  monthDay.today.mockReturnValue(MONTH_DAY);
  eventCountLines.build.mockReturnValue(['Touchdowns scored: 4']);
  killerInfo.describe.mockReturnValue(
    'An unidentified player from Gouged Eye (Orc, Grimly)',
  );
  killerInfo.buildEntries.mockReturnValue([]);
  playerRowButton.buildPlayerRowButton.mockReturnValue({
    customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
    entityId: '1',
    label: 'Griff Oberwald',
  });
  leaderboard.topRanksWithTies.mockReturnValue({
    rows: [],
    truncatedCount: 0,
    tieGroupOpenEnded: false,
  });

  const moduleRef = await Test.createTestingModule({
    providers: [
      OnThisDateFactsService,
      NumberFormatterService,
      { provide: OnThisDateService, useValue: onThisDate },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      { provide: LeaderboardService, useValue: leaderboard },
      { provide: EventCountLinesService, useValue: eventCountLines },
      { provide: MonthDayService, useValue: monthDay },
      {
        provide: PlayerKillerInfoFormatterService,
        useValue: killerInfo,
      },
      { provide: PlayerRowButtonService, useValue: playerRowButton },
      {
        provide: OnThisDateScheduledMatchesService,
        useValue: scheduledMatches,
      },
      { provide: ScheduledMatchesSectionService, useValue: scheduledSection },
    ],
  }).compile();
  service = moduleRef.get(OnThisDateFactsService);
});

function embed(result: string | InteractionReplyOptions): {
  title: string;
  description: string;
} {
  return (result as InteractionReplyOptions).embeds?.[0] as {
    title: string;
    description: string;
  };
}

describe('OnThisDateFactsService.resolve', () => {
  it('titles the embed with the named date', async () => {
    const result = await service.resolve({
      monthDay: MONTH_DAY,
      scope: {},
    });
    expect(embed(result).title).toContain('On this date: February 29');
    expect(monthDay.format).toHaveBeenCalledWith(MONTH_DAY);
  });

  it('titles the embed with the calendar emoji, not the player one', async () => {
    const result = await service.resolve({
      monthDay: MONTH_DAY,
      scope: {},
    });
    expect(embed(result).title).toBe(
      `${CALENDAR_EMOJI} On this date: February 29`,
    );
  });

  it('passes the same date and scope to every query', async () => {
    const scope = { eraId: 7 };
    await service.resolve({ monthDay: MONTH_DAY, scope });
    expect(onThisDate.countMatchesPlayed).toHaveBeenCalledWith({
      month: 2,
      day: 29,
      scope,
    });
    expect(onThisDate.getEventCounts).toHaveBeenCalledWith({
      month: 2,
      day: 29,
      scope,
    });
    expect(onThisDate.getTopKilledPlayers).toHaveBeenCalledWith({
      month: 2,
      day: 29,
      scope,
      limit: 21,
    });
    expect(scheduledMatches.listScheduledMatches).toHaveBeenCalledWith({
      month: 2,
      day: 29,
      scope,
    });
  });

  it('groups thousands in the match count', async () => {
    onThisDate.countMatchesPlayed.mockResolvedValue(1234);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain('Matches played: 1,234');
  });

  it('reports the match count and the counter block', async () => {
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toBe(
      ['Matches played: 3', '', 'Touchdowns scored: 4'].join('\n'),
    );
    expect(eventCountLines.build).toHaveBeenCalledWith(
      ZERO_COUNTS,
      ON_THIS_DATE_NO_EVENTS_MESSAGE,
    );
  });

  it('says nothing was ever played when the match count is zero', async () => {
    onThisDate.countMatchesPlayed.mockResolvedValue(0);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(result).toEqual({
      embeds: [
        {
          title: expect.stringContaining('On this date: February 29') as string,
          description: ON_THIS_DATE_NO_MATCHES_MESSAGE,
        },
      ],
    });
  });

  it('lists each victim with their killer', async () => {
    stubFamousDeaths([rankedVictim(1)]);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain('Famous deaths:');
    expect(embed(result).description).toContain(
      '1. Griff Oberwald (Blitzer, Reikland Reavers, Human, Bob) — 120 SPP, killed by an unidentified player from Gouged Eye (Orc, Grimly) on 2019-03-14 (Third era)',
    );
  });

  it('omits the era when the request is already scoped to one era', async () => {
    stubFamousDeaths([rankedVictim(1)]);
    const result = await service.resolve({
      monthDay: MONTH_DAY,
      scope: { eraId: 3 },
    });
    expect(embed(result).description).toContain(
      '1. Griff Oberwald (Blitzer, Reikland Reavers, Human, Bob) — 120 SPP, killed by an unidentified player from Gouged Eye (Orc, Grimly) on 2019-03-14',
    );
    expect(embed(result).description).not.toContain('Third era');
  });

  it('notes a kill inflicted by a foul', async () => {
    killerInfo.describe.mockReturnValue(
      'An opponent, in mysterious circumstances',
    );
    stubFamousDeaths([
      rankedVictim(1, { killer: { kind: 'unknown', viaFoul: true } }),
    ]);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain(
      'killed by an opponent, in mysterious circumstances (via a foul)',
    );
  });

  it('falls back to mysterious circumstances when the killer never resolved', async () => {
    killerInfo.describe.mockReturnValue(
      'An opponent, in mysterious circumstances',
    );
    stubFamousDeaths([rankedVictim(1, { killer: undefined })]);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain(
      'killed by an opponent, in mysterious circumstances',
    );
    // Routed through the shared formatter (treating an undefined killer as
    // `{ kind: 'unknown' }`) rather than a hardcoded duplicate string, so a
    // future wording change to the formatter reaches this row too.
    expect(killerInfo.describe).toHaveBeenCalledWith({
      kind: 'unknown',
      viaFoul: false,
    });
  });

  it('keeps a named killer capitalised, unlike the lower-cased fallback clauses', async () => {
    killerInfo.describe.mockReturnValue(
      'Morg n Thorg (Blitzer, Gouged Eye, Orc, Grimly)',
    );
    stubFamousDeaths([
      rankedVictim(1, {
        killer: {
          kind: 'player',
          playerId: 99,
          playerName: 'Morg n Thorg',
          positionId: 5,
          positionName: 'Blitzer',
          isStarPlayer: true,
          teamId: 99,
          teamName: 'Gouged Eye',
          raceId: 98,
          raceName: 'Orc',
          coachId: 97,
          coachName: 'Grimly',
          viaFoul: false,
        },
      }),
    ]);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain(
      'killed by Morg n Thorg (Blitzer, Gouged Eye, Orc, Grimly)',
    );
  });

  it('offers a button for the victim and for the killer', async () => {
    const killerEntry: EntityComponentEntry = {
      customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
      entityId: '99',
      label: 'Some Killer',
    };
    killerInfo.buildEntries.mockReturnValue([killerEntry]);
    stubFamousDeaths([rankedVictim(1)]);
    await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'Griff Oberwald',
      },
      killerEntry,
    ]);
  });

  it('appends the button-overflow note when the drill-down buttons exceed the cap', async () => {
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: '…and 3 more without a link.',
    });
    stubFamousDeaths([rankedVictim(1)]);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain('…and 3 more without a link.');
  });

  it('reports an exact tie remainder', async () => {
    stubFamousDeaths([rankedVictim(1)], {
      truncatedCount: 3,
      tieGroupOpenEnded: false,
    });
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain('…and 3 more tied.');
  });

  it('reports an approximate remainder when the fetch window saturated on an open tie', async () => {
    stubFamousDeaths([rankedVictim(1)], {
      truncatedCount: 0,
      tieGroupOpenEnded: true,
    });
    onThisDate.getTopKilledPlayers.mockResolvedValue(
      Array.from({ length: TOPLIST_FETCH_LIMIT }, () => victim()),
    );
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toContain('…and lots more tied.');
  });

  it('ranks over the SPP total, dropping the saturation sentinel row', async () => {
    onThisDate.getTopKilledPlayers.mockResolvedValue(
      Array.from({ length: TOPLIST_FETCH_LIMIT }, (_unused, index) =>
        victim({ playerId: index, sppTotal: 100 + index }),
      ),
    );
    await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(leaderboard.topRanksWithTies).toHaveBeenCalledTimes(1);
    const [consideredRows, topEntries] = defined(
      leaderboard.topRanksWithTies.mock.calls[0],
    );
    expect(consideredRows).toHaveLength(20);
    for (const row of consideredRows as { count: number; sppTotal: number }[]) {
      expect(row.count).toBe(row.sppTotal);
    }
    expect(topEntries).toBe(5);
  });

  it('ranks an unsaturated fetch whole, counting each row by its SPP total', async () => {
    stubFamousDeaths([rankedVictim(1)]);
    const fetched = victim();
    onThisDate.getTopKilledPlayers.mockResolvedValue([fetched]);
    await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(leaderboard.topRanksWithTies).toHaveBeenCalledWith(
      [{ ...fetched, count: fetched.sppTotal }],
      5,
      MAX_LEADERBOARD_ENTRIES,
    );
  });

  it('renders the killer resolved for the shown victim', async () => {
    const unresolved = rankedVictim(1, { killer: undefined });
    stubFamousDeaths([unresolved]);
    const killer: OnThisDateKilledPlayer['killer'] = {
      kind: 'player',
      playerId: 99,
      playerName: 'Morg n Thorg',
      positionId: 5,
      positionName: 'Blitzer',
      isStarPlayer: true,
      teamId: 99,
      teamName: 'Gouged Eye',
      raceId: 98,
      raceName: 'Orc',
      coachId: 97,
      coachName: 'Grimly',
      viaFoul: false,
    };
    onThisDate.getKillersForVictims.mockResolvedValue([
      { ...unresolved, killer },
    ]);
    killerInfo.describe.mockReturnValue('Morg n Thorg (Blitzer)');
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(killerInfo.describe).toHaveBeenCalledWith(killer);
    expect(killerInfo.buildEntries).toHaveBeenCalledWith(killer);
    expect(embed(result).description).toContain(
      'killed by Morg n Thorg (Blitzer) on 2019-03-14',
    );
  });

  it('resolves killers only for the shown rows, not the whole fetch window', async () => {
    const shown = [
      rankedVictim(1, { playerId: 19, sppTotal: 119 }),
      rankedVictim(2, { playerId: 18, sppTotal: 118 }),
    ];
    stubFamousDeaths(shown);
    onThisDate.getTopKilledPlayers.mockResolvedValue(
      Array.from({ length: TOPLIST_FETCH_LIMIT }, (_unused, index) =>
        victim({ playerId: index, sppTotal: 100 + index }),
      ),
    );
    await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(onThisDate.getKillersForVictims).toHaveBeenCalledTimes(1);
    expect(onThisDate.getKillersForVictims).toHaveBeenCalledWith(shown);
  });

  it('trims victim rows to fit the description length budget, counting the drop exactly', async () => {
    const longVictims = Array.from({ length: 30 }, (_unused, index) =>
      rankedVictim(index + 1, {
        playerId: index,
        name: `Longnamed Player Number ${index} With Extra Padding`,
        sppTotal: 200 - index,
        teamName: 'A Very Long Reikland Reavers Team Name Indeed',
        raceName: 'Human',
        coachName: 'A Coach With An Unusually Long Name',
        killer: {
          kind: 'ambiguousTeams',
          teams: [
            {
              teamId: 1,
              teamName: 'Gouged Eye Extended Long Team Name',
              raceId: 1,
              raceName: 'Orc',
              coachId: 1,
              coachName: 'Grimly The Long-Named',
            },
            {
              teamId: 2,
              teamName: 'Champions of Death With A Very Long Name',
              raceId: 2,
              raceName: 'Undead',
              coachId: 2,
              coachName: 'Mortis The Verbose',
            },
          ],
          viaFoul: false,
        },
      }),
    );
    stubFamousDeaths(longVictims);
    killerInfo.describe.mockReturnValue(
      'An unidentified player from Gouged Eye Extended Long Team Name (Orc, Grimly The Long-Named) or Champions of Death With A Very Long Name (Undead, Mortis The Verbose)',
    );

    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    const description = embed(result).description;

    expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    const shownRowCount = (description.match(/SPP, killed by/gv) ?? []).length;
    const truncationMatch = /…and (\d+) more not shown\./v.exec(description);
    expect(truncationMatch).not.toBeNull();
    const truncatedCount = Number(truncationMatch?.[1]);
    expect(shownRowCount).toBeGreaterThan(0);
    expect(shownRowCount + truncatedCount).toBe(30);
  });

  it('replies with the timeout message when the queries do not settle', async () => {
    stubDatabaseTimeoutOnce(databaseTimeout);
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(result).toBe(ON_THIS_DATE_TIMEOUT_MESSAGE);
  });
});

describe('OnThisDateFactsService scheduled matches', () => {
  beforeEach(() => {
    scheduledMatches.listScheduledMatches.mockResolvedValue([SCHEDULED_MATCH]);
    scheduledSection.build.mockReturnValue({
      lines: ['Scheduled matches:', 'a scheduled row'],
      entries: [SCHEDULED_ENTRY],
    });
  });

  it('puts the section first, separated by a blank line', async () => {
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).toBe(
      [
        'Scheduled matches:',
        'a scheduled row',
        '',
        'Matches played: 3',
        '',
        'Touchdowns scored: 4',
      ].join('\n'),
    );
  });

  it.each([
    { scope: {}, showCompetition: true },
    { scope: { leagueId: 1 }, showCompetition: true },
    { scope: { competitionId: 7 }, showCompetition: false },
  ])(
    'asks for competition names unless scoped to one: $scope',
    async ({ scope, showCompetition }) => {
      await service.resolve({ monthDay: MONTH_DAY, scope });
      expect(scheduledSection.build).toHaveBeenCalledWith({
        matches: [SCHEDULED_MATCH],
        showCompetition,
      });
    },
  );

  it('offers the team buttons before the victim buttons', async () => {
    stubFamousDeaths([rankedVictim(1)]);
    await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      SCHEDULED_ENTRY,
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'Griff Oberwald',
      },
    ]);
  });

  it('shows only the section when nothing was ever played on the date', async () => {
    onThisDate.countMatchesPlayed.mockResolvedValue(0);
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: '…and 3 more without a link.',
    });
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(result).toEqual({
      embeds: [
        {
          title: `${CALENDAR_EMOJI} On this date: February 29`,
          description:
            'Scheduled matches:\na scheduled row\n…and 3 more without a link.',
        },
      ],
      components: [],
    });
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      SCHEDULED_ENTRY,
    ]);
  });
});

describe('OnThisDateFactsService victim section', () => {
  const MATCHES_LINE = 'Matches played: 3';
  const BLANK_LINE_AND_HEADING = '\nFamous deaths:';

  /**
   * Renders five equal-length victim rows while the counter block is padded
   * to `fillerLength` characters, so a test can place the length budget at an
   * exact boundary. `remainder` is the tie note the leaderboard reports.
   */
  async function renderWithFiller(options: {
    fillerLength: number;
    remainder?: string;
  }): Promise<string> {
    eventCountLines.build.mockReturnValue(['x'.repeat(options.fillerLength)]);
    stubFamousDeaths(
      Array.from({ length: 5 }, (_unused, index) =>
        rankedVictim(index + 1, { playerId: index + 1 }),
      ),
      { truncatedCount: options.remainder === undefined ? 0 : 3 },
    );
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    return embed(result).description;
  }

  async function measureRowCost(): Promise<number> {
    const description = await renderWithFiller({ fillerLength: 1 });
    const row = description
      .split('\n')
      .find((line) => line.includes('killed by'));
    if (row === undefined) {
      throw new Error('expected a victim row in the baseline rendering');
    }
    return row.length + 1;
  }

  function shownRows(description: string): number {
    return (description.match(/SPP, killed by/gv) ?? []).length;
  }

  /**
   * The filler length at which exactly `rows` rows fit the budget: the
   * description limit, minus the counter block (the matches line, a blank
   * line and the filler, joined by newlines), the newlines around the
   * "Famous deaths:" heading, the reserved overflow note and any tie note.
   */
  function fillerFor(options: {
    rows: number;
    rowCost: number;
    remainderLength?: number;
  }): number {
    const otherWithoutFiller =
      MATCHES_LINE.length +
      1 + // newline after the matches line
      0 + // the blank line between the matches line and the filler is empty
      1; // newline before the filler
    const heading = BLANK_LINE_AND_HEADING.length;
    const remainder =
      options.remainderLength === undefined ? 0 : options.remainderLength + 1;
    return (
      MAX_DESCRIPTION_LENGTH -
      otherWithoutFiller -
      1 - // newline joining the counter block to the heading
      heading -
      1 - // newline joining the heading to the first victim row
      remainder -
      OVERFLOW_NOTE_BUDGET -
      options.rows * options.rowCost
    );
  }

  it('shows exactly the rows that fit when the budget is met to the character', async () => {
    const rowCost = await measureRowCost();
    const description = await renderWithFiller({
      fillerLength: fillerFor({ rows: 3, rowCost }),
    });
    expect(shownRows(description)).toBe(3);
    expect(description).toContain('…and 2 more not shown.');
  });

  it('drops a row when the budget is one character short of it', async () => {
    const rowCost = await measureRowCost();
    const description = await renderWithFiller({
      fillerLength: fillerFor({ rows: 3, rowCost }) + 1,
    });
    expect(shownRows(description)).toBe(2);
    expect(description).toContain('…and 3 more not shown.');
  });

  it('reserves room for the tie note when fitting rows', async () => {
    const rowCost = await measureRowCost();
    const remainder = '…and 3 more tied.';
    const fits = await renderWithFiller({
      fillerLength: fillerFor({
        rows: 3,
        rowCost,
        remainderLength: remainder.length,
      }),
      remainder,
    });
    expect(shownRows(fits)).toBe(3);
    expect(fits.endsWith(remainder)).toBe(true);

    const short = await renderWithFiller({
      fillerLength:
        fillerFor({
          rows: 3,
          rowCost,
          remainderLength: remainder.length,
        }) + 1,
      remainder,
    });
    expect(shownRows(short)).toBe(2);
  });

  it('counts the scheduled matches section when fitting rows', async () => {
    const rowCost = await measureRowCost();
    const section = 's'.repeat(2000);
    scheduledSection.build.mockReturnValue({ lines: [section], entries: [] });
    // The section, its newline, and the newline of the blank line after it.
    const fillerLength = fillerFor({ rows: 3, rowCost }) - section.length - 2;

    const fits = await renderWithFiller({ fillerLength });
    expect(shownRows(fits)).toBe(3);
    expect(fits.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);

    const short = await renderWithFiller({ fillerLength: fillerLength + 1 });
    expect(shownRows(short)).toBe(2);
  });

  it('separates the counter block from the heading with a blank line', async () => {
    const description = await renderWithFiller({ fillerLength: 1 });
    expect(description).toContain(`x\n\nFamous deaths:\n1. `);
  });

  it('reports neither a tie remainder nor a truncation note when nothing is cut', async () => {
    const description = await renderWithFiller({ fillerLength: 1 });
    expect(description).not.toContain('more tied');
    expect(description).not.toContain('more not shown');
    expect(description.endsWith('\n')).toBe(false);
  });

  it('does not call a full tie group open-ended when the fetch window was not saturated', async () => {
    stubFamousDeaths([rankedVictim(1)], {
      truncatedCount: 0,
      tieGroupOpenEnded: true,
    });
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).not.toContain('lots more tied');
  });

  it('does not call a closed tie group open-ended when the fetch window saturated', async () => {
    stubFamousDeaths([rankedVictim(1)], {
      truncatedCount: 0,
      tieGroupOpenEnded: false,
    });
    onThisDate.getTopKilledPlayers.mockResolvedValue(
      Array.from({ length: TOPLIST_FETCH_LIMIT }, () => victim()),
    );
    const result = await service.resolve({ monthDay: MONTH_DAY, scope: {} });
    expect(embed(result).description).not.toContain('lots more tied');
  });
});

describe('OnThisDateFactsService.resolveToday', () => {
  it('uses the clock-backed date', async () => {
    const scope = {};
    await service.resolveToday(scope);
    expect(monthDay.today).toHaveBeenCalledWith();
    expect(onThisDate.countMatchesPlayed).toHaveBeenCalledWith({
      month: 2,
      day: 29,
      scope,
    });
    expect(onThisDate.getEventCounts).toHaveBeenCalledWith({
      month: 2,
      day: 29,
      scope,
    });
    expect(onThisDate.getTopKilledPlayers).toHaveBeenCalledWith({
      month: 2,
      day: 29,
      scope,
      limit: 21,
    });
  });
});

/**
 * `EventCountLinesService` and `NumberFormatterService` are pure (the former
 * depends only on the latter, which is dependency-free), and
 * `PlayerKillerInfoFormatterService` → `PlayerRowButtonService` is a pure
 * chain: the formatter depends only on the row-button decision service, which
 * has no dependencies. `ScheduledMatchesSectionService` depends only on
 * `NumberFormatterService` too. This suite passes them all real under
 * `CLAUDE.md`'s carve-out for a pure chain inside an otherwise-mocked subject,
 * as `player-deepdive.test-helpers.ts` does for the deepdive's chain; every
 * other collaborator stays mocked. It locks down the actual rendered wording a
 * reader would see, including the lower-cased, formatter-routed killer clause
 * for the unknown/null and team cases, which a fully-mocked spec cannot catch.
 */
describe('OnThisDateFactsService with real formatting collaborators', () => {
  it('renders the real scheduled match and killer wording', async () => {
    const realOnThisDate = mock<OnThisDateService>();
    const realDatabaseTimeout = mockDatabaseTimeout();
    const realEntityComponents = nullEntityComponents();
    const realLeaderboard = mock<LeaderboardService>();
    const realMonthDay = mock<MonthDayService>();

    realOnThisDate.countMatchesPlayed.mockResolvedValue(2);
    realOnThisDate.getEventCounts.mockResolvedValue(ZERO_COUNTS);
    const unresolvedVictim = rankedVictim(1, {
      playerId: 1,
      name: 'Griff Oberwald',
      sppTotal: 120,
      killer: undefined,
    });
    const teamKilledVictim = rankedVictim(2, {
      playerId: 2,
      name: 'Morg n Thorg',
      sppTotal: 80,
      killer: {
        kind: 'team',
        teamId: 99,
        teamName: 'Gouged Eye',
        raceId: 98,
        raceName: 'Orc',
        coachId: 97,
        coachName: 'Grimly',
        viaFoul: false,
      },
    });
    const victims = [unresolvedVictim, teamKilledVictim];
    realOnThisDate.getTopKilledPlayers.mockResolvedValue(victims);
    realOnThisDate.getKillersForVictims.mockResolvedValue(victims);
    realMonthDay.format.mockReturnValue('February 29');
    const realScheduledMatches = mock<OnThisDateScheduledMatchesService>();
    realScheduledMatches.listScheduledMatches.mockResolvedValue([
      SCHEDULED_MATCH,
    ]);
    realLeaderboard.topRanksWithTies.mockReturnValue({
      rows: victims,
      truncatedCount: 0,
      tieGroupOpenEnded: false,
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        OnThisDateFactsService,
        EventCountLinesService,
        NumberFormatterService,
        PlayerKillerInfoFormatterService,
        PlayerRowButtonService,
        { provide: OnThisDateService, useValue: realOnThisDate },
        { provide: DatabaseTimeoutService, useValue: realDatabaseTimeout },
        { provide: EntityComponentsService, useValue: realEntityComponents },
        { provide: LeaderboardService, useValue: realLeaderboard },
        { provide: MonthDayService, useValue: realMonthDay },
        ScheduledMatchesSectionService,
        {
          provide: OnThisDateScheduledMatchesService,
          useValue: realScheduledMatches,
        },
      ],
    }).compile();
    const realService = moduleRef.get(OnThisDateFactsService);

    const result = await realService.resolve({
      monthDay: MONTH_DAY,
      scope: {},
    });
    expect(embed(result).description).toContain(
      '1. Griff Oberwald (Blitzer, Reikland Reavers, Human, Bob) — 120 SPP, killed by an opponent, in mysterious circumstances on 2019-03-14 (Third era)',
    );
    expect(embed(result).description).toContain(
      '2. Morg n Thorg (Blitzer, Reikland Reavers, Human, Bob) — 80 SPP, killed by an unidentified player from Gouged Eye (Orc, Grimly) on 2019-03-14 (Third era)',
    );
    const unix = SCHEDULED_MATCH.scheduledAt.getTime() / 1000;
    expect(embed(result).description).toContain(
      `Scheduled matches:\n<t:${unix}:f> — Reikland Reavers (Human, Jens) vs Gouged Eye (Orc, Bob) (Season 12)\n\nMatches played: 2`,
    );
  });
});

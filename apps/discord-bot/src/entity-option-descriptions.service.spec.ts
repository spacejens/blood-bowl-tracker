import type {
  CoachTeamSummary,
  PlayerContextNames,
} from '@blood-bowl-tracker/game-data-queries';
import {
  CoachTeamSummariesService,
  PlayerContextNamesService,
  StarPlayersService,
  TeamRaceCoachNamesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { CatalogOptionLinesService } from './catalog-option-lines.service';
import { ComponentTextService } from './component-text.service';
import { DatabaseTimeoutService } from './database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from './database-timeout-mock.test-helpers';
import {
  COACH_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
  ERA_BUTTON_CUSTOM_ID_PREFIX,
  LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
  ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  POSITION_BUTTON_CUSTOM_ID_PREFIX,
  RACE_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from './deepdive/button-custom-ids';
import type { EntityOptionTarget } from './entity-option-descriptions.service';
import { EntityOptionDescriptionsService } from './entity-option-descriptions.service';
import { ScopeOptionLinesService } from './scope-option-lines.service';
import { DateRangeFormatterService } from './shared/date-range-formatter.service';
import { NumberFormatterService } from './shared/number-formatter.service';

const GRIFF: PlayerContextNames = {
  positionName: 'Blitzer',
  teamName: 'Reikland Reavers',
  raceName: 'Human',
  eraName: '2026',
  coachName: 'Jens',
};

const JENS: CoachTeamSummary = {
  latestTeamName: 'Reikland Reavers',
  teamCount: 4,
  played: { start: '2019-05-01', end: '2026-02-03' },
};

const coach = (entityId: string): EntityOptionTarget => ({
  customIdPrefix: COACH_BUTTON_CUSTOM_ID_PREFIX,
  entityId,
});
const player = (entityId: string): EntityOptionTarget => ({
  customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  entityId,
});
const star = (entityId: string): EntityOptionTarget => ({
  customIdPrefix: STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  entityId,
});
const team = (entityId: string): EntityOptionTarget => ({
  customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
  entityId,
});

describe('EntityOptionDescriptionsService', () => {
  let service: EntityOptionDescriptionsService;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let playerContextNames: MockProxy<PlayerContextNamesService>;
  let starPlayers: MockProxy<StarPlayersService>;
  let errorLog: MockProxy<ErrorLogService>;
  let teamRaceCoachNames: MockProxy<TeamRaceCoachNamesService>;
  let coachTeamSummaries: MockProxy<CoachTeamSummariesService>;
  let scopeLines: MockProxy<ScopeOptionLinesService>;
  let catalogLines: MockProxy<CatalogOptionLinesService>;

  beforeEach(async () => {
    databaseTimeout = mockDatabaseTimeout();
    scopeLines = mock<ScopeOptionLinesService>();
    catalogLines = mock<CatalogOptionLinesService>();
    playerContextNames = mock<PlayerContextNamesService>();
    playerContextNames.getPlayerContextNamesByIds.mockResolvedValue(
      new Map([[1, GRIFF]]),
    );
    starPlayers = mock<StarPlayersService>();
    starPlayers.getHireTotalsByPositionIds.mockResolvedValue(
      new Map([[20, { hireCount: 14, teamCount: 9 }]]),
    );
    teamRaceCoachNames = mock<TeamRaceCoachNamesService>();
    teamRaceCoachNames.getRaceAndCoachNamesByIds.mockResolvedValue(
      new Map([[30, { raceName: 'Orc', coachName: 'Jens' }]]),
    );
    coachTeamSummaries = mock<CoachTeamSummariesService>();
    coachTeamSummaries.getTeamSummariesByIds.mockResolvedValue(
      new Map([[40, JENS]]),
    );
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        EntityOptionDescriptionsService,
        NumberFormatterService,
        ComponentTextService,
        DateRangeFormatterService,
        { provide: ScopeOptionLinesService, useValue: scopeLines },
        { provide: CatalogOptionLinesService, useValue: catalogLines },
        { provide: TeamRaceCoachNamesService, useValue: teamRaceCoachNames },
        { provide: CoachTeamSummariesService, useValue: coachTeamSummaries },
        { provide: DatabaseTimeoutService, useValue: databaseTimeout },
        { provide: PlayerContextNamesService, useValue: playerContextNames },
        { provide: StarPlayersService, useValue: starPlayers },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(EntityOptionDescriptionsService);
  });

  const lineOf = async (target: EntityOptionTarget) =>
    (await service.linesFor([target]))
      .get(target.customIdPrefix)
      ?.get(target.entityId);

  it('describes a player by position, team, era and coach', async () => {
    expect(await lineOf(player('1'))).toBe(
      'Blitzer, Reikland Reavers, 2026, Jens',
    );
    expect(starPlayers.getHireTotalsByPositionIds).not.toHaveBeenCalled();
  });

  it('leaves out blank names and trims the rest', async () => {
    playerContextNames.getPlayerContextNamesByIds.mockResolvedValue(
      new Map([[1, { ...GRIFF, teamName: '  ', coachName: ' Jens ' }]]),
    );

    expect(await lineOf(player('1'))).toBe('Blitzer, 2026, Jens');
  });

  it('has no line for a player whose names are all blank', async () => {
    playerContextNames.getPlayerContextNamesByIds.mockResolvedValue(
      new Map([
        [
          1,
          {
            ...GRIFF,
            positionName: '',
            teamName: '',
            eraName: '',
            coachName: ' ',
          },
        ],
      ]),
    );

    expect(await lineOf(player('1'))).toBeUndefined();
  });

  it.each([
    [14, 9, 'Hired 14 times by 9 teams'],
    [2, 1, 'Hired 2 times by 1 team'],
    [1, 1, 'Hired 1 time by 1 team'],
    [1234, 9, 'Hired 1,234 times by 9 teams'],
    [0, 0, 'Never hired'],
  ])(
    'describes a star with %i hires by %i teams as %j',
    async (hireCount, teamCount, expected) => {
      starPlayers.getHireTotalsByPositionIds.mockResolvedValue(
        new Map([[20, { hireCount, teamCount }]]),
      );

      expect(await lineOf(star('20'))).toBe(expected);
      expect(
        playerContextNames.getPlayerContextNamesByIds,
      ).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['Orc', 'Jens', 'Orc, Jens'],
    [' Orc ', '  ', 'Orc'],
    ['', ' ', undefined],
  ])(
    'describes a team of race %j and coach %j as %j',
    async (raceName, coachName, expected) => {
      teamRaceCoachNames.getRaceAndCoachNamesByIds.mockResolvedValue(
        new Map([[30, { raceName, coachName }]]),
      );

      expect(await lineOf(team('30'))).toBe(expected);
      expect(teamRaceCoachNames.getRaceAndCoachNamesByIds).toHaveBeenCalledWith(
        [30],
      );
    },
  );

  it.each<[string, Partial<CoachTeamSummary>, string | undefined]>([
    ['several teams', {}, 'Reikland Reavers + 3 more, 2019–2026'],
    ['two teams', { teamCount: 2 }, 'Reikland Reavers + 1 more, 2019–2026'],
    ['one team', { teamCount: 1 }, 'Reikland Reavers, 2019–2026'],
    [
      'a single year',
      { played: { start: '2026-01-01', end: '2026-12-31' } },
      'Reikland Reavers + 3 more, 2026',
    ],
    [
      'no played match',
      { teamCount: 2, played: undefined },
      'Reikland Reavers + 1 more',
    ],
    [
      'one team and no played match',
      { teamCount: 1, played: undefined },
      'Reikland Reavers',
    ],
    [
      'a padded team name',
      { latestTeamName: ' Reavers ' },
      'Reavers + 3 more, 2019–2026',
    ],
    ['a blank team name', { latestTeamName: ' ' }, '2019–2026'],
    [
      'a blank team name and no played match',
      { latestTeamName: ' ', played: undefined },
      undefined,
    ],
  ])('describes a coach with %s', async (_case, overrides, expected) => {
    coachTeamSummaries.getTeamSummariesByIds.mockResolvedValue(
      new Map([[40, { ...JENS, ...overrides }]]),
    );

    expect(await lineOf(coach('40'))).toBe(expected);
    expect(coachTeamSummaries.getTeamSummariesByIds).toHaveBeenCalledWith([40]);
  });

  it('cuts only the team name of a coach line that is too long', async () => {
    // The rest of the line, ' + 3 more, 2019–2026', is 20 characters.
    const lineFor = async (latestTeamName: string) => {
      coachTeamSummaries.getTeamSummariesByIds.mockResolvedValue(
        new Map([[40, { ...JENS, latestTeamName }]]),
      );
      return lineOf(coach('40'));
    };

    expect(await lineFor('x'.repeat(80))).toBe(
      `${'x'.repeat(80)} + 3 more, 2019–2026`,
    );
    expect(await lineFor('x'.repeat(81))).toBe(
      `${'x'.repeat(79)}… + 3 more, 2019–2026`,
    );
  });

  it('cuts the team name of an unplayed one-team coach only past the limit', async () => {
    coachTeamSummaries.getTeamSummariesByIds.mockResolvedValue(
      new Map([
        [
          40,
          { latestTeamName: 'x'.repeat(101), teamCount: 1, played: undefined },
        ],
      ]),
    );

    expect(await lineOf(coach('40'))).toBe(`${'x'.repeat(99)}…`);
  });

  it('has no line for an entity that is not found', async () => {
    expect(await lineOf(player('99'))).toBeUndefined();
    expect(await lineOf(star('99'))).toBeUndefined();
    expect(await lineOf(team('99'))).toBeUndefined();
    expect(await lineOf(coach('99'))).toBeUndefined();
  });

  it('keeps kinds apart, with one lookup for each', async () => {
    // The same id in both kinds, so mixing them up would show.
    starPlayers.getHireTotalsByPositionIds.mockResolvedValue(
      new Map([[1, { hireCount: 0, teamCount: 0 }]]),
    );

    const lines = await service.linesFor([player('1'), star('1'), player('2')]);

    expect(lines).toEqual(
      new Map([
        [
          PLAYER_BUTTON_CUSTOM_ID_PREFIX,
          new Map([['1', 'Blitzer, Reikland Reavers, 2026, Jens']]),
        ],
        [STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX, new Map([['1', 'Never hired']])],
      ]),
    );
    expect(playerContextNames.getPlayerContextNamesByIds.mock.calls).toEqual([
      [[1, 2]],
    ]);
    expect(starPlayers.getHireTotalsByPositionIds.mock.calls).toEqual([[[1]]]);
  });

  it('reads nothing for kinds without a second line', async () => {
    expect(
      await service.linesFor([
        {
          customIdPrefix: ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX,
          entityId: '05-01',
        },
      ]),
    ).toEqual(new Map());
    expect(databaseTimeout.run).not.toHaveBeenCalled();
  });

  it('reads the lines of competitions, groups, eras and leagues', async () => {
    scopeLines.competitionLines.mockResolvedValue(new Map([[1, 'C']]));
    scopeLines.competitionGroupLines.mockResolvedValue(new Map([[2, 'G']]));
    scopeLines.eraLines.mockResolvedValue(new Map([[3, 'E']]));
    scopeLines.leagueLines.mockResolvedValue(new Map([[4, 'L']]));

    const lines = await service.linesFor([
      { customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX, entityId: '1' },
      {
        customIdPrefix: COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '2',
      },
      { customIdPrefix: ERA_BUTTON_CUSTOM_ID_PREFIX, entityId: '3' },
      { customIdPrefix: LEAGUE_BUTTON_CUSTOM_ID_PREFIX, entityId: '4' },
    ]);

    expect(lines).toEqual(
      new Map([
        [COMPETITION_BUTTON_CUSTOM_ID_PREFIX, new Map([['1', 'C']])],
        [COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX, new Map([['2', 'G']])],
        [ERA_BUTTON_CUSTOM_ID_PREFIX, new Map([['3', 'E']])],
        [LEAGUE_BUTTON_CUSTOM_ID_PREFIX, new Map([['4', 'L']])],
      ]),
    );
    expect(scopeLines.competitionLines).toHaveBeenCalledWith([1]);
    expect(scopeLines.competitionGroupLines).toHaveBeenCalledWith([2]);
    expect(scopeLines.eraLines).toHaveBeenCalledWith([3]);
    expect(scopeLines.leagueLines).toHaveBeenCalledWith([4]);
  });

  it('reads the lines of races, positions and trophies', async () => {
    catalogLines.raceLines.mockResolvedValue(new Map([[1, 'R']]));
    catalogLines.positionLines.mockResolvedValue(new Map([[2, 'P']]));
    catalogLines.trophyLines.mockResolvedValue(new Map([[3, 'T']]));

    const lines = await service.linesFor([
      { customIdPrefix: RACE_BUTTON_CUSTOM_ID_PREFIX, entityId: '1' },
      { customIdPrefix: POSITION_BUTTON_CUSTOM_ID_PREFIX, entityId: '2' },
      { customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX, entityId: '3' },
    ]);

    expect(lines).toEqual(
      new Map([
        [RACE_BUTTON_CUSTOM_ID_PREFIX, new Map([['1', 'R']])],
        [POSITION_BUTTON_CUSTOM_ID_PREFIX, new Map([['2', 'P']])],
        [TROPHY_BUTTON_CUSTOM_ID_PREFIX, new Map([['3', 'T']])],
      ]),
    );
    expect(catalogLines.raceLines).toHaveBeenCalledWith([1]);
    expect(catalogLines.positionLines).toHaveBeenCalledWith([2]);
    expect(catalogLines.trophyLines).toHaveBeenCalledWith([3]);
  });

  it('gives each lookup a short timeout', async () => {
    await service.linesFor([player('1')]);

    expect(databaseTimeout.run).toHaveBeenCalledWith(
      expect.any(Promise),
      new Map(),
      800,
    );
  });

  it('gives each lookup the timeout the caller asks for', async () => {
    await service.linesFor([player('1'), star('20')], 1500);

    expect(databaseTimeout.run.mock.calls.map(([, , ms]) => ms)).toEqual([
      1500, 1500,
    ]);
  });

  it('leaves out only the kind whose lookup fails, and logs it', async () => {
    const failure = new Error('connection lost');
    playerContextNames.getPlayerContextNamesByIds.mockRejectedValue(failure);

    const lines = await service.linesFor([player('1'), star('20')]);

    expect(lines.get(PLAYER_BUTTON_CUSTOM_ID_PREFIX)?.size).toBe(0);
    expect(lines.get(STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX)?.get('20')).toBe(
      'Hired 14 times by 9 teams',
    );
    expect(errorLog.logError.mock.calls).toEqual([
      [
        expect.anything(),
        'Failed to look up the second lines of dropdown options',
        failure,
      ],
    ]);
  });

  it('leaves out only the kind whose lookup times out', async () => {
    // The one-off timeout hits the player lookup, which relies on it starting first.
    stubDatabaseTimeoutOnce(databaseTimeout);

    const lines = await service.linesFor([player('1'), star('20')]);

    expect(lines.get(PLAYER_BUTTON_CUSTOM_ID_PREFIX)?.size).toBe(0);
    expect(lines.get(STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX)?.get('20')).toBe(
      'Hired 14 times by 9 teams',
    );
  });
});

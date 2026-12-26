import { CompetitionsService } from '@blood-bowl-tracker/game-data';
import {
  CoachesQueriesService,
  CompetitionGroupsQueriesService,
  ErasQueriesService,
  LeaguesQueriesService,
  PlayersQueriesService,
  PositionsQueriesService,
  RacesQueriesService,
  StarPlayersService,
  TeamsQueriesService,
  TrophiesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import type { vi } from 'vitest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import {
  COACH_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
  ERA_BUTTON_CUSTOM_ID_PREFIX,
  LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  POSITION_BUTTON_CUSTOM_ID_PREFIX,
  RACE_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import { OptionValueResolverService } from './option-value-resolver.service';

/** Every entity type the resolver maps: option key and customId prefix. */
const ENTITY_TYPES: [string, string][] = [
  ['race', RACE_BUTTON_CUSTOM_ID_PREFIX],
  ['era', ERA_BUTTON_CUSTOM_ID_PREFIX],
  ['league', LEAGUE_BUTTON_CUSTOM_ID_PREFIX],
  ['competition', COMPETITION_BUTTON_CUSTOM_ID_PREFIX],
  ['competition-group', COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX],
  ['coach', COACH_BUTTON_CUSTOM_ID_PREFIX],
  ['team', TEAM_BUTTON_CUSTOM_ID_PREFIX],
  ['player', PLAYER_BUTTON_CUSTOM_ID_PREFIX],
  ['star-player', STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX],
  ['position', POSITION_BUTTON_CUSTOM_ID_PREFIX],
  ['trophy', TROPHY_BUTTON_CUSTOM_ID_PREFIX],
];

describe('OptionValueResolverService', () => {
  let service: OptionValueResolverService;
  let races: DeepMockProxy<RacesQueriesService>;
  let eras: DeepMockProxy<ErasQueriesService>;
  let leagues: DeepMockProxy<LeaguesQueriesService>;
  let competitions: DeepMockProxy<CompetitionsService>;
  let competitionGroups: DeepMockProxy<CompetitionGroupsQueriesService>;
  let coaches: DeepMockProxy<CoachesQueriesService>;
  let teams: DeepMockProxy<TeamsQueriesService>;
  let players: DeepMockProxy<PlayersQueriesService>;
  let starPlayers: DeepMockProxy<StarPlayersService>;
  let positions: DeepMockProxy<PositionsQueriesService>;
  let trophies: DeepMockProxy<TrophiesQueriesService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    races = mockDeep<RacesQueriesService>();
    eras = mockDeep<ErasQueriesService>();
    leagues = mockDeep<LeaguesQueriesService>();
    competitions = mockDeep<CompetitionsService>();
    competitionGroups = mockDeep<CompetitionGroupsQueriesService>();
    coaches = mockDeep<CoachesQueriesService>();
    teams = mockDeep<TeamsQueriesService>();
    players = mockDeep<PlayersQueriesService>();
    starPlayers = mockDeep<StarPlayersService>();
    positions = mockDeep<PositionsQueriesService>();
    trophies = mockDeep<TrophiesQueriesService>();
    errorLog = mock<ErrorLogService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        OptionValueResolverService,
        { provide: RacesQueriesService, useValue: races },
        { provide: ErasQueriesService, useValue: eras },
        { provide: LeaguesQueriesService, useValue: leagues },
        { provide: CompetitionsService, useValue: competitions },
        {
          provide: CompetitionGroupsQueriesService,
          useValue: competitionGroups,
        },
        { provide: CoachesQueriesService, useValue: coaches },
        { provide: TeamsQueriesService, useValue: teams },
        { provide: PlayersQueriesService, useValue: players },
        { provide: StarPlayersService, useValue: starPlayers },
        { provide: PositionsQueriesService, useValue: positions },
        { provide: TrophiesQueriesService, useValue: trophies },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(OptionValueResolverService);
  });

  function mockFor(key: string): { findById: ReturnType<typeof vi.fn> } {
    const byKey: Record<string, { findById: unknown }> = {
      race: races,
      era: eras,
      league: leagues,
      competition: competitions,
      'competition-group': { findById: competitionGroups.findByIdWithLeague },
      coach: coaches,
      team: teams,
      player: players,
      'star-player': starPlayers,
      position: positions,
      trophy: trophies,
    };
    return byKey[key] as { findById: ReturnType<typeof vi.fn> };
  }

  /** Stubs every entity lookup, resolving only the one for `key`. */
  function stubOnly(key: string): void {
    for (const [type] of ENTITY_TYPES) {
      mockFor(type).findById.mockResolvedValue(
        type === key ? { id: 5, name: `${key} name` } : undefined,
      );
    }
  }

  it.each(ENTITY_TYPES.map(([key]) => key))(
    'resolves a %s option value through that entity type only',
    async (key) => {
      stubOnly(key);

      expect(await service.resolve(key, '5')).toBe(`${key} name`);
    },
  );

  it.each(ENTITY_TYPES)(
    'resolves a button id for %s through its prefix only',
    async (key, prefix) => {
      stubOnly(key);

      expect(
        await service.resolveComponentParameters(prefix, 'button', [
          { key: 'id', value: '5' },
        ]),
      ).toEqual([{ key: 'id', value: `${key} name` }]);
    },
  );

  it('resolves a race id to its name', async () => {
    races.findById.mockResolvedValue({ id: 17, name: 'Orc' });

    expect(await service.resolve('race', '17')).toBe('Orc');
    expect(races.findById).toHaveBeenCalledWith(17);
  });

  it('resolves a competition group through its league-joined lookup', async () => {
    competitionGroups.findByIdWithLeague.mockResolvedValue({
      id: 3,
      name: 'Spring Cup',
      leagueId: 1,
      leagueName: 'Test League',
    });

    expect(await service.resolve('competition-group', '3')).toBe('Spring Cup');
    expect(competitionGroups.findByIdWithLeague).toHaveBeenCalledWith(3);
  });

  it('falls back to the raw value for an unmapped key', async () => {
    expect(await service.resolve('match-category', 'league')).toBe('league');
  });

  it('falls back to the raw value when the entity is gone', async () => {
    races.findById.mockResolvedValue(undefined);

    expect(await service.resolve('race', '17')).toBe('17');
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('falls back to the raw value when it is not an integer id', async () => {
    expect(await service.resolve('race', 'Orc')).toBe('Orc');
    expect(races.findById).not.toHaveBeenCalled();
  });

  it('resolves every parameter in a row, keeping order and keys', async () => {
    races.findById.mockResolvedValue({ id: 17, name: 'Orc' });
    eras.findById.mockResolvedValue({
      id: 2,
      name: 'Classic',
      startDate: '2020-01-01',
      endDate: null,
    });

    expect(
      await service.resolveParameters([
        { key: 'race', value: '17' },
        { key: 'era', value: '2' },
        { key: 'category', value: 'kills' },
      ]),
    ).toEqual([
      { key: 'race', value: 'Orc' },
      { key: 'era', value: 'Classic' },
      { key: 'category', value: 'kills' },
    ]);
  });

  it('logs a failed lookup and falls back to the raw value', async () => {
    const failure = new Error('db gone');
    races.findById.mockRejectedValue(failure);

    expect(await service.resolve('race', '17')).toBe('17');
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to look up the race name for recorded id 17',
      failure,
    );
  });

  it('passes a null parameter value through untouched', async () => {
    expect(
      await service.resolveParameters([{ key: 'race', value: null }]),
    ).toEqual([{ key: 'race', value: null }]);
    expect(races.findById).not.toHaveBeenCalled();
  });

  describe('resolveComponentParameters', () => {
    it("resolves a button's id parameter through its prefix's entity type", async () => {
      coaches.findById.mockResolvedValue({ id: 42, name: 'zog' });

      expect(
        await service.resolveComponentParameters(
          COACH_BUTTON_CUSTOM_ID_PREFIX,
          'button',
          [{ key: 'id', value: '42' }],
        ),
      ).toEqual([{ key: 'id', value: 'zog' }]);
      expect(coaches.findById).toHaveBeenCalledWith(42);
    });

    it("resolves a select menu's value parameters, leaving its id parameter untouched", async () => {
      races.findById.mockResolvedValueOnce({ id: 7, name: 'Orc' });
      races.findById.mockResolvedValueOnce({ id: 9, name: 'Human' });

      expect(
        await service.resolveComponentParameters(
          RACE_BUTTON_CUSTOM_ID_PREFIX,
          'select_menu',
          [
            { key: 'id', value: 'menu:0' },
            { key: 'value', value: '7' },
            { key: 'value', value: '9' },
          ],
        ),
      ).toEqual([
        { key: 'id', value: 'menu:0' },
        { key: 'value', value: 'Orc' },
        { key: 'value', value: 'Human' },
      ]);
    });

    it("leaves a button's non-id parameters and a select menu's id parameter unresolved even when numeric", async () => {
      expect(
        await service.resolveComponentParameters(
          COACH_BUTTON_CUSTOM_ID_PREFIX,
          'button',
          [{ key: 'value', value: '5' }],
        ),
      ).toEqual([{ key: 'value', value: '5' }]);
      expect(
        await service.resolveComponentParameters(
          COACH_BUTTON_CUSTOM_ID_PREFIX,
          'select_menu',
          [{ key: 'id', value: '5' }],
        ),
      ).toEqual([{ key: 'id', value: '5' }]);
      expect(coaches.findById).not.toHaveBeenCalled();
    });

    it('falls back to the raw value for an unmapped prefix', async () => {
      expect(
        await service.resolveComponentParameters('debug:retrigger:', 'button', [
          { key: 'id', value: '11' },
        ]),
      ).toEqual([{ key: 'id', value: '11' }]);
    });

    it('falls back to the raw value when the entity is gone', async () => {
      coaches.findById.mockResolvedValue(undefined);

      expect(
        await service.resolveComponentParameters(
          COACH_BUTTON_CUSTOM_ID_PREFIX,
          'button',
          [{ key: 'id', value: '42' }],
        ),
      ).toEqual([{ key: 'id', value: '42' }]);
    });

    it('passes a null parameter value through untouched', async () => {
      expect(
        await service.resolveComponentParameters(
          COACH_BUTTON_CUSTOM_ID_PREFIX,
          'button',
          [{ key: 'id', value: null }],
        ),
      ).toEqual([{ key: 'id', value: null }]);
      expect(coaches.findById).not.toHaveBeenCalled();
    });
  });
});

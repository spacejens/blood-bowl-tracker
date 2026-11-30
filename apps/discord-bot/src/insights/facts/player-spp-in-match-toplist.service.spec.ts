import type { PlayerSppInMatchRow } from '@blood-bowl-tracker/game-data-queries';
import { PlayersQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import {
  PLAYER_TOPLIST_NO_DATA_MESSAGE,
  PLAYER_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { ResolveToplistOptions } from '../leaderboard.service';
import {
  LeaderboardService,
  TOPLIST_FETCH_LIMIT,
} from '../leaderboard.service';
import { PlayerContextService } from '../player-context.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';
import { PlayerSppInMatchToplistService } from './player-spp-in-match-toplist.service';

type DecoratedRow = PlayerSppInMatchRow & {
  positionSuffix: string;
  teamSuffix: string;
  opponentSuffix: string;
};

interface MadeService {
  service: PlayerSppInMatchToplistService;
  playersQueries: MockProxy<PlayersQueriesService>;
  leaderboard: MockProxy<LeaderboardService>;
  categoryLabel: MockProxy<MatchCategoryLabelService>;
  teamContext: MockProxy<TeamContextService>;
  playerContext: MockProxy<PlayerContextService>;
}

// NumberFormatterService is passed real: pure, dependency-free formatting,
// as in expensive-mistakes-toplist.service.spec.ts.
async function makeService(): Promise<MadeService> {
  const playersQueries = mock<PlayersQueriesService>();
  const leaderboard = mock<LeaderboardService>();
  const categoryLabel = mock<MatchCategoryLabelService>();
  const teamContext = mock<TeamContextService>();
  const playerContext = mock<PlayerContextService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      PlayerSppInMatchToplistService,
      NumberFormatterService,
      { provide: PlayersQueriesService, useValue: playersQueries },
      { provide: LeaderboardService, useValue: leaderboard },
      { provide: MatchCategoryLabelService, useValue: categoryLabel },
      { provide: TeamContextService, useValue: teamContext },
      { provide: PlayerContextService, useValue: playerContext },
    ],
  }).compile();
  return {
    service: moduleRef.get(PlayerSppInMatchToplistService),
    playersQueries,
    leaderboard,
    categoryLabel,
    teamContext,
    playerContext,
  };
}

const griffRow: PlayerSppInMatchRow = {
  playerId: 1,
  name: 'Griff Oberwald',
  teamId: 10,
  teamName: 'Reikland Reavers',
  opponentTeamId: 11,
  opponentTeamName: 'Gouged Eye',
  count: 12,
  date: '2020-03-01',
  category: 'season_final',
  competitionId: 30,
  competitionName: 'Season 1',
  eraName: 'Era 3',
};

function capturedOptions(
  leaderboard: MockProxy<LeaderboardService>,
): ResolveToplistOptions<DecoratedRow> {
  return leaderboard.resolveToplist.mock
    .calls[0][0] as unknown as ResolveToplistOptions<DecoratedRow>;
}

describe('PlayerSppInMatchToplistService.resolve', () => {
  it('wires the title, messages and deepdive buttons for the player, both teams and the competition, and returns the leaderboard reply', async () => {
    const { service, leaderboard } = await makeService();
    const canned = { embeds: [{ title: 'canned', description: 'canned' }] };
    leaderboard.resolveToplist.mockResolvedValueOnce(canned);

    await expect(service.resolve({})).resolves.toBe(canned);

    const options = capturedOptions(leaderboard);
    expect(options.title).toBe('Players by SPP gained in a single match');
    expect(options.timeoutMessage).toBe(PLAYER_TOPLIST_TIMEOUT_MESSAGE);
    expect(options.noDataMessage).toBe(PLAYER_TOPLIST_NO_DATA_MESSAGE);
    const links = [options.entityLink, ...(options.extraEntityLinks ?? [])];
    const row = {
      ...griffRow,
      positionSuffix: '',
      teamSuffix: '',
      opponentSuffix: '',
    };
    expect(
      links.map((link) => ({
        customIdPrefix: link?.customIdPrefix,
        entityId: link?.entityId(row),
        label: link?.label?.(row),
      })),
    ).toEqual([
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: 1,
        label: 'Griff Oberwald',
      },
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: 10,
        label: 'Reikland Reavers',
      },
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: 11,
        label: 'Gouged Eye',
      },
      {
        customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
        entityId: 30,
        label: 'Season 1',
      },
    ]);
  });

  it('fetches with the scope and the fetch window the leaderboard asks for', async () => {
    const { service, playersQueries, leaderboard, teamContext } =
      await makeService();
    playersQueries.topPlayersBySppInMatch.mockResolvedValue([]);
    teamContext.attachSuffixes.mockResolvedValue([]);
    leaderboard.resolveToplist.mockImplementation(async (options) => {
      await options.fetchRows(TOPLIST_FETCH_LIMIT);
      return 'canned';
    });

    await service.resolve({ eraId: 20, competitionId: 30 });

    expect(playersQueries.topPlayersBySppInMatch).toHaveBeenCalledWith(
      { eraId: 20, competitionId: 30 },
      TOPLIST_FETCH_LIMIT,
    );
  });

  it('returns no rows when the query finds none', async () => {
    const { service, playersQueries, leaderboard, teamContext } =
      await makeService();
    playersQueries.topPlayersBySppInMatch.mockResolvedValue([]);
    teamContext.attachSuffixes.mockResolvedValue([]);
    let fetched: unknown;
    leaderboard.resolveToplist.mockImplementation(async (options) => {
      fetched = await options.fetchRows(TOPLIST_FETCH_LIMIT);
      return 'canned';
    });

    await service.resolve({});

    expect(fetched).toEqual([]);
  });

  it('decorates both the player team and the opposing team with race and coach', async () => {
    const { service, playersQueries, leaderboard, teamContext, playerContext } =
      await makeService();
    playersQueries.topPlayersBySppInMatch.mockResolvedValue([griffRow]);
    teamContext.attachSuffixes
      .mockResolvedValueOnce([{ ...griffRow, contextSuffix: ' (Human, Jens)' }])
      .mockResolvedValueOnce([{ ...griffRow, contextSuffix: ' (Orc, Bob)' }]);
    playerContext.attachSuffixes.mockResolvedValueOnce([
      { ...griffRow, contextSuffix: ' (Blitzer)' },
    ]);
    let fetched: unknown;
    leaderboard.resolveToplist.mockImplementation(async (options) => {
      fetched = await options.fetchRows(TOPLIST_FETCH_LIMIT);
      return 'canned';
    });

    await service.resolve({});

    expect(teamContext.attachSuffixes).toHaveBeenCalledTimes(2);
    const [ownRows, ownTeamIdOf, ownOptions] =
      teamContext.attachSuffixes.mock.calls[0];
    const [opponentRows, opponentTeamIdOf, opponentOptions] =
      teamContext.attachSuffixes.mock.calls[1];
    expect(ownRows).toEqual([griffRow]);
    expect(opponentRows).toEqual([griffRow]);
    expect(ownTeamIdOf(griffRow)).toBe(10);
    expect(opponentTeamIdOf(griffRow)).toBe(11);
    expect(ownOptions).toEqual({ includeRace: true, includeCoach: true });
    expect(opponentOptions).toEqual({ includeRace: true, includeCoach: true });
    expect(playerContext.attachSuffixes).toHaveBeenCalledTimes(1);
    const [positionRows, playerIdOf, positionOptions] =
      playerContext.attachSuffixes.mock.calls[0];
    expect(positionRows).toEqual([griffRow]);
    expect(playerIdOf(griffRow)).toBe(1);
    expect(positionOptions).toEqual({
      includePosition: true,
      includeTeam: false,
      includeRace: false,
      includeEra: false,
      includeCoach: false,
    });
    expect(fetched).toEqual([
      {
        ...griffRow,
        positionSuffix: ' (Blitzer)',
        teamSuffix: ' (Human, Jens)',
        opponentSuffix: ' (Orc, Bob)',
      },
    ]);
  });

  it('renders player, SPP, both teams, date, category and competition with its era', async () => {
    const { service, leaderboard, categoryLabel } = await makeService();
    categoryLabel.label.mockReturnValue('Season Final');
    leaderboard.resolveToplist.mockResolvedValueOnce('canned');

    await service.resolve({});

    expect(
      capturedOptions(leaderboard).formatRow?.({
        ...griffRow,
        positionSuffix: ' (Blitzer)',
        teamSuffix: ' (Human, Jens)',
        opponentSuffix: ' (Orc, Bob)',
        rank: 1,
      }),
    ).toBe(
      '1. Griff Oberwald (Blitzer) — 12 SPP — Reikland Reavers (Human, Jens) vs Gouged Eye (Orc, Bob) — 2020-03-01, Season Final, Season 1 (Era 3)',
    );
    expect(categoryLabel.label).toHaveBeenCalledWith('season_final');
  });

  it('leaves the era out when the toplist is already scoped to one era', async () => {
    const { service, leaderboard, categoryLabel } = await makeService();
    categoryLabel.label.mockReturnValue('Normal');
    leaderboard.resolveToplist.mockResolvedValueOnce('canned');

    await service.resolve({ eraId: 20 });

    expect(
      capturedOptions(leaderboard).formatRow?.({
        ...griffRow,
        category: 'normal',
        positionSuffix: ' (Blitzer)',
        teamSuffix: ' (Human, Jens)',
        opponentSuffix: ' (Orc, Bob)',
        rank: 2,
      }),
    ).toBe(
      '2. Griff Oberwald (Blitzer) — 12 SPP — Reikland Reavers (Human, Jens) vs Gouged Eye (Orc, Bob) — 2020-03-01, Normal, Season 1',
    );
  });
});

import type { TeamSppInMatchRow } from '@blood-bowl-tracker/game-data-queries';
import { TeamsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../../deepdive/button-custom-ids';
import {
  TEAM_TOPLIST_NO_DATA_MESSAGE,
  TEAM_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { ResolveToplistOptions } from '../leaderboard.service';
import {
  LeaderboardService,
  TOPLIST_FETCH_LIMIT,
} from '../leaderboard.service';
import { TeamContextService } from '../team-context.service';
import { MatchCategoryLabelService } from './match-category-label.service';
import { TeamSppInMatchToplistService } from './team-spp-in-match-toplist.service';

type DecoratedRow = TeamSppInMatchRow & {
  name: string;
  teamSuffix: string;
  opponentSuffix: string;
};

interface MadeService {
  service: TeamSppInMatchToplistService;
  teamsQueries: MockProxy<TeamsQueriesService>;
  leaderboard: MockProxy<LeaderboardService>;
  categoryLabel: MockProxy<MatchCategoryLabelService>;
  teamContext: MockProxy<TeamContextService>;
}

// NumberFormatterService is passed real: pure, dependency-free formatting,
// as in player-spp-in-match-toplist.service.spec.ts.
async function makeService(): Promise<MadeService> {
  const teamsQueries = mock<TeamsQueriesService>();
  const leaderboard = mock<LeaderboardService>();
  const categoryLabel = mock<MatchCategoryLabelService>();
  const teamContext = mock<TeamContextService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      TeamSppInMatchToplistService,
      NumberFormatterService,
      { provide: TeamsQueriesService, useValue: teamsQueries },
      { provide: LeaderboardService, useValue: leaderboard },
      { provide: MatchCategoryLabelService, useValue: categoryLabel },
      { provide: TeamContextService, useValue: teamContext },
    ],
  }).compile();
  return {
    service: moduleRef.get(TeamSppInMatchToplistService),
    teamsQueries,
    leaderboard,
    categoryLabel,
    teamContext,
  };
}

const reaversRow: TeamSppInMatchRow = {
  teamId: 10,
  teamName: 'Reikland Reavers',
  opponentTeamId: 11,
  opponentTeamName: 'Gouged Eye',
  count: 15,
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

describe('TeamSppInMatchToplistService.resolve', () => {
  it('wires the title, messages and deepdive buttons for the team, the opponent and the competition, and returns the leaderboard reply', async () => {
    const { service, leaderboard } = await makeService();
    const canned = { embeds: [{ title: 'canned', description: 'canned' }] };
    leaderboard.resolveToplist.mockResolvedValueOnce(canned);

    await expect(service.resolve({})).resolves.toBe(canned);

    const options = capturedOptions(leaderboard);
    expect(options.title).toBe('Teams by SPP gained in a single match');
    expect(options.timeoutMessage).toBe(TEAM_TOPLIST_TIMEOUT_MESSAGE);
    expect(options.noDataMessage).toBe(TEAM_TOPLIST_NO_DATA_MESSAGE);
    const links = [options.entityLink, ...(options.extraEntityLinks ?? [])];
    const row: DecoratedRow = {
      ...reaversRow,
      name: reaversRow.teamName,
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
    const { service, teamsQueries, leaderboard, teamContext } =
      await makeService();
    teamsQueries.topTeamsBySppInMatch.mockResolvedValue([]);
    teamContext.attachSuffixes.mockResolvedValue([]);
    leaderboard.resolveToplist.mockImplementation(async (options) => {
      await options.fetchRows(TOPLIST_FETCH_LIMIT);
      return 'canned';
    });

    await service.resolve({ eraId: 20, competitionId: 30 });

    expect(teamsQueries.topTeamsBySppInMatch).toHaveBeenCalledWith(
      { eraId: 20, competitionId: 30 },
      TOPLIST_FETCH_LIMIT,
    );
  });

  it('returns no rows when the query finds none', async () => {
    const { service, teamsQueries, leaderboard, teamContext } =
      await makeService();
    teamsQueries.topTeamsBySppInMatch.mockResolvedValue([]);
    teamContext.attachSuffixes.mockResolvedValue([]);
    let fetched: unknown;
    leaderboard.resolveToplist.mockImplementation(async (options) => {
      fetched = await options.fetchRows(TOPLIST_FETCH_LIMIT);
      return 'canned';
    });

    await service.resolve({});

    expect(fetched).toEqual([]);
  });

  it('decorates both the team and the opposing team with race and coach, and names each row after its team', async () => {
    const { service, teamsQueries, leaderboard, teamContext } =
      await makeService();
    teamsQueries.topTeamsBySppInMatch.mockResolvedValue([reaversRow]);
    teamContext.attachSuffixes
      .mockResolvedValueOnce([
        { ...reaversRow, contextSuffix: ' (Human, Jens)' },
      ])
      .mockResolvedValueOnce([{ ...reaversRow, contextSuffix: ' (Orc, Bob)' }]);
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
    expect(ownRows).toEqual([reaversRow]);
    expect(opponentRows).toEqual([reaversRow]);
    expect(ownTeamIdOf(reaversRow)).toBe(10);
    expect(opponentTeamIdOf(reaversRow)).toBe(11);
    expect(ownOptions).toEqual({ includeRace: true, includeCoach: true });
    expect(opponentOptions).toEqual({ includeRace: true, includeCoach: true });
    expect(fetched).toEqual([
      {
        ...reaversRow,
        name: 'Reikland Reavers',
        teamSuffix: ' (Human, Jens)',
        opponentSuffix: ' (Orc, Bob)',
      },
    ]);
  });

  it('renders team, SPP, opponent, date, category and competition with its era', async () => {
    const { service, leaderboard, categoryLabel } = await makeService();
    categoryLabel.label.mockReturnValue('Season Final');
    leaderboard.resolveToplist.mockResolvedValueOnce('canned');

    await service.resolve({});

    expect(
      capturedOptions(leaderboard).formatRow?.({
        ...reaversRow,
        name: reaversRow.teamName,
        teamSuffix: ' (Human, Jens)',
        opponentSuffix: ' (Orc, Bob)',
        rank: 1,
      }),
    ).toBe(
      '1. Reikland Reavers (Human, Jens) — 15 SPP — vs Gouged Eye (Orc, Bob) — 2020-03-01, Season Final, Season 1 (Era 3)',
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
        ...reaversRow,
        category: 'normal',
        name: reaversRow.teamName,
        teamSuffix: ' (Human, Jens)',
        opponentSuffix: ' (Orc, Bob)',
        rank: 2,
      }),
    ).toBe(
      '2. Reikland Reavers (Human, Jens) — 15 SPP — vs Gouged Eye (Orc, Bob) — 2020-03-01, Normal, Season 1',
    );
  });
});

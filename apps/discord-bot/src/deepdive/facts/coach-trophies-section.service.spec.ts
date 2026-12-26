import type { CoachHonor } from '@blood-bowl-tracker/game-data-queries';
import { TrophyAwardsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import {
  DEEPDIVE_COACH_TROPHIES_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_TROPHY_CONTEXT_TIMEOUT_MESSAGE,
  DEEPDIVE_COACH_TROPHY_LIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { PlayerContextService } from '../../insights/player-context.service';
import { passthroughPlayerContext } from '../../insights/player-context-mock.test-helpers';
import { TeamContextService } from '../../insights/team-context.service';
import { passthroughTeamContext } from '../../insights/team-context-mock.test-helpers';
import { EraSectionGrouperService } from '../../shared/era-section-grouper.service';
import {
  cannedEraSectionGrouper,
  singleEraSectionGrouper,
} from '../../shared/era-section-grouper-mock.test-helpers';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import { PlayerRowButtonService } from '../player-row-button.service';
import type { CoachDeepdiveSection } from './coach-deepdive-section';
import { CoachTrophiesSectionService } from './coach-trophies-section.service';

const ERA_HEADING = 'Season 4 (2024-01-01 – present)';

const teamHonor: CoachHonor = {
  trophyId: 7,
  trophyName: 'Spike! Cup',
  competitionName: 'Season 4 Major',
  competitionStartDate: '2024-01-15',
  eraId: 20,
  eraName: 'Season 4',
  eraStartDate: '2024-01-01',
  eraEndDate: null,
  teamId: 11,
  teamName: 'Reikland Reavers',
  playerId: null,
  playerName: null,
  playerPositionId: null,
  playerPositionName: null,
  playerIsStarPlayer: null,
};

const playerHonor: CoachHonor = {
  trophyId: 8,
  trophyName: 'MVP',
  competitionName: 'Season 4 Minor',
  competitionStartDate: '2024-02-01',
  eraId: 20,
  eraName: 'Season 4',
  eraStartDate: '2024-01-01',
  eraEndDate: null,
  teamId: 22,
  teamName: 'Gouged Eye',
  playerId: 40,
  playerName: 'Varag',
  playerPositionId: 60,
  playerPositionName: 'Blitzer',
  playerIsStarPlayer: false,
};

const starHonor: CoachHonor = {
  ...playerHonor,
  trophyId: 9,
  trophyName: 'Top Scorer',
  playerId: 41,
  playerName: 'Morg',
  playerPositionId: 61,
  playerPositionName: "Morg 'n' Thorg",
  playerIsStarPlayer: true,
};

interface MakeServiceOptions {
  total: number;
  honors?: CoachHonor[];
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  eraSectionGrouper?: MockProxy<EraSectionGrouperService>;
}

async function makeService({
  total,
  honors = [],
  databaseTimeout = mockDatabaseTimeout(),
  eraSectionGrouper = singleEraSectionGrouper(ERA_HEADING),
}: MakeServiceOptions): Promise<{
  service: CoachTrophiesSectionService;
  trophyAwards: MockProxy<TrophyAwardsQueriesService>;
  teamContext: MockProxy<TeamContextService>;
  playerContext: MockProxy<PlayerContextService>;
}> {
  const trophyAwards = mock<TrophyAwardsQueriesService>();
  trophyAwards.countByCoach.mockResolvedValue(total);
  trophyAwards.listByCoach.mockResolvedValue(honors);
  const teamContext = passthroughTeamContext(' (Human)');
  const playerContext = passthroughPlayerContext(' (Blitzer, Gouged Eye, Orc)');
  const moduleRef = await Test.createTestingModule({
    providers: [
      CoachTrophiesSectionService,
      PlayerRowButtonService,
      NumberFormatterService,
      { provide: TrophyAwardsQueriesService, useValue: trophyAwards },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: TeamContextService, useValue: teamContext },
      { provide: PlayerContextService, useValue: playerContext },
      { provide: EraSectionGrouperService, useValue: eraSectionGrouper },
    ],
  }).compile();
  return {
    service: moduleRef.get(CoachTrophiesSectionService),
    trophyAwards,
    teamContext,
    playerContext,
  };
}

/** Narrows a successful build result; fails the test on a timeout string. */
function asSection(
  result: CoachDeepdiveSection | string,
): CoachDeepdiveSection {
  if (typeof result === 'string') {
    throw new Error(`expected a section, got timeout message: ${result}`);
  }
  return result;
}

describe('CoachTrophiesSectionService', () => {
  it('returns an empty section and skips the list query when the coach has no trophies', async () => {
    const { service, trophyAwards } = await makeService({ total: 0 });

    await expect(service.build(7)).resolves.toEqual({ lines: [], entries: [] });
    expect(trophyAwards.countByCoach).toHaveBeenCalledWith(7);
    expect(trophyAwards.listByCoach).not.toHaveBeenCalled();
  });

  it('returns an empty section when the list comes back empty despite a nonzero total', async () => {
    const { service } = await makeService({ total: 2, honors: [] });

    await expect(service.build(7)).resolves.toEqual({ lines: [], entries: [] });
  });

  it('heads the rows with the era and names the team or the player as recipient', async () => {
    const { service, trophyAwards } = await makeService({
      total: 2,
      honors: [teamHonor, playerHonor],
    });

    const section = asSection(await service.build(7));

    expect(section.lines).toEqual([
      `${ERA_HEADING} trophies:`,
      'Season 4 Major (Spike! Cup): Reikland Reavers (Human)',
      'Season 4 Minor (MVP): Varag (Blitzer, Gouged Eye, Orc)',
    ]);
    expect(trophyAwards.listByCoach).toHaveBeenCalledWith(7, 20);
  });

  it('looks up the race for team honors and position, team and race for player honors', async () => {
    const { service, teamContext, playerContext } = await makeService({
      total: 2,
      honors: [teamHonor, playerHonor],
    });

    await service.build(7);

    const [teamRows, teamIdOf, teamOptions] = defined(
      teamContext.attachSuffixes.mock.calls[0],
    );
    expect(teamRows).toEqual([teamHonor]);
    expect(teamIdOf(teamHonor)).toBe(11);
    expect(teamOptions).toEqual({ includeRace: true, includeCoach: false });

    const [playerRows, playerIdOf, playerOptions] = defined(
      playerContext.attachSuffixes.mock.calls[0],
    );
    expect(playerRows).toEqual([playerHonor]);
    expect(playerIdOf(playerHonor)).toBe(40);
    expect(playerOptions).toEqual({
      includePosition: true,
      includeTeam: true,
      includeRace: true,
      includeEra: false,
      includeCoach: false,
    });
  });

  it('skips the player lookup when every honor is a team award', async () => {
    const { service, playerContext } = await makeService({
      total: 1,
      honors: [teamHonor],
    });

    await service.build(7);

    expect(playerContext.attachSuffixes).not.toHaveBeenCalled();
  });

  it('skips the team lookup when every honor is a player award', async () => {
    const { service, teamContext } = await makeService({
      total: 1,
      honors: [playerHonor],
    });

    await service.build(7);

    expect(teamContext.attachSuffixes).not.toHaveBeenCalled();
  });

  it('separates era sections with a blank line, in the order they were grouped', async () => {
    const olderHonor: CoachHonor = {
      ...teamHonor,
      trophyId: 5,
      competitionName: 'Season 2 Major',
      eraId: 19,
      eraName: 'Season 2',
    };
    const { service } = await makeService({
      total: 2,
      honors: [teamHonor, olderHonor],
      eraSectionGrouper: cannedEraSectionGrouper([
        { eraHeading: ERA_HEADING, rows: [teamHonor] },
        {
          eraHeading: 'Season 2 (2016-01-01 – 2019-12-31)',
          rows: [olderHonor],
        },
      ]),
    });

    const section = asSection(await service.build(7));

    expect(section.lines).toEqual([
      `${ERA_HEADING} trophies:`,
      'Season 4 Major (Spike! Cup): Reikland Reavers (Human)',
      '',
      'Season 2 (2016-01-01 – 2019-12-31) trophies:',
      'Season 2 Major (Spike! Cup): Reikland Reavers (Human)',
    ]);
  });

  it('appends the exact number of honors not shown', async () => {
    const { service } = await makeService({
      total: 1234,
      honors: [teamHonor],
    });

    const section = asSection(await service.build(7));

    expect(section.lines.at(-1)).toBe('…and 1,233 more not shown.');
  });

  it('adds no overflow note when every honor is shown', async () => {
    const { service } = await makeService({ total: 1, honors: [teamHonor] });

    const section = asSection(await service.build(7));

    expect(section.lines).toEqual([
      `${ERA_HEADING} trophies:`,
      'Season 4 Major (Spike! Cup): Reikland Reavers (Human)',
    ]);
  });

  it('renders a recipient without a suffix when the context lookup returns nothing', async () => {
    const { service, teamContext } = await makeService({
      total: 1,
      honors: [teamHonor],
    });
    teamContext.attachSuffixes.mockResolvedValue([]);

    const section = asSection(await service.build(7));

    expect(section.lines.at(-1)).toBe(
      'Season 4 Major (Spike! Cup): Reikland Reavers',
    );
  });

  it('offers a trophy button per honor, plus the player or star player for player awards', async () => {
    const { service } = await makeService({
      total: 3,
      honors: [teamHonor, playerHonor, starHonor],
    });

    const section = asSection(await service.build(7));

    expect(section.entries).toEqual([
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '7',
        label: 'Spike! Cup',
      },
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '8',
        label: 'MVP',
      },
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '40',
        label: 'Varag',
      },
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '9',
        label: 'Top Scorer',
      },
      {
        customIdPrefix: STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '61',
        label: "Morg 'n' Thorg",
      },
    ]);
  });

  it('returns the trophies timeout message when the count times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service, trophyAwards } = await makeService({
      total: 2,
      honors: [teamHonor],
      databaseTimeout,
    });

    await expect(service.build(7)).resolves.toBe(
      DEEPDIVE_COACH_TROPHIES_TIMEOUT_MESSAGE,
    );
    expect(trophyAwards.listByCoach).not.toHaveBeenCalled();
  });

  it('returns the trophies timeout message when the list times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      total: 2,
      honors: [teamHonor],
      databaseTimeout,
    });

    await expect(service.build(7)).resolves.toBe(
      DEEPDIVE_COACH_TROPHY_LIST_TIMEOUT_MESSAGE,
    );
  });

  it('returns the team-context timeout message when the team lookup times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // run() call order: count, list, team context, player context. The two
    // passthroughs let count and list through; the stubbed call is team context.
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service, playerContext } = await makeService({
      total: 2,
      honors: [teamHonor, playerHonor],
      databaseTimeout,
    });

    await expect(service.build(7)).resolves.toBe(
      DEEPDIVE_COACH_TROPHY_CONTEXT_TIMEOUT_MESSAGE,
    );
    expect(playerContext.attachSuffixes).not.toHaveBeenCalled();
  });

  it('returns the team-context timeout message when the player lookup times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // run() call order: count, list, team context, player context. The three
    // passthroughs let count, list and team context through; the stubbed call
    // is player context.
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      total: 2,
      honors: [teamHonor, playerHonor],
      databaseTimeout,
    });

    await expect(service.build(7)).resolves.toBe(
      DEEPDIVE_COACH_TROPHY_CONTEXT_TIMEOUT_MESSAGE,
    );
  });
});

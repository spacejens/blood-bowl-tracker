import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import type { EntityComponentEntry } from '../../entity-components.service';
import { entityComponentsMock } from '../../entity-components-mock.test-helpers';
import type { LeaderboardService } from '../../insights/leaderboard.service';
import {
  ERA_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import {
  EMPTY_SECTION,
  makeCoaches,
  makeService,
  recentTeamsSectionMock,
  trophiesSectionMock,
} from './coach-deepdive.test-helpers';

const trophyEntry: EntityComponentEntry = {
  customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
  entityId: '7',
  label: 'Spike! Cup',
};
const playerEntry: EntityComponentEntry = {
  customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  entityId: '40',
  label: 'Varag',
};
const reaversEntry: EntityComponentEntry = {
  customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
  entityId: '11',
  label: 'Reikland Reavers',
};
const gougedEyeEntry: EntityComponentEntry = {
  customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
  entityId: '22',
  label: 'Gouged Eye',
};
const eraEntry: EntityComponentEntry = {
  customIdPrefix: ERA_BUTTON_CUSTOM_ID_PREFIX,
  entityId: '4',
  label: 'BB2020',
};

/** One top team, Reikland Reavers (id 11), ranked first. */
function rankedLeaderboard(): MockProxy<LeaderboardService> {
  const leaderboard = mock<LeaderboardService>();
  const rows = [{ id: 11, name: 'Reikland Reavers', count: 12, rank: 1 }];
  leaderboard.topRanksWithTies.mockReturnValue({
    rows,
    truncatedCount: 0,
    tieGroupOpenEnded: false,
  });
  return leaderboard;
}

function playedCoach(): ReturnType<typeof makeCoaches> {
  return makeCoaches({
    coach: { id: 1, name: 'Roze Madder' },
    eras: [{ id: 4, name: 'BB2020' }],
    span: { start: '2021-09-01', end: '2024-05-01' },
    topTeams: [{ id: 11, name: 'Reikland Reavers', count: 12 }],
  });
}

async function descriptionOf(reply: Promise<unknown>): Promise<string> {
  const result = (await reply) as { embeds: { description: string }[] };
  return defined(result.embeds[0]).description;
}

describe('CoachDeepdiveService sections', () => {
  it('renders trophies, then recent teams, then top teams, each after a blank line', async () => {
    const { service, trophiesSection, recentTeamsSection } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      trophiesSection: trophiesSectionMock({
        lines: ['Season 4 trophies:', 'Major (Spike! Cup): Reikland Reavers'],
        entries: [trophyEntry],
      }),
      recentTeamsSection: recentTeamsSectionMock({
        lines: ['Recent teams:', 'Gouged Eye — 2024-05-01'],
        entries: [gougedEyeEntry],
      }),
    });

    await expect(descriptionOf(service.resolve(1))).resolves.toBe(
      [
        'Eras: BB2020',
        'Career: 2021-09-01 – 2024-05-01',
        '',
        'Season 4 trophies:',
        'Major (Spike! Cup): Reikland Reavers',
        '',
        'Recent teams:',
        'Gouged Eye — 2024-05-01',
        '',
        'Top teams by matches played:',
        '1. Reikland Reavers — 12',
      ].join('\n'),
    );
    expect(trophiesSection.build).toHaveBeenCalledWith(1);
    expect(recentTeamsSection.build).toHaveBeenCalledWith(1);
  });

  it('omits the trophy block entirely when the section is empty', async () => {
    const { service } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      recentTeamsSection: recentTeamsSectionMock({
        lines: ['Recent teams:', 'Reikland Reavers — 2024-05-01'],
        entries: [reaversEntry],
      }),
    });

    await expect(descriptionOf(service.resolve(1))).resolves.toBe(
      [
        'Eras: BB2020',
        'Career: 2021-09-01 – 2024-05-01',
        '',
        'Recent teams:',
        'Reikland Reavers — 2024-05-01',
        '',
        'Top teams by matches played:',
        '1. Reikland Reavers — 12',
      ].join('\n'),
    );
  });

  it('keeps the existing layout when both sections are empty', async () => {
    const { service } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      trophiesSection: trophiesSectionMock(EMPTY_SECTION),
      recentTeamsSection: recentTeamsSectionMock(EMPTY_SECTION),
    });

    await expect(descriptionOf(service.resolve(1))).resolves.toBe(
      [
        'Eras: BB2020',
        'Career: 2021-09-01 – 2024-05-01',
        '',
        'Top teams by matches played:',
        '1. Reikland Reavers — 12',
      ].join('\n'),
    );
  });

  it('orders buttons trophies, recent teams not among the top teams, top teams, eras', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: undefined,
    });
    const { service } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      entityComponents,
      trophiesSection: trophiesSectionMock({
        lines: ['Season 4 trophies:'],
        entries: [trophyEntry, playerEntry],
      }),
      recentTeamsSection: recentTeamsSectionMock({
        lines: ['Recent teams:'],
        entries: [gougedEyeEntry, reaversEntry],
      }),
    });

    await service.resolve(1);

    // Reikland Reavers (11) is both a recent team and a top team, so it is
    // offered once, in the top-teams position.
    const [entries] = defined(
      entityComponents.buildEntityComponents.mock.calls[0],
    );
    expect(entries).toEqual([
      trophyEntry,
      playerEntry,
      gougedEyeEntry,
      reaversEntry,
      eraEntry,
    ]);
  });

  it('replies with the trophies section timeout message and skips recent teams', async () => {
    const { service, recentTeamsSection } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      trophiesSection: trophiesSectionMock('trophies timed out'),
    });

    await expect(service.resolve(1)).resolves.toBe('trophies timed out');
    expect(recentTeamsSection.build).not.toHaveBeenCalled();
  });

  it('replies with the recent-teams section timeout message', async () => {
    const { service } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      recentTeamsSection: recentTeamsSectionMock('recent teams timed out'),
    });

    await expect(service.resolve(1)).resolves.toBe('recent teams timed out');
  });

  it('builds neither section for a coach with no matches', async () => {
    const { service, trophiesSection, recentTeamsSection } = await makeService({
      coaches: makeCoaches({ coach: { id: 1, name: 'Roze Madder' } }),
    });

    await service.resolve(1);

    expect(trophiesSection.build).not.toHaveBeenCalled();
    expect(recentTeamsSection.build).not.toHaveBeenCalled();
  });

  it('truncates a worst-case description to the embed description limit', async () => {
    const longRow = 'x'.repeat(200);
    const { service } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      trophiesSection: trophiesSectionMock({
        lines: [
          'Season 4 trophies:',
          ...Array.from({ length: 25 }, () => longRow),
        ],
        entries: [],
      }),
      recentTeamsSection: recentTeamsSectionMock({
        lines: ['Recent teams:', ...Array.from({ length: 5 }, () => longRow)],
        entries: [],
      }),
    });

    const description = await descriptionOf(service.resolve(1));

    expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(
      description.startsWith(
        'Eras: BB2020\nCareer: 2021-09-01 – 2024-05-01\n\nSeason 4 trophies:\n',
      ),
    ).toBe(true);
    expect(description.endsWith('…')).toBe(true);
  });

  /**
   * Resolves the coach embed description with one trophy row of `rowLength`
   * characters; every other part of the description is fixed.
   */
  async function descriptionWithTrophyRow(rowLength: number): Promise<string> {
    const { service } = await makeService({
      coaches: playedCoach(),
      leaderboard: rankedLeaderboard(),
      trophiesSection: trophiesSectionMock({
        lines: ['Season 4 trophies:', 'x'.repeat(rowLength)],
        entries: [],
      }),
    });
    return descriptionOf(service.resolve(1));
  }

  it('leaves a description of exactly the limit untouched', async () => {
    const fixedLength = (await descriptionWithTrophyRow(0)).length;
    const padding = MAX_DESCRIPTION_LENGTH - fixedLength;

    const description = await descriptionWithTrophyRow(padding);

    expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(description.endsWith('…')).toBe(false);
    expect(description).toContain('x'.repeat(padding));
  });

  it('truncates a description one character over the limit', async () => {
    const fixedLength = (await descriptionWithTrophyRow(0)).length;
    const padding = MAX_DESCRIPTION_LENGTH - fixedLength + 1;

    const description = await descriptionWithTrophyRow(padding);

    expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(description.endsWith('…')).toBe(true);
    expect(description).not.toContain('1. Reikland Reavers — 12');
  });
});

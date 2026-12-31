import type { CompetitionTrophyAward } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { entityComponentsMock } from '../../entity-components-mock.test-helpers';
import type { PlayerContextService } from '../../insights/player-context.service';
import type { TeamContextService } from '../../insights/team-context.service';
import {
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import {
  competitionHeader,
  makeCompetitions,
  makeService,
  makeTrophyAwards,
  playerAward,
  teamAward,
} from './competition-deepdive.test-helpers';
import { makePlayerRowButton } from './team-deepdive.test-helpers';

interface Reply {
  embeds: { description: string }[];
}

describe('CompetitionDeepdiveService award rendering', () => {
  it('appends the overflow note as the last line of the description', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: '…and 4 more without a link.',
    });
    const { service } = await makeService({
      competitions: makeCompetitions({
        competition: competitionHeader(),
        teams: [],
      }),
      trophyAwards: makeTrophyAwards([teamAward()]),
      entityComponents,
    });

    const result = (await service.resolve(1)) as unknown as Reply;

    expect(result.embeds[0]?.description.split('\n').at(-1)).toBe(
      '…and 4 more without a link.',
    );
  });

  it('renders award recipients without a suffix when no context was attached', async () => {
    const teamContext = mock<TeamContextService>();
    teamContext.attachSuffixes.mockResolvedValue([]);
    const playerContext = mock<PlayerContextService>();
    playerContext.attachSuffixes.mockResolvedValue([]);
    const { service } = await makeService({
      competitions: makeCompetitions({
        competition: competitionHeader(),
        teams: [],
      }),
      trophyAwards: makeTrophyAwards([teamAward(), playerAward()]),
      teamContext,
      playerContext,
    });

    const result = (await service.resolve(1)) as unknown as Reply;

    const lines = defined(result.embeds[0]).description.split('\n');
    expect(lines).toContain('Season Gold: Gouged Eye');
    expect(lines).toContain('Most Valuable Player: Griff Oberwald');
  });

  it.each<[string, Partial<CompetitionTrophyAward>]>([
    ['a team-kind award that also names a player', { recipientKind: 'team' }],
    ['a player-kind award with a null playerId', { playerId: null }],
    ['a player-kind award with a null playerName', { playerName: null }],
  ])('treats %s as a team award', async (_label, overrides) => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: undefined,
    });
    const playerRowButton = makePlayerRowButton();
    const { service } = await makeService({
      competitions: makeCompetitions({
        competition: competitionHeader(),
        teams: [],
      }),
      trophyAwards: makeTrophyAwards([playerAward(overrides)]),
      entityComponents,
      playerRowButton,
    });

    const result = (await service.resolve(1)) as unknown as Reply;

    expect(result.embeds[0]?.description.split('\n')).toContain(
      'Most Valuable Player: Reikland Reavers',
    );
    expect(playerRowButton.buildPlayerRowButton).not.toHaveBeenCalled();
    const [entries] = defined(
      entityComponents.buildEntityComponents.mock.calls[0],
    );
    expect(entries).toContainEqual({
      customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
      entityId: '9',
      label: 'Reikland Reavers',
    });
  });

  it.each<[string, Partial<CompetitionTrophyAward>]>([
    ['position id', { playerPositionId: null }],
    ['position name', { playerPositionName: null }],
    ['star-player flag', { playerIsStarPlayer: null }],
  ])(
    'links a player award with a missing %s to the team instead',
    async (_label, overrides) => {
      const entityComponents = entityComponentsMock();
      entityComponents.buildEntityComponents.mockResolvedValue({
        components: [],
        overflowNote: undefined,
      });
      const playerRowButton = makePlayerRowButton();
      const { service } = await makeService({
        competitions: makeCompetitions({
          competition: competitionHeader(),
          teams: [],
        }),
        trophyAwards: makeTrophyAwards([playerAward(overrides)]),
        entityComponents,
        playerRowButton,
      });

      const result = (await service.resolve(1)) as unknown as Reply;

      expect(result.embeds[0]?.description.split('\n')).toContain(
        'Most Valuable Player: Griff Oberwald',
      );
      expect(playerRowButton.buildPlayerRowButton).not.toHaveBeenCalled();
      const [entries] = defined(
        entityComponents.buildEntityComponents.mock.calls[0],
      );
      expect(entries).toContainEqual({
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '9',
        label: 'Reikland Reavers',
      });
    },
  );

  it('labels a trophy shared by several awards with the first award’s name', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: undefined,
    });
    const { service } = await makeService({
      competitions: makeCompetitions({
        competition: competitionHeader(),
        teams: [],
      }),
      trophyAwards: makeTrophyAwards([
        teamAward(),
        teamAward({ teamId: 9, trophyName: 'Renamed Gold' }),
      ]),
      entityComponents,
    });

    await service.resolve(1);

    const [entries] = defined(
      entityComponents.buildEntityComponents.mock.calls[0],
    );
    expect(
      entries.filter(
        (entry) => entry.customIdPrefix === TROPHY_BUTTON_CUSTOM_ID_PREFIX,
      ),
    ).toEqual([
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '70',
        label: 'Season Gold',
      },
    ]);
  });
});

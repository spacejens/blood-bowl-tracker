import {
  CompetitionGroupsQueriesService,
  LeaguesQueriesService,
  TrophiesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { ButtonStyle, ComponentType } from 'discord.js';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import { EntityComponentsService } from '../../entity-components.service';
import {
  entityComponentsMock,
  STUB_BUTTON_EMOJI,
} from '../../entity-components-mock.test-helpers';
import {
  DEEPDIVE_LEAGUE_COMPETITION_GROUPS_TIMEOUT_MESSAGE,
  DEEPDIVE_LEAGUE_NO_COMPETITION_GROUPS_MESSAGE,
  DEEPDIVE_LEAGUE_NO_TROPHIES_MESSAGE,
  DEEPDIVE_LEAGUE_NOT_FOUND_MESSAGE,
  DEEPDIVE_LEAGUE_TIMEOUT_MESSAGE,
  DEEPDIVE_LEAGUE_TROPHIES_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { LeagueDeepdiveService } from './league-deepdive.service';

interface LeagueHeader {
  id: number;
  name: string;
}
interface Trophy {
  id: number;
  name: string;
  sortOrder: number;
}
interface Group {
  id: number;
  name: string;
}

function makeLeagues(
  league: LeagueHeader | undefined,
): MockProxy<LeaguesQueriesService> {
  const leagues = mock<LeaguesQueriesService>();

  leagues.findById.mockResolvedValue(league);
  return leagues;
}

function makeTrophies(rows: Trophy[]): MockProxy<TrophiesQueriesService> {
  const trophies = mock<TrophiesQueriesService>();

  trophies.listByLeague.mockResolvedValue(rows);
  return trophies;
}

function makeGroups(rows: Group[]): MockProxy<CompetitionGroupsQueriesService> {
  const competitionGroups = mock<CompetitionGroupsQueriesService>();

  competitionGroups.listByLeague.mockResolvedValue(rows);
  return competitionGroups;
}

async function makeService(options: {
  leagues: MockProxy<LeaguesQueriesService>;
  trophies?: MockProxy<TrophiesQueriesService>;
  competitionGroups?: MockProxy<CompetitionGroupsQueriesService>;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  entityComponents?: MockProxy<EntityComponentsService>;
}): Promise<{
  service: LeagueDeepdiveService;
  databaseTimeout: MockProxy<DatabaseTimeoutService>;
  entityComponents: MockProxy<EntityComponentsService>;
}> {
  const {
    leagues,
    trophies = makeTrophies([]),
    competitionGroups = makeGroups([]),
    databaseTimeout = mockDatabaseTimeout(),
    entityComponents = mock<EntityComponentsService>(),
  } = options;

  entityComponents.buildEntityComponents.mockResolvedValue({
    components: [],
    overflowNote: undefined,
  });
  entityComponents.getEmojiForPrefix.mockReturnValue('🏛️');

  const moduleRef = await Test.createTestingModule({
    providers: [
      LeagueDeepdiveService,
      { provide: LeaguesQueriesService, useValue: leagues },
      { provide: CompetitionGroupsQueriesService, useValue: competitionGroups },
      { provide: TrophiesQueriesService, useValue: trophies },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
    ],
  }).compile();

  return {
    service: moduleRef.get(LeagueDeepdiveService),
    databaseTimeout,
    entityComponents,
  };
}

describe('LeagueDeepdiveService', () => {
  it('renders the league header, its groups and its own trophies', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    const entityComponents = mock<EntityComponentsService>();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: undefined,
    });
    entityComponents.getEmojiForPrefix.mockReturnValue('🏛️');
    const { service } = await makeService({
      leagues: makeLeagues({ id: 7, name: 'tLoEG' }),
      trophies: makeTrophies([
        { id: 3, name: 'Legendary Player', sortOrder: 300 },
      ]),
      competitionGroups: makeGroups([
        { id: 1, name: 'Major Season' },
        { id: 2, name: 'Chaos Cup' },
      ]),
      databaseTimeout,
      entityComponents,
    });

    const reply = await service.resolve(7);

    expect(reply).toMatchObject({
      embeds: [{ title: '🏛️ tLoEG' }],
    });
    const description = defined(
      (reply as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toBe(
      'Trophies:\nLegendary Player\n\nCompetition groups:\nMajor Season\nChaos Cup',
    );
    expect(reply).not.toHaveProperty('components');
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: 'deepdive:competition-group:',
        entityId: '1',
        label: 'Major Season',
      },
      {
        customIdPrefix: 'deepdive:competition-group:',
        entityId: '2',
        label: 'Chaos Cup',
      },
      {
        customIdPrefix: 'deepdive:trophy:',
        entityId: '3',
        label: 'Legendary Player',
      },
    ]);
  });

  it('reports no such league', async () => {
    const { service } = await makeService({
      leagues: makeLeagues(undefined),
    });

    expect(await service.resolve(7)).toBe(DEEPDIVE_LEAGUE_NOT_FOUND_MESSAGE);
  });

  it('reports a header timeout', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      leagues: makeLeagues({ id: 7, name: 'tLoEG' }),
      databaseTimeout,
    });

    expect(await service.resolve(7)).toBe(DEEPDIVE_LEAGUE_TIMEOUT_MESSAGE);
  });

  it('reports a trophies timeout', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (_work, fallback) => fallback);
    const { service } = await makeService({
      leagues: makeLeagues({ id: 7, name: 'tLoEG' }),
      databaseTimeout,
    });

    expect(await service.resolve(7)).toBe(
      DEEPDIVE_LEAGUE_TROPHIES_TIMEOUT_MESSAGE,
    );
  });

  it('reports a competition groups timeout', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (_work, fallback) => fallback);
    const { service } = await makeService({
      leagues: makeLeagues({ id: 7, name: 'tLoEG' }),
      trophies: makeTrophies([]),
      databaseTimeout,
    });

    expect(await service.resolve(7)).toBe(
      DEEPDIVE_LEAGUE_COMPETITION_GROUPS_TIMEOUT_MESSAGE,
    );
  });

  it('includes components and the overflow note when entries did not fit', async () => {
    const entityComponents = entityComponentsMock();
    const { service } = await makeService({
      leagues: makeLeagues({ id: 7, name: 'tLoEG' }),
      trophies: makeTrophies([
        { id: 3, name: 'Legendary Player', sortOrder: 300 },
      ]),
      competitionGroups: makeGroups([{ id: 1, name: 'Major Season' }]),
      entityComponents,
    });
    const components = [
      {
        type: ComponentType.ActionRow as const,
        components: [
          {
            type: ComponentType.Button as const,
            style: ButtonStyle.Primary as const,
            label: 'Legendary Player',
            custom_id: 'deepdive:trophy:3',
            emoji: STUB_BUTTON_EMOJI,
          },
        ],
      },
    ];
    entityComponents.buildEntityComponents.mockResolvedValue({
      components,
      overflowNote: '…and 3 more without a link.',
    });

    const reply = await service.resolve(7);

    expect(reply).toMatchObject({ components });
    const description = defined(
      (reply as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toBe(
      'Trophies:\nLegendary Player\n\nCompetition groups:\nMajor Season\n…and 3 more without a link.',
    );
  });

  it('says so when the league has no trophies and no groups', async () => {
    const entityComponents = mock<EntityComponentsService>();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: undefined,
    });
    entityComponents.getEmojiForPrefix.mockReturnValue('🏛️');
    const { service } = await makeService({
      leagues: makeLeagues({ id: 7, name: 'tLoEG' }),
      trophies: makeTrophies([]),
      competitionGroups: makeGroups([]),
      entityComponents,
    });

    const reply = await service.resolve(7);

    const description = defined(
      (reply as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain(DEEPDIVE_LEAGUE_NO_TROPHIES_MESSAGE);
    expect(description).toContain(
      DEEPDIVE_LEAGUE_NO_COMPETITION_GROUPS_MESSAGE,
    );
  });
});

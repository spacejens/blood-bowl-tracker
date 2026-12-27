import type { FactScope } from '@blood-bowl-tracker/game-data';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { TrophiesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { ComponentType } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import { TROPHY_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { EntityComponentsService } from '../../entity-components.service';
import {
  entityComponentsMock,
  nullEntityComponents,
  type ObservableEntityComponents,
  realEntityComponents,
} from '../../entity-components-mock.test-helpers';
import {
  TROPHIES_LIST_NO_DATA_MESSAGE,
  TROPHIES_LIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { ListDescriptionService } from '../../shared/list-description.service';
import { expectTimeoutFallback } from './toplist.test-helpers';
import { TrophiesListService } from './trophies-list.service';

interface TrophyRow {
  id: number;
  name: string;
  sortOrder: number;
  competitionGroupId: number | null;
  competitionGroupName: string | null;
  leagueId: number | null;
  leagueName: string | null;
}

let databaseTimeout: MockProxy<DatabaseTimeoutService>;

beforeEach(() => {
  databaseTimeout = mockDatabaseTimeout();
  // Tests that need the timeout branch override this per-call.
});

async function realListDescription(): Promise<ListDescriptionService> {
  const moduleRef = await Test.createTestingModule({
    providers: [ListDescriptionService],
  }).compile();
  return moduleRef.get(ListDescriptionService);
}

async function makeServiceFromTrophies(
  trophies: TrophiesQueriesService,
  givenEntityComponents?: ObservableEntityComponents,
): Promise<TrophiesListService> {
  const entityComponents =
    givenEntityComponents ?? (await realEntityComponents());
  const moduleRef = await Test.createTestingModule({
    providers: [
      TrophiesListService,
      { provide: TrophiesQueriesService, useValue: trophies },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      {
        provide: ListDescriptionService,
        // Pure, dependency-free formatter — its own truncation rules are
        // covered by list-description.service.spec.ts.
        useValue: await realListDescription(),
      },
    ],
  }).compile();
  return moduleRef.get(TrophiesListService);
}

async function makeService(
  rows: TrophyRow[],
  entityComponents?: ObservableEntityComponents,
): Promise<TrophiesListService> {
  const trophies = mock<TrophiesQueriesService>();

  trophies.listAllWithLeague.mockResolvedValue(rows);
  return makeServiceFromTrophies(trophies, entityComponents);
}

describe('TrophiesListService.resolve', () => {
  it('returns the empty-state embed when there are no trophies', async () => {
    const result = await (await makeService([])).resolve(FACT_SCOPE_ALL_TIME);
    expect(result).toEqual({
      embeds: [
        { title: 'Trophies', description: TROPHIES_LIST_NO_DATA_MESSAGE },
      ],
    });
  });

  it('renders a single trophy with its group and a deepdive button', async () => {
    const entityComponents = await realEntityComponents();
    const service = await makeService(
      [
        {
          id: 1,
          name: 'Chaos Cup',
          sortOrder: 10,
          competitionGroupId: 3,
          competitionGroupName: 'Chaos Cup',
          leagueId: null,
          leagueName: null,
        },
      ],
      entityComponents,
    );
    const result = await service.resolve(FACT_SCOPE_ALL_TIME);
    expect(result).toEqual({
      embeds: [
        {
          title: 'Trophies',
          description: 'Chaos Cup (Chaos Cup)',
        },
      ],
      components: [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: 'Chaos Cup',
              custom_id: `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}1`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
          ],
        },
      ],
    });
  });

  it('on equal sort orders, orders trophies by competition group, then by trophy name', async () => {
    const entityComponents = await realEntityComponents();
    const service = await makeService(
      [
        // deliberately scrambled input order
        {
          id: 4,
          name: '2nd',
          sortOrder: 10,
          competitionGroupId: 2,
          competitionGroupName: 'Minor Season',
          leagueId: null,
          leagueName: null,
        },
        {
          id: 2,
          name: '2nd',
          sortOrder: 10,
          competitionGroupId: 1,
          competitionGroupName: 'Major Season',
          leagueId: null,
          leagueName: null,
        },
        {
          id: 5,
          name: 'Chaos Cup',
          sortOrder: 10,
          competitionGroupId: 3,
          competitionGroupName: 'Chaos Cup',
          leagueId: null,
          leagueName: null,
        },
        {
          id: 1,
          name: '1st',
          sortOrder: 10,
          competitionGroupId: 1,
          competitionGroupName: 'Major Season',
          leagueId: null,
          leagueName: null,
        },
        {
          id: 3,
          name: '1st',
          sortOrder: 10,
          competitionGroupId: 2,
          competitionGroupName: 'Minor Season',
          leagueId: null,
          leagueName: null,
        },
      ],
      entityComponents,
    );
    const result = await service.resolve(FACT_SCOPE_ALL_TIME);
    expect(result).toEqual({
      embeds: [
        {
          title: 'Trophies',
          description: [
            // groups alphabetical: Chaos Cup < Major Season < Minor Season
            'Chaos Cup (Chaos Cup)',
            // within a group, trophy name breaks the tie
            '1st (Major Season)',
            '2nd (Major Season)',
            '1st (Minor Season)',
            '2nd (Minor Season)',
          ].join('\n'),
        },
      ],
      components: [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: 'Chaos Cup',
              custom_id: `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}5`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: '1st',
              custom_id: `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}1`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: '2nd',
              custom_id: `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}2`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: '1st',
              custom_id: `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}3`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: '2nd',
              custom_id: `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}4`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
          ],
        },
      ],
    });
  });

  it('falls back to the stunned message when the trophy query times out', async () => {
    // The real timeout race is DatabaseTimeoutService's own responsibility
    // (covered by database-timeout.service.spec.ts); here databaseTimeout is a
    // mock, so this stubs its timeout branch directly rather than waiting on a
    // real timer.
    stubDatabaseTimeoutOnce(databaseTimeout);
    await expectTimeoutFallback(
      async (trophies: TrophiesQueriesService) =>
        (await makeServiceFromTrophies(trophies)).resolve(FACT_SCOPE_ALL_TIME),
      () => {
        const trophies = mock<TrophiesQueriesService>();

        trophies.listAllWithLeague.mockReturnValue(
          new Promise(() => undefined),
        );
        return trophies;
      },
      TROPHIES_LIST_TIMEOUT_MESSAGE,
    );
  });

  // The underlying cap/chunk/select logic is exercised in
  // entity-components.service.spec.ts. Here we only assert that
  // TrophiesListService hands EntityComponentsService one entry per trophy, in
  // the same order used for the embed text, labelled with the trophy name
  // alone (no group suffix).
  it('hands one entry per trophy to EntityComponentsService, in display order', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: undefined,
    });
    const service = await makeService(
      [
        {
          id: 2,
          name: 'Second',
          sortOrder: 10,
          competitionGroupId: 9,
          competitionGroupName: 'Zeta Group',
          leagueId: null,
          leagueName: null,
        },
        {
          id: 1,
          name: 'First',
          sortOrder: 10,
          competitionGroupId: 8,
          competitionGroupName: 'Alpha Group',
          leagueId: null,
          leagueName: null,
        },
      ],
      entityComponents,
    );
    await service.resolve(FACT_SCOPE_ALL_TIME);
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'First',
      },
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '2',
        label: 'Second',
      },
    ]);
  });

  it('appends the overflow note when some trophies got no link', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: '…and 3 more without a link.',
    });
    const service = await makeService(
      [
        {
          id: 1,
          name: 'Chaos Cup',
          sortOrder: 10,
          competitionGroupId: 3,
          competitionGroupName: 'Chaos Cup',
          leagueId: null,
          leagueName: null,
        },
      ],
      entityComponents,
    );
    const result = (await service.resolve(FACT_SCOPE_ALL_TIME)) as {
      embeds: { description: string }[];
    };
    expect(result.embeds[0]?.description).toBe(
      'Chaos Cup (Chaos Cup)\n…and 3 more without a link.',
    );
  });

  it('passes the league scope through to the query', async () => {
    const trophies = mock<TrophiesQueriesService>();

    trophies.listAllWithLeague.mockResolvedValue([]);
    const service = await makeServiceFromTrophies(trophies);
    const scope: FactScope = { leagueId: 7 };
    await service.resolve(scope);
    expect(trophies.listAllWithLeague).toHaveBeenCalledWith(scope);
  });

  it('orders trophies by sort order across scopes, before scope name and trophy name', async () => {
    const service = await makeService([
      {
        id: 1,
        name: 'Major Bronze',
        sortOrder: 30,
        competitionGroupId: 1,
        competitionGroupName: 'Major Season',
        leagueId: null,
        leagueName: null,
      },
      {
        id: 2,
        name: 'Major Gold',
        sortOrder: 10,
        competitionGroupId: 1,
        competitionGroupName: 'Major Season',
        leagueId: null,
        leagueName: null,
      },
      {
        id: 3,
        name: 'Major Silver',
        sortOrder: 20,
        competitionGroupId: 1,
        competitionGroupName: 'Major Season',
        leagueId: null,
        leagueName: null,
      },
      {
        id: 4,
        name: 'Chaos Cup',
        sortOrder: 120,
        competitionGroupId: 3,
        competitionGroupName: 'Chaos Cup',
        leagueId: null,
        leagueName: null,
      },
    ]);
    const result = await service.resolve(FACT_SCOPE_ALL_TIME);
    expect(
      (result as { embeds: { description: string }[] }).embeds[0]?.description,
    ).toBe(
      [
        // sort order outranks scope name: Chaos Cup's scope sorts first
        // alphabetically, but its sort order is the highest
        'Major Gold (Major Season)',
        'Major Silver (Major Season)',
        'Major Bronze (Major Season)',
        'Chaos Cup (Chaos Cup)',
      ].join('\n'),
    );
  });

  it('falls back to trophy name between trophies sharing a sort order', async () => {
    const service = await makeService([
      {
        id: 1,
        name: 'Zeta',
        sortOrder: 2000,
        competitionGroupId: 1,
        competitionGroupName: 'Major Season',
        leagueId: null,
        leagueName: null,
      },
      {
        id: 2,
        name: 'Alpha',
        sortOrder: 2000,
        competitionGroupId: 1,
        competitionGroupName: 'Major Season',
        leagueId: null,
        leagueName: null,
      },
    ]);
    const result = await service.resolve(FACT_SCOPE_ALL_TIME);
    expect(
      (result as { embeds: { description: string }[] }).embeds[0]?.description,
    ).toBe(['Alpha (Major Season)', 'Zeta (Major Season)'].join('\n'));
  });

  it('truncates the description to the Discord embed cap when the trophy catalog is large', async () => {
    // trophies.list renders "<trophy> (<competition group>)" per row and grows
    // one row per group's placement set, so it can reach Discord's 4096-char
    // description cap well before the component overflow note kicks in.
    const rows: TrophyRow[] = Array.from({ length: 200 }, (_unused, index) => ({
      id: index,
      name: `Trophy Number ${index} With A Fairly Long Name`,
      sortOrder: 10,
      competitionGroupId: index,
      competitionGroupName: 'The Rather Long Competition Group Name',
      leagueId: null,
      leagueName: null,
    }));
    const service = await makeService(rows, nullEntityComponents());

    const result = (await service.resolve(FACT_SCOPE_ALL_TIME)) as {
      embeds: { description: string }[];
    };

    const description = defined(result.embeds[0]).description;
    expect(description.length).toBe(MAX_DESCRIPTION_LENGTH);
    expect(description.endsWith('…')).toBe(true);
  });

  it('keeps the overflow note in full when the trophy list must be truncated to fit', async () => {
    const entityComponents = entityComponentsMock();
    const overflowNote = '…and 12345 more without a link.';
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote,
    });
    const rows: TrophyRow[] = Array.from({ length: 200 }, (_unused, index) => ({
      id: index,
      name: `Trophy Number ${index} With A Fairly Long Name`,
      sortOrder: 10,
      competitionGroupId: index,
      competitionGroupName: 'The Rather Long Competition Group Name',
      leagueId: null,
      leagueName: null,
    }));
    const service = await makeService(rows, entityComponents);

    const result = (await service.resolve(FACT_SCOPE_ALL_TIME)) as {
      embeds: { description: string }[];
    };

    const description = defined(result.embeds[0]).description;
    expect(description.endsWith(`\n${overflowNote}`)).toBe(true);
    expect(description.length).toBe(MAX_DESCRIPTION_LENGTH);
  });

  it('labels a league-scoped trophy with its league and sorts on that name', async () => {
    const trophies = mock<TrophiesQueriesService>();
    trophies.listAllWithLeague.mockResolvedValue([
      {
        id: 1,
        name: 'Major Gold',
        sortOrder: 10,
        competitionGroupId: 1,
        competitionGroupName: 'Major Season',
        leagueId: null,
        leagueName: null,
      },
      {
        id: 3,
        name: 'Legendary Player',
        sortOrder: 10,
        competitionGroupId: null,
        competitionGroupName: null,
        leagueId: 7,
        leagueName: 'Chaos League',
      },
    ]);
    const service = await makeServiceFromTrophies(trophies);

    const reply = await service.resolve(FACT_SCOPE_ALL_TIME);

    const description = defined(
      (reply as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('Legendary Player (Chaos League)');
    expect(description).toContain('Major Gold (Major Season)');
    // "Chaos League" sorts before "Major Season", so the league-scoped row
    // comes first.
    expect(description.indexOf('Legendary Player (Chaos League)')).toBeLessThan(
      description.indexOf('Major Gold (Major Season)'),
    );
  });
});

import { StarPlayersService } from '@blood-bowl-tracker/game-data-queries';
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
import { STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { EntityComponentsService } from '../../entity-components.service';
import {
  entityComponentsMock,
  nullEntityComponents,
  type ObservableEntityComponents,
  realEntityComponents,
} from '../../entity-components-mock.test-helpers';
import {
  STAR_PLAYERS_LIST_NO_DATA_MESSAGE,
  STAR_PLAYERS_LIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { ListDescriptionService } from '../../shared/list-description.service';
import { StarPlayersListService } from './star-players-list.service';
import { expectTimeoutFallback } from './toplist.test-helpers';

interface StarRow {
  positionId: number;
  name: string;
}

let databaseTimeout: MockProxy<DatabaseTimeoutService>;

// Tests that need the timeout branch call stubDatabaseTimeoutOnce per-case.
beforeEach(() => {
  databaseTimeout = mockDatabaseTimeout();
});

async function realListDescription(): Promise<ListDescriptionService> {
  const moduleRef = await Test.createTestingModule({
    providers: [ListDescriptionService],
  }).compile();
  return moduleRef.get(ListDescriptionService);
}

async function makeServiceFromStarPlayers(
  starPlayers: StarPlayersService,
  givenEntityComponents?: ObservableEntityComponents,
  // Defaults to the real formatter: it is pure and dependency-free (the
  // exception CLAUDE.md carves out), so the description assertions below stay
  // honest. Its own truncation rules are covered by
  // list-description.service.spec.ts.
  listDescription?: MockProxy<ListDescriptionService>,
): Promise<StarPlayersListService> {
  const entityComponents =
    givenEntityComponents ?? (await realEntityComponents());
  const moduleRef = await Test.createTestingModule({
    providers: [
      StarPlayersListService,
      { provide: StarPlayersService, useValue: starPlayers },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      {
        provide: ListDescriptionService,
        useValue: listDescription ?? (await realListDescription()),
      },
    ],
  }).compile();
  return moduleRef.get(StarPlayersListService);
}

async function makeService(
  rows: StarRow[],
  entityComponents?: ObservableEntityComponents,
  listDescription?: MockProxy<ListDescriptionService>,
): Promise<StarPlayersListService> {
  const starPlayers = mock<StarPlayersService>();

  starPlayers.listAll.mockResolvedValue(rows);
  return makeServiceFromStarPlayers(
    starPlayers,
    entityComponents,
    listDescription,
  );
}

describe('StarPlayersListService.resolve', () => {
  it('returns the empty-state embed when there are no star players', async () => {
    const result = await (await makeService([])).resolve();
    expect(result).toEqual({
      embeds: [
        {
          title: 'Star players',
          description: STAR_PLAYERS_LIST_NO_DATA_MESSAGE,
        },
      ],
    });
  });

  it('renders a single star with a deepdive button', async () => {
    const entityComponents = await realEntityComponents();
    const service = await makeService(
      [{ positionId: 20, name: 'Griff Oberwald' }],
      entityComponents,
    );
    const result = await service.resolve();
    expect(result).toEqual({
      embeds: [
        {
          title: 'Star players',
          description: 'Griff Oberwald',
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
              label: 'Griff Oberwald',
              custom_id: `${STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX}20`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
          ],
        },
      ],
    });
  });

  it('orders stars alphabetically by name regardless of query order', async () => {
    const entityComponents = await realEntityComponents();
    const service = await makeService(
      [
        // deliberately scrambled input order
        { positionId: 3, name: 'Zara the Slayer' },
        { positionId: 1, name: 'Griff Oberwald' },
        { positionId: 2, name: 'Morg n Thorg' },
      ],
      entityComponents,
    );
    const result = await service.resolve();
    expect(result).toEqual({
      embeds: [
        {
          title: 'Star players',
          description: [
            'Griff Oberwald',
            'Morg n Thorg',
            'Zara the Slayer',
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
              label: 'Griff Oberwald',
              custom_id: `${STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX}1`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: 'Morg n Thorg',
              custom_id: `${STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX}2`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: 'Zara the Slayer',
              custom_id: `${STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX}3`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
          ],
        },
      ],
    });
  });

  it('falls back to the stunned message when the star player query times out', async () => {
    // The real timeout race is DatabaseTimeoutService's own responsibility
    // (covered by database-timeout.service.spec.ts); here databaseTimeout is a
    // mock, so this stubs its timeout branch directly rather than waiting on a
    // real timer.
    stubDatabaseTimeoutOnce(databaseTimeout);
    await expectTimeoutFallback(
      async (starPlayers: StarPlayersService) =>
        (await makeServiceFromStarPlayers(starPlayers)).resolve(),
      () => {
        const starPlayers = mock<StarPlayersService>();

        starPlayers.listAll.mockReturnValue(new Promise(() => undefined));
        return starPlayers;
      },
      STAR_PLAYERS_LIST_TIMEOUT_MESSAGE,
    );
  });

  // The underlying cap/chunk/select logic is exercised in
  // entity-components.service.spec.ts. Here we only assert that
  // StarPlayersListService hands EntityComponentsService one entry per star,
  // in the same order used for the embed text.
  it('hands one entry per star to EntityComponentsService, in display order', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: undefined,
    });
    const service = await makeService(
      [
        { positionId: 2, name: 'Second Star' },
        { positionId: 1, name: 'First Star' },
      ],
      entityComponents,
    );
    await service.resolve();
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '1',
        label: 'First Star',
      },
      {
        customIdPrefix: STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '2',
        label: 'Second Star',
      },
    ]);
  });

  it('appends the overflow note when some stars got no link', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: '…and 3 more without a link.',
    });
    const service = await makeService(
      [{ positionId: 20, name: 'Griff Oberwald' }],
      entityComponents,
    );
    const result = (await service.resolve()) as {
      embeds: { description: string }[];
    };
    expect(result.embeds[0]?.description).toBe(
      'Griff Oberwald\n…and 3 more without a link.',
    );
  });

  it('truncates the description to the Discord embed cap when the star catalog is large', async () => {
    // starPlayers.list has no row cap of its own and can never be narrowed by
    // a league scope, so it is the fact most exposed to Discord's 4096-char
    // description cap. This exercises the real ListDescriptionService (the
    // makeService default), not a mock, so the cap is genuinely enforced
    // end-to-end rather than only within list-description.service.spec.ts.
    const rows: StarRow[] = Array.from({ length: 200 }, (_unused, index) => ({
      positionId: index,
      name: `Star Player Number ${index} With A Fairly Long Name`,
    }));
    const service = await makeService(rows, nullEntityComponents());

    const result = (await service.resolve()) as {
      embeds: { description: string }[];
    };

    const description = defined(result.embeds[0]).description;
    expect(description.length).toBe(MAX_DESCRIPTION_LENGTH);
    expect(description.endsWith('…')).toBe(true);
  });

  it('delegates description assembly to ListDescriptionService', async () => {
    const entityComponents = entityComponentsMock();
    const overflowNote = '…and 3 more without a link.';
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote,
    });
    const listDescription = mock<ListDescriptionService>();
    listDescription.build.mockReturnValue('assembled description');
    const service = await makeService(
      [
        { positionId: 2, name: 'Second Star' },
        { positionId: 1, name: 'First Star' },
      ],
      entityComponents,
      listDescription,
    );

    const result = (await service.resolve()) as {
      embeds: { description: string }[];
    };

    // Display order, not query order — the same names that back the buttons.
    expect(listDescription.build).toHaveBeenCalledWith(
      ['First Star', 'Second Star'],
      overflowNote,
    );
    expect(result.embeds[0]?.description).toBe('assembled description');
  });

  it('queries the full global catalog with no scope argument', async () => {
    const starPlayers = mock<StarPlayersService>();

    starPlayers.listAll.mockResolvedValue([]);
    const service = await makeServiceFromStarPlayers(starPlayers);
    await service.resolve();
    expect(starPlayers.listAll).toHaveBeenCalledWith();
  });
});

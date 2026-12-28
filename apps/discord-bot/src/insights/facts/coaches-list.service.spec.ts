import type { FactScope } from '@blood-bowl-tracker/game-data';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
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
import { COACH_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { EntityComponentsService } from '../../entity-components.service';
import {
  entityComponentsMock,
  nullEntityComponents,
  realEntityComponents,
} from '../../entity-components-mock.test-helpers';
import {
  COACHES_LIST_NO_DATA_MESSAGE,
  COACHES_LIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { ListDescriptionService } from '../../shared/list-description.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { CoachesListService } from './coaches-list.service';
import { expectTimeoutFallback } from './toplist.test-helpers';

interface CoachRow {
  id: number;
  name: string;
  teamCount: number;
}

let databaseTimeout: MockProxy<DatabaseTimeoutService>;

beforeEach(() => {
  databaseTimeout = mockDatabaseTimeout();
});

async function makeServiceFromCoaches(
  coaches: CoachesQueriesService,
  entityComponents: EntityComponentsService = nullEntityComponents(),
): Promise<CoachesListService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      CoachesListService,
      // Pure, dependency-free formatters, so passed real.
      ListDescriptionService,
      NumberFormatterService,
      { provide: CoachesQueriesService, useValue: coaches },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
    ],
  }).compile();
  return moduleRef.get(CoachesListService);
}

async function makeService(
  rows: CoachRow[],
  entityComponents?: EntityComponentsService,
): Promise<CoachesListService> {
  const coaches = mock<CoachesQueriesService>();
  coaches.listCoachesWithTeamCount.mockResolvedValue(rows);
  return makeServiceFromCoaches(coaches, entityComponents);
}

async function describeCoaches(service: CoachesListService): Promise<string> {
  const result = (await service.resolve(FACT_SCOPE_ALL_TIME)) as {
    embeds: { description: string }[];
  };
  return defined(result.embeds[0]).description;
}

describe('CoachesListService.resolve', () => {
  it('returns the empty-state embed when there are no coaches', async () => {
    const service = await makeService([]);
    await expect(service.resolve(FACT_SCOPE_ALL_TIME)).resolves.toEqual({
      embeds: [{ title: 'Coaches', description: COACHES_LIST_NO_DATA_MESSAGE }],
    });
  });

  it('renders a coach with a deepdive button', async () => {
    const entityComponents = await realEntityComponents();
    const service = await makeService(
      [{ id: 7, name: 'Roze Madder', teamCount: 3 }],
      entityComponents,
    );
    await expect(service.resolve(FACT_SCOPE_ALL_TIME)).resolves.toEqual({
      embeds: [{ title: 'Coaches', description: 'Roze Madder: 3 teams' }],
      components: [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.Button,
              // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- expect.any() matcher, not a real ButtonStyle
              style: expect.any(Number),
              label: 'Roze Madder',
              custom_id: `${COACH_BUTTON_CUSTOM_ID_PREFIX}7`,
              emoji: {
                name: entityComponents.getEmojiForPrefix(
                  COACH_BUTTON_CUSTOM_ID_PREFIX,
                ),
              },
            },
          ],
        },
      ],
    });
  });

  it('sorts by name, then id, and uses the singular for exactly one team', async () => {
    const entityComponents = nullEntityComponents();
    const service = await makeService(
      [
        { id: 4, name: 'Zug', teamCount: 2 },
        { id: 3, name: 'Morg', teamCount: 5 },
        { id: 2, name: 'Morg', teamCount: 1 },
        { id: 1, name: 'alice', teamCount: 0 },
      ],
      entityComponents,
    );
    await expect(describeCoaches(service)).resolves.toBe(
      ['alice: 0 teams', 'Morg: 1 team', 'Morg: 5 teams', 'Zug: 2 teams'].join(
        '\n',
      ),
    );
    // The links follow the order of the text.
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith(
      [
        ['1', 'alice'],
        ['2', 'Morg'],
        ['3', 'Morg'],
        ['4', 'Zug'],
      ].map(([entityId, label]) => ({
        customIdPrefix: COACH_BUTTON_CUSTOM_ID_PREFIX,
        entityId,
        label,
      })),
    );
  });

  it('passes the scope through to the query', async () => {
    const coaches = mock<CoachesQueriesService>();
    coaches.listCoachesWithTeamCount.mockResolvedValue([]);
    const service = await makeServiceFromCoaches(coaches);
    const scope: FactScope = { eraId: 20 };
    await service.resolve(scope);
    expect(coaches.listCoachesWithTeamCount).toHaveBeenCalledWith(scope);
  });

  it('falls back to the timeout message when the query times out', async () => {
    stubDatabaseTimeoutOnce(databaseTimeout);
    await expectTimeoutFallback(
      async (coaches: CoachesQueriesService) =>
        (await makeServiceFromCoaches(coaches)).resolve(FACT_SCOPE_ALL_TIME),
      () => {
        const coaches = mock<CoachesQueriesService>();
        coaches.listCoachesWithTeamCount.mockReturnValue(
          new Promise(() => undefined),
        );
        return coaches;
      },
      COACHES_LIST_TIMEOUT_MESSAGE,
    );
  });

  it('truncates a long list but keeps the note about coaches without a link', async () => {
    const overflowNote = '…and 175 more without a link.';
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote,
    });
    const service = await makeService(
      Array.from({ length: 300 }, (_unused, index) => ({
        id: index,
        name: `Coach ${index} With A Fairly Long Name`,
        teamCount: 2,
      })),
      entityComponents,
    );
    const description = await describeCoaches(service);
    expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(description.endsWith(`…\n${overflowNote}`)).toBe(true);
  });
});

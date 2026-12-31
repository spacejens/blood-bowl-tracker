import type { CompetitionType } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsQueriesService,
  ErasQueriesService,
  ExternalSystemsQueriesService,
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
  nullEntityComponents,
  STUB_BUTTON_EMOJI,
  stubEntityEmoji,
} from '../../entity-components-mock.test-helpers';
import {
  DEEPDIVE_COMPETITIONS_TIMEOUT_MESSAGE,
  DEEPDIVE_ERA_NOT_FOUND_MESSAGE,
  DEEPDIVE_ERA_TIMEOUT_MESSAGE,
  DEEPDIVE_EXTERNAL_SYSTEMS_TIMEOUT_MESSAGE,
  DEEPDIVE_NO_COMPETITIONS_MESSAGE,
  DEEPDIVE_RULES_SET_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { expectTimeoutFallback } from '../../insights/facts/toplist.test-helpers';
import { DateRangeFormatterService } from '../../shared/date-range-formatter.service';
import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  ERA_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import { CompetitionTypeLabelService } from './competition-type-label.service';
import {
  makeCompetitionTypeLabel,
  STUB_CUP_LABEL,
  STUB_SEASON_LABEL,
} from './competition-type-label-mock.test-helpers';
import { EraDeepdiveService } from './era-deepdive.service';

interface EraHeader {
  id: number;
  name: string;
  leagueName: string;
  startDate: string;
  endDate: string | null;
}

interface MakeServiceOptions {
  eras: ErasQueriesService;
  competitions: CompetitionsQueriesService;
  externalSystems: ExternalSystemsQueriesService;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  entityComponents?: MockProxy<EntityComponentsService>;
  dateRangeFormatter?: MockProxy<DateRangeFormatterService>;
  competitionTypeLabel?: MockProxy<CompetitionTypeLabelService>;
}

async function makeService({
  eras,
  competitions,
  externalSystems,
  databaseTimeout = mockDatabaseTimeout(),
  entityComponents = nullEntityComponents(),
  dateRangeFormatter = mock<DateRangeFormatterService>(),
  competitionTypeLabel = makeCompetitionTypeLabel(),
}: MakeServiceOptions): Promise<{
  service: EraDeepdiveService;
  entityComponents: MockProxy<EntityComponentsService>;
  dateRangeFormatter: MockProxy<DateRangeFormatterService>;
  competitionTypeLabel: MockProxy<CompetitionTypeLabelService>;
}> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      EraDeepdiveService,
      { provide: ErasQueriesService, useValue: eras },
      { provide: CompetitionsQueriesService, useValue: competitions },
      { provide: ExternalSystemsQueriesService, useValue: externalSystems },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      { provide: DateRangeFormatterService, useValue: dateRangeFormatter },
      { provide: CompetitionTypeLabelService, useValue: competitionTypeLabel },
    ],
  }).compile();
  return {
    service: moduleRef.get(EraDeepdiveService),
    entityComponents,
    dateRangeFormatter,
    competitionTypeLabel,
  };
}

interface CompetitionRow {
  id: number;
  name: string;
  type: CompetitionType;
  startDate: string;
  endDate: string | null;
}

function makeServices(options: {
  era?: EraHeader;
  rulesSetNames?: string[];
  competitions?: CompetitionRow[];
  externalSystemNames?: string[];
}): {
  eras: MockProxy<ErasQueriesService>;
  competitions: MockProxy<CompetitionsQueriesService>;
  externalSystems: MockProxy<ExternalSystemsQueriesService>;
} {
  const eras = mock<ErasQueriesService>();
  eras.findByIdWithLeague.mockResolvedValue(options.era);
  eras.getRulesSetNames.mockResolvedValue(options.rulesSetNames ?? []);
  const competitions = mock<CompetitionsQueriesService>();
  competitions.listByEraChronological.mockResolvedValue(
    options.competitions ?? [],
  );
  const externalSystems = mock<ExternalSystemsQueriesService>();
  externalSystems.listNamesByEra.mockResolvedValue(
    options.externalSystemNames ?? [],
  );
  return { eras, competitions, externalSystems };
}

describe('EraDeepdiveService', () => {
  it('returns the not-found message when the era does not exist', async () => {
    const { eras, competitions, externalSystems } = makeServices({});
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
    });
    const result = await service.resolve(999);
    expect(result).toBe(DEEPDIVE_ERA_NOT_FOUND_MESSAGE);
  });

  it('renders league, dates, rules, and the competition list with each competition span', async () => {
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: '2023-06-10',
      },
      rulesSetNames: ['BB2016', 'BB2020'],
      externalSystemNames: ['BBL', 'NAF'],
      competitions: [
        {
          id: 10,
          name: 'Season 1',
          type: 'season',
          startDate: '2021-09-05',
          endDate: '2021-12-20',
        },
        {
          id: 11,
          name: 'Winter Cup',
          type: 'cup',
          startDate: '2022-01-10',
          endDate: '2022-01-10',
        },
      ],
    });
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format
      .mockReturnValueOnce('2021-09-01 – 2023-06-10')
      .mockReturnValueOnce('2021-09-05 – 2021-12-20')
      .mockReturnValueOnce('2022-01-10');
    const { service, competitionTypeLabel } = await makeService({
      eras,
      competitions,
      externalSystems,
      dateRangeFormatter,
    });
    const result = await service.resolve(1);
    expect(result).toMatchObject({
      embeds: [
        {
          title: `${stubEntityEmoji(ERA_BUTTON_CUSTOM_ID_PREFIX)} BB2020`,
          description: [
            'League: Premier',
            'Dates: 2021-09-01 – 2023-06-10',
            'Rules sets: BB2016, BB2020',
            'External systems: BBL, NAF',
            '',
            'Competitions:',
            `Season 1 (${STUB_SEASON_LABEL}): 2021-09-05 – 2021-12-20`,
            `Winter Cup (${STUB_CUP_LABEL}): 2022-01-10`,
          ].join('\n'),
        },
      ],
    });
    // era span first, then one call per competition in listing order
    expect(dateRangeFormatter.format.mock.calls).toEqual([
      ['2021-09-01', '2023-06-10'],
      ['2021-09-05', '2021-12-20'],
      ['2022-01-10', '2022-01-10'],
    ]);
    // one label per competition, from its own stored type, in listing order
    expect(competitionTypeLabel.label.mock.calls).toEqual([
      ['season'],
      ['cup'],
    ]);
  });

  it('shows "present" for an ongoing era and an ongoing competition, and "None recorded" when it has no rules sets', async () => {
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: null,
      },
      rulesSetNames: [],
      competitions: [
        {
          id: 10,
          name: 'Season 1',
          type: 'season',
          startDate: '2021-09-05',
          endDate: null,
        },
      ],
    });
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format
      .mockReturnValueOnce('2021-09-01 – present')
      .mockReturnValueOnce('2021-09-05 – present');
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
      dateRangeFormatter,
    });
    const result = await service.resolve(1);
    expect(result).toMatchObject({
      embeds: [
        {
          title: `${stubEntityEmoji(ERA_BUTTON_CUSTOM_ID_PREFIX)} BB2020`,
          description: [
            'League: Premier',
            'Dates: 2021-09-01 – present',
            'Rules sets: None recorded',
            'External systems: None recorded',
            '',
            'Competitions:',
            `Season 1 (${STUB_SEASON_LABEL}): 2021-09-05 – present`,
          ].join('\n'),
        },
      ],
    });
    expect(dateRangeFormatter.format.mock.calls).toEqual([
      ['2021-09-01', null],
      ['2021-09-05', null],
    ]);
  });

  it('renders competitions in the order the service returns (played first, unplayed last)', async () => {
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: null,
      },
      competitions: [
        {
          id: 10,
          name: 'Early Season',
          type: 'season',
          startDate: '2021-09-05',
          endDate: '2021-12-20',
        },
        {
          id: 11,
          name: 'Later Cup',
          type: 'cup',
          startDate: '2022-01-10',
          endDate: '2022-01-10',
        },
        {
          id: 12,
          name: 'Unplayed Cup',
          type: 'cup',
          startDate: '2022-06-01',
          endDate: null,
        },
      ],
    });
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format
      .mockReturnValueOnce('2021-09-01 – present')
      .mockReturnValueOnce('2021-09-05 – 2021-12-20')
      .mockReturnValueOnce('2022-01-10')
      .mockReturnValueOnce('2022-06-01 – present');
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
      dateRangeFormatter,
    });
    const result = await service.resolve(1);
    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    const lines = description.split('\n');
    expect(lines.slice(-3)).toEqual([
      `Early Season (${STUB_SEASON_LABEL}): 2021-09-05 – 2021-12-20`,
      `Later Cup (${STUB_CUP_LABEL}): 2022-01-10`,
      `Unplayed Cup (${STUB_CUP_LABEL}): 2022-06-01 – present`,
    ]);
  });

  it('shows the no-competitions message when the era has none', async () => {
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: '2023-06-10',
      },
      competitions: [],
    });
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format.mockReturnValueOnce('2021-09-01 – 2023-06-10');
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
      dateRangeFormatter,
    });
    const result = await service.resolve(1);
    expect(result).toEqual({
      embeds: [
        {
          title: `${stubEntityEmoji(ERA_BUTTON_CUSTOM_ID_PREFIX)} BB2020`,
          description: [
            'League: Premier',
            'Dates: 2021-09-01 – 2023-06-10',
            'Rules sets: None recorded',
            'External systems: None recorded',
            '',
            DEEPDIVE_NO_COMPETITIONS_MESSAGE,
          ].join('\n'),
        },
      ],
    });
  });

  it('shows "None recorded" when the era has no non-bookkeeping systems', async () => {
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: null,
      },
      externalSystemNames: [],
      competitions: [
        {
          id: 10,
          name: 'Season 1',
          type: 'season',
          startDate: '2021-09-05',
          endDate: null,
        },
      ],
    });
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
    });
    const result = await service.resolve(1);
    const description = defined(
      (result as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('External systems: None recorded');
  });

  // EntityComponentsService's own dedupe/cap/chunk/select logic is covered
  // by entity-components.service.spec.ts. Here `entityComponents` is a mock
  // returning a canned component list, so this test asserts only what
  // EraDeepdiveService itself owns: the per-competition entry pool (id/label
  // pairs, one per competition) it hands to buildEntityComponents.
  it('builds one component entry per competition, keyed by competition id', async () => {
    const entityComponents = entityComponentsMock();
    const cannedComponents = [
      {
        type: ComponentType.ActionRow as const,
        components: [
          {
            type: ComponentType.Button as const,
            // Canned fixture data, never asserted on directly — `result` is
            // compared against this same object by toBe, so any concrete
            // ButtonStyle works here.
            style: ButtonStyle.Primary,
            label: 'canned',
            custom_id: 'canned',
            emoji: STUB_BUTTON_EMOJI,
          },
        ],
      },
    ];
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: cannedComponents,
      overflowNote: undefined,
    });
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: null,
      },
      competitions: [
        {
          id: 10,
          name: 'Season 1',
          type: 'season',
          startDate: '2021-09-05',
          endDate: null,
        },
        {
          id: 11,
          name: 'Spike Cup',
          type: 'cup',
          startDate: '2022-01-10',
          endDate: '2022-01-10',
        },
      ],
    });
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
      entityComponents,
    });
    const result = (await service.resolve(1)) as unknown as {
      components: unknown;
    };
    expect(result.components).toBe(cannedComponents);
    const [entries] = defined(
      entityComponents.buildEntityComponents.mock.calls[0],
    );
    expect(entries).toEqual([
      {
        customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '10',
        label: 'Season 1',
      },
      {
        customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '11',
        label: 'Spike Cup',
      },
    ]);
  });

  it('omits components when the era has no competitions', async () => {
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: null,
      },
      competitions: [],
    });
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
    });
    const result = await service.resolve(1);
    expect(result).not.toHaveProperty('components');
  });

  it('appends the overflow note after the competition lines', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: '…and 2 more without a link.',
    });
    const { eras, competitions, externalSystems } = makeServices({
      era: {
        id: 1,
        name: 'BB2020',
        leagueName: 'Premier',
        startDate: '2021-09-01',
        endDate: null,
      },
      competitions: [],
    });
    const { service } = await makeService({
      eras,
      competitions,
      externalSystems,
      entityComponents,
    });
    const result = (await service.resolve(1)) as unknown as {
      embeds: { description: string }[];
    };
    expect(result.embeds[0]?.description.split('\n').at(-1)).toBe(
      '…and 2 more without a link.',
    );
  });

  it('falls back to the era timeout message when the era lookup times out', async () => {
    await expectTimeoutFallback(
      async () => {
        const databaseTimeout = mockDatabaseTimeout();
        stubDatabaseTimeoutOnce(databaseTimeout);
        const { eras, competitions, externalSystems } = makeServices({});
        const { service } = await makeService({
          eras,
          competitions,
          externalSystems,
          databaseTimeout,
        });
        return service.resolve(1);
      },
      () => undefined,
      DEEPDIVE_ERA_TIMEOUT_MESSAGE,
    );
  });

  it('falls back to the rules-set timeout message when the rules lookup times out', async () => {
    await expectTimeoutFallback(
      async () => {
        const databaseTimeout = mockDatabaseTimeout();
        databaseTimeout.run.mockImplementationOnce(async (work) => work);
        stubDatabaseTimeoutOnce(databaseTimeout);
        const { eras, competitions, externalSystems } = makeServices({
          era: {
            id: 1,
            name: 'BB2020',
            leagueName: 'Premier',
            startDate: '2021-09-01',
            endDate: null,
          },
        });
        const { service } = await makeService({
          eras,
          competitions,
          externalSystems,
          databaseTimeout,
        });
        return service.resolve(1);
      },
      () => undefined,
      DEEPDIVE_RULES_SET_TIMEOUT_MESSAGE,
    );
  });

  it('falls back to the competitions timeout message when the competition lookup times out', async () => {
    await expectTimeoutFallback(
      async () => {
        const databaseTimeout = mockDatabaseTimeout();
        databaseTimeout.run
          .mockImplementationOnce(async (work) => work)
          .mockImplementationOnce(async (work) => work);
        stubDatabaseTimeoutOnce(databaseTimeout);
        const { eras, competitions, externalSystems } = makeServices({
          era: {
            id: 1,
            name: 'BB2020',
            leagueName: 'Premier',
            startDate: '2021-09-01',
            endDate: null,
          },
          rulesSetNames: [],
        });
        const { service } = await makeService({
          eras,
          competitions,
          externalSystems,
          databaseTimeout,
        });
        return service.resolve(1);
      },
      () => undefined,
      DEEPDIVE_COMPETITIONS_TIMEOUT_MESSAGE,
    );
  });

  it('falls back to the external-systems timeout message when that lookup times out', async () => {
    await expectTimeoutFallback(
      async () => {
        const databaseTimeout = mockDatabaseTimeout();
        databaseTimeout.run
          .mockImplementationOnce(async (work) => work)
          .mockImplementationOnce(async (work) => work)
          .mockImplementationOnce(async (work) => work);
        stubDatabaseTimeoutOnce(databaseTimeout);
        const { eras, competitions, externalSystems } = makeServices({
          era: {
            id: 1,
            name: 'BB2020',
            leagueName: 'Premier',
            startDate: '2021-09-01',
            endDate: null,
          },
          rulesSetNames: [],
          competitions: [],
        });
        const { service } = await makeService({
          eras,
          competitions,
          externalSystems,
          databaseTimeout,
        });
        return service.resolve(1);
      },
      () => undefined,
      DEEPDIVE_EXTERNAL_SYSTEMS_TIMEOUT_MESSAGE,
    );
  });
});

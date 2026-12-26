import {
  CompetitionGroupsQueriesService,
  CompetitionsQueriesService,
  TrophiesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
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
import { EntityComponentsService } from '../../entity-components.service';
import {
  entityComponentsMock,
  nullEntityComponents,
  type ObservableEntityComponents,
  realEntityComponents,
  stubEntityEmoji,
} from '../../entity-components-mock.test-helpers';
import {
  DEEPDIVE_COMPETITION_GROUP_COMPETITIONS_TIMEOUT_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_NO_COMPETITIONS_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_NO_TROPHIES_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_NOT_FOUND_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_TIMEOUT_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_TROPHIES_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { DateRangeFormatterService } from '../../shared/date-range-formatter.service';
import { EraSectionGrouperService } from '../../shared/era-section-grouper.service';
import {
  cannedEraSectionGrouper,
  singleEraSectionGrouper,
} from '../../shared/era-section-grouper-mock.test-helpers';
import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import { CompetitionGroupDeepdiveService } from './competition-group-deepdive.service';

interface GroupHeader {
  id: number;
  name: string;
  leagueId: number;
  leagueName: string;
}

interface GroupCompetition {
  id: number;
  name: string;
  eraId: number;
  eraName: string;
  eraStartDate: string;
  eraEndDate: string | null;
  startDate: string;
  endDate: string | null;
}

interface MakeServiceOptions {
  competitionGroups: MockProxy<CompetitionGroupsQueriesService>;
  trophies?: MockProxy<TrophiesQueriesService>;
  competitions?: MockProxy<CompetitionsQueriesService>;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  entityComponents?: ObservableEntityComponents;
  dateRangeFormatter?: MockProxy<DateRangeFormatterService>;
  eraSectionGrouper?: MockProxy<EraSectionGrouperService>;
}

async function makeService({
  competitionGroups,
  trophies = makeTrophies([]),
  competitions = makeCompetitions([]),
  databaseTimeout = mockDatabaseTimeout(),
  entityComponents = nullEntityComponents(),
  dateRangeFormatter = mock<DateRangeFormatterService>(),
  eraSectionGrouper = singleEraSectionGrouper('BB2020 (2020-01-01 – present)'),
}: MakeServiceOptions): Promise<{
  service: CompetitionGroupDeepdiveService;
  databaseTimeout: MockProxy<DatabaseTimeoutService>;
  entityComponents: ObservableEntityComponents;
  dateRangeFormatter: MockProxy<DateRangeFormatterService>;
  eraSectionGrouper: MockProxy<EraSectionGrouperService>;
}> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      CompetitionGroupDeepdiveService,
      { provide: CompetitionGroupsQueriesService, useValue: competitionGroups },
      { provide: TrophiesQueriesService, useValue: trophies },
      { provide: CompetitionsQueriesService, useValue: competitions },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      { provide: DateRangeFormatterService, useValue: dateRangeFormatter },
      { provide: EraSectionGrouperService, useValue: eraSectionGrouper },
    ],
  }).compile();
  return {
    service: moduleRef.get(CompetitionGroupDeepdiveService),
    databaseTimeout,
    entityComponents,
    dateRangeFormatter,
    eraSectionGrouper,
  };
}

function makeGroups(
  group: GroupHeader | undefined,
): MockProxy<CompetitionGroupsQueriesService> {
  const competitionGroups = mock<CompetitionGroupsQueriesService>();
  competitionGroups.findByIdWithLeague.mockResolvedValue(group);
  return competitionGroups;
}

function makeTrophies(
  rows: { id: number; name: string; sortOrder: number }[],
): MockProxy<TrophiesQueriesService> {
  const trophies = mock<TrophiesQueriesService>();
  trophies.listByCompetitionGroup.mockResolvedValue(rows);
  trophies.listByLeague.mockResolvedValue([]);
  return trophies;
}

function makeCompetitions(
  rows: GroupCompetition[],
): MockProxy<CompetitionsQueriesService> {
  const competitions = mock<CompetitionsQueriesService>();
  competitions.listByCompetitionGroupChronological.mockResolvedValue(rows);
  return competitions;
}

const GROUP: GroupHeader = {
  id: 4,
  name: 'Chaos Cup',
  leagueId: 1,
  leagueName: 'The Major',
};

const COMPETITIONS: GroupCompetition[] = [
  {
    id: 11,
    name: 'Chaos Cup 23',
    eraId: 20,
    eraName: 'BB2020',
    eraStartDate: '2020-01-01',
    eraEndDate: '2023-12-31',
    startDate: '2023-10-01',
    endDate: '2023-10-02',
  },
  {
    id: 12,
    name: 'Chaos Cup 24',
    eraId: 21,
    eraName: 'BB2020 v2',
    eraStartDate: '2024-01-01',
    eraEndDate: null,
    startDate: '2024-10-01',
    endDate: null,
  },
];

const TROPHIES = [
  { id: 31, name: 'Chaos Cup Winner', sortOrder: 100 },
  { id: 32, name: 'Most Casualties', sortOrder: 200 },
];

describe('CompetitionGroupDeepdiveService', () => {
  it('returns the timeout message when the group lookup times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      competitionGroups: makeGroups(GROUP),
      databaseTimeout,
    });

    await expect(service.resolve(4)).resolves.toBe(
      DEEPDIVE_COMPETITION_GROUP_TIMEOUT_MESSAGE,
    );
  });

  it('returns the not-found message when no such group exists', async () => {
    const { service } = await makeService({
      competitionGroups: makeGroups(undefined),
    });

    await expect(service.resolve(4)).resolves.toBe(
      DEEPDIVE_COMPETITION_GROUP_NOT_FOUND_MESSAGE,
    );
  });

  it('returns the trophies timeout message when the trophy list times out', async () => {
    // The first run() call is the group lookup and must succeed, so the
    // fallback-returning ("timed out") implementation is armed for the second
    // call only. mockDatabaseTimeout()'s default already passes work through,
    // and stubDatabaseTimeoutOnce arms exactly one timeout — but it arms the
    // *next* call, so it is queued after one pass-through call here.
    const databaseTimeout = mockDatabaseTimeout();
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (_work, fallback) => fallback);
    const { service } = await makeService({
      competitionGroups: makeGroups(GROUP),
      databaseTimeout,
    });

    await expect(service.resolve(4)).resolves.toBe(
      DEEPDIVE_COMPETITION_GROUP_TROPHIES_TIMEOUT_MESSAGE,
    );
  });

  it('returns the competitions timeout message when the competition list times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (_work, fallback) => fallback);
    const { service } = await makeService({
      competitionGroups: makeGroups(GROUP),
      databaseTimeout,
    });

    await expect(service.resolve(4)).resolves.toBe(
      DEEPDIVE_COMPETITION_GROUP_COMPETITIONS_TIMEOUT_MESSAGE,
    );
  });

  it('renders the league, trophies and competitions, oldest competition first', async () => {
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format
      .mockReturnValueOnce('2023-10-01..2023-10-02')
      .mockReturnValueOnce('2024-10-01..now');
    const { service } = await makeService({
      competitionGroups: makeGroups(GROUP),
      trophies: makeTrophies(TROPHIES),
      competitions: makeCompetitions(COMPETITIONS),
      dateRangeFormatter,
      eraSectionGrouper: cannedEraSectionGrouper([
        {
          eraHeading: 'BB2020 (2020-01-01 – 2023-12-31)',
          rows: COMPETITIONS,
        },
      ]),
    });

    const result = await service.resolve(4);

    expect(dateRangeFormatter.format).toHaveBeenNthCalledWith(
      1,
      '2023-10-01',
      '2023-10-02',
    );
    expect(dateRangeFormatter.format).toHaveBeenNthCalledWith(
      2,
      '2024-10-01',
      null,
    );
    expect(result).toEqual({
      embeds: [
        {
          title: `${stubEntityEmoji(COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX)} Chaos Cup`,
          description: [
            'League: The Major',
            '',
            'Trophies:',
            'Chaos Cup Winner',
            'Most Casualties',
            '',
            'BB2020 (2020-01-01 – 2023-12-31) competitions:',
            'Chaos Cup 23: 2023-10-01..2023-10-02',
            'Chaos Cup 24: 2024-10-01..now',
          ].join('\n'),
        },
      ],
    });
  });

  it('says so when the group has no trophies and no competitions', async () => {
    const { service, eraSectionGrouper } = await makeService({
      competitionGroups: makeGroups(GROUP),
    });

    const result = await service.resolve(4);

    expect(result).toEqual({
      embeds: [
        {
          title: `${stubEntityEmoji(COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX)} Chaos Cup`,
          description: [
            'League: The Major',
            '',
            'Trophies:',
            DEEPDIVE_COMPETITION_GROUP_NO_TROPHIES_MESSAGE,
            '',
            DEEPDIVE_COMPETITION_GROUP_NO_COMPETITIONS_MESSAGE,
          ].join('\n'),
        },
      ],
    });
    expect(eraSectionGrouper.group).not.toHaveBeenCalled();
  });

  it('heads one section per era, oldest era first, with no era repeated on the rows', async () => {
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format.mockReturnValue('dates');
    const { service, eraSectionGrouper } = await makeService({
      competitionGroups: makeGroups(GROUP),
      competitions: makeCompetitions(COMPETITIONS),
      dateRangeFormatter,
      eraSectionGrouper: cannedEraSectionGrouper([
        {
          eraHeading: 'BB2020 (2020-01-01 – 2023-12-31)',
          rows: [defined(COMPETITIONS[0])],
        },
        {
          eraHeading: 'BB2020 v2 (2024-01-01 – present)',
          rows: [defined(COMPETITIONS[1])],
        },
      ]),
    });

    const result = await service.resolve(4);

    expect(eraSectionGrouper.group).toHaveBeenCalledWith(COMPETITIONS);
    expect(
      (result as { embeds: { description: string }[] }).embeds[0]?.description
        .split('\n')
        .slice(-5),
    ).toEqual([
      'BB2020 (2020-01-01 – 2023-12-31) competitions:',
      'Chaos Cup 23: dates',
      '',
      'BB2020 v2 (2024-01-01 – present) competitions:',
      'Chaos Cup 24: dates',
    ]);
  });

  it('offers a button per competition first, then one per trophy', async () => {
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format.mockReturnValue('dates');
    const { service, entityComponents } = await makeService({
      competitionGroups: makeGroups(GROUP),
      trophies: makeTrophies(TROPHIES),
      competitions: makeCompetitions(COMPETITIONS),
      entityComponents: await realEntityComponents(),
      dateRangeFormatter,
    });

    const result = await service.resolve(4);

    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '11',
        label: 'Chaos Cup 23',
      },
      {
        customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '12',
        label: 'Chaos Cup 24',
      },
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '31',
        label: 'Chaos Cup Winner',
      },
      {
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '32',
        label: 'Most Casualties',
      },
    ]);
    const components = (result as { components: unknown[] }).components;
    expect(components).toHaveLength(1);
    expect(
      (
        components[0] as {
          components: { custom_id: string; emoji: unknown }[];
        }
      ).components.map((button) => button.custom_id),
    ).toEqual([
      `${COMPETITION_BUTTON_CUSTOM_ID_PREFIX}11`,
      `${COMPETITION_BUTTON_CUSTOM_ID_PREFIX}12`,
      `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}31`,
      `${TROPHY_BUTTON_CUSTOM_ID_PREFIX}32`,
    ]);
    expect(
      (
        components[0] as {
          components: { custom_id: string; emoji: unknown }[];
        }
      ).components[0]?.emoji,
    ).toEqual({
      name: entityComponents.getEmojiForPrefix(
        COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
      ),
    });
  });

  it('appends the overflow note to the description when entries did not fit', async () => {
    const dateRangeFormatter = mock<DateRangeFormatterService>();
    dateRangeFormatter.format.mockReturnValue('dates');
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: '…and 3 more without a link.',
    });
    const { service } = await makeService({
      competitionGroups: makeGroups(GROUP),
      competitions: makeCompetitions(COMPETITIONS),
      entityComponents,
      dateRangeFormatter,
    });

    const result = await service.resolve(4);

    expect(
      (result as { embeds: { description: string }[] }).embeds[0]?.description,
    ).toContain('…and 3 more without a link.');
  });

  it("lists the parent league's trophies alongside the group's own, merged in sort order", async () => {
    const competitionGroups = makeGroups({
      id: 1,
      name: 'Major Season',
      leagueId: 7,
      leagueName: 'tLoEG',
    });
    const trophies = mock<TrophiesQueriesService>();
    trophies.listByCompetitionGroup.mockResolvedValue([
      { id: 1, name: 'Major Gold', sortOrder: 10 },
    ]);
    trophies.listByLeague.mockResolvedValue([
      { id: 3, name: 'Legendary Player', sortOrder: 300 },
    ]);
    const { service } = await makeService({
      competitionGroups,
      trophies,
      competitions: makeCompetitions([]),
    });

    const reply = await service.resolve(1);

    const description = defined(
      (reply as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toContain('Major Gold');
    expect(description).toContain('Legendary Player');
    expect(description.indexOf('Major Gold')).toBeLessThan(
      description.indexOf('Legendary Player'),
    );
    expect(trophies.listByLeague).toHaveBeenCalledWith(7);
  });

  it('sorts the merged group and league trophies by sort order, then name', async () => {
    const competitionGroups = makeGroups({
      id: 1,
      name: 'Major Season',
      leagueId: 7,
      leagueName: 'tLoEG',
    });
    const trophies = mock<TrophiesQueriesService>();
    trophies.listByCompetitionGroup.mockResolvedValue([
      { id: 2, name: 'Major Silver', sortOrder: 20 },
      { id: 1, name: 'Major Gold', sortOrder: 10 },
      { id: 5, name: 'Beta', sortOrder: 2000 },
    ]);
    trophies.listByLeague.mockResolvedValue([
      { id: 4, name: 'Trogen Tjänst', sortOrder: 9999 },
      { id: 6, name: 'Alpha', sortOrder: 2000 },
      { id: 3, name: 'Legendary Player', sortOrder: 300 },
    ]);
    const { service } = await makeService({
      competitionGroups,
      trophies,
      competitions: makeCompetitions([]),
    });

    const reply = await service.resolve(1);

    const description = defined(
      (reply as { embeds: { description: string }[] }).embeds[0],
    ).description;
    const positions = [
      'Major Gold',
      'Major Silver',
      'Legendary Player',
      'Alpha',
      'Beta',
      'Trogen Tjänst',
    ].map((name) => description.indexOf(name));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('reports a timeout when the league trophies lookup is slow', async () => {
    const competitionGroups = makeGroups({
      id: 1,
      name: 'Major Season',
      leagueId: 7,
      leagueName: 'tLoEG',
    });
    const databaseTimeout = mockDatabaseTimeout();
    databaseTimeout.run
      .mockImplementationOnce(async (work) => work)
      .mockImplementationOnce(async (_work, fallback) => fallback);
    const { service } = await makeService({
      competitionGroups,
      databaseTimeout,
    });

    expect(await service.resolve(1)).toBe(
      DEEPDIVE_COMPETITION_GROUP_TROPHIES_TIMEOUT_MESSAGE,
    );
  });
});

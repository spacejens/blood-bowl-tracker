import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type {
  TpCompetitionAward,
  TpCompetitionImportResult,
} from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  ImportRunnerService,
} from '@blood-bowl-tracker/import';
import type { TpMatch, TpRoster } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import type { RosterEntry } from '../source/roster-collection.service';
import type { TpDirectoryAwards } from './tp-awards-reader.service';
import { TpAwardsReaderService } from './tp-awards-reader.service';
import type { TpCompetitionSource } from './tp-competition-sources.service';
import { TpCompetitionsImportService } from './tp-competitions-import.service';

const AWARD: TpCompetitionAward = {
  id: 24112,
  awardType: 1,
  rosterId: '179769',
};
const ONE = { success: true, imported: 1, errors: [] };
const NOTHING = { success: true, imported: 0, errors: [] };
const IMPORTED: TpCompetitionImportResult = {
  competition: ONE,
  participation: { success: true, imported: 2, errors: [] },
  trophyAwards: ONE,
};
const NOT_IMPORTED: TpCompetitionImportResult = {
  competition: {
    success: false,
    imported: 0,
    errors: [{ item: 1, message: 'no group' }],
  },
  participation: NOTHING,
  trophyAwards: NOTHING,
};

function source(tpId: number, competition: string): TpCompetitionSource {
  return {
    tournament: {
      id: tpId,
      name: `Competition ${tpId}`,
      ruleSet: 25,
      phases: [],
      categoryIds: [],
      playoffPlaces: 6,
    },
    era: 'Fourth era',
    competition,
    slug: `slug-of-${competition}`,
    eraId: 600,
  };
}

function tpMatch(id: string, playedDate: string): TpMatch {
  return {
    id,
    playedDate: new Date(playedDate),
    name: `Match ${id}`,
    homeTeamTpId: '1',
    awayTeamTpId: '2',
    matchEvents: [],
    homeRosterPlayers: [],
    awayRosterPlayers: [],
    phaseOrder: 1,
    round: 1,
    winner: 'home',
  };
}

function rosterEntry(id: string, competition: string): RosterEntry {
  return {
    roster: mock<TpRoster>({ id }),
    era: 'Fourth era',
    competition,
    content: {},
  };
}

describe('TpCompetitionsImportService', () => {
  let service: TpCompetitionsImportService;
  let client: DeepMockProxy<ApiClient>;
  let awardsReader: MockProxy<TpAwardsReaderService>;
  let importRunner: MockProxy<ImportRunnerService>;
  let resultSpy: MockInstance<ImportResultService['result']>;

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    awardsReader = mock<TpAwardsReaderService>();
    awardsReader.getAwardsByDirectory.mockResolvedValue(new Map());
    importRunner = mock<ImportRunnerService>();
    importRunner.recordUpsertResult.mockResolvedValue(IMPORTED);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpCompetitionsImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: TpAwardsReaderService, useValue: awardsReader },
        { provide: ImportRunnerService, useValue: importRunner },
        // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
        // and `result` run for real.
        ImportResultService,
      ],
    }).compile();
    service = moduleRef.get(TpCompetitionsImportService);
    resultSpy = vi.spyOn(moduleRef.get(ImportResultService), 'result');
  });

  it("sends each competition with its dates, era, directory's registered rosters and awards", async () => {
    awardsReader.getAwardsByDirectory.mockResolvedValue(
      new Map([
        [
          'Fourth era::sasong-30',
          { folder: 'fourth-era/sasong-30', awards: [AWARD] },
        ],
      ]),
    );

    await service.importCompetitions({
      competitionsByTpId: new Map([[18442, source(18442, 'sasong-30')]]),
      matchesByCompetitionTpId: new Map([
        [18442, [tpMatch('1', '2026-01-10'), tpMatch('2', '2026-06-20')]],
      ]),
      rosters: [
        rosterEntry('163386', 'sasong-30'),
        rosterEntry('163386', 'sasong-30'),
        rosterEntry('179769', 'sasong-30'),
        rosterEntry('555', 'chaos-cup-8'),
      ],
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    expect(options.item).toEqual({ competition: 18442 });
    expect(options.buildErrorMessage(new Error('boom'))).toBe(
      'Failed to import competition 18442: boom',
    );
    expect(options.buildErrorMessage('boom')).toBe(
      'Failed to import competition 18442: boom',
    );
    client.tpCompetitions.import.mockResolvedValue(IMPORTED);
    await options.upsert();
    expect(client.tpCompetitions.import).toHaveBeenCalledWith({
      tournament: {
        id: 18442,
        name: 'Competition 18442',
        slug: 'slug-of-sasong-30',
        playoffPlaces: 6,
      },
      playedDates: [new Date('2026-01-10'), new Date('2026-06-20')],
      era: 'Fourth era',
      participantRosterIds: ['163386', '179769'],
      awards: [AWARD],
    });
  });

  it('sends the scheduled date of an unplayed match, and no date for one with none', async () => {
    const unplayed = (id: string, scheduledDate?: Date): TpMatch => {
      const match: TpMatch = tpMatch(id, '2026-01-10');
      delete match.playedDate;
      delete match.winner;
      if (scheduledDate !== undefined) {
        match.scheduledDate = scheduledDate;
      }
      return match;
    };
    await service.importCompetitions({
      competitionsByTpId: new Map([[18442, source(18442, 'sasong-30')]]),
      matchesByCompetitionTpId: new Map([
        [
          18442,
          [
            tpMatch('1', '2026-01-10'),
            unplayed('2', new Date('2026-06-20')),
            unplayed('3'),
          ],
        ],
      ]),
      rosters: [],
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    client.tpCompetitions.import.mockResolvedValue(IMPORTED);
    await options.upsert();
    expect(client.tpCompetitions.import).toHaveBeenCalledWith(
      expect.objectContaining({
        playedDates: [new Date('2026-01-10'), new Date('2026-06-20')],
      }),
    );
  });

  it('sends numeric and UUID roster ids of one directory alike, in first-seen order', async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    await service.importCompetitions({
      competitionsByTpId: new Map([[26674, source(26674, 'ogretoberfest-14')]]),
      matchesByCompetitionTpId: new Map(),
      rosters: [
        rosterEntry('167599', 'ogretoberfest-14'),
        rosterEntry(uuid, 'ogretoberfest-14'),
        rosterEntry('167599', 'ogretoberfest-14'),
      ],
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    client.tpCompetitions.import.mockResolvedValue(IMPORTED);
    await options.upsert();
    expect(client.tpCompetitions.import).toHaveBeenCalledWith(
      expect.objectContaining({ participantRosterIds: ['167599', uuid] }),
    );
  });

  it('sends empty lists for a competition with no matches, rosters or awards', async () => {
    await service.importCompetitions({
      competitionsByTpId: new Map([[18442, source(18442, 'sasong-30')]]),
      matchesByCompetitionTpId: new Map(),
      rosters: [],
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    client.tpCompetitions.import.mockResolvedValue(IMPORTED);
    await options.upsert();
    expect(client.tpCompetitions.import).toHaveBeenCalledWith(
      expect.objectContaining({
        playedDates: [],
        participantRosterIds: [],
        awards: [],
      }),
    );
  });

  it('tallies each stage across competitions and lists the competitions the server upserted', async () => {
    importRunner.recordUpsertResult
      .mockResolvedValueOnce(IMPORTED)
      .mockResolvedValueOnce(NOT_IMPORTED);

    const outcome = await service.importCompetitions({
      competitionsByTpId: new Map([
        [18442, source(18442, 'sasong-30')],
        [20000, source(20000, 'chaos-cup-8')],
      ]),
      matchesByCompetitionTpId: new Map(),
      rosters: [],
    });

    expect(resultSpy.mock.calls).toEqual([
      [{ imported: 1, errors: [{ item: 1, message: 'no group' }] }],
      [{ imported: 2, errors: [] }],
      [{ imported: 1, errors: [] }],
    ]);
    expect(outcome.importedTpIds).toEqual([18442]);
    expect(outcome.competitionResult).toBe(
      defined(resultSpy.mock.results[0]).value,
    );
  });

  it('counts nothing for a call that failed outright, recording the error in the competition stage', async () => {
    const failure = { item: { competition: 18442 }, message: 'boom' };
    importRunner.recordUpsertResult.mockImplementation((options) => {
      // The real ImportRunnerService pushes onto the errors array it's given
      // when its upsert call rejects. Mimicking that here proves
      // importCompetitions passes it the exact array its own competition
      // tally later reads back, not a copy.
      options.errors.push(failure);
      return Promise.resolve(undefined);
    });

    const outcome = await service.importCompetitions({
      competitionsByTpId: new Map([[18442, source(18442, 'sasong-30')]]),
      matchesByCompetitionTpId: new Map(),
      rosters: [],
    });

    expect(outcome.importedTpIds).toEqual([]);
    expect(resultSpy.mock.calls[0]).toEqual([
      { imported: 0, errors: [failure] },
    ]);
  });

  it('reports the awards of a directory no collected competition matches', async () => {
    awardsReader.getAwardsByDirectory.mockResolvedValue(
      new Map([
        [
          'Fourth era::gone',
          { folder: 'fourth-era/gone', awards: [AWARD, AWARD] },
        ],
      ]),
    );

    await service.importCompetitions({
      competitionsByTpId: new Map(),
      matchesByCompetitionTpId: new Map(),
      rosters: [],
    });

    expect(resultSpy.mock.calls[2]).toEqual([
      {
        imported: 0,
        errors: [
          {
            item: { directory: 'Fourth era::gone' },
            message:
              'Skipped 2 award row(s) in "fourth-era/gone": no imported competition matches that directory.',
          },
        ],
      },
    ]);
  });

  it('does not report the awards of a directory a collected competition consumed', async () => {
    awardsReader.getAwardsByDirectory.mockResolvedValue(
      new Map([
        [
          'Fourth era::sasong-30',
          { folder: 'fourth-era/sasong-30', awards: [AWARD] },
        ],
      ]),
    );

    await service.importCompetitions({
      competitionsByTpId: new Map([[18442, source(18442, 'sasong-30')]]),
      matchesByCompetitionTpId: new Map(),
      rosters: [],
    });

    expect(resultSpy.mock.calls[2]).toEqual([{ imported: 1, errors: [] }]);
  });

  it('does not report a directory whose awards list is empty', async () => {
    awardsReader.getAwardsByDirectory.mockResolvedValue(
      new Map([
        ['Fourth era::gone', { folder: 'fourth-era/gone', awards: [] }],
      ]),
    );

    await service.importCompetitions({
      competitionsByTpId: new Map(),
      matchesByCompetitionTpId: new Map(),
      rosters: [],
    });

    expect(resultSpy.mock.calls[2]).toEqual([{ imported: 0, errors: [] }]);
  });

  it('reports an unreadable awards file in the trophy-awards stage', async () => {
    const unreadable = { item: { filename: 'awards_x.json' }, message: 'bad' };
    awardsReader.getAwardsByDirectory.mockImplementation((errors) => {
      errors.push(unreadable);
      return Promise.resolve(new Map<string, TpDirectoryAwards>());
    });

    await service.importCompetitions({
      competitionsByTpId: new Map(),
      matchesByCompetitionTpId: new Map(),
      rosters: [],
    });

    expect(resultSpy.mock.calls[2]).toEqual([
      { imported: 0, errors: [unreadable] },
    ]);
  });
});

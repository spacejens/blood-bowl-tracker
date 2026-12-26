import type { ImportError } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  CompetitionGroupsImportService,
  ExternalSystemBootstrapService,
  ImportResultService,
  ReferenceLookupService,
  ResolvedReferencesService,
  TrophiesImportService,
  TrophyAwardsImportService,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it, type MockInstance, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { BblCompetitionEntry } from '../competitions/bbl-competitions-import.service';
import { BblCompetitionTrophyReaderService } from '../matches/bbl-competition-trophy-reader.service';
import type { CompetitionTrophyRows } from '../matches/competition-trophy-page-parser';
import {
  LOOKUP_TRANSPORT_ERROR,
  mockReferenceLookup,
  mockTransportFailedLookup,
} from '../shared/reference-lookup-mock.test-helpers';
import {
  BblTrophyAwardsImportService,
  type ImportBblTrophyAwardsOptions,
} from './bbl-trophy-awards-import.service';

/** Call-through spy on the real ImportResultService.result. */
type ResultSpy = MockInstance<ImportResultService['result']>;

function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

interface Mocks {
  trophyReader: MockProxy<BblCompetitionTrophyReaderService>;
  trophiesImport: MockProxy<TrophiesImportService>;
  trophyAwardsImport: MockProxy<TrophyAwardsImportService>;
  competitionGroupsImport: MockProxy<CompetitionGroupsImportService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  resultSpy: ResultSpy;
  lookup: MockProxy<ReferenceLookupService>;
}

/** The numeric id the mocked bootstrap assigns to the BBL external system. */
const BBL_SYSTEM_ID = 7;

/** A BblCompetitionEntry fixture keyed under the BBL system by `bblId`. */
function makeCompetition(
  bblId: string,
  overrides: Partial<BblCompetitionEntry> = {},
): BblCompetitionEntry {
  return {
    upsert: {
      name: `Competition ${bblId}`,
      type: 'season',
      eraId: 200,
      teamEraIds: [],
      externalIds: [{ externalSystemId: BBL_SYSTEM_ID, externalId: bblId }],
    },
    competitionGroupId: 9,
    ...overrides,
  };
}

async function makeService(
  rowsByCompetitionId: Map<string, CompetitionTrophyRows>,
  competitionIdsByBblId: Map<string, number> = new Map([['1', 11]]),
): Promise<{ service: BblTrophyAwardsImportService; mocks: Mocks }> {
  const trophyReader = mock<BblCompetitionTrophyReaderService>();
  const trophiesImport = mock<TrophiesImportService>();
  const trophyAwardsImport = mock<TrophyAwardsImportService>();
  const competitionGroupsImport = mock<CompetitionGroupsImportService>();
  const bootstrap = mock<ExternalSystemBootstrapService>();
  const lookup = mock<ReferenceLookupService>();
  trophyReader.getRowsByCompetitionId.mockResolvedValue(rowsByCompetitionId);
  bootstrap.bootstrap.mockResolvedValue({
    ok: true,
    ids: [BBL_SYSTEM_ID],
  });
  // Default: every label resolves to trophy 100, every award write succeeds.
  trophiesImport.upsert.mockResolvedValue({
    id: 100,
  } as never);
  trophyAwardsImport.upsert.mockResolvedValue({
    id: 500,
  } as never);
  mockReferenceLookup(lookup, { competition: competitionIdsByBblId });
  // Default: two curated groups. Every fixture competition below is in group
  // 9 ("Major Season") unless a test overrides it.
  competitionGroupsImport.listCompetitionGroups.mockResolvedValue([
    { id: 9, name: 'Major Season' },
    { id: 10, name: 'Minor Season' },
  ] as never);

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblTrophyAwardsImportService,
      ResolvedReferencesService,
      {
        provide: BblCompetitionTrophyReaderService,
        useValue: trophyReader,
      },
      { provide: TrophiesImportService, useValue: trophiesImport },
      {
        provide: TrophyAwardsImportService,
        useValue: trophyAwardsImport,
      },
      {
        provide: CompetitionGroupsImportService,
        useValue: competitionGroupsImport,
      },
      { provide: ExternalSystemBootstrapService, useValue: bootstrap },
      // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
      // and `result` run for real.
      ImportResultService,
      { provide: ReferenceLookupService, useValue: lookup },
    ],
  }).compile();

  const resultSpy = vi.spyOn(moduleRef.get(ImportResultService), 'result');

  return {
    service: moduleRef.get(BblTrophyAwardsImportService),
    mocks: {
      trophyReader,
      trophiesImport,
      trophyAwardsImport,
      competitionGroupsImport,
      bootstrap,
      resultSpy,
      lookup,
    },
  };
}

function options(
  overrides: Partial<ImportBblTrophyAwardsOptions> = {},
): ImportBblTrophyAwardsOptions {
  return {
    competitionEntriesByBblId: new Map([['1', makeCompetition('1')]]),
    teamEraIdsByCompetitionBblId: new Map([['1', new Map([['sew', 21]])]]),
    playerIdsByPid: new Map([
      ['102', 31],
      ['103', 32],
    ]),
    teamEraIdsByPid: new Map([
      ['102', 41],
      ['103', 42],
    ]),
    ...overrides,
  };
}

const rows = (
  teamTrophies: CompetitionTrophyRows['teamTrophies'],
  playerPrizes: CompetitionTrophyRows['playerPrizes'] = [],
): Map<string, CompetitionTrophyRows> =>
  new Map([['1', { teamTrophies, playerPrizes }]]);

describe('BblTrophyAwardsImportService', () => {
  it('records a team award with no player', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );

    const outcome = await service.importTrophyAwards(options());

    expect(mocks.trophiesImport.upsert).toHaveBeenCalledWith(
      {
        externalIds: [
          {
            externalSystemId: 7,
            externalId: 'Major 1st-Major Season',
          },
        ],
      },
      [],
    );
    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledWith(
      { trophyId: 100, competitionId: 11, teamEraId: 21, playerId: null },
      expect.anything(),
    );
    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(outcome.result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
  });

  it("records a player award under the player's own team era", async () => {
    const { service, mocks } = await makeService(
      rows([], [{ label: 'Top Scorer', pid: '102' }]),
    );

    await service.importTrophyAwards(options());

    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledWith(
      { trophyId: 100, competitionId: 11, teamEraId: 41, playerId: 31 },
      expect.anything(),
    );
  });

  it('records one row per tied player', async () => {
    const { service, mocks } = await makeService(
      rows(
        [],
        [
          { label: 'Top Intercepter', pid: '102' },
          { label: 'Top Intercepter', pid: '103' },
        ],
      ),
    );

    await service.importTrophyAwards(options());

    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledTimes(2);
    expect(
      mocks.trophyAwardsImport.upsert.mock.calls.map(([data]) => data.playerId),
    ).toEqual([31, 32]);
    // The label is resolved once and reused for both rows.
    expect(mocks.trophiesImport.upsert).toHaveBeenCalledTimes(1);
    expect(resultArgs(mocks.resultSpy).imported).toBe(2);
  });

  it('skips a competition that was not imported', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );

    await service.importTrophyAwards(
      options({ competitionEntriesByBblId: new Map() }),
    );

    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    expect(resultArgs(mocks.resultSpy).errors).toEqual([
      {
        item: { competition: '1' },
        message:
          'Skipping trophy awards for competition id 1: it was not imported.',
      },
    ]);
  });

  it('records the competition lookup transport failure and tags the skip transport', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
      new Map(),
    );
    mockTransportFailedLookup(mocks.lookup, ['competition']);

    await service.importTrophyAwards(options());

    expect(resultArgs(mocks.resultSpy).errors).toEqual([
      LOOKUP_TRANSPORT_ERROR,
      {
        item: { competition: '1' },
        message:
          'Skipping trophy awards for competition id 1: it was not imported.',
        kind: 'transport',
      },
    ]);
  });

  it('leaves the skip of a competition with no entry untagged when the lookup failed in transport', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );
    mockTransportFailedLookup(mocks.lookup, ['competition']);

    await service.importTrophyAwards(
      options({ competitionEntriesByBblId: new Map() }),
    );

    expect(resultArgs(mocks.resultSpy).errors).toEqual([
      LOOKUP_TRANSPORT_ERROR,
      {
        item: { competition: '1' },
        message:
          'Skipping trophy awards for competition id 1: it was not imported.',
      },
    ]);
  });

  it('skips a competition whose group is not in the curated catalog', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );

    await service.importTrophyAwards(
      options({
        competitionEntriesByBblId: new Map([
          ['1', makeCompetition('1', { competitionGroupId: 404 })],
        ]),
      }),
    );

    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    expect(resultArgs(mocks.resultSpy).errors).toEqual([
      {
        item: { competition: '1' },
        message:
          'Skipping trophy awards for competition id 1: its competition ' +
          'group 404 is not in the curated competition-group catalog.',
      },
    ]);
  });

  it('aborts when the competition-groups list cannot be fetched', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );
    mocks.competitionGroupsImport.listCompetitionGroups.mockResolvedValue(
      undefined,
    );

    const outcome = await service.importTrophyAwards(options());

    expect(outcome.result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    expect(mocks.trophyReader.getRowsByCompetitionId).not.toHaveBeenCalled();
  });

  it('records a skip error for an unresolvable team code', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'nope' }]),
    );

    await service.importTrophyAwards(options());

    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    const { errors, imported } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(errors).toEqual([
      {
        item: { competition: '1', trophy: 'Major 1st' },
        message:
          'Skipping the "Major 1st" award in competition 1: could not ' +
          'resolve team code "nope" to a team era in its competition.',
      },
    ]);
  });

  it('records a skip error for every team-trophy row when a competition is entirely absent from teamEraIdsByCompetitionBblId', async () => {
    const { service, mocks } = await makeService(
      rows([
        { label: 'Major 1st', teamCode: 'sew' },
        { label: 'Major 2nd', teamCode: 'nsl' },
      ]),
    );

    await service.importTrophyAwards(
      options({ teamEraIdsByCompetitionBblId: new Map() }),
    );

    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    const { errors, imported } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(errors).toHaveLength(2);
    expect(errors[0]?.message).toContain('sew');
    expect(errors[1]?.message).toContain('nsl');
  });

  it('records a skip error for an unresolvable pid', async () => {
    const { service, mocks } = await makeService(
      rows([], [{ label: 'Top Scorer', pid: '999' }]),
    );

    await service.importTrophyAwards(options());

    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    expect(resultArgs(mocks.resultSpy).errors).toEqual([
      {
        item: { competition: '1', trophy: 'Top Scorer' },
        message:
          'Skipping the "Top Scorer" award in competition 1: player "999" ' +
          'was not imported.',
      },
    ]);
  });

  it('reports no dropped-row summary when a repeated label resolved', async () => {
    const { service, mocks } = await makeService(
      rows(
        [],
        [
          { label: 'Top Scorer', pid: '102' },
          { label: 'Top Scorer', pid: '103' },
        ],
      ),
    );

    await service.importTrophyAwards(options());

    expect(resultArgs(mocks.resultSpy).errors).toEqual([]);
  });

  it('skips every row of an unrecognized trophy label, resolving it once', async () => {
    const { service, mocks } = await makeService(
      rows(
        [],
        [
          { label: 'Made Up Prize', pid: '102' },
          { label: 'Made Up Prize', pid: '103' },
        ],
      ),
    );
    // TrophiesImportService records its own error and answers undefined when
    // the label matches no curated trophy.
    mocks.trophiesImport.upsert.mockResolvedValue(undefined);

    await service.importTrophyAwards(options());

    // Resolved once per row-group (memoized), which is one composite attempt
    // plus one bare-label fallback since neither matches a curated trophy.
    expect(mocks.trophiesImport.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    expect(resultArgs(mocks.resultSpy).imported).toBe(0);
  });

  it('does not count an award whose write failed', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );
    mocks.trophyAwardsImport.upsert.mockResolvedValue(undefined);

    await service.importTrophyAwards(options());

    expect(resultArgs(mocks.resultSpy).imported).toBe(0);
  });

  it('memoizes an unresolved label per run and keeps processing later competitions', async () => {
    const rowsByCompetitionId = new Map<string, CompetitionTrophyRows>([
      [
        '1',
        {
          teamTrophies: [],
          playerPrizes: [{ label: 'Made Up Prize', pid: '102' }],
        },
      ],
      [
        '2',
        {
          teamTrophies: [{ label: 'Made Up Prize', teamCode: 'sew' }],
          playerPrizes: [{ label: 'Top Scorer', pid: '103' }],
        },
      ],
    ]);
    const { service, mocks } = await makeService(
      rowsByCompetitionId,
      new Map([
        ['1', 11],
        ['2', 12],
      ]),
    );
    // Every label resolves to trophy 100 except the made-up one (composite or
    // bare), which TrophiesImportService answers undefined for (as it would
    // for any external id matching no curated trophy).
    mocks.trophiesImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        defined(data.externalIds[0]).externalId.startsWith('Made Up Prize')
          ? undefined
          : ({ id: 100 } as never),
      ),
    );

    await service.importTrophyAwards(
      options({
        competitionEntriesByBblId: new Map([
          ['1', makeCompetition('1')],
          ['2', makeCompetition('2')],
        ]),
        teamEraIdsByCompetitionBblId: new Map([
          ['1', new Map([['sew', 21]])],
          ['2', new Map([['sew', 22]])],
        ]),
      }),
    );

    // The unrecognized label is resolved once for the whole run, not once
    // per competition that references it: one composite attempt plus one
    // bare-label fallback, both memoized under the same group-scoped key.
    expect(
      mocks.trophiesImport.upsert.mock.calls.filter(([data]) =>
        defined(data.externalIds[0]).externalId.startsWith('Made Up Prize'),
      ),
    ).toHaveLength(2);
    // Competition 2's other, resolvable row still got written, proving the
    // loop moved on after competition 1's (and competition 2's own) skip.
    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledWith(
      { trophyId: 100, competitionId: 12, teamEraId: 42, playerId: 32 },
      expect.anything(),
    );
  });

  it('reports a summary error for further rows dropped by an already-failed label', async () => {
    const rowsByCompetitionId = new Map<string, CompetitionTrophyRows>([
      [
        '1',
        {
          teamTrophies: [],
          playerPrizes: [
            { label: 'Made Up Prize', pid: '102' },
            { label: 'Made Up Prize', pid: '103' },
          ],
        },
      ],
      [
        '2',
        {
          teamTrophies: [{ label: 'Made Up Prize', teamCode: 'sew' }],
          playerPrizes: [],
        },
      ],
    ]);
    const { service, mocks } = await makeService(
      rowsByCompetitionId,
      new Map([
        ['1', 11],
        ['2', 12],
      ]),
    );
    mocks.trophiesImport.upsert.mockResolvedValue(undefined);

    await service.importTrophyAwards(
      options({
        competitionEntriesByBblId: new Map([
          ['1', makeCompetition('1')],
          ['2', makeCompetition('2')],
        ]),
        teamEraIdsByCompetitionBblId: new Map([
          ['1', new Map([['sew', 21]])],
          ['2', new Map([['sew', 22]])],
        ]),
      }),
    );

    // The key is resolved (one composite attempt plus one bare-label
    // fallback, whose failure TrophiesImportService records) once; the two
    // later rows that also referenced it are dropped silently unless a
    // summary error is added for them.
    expect(mocks.trophiesImport.upsert).toHaveBeenCalledTimes(2);
    const { errors } = resultArgs(mocks.resultSpy);
    const summaryErrors = errors.filter((error) =>
      error.message.includes('2 further'),
    );
    expect(summaryErrors).toHaveLength(1);
    expect(summaryErrors[0]?.message).toContain(
      '"Made Up Prize" label in competition group "Major Season"',
    );
  });

  it('resolves a trophy by its group-scoped composite external id first', async () => {
    const { service, mocks } = await makeService(
      rows([], [{ label: 'Deadliest Player', pid: '102' }]),
    );
    mocks.trophiesImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        defined(data.externalIds[0]).externalId ===
          'Deadliest Player-Major Season'
          ? ({ id: 201 } as never)
          : undefined,
      ),
    );

    await service.importTrophyAwards(options());

    expect(mocks.trophiesImport.upsert).toHaveBeenCalledWith(
      {
        externalIds: [
          {
            externalSystemId: BBL_SYSTEM_ID,
            externalId: 'Deadliest Player-Major Season',
          },
        ],
      },
      expect.any(Array),
    );
    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledWith(
      { trophyId: 201, competitionId: 11, teamEraId: 41, playerId: 31 },
      expect.any(Array),
    );
  });

  it('falls back to the bare label when no group-scoped trophy exists', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );
    mocks.trophiesImport.upsert.mockImplementation((data) =>
      Promise.resolve(
        defined(data.externalIds[0]).externalId === 'Major 1st'
          ? ({ id: 300 } as never)
          : undefined,
      ),
    );

    await service.importTrophyAwards(options());

    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledWith(
      { trophyId: 300, competitionId: 11, teamEraId: 21, playerId: null },
      expect.any(Array),
    );
    // The failed composite attempt must not pollute the run's import errors:
    // a self-disambiguating team label legitimately has no composite row.
    expect(resultArgs(mocks.resultSpy).errors).toEqual([]);
  });

  it('does not conflate the same label awarded in two different groups', async () => {
    const { service, mocks } = await makeService(
      new Map([
        [
          '1',
          {
            teamTrophies: [],
            playerPrizes: [{ label: 'Deadliest Player', pid: '102' }],
          },
        ],
        [
          '2',
          {
            teamTrophies: [],
            playerPrizes: [{ label: 'Deadliest Player', pid: '103' }],
          },
        ],
      ]),
      new Map([
        ['1', 11],
        ['2', 12],
      ]),
    );
    mocks.trophiesImport.upsert.mockImplementation((data) => {
      const externalId = defined(data.externalIds[0]).externalId;
      if (externalId === 'Deadliest Player-Major Season') {
        return Promise.resolve({ id: 201 } as never);
      }
      if (externalId === 'Deadliest Player-Minor Season') {
        return Promise.resolve({ id: 202 } as never);
      }
      return Promise.resolve(undefined);
    });

    await service.importTrophyAwards(
      options({
        competitionEntriesByBblId: new Map([
          ['1', makeCompetition('1')],
          ['2', makeCompetition('2', { competitionGroupId: 10 })],
        ]),
        teamEraIdsByCompetitionBblId: new Map([
          ['1', new Map([['sew', 21]])],
          ['2', new Map([['sew', 22]])],
        ]),
      }),
    );

    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledWith(
      { trophyId: 201, competitionId: 11, teamEraId: 41, playerId: 31 },
      expect.any(Array),
    );
    expect(mocks.trophyAwardsImport.upsert).toHaveBeenCalledWith(
      { trophyId: 202, competitionId: 12, teamEraId: 42, playerId: 32 },
      expect.any(Array),
    );
  });

  it('reports an unresolvable label under its group-scoped key', async () => {
    const { service, mocks } = await makeService(
      rows(
        [],
        [
          { label: 'Unknown Prize', pid: '102' },
          { label: 'Unknown Prize', pid: '103' },
        ],
      ),
    );
    mocks.trophiesImport.upsert.mockResolvedValue(undefined);

    await service.importTrophyAwards(options());

    expect(mocks.trophyAwardsImport.upsert).not.toHaveBeenCalled();
    expect(resultArgs(mocks.resultSpy).errors).toContainEqual({
      item: { trophy: 'Unknown Prize' },
      message:
        'Skipped 1 further award row(s) referencing the "Unknown Prize" ' +
        'label in competition group "Major Season": it could not be ' +
        'resolved (see the earlier error for this label/group).',
    });
  });

  it('bails with the bootstrap error when the external system cannot be upserted', async () => {
    const { service, mocks } = await makeService(
      rows([{ label: 'Major 1st', teamCode: 'sew' }]),
    );
    const bootstrapError: ImportError = {
      item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME] },
      message: 'boom',
    };
    mocks.bootstrap.bootstrap.mockResolvedValue({
      ok: false,
      error: bootstrapError,
    });

    await service.importTrophyAwards(options());

    expect(mocks.bootstrap.bootstrap).toHaveBeenCalledWith(
      [{ name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' }],
      'Failed to upsert external system: ',
    );
    expect(mocks.trophyReader.getRowsByCompetitionId).not.toHaveBeenCalled();
    expect(resultArgs(mocks.resultSpy).errors).toEqual([bootstrapError]);
  });
});

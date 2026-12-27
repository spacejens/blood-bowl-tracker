import type { ImportError } from '@blood-bowl-tracker/import';
import {
  ErasImportService,
  ExternalSystemBootstrapService,
  ImportResultService,
  NameExternalIdService,
  TP_EXTERNAL_SYSTEM,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/import';
import type { TpTournament } from '@blood-bowl-tracker/parse-tp';
import { TournamentParserService } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock, MockInstance } from 'vitest';
import { describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { curatedEra } from '../import-package.test-helpers';
import type { TpSourceFile } from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';
import type { EraDataConfig } from './era-data-config.service';
import { EraDataConfigService } from './era-data-config.service';
import { TpErasImportService } from './tp-eras-import.service';

interface MakeServiceOptions {
  getEras: () => EraDataConfig[];
  files: TpSourceReader['filesOfType'];
  bootstrap: Mock<ExternalSystemBootstrapService['bootstrap']>;
  upsertEra: Mock<ErasImportService['upsert']>;
}

/**
 * The canned TpTournament the mocked TournamentParserService.parse returns.
 * The real Zod validation (including which fields are required and the
 * message it produces) is covered by
 * packages/parse-tp/src/tournament-parser.service.spec.ts; this spec only
 * needs parse() to succeed or fail on demand.
 */
const CANNED_TOURNAMENT: TpTournament = {
  id: 1,
  name: 'T',
  ruleSet: 20,
  phases: [],
  categoryIds: [],
};

type EraRecord = Awaited<ReturnType<ErasImportService['upsert']>>;

/** A full upsert result for the tests that only care about an era's identity. */
function eraRecord(id: number, name: string): NonNullable<EraRecord> {
  return {
    id,
    name,
    leagueId: 1,
    rulesSetIds: [1],
    rulesSetNames: ['BB2020'],
    startDate: '2024-01-01',
    endDate: null,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    created: true,
  };
}

type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

async function makeService({
  getEras,
  files,
  bootstrap,
  upsertEra,
}: MakeServiceOptions): Promise<{
  service: TpErasImportService;
  resultSpy: ResultSpy;
  tournamentParser: MockProxy<TournamentParserService>;
  sourceReader: MockProxy<TpSourceReader>;
}> {
  const eraDataConfig = mock<EraDataConfigService>();
  eraDataConfig.getEras.mockImplementation(getEras);
  const erasImport = mock<ErasImportService>();
  erasImport.upsert.mockImplementation(upsertEra);
  const sourceReader = mock<TpSourceReader>();
  sourceReader.filesOfType.mockImplementation(files);
  const baseFiles = new Set([
    'tournament_a.json',
    'tournament_b.json',
    'tournament_broken.json',
    'tournament_broken1.json',
    'tournament_broken2.json',
  ]);
  sourceReader.isBaseTournamentFile.mockImplementation((filename: string) =>
    baseFiles.has(filename),
  );
  const externalSystemBootstrap = mock<ExternalSystemBootstrapService>();
  externalSystemBootstrap.bootstrap.mockImplementation(bootstrap);
  const tournamentParser = mock<TournamentParserService>();
  tournamentParser.parse.mockReturnValue(CANNED_TOURNAMENT);

  const moduleRef = await Test.createTestingModule({
    providers: [
      TpErasImportService,
      { provide: EraDataConfigService, useValue: eraDataConfig },
      { provide: ErasImportService, useValue: erasImport },
      { provide: TpSourceReader, useValue: sourceReader },
      {
        provide: ExternalSystemBootstrapService,
        useValue: externalSystemBootstrap,
      },
      { provide: TournamentParserService, useValue: tournamentParser },
      // Pure and constructor-free (CLAUDE.md carve-out): these run for real.
      NameExternalIdService,
      ImportResultService,
    ],
  }).compile();
  return {
    service: moduleRef.get(TpErasImportService),
    resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
    tournamentParser,
    sourceReader,
  };
}

function makeFiles(entries: TpSourceFile[]): () => AsyncIterable<TpSourceFile> {
  return async function* () {
    await Promise.resolve();
    for (const entry of entries) {
      yield entry;
    }
  };
}

/**
 * Models TpSourceReader.filesOfType() throwing partway through iteration, e.g. when
 * a later era's configured data directory does not exist on disk.
 */
function makeFilesThatThrow(
  entries: TpSourceFile[],
  error: Error,
): () => AsyncIterable<TpSourceFile> {
  return async function* () {
    await Promise.resolve();
    for (const entry of entries) {
      yield entry;
    }
    throw error;
  };
}

function tournamentFile(
  era: string,
  filename: string,
  ruleSet: number,
): TpSourceFile {
  return {
    era,
    competition: 'comp',
    folder: 'third-era/comp',
    type: 'tournament',
    filename,
    content: { id: 1, name: 'T', ruleSet },
  };
}

const eras: EraDataConfig[] = [
  { name: 'Third era', dataSubdir: 'third-era' },
  { name: 'Fourth era', dataSubdir: 'fourth-era' },
];

const thirdEra = {
  ...curatedEra({
    id: 500,
    name: 'Third era',
    rulesSetIds: [200],
    rulesSetNames: ['BB2020'],
    startDate: '2023-06-15',
    endDate: '2026-01-01',
  }),
  created: true,
};
const fourthEra = {
  ...curatedEra({
    id: 600,
    name: 'Fourth era',
    rulesSetIds: [300],
    rulesSetNames: ['BB2025'],
    startDate: '2026-01-01',
    endDate: null,
  }),
  created: true,
};

describe('TpErasImportService', () => {
  it('attaches the TP id to each curated era, found by its Name id, sending nothing else', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValueOnce(thirdEra)
      .mockResolvedValueOnce(fourthEra);
    const { service, resultSpy } = await makeService({
      getEras: () => eras,
      files: makeFiles([
        tournamentFile('Third era', 'tournament_third-cup.json', 20),
        tournamentFile('Fourth era', 'tournament_fourth-cup.json', 25),
      ]),
      bootstrap,
      upsertEra,
    });

    await service.importEras();

    expect(bootstrap).toHaveBeenCalledWith([
      TP_EXTERNAL_SYSTEM,
      { name: 'Name', category: 'bookkeeping' },
    ]);
    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(2);
    expect(errors).toEqual([]);
    expect(upsertEra).toHaveBeenNthCalledWith(
      1,
      {
        rulesSetIds: [],
        externalIds: [
          { externalSystemId: 2, externalId: 'Third era' },
          { externalSystemId: 1, externalId: 'Third era' },
        ],
      },
      expect.any(Array),
    );
    expect(upsertEra).toHaveBeenNthCalledWith(
      2,
      {
        rulesSetIds: [],
        externalIds: [
          { externalSystemId: 2, externalId: 'Fourth era' },
          { externalSystemId: 1, externalId: 'Fourth era' },
        ],
      },
      expect.any(Array),
    );
  });

  it('returns every upserted curated era keyed by its configured name', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValueOnce(thirdEra)
      .mockResolvedValueOnce(fourthEra);
    const { service } = await makeService({
      getEras: () => eras,
      files: makeFiles([]),
      bootstrap,
      upsertEra,
    });

    const { erasByName } = await service.importEras();

    expect(erasByName.entries().toArray()).toEqual([
      ['Third era', thirdEra],
      ['Fourth era', fourthEra],
    ]);
  });

  it('leaves an era missing from the catalog out of the map, keeping only its upsert error', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const missingField = {
      item: { externalIds: [] },
      message: 'Failed to import era "Third era": name is required',
    };
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockImplementationOnce((_data: unknown, errors: unknown[]) => {
        errors.push(missingField);
        return Promise.resolve(undefined);
      })
      .mockResolvedValueOnce(fourthEra);
    const { service, resultSpy } = await makeService({
      getEras: () => eras,
      files: makeFiles([]),
      bootstrap,
      upsertEra,
    });

    const { erasByName } = await service.importEras();

    expect(upsertEra).toHaveBeenCalledTimes(2);
    expect(resultArgs(resultSpy)).toEqual({
      imported: 1,
      errors: [missingField],
    });
    expect(erasByName.keys().toArray()).toEqual(['Fourth era']);
  });

  it('passes silently when one era directory reports a single rule-set code', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValue(eraRecord(500, 'Third era'));
    const { service, resultSpy } = await makeService({
      getEras: () => [defined(eras[0])],
      files: makeFiles([
        tournamentFile('Third era', 'tournament_a.json', 20),
        tournamentFile('Third era', 'tournament_b.json', 20),
        // A variant file (two underscores) must be ignored by the check.
        tournamentFile('Third era', 'tournament_a_coach-stats.json', 99),
      ]),
      bootstrap,
      upsertEra,
    });

    await service.importEras();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toHaveLength(0);
  });

  it('only parses base tournament files for the rule-set check', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValue(eraRecord(500, 'Third era'));
    const { service, tournamentParser, sourceReader } = await makeService({
      getEras: () => [defined(eras[0])],
      files: makeFiles([
        tournamentFile('Third era', 'tournament_a.json', 20),
        tournamentFile('Third era', 'tournament_a_coach-stats.json', 99),
      ]),
      bootstrap,
      upsertEra,
    });

    await service.importEras();

    expect(sourceReader.filesOfType).toHaveBeenCalledWith(
      'tournament',
      expect.any(Function),
    );
    expect(tournamentParser.parse).toHaveBeenCalledTimes(1);
    expect(tournamentParser.parse).toHaveBeenCalledWith({
      id: 1,
      name: 'T',
      ruleSet: 20,
    });
  });

  it('records an error but still upserts when an era directory reports mismatched codes', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValue(eraRecord(500, 'Third era'));
    const { service, resultSpy, tournamentParser } = await makeService({
      getEras: () => [defined(eras[0])],
      files: makeFiles([
        tournamentFile('Third era', 'tournament_a.json', 20),
        tournamentFile('Third era', 'tournament_b.json', 21),
      ]),
      bootstrap,
      upsertEra,
    });
    tournamentParser.parse
      .mockReturnValueOnce({
        id: 1,
        name: 'T',
        ruleSet: 20,
        phases: [],
        categoryIds: [],
      })
      .mockReturnValueOnce({
        id: 1,
        name: 'T',
        ruleSet: 21,
        phases: [],
        categoryIds: [],
      });

    await service.importEras();

    expect(upsertEra).toHaveBeenCalledTimes(1);
    // Diagnostic error recorded, but the era still imported.
    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([
      {
        item: eras[0],
        message:
          'Era "Third era": tournaments report differing TP rule-set codes (20, 21); a tournament may live under the wrong era subdirectory.',
      },
    ]);
  });

  it('lists differing rule-set codes in numeric order', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValue(eraRecord(500, 'Third era'));
    const { service, resultSpy, tournamentParser } = await makeService({
      getEras: () => [defined(eras[0])],
      files: makeFiles([
        tournamentFile('Third era', 'tournament_a.json', 0),
        tournamentFile('Third era', 'tournament_b.json', 0),
      ]),
      bootstrap,
      upsertEra,
    });
    tournamentParser.parse
      .mockReturnValueOnce({ ...CANNED_TOURNAMENT, ruleSet: 100 })
      .mockReturnValueOnce({ ...CANNED_TOURNAMENT, ruleSet: 9 });

    await service.importEras();

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('codes (9, 100)');
  });

  it('records a diagnostic error but still upserts when a tournament file fails to parse', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValue(eraRecord(500, 'Third era'));
    const { service, resultSpy, tournamentParser } = await makeService({
      getEras: () => [defined(eras[0])],
      files: makeFiles([
        {
          era: 'Third era',
          competition: 'comp',
          folder: 'third-era/comp',
          type: 'tournament',
          filename: 'tournament_broken.json',
          content: { file: 'tournament_broken.json' },
        },
      ]),
      bootstrap,
      upsertEra,
    });
    tournamentParser.parse.mockImplementationOnce(() => {
      throw new Error('Invalid TP tournament JSON: missing ruleSet');
    });

    await service.importEras();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([
      {
        item: eras[0],
        message:
          'Era "Third era": 1 tournament file(s) could not be parsed for the rule-set consistency check (third-era/comp/tournament_broken.json: Invalid TP tournament JSON: missing ruleSet).',
      },
    ]);
  });

  it('records one error but still upserts every era when the rule-set scan throws partway through', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValueOnce(eraRecord(500, 'Third era'))
      .mockResolvedValueOnce(eraRecord(600, 'Fourth era'));
    const { service, resultSpy } = await makeService({
      getEras: () => eras,
      files: makeFilesThatThrow(
        [tournamentFile('Third era', 'tournament_third-cup.json', 20)],
        new Error(
          'Era data directory not found: /data/fourth-era (configured for era "Fourth era").',
        ),
      ),
      bootstrap,
      upsertEra,
    });

    await service.importEras();

    // Both eras are still upserted from config even though the shared scan
    // aborted after the first era's files, since it errored on the second.
    expect(upsertEra).toHaveBeenCalledTimes(2);
    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(2);
    expect(errors).toEqual([
      {
        item: { eras: ['Third era', 'Fourth era'] },
        message:
          'Could not complete the rule-set-code consistency scan across era tournament files: Era data directory not found: /data/fourth-era (configured for era "Fourth era").',
      },
    ]);
  });

  it('accumulates every parse failure for an era, not just the last one', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValue(eraRecord(500, 'Third era'));
    const { service, resultSpy, tournamentParser } = await makeService({
      getEras: () => [defined(eras[0])],
      files: makeFiles([
        {
          era: 'Third era',
          competition: 'comp',
          folder: 'third-era/comp',
          type: 'tournament',
          filename: 'tournament_broken1.json',
          content: { file: 'tournament_broken1.json' },
        },
        {
          era: 'Third era',
          competition: 'comp',
          folder: 'third-era/comp',
          type: 'tournament',
          filename: 'tournament_broken2.json',
          content: { file: 'tournament_broken2.json' },
        },
      ]),
      bootstrap,
      upsertEra,
    });
    tournamentParser.parse
      .mockImplementationOnce(() => {
        throw new Error('Invalid TP tournament JSON: missing ruleSet');
      })
      .mockImplementationOnce(() => {
        throw new Error('Invalid TP tournament JSON: missing ruleSet');
      })
      .mockReturnValue(CANNED_TOURNAMENT);

    await service.importEras();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toHaveLength(1);
    const error = defined(errors[0]);
    expect(error.message).toContain('2 tournament file(s) could not be parsed');
    expect(error.message).toContain(
      '(third-era/comp/tournament_broken1.json: Invalid TP tournament JSON: missing ruleSet; third-era/comp/tournament_broken2.json: Invalid TP tournament JSON: missing ruleSet)',
    );
  });

  it('records a base tournament file that is not valid JSON and still checks the rest, ignoring a subpage', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValue(eraRecord(500, 'Third era'));
    const unreadable = {
      era: 'Third era',
      competition: 'comp',
      folder: 'third-era/comp',
      type: 'tournament',
      error: new Error('Unexpected end of JSON input'),
    } as const;
    const { service, resultSpy, tournamentParser } = await makeService({
      getEras: () => [defined(eras[0])],
      files: async function* (_type, onUnreadable) {
        await Promise.resolve();
        onUnreadable?.({ ...unreadable, filename: 'tournament_broken.json' });
        onUnreadable?.({ ...unreadable, filename: 'tournament_a_news.json' });
        yield tournamentFile('Third era', 'tournament_a.json', 20);
      },
      bootstrap,
      upsertEra,
    });

    await service.importEras();

    expect(tournamentParser.parse).toHaveBeenCalledTimes(1);
    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([
      {
        item: eras[0],
        message:
          'Era "Third era": 1 tournament file(s) could not be parsed for the rule-set consistency check (third-era/comp/tournament_broken.json: Unexpected end of JSON input).',
      },
    ]);
  });

  it('records one error and imports nothing when the era config cannot be read', async () => {
    const bootstrap = vi.fn<ExternalSystemBootstrapService['bootstrap']>();
    const upsertEra = vi.fn<ErasImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      getEras: () => {
        throw new Error('league.eras is not set.');
      },
      files: makeFiles([]),
      bootstrap,
      upsertEra,
    });

    await service.importEras();

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    const error = defined(errors[0]);
    expect(error.message).toContain('league.eras');
    expect(error.item).toEqual({
      externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(bootstrap).not.toHaveBeenCalled();
    expect(upsertEra).not.toHaveBeenCalled();
  });

  it('records one error and imports nothing when an external system upsert fails', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({
        ok: false,
        error: {
          item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'] },
          message: 'network timeout',
        },
      });
    const upsertEra = vi.fn<ErasImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      getEras: () => eras,
      files: makeFiles([]),
      bootstrap,
      upsertEra,
    });

    await service.importEras();

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.item).toEqual({
      externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(upsertEra).not.toHaveBeenCalled();
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertEra = vi
      .fn<ErasImportService['upsert']>()
      .mockResolvedValueOnce(eraRecord(500, 'Third era'))
      .mockResolvedValueOnce(eraRecord(600, 'Fourth era'));
    const { service, resultSpy } = await makeService({
      getEras: () => eras,
      files: makeFiles([]),
      bootstrap,
      upsertEra,
    });

    const { result } = await service.importEras();

    expect(result).toBe(defined(resultSpy.mock.results[0]).value);
  });
});

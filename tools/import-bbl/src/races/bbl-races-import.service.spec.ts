import type { UpsertRace } from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  ExternalSystemBootstrapService,
  ImportResultService,
  NameExternalIdService,
  RacesImportService,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import {
  mockBblSourceReader,
  mockBblSourceReaderByType,
} from '../shared/bbl-source-reader-mock.test-helpers';
import type { BblPage } from '../source/bbl-page.types';
import { BblRaceNameService } from '../source/bbl-race-name.service';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import { BblRacesImportService } from './bbl-races-import.service';
import { RaceListPageParser } from './race-list-page-parser';
import type { BblRace } from './race-page-parser';
import { RacePageParser } from './race-page-parser';

type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

/**
 * The canned ImportError the mocked PageParseErrorService.build returns.
 * PageParseErrorService's own message template — including the
 * `error instanceof Error ? error.message : String(error)` branch — is
 * covered by ../source/page-parse-error.service.spec.ts. This spec asserts
 * only what BblRacesImportService hands to build() and that it pushes
 * build()'s return value onto the errors list.
 */
const CANNED_PAGE_PARSE_ERROR: ImportError = {
  item: { page: 'canned' },
  message: 'canned page parse error',
};

/**
 * A fake team page carrying its race name and numeric BBL id in params for the
 * stub parser. The id defaults to one derived from the name so distinct races
 * get distinct ids; pass an explicit id to control it.
 */
function page(raceName: string | undefined, id?: string): BblPage {
  return {
    type: 'tm',
    params: {
      race: raceName ?? '',
      raceId: raceName ? (id ?? `id-${raceName}`) : '',
    },
    load: () => {
      throw new Error('load() should not be called in this test');
    },
  };
}

/** A fake tl (race-list) page carrying a JSON array of races in params. */
function listPage(races: BblRace[]): BblPage {
  return {
    type: 'tl',
    params: { races: JSON.stringify(races) },
    load: () => {
      throw new Error('load() should not be called in this test');
    },
  };
}

function upsertRaceOk(): (data: Pick<UpsertRace, 'name'>) => Promise<{
  id: number;
  name: string;
  eras: number[];
  createdAt: Date;
  created: boolean;
}> {
  let nextId = 100;
  return (data) =>
    Promise.resolve({
      id: nextId++,
      // UpsertRaceSchema.name is optional to support partial-upsert
      // payloads, but this test's own fixtures always supply a race name,
      // so a missing one fails the test.
      name: defined(data.name),
      eras: [],
      createdAt: new Date('2026-01-01'),
      created: true,
    });
}

interface Mocks {
  parser: MockProxy<RacePageParser>;
  listParser: MockProxy<RaceListPageParser>;
  racesImport: MockProxy<RacesImportService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  resultSpy: ResultSpy;
  pageParseError: MockProxy<PageParseErrorService>;
  bblRaceName: MockProxy<BblRaceNameService>;
}

/**
 * Builds the service under test through a TestingModule with every
 * collaborator mocked except the pure, constructor-free ImportResultService
 * and NameExternalIdService, which run for real. PageParseErrorService.build
 * returns a canned value (see the constant above); tests assert what this
 * service passes to it, not what it computes.
 */
async function makeService(
  reader: BblSourceReader,
): Promise<{ service: BblRacesImportService; mocks: Mocks }> {
  const parser = mock<RacePageParser>();
  parser.extractRace.mockImplementation((p) =>
    p.params.race
      ? { id: defined(p.params.raceId), name: p.params.race }
      : undefined,
  );

  const listParser = mock<RaceListPageParser>();
  listParser.extractRaces.mockReturnValue([]);

  const racesImport = mock<RacesImportService>();
  racesImport.upsert.mockImplementation(upsertRaceOk());

  const bootstrap = mock<ExternalSystemBootstrapService>();
  bootstrap.bootstrap.mockResolvedValue({ ok: true, ids: [1, 2] });

  const pageParseError = mock<PageParseErrorService>();
  pageParseError.build.mockReturnValue(CANNED_PAGE_PARSE_ERROR);

  const bblRaceName = mock<BblRaceNameService>();
  // Canned pass-through default: these tests assert which race name the
  // service under test hands to the canonicalizer and to forRace, not what
  // the canonicalizer computes -- that is BblRaceNameService's own spec's
  // job. The suffix-stripping test below overrides this with a canned value.
  bblRaceName.canonical.mockImplementation((name) => name);

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblRacesImportService,
      { provide: BblSourceReader, useValue: reader },
      { provide: RacePageParser, useValue: parser },
      { provide: RaceListPageParser, useValue: listParser },
      { provide: RacesImportService, useValue: racesImport },
      { provide: ExternalSystemBootstrapService, useValue: bootstrap },
      // Pure and constructor-free (CLAUDE.md carve-out).
      NameExternalIdService,
      ImportResultService,
      { provide: PageParseErrorService, useValue: pageParseError },
      { provide: BblRaceNameService, useValue: bblRaceName },
    ],
  }).compile();

  return {
    service: moduleRef.get(BblRacesImportService),
    mocks: {
      parser,
      listParser,
      racesImport,
      bootstrap,
      resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
      pageParseError,
      bblRaceName,
    },
  };
}

describe('BblRacesImportService', () => {
  it('upserts the BBL and Name external systems', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc')]),
    );

    await service.importRaces();

    expect(mocks.bootstrap.bootstrap).toHaveBeenCalledWith([
      { name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' },
      { name: 'Name', category: 'bookkeeping' },
    ]);
  });

  it('upserts each race with a numeric BBL external ID and a Name external ID', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc', '16')]),
    );

    await service.importRaces();

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      {
        name: 'Orc',
        eras: [],
        externalIds: [
          { externalSystemId: 1, externalId: '16' },
          { externalSystemId: 2, externalId: 'Orc' },
        ],
      },
      expect.any(Array),
    );
  });

  it('canonicalizes the scraped race name for both the display name and the Name external ID', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Dark Elf Team', '13')]),
    );
    // Canned value: BblRaceNameService's own suffix-stripping is covered by
    // ../source/bbl-race-name.service.spec.ts.
    mocks.bblRaceName.canonical.mockReturnValue('Dark Elf');

    const { racesByBblId } = await service.importRaces();

    expect(mocks.bblRaceName.canonical).toHaveBeenCalledWith('Dark Elf Team');
    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      {
        name: 'Dark Elf',
        eras: [],
        externalIds: [
          { externalSystemId: 1, externalId: '13' },
          { externalSystemId: 2, externalId: 'Dark Elf' },
        ],
      },
      expect.any(Array),
    );
    // The BBL-id map keeps the raw scraped name on purpose: it feeds only
    // log/error messages in the downstream positions import.
    expect(racesByBblId.get('13')?.name).toBe('Dark Elf Team');
  });

  it('deduplicates a race (by id) appearing on multiple team pages', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([
        page('Orc', '16'),
        page('Orc', '16'),
        page('Elf', '6'),
      ]),
    );

    await service.importRaces();

    expect(mocks.racesImport.upsert).toHaveBeenCalledTimes(2);
    expect(resultArgs(mocks.resultSpy).imported).toBe(2);
  });

  it('skips team pages that have no race', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page(undefined), page('Elf')]),
    );

    await service.importRaces();

    expect(mocks.racesImport.upsert).toHaveBeenCalledTimes(1);
    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
  });

  it('records an error and continues when a race upsert fails', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc'), page('Elf')]),
    );
    mocks.racesImport.upsert.mockImplementationOnce((_data, errors) => {
      errors.push({ item: {}, message: 'Failed to import race "Orc"' });
      return Promise.resolve(undefined);
    });

    await service.importRaces();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(errors.some((e) => e.message.includes('Orc'))).toBe(true);
  });

  it('records an error and continues when a team page fails to parse', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc'), page('Elf')]),
    );
    mocks.parser.extractRace.mockImplementationOnce(() => {
      throw new Error('bad page');
    });

    await service.importRaces();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(mocks.racesImport.upsert).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(mocks.pageParseError.build).toHaveBeenCalledWith(
      { race: 'Orc', raceId: 'id-Orc' },
      'team',
      new Error('bad page'),
    );
  });

  it('passes a non-Error thrown team-page value straight through to PageParseErrorService', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc')]),
    );
    mocks.parser.extractRace.mockImplementationOnce(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'bad page';
    });

    await service.importRaces();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(mocks.pageParseError.build).toHaveBeenCalledWith(
      { race: 'Orc', raceId: 'id-Orc' },
      'team',
      'bad page',
    );
  });

  it('records one error and skips races when an external system upsert fails', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc')]),
    );
    mocks.bootstrap.bootstrap.mockResolvedValue({
      ok: false,
      error: {
        item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME, 'Name'] },
        message: 'network timeout',
      },
    });

    await service.importRaces();

    const { errors } = resultArgs(mocks.resultSpy);
    expect(errors).toHaveLength(1);
    // Message is passed through unchanged (this caller adds no prefix): the
    // exact match fails if production stops surfacing the real error text.
    expect(errors[0]?.message).toBe('network timeout');
    // And the error names the external systems the bootstrap tried to upsert.
    expect(errors[0]?.item).toEqual({
      externalSystems: [BBL_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(mocks.racesImport.upsert).not.toHaveBeenCalled();
  });

  it('returns a map from each race BBL id to its local id and name', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc', '16'), page('Elf', '6')]),
    );
    mocks.racesImport.upsert.mockImplementation((data) =>
      Promise.resolve({
        id: data.name === 'Orc' ? 100 : 200,
        name: defined(data.name), // fixtures always supply a race name
        eras: [],
        createdAt: new Date('2026-01-01'),
        created: true,
      }),
    );

    const { racesByBblId } = await service.importRaces();

    expect(racesByBblId.get('16')).toEqual({ id: 100, name: 'Orc' });
    expect(racesByBblId.get('6')).toEqual({ id: 200, name: 'Elf' });
  });

  it('returns a map from each race local id to its upsert data', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc', '16'), page('Elf', '6')]),
    );
    mocks.racesImport.upsert.mockImplementation((data) =>
      Promise.resolve({
        id: data.name === 'Orc' ? 100 : 200,
        name: defined(data.name), // fixtures always supply a race name
        eras: [],
        createdAt: new Date('2026-01-01'),
        created: true,
      }),
    );

    const { racesByRaceId } = await service.importRaces();

    expect(racesByRaceId.get(100)).toEqual({
      name: 'Orc',
      eras: [],
      externalIds: [
        { externalSystemId: 1, externalId: '16' },
        { externalSystemId: 2, externalId: 'Orc' },
      ],
    });
    expect(racesByRaceId.get(200)).toEqual({
      name: 'Elf',
      eras: [],
      externalIds: [
        { externalSystemId: 1, externalId: '6' },
        { externalSystemId: 2, externalId: 'Elf' },
      ],
    });
  });

  it('imports a race found only on the tl page (no team page)', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({
        tm: [page('Orc', '16')],
        tl: [listPage([{ id: '48', name: 'College of Shadow' }])],
      }),
    );
    mocks.listParser.extractRaces.mockImplementation(
      (p) => JSON.parse(defined(p.params.races)) as BblRace[],
    );

    await service.importRaces();

    expect(resultArgs(mocks.resultSpy).imported).toBe(2);
    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      {
        name: 'College of Shadow',
        eras: [],
        externalIds: [
          { externalSystemId: 1, externalId: '48' },
          { externalSystemId: 2, externalId: 'College of Shadow' },
        ],
      },
      expect.any(Array),
    );
  });

  it('does not re-import a race already found via a team page (first pass wins)', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({
        tm: [page('Orc', '16')],
        tl: [listPage([{ id: '16', name: 'Orc (tl heading)' }])],
      }),
    );
    mocks.listParser.extractRaces.mockImplementation(
      (p) => JSON.parse(defined(p.params.races)) as BblRace[],
    );

    await service.importRaces();

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.racesImport.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Orc' }),
      expect.any(Array),
    );
  });

  it('imports a race present only on old team pages and absent from tl', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({
        tm: [page('Retired Race', '22')],
        tl: [listPage([])],
      }),
    );
    mocks.listParser.extractRaces.mockImplementation(
      (p) => JSON.parse(defined(p.params.races)) as BblRace[],
    );

    await service.importRaces();

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.racesImport.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Retired Race' }),
      expect.any(Array),
    );
  });

  it('records an error and continues when a tl page fails to parse', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({
        tm: [page('Orc', '16')],
        tl: [listPage([])],
      }),
    );
    mocks.listParser.extractRaces.mockImplementation(() => {
      throw new Error('bad race list page');
    });

    await service.importRaces();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(mocks.racesImport.upsert).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(mocks.pageParseError.build).toHaveBeenCalledWith(
      { races: '[]' },
      'race list',
      new Error('bad race list page'),
    );
  });

  it('passes a non-Error thrown race-list-page value straight through to PageParseErrorService', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({
        tm: [page('Orc', '16')],
        tl: [listPage([])],
      }),
    );
    mocks.listParser.extractRaces.mockImplementation(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'bad race list page';
    });

    await service.importRaces();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(mocks.pageParseError.build).toHaveBeenCalledWith(
      { races: '[]' },
      'race list',
      'bad race list page',
    );
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Orc', '16')]),
    );

    const { result } = await service.importRaces();

    expect(result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
  });
});

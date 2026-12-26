import type { ImportError } from '@blood-bowl-tracker/import';
import {
  BBL_EXTERNAL_SYSTEM_NAME,
  CoachesImportService,
  ExternalSystemBootstrapService,
  ImportResultService,
  NameExternalIdService,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { mockBblSourceReader } from '../shared/bbl-source-reader-mock.test-helpers';
import type { BblPage } from '../source/bbl-page.types';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import { BblCoachesImportService } from './bbl-coaches-import.service';
import { makeCoachRecord } from './bbl-coaches-import.test-helpers';
import { CoachPageParser } from './coach-page-parser';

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
 * only what BblCoachesImportService hands to build() and that it pushes
 * build()'s return value onto the errors list.
 */
const CANNED_PAGE_PARSE_ERROR: ImportError = {
  item: { page: 'canned' },
  message: 'canned page parse error',
};

function page(coachName: string | undefined): BblPage {
  return {
    type: 'tm',
    params: { coach: coachName ?? '' },
    load: () => {
      throw new Error('load() should not be called in this test');
    },
  };
}

interface Mocks {
  parser: MockProxy<CoachPageParser>;
  coachesImport: MockProxy<CoachesImportService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  resultSpy: ResultSpy;
  pageParseError: MockProxy<PageParseErrorService>;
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
): Promise<{ service: BblCoachesImportService; mocks: Mocks }> {
  const parser = mock<CoachPageParser>();
  parser.extractCoach.mockImplementation((p) =>
    p.params.coach ? { name: p.params.coach } : undefined,
  );

  const coachesImport = mock<CoachesImportService>();
  coachesImport.upsert.mockResolvedValue(makeCoachRecord());

  const bootstrap = mock<ExternalSystemBootstrapService>();
  bootstrap.bootstrap.mockResolvedValue({ ok: true, ids: [1, 2] });

  const pageParseError = mock<PageParseErrorService>();
  pageParseError.build.mockReturnValue(CANNED_PAGE_PARSE_ERROR);

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblCoachesImportService,
      { provide: BblSourceReader, useValue: reader },
      { provide: CoachPageParser, useValue: parser },
      { provide: CoachesImportService, useValue: coachesImport },
      { provide: ExternalSystemBootstrapService, useValue: bootstrap },
      // Pure and constructor-free (CLAUDE.md carve-out).
      NameExternalIdService,
      ImportResultService,
      { provide: PageParseErrorService, useValue: pageParseError },
    ],
  }).compile();

  return {
    service: moduleRef.get(BblCoachesImportService),
    mocks: {
      parser,
      coachesImport,
      bootstrap,
      resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
      pageParseError,
    },
  };
}

describe('BblCoachesImportService', () => {
  it('upserts the BBL and Name external systems', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E')]),
    );

    await service.importCoaches();

    expect(mocks.bootstrap.bootstrap).toHaveBeenCalledWith([
      { name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' },
      { name: 'Name', category: 'bookkeeping' },
    ]);
  });

  it('reads the team pages from the source', async () => {
    const reader = mockBblSourceReader([page('Hugo E')]);
    const { service } = await makeService(reader);

    await service.importCoaches();

    expect(reader.pages).toHaveBeenCalledWith('tm');
  });

  it('upserts each coach with exact-name BBL and Name external IDs', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E')]),
    );

    await service.importCoaches();

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.coachesImport.upsert).toHaveBeenCalledWith(
      {
        name: 'Hugo E',
        externalIds: [
          { externalSystemId: 1, externalId: 'Hugo E' },
          { externalSystemId: 2, externalId: 'Hugo E' },
        ],
      },
      expect.any(Array),
    );
  });

  it('deduplicates a coach appearing on multiple team pages', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E'), page('Hugo E'), page('Tommy')]),
    );

    await service.importCoaches();

    expect(mocks.coachesImport.upsert).toHaveBeenCalledTimes(2);
    expect(resultArgs(mocks.resultSpy).imported).toBe(2);
  });

  it('skips team pages that have no coach', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page(undefined), page('Tommy')]),
    );

    await service.importCoaches();

    expect(mocks.coachesImport.upsert).toHaveBeenCalledTimes(1);
    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
  });

  it('records an error and continues when a coach upsert fails', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E'), page('Tommy')]),
    );
    mocks.coachesImport.upsert.mockImplementationOnce((_data, errors) => {
      errors.push({ item: {}, message: 'Failed to import coach "Hugo E"' });
      return Promise.resolve(undefined);
    });

    await service.importCoaches();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(errors.some((e) => e.message.includes('Hugo E'))).toBe(true);
  });

  it('records an error and continues when a team page fails to parse', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E'), page('Tommy')]),
    );
    mocks.parser.extractCoach.mockImplementationOnce(() => {
      throw new Error('bad page');
    });

    await service.importCoaches();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(1);
    expect(mocks.coachesImport.upsert).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(mocks.pageParseError.build).toHaveBeenCalledWith(
      { coach: 'Hugo E' },
      'team',
      new Error('bad page'),
    );
  });

  it('passes a non-Error thrown team-page value straight through to PageParseErrorService', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E')]),
    );
    mocks.parser.extractCoach.mockImplementationOnce(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'bad page';
    });

    await service.importCoaches();

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(mocks.pageParseError.build).toHaveBeenCalledWith(
      { coach: 'Hugo E' },
      'team',
      'bad page',
    );
  });

  it('records one error and skips coaches when an external system upsert fails', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E')]),
    );
    mocks.bootstrap.bootstrap.mockResolvedValue({
      ok: false,
      error: {
        item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME, 'Name'] },
        message: 'network timeout',
      },
    });

    await service.importCoaches();

    const { errors } = resultArgs(mocks.resultSpy);
    expect(errors).toHaveLength(1);
    // Message is passed through unchanged (this caller adds no prefix): the
    // exact match fails if production stops surfacing the real error text.
    expect(errors[0]?.message).toBe('network timeout');
    // And the error names the external systems the bootstrap tried to upsert.
    expect(errors[0]?.item).toEqual({
      externalSystems: [BBL_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(mocks.coachesImport.upsert).not.toHaveBeenCalled();
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReader([page('Hugo E')]),
    );

    const { result } = await service.importCoaches();

    expect(result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
  });
});

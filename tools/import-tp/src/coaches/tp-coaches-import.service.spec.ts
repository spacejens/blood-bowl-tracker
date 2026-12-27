import type { ImportError } from '@blood-bowl-tracker/import';
import {
  CoachesImportService,
  ExternalSystemBootstrapService,
  ImportResultService,
  NameExternalIdService,
  TP_EXTERNAL_SYSTEM,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/import';
import type { TpCoach } from '@blood-bowl-tracker/parse-tp';
import { InscriptionsParserService } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock, MockInstance } from 'vitest';
import { describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { TpSourceFile } from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';
import { UnreadableFileErrorService } from '../source/unreadable-file-error.service';
import { TpCoachesImportService } from './tp-coaches-import.service';

interface MakeServiceOptions {
  files: TpSourceReader['filesOfType'];
  bootstrap: Mock<ExternalSystemBootstrapService['bootstrap']>;
  upsertCoach: Mock<CoachesImportService['upsert']>;
  /**
   * Optional override for `InscriptionsParserService.parseCoaches`, for
   * modelling a per-file parse failure (the identity pass-through below is
   * used for every call not covered by a `mockImplementationOnce` here).
   */
  parseCoaches?: Mock<InscriptionsParserService['parseCoaches']>;
}

/**
 * `InscriptionsParserService.parseCoaches` is mocked as an identity
 * pass-through of each `TpSourceFile.content` (already-parsed `TpCoach[]`,
 * built directly by `inscriptionsFile()` below), rather than re-implementing
 * its Zod-based validate/flatten/trim behaviour — that behaviour is covered
 * by `InscriptionsParserService`'s own dedicated spec in
 * `packages/parse-tp/src/inscriptions-parser.service.spec.ts`. Per-file parse
 * failures are modelled with `mockImplementationOnce(() => { throw ... })`.
 */

type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

async function makeService({
  files,
  bootstrap,
  upsertCoach,
  parseCoaches,
}: MakeServiceOptions): Promise<{
  service: TpCoachesImportService;
  resultSpy: ResultSpy;
  sourceReader: MockProxy<TpSourceReader>;
}> {
  const sourceReader = mock<TpSourceReader>();
  sourceReader.filesOfType.mockImplementation(files);
  const inscriptionsParser = mock<InscriptionsParserService>();
  inscriptionsParser.parseCoaches.mockImplementation(
    (content) => content as TpCoach[],
  );
  if (parseCoaches) {
    inscriptionsParser.parseCoaches.mockImplementationOnce(parseCoaches);
  }
  const coachesImport = mock<CoachesImportService>();
  coachesImport.upsert.mockImplementation(upsertCoach);
  const externalSystemBootstrap = mock<ExternalSystemBootstrapService>();
  externalSystemBootstrap.bootstrap.mockImplementation(bootstrap);

  const moduleRef = await Test.createTestingModule({
    providers: [
      TpCoachesImportService,
      { provide: TpSourceReader, useValue: sourceReader },
      { provide: InscriptionsParserService, useValue: inscriptionsParser },
      { provide: CoachesImportService, useValue: coachesImport },
      {
        provide: ExternalSystemBootstrapService,
        useValue: externalSystemBootstrap,
      },
      // A pure chain (CLAUDE.md carve-out): these run for real.
      NameExternalIdService,
      ImportResultService,
      UnreadableFileErrorService,
    ],
  }).compile();
  return {
    service: moduleRef.get(TpCoachesImportService),
    resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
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

/** Models filesOfType() throwing partway through (e.g. a missing era directory). */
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

/**
 * Builds a `TpSourceFile` whose `content` is already the `TpCoach[]` that
 * `InscriptionsParserService.parseCoaches` would have produced from a real
 * `inscriptions_<slug>_inscriptions.json` body — the mocked parser above is
 * an identity pass-through of this `content`.
 */
function inscriptionsFile(
  era: string,
  competition: string,
  coaches: TpCoach[],
): TpSourceFile {
  return {
    era,
    competition,
    folder: `fourth-era/${competition}`,
    type: 'inscriptions',
    filename: `inscriptions_${competition}_inscriptions.json`,
    content: coaches,
  };
}

/** The upsertCoach result record; only `id` is read by the importer. */
function coachRecord(id: number) {
  return { id, name: 'X', createdAt: new Date(), created: true };
}

/** Two systems is not enough — coaches use three (TP, Name, NAF). */
function makeThreeSystemUpsertMock(): Mock<
  ExternalSystemBootstrapService['bootstrap']
> {
  return vi
    .fn<ExternalSystemBootstrapService['bootstrap']>()
    .mockResolvedValue({ ok: true, ids: [1, 2, 3] });
}

describe('TpCoachesImportService', () => {
  it('upserts the TP, Name and NAF external systems in order', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service } = await makeService({
      files: makeFiles([
        inscriptionsFile('Fourth era', 'chaos-cup-8', [
          { id: 'a', name: 'Alice', nafNumber: 1 },
        ]),
      ]),
      bootstrap,
      upsertCoach,
    });

    await service.importCoaches();

    expect(bootstrap).toHaveBeenCalledWith([
      TP_EXTERNAL_SYSTEM,
      { name: 'Name', category: 'bookkeeping' },
      { name: 'NAF', category: 'referenced_not_imported' },
    ]);
  });

  it('gives a coach with a nafNumber three external ids', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service, resultSpy } = await makeService({
      files: makeFiles([
        inscriptionsFile('Fourth era', 'chaos-cup-8', [
          { id: 'guid-a', name: 'Alice', nafNumber: 19767 },
        ]),
      ]),
      bootstrap,
      upsertCoach,
    });

    await service.importCoaches();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([]);
    expect(upsertCoach).toHaveBeenCalledWith(
      {
        name: 'Alice',
        externalIds: [
          { externalSystemId: 1, externalId: 'guid-a' },
          { externalSystemId: 2, externalId: 'Alice' },
          { externalSystemId: 3, externalId: '19767' },
        ],
      },
      expect.any(Array),
    );
  });

  it('gives a coach without a nafNumber only two external ids', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service } = await makeService({
      files: makeFiles([
        inscriptionsFile('Fourth era', 'chaos-cup-8', [
          { id: 'guid-b', name: 'Bob' },
        ]),
      ]),
      bootstrap,
      upsertCoach,
    });

    await service.importCoaches();

    expect(upsertCoach).toHaveBeenCalledWith(
      {
        name: 'Bob',
        externalIds: [
          { externalSystemId: 1, externalId: 'guid-b' },
          { externalSystemId: 2, externalId: 'Bob' },
        ],
      },
      expect.any(Array),
    );
  });

  it('dedupes a coach appearing across multiple competitions and eras', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service, resultSpy } = await makeService({
      files: makeFiles([
        inscriptionsFile('Fourth era', 'chaos-cup-8', [
          { id: 'dup', name: 'Alice', nafNumber: 1 },
        ]),
        inscriptionsFile('Fifth era', 'blood-bowl-9', [
          { id: 'dup', name: 'Alice', nafNumber: 1 },
          { id: 'other', name: 'Bob' },
        ]),
      ]),
      bootstrap,
      upsertCoach,
    });

    await service.importCoaches();

    expect(upsertCoach).toHaveBeenCalledTimes(2);
    expect(resultArgs(resultSpy).imported).toBe(2);
  });

  it('records a parse error for one bad inscriptions file but imports the rest', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service, resultSpy } = await makeService({
      files: makeFiles([
        {
          era: 'Fourth era',
          competition: 'chaos-cup-8',
          folder: 'fourth-era/chaos-cup-8',
          type: 'inscriptions',
          filename: 'inscriptions_chaos-cup-8_inscriptions.json',
          content: undefined, // triggers the parseCoaches throw below
        },
        inscriptionsFile('Fourth era', 'blood-bowl-9', [
          { id: 'good', name: 'Alice' },
        ]),
      ]),
      bootstrap,
      upsertCoach,
      parseCoaches: vi
        .fn<InscriptionsParserService['parseCoaches']>()
        .mockImplementation(() => {
          throw new Error('player.id: Required');
        }),
    });

    await service.importCoaches();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([
      {
        item: {
          era: 'Fourth era',
          competition: 'chaos-cup-8',
          filename: 'inscriptions_chaos-cup-8_inscriptions.json',
        },
        message:
          'Could not parse inscriptions file "inscriptions_chaos-cup-8_inscriptions.json" in "fourth-era/chaos-cup-8": player.id: Required',
      },
    ]);
  });

  it('reads only the inscriptions files', async () => {
    const { service, sourceReader } = await makeService({
      files: makeFiles([]),
      bootstrap: makeThreeSystemUpsertMock(),
      upsertCoach: vi.fn<CoachesImportService['upsert']>(),
    });

    await service.importCoaches();

    expect(sourceReader.filesOfType).toHaveBeenCalledTimes(1);
    expect(sourceReader.filesOfType).toHaveBeenCalledWith(
      'inscriptions',
      expect.any(Function),
    );
  });

  it('records an inscriptions file that is not valid JSON but imports the rest', async () => {
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service, resultSpy } = await makeService({
      files: async function* (_type, onUnreadable) {
        await Promise.resolve();
        onUnreadable?.({
          era: 'Fourth era',
          competition: 'chaos-cup-8',
          folder: 'fourth-era/chaos-cup-8',
          type: 'inscriptions',
          filename: 'inscriptions_chaos-cup-8_inscriptions.json',
          error: new Error('Unexpected end of JSON input'),
        });
        yield inscriptionsFile('Fourth era', 'blood-bowl-9', [
          { id: 'good', name: 'Alice' },
        ]);
      },
      bootstrap: makeThreeSystemUpsertMock(),
      upsertCoach,
    });

    await service.importCoaches();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([
      {
        item: {
          era: 'Fourth era',
          competition: 'chaos-cup-8',
          filename: 'inscriptions_chaos-cup-8_inscriptions.json',
        },
        message:
          'Could not parse inscriptions file "inscriptions_chaos-cup-8_inscriptions.json" in "fourth-era/chaos-cup-8": Unexpected end of JSON input',
      },
    ]);
  });

  it('records one error and imports nothing when external system bootstrap fails', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({
        ok: false,
        error: {
          item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name', 'NAF'] },
          message: 'network timeout',
        },
      });
    const upsertCoach = vi.fn<CoachesImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      files: makeFiles([
        inscriptionsFile('Fourth era', 'chaos-cup-8', [
          { id: 'a', name: 'Alice' },
        ]),
      ]),
      bootstrap,
      upsertCoach,
    });

    await service.importCoaches();

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.item).toEqual({
      externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name', 'NAF'],
    });
    expect(upsertCoach).not.toHaveBeenCalled();
  });

  it('records a diagnostic error but keeps coaches found before a scan failure', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service, resultSpy } = await makeService({
      files: makeFilesThatThrow(
        [
          inscriptionsFile('Fourth era', 'chaos-cup-8', [
            { id: 'a', name: 'Alice' },
          ]),
        ],
        new Error(
          'Era data directory not found: /data/fifth-era (configured for era "Fifth era").',
        ),
      ),
      bootstrap,
      upsertCoach,
    });

    await service.importCoaches();

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(1);
    expect(errors).toEqual([
      {
        item: { scan: 'inscriptions files' },
        message:
          'Could not complete the inscriptions file scan: Era data directory not found: /data/fifth-era (configured for era "Fifth era").',
      },
    ]);
  });

  it('records an error and continues when a coach upsert fails', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockImplementationOnce(
        (_data: unknown, errors: { message: string }[]) => {
          errors.push({ message: 'Failed to import coach "Alice"' });
          return Promise.resolve(undefined);
        },
      )
      .mockResolvedValue(coachRecord(11));
    const { service, resultSpy } = await makeService({
      files: makeFiles([
        inscriptionsFile('Fourth era', 'chaos-cup-8', [
          { id: 'a', name: 'Alice' },
          { id: 'b', name: 'Bob' },
        ]),
      ]),
      bootstrap,
      upsertCoach,
    });

    await service.importCoaches();

    expect(resultArgs(resultSpy).imported).toBe(1);
  });

  it('re-runs idempotently, upserting the same coach with identical data', async () => {
    const makeRun = async () => {
      const bootstrap = makeThreeSystemUpsertMock();
      const upsertCoach = vi
        .fn<CoachesImportService['upsert']>()
        .mockResolvedValue(coachRecord(10));
      const { service, resultSpy } = await makeService({
        files: makeFiles([
          inscriptionsFile('Fourth era', 'chaos-cup-8', [
            { id: 'a', name: 'Alice', nafNumber: 1 },
          ]),
        ]),
        bootstrap,
        upsertCoach,
      });
      return { service, resultSpy, upsertCoach };
    };

    const first = await makeRun();
    await first.service.importCoaches();
    const second = await makeRun();
    await second.service.importCoaches();

    expect(resultArgs(first.resultSpy).imported).toBe(1);
    expect(resultArgs(second.resultSpy).imported).toBe(1);
    expect(defined(first.upsertCoach.mock.calls[0]?.[0])).toEqual(
      defined(second.upsertCoach.mock.calls[0]?.[0]),
    );
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const bootstrap = makeThreeSystemUpsertMock();
    const upsertCoach = vi
      .fn<CoachesImportService['upsert']>()
      .mockResolvedValue(coachRecord(10));
    const { service, resultSpy } = await makeService({
      files: makeFiles([
        inscriptionsFile('Fourth era', 'chaos-cup-8', [
          { id: 'a', name: 'Alice' },
        ]),
      ]),
      bootstrap,
      upsertCoach,
    });

    const { result } = await service.importCoaches();

    expect(result).toBe(defined(resultSpy.mock.results[0]).value);
  });
});

import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ImportRunSummaryService } from './import-run-summary.service';
import type { ImportError, ImportResult } from './types';

const ok = (imported: number): ImportResult => ({
  success: true,
  imported,
  errors: [],
});

const failed = (errors: ImportError[], imported = 0): ImportResult => ({
  success: false,
  imported,
  errors,
});

const dataError = (message: string): ImportError => ({
  item: message,
  message,
});
const transportError = (message: string): ImportError => ({
  item: message,
  message,
  kind: 'transport',
});
const warningError = (message: string): ImportError => ({
  item: message,
  message,
  kind: 'warning',
});

const TRANSPORT_LEAD =
  'Import finished without data errors, but 1 transport failure(s) kept records from being imported; re-running the import is expected to fix them:';
const TRANSPORT_SECTION =
  '1 transport failure(s) kept records from being imported; re-running the import is expected to fix them:';

describe('ImportRunSummaryService', () => {
  let service: ImportRunSummaryService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ImportRunSummaryService],
    }).compile();
    service = moduleRef.get(ImportRunSummaryService);
  });

  it('reports the summed record count on stdout with exit code 0 when every step succeeded', () => {
    expect(service.summarize([ok(3), ok(0), ok(4)])).toEqual({
      stdout: ['Imported 7 record(s) successfully.'],
      stderr: [],
      exitCode: 0,
    });
  });

  it('reports zero records as a success for an empty run', () => {
    expect(service.summarize([])).toEqual({
      stdout: ['Imported 0 record(s) successfully.'],
      stderr: [],
      exitCode: 0,
    });
  });

  it('lists every untagged error across the steps, in step order, on stderr with exit code 1', () => {
    const summary = service.summarize([
      failed([dataError('first')], 2),
      ok(5),
      failed([dataError('second'), dataError('third')]),
    ]);

    expect(summary).toEqual({
      stdout: [],
      stderr: [
        'Import completed with 3 errors:',
        '  - first',
        '  - second',
        '  - third',
      ],
      exitCode: 1,
    });
  });

  it('treats an error of kind data like an untagged one', () => {
    expect(
      service.summarize([
        failed([{ item: 1, message: 'tagged', kind: 'data' }]),
      ]),
    ).toEqual({
      stdout: [],
      stderr: ['Import completed with 1 errors:', '  - tagged'],
      exitCode: 1,
    });
  });

  it('fails the run when a step reports failure without errors', () => {
    expect(service.summarize([ok(1), failed([])])).toEqual({
      stdout: [],
      stderr: ['Import completed with 0 errors:'],
      exitCode: 1,
    });
  });

  it('exits 2 and says a re-run is expected to fix it when only transport failures occurred', () => {
    expect(
      service.summarize([failed([transportError('fetch failed')], 3), ok(2)]),
    ).toEqual({
      stdout: [],
      stderr: [TRANSPORT_LEAD, '  - fetch failed'],
      exitCode: 2,
    });
  });

  it('reports success with exit code 0 and lists warnings on stderr when only warnings occurred', () => {
    expect(
      service.summarize([failed([warningError('null player')], 4), ok(1)]),
    ).toEqual({
      stdout: ['Imported 5 record(s) successfully.'],
      stderr: ['1 warning(s):', '  - null player'],
      exitCode: 0,
    });
  });

  it('exits 1 when data errors and transport failures both occurred, listing each kind in its own section', () => {
    expect(
      service.summarize([
        failed([transportError('fetch failed'), warningError('null player')]),
        failed([dataError('bad row')]),
      ]),
    ).toEqual({
      stdout: [],
      stderr: [
        'Import completed with 1 errors:',
        '  - bad row',
        TRANSPORT_SECTION,
        '  - fetch failed',
        '1 warning(s):',
        '  - null player',
      ],
      exitCode: 1,
    });
  });

  it('exits 2 with the warnings listed after the transport failures', () => {
    expect(
      service.summarize([
        failed([warningError('null player'), transportError('fetch failed')]),
      ]),
    ).toEqual({
      stdout: [],
      stderr: [
        TRANSPORT_LEAD,
        '  - fetch failed',
        '1 warning(s):',
        '  - null player',
      ],
      exitCode: 2,
    });
  });

  it('fails the run when a step reports failure without errors even if others only warned', () => {
    expect(
      service.summarize([failed([]), failed([warningError('null player')])]),
    ).toEqual({
      stdout: [],
      stderr: [
        'Import completed with 0 errors:',
        '1 warning(s):',
        '  - null player',
      ],
      exitCode: 1,
    });
  });
});

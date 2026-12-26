import { BBL_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import { mockBblSourceReaderByType } from '../shared/bbl-source-reader-mock.test-helpers';
import { era } from '../shared/curated-era.test-helpers';
import {
  LOOKUP_TRANSPORT_ERROR,
  mockTransportFailedLookup,
} from '../shared/reference-lookup-mock.test-helpers';
import {
  BBL_SYSTEM_ID,
  CANNED_PAGE_PARSE_ERROR,
  erasByName,
  makeService,
  matchesByCompetition,
  page,
  resultArgs,
  upsertedCompetition,
} from './bbl-competitions-import.test-helpers';

describe('BblCompetitionsImportService', () => {
  it('resolves configured eras through the api once for the whole run', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([]);

    await service.importCompetitions({ erasByName });

    expect(mocks.lookup.lookupMap).toHaveBeenCalledTimes(1);
    expect(mocks.lookup.lookupMap).toHaveBeenCalledWith('era', [
      { externalSystemId: BBL_SYSTEM_ID, externalId: 'Living rulebook' },
      { externalSystemId: BBL_SYSTEM_ID, externalId: 'BB2020' },
    ]);
  });

  it('populates startDate and endDate from the match-date range', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    const dates = [
      new Date(Date.UTC(2011, 11, 7)),
      new Date(Date.UTC(2011, 11, 18)),
    ];
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({ '1': dates }),
    );
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(42),
    );

    await service.importCompetitions({ erasByName });

    expect(mocks.dateRange.computeRange).toHaveBeenCalledWith(dates);
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: '2011-12-07',
        endDate: '2011-12-18',
      }),
      expect.any(Array),
    );
  });

  it('derives type=season from a >3-day span and resolves the containing era', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '1': [
          new Date(Date.UTC(2011, 11, 7)),
          new Date(Date.UTC(2011, 11, 18)),
        ],
      }),
    );
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(42),
    );

    const { competitionsByBblId } = await service.importCompetitions({
      erasByName,
    });

    expect(mocks.bootstrap.bootstrap).toHaveBeenCalledWith([
      { name: BBL_EXTERNAL_SYSTEM_NAME, category: 'imported_data_source' },
    ]);
    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).toHaveBeenCalledWith(
      {
        name: 'Major Season 1',
        type: 'season',
        eraId: 100,
        startDate: '2011-12-07',
        endDate: '2011-12-18',
        teamEraIds: [],
        externalIds: [{ externalSystemId: 1, externalId: '1' }],
      },
      expect.any(Array),
    );
    expect(competitionsByBblId.get('1')).toEqual({
      name: 'Major Season 1',
      type: 'season',
      eraId: 100,
      startDate: '2011-12-07',
      endDate: '2011-12-18',
      teamEraIds: [],
      externalIds: [{ externalSystemId: 1, externalId: '1' }],
    });
  });

  it('reports each imported competition curated group', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '1': [
          new Date(Date.UTC(2011, 11, 7)),
          new Date(Date.UTC(2011, 11, 18)),
        ],
      }),
    );
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue({
      ...upsertedCompetition(42),
      competitionGroupId: 5,
      created: false,
    });

    const { competitionsByBblId, competitionEntriesByBblId } =
      await service.importCompetitions({ erasByName });

    expect(competitionEntriesByBblId.get('1')).toEqual({
      upsert: competitionsByBblId.get('1'),
      competitionGroupId: 5,
    });
  });

  it('reports no competition entry for a competition that failed to upsert', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '1': [
          new Date(Date.UTC(2011, 11, 7)),
          new Date(Date.UTC(2011, 11, 18)),
        ],
      }),
    );
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      undefined,
    );

    const { competitionEntriesByBblId } = await service.importCompetitions({
      erasByName,
    });

    expect(competitionEntriesByBblId.size).toBe(0);
  });

  it('derives type=cup from a <=3-day span', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '5', name: 'Chaos Cup' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '5': [new Date(Date.UTC(2021, 9, 2)), new Date(Date.UTC(2021, 9, 4))],
      }),
    );
    mocks.dateRange.computeRange.mockReturnValue({
      earliestDate: new Date(Date.UTC(2021, 9, 2)),
      latestDate: new Date(Date.UTC(2021, 9, 4)),
      spanDays: 2,
    });
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(7),
    );

    await service.importCompetitions({ erasByName });

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Chaos Cup', type: 'cup', eraId: 200 }),
      expect.any(Array),
    );
  });

  it('skips and records an error for a competition with no dated matches', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '9', name: 'In Progress' },
    ]);

    await service.importCompetitions({ erasByName });

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).not.toHaveBeenCalled();
    expect(errors.some((e) => e.message.includes('no dated matches'))).toBe(
      true,
    );
  });

  it('skips and records an error when no configured era contains the earliest match date', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '3', name: 'Ancient Season' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '3': [new Date(Date.UTC(2000, 0, 1)), new Date(Date.UTC(2000, 5, 1))],
      }),
    );
    mocks.dateRange.computeRange.mockReturnValue({
      earliestDate: new Date(Date.UTC(2000, 0, 1)),
      latestDate: new Date(Date.UTC(2000, 5, 1)),
      spanDays: 152,
    });

    await service.importCompetitions({ erasByName });

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).not.toHaveBeenCalled();
    expect(errors.some((e) => e.message.includes('no configured era'))).toBe(
      true,
    );
  });

  it("dates a competition by the curated era's dates the eras step returned", async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({ '1': [new Date(Date.UTC(2011, 11, 7))] }),
    );
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(42),
    );

    // The canned range starts 2011-12-07; the curated BB2020 era starts
    // before that and the curated Living rulebook era ends before it.
    await service.importCompetitions({
      erasByName: new Map([
        [
          'Living rulebook',
          era({ name: 'Living rulebook', endDate: '2011-12-01' }),
        ],
        ['BB2020', era({ name: 'BB2020', startDate: '2011-12-01' })],
      ]),
    });

    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ eraId: 200 }),
      expect.any(Array),
    );
  });

  it('assigns a competition starting on an era’s last day to that era', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({ '1': [new Date(Date.UTC(2011, 11, 7))] }),
    );
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(42),
    );

    // The canned range starts on 2011-12-07, the Living rulebook era's last
    // day; the next era starts the day after.
    await service.importCompetitions({
      erasByName: new Map([
        [
          'Living rulebook',
          era({ name: 'Living rulebook', endDate: '2011-12-07' }),
        ],
        ['BB2020', era({ name: 'BB2020', startDate: '2011-12-08' })],
      ]),
    });

    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ eraId: 100 }),
      expect.any(Array),
    );
  });

  it('assigns a competition starting the day after an era’s last day to the next era', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({ '1': [new Date(Date.UTC(2011, 11, 7))] }),
    );
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(42),
    );

    // The canned range starts on 2011-12-07, the day after the Living
    // rulebook era's last day and the next era's first day.
    await service.importCompetitions({
      erasByName: new Map([
        [
          'Living rulebook',
          era({ name: 'Living rulebook', endDate: '2011-12-06' }),
        ],
        ['BB2020', era({ name: 'BB2020', startDate: '2011-12-07' })],
      ]),
    });

    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ eraId: 200 }),
      expect.any(Array),
    );
  });

  it('records an error naming the list page types when no se or sr page carries the master list', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', {})], sr: [] }),
    );

    await service.importCompetitions({ erasByName });

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(errors).toEqual([
      {
        item: { pageTypes: ['se', 'sr'] },
        message:
          'Cannot import competitions: no se or sr page was found to read the ' +
          'master competition list from.',
      },
    ]);
  });

  it('leaves an era the eras step did not return out of the date scan', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({ '1': [new Date(Date.UTC(2011, 11, 7))] }),
    );

    await service.importCompetitions({
      erasByName: new Map([
        ['BB2020', era({ name: 'BB2020', startDate: '2021-09-01' })],
      ]),
    });

    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).not.toHaveBeenCalled();
    expect(
      resultArgs(mocks.resultSpy).errors.some((e) =>
        e.message.includes('falls in no configured era'),
      ),
    ).toBe(true);
  });

  it('skips and records a distinct error when the matched era could not be resolved', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
      new Map(),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '1': [
          new Date(Date.UTC(2011, 11, 7)),
          new Date(Date.UTC(2011, 11, 18)),
        ],
      }),
    );
    // "Living rulebook" matches by date, but the lookup resolves nothing,
    // simulating its era having failed to import earlier in the run.

    await service.importCompetitions({ erasByName });

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).not.toHaveBeenCalled();
    expect(
      errors.some(
        (e) =>
          e.message.includes('"Living rulebook"') &&
          e.message.includes('could not be resolved'),
      ),
    ).toBe(true);
    expect(errors.some((e) => e.message.includes('no configured era'))).toBe(
      false,
    );
    expect(
      errors.find((e) => e.message.includes('could not be resolved'))?.kind,
    ).toBeUndefined();
  });

  it('records the era lookup transport failure and tags the date-derived era miss transport', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '1': [
          new Date(Date.UTC(2011, 11, 7)),
          new Date(Date.UTC(2011, 11, 18)),
        ],
      }),
    );
    mockTransportFailedLookup(mocks.lookup, ['era']);

    await service.importCompetitions({ erasByName });

    const { errors } = resultArgs(mocks.resultSpy);
    expect(errors).toContainEqual(LOOKUP_TRANSPORT_ERROR);
    const miss = errors.find((e) =>
      e.message.includes('could not be resolved'),
    );
    expect(miss?.kind).toBe('transport');
  });

  it('keeps "falls in no configured era" a data error even when the era lookup failed in transport', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({ '1': [new Date(Date.UTC(2011, 11, 7))] }),
    );
    mockTransportFailedLookup(mocks.lookup, ['era']);

    await service.importCompetitions({
      erasByName: new Map([
        ['BB2020', era({ name: 'BB2020', startDate: '2021-09-01' })],
      ]),
    });

    const miss = resultArgs(mocks.resultSpy).errors.find((e) =>
      e.message.includes('falls in no configured era'),
    );
    expect(miss).toBeDefined();
    expect(miss?.kind).toBeUndefined();
  });

  it('falls back to an sr page for the master list when no se page exists', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [], sr: [page('sr', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '1': [new Date(Date.UTC(2012, 0, 1)), new Date(Date.UTC(2012, 5, 1))],
      }),
    );
    mocks.dateRange.computeRange.mockReturnValue({
      earliestDate: new Date(Date.UTC(2012, 0, 1)),
      latestDate: new Date(Date.UTC(2012, 5, 1)),
      spanDays: 152,
    });
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(1),
    );

    await service.importCompetitions({ erasByName });

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.competitionsImport.upsertCompetitionResult).toHaveBeenCalled();
  });

  it('skips a bare se index page (no s param) and reads the list from the page that has one', async () => {
    // Mirrors the real BBL mirror's bare `default.asp?p=se` index page, which
    // has no `s` param and lacks the master `<option>` dropdown entirely, so
    // extractCompetitions correctly (but unhelpfully) returns [] for it.
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({
        se: [page('se', {}), page('se', { s: '66' })],
      }),
    );
    mocks.listParser.extractCompetitions.mockImplementation((p) =>
      p.params.s === undefined ? [] : [{ bblId: '1', name: 'Major Season 1' }],
    );
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      matchesByCompetition({
        '1': [new Date(Date.UTC(2012, 0, 1)), new Date(Date.UTC(2012, 5, 1))],
      }),
    );
    mocks.dateRange.computeRange.mockReturnValue({
      earliestDate: new Date(Date.UTC(2012, 0, 1)),
      latestDate: new Date(Date.UTC(2012, 5, 1)),
      spanDays: 152,
    });
    mocks.competitionsImport.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(1),
    );

    await service.importCompetitions({ erasByName });

    expect(resultArgs(mocks.resultSpy).imported).toBe(1);
    expect(mocks.competitionsImport.upsertCompetitionResult).toHaveBeenCalled();
  });

  it('records one error and imports nothing when external system bootstrap fails', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([
      { bblId: '1', name: 'Major Season 1' },
    ]);
    mocks.bootstrap.bootstrap.mockResolvedValue({
      ok: false,
      error: {
        item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME] },
        message: 'network timeout',
      },
    });

    await service.importCompetitions({ erasByName });

    const { errors } = resultArgs(mocks.resultSpy);
    expect(errors).toHaveLength(1);
    // Message is passed through unchanged (this caller adds no prefix): the
    // exact match fails if production stops surfacing the real error text.
    expect(errors[0]?.message).toBe('network timeout');
    // And the error names the external systems the bootstrap tried to upsert.
    expect(errors[0]?.item).toEqual({
      externalSystems: [BBL_EXTERNAL_SYSTEM_NAME],
    });
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).not.toHaveBeenCalled();
  });

  it('records one error naming only the BBL system when the era config cannot be read', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.eraConfig.getEras.mockImplementation(() => {
      throw new Error('era config is malformed');
    });

    const { competitionsByBblId } = await service.importCompetitions({
      erasByName,
    });

    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe('era config is malformed');
    expect(errors[0]?.item).toEqual({
      externalSystems: [BBL_EXTERNAL_SYSTEM_NAME],
    });
    expect(mocks.bootstrap.bootstrap).not.toHaveBeenCalled();
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).not.toHaveBeenCalled();
    expect(competitionsByBblId.size).toBe(0);
  });

  it('records an error and reports zero imports when the master list page fails to parse', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockImplementation(() => {
      throw new Error('bad se page');
    });

    await service.importCompetitions({ erasByName });

    // readCompetitionList returns undefined on a parse failure, and the
    // caller treats an undefined result the same as "no se or sr page was
    // found" — so a parse failure records *two* errors: the page-parse error
    // itself, and the caller's fallback "no se or sr page" error.
    const { imported, errors } = resultArgs(mocks.resultSpy);
    expect(imported).toBe(0);
    expect(
      mocks.competitionsImport.upsertCompetitionResult,
    ).not.toHaveBeenCalled();
    expect(errors).toContainEqual(CANNED_PAGE_PARSE_ERROR);
    expect(mocks.pageParseError.build).toHaveBeenCalledWith(
      { s: '66' },
      'master competition list',
      new Error('bad se page'),
    );
    expect(errors.some((e) => e.message.includes('no se or sr page'))).toBe(
      true,
    );
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const { service, mocks } = await makeService(
      mockBblSourceReaderByType({ se: [page('se', { s: '66' })] }),
    );
    mocks.listParser.extractCompetitions.mockReturnValue([]);

    const { result } = await service.importCompetitions({ erasByName });

    expect(result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
  });
});

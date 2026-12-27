import type { ImportError } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import {
  mockBblSourceReader,
  mockBblSourceReaderByType,
} from '../shared/bbl-source-reader-mock.test-helpers';
import type { BblPage } from '../source/bbl-page.types';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import { BblMatchListReaderService } from './bbl-match-list-reader.service';
import type { BblMatch } from './match-list-page-parser';
import { MatchListPageParser } from './match-list-page-parser';

function page(type: string, params: Record<string, string>): BblPage {
  return {
    type,
    params,
    load: () => {
      throw new Error('load() should not be called in this test');
    },
  };
}

function makeMatchParser(
  matchesById: Record<string, BblMatch[]>,
): MockProxy<MatchListPageParser> {
  const parser = mock<MatchListPageParser>();
  parser.extractMatches.mockImplementation(
    (p) => matchesById[p.params.s ?? ''] ?? [],
  );
  return parser;
}

/**
 * The canned ImportError the mocked PageParseErrorService.build returns.
 * PageParseErrorService's own message template — including the
 * `error instanceof Error ? error.message : String(error)` branch — is covered
 * by ../source/page-parse-error.service.spec.ts. This spec asserts only what
 * BblMatchListReaderService hands to build() and that it pushes build()'s
 * return value onto the errors list.
 */
const CANNED_PAGE_PARSE_ERROR: ImportError = {
  item: { page: 'canned' },
  message: 'canned page parse error',
};

async function makeService(options: {
  reader: BblSourceReader;
  parser: MockProxy<MatchListPageParser>;
}): Promise<{
  service: BblMatchListReaderService;
  pageParseError: MockProxy<PageParseErrorService>;
}> {
  const pageParseError = mock<PageParseErrorService>();
  pageParseError.build.mockReturnValue(CANNED_PAGE_PARSE_ERROR);
  const moduleRef = await Test.createTestingModule({
    providers: [
      BblMatchListReaderService,
      { provide: BblSourceReader, useValue: options.reader },
      { provide: MatchListPageParser, useValue: options.parser },
      { provide: PageParseErrorService, useValue: pageParseError },
    ],
  }).compile();
  return { service: moduleRef.get(BblMatchListReaderService), pageParseError };
}

const matchOne: BblMatch = {
  bblId: '89',
  date: new Date(Date.UTC(2021, 8, 25)),
};

describe('BblMatchListReaderService', () => {
  it('keys parsed matches by competition id, deduping the ma page by its s param', async () => {
    const parser = makeMatchParser({ '1': [matchOne] });
    const { service } = await makeService({
      reader: mockBblSourceReader([
        page('ma', { so: 's', s: '1' }),
        page('ma', { so: 's', s: '1', gr: '' }),
        page('ma', { so: 't', t: 'abc' }),
      ]),
      parser,
    });
    const errors: ImportError[] = [];

    const result = await service.getMatchesByCompetitionId(errors);

    expect(result.get('1')).toEqual([matchOne]);
    expect(parser.extractMatches).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(0);
  });

  it('reads only the ma pages', async () => {
    const { service } = await makeService({
      reader: mockBblSourceReaderByType({
        ma: [page('ma', { so: 's', s: '1' })],
        sr: [page('sr', { so: 's', s: '2' })],
      }),
      parser: makeMatchParser({ '1': [matchOne], '2': [matchOne] }),
    });

    const result = await service.getMatchesByCompetitionId([]);

    expect(result.keys().toArray()).toEqual(['1']);
  });

  it('skips a season-sorted page with no s param', async () => {
    const parser = makeMatchParser({});
    const { service } = await makeService({
      reader: mockBblSourceReader([page('ma', { so: 's' })]),
      parser,
    });

    const result = await service.getMatchesByCompetitionId([]);

    expect(result.size).toBe(0);
    expect(parser.extractMatches).not.toHaveBeenCalled();
  });

  it('skips a page that is not sorted by season even when it has an s param', async () => {
    const parser = makeMatchParser({ '1': [matchOne] });
    const { service } = await makeService({
      reader: mockBblSourceReader([page('ma', { so: 't', s: '1' })]),
      parser,
    });

    const result = await service.getMatchesByCompetitionId([]);

    expect(result.size).toBe(0);
    expect(parser.extractMatches).not.toHaveBeenCalled();
  });

  it('memoizes: a second call does not re-read the source', async () => {
    const reader = mockBblSourceReader([page('ma', { so: 's', s: '1' })]);
    const pagesSpy = vi.spyOn(reader, 'pages');
    const { service } = await makeService({
      reader,
      parser: makeMatchParser({ '1': [matchOne] }),
    });
    const errors: ImportError[] = [];

    await service.getMatchesByCompetitionId(errors);
    await service.getMatchesByCompetitionId(errors);

    expect(pagesSpy).toHaveBeenCalledTimes(1);
  });

  it('records an error and continues when a page fails to parse', async () => {
    const parser = mock<MatchListPageParser>();
    parser.extractMatches.mockImplementation(() => {
      throw new Error('bad ma page');
    });
    const { service, pageParseError } = await makeService({
      reader: mockBblSourceReader([page('ma', { so: 's', s: '1' })]),
      parser,
    });
    const errors: ImportError[] = [];

    const result = await service.getMatchesByCompetitionId(errors);

    expect(result.size).toBe(0);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(pageParseError.build).toHaveBeenCalledWith(
      { so: 's', s: '1' },
      'match list',
      new Error('bad ma page'),
    );
  });

  it('passes a non-Error thrown value straight through to PageParseErrorService', async () => {
    const parser = mock<MatchListPageParser>();
    parser.extractMatches.mockImplementation(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'boom';
    });
    const { service, pageParseError } = await makeService({
      reader: mockBblSourceReader([page('ma', { so: 's', s: '1' })]),
      parser,
    });
    const errors: ImportError[] = [];

    const result = await service.getMatchesByCompetitionId(errors);

    expect(result.size).toBe(0);
    expect(errors).toEqual([CANNED_PAGE_PARSE_ERROR]);
    expect(pageParseError.build).toHaveBeenCalledWith(
      { so: 's', s: '1' },
      'match list',
      'boom',
    );
  });
});

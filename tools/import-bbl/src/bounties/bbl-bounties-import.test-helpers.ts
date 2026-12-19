import type { UpsertBounty } from '@blood-bowl-tracker/api-contract';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import type {
  BatchBuffer,
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/import';
import {
  BountiesImportService,
  ExternalSystemBootstrapService,
  ImportResultService,
} from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { load } from 'cheerio';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { mockBblSourceReaderByType } from '../shared/bbl-source-reader-mock.test-helpers';
import { era } from '../shared/curated-era.test-helpers';
import type { BblPage } from '../source/bbl-page.types';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import type { ImportBblBountiesOptions } from './bbl-bounties-import.service';
import { BblBountiesImportService } from './bbl-bounties-import.service';
import { BblBountyKillerService } from './bbl-bounty-killer.service';
import { BblBountyTeamEraService } from './bbl-bounty-team-era.service';
import type { BblBountyCard } from './bounty-page-parser';
import { BountyPageParser } from './bounty-page-parser';

/** Test-only helper. Do not import from production code. */
export const BBL_SYSTEM_ID = 1;
/** Test-only helper. The bountied players' era. */
export const PLAYER_ERA_ID = 300;
/** Test-only helper. The era of the match player 27 was killed in. */
export const MATCH_ERA_ID = 310;
/** Test-only helper. The database id of BBL match 1034. */
export const MATCH_DB_ID = 7034;
/** Canned team era ids the mocked lookup answers, by team code. */
const TEAM_ERA_IDS: Partial<Record<string, number>> = {
  dri: 501,
  vor: 502,
  zhu: 503,
  fro: 504,
};

/** Test-only helper. The canned ImportResult the mocked result() returns. */
export const CANNED_RESULT: ImportResult = {
  success: false,
  imported: -1,
  errors: [{ item: { canned: true }, message: 'canned import result' }],
};

/** Test-only helper. The canned error the mocked PageParseErrorService builds. */
export const CANNED_PAGE_PARSE_ERROR: ImportError = {
  item: { page: 'canned' },
  message: 'canned page parse error',
};

/** Test-only helper. The `{ imported, errors }` handed to ImportResultService.result. */
export function resultArgs(importResults: MockProxy<ImportResultService>): {
  imported: number;
  errors: ImportError[];
} {
  return importResults.result.mock.calls[0][0];
}

/** Test-only helper. Player 4482's active card. */
export function activeCard(
  overrides: Partial<BblBountyCard> = {},
): BblBountyCard {
  return {
    pid: '4482',
    total: 70000,
    donations: [
      { amount: 70000, teamCode: 'dri', reason: 'Olaf need a good stomping!' },
    ],
    ...overrides,
  };
}

/** Test-only helper. Player 27's paid card: two donations, claimed in match 1034 by fro. */
export function paidCard(
  overrides: Partial<BblBountyCard> = {},
): BblBountyCard {
  return {
    pid: '27',
    total: 150000,
    donations: [
      { amount: 50000, teamCode: 'vor', reason: 'ORKS ONLY!' },
      { amount: 100000, teamCode: 'zhu', reason: 'Pension her.' },
    ],
    paid: { matchId: '1034', collectingTeamCode: 'fro' },
    ...overrides,
  };
}

/** Test-only helper. The step's inputs, with per-test overrides. */
export function options(
  overrides: Partial<ImportBblBountiesOptions> = {},
): ImportBblBountiesOptions {
  return {
    teamsByCode: new Map(),
    erasByName: new Map([
      [
        'Second era',
        era({ id: PLAYER_ERA_ID, name: 'Second era', endDate: '2024-06-30' }),
      ],
    ]),
    playerIdsByPid: new Map([
      ['4482', 9001],
      ['27', 9002],
      ['77', 9077],
    ]),
    eraIdsByPid: new Map([
      ['4482', PLAYER_ERA_ID],
      ['27', PLAYER_ERA_ID],
    ]),
    importedMatchesByBblId: new Map([
      [
        '1034',
        {
          matchId: MATCH_DB_ID,
          playedAt: new Date(Date.UTC(2015, 10, 20)),
          eraId: MATCH_ERA_ID,
        },
      ],
    ]),
    deathsByMatchId: new Map([
      [
        MATCH_DB_ID,
        [{ victimPid: '27', causerPid: '77', causerTeamCode: 'fro' }],
      ],
    ]),
    ...overrides,
  };
}

export interface Mocks {
  sourceReader: MockProxy<BblSourceReader>;
  parser: MockProxy<BountyPageParser>;
  bountiesImport: MockProxy<BountiesImportService>;
  teamEra: MockProxy<BblBountyTeamEraService>;
  killer: MockProxy<BblBountyKillerService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  importResults: MockProxy<ImportResultService>;
  pageParseError: MockProxy<PageParseErrorService>;
}

/**
 * Test-only helper. Builds the service with every collaborator mocked. Each
 * entry of `cardsByPage` is one bounty page the reader yields (the first is
 * the active page, the rest paid pages) and the canned cards the mocked
 * parser answers for it. Every bounty added to the batch is captured in
 * `captured`; by default addToBatch counts each as imported and the
 * trailing flush imports nothing more.
 */
export async function makeService(
  cardsByPage: BblBountyCard[][] = [],
): Promise<{
  service: BblBountiesImportService;
  mocks: Mocks;
  captured: UpsertBounty[];
  pages: BblPage[];
  batch: BatchBuffer<UpsertBounty>;
}> {
  const pages = cardsByPage.map((_cards, index): BblPage => ({
    type: 'bo',
    params: index === 0 ? {} : { l: 'p' },
    load: () => load(''),
  }));
  const mocks: Mocks = {
    sourceReader: mockBblSourceReaderByType({ bo: pages }),
    parser: mock<BountyPageParser>(),
    bountiesImport: mock<BountiesImportService>(),
    teamEra: mock<BblBountyTeamEraService>(),
    killer: mock<BblBountyKillerService>(),
    bootstrap: mock<ExternalSystemBootstrapService>(),
    importResults: mock<ImportResultService>(),
    pageParseError: mock<PageParseErrorService>(),
  };
  mocks.parser.parseBountyPage.mockImplementation(
    (page) => cardsByPage[pages.indexOf(page)] ?? [],
  );
  const captured: UpsertBounty[] = [];
  const batch = { pending: [] } as unknown as BatchBuffer<UpsertBounty>;
  mocks.bountiesImport.createBatch.mockReturnValue(batch);
  mocks.bountiesImport.addToBatch.mockImplementation((_batch, data) => {
    captured.push(data);
    return Promise.resolve(1);
  });
  mocks.bountiesImport.flushBatch.mockResolvedValue(0);
  mocks.teamEra.resolve.mockImplementation((request) =>
    Promise.resolve(TEAM_ERA_IDS[request.teamCode]),
  );
  mocks.killer.provenKillerPid.mockReturnValue(undefined);
  mocks.bootstrap.bootstrap.mockResolvedValue({
    ok: true,
    ids: [BBL_SYSTEM_ID],
  });
  // `error` is a pure identity field copy, so stubbing it this way copies no
  // algorithm from the real ImportResultService.
  mocks.importResults.error.mockImplementation((args) => ({
    item: args.item,
    message: args.message,
  }));
  mocks.importResults.result.mockReturnValue(CANNED_RESULT);
  mocks.pageParseError.build.mockReturnValue(CANNED_PAGE_PARSE_ERROR);

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblBountiesImportService,
      EraEndDateService,
      { provide: BblSourceReader, useValue: mocks.sourceReader },
      { provide: BountyPageParser, useValue: mocks.parser },
      { provide: BountiesImportService, useValue: mocks.bountiesImport },
      { provide: BblBountyTeamEraService, useValue: mocks.teamEra },
      { provide: BblBountyKillerService, useValue: mocks.killer },
      { provide: ExternalSystemBootstrapService, useValue: mocks.bootstrap },
      { provide: ImportResultService, useValue: mocks.importResults },
      { provide: PageParseErrorService, useValue: mocks.pageParseError },
    ],
  }).compile();

  return {
    service: moduleRef.get(BblBountiesImportService),
    mocks,
    captured,
    pages,
    batch,
  };
}

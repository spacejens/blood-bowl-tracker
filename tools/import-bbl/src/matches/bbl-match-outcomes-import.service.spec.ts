import type {
  ResolveMatchOutcomesResult,
  UpsertCompetition,
} from '@blood-bowl-tracker/api-contract';
import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  MatchOutcomesImportService,
  ReferenceLookupService,
  ResolvedReferencesService,
} from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import {
  LOOKUP_TRANSPORT_ERROR,
  mockReferenceLookup,
  mockTransportFailedLookup,
} from '../shared/reference-lookup-mock.test-helpers';
import { BblCompetitionTrophyReaderService } from './bbl-competition-trophy-reader.service';
import { BblMatchListReaderService } from './bbl-match-list-reader.service';
import type { ImportBblMatchOutcomesOptions } from './bbl-match-outcomes-import.service';
import { BblMatchOutcomesImportService } from './bbl-match-outcomes-import.service';
import type { CompetitionTrophyPlacements } from './competition-trophy-page-parser';
import type { BblMatch } from './match-list-page-parser';
import type { MatchMergeResolution } from './match-merge.service';
import { MatchMergeService } from './match-merge.service';
import { MatchResultConfigService } from './match-result-config.service';

const COMPETITION_BBL_ID = '69';
const COMPETITION_DB_ID = 7;
const MATCH_BBL_ID = '1830';
const MATCH_DB_ID = 11;
/** The numeric id the mocked bootstrap would assign to the BBL external system. */
const BBL_SYSTEM_ID = 1;

const COMPETITION: UpsertCompetition = {
  name: 'Major Season 3',
  type: 'season',
  eraId: 200,
  teamEraIds: [],
  externalIds: [
    { externalSystemId: BBL_SYSTEM_ID, externalId: COMPETITION_BBL_ID },
  ],
};

/**
 * The canned ImportResult the mocked ImportResultService.result returns.
 * ImportResultService's own `success: errors.length === 0` derivation is
 * covered by packages/import-shared/src/import-result.service.spec.ts; this spec
 * asserts what the service under test *passes to* result() (via
 * `resultArgs()`) and that it returns result()'s value unchanged. The
 * deliberately impossible field values make any leftover assertion that reads
 * the returned object instead of the recorded call arguments fail loudly.
 */
const CANNED_RESULT: ImportResult = {
  success: false,
  imported: -1,
  errors: [{ item: { canned: true }, message: 'canned import result' }],
};

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(importResults: MockProxy<ImportResultService>): {
  imported: number;
  errors: ImportError[];
} {
  return importResults.result.mock.calls[0][0];
}

/** A resolution with no merged pairs: every match resolves independently. */
function noMergeResolution(): MatchMergeResolution {
  return {
    primaryBblIdByBblId: new Map(),
    partnerBblId: () => undefined,
    isPrimary: () => false,
    isSecondary: () => false,
    effectivePlayedAt: (_bblId, rawDate) => rawDate,
  };
}

function match(bblId: string): BblMatch {
  return { bblId, date: new Date(0) };
}

const DEFAULT_OUTCOME_RESULT: ResolveMatchOutcomesResult = {
  competitionId: COMPETITION_DB_ID,
  resolvedMatchIds: [MATCH_DB_ID],
  unresolvedMatchIds: [],
};

interface Mocks {
  matchListReader: MockProxy<BblMatchListReaderService>;
  trophyReader: MockProxy<BblCompetitionTrophyReaderService>;
  resultConfig: MockProxy<MatchResultConfigService>;
  matchMerge: MockProxy<MatchMergeService>;
  matchOutcomes: MockProxy<MatchOutcomesImportService>;
  importResults: MockProxy<ImportResultService>;
  lookup: MockProxy<ReferenceLookupService>;
}

/**
 * Builds the service under test through a TestingModule with every
 * collaborator mocked. Seeded with one competition ('69' -> db 7) holding one
 * match ('1830' -> db 11), no trophy placements, and no overrides by default;
 * each test overrides only what it needs before calling importMatchOutcomes.
 */
async function makeService(seed?: {
  matches?: Map<string, BblMatch[]>;
  placements?: Map<string, CompetitionTrophyPlacements>;
  overrides?: Map<string, string | null>;
  merges?: MatchMergeResolution;
  outcomeResult?: ResolveMatchOutcomesResult;
  competitionIdsByBblId?: Map<string, number>;
}): Promise<{ service: BblMatchOutcomesImportService; mocks: Mocks }> {
  const matchListReader = mock<BblMatchListReaderService>();
  matchListReader.getMatchesByCompetitionId.mockResolvedValue(
    seed?.matches ?? new Map([[COMPETITION_BBL_ID, [match(MATCH_BBL_ID)]]]),
  );

  const trophyReader = mock<BblCompetitionTrophyReaderService>();
  trophyReader.getPlacementsByCompetitionId.mockResolvedValue(
    seed?.placements ?? new Map<string, CompetitionTrophyPlacements>(),
  );

  const resultConfig = mock<MatchResultConfigService>();
  resultConfig.getResultOverrides.mockReturnValue(
    seed?.overrides ?? new Map<string, string | null>(),
  );

  const matchMerge = mock<MatchMergeService>();
  matchMerge.resolve.mockResolvedValue(seed?.merges ?? noMergeResolution());

  const matchOutcomes = mock<MatchOutcomesImportService>();
  matchOutcomes.resolveOutcomes.mockResolvedValue(
    seed?.outcomeResult ?? DEFAULT_OUTCOME_RESULT,
  );

  const importResults = mock<ImportResultService>();
  importResults.error.mockImplementation((args) => ({
    item: args.item,
    message: args.message,
  }));
  importResults.result.mockReturnValue(CANNED_RESULT);

  const lookup = mock<ReferenceLookupService>();
  mockReferenceLookup(lookup, {
    competition:
      seed?.competitionIdsByBblId ??
      new Map([[COMPETITION_BBL_ID, COMPETITION_DB_ID]]),
  });

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblMatchOutcomesImportService,
      ResolvedReferencesService,
      { provide: BblMatchListReaderService, useValue: matchListReader },
      { provide: BblCompetitionTrophyReaderService, useValue: trophyReader },
      { provide: MatchResultConfigService, useValue: resultConfig },
      { provide: MatchMergeService, useValue: matchMerge },
      { provide: MatchOutcomesImportService, useValue: matchOutcomes },
      { provide: ImportResultService, useValue: importResults },
      { provide: ReferenceLookupService, useValue: lookup },
    ],
  }).compile();

  return {
    service: moduleRef.get(BblMatchOutcomesImportService),
    mocks: {
      matchListReader,
      trophyReader,
      resultConfig,
      matchMerge,
      matchOutcomes,
      importResults,
      lookup,
    },
  };
}

/** Default options: one imported competition/match, all team codes resolvable. */
function defaultOptions(
  overrides: Partial<ImportBblMatchOutcomesOptions> = {},
): ImportBblMatchOutcomesOptions {
  return {
    competitionsByBblId: new Map([[COMPETITION_BBL_ID, COMPETITION]]),
    matchIdsByBblId: new Map([[MATCH_BBL_ID, MATCH_DB_ID]]),
    categoriesByBblId: new Map([[MATCH_BBL_ID, 'normal']]),
    teamEraIdsByCompetitionBblId: new Map([
      [
        COMPETITION_BBL_ID,
        new Map([
          ['sew', 501],
          ['vor', 502],
          ['nur', 503],
        ]),
      ],
    ]),
    ...overrides,
  };
}

describe('BblMatchOutcomesImportService', () => {
  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const { service } = await makeService();

    const { result } = await service.importMatchOutcomes(defaultOptions());

    expect(result).toBe(CANNED_RESULT);
  });

  it('sends the trophy winner as a tie-break for a cup final', async () => {
    const { service, mocks } = await makeService({
      placements: new Map([
        [COMPETITION_BBL_ID, { first: 'sew', second: 'vor', third: 'nur' }],
      ]),
    });
    const options = defaultOptions({
      categoriesByBblId: new Map([[MATCH_BBL_ID, 'cup_final']]),
    });

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      {
        competitionId: COMPETITION_DB_ID,
        overrides: [],
        tieBreaks: [{ matchId: MATCH_DB_ID, winnerTeamEraId: 501 }],
      },
      expect.anything(),
    );
  });

  it('sends the third-place team as a tie-break for a bronze match', async () => {
    const { service, mocks } = await makeService({
      placements: new Map([
        [COMPETITION_BBL_ID, { first: 'sew', second: 'vor', third: 'nur' }],
      ]),
    });
    const options = defaultOptions({
      categoriesByBblId: new Map([[MATCH_BBL_ID, 'season_bronze']]),
    });

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      {
        competitionId: COMPETITION_DB_ID,
        overrides: [],
        tieBreaks: [{ matchId: MATCH_DB_ID, winnerTeamEraId: 503 }],
      },
      expect.anything(),
    );
  });

  it('keys the final and bronze tie-breaks to their own matches in one competition', async () => {
    const FINAL_BBL_ID = '1830';
    const BRONZE_BBL_ID = '1831';
    const FINAL_DB_ID = 11;
    const BRONZE_DB_ID = 12;
    const { service, mocks } = await makeService({
      matches: new Map([
        [COMPETITION_BBL_ID, [match(FINAL_BBL_ID), match(BRONZE_BBL_ID)]],
      ]),
      placements: new Map([
        [COMPETITION_BBL_ID, { first: 'sew', second: 'vor', third: 'nur' }],
      ]),
    });
    const options = defaultOptions({
      matchIdsByBblId: new Map([
        [FINAL_BBL_ID, FINAL_DB_ID],
        [BRONZE_BBL_ID, BRONZE_DB_ID],
      ]),
      categoriesByBblId: new Map([
        [FINAL_BBL_ID, 'season_final'],
        [BRONZE_BBL_ID, 'season_bronze'],
      ]),
    });

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      {
        competitionId: COMPETITION_DB_ID,
        overrides: [],
        tieBreaks: [
          { matchId: FINAL_DB_ID, winnerTeamEraId: 501 },
          { matchId: BRONZE_DB_ID, winnerTeamEraId: 503 },
        ],
      },
      expect.anything(),
    );
  });

  it('sends no tie-break for a normal match', async () => {
    const { service, mocks } = await makeService({
      placements: new Map([
        [COMPETITION_BBL_ID, { first: 'sew', second: 'vor', third: 'nur' }],
      ]),
    });
    const options = defaultOptions({
      categoriesByBblId: new Map([[MATCH_BBL_ID, 'normal']]),
    });

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      expect.objectContaining({ tieBreaks: [] }),
      expect.anything(),
    );
  });

  it('sends no tie-break when the competition has no trophy table', async () => {
    const { service, mocks } = await makeService({ placements: new Map() });
    const options = defaultOptions({
      categoriesByBblId: new Map([[MATCH_BBL_ID, 'cup_final']]),
    });

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      expect.objectContaining({ tieBreaks: [] }),
      expect.anything(),
    );
  });

  it('sends a configured override as an override, not a tie-break', async () => {
    const { service, mocks } = await makeService({
      overrides: new Map([[MATCH_BBL_ID, 'vor']]),
    });
    const options = defaultOptions();

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      expect.objectContaining({
        overrides: [{ matchId: MATCH_DB_ID, winnerTeamEraId: 502 }],
        tieBreaks: [],
      }),
      expect.anything(),
    );
  });

  it('sends a "draw" override as a null winner', async () => {
    const { service, mocks } = await makeService({
      overrides: new Map([[MATCH_BBL_ID, null]]),
    });
    const options = defaultOptions();

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      expect.objectContaining({
        overrides: [{ matchId: MATCH_DB_ID, winnerTeamEraId: null }],
      }),
      expect.anything(),
    );
  });

  it('records an error when a Team trophy tie-break names an unknown team code', async () => {
    const { service, mocks } = await makeService({
      placements: new Map([[COMPETITION_BBL_ID, { first: 'zzz' }]]),
    });
    const options = defaultOptions({
      categoriesByBblId: new Map([[MATCH_BBL_ID, 'cup_final']]),
    });

    await service.importMatchOutcomes(options);

    expect(resultArgs(mocks.importResults).errors).toEqual([
      {
        item: { match: MATCH_BBL_ID },
        message:
          'Skipping the Team trophy tie-break for match 1830: could not resolve team code "zzz" to a team era in its competition.',
      },
    ]);
  });

  it('records an error when an override names an unknown team code', async () => {
    const { service, mocks } = await makeService({
      overrides: new Map([[MATCH_BBL_ID, 'zzz']]),
    });
    const options = defaultOptions();

    await service.importMatchOutcomes(options);

    expect(resultArgs(mocks.importResults).errors).toEqual([
      {
        item: { match: MATCH_BBL_ID },
        message:
          'Skipping the result override for match 1830: could not resolve team code "zzz" to a team era in its competition.',
      },
    ]);
  });

  it("applies a merged pair's override keyed on either source id", async () => {
    const PARTNER_BBL_ID = '1831';
    const merges: MatchMergeResolution = {
      primaryBblIdByBblId: new Map([
        [MATCH_BBL_ID, MATCH_BBL_ID],
        [PARTNER_BBL_ID, MATCH_BBL_ID],
      ]),
      partnerBblId: (bblId) =>
        bblId === MATCH_BBL_ID
          ? PARTNER_BBL_ID
          : bblId === PARTNER_BBL_ID
            ? MATCH_BBL_ID
            : undefined,
      isPrimary: (bblId) => bblId === MATCH_BBL_ID,
      isSecondary: (bblId) => bblId === PARTNER_BBL_ID,
      effectivePlayedAt: (_bblId, rawDate) => rawDate,
    };
    const { service, mocks } = await makeService({
      matches: new Map([
        [COMPETITION_BBL_ID, [match(MATCH_BBL_ID), match(PARTNER_BBL_ID)]],
      ]),
      overrides: new Map([[PARTNER_BBL_ID, 'vor']]),
      merges,
    });
    const options = defaultOptions();

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      expect.objectContaining({
        overrides: [{ matchId: MATCH_DB_ID, winnerTeamEraId: 502 }],
      }),
      expect.anything(),
    );
  });

  it('sends each merged pair only once', async () => {
    const FIRST_BBL_ID = '1061';
    const SECOND_BBL_ID = '1062';
    const merges: MatchMergeResolution = {
      primaryBblIdByBblId: new Map([
        [FIRST_BBL_ID, FIRST_BBL_ID],
        [SECOND_BBL_ID, FIRST_BBL_ID],
      ]),
      partnerBblId: (bblId) =>
        bblId === FIRST_BBL_ID
          ? SECOND_BBL_ID
          : bblId === SECOND_BBL_ID
            ? FIRST_BBL_ID
            : undefined,
      isPrimary: (bblId) => bblId === FIRST_BBL_ID,
      isSecondary: (bblId) => bblId === SECOND_BBL_ID,
      effectivePlayedAt: (_bblId, rawDate) => rawDate,
    };
    const { service, mocks } = await makeService({
      matches: new Map([
        [COMPETITION_BBL_ID, [match(FIRST_BBL_ID), match(SECOND_BBL_ID)]],
      ]),
      merges,
    });
    const options = defaultOptions({
      matchIdsByBblId: new Map([[FIRST_BBL_ID, MATCH_DB_ID]]),
      categoriesByBblId: new Map([[FIRST_BBL_ID, 'normal']]),
    });

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).toHaveBeenCalledWith(
      {
        competitionId: COMPETITION_DB_ID,
        overrides: [],
        tieBreaks: [],
      },
      expect.anything(),
    );
  });

  it("names a merged pair's primary BBL id for an unresolved match", async () => {
    const FIRST_BBL_ID = '1061';
    const SECOND_BBL_ID = '1062';
    const merges: MatchMergeResolution = {
      primaryBblIdByBblId: new Map([
        [FIRST_BBL_ID, FIRST_BBL_ID],
        [SECOND_BBL_ID, FIRST_BBL_ID],
      ]),
      partnerBblId: (bblId) =>
        bblId === FIRST_BBL_ID
          ? SECOND_BBL_ID
          : bblId === SECOND_BBL_ID
            ? FIRST_BBL_ID
            : undefined,
      isPrimary: (bblId) => bblId === FIRST_BBL_ID,
      isSecondary: (bblId) => bblId === SECOND_BBL_ID,
      effectivePlayedAt: (_bblId, rawDate) => rawDate,
    };
    const { service, mocks } = await makeService({
      matches: new Map([
        [COMPETITION_BBL_ID, [match(FIRST_BBL_ID), match(SECOND_BBL_ID)]],
      ]),
      merges,
      outcomeResult: {
        competitionId: COMPETITION_DB_ID,
        resolvedMatchIds: [],
        unresolvedMatchIds: [MATCH_DB_ID],
      },
    });
    const options = defaultOptions({
      matchIdsByBblId: new Map([
        [FIRST_BBL_ID, MATCH_DB_ID],
        [SECOND_BBL_ID, MATCH_DB_ID],
      ]),
      categoriesByBblId: new Map([
        [FIRST_BBL_ID, 'normal'],
        [SECOND_BBL_ID, 'normal'],
      ]),
    });

    await service.importMatchOutcomes(options);

    expect(resultArgs(mocks.importResults).errors).toEqual([
      expect.objectContaining({ item: { match: FIRST_BBL_ID } }),
    ]);
  });

  it('records an error naming the BBL id for each unresolved match', async () => {
    const { service, mocks } = await makeService({
      outcomeResult: {
        competitionId: COMPETITION_DB_ID,
        resolvedMatchIds: [],
        unresolvedMatchIds: [MATCH_DB_ID],
      },
    });
    const options = defaultOptions();

    await service.importMatchOutcomes(options);

    expect(resultArgs(mocks.importResults).errors).toEqual([
      {
        item: { match: MATCH_BBL_ID },
        message:
          "Could not determine the outcome of match 1830: its outcome could not be resolved automatically — neither its score, the competition's Team trophy placements, nor the bracket settle it. Add a matches.resultOverrides entry for it.",
      },
    ]);
  });

  it('points at the existing override, not "add one", when it named a non-participant and the match stayed unresolved', async () => {
    const { service, mocks } = await makeService({
      overrides: new Map([[MATCH_BBL_ID, 'vor']]),
      outcomeResult: {
        competitionId: COMPETITION_DB_ID,
        resolvedMatchIds: [],
        unresolvedMatchIds: [MATCH_DB_ID],
      },
    });
    const options = defaultOptions();

    await service.importMatchOutcomes(options);

    expect(resultArgs(mocks.importResults).errors).toEqual([
      {
        item: { match: MATCH_BBL_ID },
        message:
          "Could not determine the outcome of match 1830: its outcome could not be resolved automatically — neither its score, the competition's Team trophy placements, nor the bracket settle it. Its configured matches.resultOverrides entry names a team era that is not one of the match's participants — fix that entry.",
      },
    ]);
  });

  it('counts every resolved match as imported', async () => {
    const { service, mocks } = await makeService({
      outcomeResult: {
        competitionId: COMPETITION_DB_ID,
        resolvedMatchIds: [MATCH_DB_ID, 12],
        unresolvedMatchIds: [],
      },
    });
    const options = defaultOptions();

    await service.importMatchOutcomes(options);

    expect(resultArgs(mocks.importResults).imported).toBe(2);
  });

  it('skips a competition that was not imported', async () => {
    const { service, mocks } = await makeService();
    const options = defaultOptions({ competitionsByBblId: new Map() });

    await service.importMatchOutcomes(options);

    expect(mocks.matchOutcomes.resolveOutcomes).not.toHaveBeenCalled();
    expect(resultArgs(mocks.importResults).errors).toEqual([
      {
        item: { competition: COMPETITION_BBL_ID },
        message:
          'Skipping match outcomes for competition id 69: it was not imported.',
      },
    ]);
  });

  it('records the competition lookup transport failure and tags the skip transport', async () => {
    const { service, mocks } = await makeService();
    mockTransportFailedLookup(mocks.lookup, ['competition']);

    await service.importMatchOutcomes(defaultOptions());

    expect(mocks.matchOutcomes.resolveOutcomes).not.toHaveBeenCalled();
    expect(resultArgs(mocks.importResults).errors).toEqual([
      LOOKUP_TRANSPORT_ERROR,
      {
        item: { competition: COMPETITION_BBL_ID },
        message:
          'Skipping match outcomes for competition id 69: it was not imported.',
        kind: 'transport',
      },
    ]);
  });

  it('leaves the skip of a competition absent from the options untagged when the lookup failed in transport', async () => {
    const { service, mocks } = await makeService();
    mockTransportFailedLookup(mocks.lookup, ['competition']);

    await service.importMatchOutcomes(
      defaultOptions({ competitionsByBblId: new Map() }),
    );

    expect(resultArgs(mocks.importResults).errors).toEqual([
      LOOKUP_TRANSPORT_ERROR,
      {
        item: { competition: COMPETITION_BBL_ID },
        message:
          'Skipping match outcomes for competition id 69: it was not imported.',
      },
    ]);
  });
});

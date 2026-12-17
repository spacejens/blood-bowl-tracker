// Test-only helper. Do not import from production code.
import type {
  TeamEra,
  UpsertCompetition,
  UpsertMatch,
  UpsertRace,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type {
  BatchBuffer,
  ImportError,
  ImportResult,
} from '@blood-bowl-tracker/import';
import {
  CompetitionsImportService,
  ImportResultService,
  MatchesImportService,
  RacesImportService,
  ReferenceLookupService,
  ResolvedReferencesService,
  TeamsImportService,
} from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { BblMatchDetailReaderService } from '../matches/bbl-match-detail-reader.service';
import { BblMatchListReaderService } from '../matches/bbl-match-list-reader.service';
import type { MatchMergeResolution } from '../matches/match-merge.service';
import { MatchMergeService } from '../matches/match-merge.service';
import type { BblMatchDetails } from '../matches/match-teams-page-parser';
import { mockReferenceLookup } from '../shared/reference-lookup-mock.test-helpers';
import { UpsertFieldNarrowingService } from '../shared/upsert-field-narrowing.service';
import { BblCompetitionStandingsReaderService } from './bbl-competition-standings-reader.service';
import { BblTeamParticipationImportService } from './bbl-team-participation-import.service';

/**
 * The canned ImportResult the mocked ImportResultService.result returns.
 * ImportResultService's own `success: errors.length === 0` derivation is
 * covered by packages/import-shared/src/import-result.service.spec.ts; the
 * specs assert what the service under test *passes to* result() (via
 * `resultArgs()`) and that it returns result()'s value unchanged. The
 * deliberately impossible field values make any leftover assertion that reads
 * the returned object instead of the recorded call arguments fail loudly.
 */
export const CANNED_RESULT: ImportResult = {
  success: false,
  imported: -1,
  errors: [{ item: { canned: true }, message: 'canned import result' }],
};

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
export function resultArgs(importResults: MockProxy<ImportResultService>): {
  imported: number;
  errors: ImportError[];
} {
  return importResults.result.mock.calls[0][0];
}

/** A resolution with no merged pairs: every match uses its own raw date. */
export function noMergeResolution(): MatchMergeResolution {
  return {
    primaryBblIdByBblId: new Map(),
    partnerBblId: () => undefined,
    isPrimary: () => false,
    isSecondary: () => false,
    effectivePlayedAt: (_bblId, rawDate) => rawDate,
  };
}

export interface Mocks {
  matchListReader: MockProxy<BblMatchListReaderService>;
  matchDetailReader: MockProxy<BblMatchDetailReaderService>;
  teamsImport: MockProxy<TeamsImportService>;
  competitionsImport: MockProxy<CompetitionsImportService>;
  racesImport: MockProxy<RacesImportService>;
  matchesImport: MockProxy<MatchesImportService>;
  matchMerge: MockProxy<MatchMergeService>;
  standingsReader: MockProxy<BblCompetitionStandingsReaderService>;
  importResults: MockProxy<ImportResultService>;
  upsertFieldNarrowing: MockProxy<UpsertFieldNarrowingService>;
  lookup: MockProxy<ReferenceLookupService>;
}

/**
 * The full upsert result record (TeamsImportService.upsert resolves
 * the API's Team + created shape). The subject under test only reads `.id`
 * and `.eras`, so the other fields are unremarkable defaults.
 */
export function makeTeamRecord(overrides: { id: number; eras: TeamEra[] }) {
  return {
    name: 'Team',
    raceId: 5,
    coachId: 9,
    createdAt: new Date('2026-01-01'),
    created: true,
    ...overrides,
  };
}

/**
 * The full upsert result record (RacesImportService.upsert resolves
 * the API's Race + created shape). The subject under test only reads `.id`,
 * so the other fields are unremarkable defaults.
 */
export function makeRaceRecord(id: number) {
  return {
    id,
    name: 'Race',
    eras: [],
    createdAt: new Date('2026-01-01'),
    created: true,
  };
}

/**
 * Builds the service under test through a TestingModule with every
 * collaborator mocked, seeded with the given fixture data.
 * ImportResultService.result returns a canned value (see CANNED_RESULT
 * above); tests assert what this service passes to it, not what it computes.
 */
export async function makeService(opts: {
  matches?: Record<string, { bblId: string; date: Date }[]>;
  matchTeamsByBblId?: Record<string, BblMatchDetails>;
  standings?: Record<string, string[]>;
  competitionIdsByBblId?: Map<string, number>;
}): Promise<{ service: BblTeamParticipationImportService; mocks: Mocks }> {
  const matchListReader = mock<BblMatchListReaderService>();
  matchListReader.getMatchesByCompetitionId.mockResolvedValue(
    new Map(Object.entries(opts.matches ?? {})),
  );

  const matchDetailReader = mock<BblMatchDetailReaderService>();
  matchDetailReader.getMatchTeamsByBblId.mockResolvedValue(
    new Map(Object.entries(opts.matchTeamsByBblId ?? {})),
  );

  const teamsImport = mock<TeamsImportService>();
  const competitionsImport = mock<CompetitionsImportService>();
  const racesImport = mock<RacesImportService>();

  const matchesImport = mock<MatchesImportService>();
  matchesImport.createBatch.mockReturnValue({
    pending: [],
  } as unknown as BatchBuffer<UpsertMatch>);
  matchesImport.addToBatch.mockResolvedValue(0);
  matchesImport.flushBatch.mockResolvedValue(0);

  const matchMerge = mock<MatchMergeService>();
  matchMerge.resolve.mockResolvedValue(noMergeResolution());

  const standingsReader = mock<BblCompetitionStandingsReaderService>();
  standingsReader.getRegisteredTeamIdsByCompetitionId.mockResolvedValue(
    new Map(
      Object.entries(opts.standings ?? {}).map(([id, codes]) => [
        id,
        new Set(codes),
      ]),
    ),
  );

  const importResults = mock<ImportResultService>();
  // `error` is a pure identity field copy with no branching or formatting, so
  // there is no algorithm here that can drift out of sync with the real
  // ImportResultService — exempt from the canned-response rule.
  importResults.error.mockImplementation((args) => ({
    item: args.item,
    message: args.message,
  }));
  importResults.result.mockReturnValue(CANNED_RESULT);

  const upsertFieldNarrowing = mock<UpsertFieldNarrowingService>();
  // Every competition/team fixture in these specs has a defined eraId/raceId,
  // so the mock simply passes the value through rather than re-deriving the
  // throw-if-undefined invariant, which is covered by the real service's own
  // spec.
  upsertFieldNarrowing.resolveDefiniteEraId.mockImplementation(
    (c) => c.eraId as number,
  );
  upsertFieldNarrowing.resolveDefiniteRaceId.mockImplementation(
    (t) => t.raceId as number,
  );

  const lookup = mock<ReferenceLookupService>();
  mockReferenceLookup(lookup, {
    competition: opts.competitionIdsByBblId ?? new Map([['1', 42]]),
  });

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblTeamParticipationImportService,
      { provide: BblMatchListReaderService, useValue: matchListReader },
      { provide: BblMatchDetailReaderService, useValue: matchDetailReader },
      { provide: TeamsImportService, useValue: teamsImport },
      { provide: CompetitionsImportService, useValue: competitionsImport },
      { provide: RacesImportService, useValue: racesImport },
      { provide: MatchesImportService, useValue: matchesImport },
      { provide: MatchMergeService, useValue: matchMerge },
      {
        provide: BblCompetitionStandingsReaderService,
        useValue: standingsReader,
      },
      { provide: ImportResultService, useValue: importResults },
      {
        provide: UpsertFieldNarrowingService,
        useValue: upsertFieldNarrowing,
      },
      { provide: ReferenceLookupService, useValue: lookup },
      ResolvedReferencesService,
    ],
  }).compile();

  return {
    service: moduleRef.get(BblTeamParticipationImportService),
    mocks: {
      matchListReader,
      matchDetailReader,
      teamsImport,
      competitionsImport,
      racesImport,
      matchesImport,
      matchMerge,
      standingsReader,
      importResults,
      upsertFieldNarrowing,
      lookup,
    },
  };
}

export const home: UpsertTeam = {
  name: 'Sewerton Scavengers',
  raceId: 5,
  coachId: 9,
  eras: [],
  externalIds: [{ externalSystemId: 1, externalId: 'sew' }],
};
export const away: UpsertTeam = {
  name: 'Vorgash New Order',
  raceId: 7,
  coachId: 9,
  eras: [],
  externalIds: [{ externalSystemId: 1, externalId: 'vor' }],
};

export const competition: UpsertCompetition = {
  name: 'Major Season 1',
  type: 'season',
  eraId: 200,
  teamEraIds: [],
  externalIds: [{ externalSystemId: 1, externalId: '1' }],
};

export const orcRace: UpsertRace = {
  name: 'Orc',
  eras: [],
  externalIds: [{ externalSystemId: 1, externalId: '5' }],
};
export const vampireRace: UpsertRace = {
  name: 'Vampire',
  eras: [],
  externalIds: [{ externalSystemId: 1, externalId: '7' }],
};
export const racesByRaceId = new Map<number, UpsertRace>([
  [5, orcRace],
  [7, vampireRace],
]);

export const matchTeams = (
  bblId: string,
  homeTeamId: string,
  awayTeamId: string,
): BblMatchDetails => ({ bblId, homeTeamId, awayTeamId, name: 'Match' });

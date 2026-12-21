// Test-only helper. Do not import from production code.
import type {
  TeamEra,
  UpsertCompetition,
  UpsertMatch,
  UpsertRace,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type { BatchBuffer, ImportError } from '@blood-bowl-tracker/import';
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
import { type MockInstance, vi } from 'vitest';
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

/** Call-through spy on the real ImportResultService.result. */
export type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
export function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return resultSpy.mock.calls[0][0];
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
  resultSpy: ResultSpy;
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
 * collaborator mocked except the pure ImportResultService, which runs for
 * real with `result` observed through a call-through spy, seeded with the
 * given fixture data. Tests assert what this service passes to `result`.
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
      // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
      // and `result` run for real.
      ImportResultService,
      {
        provide: UpsertFieldNarrowingService,
        useValue: upsertFieldNarrowing,
      },
      { provide: ReferenceLookupService, useValue: lookup },
      ResolvedReferencesService,
    ],
  }).compile();

  const resultSpy = vi.spyOn(moduleRef.get(ImportResultService), 'result');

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
      resultSpy,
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

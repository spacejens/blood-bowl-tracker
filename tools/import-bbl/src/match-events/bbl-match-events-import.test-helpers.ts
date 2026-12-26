import type {
  TeamEra,
  UpsertMatchEvent,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type { BatchBuffer, ImportError } from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  MatchEventsImportService,
  TeamsImportService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { type MockInstance, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { BblUpsertCompetition } from '../competitions/bbl-competitions-import.service';
import { BblMatchListReaderService } from '../matches/bbl-match-list-reader.service';
import type { BblMatchEvents } from '../matches/match-events-page-parser';
import type { MatchMergeResolution } from '../matches/match-merge.service';
import { MatchMergeService } from '../matches/match-merge.service';
import { UpsertFieldNarrowingService } from '../shared/upsert-field-narrowing.service';
import { BblMatchEventsImportService } from './bbl-match-events-import.service';
import { BblMatchEventsReaderService } from './bbl-match-events-reader.service';
import type {
  CombinedOccurrences,
  EmittedEvent,
} from './match-event-correlation.service';
import { MatchEventCorrelationService } from './match-event-correlation.service';

export const MATCH_BBL_ID = '89';
export const MATCH_DB_ID = 42;
export const HOME_TEAM_ERA_ID = 1000;
export const AWAY_TEAM_ERA_ID = 2000;
export const BBL_SYSTEM_ID = 1;

/**
 * Test-only helper. Do not import from production code.
 *
 * Fixture data shared across the match-events-import specs.
 */
export const competition: BblUpsertCompetition = {
  name: 'Major Season 3',
  type: 'season',
  eraId: 200,
  teamEraIds: [],
  externalIds: [{ externalSystemId: BBL_SYSTEM_ID, externalId: '3' }],
};

export const homeTeam: UpsertTeam = {
  name: 'Home',
  raceId: 70,
  coachId: 9,
  eras: [],
  externalIds: [],
};
export const awayTeam: UpsertTeam = {
  name: 'Away',
  raceId: 71,
  coachId: 10,
  eras: [],
  externalIds: [],
};

/**
 * Test-only helper. Do not import from production code.
 */
export function makeEvents(
  parts: Partial<
    Pick<
      BblMatchEvents,
      'actions' | 'consequences' | 'journeymenCount' | 'annotationErrors'
    >
  >,
): BblMatchEvents {
  return {
    bblId: MATCH_BBL_ID,
    homeTeamId: 'hme',
    awayTeamId: 'awy',
    actions: parts.actions ?? [],
    consequences: parts.consequences ?? [],
    ...(parts.journeymenCount !== undefined && {
      journeymenCount: parts.journeymenCount,
    }),
    ...(parts.annotationErrors !== undefined && {
      annotationErrors: parts.annotationErrors,
    }),
  };
}

export interface TeamRecord {
  id: number;
  name: string;
  raceId: number;
  coachId: number;
  eras: TeamEra[];
  createdAt: Date;
  created: boolean;
}

/**
 * Test-only helper. Do not import from production code.
 *
 * The full upsert result record (TeamsImportService.upsert resolves
 * the API's Team + created shape). The subject under test only reads `.eras`,
 * so the other fields are unremarkable defaults.
 */
export function makeTeamRecord(eras: TeamEra[]): TeamRecord {
  return {
    id: 1,
    name: 'Team',
    raceId: 1,
    coachId: 1,
    eras,
    createdAt: new Date('2026-01-01'),
    created: true,
  };
}

/**
 * Test-only helper. Do not import from production code.
 *
 * Call-through spy on the real ImportResultService.result.
 */
export type ResultSpy = MockInstance<ImportResultService['result']>;

/**
 * Test-only helper. Do not import from production code.
 *
 * Call-through spy on the real ImportResultService.warning.
 */
export type WarningSpy = MockInstance<ImportResultService['warning']>;

/**
 * Test-only helper. Do not import from production code.
 *
 * The `{ imported, errors }` the service under test handed to
 * ImportResultService.result.
 */
export function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

/**
 * Test-only helper. Do not import from production code.
 *
 * A resolution with no merged pairs: every match imports independently.
 */
function noMergeResolution(): MatchMergeResolution {
  return {
    primaryBblIdByBblId: new Map(),
    partnerBblId: () => undefined,
    isPrimary: () => false,
    isSecondary: () => false,
    effectivePlayedAt: (_bblId, rawDate) => rawDate,
  };
}

/**
 * Test-only helper. Do not import from production code.
 *
 * The default two-team-code combine result used by most single-match tests.
 */
function defaultCombined(): CombinedOccurrences {
  return {
    teamCodes: ['hme', 'awy'],
    actions: [],
    consequences: [],
    journeymenSignings: [],
  };
}

export interface Mocks {
  matchListReader: MockProxy<BblMatchListReaderService>;
  eventsReader: MockProxy<BblMatchEventsReaderService>;
  teamsImport: MockProxy<TeamsImportService>;
  matchEventsImport: MockProxy<MatchEventsImportService>;
  matchMerge: MockProxy<MatchMergeService>;
  correlation: MockProxy<MatchEventCorrelationService>;
  resultSpy: ResultSpy;
  warningSpy: WarningSpy;
  recorder: MockProxy<UpsertRecorderService>;
}

/**
 * Test-only helper. Do not import from production code.
 *
 * Builds the service under test through a TestingModule with every
 * collaborator mocked except the pure UpsertFieldNarrowingService and
 * ImportResultService, which run for real, the latter with `result` and
 * `warning` observed through call-through spies.
 * `MatchEventCorrelationService.combineOccurrences` and
 * `.correlateEvents` are stubbed to return canned, per-test results (never a
 * copy of the real algorithm) — the algorithm itself has its own dedicated
 * spec (match-event-correlation.service.spec.ts). These tests exercise only
 * what BblMatchEventsImportService does with those correlation results: team
 * era resolution, external id synthesis, player id resolution, and upserts.
 */
export async function makeService(): Promise<{
  service: BblMatchEventsImportService;
  mocks: Mocks;
}> {
  const matchListReader = mock<BblMatchListReaderService>();

  const eventsReader = mock<BblMatchEventsReaderService>();

  const teamsImport = mock<TeamsImportService>();

  const matchEventsImport = mock<MatchEventsImportService>();

  const matchMerge = mock<MatchMergeService>();
  matchMerge.resolve.mockResolvedValue(noMergeResolution());

  const correlation = mock<MatchEventCorrelationService>();
  correlation.combineOccurrences.mockReturnValue(defaultCombined());
  correlation.correlateEvents.mockReturnValue([]);

  const recorder = mock<UpsertRecorderService>();

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblMatchEventsImportService,
      { provide: BblMatchListReaderService, useValue: matchListReader },
      { provide: BblMatchEventsReaderService, useValue: eventsReader },
      { provide: TeamsImportService, useValue: teamsImport },
      { provide: MatchEventsImportService, useValue: matchEventsImport },
      { provide: MatchMergeService, useValue: matchMerge },
      { provide: MatchEventCorrelationService, useValue: correlation },
      // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
      // and `result` run for real.
      ImportResultService,
      // Pure and constructor-free (CLAUDE.md carve-out).
      UpsertFieldNarrowingService,
      { provide: UpsertRecorderService, useValue: recorder },
    ],
  }).compile();

  const importResults = moduleRef.get(ImportResultService);
  const resultSpy = vi.spyOn(importResults, 'result');
  const warningSpy = vi.spyOn(importResults, 'warning');

  return {
    service: moduleRef.get(BblMatchEventsImportService),
    mocks: {
      matchListReader,
      eventsReader,
      teamsImport,
      matchEventsImport,
      matchMerge,
      correlation,
      resultSpy,
      warningSpy,
      recorder,
    },
  };
}

export type UpsertTeamImpl = (
  data: UpsertTeam,
) => Promise<TeamRecord | undefined>;

export interface RunImportResult {
  captured: UpsertMatchEvent[];
  resultArgs: ReturnType<typeof resultArgs>;
  mocks: Mocks;
  outcome: Awaited<
    ReturnType<BblMatchEventsImportService['importMatchEvents']>
  >;
}

/**
 * Test-only helper. Do not import from production code.
 *
 * Runs `BblMatchEventsImportService.importMatchEvents` for a single-match,
 * non-merged scenario with every collaborator's default wiring, capturing
 * every `UpsertMatchEvent` passed to `addToBatch`.
 */
export async function runImport(
  events: BblMatchEvents,
  playerIds: Record<string, number> = {},
  overrides: {
    matchIdsByBblId?: Map<string, number>;
    teamsByCode?: Map<string, UpsertTeam>;
    upsertTeam?: UpsertTeamImpl;
    correlatedEvents?: EmittedEvent[];
  } = {},
): Promise<RunImportResult> {
  const { service, mocks } = await makeService();
  mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
    new Map([['3', [{ bblId: MATCH_BBL_ID, date: new Date(0) }]]]),
  );
  mocks.eventsReader.getMatchEventsByBblId.mockResolvedValue(
    new Map([[events.bblId, events]]),
  );
  if (overrides.correlatedEvents !== undefined) {
    mocks.correlation.correlateEvents.mockReturnValue(
      overrides.correlatedEvents,
    );
  }

  const captured: UpsertMatchEvent[] = [];
  const batch = { pending: [] } as unknown as BatchBuffer<UpsertMatchEvent>;
  mocks.matchEventsImport.createBatch.mockReturnValue(batch);
  mocks.matchEventsImport.addToBatch.mockImplementation((_batch, data) => {
    captured.push(data);
    return Promise.resolve(1);
  });
  mocks.matchEventsImport.flushBatch.mockResolvedValue(0);
  mocks.teamsImport.upsert.mockImplementation(
    overrides.upsertTeam ??
      ((data) => {
        const id = data.name === 'Home' ? HOME_TEAM_ERA_ID : AWAY_TEAM_ERA_ID;
        return Promise.resolve(
          makeTeamRecord([{ id, eraId: data.eras.at(0) ?? 0 }]),
        );
      }),
  );

  const outcome = await service.importMatchEvents({
    competitionsByBblId: new Map([['3', competition]]),
    teamsByCode:
      overrides.teamsByCode ??
      new Map([
        ['hme', homeTeam],
        ['awy', awayTeam],
      ]),
    matchIdsByBblId:
      overrides.matchIdsByBblId ?? new Map([[MATCH_BBL_ID, MATCH_DB_ID]]),
    playerIdsByPid: new Map(Object.entries(playerIds)),
  });

  return {
    captured,
    resultArgs: resultArgs(mocks.resultSpy),
    mocks,
    outcome,
  };
}

/**
 * Test-only helper. Do not import from production code.
 */
export function externalIds(captured: UpsertMatchEvent[]): string[] {
  return captured.map((c) => defined(c.externalIds[0]).externalId);
}

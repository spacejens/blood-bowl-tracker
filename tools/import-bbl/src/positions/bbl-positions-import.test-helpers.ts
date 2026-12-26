/**
 * Test-only helper. Do not import from production code.
 *
 * Shared fixtures and the `makeService` builder for
 * `BblPositionsImportService` specs, split across
 * `bbl-positions-import.service.spec.ts` and
 * `bbl-positions-import.characteristics.spec.ts`.
 */
import type { ImportError } from '@blood-bowl-tracker/import';
import {
  ExternalSystemBootstrapService,
  ImportResultService,
  NameExternalIdService,
  PositionsImportService,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { type MockInstance, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { BblPlayer } from '../players/player-page-parser';
import { PlayerPageParser } from '../players/player-page-parser';
import type { BblPage } from '../source/bbl-page.types';
import { BblRaceNameService } from '../source/bbl-race-name.service';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import { BblPositionsImportService } from './bbl-positions-import.service';
import type { BblPosition } from './position-page-parser';
import { PositionPageParser } from './position-page-parser';

/** Call-through spy on the real ImportResultService.result. */
export type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
export function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

/**
 * The canned ImportError the mocked PageParseErrorService.build returns.
 * PageParseErrorService's own message template — including the
 * `error instanceof Error ? error.message : String(error)` branch — is
 * covered by ../source/page-parse-error.service.spec.ts. These specs assert
 * only what BblPositionsImportService hands to build() and that it pushes
 * build()'s return value onto the errors list.
 */
export const CANNED_PAGE_PARSE_ERROR: ImportError = {
  item: { page: 'canned' },
  message: 'canned page parse error',
};

export interface PositionRecord {
  id: number;
  name: string;
  isStarPlayer: boolean;
  createdAt: Date;
  created: boolean;
}

/**
 * The full upsert result record (PositionsImportService.upsert
 * resolves the API's Position + created shape). Defaults match the id=100
 * value repeated across these specs; pass overrides to vary the id.
 */
export function makePositionRecord(
  overrides: { id?: number } = {},
): PositionRecord {
  return {
    id: overrides.id ?? 100,
    name: 'Position',
    isStarPlayer: false,
    createdAt: new Date('2026-01-01'),
    created: true,
  };
}

export function ptPage(position: BblPosition | undefined): BblPage {
  return {
    type: 'pt',
    // No `position` param stands for a page the parser cannot read.
    params:
      position === undefined ? {} : { position: JSON.stringify(position) },
    load: () => {
      throw new Error('load() should not be called in this test');
    },
  };
}

export function plPage(player: BblPlayer | undefined): BblPage {
  return {
    type: 'pl',
    // No `player` param stands for a page the parser cannot read.
    params: player === undefined ? {} : { player: JSON.stringify(player) },
    load: () => {
      throw new Error('load() should not be called in this test');
    },
  };
}

export interface Mocks {
  positionParser: MockProxy<PositionPageParser>;
  playerParser: MockProxy<PlayerPageParser>;
  positionsImport: MockProxy<PositionsImportService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  resultSpy: ResultSpy;
  pageParseError: MockProxy<PageParseErrorService>;
  bblRaceName: MockProxy<BblRaceNameService>;
}

/**
 * Builds the service under test through a TestingModule with every
 * collaborator mocked except the pure ImportResultService and
 * NameExternalIdService, which run for real (`result` is observed through a
 * call-through spy). PageParseErrorService.build returns a canned value (see
 * the constant above); tests assert what this service passes to it.
 */
export async function makeService(
  reader: BblSourceReader,
): Promise<{ service: BblPositionsImportService; mocks: Mocks }> {
  const positionParser = mock<PositionPageParser>();
  positionParser.extractPosition.mockImplementation((p) =>
    p.params.position === undefined
      ? undefined
      : (JSON.parse(p.params.position) as BblPosition),
  );

  const playerParser = mock<PlayerPageParser>();
  playerParser.extractPlayer.mockImplementation((p) =>
    p.params.player === undefined
      ? undefined
      : (JSON.parse(p.params.player) as BblPlayer),
  );

  const positionsImport = mock<PositionsImportService>();

  const bootstrap = mock<ExternalSystemBootstrapService>();
  bootstrap.bootstrap.mockResolvedValue({ ok: true, ids: [1, 2] });

  const pageParseError = mock<PageParseErrorService>();
  pageParseError.build.mockReturnValue(CANNED_PAGE_PARSE_ERROR);

  const bblRaceName = mock<BblRaceNameService>();
  // Canned pass-through: these tests assert which race name the service under
  // test hands to the canonicalizer and embeds in the position external id,
  // not what the canonicalizer computes -- that is BblRaceNameService's own
  // spec's job.
  bblRaceName.canonical.mockImplementation((name) => name);

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblPositionsImportService,
      { provide: BblSourceReader, useValue: reader },
      { provide: PositionPageParser, useValue: positionParser },
      { provide: PlayerPageParser, useValue: playerParser },
      { provide: PositionsImportService, useValue: positionsImport },
      { provide: ExternalSystemBootstrapService, useValue: bootstrap },
      // Pure and constructor-free (CLAUDE.md carve-out): these run for real.
      NameExternalIdService,
      ImportResultService,
      { provide: PageParseErrorService, useValue: pageParseError },
      { provide: BblRaceNameService, useValue: bblRaceName },
    ],
  }).compile();

  const resultSpy = vi.spyOn(moduleRef.get(ImportResultService), 'result');

  return {
    service: moduleRef.get(BblPositionsImportService),
    mocks: {
      positionParser,
      playerParser,
      positionsImport,
      bootstrap,
      resultSpy,
      pageParseError,
      bblRaceName,
    },
  };
}

export const CHARACTERISTICS = {
  move: 6,
  strength: 3,
  agility: 3,
  passing: null,
  armour: 8,
};

/**
 * An arbitrary player characteristics line. This service never reads
 * `BblPlayer.characteristics` — it only exists because the field is
 * required — so its exact values are irrelevant; shared here rather than
 * repeated at every `plPage(...)` fixture in these specs.
 */
export const ANY_PLAYER_CHARACTERISTICS: BblPlayer['characteristics'] = {
  move: 5,
  strength: 3,
  agility: 3,
  passing: 4,
  armour: 8,
};

/**
 * An arbitrary all-clean lasting-injuries value. This service never reads
 * `BblPlayer.lastingInjuries` — it only exists because the field is
 * required — so its exact values are irrelevant; shared here rather than
 * repeated at every `plPage(...)` fixture in these specs.
 */
export const ANY_LASTING_INJURIES: BblPlayer['lastingInjuries'] = {
  missNextGame: false,
  nigglingInjuryCount: 0,
  moveReductionCount: 0,
  strengthReductionCount: 0,
  agilityReductionCount: 0,
  passingReductionCount: 0,
  armourReductionCount: 0,
};

export const racesByBblId = new Map<string, { id: number; name: string }>([
  ['48', { id: 480, name: 'College of Shadow' }],
  ['7', { id: 70, name: 'Goblin Team' }],
  ['14', { id: 140, name: 'Norse Team' }],
]);

export const teamRaceIdsByCode = new Map<string, number>([
  ['knu', 140],
  ['col', 480],
]);

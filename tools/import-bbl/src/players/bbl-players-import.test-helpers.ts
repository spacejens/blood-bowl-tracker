import type {
  Era,
  RulesSet,
  TeamEra,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import type { CharacteristicFormat } from '@blood-bowl-tracker/domain-enums';
import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  ExternalSystemBootstrapService,
  ImportResultService,
  JourneymanRuleService,
  PlayersImportService,
  ReferenceLookupService,
  ResolvedReferencesService,
  TeamsImportService,
} from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { type EraConfig, EraConfigService } from '../eras/era-config.service';
import { CharacteristicNotationConversionService } from '../shared/characteristic-notation-conversion.service';
import { era } from '../shared/curated-era.test-helpers';
import { mockReferenceLookup } from '../shared/reference-lookup-mock.test-helpers';
import { UpsertFieldNarrowingService } from '../shared/upsert-field-narrowing.service';
import type { BblPage } from '../source/bbl-page.types';
import { BblSourceReader } from '../source/bbl-source-reader';
import { PageParseErrorService } from '../source/page-parse-error.service';
import { BblJourneymanAdvancementsService } from './bbl-journeyman-advancements.service';
import { BblPlayersImportService } from './bbl-players-import.service';
import type { BblPlayer } from './player-page-parser';
import { PlayerPageParser } from './player-page-parser';

/**
 * The canned ImportResult the mocked ImportResultService.result returns.
 * ImportResultService's own `success: errors.length === 0` derivation is
 * covered by packages/import-shared/src/import-result.service.spec.ts; this spec
 * asserts what the service under test *passes to* result() (via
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

/**
 * The canned ImportError the mocked PageParseErrorService.build returns,
 * backing the mock's default return value for any spec using this harness
 * that exercises BblPlayersImportService's `pageParseError.build` call path —
 * build()'s own message-template algorithm is covered separately by
 * ../source/page-parse-error.service.spec.ts.
 */
export const CANNED_PAGE_PARSE_ERROR: ImportError = {
  item: { page: 'canned' },
  message: 'canned page parse error',
};

export function plPage(player: BblPlayer | null, pid = '388'): BblPage {
  return {
    type: 'pl',
    params: { player: JSON.stringify(player), pid },
    load: () => {
      throw new Error('load() should not be called in this test');
    },
  };
}

/** The numeric id the mocked bootstrap assigns to the BBL external system. */
export const BBL_SYSTEM_ID = 1;

export const team: UpsertTeam = {
  name: 'Knights',
  raceId: 70, // DB race id
  coachId: 9,
  eras: [],
  externalIds: [],
};
const teamsByCode = new Map<string, UpsertTeam>([['knu', team]]);
const racesByBblId = new Map<string, { id: number; name: string }>([
  ['7', { id: 70, name: 'Goblin Team' }],
]);

/** The default era name -> DB id resolution the mocked lookup answers with. */
export const eraIdsByName = new Map<string, number>([['LRB', 500]]);

/**
 * The default position `typId-raceBblId` -> DB id resolution the mocked
 * lookup answers with. goodPlayer's typId is '33'; its team (Knights, DB
 * race id 70) maps to BBL race id '7' via racesByBblId, so '33-7' is the
 * composite external id.
 */
const positionIdsByExternalId = new Map<string, number>([['33-7', 200]]);

export const defaultEras: EraConfig[] = [
  {
    identity: { name: 'LRB' },
    dates: { autoAssignByDate: true },
    players: {
      firstPlayerId: 1,
      lastPlayerId: 9999,
      autoAssignByPlayerId: true,
    },
  },
];

export interface Mocks {
  parser: MockProxy<PlayerPageParser>;
  playersImport: MockProxy<PlayersImportService>;
  teamsImport: MockProxy<TeamsImportService>;
  eraConfig: MockProxy<EraConfigService>;
  bootstrap: MockProxy<ExternalSystemBootstrapService>;
  importResults: MockProxy<ImportResultService>;
  pageParseError: MockProxy<PageParseErrorService>;
  upsertFieldNarrowing: MockProxy<UpsertFieldNarrowingService>;
  lookup: MockProxy<ReferenceLookupService>;
}

/**
 * The full upsert result record (TeamsImportService.upsert resolves
 * the API's Team + created shape). The subject under test only reads `.eras`,
 * so the other fields are unremarkable defaults.
 */
export function makeTeamRecord(eras: TeamEra[]) {
  return {
    id: 1,
    name: 'Team',
    raceId: 70,
    coachId: 9,
    eras,
    createdAt: new Date('2026-01-01'),
    created: true,
  };
}

/**
 * Builds the service under test through a TestingModule with every
 * collaborator mocked. ImportResultService.result and
 * PageParseErrorService.build return canned values (see the constants above);
 * tests assert what this service passes to them, not what they compute.
 * `eras` seeds the EraConfigService mock since every test needs its own era
 * set. `idsByName` seeds the mocked lookup's era resolution (defaulting to
 * `eraIdsByName`); a test wanting different resolution results passes its own
 * map. Position resolution always defaults to `positionIdsByExternalId`; no
 * spec using this harness needs a different one.
 */
export async function makeService(
  reader: BblSourceReader,
  eras: EraConfig[] = defaultEras,
  idsByName: Map<string, number> = eraIdsByName,
): Promise<{ service: BblPlayersImportService; mocks: Mocks }> {
  const parser = mock<PlayerPageParser>();
  parser.extractPlayer.mockImplementation(
    (p) => JSON.parse(p.params.player) as BblPlayer | null,
  );

  const playersImport = mock<PlayersImportService>();
  playersImport.upsertPlayerResult.mockResolvedValue({
    id: 900,
    created: true,
  });

  const teamsImport = mock<TeamsImportService>();
  teamsImport.upsert.mockResolvedValue(
    makeTeamRecord([{ id: 5000, eraId: 500 }]),
  );

  const eraConfig = mock<EraConfigService>();
  eraConfig.getEras.mockReturnValue(eras);

  const bootstrap = mock<ExternalSystemBootstrapService>();
  bootstrap.bootstrap.mockResolvedValue({ ok: true, ids: [BBL_SYSTEM_ID] });

  const importResults = mock<ImportResultService>();
  // `error` is a pure identity field copy with no branching or formatting, so
  // there is no algorithm here that can drift out of sync with the real
  // ImportResultService — exempt from the canned-response rule.
  importResults.error.mockImplementation((args) => ({
    item: args.item,
    message: args.message,
  }));
  importResults.result.mockReturnValue(CANNED_RESULT);

  const pageParseError = mock<PageParseErrorService>();
  pageParseError.build.mockReturnValue(CANNED_PAGE_PARSE_ERROR);

  const upsertFieldNarrowing = mock<UpsertFieldNarrowingService>();
  // Every team fixture in this spec has a defined raceId, so the mock simply
  // passes it through rather than re-deriving the throw-if-undefined
  // invariant, which is covered by the real service's own spec.
  upsertFieldNarrowing.resolveDefiniteRaceId.mockImplementation(
    (t) => t.raceId as number,
  );

  const lookup = mock<ReferenceLookupService>();
  mockReferenceLookup(lookup, {
    era: idsByName,
    position: positionIdsByExternalId,
  });

  const moduleRef = await Test.createTestingModule({
    providers: [
      BblPlayersImportService,
      CharacteristicNotationConversionService,
      BblJourneymanAdvancementsService,
      JourneymanRuleService,
      ResolvedReferencesService,
      { provide: BblSourceReader, useValue: reader },
      { provide: PlayerPageParser, useValue: parser },
      { provide: PlayersImportService, useValue: playersImport },
      { provide: TeamsImportService, useValue: teamsImport },
      { provide: EraConfigService, useValue: eraConfig },
      { provide: ExternalSystemBootstrapService, useValue: bootstrap },
      { provide: ImportResultService, useValue: importResults },
      { provide: PageParseErrorService, useValue: pageParseError },
      {
        provide: UpsertFieldNarrowingService,
        useValue: upsertFieldNarrowing,
      },
      { provide: ReferenceLookupService, useValue: lookup },
    ],
  }).compile();

  return {
    service: moduleRef.get(BblPlayersImportService),
    mocks: {
      parser,
      playersImport,
      teamsImport,
      eraConfig,
      bootstrap,
      importResults,
      pageParseError,
      upsertFieldNarrowing,
      lookup,
    },
  };
}

export const goodPlayer: BblPlayer = {
  pid: '42',
  name: 'Griff Oberwald',
  typId: '33',
  teamCode: 'knu',
  sppTotal: null,
  reportedUnspentSpp: null,
  characteristics: {
    move: 5,
    strength: 3,
    agility: 3,
    passing: 4,
    armour: 8,
  },
  lastingInjuries: {
    missNextGame: false,
    nigglingInjuryCount: 0,
    moveReductionCount: 0,
    strengthReductionCount: 0,
    agilityReductionCount: 0,
    passingReductionCount: 0,
    armourReductionCount: 0,
  },
  skills: [],
  characteristicIncreases: [],
  status: 'active',
};

/**
 * A RulesSet as the rules-sets import step hands it over. Only `id`,
 * `passingFormat`, `agilityFormat` and `armourFormat` matter to
 * BblPlayersImportService; the rest are unremarkable defaults so the fixture
 * satisfies the contract type. Takes a single options object because
 * `local/max-function-params` caps parameters at 3.
 */
export function makeRulesSet({
  name,
  passingFormat,
  id = 800,
  agilityFormat = 'plus',
  armourFormat = 'plus',
}: {
  name: string;
  passingFormat: CharacteristicFormat;
  id?: number;
  agilityFormat?: CharacteristicFormat;
  armourFormat?: CharacteristicFormat;
}): RulesSet {
  return {
    id,
    name,
    moveFormat: 'bare',
    strengthFormat: 'bare',
    agilityFormat,
    passingFormat,
    armourFormat,
    lastingInjuriesNeverHeal: false,
    createdAt: new Date('2026-01-01'),
  };
}

/**
 * The default rules-set resolution. `defaultEras`' only era ("LRB") lists
 * exactly one rules set, also named "LRB", and it has Passing — so by default
 * a player's parsed Passing value is sent through unchanged. Its Agility and
 * Armour are declared in BB2020 notation, so they are sent through unchanged
 * too.
 */
const rulesSetsByName = new Map<string, RulesSet>([
  ['LRB', makeRulesSet({ name: 'LRB', passingFormat: 'plus' })],
]);

/**
 * The curated eras the eras step hands over, keyed by configured name, each
 * listing the single rules set "LRB". Covers every era name these specs
 * configure, so by default each era validates against "LRB"; a test about
 * the era's rules sets passes its own map.
 */
export function erasByNameOf(
  names: string[],
  rulesSetNames: string[] = ['LRB'],
): Map<string, Era> {
  return new Map(names.map((name) => [name, era({ name, rulesSetNames })]));
}

const erasByName = erasByNameOf([
  'LRB',
  'Second',
  'Regular',
  'Stunty',
  'GBBL 1',
  'Pid Era',
  'Team Era',
  'Main',
  'Side',
  'Disabled',
  'Enabled',
  'Pinned',
]);

/**
 * The default `importPlayers` options every test in this package's player
 * specs passes. Collected here so a new required option is added once, not
 * at every call site; a test needing a variant spreads and overrides it
 * (e.g. `{ ...importOptions, teamsByCode: localTeamsByCode }`).
 */
export const importOptions = {
  teamsByCode,
  racesByBblId,
  rulesSetsByName,
  erasByName,
};

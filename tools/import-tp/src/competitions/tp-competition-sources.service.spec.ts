import type { ImportError } from '@blood-bowl-tracker/import';
import {
  ExternalSystemBootstrapService,
  ImportResultService,
  ReferenceLookupService,
  ResolvedReferencesService,
  TP_EXTERNAL_SYSTEM,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/import';
import type { TpMatch, TpTournament } from '@blood-bowl-tracker/parse-tp';
import {
  MatchParserService,
  TournamentParserService,
} from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';

import type { EraDataConfig } from '../eras/era-data-config.service';
import { EraDataConfigService } from '../eras/era-data-config.service';
import {
  LOOKUP_TRANSPORT_ERROR,
  mockEraDataConfigService,
  mockReferenceLookupService,
  mockTransportFailedLookup,
} from '../import-package.test-helpers';
import type {
  TpSourceFile,
  TpUnreadableSourceFile,
} from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';
import { UnreadableFileErrorService } from '../source/unreadable-file-error.service';
import { TpCompetitionSourcesService } from './tp-competition-sources.service';

const TP_SYSTEM_ID = 1;
const ERA = 'Fourth era';

type ResultSpy = MockInstance<ImportResultService['result']>;

const TOURNAMENT: TpTournament = {
  id: 18442,
  name: 'Säsong 30',
  ruleSet: 25,
  phases: [],
  categoryIds: [22308],
};

function tpMatch(id: string): TpMatch {
  return {
    id,
    playedDate: new Date('2026-01-10'),
    name: `Match ${id}`,
    homeTeamTpId: '1',
    awayTeamTpId: '2',
    matchEvents: [],
    homeRosterPlayers: [],
    awayRosterPlayers: [],
    phaseOrder: 1,
    round: 1,
    winner: 'home',
  };
}

/**
 * A tournament file whose content is already the parsed tournament: the
 * mocked parser hands its content straight back. Parsing itself is covered
 * by packages/parse-tp's own specs.
 */
function tournamentFile(
  competition: string,
  tournament: TpTournament = TOURNAMENT,
  filename = `tournament_${competition}.json`,
): TpSourceFile {
  return {
    era: ERA,
    competition,
    folder: `fourth-era/${competition}`,
    type: 'tournament',
    filename,
    content: tournament,
  };
}

function matchFile(competition: string, match: TpMatch): TpSourceFile {
  return {
    era: ERA,
    competition,
    folder: `fourth-era/${competition}`,
    type: 'match',
    filename: `match_${match.id}.json`,
    content: match,
  };
}

/** A file of the sasong-30 directory that is not valid JSON. */
function unreadableFile(
  type: TpUnreadableSourceFile['type'],
  filename: string,
): TpUnreadableSourceFile {
  return {
    era: ERA,
    competition: 'sasong-30',
    folder: 'fourth-era/sasong-30',
    type,
    filename,
    error: new Error('Unexpected end of JSON input'),
  };
}

interface MakeServiceOptions {
  files: TpSourceFile[];
  /** Files the reader reports as unreadable, before the readable ones. */
  unreadable?: TpUnreadableSourceFile[];
  /** Thrown by the directory walk once every file has been yielded. */
  scanError?: Error;
  bootstrapOk?: boolean;
  eraIdsByName?: Map<string, number>;
  getEras?: () => EraDataConfig[];
}

async function makeService({
  files,
  unreadable = [],
  scanError,
  bootstrapOk = true,
  eraIdsByName = new Map([[ERA, 600]]),
  getEras,
}: MakeServiceOptions) {
  const sourceReader = mock<TpSourceReader>();
  sourceReader.files.mockImplementation(async function* (onUnreadable) {
    await Promise.resolve();
    for (const file of unreadable) {
      onUnreadable?.(file);
    }
    yield* files;
    if (scanError !== undefined) {
      throw scanError;
    }
  });
  const baseSlugs = new Map([
    ['tournament_sasong-30.json', 'sasong-30'],
    ['tournament_sasong-30-copy.json', 'sasong-30-copy'],
    ['tournament_sasong-30-old.json', 'sasong-30-old'],
    ['tournament_chaos-cup.json', 'chaos-cup'],
  ]);
  sourceReader.baseTournamentSlug.mockImplementation((filename) =>
    baseSlugs.get(filename),
  );
  const tournamentParser = mock<TournamentParserService>();
  tournamentParser.parse.mockImplementation(
    (content) => content as TpTournament,
  );
  const matchParser = mock<MatchParserService>();
  matchParser.parse.mockImplementation((content) => content as TpMatch);
  const externalSystemBootstrap = mock<ExternalSystemBootstrapService>();
  externalSystemBootstrap.bootstrap.mockResolvedValue(
    bootstrapOk
      ? { ok: true, ids: [TP_SYSTEM_ID] }
      : {
          ok: false,
          error: {
            item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME] },
            message: 'db down',
          },
        },
  );
  const eraDataConfig = mockEraDataConfigService([ERA]);
  if (getEras !== undefined) {
    eraDataConfig.getEras.mockImplementation(getEras);
  }
  const lookup = mockReferenceLookupService(eraIdsByName, TP_SYSTEM_ID);
  const moduleRef = await Test.createTestingModule({
    providers: [
      TpCompetitionSourcesService,
      { provide: TpSourceReader, useValue: sourceReader },
      { provide: TournamentParserService, useValue: tournamentParser },
      { provide: MatchParserService, useValue: matchParser },
      {
        provide: ExternalSystemBootstrapService,
        useValue: externalSystemBootstrap,
      },
      // A pure chain (CLAUDE.md carve-out): these run for real.
      ImportResultService,
      UnreadableFileErrorService,
      { provide: EraDataConfigService, useValue: eraDataConfig },
      { provide: ReferenceLookupService, useValue: lookup },
      ResolvedReferencesService,
    ],
  }).compile();
  return {
    service: moduleRef.get(TpCompetitionSourcesService),
    resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
    tournamentParser,
    matchParser,
    lookup,
    externalSystemBootstrap,
  };
}

/** The errors handed to ImportResultService.result; the collector imports nothing. */
function errorsOf(resultSpy: ResultSpy): ImportError[] {
  const args = defined(resultSpy.mock.calls[0]?.[0]);
  expect(args.imported).toBe(0);
  return args.errors;
}

describe('TpCompetitionSourcesService', () => {
  it('collects a competition directory with its tournament, era and parsed matches', async () => {
    const { service, resultSpy } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
        matchFile('sasong-30', tpMatch('2')),
      ],
    });

    const collected = await service.collect();

    expect(collected.tpSystemId).toBe(TP_SYSTEM_ID);
    expect(collected.competitionsByTpId).toEqual(
      new Map([
        [
          18442,
          {
            tournament: TOURNAMENT,
            era: ERA,
            competition: 'sasong-30',
            slug: 'sasong-30',
            eraId: 600,
          },
        ],
      ]),
    );
    expect(collected.matchesByCompetitionTpId).toEqual(
      new Map([[18442, [tpMatch('1'), tpMatch('2')]]]),
    );
    expect(collected.incompleteCompetitionTpIds).toEqual(new Set());
    expect(collected.result).toBe(defined(resultSpy.mock.results[0]).value);
    expect(errorsOf(resultSpy)).toEqual([]);
  });

  it('resolves every configured era in one batched call', async () => {
    const { service, lookup } = await makeService({ files: [] });

    await service.collect();

    expect(lookup.lookupMap).toHaveBeenCalledTimes(1);
    expect(lookup.lookupMap).toHaveBeenCalledWith('era', [
      { externalSystemId: TP_SYSTEM_ID, externalId: ERA },
    ]);
  });

  it('bootstraps exactly the TP external system', async () => {
    const { service, externalSystemBootstrap } = await makeService({
      files: [],
    });

    await service.collect();

    expect(externalSystemBootstrap.bootstrap).toHaveBeenCalledWith([
      TP_EXTERNAL_SYSTEM,
    ]);
  });

  it('keeps two directories with different tournaments as separate competitions', async () => {
    const otherTournament: TpTournament = { ...TOURNAMENT, id: 99 };
    const { service } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
        tournamentFile('chaos-cup', otherTournament),
        matchFile('chaos-cup', tpMatch('2')),
      ],
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.keys().toArray()).toEqual([18442, 99]);
    expect(collected.matchesByCompetitionTpId).toEqual(
      new Map([
        [18442, [tpMatch('1')]],
        [99, [tpMatch('2')]],
      ]),
    );
  });

  it('takes the tournament from the base file, not from a variant file after it', async () => {
    const { service } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        tournamentFile(
          'sasong-30',
          { ...TOURNAMENT, id: 99 },
          'tournament_sasong-30_news.json',
        ),
        matchFile('sasong-30', tpMatch('1')),
      ],
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.keys().toArray()).toEqual([18442]);
  });

  it('treats a match file as a match even when its filename looks like a base tournament file', async () => {
    const { service } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        {
          ...matchFile('sasong-30', tpMatch('1')),
          filename: 'tournament_sasong-30.json',
        },
      ],
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.get(18442)?.tournament).toEqual(
      TOURNAMENT,
    );
    expect(collected.matchesByCompetitionTpId.get(18442)).toEqual([
      tpMatch('1'),
    ]);
  });

  it('does not parse a file that is neither a base tournament nor a match as a match', async () => {
    const { service, matchParser } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        {
          era: ERA,
          competition: 'sasong-30',
          folder: 'fourth-era/sasong-30',
          type: 'awards',
          filename: 'awards_sasong-30_awards.json',
          content: {},
        },
        matchFile('sasong-30', tpMatch('1')),
      ],
    });

    await service.collect();

    expect(matchParser.parse).toHaveBeenCalledTimes(1);
  });

  it('ignores a non-base tournament variant file', async () => {
    const { service, tournamentParser } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        tournamentFile(
          'sasong-30',
          TOURNAMENT,
          'tournament_sasong-30_news.json',
        ),
        matchFile('sasong-30', tpMatch('1')),
      ],
    });

    await service.collect();

    expect(tournamentParser.parse).toHaveBeenCalledTimes(1);
  });

  describe('when several directories carry the same tournament', () => {
    it('skips the competition with one error naming both, and still collects the others', async () => {
      const otherTournament: TpTournament = { ...TOURNAMENT, id: 99 };
      const { service, resultSpy } = await makeService({
        files: [
          tournamentFile('sasong-30'),
          matchFile('sasong-30', tpMatch('1')),
          tournamentFile('sasong-30-copy'),
          matchFile('sasong-30-copy', tpMatch('2')),
          tournamentFile('chaos-cup', otherTournament),
          matchFile('chaos-cup', tpMatch('3')),
        ],
      });

      const collected = await service.collect();

      expect(collected.competitionsByTpId.keys().toArray()).toEqual([99]);
      expect(collected.matchesByCompetitionTpId).toEqual(
        new Map([[99, [tpMatch('3')]]]),
      );
      expect(collected.skippedMatches).toEqual([tpMatch('1'), tpMatch('2')]);
      expect(errorsOf(resultSpy)).toEqual([
        {
          item: TOURNAMENT,
          message:
            'Skipping competition "Säsong 30" (TP id 18442): more than one folder holds it: "fourth-era/sasong-30", "fourth-era/sasong-30-copy". Correct the data so only one folder holds the competition.',
        },
      ]);
    });

    it('skips the competition when the directories are under different eras', async () => {
      const { service, resultSpy } = await makeService({
        files: [
          {
            ...tournamentFile('sasong-30'),
            era: 'Third era',
            folder: 'third-era/sasong-30',
          },
          {
            ...matchFile('sasong-30', tpMatch('1')),
            era: 'Third era',
            folder: 'third-era/sasong-30',
          },
          tournamentFile('sasong-30'),
          matchFile('sasong-30', tpMatch('2')),
        ],
        eraIdsByName: new Map([
          ['Third era', 500],
          [ERA, 600],
        ]),
      });

      const collected = await service.collect();

      expect(collected.competitionsByTpId.size).toBe(0);
      expect(collected.matchesByCompetitionTpId.size).toBe(0);
      expect(errorsOf(resultSpy)).toEqual([
        {
          item: TOURNAMENT,
          message:
            'Skipping competition "Säsong 30" (TP id 18442): more than one folder holds it: "third-era/sasong-30", "fourth-era/sasong-30". Correct the data so only one folder holds the competition.',
        },
      ]);
    });

    it('names all of three directories in one error', async () => {
      const { service, resultSpy } = await makeService({
        files: [
          tournamentFile('sasong-30'),
          matchFile('sasong-30', tpMatch('1')),
          tournamentFile('sasong-30-copy'),
          matchFile('sasong-30-copy', tpMatch('2')),
          tournamentFile('sasong-30-old'),
          matchFile('sasong-30-old', tpMatch('3')),
        ],
      });

      const collected = await service.collect();

      expect(collected.competitionsByTpId.size).toBe(0);
      expect(collected.matchesByCompetitionTpId.size).toBe(0);
      expect(errorsOf(resultSpy)).toEqual([
        {
          item: TOURNAMENT,
          message:
            'Skipping competition "Säsong 30" (TP id 18442): more than one folder holds it: "fourth-era/sasong-30", "fourth-era/sasong-30-copy", "fourth-era/sasong-30-old". Correct the data so only one folder holds the competition.',
        },
      ]);
    });

    it('counts a directory with no dated matches, and still reports that too', async () => {
      const { service, resultSpy } = await makeService({
        files: [
          tournamentFile('sasong-30'),
          matchFile('sasong-30', tpMatch('1')),
          tournamentFile('sasong-30-copy'),
        ],
      });

      const collected = await service.collect();

      expect(collected.competitionsByTpId.size).toBe(0);
      expect(collected.matchesByCompetitionTpId.size).toBe(0);
      expect(errorsOf(resultSpy)).toEqual([
        {
          item: TOURNAMENT,
          message:
            'Skipping competition "Säsong 30" in "fourth-era/sasong-30-copy": no dated matches found.',
        },
        {
          item: TOURNAMENT,
          message:
            'Skipping competition "Säsong 30" (TP id 18442): more than one folder holds it: "fourth-era/sasong-30", "fourth-era/sasong-30-copy". Correct the data so only one folder holds the competition.',
        },
      ]);
    });
  });

  it('skips a directory with no base tournament file', async () => {
    const { service, resultSpy } = await makeService({
      files: [matchFile('sasong-30', tpMatch('1'))],
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.size).toBe(0);
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: { era: ERA, competition: 'sasong-30' },
        message:
          'Skipping competition in "fourth-era/sasong-30": no base tournament file (tournament_<slug>.json) was found.',
      },
    ]);
  });

  it('skips a directory whose tournament file does not parse', async () => {
    const { service, resultSpy, tournamentParser } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
      ],
    });
    tournamentParser.parse.mockImplementation(() => {
      throw new Error('Invalid TP tournament JSON: id');
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.size).toBe(0);
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: { era: ERA, competition: 'sasong-30' },
        message:
          'Skipping competition in "fourth-era/sasong-30": Invalid TP tournament JSON: id',
      },
    ]);
  });

  it('skips a directory with no dated matches', async () => {
    const { service, resultSpy } = await makeService({
      files: [tournamentFile('sasong-30')],
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.size).toBe(0);
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: TOURNAMENT,
        message:
          'Skipping competition "Säsong 30" in "fourth-era/sasong-30": no dated matches found.',
      },
    ]);
  });

  it('skips a directory whose era has no known database id', async () => {
    const { service, resultSpy } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
      ],
      eraIdsByName: new Map(),
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.size).toBe(0);
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: TOURNAMENT,
        message:
          'Skipping competition "Säsong 30" in "fourth-era/sasong-30": its era "Fourth era" has no known database id — the era may not be imported yet.',
      },
    ]);
  });

  it('records the era lookup transport failure and tags the skip transport', async () => {
    const { service, resultSpy, lookup } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
      ],
    });
    mockTransportFailedLookup(lookup, ['era']);

    const collected = await service.collect();

    expect(collected.competitionsByTpId.size).toBe(0);
    expect(errorsOf(resultSpy)).toEqual([
      LOOKUP_TRANSPORT_ERROR,
      {
        item: TOURNAMENT,
        message:
          'Skipping competition "Säsong 30" in "fourth-era/sasong-30": its era "Fourth era" has no known database id — the era may not be imported yet.',
        kind: 'transport',
      },
    ]);
  });

  it('records an unparsable match file but still collects the good ones', async () => {
    const { service, resultSpy, matchParser } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
        matchFile('sasong-30', tpMatch('2')),
      ],
    });
    matchParser.parse
      .mockImplementationOnce(() => {
        throw new Error('bad match');
      })
      .mockImplementation((content) => content as TpMatch);

    const collected = await service.collect();

    expect(collected.matchesByCompetitionTpId.get(18442)).toEqual([
      tpMatch('2'),
    ]);
    expect(collected.incompleteCompetitionTpIds).toEqual(new Set([18442]));
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: { era: ERA, competition: 'sasong-30', filename: 'match_1.json' },
        message:
          'Could not parse match file "match_1.json" in "fourth-era/sasong-30": bad match',
      },
    ]);
  });

  it('records one error and collects nothing when the TP system cannot be set up', async () => {
    const { service, resultSpy } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
      ],
      bootstrapOk: false,
    });

    const collected = await service.collect();

    expect(collected.tpSystemId).toBeUndefined();
    expect(collected.competitionsByTpId.size).toBe(0);
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME] },
        message: 'db down',
      },
    ]);
  });

  it('records one error and collects nothing when the era config cannot be read', async () => {
    const { service, resultSpy } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
      ],
      getEras: () => {
        throw new Error('league.eras is missing');
      },
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.size).toBe(0);
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME] },
        message: 'league.eras is missing',
      },
    ]);
  });

  describe('with a file that is not valid JSON', () => {
    it('records a match file, marks its competition incomplete and still collects it', async () => {
      const { service, resultSpy } = await makeService({
        files: [
          matchFile('sasong-30', tpMatch('1')),
          tournamentFile('sasong-30'),
        ],
        unreadable: [unreadableFile('match', 'match_9.json')],
      });

      const collected = await service.collect();

      expect(collected.matchesByCompetitionTpId.get(18442)).toEqual([
        tpMatch('1'),
      ]);
      expect(collected.incompleteCompetitionTpIds).toEqual(new Set([18442]));
      expect(errorsOf(resultSpy)).toEqual([
        {
          item: {
            era: ERA,
            competition: 'sasong-30',
            filename: 'match_9.json',
          },
          message:
            'Could not parse match file "match_9.json" in "fourth-era/sasong-30": Unexpected end of JSON input',
        },
      ]);
    });

    it('records a base tournament file once, without also calling it missing', async () => {
      const { service, resultSpy } = await makeService({
        files: [matchFile('sasong-30', tpMatch('1'))],
        unreadable: [unreadableFile('tournament', 'tournament_sasong-30.json')],
      });

      const collected = await service.collect();

      expect(collected.competitionsByTpId.size).toBe(0);
      expect(errorsOf(resultSpy)).toEqual([
        {
          item: {
            era: ERA,
            competition: 'sasong-30',
            filename: 'tournament_sasong-30.json',
          },
          message:
            'Could not parse tournament file "tournament_sasong-30.json" in "fourth-era/sasong-30": Unexpected end of JSON input',
        },
      ]);
    });

    it.each([
      ['tournament', 'tournament_sasong-30_news.json', 'tournament file'],
      ['other', 'standings.json', 'unrecognised file'],
    ] as const)(
      'records a %s file that is not imported (%s) and imports the competition as usual',
      async (type, filename, label) => {
        const { service, resultSpy } = await makeService({
          files: [
            matchFile('sasong-30', tpMatch('1')),
            tournamentFile('sasong-30'),
          ],
          unreadable: [unreadableFile(type, filename)],
        });

        const collected = await service.collect();

        expect(collected.competitionsByTpId.has(18442)).toBe(true);
        expect(collected.incompleteCompetitionTpIds).toEqual(new Set());
        expect(errorsOf(resultSpy).map((error) => error.message)).toEqual([
          `Could not parse ${label} "${filename}" in "fourth-era/sasong-30": Unexpected end of JSON input`,
        ]);
      },
    );

    it.each([
      ['awards', 'awards_sasong-30_awards.json'],
      ['inscriptions', 'inscriptions_sasong-30_inscriptions.json'],
      ['rosters', 'rosters_1.json'],
    ] as const)(
      'leaves a %s file to the scan that imports it',
      async (type, filename) => {
        const { service, resultSpy } = await makeService({
          files: [
            matchFile('sasong-30', tpMatch('1')),
            tournamentFile('sasong-30'),
          ],
          unreadable: [unreadableFile(type, filename)],
        });

        const collected = await service.collect();

        expect(collected.competitionsByTpId.has(18442)).toBe(true);
        expect(errorsOf(resultSpy)).toEqual([]);
      },
    );

    it('still reports a directory whose only file is unreadable as having no tournament', async () => {
      const { service, resultSpy } = await makeService({
        files: [],
        unreadable: [unreadableFile('match', 'match_9.json')],
      });

      await service.collect();

      expect(errorsOf(resultSpy).map((error) => error.message)).toEqual([
        'Could not parse match file "match_9.json" in "fourth-era/sasong-30": Unexpected end of JSON input',
        'Skipping competition in "fourth-era/sasong-30": no base tournament file (tournament_<slug>.json) was found.',
      ]);
    });
  });

  it('keeps the directories collected before a scan failure, recording it', async () => {
    const { service, resultSpy } = await makeService({
      files: [
        tournamentFile('sasong-30'),
        matchFile('sasong-30', tpMatch('1')),
      ],
      scanError: new Error('missing era directory'),
    });

    const collected = await service.collect();

    expect(collected.competitionsByTpId.has(18442)).toBe(true);
    expect(errorsOf(resultSpy)).toEqual([
      {
        item: { scan: 'competition files' },
        message:
          'Could not complete the competition file scan: missing era directory',
      },
    ]);
  });
});

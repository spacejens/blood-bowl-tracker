import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type {
  TpHiredStarPlayer,
  TpMatchImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  ImportRunnerService,
  TpPlayoffShapeService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import';
import type { TpMatch } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import type { TpSourceFile } from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';
import { TpMatchFilesImportService } from './tp-match-files-import.service';

function parsed(id: string, overrides: Partial<TpMatch> = {}): TpMatch {
  return {
    id,
    playedDate: new Date('2026-06-13'),
    name: 'Matchday 1',
    homeTeamTpId: `${id}-home`,
    awayTeamTpId: `${id}-away`,
    matchEvents: [],
    homeRosterPlayers: [],
    awayRosterPlayers: [],
    phaseOrder: 1,
    round: 1,
    winner: 'home',
    ...overrides,
  };
}

function matchFile(
  id: string | number,
  competition = 'sasong-30',
): TpSourceFile {
  return {
    era: 'Fourth era',
    competition,
    folder: `fourth-era/${competition}`,
    type: 'match',
    filename: `match_${id}.json`,
    content: { matchId: id, raw: true },
  };
}

function filesFrom(files: TpSourceFile[]): AsyncIterable<TpSourceFile> {
  return (async function* () {
    await Promise.resolve();
    yield* files;
  })();
}

function outcome(
  eventsImported: number,
  hiredStarPlayers: TpHiredStarPlayer[] = [],
): TpMatchImportResult {
  return {
    match: { success: true, imported: 1, errors: [] },
    participation: { success: true, imported: 1, errors: [] },
    starPlayerHires: {
      success: true,
      imported: hiredStarPlayers.length,
      errors: [],
    },
    hiredStarPlayers,
    events: { success: true, imported: eventsImported, errors: [] },
    outcome: {
      success: false,
      imported: 0,
      errors: [{ item: 1, message: 'undecidable' }],
    },
  };
}

const OPTIONS = {
  competitionsByTpId: new Map([
    [
      18442,
      {
        era: 'Fourth era',
        competition: 'sasong-30',
        tournament: { playoffPlaces: 2 },
      },
    ],
  ]),
  competitionIdsByTpId: new Map([[18442, 12]]),
  matchesByCompetitionTpId: new Map([
    [18442, [parsed('1'), parsed('2', { phaseOrder: 2, winner: undefined })]],
  ]),
  incompleteCompetitionTpIds: new Set<number>(),
  legacyIdsByUuid: new Map<string, string>(),
};

describe('TpMatchFilesImportService', () => {
  let service: TpMatchFilesImportService;
  let client: DeepMockProxy<ApiClient>;
  let sourceReader: MockProxy<TpSourceReader>;
  let importRunner: MockProxy<ImportRunnerService>;
  let resultSpy: MockInstance<ImportResultService['result']>;
  let recorder: MockProxy<UpsertRecorderService>;

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    sourceReader = mock<TpSourceReader>();
    importRunner = mock<ImportRunnerService>();
    recorder = mock<UpsertRecorderService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchFilesImportService,
        // Pure and dependency-free: normalises a raw match id as the parser does.
        TpIdShapeService,
        // Pure and dependency-free: how many matches a whole bracket has.
        TpPlayoffShapeService,
        { provide: API_CLIENT, useValue: client },
        { provide: TpSourceReader, useValue: sourceReader },
        { provide: ImportRunnerService, useValue: importRunner },
        // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
        // and `result` run for real.
        ImportResultService,
        { provide: UpsertRecorderService, useValue: recorder },
      ],
    }).compile();
    service = moduleRef.get(TpMatchFilesImportService);
    resultSpy = vi.spyOn(moduleRef.get(ImportResultService), 'result');
  });

  it("sends each match file raw, with its competition's bracket, TP id and system name", async () => {
    sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(1)]));
    importRunner.recordUpsertResult.mockResolvedValue(outcome(3));

    await service.importMatchFiles(OPTIONS);

    expect(sourceReader.filesOfType).toHaveBeenCalledWith(
      'match',
      expect.any(Function),
    );
    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    expect(options.item).toEqual({ match: '1', competition: 18442 });
    expect(options.buildErrorMessage(new Error('boom'))).toBe(
      'Failed to import match 1: boom',
    );
    expect(options.buildErrorMessage('boom')).toBe(
      'Failed to import match 1: boom',
    );
    client.tpMatches.import.mockResolvedValue(outcome(3));
    await options.upsert();
    expect(client.tpMatches.import).toHaveBeenCalledWith({
      match: { matchId: 1, raw: true },
      bracket: [
        {
          id: '1',
          phaseOrder: 1,
          round: 1,
          homeTeamTpId: '1-home',
          awayTeamTpId: '1-away',
          winner: 'home',
        },
        {
          id: '2',
          phaseOrder: 2,
          round: 1,
          homeTeamTpId: '2-home',
          awayTeamTpId: '2-away',
          winner: undefined,
        },
      ],
      playoffPlaces: 2,
      stagesUncertain: false,
      competitionTpId: 18442,
    });
  });

  it.each([
    { playoffPlaces: 6, files: 6, uncertain: false },
    { playoffPlaces: 6, files: 5, uncertain: true },
    { playoffPlaces: 4, files: 4, uncertain: false },
    { playoffPlaces: 4, files: 3, uncertain: true },
    { playoffPlaces: 2, files: 1, uncertain: false },
    { playoffPlaces: 2, files: 0, uncertain: true },
    { playoffPlaces: 8, files: 1, uncertain: false },
    { playoffPlaces: undefined, files: 1, uncertain: false },
  ])(
    'with $playoffPlaces playoff places and $files playoff match files, sends stagesUncertain $uncertain',
    async ({ playoffPlaces, files, uncertain }) => {
      sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(1)]));
      importRunner.recordUpsertResult.mockResolvedValue(outcome(0));
      client.tpMatches.import.mockResolvedValue(outcome(0));

      await service.importMatchFiles({
        ...OPTIONS,
        competitionsByTpId: new Map([
          [
            18442,
            {
              era: 'Fourth era',
              competition: 'sasong-30',
              tournament: {
                ...(playoffPlaces !== undefined && { playoffPlaces }),
              },
            },
          ],
        ]),
        matchesByCompetitionTpId: new Map([
          [
            18442,
            [
              parsed('1'),
              ...Array.from({ length: files }, (_, index) =>
                parsed(`playoff-${index}`, { phaseOrder: 2 }),
              ),
            ],
          ],
        ]),
      });
      const options = defined(
        importRunner.recordUpsertResult.mock.calls[0]?.[0],
      );
      await options.upsert();

      expect(client.tpMatches.import.mock.calls[0]?.[0].stagesUncertain).toBe(
        uncertain,
      );
    },
  );

  it('counts a playoff match parsed twice once', async () => {
    sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(1)]));
    importRunner.recordUpsertResult.mockResolvedValue(outcome(0));
    client.tpMatches.import.mockResolvedValue(outcome(0));
    const semifinal = parsed('2', { phaseOrder: 2 });

    await service.importMatchFiles({
      ...OPTIONS,
      competitionsByTpId: new Map([
        [
          18442,
          {
            era: 'Fourth era',
            competition: 'sasong-30',
            tournament: { playoffPlaces: 4 },
          },
        ],
      ]),
      matchesByCompetitionTpId: new Map([
        [
          18442,
          [
            parsed('1'),
            semifinal,
            semifinal,
            parsed('3', { phaseOrder: 3 }),
            parsed('4', { phaseOrder: 3 }),
          ],
        ],
      ]),
    });
    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();

    expect(client.tpMatches.import.mock.calls[0]?.[0].stagesUncertain).toBe(
      true,
    );
  });

  it("sums every stage's imported count and errors across files, in stage order", async () => {
    sourceReader.filesOfType.mockReturnValue(
      filesFrom([matchFile(1), matchFile(2)]),
    );
    importRunner.recordUpsertResult
      .mockResolvedValueOnce(outcome(3))
      .mockResolvedValueOnce(outcome(4));

    await service.importMatchFiles(OPTIONS);

    expect(resultSpy.mock.calls.map(([args]) => args)).toEqual([
      { imported: 2, errors: [] },
      { imported: 2, errors: [] },
      { imported: 0, errors: [] },
      { imported: 7, errors: [] },
      {
        imported: 0,
        errors: [
          { item: 1, message: 'undecidable' },
          { item: 1, message: 'undecidable' },
        ],
      },
    ]);
  });

  it('imports numeric and UUID match files of one directory alike', async () => {
    const uuid = '400a295c-6de6-4f14-bea8-422dfd85cf4e';
    sourceReader.filesOfType.mockReturnValue(
      filesFrom([matchFile(566088), matchFile(uuid)]),
    );
    importRunner.recordUpsertResult.mockResolvedValue(outcome(0));
    client.tpMatches.import.mockResolvedValue(outcome(0));

    await service.importMatchFiles({
      ...OPTIONS,
      matchesByCompetitionTpId: new Map([
        [18442, [parsed('566088'), parsed(uuid)]],
      ]),
    });
    for (const [options] of importRunner.recordUpsertResult.mock.calls) {
      await options.upsert();
    }

    expect(client.tpMatches.import).toHaveBeenCalledTimes(2);
    expect(client.tpMatches.import).toHaveBeenCalledWith(
      expect.objectContaining({ match: matchFile(566088).content }),
    );
    expect(client.tpMatches.import).toHaveBeenCalledWith(
      expect.objectContaining({ match: matchFile(uuid).content }),
    );
  });

  it('sends no playoff places when the tournament gives none', async () => {
    sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(1)]));
    importRunner.recordUpsertResult.mockResolvedValue(outcome(0));
    client.tpMatches.import.mockResolvedValue(outcome(0));

    await service.importMatchFiles({
      ...OPTIONS,
      competitionsByTpId: new Map([
        [
          18442,
          { era: 'Fourth era', competition: 'sasong-30', tournament: {} },
        ],
      ]),
    });
    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();

    expect(
      defined(client.tpMatches.import.mock.calls[0]?.[0]).playoffPlaces,
    ).toBeUndefined();
  });

  it('tells the server the playoff stages are uncertain only for a competition with a match file that did not parse', async () => {
    sourceReader.filesOfType.mockReturnValue(
      filesFrom([matchFile(1), matchFile(3, 'sasong-31')]),
    );
    importRunner.recordUpsertResult.mockResolvedValue(outcome(0));
    client.tpMatches.import.mockResolvedValue(outcome(0));

    await service.importMatchFiles({
      ...OPTIONS,
      competitionsByTpId: new Map([
        ...OPTIONS.competitionsByTpId,
        [
          18443,
          {
            era: 'Fourth era',
            competition: 'sasong-31',
            tournament: { playoffPlaces: 2 },
          },
        ],
      ]),
      competitionIdsByTpId: new Map([
        [18442, 12],
        [18443, 13],
      ]),
      matchesByCompetitionTpId: new Map([
        [18442, [parsed('1', { phaseOrder: 2 })]],
        [18443, [parsed('3', { phaseOrder: 2 })]],
      ]),
      incompleteCompetitionTpIds: new Set([18442]),
    });
    for (const [options] of importRunner.recordUpsertResult.mock.calls) {
      await options.upsert();
    }

    expect(
      client.tpMatches.import.mock.calls.map(([input]) => [
        input.competitionTpId,
        input.stagesUncertain,
      ]),
    ).toEqual([
      [18442, true],
      [18443, false],
    ]);
  });

  it("sends a bracket naming each team by its team key, so a mixed-format playoff's winners trace", async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const unaliased = 'f0000000-0000-4000-8000-000000000000';
    const finalId = '400a295c-6de6-4f14-bea8-422dfd85cf4e';
    const semifinal = parsed('566088', {
      phaseOrder: 2,
      homeTeamTpId: '220540',
      awayTeamTpId: '220524',
    });
    const final = parsed(finalId, {
      phaseOrder: 3,
      homeTeamTpId: uuid,
      awayTeamTpId: unaliased,
    });
    sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(finalId)]));
    importRunner.recordUpsertResult.mockResolvedValue(outcome(0));
    client.tpMatches.import.mockResolvedValue(outcome(0));

    await service.importMatchFiles({
      ...OPTIONS,
      matchesByCompetitionTpId: new Map([[18442, [semifinal, final]]]),
      legacyIdsByUuid: new Map([[uuid, '220540']]),
    });
    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();

    const sent = defined(client.tpMatches.import.mock.calls[0]?.[0]);
    expect(
      sent.bracket.map(({ homeTeamTpId, awayTeamTpId }) => [
        homeTeamTpId,
        awayTeamTpId,
      ]),
    ).toEqual([
      ['220540', '220524'],
      ['220540', unaliased],
    ]);
    // The match file itself goes as-is, so its own ids stay its sides' ids.
    expect(sent.match).toEqual(matchFile(finalId).content);
  });

  it('collects the hired star players of every match file, each id once, and the inserted ones', async () => {
    sourceReader.filesOfType.mockReturnValue(
      filesFrom([matchFile(1), matchFile(2)]),
    );
    importRunner.recordUpsertResult
      .mockResolvedValueOnce(
        outcome(3, [
          { playerId: 900, created: true },
          { playerId: 901, created: false },
        ]),
      )
      .mockResolvedValueOnce(outcome(2, [{ playerId: 900, created: false }]));

    const result = await service.importMatchFiles(OPTIONS);

    expect(result.hiredStarPlayerIds).toEqual([900, 901]);
    expect(result.insertedStarPlayerIds).toEqual([900]);
    expect(resultSpy).toHaveBeenCalledWith({
      imported: 3,
      errors: [],
    });
  });

  it('skips a file whose competition was not imported', async () => {
    sourceReader.filesOfType.mockReturnValue(
      filesFrom([matchFile(1, 'other-cup')]),
    );

    await service.importMatchFiles(OPTIONS);

    expect(importRunner.recordUpsertResult).not.toHaveBeenCalled();
  });

  it('skips a competition with no resolved database id', async () => {
    sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(1)]));

    await service.importMatchFiles({
      ...OPTIONS,
      competitionIdsByTpId: new Map(),
    });

    expect(importRunner.recordUpsertResult).not.toHaveBeenCalled();
  });

  it('skips a file that did not parse during the competitions import (already reported there)', async () => {
    sourceReader.filesOfType.mockReturnValue(
      filesFrom([matchFile(99), { ...matchFile(1), content: 'garbage' }]),
    );

    await service.importMatchFiles(OPTIONS);

    expect(importRunner.recordUpsertResult).not.toHaveBeenCalled();
  });

  it('adds nothing for a call the runner recorded as failed', async () => {
    sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(1)]));
    importRunner.recordUpsertResult.mockResolvedValue(undefined);

    await service.importMatchFiles(OPTIONS);

    expect(resultSpy.mock.calls[0]?.[0]).toEqual({
      imported: 0,
      errors: [],
    });
  });

  it('stops on an unreachable API instead of recording a failed scan', async () => {
    const unreachable = new ApiUnreachableError({
      consecutiveFailures: 3,
      cause: new TypeError('fetch failed'),
    });
    sourceReader.filesOfType.mockReturnValue(filesFrom([matchFile(1)]));
    importRunner.recordUpsertResult.mockRejectedValue(unreachable);
    recorder.rethrowIfApiUnreachable.mockImplementation(() => {
      throw unreachable;
    });

    await expect(service.importMatchFiles(OPTIONS)).rejects.toBe(unreachable);
  });

  it('skips a file that is not valid JSON (already reported by the competitions scan)', async () => {
    sourceReader.filesOfType.mockImplementation(
      async function* (_type, onUnreadable) {
        await Promise.resolve();
        if (onUnreadable === undefined) {
          throw new Error('Unexpected end of JSON input');
        }
        onUnreadable({
          era: 'Fourth era',
          competition: 'sasong-30',
          folder: 'fourth-era/sasong-30',
          type: 'match',
          filename: 'match_9.json',
          error: new Error('Unexpected end of JSON input'),
        });
        yield matchFile(1);
      },
    );
    importRunner.recordUpsertResult.mockResolvedValue(outcome(0));

    await service.importMatchFiles(OPTIONS);

    expect(importRunner.recordUpsertResult).toHaveBeenCalledTimes(1);
    expect(resultSpy.mock.calls[0]?.[0]).toEqual({ imported: 1, errors: [] });
  });

  it('records one error when the file scan fails part-way', async () => {
    sourceReader.filesOfType.mockReturnValue({
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error('ENOENT')),
      }),
    });

    await service.importMatchFiles(OPTIONS);

    expect(resultSpy.mock.calls[0]?.[0]).toEqual({
      imported: 0,
      errors: [
        {
          item: { scan: 'match files' },
          message: 'Could not complete the match file scan: ENOENT',
        },
      ],
    });
  });
});

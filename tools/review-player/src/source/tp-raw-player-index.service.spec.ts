import {
  TpFileNameService,
  TpFilesReaderService,
  TpIdOrderService,
} from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ReviewPlayerConfigService } from '../config/review-player-config.service';
import { TpAttributeModifiersReaderService } from './tp-attribute-modifiers-reader.service';
import type { TpEraFixture } from './tp-files-fixtures.test-helpers';
import { stubTpFiles } from './tp-files-fixtures.test-helpers';
import { TpMatchRecencyService } from './tp-match-recency.service';
import { TpRawPlayerIndexService } from './tp-raw-player-index.service';

const UUID_MATCH = '400a295c-6de6-4f14-bea8-422dfd85cf4e';
const COMPETITION = { era: 'fourth-era', competition: 'season-30' };

/**
 * The canned files the mocked reader lists and reads. Files are listed in the
 * order they are added, so a test controls scan order by controlling the order
 * of its writeMatch/writeRoster calls.
 */
let files: TpEraFixture[];

function writeMatch(matchId: number | string, body: unknown): void {
  files.push({ ...COMPETITION, name: `match_${matchId}.json`, body });
}

function writeRoster(rosterId: number, lineUps: unknown[]): void {
  files.push({
    ...COMPETITION,
    name: `rosters_${rosterId}.json`,
    body: { lineUps },
  });
}

function writeRosterWithTemplate(master: Record<string, unknown>): void {
  writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
  writeRoster(500, [
    {
      id: 2477481,
      ma: 6,
      st: 4,
      ag: 3,
      pa: 5,
      av: 7,
      lineUpMaster: { ma: 6, st: 4, ag: 3, pa: 5, av: 7, ...master },
    },
  ]);
}

function matchFile(options: {
  lineUpTotal: number;
  events: { lineUpId?: number; matchEventType: number; starPoints?: number }[];
}) {
  return {
    inscriptionLocal: {
      roster: {
        lineUps: [
          {
            id: 2477481,
            name: 'Hubert Hårdråde',
            position: 'Flesh Golem',
            totalStarPlayerPoints: options.lineUpTotal,
          },
        ],
      },
    },
    inscriptionVisitor: {
      roster: {
        lineUps: [
          {
            id: 2616372,
            name: 'Grim Ironjaw',
            position: 'Blitzer',
            totalStarPlayerPoints: 5,
          },
        ],
      },
    },
    matchEvents: options.events,
  };
}

describe('TpRawPlayerIndexService', () => {
  let service: TpRawPlayerIndexService;
  let tpFiles: MockProxy<TpFilesReaderService>;
  let config: MockProxy<ReviewPlayerConfigService>;

  beforeEach(async () => {
    files = [];
    config = mock<ReviewPlayerConfigService>();
    config.getDataDir.mockReturnValue('/data/tp');
    tpFiles = mock<TpFilesReaderService>();
    stubTpFiles(tpFiles, { eras: files });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpRawPlayerIndexService,
        TpFileNameService,
        // A pure chain, so passed real rather than mocked;
        // LenientPropertyService is part of it through TpMatchRecencyService.
        TpMatchRecencyService,
        TpIdOrderService,
        LenientPropertyService,
        TpAttributeModifiersReaderService,
        { provide: TpFilesReaderService, useValue: tpFiles },
        { provide: ReviewPlayerConfigService, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(TpRawPlayerIndexService);
  });

  it('aggregates a player across every match file they appear in', async () => {
    writeMatch(
      1,
      matchFile({
        lineUpTotal: 8,
        events: [
          { lineUpId: 2477481, matchEventType: 4, starPoints: 3 },
          { lineUpId: 2477481, matchEventType: 7, starPoints: 4 },
          { lineUpId: 2616372, matchEventType: 4, starPoints: 3 },
          { matchEventType: 10 },
        ],
      }),
    );
    writeMatch(
      2,
      matchFile({
        lineUpTotal: 12,
        events: [{ lineUpId: 2477481, matchEventType: 4, starPoints: 3 }],
      }),
    );

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate).toMatchObject({
      lineUpId: 2477481,
      name: 'Hubert Hårdråde',
      position: 'Flesh Golem',
      starPointsFromEvents: 10,
      matchCount: 2,
    });
    expect(aggregate?.eventCounts.get(4)).toBe(2);
    expect(aggregate?.eventCounts.get(7)).toBe(1);
  });

  it('takes the reported total from the highest match id the player appears in', async () => {
    writeMatch(2, matchFile({ lineUpTotal: 12, events: [] }));
    writeMatch(1, matchFile({ lineUpTotal: 8, events: [] }));

    expect((await service.aggregateFor('2477481'))?.totalStarPlayerPoints).toBe(
      12,
    );
  });

  it('takes the reported total from a UUID match over any numeric match', async () => {
    writeMatch(566088, matchFile({ lineUpTotal: 3, events: [] }));
    writeMatch(UUID_MATCH, matchFile({ lineUpTotal: 9, events: [] }));

    expect((await service.aggregateFor('2477481'))?.totalStarPlayerPoints).toBe(
      9,
    );
  });

  it('keeps the reported total of the UUID match when it is scanned before a numeric match', async () => {
    writeMatch(UUID_MATCH, matchFile({ lineUpTotal: 9, events: [] }));
    writeMatch(566088, matchFile({ lineUpTotal: 3, events: [] }));

    expect((await service.aggregateFor('2477481'))?.totalStarPlayerPoints).toBe(
      9,
    );
  });

  it('carries the match status of a player seen only in UUID matches', async () => {
    writeMatch(UUID_MATCH, matchWithStatus({ state: 16, isActive: false }));

    expect((await service.aggregateFor('2477481'))?.matchStatus).toEqual({
      file: `match_${UUID_MATCH}.json`,
      state: 16,
      isActive: false,
    });
  });

  it('returns undefined for a line-up id that appears in no match file', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 8, events: [] }));

    expect(await service.aggregateFor('9999999')).toBeUndefined();
  });

  it('scans the mirror once however many players are asked for', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 8, events: [] }));

    await service.aggregateFor('2477481');
    await service.aggregateFor('2616372');
    await service.aggregateFor('2477481');

    // The config is read once per scan; a second scan would read it again.
    expect(config.getDataDir).toHaveBeenCalledTimes(1);
  });

  it('ignores a malformed match file instead of failing the whole run', async () => {
    files.push({
      ...COMPETITION,
      name: 'match_3.json',
      body: new Error('Failed to parse TP file match_3.json: { not json'),
    });
    writeMatch(1, matchFile({ lineUpTotal: 8, events: [] }));

    expect(await service.aggregateFor('2477481')).not.toBeUndefined();
  });

  it('returns undefined for every player when the data directory is absent', async () => {
    expect(await service.aggregateFor('2477481')).toBeUndefined();
    expect(tpFiles.listEras).toHaveBeenCalledTimes(1);
  });

  it('returns undefined for a non-numeric external id', async () => {
    expect(await service.aggregateFor('not-a-number')).toBeUndefined();
  });

  it('ignores a non-match file inside a competition folder', async () => {
    files.push({ ...COMPETITION, name: 'notes.txt', body: 'not a match file' });
    writeMatch(1, matchFile({ lineUpTotal: 8, events: [] }));

    expect(await service.aggregateFor('2477481')).not.toBeUndefined();
    expect(tpFiles.readJson).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.arrayContaining(['notes.txt']),
    );
  });

  it('ignores a line-up entry missing an id or a name', async () => {
    writeMatch(1, {
      inscriptionLocal: {
        roster: { lineUps: [{ position: 'Flesh Golem' }] },
      },
      inscriptionVisitor: { roster: { lineUps: [] } },
      matchEvents: [],
    });

    expect(await service.aggregateFor('2477481')).toBeUndefined();
  });

  it('falls back to unknown position and an undefined total when the current match omits them', async () => {
    writeMatch(1, {
      inscriptionLocal: {
        roster: { lineUps: [{ id: 2477481, name: 'Hubert Hårdråde' }] },
      },
      inscriptionVisitor: { roster: { lineUps: [] } },
      matchEvents: [],
    });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate).toMatchObject({
      position: 'unknown',
      totalStarPlayerPoints: undefined,
    });
  });

  it('skips updating a player from a match id lower than the latest already seen', async () => {
    writeMatch(10, matchFile({ lineUpTotal: 12, events: [] }));
    writeMatch(2, {
      inscriptionLocal: {
        roster: { lineUps: [{ id: 2477481, name: 'Someone Else' }] },
      },
      inscriptionVisitor: { roster: { lineUps: [] } },
      matchEvents: [],
    });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate).toMatchObject({
      name: 'Hubert Hårdråde',
      totalStarPlayerPoints: 12,
    });
  });

  it('ignores match events missing a numeric event type or star points', async () => {
    writeMatch(
      1,
      matchFile({
        lineUpTotal: 8,
        events: [{ lineUpId: 2477481, matchEventType: 4 }],
      }),
    );

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.starPointsFromEvents).toBe(0);
    expect(aggregate?.eventCounts.get(4)).toBe(1);
  });

  it('treats a non-array lineUps or matchEvents property as empty', async () => {
    writeMatch(1, {
      inscriptionLocal: { roster: { lineUps: 'nope' } },
      inscriptionVisitor: { roster: { lineUps: [] } },
      matchEvents: 'nope',
    });

    expect(await service.aggregateFor('2477481')).toBeUndefined();
  });

  it('rethrows a directory-scan failure that is not a missing directory', async () => {
    tpFiles.listEras.mockRejectedValue(
      Object.assign(new Error('ENOTDIR: not a directory'), {
        code: 'ENOTDIR',
      }),
    );

    await expect(service.aggregateFor('2477481')).rejects.toThrow(/ENOTDIR/v);
  });

  it('reads a player characteristics line from the roster file', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [{ id: 2477481, ma: 6, st: 4, ag: 3, pa: 5, av: 10 }]);

    const player = await service.aggregateFor('2477481');

    expect(player).toMatchObject({
      move: 6,
      strength: 4,
      agility: 3,
      passing: 5,
      armour: 10,
    });
  });

  it('passes a raw TP pa 0 through as a real Passing value, not undefined', async () => {
    // Every rules set TP covers (BB2020, DB2021, BB2025) has a Passing
    // characteristic, so a raw pa of 0 always means "structurally cannot
    // pass" (a Kroxigor/Ogre) -- real data, never an absence marker -- and
    // must reach the raw-display panel unchanged, exactly like import-tp
    // already treats it.
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [{ id: 2477481, ma: 4, st: 5, ag: 4, pa: 0, av: 10 }]);

    const player = await service.aggregateFor('2477481');

    expect(player?.passing).toBe(0);
  });

  it('leaves characteristics undefined for a player no roster file carries', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));

    const player = await service.aggregateFor('2477481');

    expect(player).toMatchObject({
      move: undefined,
      strength: undefined,
      agility: undefined,
      passing: undefined,
      armour: undefined,
    });
  });

  it('ignores a roster entry with no readable characteristics line', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [{ id: 2477481, name: 'no stats here' }]);

    const player = await service.aggregateFor('2477481');

    expect(player).toBeDefined();
    expect(player?.move).toBeUndefined();
  });

  it('ignores roster characteristics for a line-up id no match file mentions', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [{ id: 999999, ma: 6, st: 3, ag: 3, pa: 4, av: 9 }]);

    expect(await service.aggregateFor('999999')).toBeUndefined();
  });

  it('takes the roster entry with the higher totalStarPlayerPoints when scanned after the lower one', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 10,
        totalStarPlayerPoints: 3,
      },
    ]);
    writeRoster(700, [
      {
        id: 2477481,
        ma: 8,
        st: 2,
        ag: 5,
        pa: 3,
        av: 9,
        totalStarPlayerPoints: 26,
      },
    ]);

    const player = await service.aggregateFor('2477481');

    expect(player).toMatchObject({
      move: 8,
      strength: 2,
      agility: 5,
      passing: 3,
      armour: 9,
    });
  });

  it('keeps the roster entry with the higher totalStarPlayerPoints even under a numerically lower filename, scanned first', async () => {
    // TP roster filenames are not a recency signal at all — the same team's
    // file can carry an unrelated (or even numerically LOWER) number for a
    // later snapshot. Only totalStarPlayerPoints, never the filename or scan
    // order, decides the winner: here the numerically lower "rosters_500.json"
    // carries the higher totalStarPlayerPoints and must still win.
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    // Scanned in this order: match_1, then rosters_700, then rosters_500.
    writeRoster(700, [
      {
        id: 2477481,
        ma: 8,
        st: 2,
        ag: 5,
        pa: 3,
        av: 9,
        totalStarPlayerPoints: 3,
      },
    ]);
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 10,
        totalStarPlayerPoints: 26,
      },
    ]);

    const player = await service.aggregateFor('2477481');

    expect(player).toMatchObject({
      move: 6,
      strength: 4,
      agility: 3,
      passing: 5,
      armour: 10,
    });
  });

  it('resolves an identical roster filename shared by two unrelated competitions by totalStarPlayerPoints', async () => {
    // TP appears to number roster files per team, not per upload, so the same
    // team's file can carry the identical number in two different competition
    // directories with no relation to recency. Scanned chaos-cup-8 first, then
    // season-30.
    files.push({
      era: 'fourth-era',
      competition: 'chaos-cup-8',
      name: 'rosters_164848.json',
      body: {
        lineUps: [
          {
            id: 2477481,
            ma: 6,
            st: 4,
            ag: 3,
            pa: 5,
            av: 10,
            totalStarPlayerPoints: 3,
          },
        ],
      },
    });
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(164848, [
      {
        id: 2477481,
        ma: 8,
        st: 2,
        ag: 5,
        pa: 3,
        av: 9,
        totalStarPlayerPoints: 26,
      },
    ]);

    const player = await service.aggregateFor('2477481');

    expect(player).toMatchObject({
      move: 8,
      strength: 2,
      agility: 5,
      passing: 3,
      armour: 9,
    });
  });

  it('skips a malformed roster file rather than failing the scan', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    files.push({
      ...COMPETITION,
      name: 'rosters_500.json',
      body: new Error('Failed to parse TP file rosters_500.json'),
    });

    const player = await service.aggregateFor('2477481');

    expect(player).toBeDefined();
    expect(player?.move).toBeUndefined();
  });

  it("carries a player's live lasting-injury fields and position template", async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 6,
        nigglingInjuries: 2,
        canPlayNextGame: false,
        lineUpMaster: { ma: 6, st: 4, ag: 3, pa: 5, av: 7 },
      },
    ]);

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.nigglingInjuries).toBe(2);
    expect(aggregate?.canPlayNextGame).toBe(false);
    expect(aggregate?.templateArmour).toBe(7);
  });

  it("reads a player's template keyword codes from lineUpMaster.race", async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 7,
        lineUpMaster: { ma: 6, st: 4, ag: 3, pa: 5, av: 7, race: [111, 110] },
      },
    ]);

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([111, 110]);
  });

  it('leaves templateKeywordCodes undefined when lineUpMaster carries no race key', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 7,
        lineUpMaster: { ma: 6, st: 4, ag: 3, pa: 5, av: 7 },
      },
    ]);

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate).toBeDefined();
    expect(aggregate?.templateKeywordCodes).toBeUndefined();
  });

  it('treats a malformed lineUpMaster.race value as an empty code list', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 7,
        lineUpMaster: {
          ma: 6,
          st: 4,
          ag: 3,
          pa: 5,
          av: 7,
          race: 'not-an-array',
        },
      },
    ]);

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([]);
  });

  it('drops non-numeric entries from a malformed lineUpMaster.race array', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 7,
        lineUpMaster: {
          ma: 6,
          st: 4,
          ag: 3,
          pa: 5,
          av: 7,
          race: [111, 'nope', 110],
        },
      },
    ]);

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([111, 110]);
  });

  it("decodes a template's positionTypes bits into keyword codes", async () => {
    // 3 = Lineman (1) + Runner (2), as TP's "Night Runner" carries it.
    writeRosterWithTemplate({ race: [104], positionTypes: 3 });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([104, 1, 2]);
    expect(aggregate?.templatePositionTypes).toBe(3);
    expect(aggregate?.templateIsBigGuy).toBe(false);
  });

  it("decodes a template's isBigGuy flag into the Big Guy keyword code", async () => {
    writeRosterWithTemplate({ race: [118], isBigGuy: true });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([118, 134]);
    expect(aggregate).toBeDefined();
    expect(aggregate?.templatePositionTypes).toBeUndefined();
    expect(aggregate?.templateIsBigGuy).toBe(true);
  });

  it('gives the Big Guy keyword code for a BB2020-shaped template with isBigGuy but no race or positionTypes', async () => {
    // Real shape from BB2020 data (e.g. "Trained Troll", "Minotaur"):
    // isBigGuy true, no race array, no positionTypes.
    writeRosterWithTemplate({ isBigGuy: true });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([134]);
    expect(aggregate?.templateIsBigGuy).toBe(true);
  });

  it('decodes a recognized positionTypes bit for a DB2021-shaped template with no race or isBigGuy', async () => {
    // Real shape from DB2021 data: positionTypes carries a recognized bit,
    // no race array, no isBigGuy.
    writeRosterWithTemplate({ positionTypes: 32 });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([32]);
  });

  it('adds the Big Guy code for a DB2021-shaped template with positionTypes bit 128 alone', async () => {
    // Real shape from DB2021 data: bit 128 is DB2021's own Big Guy signal, no
    // isBigGuy set.
    writeRosterWithTemplate({ positionTypes: 128 });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([134]);
  });

  it('adds the Big Guy code once for a DB2021-shaped template with both positionTypes bit 128 and isBigGuy', async () => {
    writeRosterWithTemplate({ positionTypes: 128, isBigGuy: true });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([134]);
  });

  it('reports undefined template keyword data when the template carries none of the three fields', async () => {
    writeRosterWithTemplate({});

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate).toBeDefined();
    expect(aggregate?.templateKeywordCodes).toBeUndefined();
    expect(aggregate?.templatePositionTypes).toBeUndefined();
    expect(aggregate?.templateIsBigGuy).toBeUndefined();
  });

  it('reports an explicit isBigGuy: false rather than undefined when it is the only field present', async () => {
    writeRosterWithTemplate({ isBigGuy: false });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([]);
    expect(aggregate).toBeDefined();
    expect(aggregate?.templatePositionTypes).toBeUndefined();
    expect(aggregate?.templateIsBigGuy).toBe(false);
  });

  it('yields no positional codes rather than throwing for a non-numeric positionTypes', async () => {
    writeRosterWithTemplate({ race: [104], positionTypes: 'runner' });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.templateKeywordCodes).toEqual([104]);
    expect(aggregate).toBeDefined();
    expect(aggregate?.templatePositionTypes).toBeUndefined();
  });

  it('leaves the lasting-injury fields undefined for a player with no roster file', async () => {
    writeMatch(1, {
      inscriptionLocal: {
        roster: {
          lineUps: [{ id: 2477482, name: 'Someone Else', position: 'Lineman' }],
        },
      },
      inscriptionVisitor: { roster: { lineUps: [] } },
      matchEvents: [],
    });

    const aggregate = await service.aggregateFor('2477482');

    expect(aggregate).toBeDefined();
    expect(aggregate?.nigglingInjuries).toBeUndefined();
    expect(aggregate?.canPlayNextGame).toBeUndefined();
    expect(aggregate?.templateArmour).toBeUndefined();
  });

  function matchWithStatus(fields: Record<string, unknown>) {
    const file = matchFile({ lineUpTotal: 7, events: [] });
    Object.assign(defined(file.inscriptionLocal.roster.lineUps[0]), fields);
    return file;
  }

  it("carries the roster entry's state and isActive verbatim, with its file name", async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 7,
        state: 12289,
        isActive: true,
      },
    ]);

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.rosterStatus).toEqual({
      file: 'rosters_500.json',
      state: 12289,
      isActive: true,
    });
  });

  it('carries a roster entry with only one of the two fields', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      { id: 2477481, ma: 6, st: 4, ag: 3, pa: 5, av: 7, isActive: false },
    ]);

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.rosterStatus).toEqual({
      file: 'rosters_500.json',
      state: undefined,
      isActive: false,
    });
  });

  it('leaves rosterStatus undefined for a roster entry with neither field', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [{ id: 2477481, ma: 6, st: 4, ag: 3, pa: 5, av: 7 }]);

    const player = await service.aggregateFor('2477481');
    expect(player).toBeDefined();
    expect(player?.rosterStatus).toBeUndefined();
  });

  it('leaves rosterStatus undefined for a player no roster file carries', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));

    const player = await service.aggregateFor('2477481');
    expect(player).toBeDefined();
    expect(player?.rosterStatus).toBeUndefined();
  });

  it('carries the match snapshot state and isActive from the highest match id carrying either', async () => {
    writeMatch(3, matchWithStatus({ state: 24, isActive: false }));
    writeMatch(7, matchWithStatus({ state: 16, isActive: false }));
    writeMatch(9, matchFile({ lineUpTotal: 7, events: [] }));

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.matchStatus).toEqual({
      file: 'match_7.json',
      state: 16,
      isActive: false,
    });
  });

  it('keeps the higher match id even when it is scanned first', async () => {
    // The sorted listing visits match_10 before match_9.
    writeMatch(10, matchWithStatus({ state: 16, isActive: false }));
    writeMatch(9, matchWithStatus({ state: 24, isActive: false }));

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.matchStatus?.file).toBe('match_10.json');
  });

  it('leaves matchStatus undefined when no match snapshot carries either field', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));

    const player = await service.aggregateFor('2477481');
    expect(player).toBeDefined();
    expect(player?.matchStatus).toBeUndefined();
  });

  it('ignores non-numeric state and non-boolean isActive', async () => {
    writeMatch(1, matchWithStatus({ state: 'dead', isActive: 'no' }));

    const player = await service.aggregateFor('2477481');
    expect(player).toBeDefined();
    expect(player?.matchStatus).toBeUndefined();
  });

  it('carries the match snapshot status when it has a state but no isActive', async () => {
    writeMatch(4, matchWithStatus({ state: 16 }));

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate?.matchStatus).toEqual({
      file: 'match_4.json',
      state: 16,
      isActive: undefined,
    });
  });

  it('reads every template characteristic from its own lineUpMaster field', async () => {
    writeRosterWithTemplate({ ma: 1, st: 2, ag: 3, pa: 4, av: 5 });

    const aggregate = await service.aggregateFor('2477481');

    expect(aggregate).toMatchObject({
      templateMove: 1,
      templateStrength: 2,
      templateAgility: 3,
      templatePassing: 4,
      templateArmour: 5,
    });
  });

  it('reports no Big Guy flag as false, not undefined, when the template carries only race', async () => {
    writeRosterWithTemplate({ race: [104] });

    expect((await service.aggregateFor('2477481'))?.templateIsBigGuy).toBe(
      false,
    );
  });

  it('reports no Big Guy flag as false, not undefined, when the template carries only positionTypes', async () => {
    writeRosterWithTemplate({ positionTypes: 3 });

    expect((await service.aggregateFor('2477481'))?.templateIsBigGuy).toBe(
      false,
    );
  });

  it('keeps the first roster entry when a later one has the same totalStarPlayerPoints', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 10,
        totalStarPlayerPoints: 9,
      },
    ]);
    writeRoster(700, [
      {
        id: 2477481,
        ma: 8,
        st: 2,
        ag: 5,
        pa: 3,
        av: 9,
        totalStarPlayerPoints: 9,
      },
    ]);

    expect((await service.aggregateFor('2477481'))?.move).toBe(6);
  });

  it('keeps the first roster entry when a later one has fewer totalStarPlayerPoints', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 10,
        totalStarPlayerPoints: 9,
      },
    ]);
    writeRoster(700, [
      {
        id: 2477481,
        ma: 8,
        st: 2,
        ag: 5,
        pa: 3,
        av: 9,
        totalStarPlayerPoints: 2,
      },
    ]);

    expect((await service.aggregateFor('2477481'))?.move).toBe(6);
  });

  it('does not let a roster entry without a Move displace one that has it', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        st: 4,
        ag: 3,
        pa: 5,
        av: 10,
        totalStarPlayerPoints: 2,
      },
    ]);
    writeRoster(700, [{ id: 2477481, st: 2, totalStarPlayerPoints: 9 }]);

    expect((await service.aggregateFor('2477481'))?.move).toBe(6);
  });

  it('skips a null line-up entry instead of failing the scan', async () => {
    writeMatch(1, {
      inscriptionLocal: {
        roster: {
          lineUps: [
            null,
            { id: 2477481, name: 'Hubert Hårdråde', position: 'Flesh Golem' },
          ],
        },
      },
      inscriptionVisitor: { roster: { lineUps: [] } },
      matchEvents: [],
    });

    expect((await service.aggregateFor('2477481'))?.name).toBe(
      'Hubert Hårdråde',
    );
  });

  it('does not index a roster file under teams/, which is not an era', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    const teamsRoster = {
      lineUps: [{ id: 2477481, ma: 9, st: 9, ag: 9, pa: 9, av: 9 }],
    };
    stubTpFiles(tpFiles, {
      eras: files,
      teams: [
        { rulesSet: 'BB2020', name: 'rosters_1.json', body: teamsRoster },
      ],
    });

    const player = await service.aggregateFor('2477481');

    expect(player).toBeDefined();
    expect(player?.move).toBeUndefined();
    expect(tpFiles.listTeamsRulesSets).not.toHaveBeenCalled();
    expect(tpFiles.listTeamsFiles).not.toHaveBeenCalled();
  });

  it("reports TP's reductions for a roster that states modifiers", async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      {
        id: 2477481,
        ma: 6,
        attributeModifiers: [
          { attribute: 'AV', value: -1 },
          { attribute: 'AV', value: 1 },
        ],
      },
      { id: 2616372, ma: 6 },
    ]);

    expect((await service.aggregateFor('2477481'))?.reportedReductions).toEqual(
      { MA: 0, ST: 0, AG: 0, PA: 0, AV: 1 },
    );
    expect((await service.aggregateFor('2616372'))?.reportedReductions).toEqual(
      { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 },
    );
  });

  it('reports no reductions for a roster that states no modifiers, or without one', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [{ id: 2477481, ma: 6 }]);

    const player2477481 = await service.aggregateFor('2477481');
    expect(player2477481).toBeDefined();
    expect(player2477481?.reportedReductions).toBeUndefined();
    const player2616372 = await service.aggregateFor('2616372');
    expect(player2616372).toBeDefined();
    expect(player2616372?.reportedReductions).toBeUndefined();
  });

  it('decides per roster file, following the snapshot it selects', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    writeRoster(500, [
      { id: 2477481, ma: 6, totalStarPlayerPoints: 20 },
      { id: 2616372, ma: 6, totalStarPlayerPoints: 5 },
    ]);
    writeRoster(501, [
      {
        id: 2477481,
        ma: 6,
        totalStarPlayerPoints: 10,
        attributeModifiers: [{ attribute: 'AV', value: -1 }],
      },
      { id: 2616372, ma: 6, totalStarPlayerPoints: 10 },
    ]);

    const player = await service.aggregateFor('2477481');
    expect(player).toBeDefined();
    expect(player?.reportedReductions).toBeUndefined();
    expect((await service.aggregateFor('2616372'))?.reportedReductions).toEqual(
      { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 },
    );
  });

  it('prefers the snapshot from a file stating modifiers at equal totals', async () => {
    writeMatch(1, matchFile({ lineUpTotal: 7, events: [] }));
    const entry = { id: 2477481, ma: 6, totalStarPlayerPoints: 7 };
    writeRoster(500, [entry]);
    writeRoster(501, [
      { ...entry, attributeModifiers: [{ attribute: 'AV', value: -1 }] },
    ]);
    writeRoster(502, [entry]);
    writeRoster(503, [{ ...entry, attributeModifiers: [] }]);

    expect((await service.aggregateFor('2477481'))?.reportedReductions).toEqual(
      { MA: 0, ST: 0, AG: 0, PA: 0, AV: 1 },
    );
  });
});

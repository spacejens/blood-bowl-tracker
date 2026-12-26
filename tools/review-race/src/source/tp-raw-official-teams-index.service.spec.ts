import { TpFilesReaderService } from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { RaceReviewConfigService } from '../config/review-race-config.service';
import type { TpTeamsFixture } from './tp-files-fixtures.test-helpers';
import { stubTpFiles } from './tp-files-fixtures.test-helpers';
import { TpRawOfficialTeamsIndexService } from './tp-raw-official-teams-index.service';

/** The one file each `teams/<rulesSet>/` folder holds, named as TP serves it. */
const FILE_NAME = 'rosters_masters?ruleSet=25.json';

describe('TpRawOfficialTeamsIndexService', () => {
  let service: TpRawOfficialTeamsIndexService;
  let config: MockProxy<RaceReviewConfigService>;
  let tpFiles: MockProxy<TpFilesReaderService>;
  /** The canned files the mocked reader lists, in the order added. */
  let teams: TpTeamsFixture[];

  beforeEach(async () => {
    teams = [];
    config = mock<RaceReviewConfigService>();
    config.getDataDir.mockReturnValue('/data/tp');
    tpFiles = mock<TpFilesReaderService>();
    stubTpFiles(tpFiles, { teams });

    const moduleRef = await Test.createTestingModule({
      providers: [
        TpRawOfficialTeamsIndexService,
        // Pure and dependency-free, so passed real rather than mocked.
        LenientPropertyService,
        { provide: TpFilesReaderService, useValue: tpFiles },
        { provide: RaceReviewConfigService, useValue: config },
      ],
    }).compile();
    service = moduleRef.get(TpRawOfficialTeamsIndexService);
  });

  /** A real-shaped `lineUpMasters[]` entry, trimmed to the read fields. */
  function lineman(overrides: Record<string, unknown> = {}): unknown {
    return {
      id: 929,
      rosterMasterId: 152,
      position: 'Dwarf Blocker',
      quantity: 16,
      cost: 70000,
      ma: 4,
      st: 3,
      ag: 4,
      pa: 5,
      av: 10,
      skills: [],
      ...overrides,
    };
  }

  /** A real-shaped official `rosterMasters[]` entry. */
  function roster(overrides: Record<string, unknown> = {}): unknown {
    return {
      id: 152,
      name: 'Dwarf',
      teamRace: 'Dwarf_BB2025',
      teamRosterType: 0,
      ruleSet: 25,
      tier: 2,
      teamSpecialRules: 256,
      selectableTeamSpecialRules: 0,
      leagues: 1,
      selectableLeagues: 0,
      lineUpMasters: [lineman()],
      ...overrides,
    };
  }

  /** A real-shaped `starplayerMasters[]` entry. */
  function star(overrides: Record<string, unknown> = {}): unknown {
    return {
      id: 41,
      position: 'Grim Ironjaw',
      isStarPlayer: true,
      cost: 250000,
      availableLeagues: 1,
      availableTeamSpecialRules: 0,
      race: [100],
      ma: 6,
      st: 4,
      ag: 3,
      pa: 5,
      av: 9,
      skills: [],
      ...overrides,
    };
  }

  /** Add one rules-set folder's official-team-list response. */
  function write(
    rulesSet: string,
    body: {
      rosterMasters?: unknown[];
      // An explicit `undefined` replaces the default list, giving a file
      // without the array.
      starplayerMasters?: unknown[] | undefined;
    },
    name = FILE_NAME,
  ): void {
    teams.push({
      rulesSet,
      name,
      body: {
        rosterMasters: [],
        starplayerMasters: [],
        inducementsMasters: [],
        ...body,
      },
    });
  }

  it('returns undefined for a race code no official list carries', async () => {
    write('BB2025', { rosterMasters: [roster()] });

    expect(await service.raceFor('Ogre_BB2025')).toBeUndefined();
  });

  it('reads a race name, its rules sets and its positions from one rules set folder', async () => {
    write('BB2025', { rosterMasters: [roster()] });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race).toEqual({
      teamRaceCode: 'Dwarf_BB2025',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [
        {
          name: 'Dwarf Blocker',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2025',
          tpPositionId: 929,
          characteristics: {
            move: 4,
            strength: 3,
            agility: 4,
            passing: 5,
            armour: 10,
          },
          skills: [],
          keywordCodes: [],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    });
  });

  it('unions a code appearing under several rules set folders', async () => {
    write('BB2020', {
      rosterMasters: [
        roster({ lineUpMasters: [lineman({ position: 'Dwarf Blocker' })] }),
      ],
    });
    write('BB2025', {
      rosterMasters: [
        roster({ lineUpMasters: [lineman({ position: 'Dwarf Runner' })] }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.rulesSets).toEqual(['BB2020', 'BB2025']);
    expect(
      race?.positions.map((entry) => [entry.rulesSet, entry.name]),
    ).toEqual([
      ['BB2020', 'Dwarf Blocker'],
      ['BB2025', 'Dwarf Runner'],
    ]);
  });

  it('flags a star player entry as isStar', async () => {
    write('BB2025', {
      rosterMasters: [roster()],
      starplayerMasters: [star()],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions).toContainEqual({
      name: 'Grim Ironjaw',
      isStar: true,
      isOfficial: true,
      rulesSet: 'BB2025',
      tpPositionId: 41,
      characteristics: {
        move: 6,
        strength: 4,
        agility: 3,
        passing: 5,
        armour: 9,
      },
      skills: [],
      keywordCodes: [100],
      positionTypes: undefined,
      isBigGuy: false,
      specialRuleName: undefined,
    });
  });

  it('carries an undefined tpPositionId when the official list has no numeric id', async () => {
    write('BB2025', {
      rosterMasters: [roster({ lineUpMasters: [lineman({ id: undefined })] })],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]).toBeDefined();
    expect(race?.positions[0]?.tpPositionId).toBeUndefined();
  });

  it('deduplicates a position repeated within one rules set', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({ lineUpMasters: [lineman(), lineman({ id: 930 })] }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions).toHaveLength(1);
    expect(race?.positions[0]?.tpPositionId).toBe(929);
  });

  it('keeps the same position name under two rules sets as two entries', async () => {
    for (const [rulesSet, armour] of [
      ['BB2020', 9],
      ['BB2025', 10],
    ] as [string, number][]) {
      write(rulesSet, {
        rosterMasters: [roster({ lineUpMasters: [lineman({ av: armour })] })],
      });
    }

    const race = await service.raceFor('Dwarf_BB2025');

    expect(
      race?.positions.map((entry) => [
        entry.rulesSet,
        entry.characteristics.armour,
      ]),
    ).toEqual([
      ['BB2020', 9],
      ['BB2025', 10],
    ]);
  });

  it('skips a malformed entry rather than throwing', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [
            lineman({ position: 'Bad Blocker', ma: 'slow' }),
            lineman(),
          ],
        }),
        roster({ teamRace: undefined, name: 'Nameless' }),
        'not an object',
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions.map((entry) => entry.name)).toEqual([
      'Dwarf Blocker',
    ]);
  });

  it('returns undefined when the teams directory does not exist', async () => {
    expect(await service.raceFor('Dwarf_BB2025')).toBeUndefined();
    expect(tpFiles.listTeamsRulesSets).toHaveBeenCalledWith('/data/tp');
  });

  it('keeps legacy rosters alongside the official ones', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({ teamRace: 'HighElf_BB2025_Legacy', teamRosterType: 1 }),
      ],
    });

    expect(await service.raceFor('HighElf_BB2025_Legacy')).not.toBeUndefined();
  });

  it('marks a legacy roster’s positions as not official', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({ teamRace: 'HighElf_BB2025_Legacy', teamRosterType: 1 }),
      ],
    });

    const race = await service.raceFor('HighElf_BB2025_Legacy');

    expect(race?.positions.map((entry) => entry.isOfficial)).toEqual([false]);
  });

  it.each([
    ['legacy first', [1, 0]],
    ['official first', [0, 1]],
  ])(
    'prefers an official roster’s characteristics over a legacy one for the same code and position (%s)',
    async (_name, order) => {
      write('BB2025', {
        rosterMasters: order.map((teamRosterType) =>
          roster({
            teamRosterType,
            lineUpMasters: [lineman({ av: teamRosterType === 0 ? 10 : 9 })],
          }),
        ),
      });

      const race = await service.raceFor('Dwarf_BB2025');

      expect(race?.rulesSets).toEqual(['BB2025']);
      expect(race?.positions).toHaveLength(1);
      expect(race?.positions[0]?.characteristics.armour).toBe(10);
      expect(race?.positions[0]?.isOfficial).toBe(true);
    },
  );

  it('ignores Secret Bowl and experimental rosters', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({ teamRace: 'Gnome_BB2025_SecretBowl', teamRosterType: 3 }),
        roster({ teamRace: 'Khemri_BB2025_Exp', teamRosterType: 4 }),
        roster(),
      ],
    });

    expect(await service.raceFor('Gnome_BB2025_SecretBowl')).toBeUndefined();
    expect(await service.raceFor('Khemri_BB2025_Exp')).toBeUndefined();
    expect(await service.raceFor('Dwarf_BB2025')).not.toBeUndefined();
  });

  it('includes the experimental Slann_BB2025 roster', async () => {
    write('BB2025', {
      rosterMasters: [roster({ teamRace: 'Slann_BB2025', teamRosterType: 4 })],
    });

    const race = await service.raceFor('Slann_BB2025');

    expect(race?.rulesSets).toEqual(['BB2025']);
    expect(race?.positions[0]?.isOfficial).toBe(false);
  });

  it('still ignores a Secret Bowl roster carrying the Slann_BB2025 code', async () => {
    write('BB2025', {
      rosterMasters: [roster({ teamRace: 'Slann_BB2025', teamRosterType: 3 })],
    });

    expect(await service.raceFor('Slann_BB2025')).toBeUndefined();
  });

  it('omits a star no bitmask makes available to the race', async () => {
    write('BB2025', {
      rosterMasters: [roster({ leagues: 2, teamSpecialRules: 4 })],
      starplayerMasters: [
        star({ availableLeagues: 1, availableTeamSpecialRules: 8 }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions.map((entry) => entry.name)).toEqual([
      'Dwarf Blocker',
    ]);
  });

  it('includes a star made available by a selectable team special rule', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          teamRace: 'Norse_BB2025',
          name: 'Norse',
          leagues: undefined,
          selectableLeagues: undefined,
          teamSpecialRules: 0,
          selectableTeamSpecialRules: 1024,
        }),
      ],
      starplayerMasters: [
        star({
          position: 'Max Spleenripper',
          availableLeagues: 0,
          availableTeamSpecialRules: 1024,
        }),
      ],
    });

    const race = await service.raceFor('Norse_BB2025');

    expect(race?.positions.map((entry) => entry.name)).toContain(
      'Max Spleenripper',
    );
  });

  it('includes a star made available by a selectable league', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({ leagues: 0, selectableLeagues: 256, teamSpecialRules: 0 }),
      ],
      starplayerMasters: [
        star({
          position: 'Deeproot Strongbranch',
          availableLeagues: 256,
          availableTeamSpecialRules: 0,
        }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions.map((entry) => entry.name)).toContain(
      'Deeproot Strongbranch',
    );
  });

  it('reads a rules set whose file has no starplayerMasters array', async () => {
    write('DB2021', {
      rosterMasters: [
        roster({ teamRace: 'CollegeOfFire', name: 'College of Fire' }),
      ],
      starplayerMasters: undefined,
    });

    const race = await service.raceFor('CollegeOfFire');

    expect(race?.raceName).toBe('College of Fire');
    expect(race?.positions).toHaveLength(1);
  });

  it('sets raceName to undefined when the roster carries no name', async () => {
    write('BB2025', { rosterMasters: [roster({ name: 42 })] });

    const race = await service.raceFor('Dwarf_BB2025');
    expect(race).toBeDefined();
    expect(race?.raceName).toBeUndefined();
  });

  it('skips a file whose JSON does not parse', async () => {
    teams.push({
      rulesSet: 'BB2025',
      name: FILE_NAME,
      body: new Error('Failed to parse TP file teams/BB2025: not json'),
    });

    expect(await service.raceFor('Dwarf_BB2025')).toBeUndefined();
  });

  it('rethrows a listing failure that is not a missing directory', async () => {
    tpFiles.listTeamsRulesSets.mockRejectedValue(
      Object.assign(new Error('ENOTDIR: not a directory'), {
        code: 'ENOTDIR',
      }),
    );

    await expect(service.raceFor('Dwarf_BB2025')).rejects.toThrow(/ENOTDIR/);
  });

  it('caches the index across multiple raceFor calls', async () => {
    write('BB2025', { rosterMasters: [roster()] });

    const first = await service.raceFor('Dwarf_BB2025');
    teams.length = 0;
    const second = await service.raceFor('Dwarf_BB2025');

    expect(second).toEqual(first);
    expect(tpFiles.listTeamsRulesSets).toHaveBeenCalledTimes(1);
  });

  it("reads each position entry's skill refs with their attribute values", async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          teamRace: 'goblin-25',
          name: 'Goblin',
          lineUpMasters: [
            lineman({
              position: 'Goblin Bruiser',
              skills: [
                { skillMasterId: 199 },
                {
                  skillMasterId: 278,
                  skillAttributeMaster: { value: '4+', type: 0 },
                },
              ],
            }),
          ],
        }),
      ],
    });

    const race = await service.raceFor('goblin-25');

    expect(race?.positions[0]?.skills).toEqual([
      { skillMasterId: 199, attributeValue: undefined },
      { skillMasterId: 278, attributeValue: '4+' },
    ]);
  });

  it("carries a star entry's own exclusive skill name", async () => {
    write('BB2025', {
      rosterMasters: [roster({ teamRace: 'goblin-25', name: 'Goblin' })],
      starplayerMasters: [
        star({
          position: 'Rodney Roachbait',
          specialRuleName: 'Catch of the Day',
          skills: [{ skillMasterId: 196 }],
        }),
      ],
    });

    const race = await service.raceFor('goblin-25');
    const starEntry = race?.positions.find((position) => position.isStar);

    expect(starEntry?.specialRuleName).toBe('Catch of the Day');
  });

  it('reports no skills for an entry whose skills array is missing', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          teamRace: 'goblin-25',
          name: 'Goblin',
          lineUpMasters: [
            lineman({ position: 'Goblin Bruiser', skills: undefined }),
          ],
        }),
      ],
    });

    const race = await service.raceFor('goblin-25');

    const position = defined(race?.positions[0]);
    expect(position.skills).toEqual([]);
    expect(position.specialRuleName).toBeUndefined();
  });

  it("reads a BB2025 entry's keyword codes from its race array", async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [lineman({ position: 'Zombie', race: [111, 110] })],
        }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([111, 110]);
  });

  it("decodes an entry's positionTypes bits into keyword codes", async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [
            // 6 = Runner (2) + Blitzer (4), as TP's "Dragon Prince" carries it.
            lineman({
              position: 'Dragon Prince',
              race: [101],
              positionTypes: 6,
            }),
          ],
        }),
      ],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([101, 2, 4]);
  });

  it('decodes the isBigGuy flag into the Big Guy keyword code', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [
            lineman({
              position: 'Mummy',
              race: [110],
              positionTypes: 32,
              isBigGuy: true,
            }),
          ],
        }),
      ],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([110, 32, 134]);
  });

  it('shows the raw positionTypes value and isBigGuy flag as TP carries them', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [
            lineman({
              position: 'Troll',
              race: [102],
              positionTypes: null,
              isBigGuy: true,
            }),
          ],
        }),
      ],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    const position = defined(race?.positions[0]);
    expect(position.positionTypes).toBeUndefined();
    expect(position.isBigGuy).toBe(true);
    expect(position.keywordCodes).toEqual([102, 134]);
  });

  it('reports no positional data for a pre-BB2025 entry carrying neither field', async () => {
    write('BB2020', {
      rosterMasters: [roster({ lineUpMasters: [lineman()] })],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    const position = defined(race?.positions[0]);
    expect(position.positionTypes).toBeUndefined();
    expect(position.isBigGuy).toBe(false);
    expect(position.keywordCodes).toEqual([]);
  });

  it('gives the Big Guy keyword code for a BB2020-shaped entry with isBigGuy but no race or positionTypes', async () => {
    // Real shape from BB2020 data (e.g. "Trained Troll", "Minotaur"):
    // isBigGuy true, no race array, no positionTypes.
    write('BB2020', {
      rosterMasters: [roster({ lineUpMasters: [lineman({ isBigGuy: true })] })],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.isBigGuy).toBe(true);
    expect(race?.positions[0]?.keywordCodes).toEqual([134]);
  });

  it('decodes a recognized positionTypes bit for a DB2021-shaped entry with no race or isBigGuy', async () => {
    // Real shape from DB2021 data: positionTypes carries a recognized bit,
    // no race array, no isBigGuy.
    write('DB2021', {
      rosterMasters: [
        roster({ lineUpMasters: [lineman({ positionTypes: 32 })] }),
      ],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([32]);
  });

  it('adds the Big Guy code for a DB2021-shaped entry with positionTypes bit 128 alone', async () => {
    // Real shape from DB2021 data: bit 128 is DB2021's own Big Guy signal, no
    // isBigGuy set.
    write('DB2021', {
      rosterMasters: [
        roster({ lineUpMasters: [lineman({ positionTypes: 128 })] }),
      ],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([134]);
  });

  it('adds the Big Guy code once for a DB2021-shaped entry with both positionTypes bit 128 and isBigGuy', async () => {
    write('DB2021', {
      rosterMasters: [
        roster({
          lineUpMasters: [lineman({ positionTypes: 128, isBigGuy: true })],
        }),
      ],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([134]);
  });

  it('yields no positional codes rather than throwing for a non-numeric positionTypes', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [lineman({ race: [100], positionTypes: 'blitzer' })],
        }),
      ],
      starplayerMasters: [],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    const position = defined(race?.positions[0]);
    expect(position.positionTypes).toBeUndefined();
    expect(position.keywordCodes).toEqual([100]);
  });

  it('reports no keyword codes for an entry with no race array', async () => {
    write('BB2025', { rosterMasters: [roster()] });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([]);
  });

  it('yields no keyword codes rather than throwing for a non-array race value', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({ lineUpMasters: [lineman({ race: 'not-an-array' })] }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([]);
  });

  it('ignores a roster whose team race code is empty', async () => {
    write('BB2025', { rosterMasters: [roster({ teamRace: '' })] });

    expect(await service.raceFor('')).toBeUndefined();
  });

  it('keeps the first official entry when an official roster repeats a position a legacy roster already held', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          teamRosterType: 1,
          lineUpMasters: [lineman({ id: 900 })],
        }),
        roster({
          teamRosterType: 0,
          lineUpMasters: [lineman({ id: 929 }), lineman({ id: 930 })],
        }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions.map((entry) => entry.tpPositionId)).toEqual([929]);
  });

  it('includes a star made available by a team special rule the race has', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          leagues: 0,
          selectableLeagues: 0,
          teamSpecialRules: 256,
          selectableTeamSpecialRules: 0,
        }),
      ],
      starplayerMasters: [
        star({
          position: 'Grim Ironjaw',
          availableLeagues: 0,
          availableTeamSpecialRules: 256,
        }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions.map((entry) => entry.name)).toContain(
      'Grim Ironjaw',
    );
  });

  it('carries the numeric positionTypes value and a non-empty specialRuleName as TP gives them', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [
            lineman({ positionTypes: 12, specialRuleName: 'Brawlin' }),
            lineman({
              id: 930,
              position: 'Dwarf Runner',
              specialRuleName: '',
            }),
          ],
        }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.positionTypes).toBe(12);
    expect(race?.positions[0]?.specialRuleName).toBe('Brawlin');
    expect(race?.positions[1]).toBeDefined();
    expect(race?.positions[1]?.specialRuleName).toBeUndefined();
  });

  it('keeps only the numeric entries of a race array as keyword codes', async () => {
    write('BB2025', {
      rosterMasters: [
        roster({
          lineUpMasters: [lineman({ race: [100, 'x', null, 101] })],
        }),
      ],
    });

    const race = await service.raceFor('Dwarf_BB2025');

    expect(race?.positions[0]?.keywordCodes).toEqual([100, 101]);
  });
});

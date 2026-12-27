import { ExternalSystemsImportService } from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ManualDataFile } from '../data-file/manual-data-file.schema';
import { ExternalSystemsProcessor } from './external-systems.processor';

function emptyData(): ManualDataFile {
  return {
    externalSystems: [],
    rulesSets: [],
    leagues: [],
    eras: [],
    races: [],
    positions: [],
    positionRulesSets: [],
    positionRulesSetSkills: [],
    positionRulesSetSkillCategories: [],
    skills: [],
    skillRulesSets: [],
    keywords: [],
    coaches: [],
    teams: [],
    competitions: [],
    sppAwardValues: [],
    advancementCosts: [],
    trophies: [],
    competitionGroups: [],
    trophyAwards: [],
    playerAdvancementOrders: [],
    incompletePlayerFills: [],
    lastingInjuryRepairs: [],
  };
}

describe('ExternalSystemsProcessor', () => {
  let processor: ExternalSystemsProcessor;
  let externalSystemsImport: MockProxy<ExternalSystemsImportService>;

  beforeEach(async () => {
    externalSystemsImport = mock<ExternalSystemsImportService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ExternalSystemsProcessor,
        {
          provide: ExternalSystemsImportService,
          useValue: externalSystemsImport,
        },
      ],
    }).compile();
    processor = moduleRef.get(ExternalSystemsProcessor);
  });

  it('collects every distinct system name from all sections and pairs', async () => {
    const seen: string[] = [];
    externalSystemsImport.upsertExternalSystem.mockImplementation((name) => {
      seen.push(name);
      return Promise.resolve(seen.length);
    });
    const data = emptyData();
    data.externalSystems = [
      { name: 'Explicit', category: 'imported_data_source' },
      { name: 'Name', category: 'bookkeeping' },
      { name: 'RulesSys', category: 'imported_data_source' },
      { name: 'LeagueSys', category: 'imported_data_source' },
      { name: 'BBL', category: 'imported_data_source' },
      { name: 'RS', category: 'imported_data_source' },
      { name: 'RaceEraSys', category: 'imported_data_source' },
      { name: 'RaceSys', category: 'imported_data_source' },
      { name: 'CoachSys', category: 'imported_data_source' },
    ];
    data.rulesSets = [
      { name: 'CRP', externalIds: [{ system: 'RulesSys', id: 'rs:crp' }] },
    ];
    data.leagues = [
      { name: 'EN', externalIds: [{ system: 'LeagueSys', id: 'lg:en' }] },
    ];
    data.coaches = [
      { name: 'Bob', externalIds: [{ system: 'Name', id: 'name:bob' }] },
    ];
    data.eras = [
      {
        name: 'E',
        league: { system: 'BBL', id: 'id:1' },
        rulesSets: [{ system: 'RS', id: 'name:crp' }],
        startDate: '2024-01-01',
        externalIds: [{ system: 'Name', id: 'name:e' }],
      },
    ];
    data.races = [
      {
        name: 'Orc',
        eras: [{ system: 'RaceEraSys', id: 'id:2' }],
        externalIds: [{ system: 'Name', id: 'name:orc' }],
      },
    ];
    data.teams = [
      {
        name: 'T',
        race: { system: 'RaceSys', id: 'id:9' },
        coach: { system: 'CoachSys', id: 'id:8' },
        eras: [{ system: 'BBL', id: 'id:1' }],
        externalIds: [{ system: 'Name', id: 'name:t' }],
      },
    ];

    const systemIds = await processor.bootstrap(data);

    expect(new Set(seen)).toEqual(
      new Set([
        'Explicit',
        'Name',
        'RulesSys',
        'LeagueSys',
        'BBL',
        'RS',
        'RaceEraSys',
        'RaceSys',
        'CoachSys',
      ]),
    );
    expect(systemIds.get('Name')).toBeDefined();
    expect(systemIds.get('Explicit')).toBeDefined();
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'BBL',
      'imported_data_source',
    );
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'Name',
      'bookkeeping',
    );
  });

  it('upserts each name once even when referenced many times', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [{ name: 'Name', category: 'bookkeeping' }];
    data.coaches = [
      { name: 'A', externalIds: [{ system: 'Name', id: 'name:a' }] },
      { name: 'B', externalIds: [{ system: 'Name', id: 'name:b' }] },
    ];

    await processor.bootstrap(data);

    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledTimes(1);
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'Name',
      'bookkeeping',
    );
  });

  it('collects position raceEras race and era system names', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [
      { name: 'RaceSys', category: 'imported_data_source' },
      { name: 'EraSys', category: 'imported_data_source' },
      { name: 'Name', category: 'bookkeeping' },
    ];
    data.positions = [
      {
        name: 'Zombie',
        isStarPlayer: false,
        raceEras: [
          {
            race: { system: 'RaceSys', id: 'id:1' },
            era: { system: 'EraSys', id: 'id:2' },
          },
        ],
        externalIds: [{ system: 'Name', id: 'name:zombie' }],
      },
    ];

    await processor.bootstrap(data);

    const names = externalSystemsImport.upsertExternalSystem.mock.calls.map(
      (c) => c[0],
    );
    expect(names).toContain('RaceSys');
    expect(names).toContain('EraSys');
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'RaceSys',
      'imported_data_source',
    );
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'EraSys',
      'imported_data_source',
    );
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'Name',
      'bookkeeping',
    );
  });

  it('upserts a declared NAF system with its declared category', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [
      { name: 'NAF', category: 'referenced_not_imported' },
    ];
    data.coaches = [
      { name: 'A', externalIds: [{ system: 'NAF', id: 'naf:1' }] },
    ];

    await processor.bootstrap(data);

    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'NAF',
      'referenced_not_imported',
    );
  });

  it('throws when a referenced system is not declared in externalSystems', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.coaches = [
      { name: 'A', externalIds: [{ system: 'Undeclared', id: 'id:1' }] },
    ];

    await expect(processor.bootstrap(data)).rejects.toThrow(
      'External system "Undeclared" is referenced but not declared in externalSystems',
    );
    expect(externalSystemsImport.upsertExternalSystem).not.toHaveBeenCalled();
  });

  it('throws when the same system is declared with conflicting categories', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [
      { name: 'Name', category: 'bookkeeping' },
      { name: 'Name', category: 'imported_data_source' },
    ];

    await expect(processor.bootstrap(data)).rejects.toThrow(
      'External system "Name" is declared with conflicting categories: "bookkeeping" and "imported_data_source"',
    );
    expect(externalSystemsImport.upsertExternalSystem).not.toHaveBeenCalled();
  });

  it('propagates an upsert failure', async () => {
    externalSystemsImport.upsertExternalSystem.mockRejectedValue(
      new Error('api down'),
    );
    const data = emptyData();
    data.externalSystems = [{ name: 'Name', category: 'bookkeeping' }];
    data.coaches = [
      { name: 'A', externalIds: [{ system: 'Name', id: 'name:a' }] },
    ];

    await expect(processor.bootstrap(data)).rejects.toThrow('api down');
  });

  it('bootstraps the systems a competition references', async () => {
    const seen: string[] = [];
    externalSystemsImport.upsertExternalSystem.mockImplementation((name) => {
      seen.push(name);
      return Promise.resolve(seen.length);
    });
    const data = emptyData();
    data.externalSystems = [
      { name: 'CompSys', category: 'imported_data_source' },
      { name: 'CompEraSys', category: 'imported_data_source' },
    ];
    data.competitions = [
      {
        name: 'Major Season 12',
        type: 'season',
        era: { system: 'CompEraSys', id: 'era:1' },
        externalIds: [{ system: 'CompSys', id: 'comp:1' }],
      },
    ];

    const systemIds = await processor.bootstrap(data);

    expect(systemIds.keys().toArray().sort()).toEqual([
      'CompEraSys',
      'CompSys',
    ]);
  });

  // A rename-only overlay (see "Upserts overlay, they do not replace" in
  // docs/api/imports.md) legitimately omits a cross-reference field like
  // league/race/coach/era, since the payload only renames a row rather than
  // relinking it. An absent ref has nothing to resolve against another
  // entity, so it simply contributes no system name to collect — it must be
  // skipped by `addIfPresent`, not dereferenced.
  it('skips absent cross-reference fields when collecting system names', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [{ name: 'Name', category: 'bookkeeping' }];
    data.eras = [
      {
        name: 'Renamed Era',
        rulesSets: [],
        externalIds: [{ system: 'Name', id: 'name:renamed-era' }],
      },
    ];
    data.teams = [
      {
        name: 'Renamed Team',
        eras: [],
        externalIds: [{ system: 'Name', id: 'name:renamed-team' }],
      },
    ];
    data.competitions = [
      {
        name: 'Renamed Competition',
        externalIds: [{ system: 'Name', id: 'name:renamed-competition' }],
      },
    ];

    const systemIds = await processor.bootstrap(data);

    expect(systemIds.keys().toArray()).toEqual(['Name']);
  });

  it('bootstraps the systems an sppAwardValues entry references', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [
      { name: 'RulesSys', category: 'imported_data_source' },
      { name: 'RaceSys', category: 'imported_data_source' },
    ];
    data.sppAwardValues = [
      {
        rulesSet: { system: 'RulesSys', id: 'rs:crp' },
        race: { system: 'RaceSys', id: 'id:9' },
        actionType: 'touchdown',
        sppValue: 3,
      },
    ];

    const systemIds = await processor.bootstrap(data);

    expect(systemIds.keys().toArray().sort()).toEqual(['RaceSys', 'RulesSys']);
  });

  it('throws when a positionRulesSetSkillCategories entry references an undeclared system', async () => {
    const data = emptyData();
    data.positionRulesSetSkillCategories = [
      {
        position: { system: 'PosSys', id: 'Human: Lineman' },
        rulesSet: { system: 'RulesSys', id: 'rs:crp' },
        primary: ['general'],
        secondary: [],
      },
    ];

    await expect(processor.bootstrap(data)).rejects.toThrow(
      'External system "PosSys" is referenced but not declared in externalSystems',
    );
  });

  it('throws when an advancementCosts entry references an undeclared system', async () => {
    const data = emptyData();
    data.advancementCosts = [
      {
        rulesSet: { system: 'RulesSys', id: 'rs:crp' },
        advancementNumber: 1,
        advancementKind: 'table_roll',
        sppCost: 6,
      },
    ];

    await expect(processor.bootstrap(data)).rejects.toThrow(
      'External system "RulesSys" is referenced but not declared in externalSystems',
    );
  });

  it('bootstraps the league and skill systems an advancementCosts entry references', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [
      { name: 'RulesSys', category: 'bookkeeping' },
      { name: 'LeagueSys', category: 'imported_data_source' },
      { name: 'SkillSys', category: 'bookkeeping' },
    ];
    data.advancementCosts = [
      {
        rulesSet: { system: 'RulesSys', id: 'CRP' },
        league: { system: 'LeagueSys', id: 'tLoEG' },
        advancementNumber: 7,
        advancementKind: 'granted_skill',
        skill: { system: 'SkillSys', id: 'Fan Favourite' },
        sppCost: 125,
      },
    ];

    const systemIds = await processor.bootstrap(data);

    expect(systemIds.keys().toArray().sort()).toEqual([
      'LeagueSys',
      'RulesSys',
      'SkillSys',
    ]);
  });

  it('bootstraps a system referenced only from keywords', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [
      { name: 'tourplay.net', category: 'imported_data_source' },
    ];
    data.keywords = [
      {
        name: 'Goblin',
        kind: 'species',
        externalIds: [{ system: 'tourplay.net', id: '111' }],
      },
    ];

    const systemIds = await processor.bootstrap(data);

    expect(systemIds.keys().toArray()).toEqual(['tourplay.net']);
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledWith(
      'tourplay.net',
      'imported_data_source',
    );
  });

  describe('incompletePlayerFills', () => {
    function dataWithFill(systems: string[]): ManualDataFile {
      const data = emptyData();
      data.externalSystems = systems.map((name) => ({
        name,
        category: 'imported_data_source' as const,
      }));
      data.incompletePlayerFills = [
        {
          player: { system: 'tourplay.net', id: '1' },
          status: 'active',
          characteristics: { ma: 6, st: 3, ag: 3, pa: 4, av: 8 },
          sppTotal: 0,
          unspentSpp: 0,
          startingSkills: [
            { system: 'BareSkillSys', id: 'a' },
            {
              skill: { system: 'WrappedSkillSys', id: 'b' },
              attributeValue: '+1',
            },
          ],
          advancements: [
            { skill: { system: 'AdvSkillSys', id: 'c' } },
            { characteristic: 'MA' },
          ],
        },
      ];
      return data;
    }

    it.each(['tourplay.net', 'BareSkillSys', 'WrappedSkillSys', 'AdvSkillSys'])(
      'throws when a fill references %s without declaring it',
      async (missing) => {
        const all = [
          'tourplay.net',
          'BareSkillSys',
          'WrappedSkillSys',
          'AdvSkillSys',
        ];
        const data = dataWithFill(all.filter((name) => name !== missing));
        externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);

        await expect(processor.bootstrap(data)).rejects.toThrow(
          `External system "${missing}" is referenced but not declared`,
        );
      },
    );

    it('bootstraps the systems a fully declared fill references', async () => {
      externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
      const data = dataWithFill([
        'tourplay.net',
        'BareSkillSys',
        'WrappedSkillSys',
        'AdvSkillSys',
      ]);

      const systemIds = await processor.bootstrap(data);

      expect(systemIds.keys().toArray().sort()).toEqual([
        'AdvSkillSys',
        'BareSkillSys',
        'WrappedSkillSys',
        'tourplay.net',
      ]);
    });
  });

  describe('lastingInjuryRepairs', () => {
    function dataWithRepair(systems: string[]): ManualDataFile {
      const data = emptyData();
      data.externalSystems = systems.map((name) => ({
        name,
        category: 'imported_data_source' as const,
      }));
      data.lastingInjuryRepairs = [
        { player: { system: 'tourplay.net', id: '1' } },
      ];
      return data;
    }

    it('throws when a repair references tourplay.net without declaring it', async () => {
      externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);

      await expect(processor.bootstrap(dataWithRepair([]))).rejects.toThrow(
        'External system "tourplay.net" is referenced but not declared',
      );
    });

    it('bootstraps the system a declared repair references', async () => {
      externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);

      const systemIds = await processor.bootstrap(
        dataWithRepair(['tourplay.net']),
      );

      expect(systemIds.keys().toArray()).toEqual(['tourplay.net']);
    });
  });

  describe('systems referenced only from a single field', () => {
    const missing = { system: 'Missing', id: 'id:1' };
    const cases: [string, (data: ManualDataFile) => void][] = [
      [
        'rulesSets externalIds',
        (d) => {
          d.rulesSets = [{ name: 'CRP', externalIds: [missing] }];
        },
      ],
      [
        'leagues externalIds',
        (d) => {
          d.leagues = [{ name: 'EN', externalIds: [missing] }];
        },
      ],
      [
        'eras externalIds',
        (d) => {
          d.eras = [
            {
              name: 'E',
              startDate: '2024-01-01',
              rulesSets: [],
              externalIds: [missing],
            },
          ];
        },
      ],
      [
        'eras league',
        (d) => {
          d.eras = [
            {
              name: 'E',
              startDate: '2024-01-01',
              league: missing,
              rulesSets: [],
              externalIds: [],
            },
          ];
        },
      ],
      [
        'eras rulesSets',
        (d) => {
          d.eras = [
            {
              name: 'E',
              startDate: '2024-01-01',
              rulesSets: [missing],
              externalIds: [],
            },
          ];
        },
      ],
      [
        'races externalIds',
        (d) => {
          d.races = [{ name: 'Orc', eras: [], externalIds: [missing] }];
        },
      ],
      [
        'races eras',
        (d) => {
          d.races = [{ name: 'Orc', eras: [missing], externalIds: [] }];
        },
      ],
      [
        'positions externalIds',
        (d) => {
          d.positions = [
            {
              name: 'Zombie',
              isStarPlayer: false,
              raceEras: [],
              externalIds: [missing],
            },
          ];
        },
      ],
      [
        'positions raceEras race',
        (d) => {
          d.positions = [
            {
              name: 'Zombie',
              isStarPlayer: false,
              raceEras: [{ race: missing, era: { system: 'Name', id: 'e' } }],
              externalIds: [],
            },
          ];
        },
      ],
      [
        'positions raceEras era',
        (d) => {
          d.positions = [
            {
              name: 'Zombie',
              isStarPlayer: false,
              raceEras: [{ race: { system: 'Name', id: 'r' }, era: missing }],
              externalIds: [],
            },
          ];
        },
      ],
      [
        'coaches externalIds',
        (d) => {
          d.coaches = [{ name: 'Bob', externalIds: [missing] }];
        },
      ],
      [
        'teams externalIds',
        (d) => {
          d.teams = [{ name: 'T', eras: [], externalIds: [missing] }];
        },
      ],
      [
        'teams race',
        (d) => {
          d.teams = [{ name: 'T', race: missing, eras: [], externalIds: [] }];
        },
      ],
      [
        'teams coach',
        (d) => {
          d.teams = [{ name: 'T', coach: missing, eras: [], externalIds: [] }];
        },
      ],
      [
        'teams eras',
        (d) => {
          d.teams = [{ name: 'T', eras: [missing], externalIds: [] }];
        },
      ],
      [
        'teams era externalIds',
        (d) => {
          d.teams = [
            {
              name: 'T',
              eras: [{ system: 'Name', id: 'e', externalIds: [missing] }],
              externalIds: [],
            },
          ];
        },
      ],
      [
        'competitions externalIds',
        (d) => {
          d.competitions = [{ name: 'C', externalIds: [missing] }];
        },
      ],
      [
        'competitions era',
        (d) => {
          d.competitions = [{ name: 'C', era: missing, externalIds: [] }];
        },
      ],
      [
        'sppAwardValues rulesSet',
        (d) => {
          d.sppAwardValues = [
            { rulesSet: missing, actionType: 'touchdown', sppValue: 3 },
          ];
        },
      ],
      [
        'sppAwardValues race',
        (d) => {
          d.sppAwardValues = [
            {
              rulesSet: { system: 'Name', id: 'rs' },
              race: missing,
              actionType: 'touchdown',
              sppValue: 3,
            },
          ];
        },
      ],
      [
        'positionRulesSetSkillCategories rulesSet',
        (d) => {
          d.positionRulesSetSkillCategories = [
            {
              position: { system: 'Name', id: 'p' },
              rulesSet: missing,
              primary: ['general'],
              secondary: [],
            },
          ];
        },
      ],
      [
        'advancementCosts league',
        (d) => {
          d.advancementCosts = [
            {
              rulesSet: { system: 'Name', id: 'rs' },
              league: missing,
              advancementNumber: 1,
              advancementKind: 'table_roll',
              sppCost: 6,
            },
          ];
        },
      ],
      [
        'advancementCosts skill',
        (d) => {
          d.advancementCosts = [
            {
              rulesSet: { system: 'Name', id: 'rs' },
              advancementNumber: 7,
              advancementKind: 'granted_skill',
              skill: missing,
              sppCost: 125,
            },
          ];
        },
      ],
      [
        'keywords externalIds',
        (d) => {
          d.keywords = [
            { name: 'Goblin', kind: 'species', externalIds: [missing] },
          ];
        },
      ],
    ];

    it.each(cases)(
      'throws when %s references an undeclared system',
      async (_field, arrange) => {
        externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
        const data = emptyData();
        data.externalSystems = [{ name: 'Name', category: 'bookkeeping' }];
        arrange(data);

        await expect(processor.bootstrap(data)).rejects.toThrow(
          'External system "Missing" is referenced but not declared in externalSystems',
        );
      },
    );
  });

  it('accepts the same system declared twice with the same category', async () => {
    externalSystemsImport.upsertExternalSystem.mockResolvedValue(1);
    const data = emptyData();
    data.externalSystems = [
      { name: 'Name', category: 'bookkeeping' },
      { name: 'Name', category: 'bookkeeping' },
    ];

    const systemIds = await processor.bootstrap(data);

    expect(systemIds.keys().toArray()).toEqual(['Name']);
    expect(externalSystemsImport.upsertExternalSystem).toHaveBeenCalledTimes(1);
  });
});

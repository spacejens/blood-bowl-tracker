import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import { ManualDataFileSchema } from './manual-data-file.schema';

describe('ManualDataFileSchema', () => {
  it('accepts an empty object and fills every section with an empty array', () => {
    const result = ManualDataFileSchema.parse({});
    expect(result).toEqual({
      externalSystems: [],
      rulesSets: [],
      skills: [],
      skillRulesSets: [],
      keywords: [],
      leagues: [],
      eras: [],
      races: [],
      positions: [],
      positionRulesSets: [],
      positionRulesSetSkills: [],
      positionRulesSetSkillCategories: [],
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
    });
  });

  it('accepts a player advancement order of skills and characteristics', () => {
    const parsed = ManualDataFileSchema.parse({
      playerAdvancementOrders: [
        {
          player: { system: 'tourplay.net', id: '586220' },
          advancements: [
            { skill: { system: 'Name', id: 'Block' } },
            { characteristic: 'AG' },
            {
              skill: { system: 'Name', id: 'Hatred' },
              attributeValue: 'Dwarf',
            },
          ],
        },
      ],
    });
    expect(parsed.playerAdvancementOrders[0]?.advancements).toHaveLength(3);
  });

  it('accepts an entry with no advancements', () => {
    const parsed = ManualDataFileSchema.parse({
      playerAdvancementOrders: [
        {
          player: { system: 'tloeg.bbleague.se', id: '3066' },
          advancements: [],
        },
      ],
    });

    expect(parsed.playerAdvancementOrders[0]?.advancements).toEqual([]);
  });

  it('rejects an advancement naming both a skill and a characteristic', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        playerAdvancementOrders: [
          {
            player: { system: 'tourplay.net', id: '586220' },
            advancements: [
              { skill: { system: 'Name', id: 'Block' }, characteristic: 'AG' },
            ],
          },
        ],
      }),
    ).toThrow();
  });

  it('accepts a trophy-award entry naming its trophy by curated name', () => {
    const parsed = ManualDataFileSchema.parse({
      trophyAwards: [
        {
          trophy: 'Season MVP',
          competition: { system: 'tloeg.bbleague.se', id: '10' },
          player: { system: 'tloeg.bbleague.se', id: '388' },
        },
      ],
    });
    expect(parsed.trophyAwards[0]?.trophy).toBe('Season MVP');
  });

  it('accepts an optional grantedSkill reference on a trophy award', () => {
    const parsed = ManualDataFileSchema.parse({
      trophyAwards: [
        {
          trophy: 'Gudarnas F\u00f6rk\u00e4mpe',
          competition: { system: 'tloeg.bbleague.se', id: '21' },
          player: { system: 'tloeg.bbleague.se', id: '127' },
          grantedSkill: { system: 'Name', id: 'Disturbing Presence' },
        },
        {
          trophy: 'Season MVP',
          competition: { system: 'tloeg.bbleague.se', id: '10' },
          player: { system: 'tloeg.bbleague.se', id: '388' },
        },
      ],
    });
    expect(parsed.trophyAwards[0]?.grantedSkill).toEqual({
      system: 'Name',
      id: 'Disturbing Presence',
    });
    expect(defined(parsed.trophyAwards[1]).grantedSkill).toBeUndefined();
  });

  it('defaults a trophy\u2019s eligible positions to an empty array', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Top Scorer',
          recipientKind: 'player',
          awardRuleKind: 'max_count',
          externalIds: [{ system: 'tloeg.bbleague.se', id: 'Top Scorer' }],
        },
      ],
    });
    expect(parsed.trophies[0]?.awardRuleEligiblePositions).toEqual([]);
  });

  it('accepts a trophy restricted to specific positions by Name id', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Bierhallenführer',
          recipientKind: 'player',
          awardRuleKind: 'max_spp_sum',
          awardRuleEligiblePositions: [
            'Ogre: Ogre Blocker',
            'Ogre: Ogre Runt Punter',
          ],
          externalIds: [
            { system: 'tloeg.bbleague.se', id: 'Bierhallenführer' },
          ],
        },
      ],
    });
    expect(parsed.trophies[0]?.awardRuleEligiblePositions).toEqual([
      'Ogre: Ogre Blocker',
      'Ogre: Ogre Runt Punter',
    ]);
  });

  it('rejects a trophy-award entry missing its player', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        trophyAwards: [
          {
            trophy: 'Season MVP',
            competition: { system: 'tloeg.bbleague.se', id: '10' },
          },
        ],
      }),
    ).toThrow();
  });

  it('accepts a position/rules-set characteristics entry', () => {
    const parsed = ManualDataFileSchema.parse({
      positionRulesSets: [
        {
          position: { system: 'Name', id: 'Zombie Lineman' },
          rulesSet: { system: 'Name', id: 'BB2025' },
          move: 4,
          strength: 3,
          agility: 4,
          passing: 5,
          armour: 9,
        },
      ],
    });
    expect(parsed.positionRulesSets[0]?.passing).toBe(5);
  });

  it('defaults the positionRulesSets section to empty', () => {
    expect(ManualDataFileSchema.parse({}).positionRulesSets).toEqual([]);
  });

  it('accepts a characteristics entry that omits passing', () => {
    const parsed = ManualDataFileSchema.parse({
      positionRulesSets: [
        {
          position: { system: 'Name', id: 'Bodyguard' },
          rulesSet: { system: 'Name', id: 'CRP' },
          move: 6,
          strength: 3,
          agility: 3,
          armour: 8,
        },
      ],
    });
    expect(defined(parsed.positionRulesSets[0]).passing).toBeUndefined();
  });

  it('rejects a characteristics entry whose passing is null', () => {
    const result = ManualDataFileSchema.safeParse({
      positionRulesSets: [
        {
          position: { system: 'Name', id: 'p' },
          rulesSet: { system: 'Name', id: 'r' },
          move: 6,
          strength: 3,
          agility: 3,
          passing: null,
          armour: 8,
        },
      ],
    });

    expect(result.error?.issues[0]?.path).toEqual([
      'positionRulesSets',
      0,
      'passing',
    ]);
  });

  it('rejects a characteristics entry with no rules set', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        positionRulesSets: [
          {
            position: { system: 'Name', id: 'Zombie Lineman' },
            move: 4,
            strength: 3,
            agility: 4,
            armour: 9,
          },
        ],
      }),
    ).toThrow();
  });

  it('accepts a mixed file with an era plus its race and position', () => {
    const parsed = ManualDataFileSchema.parse({
      eras: [
        {
          name: 'Season 12',
          league: { system: 'Name', id: 'name:my-league' },
          rulesSets: [{ system: 'Name', id: 'name:crp' }],
          startDate: '2024-01-01',
          externalIds: [{ system: 'Name', id: 'name:season-12' }],
        },
      ],
      races: [
        {
          name: 'Necromantic Horror',
          eras: [{ system: 'Name', id: 'name:season-12' }],
          externalIds: [
            { system: 'BBL', id: 'id:47' },
            { system: 'Name', id: 'name:necromantic-horror' },
          ],
        },
      ],
      positions: [
        {
          name: 'Zombie',
          isStarPlayer: false,
          raceEras: [
            {
              race: { system: 'Name', id: 'name:necromantic-horror' },
              era: { system: 'Name', id: 'name:season-12' },
            },
          ],
          externalIds: [{ system: 'Name', id: 'name:zombie' }],
        },
      ],
    });
    expect(defined(parsed.eras[0]).endDate).toBeUndefined();
    expect(parsed.races[0]?.eras).toHaveLength(1);
    expect(parsed.positions[0]?.raceEras).toHaveLength(1);
  });

  it('accepts a rules set declaring its characteristic formats', () => {
    const parsed = ManualDataFileSchema.parse({
      rulesSets: [
        {
          name: 'BB2020',
          moveFormat: 'bare',
          strengthFormat: 'bare',
          agilityFormat: 'plus',
          passingFormat: 'plus',
          armourFormat: 'plus',
          externalIds: [{ system: 'Name', id: 'BB2020' }],
        },
      ],
    });
    expect(parsed.rulesSets[0]?.agilityFormat).toBe('plus');
  });

  it('rejects an unknown characteristic format', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        rulesSets: [
          {
            name: 'BB2020',
            agilityFormat: 'star',
            externalIds: [{ system: 'Name', id: 'BB2020' }],
          },
        ],
      }),
    ).toThrow();
  });

  it('defaults races.eras and positions.raceEras to empty arrays', () => {
    const parsed = ManualDataFileSchema.parse({
      races: [
        {
          name: 'Amazon',
          externalIds: [{ system: 'Name', id: 'name:amazon' }],
        },
      ],
      positions: [
        {
          name: 'Blitzer',
          isStarPlayer: false,
          externalIds: [{ system: 'Name', id: 'name:blitzer' }],
        },
      ],
    });
    expect(parsed.races[0]?.eras).toEqual([]);
    expect(parsed.positions[0]?.raceEras).toEqual([]);
  });

  it('rejects an entry with no external IDs', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        coaches: [{ name: 'Bob', externalIds: [] }],
      }),
    ).toThrow();
  });

  it('rejects an external ref missing system or id', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        leagues: [{ name: 'L', externalIds: [{ system: 'Name' }] }],
      }),
    ).toThrow();
  });

  it('rejects a non-ISO startDate on an era', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        eras: [
          {
            name: 'E',
            league: { system: 'Name', id: 'name:l' },
            rulesSets: [{ system: 'Name', id: 'name:crp' }],
            startDate: '01-01-2024',
            externalIds: [{ system: 'Name', id: 'name:e' }],
          },
        ],
      }),
    ).toThrow();
  });

  it('rejects an unknown top-level section key', () => {
    expect(() => ManualDataFileSchema.parse({ players: [] })).toThrow();
  });

  it('accepts a competition with its era reference and type', () => {
    const parsed = ManualDataFileSchema.parse({
      competitions: [
        {
          name: 'Major Season 12',
          type: 'season',
          era: { system: 'Name', id: 'name:season-12' },
          externalIds: [
            { system: 'BBL', id: 'id:35' },
            { system: 'Name', id: 'name:season-12-comp' },
          ],
        },
      ],
    });
    expect(parsed.competitions[0]?.type).toBe('season');
    expect(parsed.competitions[0]?.era).toEqual({
      system: 'Name',
      id: 'name:season-12',
    });
    expect(parsed.competitions[0]?.externalIds).toHaveLength(2);
  });

  it('rejects a competition with an unknown type', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        competitions: [
          {
            name: 'C',
            type: 'tournament',
            era: { system: 'Name', id: 'name:e' },
            externalIds: [{ system: 'Name', id: 'name:c' }],
          },
        ],
      }),
    ).toThrow();
  });

  it('accepts a competition with its start and end dates', () => {
    const parsed = ManualDataFileSchema.parse({
      competitions: [
        {
          name: 'Major Season 1',
          type: 'season',
          era: { system: 'Name', id: 'First era' },
          startDate: '2011-09-09',
          endDate: '2011-12-18',
          externalIds: [{ system: 'tloeg.bbleague.se', id: '1' }],
        },
      ],
    });
    expect(parsed.competitions[0]?.startDate).toBe('2011-09-09');
    expect(parsed.competitions[0]?.endDate).toBe('2011-12-18');
  });

  it('rejects a competition whose start date is not an ISO date', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        competitions: [
          {
            name: 'C',
            startDate: '9 September 2011',
            externalIds: [{ system: 'Name', id: 'name:c' }],
          },
        ],
      }),
    ).toThrow();
  });

  it('accepts an explicit null endDate on a competition, to clear a stored end date', () => {
    const parsed = ManualDataFileSchema.parse({
      competitions: [
        {
          name: 'Ongoing Cup',
          endDate: null,
          externalIds: [{ system: 'Name', id: 'name:ongoing-cup' }],
        },
      ],
    });
    expect(defined(parsed.competitions[0]).endDate).toBeNull();
  });

  it('rejects a competition whose end date is not an ISO date', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        competitions: [
          {
            name: 'C',
            endDate: '18 December 2011',
            externalIds: [{ system: 'Name', id: 'name:c' }],
          },
        ],
      }),
    ).toThrow();
  });

  it('accepts a rename-only competition entry with no era and no type', () => {
    const parsed = ManualDataFileSchema.parse({
      competitions: [
        {
          name: 'Major Season 12',
          externalIds: [{ system: 'tloeg.bbleague.se', id: '35' }],
        },
      ],
    });
    const competition = defined(parsed.competitions[0]);
    expect(competition.era).toBeUndefined();
    expect(competition.type).toBeUndefined();
    expect(competition.startDate).toBeUndefined();
    expect(competition.endDate).toBeUndefined();
  });

  it('accepts a rename-only era entry with no league, rules sets or dates', () => {
    const parsed = ManualDataFileSchema.parse({
      eras: [
        {
          name: 'First era',
          externalIds: [{ system: 'Name', id: 'First era' }],
        },
      ],
    });
    const era = defined(parsed.eras[0]);
    expect(era.league).toBeUndefined();
    expect(era.startDate).toBeUndefined();
    expect(era.rulesSets).toEqual([]);
  });

  it('accepts an explicit null endDate on an era, to clear a stored end date', () => {
    const parsed = ManualDataFileSchema.parse({
      eras: [
        {
          name: 'Reopened era',
          endDate: null,
          externalIds: [{ system: 'Name', id: 'Reopened era' }],
        },
      ],
    });
    expect(defined(parsed.eras[0]).endDate).toBeNull();
  });

  it('accepts a rename-only team entry with no race or coach', () => {
    const parsed = ManualDataFileSchema.parse({
      teams: [
        { name: 'Renamed Team', externalIds: [{ system: 'Name', id: 'rt' }] },
      ],
    });
    const team = defined(parsed.teams[0]);
    expect(team.race).toBeUndefined();
    expect(team.coach).toBeUndefined();
  });

  it('accepts a position entry with no isStarPlayer flag', () => {
    const parsed = ManualDataFileSchema.parse({
      positions: [
        { name: 'Blitzer', externalIds: [{ system: 'Name', id: 'blitzer' }] },
      ],
    });
    expect(defined(parsed.positions[0]).isStarPlayer).toBeUndefined();
  });

  it('still requires a name on every entry — it is the entry label used in errors', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        coaches: [{ externalIds: [{ system: 'Name', id: 'bob' }] }],
      }),
    ).toThrow();
  });

  it('parses an sppAwardValues section with a baseline and an override entry', () => {
    const parsed = ManualDataFileSchema.parse({
      sppAwardValues: [
        {
          rulesSet: { system: 'Name', id: 'CRP' },
          actionType: 'touchdown',
          sppValue: 3,
        },
        {
          rulesSet: { system: 'Name', id: 'BB2025' },
          race: { system: 'tloeg.bbleague.se', id: '16' },
          actionType: 'touchdown',
          sppValue: 2,
        },
      ],
    });

    expect(parsed.sppAwardValues).toHaveLength(2);
    expect(defined(parsed.sppAwardValues[0]).race).toBeUndefined();
    expect(parsed.sppAwardValues[1]?.race).toEqual({
      system: 'tloeg.bbleague.se',
      id: '16',
    });
  });

  it('defaults sppAwardValues to an empty array', () => {
    expect(ManualDataFileSchema.parse({}).sppAwardValues).toEqual([]);
  });

  it('rejects an sppAwardValues entry whose action type earns no SPP', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        sppAwardValues: [
          {
            rulesSet: { system: 'Name', id: 'CRP' },
            actionType: 'foul',
            sppValue: 0,
          },
        ],
      }),
    ).toThrow();
  });

  it('parses an advancementCosts section', () => {
    const entry = {
      rulesSet: { system: 'Name', id: 'CRP' },
      advancementNumber: 1,
      advancementKind: 'table_roll',
      sppCost: 6,
    };

    expect(
      ManualDataFileSchema.parse({ advancementCosts: [entry] })
        .advancementCosts,
    ).toEqual([entry]);
  });

  it('parses an advancementCosts entry naming a league and a granted skill', () => {
    const entry = {
      rulesSet: { system: 'Name', id: 'CRP' },
      league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
      advancementNumber: 7,
      advancementKind: 'granted_skill',
      skill: { system: 'Name', id: 'Fan Favourite' },
      sppCost: 125,
    };

    expect(
      ManualDataFileSchema.parse({ advancementCosts: [entry] })
        .advancementCosts,
    ).toEqual([entry]);
  });

  it('defaults advancementCosts to an empty array', () => {
    expect(ManualDataFileSchema.parse({}).advancementCosts).toEqual([]);
  });

  it.each([
    'table_roll',
    'random_primary_skill',
    'chosen_primary_skill',
    'random_secondary_skill',
    'chosen_secondary_skill',
    'random_characteristic',
  ])('accepts an advancementCosts entry of kind %s', (advancementKind) => {
    const entry = {
      rulesSet: { system: 'Name', id: 'BB2020' },
      advancementNumber: 1,
      advancementKind,
      sppCost: 6,
    };

    expect(
      ManualDataFileSchema.parse({ advancementCosts: [entry] })
        .advancementCosts,
    ).toEqual([entry]);
  });

  it.each([
    ['an unknown advancement kind', { advancementKind: 'skill' }],
    ['a zero advancement number', { advancementNumber: 0 }],
    ['a negative SPP cost', { sppCost: -6 }],
    ['a zero SPP cost', { sppCost: 0 }],
  ])('rejects an advancementCosts entry with %s', (_label, override) => {
    expect(() =>
      ManualDataFileSchema.parse({
        advancementCosts: [
          {
            rulesSet: { system: 'Name', id: 'CRP' },
            advancementNumber: 1,
            advancementKind: 'table_roll',
            sppCost: 6,
            ...override,
          },
        ],
      }),
    ).toThrow();
  });

  it('accepts a team trophy with a description and one external id', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Chaos Cup',
          recipientKind: 'team',
          description: 'The team that wins after four matches.',
          awardRuleKind: 'direct_source',
          awardProcedure: 'Taken from the season standings.',
          externalIds: [{ system: 'tloeg.bbleague.se', id: 'Chaos Cup' }],
        },
      ],
    });
    expect(parsed.trophies[0]?.recipientKind).toBe('team');
    expect(parsed.trophies[0]?.description).toBe(
      'The team that wins after four matches.',
    );
  });

  it('rejects a trophy with an empty externalIds array', () => {
    const parsed = ManualDataFileSchema.safeParse({
      trophies: [
        { name: 'Ogretoberfest', recipientKind: 'team', externalIds: [] },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects a trophy that omits externalIds', () => {
    const parsed = ManualDataFileSchema.safeParse({
      trophies: [{ name: 'Ogretoberfest', recipientKind: 'team' }],
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts a player trophy with no description', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Season MVP',
          recipientKind: 'player',
          awardRuleKind: 'manual',
          awardProcedure: 'Voted on by all coaches.',
          externalIds: [{ system: 'tloeg.bbleague.se', id: 'Season MVP' }],
        },
      ],
    });
    expect(defined(parsed.trophies[0]).description).toBeUndefined();
  });

  it('rejects a trophy with an unknown recipient kind', () => {
    const parsed = ManualDataFileSchema.safeParse({
      trophies: [
        {
          name: 'Nope',
          recipientKind: 'coach',
          externalIds: [{ system: 'tloeg.bbleague.se', id: 'Nope' }],
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects a trophy with no recipient kind', () => {
    const parsed = ManualDataFileSchema.safeParse({
      trophies: [
        {
          name: 'Nope',
          externalIds: [{ system: 'tloeg.bbleague.se', id: 'Nope' }],
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('parses a competition group entry with its league reference', () => {
    const parsed = ManualDataFileSchema.parse({
      competitionGroups: [
        {
          name: 'Major Season',
          league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
          namePattern: '^Major Season\\s*\\d+$',
        },
      ],
    });
    expect(parsed.competitionGroups[0]?.league.id).toBe('tLoEG');
  });

  it('requires a competition group entry to name a league', () => {
    expect(
      ManualDataFileSchema.safeParse({
        competitionGroups: [
          { name: 'Major Season', namePattern: '^Major Season\\s*\\d+$' },
        ],
      }).success,
    ).toBe(false);
  });

  it('accepts a regular-expression namePattern on a competition group entry', () => {
    const parsed = ManualDataFileSchema.parse({
      competitionGroups: [
        {
          name: 'Chaos Cup',
          league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
          namePattern: '^(?:tLoEGBBL[\\s-]*)?Chaos Cup(?:\\s*\\d+)?$',
        },
      ],
    });
    expect(parsed.competitionGroups[0]?.namePattern).toBe(
      '^(?:tLoEGBBL[\\s-]*)?Chaos Cup(?:\\s*\\d+)?$',
    );
  });

  it('requires a namePattern on every competition group entry', () => {
    expect(
      ManualDataFileSchema.safeParse({
        competitionGroups: [
          {
            name: 'Chaos Cup',
            league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects a competition group namePattern that is not a valid regular expression', () => {
    expect(
      ManualDataFileSchema.safeParse({
        competitionGroups: [
          {
            name: 'Chaos Cup',
            league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
            namePattern: '^Chaos (Cup',
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('defaults competitionGroups to an empty array', () => {
    expect(ManualDataFileSchema.parse({}).competitionGroups).toEqual([]);
  });

  it('accepts an optional competitionGroup on trophy and competition entries', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Major Gold',
          recipientKind: 'team',
          competitionGroup: { system: 'Name', id: 'Major Season' },
          awardRuleKind: 'direct_source',
          awardProcedure: 'Taken from the season standings.',
          externalIds: [{ system: 'tloeg.bbleague.se', id: 'Major Gold' }],
        },
      ],
      competitions: [
        {
          externalIds: [{ system: 'tloeg.bbleague.se', id: '15' }],
          competitionGroup: { system: 'Name', id: 'Korpen' },
        },
      ],
    });
    expect(parsed.trophies[0]?.competitionGroup).toEqual({
      system: 'Name',
      id: 'Major Season',
    });
    expect(parsed.competitions[0]?.competitionGroup).toEqual({
      system: 'Name',
      id: 'Korpen',
    });
    expect(defined(parsed.competitions[0]).name).toBeUndefined();
  });

  it('accepts a trophy scoped to a league', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Legendary Player',
          recipientKind: 'player',
          league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
          awardRuleKind: 'career_threshold',
          awardRuleRole: 'acting',
          awardRuleThreshold: 176,
          awardRuleMeasure: 'spp_sum',
          externalIds: [
            { system: 'tloeg.bbleague.se', id: 'Legendary Player' },
          ],
        },
      ],
    });
    expect(parsed.trophies[0]?.league).toEqual({
      system: 'tloeg.bbleague.se',
      id: 'tLoEG',
    });
  });

  it('parses a trophy entry carrying a computed award rule', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Top Fouler',
          recipientKind: 'player',
          awardRuleKind: 'max_count',
          awardRuleRole: 'acting',
          awardRuleTieCutoff: 4,
          awardRuleMatchEventTypes: [
            { actionType: 'foul' },
            { consequenceType: 'casualty' },
          ],
          externalIds: [
            { system: 'tloeg.bbleague.se', id: 'Top Fouler-Major Season' },
          ],
        },
      ],
    });
    expect(parsed.trophies[0]?.awardRuleKind).toBe('max_count');
    expect(parsed.trophies[0]?.awardRuleMatchEventTypes).toHaveLength(2);
  });

  it('parses a trophy entry carrying an award procedure', () => {
    const parsed = ManualDataFileSchema.parse({
      trophies: [
        {
          name: 'Major Gold',
          recipientKind: 'team',
          awardRuleKind: 'direct_source',
          awardProcedure: 'Taken from the season standings.',
          externalIds: [{ system: 'tloeg.bbleague.se', id: 'Major 1st' }],
        },
      ],
    });
    expect(parsed.trophies[0]?.awardProcedure).toBe(
      'Taken from the season standings.',
    );
  });

  it('parses a skills entry', () => {
    const data = ManualDataFileSchema.parse({
      skills: [
        { name: 'Dodge', externalIds: [{ system: 'Name', id: 'Dodge' }] },
      ],
    });

    expect(data.skills).toEqual([
      { name: 'Dodge', externalIds: [{ system: 'Name', id: 'Dodge' }] },
    ]);
  });

  it('parses a skillRulesSets entry', () => {
    const data = ManualDataFileSchema.parse({
      skillRulesSets: [
        {
          skill: { system: 'Name', id: 'Dodge' },
          rulesSet: { system: 'Name', id: 'CRP' },
          category: 'agility',
        },
      ],
    });

    expect(data.skillRulesSets[0]?.category).toBe('agility');
  });

  it('rejects a skillRulesSets entry with an unknown category', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        skillRulesSets: [
          {
            skill: { system: 'Name', id: 'Dodge' },
            rulesSet: { system: 'Name', id: 'CRP' },
            category: 'nonsense',
          },
        ],
      }),
    ).toThrow();
  });

  it('defaults a skillRulesSets entry isElite to false when omitted', () => {
    const parsed = ManualDataFileSchema.parse({
      skillRulesSets: [
        {
          skill: { system: 'Name', id: 'Block' },
          rulesSet: { system: 'Name', id: 'BB2020' },
          category: 'general',
        },
      ],
    });

    expect(parsed.skillRulesSets[0]?.isElite).toBe(false);
  });

  it('keeps an explicitly curated skillRulesSets entry isElite', () => {
    const parsed = ManualDataFileSchema.parse({
      skillRulesSets: [
        {
          skill: { system: 'Name', id: 'Block' },
          rulesSet: { system: 'Name', id: 'BB2025' },
          category: 'general',
          isElite: true,
        },
      ],
    });

    expect(parsed.skillRulesSets[0]?.isElite).toBe(true);
  });

  it('parses a positionRulesSetSkills entry with several skills', () => {
    const data = ManualDataFileSchema.parse({
      positionRulesSetSkills: [
        {
          position: { system: 'Name', id: 'Dwarf: Troll Slayer' },
          rulesSet: { system: 'Name', id: 'CRP' },
          skills: [
            { system: 'Name', id: 'Block' },
            { system: 'Name', id: 'Dauntless' },
          ],
        },
      ],
    });

    expect(data.positionRulesSetSkills[0]?.skills).toHaveLength(2);
  });

  it('defaults all three new sections to empty arrays', () => {
    const data = ManualDataFileSchema.parse({});

    expect(data.skills).toEqual([]);
    expect(data.skillRulesSets).toEqual([]);
    expect(data.positionRulesSetSkills).toEqual([]);
  });

  it('accepts a keyword entry', () => {
    expect(
      ManualDataFileSchema.parse({
        keywords: [
          {
            name: 'Goblin',
            kind: 'species',
            externalIds: [
              { system: 'Name', id: 'Goblin' },
              { system: 'tourplay.net', id: '111' },
            ],
          },
        ],
      }).keywords,
    ).toHaveLength(1);
  });

  it('rejects a keyword with an unknown kind', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        keywords: [
          {
            name: 'Goblin',
            kind: 'race',
            externalIds: [{ system: 'Name', id: 'Goblin' }],
          },
        ],
      }),
    ).toThrow();
  });

  it('rejects a keyword with no external ids', () => {
    expect(() =>
      ManualDataFileSchema.parse({
        keywords: [{ name: 'Goblin', kind: 'species', externalIds: [] }],
      }),
    ).toThrow();
  });
});

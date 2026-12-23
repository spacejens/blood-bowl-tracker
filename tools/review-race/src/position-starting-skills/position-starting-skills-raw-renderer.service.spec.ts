import {
  HtmlService,
  SkillFormatService,
} from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BblPositionTypIdsService } from '../shared/bbl-position-typ-ids.service';
import { PositionExternalIdsService } from '../shared/position-external-ids.service';
import { RaceExternalIdsService } from '../shared/race-external-ids.service';
import { RacePositionsQueryService } from '../shared/race-positions-query.service';
import type { SampledRace } from '../shared/review.types';
import { BblRawPositionPageService } from '../source/bbl-raw-position-page.service';
import { ManualRawDataService } from '../source/manual-raw-data.service';
import type {
  TpRawOfficialPosition,
  TpRawOfficialRace,
} from '../source/tp-raw-official-teams-index.service';
import { TpRawOfficialTeamsIndexService } from '../source/tp-raw-official-teams-index.service';
import { TpSkillMasterNamesService } from '../source/tp-skill-master-names.service';
import { PositionStartingSkillsRawRendererService } from './position-starting-skills-raw-renderer.service';

const race: SampledRace = {
  raceId: 7,
  raceName: 'Dwarf',
  selectedFor: ['Random sample'],
};

function tpPosition(
  overrides: Partial<TpRawOfficialPosition>,
): TpRawOfficialPosition {
  return {
    name: 'Blitzer',
    isStar: false,
    isOfficial: true,
    rulesSet: 'BB2020',
    tpPositionId: 1,
    characteristics: {
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
    },
    skills: [],
    keywordCodes: [],
    positionTypes: undefined,
    isBigGuy: false,
    specialRuleName: undefined,
    ...overrides,
  };
}

function tpRace(
  teamRaceCode: string,
  positions: TpRawOfficialPosition[],
): TpRawOfficialRace {
  return { teamRaceCode, raceName: 'Dwarf', rulesSets: ['BB2020'], positions };
}

describe('PositionStartingSkillsRawRendererService', () => {
  let service: PositionStartingSkillsRawRendererService;
  let query: MockProxy<RacePositionsQueryService>;
  let positionIds: MockProxy<PositionExternalIdsService>;
  let raceIds: MockProxy<RaceExternalIdsService>;
  let bbl: MockProxy<BblRawPositionPageService>;
  let tp: MockProxy<TpRawOfficialTeamsIndexService>;
  let manual: MockProxy<ManualRawDataService>;
  let typIds: MockProxy<BblPositionTypIdsService>;
  let masters: MockProxy<TpSkillMasterNamesService>;

  beforeEach(async () => {
    query = mock<RacePositionsQueryService>();
    positionIds = mock<PositionExternalIdsService>();
    raceIds = mock<RaceExternalIdsService>();
    bbl = mock<BblRawPositionPageService>();
    tp = mock<TpRawOfficialTeamsIndexService>();
    manual = mock<ManualRawDataService>();
    typIds = mock<BblPositionTypIdsService>();
    masters = mock<TpSkillMasterNamesService>();
    query.positionsFor.mockResolvedValue([]);
    positionIds.forPositions.mockResolvedValue(new Map());
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: [], name: [] });
    manual.positionSkills.mockResolvedValue([]);
    typIds.forRace.mockResolvedValue(new Map());
    masters.masterFor.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PositionStartingSkillsRawRendererService,
        { provide: RacePositionsQueryService, useValue: query },
        { provide: PositionExternalIdsService, useValue: positionIds },
        { provide: RaceExternalIdsService, useValue: raceIds },
        { provide: BblRawPositionPageService, useValue: bbl },
        { provide: TpRawOfficialTeamsIndexService, useValue: tp },
        { provide: ManualRawDataService, useValue: manual },
        { provide: BblPositionTypIdsService, useValue: typIds },
        { provide: TpSkillMasterNamesService, useValue: masters },
        HtmlService,
        SkillFormatService,
      ],
    }).compile();
    service = moduleRef.get(PositionStartingSkillsRawRendererService);
  });

  it("lists each stored position's BBL starting skills", async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue({
      typId: '310',
      name: 'Dwarf Blitzer',
      isStarPlayer: false,
      races: [],
      characteristics: undefined,
      skills: [
        { name: 'Block', attributeValue: undefined },
        { name: 'Loner', attributeValue: '4+' },
      ],
    });

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL</h5>');
    expect(html).toContain(
      '<td>Blitzer</td><td>310</td><td>Block, Loner (4+)</td>',
    );
  });

  it('shows a BBL position with an empty skills cell as having none', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Lineman', '311']]));
    bbl.positionFor.mockResolvedValue({
      typId: '311',
      name: 'Dwarf Lineman',
      isStarPlayer: false,
      races: [],
      characteristics: undefined,
      skills: [],
    });

    const html = await service.render(race);

    expect(html).toContain('<td>Lineman</td><td>311</td><td>none</td>');
  });

  it('highlights a BBL position whose page is not in the mirror', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toContain('class="mismatch"');
    expect(html).toContain('page not in the mirror');
  });

  it('resolves TP skill master ids to their names', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-20'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-20',
      raceName: 'Dwarf',
      rulesSets: ['BB2020'],
      positions: [
        {
          name: 'Blitzer',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2020',
          tpPositionId: 1,
          characteristics: {
            move: 6,
            strength: 3,
            agility: 3,
            passing: 4,
            armour: 9,
          },
          skills: [{ skillMasterId: 220, attributeValue: undefined }],
          keywordCodes: [],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    });
    masters.masterFor.mockResolvedValue({ name: 'Block', isElite: true });

    const html = await service.render(race);

    expect(html).toContain('<h5>TP</h5>');
    // Elite is a gained-skill concept: a starting skill never carries the
    // marker, even where TP flags the skill itself as elite.
    expect(html).toContain('<td>Blitzer</td><td>BB2020</td><td>Block</td>');
  });

  it('shows an unresolvable TP skill master id as such', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-20'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-20',
      raceName: 'Dwarf',
      rulesSets: ['BB2020'],
      positions: [
        {
          name: 'Blitzer',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2020',
          tpPositionId: 1,
          characteristics: {
            move: 6,
            strength: 3,
            agility: 3,
            passing: 4,
            armour: 9,
          },
          skills: [{ skillMasterId: 999, attributeValue: '4+' }],
          keywordCodes: [],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    });

    const html = await service.render(race);

    expect(html).toContain('skill master #999 (4+)');
  });

  it('prefers the official TP entry over a legacy one for the same rules set and position', async () => {
    raceIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['dwarf-legacy-20', 'dwarf-20'],
      name: [],
    });
    tp.raceFor.mockImplementation((code) => {
      if (code === 'dwarf-legacy-20') {
        return Promise.resolve({
          teamRaceCode: 'dwarf-legacy-20',
          raceName: 'Dwarf',
          rulesSets: ['BB2020'],
          positions: [
            {
              name: 'Blitzer',
              isStar: false,
              isOfficial: false,
              rulesSet: 'BB2020',
              tpPositionId: 1,
              characteristics: {
                move: 6,
                strength: 3,
                agility: 3,
                passing: 4,
                armour: 9,
              },
              skills: [{ skillMasterId: 100, attributeValue: undefined }],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
              specialRuleName: undefined,
            },
          ],
        });
      }
      return Promise.resolve({
        teamRaceCode: 'dwarf-20',
        raceName: 'Dwarf',
        rulesSets: ['BB2020'],
        positions: [
          {
            name: 'Blitzer',
            isStar: false,
            isOfficial: true,
            rulesSet: 'BB2020',
            tpPositionId: 2,
            characteristics: {
              move: 6,
              strength: 3,
              agility: 3,
              passing: 4,
              armour: 9,
            },
            skills: [{ skillMasterId: 200, attributeValue: undefined }],
            keywordCodes: [],
            positionTypes: undefined,
            isBigGuy: false,
            specialRuleName: undefined,
          },
        ],
      });
    });
    masters.masterFor.mockImplementation((id) =>
      Promise.resolve(
        id === 100
          ? { name: 'Legacy Skill', isElite: false }
          : { name: 'Official Skill', isElite: false },
      ),
    );

    const html = await service.render(race);

    expect(html).toContain(
      '<td>Blitzer</td><td>BB2020</td><td>Official Skill</td>',
    );
    expect(html).not.toContain('Legacy Skill');
  });

  it('lists curated starting skills for a position matched by its Name id', async () => {
    query.positionsFor.mockResolvedValue([
      {
        positionId: 1,
        positionName: 'Blitzer',
        eraId: 10,
        eraName: 'Second Era',
      },
    ]);
    positionIds.forPositions.mockResolvedValue(
      new Map([[1, [{ systemName: 'Name', externalId: 'Dwarf: Blitzer' }]]]),
    );
    manual.positionSkills.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Dwarf: Blitzer' },
        rulesSet: { system: 'Name', id: 'CRP' },
        skills: [
          { skill: { system: 'Name', id: 'Block' }, attributeValue: undefined },
        ],
      },
    ]);

    const html = await service.render(race);

    expect(html).toContain('<h5>Manual curation</h5>');
    expect(html).toContain('<td>Blitzer</td><td>CRP</td><td>Block</td>');
  });

  it('renders a curated skill attribute value in parentheses', async () => {
    query.positionsFor.mockResolvedValue([
      {
        positionId: 1,
        positionName: 'Carvers',
        eraId: 10,
        eraName: 'Second Era',
      },
    ]);
    positionIds.forPositions.mockResolvedValue(
      new Map([
        [
          1,
          [
            {
              systemName: 'Name',
              externalId: 'SL - Chaos Halflings: SL - Carvers',
            },
          ],
        ],
      ]),
    );
    manual.positionSkills.mockResolvedValue([
      {
        position: {
          system: 'Name',
          id: 'SL - Chaos Halflings: SL - Carvers',
        },
        rulesSet: { system: 'Name', id: 'CRP' },
        skills: [
          {
            skill: { system: 'Name', id: 'Secret Weapon' },
            attributeValue: '7+',
          },
        ],
      },
    ]);

    const html = await service.render(race);

    expect(html).toContain(
      '<td>Carvers</td><td>CRP</td><td>Secret Weapon (7+)</td>',
    );
  });

  it('renders the BBL column headers and highlights the skills cell of a page missing from the mirror', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toContain(
      '<th>Position</th><th>BBL typID</th><th>Starting skills</th>',
    );
    expect(html).toContain(
      '<td>Blitzer</td><td>310</td><td class="mismatch-cell">page not in the mirror</td>',
    );
  });

  it('renders the TP column headers', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-20'], name: [] });
    tp.raceFor.mockResolvedValue(tpRace('dwarf-20', [tpPosition({})]));

    expect(await service.render(race)).toContain(
      '<th>Position</th><th>Rules set</th><th>Starting skills</th>',
    );
  });

  it('renders the manual curation column headers', async () => {
    query.positionsFor.mockResolvedValue([
      {
        positionId: 1,
        positionName: 'Blitzer',
        eraId: 10,
        eraName: 'Second Era',
      },
    ]);
    positionIds.forPositions.mockResolvedValue(
      new Map([[1, [{ systemName: 'Name', externalId: 'Dwarf: Blitzer' }]]]),
    );
    manual.positionSkills.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Dwarf: Blitzer' },
        rulesSet: { system: 'Name', id: 'CRP' },
        skills: [],
      },
    ]);

    const html = await service.render(race);

    expect(html).toContain(
      '<th>Position</th><th>Rules set</th><th>Starting skills</th>',
    );
    expect(html).toContain('<td>Blitzer</td><td>CRP</td><td>none</td>');
  });

  it('separates the source sections with a newline', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue(undefined);
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-20'], name: [] });
    tp.raceFor.mockResolvedValue(tpRace('dwarf-20', [tpPosition({})]));

    expect(await service.render(race)).toContain('</table>\n<h5>TP</h5>');
  });

  it('leaves star players out of the TP section', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-20'], name: [] });
    tp.raceFor.mockResolvedValue(
      tpRace('dwarf-20', [
        tpPosition({ name: 'Blitzer' }),
        tpPosition({ name: 'Grombrindal', isStar: true, tpPositionId: 2 }),
      ]),
    );

    const html = await service.render(race);

    expect(html).toContain('<td>Blitzer</td>');
    expect(html).not.toContain('Grombrindal');
  });

  it('lists distinct TP positions of the same rules set separately', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-20'], name: [] });
    tp.raceFor.mockResolvedValue(
      tpRace('dwarf-20', [
        tpPosition({ name: 'Blitzer' }),
        tpPosition({ name: 'Runner', tpPositionId: 2 }),
      ]),
    );

    const html = await service.render(race);

    expect(html).toContain('<td>Blitzer</td><td>BB2020</td><td>none</td>');
    expect(html).toContain('<td>Runner</td><td>BB2020</td><td>none</td>');
  });

  it('keeps the first official TP entry over a later legacy or official duplicate', async () => {
    raceIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['dwarf-a', 'dwarf-b', 'dwarf-legacy'],
      name: [],
    });
    const byCode: Record<string, TpRawOfficialRace> = {
      'dwarf-a': tpRace('dwarf-a', [
        tpPosition({
          skills: [{ skillMasterId: 1, attributeValue: undefined }],
        }),
      ]),
      'dwarf-b': tpRace('dwarf-b', [
        tpPosition({
          skills: [{ skillMasterId: 2, attributeValue: undefined }],
        }),
      ]),
      'dwarf-legacy': tpRace('dwarf-legacy', [
        tpPosition({
          isOfficial: false,
          skills: [{ skillMasterId: 3, attributeValue: undefined }],
        }),
      ]),
    };
    tp.raceFor.mockImplementation((code) => Promise.resolve(byCode[code]));
    masters.masterFor.mockImplementation((id) =>
      Promise.resolve({ name: `Skill ${id}`, isElite: false }),
    );

    const html = await service.render(race);

    expect(html).toContain('<td>Blitzer</td><td>BB2020</td><td>Skill 1</td>');
    expect(html).not.toContain('Skill 2');
    expect(html).not.toContain('Skill 3');
  });

  it('ignores curated skills whose position matches only through a non-Name external id', async () => {
    query.positionsFor.mockResolvedValue([
      {
        positionId: 1,
        positionName: 'Blitzer',
        eraId: 10,
        eraName: 'Second Era',
      },
    ]);
    positionIds.forPositions.mockResolvedValue(
      new Map([[1, [{ systemName: 'BBL', externalId: '310' }]]]),
    );
    manual.positionSkills.mockResolvedValue([
      {
        position: { system: 'Name', id: '310' },
        rulesSet: { system: 'Name', id: 'CRP' },
        skills: [],
      },
    ]);

    expect(await service.render(race)).toBe(
      '<p class="note">No raw starting-skill data for race &quot;Dwarf&quot;.</p>',
    );
  });

  it('ignores curated skills whose position is not keyed by Name', async () => {
    query.positionsFor.mockResolvedValue([
      {
        positionId: 1,
        positionName: 'Blitzer',
        eraId: 10,
        eraName: 'Second Era',
      },
    ]);
    positionIds.forPositions.mockResolvedValue(
      new Map([[1, [{ systemName: 'Name', externalId: 'Dwarf: Blitzer' }]]]),
    );
    manual.positionSkills.mockResolvedValue([
      {
        position: { system: 'BBL', id: 'Dwarf: Blitzer' },
        rulesSet: { system: 'Name', id: 'CRP' },
        skills: [],
      },
    ]);

    expect(await service.render(race)).toBe(
      '<p class="note">No raw starting-skill data for race &quot;Dwarf&quot;.</p>',
    );
  });

  it('renders a note when no source has starting skills for the race', async () => {
    const html = await service.render(race);

    expect(html).toBe(
      '<p class="note">No raw starting-skill data for race &quot;Dwarf&quot;.</p>',
    );
  });
});

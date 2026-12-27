import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { BblPositionTypIdsService } from '../shared/bbl-position-typ-ids.service';
import { PositionExternalIdsService } from '../shared/position-external-ids.service';
import { RaceExternalIdsService } from '../shared/race-external-ids.service';
import { RacePositionsQueryService } from '../shared/race-positions-query.service';
import type { SampledRace } from '../shared/review.types';
import { BblRawPositionPageService } from '../source/bbl-raw-position-page.service';
import { ManualRawDataService } from '../source/manual-raw-data.service';
import { TpRawOfficialTeamsIndexService } from '../source/tp-raw-official-teams-index.service';
import { PositionCharacteristicsRawRendererService } from './position-characteristics-raw-renderer.service';

const race: SampledRace = {
  raceId: 7,
  raceName: 'Dwarf',
  selectedFor: ['Random sample'],
};

describe('PositionCharacteristicsRawRendererService', () => {
  let service: PositionCharacteristicsRawRendererService;
  let query: ReturnType<typeof mock<RacePositionsQueryService>>;
  let positionIds: ReturnType<typeof mock<PositionExternalIdsService>>;
  let raceIds: ReturnType<typeof mock<RaceExternalIdsService>>;
  let bbl: ReturnType<typeof mock<BblRawPositionPageService>>;
  let tp: ReturnType<typeof mock<TpRawOfficialTeamsIndexService>>;
  let manual: ReturnType<typeof mock<ManualRawDataService>>;
  let typIds: ReturnType<typeof mock<BblPositionTypIdsService>>;

  beforeEach(async () => {
    query = mock<RacePositionsQueryService>();
    positionIds = mock<PositionExternalIdsService>();
    raceIds = mock<RaceExternalIdsService>();
    bbl = mock<BblRawPositionPageService>();
    tp = mock<TpRawOfficialTeamsIndexService>();
    manual = mock<ManualRawDataService>();
    typIds = mock<BblPositionTypIdsService>();
    query.positionsFor.mockResolvedValue([]);
    positionIds.forPositions.mockResolvedValue(new Map());
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: [], name: [] });
    manual.characteristics.mockResolvedValue([]);
    typIds.forRace.mockResolvedValue(new Map());
    const moduleRef = await Test.createTestingModule({
      providers: [
        PositionCharacteristicsRawRendererService,
        { provide: RacePositionsQueryService, useValue: query },
        { provide: PositionExternalIdsService, useValue: positionIds },
        { provide: RaceExternalIdsService, useValue: raceIds },
        { provide: BblRawPositionPageService, useValue: bbl },
        { provide: TpRawOfficialTeamsIndexService, useValue: tp },
        { provide: ManualRawDataService, useValue: manual },
        { provide: BblPositionTypIdsService, useValue: typIds },
        HtmlService,
      ],
    }).compile();
    service = moduleRef.get(PositionCharacteristicsRawRendererService);
  });

  it('lists each stored position\'s BBL characteristics, with — for a "-" passing cell', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue({
      typId: '310',
      name: 'Dwarf Blitzer',
      isStarPlayer: false,
      races: [],
      characteristics: {
        move: '6',
        strength: '3',
        agility: '3',
        passing: undefined,
        armour: '8',
      },
      skills: [],
    });

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL</h5>');
    expect(html).toContain(
      '<thead><tr><th>Position</th><th>BBL typID</th><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th></tr></thead>',
    );
    expect(html).toContain(
      '<td>Blitzer</td><td>310</td><td>6</td><td>3</td><td>3</td><td>—</td><td>8</td>',
    );
  });

  it('renders BBL\'s "+" notation verbatim in the raw table', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue({
      typId: '310',
      name: 'Dwarf Blitzer',
      isStarPlayer: false,
      races: [],
      characteristics: {
        move: '6',
        strength: '3',
        agility: '3+',
        passing: '4+',
        armour: '9+',
      },
      skills: [],
    });

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL</h5>');
    expect(html).toContain(
      '<td>Blitzer</td><td>310</td><td>6</td><td>3</td><td>3+</td><td>4+</td><td>9+</td>',
    );
  });

  it('renders "no characteristics table on the page" when the page has none', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue({
      typId: '310',
      name: 'Dwarf Blitzer',
      isStarPlayer: false,
      races: [],
      characteristics: undefined,
      skills: [],
    });

    const html = await service.render(race);

    expect(html).toContain('class="mismatch"');
    expect(html).toContain(
      '<td>Blitzer</td><td>310</td>' +
        '<td class="mismatch-cell">no characteristics table on the page</td>' +
        '<td class="mismatch-cell">—</td>'.repeat(4),
    );
    expect(html.match(/mismatch-cell/gv)).toHaveLength(5);
  });

  it('renders "page not in the mirror" when the BBL position page cannot be read', async () => {
    typIds.forRace.mockResolvedValue(new Map([['Blitzer', '310']]));
    bbl.positionFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL</h5>');
    expect(html).toContain('class="mismatch"');
    expect(html).toContain(
      '<td>Blitzer</td><td>310</td>' +
        '<td class="mismatch-cell">page not in the mirror</td>' +
        '<td class="mismatch-cell">—</td>'.repeat(4),
    );
    expect(html.match(/mismatch-cell/gv)).toHaveLength(5);
  });

  it('lists TP official-list characteristics deduplicated by (rules set, name), excluding star players', async () => {
    raceIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['dwarf', 'dwarf2'],
      name: [],
    });
    tp.raceFor.mockImplementation((code: string) =>
      Promise.resolve({
        teamRaceCode: code,
        raceName: 'Dwarf',
        rulesSets: ['BB2025'],
        positions: [
          {
            tpPositionId: 100,
            name: 'Blitzer',
            isStar: false,
            isOfficial: true,
            skills: [],
            keywordCodes: [],
            positionTypes: undefined,
            isBigGuy: false,
            specialRuleName: undefined,
            rulesSet: 'BB2025',
            characteristics: {
              move: 6,
              strength: 3,
              agility: 3,
              passing: 0,
              armour: 8,
            },
          },
          {
            tpPositionId: 200,
            name: 'Deathroller',
            isStar: true,
            isOfficial: true,
            skills: [],
            keywordCodes: [],
            positionTypes: undefined,
            isBigGuy: false,
            specialRuleName: undefined,
            rulesSet: 'BB2025',
            characteristics: {
              move: 3,
              strength: 8,
              agility: 5,
              passing: 0,
              armour: 10,
            },
          },
        ],
      }),
    );

    const html = await service.render(race);

    expect(html).toContain('<h5>TP</h5>');
    expect(html).toContain(
      '<thead><tr><th>Position</th><th>Rules set</th><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th></tr></thead>',
    );
    expect(html.match(/Blitzer/gv)?.length).toBe(1);
    expect(html).not.toContain('Deathroller');
    expect(html).toContain(
      '<td>Blitzer</td><td>BB2025</td><td>6</td><td>3</td><td>3</td><td>0</td><td>8</td>',
    );
  });

  it("shows a position's per-rules-set stat lines as separate TP rows", async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf',
      raceName: 'Dwarf',
      rulesSets: ['BB2020', 'BB2025'],
      positions: [
        {
          tpPositionId: 100,
          name: 'Blitzer',
          isStar: false,
          isOfficial: true,
          skills: [],
          keywordCodes: [],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
          rulesSet: 'BB2020',
          characteristics: {
            move: 6,
            strength: 3,
            agility: 3,
            passing: 0,
            armour: 8,
          },
        },
        {
          tpPositionId: 100,
          name: 'Blitzer',
          isStar: false,
          isOfficial: true,
          skills: [],
          keywordCodes: [],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
          rulesSet: 'BB2025',
          characteristics: {
            move: 6,
            strength: 3,
            agility: 3,
            passing: 0,
            armour: 9,
          },
        },
      ],
    });

    const html = await service.render(race);

    expect(html).toContain(
      '<td>Blitzer</td><td>BB2020</td><td>6</td><td>3</td><td>3</td><td>0</td><td>8</td>',
    );
    expect(html).toContain(
      '<td>Blitzer</td><td>BB2025</td><td>6</td><td>3</td><td>3</td><td>0</td><td>9</td>',
    );
  });

  it.each([
    ['legacy code first', ['Norse', 'Norse_BB2020']],
    ['official code first', ['Norse_BB2020', 'Norse']],
  ])(
    'shows the official roster’s characteristics, not the legacy one’s, for the same (rules set, position) (%s)',
    async (_name, tpCodes) => {
      raceIds.forRace.mockResolvedValue({ bbl: [], tp: tpCodes, name: [] });
      tp.raceFor.mockImplementation((code: string) => {
        const isOfficial = code === 'Norse_BB2020';
        return Promise.resolve({
          teamRaceCode: code,
          raceName: 'Norse',
          rulesSets: ['BB2020'],
          positions: [
            {
              tpPositionId: isOfficial ? 100 : 200,
              name: 'Yhetee',
              isStar: false,
              isOfficial,
              skills: [],
              keywordCodes: [],
              positionTypes: undefined,
              isBigGuy: false,
              specialRuleName: undefined,
              rulesSet: 'BB2020',
              characteristics: {
                move: 5,
                strength: 5,
                agility: isOfficial ? 4 : 5,
                passing: 0,
                armour: 9,
              },
            },
          ],
        });
      });

      const html = await service.render(race);

      expect(html.match(/Yhetee/gv)?.length).toBe(1);
      expect(html).toContain(
        '<td>Yhetee</td><td>BB2020</td><td>5</td><td>5</td><td>4</td><td>0</td><td>9</td>',
      );
    },
  );

  it("lists a manual curation entry whose Name-system position id matches the race's positions", async () => {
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
    manual.characteristics.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Dwarf: Blitzer' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 6,
        strength: 3,
        agility: 3,
        passing: 4,
        armour: 8,
      },
      {
        position: { system: 'Name', id: 'Orc: Lineman' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 6,
        strength: 3,
        agility: 2,
        passing: undefined,
        armour: 9,
      },
    ]);

    const html = await service.render(race);

    expect(html).toContain('<h5>Manual curation</h5>');
    expect(html).toContain(
      '<thead><tr><th>Position</th><th>Rules set</th><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th></tr></thead>',
    );
    expect(html).toContain(
      '<td>Blitzer</td><td>BB2020</td><td>6</td><td>3</td><td>3</td><td>4</td><td>8</td>',
    );
    expect(html).not.toContain('Orc: Lineman');
  });

  it('keeps the first of two official TP rosters for the same (rules set, position)', async () => {
    raceIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['first', 'second'],
      name: [],
    });
    tp.raceFor.mockImplementation((code: string) =>
      Promise.resolve({
        teamRaceCode: code,
        raceName: 'Norse',
        rulesSets: ['BB2020'],
        positions: [
          {
            tpPositionId: 100,
            name: 'Yhetee',
            isStar: false,
            isOfficial: true,
            skills: [],
            keywordCodes: [],
            positionTypes: undefined,
            isBigGuy: false,
            specialRuleName: undefined,
            rulesSet: 'BB2020',
            characteristics: {
              move: 5,
              strength: 5,
              agility: code === 'first' ? 4 : 5,
              passing: 0,
              armour: 9,
            },
          },
        ],
      }),
    );

    const html = await service.render(race);

    expect(html).toContain(
      '<td>Yhetee</td><td>BB2020</td><td>5</td><td>5</td><td>4</td><td>0</td><td>9</td>',
    );
    expect(html).not.toContain('<td>5</td><td>5</td><td>5</td>');
  });

  it('shows — for every characteristic a curated entry leaves undefined', async () => {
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
    manual.characteristics.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Dwarf: Blitzer' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: undefined,
        strength: undefined,
        agility: undefined,
        passing: undefined,
        armour: undefined,
      },
    ]);

    const html = await service.render(race);

    expect(html).toContain(
      '<td>Blitzer</td><td>BB2020</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>',
    );
  });

  it("ignores a stored external id that is not in the Name system when matching a curated position's name", async () => {
    query.positionsFor.mockResolvedValue([
      {
        positionId: 1,
        positionName: 'Blitzer',
        eraId: 10,
        eraName: 'Second Era',
      },
    ]);
    positionIds.forPositions.mockResolvedValue(
      new Map([[1, [{ systemName: 'BBL', externalId: 'Dwarf: Blitzer' }]]]),
    );
    manual.characteristics.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Dwarf: Blitzer' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 6,
        strength: 3,
        agility: 3,
        passing: undefined,
        armour: 8,
      },
    ]);

    const html = await service.render(race);

    expect(html).not.toContain('<h5>Manual curation</h5>');
  });

  it('ignores a curated entry whose position is not identified by name', async () => {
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
    manual.characteristics.mockResolvedValue([
      {
        position: { system: 'BBL', id: 'Dwarf: Blitzer' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 6,
        strength: 3,
        agility: 3,
        passing: undefined,
        armour: 8,
      },
    ]);

    const html = await service.render(race);

    expect(html).not.toContain('<h5>Manual curation</h5>');
  });

  it('excludes a curated entry for a position of a different race', async () => {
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
    manual.characteristics.mockResolvedValue([
      {
        position: { system: 'Name', id: 'Orc: Lineman' },
        rulesSet: { system: 'Name', id: 'BB2020' },
        move: 6,
        strength: 3,
        agility: 2,
        passing: undefined,
        armour: 9,
      },
    ]);

    const html = await service.render(race);

    expect(html).not.toContain('<h5>Manual curation</h5>');
  });

  it('omits empty sub-sections, and renders one note when all are empty', async () => {
    const html = await service.render(race);

    expect(html).not.toContain('<h5>BBL</h5>');
    expect(html).not.toContain('<h5>TP</h5>');
    expect(html).not.toContain('<h5>Manual curation</h5>');
    expect(html).toBe(
      '<p class="note">No raw position-characteristics data for race &quot;Dwarf&quot;.</p>',
    );
  });
});

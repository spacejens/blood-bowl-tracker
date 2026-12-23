import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { RaceExternalIdsService } from '../shared/race-external-ids.service';
import type { SampledRace } from '../shared/review.types';
import { ManualRawDataService } from '../source/manual-raw-data.service';
import { TpRawOfficialTeamsIndexService } from '../source/tp-raw-official-teams-index.service';
import { PositionKeywordsRawRendererService } from './position-keywords-raw-renderer.service';

const race: SampledRace = {
  raceId: 7,
  raceName: 'Dwarf',
  selectedFor: ['Random sample'],
};

describe('PositionKeywordsRawRendererService', () => {
  let service: PositionKeywordsRawRendererService;
  let raceIds: MockProxy<RaceExternalIdsService>;
  let tp: MockProxy<TpRawOfficialTeamsIndexService>;
  let manual: MockProxy<ManualRawDataService>;

  beforeEach(async () => {
    raceIds = mock<RaceExternalIdsService>();
    tp = mock<TpRawOfficialTeamsIndexService>();
    manual = mock<ManualRawDataService>();
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: [], name: [] });
    manual.keywords.mockResolvedValue([]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PositionKeywordsRawRendererService,
        { provide: RaceExternalIdsService, useValue: raceIds },
        { provide: TpRawOfficialTeamsIndexService, useValue: tp },
        { provide: ManualRawDataService, useValue: manual },
        HtmlService,
      ],
    }).compile();
    service = moduleRef.get(PositionKeywordsRawRendererService);
  });

  it('renders TP keyword codes with their curated names per rules set', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-25'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-25',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [
        {
          name: 'Zombie',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2025',
          tpPositionId: 1,
          characteristics: {
            move: 4,
            strength: 3,
            agility: 2,
            passing: 0,
            armour: 8,
          },
          skills: [],
          keywordCodes: [111, 110],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    });
    manual.keywords.mockResolvedValue([
      { name: 'Goblin', kind: 'species', code: '111' },
      { name: 'Undead', kind: 'species', code: '110' },
    ]);

    const html = await service.render(race);

    expect(html).toContain('<h5>TP</h5>');
    expect(html).toContain(
      '<thead><tr><th>Position</th><th>Rules set</th><th>TP keyword codes</th><th>positionTypes</th><th>isBigGuy</th></tr></thead>',
    );
    expect(html).toContain(
      '<tr><td>Zombie</td><td>BB2025</td><td>Goblin (111), Undead (110)</td><td>none</td><td>no</td></tr>',
    );
    expect(html).not.toContain('mismatch');
  });

  it('highlights a TP code no curated keyword carries', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-25'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-25',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [
        {
          name: 'Zombie',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2025',
          tpPositionId: 1,
          characteristics: {
            move: 4,
            strength: 3,
            agility: 2,
            passing: 0,
            armour: 8,
          },
          skills: [],
          keywordCodes: [777],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    });

    const html = await service.render(race);

    expect(html).toContain('class="mismatch"');
    expect(html).toContain('<td class="mismatch-cell">777 — not curated</td>');
  });

  it('shows "none" for a position TP gives no keyword codes', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-25'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-25',
      raceName: 'Dwarf',
      rulesSets: ['CRP'],
      positions: [
        {
          name: 'Blocker',
          isStar: false,
          isOfficial: true,
          rulesSet: 'CRP',
          tpPositionId: 1,
          characteristics: {
            move: 4,
            strength: 3,
            agility: 2,
            passing: 0,
            armour: 9,
          },
          skills: [],
          keywordCodes: [],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    });

    const html = await service.render(race);

    expect(html).toContain('<td>Blocker</td><td>CRP</td><td>none</td>');
  });

  it('excludes an undefined-code catalogue entry from TP code lookup', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-25'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-25',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [
        {
          name: 'Zombie',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2025',
          tpPositionId: 1,
          characteristics: {
            move: 4,
            strength: 3,
            agility: 2,
            passing: 0,
            armour: 8,
          },
          skills: [],
          keywordCodes: [999],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    });
    manual.keywords.mockResolvedValue([
      { name: 'Big Guy', kind: 'positional', code: undefined },
    ]);

    const html = await service.render(race);

    // The undefined-code entry must not be reachable by TP code lookup, so an
    // unrelated code still shows as not curated rather than matching it.
    expect(html).toContain('999 — not curated');
  });

  it('shows the raw positionTypes value and isBigGuy flag beside the decoded names', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-25'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-25',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [
        {
          name: 'Mummy',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2025',
          tpPositionId: 1,
          characteristics: {
            move: 3,
            strength: 5,
            agility: 5,
            passing: 0,
            armour: 10,
          },
          skills: [],
          keywordCodes: [110, 32, 134],
          positionTypes: 32,
          isBigGuy: true,
          specialRuleName: undefined,
        },
      ],
    });
    manual.keywords.mockResolvedValue([
      { name: 'Undead', kind: 'species', code: '110' },
      { name: 'Blocker', kind: 'positional', code: '32' },
      { name: 'Big Guy', kind: 'positional', code: '134' },
    ]);

    const html = await service.render(race);

    expect(html).toContain('positionTypes');
    expect(html).toContain('isBigGuy');
    expect(html).toContain('Undead (110)');
    expect(html).toContain('Blocker (32)');
    expect(html).toContain('Big Guy (134)');
    expect(html).toContain('<td>32</td>');
    expect(html).toContain('<td>yes</td>');
  });

  it('shows no raw positional values for a position TP carries none for', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-25'], name: [] });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf-25',
      raceName: 'Dwarf',
      rulesSets: ['BB2020'],
      positions: [
        {
          name: 'Dwarf Blocker',
          isStar: false,
          isOfficial: true,
          rulesSet: 'BB2020',
          tpPositionId: 2,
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

    const html = await service.render(race);

    expect(html).toContain(
      '<td>Dwarf Blocker</td><td>BB2020</td><td>none</td><td>none</td><td>no</td>',
    );
  });

  function tpPosition(overrides: {
    name: string;
    isStar?: boolean;
    isOfficial?: boolean;
    keywordCodes?: number[];
  }): Awaited<ReturnType<TpRawOfficialTeamsIndexService['raceFor']>> & object {
    return {
      teamRaceCode: 'x',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [
        {
          name: overrides.name,
          isStar: overrides.isStar ?? false,
          isOfficial: overrides.isOfficial ?? true,
          rulesSet: 'BB2025',
          tpPositionId: 1,
          characteristics: {
            move: 4,
            strength: 3,
            agility: 2,
            passing: 0,
            armour: 8,
          },
          skills: [],
          keywordCodes: overrides.keywordCodes ?? [],
          positionTypes: undefined,
          isBigGuy: false,
          specialRuleName: undefined,
        },
      ],
    };
  }

  it('lists every distinct position, skipping star players', async () => {
    raceIds.forRace.mockResolvedValue({ bbl: [], tp: ['dwarf-25'], name: [] });
    const zombie = tpPosition({ name: 'Zombie' });
    const wraith = tpPosition({ name: 'Wraith' });
    const star = tpPosition({ name: 'Deathroller', isStar: true });
    tp.raceFor.mockResolvedValue({
      ...zombie,
      positions: [...zombie.positions, ...wraith.positions, ...star.positions],
    });

    const html = await service.render(race);

    expect(html).toContain('<td>Zombie</td>');
    expect(html).toContain('<td>Wraith</td>');
    expect(html).not.toContain('Deathroller');
  });

  it.each([
    ['legacy code first', ['legacy', 'official']],
    ['official code first', ['official', 'legacy']],
  ])(
    'shows the official roster keywords rather than the legacy ones (%s)',
    async (_name, tpCodes) => {
      raceIds.forRace.mockResolvedValue({ bbl: [], tp: tpCodes, name: [] });
      manual.keywords.mockResolvedValue([
        { name: 'Undead', kind: 'species', code: '110' },
        { name: 'Goblin', kind: 'species', code: '111' },
      ]);
      tp.raceFor.mockImplementation((code: string) =>
        Promise.resolve(
          tpPosition({
            name: 'Zombie',
            isOfficial: code === 'official',
            keywordCodes: code === 'official' ? [110] : [111],
          }),
        ),
      );

      const html = await service.render(race);

      expect(html).toContain('Undead (110)');
      expect(html).not.toContain('Goblin');
    },
  );

  it('keeps the first of two official rosters for the same position', async () => {
    raceIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['first', 'second'],
      name: [],
    });
    manual.keywords.mockResolvedValue([
      { name: 'Undead', kind: 'species', code: '110' },
      { name: 'Goblin', kind: 'species', code: '111' },
    ]);
    tp.raceFor.mockImplementation((code: string) =>
      Promise.resolve(
        tpPosition({
          name: 'Zombie',
          keywordCodes: code === 'first' ? [110] : [111],
        }),
      ),
    );

    const html = await service.render(race);

    expect(html).toContain('Undead (110)');
    expect(html).not.toContain('Goblin');
  });

  it('notes that no raw keyword data exists for the race', async () => {
    tp.raceFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toBe(
      '<p class="note">No raw keyword data for race &quot;Dwarf&quot;.</p>',
    );
  });
});

import { HtmlService } from '@blood-bowl-tracker/review-harness';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { ManualEntryMatcherService } from '../shared/manual-entry-matcher.service';
import { RaceExternalIdsService } from '../shared/race-external-ids.service';
import { RaceNameComparisonService } from '../shared/race-name-comparison.service';
import type { SampledRace } from '../shared/review.types';
import { BblRawRaceIndexService } from '../source/bbl-raw-race-index.service';
import { ManualRawDataService } from '../source/manual-raw-data.service';
import { TpRawOfficialTeamsIndexService } from '../source/tp-raw-official-teams-index.service';
import { RaceIdentityRawRendererService } from './race-identity-raw-renderer.service';

const race: SampledRace = {
  raceId: 7,
  raceName: 'Dwarf',
  selectedFor: ['Random sample'],
};

describe('RaceIdentityRawRendererService', () => {
  let service: RaceIdentityRawRendererService;
  let externalIds: ReturnType<typeof mock<RaceExternalIdsService>>;
  let bbl: ReturnType<typeof mock<BblRawRaceIndexService>>;
  let tp: ReturnType<typeof mock<TpRawOfficialTeamsIndexService>>;
  let manual: ReturnType<typeof mock<ManualRawDataService>>;

  beforeEach(async () => {
    externalIds = mock<RaceExternalIdsService>();
    bbl = mock<BblRawRaceIndexService>();
    tp = mock<TpRawOfficialTeamsIndexService>();
    manual = mock<ManualRawDataService>();
    externalIds.forRace.mockResolvedValue({ bbl: [], tp: [], name: [] });
    externalIds.allForRace.mockResolvedValue([]);
    manual.races.mockResolvedValue([]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        RaceIdentityRawRendererService,
        { provide: RaceExternalIdsService, useValue: externalIds },
        { provide: BblRawRaceIndexService, useValue: bbl },
        { provide: TpRawOfficialTeamsIndexService, useValue: tp },
        { provide: ManualRawDataService, useValue: manual },
        RaceNameComparisonService,
        ManualEntryMatcherService,
        HtmlService,
      ],
    }).compile();
    service = moduleRef.get(RaceIdentityRawRendererService);
  });

  it('renders a BBL sub-heading and the race-list name, team-page name and count', async () => {
    externalIds.forRace.mockResolvedValue({ bbl: ['5'], tp: [], name: [] });
    bbl.raceFor.mockResolvedValue({
      bblId: '5',
      listName: 'Dwarf Team',
      teamPageName: 'Dwarf Team',
      teamPageCount: 12,
      teamCodes: ['ABC'],
    });

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL</h5>');
    expect(html).toContain('Dwarf Team');
    expect(html).toContain('12');
  });

  it('omits the BBL sub-heading entirely when forRace reports no BBL id', async () => {
    const html = await service.render(race);

    expect(html).not.toContain('<h5>BBL</h5>');
  });

  it('renders the BBL id with an explanatory note when the id exists but raceFor returns undefined', async () => {
    externalIds.forRace.mockResolvedValue({ bbl: ['5'], tp: [], name: [] });
    bbl.raceFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL</h5>');
    expect(html).toContain('5');
    expect(html).toContain('not in the mirror');
  });

  it('falls back to em-dashes for a BBL row when listName and teamPageName are both absent', async () => {
    externalIds.forRace.mockResolvedValue({ bbl: ['5'], tp: [], name: [] });
    bbl.raceFor.mockResolvedValue({
      bblId: '5',
      listName: undefined,
      teamPageName: undefined,
      teamPageCount: 0,
      teamCodes: [],
    });

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL</h5>');
    expect(html.match(/<td>—<\/td>/gv)?.length).toBeGreaterThanOrEqual(3);
  });

  it('appends an "and N more" note to team codes truncated below the team page count', async () => {
    externalIds.forRace.mockResolvedValue({ bbl: ['5'], tp: [], name: [] });
    bbl.raceFor.mockResolvedValue({
      bblId: '5',
      listName: 'Dwarf Team',
      teamPageName: 'Dwarf Team',
      teamPageCount: 12,
      teamCodes: ['ABC', 'DEF'],
    });

    const html = await service.render(race);

    expect(html).toContain('ABC, DEF (and 10 more)');
  });

  it('shows team codes with no "and N more" note when nothing was truncated', async () => {
    externalIds.forRace.mockResolvedValue({ bbl: ['5'], tp: [], name: [] });
    bbl.raceFor.mockResolvedValue({
      bblId: '5',
      listName: 'Dwarf Team',
      teamPageName: 'Dwarf Team',
      teamPageCount: 2,
      teamCodes: ['ABC', 'DEF'],
    });

    const html = await service.render(race);

    expect(html).toContain('ABC, DEF');
    expect(html).not.toContain('more)');
  });

  it('renders one TP row per TP code, with the official list name, rules sets and position count', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['dwarf', 'dwarf2'],
      name: [],
    });
    tp.raceFor.mockImplementation((code: string) =>
      Promise.resolve({
        teamRaceCode: code,
        raceName: `Dwarf (${code})`,
        rulesSets: ['BB2020', 'BB2025'],
        positions: [
          {
            name: 'Dwarf Blocker',
            isStar: false,
            isOfficial: true,
            skills: [],
            keywordCodes: [],
            positionTypes: undefined,
            isBigGuy: false,
            specialRuleName: undefined,
            rulesSet: 'BB2025',
            tpPositionId: 929,
            characteristics: {
              move: 4,
              strength: 3,
              agility: 4,
              passing: 5,
              armour: 10,
            },
          },
        ],
      }),
    );

    const html = await service.render(race);

    expect(html).toContain('<h5>TP</h5>');
    expect(html).toContain('Dwarf (dwarf)');
    expect(html).toContain('Dwarf (dwarf2)');
    expect(html.match(/<td>BB2020, BB2025<\/td>/gv)?.length).toBe(2);
    expect(html.match(/<td>1<\/td>/gv)?.length).toBe(2);
  });

  it('renders a TP row with an explanatory note when no official list carries that code', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['ghost'],
      name: [],
    });
    tp.raceFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toContain('<h5>TP</h5>');
    expect(html).toContain('ghost');
    expect(html).toContain('not on any official team list');
  });

  it('falls back to an em-dash for a TP row with no name and no rules sets', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: [],
      tp: ['dwarf'],
      name: [],
    });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf',
      raceName: undefined,
      rulesSets: [],
      positions: [],
    });

    const html = await service.render(race);

    expect(html).toContain('<h5>TP</h5>');
    expect(html.match(/<td>—<\/td>/gv)?.length).toBe(2);
  });

  it('skips an undefined BBL/TP entry when finding the first name for the agreement row', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: ['1', '2'],
      tp: ['a', 'b'],
      name: [],
    });
    bbl.raceFor.mockImplementation((id: string) =>
      Promise.resolve(
        id === '1'
          ? undefined
          : {
              bblId: id,
              listName: 'Dwarf Team',
              teamPageName: 'Dwarf Team',
              teamPageCount: 1,
              teamCodes: [],
            },
      ),
    );
    tp.raceFor.mockImplementation((code: string) =>
      Promise.resolve(
        code === 'a'
          ? undefined
          : {
              teamRaceCode: code,
              raceName: 'Dwarf',
              rulesSets: ['BB2025'],
              positions: [],
            },
      ),
    );

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL / TP name agreement</h5>');
    expect(html).toContain('<td>Dwarf Team</td><td>Dwarf</td><td>agree</td>');
    expect(html).not.toContain('MISMATCH');
  });

  it('renders the Manual curation sub-section listing the curated entry name and system:id pairs', async () => {
    externalIds.allForRace.mockResolvedValue([
      { systemName: 'BBL', externalId: '5' },
    ]);
    manual.races.mockResolvedValue([
      { name: 'Dwarf', externalIds: [{ system: 'BBL', id: '5' }] },
    ]);

    const html = await service.render(race);

    expect(html).toContain('<h5>Manual curation</h5>');
    expect(html).toContain('Dwarf');
    expect(html).toContain('BBL: 5');
  });

  it('omits Manual curation when no curated entry matches by external id or name', async () => {
    externalIds.allForRace.mockResolvedValue([
      { systemName: 'BBL', externalId: '5' },
    ]);
    manual.races.mockResolvedValue([
      { name: 'Orc', externalIds: [{ system: 'BBL', id: '99' }] },
    ]);

    const html = await service.render(race);

    expect(html).not.toContain('<h5>Manual curation</h5>');
  });

  it('renders the column headers of every raw table', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: ['5'],
      tp: ['dwarf'],
      name: [],
    });
    externalIds.allForRace.mockResolvedValue([
      { systemName: 'BBL', externalId: '5' },
    ]);
    bbl.raceFor.mockResolvedValue({
      bblId: '5',
      listName: 'Dwarf Team',
      teamPageName: 'Dwarf Team',
      teamPageCount: 1,
      teamCodes: [],
    });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [],
    });
    manual.races.mockResolvedValue([
      { name: 'Dwarf', externalIds: [{ system: 'BBL', id: '5' }] },
    ]);

    const html = await service.render(race);

    expect(html).toContain(
      '<th>BBL race id</th><th>Race-list name</th><th>Team-page name</th><th>Team pages</th><th>Team codes</th>',
    );
    expect(html).toContain(
      '<th>teamRace code</th><th>Official list name</th><th>Rules sets</th><th>Positions</th>',
    );
    expect(html).toContain(
      '<th>Curated name</th><th>Registered external ids</th>',
    );
    expect(html).toContain('<th>BBL name</th><th>TP name</th><th>Verdict</th>');
  });

  it('lays out the not-in-the-mirror BBL row and the not-on-any-list TP row in full', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: ['5'],
      tp: ['ghost'],
      name: [],
    });
    bbl.raceFor.mockResolvedValue(undefined);
    tp.raceFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toContain(
      '<td>5</td><td>not in the mirror</td><td>—</td><td>0</td><td>—</td>',
    );
    expect(html).toContain(
      '<td>ghost</td><td>not on any official team list</td><td>—</td><td>0</td>',
    );
  });

  it('separates the sections with newlines and ends without a trailing one when there is no agreement table', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: ['5'],
      tp: ['ghost'],
      name: [],
    });
    bbl.raceFor.mockResolvedValue(undefined);
    tp.raceFor.mockResolvedValue(undefined);

    const html = await service.render(race);

    expect(html).toContain('</table>\n<h5>TP</h5>');
    expect(html.endsWith('</table>')).toBe(true);
  });

  it('renders a non-highlighted agreement row when BBL and TP names agree after suffix stripping', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: ['5'],
      tp: ['dwarf'],
      name: [],
    });
    bbl.raceFor.mockResolvedValue({
      bblId: '5',
      listName: 'Dwarf Team',
      teamPageName: 'Dwarf Team',
      teamPageCount: 1,
      teamCodes: [],
    });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'dwarf',
      raceName: 'Dwarf',
      rulesSets: ['BB2025'],
      positions: [],
    });

    const html = await service.render(race);

    expect(html).toContain('<h5>BBL / TP name agreement</h5>');
    expect(html).toContain('agree');
    expect(html).not.toContain('MISMATCH');
    expect(html).not.toContain('class="mismatch"');
  });

  it('renders a highlighted MISMATCH agreement row when names genuinely disagree', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: ['9'],
      tp: ['woodelf'],
      name: [],
    });
    bbl.raceFor.mockResolvedValue({
      bblId: '9',
      listName: 'Elven Union Team',
      teamPageName: 'Elven Union Team',
      teamPageCount: 1,
      teamCodes: [],
    });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'woodelf',
      raceName: 'Wood Elf',
      rulesSets: ['BB2025'],
      positions: [],
    });

    const html = await service.render(race);

    expect(html).toContain('<tr class="mismatch">');
    expect(html).toContain(
      '<td>Elven Union Team</td><td>Wood Elf</td><td class="mismatch-cell">MISMATCH</td>',
    );
  });

  it('leaves the name columns unemphasised in a verdict mismatch row', async () => {
    externalIds.forRace.mockResolvedValue({
      bbl: ['9'],
      tp: ['woodelf'],
      name: [],
    });
    bbl.raceFor.mockResolvedValue({
      bblId: '9',
      listName: 'Elven Union Team',
      teamPageName: 'Elven Union Team',
      teamPageCount: 1,
      teamCodes: [],
    });
    tp.raceFor.mockResolvedValue({
      teamRaceCode: 'woodelf',
      raceName: 'Wood Elf',
      rulesSets: ['BB2025'],
      positions: [],
    });

    const html = await service.render(race);

    expect(html).not.toContain(
      '<td class="mismatch-cell">Elven Union Team</td>',
    );
    expect(html).not.toContain('<td class="mismatch-cell">Wood Elf</td>');
  });

  it('omits the agreement table when either side has no name', async () => {
    externalIds.forRace.mockResolvedValue({ bbl: ['5'], tp: [], name: [] });
    bbl.raceFor.mockResolvedValue({
      bblId: '5',
      listName: 'Dwarf Team',
      teamPageName: 'Dwarf Team',
      teamPageCount: 1,
      teamCodes: [],
    });

    const html = await service.render(race);

    expect(html).not.toContain('name agreement');
  });

  it('renders a single note when no source has anything for the race', async () => {
    const html = await service.render(race);

    expect(html).toBe(
      '<p class="note">No raw data for race &quot;Dwarf&quot; in BBL, TP or the curated files.</p>',
    );
  });
});

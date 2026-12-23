import { Test } from '@nestjs/testing';
import { load } from 'cheerio';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { BblSkillRef } from '../shared/skill-entry.service';
import { SkillEntryService } from '../shared/skill-entry.service';
import type { BblPage } from '../source/bbl-page.types';
import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';
import { PositionPageParser } from './position-page-parser';

function positionPage(html: string, typID = '33'): BblPage {
  return { type: 'pt', params: { typID }, load: () => load(html) };
}

function characteristicsTable(skillsCell = '&nbsp;'): string {
  return (
    '<table>' +
    '<tr class="trlisthead">' +
    '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
    '</tr>' +
    '<tr class="trborder">' +
    `<td>6</td><td>4</td><td>4+</td><td>6+</td><td>10+</td><td>${skillsCell}</td>` +
    '</tr>' +
    '</table>'
  );
}

describe('PositionPageParser', () => {
  let parser: PositionPageParser;
  let skillEntries: MockProxy<SkillEntryService>;

  beforeEach(async () => {
    skillEntries = mock<SkillEntryService>();
    skillEntries.resolveSkillRefs.mockImplementation((entry: string) => [
      { name: entry },
    ]);
    // NormalizeExtractedTextService is pure and dependency-free, so it is
    // passed real rather than mocked with a copy of its algorithm.
    const moduleRef = await Test.createTestingModule({
      providers: [
        PositionPageParser,
        NormalizeExtractedTextService,
        { provide: SkillEntryService, useValue: skillEntries },
      ],
    }).compile();
    parser = moduleRef.get(PositionPageParser);
  });

  it('extracts the name and a single race', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<div>Can play for:</div>' +
        '<a href="default.asp?p=tl#16">Orc Team</a>',
      '10',
    );
    expect(parser.extractPosition(page)).toEqual({
      typId: '10',
      name: 'Orc Lineman',
      races: [{ bblId: '16', name: 'Orc Team' }],
      isStarPlayer: false,
      characteristics: undefined,
      skills: [],
    });
  });

  it('extracts multiple races for a multi-race position', () => {
    const page = positionPage(
      '<h1>Goblin Linemen</h1>' +
        '<div>Can play for:</div>' +
        '<a href="default.asp?p=tl#48">College of Shadow</a>' +
        '<a href="default.asp?p=tl#7">Goblin Team</a>',
      '33',
    );
    expect(parser.extractPosition(page)).toEqual({
      typId: '33',
      name: 'Goblin Linemen',
      races: [
        { bblId: '48', name: 'College of Shadow' },
        { bblId: '7', name: 'Goblin Team' },
      ],
      isStarPlayer: false,
      characteristics: undefined,
      skills: [],
    });
  });

  it('returns an empty races array when no race is listed', () => {
    const page = positionPage(
      '<h1>Norse Catchers</h1><div>Can play for:</div>',
      '121',
    );
    expect(parser.extractPosition(page)).toEqual({
      typId: '121',
      name: 'Norse Catchers',
      races: [],
      isStarPlayer: false,
      characteristics: undefined,
      skills: [],
    });
  });

  it('deduplicates a race listed twice', () => {
    const page = positionPage(
      '<h1>Lineman</h1>' +
        '<a href="default.asp?p=tl#16">Orc Team</a>' +
        '<a href="default.asp?p=tl#16">Orc Team</a>',
      '10',
    );
    expect(parser.extractPosition(page)?.races).toEqual([
      { bblId: '16', name: 'Orc Team' },
    ]);
  });

  it('returns undefined when the position page has no <h1> name', () => {
    const page = positionPage(
      '<div>Can play for:</div><a href="default.asp?p=tl#16">Orc Team</a>',
      '10',
    );
    expect(parser.extractPosition(page)).toBeUndefined();
  });

  it('returns undefined when the typID param is missing', () => {
    const page: BblPage = {
      type: 'pt',
      params: {},
      load: () => load('<h1>Orc Lineman</h1>'),
    };
    expect(parser.extractPosition(page)).toBeUndefined();
  });

  it('flags a star player when the None (star player) marker is present', () => {
    const page = positionPage(
      '<h1>Wilhelm Chaney</h1>' +
        '<table><tr><td>Skills:</td><td>None (star player)</td></tr></table>',
      '99',
    );
    expect(parser.extractPosition(page)?.isStarPlayer).toBe(true);
  });

  it('does not flag a star player when the marker is absent', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' + '<a href="default.asp?p=tl#16">Orc Team</a>',
      '10',
    );
    expect(parser.extractPosition(page)?.isStarPlayer).toBe(false);
  });

  it('normalizes internal non-breaking spaces in the name and race name', () => {
    const page = positionPage(
      '<h1>Orc&nbsp;Lineman</h1>' +
        '<div>Can play for:</div>' +
        '<a href="default.asp?p=tl#16">Orc&nbsp;Team</a>',
      '10',
    );
    expect(parser.extractPosition(page)).toEqual({
      typId: '10',
      name: 'Orc Lineman',
      races: [{ bblId: '16', name: 'Orc Team' }],
      isStarPlayer: false,
      characteristics: undefined,
      skills: [],
    });
  });

  const CHARACTERISTICS_TABLE =
    '<table>' +
    '<tr class="trlisthead">' +
    '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
    '</tr>' +
    '<tr class="trborder">' +
    '<td>6</td><td>4</td><td>4+</td><td>6+</td><td>10+</td><td>Thick Skull</td>' +
    '</tr>' +
    '</table>';

  it('extracts the characteristics line, stripping the plus suffixes', () => {
    const page = positionPage(
      '<h1>Bull Centaur</h1>' +
        '<a href="default.asp?p=tl#16">Dwarf Team</a>' +
        CHARACTERISTICS_TABLE,
      '10',
    );
    expect(parser.extractPosition(page)?.characteristics).toEqual({
      move: 6,
      strength: 4,
      agility: 4,
      passing: 6,
      armour: 10,
    });
  });

  it('parses a dash Passing cell as null', () => {
    const page = positionPage(
      '<h1>Bonobo</h1>' +
        '<a href="default.asp?p=tl#16">College of Beasts</a>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>6</td><td>3</td><td>3+</td><td>-</td><td>8+</td><td>Loner</td>' +
        '</tr>' +
        '</table>',
      '219',
    );
    expect(parser.extractPosition(page)?.characteristics).toEqual({
      move: 6,
      strength: 3,
      agility: 3,
      passing: null,
      armour: 8,
    });
  });

  it('returns undefined characteristics when the page has no characteristics table', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1><a href="default.asp?p=tl#16">Orc Team</a>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('returns undefined characteristics when the values row has fewer than five cells', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>6</td><td>4</td><td>3+</td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('does not read a table whose headers are out of MA/ST/AG/PA/AV order', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>ST</th><th>MA</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>4</td><td>6</td><td>4+</td><td>6+</td><td>10+</td><td>&nbsp;</td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('ignores other trlisthead tables and reads the MA/ST/AG/PA/AV one', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table><tr class="trlisthead"><th>Season</th><th>Team</th></tr>' +
        '<tr class="trborder"><td>2019</td><td>Orcland</td></tr></table>' +
        CHARACTERISTICS_TABLE,
      '10',
    );
    expect(parser.extractPosition(page)?.characteristics).toEqual({
      move: 6,
      strength: 4,
      agility: 4,
      passing: 6,
      armour: 10,
    });
  });

  it('returns undefined characteristics when a non-Passing cell is unreadable', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>6</td><td>?</td><td>3+</td><td>4+</td><td>9+</td><td></td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('returns undefined characteristics when the Passing cell is unreadable garbage, not a dash', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>6</td><td>4</td><td>3+</td><td>?</td><td>9+</td><td></td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('rejects a cell with a numeric prefix followed by garbage', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>6x</td><td>4</td><td>3+</td><td>4+</td><td>9+</td><td></td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('does not flag a star player when no table cell carries the marker', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table><tr><td>Skills:</td><td>Block</td></tr></table>',
      '10',
    );
    expect(parser.extractPosition(page)?.isStarPlayer).toBe(false);
  });

  it('reads the characteristics when the values row has exactly the five characteristic cells', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>6</td><td>4</td><td>4+</td><td>6+</td><td>10+</td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    expect(parser.extractPosition(page)?.characteristics).toEqual({
      move: 6,
      strength: 4,
      agility: 4,
      passing: 6,
      armour: 10,
    });
  });

  it('reads only the td cells of the values row, ignoring a th row label', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder"><th>Row</th>' +
        '<td>6</td><td>4</td><td>4+</td><td>6+</td><td>10+</td><td>Block</td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position?.characteristics).toEqual({
      move: 6,
      strength: 4,
      agility: 4,
      passing: 6,
      armour: 10,
    });
    expect(position?.skills).toEqual([{ name: 'Block' }]);
  });

  it('rejects a cell with garbage before the number', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>x6</td><td>4</td><td>3+</td><td>4+</td><td>9+</td><td></td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    const position = parser.extractPosition(page);
    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('reads the skills from the MA/ST/AG/PA/AV table, not from another trlisthead table', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table><tr class="trlisthead"><th>Season</th><th>Team</th></tr>' +
        '<tr class="trborder"><td>2019</td><td>Orcland</td><td>a</td><td>b</td><td>c</td><td>Not Skills</td></tr></table>' +
        CHARACTERISTICS_TABLE,
      '10',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([
      { name: 'Thick Skull' },
    ]);
  });

  it('reports no skills for a table whose headers are out of MA/ST/AG/PA/AV order', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>ST</th><th>MA</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>4</td><td>6</td><td>4+</td><td>6+</td><td>10+</td><td>Block</td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([]);
  });

  it('extracts the skills column, splitting only on top-level commas', () => {
    const refsByEntry: Record<string, BblSkillRef[]> = {
      'Loner (4+)': [{ name: 'Loner', attributeValue: '4+' }],
      'Bone-Head': [{ name: 'Bone-Head' }],
      'Mighty Blow (+1)': [{ name: 'Mighty Blow', attributeValue: '+1' }],
      'Thick Skull': [{ name: 'Thick Skull' }],
      'Throw Team-Mate': [{ name: 'Throw Team-Mate' }],
    };
    skillEntries.resolveSkillRefs.mockImplementation(
      (entry: string) => refsByEntry[entry] ?? [],
    );
    const page = positionPage(
      '<h1>Ogre</h1>' +
        '<a href="default.asp?p=tl#16">Human Team</a>' +
        characteristicsTable(
          'Loner (4+), Bone-Head, Mighty Blow (+1), Thick Skull, Throw Team-Mate&nbsp;',
        ),
      '110',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([
      { name: 'Loner', attributeValue: '4+' },
      { name: 'Bone-Head' },
      { name: 'Mighty Blow', attributeValue: '+1' },
      { name: 'Thick Skull' },
      { name: 'Throw Team-Mate' },
    ]);
    expect(skillEntries.resolveSkillRefs.mock.calls.map(([e]) => e)).toEqual([
      'Loner (4+)',
      'Bone-Head',
      'Mighty Blow (+1)',
      'Thick Skull',
      'Throw Team-Mate',
    ]);
  });

  it('passes each comma-split entry to the skill entry resolver', () => {
    skillEntries.resolveSkillRefs
      .mockReturnValueOnce([{ name: 'Loner', attributeValue: '4+' }])
      .mockReturnValueOnce([{ name: 'Mighty Blow', attributeValue: '+1' }]);
    const page = positionPage(
      '<h1>Ogre</h1>' +
        '<a href="default.asp?p=tl#16">Human Team</a>' +
        characteristicsTable('Loner(4+), Mighty Blow(+1)'),
      '110',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([
      { name: 'Loner', attributeValue: '4+' },
      { name: 'Mighty Blow', attributeValue: '+1' },
    ]);
    expect(skillEntries.resolveSkillRefs.mock.calls.map(([e]) => e)).toEqual([
      'Loner(4+)',
      'Mighty Blow(+1)',
    ]);
  });

  it('flattens the refs the resolver returns for a single entry', () => {
    skillEntries.resolveSkillRefs.mockReturnValue([
      { name: 'Leap' },
      { name: 'Right Stuff' },
    ]);
    const page = positionPage(
      '<h1>Ogre</h1>' +
        '<a href="default.asp?p=tl#16">Human Team</a>' +
        characteristicsTable('Leap Right Stuff'),
      '110',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([
      { name: 'Leap' },
      { name: 'Right Stuff' },
    ]);
    expect(skillEntries.resolveSkillRefs.mock.calls.map(([e]) => e)).toEqual([
      'Leap Right Stuff',
    ]);
  });

  it('drops an entry the resolver resolves to no skills', () => {
    skillEntries.resolveSkillRefs.mockImplementation((entry: string) =>
      entry === 'Stunty' ? [{ name: 'Stunty' }] : [],
    );
    const page = positionPage(
      '<h1>Ogre</h1>' +
        '<a href="default.asp?p=tl#16">Human Team</a>' +
        characteristicsTable(
          "Stunty, Stunty(Note: comes with Brick Far'th, included in his price)",
        ),
      '110',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([{ name: 'Stunty' }]);
    expect(skillEntries.resolveSkillRefs.mock.calls.map(([e]) => e)).toEqual([
      'Stunty',
      "Stunty(Note: comes with Brick Far'th",
      'included in his price)',
    ]);
  });

  it('reports no skills for a blank skills cell', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<a href="default.asp?p=tl#16">Orc Team</a>' +
        characteristicsTable('&nbsp;'),
      '10',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([]);
  });

  it('reports no skills when the characteristics row has no sixth (Skills) cell', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1>' +
        '<a href="default.asp?p=tl#16">Orc Team</a>' +
        '<table>' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr class="trborder">' +
        '<td>6</td><td>4</td><td>4+</td><td>6+</td><td>10+</td>' +
        '</tr>' +
        '</table>',
      '10',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([]);
  });

  it('reports no skills when the page has no characteristics table', () => {
    const page = positionPage(
      '<h1>Orc Lineman</h1><a href="default.asp?p=tl#16">Orc Team</a>',
      '10',
    );
    expect(parser.extractPosition(page)?.skills).toEqual([]);
  });
});

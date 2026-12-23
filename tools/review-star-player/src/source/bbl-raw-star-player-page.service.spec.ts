import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { StarPlayerNameMatcherService } from '../shared/star-player-name-matcher.service';
import { BblMirrorReaderService } from './bbl-mirror-reader.service';
import { BblRawStarPlayerPageService } from './bbl-raw-star-player-page.service';
import { BblSkillEntryService } from './bbl-skill-entry.service';

function starPage(name: string): string {
  return `<html><body>
<h1>${name}</h1>
<table><tr><td>${name}</td><td>inducement price: 230&nbsp;000 gp</td></tr></table>
<table><tr><td>Star Player</td></tr>
<tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>
<tr><td>8</td><td>3</td><td>2+</td><td>5+</td><td>8+</td><td>Loner(4+), Catch, Dodge</td></tr>
</table>
<table class="tblist"><tr class="trlisthead"><th><b>Can play for:</b></th></tr>
<tr><td class="small"><span class='opaque70'>Any team with </span>Elven&nbsp;Kingdoms&nbsp;League&nbsp;</td></tr></table>
<table><tr><th colspan="2">Improvements categories</th></tr>
<tr><td>primary:<br>secondary:</td><td>None (star player)</td></tr></table>
</body></html>`;
}

const REGULAR_PAGE = `<html><body><h1>Dwarf Blitzer</h1>
<table><tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>
<tr><td>5</td><td>3</td><td>3+</td><td>4+</td><td>9+</td><td>Block</td></tr></table>
<table><tr><td>primary:</td><td>General, Strength</td></tr></table>
</body></html>`;

function defaultSkillEntries(): MockProxy<BblSkillEntryService> {
  const skillEntries = mock<BblSkillEntryService>();
  skillEntries.parseCell.mockReturnValue([]);
  return skillEntries;
}

async function makeService(
  reader: MockProxy<BblMirrorReaderService>,
  skillEntries: MockProxy<BblSkillEntryService> = defaultSkillEntries(),
): Promise<BblRawStarPlayerPageService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      BblRawStarPlayerPageService,
      { provide: BblMirrorReaderService, useValue: reader },
      StarPlayerNameMatcherService,
      { provide: BblSkillEntryService, useValue: skillEntries },
    ],
  }).compile();
  return moduleRef.get(BblRawStarPlayerPageService);
}

describe('BblRawStarPlayerPageService', () => {
  it('parses a star page addressed by typID', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(starPage('Eldril Sidewinder'));
    const skillEntries = defaultSkillEntries();
    skillEntries.parseCell.mockReturnValue([
      { name: 'Loner', attributeValue: '4+' },
      { name: 'Catch', attributeValue: undefined },
      { name: 'Dodge', attributeValue: undefined },
    ]);
    const service = await makeService(reader, skillEntries);

    expect(await service.starFor('126')).toEqual({
      typId: '126',
      name: 'Eldril Sidewinder',
      cost: '230 000 gp',
      canPlayFor: 'Any team with Elven Kingdoms League',
      skills: 'Loner(4+), Catch, Dodge',
      skillRefs: [
        { name: 'Loner', attributeValue: '4+' },
        { name: 'Catch', attributeValue: undefined },
        { name: 'Dodge', attributeValue: undefined },
      ],
      characteristics: {
        move: '8',
        strength: '3',
        agility: '2+',
        passing: '5+',
        armour: '8+',
      },
    });
  });

  it('returns undefined for a page that is not a star player', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(REGULAR_PAGE);
    const service = await makeService(reader);

    expect(await service.starFor('7')).toBeUndefined();
  });

  it('returns undefined for a typID that is not in the mirror', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(undefined);
    const service = await makeService(reader);

    expect(await service.starFor('999')).toBeUndefined();
  });

  it('rejects a non-numeric typID without touching the mirror', async () => {
    const reader = mock<BblMirrorReaderService>();
    const service = await makeService(reader);

    expect(await service.starFor('../etc')).toBeUndefined();
    expect(reader.readPage).not.toHaveBeenCalled();
  });

  it.each(['12abc', 'x12', ''])(
    'rejects the non-numeric typID %j without touching the mirror',
    async (typId) => {
      const reader = mock<BblMirrorReaderService>();
      const service = await makeService(reader);

      expect(await service.starFor(typId)).toBeUndefined();
      expect(reader.readPage).not.toHaveBeenCalled();
    },
  );

  it('caches a parsed page', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(starPage('Eldril Sidewinder'));
    const service = await makeService(reader);

    await service.starFor('126');
    await service.starFor('126');

    expect(reader.readPage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a page that is not in the mirror', undefined],
    ['a page that is not a star player', REGULAR_PAGE],
  ])('caches the miss for %s', async (_label, page) => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(page);
    const service = await makeService(reader);

    await service.starFor('7');

    expect(await service.starFor('7')).toBeUndefined();
    expect(reader.readPage).toHaveBeenCalledTimes(1);
  });

  it('finds a star by name through the mirror sweep', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.listPositionPageFilenames.mockResolvedValue([
      'default.asp?p=pt&typID=7',
      'default.asp?p=pt&typID=126',
    ]);
    reader.readPage.mockImplementation((filename) =>
      Promise.resolve(
        filename.endsWith('126') ? starPage('Eldril Sidewinder') : REGULAR_PAGE,
      ),
    );
    const service = await makeService(reader);

    const star = await service.starForName('Eldril Sidewinder');

    expect(star?.typId).toBe('126');
  });

  it('sweeps the mirror only once across name lookups', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.listPositionPageFilenames.mockResolvedValue([
      'default.asp?p=pt&typID=126',
    ]);
    reader.readPage.mockResolvedValue(starPage('Eldril Sidewinder'));
    const service = await makeService(reader);

    await service.starForName('Eldril Sidewinder');
    await service.starForName('Nobody At All');

    expect(reader.listPositionPageFilenames).toHaveBeenCalledTimes(1);
  });

  it('falls back to a normalized name match when the exact spelling differs', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.listPositionPageFilenames.mockResolvedValue([
      'default.asp?p=pt&typID=126',
    ]);
    reader.readPage.mockResolvedValue(starPage('Dolfar Longstride (& Grak)'));
    const service = await makeService(reader);

    const star = await service.starForName('Dolfar Longstride');

    expect(star?.typId).toBe('126');
  });

  it('prefers the exact-name page over an earlier page sharing the normalized name', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.listPositionPageFilenames.mockResolvedValue([
      'default.asp?p=pt&typID=126',
      'default.asp?p=pt&typID=127',
    ]);
    reader.readPage.mockImplementation((filename: string) =>
      Promise.resolve(
        starPage(
          filename.endsWith('typID=126')
            ? 'Dolfar Longstride (& Grak)'
            : 'Dolfar Longstride',
        ),
      ),
    );
    const service = await makeService(reader);

    const star = await service.starForName('Dolfar Longstride');

    expect(star?.typId).toBe('127');
  });

  it('returns undefined for a name no star page carries', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.listPositionPageFilenames.mockResolvedValue([]);
    const service = await makeService(reader);

    expect(await service.starForName('Nobody At All')).toBeUndefined();
  });

  it('renders a page with no readable characteristics table as undefined characteristics', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(
      '<html><body><h1>Mystery Star</h1><table><tr><td>None (star player)</td></tr></table></body></html>',
    );
    const service = await makeService(reader);

    const star = await service.starFor('55');

    expect(star).toEqual({
      typId: '55',
      name: 'Mystery Star',
      cost: undefined,
      canPlayFor: undefined,
      skills: undefined,
      skillRefs: [],
      characteristics: undefined,
    });
  });

  it('renders undefined characteristics and skills when the data row is short a cell', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(
      `<html><body><h1>Short Row Star</h1>
<table><tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>
<tr><td>8</td><td>3</td><td>2+</td></tr></table>
<table><tr><td>None (star player)</td></tr></table>
</body></html>`,
    );
    const service = await makeService(reader);

    const star = await service.starFor('56');

    expect(star).toBeDefined();
    expect(star?.characteristics).toBeUndefined();
    expect(star?.skills).toBeUndefined();
  });

  it('renders undefined characteristics when a characteristic cell is unreadable', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(
      `<html><body><h1>Bad Value Star</h1>
<table><tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>
<tr><td>8</td><td>3</td><td>N/A</td><td>5+</td><td>8+</td><td>Dodge</td></tr></table>
<table><tr><td>None (star player)</td></tr></table>
</body></html>`,
    );
    const service = await makeService(reader);

    const star = await service.starFor('57');

    expect(star).toBeDefined();
    expect(star?.characteristics).toBeUndefined();
    expect(star?.skills).toBeUndefined();
  });

  it('parses the sixth cell of the characteristics row as the skills cell', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(
      '<h1>Grombrindal</h1><table>' +
        '<tr><td>None (star player)</td></tr>' +
        '<tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>' +
        '<tr><td>5</td><td>4</td><td>4</td><td>5</td><td>9</td>' +
        '<td>Block, Loner (4+)</td></tr>' +
        '</table>',
    );
    const skillEntries = defaultSkillEntries();
    skillEntries.parseCell.mockReturnValue([
      { name: 'Block', attributeValue: undefined },
      { name: 'Loner', attributeValue: '4+' },
    ]);
    const service = await makeService(reader, skillEntries);

    const star = await service.starFor('900');

    expect(skillEntries.parseCell).toHaveBeenCalledWith('Block, Loner (4+)');
    expect(star?.skillRefs).toEqual([
      { name: 'Block', attributeValue: undefined },
      { name: 'Loner', attributeValue: '4+' },
    ]);
  });

  it('reports no skill refs when the page has no skills cell', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.readPage.mockResolvedValue(
      '<h1>Grombrindal</h1><table>' +
        '<tr><td>None (star player)</td></tr>' +
        '<tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th></tr>' +
        '<tr><td>5</td><td>4</td><td>4</td><td>5</td><td>9</td></tr>' +
        '</table>',
    );
    const skillEntries = defaultSkillEntries();
    const service = await makeService(reader, skillEntries);

    const star = await service.starFor('900');

    // The absent verbatim `skills` string falls back to '', so the parser is
    // still called (with '') rather than skipped — unlike review-race's page
    // service, which only calls its parser when a skills cell exists at all.
    expect(skillEntries.parseCell).toHaveBeenCalledWith('');
    expect(star?.skillRefs).toEqual([]);
  });

  describe('page parsing', () => {
    const HEADER =
      '<tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>';

    async function parsed(body: string, typId = '300') {
      const reader = mock<BblMirrorReaderService>();
      reader.readPage.mockResolvedValue(
        `<html><body><h1>Odd Star</h1>${body}<table><tr><td>None (star player)</td></tr></table></body></html>`,
      );
      const service = await makeService(reader);
      return await service.starFor(typId);
    }

    it('reads an inducement price written without a space after the colon', async () => {
      const star = await parsed(
        '<table><tr><td>inducement price:230 000 gp</td></tr></table>',
      );

      expect(star?.cost).toBe('230 000 gp');
    });

    it('collapses runs of whitespace and non-breaking spaces in the page name', async () => {
      const reader = mock<BblMirrorReaderService>();
      reader.readPage.mockResolvedValue(
        '<h1>Eldril&nbsp;&nbsp; \n Sidewinder</h1><table><tr><td>None (star player)</td></tr></table>',
      );
      const service = await makeService(reader);

      expect((await service.starFor('1'))?.name).toBe('Eldril Sidewinder');
    });

    it('treats a star-marker page without a name as not a star page', async () => {
      const reader = mock<BblMirrorReaderService>();
      reader.readPage.mockResolvedValue(
        '<table><tr><td>None (star player)</td></tr></table>',
      );
      const service = await makeService(reader);

      expect(await service.starFor('2')).toBeUndefined();
    });

    it('reads no eligibility line from an empty Can play for cell', async () => {
      const star = await parsed(
        '<table><tr><th>Can play for:</th></tr><tr><td> </td></tr></table>',
      );

      expect(star).toBeDefined();
      expect(star?.canPlayFor).toBeUndefined();
    });

    it('only takes a th as the Can play for header and a td as its cell', async () => {
      const notHeader = await parsed(
        '<table><tr><td>Can play for:</td></tr><tr><td>Any team</td></tr></table>',
      );
      const notCell = await parsed(
        '<table><tr><th>Can play for:</th></tr><tr><th>Any team</th></tr></table>',
      );

      expect(notHeader).toBeDefined();
      expect(notCell).toBeDefined();
      expect(notHeader?.canPlayFor).toBeUndefined();
      expect(notCell?.canPlayFor).toBeUndefined();
    });

    it('reads an empty skills cell as no skills', async () => {
      const star = await parsed(
        `<table>${HEADER}<tr><td>8</td><td>3</td><td>2+</td><td>5+</td><td>8+</td><td> </td></tr></table>`,
      );

      expect(star?.characteristics).not.toBeUndefined();
      expect(star?.skills).toBeUndefined();
    });

    it('reads a characteristics row that has no skills cell', async () => {
      const star = await parsed(
        '<table><tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th></tr>' +
          '<tr><td>8</td><td>3</td><td>2+</td><td>5+</td><td>8+</td></tr></table>',
      );

      expect(star?.characteristics).toEqual({
        move: '8',
        strength: '3',
        agility: '2+',
        passing: '5+',
        armour: '8+',
      });
    });

    it('reads a dash passing value as undefined while keeping the rest', async () => {
      const star = await parsed(
        `<table>${HEADER}<tr><td>6</td><td>3</td><td>3+</td><td>-</td><td>9+</td><td>Block</td></tr></table>`,
      );

      expect(star?.characteristics).toEqual({
        move: '6',
        strength: '3',
        agility: '3+',
        passing: undefined,
        armour: '9+',
      });
    });

    it('reads multi-digit characteristic values', async () => {
      const star = await parsed(
        `<table>${HEADER}<tr><td>10</td><td>3</td><td>3+</td><td>4+</td><td>10+</td><td>Block</td></tr></table>`,
      );

      expect(star?.characteristics).toEqual({
        move: '10',
        strength: '3',
        agility: '3+',
        passing: '4+',
        armour: '10+',
      });
    });

    it.each([
      ['MA', ['x', '3', '3+', '4+', '9+']],
      ['ST', ['6', 'x', '3+', '4+', '9+']],
      ['AG', ['6', '3', 'x', '4+', '9+']],
      ['PA', ['6', '3', '3+', 'x', '9+']],
      ['AV', ['6', '3', '3+', '4+', 'x']],
      ['MA with a leading prefix', ['x8', '3', '3+', '4+', '9+']],
      ['AV with a trailing suffix', ['6', '3', '3+', '4+', '9x']],
    ])(
      'reads no characteristics when %s is unreadable',
      async (_label, cells) => {
        const star = await parsed(
          `<table>${HEADER}<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}<td>Block</td></tr></table>`,
        );

        expect(star).toBeDefined();
        expect(star?.characteristics).toBeUndefined();
      },
    );

    it('skips a partial header row and reads the row under the full header', async () => {
      const star = await parsed(
        '<table><tr><th>MA</th><td>decoy</td></tr><tr><td>1</td><td>1</td></tr>' +
          `${HEADER}<tr><td>8</td><td>3</td><td>2+</td><td>5+</td><td>8+</td><td>Dodge</td></tr></table>`,
      );

      expect(star?.characteristics?.move).toBe('8');
      expect(star?.skills).toBe('Dodge');
    });
  });

  it('keeps the first star page when two pages carry the same name', async () => {
    const reader = mock<BblMirrorReaderService>();
    reader.listPositionPageFilenames.mockResolvedValue([
      'default.asp?p=pt&typID=126',
      'default.asp?p=pt&typID=127',
    ]);
    reader.readPage.mockResolvedValue(starPage('Eldril Sidewinder'));
    const service = await makeService(reader);

    expect((await service.starForName('Eldril Sidewinder'))?.typId).toBe('126');
  });
});

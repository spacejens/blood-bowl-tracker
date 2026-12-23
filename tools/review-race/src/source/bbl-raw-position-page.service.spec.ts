import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { BblMirrorReaderService } from './bbl-mirror-reader.service';
import { BblRawPositionPageService } from './bbl-raw-position-page.service';
import { BblSkillEntryService } from './bbl-skill-entry.service';

const PAGE = `<h1>Dwarf Blitzer</h1>
<a href="default.asp?p=tl#5">Dwarf Team</a>
<a href="default.asp?p=tl#5">Dwarf Team</a>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>5</td><td>3</td><td>3+</td><td>-</td><td>9</td></tr></table>`;

describe('BblRawPositionPageService', () => {
  let service: BblRawPositionPageService;
  let reader: ReturnType<typeof mock<BblMirrorReaderService>>;
  let skillEntries: ReturnType<typeof mock<BblSkillEntryService>>;

  beforeEach(async () => {
    reader = mock<BblMirrorReaderService>();
    skillEntries = mock<BblSkillEntryService>();
    skillEntries.parseCell.mockReturnValue([]);

    const moduleRef = await Test.createTestingModule({
      providers: [
        BblRawPositionPageService,
        { provide: BblSkillEntryService, useValue: skillEntries },
        { provide: BblMirrorReaderService, useValue: reader },
      ],
    }).compile();
    service = moduleRef.get(BblRawPositionPageService);
  });

  it('addresses the page by its typID', async () => {
    reader.readPage.mockResolvedValue('<h1>Test</h1>');

    await service.positionFor('310');

    expect(reader.readPage).toHaveBeenCalledWith('default.asp?p=pt&typID=310');
  });

  it('extracts the h1 name', async () => {
    reader.readPage.mockResolvedValue('<h1>Dwarf Blitzer</h1>');

    const position = await service.positionFor('310');

    expect(position?.name).toBe('Dwarf Blitzer');
  });

  it('extracts every race link as bblId and name, deduplicated by id', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<a href="default.asp?p=tl#5">Dwarf Team</a>
<a href="default.asp?p=tl#5">Dwarf Team</a>`,
    );

    const position = await service.positionFor('310');

    expect(position?.races).toEqual([{ bblId: '5', name: 'Dwarf Team' }]);
  });

  it('sets isStarPlayer when a td reads "None (star player)"', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1><table><tr><td>None (star player)</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position?.isStarPlayer).toBe(true);
  });

  it('extracts MA/ST/AG/PA/AV from the row after the header row', async () => {
    reader.readPage.mockResolvedValue(PAGE);

    const position = await service.positionFor('310');

    expect(position?.characteristics).toEqual({
      move: '5',
      strength: '3',
      agility: '3+',
      passing: undefined,
      armour: '9',
    });
  });

  it('preserves a trailing plus on armour too', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>5</td><td>3</td><td>3+</td><td>-</td><td>9+</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position?.characteristics?.armour).toBe('9+');
  });

  it('returns undefined characteristics when a required cell is unparseable', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>x</td><td>3</td><td>3+</td><td>-</td><td>9</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('caches a parsed position and does not re-read the page on a second call', async () => {
    reader.readPage.mockResolvedValue(PAGE);

    await service.positionFor('310');
    const second = await service.positionFor('310');

    expect(second?.name).toBe('Dwarf Blitzer');
    expect(reader.readPage).toHaveBeenCalledTimes(1);
  });

  it('caches a missing page and does not re-read it on a second call', async () => {
    reader.readPage.mockResolvedValue(undefined);

    await service.positionFor('310');

    expect(await service.positionFor('310')).toBeUndefined();
    expect(reader.readPage).toHaveBeenCalledTimes(1);
  });

  it('skips a link with no href attribute when collecting races', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<a>No href here</a>
<a href="default.asp?p=tl#5">Dwarf Team</a>`,
    );

    const position = await service.positionFor('310');

    expect(position?.races).toEqual([{ bblId: '5', name: 'Dwarf Team' }]);
  });

  it('returns undefined characteristics when the row after the header has fewer than 5 cells', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>5</td><td>3</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('keeps the passing value verbatim when the cell is not a literal dash', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>5</td><td>3</td><td>3+</td><td>6+</td><td>9</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position?.characteristics?.passing).toBe('6+');
  });

  it('returns undefined characteristics when passing is present but unparseable', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>5</td><td>3</td><td>3+</td><td>x</td><td>9</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position).toBeDefined();
    expect(position?.characteristics).toBeUndefined();
  });

  it('returns undefined for a non-numeric typId without calling readPage', async () => {
    const position = await service.positionFor('abc');

    expect(position).toBeUndefined();
    expect(reader.readPage).not.toHaveBeenCalled();
  });

  it('returns undefined when the page is absent', async () => {
    reader.readPage.mockResolvedValue(undefined);

    const position = await service.positionFor('310');

    expect(position).toBeUndefined();
  });

  it('returns undefined when the page has no h1', async () => {
    reader.readPage.mockResolvedValue('<div>No heading</div>');

    const position = await service.positionFor('310');

    expect(position).toBeUndefined();
  });

  it('parses the sixth cell of the characteristics row as the skills cell', async () => {
    skillEntries.parseCell.mockReturnValue([
      { name: 'Block', attributeValue: undefined },
      { name: 'Loner', attributeValue: '4+' },
    ]);
    reader.readPage.mockResolvedValue(
      '<h1>Dwarf Blitzer</h1><table>' +
        '<tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>' +
        '<tr><td>6</td><td>3</td><td>3</td><td>4</td><td>9</td>' +
        '<td>Block, Loner (4+)</td></tr>' +
        '</table>',
    );

    const position = await service.positionFor('310');

    expect(skillEntries.parseCell).toHaveBeenCalledWith('Block, Loner (4+)');
    expect(position?.skills).toEqual([
      { name: 'Block', attributeValue: undefined },
      { name: 'Loner', attributeValue: '4+' },
    ]);
  });

  it('reports no starting skills when the row has no skills cell, without parsing anything', async () => {
    reader.readPage.mockResolvedValue(
      '<h1>Dwarf Blitzer</h1><table>' +
        '<tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th></tr>' +
        '<tr><td>6</td><td>3</td><td>3</td><td>4</td><td>9</td></tr>' +
        '</table>',
    );

    const position = await service.positionFor('310');

    expect(skillEntries.parseCell).not.toHaveBeenCalled();
    expect(position?.skills).toEqual([]);
  });

  it.each(['x123', '123x'])(
    'returns undefined for a typId that is not purely numeric (%s) without calling readPage',
    async (typId) => {
      expect(await service.positionFor(typId)).toBeUndefined();
      expect(reader.readPage).not.toHaveBeenCalled();
    },
  );

  it('keeps a multi-digit race id, and skips a race link with no text', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<a href="default.asp?p=tl#12">Dwarf Team</a>
<a href="default.asp?p=tl#13"></a>`,
    );

    const position = await service.positionFor('310');

    expect(position?.races).toEqual([{ bblId: '12', name: 'Dwarf Team' }]);
  });

  it('is not a star player when no cell reads "None (star player)"', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1><table><tr><td>Blitzer</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position?.isStarPlayer).toBe(false);
  });

  it('reads the characteristics and skills from the MA/ST/AG/PA/AV header row, ignoring look-alike rows before it', async () => {
    skillEntries.parseCell.mockReturnValue([
      { name: 'Block', attributeValue: undefined },
    ]);
    reader.readPage.mockResolvedValue(
      '<h1>Dwarf Blitzer</h1>' +
        '<table><tr><td>Name</td></tr><tr><td>1</td><td>1</td><td>1</td><td>1</td><td>1</td><td>Name row skills</td></tr></table>' +
        '<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>XX</td></tr>' +
        '<tr><td>1</td><td>1</td><td>1</td><td>1</td><td>1</td><td>Decoy skills</td></tr></table>' +
        '<table><tr><th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th></tr>' +
        '<tr><td>6</td><td>3</td><td>3</td><td>4</td><td>9</td><td>Block</td></tr></table>',
    );

    const position = await service.positionFor('310');

    expect(position?.characteristics).toEqual({
      move: '6',
      strength: '3',
      agility: '3',
      passing: '4',
      armour: '9',
    });
    expect(skillEntries.parseCell).toHaveBeenCalledTimes(1);
    expect(skillEntries.parseCell).toHaveBeenCalledWith('Block');
  });

  it.each(['x5', '5x', '5++'])(
    'treats a characteristic cell of "%s" as unreadable',
    async (cell) => {
      reader.readPage.mockResolvedValue(
        `<h1>Position</h1>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>${cell}</td><td>3</td><td>3+</td><td>-</td><td>9</td></tr></table>`,
      );

      const position = await service.positionFor('310');

      expect(position).toBeDefined();
      expect(position?.characteristics).toBeUndefined();
    },
  );

  it('keeps multi-digit characteristic values', async () => {
    reader.readPage.mockResolvedValue(
      `<h1>Position</h1>
<table><tr><td>MA</td><td>ST</td><td>AG</td><td>PA</td><td>AV</td></tr>
<tr><td>10</td><td>3</td><td>3+</td><td>-</td><td>11+</td></tr></table>`,
    );

    const position = await service.positionFor('310');

    expect(position?.characteristics).toEqual({
      move: '10',
      strength: '3',
      agility: '3+',
      passing: undefined,
      armour: '11+',
    });
  });

  it('trims the name and collapses non-breaking spaces and whitespace runs', async () => {
    reader.readPage.mockResolvedValue(
      '<h1>\u00a0 Dwarf\u00a0\u00a0Blitzer \n</h1>',
    );

    const position = await service.positionFor('310');

    expect(position?.name).toBe('Dwarf Blitzer');
  });
});

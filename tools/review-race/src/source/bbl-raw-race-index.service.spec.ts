import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { BblMirrorReaderService } from './bbl-mirror-reader.service';
import { BblRawRaceIndexService } from './bbl-raw-race-index.service';

describe('BblRawRaceIndexService', () => {
  let service: BblRawRaceIndexService;
  let reader: ReturnType<typeof mock<BblMirrorReaderService>>;

  beforeEach(async () => {
    reader = mock<BblMirrorReaderService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        BblRawRaceIndexService,
        { provide: BblMirrorReaderService, useValue: reader },
      ],
    }).compile();
    service = moduleRef.get(BblRawRaceIndexService);
  });

  it('reads the race list page and exposes a race name', async () => {
    reader.readPage.mockResolvedValue(
      '<a name="5"></a><b>Dwarf Team</b><a name="6"></a><b>Elven Union Team</b>',
    );
    reader.listTeamPageFilenames.mockResolvedValue([]);

    const race = await service.raceFor('5');

    expect(race?.listName).toBe('Dwarf Team');
  });

  it('ignores non-numeric anchors in the race list', async () => {
    reader.readPage.mockResolvedValue(
      '<a name="top"></a><b>Ignore me</b><a name="5"></a><b>Dwarf Team</b>',
    );
    reader.listTeamPageFilenames.mockResolvedValue([]);

    const race = await service.raceFor('5');

    expect(race?.listName).toBe('Dwarf Team');
  });

  it('collects team pages naming the race', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve('<a name="5"></a><b>Dwarf Team</b>');
      }
      if (
        filename === 'default.asp?p=tm&t=ABC' ||
        filename === 'default.asp?p=tm&t=DEF'
      ) {
        return Promise.resolve(teamPageHtml);
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue([
      'default.asp?p=tm&t=ABC',
      'default.asp?p=tm&t=DEF',
    ]);

    const race = await service.raceFor('5');

    expect(race?.teamPageCount).toBe(2);
    expect(race?.teamCodes).toEqual(['ABC', 'DEF']);
    expect(race?.teamPageName).toBe('Dwarf Team');
  });

  it('normalises nbsp-prefixed team-page race cells', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td>&nbsp;<a href="default.asp?p=tl#5">Dwarf&nbsp;Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve(undefined);
      }
      if (filename === 'default.asp?p=tm&t=TEST') {
        return Promise.resolve(teamPageHtml);
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue(['default.asp?p=tm&t=TEST']);

    const race = await service.raceFor('5');

    expect(race?.teamPageName).toBe('Dwarf Team');
  });

  it('returns undefined for a bblId no source page mentions', async () => {
    reader.readPage.mockResolvedValue('<a name="5"></a><b>Dwarf Team</b>');
    reader.listTeamPageFilenames.mockResolvedValue([]);

    const race = await service.raceFor('999');

    expect(race).toBeUndefined();
  });

  it('returns an entry with listName undefined for a race known only from team pages', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve(undefined);
      }
      if (filename === 'default.asp?p=tm&t=ABC') {
        return Promise.resolve(teamPageHtml);
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue(['default.asp?p=tm&t=ABC']);

    const race = await service.raceFor('5');

    expect(race).not.toBeUndefined();
    expect(race?.listName).toBeUndefined();
    expect(race?.teamPageName).toBe('Dwarf Team');
  });

  it('scans the mirror exactly once across two raceFor calls', async () => {
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve(
          '<a name="5"></a><b>Dwarf Team</b><a name="6"></a><b>Elven Union Team</b>',
        );
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue([]);

    await service.raceFor('5');
    await service.raceFor('6');

    expect(reader.readPage).toHaveBeenCalledTimes(1);
    expect(reader.readPage).toHaveBeenCalledWith('default.asp?p=tl');
  });

  it('does not record a race entry for an anchor immediately followed by an empty bold tag', async () => {
    reader.readPage.mockResolvedValue(
      '<a name="5"></a><b></b><a name="6"></a><b>Elven Union Team</b>',
    );
    reader.listTeamPageFilenames.mockResolvedValue([]);

    const race5 = await service.raceFor('5');
    const race6 = await service.raceFor('6');

    expect(race5).toBeUndefined();
    expect(race6?.listName).toBe('Elven Union Team');
  });

  it('ignores an anchor tag with no name attribute in the race list', async () => {
    reader.readPage.mockResolvedValue(
      '<a></a><b>Ignore me</b><a name="5"></a><b>Dwarf Team</b>',
    );
    reader.listTeamPageFilenames.mockResolvedValue([]);

    const race = await service.raceFor('5');

    expect(race?.listName).toBe('Dwarf Team');
  });

  it('ignores a team page whose "Race:" cell has no name or no id link', async () => {
    const noNameHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5"></a></td></tr></table>';
    const noIdHtml =
      '<table><tr><td>Race:</td><td>Dwarf Team</td></tr></table>';
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve(undefined);
      }
      if (filename === 'default.asp?p=tm&t=NONAME') {
        return Promise.resolve(noNameHtml);
      }
      if (filename === 'default.asp?p=tm&t=NOID') {
        return Promise.resolve(noIdHtml);
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue([
      'default.asp?p=tm&t=NONAME',
      'default.asp?p=tm&t=NOID',
    ]);

    const race = await service.raceFor('5');

    expect(race).toBeUndefined();
  });

  it('falls back to the filename when a team page filename does not match the t= pattern', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve(undefined);
      }
      if (filename === 'weird-filename.html') {
        return Promise.resolve(teamPageHtml);
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue(['weird-filename.html']);

    const race = await service.raceFor('5');

    expect(race?.teamCodes).toEqual(['weird-filename.html']);
  });

  it('skips a listed team page filename whose contents are missing from the mirror', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve(undefined);
      }
      if (filename === 'default.asp?p=tm&t=ABC') {
        return Promise.resolve(teamPageHtml);
      }
      if (filename === 'default.asp?p=tm&t=MISSING') {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue([
      'default.asp?p=tm&t=MISSING',
      'default.asp?p=tm&t=ABC',
    ]);

    const race = await service.raceFor('5');

    expect(race?.teamPageCount).toBe(1);
    expect(race?.teamCodes).toEqual(['ABC']);
  });

  it('survives a missing race-list page', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) => {
      if (filename === 'default.asp?p=tl') {
        return Promise.resolve(undefined);
      }
      if (filename === 'default.asp?p=tm&t=ABC') {
        return Promise.resolve(teamPageHtml);
      }
      return Promise.resolve(undefined);
    });
    reader.listTeamPageFilenames.mockResolvedValue(['default.asp?p=tm&t=ABC']);

    const race = await service.raceFor('5');

    expect(race).not.toBeUndefined();
    expect(race?.listName).toBeUndefined();
  });

  it('keeps multi-digit race ids from both the race list and team page links', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#12">Dwarf Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) =>
      Promise.resolve(
        filename === 'default.asp?p=tl'
          ? '<a name="12"></a><b>Dwarf Team</b>'
          : teamPageHtml,
      ),
    );
    reader.listTeamPageFilenames.mockResolvedValue(['default.asp?p=tm&t=ABC']);

    const race = await service.raceFor('12');

    expect(race?.listName).toBe('Dwarf Team');
    expect(race?.teamPageCount).toBe(1);
  });

  it.each(['top5', '5top'])(
    'ignores a race list anchor whose name is not purely numeric (%s)',
    async (anchor) => {
      reader.readPage.mockResolvedValue(
        `<a name="${anchor}"></a><b>Ignore me</b>`,
      );
      reader.listTeamPageFilenames.mockResolvedValue([]);

      expect(await service.raceFor(anchor)).toBeUndefined();
    },
  );

  it('lists at most ten team codes while counting every team page', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr></table>';
    const codes = Array.from(
      { length: 12 },
      (_value, i) => `T${String(i).padStart(2, '0')}`,
    );
    reader.readPage.mockImplementation((filename: string) =>
      Promise.resolve(
        filename === 'default.asp?p=tl' ? undefined : teamPageHtml,
      ),
    );
    reader.listTeamPageFilenames.mockResolvedValue(
      codes.map((code) => `default.asp?p=tm&t=${code}`),
    );

    const race = await service.raceFor('5');

    expect(race?.teamPageCount).toBe(12);
    expect(race?.teamCodes).toEqual(codes.slice(0, 10));
  });

  it('keeps the filename as the team code when it is not a plain team page', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) =>
      Promise.resolve(
        filename === 'default.asp?p=tl' ? undefined : teamPageHtml,
      ),
    );
    reader.listTeamPageFilenames.mockResolvedValue([
      'old-default.asp?p=tm&t=ABC',
    ]);

    const race = await service.raceFor('5');

    expect(race?.teamCodes).toEqual(['old-default.asp?p=tm&t=ABC']);
  });

  it('reads the race from the "Race:" cell only, and from the first such cell', async () => {
    const teamPageHtml =
      '<table>' +
      '<tr><td>Coach:</td><td><a href="default.asp?p=tl#9">Somebody</a></td></tr>' +
      '<tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf Team</a></td></tr>' +
      '<tr><td>Race:</td><td><a href="default.asp?p=tl#6">Elven Union Team</a></td></tr>' +
      '</table>';
    reader.readPage.mockImplementation((filename: string) =>
      Promise.resolve(
        filename === 'default.asp?p=tl' ? undefined : teamPageHtml,
      ),
    );
    reader.listTeamPageFilenames.mockResolvedValue(['default.asp?p=tm&t=ABC']);

    expect(await service.raceFor('9')).toBeUndefined();
    expect(await service.raceFor('6')).toBeUndefined();
    expect((await service.raceFor('5'))?.teamPageName).toBe('Dwarf Team');
  });

  it('collapses runs of whitespace inside a race name', async () => {
    const teamPageHtml =
      '<table><tr><td>Race:</td><td><a href="default.asp?p=tl#5">Dwarf&nbsp;&nbsp;Team</a></td></tr></table>';
    reader.readPage.mockImplementation((filename: string) =>
      Promise.resolve(
        filename === 'default.asp?p=tl' ? undefined : teamPageHtml,
      ),
    );
    reader.listTeamPageFilenames.mockResolvedValue(['default.asp?p=tm&t=ABC']);

    const race = await service.raceFor('5');

    expect(race?.teamPageName).toBe('Dwarf Team');
  });
});

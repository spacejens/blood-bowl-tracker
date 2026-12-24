import type { TpCompetitionAward } from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import { ImportResultService } from '@blood-bowl-tracker/import';
import type {
  TpInscriptionTeam,
  TpParsedAward,
} from '@blood-bowl-tracker/parse-tp';
import {
  AwardsParserService,
  InscriptionsParserService,
  TpAwardTeamLinkService,
} from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { TpSourceFile } from '../source/tp-source-reader';
import { TpSourceReader } from '../source/tp-source-reader';
import { UnreadableFileErrorService } from '../source/unreadable-file-error.service';
import { TpAwardsReaderService } from './tp-awards-reader.service';

interface MakeServiceOptions {
  files: TpSourceFile[];
  parser?: MockProxy<AwardsParserService>;
  inscriptionsParser?: MockProxy<InscriptionsParserService>;
  awardLink?: MockProxy<TpAwardTeamLinkService>;
}

async function makeService({
  files,
  parser = mock<AwardsParserService>(),
  inscriptionsParser = mock<InscriptionsParserService>(),
  awardLink = mock<TpAwardTeamLinkService>(),
}: MakeServiceOptions) {
  const sourceReader = mock<TpSourceReader>();
  sourceReader.filesOfType.mockImplementation(async function* () {
    await Promise.resolve();
    yield* files;
  });
  const moduleRef = await Test.createTestingModule({
    providers: [
      TpAwardsReaderService,
      { provide: TpSourceReader, useValue: sourceReader },
      { provide: AwardsParserService, useValue: parser },
      { provide: InscriptionsParserService, useValue: inscriptionsParser },
      { provide: TpAwardTeamLinkService, useValue: awardLink },
      // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
      // and `result` run for real.
      ImportResultService,
      UnreadableFileErrorService,
    ],
  }).compile();
  return {
    service: moduleRef.get(TpAwardsReaderService),
    sourceReader,
    parser,
    inscriptionsParser,
    awardLink,
  };
}

function file(type: TpSourceFile['type'], filename: string): TpSourceFile {
  return {
    era: 'Fourth era',
    competition: 'ogretoberfest-14',
    folder: 'fourth-era/ogretoberfest-14',
    type,
    filename,
    content: {},
  };
}

const award: TpCompetitionAward = { id: 1, awardType: 1, rosterId: '7' };
const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
const AWARDS_FILE = 'awards_ogretoberfest-14_awards.json';
const INSCRIPTIONS_FILE =
  'inscriptions_ogretoberfest-14_category_26674_inscriptions?page=0&pageSize=75.json';

describe('TpAwardsReaderService', () => {
  it("groups each competition directory's parsed awards by era and competition", async () => {
    const parser = mock<AwardsParserService>();
    parser.parse.mockReturnValue([award]);
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue([award]);
    const { service } = await makeService({
      files: [
        {
          era: 'Third era',
          competition: 'tloegbbl-sasong-29',
          folder: 'third-era/tloegbbl-sasong-29',
          type: 'awards',
          filename: 'awards_tloegbbl-sasong-29_awards.json',
          content: { '1': [] },
        },
      ],
      parser,
      awardLink,
    });
    const errors: ImportError[] = [];

    const result = await service.getAwardsByDirectory(errors);

    expect(result).toEqual(
      new Map([
        [
          'Third era::tloegbbl-sasong-29',
          { folder: 'third-era/tloegbbl-sasong-29', awards: [award] },
        ],
      ]),
    );
    expect(errors).toEqual([]);
  });

  it('asks the source reader for awards and inscriptions files', async () => {
    const { service, sourceReader } = await makeService({ files: [] });

    await service.getAwardsByDirectory([]);

    expect(sourceReader.filesOfType).toHaveBeenCalledWith(
      ['awards', 'inscriptions'],
      expect.any(Function),
    );
  });

  it('leaves a competition with no awards file out of the map', async () => {
    const { service } = await makeService({ files: [] });

    await expect(service.getAwardsByDirectory([])).resolves.toEqual(new Map());
  });

  it('accumulates awards from two files in the same directory instead of overwriting', async () => {
    const otherAward: TpCompetitionAward = {
      id: 2,
      awardType: 2,
      rosterId: '8',
    };
    const parser = mock<AwardsParserService>();
    parser.parse.mockReturnValueOnce([award]).mockReturnValueOnce([otherAward]);
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue([award, otherAward]);
    const { service } = await makeService({
      files: [
        {
          era: 'Third era',
          competition: 'tloegbbl-sasong-29',
          folder: 'third-era/tloegbbl-sasong-29',
          type: 'awards',
          filename: 'awards_tloegbbl-sasong-29_awards.json',
          content: { '1': [] },
        },
        {
          era: 'Third era',
          competition: 'tloegbbl-sasong-29',
          folder: 'third-era/tloegbbl-sasong-29',
          type: 'awards',
          filename: 'awards_tloegbbl-sasong-29_awards_2.json',
          content: { '1': [] },
        },
      ],
      parser,
      awardLink,
    });
    const errors: ImportError[] = [];

    const result = await service.getAwardsByDirectory(errors);

    expect(awardLink.link).toHaveBeenCalledWith({
      awards: [award, otherAward],
      inscriptionTeams: [],
    });
    expect(result).toEqual(
      new Map([
        [
          'Third era::tloegbbl-sasong-29',
          {
            folder: 'third-era/tloegbbl-sasong-29',
            awards: [award, otherAward],
          },
        ],
      ]),
    );
    expect(errors).toEqual([]);
  });

  it('records an error and skips only the malformed file', async () => {
    const parser = mock<AwardsParserService>();
    parser.parse
      .mockImplementationOnce(() => {
        throw new Error('bad shape');
      })
      .mockReturnValueOnce([award]);
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue([award]);
    const { service } = await makeService({
      files: [
        {
          era: 'Third era',
          competition: 'broken',
          folder: 'third-era/broken',
          type: 'awards',
          filename: 'awards_broken_awards.json',
          content: {},
        },
        {
          era: 'Third era',
          competition: 'good',
          folder: 'third-era/good',
          type: 'awards',
          filename: 'awards_good_awards.json',
          content: {},
        },
      ],
      parser,
      awardLink,
    });
    const errors: ImportError[] = [];

    const result = await service.getAwardsByDirectory(errors);

    expect(result).toEqual(
      new Map([
        ['Third era::good', { folder: 'third-era/good', awards: [award] }],
      ]),
    );
    expect(errors).toEqual([
      {
        item: {
          era: 'Third era',
          competition: 'broken',
          filename: 'awards_broken_awards.json',
        },
        message:
          'Could not parse awards file "awards_broken_awards.json" in "third-era/broken": bad shape',
      },
    ]);
  });

  it('records the text of a non-Error thrown while parsing an awards file', async () => {
    const parser = mock<AwardsParserService>();
    parser.parse.mockImplementation(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'plain text failure';
    });
    const { service } = await makeService({
      files: [
        {
          era: 'Third era',
          competition: 'broken',
          folder: 'third-era/broken',
          type: 'awards',
          filename: 'awards_broken_awards.json',
          content: {},
        },
      ],
      parser,
    });
    const errors: ImportError[] = [];

    await service.getAwardsByDirectory(errors);

    expect(errors[0].message).toBe(
      'Could not parse awards file "awards_broken_awards.json" in "third-era/broken": plain text failure',
    );
  });

  it('records an error naming an unreadable file and keeps the later directories', async () => {
    const parser = mock<AwardsParserService>();
    parser.parse.mockReturnValue([award]);
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue([award]);
    const { service, sourceReader } = await makeService({
      files: [],
      parser,
      awardLink,
    });
    sourceReader.filesOfType.mockImplementation(
      async function* (_types, onUnreadable) {
        await Promise.resolve();
        onUnreadable?.({
          era: 'Third era',
          competition: 'broken',
          folder: 'third-era/broken',
          type: 'inscriptions',
          filename: 'inscriptions_broken_inscriptions.json',
          error: new Error('Unexpected end of JSON input'),
        });
        yield {
          era: 'Third era',
          competition: 'good',
          folder: 'third-era/good',
          type: 'awards',
          filename: 'awards_good_awards.json',
          content: {},
        };
      },
    );
    const errors: ImportError[] = [];

    const result = await service.getAwardsByDirectory(errors);

    expect(result).toEqual(
      new Map([
        ['Third era::good', { folder: 'third-era/good', awards: [award] }],
      ]),
    );
    expect(errors).toEqual([
      {
        item: {
          era: 'Third era',
          competition: 'broken',
          filename: 'inscriptions_broken_inscriptions.json',
        },
        message:
          'Could not parse inscriptions file "inscriptions_broken_inscriptions.json" in "third-era/broken": Unexpected end of JSON input',
      },
    ]);
  });

  it('records an error when the directory scan itself throws', async () => {
    const sourceReader = mock<TpSourceReader>();
    sourceReader.filesOfType.mockImplementation(async function* () {
      await Promise.resolve();
      const noFiles: TpSourceFile[] = [];
      for (const file of noFiles) {
        yield file;
      }
      throw new Error('missing era directory');
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpAwardsReaderService,
        { provide: TpSourceReader, useValue: sourceReader },
        { provide: AwardsParserService, useValue: mock<AwardsParserService>() },
        {
          provide: InscriptionsParserService,
          useValue: mock<InscriptionsParserService>(),
        },
        {
          provide: TpAwardTeamLinkService,
          useValue: mock<TpAwardTeamLinkService>(),
        },
        // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
        // and `result` run for real.
        ImportResultService,
        UnreadableFileErrorService,
      ],
    }).compile();
    const service = moduleRef.get(TpAwardsReaderService);
    const errors: ImportError[] = [];

    await expect(service.getAwardsByDirectory(errors)).resolves.toEqual(
      new Map(),
    );
    expect(errors).toEqual([
      {
        item: { scan: 'awards and inscriptions files' },
        message:
          'Could not complete the awards and inscriptions file scan: missing era directory',
      },
    ]);
  });

  it("links each directory's awards through that directory's inscriptions", async () => {
    const parsed: TpParsedAward[] = [
      { id: 26540, awardType: 1, rosterId: '220540', inscriptionId: 240132 },
    ];
    const teams: TpInscriptionTeam[] = [
      { inscriptionId: 240132, rosterId: UUID },
    ];
    const linked: TpCompetitionAward[] = [
      { id: 26540, awardType: 1, rosterId: UUID, fallbackRosterId: '220540' },
    ];
    const parser = mock<AwardsParserService>();
    parser.parse.mockReturnValue(parsed);
    const inscriptionsParser = mock<InscriptionsParserService>();
    inscriptionsParser.parseInscriptionTeams.mockReturnValue(teams);
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue(linked);
    const { service, sourceReader } = await makeService({
      files: [
        file('awards', AWARDS_FILE),
        file('inscriptions', INSCRIPTIONS_FILE),
      ],
      parser,
      inscriptionsParser,
      awardLink,
    });

    const result = await service.getAwardsByDirectory([]);

    expect(sourceReader.filesOfType).toHaveBeenCalledWith(
      ['awards', 'inscriptions'],
      expect.any(Function),
    );
    expect(awardLink.link).toHaveBeenCalledWith({
      awards: parsed,
      inscriptionTeams: teams,
    });
    expect(result.get('Fourth era::ogretoberfest-14')).toEqual({
      folder: 'fourth-era/ogretoberfest-14',
      awards: linked,
    });
  });

  it("merges a directory's paged inscriptions files before linking its awards", async () => {
    const firstPage: TpInscriptionTeam[] = [
      { inscriptionId: 240132, rosterId: UUID },
    ];
    const secondPage: TpInscriptionTeam[] = [
      { inscriptionId: 240133, rosterId: '163386' },
    ];
    const parser = mock<AwardsParserService>();
    parser.parse.mockReturnValue([award]);
    const inscriptionsParser = mock<InscriptionsParserService>();
    inscriptionsParser.parseInscriptionTeams
      .mockReturnValueOnce(firstPage)
      .mockReturnValueOnce(secondPage);
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue([award]);
    const { service } = await makeService({
      files: [
        file('inscriptions', INSCRIPTIONS_FILE),
        file('awards', AWARDS_FILE),
        file(
          'inscriptions',
          'inscriptions_ogretoberfest-14_category_26674_inscriptions?page=1&pageSize=75.json',
        ),
      ],
      parser,
      inscriptionsParser,
      awardLink,
    });

    await service.getAwardsByDirectory([]);

    expect(awardLink.link).toHaveBeenCalledTimes(1);
    expect(awardLink.link).toHaveBeenCalledWith({
      awards: [award],
      inscriptionTeams: [...firstPage, ...secondPage],
    });
  });

  it('links a directory with awards but no inscriptions file with no inscription teams', async () => {
    const parser = mock<AwardsParserService>();
    parser.parse.mockReturnValue([award]);
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue([award]);
    const { service } = await makeService({
      files: [file('awards', AWARDS_FILE)],
      parser,
      awardLink,
    });

    const result = await service.getAwardsByDirectory([]);

    expect(awardLink.link).toHaveBeenCalledWith({
      awards: [award],
      inscriptionTeams: [],
    });
    expect(result.get('Fourth era::ogretoberfest-14')).toEqual({
      folder: 'fourth-era/ogretoberfest-14',
      awards: [award],
    });
  });

  it('records an error for a malformed inscriptions file and links its directory with no inscription teams', async () => {
    const parser = mock<AwardsParserService>();
    parser.parse.mockReturnValue([award]);
    const inscriptionsParser = mock<InscriptionsParserService>();
    inscriptionsParser.parseInscriptionTeams.mockImplementation(() => {
      throw new Error('bad shape');
    });
    const awardLink = mock<TpAwardTeamLinkService>();
    awardLink.link.mockReturnValue([award]);
    const { service } = await makeService({
      files: [
        file('awards', AWARDS_FILE),
        file('inscriptions', INSCRIPTIONS_FILE),
      ],
      parser,
      inscriptionsParser,
      awardLink,
    });
    const errors: ImportError[] = [];

    const result = await service.getAwardsByDirectory(errors);

    expect(errors).toEqual([
      {
        item: {
          era: 'Fourth era',
          competition: 'ogretoberfest-14',
          filename: INSCRIPTIONS_FILE,
        },
        message:
          `Could not parse inscriptions file "${INSCRIPTIONS_FILE}" in ` +
          '"fourth-era/ogretoberfest-14": bad shape',
      },
    ]);
    expect(awardLink.link).toHaveBeenCalledWith({
      awards: [award],
      inscriptionTeams: [],
    });
    expect(result.get('Fourth era::ogretoberfest-14')).toEqual({
      folder: 'fourth-era/ogretoberfest-14',
      awards: [award],
    });
  });
});

import type { ImportError } from '@blood-bowl-tracker/import';
import { ImportResultService } from '@blood-bowl-tracker/import';
import { SkillMasterNamesParserService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { SkillMasterNameCollectionService } from './skill-master-name-collection.service';
import type { TpSourceFile } from './tp-source-reader';
import { TpSourceReader } from './tp-source-reader';

describe('SkillMasterNameCollectionService', () => {
  let service: SkillMasterNameCollectionService;
  let sourceReader: MockProxy<TpSourceReader>;
  let parser: MockProxy<SkillMasterNamesParserService>;

  function file(filename: string, type: TpSourceFile['type']): TpSourceFile {
    return {
      era: 'third',
      competition: 'cup',
      folder: 'third-era/cup',
      type,
      filename,
      content: {},
    };
  }

  function seed(files: TpSourceFile[]) {
    sourceReader.filesOfType.mockReturnValue(
      (async function* () {
        await Promise.resolve();
        yield* files;
      })(),
    );
  }

  beforeEach(async () => {
    sourceReader = mock<TpSourceReader>();
    parser = mock<SkillMasterNamesParserService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SkillMasterNameCollectionService,
        { provide: TpSourceReader, useValue: sourceReader },
        { provide: SkillMasterNamesParserService, useValue: parser },
        // Pure and constructor-free (CLAUDE.md carve-out): its `error` runs for real.
        ImportResultService,
      ],
    }).compile();
    service = moduleRef.get(SkillMasterNameCollectionService);
  });

  it('merges the names found in every scanned file', async () => {
    seed([file('rosters_1.json', 'rosters'), file('match_2.json', 'match')]);
    // parser.extract is mocked, so it does not actually merge `into` itself
    // here -- each stubbed return simulates what the real parser would
    // return given the accumulator it was passed, which is what collect()
    // threads through rather than merging results itself.
    parser.extract
      .mockReturnValueOnce(new Map([[87, { name: 'Dodge', isElite: false }]]))
      .mockReturnValueOnce(
        new Map([
          [87, { name: 'Dodge', isElite: false }],
          [120, { name: 'Block', isElite: false }],
        ]),
      );

    const errors: ImportError[] = [];
    const names = await service.collect(errors);

    expect(names).toEqual(
      new Map([
        [87, { name: 'Dodge', isElite: false }],
        [120, { name: 'Block', isElite: false }],
      ]),
    );
    expect(errors).toEqual([]);
    expect(parser.extract).toHaveBeenNthCalledWith(1, {}, new Map());
    expect(parser.extract).toHaveBeenNthCalledWith(
      2,
      {},
      new Map([[87, { name: 'Dodge', isElite: false }]]),
    );
  });

  it('scans only the rosters and match file types', async () => {
    seed([]);

    await service.collect([]);

    expect(sourceReader.filesOfType).toHaveBeenCalledWith(
      ['rosters', 'match'],
      expect.any(Function),
    );
  });

  it('records a per-file failure and keeps scanning', async () => {
    seed([
      file('rosters_1.json', 'rosters'),
      file('rosters_2.json', 'rosters'),
    ]);
    parser.extract
      .mockImplementationOnce(() => {
        throw new Error('boom');
      })
      .mockReturnValueOnce(new Map([[87, { name: 'Dodge', isElite: false }]]));

    const errors: ImportError[] = [];
    const names = await service.collect(errors);

    expect(names).toEqual(new Map([[87, { name: 'Dodge', isElite: false }]]));
    expect(errors).toEqual([
      {
        item: { era: 'third', competition: 'cup', filename: 'rosters_1.json' },
        message:
          'Could not read skill names from "rosters_1.json" in ' +
          '"third-era/cup": boom',
      },
    ]);
  });

  it('skips a file that is not valid JSON without recording it, as another scan does', async () => {
    sourceReader.filesOfType.mockImplementation(
      async function* (_types, onUnreadable) {
        await Promise.resolve();
        if (onUnreadable === undefined) {
          throw new Error('Unexpected end of JSON input');
        }
        onUnreadable({
          era: 'third',
          competition: 'cup',
          folder: 'third-era/cup',
          type: 'rosters',
          filename: 'rosters_1.json',
          error: new Error('Unexpected end of JSON input'),
        });
        yield file('match_2.json', 'match');
      },
    );
    parser.extract.mockReturnValue(
      new Map([[87, { name: 'Dodge', isElite: false }]]),
    );

    const errors: ImportError[] = [];
    const names = await service.collect(errors);

    expect(names).toEqual(new Map([[87, { name: 'Dodge', isElite: false }]]));
    expect(errors).toEqual([]);
  });

  it('records a scan failure and returns what it collected', async () => {
    sourceReader.filesOfType.mockReturnValue(
      (async function* () {
        await Promise.resolve();
        yield file('rosters_1.json', 'rosters');
        throw new Error('scan blew up');
      })(),
    );
    parser.extract.mockReturnValue(
      new Map([[87, { name: 'Dodge', isElite: false }]]),
    );

    const errors: ImportError[] = [];
    const names = await service.collect(errors);

    expect(names).toEqual(new Map([[87, { name: 'Dodge', isElite: false }]]));
    expect(errors).toEqual([
      {
        item: { scan: 'skill names' },
        message: 'Could not complete the skill name scan: scan blew up',
      },
    ]);
  });

  it('reports a non-Error per-file failure by its string form', async () => {
    seed([file('rosters_1.json', 'rosters')]);
    parser.extract.mockImplementationOnce(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'plain failure';
    });

    const errors: ImportError[] = [];
    await service.collect(errors);

    expect(errors[0]?.message).toContain('plain failure');
  });

  it('reports a non-Error scan failure by its string form', async () => {
    sourceReader.filesOfType.mockReturnValue(
      (async function* () {
        await Promise.resolve();
        yield* [];
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw 'plain scan failure';
      })(),
    );

    const errors: ImportError[] = [];
    await service.collect(errors);

    expect(errors[0]?.message).toContain('plain scan failure');
  });

  it('keeps a skill elite when only one scanned file marks it so', async () => {
    seed([file('rosters_1.json', 'rosters'), file('match_2.json', 'match')]);
    // Simulates the real parser's OR-accumulation: once the first file's
    // return is threaded back in as the second call's accumulator, the real
    // parser would keep isElite: true even though the second file's own
    // embedding is not elite.
    parser.extract
      .mockReturnValueOnce(new Map([[220, { name: 'Block', isElite: true }]]))
      .mockReturnValueOnce(new Map([[220, { name: 'Block', isElite: true }]]));

    const errors: ImportError[] = [];
    const masters = await service.collect(errors);

    expect(masters.get(220)).toEqual({ name: 'Block', isElite: true });
    expect(errors).toEqual([]);
  });
});

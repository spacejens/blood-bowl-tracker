import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  GitRootsService,
  WriteFileService,
} from '@blood-bowl-tracker/dev-workflow-shared';
import {
  TpFileNameService,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { TpRosterSnapshots } from './tp-roster-snapshots.schema';
import {
  TP_ROSTER_SNAPSHOTS_FILE,
  TpRosterSnapshotsStoreService,
} from './tp-roster-snapshots-store.service';

const SNAPSHOTS: TpRosterSnapshots = {
  players: {
    '5': [
      {
        lineUpMasterId: 288,
        level: 0,
        skillMasterIds: [96],
        totalSpp: 6,
        unspentSpp: 6,
        sources: ['a/match_1.json'],
      },
    ],
  },
  conflicts: [],
  unreadable: [],
  rosterCopies: [
    {
      era: 'fourth-era',
      rosterId: '164848',
      chosen: ['fourth-era/s30/rosters_164848.json'],
      listed: ['5'],
      listedElsewhere: [],
    },
  ],
};

describe('TpRosterSnapshotsStoreService', () => {
  let service: TpRosterSnapshotsStoreService;
  let gitRoots: MockProxy<GitRootsService>;
  let writeFile: MockProxy<WriteFileService>;
  let tpFiles: MockProxy<TpFilesReaderService>;
  let root: string;
  let dataDir: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'tp-roster-snapshots-'));
    dataDir = join(root, 'tools/import-tp/data');
    gitRoots = mock<GitRootsService>();
    writeFile = mock<WriteFileService>();
    tpFiles = mock<TpFilesReaderService>();
    tpFiles.listEras.mockResolvedValue([]);
    gitRoots.resolve.mockResolvedValue({
      mainRoot: root,
      worktreeRoot: root,
      isWorktree: false,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpRosterSnapshotsStoreService,
        { provide: GitRootsService, useValue: gitRoots },
        { provide: WriteFileService, useValue: writeFile },
        { provide: TpFilesReaderService, useValue: tpFiles },
        TpFileNameService,
      ],
    }).compile();
    service = moduleRef.get(TpRosterSnapshotsStoreService);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function layout(tree: Record<string, Record<string, string[]>>): void {
    mkdirSync(dataDir, { recursive: true });
    tpFiles.listEras.mockResolvedValue(Object.keys(tree));
    tpFiles.listCompetitions.mockImplementation((_dir, era) =>
      Promise.resolve(Object.keys(defined(tree[era]))),
    );
    tpFiles.listFiles.mockImplementation((_dir, era, competition) =>
      Promise.resolve(defined(tree[era]?.[competition])),
    );
  }

  it('reads the TP downloads of this checkout, resolving the root once', async () => {
    await expect(service.dataDir()).resolves.toBe(dataDir);
    await service.dataDir();

    expect(gitRoots.resolve).toHaveBeenCalledTimes(1);
  });

  it('lists every match and roster file, sorted, and nothing else', async () => {
    layout({
      'third-era': { s29: ['match_2.json', 'tournament_s29.json'] },
      'fourth-era': {
        s30: ['rosters_41063.json', 'match_10.json', 'awards_x_awards.json'],
      },
    });

    await expect(service.listSources()).resolves.toEqual([
      {
        kind: 'match',
        source: 'fourth-era/s30/match_10.json',
        path: join(dataDir, 'fourth-era/s30/match_10.json'),
      },
      {
        kind: 'roster',
        source: 'fourth-era/s30/rosters_41063.json',
        path: join(dataDir, 'fourth-era/s30/rosters_41063.json'),
      },
      {
        kind: 'match',
        source: 'third-era/s29/match_2.json',
        path: join(dataDir, 'third-era/s29/match_2.json'),
      },
    ]);
    expect(tpFiles.listEras).toHaveBeenCalledWith(dataDir);
  });

  it('sorts the sources of many files by code unit, whatever order the directory lists them in', () => {
    layout({
      'b-era': {
        s2: ['match_1.json', 'match_3.json'],
        s1: ['match_2.json'],
      },
      'a-era': { s9: ['match_4.json'] },
      'c-era': { s1: ['match_5.json'] },
    });

    return expect(
      service.listSources().then((files) => files.map((f) => f.source)),
    ).resolves.toEqual([
      'a-era/s9/match_4.json',
      'b-era/s1/match_2.json',
      'b-era/s2/match_1.json',
      'b-era/s2/match_3.json',
      'c-era/s1/match_5.json',
    ]);
  });

  it('lists neither the official-teams masters nor a rosters file under teams', async () => {
    layout({
      teams: {
        BB2020: ['rosters_masters?ruleSet=20.json', 'rosters_1.json'],
      },
    });
    tpFiles.listEras.mockResolvedValue([]);

    await expect(service.listSources()).resolves.toEqual([]);
  });

  it('tells how to link the downloads when the data directory is missing', async () => {
    const error = await service.listSources().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(`${dataDir} does not exist;`);
    expect((error as Error).message).toContain('sync-gitignored');
    expect((error as Error).cause).toMatchObject({ code: 'ENOENT' });
  });

  it('reads a source file through the TP files reader', async () => {
    tpFiles.readJson.mockResolvedValue({ path: 'p', content: { a: 1 } });
    const file = {
      kind: 'match' as const,
      source: 'e/c/match_1.json',
      path: join(dataDir, 'e/c/match_1.json'),
    };

    await expect(service.readSource(file)).resolves.toEqual({ a: 1 });
    expect(tpFiles.readJson).toHaveBeenCalledWith(dataDir, [
      'e',
      'c',
      'match_1.json',
    ]);
  });

  it('names a source file that is gone', async () => {
    tpFiles.readJson.mockResolvedValue(undefined);

    await expect(
      service.readSource({
        kind: 'match',
        source: 'e/c/match_1.json',
        path: join(dataDir, 'e/c/match_1.json'),
      }),
    ).rejects.toThrow(/match_1\.json does not exist/v);
  });

  it('writes the snapshots through WriteFileService', async () => {
    writeFile.run.mockResolvedValue({
      written: TP_ROSTER_SNAPSHOTS_FILE,
      bytes: 9,
    });

    await expect(service.writeSnapshots(SNAPSHOTS)).resolves.toEqual({
      written: TP_ROSTER_SNAPSHOTS_FILE,
      bytes: 9,
    });
    expect(writeFile.run).toHaveBeenCalledWith(
      TP_ROSTER_SNAPSHOTS_FILE,
      `${JSON.stringify(SNAPSHOTS, null, 2)}\n`,
    );
  });

  describe('reading the saved snapshots', () => {
    function save(text: string): void {
      const path = join(root, TP_ROSTER_SNAPSHOTS_FILE);
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, text);
    }

    it('reads back a valid file', async () => {
      save(JSON.stringify(SNAPSHOTS));

      await expect(service.readSnapshots()).resolves.toEqual(SNAPSHOTS);
    });

    it('asks for the collector to be run when there is none', async () => {
      const error = await service.readSnapshots().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(
        `${join(root, TP_ROSTER_SNAPSHOTS_FILE)} does not exist;`,
      );
      expect((error as Error).message).toContain(
        'run read-tp-roster-snapshots first',
      );
      expect((error as Error).cause).toMatchObject({ code: 'ENOENT' });
    });

    it('names the file and the parse error when it is not JSON', async () => {
      save('{ not json');

      const error = await service.readSnapshots().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(
        `${join(root, TP_ROSTER_SNAPSHOTS_FILE)} is not valid JSON: `,
      );
      expect((error as Error).message.length).toBeGreaterThan(
        `${join(root, TP_ROSTER_SNAPSHOTS_FILE)} is not valid JSON: `.length,
      );
      expect((error as Error).cause).toBeInstanceOf(SyntaxError);
    });

    it('reads back a player with several states, each shown by several files', async () => {
      const state = defined(SNAPSHOTS.players['5']?.[0]);
      const many: TpRosterSnapshots = {
        ...SNAPSHOTS,
        players: {
          '10': [
            { ...state, sources: ['a/match_1.json', 'b/match_2.json'] },
            { ...state, level: 1, sources: ['c/match_3.json'] },
          ],
        },
      };
      save(JSON.stringify(many));

      await expect(service.readSnapshots()).resolves.toEqual(many);
    });

    it.each(['x5', '5x', ''])(
      'refuses the player id %j, which is not all digits',
      async (id) => {
        save(
          JSON.stringify({
            ...SNAPSHOTS,
            players: { [id]: SNAPSHOTS.players['5'] },
          }),
        );

        await expect(service.readSnapshots()).rejects.toThrow(
          /is not a valid TP roster snapshots file/v,
        );
      },
    );

    it('asks for a rerun when the file was saved without roster copies', async () => {
      const older: Record<string, unknown> = { ...SNAPSHOTS };
      delete older.rosterCopies;
      save(JSON.stringify(older));

      await expect(service.readSnapshots()).rejects.toThrow(
        /rosterCopies[\s\S]*run read-tp-roster-snapshots again/v,
      );
    });

    it('refuses a file of another shape', async () => {
      save(JSON.stringify({ players: { x: [] } }));

      await expect(service.readSnapshots()).rejects.toThrow(
        /is not a valid TP roster snapshots file/v,
      );
    });

    it('passes on an error other than a missing file', async () => {
      mkdirSync(join(root, TP_ROSTER_SNAPSHOTS_FILE), { recursive: true });

      await expect(service.readSnapshots()).rejects.toThrow(/EISDIR/v);
    });
  });

  it('passes on a data directory error other than a missing one', async () => {
    writeFileSync(join(root, 'tools'), 'not a directory');

    await expect(service.listSources()).rejects.toThrow(/ENOTDIR/v);
  });

  it('lists a roster file named by a UUID', async () => {
    const name = 'rosters_bdc37d92-e867-4968-b3aa-ced1ff984414.json';
    layout({ 'fourth-era': { s30: [name] } });

    await expect(service.listSources()).resolves.toEqual([
      {
        kind: 'roster',
        source: `fourth-era/s30/${name}`,
        path: join(dataDir, `fourth-era/s30/${name}`),
      },
    ]);
  });
});

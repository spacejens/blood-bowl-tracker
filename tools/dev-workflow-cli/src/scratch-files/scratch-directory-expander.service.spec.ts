import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ScratchDirectoryExpanderService } from './scratch-directory-expander.service';
import { ScratchExclusionsService } from './scratch-exclusions.service';
import type { DirectoryChild } from './scratch-file-system.service';
import { ScratchFileSystemService } from './scratch-file-system.service';

const ROOT = '/repo';

describe('ScratchDirectoryExpanderService', () => {
  let service: ScratchDirectoryExpanderService;
  let exclusions: MockProxy<ScratchExclusionsService>;
  let fileSystem: MockProxy<ScratchFileSystemService>;

  /** Seeds canned directory listings and file sizes, keyed by absolute path. */
  const seed = (options: {
    directories: Record<string, readonly DirectoryChild[]>;
    files: Partial<Record<string, number>>;
    excluded?: readonly string[];
  }): void => {
    fileSystem.readDirectory.mockImplementation(
      (path) => options.directories[path] ?? [],
    );
    fileSystem.lstat.mockImplementation((path) => {
      if (path in options.directories) {
        return { isDirectory: true, isSymbolicLink: false, sizeBytes: 0 };
      }
      const size = options.files[path];
      return size === undefined
        ? undefined
        : { isDirectory: false, isSymbolicLink: false, sizeBytes: size };
    });
    exclusions.isExcluded.mockImplementation((path) =>
      (options.excluded ?? []).includes(path),
    );
  };

  beforeEach(async () => {
    exclusions = mock<ScratchExclusionsService>();
    fileSystem = mock<ScratchFileSystemService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ScratchDirectoryExpanderService,
        { provide: ScratchExclusionsService, useValue: exclusions },
        { provide: ScratchFileSystemService, useValue: fileSystem },
      ],
    }).compile();
    service = moduleRef.get(ScratchDirectoryExpanderService);
  });

  it('reports a directory with no excluded descendant as one entry with its total size', () => {
    seed({
      directories: {
        '/repo/out': [
          { name: 'a.html', isDirectory: false },
          { name: 'sub', isDirectory: true },
        ],
        '/repo/out/sub': [{ name: 'b.json', isDirectory: false }],
      },
      files: { '/repo/out/a.html': 10, '/repo/out/sub/b.json': 5 },
    });

    expect(
      service.expand({
        checkout: 'main',
        root: ROOT,
        entry: { status: '!!', path: 'out/' },
      }),
    ).toEqual([
      {
        checkout: 'main',
        status: '!!',
        path: 'out/',
        kind: 'directory',
        sizeBytes: 15,
        absolutePath: '/repo/out',
      },
    ]);
  });

  it('reports only the non-excluded files of a directory containing an excluded path, without walking the excluded one', () => {
    seed({
      directories: {
        '/repo/tmp': [
          { name: '.env', isDirectory: false },
          { name: 'keep', isDirectory: true },
          { name: 'node_modules', isDirectory: true },
        ],
        '/repo/tmp/keep': [{ name: 'c.log', isDirectory: false }],
      },
      files: { '/repo/tmp/.env': 3, '/repo/tmp/keep/c.log': 7 },
      excluded: ['tmp/.env', 'tmp/node_modules'],
    });

    expect(
      service.expand({
        checkout: 'worktree',
        root: ROOT,
        entry: { status: '!!', path: 'tmp/' },
      }),
    ).toEqual([
      {
        checkout: 'worktree',
        status: '!!',
        path: 'tmp/keep/c.log',
        kind: 'file',
        sizeBytes: 7,
        absolutePath: '/repo/tmp/keep/c.log',
      },
    ]);
    expect(fileSystem.readDirectory).not.toHaveBeenCalledWith(
      '/repo/tmp/node_modules',
    );
  });

  it('treats an excluded path deep in a subdirectory as making the whole directory partial', () => {
    seed({
      directories: {
        '/repo/a': [
          { name: 'b', isDirectory: true },
          { name: 'top.txt', isDirectory: false },
        ],
        '/repo/a/b': [{ name: 'dist', isDirectory: true }],
      },
      files: { '/repo/a/top.txt': 1 },
      excluded: ['a/b/dist'],
    });

    expect(
      service
        .expand({
          checkout: 'main',
          root: ROOT,
          entry: { status: '!!', path: 'a/' },
        })
        .map((candidate) => candidate.path),
    ).toEqual(['a/top.txt']);
  });

  it('reports an empty directory as one entry of size zero', () => {
    seed({ directories: { '/repo/empty': [] }, files: {} });

    expect(
      service.expand({
        checkout: 'main',
        root: ROOT,
        entry: { status: '!!', path: 'empty/' },
      }),
    ).toEqual([
      expect.objectContaining({
        path: 'empty/',
        kind: 'directory',
        sizeBytes: 0,
      }),
    ]);
  });

  it('skips a file that vanished during the walk', () => {
    seed({
      directories: { '/repo/d': [{ name: 'gone.txt', isDirectory: false }] },
      files: {},
    });

    expect(
      service.expand({
        checkout: 'main',
        root: ROOT,
        entry: { status: '!!', path: 'd/' },
      }),
    ).toEqual([expect.objectContaining({ path: 'd/', sizeBytes: 0 })]);
  });

  it('skips a subdirectory that vanished after its parent was listed', () => {
    seed({
      directories: {
        '/repo/d': [
          { name: 'a.txt', isDirectory: false },
          { name: 'gone', isDirectory: true },
        ],
      },
      files: { '/repo/d/a.txt': 4 },
    });
    fileSystem.lstat.mockImplementation((path) =>
      path === '/repo/d/a.txt'
        ? { isDirectory: false, isSymbolicLink: false, sizeBytes: 4 }
        : path === '/repo/d'
          ? { isDirectory: true, isSymbolicLink: false, sizeBytes: 0 }
          : undefined,
    );

    expect(
      service.expand({
        checkout: 'main',
        root: ROOT,
        entry: { status: '!!', path: 'd/' },
      }),
    ).toEqual([expect.objectContaining({ path: 'd/', sizeBytes: 4 })]);
    expect(fileSystem.readDirectory).not.toHaveBeenCalledWith('/repo/d/gone');
  });

  it('does not walk a subdirectory that was swapped for a symlink, and no longer offers its parent whole', () => {
    seed({
      directories: {
        '/repo/d': [
          { name: 'a.txt', isDirectory: false },
          { name: 'swapped', isDirectory: true },
        ],
      },
      files: { '/repo/d/a.txt': 4 },
    });
    fileSystem.lstat.mockImplementation((path) =>
      path === '/repo/d/swapped'
        ? { isDirectory: false, isSymbolicLink: true, sizeBytes: 0 }
        : path === '/repo/d'
          ? { isDirectory: true, isSymbolicLink: false, sizeBytes: 0 }
          : { isDirectory: false, isSymbolicLink: false, sizeBytes: 4 },
    );

    expect(
      service
        .expand({
          checkout: 'main',
          root: ROOT,
          entry: { status: '!!', path: 'd/' },
        })
        .map((candidate) => candidate.path),
    ).toEqual(['d/a.txt']);
    expect(fileSystem.readDirectory).not.toHaveBeenCalledWith(
      '/repo/d/swapped',
    );
  });

  it('does not offer a listed file that turned into a directory, nor its parent whole', () => {
    seed({
      directories: {
        '/repo/d': [
          { name: 'a.txt', isDirectory: false },
          { name: 'was-file', isDirectory: false },
        ],
      },
      files: { '/repo/d/a.txt': 4 },
    });
    fileSystem.lstat.mockImplementation((path) =>
      path === '/repo/d/a.txt'
        ? { isDirectory: false, isSymbolicLink: false, sizeBytes: 4 }
        : { isDirectory: true, isSymbolicLink: false, sizeBytes: 0 },
    );

    expect(
      service
        .expand({
          checkout: 'main',
          root: ROOT,
          entry: { status: '!!', path: 'd/' },
        })
        .map((candidate) => candidate.path),
    ).toEqual(['d/a.txt']);
  });

  it('returns nothing for a directory that is gone or no longer a directory', () => {
    fileSystem.lstat.mockReturnValueOnce(undefined);
    expect(
      service.expand({
        checkout: 'main',
        root: ROOT,
        entry: { status: '!!', path: 'gone/' },
      }),
    ).toEqual([]);

    fileSystem.lstat.mockReturnValueOnce({
      isDirectory: false,
      isSymbolicLink: true,
      sizeBytes: 0,
    });
    expect(
      service.expand({
        checkout: 'main',
        root: ROOT,
        entry: { status: '!!', path: 'link/' },
      }),
    ).toEqual([]);
    expect(fileSystem.readDirectory).not.toHaveBeenCalled();
  });
});

import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  DELETE_SCRATCH_FILES_USAGE,
  DeleteScratchFilesService,
} from './delete-scratch-files.service';
import { ScratchFileSystemService } from './scratch-file-system.service';
import type { ScratchCandidate } from './scratch-file-types';
import { ScratchScanService } from './scratch-scan.service';

const NOT_A_CANDIDATE =
  'not a current scratch candidate (tracked, excluded, missing, or not listed by list-scratch-files)';

const FILE: ScratchCandidate = {
  checkout: 'worktree',
  status: '??',
  path: 'x.log',
  kind: 'file',
  sizeBytes: 1,
  absolutePath: '/wt/x.log',
};
const DIRECTORY: ScratchCandidate = {
  checkout: 'main',
  status: '!!',
  path: 'tools/review-race/output/',
  kind: 'directory',
  sizeBytes: 9,
  absolutePath: '/repo/tools/review-race/output',
};

describe('DeleteScratchFilesService', () => {
  let service: DeleteScratchFilesService;
  let scan: MockProxy<ScratchScanService>;
  let fileSystem: MockProxy<ScratchFileSystemService>;

  beforeEach(async () => {
    scan = mock<ScratchScanService>();
    fileSystem = mock<ScratchFileSystemService>();
    scan.scan.mockResolvedValue({
      isWorktree: true,
      mainRoot: '/repo',
      worktreeRoot: '/wt',
      candidates: [FILE, DIRECTORY],
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        DeleteScratchFilesService,
        { provide: ScratchScanService, useValue: scan },
        { provide: ScratchFileSystemService, useValue: fileSystem },
      ],
    }).compile();
    service = moduleRef.get(DeleteScratchFilesService);
  });

  const run = (input: unknown) => service.run(JSON.stringify(input));

  it('rejects unparseable JSON before scanning', async () => {
    await expect(service.run('not json')).rejects.toThrow(
      `${DELETE_SCRATCH_FILES_USAGE} (bad JSON)`,
    );
    expect(scan.scan).not.toHaveBeenCalled();
  });

  it('deletes nothing when the scan itself fails', async () => {
    scan.scan.mockRejectedValue(new Error('git status failed'));

    await expect(
      run([{ checkout: 'worktree', path: 'x.log' }]),
    ).rejects.toThrow('git status failed');
    expect(fileSystem.remove).not.toHaveBeenCalled();
  });

  it('rejects input of the wrong shape before scanning', async () => {
    await expect(run([{ checkout: 'elsewhere', path: 'x' }])).rejects.toThrow(
      `${DELETE_SCRATCH_FILES_USAGE} (unexpected shape)`,
    );
    await expect(run({ checkout: 'main', path: 'x' })).rejects.toThrow(
      '(unexpected shape)',
    );
    expect(scan.scan).not.toHaveBeenCalled();
  });

  it('deletes a file and a directory that the scan still lists, ignoring extra keys', async () => {
    await expect(
      run([
        { checkout: 'worktree', path: 'x.log', kind: 'file', sizeBytes: 1 },
        { checkout: 'main', path: 'tools/review-race/output' },
      ]),
    ).resolves.toEqual({
      deleted: [
        { checkout: 'worktree', path: 'x.log' },
        { checkout: 'main', path: 'tools/review-race/output' },
      ],
      refused: [],
      failed: [],
    });
    expect(fileSystem.remove.mock.calls).toEqual([
      ['/wt/x.log'],
      ['/repo/tools/review-race/output'],
    ]);
  });

  it('refuses a path the scan does not list, including the right path in the wrong checkout', async () => {
    await expect(
      run([
        { checkout: 'main', path: 'package.json' },
        { checkout: 'main', path: 'x.log' },
      ]),
    ).resolves.toEqual({
      deleted: [],
      refused: [
        { checkout: 'main', path: 'package.json', reason: NOT_A_CANDIDATE },
        { checkout: 'main', path: 'x.log', reason: NOT_A_CANDIDATE },
      ],
      failed: [],
    });
    expect(fileSystem.remove).not.toHaveBeenCalled();
  });

  it('refuses empty, absolute and parent-escaping paths up front', async () => {
    const result = await run([
      { checkout: 'main', path: ' ' },
      { checkout: 'main', path: '/etc/passwd' },
      { checkout: 'worktree', path: '../outside.txt' },
    ]);

    expect(result.refused.map((entry) => entry.reason)).toEqual([
      'empty path',
      'absolute path: pass a path relative to its checkout',
      "path contains a '..' segment",
    ]);
    expect(fileSystem.remove).not.toHaveBeenCalled();
  });

  it('reports a failed removal and carries on with the rest', async () => {
    fileSystem.remove.mockImplementationOnce(() => {
      throw new Error('EACCES: permission denied');
    });

    await expect(
      run([
        { checkout: 'worktree', path: 'x.log' },
        { checkout: 'main', path: 'tools/review-race/output/' },
      ]),
    ).resolves.toEqual({
      deleted: [{ checkout: 'main', path: 'tools/review-race/output/' }],
      refused: [],
      failed: [
        {
          checkout: 'worktree',
          path: 'x.log',
          error: 'EACCES: permission denied',
        },
      ],
    });
  });

  it('reports a non-Error throw as its string form', async () => {
    fileSystem.remove.mockImplementationOnce(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'boom';
    });

    const result = await run([{ checkout: 'worktree', path: 'x.log' }]);

    expect(result.failed).toEqual([
      { checkout: 'worktree', path: 'x.log', error: 'boom' },
    ]);
  });

  it('handles a repeated entry once', async () => {
    const result = await run([
      { checkout: 'worktree', path: 'x.log' },
      { checkout: 'worktree', path: 'x.log' },
    ]);

    expect(result.deleted).toEqual([{ checkout: 'worktree', path: 'x.log' }]);
    expect(fileSystem.remove).toHaveBeenCalledTimes(1);
  });
});

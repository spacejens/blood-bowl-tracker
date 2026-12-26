import {
  GitRootsService,
  ProcessRunnerService,
} from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ScratchDirectoryExpanderService } from './scratch-directory-expander.service';
import { ScratchExclusionsService } from './scratch-exclusions.service';
import { ScratchFileSystemService } from './scratch-file-system.service';
import type { ScratchCandidate } from './scratch-file-types';
import { ScratchScanService } from './scratch-scan.service';
import { ScratchStatusParserService } from './scratch-status-parser.service';

const STATUS_ARGS = [
  'status',
  '--porcelain',
  '-z',
  '--ignored=matching',
  '--untracked-files=all',
];

describe('ScratchScanService', () => {
  let service: ScratchScanService;
  let gitRoots: MockProxy<GitRootsService>;
  let processRunner: MockProxy<ProcessRunnerService>;
  let parser: MockProxy<ScratchStatusParserService>;
  let exclusions: MockProxy<ScratchExclusionsService>;
  let expander: MockProxy<ScratchDirectoryExpanderService>;
  let fileSystem: MockProxy<ScratchFileSystemService>;

  beforeEach(async () => {
    gitRoots = mock<GitRootsService>();
    processRunner = mock<ProcessRunnerService>();
    parser = mock<ScratchStatusParserService>();
    exclusions = mock<ScratchExclusionsService>();
    expander = mock<ScratchDirectoryExpanderService>();
    fileSystem = mock<ScratchFileSystemService>();
    processRunner.run.mockResolvedValue({
      exitCode: 0,
      stdout: 'raw',
      stderr: '',
    });
    parser.parse.mockReturnValue([]);
    exclusions.isExcluded.mockReturnValue(false);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ScratchScanService,
        { provide: GitRootsService, useValue: gitRoots },
        { provide: ProcessRunnerService, useValue: processRunner },
        { provide: ScratchStatusParserService, useValue: parser },
        { provide: ScratchExclusionsService, useValue: exclusions },
        { provide: ScratchDirectoryExpanderService, useValue: expander },
        { provide: ScratchFileSystemService, useValue: fileSystem },
      ],
    }).compile();
    service = moduleRef.get(ScratchScanService);
  });

  const inWorktree = (): void => {
    gitRoots.resolve.mockResolvedValue({
      mainRoot: '/repo',
      worktreeRoot: '/repo/.claude/worktrees/wt',
      isWorktree: true,
    });
  };

  it('scans only the main checkout when not in a worktree', async () => {
    gitRoots.resolve.mockResolvedValue({
      mainRoot: '/repo',
      worktreeRoot: '/repo',
      isWorktree: false,
    });

    await expect(service.scan()).resolves.toEqual({
      isWorktree: false,
      mainRoot: '/repo',
      worktreeRoot: '/repo',
      candidates: [],
    });
    expect(processRunner.run).toHaveBeenCalledTimes(1);
    expect(processRunner.run).toHaveBeenCalledWith('git', [
      '-C',
      '/repo',
      ...STATUS_ARGS,
    ]);
  });

  it('scans the worktree, then the main checkout, when in a worktree', async () => {
    inWorktree();

    await service.scan();

    expect(processRunner.run.mock.calls).toEqual([
      ['git', ['-C', '/repo/.claude/worktrees/wt', ...STATUS_ARGS]],
      ['git', ['-C', '/repo', ...STATUS_ARGS]],
    ]);
  });

  it('turns a file entry into a candidate with its size, labelled by checkout', async () => {
    inWorktree();
    parser.parse.mockReturnValueOnce([{ status: '??', path: 'x.log' }]);
    parser.parse.mockReturnValueOnce([{ status: '??', path: 'notes.md' }]);
    fileSystem.lstat.mockReturnValueOnce({
      isDirectory: false,
      isSymbolicLink: false,
      sizeBytes: 12,
    });
    fileSystem.lstat.mockReturnValueOnce({
      isDirectory: false,
      isSymbolicLink: false,
      sizeBytes: 3,
    });

    const scan = await service.scan();

    expect(scan.candidates).toEqual([
      {
        checkout: 'worktree',
        status: '??',
        path: 'x.log',
        kind: 'file',
        sizeBytes: 12,
        absolutePath: '/repo/.claude/worktrees/wt/x.log',
      },
      {
        checkout: 'main',
        status: '??',
        path: 'notes.md',
        kind: 'file',
        sizeBytes: 3,
        absolutePath: '/repo/notes.md',
      },
    ]);
  });

  it('leaves out excluded entries without looking at them', async () => {
    inWorktree();
    parser.parse.mockReturnValueOnce([{ status: '!!', path: 'node_modules/' }]);
    exclusions.isExcluded.mockReturnValue(true);

    const scan = await service.scan();

    expect(scan.candidates).toEqual([]);
    expect(fileSystem.lstat).not.toHaveBeenCalled();
    expect(expander.expand).not.toHaveBeenCalled();
  });

  it('hands a directory entry to the expander', async () => {
    inWorktree();
    const expanded: ScratchCandidate = {
      checkout: 'main',
      status: '!!',
      path: 'tools/review-race/output/',
      kind: 'directory',
      sizeBytes: 1,
      absolutePath: '/repo/tools/review-race/output',
    };
    parser.parse.mockReturnValueOnce([]);
    parser.parse.mockReturnValueOnce([
      { status: '!!', path: 'tools/review-race/output/' },
    ]);
    expander.expand.mockReturnValue([expanded]);

    const scan = await service.scan();

    expect(expander.expand).toHaveBeenCalledWith({
      checkout: 'main',
      root: '/repo',
      entry: { status: '!!', path: 'tools/review-race/output/' },
    });
    expect(scan.candidates).toEqual([expanded]);
  });

  it('skips a file entry that vanished before it could be measured', async () => {
    inWorktree();
    parser.parse.mockReturnValueOnce([{ status: '??', path: 'gone.txt' }]);
    fileSystem.lstat.mockReturnValue(undefined);

    await expect(service.scan()).resolves.toMatchObject({ candidates: [] });
  });

  it('does not offer a file entry that turned into a directory, whose excluded contents a removal would take along', async () => {
    inWorktree();
    parser.parse.mockReturnValueOnce([{ status: '??', path: 'swapped.log' }]);
    fileSystem.lstat.mockReturnValue({
      isDirectory: true,
      isSymbolicLink: false,
      sizeBytes: 0,
    });

    await expect(service.scan()).resolves.toMatchObject({ candidates: [] });
  });

  it('throws when git status fails', async () => {
    inWorktree();
    processRunner.run.mockResolvedValue({
      exitCode: 128,
      stdout: '',
      stderr: 'fatal: not a git repository\n',
    });

    await expect(service.scan()).rejects.toThrow(
      'git status in /repo/.claude/worktrees/wt failed (exit 128): fatal: not a git repository',
    );
  });
});

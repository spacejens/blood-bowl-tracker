import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { WorktreePorcelainParserService } from './worktree-porcelain-parser.service';

describe('WorktreePorcelainParserService', () => {
  let service: WorktreePorcelainParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [WorktreePorcelainParserService],
    }).compile();
    service = moduleRef.get(WorktreePorcelainParserService);
  });

  it('parses each block into its path and short branch name', () => {
    const stdout = [
      'worktree /repo',
      'HEAD aaa',
      'branch refs/heads/main',
      '',
      'worktree /repo/.claude/worktrees/x',
      'HEAD bbb',
      'branch refs/heads/worktree-x',
      '',
    ].join('\n');

    expect(service.parse(stdout)).toEqual([
      { path: '/repo', branch: 'main', prunable: false },
      {
        path: '/repo/.claude/worktrees/x',
        branch: 'worktree-x',
        prunable: false,
      },
    ]);
  });

  it('reports a detached HEAD as a null branch', () => {
    expect(service.parse('worktree /repo/wt\nHEAD ccc\ndetached\n')).toEqual([
      { path: '/repo/wt', branch: null, prunable: false },
    ]);
  });

  it('flags a prunable worktree, with or without a reason', () => {
    const stdout = [
      'worktree /repo/gone',
      'HEAD ddd',
      'branch refs/heads/gone',
      'prunable gitdir file points to non-existent location',
      '',
      'worktree /repo/gone2',
      'HEAD eee',
      'branch refs/heads/gone2',
      'prunable',
    ].join('\n');

    expect(service.parse(stdout)).toEqual([
      { path: '/repo/gone', branch: 'gone', prunable: true },
      { path: '/repo/gone2', branch: 'gone2', prunable: true },
    ]);
  });

  it('skips blocks without a worktree line and empty input', () => {
    expect(service.parse('')).toEqual([]);
    expect(service.parse('HEAD aaa\n\n')).toEqual([]);
  });
});

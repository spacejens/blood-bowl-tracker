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
      { path: '/repo', branch: 'main', prunable: false, locked: undefined },
      {
        path: '/repo/.claude/worktrees/x',
        branch: 'worktree-x',
        prunable: false,
        locked: undefined,
      },
    ]);
  });

  it('reports a detached HEAD as an undefined branch', () => {
    expect(service.parse('worktree /repo/wt\nHEAD ccc\ndetached\n')).toEqual([
      {
        path: '/repo/wt',
        branch: undefined,
        prunable: false,
        locked: undefined,
      },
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
      { path: '/repo/gone', branch: 'gone', prunable: true, locked: undefined },
      {
        path: '/repo/gone2',
        branch: 'gone2',
        prunable: true,
        locked: undefined,
      },
    ]);
  });

  it('reports a lock with its reason, a lock without one, and no lock', () => {
    const stdout = [
      'worktree /repo/a',
      'HEAD 111',
      'branch refs/heads/a',
      'locked claude agent agent-1 (pid 42)',
      '',
      'worktree /repo/b',
      'HEAD 222',
      'branch refs/heads/b',
      'locked',
      '',
      'worktree /repo/c',
      'HEAD 333',
      'branch refs/heads/c',
    ].join('\n');

    expect(service.parse(stdout)).toEqual([
      {
        path: '/repo/a',
        branch: 'a',
        prunable: false,
        locked: 'claude agent agent-1 (pid 42)',
      },
      { path: '/repo/b', branch: 'b', prunable: false, locked: '' },
      { path: '/repo/c', branch: 'c', prunable: false, locked: undefined },
    ]);
  });

  it('skips blocks without a worktree line and empty input', () => {
    expect(service.parse('')).toEqual([]);
    expect(service.parse('HEAD aaa\n\n')).toEqual([]);
  });
});

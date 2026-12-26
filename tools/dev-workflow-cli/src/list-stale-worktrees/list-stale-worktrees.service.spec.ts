import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { GitBranchFactsService } from './git-branch-facts.service';
import { ListStaleWorktreesService } from './list-stale-worktrees.service';
import { StaleWorktreeClassifierService } from './stale-worktree-classifier.service';
import type { WorktreeListEntry } from './worktree-porcelain-parser.service';
import { WorktreePorcelainParserService } from './worktree-porcelain-parser.service';

const DONE = '/repo/.claude/worktrees/done';

const entry = (
  path: string,
  branch: string | undefined,
  overrides: Partial<WorktreeListEntry> = {},
): WorktreeListEntry => ({
  path,
  branch,
  prunable: false,
  locked: undefined,
  ...overrides,
});

const BASE_ENTRIES: readonly WorktreeListEntry[] = [
  entry('/repo', 'main'),
  entry('/repo/.claude/worktrees/current', 'worktree-current'),
  entry(DONE, 'worktree-done'),
];

describe('ListStaleWorktreesService', () => {
  let service: ListStaleWorktreesService;
  let gitRoots: MockProxy<GitRootsService>;
  let facts: MockProxy<GitBranchFactsService>;
  let parser: MockProxy<WorktreePorcelainParserService>;

  beforeEach(async () => {
    gitRoots = mock<GitRootsService>();
    gitRoots.resolve.mockResolvedValue({
      mainRoot: '/repo',
      worktreeRoot: '/repo/.claude/worktrees/current',
      isWorktree: true,
    });
    facts = mock<GitBranchFactsService>();
    facts.fetchOrigin.mockResolvedValue(undefined);
    facts.worktreePorcelain.mockResolvedValue('porcelain output');
    parser = mock<WorktreePorcelainParserService>();
    parser.parse.mockReturnValue(BASE_ENTRIES);
    facts.localBranches.mockResolvedValue([
      'main',
      'worktree-current',
      'worktree-done',
    ]);
    facts.pullRequestFor.mockResolvedValue(undefined);
    facts.isDirty.mockResolvedValue(false);
    facts.countCommits.mockResolvedValue(0);

    const moduleRef = await Test.createTestingModule({
      providers: [
        ListStaleWorktreesService,
        StaleWorktreeClassifierService,
        { provide: WorktreePorcelainParserService, useValue: parser },
        { provide: GitRootsService, useValue: gitRoots },
        { provide: GitBranchFactsService, useValue: facts },
      ],
    }).compile();
    service = moduleRef.get(ListStaleWorktreesService);
  });

  it('fetches origin before reading any branch state', async () => {
    await service.run();

    expect(facts.fetchOrigin.mock.invocationCallOrder[0]).toBeLessThan(
      defined(facts.worktreePorcelain.mock.invocationCallOrder[0]),
    );
    expect(parser.parse).toHaveBeenCalledWith('porcelain output');
  });

  it('propagates a failed fetch without reading anything else', async () => {
    facts.fetchOrigin.mockRejectedValue(new Error('offline'));

    await expect(service.run()).rejects.toThrow('offline');
    expect(facts.worktreePorcelain).not.toHaveBeenCalled();
  });

  it('skips the main checkout, the current worktree and their branches', async () => {
    facts.pullRequestFor.mockResolvedValue({ number: 5, state: 'MERGED' });

    await expect(service.run()).resolves.toEqual({
      removable: [
        {
          branch: 'worktree-done',
          worktreePath: DONE,
          missingDirectory: false,
          locked: null,
          pullRequest: { number: 5, state: 'MERGED' },
          dirty: false,
          commitsNotOnMain: 0,
          unpushedCommits: 0,
          reason: 'PR #5 merged and the branch is contained in origin/main',
        },
      ],
      needsDecision: [],
      kept: [],
    });
    expect(facts.isDirty).toHaveBeenCalledTimes(1);
    expect(facts.isDirty).toHaveBeenCalledWith(DONE);
    expect(facts.pullRequestFor).toHaveBeenCalledTimes(1);
    expect(facts.pullRequestFor).toHaveBeenCalledWith('worktree-done');
  });

  it('reports a branch without a worktree, never checking a tree for it', async () => {
    facts.localBranches.mockResolvedValue([
      'main',
      'worktree-current',
      'worktree-done',
      'old-branch',
    ]);

    const result = await service.run();

    expect(result.removable).toContainEqual({
      branch: 'old-branch',
      worktreePath: null,
      missingDirectory: false,
      locked: null,
      pullRequest: null,
      dirty: false,
      commitsNotOnMain: 0,
      unpushedCommits: 0,
      reason: 'no PR and no commits outside origin/main',
    });
    expect(facts.isDirty).toHaveBeenCalledTimes(1);
  });

  it('counts every commit not on main as unpushed when the branch has no remote', async () => {
    facts.countCommits.mockImplementation((range) =>
      Promise.resolve(
        range === 'origin/main..refs/heads/worktree-done' ? 2 : undefined,
      ),
    );

    const result = await service.run();

    expect(result.needsDecision).toEqual([
      expect.objectContaining({
        branch: 'worktree-done',
        commitsNotOnMain: 2,
        unpushedCommits: 2,
        reason: 'no PR; 2 commit(s) not in origin/main, 2 not pushed',
      }),
    ]);
  });

  it('throws when the branch cannot be compared with origin/main', async () => {
    facts.countCommits.mockResolvedValue(undefined);

    await expect(service.run()).rejects.toThrow(
      'git rev-list --count origin/main..refs/heads/worktree-done failed; is origin/main fetched?',
    );
  });

  it('reports a prunable worktree without running git or gh against it', async () => {
    parser.parse.mockReturnValue([
      ...BASE_ENTRIES,
      entry('/repo/.claude/worktrees/gone', 'worktree-gone', {
        prunable: true,
      }),
    ]);

    const result = await service.run();

    expect(result.needsDecision).toEqual([
      {
        branch: 'worktree-gone',
        worktreePath: '/repo/.claude/worktrees/gone',
        missingDirectory: true,
        locked: null,
        pullRequest: null,
        dirty: false,
        commitsNotOnMain: 0,
        unpushedCommits: 0,
        reason:
          'the worktree directory no longer exists; git worktree prune clears it',
      },
    ]);
    expect(facts.pullRequestFor).not.toHaveBeenCalledWith('worktree-gone');
    expect(facts.isDirty).not.toHaveBeenCalledWith(
      '/repo/.claude/worktrees/gone',
    );
  });

  it('keeps a locked worktree even when it is clean with no PR', async () => {
    parser.parse.mockReturnValue([
      ...BASE_ENTRIES,
      entry('/repo/.claude/worktrees/live', 'worktree-live', {
        locked: 'claude agent (pid 7)',
      }),
    ]);
    facts.localBranches.mockResolvedValue(['main', 'worktree-live']);

    const result = await service.run();

    expect(result.kept).toEqual([
      expect.objectContaining({
        branch: 'worktree-live',
        locked: 'claude agent (pid 7)',
        reason: 'locked: claude agent (pid 7)',
      }),
    ]);
    expect(result.removable.map(({ branch }) => branch)).not.toContain(
      'worktree-live',
    );
  });

  it('reports a detached worktree with its dirty state', async () => {
    parser.parse.mockReturnValue([
      ...BASE_ENTRIES,
      entry('/repo/.claude/worktrees/probe', undefined),
    ]);
    facts.isDirty.mockImplementation((path) =>
      Promise.resolve(path === '/repo/.claude/worktrees/probe'),
    );

    const result = await service.run();

    expect(result.needsDecision).toEqual([
      {
        branch: null,
        worktreePath: '/repo/.claude/worktrees/probe',
        missingDirectory: false,
        locked: null,
        pullRequest: null,
        dirty: true,
        commitsNotOnMain: 0,
        unpushedCommits: 0,
        reason: 'detached HEAD: no branch to tie to a pull request',
      },
    ]);
  });
});

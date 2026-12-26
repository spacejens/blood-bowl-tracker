import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { GitBranchFactsService } from './git-branch-facts.service';

describe('GitBranchFactsService', () => {
  let service: GitBranchFactsService;
  let processRunner: MockProxy<ProcessRunnerService>;

  beforeEach(async () => {
    processRunner = mock<ProcessRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GitBranchFactsService,
        { provide: ProcessRunnerService, useValue: processRunner },
      ],
    }).compile();
    service = moduleRef.get(GitBranchFactsService);
  });

  const printed = (stdout: string): void => {
    processRunner.run.mockResolvedValue({ exitCode: 0, stdout, stderr: '' });
  };
  const failed = (exitCode: number, stderr: string): void => {
    processRunner.run.mockResolvedValue({ exitCode, stdout: '', stderr });
  };

  describe('fetchOrigin', () => {
    it('fetches and prunes origin', async () => {
      printed('');

      await service.fetchOrigin();

      expect(processRunner.run).toHaveBeenCalledWith(
        'git',
        ['fetch', '--prune', 'origin'],
        120_000,
      );
    });

    it('throws with git stderr when the fetch fails', async () => {
      failed(128, 'fatal: unable to access\n');

      await expect(service.fetchOrigin()).rejects.toThrow(
        new Error(
          'git fetch --prune origin failed (exit 128): fatal: unable to access',
        ),
      );
    });
  });

  it('returns the raw worktree porcelain', async () => {
    printed('worktree /repo\n');

    await expect(service.worktreePorcelain()).resolves.toBe('worktree /repo\n');
    expect(processRunner.run).toHaveBeenCalledWith(
      'git',
      ['worktree', 'list', '--porcelain'],
      60_000,
    );
  });

  it('lists local branch names, one per line', async () => {
    printed('main\nworktree-a\n\n');

    await expect(service.localBranches()).resolves.toEqual([
      'main',
      'worktree-a',
    ]);
    expect(processRunner.run).toHaveBeenCalledWith(
      'git',
      ['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads'],
      60_000,
    );
  });

  it('asks git for names without the refs/heads/ namespace, so a tag of the same name cannot turn one into heads/<name>', async () => {
    printed('v1\n');

    await service.localBranches();

    const [, args] = defined(processRunner.run.mock.calls[0]);
    expect(args).toContain('--format=%(refname:lstrip=2)');
    expect(args).not.toContain('--format=%(refname:short)');
  });

  describe('pullRequestFor', () => {
    it('asks gh for the newest PR of any state with that head', async () => {
      printed('[{"number":5,"state":"MERGED"}]');

      await expect(service.pullRequestFor('worktree-a')).resolves.toEqual({
        number: 5,
        state: 'MERGED',
      });
      expect(processRunner.run).toHaveBeenCalledWith(
        'gh',
        [
          'pr',
          'list',
          '--head',
          'worktree-a',
          '--state',
          'all',
          '--json',
          'number,state',
          '--limit',
          '1',
        ],
        60_000,
      );
    });

    it('returns undefined when the branch has no PR', async () => {
      printed('[]');

      await expect(
        service.pullRequestFor('worktree-a'),
      ).resolves.toBeUndefined();
    });

    it('throws on output that is not JSON', async () => {
      printed('oops');

      await expect(service.pullRequestFor('worktree-a')).rejects.toThrow(
        new Error(
          "gh pr list --head worktree-a printed unexpected output: 'oops'",
        ),
      );
    });

    it('throws on JSON of the wrong shape', async () => {
      printed('[{"number":5,"state":"DRAFT"}]');

      await expect(service.pullRequestFor('worktree-a')).rejects.toThrow(
        'printed unexpected output',
      );
    });

    it('throws when gh fails', async () => {
      failed(1, 'gh: not logged in\n');

      await expect(service.pullRequestFor('worktree-a')).rejects.toThrow(
        'failed (exit 1): gh: not logged in',
      );
    });
  });

  describe('isDirty', () => {
    it('is false for empty porcelain status', async () => {
      printed('');

      await expect(service.isDirty('/wt')).resolves.toBe(false);
      expect(processRunner.run).toHaveBeenCalledWith(
        'git',
        ['-C', '/wt', 'status', '--porcelain'],
        60_000,
      );
    });

    it('is true when status lists anything', async () => {
      printed(' M a.ts\n');

      await expect(service.isDirty('/wt')).resolves.toBe(true);
    });
  });

  describe('countCommits', () => {
    it('parses the rev-list count', async () => {
      printed('3\n');

      await expect(service.countCommits('origin/main..b')).resolves.toBe(3);
      expect(processRunner.run).toHaveBeenCalledWith(
        'git',
        ['rev-list', '--count', 'origin/main..b'],
        60_000,
      );
    });

    it('returns undefined when a ref in the range does not exist', async () => {
      failed(128, "fatal: bad revision 'origin/b..b'\n");

      await expect(
        service.countCommits('origin/b..b'),
      ).resolves.toBeUndefined();
    });

    it('returns undefined for output that is not a number', async () => {
      printed('abc\n');

      await expect(
        service.countCommits('origin/main..b'),
      ).resolves.toBeUndefined();
    });
  });
});

import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { PullRequestRef } from './stale-worktree-types';

const FETCH_TIMEOUT_MS = 120_000;
const COMMAND_TIMEOUT_MS = 60_000;

const pullRequestListSchema = z.array(
  z.object({
    number: z.number().int(),
    state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  }),
);

/**
 * The git and gh calls `list-stale-worktrees` needs, one method per fact.
 * Read-only apart from `fetchOrigin`, which only updates remote-tracking
 * refs.
 */
@Injectable()
export class GitBranchFactsService {
  constructor(private readonly processRunner: ProcessRunnerService) {}

  async fetchOrigin(): Promise<void> {
    await this.required(
      'git',
      ['fetch', '--prune', 'origin'],
      FETCH_TIMEOUT_MS,
    );
  }

  worktreePorcelain(): Promise<string> {
    return this.required(
      'git',
      ['worktree', 'list', '--porcelain'],
      COMMAND_TIMEOUT_MS,
    );
  }

  async localBranches(): Promise<readonly string[]> {
    const stdout = await this.required(
      'git',
      ['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads'],
      COMMAND_TIMEOUT_MS,
    );
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  }

  async pullRequestFor(branch: string): Promise<PullRequestRef | null> {
    const stdout = await this.required(
      'gh',
      [
        'pr',
        'list',
        '--head',
        branch,
        '--state',
        'all',
        '--json',
        'number,state',
        '--limit',
        '1',
      ],
      COMMAND_TIMEOUT_MS,
    );
    const printed = stdout.trim();
    let raw: unknown;
    try {
      raw = JSON.parse(printed);
    } catch {
      raw = undefined;
    }
    const parsed = pullRequestListSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `gh pr list --head ${branch} printed unexpected output: '${printed}'`,
      );
    }
    return parsed.data[0] ?? null;
  }

  async isDirty(worktreePath: string): Promise<boolean> {
    const stdout = await this.required(
      'git',
      ['-C', worktreePath, 'status', '--porcelain'],
      COMMAND_TIMEOUT_MS,
    );
    return stdout.trim() !== '';
  }

  /** Commits in `range`, or undefined when a ref in it does not exist. */
  async countCommits(range: string): Promise<number | undefined> {
    const result = await this.processRunner.run(
      'git',
      ['rev-list', '--count', range],
      COMMAND_TIMEOUT_MS,
    );
    if (result.exitCode !== 0) {
      return undefined;
    }
    const count = Number.parseInt(result.stdout.trim(), 10);
    return Number.isNaN(count) ? undefined : count;
  }

  private async required(
    command: string,
    args: readonly string[],
    timeoutMs: number,
  ): Promise<string> {
    const result = await this.processRunner.run(command, args, timeoutMs);
    if (result.exitCode !== 0) {
      throw new Error(
        `${command} ${args.join(' ')} failed (exit ${result.exitCode}): ` +
          result.stderr.trim(),
      );
    }
    return result.stdout;
  }
}

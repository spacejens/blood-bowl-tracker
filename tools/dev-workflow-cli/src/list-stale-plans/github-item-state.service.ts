import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

export type GithubItemKind = 'issue' | 'pr';
export type GithubItemState = 'open' | 'closed' | 'merged';

export interface GithubItem {
  readonly kind: GithubItemKind;
  readonly state: GithubItemState;
}

/**
 * GitHub's issues endpoint answers for pull requests too (a PR is an issue
 * with a `pull_request` member), so one call resolves a number whichever it
 * is. `merged_at` is only set on a merged PR.
 */
export const ITEM_STATE_JQ =
  '{state: .state, isPullRequest: (.pull_request != null), ' +
  'merged: (.pull_request.merged_at != null)}';

const LOOKUP_TIMEOUT_MS = 60_000;

const itemStateSchema = z.object({
  state: z.enum(['open', 'closed']),
  isPullRequest: z.boolean(),
  merged: z.boolean(),
});

/**
 * Resolves an issue or PR number to its kind and state. Throws on any
 * failure, so a caller can never mistake an unreadable answer for "closed".
 */
@Injectable()
export class GithubItemStateService {
  constructor(private readonly processRunner: ProcessRunnerService) {}

  async lookup(number: number): Promise<GithubItem> {
    const result = await this.processRunner.run(
      'gh',
      ['api', `repos/{owner}/{repo}/issues/${number}`, '--jq', ITEM_STATE_JQ],
      LOOKUP_TIMEOUT_MS,
    );
    if (result.exitCode !== 0) {
      throw new Error(
        `gh api lookup of #${number} failed (exit ${result.exitCode}): ` +
          result.stderr.trim(),
      );
    }

    const printed = result.stdout.trim();
    let raw: unknown;
    try {
      raw = JSON.parse(printed);
    } catch {
      raw = undefined;
    }
    const parsed = itemStateSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `gh api lookup of #${number} printed unexpected output: '${printed}'`,
      );
    }

    const { state, isPullRequest, merged } = parsed.data;
    if (!isPullRequest) {
      return { kind: 'issue', state };
    }
    return { kind: 'pr', state: merged ? 'merged' : state };
  }
}

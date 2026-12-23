import { Injectable } from '@nestjs/common';

import {
  BranchFacts,
  PullRequestRef,
  StaleWorktreeClassification,
} from './stale-worktree-types';

/**
 * Decides whether a worktree or branch can be removed safely. `removable`
 * means nothing would be lost: a clean tree and no commits outside
 * `origin/main`. A locked worktree (a live session) is always `kept`. Anything that could lose work is `needsDecision`, and an
 * open PR or pushed work without a PR is `kept`. Pure.
 */
@Injectable()
export class StaleWorktreeClassifierService {
  classify(facts: BranchFacts): StaleWorktreeClassification {
    if (facts.locked !== undefined) {
      return {
        bucket: 'kept',
        reason: facts.locked === '' ? 'locked' : `locked: ${facts.locked}`,
      };
    }
    if (facts.missingDirectory) {
      return this.needsDecision(
        'the worktree directory no longer exists; git worktree prune clears it',
      );
    }
    if (facts.branch === undefined) {
      return this.needsDecision(
        'detached HEAD: no branch to tie to a pull request',
      );
    }
    const pr = facts.pullRequest;
    if (pr?.state === 'OPEN') {
      return { bucket: 'kept', reason: `PR #${pr.number} is open` };
    }
    if (facts.dirty) {
      return this.needsDecision('the worktree has uncommitted changes');
    }
    if (facts.commitsNotOnMain > 0) {
      return this.withUniqueCommits(facts, pr);
    }
    return { bucket: 'removable', reason: this.describeClean(pr) };
  }

  private withUniqueCommits(
    facts: BranchFacts,
    pr: PullRequestRef | undefined,
  ): StaleWorktreeClassification {
    const count = facts.commitsNotOnMain;
    if (pr === undefined) {
      return facts.unpushedCommits > 0
        ? this.needsDecision(
            `no PR; ${count} commit(s) not in origin/main, ` +
              `${facts.unpushedCommits} not pushed`,
          )
        : {
            bucket: 'kept',
            reason: `no PR; ${count} commit(s) not in origin/main, all pushed`,
          };
    }
    if (pr.state === 'MERGED') {
      return this.needsDecision(
        `PR #${pr.number} merged, but ${count} commit(s) are not in origin/main`,
      );
    }
    return this.needsDecision(
      `PR #${pr.number} closed unmerged with ${count} commit(s) not in origin/main`,
    );
  }

  private describeClean(pr: PullRequestRef | undefined): string {
    if (pr === undefined) {
      return 'no PR and no commits outside origin/main';
    }
    if (pr.state === 'MERGED') {
      return `PR #${pr.number} merged and the branch is contained in origin/main`;
    }
    return `PR #${pr.number} closed and the branch has no commits outside origin/main`;
  }

  private needsDecision(reason: string): StaleWorktreeClassification {
    return { bucket: 'needsDecision', reason };
  }
}

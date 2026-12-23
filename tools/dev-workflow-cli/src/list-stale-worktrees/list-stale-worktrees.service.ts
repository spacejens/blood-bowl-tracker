import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';

import { GitBranchFactsService } from './git-branch-facts.service';
import { StaleWorktreeClassifierService } from './stale-worktree-classifier.service';
import {
  BranchFacts,
  ListStaleWorktreesResult,
  StaleWorktreeBucket,
  StaleWorktreeEntry,
} from './stale-worktree-types';
import { WorktreePorcelainParserService } from './worktree-porcelain-parser.service';

const MAIN_BRANCH = 'main';

interface Candidate {
  readonly branch: string | undefined;
  readonly worktreePath: string | undefined;
  readonly missingDirectory: boolean;
  readonly locked: string | undefined;
}

/**
 * Lists every linked worktree and local branch other than the main
 * checkout, the current worktree and their branches, ties each to its PR,
 * and sorts them into removable, needs-a-decision and kept. Read-only
 * (apart from refreshing remote-tracking refs): removal stays with
 * `local-hygiene`.
 */
@Injectable()
export class ListStaleWorktreesService {
  constructor(
    private readonly gitRoots: GitRootsService,
    private readonly facts: GitBranchFactsService,
    private readonly parser: WorktreePorcelainParserService,
    private readonly classifier: StaleWorktreeClassifierService,
  ) {}

  async run(): Promise<ListStaleWorktreesResult> {
    const roots = await this.gitRoots.resolve();
    await this.facts.fetchOrigin();
    const skipped = new Set([roots.mainRoot, roots.worktreeRoot]);

    const buckets: Record<StaleWorktreeBucket, StaleWorktreeEntry[]> = {
      removable: [],
      needsDecision: [],
      kept: [],
    };
    for (const candidate of await this.candidates(skipped)) {
      const facts = await this.gather(candidate);
      const { bucket, reason } = this.classifier.classify(facts);
      buckets[bucket].push(this.entry(facts, reason));
    }
    return buckets;
  }

  /** The printed form of the facts, with every absent field as `null`. */
  private entry(facts: BranchFacts, reason: string): StaleWorktreeEntry {
    return {
      ...facts,
      branch: facts.branch ?? null,
      worktreePath: facts.worktreePath ?? null,
      locked: facts.locked ?? null,
      pullRequest: facts.pullRequest ?? null,
      reason,
    };
  }

  private async candidates(
    skipped: ReadonlySet<string>,
  ): Promise<readonly Candidate[]> {
    const worktrees = this.parser.parse(await this.facts.worktreePorcelain());
    const checkedOut = new Set(
      worktrees.flatMap(({ branch }) => (branch === undefined ? [] : [branch])),
    );
    const fromWorktrees = worktrees
      .filter(({ path }) => !skipped.has(path))
      .map(({ path, branch, prunable, locked }) => ({
        branch,
        worktreePath: path,
        missingDirectory: prunable,
        locked,
      }));
    const branchOnly = (await this.facts.localBranches())
      .filter((branch) => branch !== MAIN_BRANCH && !checkedOut.has(branch))
      .map((branch) => ({
        branch,
        worktreePath: undefined,
        missingDirectory: false,
        locked: undefined,
      }));
    return [...fromWorktrees, ...branchOnly];
  }

  private async gather(candidate: Candidate): Promise<BranchFacts> {
    const unknown: BranchFacts = {
      ...candidate,
      pullRequest: undefined,
      dirty: false,
      commitsNotOnMain: 0,
      unpushedCommits: 0,
    };
    if (candidate.missingDirectory) {
      return unknown;
    }
    const dirty =
      candidate.worktreePath === undefined
        ? false
        : await this.facts.isDirty(candidate.worktreePath);
    const branch = candidate.branch;
    if (branch === undefined) {
      return { ...unknown, dirty };
    }

    const pullRequest = await this.facts.pullRequestFor(branch);
    const commitsNotOnMain = await this.facts.countCommits(
      `origin/main..refs/heads/${branch}`,
    );
    if (commitsNotOnMain === undefined) {
      throw new Error(
        `git rev-list --count origin/main..refs/heads/${branch} failed; is origin/main fetched?`,
      );
    }
    // No `origin/<branch>` (never pushed, or deleted after merge): every
    // commit not on main is then also unpushed.
    const unpushed = await this.facts.countCommits(
      `refs/remotes/origin/${branch}..refs/heads/${branch}`,
    );
    return {
      ...candidate,
      pullRequest,
      dirty,
      commitsNotOnMain,
      unpushedCommits: unpushed ?? commitsNotOnMain,
    };
  }
}

/** The most recent PR whose head is a branch. */
export interface PullRequestRef {
  readonly number: number;
  readonly state: 'OPEN' | 'CLOSED' | 'MERGED';
}

/** Everything `list-stale-worktrees` learns about one worktree or branch. */
export interface BranchFacts {
  /** Short branch name; null for a worktree on a detached HEAD. */
  readonly branch: string | null;
  /** Absolute worktree path; null for a branch with no worktree. */
  readonly worktreePath: string | null;
  /** git reports the worktree's directory as gone (`prunable`). */
  readonly missingDirectory: boolean;
  /**
   * git's lock on the worktree (Claude Code locks every worktree with a live
   * session). null when unlocked; the lock reason when locked, which is an
   * empty string when the lock has no reason.
   */
  readonly locked: string | null;
  readonly pullRequest: PullRequestRef | null;
  /** The worktree has uncommitted or untracked changes. */
  readonly dirty: boolean;
  /** Commits on the branch not reachable from `origin/main`. */
  readonly commitsNotOnMain: number;
  /**
   * Commits not on `origin/<branch>`; equals `commitsNotOnMain` when the
   * branch has no remote counterpart.
   */
  readonly unpushedCommits: number;
}

export type StaleWorktreeBucket = 'removable' | 'needsDecision' | 'kept';

export interface StaleWorktreeClassification {
  readonly bucket: StaleWorktreeBucket;
  readonly reason: string;
}

export interface StaleWorktreeEntry extends BranchFacts {
  readonly reason: string;
}

export interface ListStaleWorktreesResult {
  readonly removable: readonly StaleWorktreeEntry[];
  readonly needsDecision: readonly StaleWorktreeEntry[];
  readonly kept: readonly StaleWorktreeEntry[];
}

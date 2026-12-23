/** The most recent PR whose head is a branch. */
export interface PullRequestRef {
  readonly number: number;
  readonly state: 'OPEN' | 'CLOSED' | 'MERGED';
}

/** Everything `list-stale-worktrees` learns about one worktree or branch. */
export interface BranchFacts {
  /** Short branch name; undefined for a worktree on a detached HEAD. */
  readonly branch: string | undefined;
  /** Absolute worktree path; undefined for a branch with no worktree. */
  readonly worktreePath: string | undefined;
  /** git reports the worktree's directory as gone (`prunable`). */
  readonly missingDirectory: boolean;
  /**
   * git's lock on the worktree (Claude Code locks every worktree with a live
   * session). undefined when unlocked; the lock reason when locked, which is an
   * empty string when the lock has no reason.
   */
  readonly locked: string | undefined;
  readonly pullRequest: PullRequestRef | undefined;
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

/**
 * One printed entry. An absent field is `null` here, since an undefined key
 * would disappear from the JSON output.
 */
export interface StaleWorktreeEntry extends Omit<
  BranchFacts,
  'branch' | 'worktreePath' | 'locked' | 'pullRequest'
> {
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly locked: string | null;
  readonly pullRequest: PullRequestRef | null;
  readonly reason: string;
}

export interface ListStaleWorktreesResult {
  readonly removable: readonly StaleWorktreeEntry[];
  readonly needsDecision: readonly StaleWorktreeEntry[];
  readonly kept: readonly StaleWorktreeEntry[];
}

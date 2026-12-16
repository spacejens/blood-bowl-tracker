/** Which checkout an entry's path is relative to. */
export type ScratchCheckout = 'worktree' | 'main';

export type ScratchKind = 'file' | 'directory';

/** Porcelain status of an untracked (`??`) or ignored (`!!`) entry. */
export type ScratchStatus = '??' | '!!';

/** One untracked or ignored entry from `git status --porcelain -z`. */
export interface StatusEntry {
  readonly status: ScratchStatus;
  /** Relative to the checkout; a directory ends with `/`. */
  readonly path: string;
}

/** One entry as `list-scratch-files` prints it. */
export interface ScratchEntry {
  readonly checkout: ScratchCheckout;
  /** Relative to its checkout; a directory ends with `/`. */
  readonly path: string;
  readonly kind: ScratchKind;
  readonly sizeBytes: number;
}

/** A scanned entry plus what grouping and deletion need beyond the printed shape. */
export interface ScratchCandidate extends ScratchEntry {
  readonly status: ScratchStatus;
  readonly absolutePath: string;
}

/** One checkout to scan. */
export interface ScratchCheckoutRoot {
  readonly checkout: ScratchCheckout;
  readonly root: string;
}

export interface ScratchScan {
  readonly isWorktree: boolean;
  readonly mainRoot: string;
  readonly worktreeRoot: string;
  readonly candidates: readonly ScratchCandidate[];
}

export interface ScratchGroups {
  readonly scratch: readonly ScratchEntry[];
  readonly regenerable: readonly ScratchEntry[];
  readonly mainUntracked: readonly ScratchEntry[];
}

export interface ListScratchFilesResult extends ScratchGroups {
  readonly isWorktree: boolean;
  readonly mainRoot: string;
  readonly worktreeRoot: string;
}

/** One entry the caller asks `delete-scratch-files` to remove. */
export interface ScratchFileRef {
  readonly checkout: ScratchCheckout;
  readonly path: string;
}

export interface DeleteScratchFilesResult {
  readonly deleted: readonly ScratchFileRef[];
  readonly refused: readonly (ScratchFileRef & { readonly reason: string })[];
  readonly failed: readonly (ScratchFileRef & { readonly error: string })[];
}

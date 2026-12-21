/**
 * How far one long stage of a live import has got: `done` of `total` items.
 * Reported once with `done: 0` when the stage starts, then after each item,
 * whether that item imported or failed.
 */
export interface TpImportProgress {
  /** `teams`: the registered teams; `matches`: the completed-match backfill. */
  stage: 'teams' | 'matches';
  done: number;
  total: number;
}

/**
 * Told about a live import's progress. Called synchronously from the import
 * loop, so it must not throw and should return quickly.
 */
export type TpImportProgressListener = (progress: TpImportProgress) => void;

/**
 * An import the feed ran for a notification that had a real problem: a
 * one-line headline (without the notification's link, which the formatter
 * appends) and each reported error, already labelled with its stage.
 *
 * `alreadyReported` marks the same failure handed to a later notification
 * that was merged into an already-queued import (see
 * `TpFeedImportService`): the notification that queued it reports it, and
 * the ones merged into it do not report it again.
 *
 * `cause` is the exception an import threw unexpectedly, set only for that
 * kind of failure, so it can be logged as an error with its stack. A
 * failure the import reported (a failed assessment, a wrong kind of page,
 * TP still blocking) has none and is logged as a warning.
 */
export interface TpFeedImportFailure {
  failed: true;
  headline: string;
  errors: string[];
  cause?: unknown;
  alreadyReported?: true;
}

/**
 * What importing one notification's subject came to. Only real failures
 * are `failed` — an unfinished match at the start of a match is not one, nor
 * is an unplayed match that is not stored yet.
 */
export type TpFeedImportResult = { failed: false } | TpFeedImportFailure;

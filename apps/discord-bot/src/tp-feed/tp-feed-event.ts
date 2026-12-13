/**
 * One side of a TP match notification, as rendered in the embed's team field.
 * Carries only what the notification itself states — no lookup against
 * tracked data happens here, because this feature's whole job is to show what
 * was parsed out of the message.
 */
export interface TeamInfo {
  name: string;
  race: string;
  coach: string;
}

/**
 * A successfully parsed TP notification, one union member per in-scope kind.
 * Recognised-but-ignored kinds (match scheduled, registration confirmed, in-match events) and
 * unrecognised shapes are not represented here: the parser reports those as
 * the `ignored` and `unrecognized` members of `TpFeedParseResult` instead.
 *
 * `link` is the match page (the embed's top-level `url`) for start and end,
 * the roster page (the embed's `author.url`) for skill, hire, fire and
 * temporary retirement, and the competition's awards page (the embed's
 * top-level `url`) for a trophy announcement, and the competition's news
 * page (the embed's top-level `url`) for a news post.
 */
export type TpFeedEvent =
  | { kind: 'match-start'; home: TeamInfo; away: TeamInfo; link: string }
  | {
      kind: 'match-end';
      home: TeamInfo;
      away: TeamInfo;
      homeScore: number;
      awayScore: number;
      outcome: 'draw' | 'win';
      /** Null for a draw; otherwise the winner as TP's own text names it. */
      winnerName: string | null;
      link: string;
    }
  | {
      kind: 'new-skill-or-characteristic';
      playerNumber: string;
      playerName: string;
      position: string;
      teamName: string;
      /** The field value with backticks stripped and whitespace collapsed. */
      description: string;
      link: string;
    }
  | {
      kind: 'hired';
      playerNumber: string;
      playerName: string;
      position: string;
      teamName: string;
      link: string;
    }
  | {
      kind: 'fired';
      playerNumber: string;
      playerName: string;
      position: string;
      teamName: string;
      link: string;
    }
  | {
      kind: 'temporarily-retired';
      playerNumber: string;
      playerName: string;
      position: string;
      teamName: string;
      link: string;
    }
  | {
      /**
       * TP announcing one of a competition's trophies. The message's presence
       * is the whole signal: it triggers importing all of the competition's
       * awards, so nothing about the specific trophy is parsed.
       */
      kind: 'competition-trophy';
      link: string;
    }
  | {
      /**
       * A news post on a competition's TP page. Its presence is the whole
       * signal: it imports the competition the first time it is announced,
       * so neither the headline nor the post's text is parsed.
       */
      kind: 'competition-news';
      link: string;
    };

/**
 * The outcome of feeding one Discord message to the TP parser.
 *
 * The four statuses exist because the uninteresting outcomes are not equally
 * uninteresting:
 *
 * - `not-a-notification` — the message is not a TP notification at all (an
 *   ordinary human post, or a webhook message with no embed). Nothing is
 *   logged and nothing is posted.
 * - `ignored` — a TP notification of a kind this feature recognises and
 *   deliberately leaves alone (match scheduled, registration confirmed,
 *   in-match events). Nothing is logged and nothing is posted.
 * - `unrecognized` — the message *looks* like a TP notification but matches
 *   no known kind, or matches one and then fails to parse a field. TP can
 *   change its message format without notice, so these are surfaced both in
 *   the server log and in the debug channel.
 * - `event` — a notification this feature understands.
 */
export type TpFeedParseResult =
  | { status: 'event'; event: TpFeedEvent }
  | { status: 'not-a-notification' }
  | { status: 'ignored' }
  | { status: 'unrecognized' };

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
 * are `failed` — an unfinished match at the start of a match is not one.
 */
export type TpFeedImportResult = { failed: false } | TpFeedImportFailure;

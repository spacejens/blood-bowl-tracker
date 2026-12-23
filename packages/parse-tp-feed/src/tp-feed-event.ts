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
 * Recognised-but-ignored kinds (registration confirmed, in-match events) and
 * unrecognised shapes are not represented here: the parser reports those as
 * the `ignored` and `unrecognized` members of `TpFeedParseResult` instead.
 *
 * `link` is the match page (the embed's top-level `url`) for scheduled, start
 * and end, the roster page (the embed's `author.url`) for skill, hire, fire
 * and temporary retirement, and the competition's awards page (the embed's
 * top-level `url`) for a trophy announcement, and the competition's news
 * page (the embed's top-level `url`) for a news post.
 */
export type TpFeedEvent =
  | { kind: 'match-start'; home: TeamInfo; away: TeamInfo; link: string }
  | {
      kind: 'match-scheduled';
      home: TeamInfo;
      away: TeamInfo;
      /**
       * The scheduled time exactly as TP displays it, for echoing only: the
       * stored date comes from TP's match data. Absent when TP gives none.
       */
      scheduledText?: string;
      link: string;
    }
  | {
      kind: 'match-end';
      home: TeamInfo;
      away: TeamInfo;
      homeScore: number;
      awayScore: number;
      outcome: 'draw' | 'win';
      /** Undefined for a draw; otherwise the winner as TP's own text names it. */
      winnerName: string | undefined;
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
 * The outcome of feeding one TP feed channel message to the TP parser.
 *
 * The four statuses exist because the uninteresting outcomes are not equally
 * uninteresting:
 *
 * - `not-a-notification` — the message is not a TP notification at all (an
 *   ordinary human post, or a webhook message with no embed). Nothing is
 *   logged and nothing is posted.
 * - `ignored` — a TP notification of a kind this feature recognises and
 *   deliberately leaves alone (registration confirmed, in-match events).
 *   Nothing is logged and nothing is posted.
 * - `unrecognized` — the message *looks* like a TP notification but matches
 *   no known kind, or matches one and then fails to parse a field. TP can
 *   change its message format without notice, so these are logged as a
 *   warning here, and the bot also surfaces them in its debug channel.
 * - `event` — a notification this feature understands.
 */
export type TpFeedParseResult =
  | { status: 'event'; event: TpFeedEvent }
  | { status: 'not-a-notification' }
  | { status: 'ignored' }
  | { status: 'unrecognized' };

/**
 * What kind of TP feed message a message is, before any field is parsed:
 * one of the event kinds, or one of the three non-event outcomes of
 * `TpFeedParseResult`. A message of an event kind can still fail to parse.
 */
export type TpFeedClassification =
  TpFeedEvent['kind'] | 'not-a-notification' | 'ignored' | 'unrecognized';

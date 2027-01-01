import type { TeamInfo, TpFeedEvent } from '@blood-bowl-tracker/parse-tp-feed';
import { Injectable } from '@nestjs/common';
import { time, TimestampStyles } from 'discord.js';

import { ErrorListFitService } from '../tp-import/error-list-fit.service';
import type { TpFeedImportFailure } from './tp-feed-import-result';

/** A `match-end` event, narrowed out of the union for the helper below. */
type MatchEndEvent = Extract<TpFeedEvent, { kind: 'match-end' }>;

/** Discord's hard cap on one message's content. */
const MAX_MESSAGE_LENGTH = 2000;

/**
 * Renders one parsed TP notification — or a failed or skipped import, or a
 * TP block/resume notice — as plain text: the human-readable interpretation
 * this feature exists to let a maintainer eyeball. Pure formatting: no I/O;
 * its only collaborator, `ErrorListFitService`, is itself pure and
 * dependency-free, so specs may pass it real.
 */
@Injectable()
export class TpFeedFormatterService {
  constructor(private readonly errorListFit: ErrorListFitService) {}

  /**
   * The notice that TP started refusing the bot's requests: TP imports wait
   * until `retryAt` (Discord's timestamp markup, rounded up to the second)
   * and are then retried. `httpStatus` is the status TP answered: 403, or
   * 429 when it kept rate-limiting.
   */
  formatBlocked(retryAt: Date, httpStatus: number): string {
    const at = Math.ceil(retryAt.getTime() / 1000);
    return `TP is blocking requests (HTTP ${httpStatus}) — TP imports are paused until ${time(at, TimestampStyles.LongDateShortTime)} (${time(at, TimestampStyles.RelativeTime)}), then retried`;
  }

  /** The notice that TP accepted a request again after a block. */
  formatResumed(): string {
    return 'TP is accepting requests again — TP imports have resumed';
  }

  format(event: TpFeedEvent): string {
    switch (event.kind) {
      case 'match-start':
        return `Match started: ${this.formatTeam(event.home)} vs ${this.formatTeam(event.away)} — ${event.link}`;
      case 'match-scheduled': {
        const when = event.scheduledText ? `, ${event.scheduledText}` : '';
        return `Match scheduled: ${this.formatTeam(event.home)} vs ${this.formatTeam(event.away)}${when} — ${event.link}`;
      }
      case 'match-end':
        return this.formatMatchEnd(event);
      case 'new-skill-or-characteristic':
        return `New skill/characteristic: #${event.playerNumber} ${event.playerName} (${event.position}, ${event.teamName}) — ${event.description} — ${event.link}`;
      case 'hired':
        return `Hired: #${event.playerNumber} ${event.playerName} (${event.position}) for ${event.teamName} — ${event.link}`;
      case 'fired':
        return `Fired: #${event.playerNumber} ${event.playerName} (${event.position}) from ${event.teamName} — ${event.link}`;
      case 'temporarily-retired':
        return `Temporarily retired: #${event.playerNumber} ${event.playerName} (${event.position}) of ${event.teamName} — ${event.link}`;
      case 'competition-trophy':
        return `Competition trophy announced — ${event.link}`;
      case 'competition-news':
        return `Competition news posted — ${event.link}`;
    }
  }

  /**
   * Renders the heads-up posted for a message that looks like a TP
   * notification but did not resolve to a parsed event — either an
   * unrecognised shape or a recognised kind whose fields failed to parse.
   * Deliberately generic: the detailed reason stays in the parser's own
   * server-log warning, and this line exists only to point a maintainer at
   * the original message.
   */
  formatUnrecognized(messageUrl: string): string {
    return `Unrecognized TP notification — ${messageUrl}`;
  }

  /**
   * Renders a failed feed import: the headline with the notification's link
   * kept intact, then one line per error. Error lists are uncapped, so they
   * are fitted into what Discord's message limit leaves after the headline,
   * ending with a count of the errors not shown. A headline that alone
   * passes the limit is still hard-truncated as a final safety net.
   */
  formatImportFailure(failure: TpFeedImportFailure, link: string): string {
    const headline = `${failure.headline} — ${link}`;
    const errorLines = this.errorListFit.fit(
      failure.errors.map((error) => `- ${error}`),
      MAX_MESSAGE_LENGTH - headline.length - 1,
    );
    const text = [headline, ...errorLines].join('\n');
    if (text.length <= MAX_MESSAGE_LENGTH) {
      return text;
    }
    return `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
  }

  /** Renders an import that did nothing on purpose: why, then the link. */
  formatImportSkipped(skipNotice: string, link: string): string {
    return `${skipNotice} — ${link}`;
  }

  /** One side of a match, in the same form as the bot's reply rows. */
  private formatTeam(team: TeamInfo): string {
    return `${team.name} (${team.race}, ${team.coach})`;
  }

  /**
   * Which side won is decided by the scores rather than by `winnerName`:
   * TP's prose names the winner in title case ("Calavera Selvática FC") while
   * the team fields are upper-cased ("CALAVERA SELVÁTICA FC"), so the two
   * cannot usually be matched by comparison. `winnerName` is printed only
   * when it agrees (case-insensitively) with the score-selected side — a
   * conflicting `winnerName` (TP data inconsistency, or a tie broken by name
   * instead — see `homeWon`) would otherwise name one side as both winner and
   * loser. The score-selected team's own name is used whenever it doesn't
   * agree, or when TP omits `winnerName` entirely.
   */
  private formatMatchEnd(event: MatchEndEvent): string {
    if (event.outcome === 'draw') {
      return `Match ended: ${this.formatTeam(event.home)} drew ${event.homeScore}-${event.awayScore} vs ${this.formatTeam(event.away)} — ${event.link}`;
    }
    const homeWon = this.homeWon(event);
    const winner = homeWon ? event.home : event.away;
    const loser = homeWon ? event.away : event.home;
    const winnerScore = homeWon ? event.homeScore : event.awayScore;
    const loserScore = homeWon ? event.awayScore : event.homeScore;
    const winnerName =
      event.winnerName?.toLowerCase() === winner.name.toLowerCase()
        ? event.winnerName
        : winner.name;
    return `Match ended: ${this.formatTeam({ ...winner, name: winnerName })} won ${winnerScore}-${loserScore} vs ${this.formatTeam(loser)} — ${event.link}`;
  }

  /**
   * `outcome: 'win'` comes purely from parsing a "Winner X in ..." sentence,
   * independent of the scores TP also reports — so a win can be reported
   * with an equal (e.g. 0-0) score, where score comparison cannot tell which
   * side actually won. There, the named winner decides instead: compared
   * case-insensitively, since `winnerName` is title-cased prose ("Calavera
   * Selvática FC") while the team fields are upper-cased ("CALAVERA
   * SELVÁTICA FC"). Falls back to the score comparison when `winnerName` is
   * absent or matches neither team's name.
   */
  private homeWon(event: MatchEndEvent): boolean {
    if (event.homeScore !== event.awayScore) {
      return event.homeScore > event.awayScore;
    }
    const winnerName = event.winnerName?.toLowerCase();
    if (winnerName === event.home.name.toLowerCase()) return true;
    if (winnerName === event.away.name.toLowerCase()) return false;
    return event.homeScore >= event.awayScore;
  }
}

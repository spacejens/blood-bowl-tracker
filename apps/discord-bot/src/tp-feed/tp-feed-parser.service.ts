import {
  TP_FEED_ADVANCEMENT_AUTHOR,
  TpFeedAdvancementParserService,
} from '@blood-bowl-tracker/parse-tp-feed';
import { Injectable, Logger } from '@nestjs/common';
import type { Embed, Message } from 'discord.js';

import type { TeamInfo, TpFeedEvent, TpFeedParseResult } from './tp-feed-event';

/**
 * "Winner Calavera Selvática FC in 3 hours and 30 minutes." A greedy winner
 * capture, not lazy: a lazy `.+?` would stop at the first " in " and truncate
 * a team name that itself contains " in " (e.g. "Pain in Spain"). Greedy
 * backtracking instead matches as much as possible for `winner`, then gives
 * back only what the trailing `\s+in\s+.+$` needs — so it always lands on the
 * *last* " in ", where the real duration separator actually is.
 */
const WINNER_DESCRIPTION_PATTERN = /^Winner\s+(?<winner>.+)\s+in\s+.+$/u;

/** "Draw in 2 hours and 46 minutes." */
const DRAW_DESCRIPTION_PATTERN = /^Draw\s+in\s+.+$/u;

/**
 * Turns one TP (tourplay.net) webhook notification into a typed event.
 *
 * Deliberately total and non-throwing: every unparseable input still yields a
 * result. Three kinds of non-event are distinguished on purpose.
 *
 * - `not-a-notification`: the message is not a TP notification at all (an
 *   ordinary human post in the channel, or a webhook message with no embed).
 * - `ignored`: it is a TP notification of a kind this feature recognises and
 *   deliberately ignores (match scheduled, registration confirmed, in-match
 *   events). Warning about those would drown the log, and the listener stays
 *   silent about them too.
 * - `unrecognized`: the message *looks* like a TP notification but matches no
 *   known kind, or matches one and then fails to parse. TP can change its
 *   message format without notice, so these are both warned about here and
 *   surfaced in the debug channel by the listener.
 */
@Injectable()
export class TpFeedParserService {
  private readonly logger = new Logger(TpFeedParserService.name);

  constructor(
    private readonly advancementParser: TpFeedAdvancementParserService,
  ) {}

  parse(message: Message): TpFeedParseResult {
    const embed = message.embeds.at(0);
    if (!message.webhookId || !embed) {
      return { status: 'not-a-notification' };
    }
    const title = embed.title ?? '';
    const authorName = embed.author?.name ?? '';
    if (title.startsWith(':football:') && title.includes('Start of match')) {
      return this.parseMatchStart(embed, message.id);
    }
    if (
      title.startsWith(':checkered_flag:') &&
      title.includes('End of the match')
    ) {
      return this.parseMatchEnd(embed, message.id);
    }
    if (title.startsWith(':trophy:') && title.includes('Award')) {
      return this.parseCompetitionTrophy(embed, message.id);
    }
    if (title.startsWith(':loudspeaker:')) {
      return this.parseCompetitionNews(embed, message.id);
    }
    // Recognised, deliberately out of scope. "Match Event" is the shared
    // author name of every in-match event (MVP, casualty, touchdown, ...),
    // which are distinguished only by icon and value text — none of which
    // this feature needs, since the whole category is out of scope.
    // "Registration confirmed" is a coach registering for a competition: it
    // names no team, roster or match, so there is nothing to import from it.
    if (
      title.includes('Match scheduled') ||
      title.includes('Registration confirmed') ||
      authorName === 'Match Event'
    ) {
      return { status: 'ignored' };
    }
    if (authorName === TP_FEED_ADVANCEMENT_AUTHOR) {
      return this.parseNewSkillOrCharacteristic(embed, message.id);
    }
    // "Hired Journeyman" is a player created during a match by a special rule
    // and then kept; for our purposes it is an ordinary hire.
    if (authorName === 'Hired' || authorName === 'Hired Journeyman') {
      return this.parsePlayerRosterChange(embed, message.id, 'hired');
    }
    if (authorName === 'Fired') {
      return this.parsePlayerRosterChange(embed, message.id, 'fired');
    }
    if (authorName === 'Temporarily retired') {
      return this.parsePlayerRosterChange(
        embed,
        message.id,
        'temporarily-retired',
      );
    }
    this.logger.warn(
      `Unrecognized TP notification shape (message ${message.id}): ${this.describe(embed)}`,
    );
    return { status: 'unrecognized' };
  }

  private parseMatchStart(embed: Embed, messageId: string): TpFeedParseResult {
    const kind = 'match-start';
    const home = this.parseTeamField(embed.fields.at(0)?.name);
    if (!home) return this.parseFailure(kind, 'home team field', messageId);
    const away = this.parseTeamField(embed.fields.at(1)?.name);
    if (!away) return this.parseFailure(kind, 'away team field', messageId);
    const link = embed.url;
    if (!link) return this.parseFailure(kind, 'url', messageId);
    return { status: 'event', event: { kind, home, away, link } };
  }

  private parseMatchEnd(embed: Embed, messageId: string): TpFeedParseResult {
    const kind = 'match-end';
    const home = this.parseTeamField(embed.fields.at(0)?.name);
    if (!home) return this.parseFailure(kind, 'home team field', messageId);
    const away = this.parseTeamField(embed.fields.at(1)?.name);
    if (!away) return this.parseFailure(kind, 'away team field', messageId);
    const homeScore = this.parseScore(embed.fields.at(0)?.value);
    if (homeScore === null)
      return this.parseFailure(kind, 'home score', messageId);
    const awayScore = this.parseScore(embed.fields.at(1)?.value);
    if (awayScore === null)
      return this.parseFailure(kind, 'away score', messageId);
    const link = embed.url;
    if (!link) return this.parseFailure(kind, 'url', messageId);
    const description = embed.description ?? '';
    const shared = { kind, home, away, homeScore, awayScore, link } as const;
    if (DRAW_DESCRIPTION_PATTERN.test(description)) {
      return {
        status: 'event',
        event: { ...shared, outcome: 'draw', winnerName: null },
      };
    }
    const winnerName =
      WINNER_DESCRIPTION_PATTERN.exec(description)?.groups?.winner;
    if (!winnerName) return this.parseFailure(kind, 'description', messageId);
    return {
      status: 'event',
      event: { ...shared, outcome: 'win', winnerName },
    };
  }

  /**
   * `:trophy:  Award Overall Champion!`: only the link matters. The title's
   * trophy name, the author (the competition) and the placings are not
   * read, because the announcement triggers importing every award.
   */
  private parseCompetitionTrophy(
    embed: Embed,
    messageId: string,
  ): TpFeedParseResult {
    const kind = 'competition-trophy';
    const link = embed.url;
    if (!link) return this.parseFailure(kind, 'url', messageId);
    return { status: 'event', event: { kind, link } };
  }

  /**
   * `:loudspeaker:  <headline>`: only the link matters. The headline, the
   * author (the competition), the footer (the poster) and the text are not
   * read, because the post only triggers importing a new competition.
   */
  private parseCompetitionNews(
    embed: Embed,
    messageId: string,
  ): TpFeedParseResult {
    const kind = 'competition-news';
    const link = embed.url;
    if (!link) return this.parseFailure(kind, 'url', messageId);
    return { status: 'event', event: { kind, link } };
  }

  /**
   * Read by the shared advancement parser. The feed tolerates a value whose
   * wording it does not understand: it only needs the value's text to echo.
   */
  private parseNewSkillOrCharacteristic(
    embed: Embed,
    messageId: string,
  ): TpFeedParseResult {
    const kind = 'new-skill-or-characteristic';
    const result = this.advancementParser.parse(embed);
    if (!result.ok) {
      return this.parseFailure(kind, result.failedField, messageId);
    }
    const { playerNumber, playerName, position, teamName } = result.advancement;
    return {
      status: 'event',
      event: {
        kind,
        playerNumber,
        playerName,
        position,
        teamName,
        description: result.advancement.valueText,
        link: result.advancement.rosterLink,
      },
    };
  }

  private parsePlayerRosterChange(
    embed: Embed,
    messageId: string,
    kind: 'hired' | 'fired' | 'temporarily-retired',
  ): TpFeedParseResult {
    const player = this.advancementParser.parsePlayerLine(
      embed.fields.at(0)?.name,
    );
    if (!player) return this.parseFailure(kind, 'player field', messageId);
    const teamName = embed.footer?.text;
    if (!teamName) return this.parseFailure(kind, 'footer.text', messageId);
    const link = embed.author?.url;
    if (!link) return this.parseFailure(kind, 'author.url', messageId);
    return { status: 'event', event: { kind, ...player, teamName, link } };
  }

  /**
   * `"**EVERVAIN EGRETS**\n`1290` High Elf\n:flag_se: Patrick M"` — three
   * lines: the bolded team name, the backticked roster value followed by the
   * race, and a flag shortcode followed by the coach.
   */
  private parseTeamField(name: string | undefined): TeamInfo | null {
    const lines = name?.split('\n');
    if (!lines || lines.length < 3) return null;
    const teamName = lines[0].replaceAll('**', '').trim();
    const race = lines[1].replace(/`[^`]*`/u, '').trim();
    const coach = lines[2].replace(/^:[^:\s]+:/u, '').trim();
    if (!teamName || !race || !coach) return null;
    return { name: teamName, race, coach };
  }

  /** `` "`      0      `" `` → 0; anything non-numeric → null. */
  private parseScore(value: string | undefined): number | null {
    const digits = value?.replaceAll('`', '').trim();
    if (!digits || !/^\d+$/u.test(digits)) return null;
    return Number(digits);
  }

  private parseFailure(
    kind: TpFeedEvent['kind'],
    field: string,
    messageId: string,
  ): TpFeedParseResult {
    this.logger.warn(
      `Failed to parse TP ${kind} notification (message ${messageId}): ${field} did not match the expected shape`,
    );
    return { status: 'unrecognized' };
  }

  /** A short excerpt of an embed, enough to diagnose an unexpected shape. */
  private describe(embed: Embed): string {
    return [
      `title=${embed.title ?? '(none)'}`,
      `author.name=${embed.author?.name ?? '(none)'}`,
      `description=${embed.description ?? '(none)'}`,
    ].join(' ');
  }
}

import { Injectable, Logger } from '@nestjs/common';

import { TpFeedAdvancementParserService } from './tp-feed-advancement-parser.service';
import { TpFeedClassifierService } from './tp-feed-classifier.service';
import type { TpFeedEmbedLike } from './tp-feed-embed';
import type { TeamInfo, TpFeedEvent, TpFeedParseResult } from './tp-feed-event';
import type { TpFeedMessageInput } from './tp-feed-message-input';

/**
 * "Winner Calavera Selvática FC in 3 hours and 30 minutes." A greedy winner
 * capture, not lazy: a lazy `.+?` would stop at the first " in " and truncate
 * a team name that itself contains " in " (e.g. "Pain in Spain"). Greedy
 * backtracking instead matches as much as possible for `winner`, then gives
 * back only what the trailing `\s+in\s+.+$` needs — so it always lands on the
 * *last* " in ", where the real duration separator actually is.
 */
const WINNER_DESCRIPTION_PATTERN = /^Winner\s+(?<winner>.+)\s+in\s+.+$/v;

/** "Draw in 2 hours and 46 minutes." */
const DRAW_DESCRIPTION_PATTERN = /^Draw\s+in\s+.+$/v;

/**
 * Turns one TP (tourplay.net) webhook notification into a typed event.
 *
 * Deliberately total and non-throwing: every unparseable input still yields a
 * result. `TpFeedClassifierService` decides the kind; three kinds of
 * non-event are distinguished on purpose.
 *
 * - `not-a-notification`: the message is not a TP notification at all (an
 *   ordinary human post in the channel, or a webhook message with no embed).
 * - `ignored`: it is a TP notification of a kind this feature recognises and
 *   deliberately ignores (registration confirmed, in-match events). Warning
 *   about those would drown the log.
 * - `unrecognized`: the message *looks* like a TP notification but matches no
 *   known kind, or matches one and then fails to parse. TP can change its
 *   message format without notice, so these are warned about here.
 *
 * Logging the warning is its only side effect, which keeps it pure.
 */
@Injectable()
export class TpFeedParserService {
  private readonly logger = new Logger(TpFeedParserService.name);

  constructor(
    private readonly advancementParser: TpFeedAdvancementParserService,
    private readonly classifier: TpFeedClassifierService,
  ) {}

  parse(message: TpFeedMessageInput): TpFeedParseResult {
    const classification = this.classifier.classify(message);
    const embed = message.embed;
    // The classifier already reports a message without an embed as not a
    // notification; the `embed` check narrows its type for the parsing below.
    if (classification === 'not-a-notification' || !embed) {
      return { status: 'not-a-notification' };
    }
    switch (classification) {
      case 'ignored':
        return { status: 'ignored' };
      case 'unrecognized':
        this.logger.warn(
          `Unrecognized TP notification shape (message ${message.id}): ${this.describe(embed)}`,
        );
        return { status: 'unrecognized' };
      case 'match-start':
      case 'match-scheduled':
        return this.parseUnplayedMatch(embed, message.id, classification);
      case 'match-end':
        return this.parseMatchEnd(embed, message.id);
      case 'competition-trophy':
        return this.parseCompetitionTrophy(embed, message.id);
      case 'competition-news':
        return this.parseCompetitionNews(embed, message.id);
      case 'new-skill-or-characteristic':
        return this.parseNewSkillOrCharacteristic(embed, message.id);
      case 'hired':
      case 'fired':
      case 'temporarily-retired':
        return this.parsePlayerRosterChange(embed, message.id, classification);
    }
  }

  /** A match with no score yet: one starting, or one only scheduled. */
  private parseUnplayedMatch(
    embed: TpFeedEmbedLike,
    messageId: string,
    kind: 'match-start' | 'match-scheduled',
  ): TpFeedParseResult {
    const home = this.parseTeamField(embed.fields?.at(0)?.name);
    if (!home) return this.parseFailure(kind, 'home team field', messageId);
    const away = this.parseTeamField(embed.fields?.at(1)?.name);
    if (!away) return this.parseFailure(kind, 'away team field', messageId);
    const link = embed.url;
    if (!link) return this.parseFailure(kind, 'url', messageId);
    if (kind === 'match-start') {
      return { status: 'event', event: { kind, home, away, link } };
    }
    const scheduledText = embed.description;
    return {
      status: 'event',
      event: {
        kind,
        home,
        away,
        ...(scheduledText ? { scheduledText } : {}),
        link,
      },
    };
  }

  private parseMatchEnd(
    embed: TpFeedEmbedLike,
    messageId: string,
  ): TpFeedParseResult {
    const kind = 'match-end';
    const home = this.parseTeamField(embed.fields?.at(0)?.name);
    if (!home) return this.parseFailure(kind, 'home team field', messageId);
    const away = this.parseTeamField(embed.fields?.at(1)?.name);
    if (!away) return this.parseFailure(kind, 'away team field', messageId);
    const homeScore = this.parseScore(embed.fields?.at(0)?.value);
    if (homeScore === undefined)
      return this.parseFailure(kind, 'home score', messageId);
    const awayScore = this.parseScore(embed.fields?.at(1)?.value);
    if (awayScore === undefined)
      return this.parseFailure(kind, 'away score', messageId);
    const link = embed.url;
    if (!link) return this.parseFailure(kind, 'url', messageId);
    const description = embed.description ?? '';
    const shared = { kind, home, away, homeScore, awayScore, link } as const;
    if (DRAW_DESCRIPTION_PATTERN.test(description)) {
      return {
        status: 'event',
        event: { ...shared, outcome: 'draw', winnerName: undefined },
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
    embed: TpFeedEmbedLike,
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
    embed: TpFeedEmbedLike,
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
    embed: TpFeedEmbedLike,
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
    embed: TpFeedEmbedLike,
    messageId: string,
    kind: 'hired' | 'fired' | 'temporarily-retired',
  ): TpFeedParseResult {
    const player = this.advancementParser.parsePlayerLine(
      embed.fields?.at(0)?.name,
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
  private parseTeamField(name: string | undefined): TeamInfo | undefined {
    const [nameLine, raceLine, coachLine] = name?.split('\n') ?? [];
    if (
      nameLine === undefined ||
      raceLine === undefined ||
      coachLine === undefined
    ) {
      return undefined;
    }
    const teamName = nameLine.replaceAll('**', '').trim();
    const race = raceLine.replace(/`[^`]*`/v, '').trim();
    const coach = coachLine.replace(/^:[^:\s]+:/v, '').trim();
    if (!teamName || !race || !coach) return undefined;
    return { name: teamName, race, coach };
  }

  /** `` "`      0      `" `` → 0; anything non-numeric → undefined. */
  private parseScore(value: string | undefined): number | undefined {
    const digits = value?.replaceAll('`', '').trim();
    if (!digits || !/^\d+$/v.test(digits)) return undefined;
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
  private describe(embed: TpFeedEmbedLike): string {
    return [
      `title=${embed.title ?? '(none)'}`,
      `author.name=${embed.author?.name ?? '(none)'}`,
      `description=${embed.description ?? '(none)'}`,
    ].join(' ');
  }
}

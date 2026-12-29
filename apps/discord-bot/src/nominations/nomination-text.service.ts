import type { PlayerContextNames } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import { escapeMarkdown, time, TimestampStyles } from 'discord.js';

/** Discord's limit on the length of a post's title. */
const MAX_POST_TITLE_LENGTH = 100;
/** Discord's limit on the length of an embed's title. */
const MAX_EMBED_TITLE_LENGTH = 256;
/** Discord's limit on a select option's label and description. */
const MAX_OPTION_TEXT_LENGTH = 100;
/** The longest reason a nomination may have, whoever makes it. */
export const MAX_NOMINATION_REASON_LENGTH = 500;

/**
 * The wording that nomination posts, lists, labels and replies share.
 *
 * Pure formatting with no dependencies, so specs pass it real.
 */
@Injectable()
export class NominationTextService {
  /**
   * A reason on one line, every run of whitespace as one space, so it cannot
   * start headings or list lines of its own. Not safe to render as markdown;
   * see `markdownReason`.
   */
  reason(reason: string): string {
    return reason.replace(/\s+/gv, ' ').trim();
  }

  /** A reason within the limit people's own reasons have. */
  cutReason(reason: string): string {
    return this.cut(reason, MAX_NOMINATION_REASON_LENGTH);
  }

  /**
   * A reason for text that renders markdown, shown as it was written. A marker
   * it starts with is escaped too, so a reason that begins a line or list item
   * makes no heading, subtext, quote or list (`escapeMarkdown` leaves those).
   */
  markdownReason(reason: string): string {
    return this.literalMarkdown(this.reason(reason))
      .replace(/^(?=(?:#{1,3}|-#|>|>>>|[+\-]) )/v, '\\')
      .replace(/^(\d+)\. /v, '$1\\. ');
  }

  /**
   * Text for where markdown renders, shown as it was written. Every `[` is
   * escaped, so none of it becomes a link disguised by other text
   * (`escapeMarkdown`'s own `maskedLink` misses all but the first of several).
   * At most twice as long as the text.
   */
  literalMarkdown(text: string): string {
    return escapeMarkdown(text).replaceAll('[', '\\[');
  }

  /** A match by its name and the UTC date it was played. */
  match(name: string, playedAt: Date): string {
    return `${name} (${playedAt.toISOString().slice(0, 10)})`;
  }

  /**
   * The title of a nomination that is a forum post. An over-long one is cut
   * to Discord's limit, never splitting a character.
   */
  postTitle(playerName: string, competitionName: string): string {
    return this.cut(
      `${playerName} (${competitionName})`,
      MAX_POST_TITLE_LENGTH,
    );
  }

  /** The title of an announcement that is a forum post, cut like `postTitle`. */
  announcementTitle(heading: string, competitionName: string): string {
    return this.cut(`${heading}: ${competitionName}`, MAX_POST_TITLE_LENGTH);
  }

  /** The title of a competition's list, within an embed title's limit. */
  listTitle(competitionName: string): string {
    return this.cut(
      `Nominations for ${competitionName}`,
      MAX_EMBED_TITLE_LENGTH,
    );
  }

  /** A moment as each reader sees it in their own time zone. */
  deadline(at: Date): string {
    return `${time(at, TimestampStyles.LongDateShortTime)} (${time(at, TimestampStyles.RelativeTime)})`;
  }

  /** A select menu's text, cut to Discord's limit. */
  optionText(text: string): string {
    return this.cut(text, MAX_OPTION_TEXT_LENGTH);
  }

  /** What tells players of the same name apart. */
  playerContext({ positionName, teamName }: PlayerContextNames): string {
    return `${positionName}, ${teamName}`;
  }

  private cut(text: string, maxLength: number): string {
    const characters = Array.from(text);
    return characters.length <= maxLength
      ? text
      : `${characters.slice(0, maxLength - 1).join('')}…`;
  }
}

import { Injectable } from '@nestjs/common';

/** Discord's limit on the length of a post's title. */
const MAX_POST_TITLE_LENGTH = 100;

/**
 * The wording that nomination posts, lists, labels and replies share.
 *
 * Pure formatting with no dependencies, so specs pass it real.
 */
@Injectable()
export class NominationTextService {
  /**
   * A reason on one line, every run of whitespace as one space, so it cannot
   * start headings or list lines of its own.
   */
  reason(reason: string): string {
    return reason.replace(/\s+/gv, ' ').trim();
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
    const title = Array.from(`${playerName} (${competitionName})`);
    return title.length <= MAX_POST_TITLE_LENGTH
      ? title.join('')
      : `${title.slice(0, MAX_POST_TITLE_LENGTH - 1).join('')}…`;
  }
}

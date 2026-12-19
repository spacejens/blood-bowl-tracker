import type { UnresolvedGameEventGiveUp } from '@blood-bowl-tracker/game-events';
import { Injectable } from '@nestjs/common';
import { time, TimestampStyles } from 'discord.js';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { NumberFormatterService } from '../../shared/number-formatter.service';

/**
 * The longest last error a row shows, in characters. Ten rows of about 170
 * characters of details plus this normally fit the 4096-character embed
 * description; when they do not (an error of emoji counts two UTF-16 units
 * per character), rows that do not fit whole are left out.
 */
export const MAX_GIVE_UP_ROW_ERROR_LENGTH = 200;

const ROW_SEPARATOR = '\n\n';

/** The rows that fit the description, whole, and the description they make. */
export interface GivenUpEventsSelection {
  /** The leading give-ups whose rows are in the description. */
  shown: UnresolvedGameEventGiveUp[];
  description: string;
}

/**
 * Turns open give-ups into the `/givenupevents` embed description, one
 * numbered two-line row per give-up, rows separated by a blank line:
 *
 *   1. `bounty-settlement` gave up on `player_killed` event 12 (tp-import, <t:UNIX:f>)
 *   Given up <t:UNIX:f> after 4 attempts: boom
 *
 * The number matches the row's Replay and Dismiss buttons. Timestamps are
 * Discord's own markdown, so each viewer sees them in their own time zone.
 *
 * Rows are taken in order and only whole rows are included: the selection
 * stops at the first row that would push the description past Discord's
 * limit, so a row is never cut and every row shown can get its buttons. The
 * first row is always included; if it alone is too long its error is
 * shortened further.
 *
 * Pure text assembly depending only on the pure `NumberFormatterService`, so specs for its consumers pass it
 * as a real provider (see CLAUDE.md, "A pure, dependency-free formatting
 * service is the other [exception]").
 */
@Injectable()
export class GivenUpEventsFormatterService {
  constructor(private readonly numbers: NumberFormatterService) {}

  select(giveUps: UnresolvedGameEventGiveUp[]): GivenUpEventsSelection {
    const shown: UnresolvedGameEventGiveUp[] = [];
    const rows: string[] = [];
    let length = 0;
    for (const [index, giveUp] of giveUps.entries()) {
      const separator = index === 0 ? 0 : ROW_SEPARATOR.length;
      let row = this.row(giveUp, index + 1, MAX_GIVE_UP_ROW_ERROR_LENGTH);
      if (index === 0) {
        row = this.fitted(giveUp, row);
      } else if (length + separator + row.length > MAX_DESCRIPTION_LENGTH) {
        break;
      }
      shown.push(giveUp);
      rows.push(row);
      length += separator + row.length;
    }
    return { shown, description: rows.join(ROW_SEPARATOR) };
  }

  /**
   * The first row, with its error shortened by as much as it overflows the
   * description (each removed character frees at least one UTF-16 unit, down
   * to a single character).
   */
  private fitted(giveUp: UnresolvedGameEventGiveUp, row: string): string {
    const overflow = row.length - MAX_DESCRIPTION_LENGTH;
    if (overflow <= 0) {
      return row;
    }
    const shownErrorLength = Math.min(
      MAX_GIVE_UP_ROW_ERROR_LENGTH,
      [...giveUp.lastError.replace(/\s+/g, ' ').trim()].length,
    );
    return this.row(giveUp, 1, Math.max(1, shownErrorLength - overflow));
  }

  private row(
    giveUp: UnresolvedGameEventGiveUp,
    number: number,
    maxErrorLength: number,
  ): string {
    const occurred = time(
      giveUp.eventOccurredAt,
      TimestampStyles.LongDateShortTime,
    );
    const givenUp = time(giveUp.givenUpAt, TimestampStyles.LongDateShortTime);
    return (
      `${number}. \`${giveUp.subscriber}\` gave up on \`${giveUp.eventType}\` event ${giveUp.eventId} (${giveUp.eventOrigin}, ${occurred})\n` +
      `Given up ${givenUp} after ${this.numbers.counted(giveUp.attempts, 'attempt')}: ${this.error(giveUp.lastError, maxErrorLength)}`
    );
  }

  /** The error on one line, shortened without splitting a character. */
  private error(lastError: string, maxLength: number): string {
    const characters = [...lastError.replace(/\s+/g, ' ').trim()];
    if (characters.length <= maxLength) {
      return characters.join('');
    }
    return `${characters.slice(0, maxLength - 1).join('')}…`;
  }
}

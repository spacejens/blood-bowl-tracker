import type { UnresolvedGameEventGiveUp } from '@blood-bowl-tracker/game-events';
import { Injectable } from '@nestjs/common';
import { time, TimestampStyles } from 'discord.js';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';

/**
 * The longest last error a row shows, in characters. Ten rows of about 170
 * characters of details plus this stay inside the 4096-character embed
 * description; the description-wide truncation below is the safety net.
 */
export const MAX_GIVE_UP_ROW_ERROR_LENGTH = 200;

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
 * Pure text assembly with no dependencies, so specs for its consumers pass it
 * as a real provider (see CLAUDE.md, "A pure, dependency-free formatting
 * service is the other [exception]").
 */
@Injectable()
export class GivenUpEventsFormatterService {
  describe(giveUps: UnresolvedGameEventGiveUp[]): string {
    return this.enforceDescriptionLimit(
      giveUps.map((giveUp, index) => this.row(giveUp, index + 1)).join('\n\n'),
    );
  }

  private row(giveUp: UnresolvedGameEventGiveUp, number: number): string {
    const occurred = time(
      giveUp.eventOccurredAt,
      TimestampStyles.LongDateShortTime,
    );
    const givenUp = time(giveUp.givenUpAt, TimestampStyles.LongDateShortTime);
    return (
      `${number}. \`${giveUp.subscriber}\` gave up on \`${giveUp.eventType}\` event ${giveUp.eventId} (${giveUp.eventOrigin}, ${occurred})\n` +
      `Given up ${givenUp} after ${giveUp.attempts} attempts: ${this.error(giveUp.lastError)}`
    );
  }

  /** The error on one line, shortened without splitting a character. */
  private error(lastError: string): string {
    const characters = [...lastError.replace(/\s+/g, ' ').trim()];
    if (characters.length <= MAX_GIVE_UP_ROW_ERROR_LENGTH) {
      return characters.join('');
    }
    return `${characters.slice(0, MAX_GIVE_UP_ROW_ERROR_LENGTH - 1).join('')}…`;
  }

  /**
   * Absolute safety net for Discord's embed description limit, the same
   * truncation `DebugInteractionsCommandService.enforceDescriptionLimit`
   * uses: subscriber names and errors are bounded, but not by this limit.
   */
  private enforceDescriptionLimit(description: string): string {
    if (description.length <= MAX_DESCRIPTION_LENGTH) {
      return description;
    }
    return `${description.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…`;
  }
}

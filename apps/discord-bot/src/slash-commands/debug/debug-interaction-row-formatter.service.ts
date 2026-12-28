import type { InteractionEventRow } from '@blood-bowl-tracker/discord-bot-usage';
import { Injectable } from '@nestjs/common';
import { time, TimestampStyles } from 'discord.js';

/** Shown for a parameter the bot recorded with a null value. */
const EMPTY_PARAMETER_VALUE = '<empty>';

/** How much of one parameter value is shown, so long ones leave room for rows. */
const MAX_PARAMETER_VALUE_LENGTH = 100;

/**
 * Turns recorded interactions into the `/debuginteractions` embed
 * description: one line per interaction, newest first (the order the query
 * returns them in), as
 *
 *   1. <t:UNIX:f> — coach42 in Test League #general — /insights (race: Orc, era: Classic) — ✅
 *   2. <t:UNIX:f> — zog in a DM — button coach:42 — ❌ PLAYER_NOT_FOUND
 *
 * The timestamp is Discord's own `<t:...:f>` markdown, so each viewer sees it
 * in their own locale and timezone and nothing has to be formatted
 * server-side.
 *
 * Pure text assembly with no dependencies, so specs for its consumers pass it
 * as a real provider (see CLAUDE.md, "A pure, dependency-free formatting
 * service is the other [exception]").
 */
@Injectable()
export class DebugInteractionRowFormatterService {
  /**
   * One numbered line per interaction. The number is what the retrigger
   * buttons under the embed are labelled with, so row 3's line and button 3
   * always refer to the same interaction.
   */
  describe(rows: InteractionEventRow[]): string {
    return rows
      .map((row, index) => `${index + 1}. ${this.line(row)}`)
      .join('\n');
  }

  private line(row: InteractionEventRow): string {
    const triggered = [this.trigger(row), this.parameters(row)]
      .filter((segment) => segment !== '')
      .join(' ');
    return `${this.timestamp(row.occurredAt)} — ${row.username} in ${this.location(row)} — ${triggered} — ${this.outcome(row)}`;
  }

  /** `guildName #channelName`, or `a DM #channelName` when there is no guild. */
  private location(row: InteractionEventRow): string {
    const place = row.guildName ?? 'a DM';
    return row.channelName === null ? place : `${place} #${row.channelName}`;
  }

  private timestamp(occurredAt: Date): string {
    return time(occurredAt, TimestampStyles.LongDateShortTime);
  }

  private trigger(row: InteractionEventRow): string {
    return row.kind === 'command' ? `/${row.name}` : `${row.kind} ${row.name}`;
  }

  /** Empty string, not `()`, when nothing was recorded. */
  private parameters(row: InteractionEventRow): string {
    if (row.parameters.length === 0) {
      return '';
    }
    const pairs = row.parameters.map(
      (parameter) => `${parameter.key}: ${this.value(parameter.value)}`,
    );
    return `(${pairs.join(', ')})`;
  }

  /** Cut by whole characters, so a surrogate pair is never split. */
  private value(value: string | null): string {
    if (value === null) {
      return EMPTY_PARAMETER_VALUE;
    }
    const characters = Array.from(value);
    return characters.length <= MAX_PARAMETER_VALUE_LENGTH
      ? value
      : `${characters.slice(0, MAX_PARAMETER_VALUE_LENGTH - 1).join('')}…`;
  }

  /** A failure is not guaranteed to carry a message, so the cross stands alone then. */
  private outcome(row: InteractionEventRow): string {
    if (row.outcome === 'success') {
      return '✅';
    }
    return row.errorMessage === null ? '❌' : `❌ ${row.errorMessage}`;
  }
}

import { Injectable } from '@nestjs/common';

import { NumberFormatterService } from '../shared/number-formatter.service';
import { BountyPayerService } from './bounty-payer.service';

/** The parts of a bounty that its message lines show. */
export interface BountyLine {
  amount: number;
  reason: string;
  /** Null when nobody knows who put the bounty up. */
  payingTeamName: string | null;
}

/**
 * The most text a bounty message's text displays hold together: below
 * Discord's 4000-character limit for a Components V2 message, with headroom.
 */
export const MAX_BOUNTY_TEXT_LENGTH = 3500;

/** The length reasons are cut to when nothing longer fits. */
const SHORTEST_REASON_LENGTH = 125;

/** The lengths reasons are cut to, in turn, until every bounty line fits. */
const REASON_LENGTHS = [1000, 500, 250, SHORTEST_REASON_LENGTH];

/**
 * The bounty lines and total that bounty messages share.
 *
 * Each reason is put on one line, its whitespace collapsed, so it cannot
 * start list lines of its own; names and reasons are otherwise shown as
 * written, markdown included. Reasons are shortened to keep the text within
 * its budget, never splitting a character; when even short reasons do not
 * fit, the last bounties collapse into one "…and N more." line, while the
 * total still counts them all.
 *
 * The gp amounts and the total are bold on purpose: these lines appear only
 * in the bounties-channel posts, which are styled as wanted posters. Every
 * other place showing a bounty amount (deepdive line, command replies,
 * autocomplete labels, toplists) shows it plain.
 *
 * Pure formatting whose collaborators are pure services, so specs pass
 * them real.
 */
@Injectable()
export class BountyLinesService {
  constructor(
    private readonly numbers: NumberFormatterService,
    private readonly payer: BountyPayerService,
  ) {}

  total(
    bounties: readonly BountyLine[],
    overflowNote: string | undefined,
  ): string {
    const sum = bounties.reduce((acc, bounty) => acc + bounty.amount, 0);
    const line = `**Total: ${this.numbers.gp(sum)}** from ${this.numbers.counted(bounties.length, 'bounty', 'bounties')}`;
    return overflowNote === undefined ? line : `${line}\n${overflowNote}`;
  }

  /** The bounty lines, fitted into `budget` characters. */
  list(bounties: readonly BountyLine[], budget: number): string {
    for (const reasonLength of REASON_LENGTHS) {
      const text = this.lines(bounties, reasonLength).join('\n');
      if (text.length <= budget) {
        return text;
      }
    }
    const lines = this.lines(bounties, SHORTEST_REASON_LENGTH);
    let kept = lines.length - 1;
    while (kept > 0 && this.collapsed(lines, kept).length > budget) {
      kept -= 1;
    }
    return this.collapsed(lines, kept);
  }

  private lines(
    bounties: readonly BountyLine[],
    reasonLength: number,
  ): string[] {
    return bounties.map(
      (bounty) =>
        `- **${this.numbers.gp(bounty.amount)}** from ${this.payer.name(bounty.payingTeamName)}: ${this.shorten(this.oneLine(bounty.reason), reasonLength)}`,
    );
  }

  /** The first `kept` lines, then one line counting the rest. */
  private collapsed(lines: string[], kept: number): string {
    return [
      ...lines.slice(0, kept),
      `…and ${this.numbers.count(lines.length - kept)} more.`,
    ].join('\n');
  }

  /** `text` with every run of whitespace, newlines included, as one space. */
  private oneLine(text: string): string {
    return text.replace(/\s+/gv, ' ').trim();
  }

  /**
   * `text` cut to `maxLength` UTF-16 units, ellipsis included, never
   * splitting a surrogate pair: a cut that would keep only a pair's first
   * half drops that half too.
   */
  private shorten(text: string, maxLength: number): string {
    if (text.length <= maxLength) {
      return text;
    }
    let end = maxLength - 1;
    const last = text.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      end -= 1;
    }
    return `${text.slice(0, end)}…`;
  }
}

import { Injectable } from '@nestjs/common';

import { NumberFormatterService } from '../shared/number-formatter.service';

/**
 * Fits a list of error lines, rendered one per line, into a character
 * budget: the reply or message that shows them has a hard Discord length
 * cap, and error lists are uncapped. Keeps the leading whole lines that fit
 * and says how many were left out, so a reader knows the list is incomplete
 * and by how much, instead of the text simply stopping mid-line.
 *
 * At least one error is always shown. When no whole line plus the note fits,
 * the first line is cut short with `…` so the note still follows it; only
 * when the budget has no room for both a stub of the first line and the note
 * (or there is a single line, so nothing is hidden) is the first line alone
 * cut to the budget and the note left off.
 *
 * Shared by `/importtp`'s reply and the TP feed's failure post. Pure,
 * depending only on the pure `NumberFormatterService`, so specs of its
 * consumers may pass both real.
 */
@Injectable()
export class ErrorListFitService {
  constructor(private readonly numbers: NumberFormatterService) {}

  fit(lines: string[], budget: number): string[] {
    const first = lines.at(0);
    if (first === undefined || this.joinedLength(lines) <= budget) {
      return lines;
    }
    const kept = this.keptWithNote(lines, budget);
    if (kept > 0) {
      return [...lines.slice(0, kept), this.omittedNote(lines.length - kept)];
    }
    if (lines.length > 1) {
      const note = this.omittedNote(lines.length - 1);
      // Room for the first line's stub and its `…`, once the note and the
      // newline joining it are accounted for.
      const stubLength = budget - note.length - 2;
      if (stubLength >= 1) {
        return [`${first.slice(0, stubLength)}…`, note];
      }
    }
    return [
      first.length <= budget
        ? first
        : `${first.slice(0, Math.max(budget - 1, 0))}…`,
    ];
  }

  /** The length of `lines` joined by '\n'. */
  private joinedLength(lines: string[]): number {
    return lines.reduce((sum, line) => sum + line.length, lines.length - 1);
  }

  /**
   * How many leading lines fit in `budget` together with the note counting
   * the rest; 0 when not even one does. The last line is never counted: the
   * caller has already found that all of them together do not fit.
   */
  private keptWithNote(lines: string[], budget: number): number {
    let kept = 0;
    let length = 0;
    for (const [index, line] of lines.slice(0, -1).entries()) {
      // Each line is followed by a newline, joining it to the next or the note.
      length += line.length + 1;
      if (length > budget) {
        break;
      }
      const note = this.omittedNote(lines.length - index - 1);
      if (length + note.length <= budget) {
        kept = index + 1;
      }
    }
    return kept;
  }

  private omittedNote(omitted: number): string {
    return `…and ${this.numbers.counted(omitted, 'more error', 'more errors')} not shown.`;
  }
}

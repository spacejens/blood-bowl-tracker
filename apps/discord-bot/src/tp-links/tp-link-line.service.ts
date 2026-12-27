import { Injectable } from '@nestjs/common';

/**
 * One era's links on the team deepdive's `Show in TP:` line: its TP roster
 * pages, in the order to show them.
 */
export interface TpEraLink {
  label: string;
  urls: readonly string[];
}

const LINK_TEXT = 'Show in TP';
const SEPARATOR = ' · ';
const ALPHABET_LENGTH = 26;
const LETTER_A_CODE = 'A'.charCodeAt(0);

/**
 * The text of a "Show in TP" link and where it goes: always last, and only
 * when it fits, so it is the first thing left out when space runs out. A
 * line of several links is kept or left out whole. A team era with several
 * TP rosters gets one link per roster; nothing stored says which roster is
 * which, so they are told apart by letters (A, B, ..., Z, AA, AB, ...) in
 * the order given. Pure and dependency-free.
 */
@Injectable()
export class TpLinkLineService {
  /**
   * `[Show in TP](url)` for one roster page, or
   * `Show in TP: [Roster A](u1) · [Roster B](u2)` for several.
   */
  single(urls: readonly string[] | undefined): string | undefined {
    const first = urls?.at(0);
    if (urls === undefined || first === undefined) {
      return undefined;
    }
    if (urls.length === 1) {
      return `[${LINK_TEXT}](${first})`;
    }
    return this.line(
      urls.map((url, index) => `[Roster ${this.letters(index)}](${url})`),
    );
  }

  /**
   * One link per era, labelled with the era name; an era with several
   * roster pages gets one link per page, `Era (A)`, `Era (B)`, ....
   */
  perEra(links: readonly TpEraLink[]): string | undefined {
    const parts = links.flatMap(({ label, urls }) => {
      const text = this.escapeLabel(label);
      return urls.length === 1
        ? urls.map((url) => `[${text}](${url})`)
        : urls.map(
            (url, index) => `[${text} (${this.letters(index)})](${url})`,
          );
    });
    return parts.length === 0 ? undefined : this.line(parts);
  }

  /** `text` with `line` on a new line after it, if that stays within `maxLength`. */
  appendIfFits(
    text: string,
    line: string | undefined,
    maxLength: number,
  ): string {
    return line !== undefined && text.length + 1 + line.length <= maxLength
      ? `${text}\n${line}`
      : text;
  }

  /**
   * `text` with `line` as a paragraph of its own after it (a blank line
   * between), if that stays within `maxLength`.
   */
  appendParagraphIfFits(
    text: string,
    line: string | undefined,
    maxLength: number,
  ): string {
    return line !== undefined && text.length + 2 + line.length <= maxLength
      ? `${text}\n\n${line}`
      : text;
  }

  private escapeLabel(label: string): string {
    return label.replaceAll('[', '\\[').replaceAll(']', '\\]');
  }

  private line(parts: readonly string[]): string {
    return `${LINK_TEXT}: ${parts.join(SEPARATOR)}`;
  }

  /** The spreadsheet-column letters of a 0-based index: A … Z, AA, AB, …. */
  private letters(index: number): string {
    let letters = '';
    let rest = index + 1;
    while (rest > 0) {
      const digit = (rest - 1) % ALPHABET_LENGTH;
      letters = String.fromCharCode(LETTER_A_CODE + digit) + letters;
      rest = Math.floor((rest - 1) / ALPHABET_LENGTH);
    }
    return letters;
  }
}

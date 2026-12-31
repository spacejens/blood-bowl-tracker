import { Injectable } from '@nestjs/common';

/**
 * One era's links on the team deepdive's `Show in TP:` line: its TP roster
 * pages, in the order to show them.
 */
export interface TpEraLink {
  label: string;
  urls: readonly string[];
}

/** What a post links to in TP: a team era's roster pages and a match page. */
export interface TpRosterAndMatchUrls {
  /** In the order to show them; empty for no roster link. */
  rosterUrls: readonly string[];
  matchUrl: string | undefined;
}

const LINK_TEXT = 'Show in TP';
const IN_TP = ' in TP';
/** Between links on one line, and between a line's text and its link. */
export const TP_LINK_SEPARATOR = ' · ';
const ALPHABET_LENGTH = 26;
const LETTER_A_CODE = 'A'.charCodeAt(0);

/**
 * The text of links to TP. A "Show in TP" line always goes last, and only
 * when it fits, so it is the first thing left out when space runs out. A
 * line of several links is kept or left out whole. Links within other text
 * name TP themselves instead (`Roster in TP`). A team era with several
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
    return this.line(this.rosterParts(urls));
  }

  /**
   * `Show in TP: [Roster](u1) · [Match](u2)`, with only the links there are.
   * Labelled also when there is one, so a reader knows what it opens.
   */
  rosterAndMatch({
    rosterUrls,
    matchUrl,
  }: TpRosterAndMatchUrls): string | undefined {
    const parts = [
      ...this.rosterParts(rosterUrls),
      ...(matchUrl === undefined ? [] : [`[Match](${matchUrl})`]),
    ];
    return parts.length === 0 ? undefined : this.line(parts);
  }

  /**
   * `[Roster in TP](u)`, or `[Roster A in TP](u1) · [Roster B in TP](u2)` for
   * several, to end a line of other text.
   */
  rosterInTp(urls: readonly string[]): string | undefined {
    return urls.length === 0
      ? undefined
      : this.rosterParts(urls, IN_TP).join(TP_LINK_SEPARATOR);
  }

  /** `[Match in TP](u)`, to end a line of other text. */
  matchInTp(url: string | undefined): string | undefined {
    return url === undefined ? undefined : `[Match${IN_TP}](${url})`;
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

  /** One link per roster page, lettered when there are several. */
  private rosterParts(urls: readonly string[], suffix = ''): string[] {
    return urls.length === 1
      ? urls.map((url) => `[Roster${suffix}](${url})`)
      : urls.map(
          (url, index) => `[Roster ${this.letters(index)}${suffix}](${url})`,
        );
  }

  private line(parts: readonly string[]): string {
    return `${LINK_TEXT}: ${parts.join(TP_LINK_SEPARATOR)}`;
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

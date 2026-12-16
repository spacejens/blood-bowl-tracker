import { Injectable } from '@nestjs/common';

/** One era's link on the team deepdive's `Show in TP:` line. */
export interface TpEraLink {
  label: string;
  url: string;
}

const LINK_TEXT = 'Show in TP';

/**
 * The text of a "Show in TP" link and where it goes: always last, and only
 * when it fits, so it is the first thing left out when space runs out.
 * Pure and dependency-free.
 */
@Injectable()
export class TpLinkLineService {
  single(url: string | undefined): string | undefined {
    return url === undefined ? undefined : `[${LINK_TEXT}](${url})`;
  }

  perEra(links: readonly TpEraLink[]): string | undefined {
    if (links.length === 0) {
      return undefined;
    }
    const parts = links.map(
      ({ label, url }) => `[${this.escapeLabel(label)}](${url})`,
    );
    return `${LINK_TEXT}: ${parts.join(' · ')}`;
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
}

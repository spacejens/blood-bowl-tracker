import { Injectable } from '@nestjs/common';

/** Discord rejects a longer select-menu option label or description. */
export const MAX_OPTION_TEXT_LENGTH = 100;

/**
 * Discord rejects a button or select-menu option with an empty label, which
 * fails the whole interaction. Some imported entities genuinely have no name,
 * so blank labels fall back to a zero-width space: valid for Discord (unlike
 * a non-breaking space, which Discord's API rejects as blank too — verified
 * against the live API), and visually blank, matching the fact that there is
 * no name to show.
 */
const BLANK_LABEL = '\u200b';

/**
 * Makes text acceptable to Discord as a component's label or description, for
 * everything that builds components listing entities, so they look alike.
 *
 * Pure and dependency-free, so specs pass it real.
 */
@Injectable()
export class ComponentTextService {
  /** Trims a label, substituting `BLANK_LABEL` when nothing is left. */
  resolveLabel(label: string): string {
    const trimmed = label.trim();
    return trimmed === '' ? BLANK_LABEL : trimmed;
  }

  /**
   * `text` cut to `maxLength` UTF-16 units, ellipsis included, never
   * splitting a surrogate pair: a cut that would keep only a pair's first
   * half drops that half too.
   */
  fitText(text: string, maxLength: number): string {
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

import { Injectable } from '@nestjs/common';

/** An opposing team as the toplist text names it: the name and its race/coach suffix. */
export interface NamedOpponent {
  teamName: string;
  suffix: string;
}

/**
 * Writes the opposing teams of a match as running text: one opponent as
 * `A`, two as `A and B`, more as `A, B, and C`, each followed by its suffix.
 */
@Injectable()
export class OpponentListFormatterService {
  format(opponents: NamedOpponent[]): string {
    const names = opponents.map(
      (opponent) => `${opponent.teamName}${opponent.suffix}`,
    );
    const last = names.at(-1);
    if (last === undefined || names.length <= 2) {
      return names.join(' and ');
    }
    return `${names.slice(0, -1).join(', ')}, and ${last}`;
  }
}

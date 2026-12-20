import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

/**
 * A match category rendered for a human reader: 'season_final' ->
 * 'Season Final'. Derived from the enum value rather than a hand-written
 * table, so a new category never silently renders as its raw slug.
 */
@Injectable()
export class MatchCategoryLabelService {
  label(category: MatchCategory): string {
    const parts = (category as string)
      .split('_')
      .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1));
    return parts.join(' ');
  }

  /**
   * The label of a knock-out stage, or undefined for a `normal` match. A
   * match row labelling the overwhelming majority of matches "Normal" would
   * be noise rather than information, so only the notable stages get one.
   */
  notableLabel(category: MatchCategory): string | undefined {
    return category === 'normal' ? undefined : this.label(category);
  }

  /**
   * The comma-separated match details of a toplist row: the date, the
   * category when it is a knock-out stage (see `notableLabel`), and the
   * competition.
   */
  matchDetails(match: {
    date: string;
    category: MatchCategory;
    competition: string;
  }): string {
    return [match.date, this.notableLabel(match.category), match.competition]
      .filter((part): part is string => part !== undefined)
      .join(', ');
  }
}

import type {
  CompetitionType,
  MatchCategory,
} from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

/** One match of a competition: its stage, and whether it has been played. */
export interface CompetitionMatchState {
  category: MatchCategory;
  played: boolean;
}

/**
 * Decides whether every match that settles a competition has been played. A
 * cup is settled by its final. A season is settled by its final and bronze
 * match, or by the final alone when it has neither a semifinal nor a bronze
 * match: a playoff with two places. Planned matches count as existing, so a
 * season waits for a bronze match still to be played.
 */
@Injectable()
export class DecidingMatchesService {
  allPlayed(
    type: CompetitionType,
    matches: readonly CompetitionMatchState[],
  ): boolean {
    const isPlayed = (category: MatchCategory): boolean =>
      matches.some((match) => match.category === category && match.played);
    if (type === 'cup') {
      return isPlayed('cup_final');
    }
    const finalOnly = !matches.some(
      ({ category }) =>
        category === 'season_semi_final' || category === 'season_bronze',
    );
    return isPlayed('season_final') && (finalOnly || isPlayed('season_bronze'));
  }
}

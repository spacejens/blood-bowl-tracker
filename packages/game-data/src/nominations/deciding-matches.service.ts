import type {
  CompetitionType,
  MatchCategory,
} from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

/** What decides which matches settle a competition. */
export interface DecidableCompetition {
  type: CompetitionType;
  /** How many teams go on to the playoffs; null when unknown. */
  playoffPlaces: number | null;
}

/** The number of playoff places that leaves no bronze match to play. */
const FINAL_ONLY_PLACES = 2;

/**
 * Decides whether every match that settles a competition has been played. A
 * cup is settled by its final. A season is settled by its final and bronze
 * match, or by the final alone when its playoffs have only two places. A
 * season with an unknown number of places waits for the bronze match, so that
 * a match missing from the database never settles it too early.
 */
@Injectable()
export class DecidingMatchesService {
  /** `playedCategories` holds the category of every played match. */
  allPlayed(
    { type, playoffPlaces }: DecidableCompetition,
    playedCategories: ReadonlySet<MatchCategory>,
  ): boolean {
    if (type === 'cup') {
      return playedCategories.has('cup_final');
    }
    return (
      playedCategories.has('season_final') &&
      (playoffPlaces === FINAL_ONLY_PLACES ||
        playedCategories.has('season_bronze'))
    );
  }
}

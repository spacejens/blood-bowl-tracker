import { Injectable } from '@nestjs/common';

/**
 * What one playoff stage is: `finalAndBronze` holds both last matches,
 * `finalOnly` is the single match of a playoff with no semifinals.
 */
export type TpPlayoffStage =
  'qualifier' | 'semiFinal' | 'finalAndBronze' | 'finalOnly';

/** The stages of a season's playoff, in order, by its number of places. */
const STAGES_BY_PLACES: ReadonlyMap<number, readonly TpPlayoffStage[]> =
  new Map<number, readonly TpPlayoffStage[]>([
    [6, ['qualifier', 'semiFinal', 'finalAndBronze']],
    [4, ['semiFinal', 'finalAndBronze']],
    [2, ['finalOnly']],
  ]);

/**
 * Which stages, and how many matches, a TP season's playoff has. The server
 * classifies a match from the stages; the bulk import tells from the match
 * count whether a downloaded bracket is whole. A number of places with no
 * known shape gives undefined, for the caller to handle.
 *
 * Pure, with no I/O and no dependencies.
 */
@Injectable()
export class TpPlayoffShapeService {
  stages(places: number): readonly TpPlayoffStage[] | undefined {
    return STAGES_BY_PLACES.get(places);
  }

  /** The numbers of playoff places that have a known shape, ascending. */
  knownPlaces(): readonly number[] {
    return STAGES_BY_PLACES.keys()
      .toArray()
      .sort((a, b) => a - b);
  }

  /** How many matches the stage has once all of them are drawn up. */
  matchesInStage(stage: TpPlayoffStage): number {
    return stage === 'finalOnly' ? 1 : 2;
  }

  /** How many matches the whole bracket has. */
  matchCount(places: number): number | undefined {
    return this.stages(places)?.reduce(
      (count, stage) => count + this.matchesInStage(stage),
      0,
    );
  }
}

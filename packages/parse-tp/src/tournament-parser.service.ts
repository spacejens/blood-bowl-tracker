import { Injectable } from '@nestjs/common';
import { z } from 'zod';

/** The phase order of a tournament's main phase. */
const MAIN_PHASE_ORDER = 1;

/** One phase of a tournament: its id, its 1-based order within the tournament, and what it calls its rounds. */
export interface TpTournamentPhase {
  id: number;
  /** What a match's `group.phase.order` refers to. */
  order: number;
  /** What a match's `group.phase.roundName` repeats, e.g. `MATCHDAY`. */
  roundName: string;
}

/**
 * The subset of a TP `tournament_<slug>.json` body this package reads.
 * `ruleSet` is TP's opaque numeric rule-set code (no human-readable name
 * exists anywhere in the data). Other tournament fields (scoring rules, etc.)
 * are not read: nothing uses them. Phases and category ids are read: phases
 * classify a match's bracket stage and name its rounds, the main phase also
 * says how many teams go on to the playoffs, and a category's id is what its
 * inscriptions are requested by.
 */
export interface TpTournament {
  id: number;
  name: string;
  ruleSet: number;
  /** Every category's phases, in listed order. */
  phases: TpTournamentPhase[];
  /** Every category's id, in listed order: what its inscriptions are requested by. */
  categoryIds: number[];
  /**
   * How many teams go on to the playoffs: the main phase's
   * `positionsSignificant`. Absent when TP gives none, or when the
   * tournament's categories do not agree on it.
   */
  playoffPlaces?: number;
}

const TpTournamentSchema = z.object({
  id: z.number(),
  name: z.string(),
  ruleSet: z.number(),
  categories: z
    .array(
      z.object({
        id: z.number(),
        phases: z
          .array(
            z.object({
              id: z.number(),
              order: z.number(),
              roundName: z.string(),
              positionsSignificant: z.number().nullish(),
            }),
          )
          .nullish(),
      }),
    )
    .nullish(),
});

@Injectable()
export class TournamentParserService {
  /**
   * Validate and extract
   * `{ id, name, ruleSet, phases, categoryIds, playoffPlaces }` from a parsed
   * TP tournament JSON body. Extra fields are allowed and dropped. Throws an
   * Error whose message names the failing field on any shape mismatch.
   */
  parse(content: unknown): TpTournament {
    const result = TpTournamentSchema.safeParse(content);
    if (!result.success) {
      throw new Error(
        `Invalid TP tournament JSON: ${result.error.issues
          .map(
            (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
          )
          .join('; ')}`,
      );
    }
    const playoffPlaces = this.playoffPlaces(result.data.categories ?? []);
    return {
      id: result.data.id,
      name: result.data.name,
      ruleSet: result.data.ruleSet,
      phases: (result.data.categories ?? []).flatMap((category) =>
        (category.phases ?? []).map((phase) => ({
          id: phase.id,
          order: phase.order,
          roundName: phase.roundName,
        })),
      ),
      categoryIds: (result.data.categories ?? []).map(
        (category) => category.id,
      ),
      ...(playoffPlaces !== undefined && { playoffPlaces }),
    };
  }

  /**
   * The number of playoff places every main phase gives; undefined when any
   * gives none, when they differ, or when there is no main phase.
   */
  private playoffPlaces(
    categories: NonNullable<z.infer<typeof TpTournamentSchema>['categories']>,
  ): number | undefined {
    const given = new Set(
      categories
        .flatMap((category) => category.phases ?? [])
        .filter((phase) => phase.order === MAIN_PHASE_ORDER)
        .map((phase) => phase.positionsSignificant ?? undefined),
    );
    return given.size === 1 ? [...given][0] : undefined;
  }
}

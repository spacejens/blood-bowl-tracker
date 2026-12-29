import type {
  ImportError,
  TpBracketMatch,
  UpsertMatch,
} from '@blood-bowl-tracker/api-contract';
import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsService,
  MatchesService,
  PlannedMatchesService,
  SurplusMatchTeamsError,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import type { TpMatch, TpPlayedMatch } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import { TpMatchCategoryService } from './tp-match-category.service';
import type { TpMatchContext } from './tp-match-context.service';
import { TpMatchIdentityService } from './tp-match-identity.service';

/** Options for {@link TpMatchUpsertService.upsertMatch}. */
export interface UpsertTpMatchOptions {
  match: TpPlayedMatch;
  /** Every match in the match's competition, the match itself included. */
  bracket: TpBracketMatch[];
  /** How many teams go on to the playoffs; undefined when TP does not say. */
  playoffPlaces: number | undefined;
  /**
   * Whether part of the bracket that could come before other playoff matches
   * is missing or could not be read, so that their stages cannot be
   * told.
   */
  stagesUncertain: boolean | undefined;
  context: TpMatchContext;
  errors: ImportError[];
  /**
   * Mark the match as awaiting bot nominations if this upsert is what records
   * it as played. For live imports only.
   */
  markForBotNominations?: boolean;
}

/** A match stored as played. */
export interface UpsertedTpMatch {
  /** The match's database id. */
  matchId: number;
  /** Whether the bot has yet to nominate players for it. */
  awaitsBotNominations: boolean;
}

/** Options for {@link TpMatchUpsertService.classifyMatch}. */
export interface ClassifyMatchOptions {
  match: Pick<TpBracketMatch, 'id' | 'phaseOrder'>;
  /** Every match in the match's competition, the match itself included. */
  bracket: TpBracketMatch[];
  /** How many teams go on to the playoffs; undefined when TP does not say. */
  playoffPlaces: number | undefined;
  /**
   * Whether part of the bracket that could come before other playoff matches
   * is missing or could not be read, so that their stages cannot be
   * told.
   */
  stagesUncertain: boolean | undefined;
  context: TpMatchContext;
  errors: ImportError[];
}

/** Options for {@link TpMatchUpsertService.syncParticipation}. */
export interface SyncTpMatchParticipationOptions {
  match: Pick<TpMatch, 'id'>;
  context: TpMatchContext;
  errors: ImportError[];
}

/** Options for {@link TpMatchUpsertService.syncPlannedParticipation}. */
export interface SyncTpPlannedParticipationOptions extends SyncTpMatchParticipationOptions {
  /** The stored match's database id. */
  matchId: number;
}

/** Options for {@link TpMatchUpsertService.linkTeams}. */
interface LinkTeamsOptions extends SyncTpMatchParticipationOptions {
  /** Links these teams to the match itself. */
  linkMatch: (teamEraIds: number[]) => Promise<unknown>;
}

/** Options for {@link TpMatchUpsertService.replaceStoredTeams}. */
interface ReplaceStoredTeamsOptions extends SyncTpMatchParticipationOptions {
  /** The ids the match is about to be upserted under. */
  externalIds: UpsertMatch['externalIds'];
}

@Injectable()
export class TpMatchUpsertService {
  constructor(
    private readonly categoryClassifier: TpMatchCategoryService,
    private readonly matches: MatchesService,
    private readonly competitions: CompetitionsService,
    private readonly importResults: ImportResultService,
    private readonly recorder: UpsertRecorderService,
    private readonly identity: TpMatchIdentityService,
    private readonly plannedMatches: PlannedMatchesService,
  ) {}

  /**
   * The error of a match that is not in the given bracket, so does not belong
   * to the imported competition and must not be written; undefined for a
   * match in it.
   */
  outsideBracketError({
    match,
    bracket,
  }: {
    match: Pick<TpBracketMatch, 'id'>;
    bracket: TpBracketMatch[];
  }): ImportError | undefined {
    if (bracket.some((m) => m.id === match.id)) {
      return undefined;
    }
    return this.importResults.error({
      item: { match: match.id },
      message: `Skipping match ${match.id}: it is not part of the given bracket, so it does not belong to the imported competition.`,
    });
  }

  /**
   * The match's category, from its place in its competition's bracket. One
   * whose playoff stage cannot be told records one error saying so and why,
   * and must not be written, played or not.
   */
  classifyMatch({
    match,
    bracket,
    playoffPlaces,
    stagesUncertain,
    context,
    errors,
  }: ClassifyMatchOptions): MatchCategory | undefined {
    try {
      return this.categoryClassifier.classify({
        match,
        competitionType: context.competitionType,
        competitionMatches: bracket,
        playoffPlaces,
        stagesUncertain,
      });
    } catch (error) {
      errors.push(
        this.importResults.error({
          item: { match: match.id },
          message: `Skipping match ${match.id}: ${this.recorder.messageOf(error)}`,
        }),
      );
      return undefined;
    }
  }

  /**
   * Classifies the match's category from its place in its competition's
   * bracket, then upserts its row under the TP system, keyed by its TP match
   * id. A UUID match stored earlier under TP's old numeric id is found
   * through TpMatchIdentityService and gains the UUID; that upsert fails,
   * and writes nothing, if the stored match has meanwhile gained a TP id it
   * was not sent. Matches carry no Name
   * external id: their names are not unique. A match that cannot be
   * classified, or whose upsert fails, records one error and is not
   * written; so does one whose ids cannot be resolved. A match stored as
   * not yet played first has its teams replaced with TP's two current ones;
   * when that fails, one error is recorded and the match stays unplayed, so a
   * later import can still correct its teams. A match with surplus teams can
   * never be corrected that way, so it records the error but is still stored
   * as played. Resolves to the match's database id and whether it awaits bot
   * nominations.
   */
  async upsertMatch({
    match,
    bracket,
    playoffPlaces,
    stagesUncertain,
    context,
    errors,
    markForBotNominations,
  }: UpsertTpMatchOptions): Promise<UpsertedTpMatch | undefined> {
    const outside = this.outsideBracketError({ match, bracket });
    if (outside !== undefined) {
      errors.push(outside);
      return undefined;
    }
    const category = this.classifyMatch({
      match,
      bracket,
      playoffPlaces,
      stagesUncertain,
      context,
      errors,
    });
    if (category === undefined) {
      return undefined;
    }
    const item = { match: match.id };
    const buildErrorMessage = (error: unknown) =>
      `Failed to upsert match ${match.id}: ${this.recorder.messageOf(error)}`;
    const externalIds = await this.recorder.record({
      run: () => this.identity.externalIds({ match, context }),
      item,
      errors,
      buildErrorMessage,
    });
    if (
      externalIds === undefined ||
      !(await this.replaceStoredTeams({ match, context, errors, externalIds }))
    ) {
      return undefined;
    }
    const upserted = await this.recorder.record({
      run: () =>
        this.matches.upsert(
          {
            competitionId: context.competitionId,
            playedAt: match.playedDate,
            name: match.name,
            category,
            externalIds,
            teamEraIds: [],
          },
          {
            // More than one id means a stored predecessor is reused: it must
            // not end up with a TP id it was not sent, such as a second UUID a
            // concurrent import of another match gave it.
            ...(externalIds.length > 1 && {
              exclusiveExternalSystemId: context.tpSystemId,
            }),
            ...(markForBotNominations !== undefined && {
              markForBotNominations,
            }),
          },
        ),
      item,
      errors,
      buildErrorMessage,
    });
    return (
      upserted && {
        matchId: upserted.match.id,
        awaitsBotNominations: upserted.match.awaitsBotNominations,
      }
    );
  }

  /**
   * Links both teams' eras to the match (`match_teams`) and to its
   * competition (`competition_teams`). Both syncs only ever add, so
   * re-importing a match is harmless. Resolves true only when both succeed;
   * a failure records one error, and the competition is skipped when the
   * match link failed.
   */
  async syncParticipation(
    options: SyncTpMatchParticipationOptions,
  ): Promise<boolean> {
    const { match, context } = options;
    return this.linkTeams({
      ...options,
      linkMatch: (teamEraIds) =>
        this.matches.upsert({
          externalIds: this.matchExternalIds(match, context),
          teamEraIds,
        }),
    });
  }

  /**
   * As {@link syncParticipation}, but leaves an unplayed match linked to
   * exactly these two teams: TP may have changed them since the match was
   * stored. A match already stored as played keeps its teams. The
   * competition still only gains teams.
   */
  async syncPlannedParticipation({
    matchId,
    ...options
  }: SyncTpPlannedParticipationOptions): Promise<boolean> {
    return this.linkTeams({
      ...options,
      linkMatch: (teamEraIds) =>
        this.plannedMatches.replaceTeams({ matchId, teamEraIds }),
    });
  }

  private async linkTeams({
    match,
    context,
    errors,
    linkMatch,
  }: LinkTeamsOptions): Promise<boolean> {
    const teamEraIds = [context.homeTeamEraId, context.awayTeamEraId];
    const matchLinked = await this.recordMatchLink({
      match,
      context,
      errors,
      linkMatch,
    });
    if (!matchLinked) {
      return false;
    }
    const competitionTeams = await this.recorder.record({
      run: () =>
        this.competitions.upsert({
          externalIds: [
            {
              externalSystemId: context.tpSystemId,
              externalId: String(context.competitionTpId),
            },
          ],
          teamEraIds,
        }),
      item: { competition: context.competitionTpId, teamEraIds },
      errors,
      buildErrorMessage: (error) =>
        `Failed to add the teams of match ${match.id} to competition ${context.competitionTpId}: ${this.recorder.messageOf(error)}`,
    });
    return competitionTeams !== undefined;
  }

  /**
   * Links the match's two current teams through `linkMatch`. A failure
   * records one error naming the match, and resolves false.
   */
  private async recordMatchLink({
    match,
    context,
    errors,
    linkMatch,
  }: LinkTeamsOptions): Promise<boolean> {
    const teamEraIds = [context.homeTeamEraId, context.awayTeamEraId];
    const linked = await this.recorder.record({
      // Wrapped, so a step with nothing to return is not taken for a failure.
      run: async () => ({ result: await linkMatch(teamEraIds) }),
      item: { match: match.id, teamEraIds },
      errors,
      buildErrorMessage: (error) =>
        `Failed to link the teams of match ${match.id}: ${this.recorder.messageOf(error)}`,
    });
    return linked !== undefined;
  }

  /**
   * Leaves a match already stored, but not yet played, linked to exactly its
   * two current teams; one stored as played, or not stored, is left alone.
   * Must run before the match is stored as played: from then on its teams are
   * never replaced, so a team TP has changed would stay linked to it. A
   * failure records one error and resolves false, except that surplus teams
   * resolve true: they cannot be unlinked, so waiting for a later import
   * would keep the match from ever getting its result.
   */
  private async replaceStoredTeams({
    externalIds,
    ...options
  }: ReplaceStoredTeamsOptions): Promise<boolean> {
    let surplus = false;
    const replaced = await this.recordMatchLink({
      ...options,
      linkMatch: async (teamEraIds) => {
        for (const externalId of externalIds) {
          const stored = await this.matches.resolve(externalId);
          if (stored.found) {
            try {
              await this.plannedMatches.replaceTeams({
                matchId: stored.id,
                teamEraIds,
              });
            } catch (error) {
              surplus = error instanceof SurplusMatchTeamsError;
              throw error;
            }
            return;
          }
        }
      },
    });
    return replaced || surplus;
  }

  private matchExternalIds(
    match: Pick<TpMatch, 'id'>,
    context: TpMatchContext,
  ): UpsertMatch['externalIds'] {
    return [{ externalSystemId: context.tpSystemId, externalId: match.id }];
  }
}

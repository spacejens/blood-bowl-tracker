import type {
  ImportError,
  TpBracketMatch,
  UpsertMatch,
} from '@blood-bowl-tracker/api-contract';
import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsService,
  MatchesService,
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
  context: TpMatchContext;
  errors: ImportError[];
}

/** Options for {@link TpMatchUpsertService.syncParticipation}. */
export interface SyncTpMatchParticipationOptions {
  match: Pick<TpMatch, 'id'>;
  context: TpMatchContext;
  errors: ImportError[];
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
   * Classifies the match's category from its place in its competition's
   * bracket, then upserts its row under the TP system, keyed by its TP match
   * id. A UUID match stored earlier under TP's old numeric id is found
   * through TpMatchIdentityService and gains the UUID; that upsert fails,
   * and writes nothing, if the stored match has meanwhile gained a TP id it
   * was not sent. Matches carry no Name
   * external id: their names are not unique. A match that cannot be
   * classified, or whose upsert fails, records one error and is not
   * written; so does one whose ids cannot be resolved. Resolves to the
   * match's database id.
   */
  async upsertMatch({
    match,
    bracket,
    context,
    errors,
  }: UpsertTpMatchOptions): Promise<number | undefined> {
    const outside = this.outsideBracketError({ match, bracket });
    if (outside !== undefined) {
      errors.push(outside);
      return undefined;
    }
    let category: MatchCategory;
    try {
      category = this.categoryClassifier.classify({
        match,
        competitionType: context.competitionType,
        competitionMatches: bracket,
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
    const upserted = await this.recorder.record({
      run: async () => {
        const externalIds = await this.identity.externalIds({
          match,
          context,
        });
        return this.matches.upsert(
          {
            competitionId: context.competitionId,
            playedAt: match.playedDate,
            name: match.name,
            category,
            externalIds,
            teamEraIds: [],
          },
          // More than one id means a stored predecessor is reused: it must
          // not end up with a TP id it was not sent, such as a second UUID a
          // concurrent import of another match gave it.
          externalIds.length > 1
            ? { exclusiveExternalSystemId: context.tpSystemId }
            : {},
        );
      },
      item: { match: match.id },
      errors,
      buildErrorMessage: (error) =>
        `Failed to upsert match ${match.id}: ${this.recorder.messageOf(error)}`,
    });
    return upserted?.match.id;
  }

  /**
   * Links both teams' eras to the match (`match_teams`) and to its
   * competition (`competition_teams`). Both syncs only ever add, so
   * re-importing a match is harmless. Resolves true only when both succeed;
   * a failure records one error, and the competition is skipped when the
   * match link failed.
   */
  async syncParticipation({
    match,
    context,
    errors,
  }: SyncTpMatchParticipationOptions): Promise<boolean> {
    const teamEraIds = [context.homeTeamEraId, context.awayTeamEraId];
    const matchTeams = await this.recorder.record({
      run: () =>
        this.matches.upsert({
          externalIds: this.matchExternalIds(match, context),
          teamEraIds,
        }),
      item: { match: match.id, teamEraIds },
      errors,
      buildErrorMessage: (error) =>
        `Failed to link the teams of match ${match.id}: ${this.recorder.messageOf(error)}`,
    });
    if (matchTeams === undefined) {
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

  private matchExternalIds(
    match: Pick<TpMatch, 'id'>,
    context: TpMatchContext,
  ): UpsertMatch['externalIds'] {
    return [{ externalSystemId: context.tpSystemId, externalId: match.id }];
  }
}

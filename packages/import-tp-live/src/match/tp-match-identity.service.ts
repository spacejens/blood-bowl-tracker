import type { UpsertMatch } from '@blood-bowl-tracker/api-contract';
import type { MatchFixtureCandidate } from '@blood-bowl-tracker/game-data';
import { MatchesService } from '@blood-bowl-tracker/game-data';
import type { TpMatch } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import type { TpMatchContext } from './tp-match-context.service';

/** Options for {@link TpMatchIdentityService.externalIds}. */
export interface TpMatchIdentityOptions {
  match: TpMatch;
  context: TpMatchContext;
}

/**
 * The TP external ids a match is upserted under. An old-format match is
 * keyed by its numeric id alone. A UUID match may have been stored before
 * TP switched formats, under its old numeric id, which its file no longer
 * names; so the one stored match of the same fixture (competition, name —
 * which embeds the round — and exactly these two team eras, in either
 * order) whose TP ids are all numeric, or this UUID, is reused: its ids are
 * sent alongside the UUID, so the upsert finds it and adds the UUID. No
 * such match, or more than one, and the match is keyed by its UUID alone.
 */
@Injectable()
export class TpMatchIdentityService {
  constructor(
    private readonly matches: MatchesService,
    private readonly ids: TpIdShapeService,
  ) {}

  async externalIds({
    match,
    context,
  }: TpMatchIdentityOptions): Promise<UpsertMatch['externalIds']> {
    const own = { externalSystemId: context.tpSystemId, externalId: match.id };
    if (this.ids.isLegacyNumeric(match.id)) {
      return [own];
    }
    const teamEraIds = [context.homeTeamEraId, context.awayTeamEraId];
    const candidates = (
      await this.matches.findByFixture({
        competitionId: context.competitionId,
        name: match.name,
        teamEraIds,
        externalSystemId: context.tpSystemId,
      })
    ).filter(
      (candidate) =>
        this.hasOnlyTeams(candidate, teamEraIds) &&
        candidate.externalIds.every(
          (id) => id === match.id || this.ids.isLegacyNumeric(id),
        ),
    );
    if (candidates.length !== 1) {
      return [own];
    }
    const predecessors = candidates[0].externalIds
      .filter((id) => id !== match.id)
      .map((externalId) => ({
        externalSystemId: context.tpSystemId,
        externalId,
      }));
    return [...predecessors, own];
  }

  /** Whether the candidate is linked to these team eras and no others. */
  private hasOnlyTeams(
    candidate: MatchFixtureCandidate,
    teamEraIds: number[],
  ): boolean {
    return candidate.teamEraIds.every((id) => teamEraIds.includes(id));
  }
}

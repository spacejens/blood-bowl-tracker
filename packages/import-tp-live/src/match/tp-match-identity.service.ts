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
 * How far apart a stored match's played time and a new match's may be and
 * still count as the same fixture. TP's dates can change precision between
 * formats (a date alone against a full timestamp, or a different time zone),
 * so a day of slack absorbs that, while a replayed pairing in a later phase,
 * weeks later, stays a separate match.
 */
export const PLAYED_AT_TOLERANCE_MS = 24 * 60 * 60 * 1000;

/**
 * The TP external ids a match is upserted under. An old-format match is
 * keyed by its numeric id alone. A UUID match may have been stored before
 * TP switched formats, under its old numeric id, which its file no longer
 * names; so the one stored match of the same fixture (competition, name —
 * which embeds the round — exactly these two team eras, in either order,
 * and played within {@link PLAYED_AT_TOLERANCE_MS} of this match) whose TP
 * ids are all numeric, or this UUID, is reused: its ids are sent alongside
 * the UUID, so the upsert finds it and adds the UUID. A stored match with no
 * TP id at all is never reused, since every match TP imports carries one.
 * No such match, or more than one, and the match is keyed by its UUID alone.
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
        this.playedClose(candidate.playedAt, match.playedDate) &&
        candidate.externalIds.length > 0 &&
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

  /**
   * Whether two played times are within {@link PLAYED_AT_TOLERANCE_MS}. A
   * side without a usable date (an invalid `Date`) never rules a match out
   * on its own: the other fixture checks still decide.
   */
  private playedClose(stored: Date, incoming: Date): boolean {
    const storedMs = stored.getTime();
    const incomingMs = incoming.getTime();
    if (Number.isNaN(storedMs) || Number.isNaN(incomingMs)) {
      return true;
    }
    return Math.abs(storedMs - incomingMs) <= PLAYED_AT_TOLERANCE_MS;
  }
}

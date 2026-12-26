import type { UpsertMatch } from '@blood-bowl-tracker/api-contract';
import type { MatchFixtureCandidate } from '@blood-bowl-tracker/game-data';
import { MatchesService } from '@blood-bowl-tracker/game-data';
import type { TpPlayedMatch } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import type { TpMatchContext } from './tp-match-context.service';

/** Options for {@link TpMatchIdentityService.externalIds}. */
export interface TpMatchIdentityOptions {
  match: TpPlayedMatch;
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
 * keyed by its numeric id alone, and so is a UUID match already stored under
 * that UUID: the row it names is the match, whatever other row its fixture
 * matches, so a retry repairs that row and never merges a second one into it.
 * Only a UUID not stored yet is looked for by fixture: it may have been
 * stored before TP switched formats, under its old numeric id, which its file
 * no longer names. The one stored match of the same fixture (competition,
 * name — which embeds the round — exactly these two team eras, in either
 * order, and played within {@link PLAYED_AT_TOLERANCE_MS} of this match)
 * whose TP ids are all numeric is reused: its ids are sent alongside the
 * UUID, so the upsert finds it and adds the UUID. A stored match with no TP
 * id at all is never reused, since every match TP imports carries one. No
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
    if ((await this.matches.resolve(own)).found) {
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
        // A candidate already carrying this very UUID is allowed on purpose:
        // another import may have stored the UUID between the resolve check
        // above and this search. It is then the same match, reused instead of
        // duplicated, so this is not dead code.
        candidate.externalIds.every(
          (id) => id === match.id || this.ids.isLegacyNumeric(id),
        ),
    );
    const predecessor = candidates.length === 1 ? candidates.at(0) : undefined;
    if (predecessor === undefined) {
      return [own];
    }
    const predecessors = predecessor.externalIds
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
   * Whether two played times are within {@link PLAYED_AT_TOLERANCE_MS}.
   * False when either side has no usable date (an invalid `Date`): an
   * unknown time cannot confirm the match was played at about the same time.
   */
  private playedClose(stored: Date, incoming: Date): boolean {
    // NaN fails the comparison, so an invalid date on either side is false.
    return (
      Math.abs(stored.getTime() - incoming.getTime()) <= PLAYED_AT_TOLERANCE_MS
    );
  }
}

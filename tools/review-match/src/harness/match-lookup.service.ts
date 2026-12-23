import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  competitions,
  DB,
  eq,
  inArray,
  isPlayed,
  matches,
  matchExternalIds,
  playedAtOf,
} from '@blood-bowl-tracker/db';
import { ExternalSystemLookupService } from '@blood-bowl-tracker/review-harness';
import { Inject, Injectable } from '@nestjs/common';

import { MatchExternalIdsAggregateService } from '../shared/match-external-ids-aggregate.service';
import type { ReviewMatch, ReviewSource } from '../shared/review.types';

/**
 * Resolves config-pinned matches: the developer names a source's own match id
 * ("show me BBL match 1830 whatever the strata pick") and this finds the
 * database row behind it.
 */
@Injectable()
export class MatchLookupService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly externalSystems: ExternalSystemLookupService,
    private readonly externalIdsAggregate: MatchExternalIdsAggregateService,
  ) {}

  async findByExternalIds(
    source: ReviewSource,
    externalIds: string[],
  ): Promise<ReviewMatch[]> {
    if (externalIds.length === 0) {
      return [];
    }
    const externalSystemId = await this.externalSystems.getSystemId(source);
    const matchIdRows = await this.db
      .selectDistinct({ matchId: matchExternalIds.matchId })
      .from(matchExternalIds)
      .where(
        and(
          eq(matchExternalIds.externalSystemId, externalSystemId),
          inArray(matchExternalIds.externalId, externalIds),
        ),
      );
    if (matchIdRows.length === 0) {
      return [];
    }

    // Every external id under this system for each matched match, not just
    // the ones named in `externalIds` — a match reached via only one of its
    // two ids still needs the other one for the raw-source panel: a merged BBL
    // match renders both source pages, and a TP match's raw file may be named
    // by either id.
    const rows = await this.db
      .select({
        matchId: matches.id,
        matchName: matches.name,
        competitionName: competitions.name,
        playedAt: playedAtOf(matches),
        category: matches.category,
        externalIds: this.externalIdsAggregate.orderedIds(),
      })
      .from(matches)
      .innerJoin(competitions, eq(competitions.id, matches.competitionId))
      .innerJoin(
        matchExternalIds,
        and(
          eq(matchExternalIds.matchId, matches.id),
          eq(matchExternalIds.externalSystemId, externalSystemId),
        ),
      )
      .where(
        and(
          isPlayed(matches),
          inArray(
            matches.id,
            matchIdRows.map((row) => row.matchId),
          ),
        ),
      )
      .groupBy(
        matches.id,
        matches.name,
        competitions.name,
        matches.playedAt,
        matches.category,
      );

    return rows.map(({ externalIds: ids, ...row }) => ({
      source,
      ...row,
      externalId: ids[0],
      secondaryExternalId: ids[1],
    }));
  }
}

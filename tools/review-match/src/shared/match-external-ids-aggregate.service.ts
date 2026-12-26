import type { SQL } from '@blood-bowl-tracker/db';
import { matchExternalIds, sql } from '@blood-bowl-tracker/db';
import { Injectable } from '@nestjs/common';

/**
 * The SQL aggregate that collects every external id of a match, for queries
 * that group `matchExternalIds` rows by match.
 */
@Injectable()
export class MatchExternalIdsAggregateService {
  /**
   * A match's external ids, primary first: non-numeric ids before numeric
   * ones, then shortest first and then in text order.
   *
   * A tourplay.net match can carry both an old numeric id and a UUID, and the
   * UUID is the newer format, the one its raw file is named by, so it goes
   * first. For ids that are digit strings without leading zeros the rest is
   * numeric order, so a merged BBL match gets its numerically lower id first,
   * matching the importer's own choice of primary id. Casting to a number
   * instead would fail the whole query on a UUID.
   *
   * A group always has at least one id, because callers inner join
   * `match_external_ids`.
   */
  orderedIds(): SQL<[string, ...string[]]> {
    return sql<
      [string, ...string[]]
    >`array_agg(${matchExternalIds.externalId} order by ${matchExternalIds.externalId} ~ '^[0-9]+$', length(${matchExternalIds.externalId}), ${matchExternalIds.externalId})`;
  }
}

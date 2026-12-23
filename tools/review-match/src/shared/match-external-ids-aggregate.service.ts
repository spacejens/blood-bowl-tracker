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
   * A match's external ids, shortest first and then in text order.
   *
   * For ids that are digit strings without leading zeros this is numeric
   * order, so a merged BBL match gets its numerically lower id first, matching
   * the importer's own choice of primary id. Casting to a number instead would
   * fail the whole query, because some tourplay.net match ids are UUIDs.
   */
  orderedIds(): SQL<string[]> {
    return sql<
      string[]
    >`array_agg(${matchExternalIds.externalId} order by length(${matchExternalIds.externalId}), ${matchExternalIds.externalId})`;
  }
}

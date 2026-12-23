import { PgDialect } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { MatchExternalIdsAggregateService } from './match-external-ids-aggregate.service';

describe('MatchExternalIdsAggregateService', () => {
  let service: MatchExternalIdsAggregateService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [MatchExternalIdsAggregateService],
    }).compile();
    service = moduleRef.get(MatchExternalIdsAggregateService);
  });

  it('orders non-numeric ids first, then numeric ids numerically, without casting', () => {
    const { sql, params } = new PgDialect().sqlToQuery(service.orderedIds());

    // The schema qualifier is left out of the comparison: only the
    // expression's shape matters here.
    expect(sql.replaceAll('"game_data".', '')).toBe(
      'array_agg("matches_external_ids"."external_id" order by ' +
        '"matches_external_ids"."external_id" ~ \'^[0-9]+$\', ' +
        'length("matches_external_ids"."external_id"), ' +
        '"matches_external_ids"."external_id")',
    );
    expect(params).toEqual([]);
  });
});

import type { SQL } from '@blood-bowl-tracker/db';
import {
  DB,
  inArray,
  isPlayed,
  matches,
  positions,
  sql,
} from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MatchScopeFilterService } from '../shared/match-scope-filter.service';
import { MaxSppSumTrophyRuleService } from './max-spp-sum-trophy-rule.service';
import { joinColumns } from './trophy-awards.test-helpers';
import { TrophyRuleEventTypeFilterService } from './trophy-rule-event-type-filter.service';
import { TrophyRulePositionFilterService } from './trophy-rule-position-filter.service';
import { TrophyTiedWinnersService } from './trophy-tied-winners.service';

/**
 * `positionCondition` is what the mocked position filter answers with for
 * this test: the filter builds part of a live SQL query, so it is stubbed
 * rather than provided for real, and its own behaviour — which curated list
 * maps to which condition — is asserted in its own spec. What these tests
 * check is that the rule hands the curated ids to the filter and splices
 * whatever comes back into the candidate query.
 *
 * The tie decision is mocked too: its algorithm is asserted in its own spec,
 * so these tests only check that the rule hands it the query rows and cutoff
 * and returns its selection. It defaults to selecting nobody; a test stubs a
 * canned selection when it cares.
 */
async function makeService(
  rows: unknown[],
  positionCondition?: SQL,
): Promise<{
  service: MaxSppSumTrophyRuleService;
  db: MockDbResult;
  positionFilter: MockProxy<TrophyRulePositionFilterService>;
  tiedWinners: MockProxy<TrophyTiedWinnersService>;
}> {
  const db = mockDb(rows);
  const positionFilter = mock<TrophyRulePositionFilterService>();
  positionFilter.build.mockReturnValue(positionCondition);
  const tiedWinners = mock<TrophyTiedWinnersService>();
  tiedWinners.select.mockReturnValue([]);
  const moduleRef = await Test.createTestingModule({
    providers: [
      MaxSppSumTrophyRuleService,
      // Pure and dependency-free, so real — see CLAUDE.md's carve-out.
      TrophyRuleEventTypeFilterService,
      { provide: TrophyRulePositionFilterService, useValue: positionFilter },
      { provide: TrophyTiedWinnersService, useValue: tiedWinners },
      MatchScopeFilterService,
      { provide: DB, useValue: db.db },
    ],
  }).compile();
  return {
    service: moduleRef.get(MaxSppSumTrophyRuleService),
    db,
    positionFilter,
    tiedWinners,
  };
}

const NO_TYPES = { actionTypes: [] as const, consequenceTypes: [] as const };

describe('MaxSppSumTrophyRuleService', () => {
  it('hands the candidate rows and cutoff to the tie decision and returns its selection', async () => {
    const rows = [
      { playerId: 5, teamEraId: 50, eventCount: 61 },
      { playerId: 6, teamEraId: 60, eventCount: 12 },
    ];
    const { service, tiedWinners } = await makeService(rows);
    tiedWinners.select.mockReturnValue([
      { playerId: 6, teamEraId: 60, figure: 12 },
    ]);

    const winners = await service.compute({
      competitionId: 3,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    expect(tiedWinners.select).toHaveBeenCalledWith(rows, 4);
    expect(winners).toEqual([{ playerId: 6, teamEraId: 60, figure: 12 }]);
  });

  it('sums only played matches', async () => {
    const { service, db } = await makeService([]);

    await service.compute({
      competitionId: 9,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    expect(
      containsCondition(
        firstCallArg(defined(db.chains[0]).where),
        isPlayed(matches),
      ),
    ).toBe(true);
  });

  it('excludes the curated exclusion types from the sum', async () => {
    const { service, db } = await makeService([]);

    await service.compute({
      competitionId: 9,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: { actionTypes: ['mvp_award'], consequenceTypes: [] },
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    const values = extractAllFilterValues(
      firstCallArg(defined(db.chains[0]).where),
    );
    expect(values).toContain('mvp_award');
    expect(values).toContain(9);
  });

  it('narrows the candidate pool to a rule’s eligible positions', async () => {
    const { service, db, positionFilter } = await makeService(
      [],
      inArray(positions.id, [21, 22]),
    );

    await service.compute({
      competitionId: 9,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      // Bierhallenführer's two Ogre positions. A Gnoblar Lineman with a
      // higher sum is not a candidate at all, which is the whole point.
      eligiblePositionIds: [21, 22],
      tieCutoff: 4,
    });

    expect(positionFilter.build).toHaveBeenCalledWith([21, 22]);
    const where = firstCallArg(defined(db.chains[0]).where);
    expect(extractAllFilterValues(where)).toEqual(
      expect.arrayContaining([21, 22]),
    );
    expect(extractJoinColumns(where)).toContain('positions.id');
  });

  it('lets an unrestricted rule filter on no position at all', async () => {
    const { service, db, positionFilter } = await makeService([], undefined);

    await service.compute({
      competitionId: 9,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    expect(positionFilter.build).toHaveBeenCalledWith(undefined);
    expect(
      extractJoinColumns(firstCallArg(defined(db.chains[0]).where)),
    ).not.toContain('positions.id');
  });

  it('awards nobody when a restriction resolved to no position at all', async () => {
    const { service, db, positionFilter } = await makeService([], sql`false`);

    await service.compute({
      competitionId: 9,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: [],
      tieCutoff: 4,
    });

    expect(positionFilter.build).toHaveBeenCalledWith([]);
    expect(sqlText(firstCallArg(defined(db.chains[0]).where))).toContain(
      'false',
    );
  });

  it('joins the acting player and team for an acting rule', async () => {
    const { service, db } = await makeService([]);

    await service.compute({
      competitionId: 3,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    expect(joinColumns(db)).toContain('match_events.acting_player_id');
    expect(joinColumns(db)).toContain('match_events.acting_match_team_id');
    expect(joinColumns(db)).not.toContain('match_events.consequence_player_id');
    expect(joinColumns(db)).not.toContain(
      'match_events.consequence_match_team_id',
    );
  });

  it('joins the consequence player and team for a consequence rule', async () => {
    const { service, db } = await makeService([]);

    await service.compute({
      competitionId: 3,
      role: 'consequence',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    expect(joinColumns(db)).toContain('match_events.consequence_player_id');
    expect(joinColumns(db)).toContain('match_events.consequence_match_team_id');
    expect(joinColumns(db)).not.toContain('match_events.acting_player_id');
    expect(joinColumns(db)).not.toContain('match_events.acting_match_team_id');
  });

  it('fetches one row past the cutoff and leaves star players out', async () => {
    const { service, db } = await makeService([]);

    await service.compute({
      competitionId: 3,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    expect(db.chains[0]?.limit).toHaveBeenCalledWith(5);
    expect(
      extractAllFilterValues(firstCallArg(defined(db.chains[0]).where)),
    ).toContain(false);
  });

  it('sums the SPP values and adds no exclusion when no type is excluded', async () => {
    const { service, db } = await makeService([]);

    await service.compute({
      competitionId: 3,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: NO_TYPES,
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    const fields = firstCallArg(db.db.select) as { eventCount: unknown };
    expect(sqlText(fields.eventCount)).toContain('coalesce(sum(');
    expect(sqlText(firstCallArg(defined(db.chains[0]).where))).not.toContain(
      'coalesce(',
    );
  });

  it('subtracts the excluded types without dropping events with no action type', async () => {
    const { service, db } = await makeService([]);

    await service.compute({
      competitionId: 3,
      role: 'acting',
      types: NO_TYPES,
      excludedTypes: { actionTypes: ['mvp_award'], consequenceTypes: [] },
      eligiblePositionIds: undefined,
      tieCutoff: 4,
    });

    expect(sqlText(firstCallArg(defined(db.chains[0]).where))).toContain(
      'coalesce(',
    );
  });
});

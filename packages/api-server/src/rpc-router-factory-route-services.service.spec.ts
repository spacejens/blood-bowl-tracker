import { beforeEach, describe, expect, it } from 'vitest';

import { createRouterHarness } from './rpc-router-factory.test-helpers';

/**
 * Where build() places the blocks the hand-written route services return.
 * The route services are mocked, so each test stubs a method with a block of
 * sentinel procedures and checks that exactly those objects land under the
 * right router key, beside (not over) the routes the factory builds itself.
 * What the procedures do is covered by each route service's own spec.
 */
describe('RpcRouterFactoryService route-service placement', () => {
  let harness: Awaited<ReturnType<typeof createRouterHarness>>;

  beforeEach(async () => {
    harness = await createRouterHarness();
  });

  // A distinct object per procedure, so toBe can tell them apart.
  const sentinel = (name: string) => ({ sentinel: name });

  it.each([
    ['positionRulesSets', () => harness.mocks.rulesSetRoutes.positionRulesSets],
    [
      'positionRulesSetSkills',
      () => harness.mocks.rulesSetRoutes.positionRulesSetSkills,
    ],
    [
      'positionRulesSetKeywords',
      () => harness.mocks.rulesSetRoutes.positionRulesSetKeywords,
    ],
    [
      'positionRulesSetSkillCategories',
      () => harness.mocks.rulesSetRoutes.positionRulesSetSkillCategories,
    ],
    ['skillRulesSets', () => harness.mocks.rulesSetRoutes.skillRulesSets],
    ['playerSkills', () => harness.mocks.playerRoutes.playerSkills],
    ['sppAwardValues', () => harness.mocks.curatedEntityRoutes.sppAwardValues],
    [
      'advancementCosts',
      () => harness.mocks.curatedEntityRoutes.advancementCosts,
    ],
    ['trophyAwards', () => harness.mocks.curatedEntityRoutes.trophyAwards],
    [
      'externalSystems',
      () => harness.mocks.curatedEntityRoutes.externalSystems,
    ],
    [
      'manualImportBatches',
      () => harness.mocks.curatedEntityRoutes.manualImportBatches,
    ],
    ['tpRosters', () => harness.mocks.tpLiveRoutes.tpRosters],
    ['tpMatches', () => harness.mocks.tpLiveRoutes.tpMatches],
    ['tpCompetitions', () => harness.mocks.tpLiveRoutes.tpCompetitions],
    ['tpOfficialTeams', () => harness.mocks.tpLiveRoutes.tpOfficialTeams],
  ])('places the %s block under its own key', (key, method) => {
    const block = { sync: sentinel(key) };
    (
      method() as unknown as { mockReturnValue: (value: unknown) => void }
    ).mockReturnValue(block);

    const router = harness.factory.build() as unknown as Record<
      string,
      unknown
    >;

    expect(router[key]).toBe(block);
  });

  it('spreads the player blocks into players around the standard routes', () => {
    const { playerRoutes } = harness.mocks;
    const scraped = sentinel('syncScrapedSppAdjustments');
    const reported = sentinel('syncReportedSppAdjustments');
    const lastingInjuries = sentinel('syncLastingInjuryHistory');
    const fill = sentinel('fillIncomplete');
    const reductions = sentinel('recordLastingReductions');
    const lookup = sentinel('lookupBatch');
    playerRoutes.playerSppAdjustment.mockReturnValue({
      syncScrapedSppAdjustments: scraped,
      syncReportedSppAdjustments: reported,
      syncLastingInjuryHistory: lastingInjuries,
    } as never);
    playerRoutes.playerFill.mockReturnValue({
      fillIncomplete: fill,
      recordLastingReductions: reductions,
    } as never);
    playerRoutes.playerLookupBatch.mockReturnValue({
      lookupBatch: lookup,
    } as never);

    const { players } = harness.factory.build();

    expect(Object.keys(players)).toEqual([
      'upsert',
      'upsertBatch',
      'syncScrapedSppAdjustments',
      'syncReportedSppAdjustments',
      'syncLastingInjuryHistory',
      'fillIncomplete',
      'recordLastingReductions',
      'resolve',
      'resolveBatch',
      'lookupBatch',
    ]);
    expect(players.syncScrapedSppAdjustments).toBe(scraped);
    expect(players.syncReportedSppAdjustments).toBe(reported);
    expect(players.syncLastingInjuryHistory).toBe(lastingInjuries);
    expect(players.fillIncomplete).toBe(fill);
    expect(players.recordLastingReductions).toBe(reductions);
    expect(players.lookupBatch).toBe(lookup);
  });

  it('spreads syncRaceEras into positions beside the standard routes', () => {
    const syncRaceEras = sentinel('syncRaceEras');
    harness.mocks.rulesSetRoutes.positionSyncRaceEras.mockReturnValue({
      syncRaceEras,
    } as never);

    const { positions } = harness.factory.build();

    expect(Object.keys(positions)).toEqual([
      'upsert',
      'upsertBatch',
      'syncRaceEras',
      'resolve',
      'resolveBatch',
    ]);
    expect(positions.syncRaceEras).toBe(syncRaceEras);
  });

  it('spreads list into competitionGroups beside the standard routes', () => {
    const list = sentinel('list');
    harness.mocks.matchRoutes.competitionGroupsList.mockReturnValue({
      list,
    } as never);

    const { competitionGroups } = harness.factory.build();

    expect(Object.keys(competitionGroups)).toEqual([
      'upsert',
      'resolve',
      'resolveBatch',
      'list',
    ]);
    expect(competitionGroups.list).toBe(list);
  });

  it('spreads resolveOutcomes into matches beside the standard routes', () => {
    const resolveOutcomes = sentinel('resolveOutcomes');
    harness.mocks.matchRoutes.matchResolveOutcomes.mockReturnValue({
      resolveOutcomes,
    } as never);

    const { matches } = harness.factory.build();

    expect(Object.keys(matches)).toEqual([
      'upsert',
      'upsertBatch',
      'resolveOutcomes',
    ]);
    expect(matches.resolveOutcomes).toBe(resolveOutcomes);
  });
});

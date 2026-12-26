import { DB } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BblSkillSourceInferenceService } from '../advancements/bbl-skill-source-inference.service';
import { ConfirmedAdvancementOrderRecheckService } from '../advancements/confirmed-advancement-order-recheck.service';
import { UnspentSppDecisionService } from '../advancements/unspent-spp-decision.service';
import { SppAdjustmentsService } from './spp-adjustments.service';
import { SppForcedRateService } from './spp-forced-rate.service';
import { SppOngoingEstimateService } from './spp-ongoing-estimate.service';
import { SppTotalsService } from './spp-totals.service';

interface Harness {
  service: SppAdjustmentsService;
  db: MockDbResult;
  totals: MockProxy<SppTotalsService>;
  forcedRate: MockProxy<SppForcedRateService>;
  ongoing: MockProxy<SppOngoingEstimateService>;
  unspent: MockProxy<UnspentSppDecisionService>;
  skillSources: MockProxy<BblSkillSourceInferenceService>;
  recheck: MockProxy<ConfirmedAdvancementOrderRecheckService>;
}

async function makeService(db: MockDbResult): Promise<Harness> {
  const totals = mock<SppTotalsService>();
  const forcedRate = mock<SppForcedRateService>();
  const ongoing = mock<SppOngoingEstimateService>();
  ongoing.estimateForPlayers.mockResolvedValue(new Map());
  const unspent = mock<UnspentSppDecisionService>();
  unspent.decide.mockResolvedValue(new Map());
  const skillSources = mock<BblSkillSourceInferenceService>();
  const recheck = mock<ConfirmedAdvancementOrderRecheckService>();
  recheck.recheck.mockResolvedValue([]);
  const moduleRef = await Test.createTestingModule({
    providers: [
      SppAdjustmentsService,
      { provide: DB, useValue: db.db },
      { provide: SppTotalsService, useValue: totals },
      { provide: SppForcedRateService, useValue: forcedRate },
      { provide: SppOngoingEstimateService, useValue: ongoing },
      { provide: UnspentSppDecisionService, useValue: unspent },
      { provide: BblSkillSourceInferenceService, useValue: skillSources },
      { provide: ConfirmedAdvancementOrderRecheckService, useValue: recheck },
    ],
  }).compile();
  return {
    service: moduleRef.get(SppAdjustmentsService),
    db,
    totals,
    forcedRate,
    ongoing,
    unspent,
    skillSources,
    recheck,
  };
}

/** The `set(...)` payload of each update, in call order. */
function writtenValues(db: MockDbResult, fromChain: number): unknown[] {
  return db.chains.slice(fromChain).map((chain) => firstCallArg(chain.set));
}

describe('SppAdjustmentsService.syncScrapedAdjustments', () => {
  it('stores the clamped gap and rebuilds spp_total from the era-correct sum', async () => {
    // Scraped 20, forced-rate replay explains 16 → adjustment 4; the
    // era-correct sum is 22, so spp_total becomes 26.
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 22]]));
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map([[1, 16]]));

    const result = await h.service.syncScrapedAdjustments({
      players: [{ playerId: 1, scrapedTotal: 20 }],
    });

    expect(result).toEqual({ updatedPlayerIds: [1] });
    expect(writtenValues(h.db, 0)).toEqual([
      { sppAdjustment: 4, sppTotal: 26, unspentSpp: null },
    ]);
  });

  it('clamps a negative gap to 0 rather than storing it', async () => {
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 30]]));
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map([[1, 25]]));

    await h.service.syncScrapedAdjustments({
      players: [{ playerId: 1, scrapedTotal: 20 }],
    });

    expect(writtenValues(h.db, 0)).toEqual([
      { sppAdjustment: 0, sppTotal: 30, unspentSpp: null },
    ]);
  });

  it('leaves the adjustment NULL when no total was scraped, still refreshing spp_total', async () => {
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 9]]));
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map([[1, 9]]));

    await h.service.syncScrapedAdjustments({
      players: [{ playerId: 1, scrapedTotal: null }],
    });

    expect(writtenValues(h.db, 0)).toEqual([
      { sppAdjustment: null, sppTotal: 9, unspentSpp: null },
    ]);
  });

  it('groups players sharing an adjustment and total into one update', async () => {
    const h = await makeService(mockDb([{ id: 1 }, { id: 2 }]));
    h.totals.totalsForPlayers.mockResolvedValue(
      new Map([
        [1, 10],
        [2, 10],
      ]),
    );
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(
      new Map([
        [1, 10],
        [2, 10],
      ]),
    );

    const result = await h.service.syncScrapedAdjustments({
      players: [
        { playerId: 1, scrapedTotal: 12 },
        { playerId: 2, scrapedTotal: 12 },
      ],
    });

    expect(result).toEqual({ updatedPlayerIds: [1, 2] });
    expect(h.db.chains).toHaveLength(1);
    expect(
      extractAllFilterValues(firstCallArg(defined(h.db.chains[0]).where)),
    ).toEqual([1, 2]);
  });

  it('keeps the last entry for a repeated player id', async () => {
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 0]]));
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map([[1, 0]]));

    await h.service.syncScrapedAdjustments({
      players: [
        { playerId: 1, scrapedTotal: 3 },
        { playerId: 1, scrapedTotal: 7 },
      ],
    });

    expect(h.totals.totalsForPlayers).toHaveBeenCalledWith([1]);
    expect(writtenValues(h.db, 0)).toEqual([
      { sppAdjustment: 7, sppTotal: 7, unspentSpp: null },
    ]);
  });

  it('issues no query for an empty player list', async () => {
    const h = await makeService(mockDb());

    expect(await h.service.syncScrapedAdjustments({ players: [] })).toEqual({
      updatedPlayerIds: [],
    });
    expect(h.db.chains).toHaveLength(0);
    expect(h.totals.totalsForPlayers).not.toHaveBeenCalled();
  });

  it('issues every grouped update inside one transaction', async () => {
    // The write-back spans one UPDATE per distinct written value; they must
    // all land or none of them, so applyWrites runs them in a transaction.
    const h = await makeService(mockDb([{ id: 1 }], [{ id: 2 }]));
    h.totals.totalsForPlayers.mockResolvedValue(
      new Map([
        [1, 10],
        [2, 10],
      ]),
    );
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(
      new Map([
        [1, 10],
        [2, 10],
      ]),
    );

    const result = await h.service.syncScrapedAdjustments({
      players: [
        { playerId: 1, scrapedTotal: 12 },
        { playerId: 2, scrapedTotal: 15 },
      ],
    });

    expect(result).toEqual({ updatedPlayerIds: [1, 2] });
    expect(h.db.transaction).toHaveBeenCalledTimes(1);
    // Both distinct writes were issued, and only from inside the callback.
    expect(h.db.chains).toHaveLength(2);
  });

  it('propagates a failing transaction rather than reporting a partial write', async () => {
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 10]]));
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map([[1, 10]]));
    h.db.transaction.mockRejectedValue(new Error('connection lost'));

    await expect(
      h.service.syncScrapedAdjustments({
        players: [{ playerId: 1, scrapedTotal: 12 }],
      }),
    ).rejects.toThrow('connection lost');
  });

  it('treats a player missing from either sum map as contributing 0', async () => {
    // Neither map has an entry for player 1, exercising the `?? 0`
    // fallbacks for both the era-correct sum and the forced-rate sum.
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map());
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map());

    await h.service.syncScrapedAdjustments({
      players: [{ playerId: 1, scrapedTotal: 5 }],
    });

    expect(writtenValues(h.db, 0)).toEqual([
      { sppAdjustment: 5, sppTotal: 5, unspentSpp: null },
    ]);
  });
});

describe('SppAdjustmentsService.syncReportedAdjustments', () => {
  it('stores the clamped gap and the corrected total, unchanged from before when nothing is ongoing', async () => {
    // query 0: the reported totals select; query 1: the update. No ongoing
    // estimate (the mock default resolves an empty map), so correctedTotal
    // collapses to max(importedSum, reported) = reported here.
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 17]]));

    const result = await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20 }],
    });

    expect(result.updatedPlayerIds).toEqual([1]);
    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 3, sppTotal: 20, unspentSpp: null },
    ]);
  });

  it('clamps a reported total below the event sum to 0, and the corrected total up to the event sum', async () => {
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 17]]));

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 10 }],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 0, sppTotal: 17, unspentSpp: null },
    ]);
  });

  it('groups players sharing an adjustment and corrected total into one update', async () => {
    // Grouping is keyed on BOTH written fields, so the two players share
    // identical reported/imported-sum inputs to land in the same group.
    const h = await makeService(
      mockDb(
        [
          { id: 1, name: 'Karcheres' },
          { id: 2, name: 'Fenriz' },
        ],
        [{ id: 1 }, { id: 2 }],
      ),
    );
    h.totals.totalsForPlayers.mockResolvedValue(
      new Map([
        [1, 6],
        [2, 6],
      ]),
    );

    const result = await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 8 },
        { playerId: 2, reportedSppTotal: 8 },
      ],
    });

    expect(result.updatedPlayerIds).toEqual([1, 2]);
    expect(h.db.chains).toHaveLength(2);
    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 2, sppTotal: 8, unspentSpp: null },
    ]);
    expect(h.db.transaction).toHaveBeenCalledTimes(1);
  });

  it('computes an independent corrected total and adjustment for each player in a batch', async () => {
    // Edge case: differing reported/importedSum/estimatedOngoing combinations
    // per player must not cross-contaminate each other's written values.
    // Player 1 repeats the reported-20 / imported-8 / ongoing-9 case the
    // "subtracts the ongoing-competition estimate" test asserts on its own,
    // next to two players with different shapes.
    const h = await makeService(
      mockDb(
        [
          { id: 1, name: 'Karcheres' },
          { id: 2, name: 'Fenriz' },
          { id: 3, name: 'Grod' },
        ],
        [{ id: 1 }],
        [{ id: 2 }],
        [{ id: 3 }],
      ),
    );
    h.totals.totalsForPlayers.mockResolvedValue(
      new Map([
        [1, 8],
        [2, 15],
        [3, 10],
      ]),
    );
    h.ongoing.estimateForPlayers.mockResolvedValue(
      new Map([
        [1, 9],
        [3, 25],
      ]),
    );

    await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 20 },
        { playerId: 2, reportedSppTotal: 15 },
        { playerId: 3, reportedSppTotal: 30 },
      ],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 3, sppTotal: 11, unspentSpp: null },
      { sppAdjustment: 0, sppTotal: 15, unspentSpp: null },
      { sppAdjustment: 0, sppTotal: 10, unspentSpp: null },
    ]);
  });

  it('issues no query for an empty id list', async () => {
    const h = await makeService(mockDb());

    const result = await h.service.syncReportedAdjustments({ players: [] });

    expect(result.updatedPlayerIds).toEqual([]);
    expect(h.db.chains).toHaveLength(0);
  });

  it('treats a reported total of 0 and a missing event sum as 0', async () => {
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map());

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 0 }],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 0, sppTotal: 0, unspentSpp: null },
    ]);
  });

  it('subtracts the ongoing-competition estimate before measuring the gap, and writes the corrected total', async () => {
    // TP reports 20; imported events explain 8; 3 touchdowns in an ongoing
    // competition explain another 9 → correctedTotal = max(8, 20-9) = 11,
    // adjustment = max(0, 11-8) = 3, so spp_total becomes 11, not the
    // reported 20.
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 8]]));
    h.ongoing.estimateForPlayers.mockResolvedValue(new Map([[1, 9]]));

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20 }],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 3, sppTotal: 11, unspentSpp: null },
    ]);
  });

  it('clamps the corrected total to the imported sum exactly when the estimate accounts for precisely the gap', async () => {
    // Edge case: reported - estimatedOngoing lands exactly on importedSum
    // (20 - 12 = 8 = importedSum), so correctedTotal = importedSum exactly
    // and adjustment clamps to 0, but the write still happens (absolute set).
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 8]]));
    h.ongoing.estimateForPlayers.mockResolvedValue(new Map([[1, 12]]));

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20 }],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 0, sppTotal: 8, unspentSpp: null },
    ]);
  });

  it('clamps the corrected total to the imported sum, never below it, when the estimate overshoots the gap', async () => {
    // Edge case: like a negative gap clamping to 0, but here the estimate
    // is bigger than the whole gap (reported - estimatedOngoing =
    // 20 - 30 = -10 < importedSum), so correctedTotal clamps up to
    // importedSum rather than dropping below the confirmed-imported figure,
    // and the adjustment is written as an explicit 0 (an absolute write, so
    // a previously-recorded wrong value is cleared).
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 8]]));
    h.ongoing.estimateForPlayers.mockResolvedValue(new Map([[1, 30]]));

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20 }],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 0, sppTotal: 8, unspentSpp: null },
    ]);
  });

  it('passes each player its own career counts to the estimator', async () => {
    const careerCounts = {
      touchdown: 12,
      completion: 0,
      interception: 0,
      mvp_award: 0,
      casualty: 0,
    };
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 20]]));

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20, careerCounts }],
    });

    expect(h.ongoing.estimateForPlayers).toHaveBeenCalledWith([
      { playerId: 1, careerCounts },
    ]);
  });

  it('treats a player with no estimate as having none', async () => {
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 17]]));
    h.ongoing.estimateForPlayers.mockResolvedValue(new Map());

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20 }],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 3, sppTotal: 20, unspentSpp: null },
    ]);
  });

  it('reports every player left with a nonzero adjustment, biggest first', async () => {
    const h = await makeService(
      mockDb(
        [
          { id: 1, name: 'Karcheres' },
          { id: 2, name: 'Fenriz' },
          { id: 3, name: 'Grod' },
        ],
        [{ id: 1 }],
        [{ id: 2 }],
        [{ id: 3 }],
      ),
    );
    h.totals.totalsForPlayers.mockResolvedValue(
      new Map([
        [1, 17],
        [2, 20],
        [3, 5],
      ]),
    );

    const result = await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 20 },
        { playerId: 2, reportedSppTotal: 30 },
        { playerId: 3, reportedSppTotal: 5 },
      ],
    });

    expect(result.nonzeroAdjustments).toEqual([
      { playerId: 2, name: 'Fenriz', adjustment: 10, hadCareerCounts: false },
      { playerId: 1, name: 'Karcheres', adjustment: 3, hadCareerCounts: false },
    ]);
  });

  it('flags whether TP career counts were available for each reported player', async () => {
    const careerCounts = {
      touchdown: 4,
      completion: 0,
      interception: 0,
      mvp_award: 0,
      casualty: 0,
    };
    const h = await makeService(
      mockDb(
        [
          { id: 1, name: 'Karcheres' },
          { id: 2, name: 'Fenriz' },
        ],
        [{ id: 1 }],
        [{ id: 2 }],
      ),
    );
    h.totals.totalsForPlayers.mockResolvedValue(
      new Map([
        [1, 17],
        [2, 20],
      ]),
    );

    const result = await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 20, careerCounts },
        { playerId: 2, reportedSppTotal: 30 },
      ],
    });

    expect(result.nonzeroAdjustments).toEqual([
      { playerId: 2, name: 'Fenriz', adjustment: 10, hadCareerCounts: false },
      { playerId: 1, name: 'Karcheres', adjustment: 3, hadCareerCounts: true },
    ]);
  });

  it('reports an empty summary when nothing is left unexplained', async () => {
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 20]]));

    const result = await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20 }],
    });

    expect(result.nonzeroAdjustments).toEqual([]);
  });

  it('keeps the last entry for a repeated player id', async () => {
    const careerCounts = {
      touchdown: 9,
      completion: 0,
      interception: 0,
      mvp_award: 0,
      casualty: 0,
    };
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 20]]));

    await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 20 },
        { playerId: 1, reportedSppTotal: 20, careerCounts },
      ],
    });

    expect(h.ongoing.estimateForPlayers).toHaveBeenCalledWith([
      { playerId: 1, careerCounts },
    ]);
  });

  it('skips an entry with no reported total without looking it up', async () => {
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 5]]));

    const result = await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 5 }, { playerId: 2 }],
    });

    expect(result.updatedPlayerIds).toEqual([1]);
    expect(h.totals.totalsForPlayers).toHaveBeenCalledWith([1]);
  });

  it('drops an earlier reported total when the last entry has none', async () => {
    const h = await makeService(mockDb());

    const result = await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 9 }, { playerId: 1 }],
    });

    expect(result.updatedPlayerIds).toEqual([]);
    expect(h.db.chains).toHaveLength(0);
  });

  it('issues no query when no entry carries a reported total', async () => {
    const h = await makeService(mockDb());

    const result = await h.service.syncReportedAdjustments({
      players: [{ playerId: 1 }],
    });

    expect(result).toEqual({
      updatedPlayerIds: [],
      nonzeroAdjustments: [],
      orderProblems: [],
    });
    expect(h.db.chains).toHaveLength(0);
  });

  it('returns early when none of the requested players exists', async () => {
    const h = await makeService(mockDb([]));

    const result = await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 5 }],
    });

    expect(result).toEqual({
      updatedPlayerIds: [],
      nonzeroAdjustments: [],
      orderProblems: [],
    });
    expect(h.totals.totalsForPlayers).not.toHaveBeenCalled();
  });

  it('measures against the payload total, whatever the stored column holds', async () => {
    // The select returns only id and name: the stored spp_total is never
    // read, so a re-run with the same payload writes the same values.
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 17]]));

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 20 }],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 3, sppTotal: 20, unspentSpp: null },
    ]);
  });

  it('keeps the last reported total for a repeated player id', async () => {
    const h = await makeService(
      mockDb([{ id: 1, name: 'Karcheres' }], [{ id: 1 }]),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 0]]));

    await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 4 },
        { playerId: 1, reportedSppTotal: 9 },
      ],
    });

    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 9, sppTotal: 9, unspentSpp: null },
    ]);
  });
});

describe('SppAdjustmentsService unspent SPP', () => {
  it("pairs BBL's unspent figure with the bracketed total from the same page", async () => {
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 22]]));
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map([[1, 16]]));
    h.unspent.decide.mockResolvedValue(new Map([[1, 3]]));

    await h.service.syncScrapedAdjustments({
      players: [{ playerId: 1, scrapedTotal: 20, reportedUnspentSpp: 3 }],
    });

    expect(h.unspent.decide).toHaveBeenCalledWith([
      {
        playerId: 1,
        sppTotal: 26,
        snapshot: { unspentSpp: 3, snapshotSppTotal: 20 },
      },
    ]);
    expect(writtenValues(h.db, 0)).toEqual([
      { sppAdjustment: 4, sppTotal: 26, unspentSpp: 3 },
    ]);
  });

  it('sends no BBL snapshot without both figures', async () => {
    const h = await makeService(mockDb([{ id: 1 }, { id: 2 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map());
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map());

    await h.service.syncScrapedAdjustments({
      players: [
        { playerId: 1, scrapedTotal: null, reportedUnspentSpp: 3 },
        { playerId: 2, scrapedTotal: 5 },
      ],
    });

    expect(h.unspent.decide).toHaveBeenCalledWith([
      { playerId: 1, sppTotal: 0, snapshot: undefined },
      { playerId: 2, sppTotal: 5, snapshot: undefined },
    ]);
  });

  it("sends TP's snapshot with the corrected total, the last entry winning", async () => {
    const h = await makeService(mockDb([{ id: 1, name: 'Grim' }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 12]]));
    h.unspent.decide.mockResolvedValue(new Map([[1, 4]]));
    const snapshot = { unspentSpp: 4, snapshotSppTotal: 12 };

    await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 12 },
        { playerId: 1, reportedSppTotal: 12, unspentSppSnapshot: snapshot },
      ],
    });

    expect(h.unspent.decide).toHaveBeenCalledWith([
      { playerId: 1, sppTotal: 12, snapshot },
    ]);
    expect(writtenValues(h.db, 1)).toEqual([
      { sppAdjustment: 0, sppTotal: 12, unspentSpp: 4 },
    ]);
  });

  it('drops an earlier TP snapshot when the last entry has none', async () => {
    const h = await makeService(mockDb([{ id: 1, name: 'Grim' }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 12]]));

    await h.service.syncReportedAdjustments({
      players: [
        {
          playerId: 1,
          reportedSppTotal: 12,
          unspentSppSnapshot: { unspentSpp: 4, snapshotSppTotal: 12 },
        },
        { playerId: 1, reportedSppTotal: 12 },
      ],
    });

    expect(h.unspent.decide).toHaveBeenCalledWith([
      { playerId: 1, sppTotal: 12, snapshot: undefined },
    ]);
  });

  it('splits players that differ only in unspent SPP into separate updates', async () => {
    const h = await makeService(mockDb([{ id: 1 }], [{ id: 2 }]));
    h.totals.totalsForPlayers.mockResolvedValue(
      new Map([
        [1, 10],
        [2, 10],
      ]),
    );
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(
      new Map([
        [1, 10],
        [2, 10],
      ]),
    );
    h.unspent.decide.mockResolvedValue(
      new Map([
        [1, 0],
        [2, null],
      ]),
    );

    const result = await h.service.syncScrapedAdjustments({
      players: [
        { playerId: 1, scrapedTotal: 10 },
        { playerId: 2, scrapedTotal: 10 },
      ],
    });

    expect(h.db.chains).toHaveLength(2);
    expect(result.updatedPlayerIds).toEqual([1, 2]);
  });
});

describe('SppAdjustmentsService skill sources', () => {
  it('infers BBL skill sources from the same snapshots, before deciding unspent SPP', async () => {
    const h = await makeService(mockDb([{ id: 1 }, { id: 2 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map());
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map());

    await h.service.syncScrapedAdjustments({
      players: [
        { playerId: 1, scrapedTotal: 20, reportedUnspentSpp: 3 },
        { playerId: 2, scrapedTotal: null, reportedUnspentSpp: 5 },
      ],
    });

    expect(h.skillSources.inferSources).toHaveBeenCalledWith(
      new Map([[1, { unspentSpp: 3, snapshotSppTotal: 20 }]]),
    );
    expect(
      h.skillSources.inferSources.mock.invocationCallOrder[0],
    ).toBeLessThan(defined(h.unspent.decide.mock.invocationCallOrder[0]));
  });

  it('does not infer skill sources in the TP sync', async () => {
    const h = await makeService(mockDb([{ id: 1, name: 'Grim' }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map([[1, 12]]));

    await h.service.syncReportedAdjustments({
      players: [
        {
          playerId: 1,
          reportedSppTotal: 12,
          unspentSppSnapshot: { unspentSpp: 4, snapshotSppTotal: 12 },
        },
      ],
    });

    expect(h.skillSources.inferSources).not.toHaveBeenCalled();
  });
});

describe('SppAdjustmentsService confirmed order recheck', () => {
  const problem = {
    playerId: 1,
    name: 'Karcheres',
    problem:
      "this order cannot cost exactly the 14 SPP reported as spent under any rules set of the player's era",
  };

  it('rechecks the players the TP sync wrote and returns their order problems', async () => {
    const h = await makeService(
      mockDb(
        [
          { id: 1, name: 'Karcheres' },
          { id: 2, name: 'Other' },
        ],
        [{ id: 2 }, { id: 1 }],
      ),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map());
    h.recheck.recheck.mockResolvedValue([problem]);

    const result = await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 20 },
        { playerId: 2, reportedSppTotal: 20 },
      ],
    });

    expect(h.recheck.recheck).toHaveBeenCalledWith([1, 2]);
    expect(result.orderProblems).toEqual([problem]);
  });

  it('rechecks only the players the update reports as written', async () => {
    const h = await makeService(
      mockDb(
        [
          { id: 1, name: 'Karcheres' },
          { id: 2, name: 'Other' },
        ],
        [{ id: 1 }],
      ),
    );
    h.totals.totalsForPlayers.mockResolvedValue(new Map());

    await h.service.syncReportedAdjustments({
      players: [
        { playerId: 1, reportedSppTotal: 20 },
        { playerId: 2, reportedSppTotal: 20 },
      ],
    });

    expect(h.recheck.recheck).toHaveBeenCalledWith([1]);
  });

  it('rechecks nothing when the TP sync writes nothing', async () => {
    const h = await makeService(mockDb([]));

    await h.service.syncReportedAdjustments({
      players: [{ playerId: 1, reportedSppTotal: 5 }],
    });

    expect(h.recheck.recheck).not.toHaveBeenCalled();
  });

  it('does not recheck in the BBL sync', async () => {
    const h = await makeService(mockDb([{ id: 1 }]));
    h.totals.totalsForPlayers.mockResolvedValue(new Map());
    h.forcedRate.forcedRateSumsForPlayers.mockResolvedValue(new Map());

    const result = await h.service.syncScrapedAdjustments({
      players: [{ playerId: 1, scrapedTotal: 20 }],
    });

    expect(h.recheck.recheck).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('orderProblems');
  });
});

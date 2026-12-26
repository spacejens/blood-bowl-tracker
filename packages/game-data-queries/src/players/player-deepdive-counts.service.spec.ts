import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import {
  CASUALTY_CAUSED_TYPES,
  CATCH_TYPES,
  COMPLETION_TYPES,
  DEFLECTION_TYPES,
  FOUL_TYPES,
  INTERCEPTION_TYPES,
  MVP_AWARD_TYPES,
  SERIOUS_INJURY_CAUSED_TYPES,
  SERIOUS_INJURY_SUFFERED_TYPES,
  THROW_TEAM_MATE_TYPES,
  TOUCHDOWN_TYPES,
} from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MatchEventCountsService } from '../shared/match-event-counts.service';
import { PlayerDeepdiveCountsService } from './player-deepdive-counts.service';

describe('PlayerDeepdiveCountsService', () => {
  let service: PlayerDeepdiveCountsService;
  let matchEventCounts: MockProxy<MatchEventCountsService>;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerDeepdiveCountsService,
        { provide: MatchEventCountsService, useValue: matchEventCounts },
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(PlayerDeepdiveCountsService);
    return { db, chains };
  }

  beforeEach(() => {
    matchEventCounts = mock<MatchEventCountsService>();
    matchEventCounts.countMatchEventsForPlayer.mockResolvedValue(0);
  });

  describe('getDeepdiveCategoryCounts', () => {
    const simpleLabels = [
      'MVP awards',
      'Touchdowns scored',
      'Completions',
      'Interceptions',
      'Deflections',
      'Team-mates thrown',
      'Successful catches',
    ];
    /** Query order: casualty total/serious/killed, foul total/serious/killed. */
    const DB_COUNTS = 6;

    it('groups the simple categories, the casualty breakdown and the foul breakdown', async () => {
      const simpleCounts = [2, 5, 3, 1, 4, 8, 9];
      const dbCounts = [6, 2, 1, 7, 3, 2];
      matchEventCounts.countMatchEventsForPlayer.mockImplementation(() =>
        Promise.resolve(
          defined(
            simpleCounts[
              matchEventCounts.countMatchEventsForPlayer.mock.calls.length - 1
            ],
          ),
        ),
      );
      const { db } = await build(...dbCounts.map((n) => [{ count: n }]));

      await expect(service.getDeepdiveCategoryCounts(1)).resolves.toEqual({
        simple: simpleLabels.map((label, i) => ({
          label,
          count: simpleCounts[i],
        })),
        casualties: { total: 6, seriousInjuries: 2, killed: 1 },
        fouls: { total: 7, seriousInjuries: 3, killed: 2 },
      });
      expect(db.select).toHaveBeenCalledTimes(DB_COUNTS);
      expect(matchEventCounts.countMatchEventsForPlayer).toHaveBeenCalledTimes(
        7,
      );
    });

    it('returns zeroes throughout for a player with no events', async () => {
      await build(...Array.from({ length: DB_COUNTS }, () => [{ count: 0 }]));

      await expect(service.getDeepdiveCategoryCounts(1)).resolves.toEqual({
        simple: simpleLabels.map((label) => ({ label, count: 0 })),
        casualties: { total: 0, seriousInjuries: 0, killed: 0 },
        fouls: { total: 0, seriousInjuries: 0, killed: 0 },
      });
    });

    it('binds each simple category to its own type-set selector, in order', async () => {
      // A transposition of two entries would leave the tests above green (they
      // only check counts), so this test pins the selector each call carried.
      const expectedTypeSets = [
        MVP_AWARD_TYPES,
        TOUCHDOWN_TYPES,
        COMPLETION_TYPES,
        INTERCEPTION_TYPES,
        DEFLECTION_TYPES,
        THROW_TEAM_MATE_TYPES,
        CATCH_TYPES,
      ];
      await build(...Array.from({ length: DB_COUNTS }, () => [{ count: 0 }]));

      await service.getDeepdiveCategoryCounts(1);

      expectedTypeSets.forEach((types, index) => {
        expect(
          matchEventCounts.countMatchEventsForPlayer,
        ).toHaveBeenNthCalledWith(index + 1, {
          playerId: 1,
          selector: { role: 'acting', types },
        });
      });
    });

    it('counts casualty total/serious-injuries and fouls.total as direct acting-type filters, unjoined', async () => {
      // These three go through `countActingEvents`: a direct `match_events`
      // filter with playerId first, then the type list — no join, unlike the
      // simple-category queries above, which go through the injected
      // MatchEventCountsService. `casualties.killed` (chains[2]) is covered
      // separately — see the `countDeathOutcome` test below.
      const { chains } = await build(
        ...Array.from({ length: DB_COUNTS }, () => [{ count: 0 }]),
      );

      await service.getDeepdiveCategoryCounts(1);

      const casualtyTotal = defined(chains[0]);
      const seriousInjuries = defined(chains[1]);
      const foulTotal = defined(chains[3]);
      expect(extractAllFilterValues(firstCallArg(casualtyTotal.where))).toEqual(
        [1, ...CASUALTY_CAUSED_TYPES],
      );
      expect(
        extractAllFilterValues(firstCallArg(seriousInjuries.where)),
      ).toEqual([1, ...SERIOUS_INJURY_CAUSED_TYPES]);
      expect(extractAllFilterValues(firstCallArg(foulTotal.where))).toEqual([
        1,
        ...FOUL_TYPES,
      ]);
      expect(casualtyTotal.innerJoin).not.toHaveBeenCalled();
      expect(seriousInjuries.innerJoin).not.toHaveBeenCalled();
      expect(foulTotal.innerJoin).not.toHaveBeenCalled();
    });

    it('counts casualties.killed via countDeathOutcome: a confirmed death, a prevented death, or an unpaired death action, unjoined', async () => {
      // Mirrors killFilter's own death branch exactly, so this count and the
      // Kills list's death-side rows agree by construction (see
      // PlayerDeepdiveCategoryCounts's doc comment).
      const { chains } = await build(
        ...Array.from({ length: DB_COUNTS }, () => [{ count: 0 }]),
      );

      await service.getDeepdiveCategoryCounts(1);

      const query = defined(chains[2]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual([
        1,
        'death',
        'death',
        'casualty_avoided',
        'death',
      ]);
      expect(query.innerJoin).not.toHaveBeenCalled();
    });

    it('counts fouls.seriousInjuries and fouls.killed via countFoulOutcome, matching a confirmed or prevented outcome, unjoined', async () => {
      const { chains } = await build(
        ...Array.from({ length: DB_COUNTS }, () => [{ count: 0 }]),
      );

      await service.getDeepdiveCategoryCounts(1);

      // fouls.seriousInjuries: actingPlayerId, actionType = 'foul', then the
      // OR of (consequenceType IN severities) and (consequenceType =
      // 'casualty_avoided' AND consequenceAvoidedSeverity IN severities).
      // Asserting on SERIOUS_INJURY_SUFFERED_TYPES here (rather than a
      // literal consequenceType) pins the exact filter values, since real
      // foul-caused serious injuries are recorded under niggling_injury,
      // miss_next_game, or a stat_reduction_* consequence — never the
      // literal 'serious_injury', which the imported data never uses for a
      // foul-caused injury.
      const seriousInjuries = defined(chains[4]);
      const killed = defined(chains[5]);
      expect(
        extractAllFilterValues(firstCallArg(seriousInjuries.where)),
      ).toEqual([
        1,
        'foul',
        ...SERIOUS_INJURY_SUFFERED_TYPES,
        'casualty_avoided',
        ...SERIOUS_INJURY_SUFFERED_TYPES,
      ]);
      expect(extractAllFilterValues(firstCallArg(killed.where))).toEqual([
        1,
        'foul',
        'death',
        'casualty_avoided',
        'death',
      ]);
      expect(seriousInjuries.innerJoin).not.toHaveBeenCalled();
      expect(killed.innerJoin).not.toHaveBeenCalled();
    });
  });
});

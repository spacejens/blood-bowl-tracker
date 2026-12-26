import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { SETTLED_BOUNTY_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { LikePatternService } from '../shared/like-pattern.service';
import { BountiesQueriesService } from './bounties-queries.service';

/** Every raw string chunk in a captured SQL condition tree (an ilike pattern). */
function rawChunks(node: unknown): unknown[] {
  if (typeof node === 'string') return [node];
  if (typeof node === 'object' && node !== null && 'queryChunks' in node) {
    return (node.queryChunks as unknown[]).flatMap(rawChunks);
  }
  return [];
}

const detail = {
  id: 7,
  playerId: 2,
  payingTeamEraId: 3,
  amount: 50000,
  reason: 'Killed our thrower',
  outcome: 'active',
  settledAt: null,
  claimingTeamEraId: null,
  claimingPlayerId: null,
  claimingMatchId: null,
  announcementMessageId: null,
  createdAt: new Date('2026-01-01'),
};

describe('BountiesQueriesService', () => {
  let service: BountiesQueriesService;

  async function build(
    ...rowsPerQuery: unknown[][]
  ): Promise<{ chains: QueryChain[] }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesQueriesService,
        LikePatternService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(BountiesQueriesService);
    return { chains };
  }

  describe('findById', () => {
    it('returns the bounty with that id', async () => {
      const { chains } = await build([detail]);

      await expect(service.findById(7)).resolves.toEqual(detail);
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        7,
      );
    });

    it('returns undefined when no bounty has that id', async () => {
      await build([]);

      await expect(service.findById(99)).resolves.toBeUndefined();
    });
  });

  describe('findByPlayer', () => {
    it("returns the player's bounties in the order the query sorts them", async () => {
      const second = { ...detail, id: 8 };
      const { chains } = await build([detail, second]);

      await expect(service.findByPlayer(2)).resolves.toEqual([detail, second]);
      const query = defined(chains[0]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(2);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });

    it('returns an empty list for a player with no bounties', async () => {
      await build([]);

      await expect(service.findByPlayer(3)).resolves.toEqual([]);
    });
  });

  const labelled = {
    id: 7,
    playerId: 2,
    playerName: 'Grim',
    payingTeamName: 'Reavers',
    amount: 50000,
    reason: 'Killed our thrower',
    outcome: 'active',
  };

  describe('searchActiveByPlayerNamePrefix', () => {
    it('returns active bounties whose player name starts with the escaped prefix', async () => {
      const { chains } = await build([labelled]);

      await expect(
        service.searchActiveByPlayerNamePrefix('G_', 25),
      ).resolves.toEqual([labelled]);
      const query = defined(chains[0]);
      const where = firstCallArg(query.where);
      expect(extractAllFilterValues(where)).toContain('active');
      expect(rawChunks(where)).toContain('G\\_%');
      expect(query.orderBy).toHaveBeenCalledTimes(1);
      expect(query.limit).toHaveBeenCalledWith(25);
      expect(query.innerJoin).toHaveBeenCalledTimes(1);
      expect(query.leftJoin).toHaveBeenCalledTimes(2);
    });
  });

  describe('findLabelledById', () => {
    it('returns the labelled bounty with that id', async () => {
      const { chains } = await build([labelled]);

      await expect(service.findLabelledById(7)).resolves.toEqual(labelled);
      const query = defined(chains[0]);
      expect(extractFilterValues(firstCallArg(query.where))).toBe(7);
      expect(query.innerJoin).toHaveBeenCalledTimes(1);
      expect(query.leftJoin).toHaveBeenCalledTimes(2);
    });

    it('returns undefined when no bounty has that id', async () => {
      await build([]);

      await expect(service.findLabelledById(99)).resolves.toBeUndefined();
    });
  });

  describe('findTeamEraId', () => {
    it("returns the id of the team's team era in that era", async () => {
      const { chains } = await build([{ id: 12 }]);

      await expect(
        service.findTeamEraId({ teamId: 4, eraId: 5 }),
      ).resolves.toBe(12);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual(expect.arrayContaining([4, 5]));
    });

    it('returns undefined when the team has no team era in that era', async () => {
      await build([]);

      await expect(
        service.findTeamEraId({ teamId: 4, eraId: 5 }),
      ).resolves.toBeUndefined();
    });
  });

  describe('findActiveByPlayer', () => {
    const active = {
      id: 7,
      amount: 50000,
      reason: 'Killed our thrower',
      payingTeamId: 4,
      payingTeamName: 'Reavers',
    };

    it("returns the player's active bounties with their paying team, sorted", async () => {
      const { chains } = await build([active]);

      await expect(service.findActiveByPlayer(2)).resolves.toEqual([active]);
      const query = defined(chains[0]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toEqual(
        expect.arrayContaining([2, 'active']),
      );
      expect(query.leftJoin).toHaveBeenCalledTimes(2);
      expect(query.innerJoin).not.toHaveBeenCalled();
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });

    it('returns a bounty with no paying team, its team fields null', async () => {
      const payerless = { ...active, payingTeamId: null, payingTeamName: null };
      await build([payerless]);

      await expect(service.findActiveByPlayer(2)).resolves.toEqual([payerless]);
    });
  });

  describe('findAnnouncementMessageId', () => {
    it("returns the id held by the player's most recent bounty that has one", async () => {
      const { chains } = await build([{ announcementMessageId: '111' }]);

      await expect(service.findAnnouncementMessageId(2)).resolves.toBe('111');
      const query = defined(chains[0]);
      expect(extractAllFilterValues(firstCallArg(query.where))).toContain(2);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
      expect(query.limit).toHaveBeenCalledWith(1);
    });

    it('returns undefined when no bounty of the player holds one', async () => {
      await build([]);

      await expect(
        service.findAnnouncementMessageId(2),
      ).resolves.toBeUndefined();
    });
  });

  describe('findDeepdiveSummary', () => {
    it("returns the player's active and settled bounties, leaving out removed ones", async () => {
      const row = {
        amount: 50000,
        outcome: 'active',
        settledAt: null,
        announcementMessageId: '111',
        settlementMessageId: null,
      };
      const { chains } = await build([row]);

      await expect(service.findDeepdiveSummary(2)).resolves.toEqual([row]);
      const query = defined(chains[0]);
      const where = firstCallArg(query.where);
      expect(extractAllFilterValues(where)).toEqual(
        expect.arrayContaining([2, 'active', ...SETTLED_BOUNTY_OUTCOMES]),
      );
      expect(extractAllFilterValues(where)).not.toContain('removed');
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });
  });

  const settled = {
    id: 7,
    amount: 50000,
    reason: 'Killed our thrower',
    payingTeamId: 4,
    payingTeamName: 'Reavers',
    outcome: 'claimed',
    claimingTeamEraId: 9,
    claimingPlayerId: 3,
    settlementMessageId: '555',
  };

  describe('findSettledAt', () => {
    it("returns the player's bounties settled at that instant, in a settled outcome", async () => {
      const settledAt = new Date('2026-02-01T10:00:00Z');
      const { chains } = await build([settled]);

      await expect(
        service.findSettledAt({ playerId: 2, settledAt }),
      ).resolves.toEqual([settled]);
      const query = defined(chains[0]);
      const where = firstCallArg(query.where);
      expect(extractAllFilterValues(where)).toEqual(
        expect.arrayContaining([
          2,
          settledAt,
          'claimed',
          'killed',
          'escaped_retired',
          'escaped_era_ended',
        ]),
      );
      expect(extractJoinColumns(where)).toEqual(
        expect.arrayContaining([
          'bounties.player_id',
          'bounties.settled_at',
          'bounties.outcome',
        ]),
      );
      expect(query.leftJoin).toHaveBeenCalledTimes(2);
      expect(query.innerJoin).not.toHaveBeenCalled();
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });
  });

  describe('findBySettlementMessageId', () => {
    it('returns the bounties settled by that message', async () => {
      const { chains } = await build([settled]);

      await expect(service.findBySettlementMessageId('555')).resolves.toEqual([
        settled,
      ]);
      const query = defined(chains[0]);
      const where = firstCallArg(query.where);
      expect(extractAllFilterValues(where)).toEqual(
        expect.arrayContaining(['555', ...SETTLED_BOUNTY_OUTCOMES]),
      );
      expect(extractAllFilterValues(where)).not.toContain('removed');
      expect(query.leftJoin).toHaveBeenCalledTimes(2);
      expect(query.innerJoin).not.toHaveBeenCalled();
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });
  });

  describe('findPlayerIdsToSettleInEra', () => {
    it("returns the era's players with an active bounty or one its ending settled, joined through their team era", async () => {
      const settledAt = new Date('2026-02-01T10:00:00Z');
      const { chains } = await build([{ playerId: 2 }, { playerId: 5 }]);

      await expect(
        service.findPlayerIdsToSettleInEra({ eraId: 8, settledAt }),
      ).resolves.toEqual([2, 5]);
      const query = defined(chains[0]);
      const where = firstCallArg(query.where);
      expect(extractAllFilterValues(where)).toEqual(
        expect.arrayContaining([8, 'active', 'escaped_era_ended', settledAt]),
      );
      expect(extractJoinColumns(where)).toEqual(
        expect.arrayContaining([
          'team_eras.era_id',
          'bounties.outcome',
          'bounties.settled_at',
        ]),
      );
      expect(
        query.innerJoin.mock.calls.map((call: unknown[]) =>
          extractJoinColumns(call[1]),
        ),
      ).toEqual([
        ['players.id', 'bounties.player_id'],
        ['team_eras.id', 'players.team_era_id'],
      ]);
      expect(query.orderBy).toHaveBeenCalledTimes(1);
    });
  });

  describe('findClaimant', () => {
    it('names the claiming team and, when given, the claiming player with their position', async () => {
      const player = {
        id: 3,
        name: 'Grim',
        positionId: 6,
        positionName: 'Blitzer',
        isStarPlayer: false,
      };
      const { chains } = await build(
        [{ teamId: 4, teamName: 'Reavers' }],
        [player],
      );

      await expect(
        service.findClaimant({ teamEraId: 9, playerId: 3 }),
      ).resolves.toEqual({ teamId: 4, teamName: 'Reavers', player });
      expect(extractFilterValues(firstCallArg(defined(chains[0]).where))).toBe(
        9,
      );
      const playerQuery = defined(chains[1]);
      expect(extractFilterValues(firstCallArg(playerQuery.where))).toBe(3);
      expect(
        extractJoinColumns(firstCallArg(playerQuery.innerJoin, 0, 1)),
      ).toEqual(['positions.id', 'players.position_id']);
    });

    it('has no player and issues no second query when no player claimed', async () => {
      const { chains } = await build([{ teamId: 4, teamName: 'Reavers' }]);

      await expect(
        service.findClaimant({ teamEraId: 9, playerId: null }),
      ).resolves.toEqual({ teamId: 4, teamName: 'Reavers', player: undefined });
      expect(chains).toHaveLength(1);
    });

    it('returns undefined when the team era is missing', async () => {
      const { chains } = await build([]);

      await expect(
        service.findClaimant({ teamEraId: 9, playerId: 3 }),
      ).resolves.toBeUndefined();
      expect(chains).toHaveLength(1);
    });

    it('has no player when the claiming player row is missing', async () => {
      await build([{ teamId: 4, teamName: 'Reavers' }], []);

      await expect(
        service.findClaimant({ teamEraId: 9, playerId: 3 }),
      ).resolves.toEqual({ teamId: 4, teamName: 'Reavers', player: undefined });
    });
  });
});

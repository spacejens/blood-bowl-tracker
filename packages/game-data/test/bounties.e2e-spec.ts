import type { Db } from '@blood-bowl-tracker/db';
import {
  bounties,
  bountiesHistory,
  bountyExternalIds,
  coaches,
  competitionGroups,
  competitions,
  DB,
  eq,
  eras,
  externalSystems,
  leagues,
  matches,
  players,
  positions,
  races,
  teamEras,
  teams,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { BountiesService } from '../src/bounties/bounties.service';
import { BountyNotActiveError } from '../src/bounties/bounty-not-active-error';
import { BountyNotFoundError } from '../src/bounties/bounty-not-found-error';
import { BountySettlementService } from '../src/bounties/bounty-settlement.service';
import { BountySettlementError } from '../src/bounties/bounty-settlement-error';
import { MissingRequiredFieldError } from '../src/shared/missing-required-field-error';
import { connectTestDb, insertOne } from './e2e-database';

interface BountyFixtures {
  externalSystemId: number;
  targetPlayerId: number;
  payingTeamEraId: number;
  claimingTeamEraId: number;
  killerPlayerId: number;
  matchId: number;
}

/**
 * The rows a bounty points at, inserted in foreign-key order: a target
 * player on one team, a second team that pays, and a third team that claims
 * with a killer, plus a match the kill happened in.
 */
async function seedBountyFixtures(db: Db): Promise<BountyFixtures> {
  const system = await insertOne(
    db
      .insert(externalSystems)
      .values({ name: 'Test System', category: 'imported_data_source' })
      .returning(),
  );
  const league = await insertOne(
    db.insert(leagues).values({ name: 'Test League' }).returning(),
  );
  const era = await insertOne(
    db
      .insert(eras)
      .values({
        name: 'Test Era',
        leagueId: league.id,
        startDate: '2020-01-01',
      })
      .returning(),
  );
  const coach = await insertOne(
    db.insert(coaches).values({ name: 'Test Coach' }).returning(),
  );
  const race = await insertOne(
    db.insert(races).values({ name: 'Test Race' }).returning(),
  );
  const [targetTeam, payingTeam, claimingTeam] = await db
    .insert(teams)
    .values([
      { name: 'Target Team', raceId: race.id, coachId: coach.id },
      { name: 'Paying Team', raceId: race.id, coachId: coach.id },
      { name: 'Claiming Team', raceId: race.id, coachId: coach.id },
    ])
    .returning();
  const [targetTeamEra, payingTeamEra, claimingTeamEra] = await db
    .insert(teamEras)
    .values([
      { teamId: defined(targetTeam).id, eraId: era.id },
      { teamId: defined(payingTeam).id, eraId: era.id },
      { teamId: defined(claimingTeam).id, eraId: era.id },
    ])
    .returning();
  const position = await insertOne(
    db
      .insert(positions)
      .values({ name: 'Blitzer', isStarPlayer: false })
      .returning(),
  );
  const [target, killer] = await db
    .insert(players)
    .values([
      {
        name: 'Target',
        teamEraId: defined(targetTeamEra).id,
        positionId: position.id,
      },
      {
        name: 'Killer',
        teamEraId: defined(claimingTeamEra).id,
        positionId: position.id,
      },
    ])
    .returning();
  const group = await insertOne(
    db
      .insert(competitionGroups)
      .values({
        name: 'Major Season',
        leagueId: league.id,
        namePattern: '^Major Season\\s*\\d+$',
      })
      .returning(),
  );
  const competition = await insertOne(
    db
      .insert(competitions)
      .values({
        name: 'Season 1',
        type: 'season',
        eraId: era.id,
        competitionGroupId: group.id,
        startDate: '2020-02-01',
      })
      .returning(),
  );
  const match = await insertOne(
    db
      .insert(matches)
      .values({
        competitionId: competition.id,
        playedAt: new Date('2020-02-10T18:00:00Z'),
        name: 'Round 1',
        category: 'normal',
      })
      .returning(),
  );

  return {
    externalSystemId: system.id,
    targetPlayerId: defined(target).id,
    payingTeamEraId: defined(payingTeamEra).id,
    claimingTeamEraId: defined(claimingTeamEra).id,
    killerPlayerId: defined(killer).id,
    matchId: match.id,
  };
}

describe('bounties (real Postgres)', () => {
  let db: Db;
  let service: BountiesService;
  let fixtures: BountyFixtures;
  const settledAt = new Date('2020-02-10T20:00:00Z');

  const externalIds = () => [
    { externalSystemId: fixtures.externalSystemId, externalId: 'bounty-1' },
  ];
  const newBounty = () => ({
    playerId: fixtures.targetPlayerId,
    payingTeamEraId: fixtures.payingTeamEraId,
    amount: 50000,
    reason: 'Killed our thrower',
    externalIds: externalIds(),
  });

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    fixtures = await seedBountyFixtures(db);
    // A real DB instead of mockDb() is the whole point of an e2e spec;
    // BountySettlementService is pure, so it is real too.
    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesService,
        BountySettlementService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(BountiesService);
  });

  describe('BountiesService.upsert', () => {
    it('creates an active bounty, then updates it by external id', async () => {
      const first = await service.upsert(newBounty());
      expect(first.created).toBe(true);
      expect(first.bounty).toMatchObject({
        outcome: 'active',
        settledAt: null,
        amount: 50000,
      });

      const second = await service.upsert({
        amount: 75000,
        externalIds: externalIds(),
      });
      expect(second.created).toBe(false);
      expect(second.bounty.id).toBe(first.bounty.id);
      expect(second.bounty.amount).toBe(75000);
      expect(second.bounty.reason).toBe('Killed our thrower');
      expect(await db.select().from(bounties)).toHaveLength(1);
    });

    it('stores the paying and claiming team eras in their own columns', async () => {
      expect(fixtures.claimingTeamEraId).not.toBe(fixtures.payingTeamEraId);
      await service.upsert(newBounty());

      const { bounty } = await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        externalIds: externalIds(),
      });

      expect(bounty.payingTeamEraId).toBe(fixtures.payingTeamEraId);
      expect(bounty.claimingTeamEraId).toBe(fixtures.claimingTeamEraId);
    });

    it('stores a claimed bounty with no paying team', async () => {
      const { bounty, created } = await service.upsert({
        ...newBounty(),
        payingTeamEraId: null,
        reason: '...',
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingMatchId: fixtures.matchId,
      });

      expect(created).toBe(true);
      expect(bounty).toMatchObject({
        payingTeamEraId: null,
        outcome: 'claimed',
        claimingTeamEraId: fixtures.claimingTeamEraId,
      });
    });

    it('resolves a bounty created with two external ids by the second', async () => {
      const both = [
        ...externalIds(),
        { externalSystemId: fixtures.externalSystemId, externalId: 'bounty-2' },
      ];
      const first = await service.upsert({ ...newBounty(), externalIds: both });

      const second = await service.upsert({
        amount: 60000,
        externalIds: [defined(both[1])],
      });

      expect(second.created).toBe(false);
      expect(second.bounty.id).toBe(first.bounty.id);
      expect(second.bounty.amount).toBe(60000);
      expect(await db.select().from(bounties)).toHaveLength(1);
    });

    it('records history for the create and the update', async () => {
      await service.upsert(newBounty());
      await service.upsert({ amount: 75000, externalIds: externalIds() });

      expect(await db.select().from(bountiesHistory)).toHaveLength(2);
    });

    it('leaves the settlement alone on an upsert that does not name an outcome', async () => {
      await service.upsert(newBounty());
      await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        externalIds: externalIds(),
      });

      const { bounty } = await service.upsert({
        announcementMessageId: '1234567890123456789',
        externalIds: externalIds(),
      });

      expect(bounty).toMatchObject({
        outcome: 'claimed',
        claimingTeamEraId: fixtures.claimingTeamEraId,
        announcementMessageId: '1234567890123456789',
      });
    });

    it('settles a bounty as claimed with the killer and match', async () => {
      await service.upsert(newBounty());

      const { bounty } = await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingPlayerId: fixtures.killerPlayerId,
        claimingMatchId: fixtures.matchId,
        externalIds: externalIds(),
      });

      expect(bounty).toMatchObject({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingPlayerId: fixtures.killerPlayerId,
        claimingMatchId: fixtures.matchId,
      });
    });

    it('clears the claim when a claimed bounty is re-settled as escaped', async () => {
      await service.upsert(newBounty());
      await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingPlayerId: fixtures.killerPlayerId,
        externalIds: externalIds(),
      });

      const { bounty } = await service.upsert({
        outcome: 'escaped_retired',
        settledAt,
        externalIds: externalIds(),
      });

      expect(bounty).toMatchObject({
        outcome: 'escaped_retired',
        settledAt,
        claimingTeamEraId: null,
        claimingPlayerId: null,
        claimingMatchId: null,
      });
    });

    it('keeps the stored killer when a claimed re-settlement omits it', async () => {
      await service.upsert(newBounty());
      await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingPlayerId: fixtures.killerPlayerId,
        claimingMatchId: fixtures.matchId,
        externalIds: externalIds(),
      });

      const { bounty } = await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingMatchId: fixtures.matchId,
        externalIds: externalIds(),
      });

      expect(bounty).toMatchObject({
        outcome: 'claimed',
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingPlayerId: fixtures.killerPlayerId,
        claimingMatchId: fixtures.matchId,
      });
    });

    it('clears the stored killer when a claimed re-settlement names it as null', async () => {
      await service.upsert(newBounty());
      await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingPlayerId: fixtures.killerPlayerId,
        externalIds: externalIds(),
      });

      const { bounty } = await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        claimingPlayerId: null,
        externalIds: externalIds(),
      });

      expect(bounty).toMatchObject({
        outcome: 'claimed',
        claimingPlayerId: null,
      });
    });

    it('claims an escaped bounty with no killer when the payload omits it', async () => {
      await service.upsert(newBounty());
      await service.upsert({
        outcome: 'escaped_era_ended',
        settledAt,
        externalIds: externalIds(),
      });

      const { bounty } = await service.upsert({
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
        externalIds: externalIds(),
      });

      expect(bounty).toMatchObject({
        outcome: 'claimed',
        claimingPlayerId: null,
      });
    });

    it('creates a claimed bounty with no killer when the payload omits it', async () => {
      const { bounty } = await service.upsert({
        ...newBounty(),
        outcome: 'claimed',
        settledAt,
        claimingTeamEraId: fixtures.claimingTeamEraId,
      });

      expect(bounty).toMatchObject({
        outcome: 'claimed',
        claimingPlayerId: null,
      });
    });

    it('settles a bounty as escaped when the era ends', async () => {
      await service.upsert(newBounty());

      const { bounty } = await service.upsert({
        outcome: 'escaped_era_ended',
        settledAt,
        externalIds: externalIds(),
      });

      expect(bounty.outcome).toBe('escaped_era_ended');
    });

    it('rejects a claim without a claiming team era and leaves the row alone', async () => {
      const { bounty } = await service.upsert(newBounty());

      await expect(
        service.upsert({
          outcome: 'claimed',
          settledAt,
          claimingPlayerId: fixtures.killerPlayerId,
          externalIds: externalIds(),
        }),
      ).rejects.toThrow(BountySettlementError);

      const stored = defined(
        (await db.select().from(bounties).where(eq(bounties.id, bounty.id)))[0],
      );
      expect(stored.outcome).toBe('active');
    });

    it('rejects a settled outcome without a settlement time', async () => {
      await service.upsert(newBounty());

      await expect(
        service.upsert({
          outcome: 'escaped_retired',
          externalIds: externalIds(),
        }),
      ).rejects.toThrow(BountySettlementError);
    });

    it('rejects creating a bounty without its required fields', async () => {
      await expect(
        service.upsert({ amount: 100, externalIds: externalIds() }),
      ).rejects.toThrow(MissingRequiredFieldError);
      expect(await db.select().from(bounties)).toHaveLength(0);
    });
  });

  describe('check constraints', () => {
    const insertRaw = (values: Partial<typeof bounties.$inferInsert>) =>
      db.insert(bounties).values({
        playerId: fixtures.targetPlayerId,
        payingTeamEraId: fixtures.payingTeamEraId,
        amount: 100,
        reason: 'Raw',
        ...values,
      });

    it('accepts a removed bounty with a settlement time and no claim', async () => {
      await expect(
        insertRaw({ outcome: 'removed', settledAt }),
      ).resolves.toBeDefined();
    });

    it('rejects a removed bounty without a settlement time', async () => {
      await expect(insertRaw({ outcome: 'removed' })).rejects.toMatchObject({
        cause: { constraint_name: 'bounties_settled_at_iff_settled' },
      });
    });

    it('rejects claiming columns on a removed bounty', async () => {
      await expect(
        insertRaw({
          outcome: 'removed',
          settledAt,
          claimingTeamEraId: fixtures.claimingTeamEraId,
        }),
      ).rejects.toMatchObject({
        cause: { constraint_name: 'bounties_claiming_only_when_claimed' },
      });
    });

    it('rejects a non-positive amount', async () => {
      await expect(insertRaw({ amount: 0 })).rejects.toMatchObject({
        cause: { constraint_name: 'bounties_amount_positive' },
      });
    });

    it('rejects an active bounty with a settlement time', async () => {
      await expect(insertRaw({ settledAt })).rejects.toMatchObject({
        cause: { constraint_name: 'bounties_settled_at_iff_settled' },
      });
    });

    it('rejects a settled bounty without a settlement time', async () => {
      await expect(
        insertRaw({ outcome: 'escaped_retired' }),
      ).rejects.toMatchObject({
        cause: { constraint_name: 'bounties_settled_at_iff_settled' },
      });
    });

    it('rejects claiming columns on a bounty that was not claimed', async () => {
      await expect(
        insertRaw({
          outcome: 'escaped_retired',
          settledAt,
          claimingPlayerId: fixtures.killerPlayerId,
        }),
      ).rejects.toMatchObject({
        cause: { constraint_name: 'bounties_claiming_only_when_claimed' },
      });
    });

    it('rejects a claimed bounty without a claiming team era', async () => {
      await expect(
        insertRaw({ outcome: 'claimed', settledAt }),
      ).rejects.toMatchObject({
        cause: { constraint_name: 'bounties_claimed_has_team' },
      });
    });

    it('accepts a claimed bounty with only its claiming team era', async () => {
      await expect(
        insertRaw({
          outcome: 'claimed',
          settledAt,
          claimingTeamEraId: fixtures.claimingTeamEraId,
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('BountiesService admin operations', () => {
    const adminBounty = () => ({
      playerId: fixtures.targetPlayerId,
      payingTeamEraId: fixtures.payingTeamEraId,
      amount: 30000,
      reason: 'Fouled our star',
    });

    it('creates an active bounty with no external id', async () => {
      const bounty = await service.create(adminBounty());

      expect(bounty).toMatchObject({ ...adminBounty(), outcome: 'active' });
      expect(await db.select().from(bountyExternalIds)).toHaveLength(0);
    });

    it('adds a second bounty for the same player and payer instead of replacing', async () => {
      await service.create(adminBounty());
      await service.create(adminBounty());

      expect(await db.select().from(bounties)).toHaveLength(2);
    });

    it('updates the amount and reason of an active bounty, recording history', async () => {
      const { id } = await service.create(adminBounty());

      const updated = await service.updateDetails(id, {
        amount: 45000,
        reason: 'Fouled our star twice',
      });

      expect(updated).toMatchObject({
        id,
        amount: 45000,
        reason: 'Fouled our star twice',
        outcome: 'active',
        payingTeamEraId: fixtures.payingTeamEraId,
      });
      expect(await db.select().from(bountiesHistory)).toHaveLength(2);
    });

    it('removes an active bounty by settling it as removed', async () => {
      const { id } = await service.create(adminBounty());

      const removed = await service.remove(id);

      expect(removed.outcome).toBe('removed');
      expect(removed.settledAt).toBeInstanceOf(Date);
      expect(removed.claimingTeamEraId).toBeNull();
      expect(await db.select().from(bounties)).toHaveLength(1);
      expect(await db.select().from(bountiesHistory)).toHaveLength(2);
    });

    it('refuses to edit or remove a bounty that is no longer active', async () => {
      const { id } = await service.create(adminBounty());
      await service.remove(id);

      await expect(service.updateDetails(id, { amount: 1 })).rejects.toThrow(
        BountyNotActiveError,
      );
      await expect(service.remove(id)).rejects.toThrow(BountyNotActiveError);
    });

    it('reports a bounty that does not exist', async () => {
      await expect(service.remove(424242)).rejects.toThrow(BountyNotFoundError);
    });
  });

  describe('BountiesService announcement message ids', () => {
    const adminBounty = () => ({
      playerId: fixtures.targetPlayerId,
      payingTeamEraId: fixtures.payingTeamEraId,
      amount: 30000,
      reason: 'Fouled our star',
    });
    const messageIds = async () =>
      (await db.select().from(bounties).orderBy(bounties.id)).map((row) => [
        row.playerId,
        row.announcementMessageId,
      ]);

    it("stores a message id on the player's active bounties only", async () => {
      await service.create(adminBounty());
      await service.create(adminBounty());
      const settled = await service.create(adminBounty());
      await service.remove(settled.id);
      await db.insert(bounties).values({
        ...adminBounty(),
        playerId: fixtures.killerPlayerId,
      });

      await service.setAnnouncementMessageId(fixtures.targetPlayerId, '111');

      expect(await messageIds()).toEqual([
        [fixtures.targetPlayerId, '111'],
        [fixtures.targetPlayerId, '111'],
        [fixtures.targetPlayerId, null],
        [fixtures.killerPlayerId, null],
      ]);
    });

    it('fails to store a message id when the player has no active bounty', async () => {
      const removed = await service.create(adminBounty());
      await service.remove(removed.id);

      await expect(
        service.setAnnouncementMessageId(fixtures.targetPlayerId, '111'),
      ).rejects.toThrow('No active bounty');
      expect(await messageIds()).toEqual([[fixtures.targetPlayerId, null]]);
    });

    it('clears a message id from every bounty of the player still holding it', async () => {
      const kept = await service.create(adminBounty());
      const removed = await service.create(adminBounty());
      await service.setAnnouncementMessageId(fixtures.targetPlayerId, '111');
      await service.remove(removed.id);
      await db.insert(bounties).values({
        ...adminBounty(),
        playerId: fixtures.killerPlayerId,
        announcementMessageId: '111',
      });

      await service.clearAnnouncementMessageId(fixtures.targetPlayerId, '111');

      expect(await messageIds()).toEqual([
        [fixtures.targetPlayerId, null],
        [fixtures.targetPlayerId, null],
        [fixtures.killerPlayerId, '111'],
      ]);
      expect(kept.id).toBeLessThan(removed.id);
    });
  });

  describe('BountiesService settlement of a player', () => {
    const adminBounty = () => ({
      playerId: fixtures.targetPlayerId,
      payingTeamEraId: fixtures.payingTeamEraId,
      amount: 30000,
      reason: 'Fouled our star',
    });
    const outcomes = async () =>
      (await db.select().from(bounties).orderBy(bounties.id)).map(
        (row) => row.outcome,
      );

    it('settles only the matching bounties, once, then corrects them to claimed', async () => {
      const first = await service.create(adminBounty());
      const second = await service.create(adminBounty());
      const removed = await service.create(adminBounty());
      await service.remove(removed.id);
      await service.setSettlementMessageId([first.id, second.id], 'msg-1');

      const escaped = await service.settleForPlayer({
        playerId: fixtures.targetPlayerId,
        from: ['active'],
        outcome: 'escaped_retired',
        claim: undefined,
        settledAt,
      });
      expect(escaped.map((b) => b.id).sort()).toEqual([first.id, second.id]);
      expect(await outcomes()).toEqual([
        'escaped_retired',
        'escaped_retired',
        'removed',
      ]);

      await expect(
        service.settleForPlayer({
          playerId: fixtures.targetPlayerId,
          from: ['active'],
          outcome: 'escaped_retired',
          claim: undefined,
          settledAt,
        }),
      ).resolves.toEqual([]);

      const claimed = await service.settleForPlayer({
        playerId: fixtures.targetPlayerId,
        from: ['active', 'killed', 'escaped_retired'],
        outcome: 'claimed',
        claim: {
          teamEraId: fixtures.claimingTeamEraId,
          playerId: fixtures.killerPlayerId,
          matchId: fixtures.matchId,
        },
        settledAt,
      });
      expect(claimed).toHaveLength(2);
      expect(claimed).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            outcome: 'claimed',
            claimingTeamEraId: fixtures.claimingTeamEraId,
            claimingPlayerId: fixtures.killerPlayerId,
            claimingMatchId: fixtures.matchId,
            settlementMessageId: 'msg-1',
          }),
        ]),
      );
      expect(await outcomes()).toEqual(['claimed', 'claimed', 'removed']);
    });

    it('stores the killed outcome through the check constraints', async () => {
      await service.create(adminBounty());

      const [killed] = await service.settleForPlayer({
        playerId: fixtures.targetPlayerId,
        from: ['active'],
        outcome: 'killed',
        claim: undefined,
        settledAt,
      });

      expect(killed).toMatchObject({ outcome: 'killed', settledAt });
    });

    it('records the settlement message id on the listed bounties only', async () => {
      const listed = await service.create(adminBounty());
      const other = await service.create(adminBounty());

      await service.setSettlementMessageId([listed.id], 'msg-2');

      const rows = await db.select().from(bounties).orderBy(bounties.id);
      expect(rows.map((r) => [r.id, r.settlementMessageId])).toEqual([
        [listed.id, 'msg-2'],
        [other.id, null],
      ]);
    });
  });
});

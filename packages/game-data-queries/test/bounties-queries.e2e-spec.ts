import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  bounties,
  coaches,
  DB,
  eras,
  leagues,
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

import { BountiesQueriesService } from '../src/bounties/bounties-queries.service';
import { LikePatternService } from '../src/shared/like-pattern.service';
import { connectTestDb, insertOne } from './e2e-database';

/** A player id no inserted player has. */
const NONEXISTENT_PLAYER_ID = 999_999_999;

describe('BountiesQueriesService (real Postgres)', () => {
  let db: Db;
  let queries: BountiesQueriesService;
  let targetId: number;
  let otherPlayerId: number;
  let teamEraId: number;
  let teamId: number;
  let eraId: number;
  let positionId: number;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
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
    const team = await insertOne(
      db
        .insert(teams)
        .values({ name: 'Test Team', raceId: race.id, coachId: coach.id })
        .returning(),
    );
    const teamEra = await insertOne(
      db
        .insert(teamEras)
        .values({ teamId: team.id, eraId: era.id })
        .returning(),
    );
    const position = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Blitzer', isStarPlayer: false })
        .returning(),
    );
    const [target, other] = await db
      .insert(players)
      .values([
        { name: 'Target', teamEraId: teamEra.id, positionId: position.id },
        { name: 'Other', teamEraId: teamEra.id, positionId: position.id },
      ])
      .returning();
    targetId = defined(target).id;
    otherPlayerId = defined(other).id;
    teamEraId = teamEra.id;
    teamId = team.id;
    eraId = era.id;
    positionId = position.id;

    const moduleRef = await Test.createTestingModule({
      providers: [
        BountiesQueriesService,
        LikePatternService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    queries = moduleRef.get(BountiesQueriesService);
  });

  it("reads one player's bounties, active and settled, oldest first", async () => {
    const first = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 50000,
          reason: 'First',
        })
        .returning(),
    );
    const second = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 20000,
          reason: 'Second',
          outcome: 'escaped_retired',
          settledAt: new Date('2020-03-01T00:00:00Z'),
        })
        .returning(),
    );

    const found = await queries.findByPlayer(targetId);

    expect(found.map((b) => b.id)).toEqual([first.id, second.id]);
    expect(found[1]).toMatchObject({
      outcome: 'escaped_retired',
      settledAt: new Date('2020-03-01T00:00:00Z'),
      claimingTeamEraId: null,
    });
    await expect(queries.findByPlayer(otherPlayerId)).resolves.toEqual([]);
  });

  it('orders bounties created at the same instant by id', async () => {
    const createdAt = new Date('2020-02-01T00:00:00Z');
    const inserted = [];
    for (const reason of ['A', 'B', 'C']) {
      const row = await insertOne(
        db
          .insert(bounties)
          .values({
            playerId: targetId,
            payingTeamEraId: teamEraId,
            amount: 100,
            reason,
            createdAt,
          })
          .returning(),
      );
      inserted.push(row.id);
    }

    const found = await queries.findByPlayer(targetId);

    expect(found.map((b) => b.id)).toEqual(inserted);
  });

  it('reads one bounty by id', async () => {
    const stored = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 50000,
          reason: 'Killed our thrower',
        })
        .returning(),
    );

    await expect(queries.findById(stored.id)).resolves.toMatchObject({
      id: stored.id,
      playerId: targetId,
      amount: 50000,
      reason: 'Killed our thrower',
      outcome: 'active',
      announcementMessageId: null,
    });
    await expect(queries.findById(stored.id + 1000)).resolves.toBeUndefined();
  });

  it('searches active bounties by player name prefix, labelled with the paying team', async () => {
    const active = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 50000,
          reason: 'Active',
        })
        .returning(),
    );
    await db.insert(bounties).values({
      playerId: targetId,
      payingTeamEraId: teamEraId,
      amount: 20000,
      reason: 'Settled',
      outcome: 'removed',
      settledAt: new Date('2020-03-01T00:00:00Z'),
    });

    const found = await queries.searchActiveByPlayerNamePrefix('tar', 25);

    expect(found).toEqual([
      {
        id: active.id,
        playerId: targetId,
        playerName: 'Target',
        payingTeamName: 'Test Team',
        amount: 50000,
        reason: 'Active',
        outcome: 'active',
      },
    ]);
    await expect(
      queries.searchActiveByPlayerNamePrefix('Oth', 25),
    ).resolves.toEqual([]);
  });

  it('reads one labelled bounty by id, settled or not', async () => {
    const stored = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 100,
          reason: 'Gone',
          outcome: 'removed',
          settledAt: new Date('2020-03-01T00:00:00Z'),
        })
        .returning(),
    );

    await expect(queries.findLabelledById(stored.id)).resolves.toMatchObject({
      playerName: 'Target',
      payingTeamName: 'Test Team',
      outcome: 'removed',
    });
    await expect(
      queries.findLabelledById(stored.id + 1),
    ).resolves.toBeUndefined();
  });

  it("finds a team's team era in an era, and nothing for an era it did not play", async () => {
    await expect(queries.findTeamEraId({ teamId, eraId })).resolves.toBe(
      teamEraId,
    );
    await expect(
      queries.findTeamEraId({ teamId, eraId: eraId + 1 }),
    ).resolves.toBeUndefined();
  });

  it("reads a player's active bounties with the paying team, oldest first", async () => {
    const insert = (values: Partial<typeof bounties.$inferInsert>) =>
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 100,
          reason: 'Active',
          ...values,
        })
        .returning();
    const later = await insertOne(
      insert({
        amount: 20000,
        createdAt: new Date('2020-03-01T00:00:00Z'),
      }),
    );
    const earlier = await insertOne(
      insert({
        amount: 50000,
        createdAt: new Date('2020-02-01T00:00:00Z'),
      }),
    );
    await insert({
      reason: 'Settled',
      outcome: 'removed',
      settledAt: new Date('2020-03-02T00:00:00Z'),
    });
    await insert({ playerId: otherPlayerId, reason: 'Other player' });

    await expect(queries.findActiveByPlayer(targetId)).resolves.toEqual([
      {
        id: earlier.id,
        amount: 50000,
        reason: 'Active',
        payingTeamId: teamId,
        payingTeamName: 'Test Team',
      },
      {
        id: later.id,
        amount: 20000,
        reason: 'Active',
        payingTeamId: teamId,
        payingTeamName: 'Test Team',
      },
    ]);
  });

  it('keeps bounties with no paying team in every paying-team read', async () => {
    const settledAt = new Date('2020-03-05T00:00:00Z');
    const active = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: null,
          amount: 50000,
          reason: '...',
        })
        .returning(),
    );
    const settled = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: otherPlayerId,
          payingTeamEraId: null,
          amount: 40000,
          reason: '...',
          outcome: 'claimed',
          settledAt,
          claimingTeamEraId: teamEraId,
          settlementMessageId: '777',
        })
        .returning(),
    );

    await expect(queries.findActiveByPlayer(targetId)).resolves.toEqual([
      {
        id: active.id,
        amount: 50000,
        reason: '...',
        payingTeamId: null,
        payingTeamName: null,
      },
    ]);
    await expect(queries.findLabelledById(active.id)).resolves.toMatchObject({
      playerName: 'Target',
      payingTeamName: null,
    });
    await expect(
      queries.searchActiveByPlayerNamePrefix('Tar', 25),
    ).resolves.toEqual([
      expect.objectContaining({ id: active.id, payingTeamName: null }),
    ]);
    await expect(
      queries.findSettledAt({ playerId: otherPlayerId, settledAt }),
    ).resolves.toEqual([
      expect.objectContaining({
        id: settled.id,
        payingTeamId: null,
        payingTeamName: null,
      }),
    ]);
    await expect(queries.findBySettlementMessageId('777')).resolves.toEqual([
      expect.objectContaining({ id: settled.id, payingTeamName: null }),
    ]);
  });

  it("reads the player's current announcement id, even from a settled bounty", async () => {
    await expect(
      queries.findAnnouncementMessageId(targetId),
    ).resolves.toBeUndefined();

    await db.insert(bounties).values([
      {
        playerId: targetId,
        payingTeamEraId: teamEraId,
        amount: 100,
        reason: 'Removed last',
        outcome: 'removed',
        settledAt: new Date('2020-03-01T00:00:00Z'),
        announcementMessageId: '111',
      },
      {
        playerId: targetId,
        payingTeamEraId: teamEraId,
        amount: 100,
        reason: 'Never announced',
        outcome: 'removed',
        settledAt: new Date('2020-03-01T00:00:00Z'),
      },
      {
        playerId: otherPlayerId,
        payingTeamEraId: teamEraId,
        amount: 100,
        reason: 'Other player',
        announcementMessageId: '222',
      },
    ]);

    await expect(queries.findAnnouncementMessageId(targetId)).resolves.toBe(
      '111',
    );
  });

  it('reads the id of the newest bounty when several bounties hold one', async () => {
    const older = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 100,
          reason: 'Older',
          announcementMessageId: '333',
        })
        .returning({ id: bounties.id }),
    );
    const newer = await insertOne(
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 100,
          reason: 'Newer',
          announcementMessageId: '444',
        })
        .returning({ id: bounties.id }),
    );

    expect(newer.id).toBeGreaterThan(older.id);
    await expect(queries.findAnnouncementMessageId(targetId)).resolves.toBe(
      '444',
    );
  });

  describe('settlement queries', () => {
    const settledFirst = new Date('2020-03-01T00:00:00Z');
    const settledSecond = new Date('2020-04-01T00:00:00Z');
    const insert = (values: Partial<typeof bounties.$inferInsert>) =>
      db
        .insert(bounties)
        .values({
          playerId: targetId,
          payingTeamEraId: teamEraId,
          amount: 100,
          reason: 'Bounty',
          ...values,
        })
        .returning();

    it('reads the bounties settled at one instant, oldest first, in settled outcomes only', async () => {
      const late = await insertOne(
        insert({
          outcome: 'claimed',
          settledAt: settledFirst,
          createdAt: new Date('2020-02-02T00:00:00Z'),
          claimingTeamEraId: teamEraId,
          claimingPlayerId: otherPlayerId,
          settlementMessageId: '900',
        }),
      );
      const early = await insertOne(
        insert({
          outcome: 'claimed',
          settledAt: settledFirst,
          createdAt: new Date('2020-02-01T00:00:00Z'),
          claimingTeamEraId: teamEraId,
          settlementMessageId: '900',
        }),
      );
      await insert({ outcome: 'killed', settledAt: settledSecond });
      await insert({ outcome: 'removed', settledAt: settledFirst });
      await insert({
        playerId: otherPlayerId,
        outcome: 'claimed',
        settledAt: settledFirst,
        claimingTeamEraId: teamEraId,
      });

      const found = await queries.findSettledAt({
        playerId: targetId,
        settledAt: settledFirst,
      });

      expect(found.map((b) => b.id)).toEqual([early.id, late.id]);
      expect(found[1]).toEqual({
        id: late.id,
        amount: 100,
        reason: 'Bounty',
        payingTeamId: teamId,
        payingTeamName: 'Test Team',
        outcome: 'claimed',
        claimingTeamEraId: teamEraId,
        claimingPlayerId: otherPlayerId,
        settlementMessageId: '900',
      });
    });

    it('reads the bounties one settlement message announced', async () => {
      const mine = await insertOne(
        insert({
          outcome: 'escaped_retired',
          settledAt: settledFirst,
          settlementMessageId: '901',
        }),
      );
      await insert({
        outcome: 'escaped_retired',
        settledAt: settledFirst,
        settlementMessageId: '902',
      });

      await insert({
        outcome: 'removed',
        settledAt: settledFirst,
        settlementMessageId: '901',
      });

      const found = await queries.findBySettlementMessageId('901');

      expect(found.map((b) => b.id)).toEqual([mine.id]);
      expect(found[0]?.payingTeamName).toBe('Test Team');
      await expect(queries.findBySettlementMessageId('999')).resolves.toEqual(
        [],
      );
    });

    it("reads the player's active and settled bounties for the deepdive, leaving out removed ones", async () => {
      await insert({ amount: 50000, announcementMessageId: '800' });
      await insert({
        amount: 20000,
        outcome: 'claimed',
        settledAt: settledFirst,
        claimingTeamEraId: teamEraId,
        settlementMessageId: '901',
      });
      await insert({ outcome: 'removed', settledAt: settledFirst });
      await insert({ playerId: otherPlayerId, amount: 999 });

      await expect(queries.findDeepdiveSummary(targetId)).resolves.toEqual([
        {
          amount: 50000,
          outcome: 'active',
          settledAt: null,
          announcementMessageId: '800',
          settlementMessageId: null,
        },
        {
          amount: 20000,
          outcome: 'claimed',
          settledAt: settledFirst,
          announcementMessageId: null,
          settlementMessageId: '901',
        },
      ]);
      await expect(
        queries.findDeepdiveSummary(NONEXISTENT_PLAYER_ID),
      ).resolves.toEqual([]);
    });

    it('reads the players of one era to settle at an instant, once each and ascending', async () => {
      const otherEra = await insertOne(
        db
          .insert(eras)
          .values({
            name: 'Other Era',
            leagueId: defined((await db.select().from(eras))[0]).leagueId,
            startDate: '2021-01-01',
          })
          .returning(),
      );
      const otherTeamEra = await insertOne(
        db.insert(teamEras).values({ teamId, eraId: otherEra.id }).returning(),
      );
      const position = defined((await db.select().from(positions))[0]);
      const elsewhere = await insertOne(
        db
          .insert(players)
          .values({
            name: 'Elsewhere',
            teamEraId: otherTeamEra.id,
            positionId: position.id,
          })
          .returning(),
      );
      const playerRows = await db
        .insert(players)
        .values(
          [
            'Escaped now',
            'Escaped earlier',
            'Claimed',
            'Killed',
            'Removed',
          ].map((name) => ({
            name,
            teamEraId,
            positionId: position.id,
          })),
        )
        .returning();
      const escapedNow = defined(playerRows[0]);
      const escapedEarlier = defined(playerRows[1]);
      const claimed = defined(playerRows[2]);
      const killed = defined(playerRows[3]);
      const removed = defined(playerRows[4]);
      await insert({ playerId: otherPlayerId });
      await insert({ playerId: targetId });
      await insert({ playerId: targetId, reason: 'Second' });
      await insert({
        playerId: escapedNow.id,
        outcome: 'escaped_era_ended',
        settledAt: settledFirst,
      });
      await insert({
        playerId: escapedNow.id,
        reason: 'Second',
        outcome: 'escaped_era_ended',
        settledAt: settledFirst,
      });
      await insert({
        playerId: escapedEarlier.id,
        outcome: 'escaped_era_ended',
        settledAt: settledSecond,
      });
      await insert({
        playerId: claimed.id,
        outcome: 'claimed',
        settledAt: settledFirst,
        claimingTeamEraId: teamEraId,
      });
      await insert({
        playerId: killed.id,
        outcome: 'killed',
        settledAt: settledFirst,
      });
      await insert({
        playerId: removed.id,
        outcome: 'removed',
        settledAt: settledFirst,
      });
      await insert({ playerId: elsewhere.id, reason: 'Other era' });

      await expect(
        queries.findPlayerIdsToSettleInEra({ eraId, settledAt: settledFirst }),
      ).resolves.toEqual(
        [targetId, otherPlayerId, escapedNow.id].sort((a, b) => a - b),
      );
      await expect(
        queries.findPlayerIdsToSettleInEra({
          eraId: otherEra.id,
          settledAt: settledFirst,
        }),
      ).resolves.toEqual([elsewhere.id]);
    });

    it('names the claiming team, with the claiming player when given', async () => {
      await expect(
        queries.findClaimant({ teamEraId, playerId: otherPlayerId }),
      ).resolves.toEqual({
        teamId,
        teamName: 'Test Team',
        player: {
          id: otherPlayerId,
          name: 'Other',
          positionId,
          positionName: 'Blitzer',
          isStarPlayer: false,
        },
      });
      await expect(
        queries.findClaimant({ teamEraId, playerId: null }),
      ).resolves.toEqual({ teamId, teamName: 'Test Team', player: undefined });
      await expect(
        queries.findClaimant({ teamEraId: teamEraId + 1000, playerId: null }),
      ).resolves.toBeUndefined();
    });

    it('flags a claiming star player and names their position', async () => {
      const starPosition = await insertOne(
        db
          .insert(positions)
          .values({ name: 'Morg n Thorg', isStarPlayer: true })
          .returning(),
      );
      const star = await insertOne(
        db
          .insert(players)
          .values({ name: 'Morg', teamEraId, positionId: starPosition.id })
          .returning(),
      );

      await expect(
        queries.findClaimant({ teamEraId, playerId: star.id }),
      ).resolves.toEqual({
        teamId,
        teamName: 'Test Team',
        player: {
          id: star.id,
          name: 'Morg',
          positionId: starPosition.id,
          positionName: 'Morg n Thorg',
          isStarPlayer: true,
        },
      });
    });
  });
});

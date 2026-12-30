import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionNominations,
  competitions,
  DB,
  eq,
  nominations,
  nominationVotes,
  players,
  positions,
  sql,
  trophies,
  trophyAwards,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { mock } from 'vitest-mock-extended';

import { UnspentSppDecisionService } from '../src/advancements/unspent-spp-decision.service';
import { NominatedTrophiesService } from '../src/nominations/nominated-trophies.service';
import { NominationBallotRecordsService } from '../src/nominations/nomination-ballot-records.service';
import { NominationVoteClosingService } from '../src/nominations/nomination-vote-closing.service';
import { NominationVoteTallyService } from '../src/nominations/nomination-vote-tally.service';
import { NominationVotesService } from '../src/nominations/nomination-votes.service';
import { PlayerSkillsService } from '../src/player-skills/player-skills.service';
import { TrophyAwardsService } from '../src/trophy-awards/trophy-awards.service';
import { connectTestDb, insertOne } from './e2e-database';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

/** Voting from the ballot to the award, against the real schema. */

const NOW = new Date('2026-12-28T12:00:00Z');
const END = new Date('2026-12-29T12:00:00Z');
const REVOTE_END = new Date('2026-12-30T12:00:00Z');

describe('nomination voting (real Postgres)', () => {
  let db: Db;
  let votes: NominationVotesService;
  let closing: NominationVoteClosingService;
  let ballots: NominationBallotRecordsService;
  let competitionId: number;
  let trophyId: number;
  let griff: number;
  let zara: number;

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationVotesService,
        NominationVoteClosingService,
        NominationBallotRecordsService,
        NominationVoteTallyService,
        NominatedTrophiesService,
        TrophyAwardsService,
        { provide: DB, useValue: db },
        // Only an award that grants a skill reaches these two.
        {
          provide: UnspentSppDecisionService,
          useValue: mock<UnspentSppDecisionService>(),
        },
        { provide: PlayerSkillsService, useValue: mock<PlayerSkillsService>() },
      ],
    }).compile();
    votes = moduleRef.get(NominationVotesService);
    closing = moduleRef.get(NominationVoteClosingService);
    ballots = moduleRef.get(NominationBallotRecordsService);
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const fixtures = await seedMatchFixtures(db);
    ({ competitionId } = fixtures);
    const { competitionGroupId } = defined(
      (
        await db
          .select({ competitionGroupId: competitions.competitionGroupId })
          .from(competitions)
          .where(eq(competitions.id, competitionId))
      ).at(0),
    );
    const trophy = await insertOne(
      db
        .insert(trophies)
        .values({
          name: 'Season MVP',
          recipientKind: 'player',
          awardRuleKind: 'manual',
          awardProcedure: 'Voted.',
          acceptsNominations: true,
          sortOrder: 1,
          competitionGroupId,
        })
        .returning(),
    );
    trophyId = trophy.id;
    const position = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Blitzer', isStarPlayer: false })
        .returning(),
    );
    const addPlayer = async (name: string): Promise<number> => {
      const player = await insertOne(
        db
          .insert(players)
          .values({
            name,
            teamEraId: fixtures.teamEraIds[0],
            positionId: position.id,
          })
          .returning(),
      );
      await db.insert(nominations).values({
        competitionId,
        playerId: player.id,
        reason: 'Great',
        nominatorDiscordUserId: '1',
        byBot: false,
      });
      return player.id;
    };
    zara = await addPlayer('Zara');
    griff = await addPlayer('Griff');
    await db.insert(competitionNominations).values({
      competitionId,
      stage: 'voting',
      graceEndsAt: NOW,
    });
  });

  const start = (round: 'voting' | 'revote', endsAt: Date) =>
    ballots.start({ competitionId, round }, endsAt);
  const cast = (
    voterDiscordUserId: string,
    playerId: number,
    round: 'voting' | 'revote' = 'voting',
  ) => votes.cast({ competitionId, round, playerId, voterDiscordUserId }, NOW);
  const winners = async () =>
    (await db.select().from(trophyAwards).orderBy(trophyAwards.playerId)).map(
      (award) => award.playerId,
    );
  const removeNominations = (playerId: number) =>
    db
      .update(nominations)
      .set({ removedAt: NOW })
      .where(eq(nominations.playerId, playerId));

  it('awards the player with the most votes, counting a changed vote once', async () => {
    await expect(cast('1', zara)).resolves.toEqual({ outcome: 'not_started' });
    await start('voting', END);
    await cast('1', zara);
    await cast('1', griff);

    await expect(
      votes.currentVote({ competitionId, round: 'voting' }, '1'),
    ).resolves.toBe(griff);
    await expect(closing.dueCompetitionIds(NOW)).resolves.toEqual([]);
    await expect(closing.dueCompetitionIds(END)).resolves.toEqual([
      competitionId,
    ]);
    await expect(closing.close(competitionId, END)).resolves.toMatchObject({
      outcome: 'awarded',
      playerNames: ['Griff'],
    });
    await expect(closing.close(competitionId, END)).resolves.toBeUndefined();
    await expect(winners()).resolves.toEqual([griff]);
  });

  it('holds a re-vote on a tie, and awards all when nobody votes in it', async () => {
    await start('voting', END);
    await cast('1', zara);
    await cast('2', griff);

    await expect(closing.close(competitionId, END)).resolves.toMatchObject({
      outcome: 'revote',
      playerNames: ['Griff', 'Zara'],
    });
    await expect(closing.close(competitionId, END)).resolves.toBeUndefined();
    await start('revote', REVOTE_END);
    await expect(cast('1', zara)).resolves.toEqual({ outcome: 'closed' });
    await expect(
      closing.close(competitionId, REVOTE_END),
    ).resolves.toMatchObject({ outcome: 'awarded' });
    await expect(winners()).resolves.toEqual(
      [zara, griff].toSorted((a, b) => a - b),
    );
  });

  it('has a round without a deadline due, until its ballot is posted', async () => {
    await expect(closing.dueCompetitionIds(NOW)).resolves.toEqual([
      competitionId,
    ]);
    await start('voting', END);

    await expect(closing.dueCompetitionIds(NOW)).resolves.toEqual([]);
  });

  it('has a re-vote due before it starts and at its deadline', async () => {
    await start('voting', END);
    await cast('1', zara);
    await cast('2', griff);
    await closing.close(competitionId, END);

    await expect(closing.dueCompetitionIds(END)).resolves.toEqual([
      competitionId,
    ]);
    await start('revote', REVOTE_END);
    await expect(closing.dueCompetitionIds(END)).resolves.toEqual([]);
    await expect(closing.dueCompetitionIds(REVOTE_END)).resolves.toEqual([
      competitionId,
    ]);
  });

  it('keeps the first deadline when a round is started again', async () => {
    await expect(start('voting', END)).resolves.toBe(true);
    await expect(start('voting', REVOTE_END)).resolves.toBe(false);

    await expect(
      votes.roundState({ competitionId, round: 'voting' }, NOW),
    ).resolves.toEqual({ state: 'running', endsAt: END });
  });

  it('ignores votes for a player whose nominations were removed', async () => {
    await start('voting', END);
    await cast('1', zara);
    await cast('2', zara);
    await cast('3', griff);
    await removeNominations(zara);

    await expect(cast('1', zara)).resolves.toEqual({
      outcome: 'not_candidate',
    });
    await expect(closing.close(competitionId, END)).resolves.toMatchObject({
      playerNames: ['Griff'],
    });
  });

  it('waits for a vote being cast, and counts it', async () => {
    await start('voting', END);
    const voteStored = Promise.withResolvers<undefined>();
    const commitVote = Promise.withResolvers<undefined>();
    const casting = db.transaction(async (tx) => {
      // What casting a vote holds while it stores the vote.
      await tx
        .select()
        .from(competitionNominations)
        .where(eq(competitionNominations.competitionId, competitionId))
        .for('update');
      await tx.insert(nominationVotes).values({
        competitionId,
        round: 'voting',
        voterDiscordUserId: '1',
        playerId: griff,
      });
      voteStored.resolve(undefined);
      await commitVote.promise;
    });
    await voteStored.promise;
    const closed = closing.close(competitionId, END);
    try {
      await vi.waitFor(async () => {
        const waiting = await db.execute(
          sql`SELECT 1 FROM pg_locks WHERE NOT granted`,
        );
        expect(waiting).not.toHaveLength(0);
      });
    } finally {
      commitVote.resolve(undefined);
      await casting;
    }

    await expect(closed).resolves.toMatchObject({
      outcome: 'awarded',
      playerNames: ['Griff'],
    });
  });

  it('awards nothing without votes', async () => {
    await start('voting', END);

    await expect(closing.close(competitionId, END)).resolves.toMatchObject({
      outcome: 'no_votes',
    });
    await expect(winners()).resolves.toEqual([]);
  });

  it('gives up before posting a ballot when no candidate is left', async () => {
    await removeNominations(zara);
    await removeNominations(griff);

    await expect(closing.close(competitionId, NOW)).resolves.toMatchObject({
      outcome: 'no_candidates',
    });
  });

  it('leaves an award made elsewhere as it is', async () => {
    const { teamEraId } = defined(
      (await db.select().from(players).where(eq(players.id, zara))).at(0),
    );
    await db
      .insert(trophyAwards)
      .values({ trophyId, competitionId, teamEraId, playerId: zara });

    await expect(closing.close(competitionId, NOW)).resolves.toMatchObject({
      outcome: 'already_awarded',
    });
    await expect(winners()).resolves.toEqual([zara]);
  });

  it('keeps one standing message per part, and lets it be replaced', async () => {
    const round = { competitionId, round: 'voting' } as const;
    const part = { ...round, position: 0, contentHash: 'a' };
    const first = await ballots.addMessage({ ...part, discordMessageId: '1' });
    await expect(
      ballots.addMessage({ ...part, discordMessageId: '2' }),
    ).rejects.toThrow();
    await ballots.markRemoved(first.id, NOW);
    await ballots.addMessage({ ...part, discordMessageId: '2' });

    expect((await ballots.list())[0]?.messages).toMatchObject([
      { discordMessageId: '2' },
    ]);
    await ballots.markClosed(round, NOW);
    expect((await ballots.list())[0]?.messages).toEqual([]);
  });
});

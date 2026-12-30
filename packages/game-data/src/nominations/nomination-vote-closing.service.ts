import type {
  Db,
  DbOrTx,
  NewCompetitionNomination,
} from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionGroups,
  competitionNominations,
  competitions,
  DB,
  eq,
  isNull,
  lte,
  or,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { TrophyAwardsService } from '../trophy-awards/trophy-awards.service';
import { NominatedTrophiesService } from './nominated-trophies.service';
import { NominationVoteTallyService } from './nomination-vote-tally.service';

/** How a round of voting ended. The names are the winners' or the tied players'. */
export type ClosedVote = { competitionName: string } & (
  | { outcome: 'awarded' | 'revote'; playerNames: string[] }
  | { outcome: 'already_awarded' | 'no_votes' | 'no_candidates' }
);

/** What closing a round changes besides the awards. */
type StageChange = Pick<
  NewCompetitionNomination,
  'stage' | 'resultAnnouncedAt' | 'revoteCandidatePlayerIds'
>;

/**
 * Ends rounds of voting: awards the winner, starts a re-vote between tied
 * players, or gives up when there is nothing to award. Awards and stage change
 * are one transaction holding the competition's nomination row, so concurrent
 * runs close a round once and no vote slips in.
 */
@Injectable()
export class NominationVoteClosingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly trophies: NominatedTrophiesService,
    private readonly votes: NominationVoteTallyService,
    private readonly awards: TrophyAwardsService,
  ) {}

  /**
   * The competitions `close` may have something to do for: those whose round
   * is past its deadline, and those whose round has not started, which may
   * turn out to need none.
   */
  async dueCompetitionIds(now: Date): Promise<number[]> {
    const { competitionId, stage, votingEndsAt, revoteEndsAt } =
      competitionNominations;
    const due = await this.db
      .select({ competitionId })
      .from(competitionNominations)
      .where(
        or(
          and(
            eq(stage, 'voting'),
            or(isNull(votingEndsAt), lte(votingEndsAt, now)),
          ),
          and(
            eq(stage, 'revote'),
            or(isNull(revoteEndsAt), lte(revoteEndsAt, now)),
          ),
        ),
      )
      .orderBy(asc(competitionId));
    return due.map((row) => row.competitionId);
  }

  /** Closes the competition's round; undefined when it is to be left alone. */
  async close(
    competitionId: number,
    now: Date,
  ): Promise<ClosedVote | undefined> {
    return this.db.transaction(async (tx) => {
      const [stored] = await tx
        .select()
        .from(competitionNominations)
        .where(eq(competitionNominations.competitionId, competitionId))
        .for('update');
      if (stored === undefined) {
        return undefined;
      }
      const { stage: round } = stored;
      if (round !== 'voting' && round !== 'revote') {
        return undefined;
      }
      const endsAt =
        round === 'voting' ? stored.votingEndsAt : stored.revoteEndsAt;
      if (endsAt !== null && endsAt > now) {
        return undefined;
      }
      const move = async (change: StageChange): Promise<void> => {
        await tx
          .update(competitionNominations)
          .set(change)
          .where(eq(competitionNominations.id, stored.id));
      };
      const { name: competitionName, ...scope } = await this.competition(
        competitionId,
        tx,
      );
      const trophyIds = await this.trophies.acceptingIds(scope, tx);
      if (await this.trophies.isAwarded(competitionId, trophyIds, tx)) {
        await move({ stage: 'awarded', resultAnnouncedAt: now });
        return { outcome: 'already_awarded', competitionName };
      }
      const tally = await this.votes.tally(competitionId, round, tx);
      if (tally.length === 0) {
        await move({ stage: 'unawarded' });
        return { outcome: 'no_candidates', competitionName };
      }
      if (endsAt === null) {
        return undefined;
      }
      if (
        round === 'voting' &&
        tally.every((candidate) => candidate.votes === 0)
      ) {
        await move({ stage: 'unawarded' });
        return { outcome: 'no_votes', competitionName };
      }
      const leaders = this.votes.leaders(tally);
      const playerNames = leaders.map((leader) => leader.playerName);
      if (round === 'voting' && leaders.length > 1) {
        await move({
          stage: 'revote',
          revoteCandidatePlayerIds: leaders.map((leader) => leader.playerId),
        });
        return { outcome: 'revote', competitionName, playerNames };
      }
      if (trophyIds.length === 0) {
        throw new Error(
          `Competition ${competitionId} has no trophy that takes nominations any more, so its vote cannot be awarded`,
        );
      }
      for (const trophyId of trophyIds) {
        for (const { playerId } of leaders) {
          await this.awards.awardNew(tx, { trophyId, competitionId, playerId });
        }
      }
      await move({ stage: 'awarded' });
      return { outcome: 'awarded', competitionName, playerNames };
    });
  }

  private async competition(
    competitionId: number,
    tx: DbOrTx,
  ): Promise<{ name: string; competitionGroupId: number; leagueId: number }> {
    const [competition] = await tx
      .select({
        name: competitions.name,
        competitionGroupId: competitions.competitionGroupId,
        leagueId: competitionGroups.leagueId,
      })
      .from(competitions)
      .innerJoin(
        competitionGroups,
        eq(competitionGroups.id, competitions.competitionGroupId),
      )
      .where(eq(competitions.id, competitionId));
    if (competition === undefined) {
      throw new Error(`Competition ${competitionId} does not exist`);
    }
    return competition;
  }
}

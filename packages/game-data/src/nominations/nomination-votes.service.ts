import type { Db, DbOrTx } from '@blood-bowl-tracker/db';
import {
  and,
  competitionNominations,
  DB,
  eq,
  nominationVotes,
} from '@blood-bowl-tracker/db';
import type {
  NominationStage,
  NominationVoteRound,
} from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import { NominationVoteTallyService } from './nomination-vote-tally.service';

/** One round of voting in one competition. */
export interface VotingRound {
  competitionId: number;
  round: NominationVoteRound;
}

/** Whether a round takes votes; `not_started` until its ballot is posted. */
export type VotingRoundState =
  | { state: 'running'; endsAt: Date }
  | { state: 'not_started' }
  | { state: 'closed' };

export interface VoteInput extends VotingRound {
  playerId: number;
  voterDiscordUserId: string;
}

/** What came of a vote. */
export type CastVoteResult =
  | { outcome: 'recorded'; playerName: string; endsAt: Date }
  | { outcome: 'not_started' | 'closed' | 'not_candidate' };

/** The stored columns that say whether a round takes votes. */
interface StoredRound {
  stage: NominationStage;
  votingEndsAt: Date | null;
  revoteEndsAt: Date | null;
}

const ROUND_COLUMNS = {
  stage: competitionNominations.stage,
  votingEndsAt: competitionNominations.votingEndsAt,
  revoteEndsAt: competitionNominations.revoteEndsAt,
};

/**
 * Stores votes, one per voter and round, changeable until the deadline. Who
 * may vote is for the caller to check.
 *
 * A vote is checked and stored while holding the competition's nomination row,
 * which closing the round and removing a nomination hold too. So a vote
 * is either counted or refused, and one voter's clicks are handled in turn.
 */
@Injectable()
export class NominationVotesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tally: NominationVoteTallyService,
  ) {}

  async roundState(
    { competitionId, round }: VotingRound,
    now: Date,
  ): Promise<VotingRoundState> {
    const [stored] = await this.db
      .select(ROUND_COLUMNS)
      .from(competitionNominations)
      .where(eq(competitionNominations.competitionId, competitionId));
    return this.stateOf(stored, round, now);
  }

  /** The player a voter has chosen, who may no longer be a candidate. */
  async currentVote(
    round: VotingRound,
    voterDiscordUserId: string,
  ): Promise<number | undefined> {
    return (await this.findVote(this.db, round, voterDiscordUserId))?.playerId;
  }

  async cast(vote: VoteInput, now: Date): Promise<CastVoteResult> {
    return this.db.transaction(async (tx) => {
      const [stored] = await tx
        .select(ROUND_COLUMNS)
        .from(competitionNominations)
        .where(eq(competitionNominations.competitionId, vote.competitionId))
        .for('update');
      const state = this.stateOf(stored, vote.round, now);
      if (state.state !== 'running') {
        return { outcome: state.state };
      }
      const candidate = (
        await this.tally.candidates(vote.competitionId, vote.round, tx)
      ).find(({ playerId }) => playerId === vote.playerId);
      if (candidate === undefined) {
        return { outcome: 'not_candidate' };
      }
      const existing = await this.findVote(tx, vote, vote.voterDiscordUserId);
      if (existing === undefined) {
        await tx.insert(nominationVotes).values(vote);
      } else if (existing.playerId !== vote.playerId) {
        await tx
          .update(nominationVotes)
          .set({ playerId: vote.playerId })
          .where(eq(nominationVotes.id, existing.id));
      }
      return {
        outcome: 'recorded',
        playerName: candidate.playerName,
        endsAt: state.endsAt,
      };
    });
  }

  private stateOf(
    stored: StoredRound | undefined,
    round: NominationVoteRound,
    now: Date,
  ): VotingRoundState {
    if (stored?.stage !== round) {
      return { state: 'closed' };
    }
    const endsAt =
      round === 'voting' ? stored.votingEndsAt : stored.revoteEndsAt;
    if (endsAt === null) {
      return { state: 'not_started' };
    }
    return endsAt > now ? { state: 'running', endsAt } : { state: 'closed' };
  }

  private async findVote(
    db: DbOrTx,
    { competitionId, round }: VotingRound,
    voterDiscordUserId: string,
  ): Promise<{ id: number; playerId: number } | undefined> {
    const [vote] = await db
      .select({ id: nominationVotes.id, playerId: nominationVotes.playerId })
      .from(nominationVotes)
      .where(
        and(
          eq(nominationVotes.competitionId, competitionId),
          eq(nominationVotes.round, round),
          eq(nominationVotes.voterDiscordUserId, voterDiscordUserId),
        ),
      );
    return vote;
  }
}

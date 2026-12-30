import type { Db, DbOrTx } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionNominations,
  count,
  DB,
  eq,
  inArray,
  isNull,
  nominations,
  nominationVotes,
  players,
} from '@blood-bowl-tracker/db';
import type { NominationVoteRound } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

/** A player who can be voted for. */
export interface VoteCandidate {
  playerId: number;
  playerName: string;
}

export interface CandidateVotes extends VoteCandidate {
  votes: number;
}

/**
 * Who can be voted for in a round, and how the votes stand. A candidate is a
 * player with a standing nomination, in a re-vote only one who tied. Votes for
 * anyone else do not count.
 *
 * The counts are secret while a round runs: only closing it and announcing its
 * result may read them.
 */
@Injectable()
export class NominationVoteTallyService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** The round's candidates by name. */
  async candidates(
    competitionId: number,
    round: NominationVoteRound,
    db: DbOrTx = this.db,
  ): Promise<VoteCandidate[]> {
    const tied =
      round === 'revote'
        ? await this.tiedPlayerIds(competitionId, db)
        : undefined;
    if (tied?.length === 0) {
      return [];
    }
    return db
      .selectDistinct({ playerId: players.id, playerName: players.name })
      .from(nominations)
      .innerJoin(players, eq(players.id, nominations.playerId))
      .where(
        and(
          eq(nominations.competitionId, competitionId),
          isNull(nominations.removedAt),
          tied === undefined ? undefined : inArray(nominations.playerId, tied),
        ),
      )
      .orderBy(asc(players.name), asc(players.id));
  }

  /** Every candidate with their votes, in the order of `candidates`. */
  async tally(
    competitionId: number,
    round: NominationVoteRound,
    db: DbOrTx = this.db,
  ): Promise<CandidateVotes[]> {
    const candidates = await this.candidates(competitionId, round, db);
    const counted = await db
      .select({ playerId: nominationVotes.playerId, votes: count() })
      .from(nominationVotes)
      .where(
        and(
          eq(nominationVotes.competitionId, competitionId),
          eq(nominationVotes.round, round),
        ),
      )
      .groupBy(nominationVotes.playerId);
    const votes = new Map(counted.map((row) => [row.playerId, row.votes]));
    return candidates.map((candidate) => ({
      ...candidate,
      votes: votes.get(candidate.playerId) ?? 0,
    }));
  }

  /** The candidates with the most votes: all of them when nobody voted. */
  leaders(tally: readonly CandidateVotes[]): CandidateVotes[] {
    const most = Math.max(...tally.map((candidate) => candidate.votes));
    return tally.filter((candidate) => candidate.votes === most);
  }

  private async tiedPlayerIds(
    competitionId: number,
    db: DbOrTx,
  ): Promise<number[]> {
    const [stored] = await db
      .select({ playerIds: competitionNominations.revoteCandidatePlayerIds })
      .from(competitionNominations)
      .where(eq(competitionNominations.competitionId, competitionId));
    return stored?.playerIds ?? [];
  }
}

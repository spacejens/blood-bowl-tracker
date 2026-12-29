import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionNominations,
  competitions,
  DB,
  eq,
  inArray,
  isNull,
  nominationBallotMessages,
} from '@blood-bowl-tracker/db';
import { NOMINATION_VOTE_ROUNDS } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import type { VotingRound } from './nomination-votes.service';

/** One posted message of a ballot; `position` counts from 0. */
export interface BallotMessage {
  id: number;
  position: number;
  discordMessageId: string;
  contentHash: string;
}

export interface NewBallotMessage extends VotingRound {
  position: number;
  discordMessageId: string;
  contentHash: string;
}

/**
 * The ballot of one round, with its standing messages in order. `pending` has
 * not been posted in full, so its messages are leftovers of an attempt; `over`
 * still shows the round as running.
 */
export type Ballot = VotingRound & {
  competitionName: string;
  messages: BallotMessage[];
} & (
    | { status: 'pending' }
    | { status: 'running'; endsAt: Date }
    | { status: 'over' }
  );

const MESSAGE_COLUMNS = {
  id: nominationBallotMessages.id,
  position: nominationBallotMessages.position,
  discordMessageId: nominationBallotMessages.discordMessageId,
  contentHash: nominationBallotMessages.contentHash,
};

/** Which Discord messages show which ballot, and when each round started. */
@Injectable()
export class NominationBallotRecordsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Every ballot that may need something done: those of finished rounds not
   * yet marked closed, then those of the rounds held now.
   */
  async list(): Promise<Ballot[]> {
    const current = await this.db
      .select({
        competitionId: competitionNominations.competitionId,
        competitionName: competitions.name,
        stage: competitionNominations.stage,
        votingEndsAt: competitionNominations.votingEndsAt,
        revoteEndsAt: competitionNominations.revoteEndsAt,
      })
      .from(competitionNominations)
      .innerJoin(
        competitions,
        eq(competitions.id, competitionNominations.competitionId),
      )
      .where(inArray(competitionNominations.stage, [...NOMINATION_VOTE_ROUNDS]))
      .orderBy(asc(competitionNominations.competitionId));
    const posted = await this.db
      .select({
        ...MESSAGE_COLUMNS,
        competitionId: nominationBallotMessages.competitionId,
        competitionName: competitions.name,
        round: nominationBallotMessages.round,
      })
      .from(nominationBallotMessages)
      .innerJoin(
        competitions,
        eq(competitions.id, nominationBallotMessages.competitionId),
      )
      .where(
        and(
          isNull(nominationBallotMessages.removedAt),
          isNull(nominationBallotMessages.closedAt),
        ),
      )
      .orderBy(asc(nominationBallotMessages.position));

    const over = new Map<string, Ballot>();
    for (const row of posted) {
      const { competitionId, competitionName, round, ...message } = row;
      const key = this.key(row);
      const ballot = over.get(key) ?? {
        competitionId,
        competitionName,
        round,
        status: 'over' as const,
        messages: [],
      };
      ballot.messages.push(message);
      over.set(key, ballot);
    }
    const running: Ballot[] = [];
    for (const { stage: round, ...row } of current) {
      if (round !== 'voting' && round !== 'revote') {
        continue;
      }
      const { competitionId, competitionName } = row;
      const endsAt = round === 'voting' ? row.votingEndsAt : row.revoteEndsAt;
      const key = this.key({ competitionId, round });
      const ballot = {
        competitionId,
        competitionName,
        round,
        messages: over.get(key)?.messages ?? [],
      };
      over.delete(key);
      running.push(
        endsAt === null
          ? { ...ballot, status: 'pending' }
          : { ...ballot, status: 'running', endsAt },
      );
    }
    return [...over.values(), ...running];
  }

  async addMessage(message: NewBallotMessage): Promise<BallotMessage> {
    const [created] = await this.db
      .insert(nominationBallotMessages)
      .values(message)
      .returning(MESSAGE_COLUMNS);
    if (created === undefined) {
      throw new Error('Inserting a ballot message returned no row');
    }
    return created;
  }

  async setContentHash(id: number, contentHash: string): Promise<void> {
    await this.db
      .update(nominationBallotMessages)
      .set({ contentHash })
      .where(eq(nominationBallotMessages.id, id));
  }

  async markRemoved(id: number, now: Date): Promise<void> {
    await this.db
      .update(nominationBallotMessages)
      .set({ removedAt: now })
      .where(eq(nominationBallotMessages.id, id));
  }

  /** Records that the round's ballot shows that voting is over. */
  async markClosed(
    { competitionId, round }: VotingRound,
    now: Date,
  ): Promise<void> {
    await this.db
      .update(nominationBallotMessages)
      .set({ closedAt: now })
      .where(
        and(
          eq(nominationBallotMessages.competitionId, competitionId),
          eq(nominationBallotMessages.round, round),
          isNull(nominationBallotMessages.removedAt),
        ),
      );
  }

  /**
   * Lets people vote until `endsAt`. False when the round is not waiting to
   * start any more.
   */
  async start(
    { competitionId, round }: VotingRound,
    endsAt: Date,
  ): Promise<boolean> {
    const deadline =
      round === 'voting'
        ? competitionNominations.votingEndsAt
        : competitionNominations.revoteEndsAt;
    const started = await this.db
      .update(competitionNominations)
      .set(
        round === 'voting'
          ? { votingEndsAt: endsAt }
          : { revoteEndsAt: endsAt },
      )
      .where(
        and(
          eq(competitionNominations.competitionId, competitionId),
          eq(competitionNominations.stage, round),
          isNull(deadline),
        ),
      )
      .returning({ id: competitionNominations.id });
    return started.length > 0;
  }

  private key({ competitionId, round }: VotingRound): string {
    return `${competitionId}:${round}`;
  }
}

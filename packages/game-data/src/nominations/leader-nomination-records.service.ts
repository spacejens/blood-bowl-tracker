import type { Db, SQL } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionNominations,
  DB,
  eq,
  isNull,
  nominations,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

/** One player the bot nominates for leading a competition. */
export interface LeaderNomination {
  playerId: number;
  reason: string;
  /** The bot's own user id. */
  nominatorDiscordUserId: string;
}

/** All the leader nominations of one competition. */
export interface StoreLeaderNominationsOptions {
  competitionId: number;
  /**
   * At most one entry per player. Empty when nobody leads anything, which
   * still counts as dealt with.
   */
  leaders: readonly LeaderNomination[];
  at: Date;
}

/**
 * Stores the bot's nominations of a competition's statistical leaders, once
 * per competition: all of them and the mark that it is done go in one
 * transaction, so a set is never partial and never repeated, also not after
 * an admin removed one.
 */
@Injectable()
export class LeaderNominationRecordsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * The competitions in their grace period whose leaders are still to be
   * nominated, one whose deadline has passed included.
   */
  async due(): Promise<number[]> {
    const rows = await this.db
      .select({ competitionId: competitionNominations.competitionId })
      .from(competitionNominations)
      .where(this.isDue())
      .orderBy(asc(competitionNominations.competitionId));
    return rows.map((row) => row.competitionId);
  }

  /**
   * Returns the ids of the new nominations: none when there are no leaders,
   * or when the competition is no longer due. Does not ask whether people may
   * still nominate, since the leaders are nominated late rather than not.
   */
  async store({
    competitionId,
    leaders,
    at,
  }: StoreLeaderNominationsOptions): Promise<number[]> {
    return this.db.transaction(async (tx) => {
      const held = await tx
        .select({ id: competitionNominations.id })
        .from(competitionNominations)
        .where(
          and(
            eq(competitionNominations.competitionId, competitionId),
            this.isDue(),
          ),
        )
        .for('update');
      if (held.length === 0) {
        return [];
      }
      const created =
        leaders.length === 0
          ? []
          : await tx
              .insert(nominations)
              .values(
                leaders.map((leader) => ({
                  ...leader,
                  competitionId,
                  matchId: null,
                  byBot: true,
                })),
              )
              .returning({ id: nominations.id });
      await tx
        .update(competitionNominations)
        .set({ leadersNominatedAt: at })
        .where(eq(competitionNominations.competitionId, competitionId));
      return created.map((row) => row.id);
    });
  }

  private isDue(): SQL | undefined {
    return and(
      eq(competitionNominations.stage, 'grace'),
      isNull(competitionNominations.leadersNominatedAt),
    );
  }
}

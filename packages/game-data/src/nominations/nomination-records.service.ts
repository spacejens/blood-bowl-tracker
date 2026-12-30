import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  competitionNominations,
  DB,
  eq,
  getTableName,
  isNull,
  isUniqueViolationOn,
  nominations,
  takesNominationsNow,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

/** One nomination to store. The caller has checked the player and match. */
export interface NewNominationInput {
  competitionId: number;
  playerId: number;
  /** Undefined when the nomination is not about one match. */
  matchId: number | undefined;
  reason: string;
  /** The bot's own user id for a nomination it makes itself. */
  nominatorDiscordUserId: string;
  byBot: boolean;
}

/** What came of storing a nomination. */
export type CreateNominationResult =
  | { outcome: 'created'; nominationId: number }
  | { outcome: 'closed' }
  | { outcome: 'duplicate' };

/** Who asks for a nomination to be removed. */
export interface NominationRemover {
  discordUserId: string;
  /** Whether they may remove other people's nominations. */
  isAdmin: boolean;
}

/** Why a nomination was not removed. */
export type RemoveNominationRefusal =
  'not_found' | 'not_owner' | 'closed' | 'awarded' | 'unawarded';

/** What came of removing a nomination. */
export type RemoveNominationResult =
  | {
      outcome: 'removed';
      /** The nomination's post, null when it has none. */
      channelMessageId: string | null;
    }
  | { outcome: RemoveNominationRefusal };

/**
 * Stores and removes nominations. Both decide on the competition's stage in
 * the transaction that writes, holding its row, so a stage change cannot
 * slip in between.
 */
@Injectable()
export class NominationRecordsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Stores a nomination, unless its competition takes none right now, or it
   * is the bot's and the bot has already nominated the player for the match.
   */
  async create(input: NewNominationInput): Promise<CreateNominationResult> {
    try {
      return await this.insertIfOpen(input);
    } catch (error) {
      // The table's only unique index is the one on the bot's nominations. Not
      // ON CONFLICT DO NOTHING: on a history-tracked table that fails at commit.
      if (isUniqueViolationOn(error, getTableName(nominations))) {
        return { outcome: 'duplicate' };
      }
      throw error;
    }
  }

  private async insertIfOpen(
    input: NewNominationInput,
  ): Promise<CreateNominationResult> {
    return this.db.transaction(async (tx) => {
      const open = await tx
        .select({ id: competitionNominations.id })
        .from(competitionNominations)
        .where(
          and(
            eq(competitionNominations.competitionId, input.competitionId),
            takesNominationsNow(competitionNominations),
          ),
        )
        .for('share');
      if (open.length === 0) {
        return { outcome: 'closed' };
      }
      const [created] = await tx
        .insert(nominations)
        .values({ ...input, matchId: input.matchId ?? null })
        .returning({ id: nominations.id });
      if (created === undefined) {
        throw new Error('Inserting a nomination returned no row');
      }
      return { outcome: 'created', nominationId: created.id };
    });
  }

  /**
   * Stores the id of a nomination's post. False when the nomination has been
   * removed since, in which case nobody else will delete that post.
   */
  async setChannelMessageId(
    nominationId: number,
    channelMessageId: string,
  ): Promise<boolean> {
    const stored = await this.db
      .update(nominations)
      .set({ channelMessageId })
      .where(
        and(eq(nominations.id, nominationId), isNull(nominations.removedAt)),
      )
      .returning({ id: nominations.id });
    return stored.length > 0;
  }

  /**
   * Removes a nomination, or says why not. Its nominator may while the
   * competition takes nominations; an admin may remove anyone's until voting
   * is over, with or without an award. One already removed counts as not found.
   */
  async remove(
    nominationId: number,
    by: NominationRemover,
  ): Promise<RemoveNominationResult> {
    return this.db.transaction(async (tx) => {
      const [found] = await tx
        .select({
          nominatorDiscordUserId: nominations.nominatorDiscordUserId,
          channelMessageId: nominations.channelMessageId,
          stage: competitionNominations.stage,
          takesNominations: takesNominationsNow(competitionNominations),
        })
        .from(nominations)
        .innerJoin(
          competitionNominations,
          eq(competitionNominations.competitionId, nominations.competitionId),
        )
        .where(
          and(eq(nominations.id, nominationId), isNull(nominations.removedAt)),
        )
        .for('update');
      if (found === undefined) {
        return { outcome: 'not_found' };
      }
      if (!by.isAdmin && found.nominatorDiscordUserId !== by.discordUserId) {
        return { outcome: 'not_owner' };
      }
      if (found.stage === 'awarded' || found.stage === 'unawarded') {
        return { outcome: found.stage };
      }
      if (!by.isAdmin && !found.takesNominations) {
        return { outcome: 'closed' };
      }
      await tx
        .update(nominations)
        .set({ removedAt: new Date() })
        .where(eq(nominations.id, nominationId));
      return { outcome: 'removed', channelMessageId: found.channelMessageId };
    });
  }
}

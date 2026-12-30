import type { Db, DbOrTx } from '@blood-bowl-tracker/db';
import {
  and,
  DB,
  eq,
  inArray,
  or,
  trophies,
  trophyAwards,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

/** What a trophy can be scoped to, of one competition. */
export interface TrophyScope {
  competitionGroupId: number;
  leagueId: number;
}

/** The trophies a competition takes nominations for. */
@Injectable()
export class NominatedTrophiesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** The nomination-accepting trophies of the group or of its league. */
  async acceptingIds(
    { competitionGroupId, leagueId }: TrophyScope,
    db: DbOrTx = this.db,
  ): Promise<number[]> {
    const accepting = await db
      .select({ id: trophies.id })
      .from(trophies)
      .where(
        and(
          eq(trophies.acceptsNominations, true),
          or(
            eq(trophies.competitionGroupId, competitionGroupId),
            eq(trophies.leagueId, leagueId),
          ),
        ),
      );
    return accepting.map((trophy) => trophy.id);
  }

  /** Whether the competition has an award of any of the trophies. */
  async isAwarded(
    competitionId: number,
    trophyIds: number[],
    db: DbOrTx = this.db,
  ): Promise<boolean> {
    if (trophyIds.length === 0) {
      return false;
    }
    const awards = await db
      .select({ id: trophyAwards.id })
      .from(trophyAwards)
      .where(
        and(
          eq(trophyAwards.competitionId, competitionId),
          inArray(trophyAwards.trophyId, trophyIds),
        ),
      )
      .limit(1);
    return awards.length > 0;
  }
}

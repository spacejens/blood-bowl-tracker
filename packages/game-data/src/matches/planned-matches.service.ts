import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  DB,
  eq,
  inArray,
  isUnplayed,
  isUpcoming,
  lt,
  matches,
  matchExternalIds,
  matchTeams,
  sql,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { GameDataError } from '../shared/game-data-error';

/**
 * A match is linked to more teams than it should have. A team link is a
 * tracked row, which cannot be deleted, so the match cannot be brought down
 * to its current teams.
 */
export class SurplusMatchTeamsError extends GameDataError {}

/** Options for {@link PlannedMatchesService.removeUnlisted}. */
export interface RemoveUnlistedOptions {
  competitionId: number;
  /** The external system whose list of matches is given. */
  externalSystemId: number;
  /** The id of every match the source lists for the competition. */
  listedExternalIds: ReadonlySet<string>;
  /**
   * Leave a match changed at or after this time alone: the source's list may
   * be older than the change. A write that changes nothing does not count.
   */
  storedBefore: Date;
}

/** One match {@link PlannedMatchesService.removeUnlisted} flagged. */
export interface RemovedPlannedMatch {
  matchId: number;
  /** Its external ids under the system. */
  externalIds: string[];
}

/** Options for {@link PlannedMatchesService.replaceTeams}. */
export interface ReplaceTeamsOptions {
  matchId: number;
  /** The match's current teams: exactly these are linked afterwards. */
  teamEraIds: number[];
}

/**
 * Follows a source's changes to matches not played yet: a match it drops and
 * a match whose teams it changes. Neither ever touches a played match.
 */
@Injectable()
export class PlannedMatchesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Flags as removed every upcoming match of the competition that the source
   * knows (it has an id under the system) but no longer lists under any of
   * its ids. Returns the matches flagged. The update repeats the conditions,
   * so a match played or changed since it was read is left alone.
   */
  async removeUnlisted({
    competitionId,
    externalSystemId,
    listedExternalIds,
    storedBefore,
  }: RemoveUnlistedOptions): Promise<RemovedPlannedMatch[]> {
    const rows = await this.db
      .select({
        matchId: matches.id,
        externalId: matchExternalIds.externalId,
      })
      .from(matches)
      .innerJoin(matchExternalIds, eq(matchExternalIds.matchId, matches.id))
      .where(
        and(
          isUpcoming(matches),
          eq(matches.competitionId, competitionId),
          eq(matchExternalIds.externalSystemId, externalSystemId),
          lt(matches.updatedAt, storedBefore),
        ),
      );
    const idsByMatch = new Map<number, string[]>();
    for (const { matchId, externalId } of rows) {
      idsByMatch.set(matchId, [...(idsByMatch.get(matchId) ?? []), externalId]);
    }
    const unlisted = [...idsByMatch]
      .filter(([, ids]) => !ids.some((id) => listedExternalIds.has(id)))
      .map(([matchId, externalIds]) => ({ matchId, externalIds }));
    if (unlisted.length === 0) {
      return [];
    }
    const flagged = await this.db
      .update(matches)
      .set({ removed: true })
      .where(
        and(
          inArray(
            matches.id,
            unlisted.map(({ matchId }) => matchId),
          ),
          isUpcoming(matches),
          lt(matches.updatedAt, storedBefore),
        ),
      )
      .returning({ id: matches.id });
    const flaggedIds = new Set(flagged.map(({ id }) => id));
    return unlisted.filter(({ matchId }) => flaggedIds.has(matchId));
  }

  /**
   * Links an unplayed match to exactly the given teams. The link of a team no
   * longer in the match is updated to a new team, which keeps the old one in
   * history, and a missing link is inserted; none is deleted. The match row
   * is locked while its teams change, so an import that plays it meanwhile
   * waits. Resolves `applied: false`, writing nothing, for a played match.
   */
  async replaceTeams({
    matchId,
    teamEraIds,
  }: ReplaceTeamsOptions): Promise<{ applied: boolean }> {
    return await this.db.transaction(async (tx) => {
      const unplayed = (
        await tx
          .select({ id: matches.id })
          .from(matches)
          .where(and(eq(matches.id, matchId), isUnplayed(matches)))
          .for('update')
      ).at(0);
      if (unplayed === undefined) {
        return { applied: false };
      }
      const links = await tx
        .select({ id: matchTeams.id, teamEraId: matchTeams.teamEraId })
        .from(matchTeams)
        .where(eq(matchTeams.matchId, matchId))
        .orderBy(asc(matchTeams.id));
      const current = new Set(teamEraIds);
      if (links.length > current.size) {
        throw new SurplusMatchTeamsError(
          `Match ${matchId} is linked to ${links.length} teams, more than the ${current.size} it should have, and a team link cannot be deleted.`,
        );
      }
      const linked = new Set(links.map(({ teamEraId }) => teamEraId));
      const missing = [...current].filter((id) => !linked.has(id));
      const stale = links.filter(({ teamEraId }) => !current.has(teamEraId));
      // There are at most as many links as current teams, so every stale link
      // has a missing team to take over.
      for (const [index, link] of stale.entries()) {
        await tx
          .update(matchTeams)
          .set({ teamEraId: missing[index] })
          .where(eq(matchTeams.id, link.id));
      }
      const toInsert = missing.slice(stale.length);
      if (toInsert.length > 0) {
        await tx
          .insert(matchTeams)
          .values(toInsert.map((teamEraId) => ({ matchId, teamEraId })));
      }
      // A team link's write leaves the match row's updated_at alone, so a
      // change of teams stamps it, for removeUnlisted's cutoff to see.
      if (missing.length > 0) {
        await tx
          .update(matches)
          .set({ updatedAt: sql`now()` })
          .where(eq(matches.id, matchId));
      }
      return { applied: true };
    });
  }
}

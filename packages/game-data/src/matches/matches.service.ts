import type {
  ExternalId,
  ResolveResult,
  UpsertMatch,
} from '@blood-bowl-tracker/api-contract';
import type { Db, DbOrTx, Match } from '@blood-bowl-tracker/db';
import {
  and,
  competitions,
  countDistinct,
  DB,
  eq,
  inArray,
  isPlayed,
  isUnplayed,
  matches,
  matchExternalIds,
  matchTeams,
  playedAtOf,
  sql,
} from '@blood-bowl-tracker/db';
import type {
  CompetitionType,
  MatchCategory,
} from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import { GameDataError } from '../shared/game-data-error';
import { resolveByExternalIds } from '../shared/resolve-by-external-ids';
import { upsertByExternalIds } from '../shared/upsert-by-external-ids';
import { UpsertConflictError } from '../shared/upsert-conflict-error';

export class MatchUpsertConflictError extends UpsertConflictError {}

/**
 * A match's category does not fit its competition's type (e.g. `cup_final`
 * on a season, or any `season_*` stage on a cup). Enforced here rather than
 * in the database: Postgres cannot cross-reference `competitions` from a
 * plain `check()` on `matches`, and a trigger would cost more complexity than
 * this one check is worth (see `MATCH_CATEGORIES` in
 * `@blood-bowl-tracker/domain-enums`).
 */
export class MatchCategoryMismatchError extends GameDataError {}

/**
 * A match upsert sent both `playedAt` and `scheduledAt`. A played match
 * never keeps a scheduled time (the `matches_scheduled_only_when_unplayed`
 * check), so the pair is payload feedback rather than a database error.
 */
export class MatchScheduleConflictError extends GameDataError {}

/** Competition types each category is allowed on. `normal` fits both. */
const ALLOWED_COMPETITION_TYPES: Record<
  MatchCategory,
  readonly CompetitionType[]
> = {
  normal: ['season', 'cup'],
  cup_final: ['cup'],
  season_semi_final: ['season'],
  season_final: ['season'],
  season_bronze: ['season'],
  season_qualifier: ['season'],
};

/** Options for {@link MatchesService.upsert}. */
export interface MatchUpsertOptions {
  /**
   * An external system under which the match must carry only the ids this
   * upsert sends. Checked inside the upsert's transaction, after its writes:
   * a match that also carries another id under it (one a concurrent import
   * gave it meanwhile) fails the upsert with a MatchUpsertConflictError, and
   * every write of it rolls back.
   */
  exclusiveExternalSystemId?: number;
  /**
   * Mark the match as awaiting bot nominations if this upsert is what records
   * it as played: a match not stored before, or stored as not yet played. One
   * already played keeps the mark it has. Only live imports ask for this.
   */
  markForBotNominations?: boolean;
}

export interface MatchWithTeamEras extends Match {
  teamEraIds: number[];
}

export interface FindMatchesByFixtureOptions {
  competitionId: number;
  /** The match's name, e.g. "Round 3": it embeds the round. */
  name: string;
  /** Every team era the match must be linked to. */
  teamEraIds: number[];
  /** The external system whose ids are returned. */
  externalSystemId: number;
}

export interface MatchFixtureCandidate {
  matchId: number;
  /** When the stored match was played. */
  playedAt: Date;
  /** The match's external ids under `externalSystemId`. */
  externalIds: string[];
  /**
   * Every team era the match is linked to, the requested ones included: a
   * match may have more teams than were asked for.
   */
  teamEraIds: number[];
}

export interface FindUnplayedExternalIdsOptions {
  competitionId: number;
  /** The external system whose ids are returned. */
  externalSystemId: number;
}

@Injectable()
export class MatchesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async upsert(
    data: UpsertMatch,
    {
      exclusiveExternalSystemId,
      markForBotNominations,
    }: MatchUpsertOptions = {},
  ): Promise<{ match: MatchWithTeamEras; created: boolean }> {
    MatchesService.assertNotBothPlayedAndScheduled(data);
    await this.assertCategoryFitsCompetition(data);
    const marks = markForBotNominations === true && data.playedAt !== undefined;
    const { row: match, created } = await upsertByExternalIds<
      typeof matches,
      typeof matchExternalIds
    >({
      db: this.db,
      // The upsert writes the table and selects no rows to filter by played state.
      // eslint-disable-next-line local/no-raw-matches-table -- upsert write, not a read
      entityTable: matches,
      entityIdColumn: matches.id,
      values: {
        competitionId: data.competitionId,
        playedAt: data.playedAt,
        // Setting playedAt completes a planned match: its scheduled time is
        // cleared in the same write, as the check constraint requires.
        scheduledAt: data.playedAt === undefined ? data.scheduledAt : null,
        name: data.name,
        category: data.category,
        // A write that says when the match is or was played comes from a
        // source that lists it, so it restores a match flagged as removed.
        removed:
          data.playedAt === undefined && data.scheduledAt === undefined
            ? undefined
            : false,
        awaitsBotNominations: marks ? true : undefined,
      },
      // An already-played match never takes a scheduled time (a late
      // "scheduled" notice must not make it not-yet-played again), so on
      // update the stored played_at decides, within the one UPDATE. Clearing
      // the time needs no such check: null suits a match in either state.
      updateOnlyValues: {
        ...(data.scheduledAt !== undefined &&
          data.scheduledAt !== null && {
            scheduledAt: sql`CASE WHEN ${matches.playedAt} IS NULL THEN ${sql.param(data.scheduledAt, matches.scheduledAt)}::timestamptz ELSE NULL END`,
          }),
        // The stored played_at decides within the one UPDATE, so of two
        // overlapping imports only the one that plays the match marks it.
        ...(marks && {
          awaitsBotNominations: sql`CASE WHEN ${matches.playedAt} IS NULL THEN true ELSE ${matches.awaitsBotNominations} END`,
        }),
      },
      externalIdTable: matchExternalIds,
      ownerIdColumn: matchExternalIds.matchId,
      externalSystemIdColumn: matchExternalIds.externalSystemId,
      externalIdColumn: matchExternalIds.externalId,
      externalIds: data.externalIds,
      ConflictErrorClass: MatchUpsertConflictError,
      entityLabelPlural: 'matches',
      buildExternalIdRow: (matchId, externalId) => ({ matchId, ...externalId }),
      ...(exclusiveExternalSystemId !== undefined && {
        afterUpsert: (tx, row) =>
          this.assertOnlySentExternalIds(tx, {
            matchId: row.id,
            externalSystemId: exclusiveExternalSystemId,
            sent: data.externalIds,
          }),
      }),
    });

    const teamEraIds = await this.syncTeams(match.id, data.teamEraIds);
    return { match: { ...match, teamEraIds }, created };
  }

  /** Records that the bot has dealt with nominating for this match. */
  async clearAwaitsBotNominations(matchId: number): Promise<void> {
    await this.db
      .update(matches)
      .set({ awaitsBotNominations: false })
      .where(eq(matches.id, matchId));
  }

  /**
   * The match that already carries this external id, or `{ found: false }`.
   * Lets an importer tell a match it has stored before from a new one before
   * looking for it any other way.
   */
  async resolve(externalId: ExternalId): Promise<ResolveResult> {
    const results = await resolveByExternalIds({
      db: this.db,
      externalIdTable: matchExternalIds,
      ownerIdColumn: matchExternalIds.matchId,
      externalSystemIdColumn: matchExternalIds.externalSystemId,
      externalIdColumn: matchExternalIds.externalId,
      externalIds: [externalId],
    });
    return results.at(0) ?? { found: false };
  }

  /**
   * The matches of a competition with this name that are linked to every
   * given team era, each with when it was played, its external ids under one
   * system and all the team eras it is linked to. Lets an
   * importer find a match it stored under another of the source's ids
   * (TP's old numeric match id) before storing it again under a new one.
   * Only played matches: the source's legacy numeric ids only ever named
   * played matches.
   */
  async findByFixture({
    competitionId,
    name,
    teamEraIds,
    externalSystemId,
  }: FindMatchesByFixtureOptions): Promise<MatchFixtureCandidate[]> {
    const distinctTeamEraIds = [...new Set(teamEraIds)];
    if (distinctTeamEraIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .select({ id: matches.id, playedAt: playedAtOf(matches) })
      .from(matches)
      .innerJoin(matchTeams, eq(matchTeams.matchId, matches.id))
      .where(
        and(
          isPlayed(matches),
          eq(matches.competitionId, competitionId),
          eq(matches.name, name),
          inArray(matchTeams.teamEraId, distinctTeamEraIds),
        ),
      )
      .groupBy(matches.id)
      .having(
        eq(countDistinct(matchTeams.teamEraId), distinctTeamEraIds.length),
      );
    if (rows.length === 0) {
      return [];
    }
    const matchIds = rows.map((row) => row.id);
    const teamRows = await this.db
      .select({
        matchId: matchTeams.matchId,
        teamEraId: matchTeams.teamEraId,
      })
      .from(matchTeams)
      .where(inArray(matchTeams.matchId, matchIds));
    const externalRows = await this.db
      .select({
        matchId: matchExternalIds.matchId,
        externalId: matchExternalIds.externalId,
      })
      .from(matchExternalIds)
      .where(
        and(
          inArray(matchExternalIds.matchId, matchIds),
          eq(matchExternalIds.externalSystemId, externalSystemId),
        ),
      );
    return rows.map(({ id: matchId, playedAt }) => ({
      matchId,
      playedAt,
      externalIds: externalRows
        .filter((row) => row.matchId === matchId)
        .map((row) => row.externalId),
      teamEraIds: teamRows
        .filter((row) => row.matchId === matchId)
        .map((row) => row.teamEraId),
    }));
  }

  /**
   * The external ids, under one system, of a competition's matches not
   * played yet, removed ones included. Lets an importer tell which of the
   * matches its source now shows as played are still stored as unplayed: a
   * removed match its source lists again with a result is completed too.
   */
  async findUnplayedExternalIds({
    competitionId,
    externalSystemId,
  }: FindUnplayedExternalIdsOptions): Promise<string[]> {
    const rows = await this.db
      .select({ externalId: matchExternalIds.externalId })
      .from(matches)
      .innerJoin(matchExternalIds, eq(matchExternalIds.matchId, matches.id))
      .where(
        and(
          isUnplayed(matches),
          eq(matches.competitionId, competitionId),
          eq(matchExternalIds.externalSystemId, externalSystemId),
        ),
      );
    return rows.map((row) => row.externalId);
  }

  /** Throws when the payload sends a played and a scheduled time together. */
  private static assertNotBothPlayedAndScheduled(data: UpsertMatch): void {
    if (
      data.playedAt !== undefined &&
      data.scheduledAt !== undefined &&
      data.scheduledAt !== null
    ) {
      throw new MatchScheduleConflictError(
        'Cannot set both playedAt and scheduledAt on a match: a played match has no scheduled time.',
      );
    }
  }

  /**
   * Throws when `data`'s category cannot occur in `data`'s competition. Runs
   * only when the payload names both — an overlay update that mentions
   * neither has nothing to check against.
   */
  private async assertCategoryFitsCompetition(
    data: UpsertMatch,
  ): Promise<void> {
    const { category, competitionId } = data;
    if (category === undefined || competitionId === undefined) {
      return;
    }
    const competition = (
      await this.db
        .select({ type: competitions.type })
        .from(competitions)
        .where(eq(competitions.id, competitionId))
    ).at(0);
    if (competition === undefined) {
      throw new MatchCategoryMismatchError(
        `Cannot set match category "${category}": competition ${competitionId} does not exist.`,
      );
    }
    if (!ALLOWED_COMPETITION_TYPES[category].includes(competition.type)) {
      throw new MatchCategoryMismatchError(
        `Match category "${category}" is not valid for a competition of type ` +
          `"${competition.type}" (competition ${competitionId}).`,
      );
    }
  }

  /**
   * Throws when the match carries an id under the system that was not sent.
   * Runs after the upsert has updated the match row, which holds that row's
   * lock until the transaction ends: a concurrent upsert of the same row
   * waits for it, so this read sees an id the other one committed.
   */
  private async assertOnlySentExternalIds(
    tx: DbOrTx,
    {
      matchId,
      externalSystemId,
      sent,
    }: {
      matchId: number;
      externalSystemId: number;
      sent: UpsertMatch['externalIds'];
    },
  ): Promise<void> {
    const sentIds = new Set(
      sent
        .filter((id) => id.externalSystemId === externalSystemId)
        .map((id) => id.externalId),
    );
    const stored = await tx
      .select({ externalId: matchExternalIds.externalId })
      .from(matchExternalIds)
      .where(
        and(
          eq(matchExternalIds.matchId, matchId),
          eq(matchExternalIds.externalSystemId, externalSystemId),
        ),
      );
    const unsent = stored
      .map((row) => row.externalId)
      .filter((externalId) => !sentIds.has(externalId));
    if (unsent.length > 0) {
      throw new MatchUpsertConflictError(
        `Match ${matchId} also carries external id(s) ${unsent.join(', ')} under external system ${externalSystemId}, which this upsert did not send`,
      );
    }
  }

  private async syncTeams(
    matchId: number,
    teamEraIds: number[],
  ): Promise<number[]> {
    const existing = await this.db
      .select({ teamEraId: matchTeams.teamEraId })
      .from(matchTeams)
      .where(eq(matchTeams.matchId, matchId));

    const existingIds = existing.map((r) => r.teamEraId);
    const existingSet = new Set(existingIds);
    const toInsert = teamEraIds.filter((id) => !existingSet.has(id));

    if (toInsert.length > 0) {
      await this.db
        .insert(matchTeams)
        .values(toInsert.map((teamEraId) => ({ matchId, teamEraId })));
    }

    return [...existingIds, ...toInsert];
  }
}

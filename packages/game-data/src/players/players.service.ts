import type {
  ExternalId,
  PlayerLookupResult,
  ResolveResult,
  UpsertPlayer,
} from '@blood-bowl-tracker/api-contract';
import type { Db, Player } from '@blood-bowl-tracker/db';
import {
  and,
  DB,
  eq,
  inArray,
  isNull,
  ne,
  or,
  playerExternalIds,
  players,
  sql,
  teamEras,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { JourneymanLonerService } from '../player-skills/journeyman-loner.service';
import { resolveByExternalIds } from '../shared/resolve-by-external-ids';
import { upsertByExternalIds } from '../shared/upsert-by-external-ids';
import { UpsertConflictError } from '../shared/upsert-conflict-error';
import { PlayerCharacteristicsValidationService } from './player-characteristics-validation.service';
import { PlayerLastingInjuryValidationService } from './player-lasting-injury-validation.service';
import { PlayerStatusEventsService } from './player-status-events.service';

export class PlayerUpsertConflictError extends UpsertConflictError {}

/** A `lineUps` id is purely numeric; inducement hires carry `star-…` ids. */
const NUMERIC_EXTERNAL_ID_PATTERN = sql.raw("'^[0-9]+$'");

@Injectable()
export class PlayersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly characteristicsValidation: PlayerCharacteristicsValidationService,
    private readonly lastingInjuryValidation: PlayerLastingInjuryValidationService,
    private readonly journeymen: JourneymanLonerService,
    private readonly statusEvents: PlayerStatusEventsService,
  ) {}

  /**
   * Which player already declares this external-id pair, if any. The
   * single-pair convenience over `resolveBatch`, exactly as every other
   * resolvable entity service spells it.
   */
  async resolve(externalId: ExternalId): Promise<ResolveResult> {
    const [result] = await this.resolveBatch([externalId]);
    return result;
  }

  /**
   * The batched counterpart: one query answers the whole list, index-aligned
   * with the request, and an unmatched pair is `{ found: false }` rather than
   * an error. `tools/import-manual`'s curated trophy awards are the caller
   * this exists for — a manually curated award names its winning player by
   * the external id the BBL/TP importers already created.
   */
  resolveBatch(externalIds: readonly ExternalId[]): Promise<ResolveResult[]> {
    return resolveByExternalIds({
      db: this.db,
      externalIdTable: playerExternalIds,
      ownerIdColumn: playerExternalIds.playerId,
      externalSystemIdColumn: playerExternalIds.externalSystemId,
      externalIdColumn: playerExternalIds.externalId,
      externalIds,
    });
  }

  /**
   * `resolveBatch` plus, for each found player, the current team era and
   * that team era's era: one query joining the external ids to `players`
   * and `team_eras`, answered index-aligned with the request. An unmatched
   * pair is `{ found: false }`. `tools/import-bbl` needs the team era and
   * era to link bounties and trophy awards to a player its players step did
   * not upsert this run.
   */
  async lookupBatch(
    externalIds: readonly ExternalId[],
  ): Promise<PlayerLookupResult[]> {
    if (externalIds.length === 0) {
      return [];
    }
    const rows = await this.db
      .select({
        externalSystemId: playerExternalIds.externalSystemId,
        externalId: playerExternalIds.externalId,
        id: players.id,
        teamEraId: players.teamEraId,
        eraId: teamEras.eraId,
      })
      .from(playerExternalIds)
      .innerJoin(players, eq(players.id, playerExternalIds.playerId))
      .innerJoin(teamEras, eq(teamEras.id, players.teamEraId))
      .where(
        or(
          ...externalIds.map((ref) =>
            and(
              eq(playerExternalIds.externalSystemId, ref.externalSystemId),
              eq(playerExternalIds.externalId, ref.externalId),
            ),
          ),
        ),
      );
    // A tab cannot occur in an external system id (a number) and no
    // external-id format uses one, so the key cannot collide.
    const keyOf = (ref: ExternalId) =>
      `${ref.externalSystemId}\t${ref.externalId}`;
    const rowsByKey = new Map(rows.map((row) => [keyOf(row), row]));
    return externalIds.map((ref): PlayerLookupResult => {
      const row = rowsByKey.get(keyOf(ref));
      return row === undefined
        ? { found: false }
        : {
            found: true,
            id: row.id,
            teamEraId: row.teamEraId,
            eraId: row.eraId,
          };
    });
  }

  /**
   * Any supplied characteristics are validated against `data.rulesSetId`'s
   * declared formats before anything is written; a mismatch throws
   * `CharacteristicFormatMismatchError` and nothing is stored.
   * `rulesSetId` is used only for that check — it is never persisted, so
   * which rules set a player's characteristics were validated against is not
   * itself recorded anywhere.
   *
   * Any supplied lasting injuries are similarly validated — all-or-nothing,
   * and every count a nonnegative integer — before anything is written; a
   * violation throws `LastingInjuryValidationError` and nothing is stored.
   *
   * The journeyman marker is written when given. While it is set after the
   * write, the player's starting Loner is kept (`JourneymanLonerService`).
   * A write that flips the stored marker from true to false (a recruitment)
   * retires that starting Loner, unless his position's starting skills or a
   * star-player position explain it; no other write touches it. If the
   * write commits but the retire then fails, the Loner stays until the
   * marker is set and cleared again. `unspentSpp` is already cleared on
   * every write, so the Loner change needs no further clear.
   *
   * A write that changes the stored status publishes `player_status_changed`
   * in the same transaction (`PlayerStatusEventsService`), so a failed
   * publish rolls the write back.
   */
  async upsert(
    data: UpsertPlayer,
  ): Promise<{ player: Player; created: boolean }> {
    await this.characteristicsValidation.validate(data);
    this.lastingInjuryValidation.validate(data);

    const columns = {
      name: data.name,
      teamEraId: data.teamEraId,
      positionId: data.positionId,
      sppTotal: data.sppTotal,
      // Cleared on every write: anything here can change what it should be,
      // and every import that upserts players ends with the SPP adjustment
      // sync, which writes it back against the final total. Null until then
      // is never wrong.
      unspentSpp: null,
      // Undefined is stripped by upsertByExternalIds, so an omitted status
      // leaves the stored one alone; an explicit null clears it to unknown.
      status: data.status,
      // Undefined is stripped by upsertByExternalIds, so an omitted marker
      // leaves the stored one alone.
      isJourneyman: data.isJourneyman,
      // Undefined keys are stripped by upsertByExternalIds, so a payload
      // that says nothing about characteristics leaves the stored line
      // alone; an explicit null passing really writes null.
      move: data.move,
      strength: data.strength,
      agility: data.agility,
      passing: data.passing,
      armour: data.armour,
      // Undefined keys are stripped by `upsertByExternalIds`, so a payload
      // that says nothing about lasting injuries leaves the stored state
      // alone — the same contract the characteristics above rely on.
      missNextGame: data.missNextGame,
      nigglingInjuryCount: data.nigglingInjuryCount,
      moveReductionCount: data.moveReductionCount,
      strengthReductionCount: data.strengthReductionCount,
      agilityReductionCount: data.agilityReductionCount,
      passingReductionCount: data.passingReductionCount,
      armourReductionCount: data.armourReductionCount,
    };

    // Only a payload clearing the marker can recruit a journeyman, so only
    // then is the stored marker read first.
    const wasJourneyman =
      data.isJourneyman === false &&
      (await this.storedJourneymanMarker(data.externalIds));

    const { row: player, created } = await upsertByExternalIds<
      typeof players,
      typeof playerExternalIds
    >({
      db: this.db,
      entityTable: players,
      entityIdColumn: players.id,
      values: columns,
      externalIdTable: playerExternalIds,
      ownerIdColumn: playerExternalIds.playerId,
      externalSystemIdColumn: playerExternalIds.externalSystemId,
      externalIdColumn: playerExternalIds.externalId,
      externalIds: data.externalIds,
      ConflictErrorClass: PlayerUpsertConflictError,
      entityLabelPlural: 'players',
      buildExternalIdRow: (playerId, externalId) => ({
        playerId,
        ...externalId,
      }),
      // Only a payload that says something about the status can change it,
      // so only then is the previous row read and the event considered.
      readPreviousRow: data.status !== undefined,
      afterUpsert:
        data.status === undefined
          ? undefined
          : (tx, row, previous) =>
              this.statusEvents.publishIfChanged(
                {
                  playerId: row.id,
                  from: previous?.status ?? null,
                  to: row.status,
                },
                tx,
              ),
    });

    // Each re-reads the stored marker under a lock on the player's row and
    // acts only if it still matches, so an overlapping write of the same
    // player cannot apply a stale change.
    if (player.isJourneyman) {
      await this.journeymen.ensureStartingLoner(player.id);
    } else if (wasJourneyman) {
      await this.journeymen.retireStartingLoner(player.id);
    }

    return { player, created };
  }

  /** Whether a player these external ids name is stored as a journeyman. */
  private async storedJourneymanMarker(
    externalIds: readonly ExternalId[],
  ): Promise<boolean> {
    const rows = await this.db
      .select({ isJourneyman: players.isJourneyman })
      .from(players)
      .innerJoin(playerExternalIds, eq(playerExternalIds.playerId, players.id))
      .where(
        or(
          ...externalIds.map((id) =>
            and(
              eq(playerExternalIds.externalSystemId, id.externalSystemId),
              eq(playerExternalIds.externalId, id.externalId),
            ),
          ),
        ),
      )
      .limit(1);
    return rows[0]?.isJourneyman === true;
  }

  /**
   * Marks `retired` every player of the team era whose external ids in the
   * given system include a purely numeric one (a roster `lineUps` id) but none
   * of `presentExternalIds`: a source's roster lists only a team's current
   * players, so one it no longer lists has left the team. A player with
   * several ids in the system stays when any of them is present. A `dead`
   * player is never downgraded; a NULL status is included. Only a numeric
   * external id makes a player a candidate, so inducement hires (whose ids
   * start with `star-`) and players the source never identified are left
   * alone. An empty `presentExternalIds` excludes nothing — callers decide
   * whether an empty source listing may be trusted. The previous statuses are
   * read under a row lock so each player's change is published with what it
   * replaced. Returns the number of rows updated.
   */
  async retireAbsentExternalPlayers(options: {
    teamEraId: number;
    externalSystemId: number;
    presentExternalIds: readonly string[];
  }): Promise<number> {
    const { teamEraId, externalSystemId, presentExternalIds } = options;
    const hasLineUpId = sql`${players.id} in (select ${playerExternalIds.playerId} from ${playerExternalIds} where ${and(
      eq(playerExternalIds.externalSystemId, externalSystemId),
      sql`${playerExternalIds.externalId} ~ ${NUMERIC_EXTERNAL_ID_PATTERN}`,
    )})`;
    const hasPresentId =
      presentExternalIds.length === 0
        ? undefined
        : sql`not exists (select 1 from ${playerExternalIds} where ${and(
            eq(playerExternalIds.playerId, players.id),
            eq(playerExternalIds.externalSystemId, externalSystemId),
            inArray(playerExternalIds.externalId, [...presentExternalIds]),
          )})`;
    return this.db.transaction(async (tx) => {
      const candidates = await tx
        .select({ id: players.id, status: players.status })
        .from(players)
        .where(
          and(
            eq(players.teamEraId, teamEraId),
            or(isNull(players.status), ne(players.status, 'dead')),
            hasLineUpId,
            hasPresentId,
          ),
        )
        .for('update');
      if (candidates.length === 0) {
        return 0;
      }
      const rows = await tx
        .update(players)
        .set({ status: 'retired' })
        .where(
          inArray(
            players.id,
            candidates.map((candidate) => candidate.id),
          ),
        )
        .returning({ id: players.id });
      for (const candidate of candidates) {
        await this.statusEvents.publishIfChanged(
          { playerId: candidate.id, from: candidate.status, to: 'retired' },
          tx,
        );
      }
      return rows.length;
    });
  }
}

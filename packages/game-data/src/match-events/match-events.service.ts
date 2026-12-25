import type { UpsertMatchEvent } from '@blood-bowl-tracker/api-contract';
import type { Db, MatchEvent } from '@blood-bowl-tracker/db';
import {
  DB,
  eq,
  matchEventExternalIds,
  matchEvents,
  matchTeams,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { GameDataError } from '../shared/game-data-error';
import { upsertByExternalIds } from '../shared/upsert-by-external-ids';
import { UpsertConflictError } from '../shared/upsert-conflict-error';
import {
  SPP_EARNING_TYPES,
  SppAwardValuesService,
} from '../spp/spp-award-values.service';
import { PlayerKilledEventsService } from './player-killed-events.service';

export class MatchEventUpsertConflictError extends UpsertConflictError {}

/**
 * A match event payload that breaks a rule of its own, whichever stored event
 * it matches: a death consequence with an action type that cannot cause one,
 * or a team era that does not play in the match.
 */
export class MatchEventValidationError extends GameDataError {}

@Injectable()
export class MatchEventsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sppAwardValues: SppAwardValuesService,
    private readonly killedEvents: PlayerKilledEventsService,
  ) {}

  async upsert(
    data: UpsertMatchEvent,
  ): Promise<{ matchEvent: MatchEvent; created: boolean }> {
    const matchTeamIdByTeamEraId = await this.loadMatchTeams(data.matchId);

    const actingMatchTeamId = this.resolveMatchTeam(
      matchTeamIdByTeamEraId,
      data.actingTeamEraId,
    );
    const consequenceMatchTeamId = this.resolveMatchTeam(
      matchTeamIdByTeamEraId,
      data.consequenceTeamEraId,
    );

    this.assertDeathActionTypeInvariant(data);

    const sppValue = await this.resolveSppValue(data);

    const teamEraIdByMatchTeamId = new Map(
      [...matchTeamIdByTeamEraId].map(([teamEraId, matchTeamId]) => [
        matchTeamId,
        teamEraId,
      ]),
    );
    // A payload can record a death by naming its consequence type, complete a
    // stored death by supplying its victim alone, or correct a stored death's
    // killer by supplying its acting player or team alone. Any of these may
    // change what is known about a death, so each reads the previous row
    // (under a row lock, one extra query per such update) and leaves the
    // decision to publish to PlayerKilledEventsService, which publishes
    // nothing for a row that is not a death or whose facts did not change.
    // Acting fields are on most ordinary events too, so those also pay the
    // read; a payload touching none of these fields cannot change a death.
    const mayChangeDeath =
      data.consequenceType === 'death' ||
      (data.consequencePlayerId !== undefined &&
        data.consequencePlayerId !== null) ||
      data.actingPlayerId !== undefined ||
      data.actingTeamEraId !== undefined;

    // Every field is passed through exactly as supplied: `undefined` means the
    // payload said nothing about that column and upsertByExternalIds strips it,
    // while an explicit `null` writes null.
    const values = {
      matchId: data.matchId,
      actingMatchTeamId,
      consequenceMatchTeamId,
      actingPlayerId: data.actingPlayerId,
      consequencePlayerId: data.consequencePlayerId,
      actionType: data.actionType,
      consequenceType: data.consequenceType,
      actingUnidentifiedKind: data.actingUnidentifiedKind,
      consequenceUnidentifiedKind: data.consequenceUnidentifiedKind,
      consequenceAvoidedBy: data.consequenceAvoidedBy,
      consequenceAvoidedSeverity: data.consequenceAvoidedSeverity,
      eventType: data.eventType,
      weatherType: data.weatherType,
      inducementsCost: data.inducementsCost,
      inducementsFromTreasury: data.inducementsFromTreasury,
      winnings: data.winnings,
      fanFactor: data.fanFactor,
      journeymenCount: data.journeymenCount,
      prayersToNuffle: data.prayersToNuffle,
      dedicatedFans: data.dedicatedFans,
      secretObjective: data.secretObjective,
      expensiveMistake: data.expensiveMistake,
      sppValue,
    };

    const { row: matchEvent, created } = await upsertByExternalIds<
      typeof matchEvents,
      typeof matchEventExternalIds
    >({
      db: this.db,
      entityTable: matchEvents,
      entityIdColumn: matchEvents.id,
      values,
      externalIdTable: matchEventExternalIds,
      ownerIdColumn: matchEventExternalIds.matchEventId,
      externalSystemIdColumn: matchEventExternalIds.externalSystemId,
      externalIdColumn: matchEventExternalIds.externalId,
      externalIds: data.externalIds,
      ConflictErrorClass: MatchEventUpsertConflictError,
      entityLabelPlural: 'match events',
      buildExternalIdRow: (matchEventId, externalId) => ({
        matchEventId,
        ...externalId,
      }),
      readPreviousRow: mayChangeDeath,
      afterUpsert: mayChangeDeath
        ? (tx, row, previous) =>
            this.killedEvents.publishIfNewDeath(
              {
                row,
                previous,
                killerTeamEraId:
                  row.actingMatchTeamId === null
                    ? undefined
                    : teamEraIdByMatchTeamId.get(row.actingMatchTeamId),
              },
              tx,
            )
        : undefined,
    });

    return { matchEvent, created };
  }

  /**
   * The event's SPP award. An explicitly supplied value always wins — a
   * source that reports its own figure (TP) is never second-guessed by a
   * recomputation, and no computation is attempted when it wasn't requested:
   * `undefined` here, which `upsertByExternalIds` strips so the column is
   * left alone rather than nulled.
   *
   * When computation is requested, `null` is written only when the payload
   * itself shows that the event awards no SPP: its action type earns none, its
   * acting player or action type is explicitly `null`, or the award table has
   * no row for the pair. That clears a stale value when a re-import downgrades
   * a previously SPP-earning event (e.g. a BBL correction changing its action
   * type), which `SppTotalsService` would otherwise keep counting.
   *
   * An absent acting player or action type means "keep the stored column", so
   * the value derived from it is kept too. The BBL importer omits a player it
   * cannot resolve, and the stored event may well have one. The stored row is
   * not read: if the action type changes from one SPP-earning type to another
   * in a payload without the player, the old value stays until a payload
   * supplies both.
   */
  private async resolveSppValue(
    data: UpsertMatchEvent,
  ): Promise<number | null | undefined> {
    if (data.sppValue !== undefined) {
      return data.sppValue;
    }
    if (data.computeSppValue !== true) {
      return undefined;
    }
    const { actingPlayerId, actionType } = data;
    if (actingPlayerId === null || actionType === null) {
      return null;
    }
    if (actionType !== undefined && !SPP_EARNING_TYPES.includes(actionType)) {
      return null;
    }
    if (actingPlayerId === undefined || actionType === undefined) {
      return undefined;
    }
    return (
      (await this.sppAwardValues.resolveSppValue({
        actingPlayerId,
        actionType,
      })) ?? null
    );
  }

  private async loadMatchTeams(matchId: number): Promise<Map<number, number>> {
    const rows = await this.db
      .select({ id: matchTeams.id, teamEraId: matchTeams.teamEraId })
      .from(matchTeams)
      .where(eq(matchTeams.matchId, matchId));
    return new Map(rows.map((r) => [r.teamEraId, r.id]));
  }

  /**
   * The counters `PlayersService` builds for the kills feature rely on every
   * `death`-consequence row also carrying `actionType` of either `'death'` or
   * `'foul'` — that's what makes `casualties.killed + fouls.killed` exactly
   * equal the deepdive kills list length. Only checked when this call's
   * payload supplies both fields together: `undefined` means "leave the
   * existing column alone on an update", and resolving what an update's
   * final value would be would require reading the row back before writing
   * it, which is not worth adding on every upsert just to cover this one
   * combination. The BBL and TP importers always assert both fields together
   * for a death/foul event, so this still catches the cases those importers
   * (or a future one, or a manual edit) could actually get wrong.
   */
  private assertDeathActionTypeInvariant(data: UpsertMatchEvent): void {
    if (data.consequenceType !== 'death' || data.actionType === undefined) {
      return;
    }
    if (data.actionType !== 'death' && data.actionType !== 'foul') {
      throw new MatchEventValidationError(
        `A death consequence requires actionType 'death' or 'foul', got '${data.actionType}'`,
      );
    }
  }

  private resolveMatchTeam(
    matchTeamIdByTeamEraId: Map<number, number>,
    teamEraId: number | undefined,
  ): number | undefined {
    if (teamEraId === undefined) {
      return undefined;
    }
    const matchTeamId = matchTeamIdByTeamEraId.get(teamEraId);
    if (matchTeamId === undefined) {
      throw new MatchEventValidationError(
        `Team era ${teamEraId} is not a participant of match's match_teams`,
      );
    }
    return matchTeamId;
  }
}
